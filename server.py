#!/usr/bin/env python3

from __future__ import annotations



try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

import io
import json
import logging
import re
import copy
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import smtplib
import hashlib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from datetime import datetime, timedelta, timezone

from pathlib import Path

from typing import Any, Iterable



from flask import Flask, jsonify, request, send_file, redirect, session, Response
import os
import time

APP_DIR = Path(__file__).parent

def load_env():
    env_path = APP_DIR / ".env"
    if env_path.exists():
        try:
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    if "=" in line:
                        key, val = line.split("=", 1)
                        os.environ.setdefault(key.strip(), val.strip())
        except Exception as e:
            print("Warning: Failed to load .env file:", e)

load_env()

from tender_app.notice_merge import merge_copies
from tender_app.docx_styles import apply_heading_styles as _apply_heading_styles, STYLES_XML as _STYLES_XML, STYLES_RELS_XML as _STYLES_RELS_XML  # noqa: E402
import psycopg2.errors

from tender_app.db import get_db_connection, run_ddl_patiently, schema_cursor
from tender_app.db_ext import run_saas_migrations
from tender_app.firebase_auth import init_firebase
from tender_app.config import (
    CREDIT_COST_AI_DOWNLOAD,
    CREDIT_COST_ANALYSE,
    CREDIT_COST_ANALYSE_NOTICE,
    CREDIT_COST_DEEP_ANALYSIS,
    CREDIT_COST_FORM_ANSWERS,
    CREDIT_COST_FIT_SCORE,
    CREDIT_COST_PROPOSAL,
    CREDIT_COST_SUMMARY,
    CREDIT_COST_ENRICH,
    CREDIT_COST_GANTT,
    CREDIT_COST_METHODOLOGY,
    ENABLE_BUYER_WORKSPACE,
    ENABLE_GROWTH_STUDIO,
    ENABLE_SCHEDULERS,
    ENABLE_EMAIL_SCHEDULER,
    SESSION_COOKIE_SECURE,
    SESSION_IDLE_TIMEOUT_SECONDS,
    REMEMBER_ME_IDLE_SECONDS,
    SENTRY_DSN,
)
from tender_app.metering import require_credits
from tender_app.blueprints.auth_bp import init_auth_blueprint
from tender_app.blueprints.billing_bp import init_billing_blueprint
from tender_app.blueprints.admin_bp import init_admin_blueprint
from tender_app.llm_json import parse_llm_json
from tender_app.blueprints.profiles_bp import init_profiles_blueprint
from tender_app.blueprints.search_bp import search_bp
from tender_app.blueprints.ai_bp import ai_bp
from tender_app.blueprints.suppliers_bp import suppliers_bp, init_suppliers_blueprint
from tender_app.blueprints.buyers_bp import buyers_bp, init_buyers_blueprint
from tender_app.blueprints.planning_bp import init_planning_blueprint
from tender_app.blueprints.market_radar_bp import init_market_radar_blueprint
from tender_app.blueprints.market_engagement_bp import init_market_engagement_blueprint
from tender_app.blueprints.funding_bp import init_funding_blueprint
from tender_app.blueprints.team_bp import init_team_blueprint
from tender_app.blueprints.plan_bp import init_plan_blueprint
from tender_app.blueprints.messages_bp import init_messages_blueprint
from tender_app.blueprints.people_bp import init_people_blueprint, people_for as _key_people_for, people_by_profile as _key_people_by_profile
from tender_app.blueprints.policy_bp import init_policy_blueprint
from tender_app.blueprints.growth_bp import init_growth_blueprint
from tender_app.blueprints.email_bp import init_email_blueprint
from tender_app.blueprints.watchlist_bp import init_watchlist_blueprint
from tender_app.email_notifier import init_email_scheduler
from tender_app.security import ensure_csrf_token, rate_limit, validate_csrf
from tender_app.search_terms import split_terms
from tender_app.tender_pack import notice_url as tender_pack_notice_url
from tender_app import clarify_facts, clarify_packs, clarify_outputs
from tender_app.text_fix import clean_history_title, fix_row_text

HISTORY_TITLE_FALLBACK = "Untitled tender"   # saved when the title is a placeholder such as "Analyzing Pasted Details..."



from etenders_scraper.fields import label_to_key

from etenders_scraper.parser import DETAIL_URL_TEMPLATE, parse_detail_fields

from etenders_scraper.scraper import EtendersScraper

from etenders_scraper.cft_documents import list_cft_documents, fetch_and_extract_text, _extract_bytes

from etenders_scraper.sources import (
    SOURCES,
    parse_tender_key,
    search_ie_only_page,
    search_single_source,
    source_public_url,
    tender_key,
)
from etenders_scraper.sources.progressive_search import (
    get_job,
    job_snapshot,
    start_progressive_search,
)
from etenders_scraper.sources.registry import PAUSED_SOURCES, UK_IE_SOURCE_IDS



# Day 1 speed plan (10 Dec): with FRONTEND_DIST=1 (set in the Docker image, which runs frontend/build.mjs) pages are
# served from web_dist/: minified files, ?v=<content hash> on every script and stylesheet, and .br/.gz copies made at
# build time. Otherwise (python server.py in development) web/ is served as it is, so an edit shows on the next reload.
_WEB_DIST = APP_DIR / "web_dist"
STATIC_BUILT = os.environ.get("FRONTEND_DIST", "0").strip() == "1" and (_WEB_DIST / ".build.json").is_file()
if os.environ.get("FRONTEND_DIST", "0").strip() == "1" and not STATIC_BUILT:
    print("WARNING: FRONTEND_DIST=1 but web_dist/ has not been built (cd frontend && npm ci && npm run build); serving web/.")
STATIC_DIR = _WEB_DIST if STATIC_BUILT else APP_DIR / "web"

_SCHEMA_INIT_LOCK_KEY = 7_204_190_001  # arbitrary app-wide number for the start-up schema lock

def init_db():
    os.makedirs("uploads/profile_docs", exist_ok=True)
    os.makedirs("uploads/user_docs", exist_ok=True)

    db_host = os.environ.get("DB_HOST", "localhost")
    db_port = os.environ.get("DB_PORT", "5432")
    db_name = os.environ.get("DB_NAME", "postgres")

    try:
        conn = get_db_connection(connect_timeout=3)
    except Exception as e:
        raise SystemExit(
            f"Cannot connect to PostgreSQL at {db_host}:{db_port}/{db_name}: {e}. Check the DB_* settings in .env and that the database is running."
        )

    try:
        # Looks before it locks, and commits each change at once: this used to lock `users` near the top and keep it, while
        # waiting further down for the award and supplier tables, until everything was done.
        cursor = schema_cursor(conn.cursor(), conn=conn, tries=6)
        # One process sets up the schema at a time. Two containers starting together (an overlapping deploy, a
        # test run beside the app) used to take table locks in opposite orders and fail with "deadlock detected".
        # A session-level advisory lock makes the second one wait its turn; it is released when this connection closes.
        cursor.execute("SELECT pg_advisory_lock(%s)", (_SCHEMA_INIT_LOCK_KEY,))
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) UNIQUE NOT NULL,
                password_hash VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        # 22 Dec: the email-setting columns were added only when someone opened email settings or the deadline job ran,
        # but the funding deadline reminders read them too, so on a database where neither had happened they failed
        _run_email_settings_migration(cursor)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS analyses (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                source VARCHAR(100) NOT NULL,
                resource_id VARCHAR(255) NOT NULL,
                tender_title TEXT NOT NULL,
                company TEXT,
                files_json TEXT,
                analysis_json TEXT NOT NULL,
                type VARCHAR(50) NOT NULL DEFAULT 'analysis',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        
        # Check if table company_profiles exists
        cursor.execute("""
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_schema = 'public'
                AND table_name = 'company_profiles'
            );
        """)
        table_exists = cursor.fetchone()[0]
        
        if not table_exists:
            cursor.execute("""
                CREATE TABLE company_profiles (
                    id SERIAL PRIMARY KEY,
                    username VARCHAR(100) NOT NULL DEFAULT 'admin',
                    name VARCHAR(100) NOT NULL,
                    profile_text TEXT NOT NULL,
                    meta_json TEXT,
                    is_default BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(username, name)
                );
            """)
        else:
            # Check if username column exists
            cursor.execute("""
                SELECT EXISTS (
                    SELECT FROM information_schema.columns 
                    WHERE table_name='company_profiles' AND column_name='username'
                );
            """)
            col_exists = cursor.fetchone()[0]
            if not col_exists:
                # Add column username
                cursor.execute("ALTER TABLE company_profiles ADD COLUMN username VARCHAR(100) NOT NULL DEFAULT 'admin';")
                # Drop existing unique constraints on name
                cursor.execute("""
                    SELECT conname 
                    FROM pg_constraint 
                    WHERE conrelid = 'company_profiles'::regclass 
                    AND contype = 'u';
                """)
                constraints = cursor.fetchall()
                for con in constraints:
                    conname = con[0]
                    cursor.execute(f"ALTER TABLE company_profiles DROP CONSTRAINT IF EXISTS {conname};")
                # Add compound unique constraint
                cursor.execute("ALTER TABLE company_profiles ADD CONSTRAINT company_profiles_username_name_key UNIQUE (username, name);")
            # Add meta_json column if missing (PostgreSQL)
            cursor.execute("""
                SELECT EXISTS (
                    SELECT FROM information_schema.columns 
                    WHERE table_name='company_profiles' AND column_name='meta_json'
                );
            """)
            if not cursor.fetchone()[0]:
                cursor.execute("ALTER TABLE company_profiles ADD COLUMN meta_json TEXT;")

            # Add is_default column if missing
            cursor.execute("""
                SELECT EXISTS (
                    SELECT FROM information_schema.columns 
                    WHERE table_name='company_profiles' AND column_name='is_default'
                );
            """)
            if not cursor.fetchone()[0]:
                cursor.execute("ALTER TABLE company_profiles ADD COLUMN is_default BOOLEAN NOT NULL DEFAULT FALSE;")
                cursor.execute("""
                    UPDATE company_profiles cp 
                    SET is_default = TRUE 
                    WHERE cp.id = (
                        SELECT cp2.id FROM company_profiles cp2 
                        WHERE cp2.username = cp.username 
                        ORDER BY cp2.id ASC LIMIT 1
                    ) 
                    AND NOT EXISTS (
                        SELECT 1 FROM company_profiles cp3 
                        WHERE cp3.username = cp.username AND cp3.is_default = TRUE
                    );
                """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS company_profile_documents (
                id SERIAL PRIMARY KEY,
                profile_id INT NOT NULL,
                username VARCHAR(100) NOT NULL,
                filename VARCHAR(255) NOT NULL,
                file_path TEXT NOT NULL,
                file_size BIGINT NOT NULL,
                issue_date VARCHAR(50),
                expiry_date VARCHAR(50),
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT fk_profile FOREIGN KEY (profile_id) REFERENCES company_profiles(id) ON DELETE CASCADE
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS user_documents (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                filename VARCHAR(255) NOT NULL,
                file_path TEXT NOT NULL,
                file_size BIGINT NOT NULL,
                issue_date VARCHAR(50),
                expiry_date VARCHAR(50),
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        for tbl in ["company_profile_documents", "user_documents"]:
            for col in ["issue_date", "expiry_date"]:
                cursor.execute(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS {col} VARCHAR(50);")

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS fit_scores (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(255) NOT NULL,
                profile_id VARCHAR(50) NOT NULL DEFAULT '',
                score INTEGER NOT NULL,
                band VARCHAR(20) NOT NULL,
                reasons_json TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, profile_id)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS saved_searches (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                name VARCHAR(200) NOT NULL,
                query VARCHAR(500) NOT NULL,
                scope VARCHAR(500) NOT NULL DEFAULT 'all',
                filters_json TEXT,
                alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, name)
            );
        """)
        # on by default: saved searches have always fed the alert emails, and the switch lets one be left out (R2.5)
        cursor.execute("ALTER TABLE saved_searches ADD COLUMN IF NOT EXISTS alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE;")

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS recent_searches (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                query VARCHAR(500) NOT NULL,
                scope VARCHAR(500) NOT NULL DEFAULT 'all',
                searched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, query, scope)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS user_prefs (
                username VARCHAR(100) NOT NULL,
                pref_key VARCHAR(100) NOT NULL,
                pref_value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, pref_key)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS pipeline (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(255) NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                source VARCHAR(100) NOT NULL DEFAULT '',
                contracting_authority TEXT,
                submission_deadline TEXT,
                estimated_value TEXT,
                stage VARCHAR(50) NOT NULL DEFAULT 'watching',
                notes TEXT,
                fit_score INTEGER,
                fit_band VARCHAR(20),
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS deep_checklist (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(300) NOT NULL,
                item_key VARCHAR(300) NOT NULL,
                done BOOLEAN NOT NULL DEFAULT FALSE,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, item_key)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS deep_alerts (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(300) NOT NULL,
                kind VARCHAR(40) NOT NULL,
                message TEXT NOT NULL,
                dismissed BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, kind, message)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS deep_clarifications (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(300) NOT NULL,
                question TEXT NOT NULL,
                answer TEXT NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'asked',
                changes_requirement BOOLEAN NOT NULL DEFAULT FALSE,
                acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
                asked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                answered_at TIMESTAMP
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS deep_alert_sent (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(300) NOT NULL,
                kind VARCHAR(40) NOT NULL,
                ref TEXT NOT NULL,
                sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, kind, ref)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS deep_saved (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL DEFAULT '',
                tender_key VARCHAR(300) NOT NULL,
                kind VARCHAR(100) NOT NULL,
                payload TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, kind)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS answer_bank (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                category VARCHAR(100) NOT NULL DEFAULT 'General',
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                profile_id INTEGER REFERENCES company_profiles(id) ON DELETE SET NULL,
                file_name VARCHAR(255),
                file_content TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        # Add profile_id, file_name, file_content to answer_bank if missing
        cursor.execute("""
            SELECT EXISTS (
                SELECT FROM information_schema.columns
                WHERE table_name='answer_bank' AND column_name='profile_id'
            );
        """)
        if not cursor.fetchone()[0]:
            cursor.execute("ALTER TABLE answer_bank ADD COLUMN profile_id INTEGER REFERENCES company_profiles(id) ON DELETE SET NULL;")
        cursor.execute("SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_name='answer_bank' AND column_name='file_name');")
        if not cursor.fetchone()[0]:
            cursor.execute("ALTER TABLE answer_bank ADD COLUMN file_name VARCHAR(255);")
        cursor.execute("SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_name='answer_bank' AND column_name='file_content');")
        if not cursor.fetchone()[0]:
            cursor.execute("ALTER TABLE answer_bank ADD COLUMN file_content TEXT;")

        # Previous winning bids uploaded by the user; used as style/structure reference in proposals.
        # profile_id NULL = available to every company profile of that user.
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS winning_bids (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                profile_id INTEGER REFERENCES company_profiles(id) ON DELETE CASCADE,
                title VARCHAR(255) NOT NULL,
                buyer VARCHAR(255),
                contract_year VARCHAR(10),
                file_name VARCHAR(255),
                extracted_text TEXT NOT NULL,
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_winning_bids_user_profile ON winning_bids (username, profile_id);")
        cursor.execute("ALTER TABLE winning_bids ADD COLUMN IF NOT EXISTS outcome VARCHAR(12) DEFAULT 'unknown';")
        # Release 8 (F1): the sign-off list the user ticks before a final export: who ticked it and when.
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS bid_signoffs (
                username VARCHAR(100) NOT NULL,
                bid_key VARCHAR(300) NOT NULL,
                item_key VARCHAR(80) NOT NULL,
                ticked_by VARCHAR(150) NOT NULL,
                ticked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, bid_key, item_key)
            );
        """)
        # Release 13: the bid page's own choices (prices typed, values typed in "Things to confirm"), per bid on the server so they
        # follow the user to another browser or PC instead of living in one browser's storage.
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS bid_ui_state (
                username VARCHAR(100) NOT NULL,
                bid_key VARCHAR(300) NOT NULL,
                state_json TEXT NOT NULL DEFAULT '{}',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, bid_key)
            );
        """)
        # Release 11: the buyer documents uploaded at the bid's step, kept per tender on the server. Browser storage alone kept
        # 2 of Cornwall College's 5 files (it fills up), so a reopened bid lost the rest.
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS bid_uploads (
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(300) NOT NULL,
                filename VARCHAR(300) NOT NULL,
                content TEXT NOT NULL,
                size_bytes INTEGER DEFAULT 0,
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, tender_key, filename)
            );
        """)
        # Clarification spec N1/N3: a custom tender's details and pasted text, kept with the tender so every re-run (and
        # a reopen from History) reads the same text and deadline. Its files are in bid_uploads under "custom:<id>".
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS custom_tenders (
                username VARCHAR(100) NOT NULL,
                resource_id VARCHAR(200) NOT NULL,
                row_json TEXT NOT NULL DEFAULT '{}',
                pasted_text TEXT NOT NULL DEFAULT '',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, resource_id)
            );
        """)
        # Clarification spec N1: the buyer's clarification log pasted from the portal, kept per tender
        from tender_app.tender_files import CREATE_SQL as _QA_LOG_SQL
        cursor.execute(_QA_LOG_SQL)
        # Release 8 (F3): one brand kit per company profile (profile_id 0 = the account-wide kit).
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS brand_kits (
                username VARCHAR(100) NOT NULL,
                profile_id INTEGER NOT NULL DEFAULT 0,
                kit_json TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, profile_id)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS translation_cache (
                text_hash VARCHAR(64) NOT NULL,
                target_lang VARCHAR(10) NOT NULL,
                original_text TEXT NOT NULL,
                translated_text TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (text_hash, target_lang)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS email_notifications (
                id SERIAL PRIMARY KEY,
                username VARCHAR(100) NOT NULL,
                tender_key VARCHAR(255) NOT NULL,
                days_threshold INTEGER NOT NULL,
                sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key, days_threshold)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS alerted_tenders (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) NOT NULL,
                tender_key VARCHAR(255) NOT NULL,
                source VARCHAR(100),
                resource_id VARCHAR(255),
                title TEXT,
                fit_score INTEGER DEFAULT 0,
                submission_deadline VARCHAR(100),
                estimated_value VARCHAR(100),
                scope_hash VARCHAR(100),
                alerted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(username, tender_key)
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS alert_feedback (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) NOT NULL,
                tender_key VARCHAR(255) NOT NULL,
                feedback_type VARCHAR(50) NOT NULL,
                reason TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS tenders_master (
                id VARCHAR(255) PRIMARY KEY,
                portal_id VARCHAR(100),
                title TEXT,
                contracting_authority TEXT,
                location TEXT,
                description TEXT,
                region TEXT,
                country TEXT,
                url TEXT,
                value TEXT,
                closing_date TEXT,
                published_date TEXT,
                notice_type TEXT,
                cpv_codes TEXT,
                raw_json TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_tenders_portal ON tenders_master(portal_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_tenders_country ON tenders_master(country);")

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS suppliers (
                id SERIAL PRIMARY KEY,
                company_number VARCHAR(100) UNIQUE NOT NULL,
                name TEXT NOT NULL,
                address TEXT,
                email VARCHAR(255),
                website VARCHAR(255),
                region VARCHAR(100),
                sme_status VARCHAR(50) DEFAULT 'Non-SME',
                vcse_status VARCHAR(50) DEFAULT 'Non-VCSE',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_suppliers_cnum ON suppliers(company_number);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);")

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS contract_awards (
                id SERIAL PRIMARY KEY,
                supplier_id INT REFERENCES suppliers(id) ON DELETE SET NULL,
                company_number VARCHAR(100),
                supplier_name TEXT,
                authority_name TEXT,
                tender_title TEXT,
                cpv_code VARCHAR(100),
                cpv_description TEXT,
                contract_value NUMERIC,
                currency VARCHAR(20) DEFAULT 'GBP',
                date_signed VARCHAR(50),
                contract_duration VARCHAR(100),
                procurement_type VARCHAR(100),
                is_competitive INT DEFAULT 1,
                notice_type VARCHAR(100),
                source_portal VARCHAR(100),
                notice_url TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        # An index that is there already is not touched; a missing one gives up after a few seconds behind a long write and
        # is retried at the next start (schema_cursor).
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_awards_supplier ON contract_awards(supplier_id);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_awards_cnum ON contract_awards(company_number);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_awards_authority ON contract_awards(authority_name);")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_awards_cpv ON contract_awards(cpv_code);")
        # Ingest dedups every award on notice_url; without this each check scans the table
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_awards_notice_url ON contract_awards(notice_url);")
        # Widen columns that were originally VARCHAR(255): real buyer/supplier names (e.g.
        # multi-authority consortia) can run well past that and were being rejected outright.
        # Only when a column is still not TEXT: ALTER ... TYPE takes an exclusive lock on the whole table even
        # when it changes nothing, which stalled every start (and every insert running at the time) for 30 s+.
        for _tbl, _col in (("suppliers", "name"), ("contract_awards", "supplier_name"), ("contract_awards", "authority_name")):
            cursor.execute(
                "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = %s AND column_name = %s",
                (_tbl, _col),
            )
            _row = cursor.fetchone()
            if _row and _row[0] != "text":
                run_ddl_patiently(cursor, f"ALTER TABLE {_tbl} ALTER COLUMN {_col} TYPE TEXT;", seconds=10)

        conn.commit()
        print(f"[DATABASE TARGET] Active DB Engine: PostgreSQL (Host: '{db_host}', Port: '{db_port}', Database: '{db_name}')")
        # The migrations run on their own connection; the start-up lock stays held until they are done.
        _run_saas_migrations_pg()
        cursor.execute("SELECT pg_advisory_unlock(%s)", (_SCHEMA_INIT_LOCK_KEY,))
        cursor.close()
        conn.close()
    except Exception as e:
        raise SystemExit(f"Failed database initialization setup: {e}")

def _run_saas_migrations_pg(again_after: float = 60):
    """Bring the tables up to date. A table that is busy is not waited for: the site starts, and this is tried again every
    minute until it is done, so one long import cannot leave the tables after it without their columns."""
    try:
        conn = get_db_connection()
        try:
            run_saas_migrations(conn)
        finally:
            conn.close()
    except psycopg2.errors.LockNotAvailable as e:
        print(f"SaaS schema migration waits for a busy table, trying again in {again_after:.0f} s: {e}")
        later = threading.Timer(again_after, _run_saas_migrations_pg, args=(again_after,))
        later.daemon = True
        later.start()
    except Exception as e:
        print(f"SaaS schema migration warning: {e}")

def generate_tender_id(row):
    if not isinstance(row, dict):
        return ""
    rid = str(row.get("resource_id") or row.get("id") or "").strip()
    if rid:
        return rid
    url = str(row.get("detail_url") or row.get("url") or row.get("link") or "").strip()
    title = str(row.get("title") or "").strip()
    portal = str(row.get("source") or row.get("portal") or "").strip()
    if url:
        return hashlib.md5(url.encode('utf-8')).hexdigest()
    raw = f"{portal}:{title}".lower()
    return hashlib.md5(raw.encode('utf-8')).hexdigest()

# Portal source key -> country, for tenders_master.country (scrapers don't emit one).
_SOURCE_COUNTRY = {
    "etenders_ie": "Ireland", "etenders_ni": "Northern Ireland", "sell2wales": "Wales",
    "pcs": "Scotland", "find_tender": "United Kingdom", "contracts_finder": "United Kingdom",
    "sam_gov": "United States", "canadabuys": "Canada", "eu_ted": "European Union",
    "austender": "Australia", "gebiz": "Singapore", "gets_nz": "New Zealand",
    "boamp": "France", "bund": "Germany",
}


_SAVE_QUEUE = None
_SAVE_LOCK = threading.Lock()


def save_tenders_later(rows):
    """Store a search's new rows on a background thread. Saving 7,000 rows one INSERT at a time took 172 s inside the
    search request, and with several such requests every server thread was busy: the app took 30 s to open in another
    browser (UI test 9 Dec, bug 12). One saver thread, so saves never compete with each other for the database."""
    global _SAVE_QUEUE
    if not rows:
        return
    import queue as _queue
    with _SAVE_LOCK:
        if _SAVE_QUEUE is None:
            _SAVE_QUEUE = _queue.Queue()

            def work():
                while True:
                    batch = _SAVE_QUEUE.get()
                    try:
                        upsert_tenders(batch)
                    except Exception as exc:  # noqa: BLE001 - the rows are still in this search's answer
                        print(f"[save] background save failed: {exc}")

            threading.Thread(target=work, daemon=True, name="save-tenders").start()
    _SAVE_QUEUE.put(list(rows))


def upsert_tenders(rows):
    if not rows or not isinstance(rows, list):
        return
    try:
        conn = get_db_connection()
        cursor = conn.cursor()
        values = {}
        for r in rows:
            if not isinstance(r, dict):
                continue
            t_id = generate_tender_id(r)
            if not t_id:
                continue
            portal_id = str(r.get("source") or r.get("portal") or "").strip()
            title = str(r.get("title") or "")
            authority = str(r.get("contracting_authority") or r.get("authority") or "")
            location = str(r.get("location") or "")
            description = str(r.get("description") or "")
            region = str(r.get("region") or "")
            country = str(r.get("country") or _SOURCE_COUNTRY.get(portal_id, ""))
            url = str(r.get("url") or r.get("link") or r.get("detail_url") or "")
            val = str(r.get("value") or r.get("estimated_value") or r.get("estimated_value_eur") or "")
            closing = str(r.get("closing_date") or r.get("deadline") or r.get("submission_deadline") or r.get("deadline_date") or "")
            published = str(r.get("published_date") or r.get("date_published") or r.get("created_at") or "")
            notice_type = str(r.get("notice_type") or "")
            cpv = str(r.get("cpv_codes") or "")
            raw_json = json.dumps(r, default=str)
            # one row per id: a batch that names the same notice twice is refused by ON CONFLICT DO UPDATE
            values[t_id] = (t_id, portal_id, title, authority, location, description, region, country, url, val, closing, published, notice_type, cpv, raw_json)

        from psycopg2.extras import execute_values
        # 500 rows a statement, not one INSERT per row (bug 12: 7,000 rows took 172 s)
        execute_values(cursor, """
                INSERT INTO tenders_master (
                    id, portal_id, title, contracting_authority, location, description,
                    region, country, url, value, closing_date, published_date, notice_type, cpv_codes, raw_json
                ) VALUES %s
                ON CONFLICT(id) DO UPDATE SET
                    title = EXCLUDED.title,
                    contracting_authority = EXCLUDED.contracting_authority,
                    location = EXCLUDED.location,
                    description = EXCLUDED.description,
                    region = EXCLUDED.region,
                    country = EXCLUDED.country,
                    url = EXCLUDED.url,
                    value = EXCLUDED.value,
                    closing_date = EXCLUDED.closing_date,
                    published_date = EXCLUDED.published_date,
                    notice_type = EXCLUDED.notice_type,
                    cpv_codes = EXCLUDED.cpv_codes,
                    raw_json = EXCLUDED.raw_json,
                    updated_at = CURRENT_TIMESTAMP
            """, list(values.values()), page_size=500)
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Error upserting tenders: {e}")

def search_tenders_db(q="", limit=500):
    rows = []
    try:
        conn = get_db_connection()
        cursor = conn.cursor()
        query_sql = "SELECT raw_json, COALESCE(updated_at, created_at) FROM tenders_master"
        params = []
        where_clauses = []

        terms = split_terms(q)
        q_clean = terms[0] if terms else ""
        _hit = lambda text: any(t in text for t in terms)  # noqa: E731
        if terms:
            # raw_json holds the title, buyer, description and location already, so reading those columns as well made every
            # notice that does not match be lower-cased five times over. ANY(...) lower-cases it once however many phrases
            # there are, and can use the text index (scripts/add_search_indexes.py). Only a term that JSON writes differently
            # (accents, "£", quotes) needs the plain columns.
            ors = ["LOWER(raw_json) LIKE ANY(%s)"]
            params.append([f"%{t}%" for t in terms])
            odd = [f"%{t}%" for t in terms if not t.isascii() or '"' in t or "\\" in t]
            if odd:
                for col in ("title", "contracting_authority", "description", "location"):
                    ors.append(f"LOWER({col}) LIKE ANY(%s)")
                    params.append(odd)
            where_clauses.append("(" + " OR ".join(ors) + ")")

        if where_clauses:
            query_sql += " WHERE " + " AND ".join(where_clauses)

        query_sql += " ORDER BY created_at DESC, id DESC LIMIT " + str(limit)

        cursor.execute(query_sql, params)
        fetched = cursor.fetchall()

        for item in fetched:
            raw_str = item[0]
            if raw_str:
                try:
                    r_obj = json.loads(raw_str)
                    if len(item) > 1 and item[1]:
                        r_obj["stored_at"] = item[1].isoformat()  # when it was last stored: the chip says "saved earlier, last read ..." (R1.2)
                    if q_clean:
                        sup = (r_obj.get("supplier_name") or r_obj.get("awarded_supplier") or r_obj.get("supplier") or "").lower()
                        auth = (r_obj.get("contracting_authority") or r_obj.get("authority_name") or "").lower()
                        desc = (r_obj.get("description") or r_obj.get("scope") or "").lower()
                        title = (r_obj.get("title") or "").lower()
                        if _hit(title):
                            r_obj["_match_reason"] = "title"
                        elif _hit(sup):
                            r_obj["_match_reason"] = "supplier name"
                        elif _hit(auth):
                            r_obj["_match_reason"] = "authority"
                        elif _hit(desc):
                            r_obj["_match_reason"] = "scope text"
                        r_obj["matched_terms"] = [t for t in terms if t in f"{title} {sup} {auth} {desc}"]
                    rows.append(r_obj)
                except Exception:
                    pass

        # Also search contract_awards for awarded contracts matching supplier, title, authority, cpv description
        if q_clean:
            try:
                ph = "%s"
                award_sql = f"""
                    SELECT id, supplier_name, authority_name, tender_title, cpv_code, cpv_description,
                           contract_value, currency, date_signed, contract_duration, procurement_type,
                           notice_type, source_portal, notice_url
                    FROM contract_awards
                    WHERE {" OR ".join([f"(LOWER(supplier_name) LIKE {ph} OR LOWER(tender_title) LIKE {ph} OR LOWER(authority_name) LIKE {ph} OR LOWER(cpv_description) LIKE {ph})"] * len(terms))}
                    ORDER BY date_signed DESC NULLS LAST, id DESC
                    LIMIT 100
                """  # in a fixed order: without one the 100 differed between runs of the same search (re-test 4 Dec, A1)
                cursor.execute(award_sql, [f"%{t}%" for t in terms for _ in range(4)])
                award_rows = cursor.fetchall()
                for ar in award_rows:
                    aid, sname, aname, ttitle, ccode, cdesc, cval, curr, dsigned, cdur, ptype, ntype, sportal, nurl = ar
                    src_id = "find_tender"
                    if sportal:
                        s_lower = sportal.lower()
                        if "scotland" in s_lower or "pcs" in s_lower:
                            src_id = "pcs"
                        elif "wales" in s_lower:
                            src_id = "sell2wales"
                        elif "ni" in s_lower:
                            src_id = "etenders_ni"
                        elif "ireland" in s_lower or "ie" in s_lower:
                            src_id = "etenders_ie"
                        elif "contract" in s_lower and "finder" in s_lower:
                            src_id = "contracts_finder"

                    desc = cdesc or ""
                    if desc.strip().lower() in ("not available", "n/a", "none", "public sector contract"):
                        desc = ""
                    if sname:
                        desc = f"Awarded supplier: {sname}. {desc}".strip()
                    val_str = f"£{float(cval):,.0f}" if cval else ""
                    match_reason = "supplier name" if _hit((sname or "").lower()) else "scope text" if _hit((cdesc or "").lower()) else "authority" if _hit((aname or "").lower()) else "title"

                    rows.append({
                        "id": f"award_{aid}",
                        "resource_id": f"award_{aid}",
                        "title": ttitle or f"Contract Award to {sname}",
                        "contracting_authority": aname or "Public Authority",
                        "supplier_name": sname or "",
                        "awarded_supplier": sname or "",
                        "awarded_to": sname or "",
                        "winner": sname or "",
                        "description": desc,
                        "status": "Awarded",
                        "notice_type": ntype or "Contract Award",
                        "source": src_id,
                        "source_label": sportal or "Find a Tender",
                        "detail_url": nurl or "",
                        "estimated_value_eur": val_str,
                        "date_published": dsigned or "",
                        "cpv_codes": ccode or "",
                        "contract_duration_in_months_or_years_including_any_options_and_renewals": cdur or "",
                        "_match_reason": match_reason,
                    })
            except Exception as e_award:
                print(f"Error querying contract_awards: {e_award}")

        conn.close()
    except Exception as e:
        print(f"Error searching tenders in DB: {e}")
    return rows

_GT_PACE_LOCK = threading.Lock()
_GT_LAST_CALL = [0.0]
_GT_MIN_GAP_SEC = float(os.environ.get("TRANSLATE_MIN_GAP_SEC", "0.3"))


def _gt_pace(extra: float = 0.0) -> None:
    """One Google Translate request at a time, at most about 3 a second across the whole server. Its limit is 5 a second;
    deep_translator's translate_batch sends one request per text with no gap, so 20 texts hit it at once (re-test 9 Dec:
    10 "too many requests" lines over two French searches)."""
    with _GT_PACE_LOCK:
        wait = _GT_LAST_CALL[0] + _GT_MIN_GAP_SEC + extra - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _GT_LAST_CALL[0] = time.monotonic()


def _gt_rate_limited(exc: Exception) -> bool:
    low = str(exc).lower()
    return "too many requests" in low or "429" in low or "per second" in low


_TRANSLATE_QUEUE: "queue.Queue[tuple[str, str]]" = None  # type: ignore[assignment]
_TRANSLATE_QUEUED: set = set()
_TRANSLATE_LOCK = threading.Lock()


def _translate_later(texts: list[str], target_lang: str) -> None:
    """Translate in the background, one batch at a time, into translation_cache: a search in French showed the notices in
    English at once and in French on a later poll, instead of waiting on Google's 5-requests-a-second limit (UI test 9 Dec:
    French searches did not finish in 120 s while the log filled with "too many requests")."""
    global _TRANSLATE_QUEUE
    import queue as _queue
    with _TRANSLATE_LOCK:
        if _TRANSLATE_QUEUE is None:
            _TRANSLATE_QUEUE = _queue.Queue(maxsize=5000)

            def work():
                while True:
                    lang, first = _TRANSLATE_QUEUE.get()
                    batch = [first]
                    while len(batch) < 20:
                        try:
                            nxt = _TRANSLATE_QUEUE.get_nowait()
                        except _queue.Empty:
                            break
                        if nxt[0] == lang:
                            batch.append(nxt[1])
                        else:
                            try:
                                _TRANSLATE_QUEUE.put_nowait(nxt)
                            except _queue.Full:
                                with _TRANSLATE_LOCK:
                                    _TRANSLATE_QUEUED.discard(nxt)
                            break
                    try:
                        translate_texts(batch, lang)
                    except Exception as exc:  # noqa: BLE001 - the text stays in English
                        print(f"[translate] background batch failed: {exc}")
                    finally:
                        with _TRANSLATE_LOCK:
                            for t in batch:
                                _TRANSLATE_QUEUED.discard((lang, t))
                    time.sleep(0.5)

            threading.Thread(target=work, daemon=True, name="translate-later").start()
        for t in texts:
            key = (target_lang, t)
            if key in _TRANSLATE_QUEUED:
                continue
            try:
                _TRANSLATE_QUEUE.put_nowait(key)
                _TRANSLATE_QUEUED.add(key)
            except Exception:  # queue full: asked again by a later poll
                break


def translate_texts(texts: list[str], target_lang: str, wait: bool = True) -> list[str]:
    """Texts in French or Dutch, from translation_cache or Google. wait=False answers from the cache only and translates
    the rest in the background (search results: a later poll shows them translated)."""
    if not texts or target_lang.lower() not in ("fr", "nl"):
        return texts

    import hashlib
    
    def chunk_text(text: str, max_chars: int = 4000) -> list[str]:
        if len(text) <= max_chars:
            return [text]
        paragraphs = text.split("\n")
        chunks = []
        current_chunk = []
        current_len = 0
        for p in paragraphs:
            if current_len + len(p) + 1 > max_chars:
                if current_chunk:
                    chunks.append("\n".join(current_chunk))
                    current_chunk = []
                    current_len = 0
                if len(p) > max_chars:
                    sentences = p.split(". ")
                    for s in sentences:
                        if current_len + len(s) + 2 > max_chars:
                            if current_chunk:
                                chunks.append(". ".join(current_chunk) + ".")
                                current_chunk = []
                                current_len = 0
                            if len(s) > max_chars:
                                for i in range(0, len(s), max_chars):
                                    chunks.append(s[i:i+max_chars])
                            else:
                                current_chunk.append(s)
                                current_len += len(s) + 2
                        else:
                            current_chunk.append(s)
                            current_len += len(s) + 2
                else:
                    current_chunk.append(p)
                    current_len += len(p) + 1
            else:
                current_chunk.append(p)
                current_len += len(p) + 1
        if current_chunk:
            chunks.append("\n".join(current_chunk))
        return chunks

    def translate_single_text_chunked(text: str, lang: str) -> str:
        if not text or not text.strip():
            return text
        from deep_translator import GoogleTranslator
        import time
        import random
        
        chunks = chunk_text(text)
        translated_chunks = []
        translator = GoogleTranslator(source='auto', target=lang)
        for chunk in chunks:
            if not chunk.strip():
                translated_chunks.append(chunk)
                continue
            
            translated_ok = False
            for attempt in range(3):
                try:
                    _gt_pace()
                    translated_chunks.append(translator.translate(chunk))
                    translated_ok = True
                    break
                except Exception as e:
                    if attempt < 2:
                        # a rate limit is waited out for longer, and holds every other caller back with it
                        _gt_pace(3.0 if _gt_rate_limited(e) else 0.0)
                        time.sleep(random.random())
                    else:
                        try:
                            print("Translation error on text chunk after 3 attempts:", str(e).encode('ascii', errors='replace').decode('ascii'))
                        except Exception:
                            pass
                        translated_chunks.append(chunk)
        return "\n".join(translated_chunks)

    # Prepare list for results
    results = [None] * len(texts)
    missing_indices = []
    missing_texts = []
    
    conn = get_db_connection()
    cursor = conn.conn.cursor() if hasattr(conn, "conn") else conn.cursor()
    
    hashes = []
    for i, text in enumerate(texts):
        if not text or not text.strip():
            results[i] = text
            continue
        text_hash = hashlib.sha256(text.encode('utf-8')).hexdigest()
        hashes.append((i, text, text_hash))
        
    if hashes:
        for idx, orig_text, h in hashes:
            try:
                cursor.execute(
                    "SELECT translated_text FROM translation_cache WHERE text_hash = %s AND target_lang = %s", 
                    (h, target_lang)
                )
                row = cursor.fetchone()
                if row:
                    results[idx] = row[0]
                else:
                    missing_indices.append(idx)
                    missing_texts.append(orig_text)
            except Exception as e:
                missing_indices.append(idx)
                missing_texts.append(orig_text)

    if missing_texts and not wait:
        _translate_later(missing_texts, target_lang)
        missing_texts = []
    # Translate missing texts using deep-translator batch API with individual fallback
    if missing_texts:
        try:
            from deep_translator import GoogleTranslator
            import time
            
            translator = GoogleTranslator(source='auto', target=target_lang)
            batch_size = 20
            translations = []
            
            for i in range(0, len(missing_texts), batch_size):
                chunk = missing_texts[i:i+batch_size]
                # One paced request per text (translate_batch sent them all at once and ran into Google's limit)
                chunk_translations = [translate_single_text_chunked(item, target_lang) for item in chunk]
                
                if chunk_translations:
                    translations.extend(chunk_translations)
                else:
                    translations.extend(chunk)
                time.sleep(0.5)
            
            if len(translations) == len(missing_texts):
                for m_idx, orig_text, trans_text in zip(missing_indices, missing_texts, translations):
                    results[m_idx] = trans_text
                    h = hashlib.sha256(orig_text.encode('utf-8')).hexdigest()
                    try:
                        cursor.execute(
                            """INSERT INTO translation_cache (text_hash, target_lang, original_text, translated_text) 
                               VALUES (%s, %s, %s, %s)
                               ON CONFLICT (text_hash, target_lang) DO UPDATE SET translated_text = EXCLUDED.translated_text""",
                            (h, target_lang, orig_text, trans_text)
                        )
                    except Exception as db_err:
                        try:
                            print("Error caching translation:", str(db_err).encode('ascii', errors='replace').decode('ascii'))
                        except Exception:
                            pass
                conn.commit()
            else:
                for m_idx, orig_text in zip(missing_indices, missing_texts):
                    results[m_idx] = orig_text
        except Exception as api_err:
            try:
                print("Error during deep-translator translation:", str(api_err).encode('ascii', errors='replace').decode('ascii'))
            except Exception:
                pass
            for m_idx, orig_text in zip(missing_indices, missing_texts):
                results[m_idx] = orig_text
            
    cursor.close()
    conn.close()
    
    for i, res in enumerate(results):
        if res is None:
            results[i] = texts[i]
            
    return results

# Legacy env login removed — Firebase Auth only

# ── Secrets — loaded from .env (never hardcoded) ─────────────────────────────
DEEPSEEK_API_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
if not DEEPSEEK_API_KEY:
    print("WARNING: DEEPSEEK_API_KEY is not set. AI features (Fit Score, Analysis, Bid Response) will fail.")

DEEPSEEK_MODEL   = "deepseek-chat"
DEEPSEEK_URL     = "https://api.deepseek.com/chat/completions"


def _deepseek_friendly_error(http_err) -> str:
    """Convert a urllib HTTPError from DeepSeek into a user-friendly message."""
    import json as _json
    try:
        body = http_err.read().decode("utf-8", errors="replace")
        msg = _json.loads(body).get("error", {})
        if isinstance(msg, dict):
            msg = msg.get("message", body)
    except Exception:
        msg = str(http_err)
    if http_err.code == 429:
        return "DeepSeek is rate-limited right now — too many requests. Please wait 30–60 seconds and try again."
    if http_err.code == 402:
        return "DeepSeek account has insufficient balance. Top up at https://platform.deepseek.com/top-up"
    if http_err.code == 401:
        return "Invalid DeepSeek API key — check DEEPSEEK_API_KEY in your .env file."
    return f"DeepSeek API error {http_err.code}: {msg}"


class AIServiceError(Exception):
    def __init__(self, message, status_code=500):
        super().__init__(message)
        self.status_code = status_code


def get_ai_credentials():
    """Retrieve AI credentials from request headers or fall back to system env variables."""
    try:
        from flask import request
        provider = request.headers.get("X-AI-Provider")
        api_key = request.headers.get("X-AI-Key")
        model = request.headers.get("X-AI-Model")
    except RuntimeError:
        # Called outside of a Flask request context (e.g. streaming generator)
        provider = api_key = model = None
    
    if not provider or provider == "system":
        return "deepseek", os.environ.get("DEEPSEEK_API_KEY", ""), "deepseek-chat"
        
    if provider in ("claude", "anthropic") and not api_key:
        api_key = os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("CLAUDE_API_KEY", "")

    return provider, api_key, model


def call_chat_api(system: str, user: str, max_tokens: int = 4000, temperature: float = 0.3, response_format_json: bool = False, provider: str = None, api_key: str = None, model: str = None) -> str:
    """Unified function to call DeepSeek, OpenAI, Gemini, or Claude based on headers/env settings."""
    h_provider, h_api_key, h_model = get_ai_credentials()
    
    p = provider or h_provider
    k = api_key or h_api_key
    m = model or h_model
    
    if not k:
        raise ValueError(f"API key is not configured for provider: {p.upper()}")
        
    call = {"deepseek": _call_deepseek, "openai": _call_openai, "gemini": _call_gemini,
            "claude": _call_claude, "anthropic": _call_claude}.get(p)
    if call is None:
        raise ValueError(f"Unsupported AI provider: {p}")
    from tender_app.plain_errors import is_connection_error
    # A dropped line must not lose a whole bid: the provider sheds parallel calls under load
    # ("Remote end closed connection"), so ask again up to three times, waiting a little longer each time.
    # A timeout already waited long enough.
    import time as _time
    for attempt in range(4):
        try:
            return call(system, user, k, m, max_tokens, temperature, response_format_json)
        except Exception as err:
            if attempt == 3 or not is_connection_error(err) or "timed out" in str(err).lower():
                raise
            print(f"[AI] connection dropped, trying again ({attempt + 1}/3):", err)
            _time.sleep((2, 5, 10)[attempt])


def call_deepseek_insight(system: str, user: str, max_tokens: int = 500, temperature: float = 0.2, timeout: float = 25) -> str:
    """DeepSeek only, with the server's own DEEPSEEK_API_KEY and a short timeout, for Market Radar's buyer insight.

    Unlike call_chat_api this ignores the caller's X-AI-Provider / X-AI-Key headers: the buyer insight is a
    system feature on a fixed provider, never the user's chosen model or BYO key. Raises ValueError when the
    key is not configured and AIServiceError (or a urllib/socket error) when DeepSeek fails or times out.
    """
    key = os.environ.get("DEEPSEEK_API_KEY", "")
    if not key:
        raise ValueError("API key is not configured for provider: DEEPSEEK")
    return _call_deepseek(system, user, key, DEEPSEEK_MODEL, max_tokens, temperature, False, timeout=timeout)


def call_chat_json(system: str, user: str, max_tokens: int = 4000, temperature: float = 0.3,
                   provider: str = None, api_key: str = None, model: str = None,
                   expect: type = dict, retries: int = 1):
    """call_chat_api + tolerant JSON parsing, with one stricter retry if the reply is unusable.

    Honours the caller's chosen provider / BYO key exactly like call_chat_api. Every JSON-returning
    AI feature should use this rather than calling a provider directly and json.loads-ing the text.
    """
    last_err = None
    for attempt in range(retries + 1):
        prompt = user if attempt == 0 else (
            user + "\n\nYour previous reply was not valid JSON. Reply again with ONLY the JSON value: "
                   "no markdown fences, no commentary, complete and properly closed."
        )
        raw = call_chat_api(system=system, user=prompt, max_tokens=max_tokens,
                            temperature=temperature if attempt == 0 else 0.0,
                            response_format_json=True, provider=provider, api_key=api_key, model=model)
        try:
            parsed = parse_llm_json(raw)
            if isinstance(parsed, expect):
                return parsed
            last_err = ValueError(f"expected JSON {expect.__name__}, got {type(parsed).__name__}")
        except ValueError as exc:
            last_err = exc
        print(f"[AI] unusable JSON from model (attempt {attempt + 1}/{retries + 1}): {last_err}")
    raise AIServiceError(f"The AI returned an unusable response ({last_err}). Please try again.", status_code=502)


def _call_deepseek(system: str, user: str, api_key: str, model: str, max_tokens: int, temperature: float, response_format_json: bool, timeout: float = 120) -> str:
    import urllib.request
    import json
    
    url = "https://api.deepseek.com/chat/completions"
    payload_dict = {
        "model": model or "deepseek-chat",
        "max_tokens": max_tokens,
        "temperature": temperature,
        "messages": []
    }
    if system:
        payload_dict["messages"].append({"role": "system", "content": system})
    payload_dict["messages"].append({"role": "user", "content": user})
    
    if response_format_json:
        payload_dict["response_format"] = {"type": "json_object"}
        
    payload = json.dumps(payload_dict).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            result = json.loads(resp.read())
            choice = result["choices"][0]
            text = (choice["message"].get("content") or "").strip()
            if not text or choice.get("finish_reason") not in (None, "stop"):  # cut off by the limit, or nothing written
                print(f"[AI] deepseek reply: finish_reason={choice.get('finish_reason')}, {len(text)} characters, "
                      f"usage={result.get('usage')}", flush=True)
            return text
    except urllib.error.HTTPError as http_err:
        raise AIServiceError(_deepseek_friendly_error(http_err), status_code=http_err.code) from None


def _call_openai(system: str, user: str, api_key: str, model: str, max_tokens: int, temperature: float, response_format_json: bool) -> str:
    import urllib.request
    import json
    
    url = "https://api.openai.com/v1/chat/completions"
    payload_dict = {
        "model": model or "gpt-4o",
        "max_tokens": max_tokens,
        "temperature": temperature,
        "messages": []
    }
    if system:
        payload_dict["messages"].append({"role": "system", "content": system})
    payload_dict["messages"].append({"role": "user", "content": user})
    
    if response_format_json:
        payload_dict["response_format"] = {"type": "json_object"}
        
    payload = json.dumps(payload_dict).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read())
            return result["choices"][0]["message"]["content"].strip()
    except urllib.error.HTTPError as http_err:
        body = ""
        try:
            body = http_err.read().decode("utf-8", errors="replace")
            err_data = json.loads(body)
            msg = err_data.get("error", {}).get("message", body)
        except Exception:
            msg = body or str(http_err)
        raise AIServiceError(f"OpenAI API error {http_err.code}: {msg}", status_code=http_err.code) from None


def _call_gemini(system: str, user: str, api_key: str, model: str, max_tokens: int, temperature: float, response_format_json: bool) -> str:
    import urllib.request
    import json
    
    model_name = model or os.environ.get("GEMINI_DEFAULT_MODEL", "gemini-1.5-flash")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
    
    payload_dict = {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": user}]
            }
        ]
    }
    
    if system:
        payload_dict["systemInstruction"] = {
            "parts": [{"text": system}]
        }
        
    generation_config = {
        "temperature": temperature,
        "maxOutputTokens": max_tokens
    }
    if response_format_json:
        generation_config["responseMimeType"] = "application/json"
        
    payload_dict["generationConfig"] = generation_config
    
    payload = json.dumps(payload_dict).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )
    
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read())
            try:
                candidate = result["candidates"][0]
                text = candidate["content"]["parts"][0]["text"].strip()
                return text
            except (KeyError, IndexError):
                raise ValueError(f"Gemini returned an unexpected response structure: {json.dumps(result)}")
    except urllib.error.HTTPError as http_err:
        body = ""
        try:
            body = http_err.read().decode("utf-8", errors="replace")
            err_data = json.loads(body)
            msg = err_data.get("error", {}).get("message", body)
        except Exception:
            msg = body or str(http_err)
        raise AIServiceError(f"Gemini API error {http_err.code}: {msg}", status_code=http_err.code) from None


def _call_claude(system: str, user: str, api_key: str, model: str, max_tokens: int, temperature: float, response_format_json: bool) -> str:
    import urllib.request
    import json

    url = "https://api.anthropic.com/v1/messages"
    prompt_user = user
    if response_format_json and "json" not in prompt_user.lower():
        prompt_user += "\n\nCRITICAL: Return ONLY valid JSON format with no markdown blocks or extra text."

    payload_dict = {
        "model": model or os.environ.get("ANTHROPIC_DEFAULT_MODEL", "claude-sonnet-5"),
        "max_tokens": max_tokens,
        "temperature": temperature,
        "messages": [
            {"role": "user", "content": prompt_user}
        ]
    }
    if system:
        payload_dict["system"] = system

    payload = json.dumps(payload_dict).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read())
            content_blocks = result.get("content", [])
            for block in content_blocks:
                if block.get("type") == "text":
                    return block.get("text", "").strip()
            return ""
    except urllib.error.HTTPError as http_err:
        body = ""
        try:
            body = http_err.read().decode("utf-8", errors="replace")
            err_data = json.loads(body)
            msg = err_data.get("error", {}).get("message", body)
        except Exception:
            msg = body or str(http_err)
        raise AIServiceError(f"Claude API error {http_err.code}: {msg}", status_code=http_err.code) from None

def _filter_answer_bank_by_stage1(ab_rows, stage1_result):
    """Return answer bank rows relevant to the ITT categories found in Stage 1 dissection."""
    if not stage1_result:
        return ab_rows

    # Collect category signals from Stage 1
    signals = set()
    for q in (stage1_result.get("itt_question_responses") or stage1_result.get("itt_questions") or []):
        cat = str(q.get("category") or q.get("section") or "").lower()
        if cat:
            signals.add(cat)
        q_txt = str(q.get("question_text") or "").lower()
        if q_txt:
            signals.add(q_txt)
    for k in ("evaluation_criteria", "evaluation_factors", "criteria"):
        for ec in (stage1_result.get(k) or []):
            if isinstance(ec, dict):
                signals.add(str(ec.get("criterion") or ec.get("name") or "").lower())
            else:
                signals.add(str(ec).lower())

    if not signals:
        return ab_rows  # No filter possible — return all

    # Map well-known Answer Bank categories to ITT signal keywords
    CAT_MAP = {
        "health & safety": {"health", "safety", "h&s", "hse"},
        "social value": {"social", "value", "community", "equality"},
        "quality": {"quality", "iso", "assurance", "management"},
        "methodology": {"methodology", "approach", "technical", "delivery"},
        "experience": {"experience", "case study", "reference", "track record"},
        "team": {"team", "personnel", "staff", "cv", "resource"},
        "pricing": {"price", "cost", "commercial", "fee"},
        "company overview": {"company", "organisation", "background"},
    }

    matched = []
    unmatched = []
    for row in ab_rows:
        cat_key = str(row[0]).lower()
        keywords = CAT_MAP.get(cat_key, {cat_key})
        # Check if any keyword matches a signal or category itself matches
        if any(kw in sig for kw in keywords for sig in signals) or any(sig in cat_key for sig in signals):
            matched.append(row)
        else:
            unmatched.append(row)

    # Always include matched first; pad with unmatched if budget allows
    return matched + unmatched

PAGE_SIZE = 100
API_VERSION = 6  # non-blocking per-portal parallel search with live updates

SEARCH_CACHE: dict[str, tuple[list[dict[str, Any]], dict[str, Any]]] = {}
_JOB_BY_CACHE_KEY: dict[str, str] = {}



DETAIL_FIELDS: tuple[str, ...] = (

    "Description",

    "Procurement Type",

    "Estimated value (EUR)",

    "CPV Codes",

    "Procedure",

    "Contract duration in months or years, including any options and renewals",

    "End of clarification period",

    "Allow suppliers to make an online Expression Of Interest",

    "Contract awarded in Lots",

    "EU funding",

    "Date of Publication/Invitation",

    "TED links for published notices",

)

DETAIL_KEYS = tuple(label_to_key(x) for x in DETAIL_FIELDS)

EXPORT_COLUMNS = [

    "source_label",

    "resource_id",

    "detail_url",

    "title",

    "description",

    "contracting_authority",

    "submission_deadline",

    "estimated_value_eur",

    "cpv_codes",

    "procedure",

    "procurement_type",

    "contract_duration_in_months_or_years_including_any_options_and_renewals",

    "end_of_clarification_period",

    "allow_suppliers_to_make_an_online_expression_of_interest",

    "contract_awarded_in_lots",

    "eu_funding",

    "date_of_publication_invitation",

    "ted_links_for_published_notices",

]

HEADER_LABELS = {

    "source_label": "Source",

    "resource_id": "Reference / Resource ID",

    "detail_url": "Tender URL",

    "title": "Title",

    "description": "Description",

    "contracting_authority": "Contracting authority",

    "submission_deadline": "Submission deadline",

    "estimated_value_eur": "Estimated Value",

    "cpv_codes": "CPV Codes",

    "procedure": "Procedure Type",

    "procurement_type": "Procurement Type",

    "contract_duration_in_months_or_years_including_any_options_and_renewals": "Contract Duration",

    label_to_key("Description"): "Description",

    label_to_key("Procurement Type"): "Procurement Type",

    label_to_key("Estimated value (EUR)"): "Estimated Value",

    label_to_key("CPV Codes"): "CPV Codes",

    label_to_key("Procedure"): "Procedure Type",

    label_to_key("Time-limit for receipt of tenders or requests to participate"): "Tender Receipt Deadline",

    label_to_key("Deadline for dispatching invitations"): "Invitation Dispatch Deadline",

    label_to_key("End of clarification period"): "Clarification Period End",

    label_to_key("Tenders Opening Date"): "Tenders Opening Date",

    label_to_key("Allow suppliers to make an online Expression Of Interest"): "Online Expression Of Interest Allowed",

    label_to_key("Contract awarded in Lots"): "Contract Awarded in Lots",

    label_to_key("Contract duration in months or years, including any options and renewals"): "Contract Duration",

    label_to_key("Validity of Tender in days or months"): "Tender Validity",

    label_to_key("Multiple tenders will be accepted"): "Multiple Tenders Accepted",

    label_to_key("EU funding"): "EU Funding",

    label_to_key("Date of Publication/Invitation"): "Publication/Invitation Date",

    label_to_key("TED links for published notices"): "TED Notice Links",
}


# ── Dynamic non-eTenders document crawler ───────────────────────────────────
def list_non_etenders_documents(source: str, resource_id: str, detail_url: str = "") -> list[dict[str, str]]:
    """The documents of a notice on a non-eTenders portal. The notice address may come from the browser, and every document link comes
    from a web page, so both pass tender_app.url_safety before the server fetches anything (no internal or non-portal addresses)."""
    from tender_app.url_safety import is_public_http_url, trusted_detail_url
    cfg = SOURCES.get(source) or {}
    roots = [cfg.get("site_root"), cfg.get("base_url")]
    if detail_url:
        safe = trusted_detail_url(detail_url, "", roots)
        if not safe:  # the browser's address is not on the portal: use the one we hold for this notice, if any
            try:
                safe = trusted_detail_url("", (_get_tender_details_dict(source, resource_id) or {}).get("detail_url") or "", roots)
            except Exception:
                safe = ""
        detail_url = safe
    docs = _list_non_etenders_documents(source, resource_id, detail_url)
    return [d for d in docs if not str(d.get("doc_id") or "").lower().startswith(("http://", "https://"))
            or is_public_http_url(d.get("doc_id"))]


def _list_non_etenders_documents(source: str, resource_id: str, detail_url: str = "") -> list[dict[str, str]]:
    if (SOURCES.get(source) or {}).get("type") == "contracts_finder":
        from etenders_scraper.sources.contracts_finder import cf_notice_id, fetch_cf_notice_documents
        if not cf_notice_id(detail_url):
            try:
                detail_url = (_get_tender_details_dict(source, resource_id) or {}).get("detail_url") or detail_url
            except Exception:
                pass
        found = fetch_cf_notice_documents(cf_notice_id(detail_url, resource_id))
        # Same shape as the crawler's list: doc_id is the download URL. The buyer's own tender page is listed with
        # the PDF / Word files it links to (Contracts Finder refuses attachment downloads to servers).
        out = [{"doc_id": d["url"], "title": d["filename"], "filename": d["filename"], "url": d["url"], "type": "attachment"}
               for d in found["attachments"]]
        import urllib.parse
        from tender_app.deep_scrape import _fetch_page, EXTRACTABLE_EXTS
        by_name = {o["filename"].lower(): o for o in out}
        for link in found["links"][:3]:
            page = _fetch_page(link["url"], link["title"])
            for href, label in (page.get("links") or [])[:200]:
                base = urllib.parse.unquote(href.split("?")[0].rsplit("/", 1)[-1])
                if not base.lower().endswith(EXTRACTABLE_EXTS):
                    continue
                same = by_name.get(base.lower())
                if same and same["type"] == "attachment":
                    same.update({"doc_id": href, "url": href, "type": "attachment (buyer's copy)"})  # downloadable copy wins
                elif not same:
                    entry = {"doc_id": href, "title": (label or base)[:200], "filename": base, "url": href, "type": "buyer_page_document"}
                    by_name[base.lower()] = entry
                    out.append(entry)
        return out
    if not detail_url:
        try:
            details = _get_tender_details_dict(source, resource_id)
            detail_url = details.get("detail_url") or ""
        except Exception:
            pass
    
    if not detail_url:
        return []

    import urllib.parse
    import requests
    from bs4 import BeautifulSoup

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }

    docs = []
    seen_urls = {detail_url.split("#")[0]}

    try:
        resp = requests.get(detail_url, headers=headers, timeout=12)
        if resp.status_code != 200:
            return []

        soup = BeautifulSoup(resp.text, "html.parser")
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                continue

            resolved_url = urllib.parse.urljoin(detail_url, href)
            clean_url = resolved_url.split("#")[0]
            if clean_url in seen_urls:
                continue

            parsed_sub = urllib.parse.urlparse(clean_url)
            if parsed_sub.scheme not in ("http", "https"):
                continue

            sub_path = parsed_sub.path.lower()
            if any(sub_path.endswith(ext) for ext in (".pdf", ".docx", ".doc", ".txt", ".xlsx", ".zip")):
                seen_urls.add(clean_url)
                filename = clean_url.split("/")[-1] or a.get_text(" ", strip=True) or "document"
                filename = urllib.parse.unquote(filename)
                title = a.get_text(" ", strip=True) or filename
                docs.append({
                    "doc_id": clean_url,
                    "title": title,
                    "filename": filename,
                    "is_direct_url": "1"
                })
                if len(docs) >= 8:
                    break
    except Exception as e:
        print(f"[list_non_etenders_documents] Error: {e}")

    return docs



def _deep_saved_get(username: str, tender_key: str, kind: str, max_age_hours: float | None = None):
    """Saved deep-analysis payload (crawl cache uses username ''), or None."""
    try:
        conn = get_db_connection()
        cur = conn.cursor()
        sql = "SELECT payload FROM deep_saved WHERE username=%s AND tender_key=%s AND kind=%s"
        args: list = [username, tender_key, kind]
        if max_age_hours:
            sql += " AND updated_at > NOW() - (%s * INTERVAL '1 hour')"
            args.append(max_age_hours)
        cur.execute(sql, args)
        row = cur.fetchone()
        cur.close()
        conn.close()
        return json.loads(row[0]) if row else None
    except Exception as e:
        print("deep_saved read failed:", e)
        return None


def _deep_saved_many(cur, username: str, tender_keys: list[str]) -> dict[tuple[str, str], dict]:
    """{(tender_key, "crawl" or "briefing"): payload} for all these tenders in one query. The message centre and the Pipeline
    asked twice for each tracked tender, one connection each time: 3 to 5 s with 29 tracked (live, 29 Dec 2026)."""
    out: dict[tuple[str, str], dict] = {}
    if not tender_keys:
        return out
    cur.execute("SELECT tender_key, kind, payload FROM deep_saved WHERE tender_key = ANY(%s) "
                "AND ((username = '' AND kind = 'crawl') OR (username = %s AND kind = 'briefing'))", (list(tender_keys), username))
    for key, kind, payload in cur.fetchall():
        try:
            out[(key, kind)] = json.loads(payload)
        except (TypeError, ValueError):
            print("deep_saved: unreadable", kind, "for", key)
    return out


def _deep_saved_put(username: str, tender_key: str, kind: str, payload) -> None:
    try:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO deep_saved (username, tender_key, kind, payload) VALUES (%s, %s, %s, %s) "
            "ON CONFLICT (username, tender_key, kind) DO UPDATE SET payload=EXCLUDED.payload, updated_at=CURRENT_TIMESTAMP",
            (username, tender_key, kind, json.dumps(payload, ensure_ascii=False)),
        )
        conn.commit()
        cur.close()
        conn.close()
    except Exception as e:
        print("deep_saved write failed:", e)


def _cf_public_documents(detail_url: str, resource_id: str, max_docs: int = 8) -> list[dict]:
    """Read a Contracts Finder notice's documents (fix plan A2: the EEF brief is a public PDF). Attachments are tried
    on Contracts Finder (often refused to servers); each "Link" (the buyer's own tender page) is read, with the
    PDF / Word files it links to."""
    from etenders_scraper.sources.contracts_finder import cf_notice_id, fetch_cf_notice_documents
    from tender_app.deep_scrape import _doc_text, _fetch, _fetch_document, _fetch_page, EXTRACTABLE_EXTS
    found = fetch_cf_notice_documents(cf_notice_id(detail_url, resource_id))
    docs: list[dict] = []
    for att in found["attachments"][:max_docs]:
        item = {"title": att["filename"], "filename": att["filename"], "url": att["url"], "status": "not_read", "text": ""}
        r = _fetch(att["url"], timeout=25)
        if r is None or r.status_code != 200:
            item["status"] = f"http_{r.status_code}" if r is not None else "unreachable"
        else:
            item["text"] = _doc_text(r.content, att["filename"])
            item["status"] = "read" if item["text"].strip() else "no_text"
        docs.append(item)
    for link in found["links"][:3]:
        page = _fetch_page(link["url"], link["title"])
        if page.get("status") == "read" and page.get("text"):
            docs.append({"title": f"Buyer's tender page: {page.get('page_title') or link['url']}", "filename": "",
                         "url": link["url"], "status": "read", "text": page["text"][:60000]})
        for href, label in (page.get("links") or [])[:200]:
            if len(docs) >= max_docs + 3:
                break
            base = href.lower().split("?")[0].rsplit("/", 1)[-1]
            if base.endswith(EXTRACTABLE_EXTS) and base not in {str(d.get("url") or "").lower().split("?")[0].rsplit("/", 1)[-1] for d in docs}:
                docs.append(_fetch_document(href, label or base))
    return docs


def _custom_deep_scrape(username: str, resource_id: str, progress=None):
    """Deep analysis of a custom tender: there is no portal page to crawl, so it reads the files uploaded to the tender
    (History > Deep analysis said "unknown tender", 8 Dec). Per user, never in the shared crawl cache."""
    import base64 as _b64
    from tender_app import custom_tender as _ct, tender_files as _tf, tender_pack as _tp
    from tender_app.deep_scrape import deep_scrape_tender
    if not username or not resource_id:
        return None
    row = _ct.load(get_db_connection, username, resource_id).get("row") or {}
    docs: list[dict] = []
    read: list[dict] = []
    files: list[tuple[str, bytes]] = []
    for f in _tf.load_files(get_db_connection, username, f"custom:{resource_id}"):
        try:
            files.append((f["filename"], _b64.b64decode(f["content"])))
        except Exception as exc:  # noqa: BLE001
            print(f"[deep] custom file not read {f['filename']}: {exc}")
    # one time limit for the pack, its scanned pages recognised together (live retest 16 Dec: 201 s, one file after
    # another, each with its own limit); a page recognised for Summary earlier is not recognised again
    with _tp.ocr_budget():
        if progress and files:
            progress(f"Reading {len(files)} file{'s' if len(files) != 1 else ''}")
        _tp.recognise_files(files)
        for name, data in files:
            if progress:
                progress(f"Reading {name}")
            try:
                read += [dict(d, _file=name) for d in _tp.read_file(name, data)]
            except Exception as exc:  # noqa: BLE001
                print(f"[deep] custom file not read {name}: {exc}")
    for d in _tp.drop_repeats(_tp.mark_qa(read)):  # a passage given earlier in the pack is not read again
        text = "\n\n".join(c[2] for c in (d.get("chunks") or []) if len(c) > 2 and c[2])
        docs.append({"title": d.get("name") or d["_file"], "filename": d.get("name") or d["_file"], "url": "",
                     "status": "read" if text.strip() else "no_text", "text": text[:60000]})
    pasted = _ct.load(get_db_connection, username, resource_id).get("text") or ""
    if pasted.strip():
        docs.append({"title": "Tender text you pasted", "filename": "Tender text you pasted.txt", "url": "",
                     "status": "read", "text": pasted[:60000]})
    if not docs and not row:
        return None
    return deep_scrape_tender("custom", f"{username}:{resource_id}", "", structured=row, extra_documents=docs,
                              refresh=True, progress=progress)


def _save_deep_history(username: str, source: str, resource_id: str, title: str, result: dict) -> None:
    """A finished Deep analysis goes into History (type "deep") like a Summary or a Clarification analysis, so it can be
    opened again without crawling. Only the latest crawl of a tender is kept: each one replaces the one before."""
    if not username or not resource_id or not isinstance(result, dict):
        return
    if source == "custom" and is_stand_in_title(title):
        try:
            from tender_app import custom_tender as _ct
            title = str((_ct.load(get_db_connection, username, resource_id).get("row") or {}).get("title") or title)
        except Exception:  # noqa: BLE001
            pass
    saved = {**result, "resource_id": resource_id, "cached": False}
    try:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("DELETE FROM analyses WHERE username=%s AND source=%s AND resource_id=%s AND type='deep'",
                    (username, source, resource_id))
        cur.execute(
            "INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (username, source, resource_id, clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK),
             "", "[]", "deep", json.dumps(saved, default=str)))
        conn.commit()
        cur.close()
        conn.close()
    except Exception as exc:  # noqa: BLE001  History is a convenience: the crawl result is still shown
        print("[deep] not saved to History:", exc)


def _run_deep_scrape(source: str, resource_id: str, refresh: bool = False, progress=None, username: str | None = None):
    if source == "custom":
        if username is None:
            try:
                username = session.get("username", "")
            except RuntimeError:
                username = ""
        return _custom_deep_scrape(username, resource_id, progress)
    cfg = SOURCES.get(source)
    if not cfg:
        return None
    # Shared across users and server restarts: a crawl under 6 hours old is reused.
    if not refresh:
        saved = _deep_saved_get("", f"{source}:{resource_id}", "crawl", max_age_hours=6)
        if saved:
            from tender_app.deep_scrape import drop_portal_chrome
            return {**drop_portal_chrome(saved), "cached": True}
    from tender_app.deep_scrape import deep_scrape_tender

    try:
        details = _get_tender_details_dict(source, resource_id) or {}
    except Exception:
        details = {}
    detail_url = details.get("detail_url") or ""
    if not detail_url and cfg.get("type") == "etenders":
        detail_url = f"{cfg['base_url'].rstrip('/')}/{DETAIL_URL_TEMPLATE.format(resource_id=resource_id)}"

    cft_docs: list[dict] = []
    extra_docs: list[dict] = []
    if cfg.get("type") == "etenders":
        try:
            cft_docs = list_cft_documents(cfg["base_url"], resource_id)[:12]
            for d in cft_docs:
                text = fetch_and_extract_text(
                    cfg["base_url"], resource_id, d["doc_id"], d["filename"], max_chars=60000,
                )
                extra_docs.append({
                    "title": d.get("title") or d["filename"], "filename": d["filename"], "url": "",
                    "status": "read" if (text or "").strip() else "no_text", "text": text or "",
                })
        except Exception:
            pass

    if cfg.get("type") == "contracts_finder":
        try:
            extra_docs.extend(_cf_public_documents(detail_url, resource_id))
        except Exception as exc:
            print(f"[deep] Contracts Finder documents failed for {resource_id}: {exc}")

    result = deep_scrape_tender(
        source, resource_id, detail_url,
        structured=details, cft_docs=cft_docs, extra_documents=extra_docs,
        refresh=refresh, progress=progress,
    )
    if result and result.get("ok") and not result.get("cached"):
        _deep_saved_put("", f"{source}:{resource_id}", "crawl", result)
    return result



def _fmt_iso_day(iso: str) -> str:
    """'2026-11-08' -> '08/11/2026' (anything else unchanged)."""
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", str(iso or ""))
    return f"{m.group(3)}/{m.group(2)}/{m.group(1)}" if m else str(iso or "")


def _crawl_fingerprint(res: dict) -> dict:
    return {
        "submission": sorted({d["iso"] for d in (res.get("deadlines") or []) if d.get("kind") == "submission" and d.get("iso")}),
        "forms": sorted(a["url"] for a in (res.get("action_items") or []) if a.get("type") == "form"),
        "documents": sorted(d.get("url", "") for d in (res.get("documents") or [])),
    }


def deep_item_key(label: str) -> str:
    return " ".join(str(label or "").lower().split())[:280]


_DEEP_ALERTS_CACHE: dict[str, tuple[float, list, dict]] = {}
_DEEP_ALERTS_TTL_S = 60.0


def deep_alerts_for_user(username: str) -> tuple[list[dict], dict]:
    """(alerts, progress) for one user's watched/bidding tenders.

    Alerts: changes found by the nightly re-crawl, response forms not yet ticked as done when the
    submission date is within a week, and buyer answers the user flagged as changing a requirement.
    Progress: per tender, how many response steps / documents / forms are ticked.
    """
    alerts: list[dict] = []
    progress: dict[str, dict] = {}
    try:   # a tracked planning lead that has reached a new stage raises its alert here, so it shows with the others (re-test 3 PN3)
        from tender_app import planning_track
        _c = get_db_connection()
        try:
            planning_track.check_tracked(_c, username)
        finally:
            _c.close()
    except Exception as e:  # noqa: BLE001
        print("planning stage check failed:", e)
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT id, tender_key, kind, message FROM deep_alerts WHERE username=%s AND dismissed=FALSE "
                    "ORDER BY created_at DESC LIMIT 50", (username,))
        for aid, tk, kind, msg in cur.fetchall():
            alerts.append({"id": aid, "tender_key": tk, "kind": kind, "message": msg, "severity": "warn", "ref": msg})
        cur.execute("SELECT tender_key, title, submission_deadline FROM pipeline WHERE username=%s "
                    "AND stage IN ('watching','bidding')", (username,))
        tracked = cur.fetchall()
        cur.execute("SELECT tender_key, item_key FROM deep_checklist WHERE username=%s AND done=TRUE", (username,))
        done: dict[str, set] = {}
        for tk, ik in cur.fetchall():
            done.setdefault(tk, set()).add(ik)
        cur.execute("SELECT id, tender_key, question FROM deep_clarifications WHERE username=%s "
                    "AND changes_requirement=TRUE AND acknowledged=FALSE", (username,))
        for cid, tk, q in cur.fetchall():
            alerts.append({"id": None, "clar_id": cid, "tender_key": tk, "kind": "clarification_changes", "severity": "warn",
                           "message": f"A buyer answer changes a requirement: {q[:120]}", "ref": f"clar:{cid}"})
        saved = _deep_saved_many(cur, username, [":".join(parse_tender_key(k)) for k, _t, _d in tracked])
        cur.close()
    finally:
        conn.close()
    today = datetime.now(timezone.utc).date()
    for key, title, deadline in tracked:
        source_id, rid = parse_tender_key(key)
        ck = f"{source_id}:{rid}"
        crawl, briefing = saved.get((ck, "crawl")), saved.get((ck, "briefing"))
        forms = [a for a in (crawl or {}).get("action_items", []) if a.get("type") == "form"]
        keys = {deep_item_key(f"Submit form: {f['url']}") for f in forms}
        an = (briefing or {}).get("analysis") or {}
        for x in an.get("how_to_respond") or []:
            if isinstance(x, dict) and str(x.get("step") or "").strip():
                keys.add(deep_item_key(x["step"]))
        for x in an.get("documents_to_submit") or []:
            if isinstance(x, str) and x.strip():
                keys.add(deep_item_key(x))
        if keys:
            progress[ck] = {"done": len(keys & done.get(ck, set())), "total": len(keys)}
        dd = _parse_deadline_date(deadline or "")
        if not dd:
            continue
        days = (dd - today).days
        if days < 0 or days > 7:
            continue
        for f in forms:
            if deep_item_key(f"Submit form: {f['url']}") in done.get(ck, set()):
                continue
            alerts.append({
                "id": None, "tender_key": ck, "kind": "form_due", "title": title or "", "form_url": f["url"],
                "severity": "red" if days <= 3 else "warn", "days": days,
                "message": f"Response form not marked as done, {days} day(s) to the deadline.",
                "ref": f"{f['url']}|{3 if days <= 3 else 7}",
            })
    return alerts, progress


def send_deep_digests() -> int:
    """One email per user listing tender alerts not yet emailed. A form-due alert is emailed at most twice
    (within 7 days, then within 3 days). Honours the user's email-alert switch. Returns emails sent."""
    from html import escape as _esc
    sent = 0
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("""SELECT DISTINCT p.username, u.email, u.email_alerts_enabled
                       FROM pipeline p JOIN users u ON p.username = u.username
                       WHERE p.stage IN ('watching','bidding')""")
        users = cur.fetchall()
        cur.close()
    finally:
        conn.close()
    try:
        from tender_app.config import get_app_base_url
        base_url = get_app_base_url()
    except Exception:
        base_url = "http://localhost:8092"
    for username, email, enabled in users:
        target = (email or username or "").strip()
        if "@" not in target or (enabled is not None and not enabled):
            continue
        try:
            alerts, _ = deep_alerts_for_user(username)
            if not alerts:
                continue
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT tender_key, kind, ref FROM deep_alert_sent WHERE username=%s", (username,))
                already = {(a, b, c) for a, b, c in cur.fetchall()}
                cur.execute("SELECT tender_key, title FROM pipeline WHERE username=%s", (username,))
                titles = {}
                for tk, title in cur.fetchall():
                    sid, rid = parse_tender_key(tk)
                    titles[f"{sid}:{rid}"] = title or tk
                cur.close()
            finally:
                conn.close()
            fresh = []
            for a in alerts:
                sid, rid = parse_tender_key(a["tender_key"])
                ck = f"{sid}:{rid}"
                if (ck, a["kind"], a["ref"]) in already:
                    continue
                fresh.append((ck, a))
            if not fresh:
                continue
            rows = "".join(
                f"<tr><td style='padding:10px 0;border-bottom:1px solid #e5e7eb'><b>{_esc(titles.get(ck) or a.get('title') or ck)}</b><br>"
                f"<span style='color:{'#b91c1c' if a.get('severity') == 'red' else '#92400e'}'>{_esc(a['message'])}</span></td></tr>"
                for ck, a in fresh)
            html_body = (f"<div style='font-family:Arial,sans-serif;max-width:560px;margin:auto'><h2 style='color:#0f766e'>Tenders you are tracking need attention</h2>"
                         f"<table style='width:100%;border-collapse:collapse'>{rows}</table>"
                         f"<p><a href='{_esc(base_url)}' style='background:#0f766e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none'>Open TenderFlow</a></p>"
                         f"<p style='font-size:12px;color:#6b7280'>Open a tender and choose Deep analysis to see the details. "
                         f"You can switch these emails off in your profile settings.</p></div>")
            pause_url = None
            try:
                import urllib.parse as _up
                from tender_app.email_svc import alert_pref_token
                pause_url = f"{base_url}/api/alerts/preference?cadence=off&user={_up.quote(target)}&token={alert_pref_token(target)}"
            except Exception:
                pass
            subject = f"⚠️ TenderFlow: {len(fresh)} tender alert{'s' if len(fresh) != 1 else ''} to check"
            if _send_smtp_email(target, subject, html_body, list_unsubscribe_url=pause_url):
                sent += 1
                conn = get_db_connection()
                try:
                    cur = conn.cursor()
                    for ck, a in fresh:
                        cur.execute("INSERT INTO deep_alert_sent (username, tender_key, kind, ref) VALUES (%s,%s,%s,%s) "
                                    "ON CONFLICT DO NOTHING", (username, ck, a["kind"], a["ref"]))
                    conn.commit()
                    cur.close()
                finally:
                    conn.close()
        except Exception as exc:
            print(f"[DeepWatch] digest failed for {username}: {exc}")
    return sent


_DEEP_WATCH_LAST = 0.0


def deep_watch_scan(max_tenders: int = 40, min_interval_hours: float = 20) -> int:
    """Re-crawl tenders people are watching or bidding on and raise an in-app alert when a submission
    date, a response form or the document list changed since the last crawl. Never sends email.
    Returns the number of alerts created."""
    global _DEEP_WATCH_LAST
    if time.time() - _DEEP_WATCH_LAST < min_interval_hours * 3600:
        return 0
    _DEEP_WATCH_LAST = time.time()
    created = 0
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT tender_key, username FROM pipeline WHERE stage IN ('watching','bidding') ORDER BY updated_at DESC")
        watchers: dict[str, list[str]] = {}
        for key, user in cur.fetchall():
            watchers.setdefault(key, []).append(user)
        for key in list(watchers)[:max_tenders]:
            source_id, rid = parse_tender_key(key)
            ck = f"{source_id}:{rid}"
            prev = _deep_saved_get("", ck, "crawl")
            try:
                new = _run_deep_scrape(source_id, rid, True)
            except Exception as exc:
                print(f"[DeepWatch] crawl failed for {ck}: {exc}")
                continue
            if not prev or not new or not new.get("ok"):
                continue
            a, b = _crawl_fingerprint(prev), _crawl_fingerprint(new)
            msgs = []
            # A deadline change is alerted only when two scans in a row agree on the new dates, measured
            # against the last dates we alerted on (or first saw). One odd crawl no longer raises a
            # "date changed" alert that flips back the next day (fix plan E1/E3).
            confirmed = _deep_saved_get("", ck, "watch_confirmed")
            if not isinstance(confirmed, dict) or "submission" not in confirmed:
                # First scan under these rules: older saved crawls classified page dates differently, so
                # the baseline is today's crawl rather than the old one (avoids a burst of false alerts).
                confirmed = {"submission": b["submission"]}
                _deep_saved_put("", ck, "watch_confirmed", confirmed)
            pending = _deep_saved_get("", ck, "watch_pending") or {}
            if b["submission"] and b["submission"] != confirmed["submission"]:
                if pending.get("submission") == b["submission"]:
                    msgs.append(("deadline_changed", "The submission date changed: was "
                                 + (", ".join(_fmt_iso_day(d) for d in confirmed["submission"]) or "not stated")
                                 + ", now " + ", ".join(_fmt_iso_day(d) for d in b["submission"]) + "."))
                    _deep_saved_put("", ck, "watch_confirmed", {"submission": b["submission"]})
                    _deep_saved_put("", ck, "watch_pending", {})
                else:
                    _deep_saved_put("", ck, "watch_pending", {"submission": b["submission"]})
            elif pending:
                _deep_saved_put("", ck, "watch_pending", {})
            for u in sorted(set(b["forms"]) - set(a["forms"])):
                msgs.append(("new_form", f"A new response form was added: {u}"))
            if len(b["documents"]) > len(a["documents"]):
                msgs.append(("new_document", f"{len(b['documents']) - len(a['documents'])} new document(s) were added to the notice."))
            for kind, msg in msgs:
                for user in watchers[key]:
                    cur.execute(
                        "INSERT INTO deep_alerts (username, tender_key, kind, message) VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                        (user, ck, kind, msg),
                    )
                    created += cur.rowcount or 0
            conn.commit()
    except Exception as exc:
        print("[DeepWatch] scan failed:", exc)
    finally:
        try:
            conn.close()
        except Exception:
            pass
    print(f"[DeepWatch] scan done, {created} alert(s)")
    return created


def deep_crawl_context(source: str, resource_id: str, max_chars: int = 60000) -> tuple[str, str]:
    """Text block from the deep crawl for the AI features: response requirements first, then the crawled text.

    Returns (block, label). Never raises: a failed crawl just yields an empty block so callers keep working.
    """
    try:
        scrape = _run_deep_scrape(source, resource_id, False)
    except Exception as exc:
        print(f"[deep_crawl_context] crawl failed for {source}/{resource_id}: {exc}")
        return "", ""
    if not scrape:
        return "", ""
    parts = ["=== RESPONSE REQUIREMENTS (found by crawling the notice, its linked pages and documents) ==="]
    for a in scrape.get("action_items") or []:
        kind = "RESPONSE FORM" if a.get("type") == "form" else "EXTERNAL PORTAL"
        parts.append(f"{kind}: {a['url']}")
        if a.get("context"):
            parts.append(f"  Notice wording: {a['context']}")
        form = a.get("form") or {}
        if form.get("readable"):
            parts.append("  Form questions:")
            for i, q in enumerate(form.get("questions") or [], 1):
                opts = f" Options: {' / '.join(q['options'])}." if q.get("options") else ""
                req = " (required)" if q.get("required") else ""
                parts.append(f"   {i}. {q['title']}{req} [{q.get('type')}].{opts}")
        elif a.get("type") == "form":
            parts.append("  Form questions could not be read automatically.")
    for d in scrape.get("deadlines") or []:
        parts.append(f"DATE: {d['date']} - {d['context']}")
    for ins in scrape.get("instructions") or []:
        parts.append(f"INSTRUCTION ({ins['found_in']}): {ins['text']}")
    if scrape.get("emails"):
        parts.append("CONTACT EMAILS: " + ", ".join(scrape["emails"]))
    for d in scrape.get("documents_unread") or []:
        parts.append(f"DOCUMENT NOT READ: {d.get('title')} {d.get('url')}")
    if scrape.get("full_text"):
        parts.append("\n=== FULL CRAWLED TEXT ===\n" + scrape["full_text"])
    return "\n".join(parts)[:max_chars], "Deep crawl of notice, linked pages and documents"



TENDER_TEXT_LIMIT = 300_000  # characters of tender text given to the model (about 75,000 tokens)

_DOC_BROWSER_HEADERS = {"User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                                       "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")}


def gather_tender_pack(source: str, resource_id: str, detail_url: str) -> tuple[list[dict], dict | None] | None:
    """The notice and every published tender document, read page by page (Find a Tender and Contracts Finder).
    Returns (documents, find_tender_pack), or None for other portals and when Find a Tender's record cannot be had."""
    from tender_app import tender_pack
    cfg = (SOURCES.get(source) or {}) if source else {}
    if not resource_id:
        return None
    if source == "find_tender":
        pack = tender_pack.collect_find_tender(resource_id)
        if not pack:
            return None
        notice = tender_pack.notice_doc("Find a Tender notice", "\n\n".join(
            x for x in (tender_pack.facts_block(pack["facts"]), pack.get("history") or "") if x))
        return [notice] + [dict(d) for d in pack["documents"]], pack
    if cfg.get("type") != "contracts_finder":
        return None
    import requests
    from tender_app.url_safety import is_public_http_url
    documents: list[dict] = []
    for doc in list_non_etenders_documents(source, resource_id, detail_url):
        name = doc.get("filename") or doc.get("title") or "document"
        try:
            response = requests.get(doc["doc_id"], headers=_DOC_BROWSER_HEADERS, timeout=30)
            if response.status_code != 200 or not is_public_http_url(response.url):
                documents.append(tender_pack.not_read(name, "The portal did not let it be downloaded"))
            elif len(response.content) > tender_pack.MAX_FILE_BYTES:
                documents.append(tender_pack.not_read(name, "File is too large"))
            else:
                documents.extend(tender_pack.read_file(name, response.content))
        except Exception as exc:  # noqa: BLE001
            print(f"Failed to auto-download document {doc.get('doc_id')}: {exc}")
            documents.append(tender_pack.not_read(name, "Download failed"))
    notice_text = scrape_tender_url_text(detail_url, max_chars=30000) if detail_url else ""
    return [tender_pack.notice_doc("Contracts Finder notice", notice_text)] + documents, None


def fetch_tender_documents_and_extract(source: str, resource_id: str, detail_url: str, max_chars: int = 120000,
                                       uploads: list[tuple[str, bytes]] | None = None,
                                       report: dict | None = None,
                                       pasted_text: str = "") -> tuple[str, list[str], list[dict[str, str]]]:
    """Retrieve all available documents from the portal, add the user's uploads and extract text content.
    Returns (combined_text, list_of_filenames, list_of_docs_meta). For Find a Tender and Contracts Finder, ``report``
    is filled with the "Documents read" view of the pack; for a custom tender, with the user's own text and files.
    """
    from tender_app import tender_pack
    cfg = SOURCES.get(source) if source else None
    uploaded: list[dict] = []
    with tender_pack.ocr_budget():  # one time limit for the uploads and the portal's documents together
        # the scanned pages of all the uploads are recognised together, not one file after another
        uploaded.extend(tender_pack.read_files(list(uploads or [])))
        tender_pack.mark_qa(uploaded)  # the buyer's clarification log, downloaded from the portal by the user
        uploaded = tender_pack.pasted_documents(pasted_text) + uploaded
        gathered = None if source == "custom" else gather_tender_pack(source, resource_id, detail_url)
    if source == "custom":
        uploaded = tender_pack.drop_repeats(uploaded)  # a passage given earlier in the pack is not read again
        # A custom tender (pasted or uploaded): its own documents, said as such (spec N4), checked like a pack (C2)
        if report is not None:
            report.update(tender_pack.own_view(uploaded))
            report["_documents"] = uploaded
        names = [d["name"] for d in uploaded if d["status"] != "not_read"]
        return tender_pack.render(uploaded, budget=TENDER_TEXT_LIMIT - 5_000), names, []
    if gathered:
        documents, pack = gathered
        tender_pack.mark_qa(documents)  # a clarification log among the portal's own files (Contracts Finder too)
        documents = tender_pack.drop_repeats(documents + uploaded)  # copies: the downloaded pack may be cached
        has_pack = tender_pack.view(documents, pack)["status"] == "documents"
        crawl_block, crawl_label = deep_crawl_context(source, resource_id, max_chars=8000 if has_pack else 60000)
        if has_pack:  # the crawler cannot fetch Find a Tender attachments; they were read above
            crawl_block = "\n".join(line for line in crawl_block.split("\n")
                                    if not (line.startswith("DOCUMENT NOT READ") and "/Notice/Attachment/" in line))
        body = tender_pack.render(documents, budget=TENDER_TEXT_LIMIT - 5_000 - len(crawl_block))
        names = [d["name"] for d in documents if d["status"] != "not_read"]
        if crawl_block:
            names.append(crawl_label)
        if report is not None:
            report.update(tender_pack.view(documents, pack))
            # for the fact sheet and the "already answered?" check (Clarification spec, batch C2); never saved
            report["_documents"] = documents
            report["_facts"] = (pack or {}).get("facts") or {}
            report["_crawl"] = crawl_block  # the notice's linked pages: read with the first slice of the pack
        return f"{crawl_block}\n\n{body}".strip(), names, []

    uploaded = tender_pack.drop_repeats(uploaded)
    uploaded_text = tender_pack.render(uploaded, budget=150_000)
    uploaded_names = [d["name"] for d in uploaded if d["status"] != "not_read"]
    if report is not None and uploaded:
        report["_documents"] = uploaded  # the user's own pack: checked for answers like a downloaded one
    if not cfg or not resource_id:
        return uploaded_text, uploaded_names, []

    doc_text = ""
    doc_names = []
    docs_meta = []

    if cfg.get("type") == "etenders":
        docs = list_cft_documents(cfg["base_url"], resource_id)
        docs_meta = docs
        for doc in docs:
            text = fetch_and_extract_text(
                cfg["base_url"], resource_id, doc["doc_id"], doc["filename"],
                max_chars=max_chars,
            )
            if text.strip():
                doc_names.append(doc["title"] or doc["filename"])
                doc_text += f"\n\n=== Document: {doc['title']} ===\n{text}"
    elif cfg.get("type") == "bravo":
        from etenders_scraper.sources.bravo_search import fetch_bravo_details
        site_root = cfg.get("site_root", "https://www.sell2wales.gov.wales")
        bravo_detail = fetch_bravo_details(source, resource_id, site_root=site_root)
        if bravo_detail and bravo_detail.get("full_text"):
            doc_names.append(f"Notice Details ({cfg.get('label', 'Sell2Wales')})")
            formatted = f"=== Notice Metadata & Details ===\n"
            formatted += f"Title: {bravo_detail.get('title')}\n"
            formatted += f"Authority: {bravo_detail.get('contracting_authority')} ({bravo_detail.get('contact_email')})\n"
            formatted += f"Deadlines: Submission={bravo_detail.get('submission_deadline')} | Clarification={bravo_detail.get('clarification_deadline')} | Award={bravo_detail.get('award_date')}\n"
            formatted += f"Value: {bravo_detail.get('estimated_value_eur')}\n"
            formatted += f"Procedure: {bravo_detail.get('procedure')} (Framework: {bravo_detail.get('is_framework')})\n\n"
            if bravo_detail.get("procurement_description"):
                formatted += f"--- Procurement Scope & Description ---\n{bravo_detail['procurement_description']}\n\n"
            if bravo_detail.get("lots_breakdown"):
                formatted += f"--- Lots Breakdown & Award Criteria ---\n{bravo_detail['lots_breakdown']}\n\n"
            if bravo_detail.get("submission_instructions"):
                formatted += f"--- Submission Instructions & Portal Details ---\n{bravo_detail['submission_instructions']}\n\n"
            formatted += f"--- Complete Notice Text ---\n{bravo_detail['full_text']}"
            doc_text += f"\n\n{formatted}"

        # Also list and crawl any linked PDFs or attachments
        docs = list_non_etenders_documents(source, resource_id, detail_url)
        docs_meta = docs
        for doc in docs:
            doc_url = doc["doc_id"]
            import requests
            try:
                headers = {
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/124.0.0.0 Safari/537.36"
                    ),
                }
                sub_resp = requests.get(doc_url, headers=headers, timeout=15)
                if sub_resp.status_code == 200:
                    text = _extract_bytes(sub_resp.content, doc["filename"], max_chars=max_chars)
                    if text.strip():
                        doc_names.append(doc["title"] or doc["filename"])
                        doc_text += f"\n\n=== Document: {doc['title']} ===\n{text}"
            except Exception as e:
                print(f"Failed to auto-download document {doc_url}: {e}")
    else:
        # Non-etenders portals: dynamically crawl linked PDFs and docx
        docs = list_non_etenders_documents(source, resource_id, detail_url)
        docs_meta = docs
        for doc in docs:
            doc_url = doc["doc_id"]
            import requests
            try:
                headers = {
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/124.0.0.0 Safari/537.36"
                    ),
                }
                sub_resp = requests.get(doc_url, headers=headers, timeout=15)
                if sub_resp.status_code == 200:
                    text = _extract_bytes(sub_resp.content, doc["filename"], max_chars=max_chars)
                    if text.strip():
                        doc_names.append(doc["title"] or doc["filename"])
                        doc_text += f"\n\n=== Document: {doc['title']} ===\n{text}"
            except Exception as e:
                print(f"Failed to auto-download document {doc_url}: {e}")

    # Fallback to notice page scraping if no documents were extracted
    if not doc_text and detail_url:
        url_text = scrape_tender_url_text(detail_url, max_chars=max_chars)
        if url_text.strip():
            doc_names.append(f"Tender Notice Page ({detail_url})")
            doc_text += f"\n\n=== Tender Notice Page ===\n{url_text}"

    # Deep crawl (response forms, portals, deadlines, every linked page/document). Placed first so
    # callers that truncate the text never cut the response requirements.
    crawl_block, crawl_label = deep_crawl_context(source, resource_id)
    if crawl_block:
        doc_text = f"{crawl_block}\n\n{doc_text}"
        doc_names.append(crawl_label)

    if uploaded_text:  # first, so that a caller who trims the text never loses what the user supplied
        doc_text = f"{uploaded_text}\n\n{doc_text}"
        doc_names = uploaded_names + doc_names

    return doc_text, doc_names, docs_meta


# ── URL scraping helper ─────────────────────────────────────────────────────
def scrape_tender_url_text(url: str, max_chars: int = 8000) -> str:
    """Fetch a tender notice URL, crawl up to 3 relevant sub-links or documents,
    and return the combined plain-text content.
    """
    if not url:
        return ""
    
    import urllib.parse
    import re
    import requests
    from bs4 import BeautifulSoup
    from etenders_scraper.cft_documents import _extract_bytes

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9",
    }
    
    try:
        # Fetch primary page
        resp = requests.get(url, headers=headers, timeout=15)
        resp.raise_for_status()
        
        # Check if primary page is binary (like directly linking to a PDF)
        content_type = resp.headers.get("Content-Type", "").lower()
        if "html" not in content_type:
            # It's a direct PDF or doc
            filename = url.split("/")[-1] or "document"
            text = _extract_bytes(resp.content, filename, max_chars=max_chars)
            return text
            
        soup = BeautifulSoup(resp.text, "html.parser")
        
        # Remove scripts, styles, metadata
        for tag in soup(["script", "style", "noscript", "head", "iframe"]):
            tag.decompose()
            
        primary_text = soup.get_text(separator="\n", strip=True)
        primary_text = re.sub(r"\n{3,}", "\n\n", primary_text)
        
        results = [f"=== Primary Notice Page: {url} ===\n{primary_text}"]
        
        # Find all links to crawl
        links_to_crawl = []
        seen_urls = {url.split("#")[0]}
        
        # Parse host of primary URL to prioritize same-domain links
        parsed_primary = urllib.parse.urlparse(url)
        primary_host = parsed_primary.netloc.lower()
        
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                continue
                
            resolved_url = urllib.parse.urljoin(url, href)
            clean_url = resolved_url.split("#")[0]
            if clean_url in seen_urls:
                continue
            
            parsed_sub = urllib.parse.urlparse(clean_url)
            if parsed_sub.scheme not in ("http", "https"):
                continue
                
            sub_host = parsed_sub.netloc.lower()
            sub_path = parsed_sub.path.lower()
            sub_query = parsed_sub.query.lower()
            
            # Exclude known external non-procurement domains
            exclude_domains = ("twitter.com", "facebook.com", "linkedin.com", "youtube.com", 
                               "google.com", "instagram.com", "t.co", "youtu.be", "pinterest.com")
            if any(domain in sub_host for domain in exclude_domains):
                continue
                
            # Filter for relevance
            is_relevant = False
            
            # 1. Same host is highly relevant (likely sub-pages or direct document downloads)
            if sub_host == primary_host:
                # Still check if it looks like a junk link (login, cookie policies, help)
                junk_keywords = ("/login", "/register", "/signin", "/help", "/cookie", "/privacy", "/terms")
                if not any(kw in sub_path for kw in junk_keywords):
                    is_relevant = True
                    
            # 2. Known procurement portals are highly relevant
            procurement_domains = ("find-tender.service.gov.uk", "contractsfinder.service.gov.uk", 
                                   "sell2wales.gov.wales", "publiccontractsscotland.gov.uk", 
                                   "etenders.gov.ie", "etendersni.gov.uk", "eu-supply.com", "proactis")
            if any(domain in sub_host for domain in procurement_domains):
                is_relevant = True
                
            # 3. Path keywords indicating specs or docs
            spec_keywords = ("tender", "opportunity", "notice", "contract", "document", 
                             "attachment", "specification", "spec", "guidance", "itt", "rfp", "download", "cft")
            if any(kw in sub_path or kw in sub_query for kw in spec_keywords):
                is_relevant = True
                
            # 4. Extension checks
            if any(sub_path.endswith(ext) for ext in (".pdf", ".docx", ".doc", ".txt", ".xlsx", ".zip")):
                is_relevant = True
                
            if is_relevant:
                seen_urls.add(clean_url)
                link_text = a.get_text(" ", strip=True) or "Linked Document"
                links_to_crawl.append((clean_url, link_text))
                if len(links_to_crawl) >= 3: # Limit to 3 relevant links to keep it fast
                    break
                    
        # Crawl the sub-links
        for sub_url, link_label in links_to_crawl:
            try:
                sub_resp = requests.get(sub_url, headers=headers, timeout=8)
                sub_resp.raise_for_status()
                
                sub_ct = sub_resp.headers.get("Content-Type", "").lower()
                if "html" not in sub_ct:
                    # Parse binary file
                    filename = sub_url.split("/")[-1] or link_label or "document"
                    # Add extensions if missing based on content-type
                    if "." not in filename:
                        if "pdf" in sub_ct:
                            filename += ".pdf"
                        elif "word" in sub_ct or "docx" in sub_ct:
                            filename += ".docx"
                    sub_text = _extract_bytes(sub_resp.content, filename, max_chars=40000)
                    if sub_text.strip():
                        results.append(f"\n=== Linked Document: {link_label} ({sub_url}) ===\n{sub_text}")
                else:
                    # HTML sub-page
                    sub_soup = BeautifulSoup(sub_resp.text, "html.parser")
                    for tag in sub_soup(["script", "style", "noscript", "head", "iframe"]):
                        tag.decompose()
                    sub_text = sub_soup.get_text(separator="\n", strip=True)
                    sub_text = re.sub(r"\n{3,}", "\n\n", sub_text)
                    if sub_text.strip():
                        results.append(f"\n=== Linked Page: {link_label} ({sub_url}) ===\n{sub_text}")
            except Exception as e:
                print(f"[scrape_tender_url_text] Failed to crawl sub-link {sub_url}: {e}")
                
        combined_text = "\n\n".join(results)
        return combined_text[:max_chars]
        
    except Exception as exc:
        print(f"[scrape_tender_url_text] Failed to scrape {url}: {exc}")
        return ""


# TF-R4 F3: the stand-ins used when a portal does not answer. A tender is never saved under one when its real title is known.
_STAND_IN_TITLE_RE = re.compile(r"^(?:Find a Tender Notice|Contracts Finder Notice|ProContract Opportunity|Tender) #\S+$", re.I)


# Live test 14 Dec: a reopened bid was headed with the bare notice ID ("ocds-h6vhtk-0571d2", "041234-2026"). A single
# word with digits in it is an ID, not a tender's name.
_BARE_NOTICE_ID_RE = re.compile(r"^(?=\S*\d{3})[A-Za-z0-9][\w./:-]*$")


def is_stand_in_title(title, resource_id=None) -> bool:
    text = str(title or "").strip()
    if not text or _STAND_IN_TITLE_RE.match(text) or _BARE_NOTICE_ID_RE.match(text):
        return True
    return bool(resource_id) and text.lower() == str(resource_id).strip().lower()


def real_tender_title(source, resource_id, title, ask_portal: bool = True) -> str:
    """`title`, or, when it is empty or a stand-in, the notice's real title: the stored row first, then the portal."""
    if not is_stand_in_title(title, resource_id) or not resource_id:
        return title
    try:
        row = _find_tender_in_cache(str(source or ""), str(resource_id))
        if row and not is_stand_in_title(row.get("title")):
            return str(row.get("title"))
        if ask_portal and source in SOURCES:
            details = _get_tender_details_dict(str(source), str(resource_id)) or {}
            if not details.get("_stub") and not is_stand_in_title(details.get("title")):
                return str(details.get("title"))
    except Exception as exc:  # the title is a nicety: never fail a save for it
        print(f"[title] could not look up {source}:{resource_id}: {exc}")
    return title


def _find_tender_in_cache(source: str, resource_id: str) -> dict[str, Any] | None:
    # 1. Search in SEARCH_CACHE
    for cache_key, (rows, meta) in SEARCH_CACHE.items():
        for row in rows:
            if (row.get("resource_id") == resource_id or row.get("ocid") == resource_id or row.get("id") == resource_id) and (not source or row.get("source") == source):
                return row
                
    # 2. Search in progressive search jobs
    from etenders_scraper.sources.progressive_search import _JOBS, _JOBS_LOCK
    with _JOBS_LOCK:
        for job in list(_JOBS.values()):
            with job.lock:
                for row in job.rows:
                    if (row.get("resource_id") == resource_id or row.get("ocid") == resource_id or row.get("id") == resource_id) and (not source or row.get("source") == source):
                        return row

    # 3. Search database tenders_master
    try:
        conn = get_db_connection()
        cur = conn.cursor()
        ph = "%s"
        cur.execute(
            f"SELECT raw_json FROM tenders_master WHERE id={ph} OR id={ph} OR id LIKE {ph} LIMIT 1",
            (resource_id, f"{source}:{resource_id}", f"%{resource_id}%")
        )
        row = cur.fetchone()
        cur.close()
        conn.close()
        if row and row[0]:
            try:
                parsed = json.loads(row[0])
                if parsed and isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass
    except Exception as ex:
        pass

    # 4. Search database contract_awards if it's an award notice
    raw_str = str(resource_id or "")
    if "award_" in raw_str.lower() or source in {"award", "awards"}:
        try:
            aid_part = raw_str.lower().split("award_")[-1].split(":")[0]
            if aid_part.isdigit():
                aid = int(aid_part)
                conn = get_db_connection()
                cur = conn.cursor()
                ph = "%s"
                cur.execute(
                    f"""
                    SELECT id, supplier_name, authority_name, tender_title, cpv_code, cpv_description,
                           contract_value, currency, date_signed, contract_duration, procurement_type,
                           notice_type, source_portal, notice_url
                    FROM contract_awards
                    WHERE id = {ph}
                    LIMIT 1
                    """,
                    (aid,)
                )
                ar = cur.fetchone()
                cur.close()
                conn.close()
                if ar:
                    aid, sname, aname, ttitle, ccode, cdesc, cval, curr, dsigned, cdur, ptype, ntype, sportal, nurl = ar
                    src_id = "find_tender"
                    if sportal:
                        s_lower = sportal.lower()
                        if "scotland" in s_lower or "pcs" in s_lower:
                            src_id = "pcs"
                        elif "wales" in s_lower:
                            src_id = "sell2wales"
                        elif "ni" in s_lower:
                            src_id = "etenders_ni"
                        elif "ireland" in s_lower or "ie" in s_lower:
                            src_id = "etenders_ie"
                        elif "contract" in s_lower and "finder" in s_lower:
                            src_id = "contracts_finder"

                    desc = cdesc or ""
                    if desc.strip().lower() in ("not available", "n/a", "none", "public sector contract"):
                        desc = ""
                    if sname:
                        desc = f"Awarded supplier: {sname}. {desc}".strip()
                    val_str = f"£{float(cval):,.0f}" if cval else ""
                    return {
                        "id": f"award_{aid}",
                        "resource_id": f"award_{aid}",
                        "title": ttitle or f"Contract Award to {sname or 'Supplier'}",
                        "contracting_authority": aname or "Public Authority",
                        "authority_name": aname or "Public Authority",
                        "supplier_name": sname or "",
                        "awarded_supplier": sname or "",
                        "awarded_to": sname or "",
                        "winner": sname or "",
                        "description": desc,
                        "status": "Awarded",
                        "notice_type": ntype or "Contract Award",
                        "source": src_id,
                        "source_label": sportal or "Find a Tender",
                        "source_portal": sportal or "Find a Tender",
                        "detail_url": nurl or "",
                        "contract_value": val_str,
                        "estimated_value_eur": val_str,
                        "date_signed": dsigned or "",
                        "award_date": dsigned or "",
                        "date_published": dsigned or "",
                        "cpv_codes": ccode or "",
                        "contract_duration": cdur or "",
                        "contract_duration_in_months_or_years_including_any_options_and_renewals": cdur or "",
                        "procurement_route": ptype or "Open competition",
                        "procurement_type": ptype or "Open competition",
                    }
        except Exception:
            pass

    return None


def _detail_from_cached_row(row: dict[str, Any], resource_id: str) -> dict[str, Any]:
    res = dict(row)
    res.update({
        "resource_id": resource_id,
        "title": row.get("title", ""),
        "description": row.get("description", ""),
        "estimated_value_eur": row.get("estimated_value_eur", row.get("value", "")),
        "cpv_codes": row.get("cpv_codes", ""),
        "procedure": row.get("procedure", ""),
        "procurement_type": row.get("procurement_type", ""),
        "submission_deadline": row.get("submission_deadline", row.get("closing_date", "")),
        "contract_duration_in_months_or_years_including_any_options_and_renewals": row.get(
            "contract_duration_in_months_or_years_including_any_options_and_renewals", ""
        ),
        "end_of_clarification_period": row.get("end_of_clarification_period", ""),
        "allow_suppliers_to_make_an_online_expression_of_interest": row.get(
            "allow_suppliers_to_make_an_online_expression_of_interest", ""
        ),
        "contract_awarded_in_lots": row.get("contract_awarded_in_lots", ""),
        "eu_funding": row.get("eu_funding", ""),
        "date_of_publication_invitation": row.get("date_published", row.get("date_of_publication_invitation", row.get("published_date", ""))),
        "ted_links_for_published_notices": row.get("ted_links_for_published_notices", ""),
        "detail_url": row.get("detail_url", row.get("url", row.get("link", ""))),
        "contracting_authority": row.get("contracting_authority", row.get("authority", "")),
    })
    # Rows saved with /Notice/<procurement id> point at "Page not found"
    res["detail_url"] = str(res["detail_url"] or "").replace("find-tender.service.gov.uk/Notice/ocds-",
                                                         "find-tender.service.gov.uk/procurement/ocds-")
    return res


def _get_tender_details_dict(source: str, resource_id: str, bypass_cache: bool = False) -> dict:
    cfg = SOURCES.get(source)
    if not cfg:
      return {"error": "unknown source"}

    # 1. Check cache first for all source types
    # The stored row is only ever a fallback (each branch tries the portal first), so it is loaded on a refresh too:
    # without it a failed Contracts Finder lookup returned a stand-in that replaced the real title in the bid.
    cached_row = _find_tender_in_cache(source, resource_id)
    cached_detail = None
    if cached_row:
      cached_detail = _detail_from_cached_row(cached_row, resource_id)
      cached_detail["source"] = source
      cached_detail["source_label"] = cfg["label"]
      cached_detail["_from_stored_row"] = True   # the portal's own answer is not this: the details cache skips it

    if cfg["type"] == "etenders":
        detail_url = (
            f"{cfg['base_url'].rstrip('/')}/"
            f"{DETAIL_URL_TEMPLATE.format(resource_id=resource_id)}"
        )
        try:
            scraper = EtendersScraper(delay_seconds=0.5, base_url=cfg["base_url"])
            html = scraper.client.get(detail_url)
            filtered = _extract_required_fields(html)
            filtered["resource_id"] = resource_id
            filtered["detail_url"] = detail_url
            filtered["source"] = source
            filtered["source_label"] = cfg["label"]
            return filtered
        except Exception:
            if cached_detail:
                return cached_detail
            return {
                "source": source,
                "source_label": cfg["label"],
                "resource_id": resource_id,
                "title": f"Tender #{resource_id}",
                "description": f"Ireland eTenders public procurement notice #{resource_id}.",
                "_stub": True,  # a stand-in: the portal did not answer
                "detail_url": detail_url,
                "procedure": "Open Procedure",
                "procurement_type": "Services",
            }

    elif cfg["type"] == "find_tender":
        from etenders_scraper.sources.find_tender import fetch_find_tender_details
        detail = fetch_find_tender_details(resource_id)
        if not detail:
            if cached_detail:
                return cached_detail
            return {
                "source": source,
                "source_label": cfg["label"],
                "resource_id": resource_id,
                "title": f"Find a Tender Notice #{resource_id}",
                "description": f"UK public procurement notice #{resource_id}.",
                "_stub": True,  # a stand-in: the portal did not answer
                "detail_url": tender_pack_notice_url(resource_id),
                "procedure": "Open Procedure",
            }
        detail["source"] = source
        detail["source_label"] = cfg["label"]
        return detail

    elif cfg["type"] == "contracts_finder":
        from etenders_scraper.sources.contracts_finder import fetch_contracts_finder_details
        detail = fetch_contracts_finder_details(resource_id, (cached_detail or {}).get("detail_url", ""))
        if not detail:
            if cached_detail:
                return cached_detail
            return {
                "source": source,
                "source_label": cfg["label"],
                "resource_id": resource_id,
                "title": f"Contracts Finder Notice #{resource_id}",
                "description": f"UK Contracts Finder public notice #{resource_id}.",
                "_stub": True,  # a stand-in: the portal did not answer
                "detail_url": f"https://www.contractsfinder.service.gov.uk/notice/{resource_id}",
                "procedure": "Open Opportunity",
            }
        detail["source"] = source
        detail["source_label"] = cfg["label"]
        for k, v in (cached_detail or {}).items():
            if v and not detail.get(k) and k != "_from_stored_row":
                detail[k] = v
        return detail

    elif cfg["type"] == "procontract":
        from etenders_scraper.sources.procontract import fetch_procontract_details
        detail_url = (cached_detail or {}).get("detail_url", "")
        detail = fetch_procontract_details(resource_id, detail_url=detail_url)
        if not detail:
            if cached_detail:
                return cached_detail
            return {
                "source": source,
                "source_label": cfg["label"],
                "resource_id": resource_id,
                "title": f"ProContract Opportunity #{resource_id}",
                "description": f"UK council procurement notice #{resource_id} via ProContract.",
                "_stub": True,  # a stand-in: the portal did not answer
                "detail_url": detail_url,
                "procedure": "Open Opportunity",
            }
        detail["source"] = source
        detail["source_label"] = cfg["label"]
        if cached_detail:
            for k, v in cached_detail.items():
                if v and not detail.get(k) and k != "_from_stored_row":
                    detail[k] = v
        return detail

    elif cfg["type"] == "nepo_open":
        # The notice page is a client-side app; the list row already carries the description.
        if cached_detail:
            return cached_detail
        return {
            "source": source,
            "source_label": cfg["label"],
            "resource_id": resource_id,
            "title": f"{cfg['label']} Opportunity",
            "description": f"Public procurement notice via {cfg['label']}.",
            "detail_url": f"{cfg['site_root']}/opportunities/overview/public/{resource_id}",
            "procedure": "Open Opportunity",
        }

    elif cfg["type"] == "eu_supply_ctm":
        # The notice page sits behind the portal's own entrance script, so the list row is all we hold.
        if cached_detail:
            return cached_detail
        return {
            "source": source,
            "source_label": cfg["label"],
            "resource_id": resource_id,
            "title": f"{cfg['label']} Opportunity #{resource_id}",
            "description": f"Public procurement notice #{resource_id} via {cfg['label']}.",
            "_stub": True,  # a stand-in: the portal did not answer
            "detail_url": f"{cfg['site_root']}/app/rfq/rwlentrance_s.asp?PID={resource_id}&B={cfg['branding']}&PS=1",
            "procedure": "Open Opportunity",
        }

    elif cfg["type"] == "gca_agreements" or source == "gca_agreements":
        from etenders_scraper.sources.gca_agreements import fetch_gca_agreement_details
        detail = fetch_gca_agreement_details(resource_id)
        if not detail:
            if cached_detail:
                return cached_detail
            return {
                "source": source,
                "source_label": cfg["label"],
                "resource_id": resource_id,
                "title": f"GCA Agreement #{resource_id}",
                "description": f"UK Government Commercial Agency framework agreement #{resource_id}.",
                "_stub": True,  # a stand-in: the portal did not answer
                "detail_url": f"https://www.gca.gov.uk/agreements/{resource_id}",
                "procedure": "Framework Agreement",
            }
        detail["source"] = source
        detail["source_label"] = cfg["label"]
        if cached_detail:
            for k, v in cached_detail.items():
                if v and not detail.get(k) and k != "_from_stored_row":
                    detail[k] = v
        return detail

    elif cfg.get("type") == "bravo" and cfg.get("site_root"):
        from etenders_scraper.sources.bravo_search import fetch_bravo_details
        # What the results list already says is on screen: a portal that does not answer (Sell2Wales, 22 and 32 s on live,
        # 29 Dec) is waited for only a short while then, and longer when there is nothing else to show
        detail = fetch_bravo_details(source, resource_id, site_root=cfg["site_root"], timeout=10 if cached_detail else 20)
        if detail:
            detail["source"] = source
            detail["source_label"] = cfg["label"]
            if cached_detail:
                for k, v in cached_detail.items():
                    if v and not detail.get(k) and k != "_from_stored_row":
                        detail[k] = v
            return detail
        if cached_detail:
            return cached_detail

    # Construct detail URL for bravo / meta portals
    detail_url = ""
    if cfg.get("site_root"):
        detail_url = f"{cfg['site_root'].rstrip('/')}/Search/show/search_view.aspx?ID={resource_id}"
    elif cfg.get("domain"):
        detail_url = f"https://{cfg.get('domain')}"

    if cached_detail:
        if not cached_detail.get("detail_url") and detail_url:
            cached_detail["detail_url"] = detail_url
        return cached_detail

    domain = cfg.get("domain", "")
    return {
        "source": source,
        "source_label": cfg["label"],
        "resource_id": resource_id,
        "title": f"{cfg['label']} Opportunity",
        "description": f"Procurement notice published on {cfg['label']}. Please open the official notice link for complete documentation.",
        "detail_url": detail_url,
        "procedure": "Open Opportunity",
        "procurement_type": "Services",
        "estimated_value_eur": "N/A",
        "submission_deadline": "See official notice",
        "date_of_publication_invitation": datetime.now().strftime("%d/%m/%Y"),
    }


def _check_and_mark_portal_error_page(res: dict) -> dict:
    if not isinstance(res, dict):
        return res
    title = str(res.get("title") or "").lower().strip()
    desc = str(res.get("description") or "").lower().strip()
    error_patterns = [
        "bad page parameters",
        "bad page",
        "log-in bad page",
        "page you requested has not been supplied",
        "page not found",
        "404 not found",
        "500 internal server error",
        "service unavailable",
        "access denied",
        "the page you requested has not been supplied with the correct parameters"
    ]
    if any(p in title or p in desc for p in error_patterns):
        res["is_error_page"] = True
    return res


# ── Fake / invalid tender row detection ──────────────────────────────────────
_INVALID_ROW_PATTERNS = [
    "bad page parameters",
    "bad page",
    "log-in bad page",
    "page you requested has not been supplied",
    "page not found",
    "404 not found",
    "500 internal server error",
    "service unavailable",
    "access denied",
    "the page you requested has not been supplied with the correct parameters",
    "no actual tender",
    "no actual requirements",
    "please log in",
    "login required",
    "session expired",
    "you must be logged in",
    "javascript is required",
    "enable cookies",
    "website error",
    "this page is not available",
    "403 forbidden",
    "gateway timeout",
    "passwort vergessen",
    "benutzername vergessen",
    "renewsession",
    "cookiecheck",
    "anmelden mit",
    "bezeichnung",
]

_SYNTHETIC_ROW_PATTERNS = [
    "technical solutions contract",
    "contract #0",
    "supply, delivery and implementation of",
    "provision of digital infrastructure, cloud &",
    "indexed portal notice",
]

def _ocds_portals_needing_saved(meta: dict, rows: list, scope: str) -> list:
    """Find a Tender / Contracts Finder portals in this search to fill from the saved copy: one that failed, or one still running. Saved rows
    stay beside the first live ones (a throttled portal returns a few at a time, and dropping the saved rows then shrank the table); a notice
    in both is shown once, as the live row. A portal that finished is left to the live results."""
    from etenders_scraper.sources.progressive_search import UNSETTLED_STATES
    wanted = None if scope == "all" else set(scope.split(","))
    errors = meta.get("errors") or {}
    progress = meta.get("source_progress") or {}
    out = []
    for src in ("find_tender", "contracts_finder"):
        if wanted is not None and src not in wanted:
            continue
        if src in errors or progress.get(src) in UNSETTLED_STATES:
            out.append(src)
    return out


_OCDS_IDS = ("find_tender", "contracts_finder")
# saved notices read per portal for one search: a broad word has several hundred in the 60 days the page shows by default
SEARCH_SAVED_OCDS_LIMIT = int(os.environ.get("SEARCH_SAVED_OCDS_LIMIT", "1000"))


def _ocds_sources_searched(scope: str) -> list:
    wanted = None if scope == "all" else {s.strip() for s in scope.split(",")}
    return [s for s in _OCDS_IDS if wanted is None or s in wanted]


def _is_invalid_tender_row(row: dict, query: str = "") -> bool:
    """Return True if this row is an error/login/bad-page artefact or synthetic fake tender that must be hidden."""
    if not isinstance(row, dict):
        return True
    title = str(row.get("title") or "").strip()
    desc  = str(row.get("description") or "").strip()
    auth  = str(row.get("contracting_authority") or "").strip()
    title_lower = title.lower()
    desc_lower  = desc.lower()
    auth_lower  = auth.lower()
    # Must have a real title of at least 8 chars
    if not title_lower or len(title_lower) < 8:
        return True
    # Error-page content in title or description
    if any(p in title_lower or p in desc_lower for p in _INVALID_ROW_PATTERNS):
        return True
    # Safeguard against synthetic fake tenders / templates
    if any(p in title_lower for p in _SYNTHETIC_ROW_PATTERNS):
        return True
    if re.search(r"contract\s*#\s*0?\d+", title_lower):
        return True
    if re.search(r"&\s*technical\s+solutions", title_lower):
        return True
    if re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", title_lower):
        return True

    if query and query.strip() and query.strip().lower() != "all":
        for kw in split_terms(query):
            if len(kw) < 3:
                continue
            # Check if keyword is spliced into known template authority
            if kw in auth_lower and any(pat in auth_lower for pat in ["department of", "ministry of", "authority", "directorate", "agency"]):
                if any(phrase in auth_lower for phrase in ["housing, local government &", "& technology", "executive agency for", "government digital &", "infrastructure &"]):
                    return True
            # Verbatim keyword spliced with fixed template phrase in title
            if kw in title_lower and any(p in title_lower for p in ["technical solutions", "contract #", "implementation of", "provision of digital infrastructure"]):
                return True
    return False


# The details panel's answers, kept 15 minutes: reopening a notice, or the Summary and bid views asking for it again,
# no longer goes back to the portal. Only a real answer is kept, never a stand-in from a portal that did not answer.
_DETAIL_CACHE: dict[tuple[str, str], tuple[float, dict]] = {}
_DETAIL_CACHE_LOCK = threading.Lock()
_DETAIL_CACHE_SECONDS = 15 * 60
_DETAIL_CACHE_MAX = 2000


def _interactive_details(source: str, resource_id: str, bypass_cache: bool = False) -> dict:
    """_get_tender_details_dict for someone waiting on the page (live test 14 Dec: 24 s for one Find a Tender notice)."""
    key = (str(source), str(resource_id))
    now = time.time()
    if not bypass_cache:
        with _DETAIL_CACHE_LOCK:
            hit = _DETAIL_CACHE.get(key)
        if hit and now - hit[0] < _DETAIL_CACHE_SECONDS:
            return copy.deepcopy(hit[1])
    from etenders_scraper.sources.find_tender import interactive
    with interactive():
        res = _get_tender_details_dict(source, resource_id, bypass_cache=bypass_cache)
    if isinstance(res, dict) and "error" not in res and not res.get("_stub") and not res.get("_from_stored_row"):
        with _DETAIL_CACHE_LOCK:
            if len(_DETAIL_CACHE) >= _DETAIL_CACHE_MAX:
                for k in sorted(_DETAIL_CACHE, key=lambda k: _DETAIL_CACHE[k][0])[: _DETAIL_CACHE_MAX // 4]:
                    _DETAIL_CACHE.pop(k, None)
            _DETAIL_CACHE[key] = (now, copy.deepcopy(res))
    return res


def _tender_detail_json(source: str, resource_id: str, bypass_cache: bool = False):
    res = _interactive_details(source, resource_id, bypass_cache=bypass_cache)
    if "error" in res:
        return jsonify(res), 404
    _check_and_mark_portal_error_page(res)
    return jsonify(res)

# ── Email Deadline Alerts ──────────────────────────────────────────────────────

def _clean_scoring_criteria(raw) -> list:
    """The Summary's scoring criteria: name, weight (% of the total, a number or None, never guessed), category, and for
    a sub-criterion its parent and its weight within the parent; at most 40. A sub-criterion given only as a share of its
    parent gets its share of the total worked out from the parent's weight (Methodology 50% of Quality 60% = 30%)."""
    def _w(v):
        try:
            w = float(re.sub(r"[^0-9.]", "", str(v))) if v not in (None, "", "null") else None
        except ValueError:
            return None
        if w is None or not (0 < w <= 100):
            return None
        return int(w) if w == int(w) else round(w, 2)

    out = []
    for c in raw if isinstance(raw, list) else []:
        if not isinstance(c, dict):
            continue
        name = " ".join(str(c.get("criterion") or "").split())[:160]
        if not name:
            continue
        parent = " ".join(str(c.get("parent") or "").split())[:160]
        row = {"criterion": name, "weight": _w(c.get("weight")), "category": str(c.get("category") or "").strip()[:40]}
        if parent and parent.lower() != name.lower():
            row["parent"] = parent
            row["weight_in_parent"] = _w(c.get("weight_in_parent"))
        out.append(row)
    by_name = {r["criterion"].lower(): r for r in out if not r.get("parent")}
    for r in out:
        p = by_name.get(str(r.get("parent") or "").lower())
        if not p or p.get("weight") is None:
            continue
        if r["weight"] is None and r.get("weight_in_parent") is not None:
            w = p["weight"] * r["weight_in_parent"] / 100
            r["weight"] = int(w) if w == int(w) else round(w, 2)
        elif r["weight"] is not None and r.get("weight_in_parent") is None and r["weight"] <= p["weight"]:
            w = 100 * r["weight"] / p["weight"]
            r["weight_in_parent"] = int(w) if w == int(w) else round(w, 1)
    return out[:40]


def _value_with_currency(tender: dict) -> str:
    """The tender's value for a prompt. Bare digits get the portal's currency ("85000" -> "£85,000"): without one the model
    reported the currency as unclear."""
    raw = str(tender.get("estimated_value_eur") or tender.get("estimated_value") or "").strip()
    if not re.fullmatch(r"\d[\d,]*(?:\.\d+)?", raw):
        return raw
    source = str(tender.get("source") or "")
    sign = ("£" if source in ("custom", "find_tender", "contracts_finder", "etenders_ni", "pcs", "sell2wales", "procontract",
                              "yortender", "nepo_open", "gca_agreements")
            else "€" if source in ("etenders_ie", "boamp", "bund", "eu_ted") else "$" if source in ("sam_gov", "canadabuys") else "")
    return sign + f"{float(raw.replace(',', '')):,.2f}".removesuffix(".00")


def _parse_deadline_date(deadline_str: str):
    """Parse a submission deadline string to a date object. Returns None if unparseable."""
    if not deadline_str:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d %b %Y", "%B %d, %Y", "%d %B %Y"):
        try:
            return datetime.strptime(deadline_str.strip()[:10], fmt).date()
        except ValueError:
            pass
    try:
        from dateutil import parser as du_parser
        return du_parser.parse(deadline_str, dayfirst=True).date()
    except Exception:
        pass
    return None


def _send_smtp_email(to_addr: str, subject: str, html_body: str, error_container: list = None, list_unsubscribe_url: str = None):
    """Send an HTML email via SMTP. Reads credentials from environment."""
    if os.environ.get("EMAIL_DRY_RUN", "").strip().lower() in ("1", "true", "yes"):
        print(f"[Email dry-run] not sent. To: {to_addr} | Subject: {subject}")   # development: never send real mail
        return True
    smtp_host = os.environ.get("SMTP_HOST", "")
    smtp_port = int(os.environ.get("SMTP_PORT", "587"))
    smtp_user = os.environ.get("SMTP_USER", "")
    smtp_pass = os.environ.get("SMTP_PASS") or os.environ.get("SMTP_PASSWORD") or ""
    from_name = os.environ.get("SMTP_FROM_NAME", "TenderFlow")

    if not smtp_host or not smtp_user or not smtp_pass:
        err_msg = f"SMTP not configured (host={smtp_host}, user={smtp_user}, has_pass={bool(smtp_pass)})"
        print(f"[Email] {err_msg} — skipping email to {to_addr}")
        if error_container is not None:
            error_container.append(err_msg)
        return False

    from email.header import Header
    from tender_app.email_svc import _html_to_plain_fallback
    msg = MIMEMultipart("alternative")
    msg["Subject"] = Header(subject, "utf-8")
    msg["From"] = f"{from_name} <{smtp_user}>"
    msg["To"] = to_addr
    if list_unsubscribe_url:
        # Required by Gmail/Yahoo's bulk-sender rules for recurring automated mail like
        # deadline/recommendation alerts — its absence alone can tip borderline mail into spam.
        msg["List-Unsubscribe"] = f"<{list_unsubscribe_url}>"
        msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    # An HTML-only message (no text/plain alternative) is itself a spam-filter signal.
    msg.attach(MIMEText(_html_to_plain_fallback(html_body), "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        if smtp_port == 465:
            # SMTP over SSL
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
                server.login(smtp_user, smtp_pass)
                server.sendmail(smtp_user, [to_addr], msg.as_bytes())
        else:
            # SMTP over STARTTLS (typically 587) — this branch used to open the connection,
            # do the TLS handshake, then fall straight through without ever calling login()
            # or sendmail(), yet still returned True: on the exact port this app is configured
            # for, deadline and recommendation alerts were silently never sent at all.
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.login(smtp_user, smtp_pass)
                server.sendmail(smtp_user, [to_addr], msg.as_bytes())
        try:
            clean_subj = subject.encode('ascii', 'replace').decode('ascii')
            print(f"[Email] Sent deadline alert to {to_addr}: {clean_subj}")
        except Exception:
            pass
        return True
    except Exception as e:
        err_msg = str(e)
        try:
            print(f"[Email] Failed to send to {to_addr}: {err_msg.encode('ascii', 'replace').decode('ascii')}")
        except Exception:
            pass
        if error_container is not None:
            error_container.append(err_msg)
        return False


def _build_email_html(username: str, tender: dict, days_remaining: int) -> tuple[str, str]:
    """Build an HTML email body (and its pause/unsubscribe URL) for a deadline alert using
    the TenderFlow High-Fit Alerts template (Image 1 design)."""
    try:
        from tender_app.email_svc import render_best_fit_digest_html
        t_copy = dict(tender)
        t_copy["material_change_reason"] = f"Deadline approaching (closing in {days_remaining} day{'s' if days_remaining != 1 else ''})"
        _, html, _, pause_url = render_best_fit_digest_html(username, [t_copy], company_name="Your Profile", email=username)
        if html:
            return html, pause_url
    except Exception as ex:
        print(f"[Email] Fallback in _build_email_html: {ex}")

    title = tender.get("title", "Untitled Tender")
    buyer = tender.get("contracting_authority") or "N/A"
    deadline = tender.get("submission_deadline", "")
    procedure = tender.get("procedure") or "N/A"
    description = tender.get("description") or "N/A"
    source_label = tender.get("source_label") or tender.get("source") or "N/A"
    cpv_codes = tender.get("cpv_codes") or "N/A"
    
    contact_phone = tender.get("contact_phone") or tender.get("telephone") or tender.get("phone") or "N/A"
    contact_email = tender.get("contact_email") or tender.get("email") or "N/A"
    
    pub_date_raw = tender.get("date_of_publication_invitation") or tender.get("date_published") or ""
    estimation = tender.get("estimated_value_eur") or tender.get("estimated_value") or "N/A"
    
    fit_score = tender.get("fit_score") or 0
    fit_band = tender.get("fit_band") or ""
    fit_band_cap = str(fit_band).capitalize() or "N/A"
    
    days_remaining_label = f"closing in {days_remaining} day{'s' if days_remaining != 1 else ''}"

    def format_to_dd_mm_yyyy(d_str: str) -> str:
        if not d_str:
            return "N/A"
        d_str = d_str.strip()
        for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d %b %Y", "%B %d, %Y", "%d %B %Y"):
            try:
                dt = datetime.strptime(d_str[:10], fmt)
                return dt.strftime("%d-%m-%Y")
            except Exception:
                pass
        for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
            try:
                dt = datetime.strptime(d_str.split(".")[0].split("Z")[0].split("+")[0], fmt)
                return dt.strftime("%d-%m-%Y")
            except Exception:
                pass
        return d_str

    pub_date = format_to_dd_mm_yyyy(pub_date_raw)
    if pub_date == "N/A":
        pub_date = datetime.now().strftime("%d-%m-%Y")

    try:
        from tender_app.config import get_app_base_url
        base_url = get_app_base_url()
    except Exception:
        base_url = "http://localhost:8092"

    import urllib.parse
    encoded_title = urllib.parse.quote(title)
    source_id = tender.get("source") or ""
    rid = tender.get("resource_id") or tender.get("id") or ""

    if source_id and rid:
        encoded_src = urllib.parse.quote(str(source_id))
        encoded_rid = urllib.parse.quote(str(rid))
        app_url = f"{base_url}/?source={encoded_src}&id={encoded_rid}&tender_title={encoded_title}"
    else:
        app_url = f"{base_url}/?q={encoded_title}"

    from tender_app.email_svc import alert_pref_token
    pause_url = f"{base_url}/api/alerts/preference?cadence=off&user={urllib.parse.quote(username)}&token={alert_pref_token(username)}"

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Tender Alert</title>
</head>
<body style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.5; color: #333; background: #fff; margin: 0; padding: 20px;">
  
  <p style="font-size: 16px; font-weight: bold; color: #1e3a8a; margin: 0 0 10px 0;">Tender Alert Notification</p>
  
  <p style="font-size: 16px; font-weight: bold; margin: 0 0 15px 0;"><a href="{app_url}" target="_blank" style="color: #1e3a8a; text-decoration: none;">{title}</a></p>
  
  <p style="margin: 0 0 8px 0;"><strong>Publication date:</strong> {pub_date}</p>
  <p style="margin: 0 0 8px 0;"><strong>Response deadline:</strong> {deadline} ({days_remaining_label})</p>
  <p style="margin: 0 0 8px 0;"><strong>Estimation:</strong> {estimation}</p>
  <p style="margin: 0 0 8px 0;"><strong>Quick Fit:</strong> {fit_score}% ({fit_band_cap})</p>
  <p style="margin: 0 0 8px 0;"><strong>Source:</strong> {source_label}</p>
  <p style="margin: 0 0 8px 0;"><strong>Procedure:</strong> {procedure}</p>
  <p style="margin: 0 0 8px 0;"><strong>Buyer:</strong> {buyer}</p>
  <p style="margin: 0 0 8px 0;"><strong>Contact Email:</strong> {contact_email}</p>
  <p style="margin: 0 0 8px 0;"><strong>Contact Number:</strong> {contact_phone}</p>
  <p style="margin: 0 0 8px 0;"><strong>CPINs / CPV Codes:</strong> {cpv_codes}</p>
  
  <div style="margin-top: 15px; margin-bottom: 20px;">
    <p style="margin: 0 0 5px 0;"><strong>Tender Description:</strong></p>
    <p style="margin: 0; color: #555; white-space: pre-wrap; font-size: 13.5px; line-height: 1.6;">{description}</p>
  </div>

  <div style="margin: 20px 0;">
    <a href="{app_url}" target="_blank" style="display: inline-block; background-color: #4f46e5; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 600; padding: 10px 18px; border-radius: 6px;">View Tender in TenderFlow &rarr;</a>
  </div>

  <hr style="border: 0; border-top: 1px solid #ddd; margin: 25px 0 15px 0;">

  <p style="font-size: 11px; color: #888; margin: 0;">
    You received this because this matches your tracked tenders &middot; Manage alerts &middot; <a href="{pause_url}" style="color: #888;">Unsubscribe</a>
  </p>

</body>
</html>""", pause_url


def _run_email_settings_migration(cur):
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cols = [
        ("email_alerts_enabled", "BOOLEAN DEFAULT TRUE"),
        ("new_match_alerts_enabled", "BOOLEAN DEFAULT TRUE"),
        ("new_match_frequency", "VARCHAR(50) DEFAULT 'Immediately'"),
        ("deadline_reminders_enabled", "BOOLEAN DEFAULT TRUE"),
        ("deadline_reminders_threshold", "VARCHAR(50) DEFAULT '7 days before'"),
        ("low_credit_warning_enabled", "BOOLEAN DEFAULT FALSE"),
        ("low_credit_threshold", "VARCHAR(50) DEFAULT 'Below 50 credits'"),
        ("fit_score_threshold", "VARCHAR(50) DEFAULT '40%'")
    ]
    for col_name, col_def in cols:
        try:
            cur.execute(f"ALTER TABLE users ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
        except Exception:
            pass


def _default_email_settings():
    return {
        "email_alerts_enabled": True,
        "new_match_alerts_enabled": True,
        "new_match_frequency": "Immediately",
        "deadline_reminders_enabled": True,
        "deadline_reminders_threshold": "7 days before",
        "low_credit_warning_enabled": False,
        "low_credit_threshold": "Below 50 credits",
        "fit_score_threshold": "40%",
    }


def send_deadline_emails():
    """Check all pipeline items and send deadline reminder emails based on user settings."""
    print("[Email] Running deadline email check...")
    today = datetime.now(timezone.utc).date()

    try:
        conn = get_db_connection()
        ph = "%s"
        cur = conn.cursor()

        # Run migration on users table to ensure columns exist
        _run_email_settings_migration(cur)
        conn.commit()

        # Fetch pipeline items joined with user settings
        cur.execute(
            """SELECT p.username, p.tender_key, p.title, p.source, p.contracting_authority,
                      p.submission_deadline, p.fit_score, p.fit_band,
                      u.email_alerts_enabled, u.deadline_reminders_enabled,
                      u.deadline_reminders_threshold, u.fit_score_threshold,
                      u.email
               FROM pipeline p
               JOIN users u ON p.username = u.username"""
        )
        rows = cur.fetchall()

        sent_count = 0
        for row in rows:
            (username, tender_key, title, source, authority, deadline_str, fit_score, fit_band,
             u_alerts_enabled, u_reminders_enabled, u_threshold, u_fit_threshold, u_email) = row

            target_email = (u_email or username or "").strip()
            if not target_email or "@" not in target_email:
                print(f"[Email] Skipping user '{username}' — no valid email address: '{target_email}'")
                continue

            if not deadline_str:
                continue

            # 1. Check if user has alerts turned on
            alerts_on = bool(u_alerts_enabled) if u_alerts_enabled is not None else True
            reminders_on = bool(u_reminders_enabled) if u_reminders_enabled is not None else True
            if not alerts_on or not reminders_on:
                continue

            # 2. Check Fit Score Threshold
            fit_score_val = fit_score or 0
            try:
                fit_thresh_str = str(u_fit_threshold or "40%").replace("%", "").replace("+", "").strip()
                fit_thresh = int(fit_thresh_str)
            except Exception:
                fit_thresh = 40

            if fit_score_val < fit_thresh:
                continue

            # 3. Check Deadline Day Threshold
            deadline_date = _parse_deadline_date(deadline_str)
            if not deadline_date:
                continue

            days_remaining = (deadline_date - today).days
            
            # Map user selection to allowed days
            u_threshold_str = str(u_threshold or "7 days before").lower()
            allowed_days = []
            if "7" in u_threshold_str:
                allowed_days = [7]
            elif "3" in u_threshold_str:
                allowed_days = [3]
            elif "1" in u_threshold_str:
                allowed_days = [1]
            else:
                # Fallback / 'All'
                allowed_days = [1, 3, 7]

            if days_remaining not in allowed_days:
                continue

            # Check if we already sent for this threshold
            cur.execute(
                f"SELECT 1 FROM email_notifications WHERE username={ph} AND tender_key={ph} AND days_threshold={ph}",
                (username, tender_key, days_remaining)
            )
            if cur.fetchone():
                continue  # Already sent

            # Fetch detailed tender info
            source_id, rid = parse_tender_key(tender_key)
            full_details = {}
            try:
                full_details = _get_tender_details_dict(source_id, rid)
            except Exception as e:
                print(f"[Email] Failed to fetch full details for {tender_key}: {e}")

            tender = {
                "title": title, "source": source, "contracting_authority": authority,
                "submission_deadline": deadline_str, "fit_score": fit_score, "fit_band": fit_band or ""
            }
            if isinstance(full_details, dict):
                for k, v in full_details.items():
                    if v and (not tender.get(k) or k == "description" or k not in tender):
                        tender[k] = v

            subject = f"⚠️ Tender closing in {days_remaining} day{'s' if days_remaining > 1 else ''} — {title[:60]}"
            html, pause_url = _build_email_html(username, tender, days_remaining)

            if _send_smtp_email(target_email, subject, html, list_unsubscribe_url=pause_url):
                try:
                    cur.execute(
                        f"INSERT INTO email_notifications (username, tender_key, days_threshold) VALUES ({ph},{ph},{ph})",
                        (username, tender_key, days_remaining)
                    )
                    conn.commit()
                    sent_count += 1
                except Exception:
                    conn.rollback()

        cur.close()
        conn.close()
        print(f"[Email] Deadline check complete. Sent {sent_count} email(s).")
    except Exception as e:
        print(f"[Email] Error in deadline check: {e}")


def _build_recommendation_email_html(username, company_name, tenders) -> tuple[str, str]:
    """Build an HTML recommendation email body (and its pause/unsubscribe URL) using the
    TenderFlow High-Fit Alerts template (Image 1 design)."""
    try:
        from tender_app.email_svc import render_best_fit_digest_html
        _, html, _, pause_url = render_best_fit_digest_html(username, tenders, company_name=company_name, email=username)
        if html:
            return html, pause_url
    except Exception as ex:
        print(f"[Email] Fallback in _build_recommendation_email_html: {ex}")

    try:
        from tender_app.config import get_app_base_url
        base_url = get_app_base_url()
    except Exception:
        base_url = "http://localhost:8092"

    import urllib.parse as _urllib_parse
    from tender_app.email_svc import alert_pref_token
    pause_url = f"{base_url}/api/alerts/preference?cadence=off&user={_urllib_parse.quote(username)}&token={alert_pref_token(username)}"

    tenders_html = ""
    for t in tenders:
        title = t.get("title", "Tender Opportunity")
        authority = t.get("authority", "Public Authority")
        deadline = t.get("deadline", "N/A")
        score = t.get("fit_score", 70)
        source = str(t.get("source", "")).upper()
        source_id = t.get("source") or ""
        rid = t.get("resource_id") or t.get("id") or ""
        import urllib.parse
        encoded_title = urllib.parse.quote(title)

        if source_id and rid:
            encoded_src = urllib.parse.quote(str(source_id))
            encoded_rid = urllib.parse.quote(str(rid))
            app_url = f"{base_url}/?source={encoded_src}&id={encoded_rid}&tender_title={encoded_title}"
        else:
            app_url = f"{base_url}/?q={encoded_title}"

        reason = t.get("fit_reason") or "Matched to your search keywords and company capabilities."

        tenders_html += f"""
        <div style="background-color: #f9fbfd; border: 1px solid #e2e8f0; border-left: 4px solid #4f46e5; border-radius: 8px; padding: 16px; margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <h3 style="margin: 0 0 8px 0; font-size: 15px; color: #1e293b;"><a href="{app_url}" target="_blank" style="color:#1e293b; text-decoration:none;">{title}</a></h3>
                <span style="background-color: #dcfce7; color: #15803d; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 12px; white-space: nowrap;">{score}% Fit</span>
            </div>
            <p style="margin: 4px 0; font-size: 13px; color: #64748b;"><strong>Buyer:</strong> {authority} &middot; <strong>Portal:</strong> {source}</p>
            <p style="margin: 4px 0 6px 0; font-size: 13px; color: #64748b;"><strong>Deadline:</strong> {deadline}</p>
            <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 7px 10px; margin: 8px 0 12px 0; font-size: 12px; color: #166534; line-height: 1.4;">
                <strong>🎯 Why this fits:</strong> {reason}
            </div>
            <a href="{app_url}" target="_blank" style="display: inline-block; background-color: #4f46e5; color: #ffffff; text-decoration: none; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 6px;">View Tender & Add to Pipeline &rarr;</a>
        </div>
        """

    return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: Arial, sans-serif; background-color: #f8fafc; color: #334155; margin: 0; padding: 20px;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; padding: 24px; border: 1px solid #e2e8f0;">
        <h2 style="margin-top: 0; color: #0f172a; font-size: 20px;">🎯 Handpicked Tenders for {company_name}</h2>
        <p style="font-size: 14px; color: #475569; line-height: 1.5;">
            We noticed you don't currently have any active tenders in your <strong>TenderFlow Pipeline</strong>. 
            Based on your company profile, our AI engine identified these high-fit contract opportunities for you:
        </p>
        <div style="margin-top: 20px;">
            {tenders_html}
        </div>
        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: center;">
            <a href="{base_url}/" style="display: inline-block; background-color: #0f172a; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 20px; border-radius: 8px;">Explore All Active Tenders &rarr;</a>
        </div>
        <p style="font-size: 11px; color: #94a3b8; margin-top: 24px; text-align: center;">
            You received this email because you are registered on TenderFlow &middot; <a href="{base_url}/#settings" style="color: #64748b;">Manage Notification Settings</a> &middot; <a href="{pause_url}" style="color: #64748b;">Unsubscribe</a>
        </p>
    </div>
</body>
</html>""", pause_url


def send_empty_pipeline_recommendation_emails():
    """Find users who have 0 tenders in their pipeline and send them profile-matched tender recommendations."""
    print("[Email] Running empty-pipeline recommendation check...")
    try:
        conn = get_db_connection()
        ph = "%s"
        cur = conn.cursor()

        # Find users with 0 pipeline items
        cur.execute(
            """SELECT u.username, u.email, u.email_alerts_enabled
               FROM users u
               WHERE u.username NOT IN (SELECT DISTINCT username FROM pipeline WHERE username IS NOT NULL)"""
        )
        empty_users = cur.fetchall()

        sent_count = 0
        for u_row in empty_users:
            username, u_email, u_alerts_enabled = u_row[0], u_row[1], u_row[2]
            target_email = (u_email or username or "").strip()
            if not target_email or "@" not in target_email:
                continue

            # Skip dummy/test email addresses
            domain = target_email.split("@")[-1].lower()
            if domain in ["example.com", "test.com", "invalid", "localhost", "sample.com"]:
                continue

            alerts_on = bool(u_alerts_enabled) if u_alerts_enabled is not None else True
            if not alerts_on:
                continue

            # Anti-spam check: check if recommendation sent within last 7 days (days_threshold = -999)
            cur.execute(
                f"SELECT sent_at FROM email_notifications WHERE username={ph} AND days_threshold={ph} ORDER BY sent_at DESC LIMIT 1",
                (username, -999)
            )
            last_sent = cur.fetchone()
            if last_sent:
                try:
                    sent_date = _parse_deadline_date(str(last_sent[0]))
                    if sent_date and (datetime.now(timezone.utc).date() - sent_date).days < 7:
                        continue
                except Exception:
                    pass

            # Fetch user's company profile (prefer default profile)
            cur.execute(
                f"SELECT id, name, profile_text FROM company_profiles WHERE username={ph} ORDER BY is_default DESC, id ASC LIMIT 1",
                (username,)
            )
            prof = cur.fetchone()
            prof_id = prof[0] if prof else None
            comp_name = prof[1] if prof else "Your Company"

            # Fetch high-fit tenders strictly matching user's search history and company profile
            recommended_tenders = []
            try:
                from tender_app.email_notifier import find_best_fit_tenders_for_user
                raw_tenders, comp_name_found, _ = find_best_fit_tenders_for_user(
                    cur, username, min_score=65, target_profile_id=str(prof_id) if prof_id else None, max_results=5
                )
                if comp_name_found and comp_name_found != "Your Company":
                    comp_name = comp_name_found

                for t in raw_tenders:
                    recommended_tenders.append({
                        "title": t.get("title") or "Tender Opportunity",
                        "source": t.get("source") or t.get("portal") or "UK",
                        "authority": t.get("contracting_authority") or t.get("authority") or "Public Authority",
                        "deadline": t.get("submission_deadline") or t.get("closing_date") or "Open",
                        "fit_score": t.get("fit_score", 75),
                        "fit_band": t.get("fit_band", "High Match"),
                        "fit_reason": t.get("fit_reason", "Matched to your search keywords and company capabilities."),
                        "resource_id": t.get("resource_id") or t.get("id") or "",
                        "id": t.get("id") or t.get("resource_id") or "",
                    })
            except Exception as _match_err:
                print(f"[Email] Error running find_best_fit_tenders_for_user for {username}: {_match_err}")

            # STRICT CHECK: If no tenders matched the user's search keywords or company profile, skip!
            if not recommended_tenders:
                continue

            subject = f"🎯 Recommended Tenders for {comp_name} — High-Fit Opportunities"
            html, pause_url = _build_recommendation_email_html(username, comp_name, recommended_tenders)

            if _send_smtp_email(target_email, subject, html, list_unsubscribe_url=pause_url):
                try:
                    # (username, tender_key, days_threshold) is UNIQUE, so a plain INSERT only worked
                    # for a user's first recommendation. Every later one raised, the row the 7-day
                    # check above reads never moved, and the same email went out again on every run
                    # (each worker start, then daily) while the log said "Sent 0 email(s)".
                    cur.execute(
                        f"""INSERT INTO email_notifications (username, tender_key, days_threshold) VALUES ({ph},{ph},{ph})
                            ON CONFLICT (username, tender_key, days_threshold) DO UPDATE SET sent_at = CURRENT_TIMESTAMP""",
                        (username, "EMPTY_PIPELINE_RECOMMENDATION", -999)
                    )
                    conn.commit()
                    sent_count += 1
                except Exception as _rec_err:
                    print(f"[Email] Could not record the recommendation email sent to {username}: {_rec_err}")
                    conn.rollback()

        cur.close()
        conn.close()
        print(f"[Email] Empty-pipeline recommendation check complete. Sent {sent_count} email(s).")
    except Exception as e:
        print(f"[Email] Error in recommendation email check: {e}")


def start_email_scheduler():
    """Start a background thread that runs send_deadline_emails() and send_empty_pipeline_recommendation_emails() once per day."""
    def _loop():
        while True:
            try:
                send_deadline_emails()
                send_empty_pipeline_recommendation_emails()
            except Exception as e:
                print(f"[Email Scheduler] Unhandled error: {e}")
            try:  # saved-grant deadline reminders, and the weekly grants email for users who switched it on
                from tender_app import funding_track
                funding_track.send_reminders(get_db_connection, _send_smtp_email)
                funding_track.run_digest(get_db_connection, _send_smtp_email)
            except Exception as e:
                print(f"[Funding] reminder/digest error: {e}")
            if os.getenv("DEEP_WATCH_ENABLED", "1") == "1":
                try:
                    deep_watch_scan()
                    if os.getenv("DEEP_EMAIL_ENABLED", "1") == "1":
                        send_deep_digests()
                except Exception as e:
                    print(f"[DeepWatch] Unhandled error: {e}")
            try:
                from tender_app.credits import run_credit_expiry_sweep
                run_credit_expiry_sweep(get_db_connection)
            except Exception as e:
                print(f"[Credit Expiry] sweep failed: {e}")
            # Sleep 24 hours
            threading.Event().wait(86400)

    t = threading.Thread(target=_loop, daemon=True, name="EmailDeadlineScheduler")
    t.start()
    print("[Email Scheduler] Started — will check deadlines & empty-pipeline recommendations every 24 hours.")


def _summary_part_normalise(key, obj):
    """One Summary part's reply as a dict, with its list where the Summary reads it (live re-test 10.1).

    The compliance part's eligibility list came back empty on live for every Summary; a reply can name it differently
    ("mandatory_requirements", "Eligibility"), nest it ({"compliance": {"eligibility": [...]}}), give a bare list, or give
    groups ({"eligibility": {"insurance": [...], "accreditations": [...]}}).
    """
    if isinstance(obj, list):
        obj = {"eligibility": obj} if key == "compliance" else {}
    if not isinstance(obj, dict):
        return {}
    fields = {"overview", "scope_of_work", "requirements", "eligibility", "estimated_value", "key_deadlines",
              "scoring_split", "scoring_criteria"}
    if len(obj) == 1:
        (name, only), = obj.items()
        if isinstance(only, dict) and name not in fields:
            obj = only   # wrapped in the part's name: {"compliance": {...}}
    if key != "compliance":
        return obj
    out = dict(obj)
    val = out.get("eligibility")
    answered = "eligibility" in out   # an empty list is an answer: the documents set none
    if not val:
        for k, v in obj.items():
            if k != "eligibility" and v and re.search(r"eligib|mandatory|requirement|criteria|accredit|suitab|pass.?fail", str(k), re.I):
                val, answered = v, True
                break
    if isinstance(val, dict):
        items = []
        for group, v in val.items():
            for it in (v if isinstance(v, list) else [v]):
                if isinstance(it, (str, int, float)) and str(it).strip():
                    items.append(f"{group}: {it}" if not isinstance(v, list) else str(it))
        val = items
    if isinstance(val, str):
        val = [ln.strip(" -•*\t") for ln in val.splitlines() if ln.strip(" -•*\t")]
    if isinstance(val, list):
        val = [(x.get("requirement") or x.get("criterion") or x.get("text") or json.dumps(x)) if isinstance(x, dict) else str(x)
               for x in val if x]
        val = [str(x).strip() for x in val if str(x).strip()]
    if answered:
        out["eligibility"] = val or []
    else:
        out.pop("eligibility", None)
    return out


def _parse_json_robust(text):
    import re
    if not text:
        return {}
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[1] if "\n" in cleaned else cleaned[3:]
        cleaned = cleaned.rsplit("```", 1)[0].strip()
        if cleaned.startswith("json"):
            cleaned = cleaned[4:].strip()

    try:
        return json.loads(cleaned, strict=False)
    except Exception:
        pass

    match = re.search(r'\{.*\}', cleaned, re.DOTALL)
    if match:
        cleaned = match.group(0)

    try:
        return json.loads(cleaned, strict=False)
    except Exception:
        pass

    try:
        in_string = False
        chars = []
        escaped = False
        i = 0
        while i < len(cleaned):
            c = cleaned[i]
            if escaped:
                chars.append(c)
                escaped = False
                i += 1
                continue
            if c == '\\':
                chars.append(c)
                escaped = True
                i += 1
                continue
            if c == '"':
                in_string = not in_string
                chars.append(c)
            elif c == '\n' and in_string:
                chars.append('\\n')
            elif c == '\r' and in_string:
                chars.append('\\r')
            elif c == '\t' and in_string:
                chars.append('\\t')
            else:
                chars.append(c)
            i += 1
        cleaned = "".join(chars)
        return json.loads(cleaned, strict=False)
    except Exception:
        pass

    # Truncated JSON auto-repair attempt
    try:
        repaired = cleaned
        quote_count = len(re.findall(r'(?<!\\)"', repaired))
        if quote_count % 2 != 0:
            repaired += '"'
        last_brace = repaired.rfind('}')
        if last_brace != -1:
            repaired_sub = repaired[:last_brace+1]
            open_brackets = repaired_sub.count('[') - repaired_sub.count(']')
            open_braces = repaired_sub.count('{') - repaired_sub.count('}')
            repaired_sub += ']' * max(0, open_brackets) + '}' * max(0, open_braces)
            return json.loads(repaired_sub, strict=False)
    except Exception:
        pass

    return {}

def _clarification_gap_note(stage1, bid_response) -> str:
    """Re-test 23 Nov (Chemonics): the buyer's published clarification corrected the VAT treatment and the bid never said so. A line
    for the writer's note, listing each correction the draft does not cite, so the bidder checks it. Empty when all are cited."""
    try:
        from tender_app.bid_writer import uncited_clarification_changes
        gaps = uncited_clarification_changes(stage1 if isinstance(stage1, dict) else {}, bid_response)
    except Exception as ex:  # noqa: BLE001 - a note must never stop a draft
        print("[clarification gap] not checked:", ex)
        return ""
    if not gaps:
        return ""
    return ("The buyer's published clarifications change the documents, and this draft does not cite them. Check each against the "
            "relevant answer: " + " | ".join((g["answer"] or g["question"])[:160] for g in gaps[:4]))


def verify_and_clean_bid_claims(bid_response: dict, ground_truth_str: str, checklist_items: list = None,
                                tender_facts: str = "") -> dict:
    """
    Post-generation hallucination guard (structural enforcement, not just a prompt).

    Scans all generated bid proposal text fields for:
    1. Specific percentages (e.g. "40%") not grounded in source data
    2. Named monetary figures (e.g. "£2M", "€500k") not grounded in source data
    3. Generic named-org phrases suggesting invented clients not in source data
    4. Existing suspicious claim patterns (proven track record without evidence, etc.)

    In thin-profile mode (< 3 answer bank entries or < 200 chars) all four checks
    are applied with a lower tolerance — this is when fabrication risk is highest.

    Verified claims are left unchanged. Unverified specifics are replaced with
    clearly labelled [PLACEHOLDER: ...] tags the user sees and must fill in.
    """
    if not isinstance(bid_response, dict):
        return bid_response

    gt_lower = (ground_truth_str or "").lower()
    # Figures may also come from the buyer (weightings, lease terms, budgets). When the caller passes the
    # tender's own text, percentages and money are checked on every bid, not only thin profiles: a number
    # that is in neither the company's data nor the buyer's documents was made up (fix plan M7).
    facts_lower = (tender_facts or "").lower()
    strict_numbers = bool(facts_lower)
    numbers_source = (gt_lower + "\n" + facts_lower).replace(",", "")

    # Thin profile detection: answer bank is sparse → higher fabrication risk
    is_thin_profile = len(gt_lower.strip()) < 200

    # Checklist completed names
    completed_checklist_names: set[str] = set()
    if checklist_items:
        for item in checklist_items:
            status = str(item.get("status") or "").lower()
            if status in ("completed", "signed", "done", "true", "1"):
                completed_checklist_names.add(
                    str(item.get("item_name") or item.get("document_name") or "").lower()
                )

    # ── Pattern 1: Specific percentage claims ─────────────────────────────────
    # The whole number, decimals included: "99.9%" is one claim, never "99." + a tag for "9%" (R7).
    _pct_re = re.compile(r'(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*%', re.IGNORECASE)

    # ── Pattern 2: Monetary figures (£/€/$) with unit ─────────────────────────
    _money_re = re.compile(
        # The unit must end at a word boundary: "£300,000 multi-year" lost its "m" to the tag (Herts drainage, re-test 23 Nov pm).
        r'[£€\$]\s*\d[\d,\.]*(?:\s*(?:m(?:illion)?|k|bn|billion|thousand)(?![A-Za-z]))?'
        r'|\b\d[\d,\.]*\s*(?:million|billion|thousand)\s*(?:pound|euro|dollar)s?\b',
        re.IGNORECASE
    )

    # ── Pattern 3: Generic named-org client phrases not in source data ─────────
    _named_org_re = re.compile(
        r'\ban?\s+(?:leading|major|global|top|large|prominent|national|well-known|tier-1|tier-\d|'
        r'european|london|multinational|metropolitan|fortune\s+500|ftse(?:\s+\d+)?)\s+'
        r'(?:\w+\s+){0,3}(?:bank|insurer|insurance\s+group|retailer|manufacturer|authority|'
        r'council|borough|trust|nhs\s+trust|housing\s+association|university|airline|telco|telecoms\s+provider|energy\s+company|'
        r'utility|developer|contractor|consultancy|law\s+firm|firm|organisation|organization|company|'
        r'client|customer|employer|government\s+department)\b',
        re.IGNORECASE
    )

    # ── Pattern 4: Pre-existing suspicious claim phrases ──────────────────────
    suspicious_claims = [
        (
            r'\b(proven track record|established track record|proven history|established history)\b',
            ["case study", "past project", "track record", "experience", "client", "awarded"],
            "[Add 1–2 case studies here — none found in Answer Bank]"
        ),
        (
            r'\b(signed and executed|already signed|fully signed|signed and submitted)\b',
            ["signed", "completed"],
            "[Status: in progress / being finalised — not marked as signed in Checklist]"
        ),
    ]

    def _pct_in_source(pct_str: str) -> bool:
        if strict_numbers:
            # The buyer's own weightings ("weighting_percent": 60, "Quality 60%") are the buyer's facts, not a claim
            # about the bidder: no "[PLACEHOLDER: ... '60%' not found in company data]" for them.
            from tender_app.bid_release5 import pct_in_buyer_facts
            return bool(re.search(rf"(?<![\d.]){re.escape(pct_str)}\s*(?:%|per\s*cent|percent)", numbers_source)
                        or pct_in_buyer_facts(pct_str, facts_lower))
        return pct_str in gt_lower or f"{pct_str}%" in gt_lower

    _src_amounts = None

    def _is_derived_amount(val: float, src: str) -> bool:
        """val is a published £ amount divided by 12, 52 or 365 (monthly / weekly / daily), or multiplied by a common term of 2, 3, 5, 10 or 15 years."""
        nonlocal _src_amounts
        if _src_amounts is None:
            _src_amounts = {float(m.group(1)) for m in re.finditer(r"[£€$]\s*(\d+(?:\.\d+)?)(?![\d.]*\s*(?:k|m|bn)\b)", src)
                            if float(m.group(1)) >= 100}
        for a in _src_amounts:
            if any(abs(val - a / d) <= 0.011 for d in (12, 52, 365, 4)) or any(abs(val - a * k) <= 0.011 for k in (2, 3, 5, 10, 15)):
                return True
        return False

    def _money_in_source(match_str: str) -> bool:
        # Strip symbols and normalise for lookup
        digits = re.sub(r'[£€\$,\s]', '', match_str).lower()
        if strict_numbers:
            core = re.sub(r'[^\d.]', '', digits)
            unit = re.sub(r'[\d.]', '', digits)
            if bool(core) and (digits in numbers_source or bool(re.search(rf"[£€$]\s*{re.escape(core)}(?!\d)\s*{re.escape(unit)}", numbers_source))):
                return True
            # A figure worked out from a published one is not invented: £2,500 a year -> £208.33 a month, £25,000 over 10 years.
            if core and not unit:
                try:
                    return _is_derived_amount(float(core), numbers_source)
                except ValueError:
                    return False
            return False
        return digits in gt_lower or match_str.lower().replace(',', '') in gt_lower

    def clean_text_field(text: str) -> str:
        if not text or not isinstance(text, str):
            return text
        res = text

        # Re-test 23 Nov (item 5): a figure inside a tag that is already there ("[NEEDS INPUT: year 1 income at 80%]") is part
        # of that tag. Replacing it nested one placeholder inside another, so these passes only touch text outside tags.
        from tender_app.bid_release5 import sub_outside_tags, is_statutory_figure, is_sensitivity_pct, flatten_nested_placeholders

        # P3a-1: Percentage claims
        def _replace_pct(m):
            pct_val = m.group(1)
            if not _pct_in_source(pct_val):
                if is_sensitivity_pct(res_ref[0], m.start()):
                    # A "what if costs rise 10%" figure is the bidder's assumption, not a claim about the company: confirm it.
                    return m.group(0) + " [CONFIRM: assumption]"
                return f"[PLACEHOLDER: insert verified percentage — '{pct_val}%' not found in company data]"
            return m.group(0)
        res_ref = [res]
        if strict_numbers or is_thin_profile or not any(c.isdigit() for c in gt_lower):
            res = sub_outside_tags(_pct_re, _replace_pct, res, res_ref)

        # P3a-2: Monetary figures
        def _replace_money(m):
            raw = m.group(0)
            core_raw = raw.rstrip().rstrip(".,;:").rstrip()
            if is_statutory_figure(core_raw):
                return raw          # a public legal threshold (Modern Slavery Act £36m), not a claim about the bidder
            if not _money_in_source(core_raw):
                # keep the space / full stop the pattern swallowed, or the next word runs into the tag ("]and")
                return f"[PLACEHOLDER: insert verified figure — '{core_raw}' not found in company data]" + raw[len(core_raw):]
            return raw
        if strict_numbers or is_thin_profile:
            res_ref = [res]
            res = sub_outside_tags(_money_re, _replace_money, res, res_ref)

        # P3a-2b: "ISO 27001 certified" when the company only holds a policy (fix plan D3)
        from tender_app.bid_writer import flag_unverified_certifications
        res = flag_unverified_certifications(res, gt_lower)

        # P3a-3: Named generic org phrases suggesting invented clients
        def _replace_named_org(m):
            raw = m.group(0)
            # Only replace if the phrasing doesn't appear in the source data
            if raw.lower().strip() not in gt_lower and raw.lower().strip() not in facts_lower:
                return "[PLACEHOLDER: insert a real client example from Answer Bank or remove]"
            return raw
        res = sub_outside_tags(_named_org_re, _replace_named_org, res)

        # P3a-4: Pre-existing suspicious claim patterns
        for pattern, req_keywords, placeholder in suspicious_claims:
            if re.search(pattern, res, re.IGNORECASE):
                has_ev = any(kw in gt_lower for kw in req_keywords) or \
                         any(kw in gt_lower for kw in ["certif", "iso", "accred", "experience", "project", "award"])
                if not has_ev:
                    res = re.sub(pattern, placeholder, res, flags=re.IGNORECASE)

        # P3a-5: "We have raised clarification queries..." when nothing was raised (fix plan R8). Last, so no
        # later pass edits the sentence held inside the [CONFIRM] tag.
        from tender_app.bid_writer import flag_invented_actions
        res = flag_invented_actions(res, gt_lower)
        # P3a-6: "break-even by Year 3" with no model behind it (fix plan M8) -> a [CONFIRM] item.
        from tender_app.financial_model import flag_unsupported_outcomes
        res = flag_unsupported_outcomes(res)
        res = flatten_nested_placeholders(res)

        return res

    sections = [
        "cover_letter", "executive_summary", "understanding_of_requirements",
        "technical_methodology", "quality_and_compliance", "social_value",
        "relevant_experience", "team_and_personnel", "pricing_notes", "declarations"
    ]
    for key in sections:
        obj = bid_response.get(key)
        if isinstance(obj, dict) and "content" in obj and isinstance(obj["content"], str):
            obj["content"] = clean_text_field(obj["content"])

    if "itt_question_responses" in bid_response and isinstance(bid_response["itt_question_responses"], list):
        for q in bid_response["itt_question_responses"]:
            if isinstance(q, dict) and "response" in q and isinstance(q["response"], str):
                q["response"] = clean_text_field(q["response"])

    return bid_response



# The stored-notice, index and CPV reads of one search, kept briefly so the many polls of one search do not repeat them (item 12).
_SEARCH_DB_PART: dict = {}
# These reads keep several database processors busy each, so a few run at a time (18 at once used all of them, 31 Dec 2026).
_SEARCH_DB_TURN = threading.Semaphore(3)
# Measured live: with 90 s the copy expired while Find a Tender was still running (up to 150 s), and the next poll stalled 14.5 s
# on the repeated reads. It must outlast a whole search; a new search (no job named) always reads afresh.
SEARCH_DB_PART_TTL_SEC = float(os.environ.get("SEARCH_DB_PART_TTL_SEC", "600"))
# Reads of that part running in the background, by search, with when they started. A search counts as finished only once its
# read is in, or after SEARCH_DB_PART_WAIT_SEC, so a stuck database read never keeps a search "loading" for ever.
_SEARCH_DB_INFLIGHT: dict = {}
SEARCH_DB_PART_WAIT_SEC = float(os.environ.get("SEARCH_DB_PART_WAIT_SEC", "120"))
# How long one request waits for that read before answering without it.
SEARCH_DB_PART_QUICK_SEC = float(os.environ.get("SEARCH_DB_PART_QUICK_SEC", "1.5"))


def _summary_incomplete(summary: dict) -> bool:
    """A saved Summary whose AI sections came back empty: marked when made, or (older rows) the stand-in wording."""
    if not isinstance(summary, dict):
        return False
    if summary.get("incomplete"):
        return True
    filler = re.compile(r"^refer to tender documentation", re.I)
    return any(isinstance(summary.get(k), list) and len(summary[k]) == 1 and filler.match(str(summary[k][0]))
               for k in ("scope_of_work", "eligibility"))


def _credit_back(username: str, amount: int, reason: str) -> bool:
    """Give back part or all of a charge already taken by @require_credits (batch C5). Never more than was charged."""
    from tender_app.credits import refund_credits
    if amount <= 0 or not username:
        return False
    try:
        conn = get_db_connection()
        try:
            try:
                from tender_app.metering import _ref as _charge_ref
                _r = _charge_ref()
            except Exception:  # noqa: BLE001 - outside a request
                _r = ""
            refund_credits(conn, username, int(amount), f"refund_{reason}", _r)
        finally:
            conn.close()
        return True
    except Exception as e:  # noqa: BLE001
        print(f"[credits] refund {reason} for {username} failed: {e}")
        return False


def _our_clarification_answers(username: str, source: str, resource_id: str) -> list[dict]:
    """The buyer's answers to this bidder's own clarification questions, for the Bid response (spec stage 7)."""
    if not source or not resource_id:
        return []
    try:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT analysis_json FROM analyses WHERE username = %s AND source = %s AND resource_id = %s "
                    "AND type LIKE 'analysis%%' ORDER BY id DESC LIMIT 5", (username, source, str(resource_id)))
        rows = cur.fetchall()
        cur.close()
        conn.close()
    except Exception as e:  # noqa: BLE001
        print("Clarification answers not read:", e)
        return []
    out, seen = [], set()
    for (raw,) in rows:
        try:
            data = json.loads(raw) or {}
            qs = data.get("questions_table") or []
        except Exception:  # noqa: BLE001
            continue
        for item in clarify_outputs.answered_for_bid([q for q in qs if isinstance(q, dict)]):
            if item["question"] not in seen:
                seen.add(item["question"])
                out.append(item)
        # The buyer's published answers to other bidders' questions bind every tender too
        for p in ((data.get("published_qa") or {}).get("pairs") or [])[:200]:
            if isinstance(p, dict) and p.get("question") and p.get("answer") and p["question"] not in seen:
                seen.add(p["question"])
                out.append({"question": p["question"], "answer": p["answer"],
                            "source": f"Buyer's published clarification log ({p.get('doc') or 'log'}), Q{p.get('n')}"})
    return out


def create_app() -> Flask:

    app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="")
    _flask_secret = os.environ.get("FLASK_SECRET_KEY", "")
    if not _flask_secret:
        import secrets as _secrets
        _flask_secret = _secrets.token_hex(32)
        print("WARNING: FLASK_SECRET_KEY not set — using a random key. Sessions will not survive restarts. "
              "Set FLASK_SECRET_KEY in .env to fix this.")
    app.secret_key = _flask_secret
    from tender_app import startup_checks as _startup_checks
    _startup_checks.run(os.environ)  # prints unsafe production settings; stops the app only when STRICT_STARTUP=1
    from tender_app.draft_gate import draft_gate
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=SESSION_COOKIE_SECURE,
        PERMANENT_SESSION_LIFETIME=86400 * 30,
        # Cache static assets for 1 hour in browsers (normal refresh uses cached files)
        SEND_FILE_MAX_AGE_DEFAULT=3600,
    )

    # app.js and styles.css are kept as numbered parts (web/js/app/, web/css/styles/; see web/joined-files.json).
    # The production build joins them into web_dist/; in development they are joined here on each request.
    if not STATIC_BUILT:
        from tender_app import joined_files as _joined_files

        def _serve_joined(name):
            def view():
                mimetype = "text/css" if name.endswith(".css") else "text/javascript"
                return Response(_joined_files.joined_text(name), mimetype=mimetype)
            return view

        for _joined_name in _joined_files.joined_map():
            app.add_url_rule("/" + _joined_name, endpoint="joined_" + _joined_name.replace(".", "_"),
                             view_func=_serve_joined(_joined_name))

    # Add cache headers for static files so normal refreshes are instant.
    # Hard refresh (Ctrl+F5) intentionally bypasses this — that's expected browser behaviour.
    @app.after_request
    def add_security_headers(response):
        # Conservative set that cannot break the inline-script/CDN frontend (a CSP would).
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        # geolocation=(self), not (): the distance filters' "Use my location" button needs it on
        # our own origin — () disabled it page-wide, so the browser refused without ever prompting.
        response.headers.setdefault("Permissions-Policy", "geolocation=(self), camera=(), microphone=()")
        if request.headers.get("X-Forwarded-Proto", request.scheme) == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        # Report-only: the browser logs what a real CSP would block (see the console) but blocks nothing.
        # Tighten it and switch to Content-Security-Policy once the console is clean.
        if response.mimetype == "text/html":
            from tender_app.config import SUPPORT_WIDGET_HOST
            response.headers.setdefault(
                "Content-Security-Policy-Report-Only",
                "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com "
                "https://cdn.jsdelivr.net https://js.stripe.com https://www.gstatic.com https://apis.google.com "
                # live test 22 Dec: Cloudflare adds its analytics beacon, and the pages load the Tabler icon font and
                # Leaflet map styles from jsDelivr; all three were reported, and would break once the policy is enforced
                "https://static.cloudflareinsights.com"
                + (" " + SUPPORT_WIDGET_HOST if SUPPORT_WIDGET_HOST else "") + "; "
                "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; "
                "font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:; "
                "img-src 'self' data: https:; connect-src 'self' https:; frame-src 'self' https:; "
                "object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
            )
        return response

    def _send_precompressed(response):
        """A built file goes out as the .br/.gz copy made at build time: no compressing on every request."""
        if not STATIC_BUILT or request.endpoint != "static" or response.status_code != 200 or response.headers.get("Content-Encoding"):
            return False
        accept = request.headers.get("Accept-Encoding", "")
        name = str((request.view_args or {}).get("filename") or "")
        for enc, ext in (("br", ".br"), ("gzip", ".gz")):
            if enc not in accept:
                continue
            path = (STATIC_DIR / name).resolve()
            packed = path.with_name(path.name + ext)
            if STATIC_DIR.resolve() not in path.parents or not packed.is_file():
                continue
            response.direct_passthrough = False
            response.set_data(packed.read_bytes())
            response.headers["Content-Encoding"] = enc
            response.headers.add("Vary", "Accept-Encoding")
            response.headers["Content-Length"] = str(len(response.get_data()))
            return True
        return False

    @app.after_request
    def gzip_text_responses(response):
        # The 1.4 MB app.js and the CSS go out uncompressed otherwise (unless a proxy compresses them).
        try:
            if _send_precompressed(response):
                return response
            if (response.status_code != 200 or response.headers.get("Content-Encoding")
                    or "gzip" not in request.headers.get("Accept-Encoding", "")
                    or response.mimetype not in ("text/html", "text/css", "text/javascript", "application/javascript",
                                                 "application/json", "image/svg+xml")
                    or response.is_streamed and not response.direct_passthrough):
                return response
            response.direct_passthrough = False
            data = response.get_data()
            if len(data) < 1024:
                return response
            import gzip
            response.set_data(gzip.compress(data, compresslevel=6))
            response.headers["Content-Encoding"] = "gzip"
            response.headers.add("Vary", "Accept-Encoding")
            response.headers["Content-Length"] = str(len(response.get_data()))
        except Exception:
            logging.getLogger(__name__).warning("gzip skipped", exc_info=True)
        return response

    @app.after_request
    def add_cache_headers(response):
        path = request.path
        image = path.startswith("/flags/") or path.endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".woff", ".woff2", ".ttf"))
        if (image or path.endswith((".js", ".css"))) and response.status_code not in (200, 206, 304):
            # Only the file itself may be kept. The "go to the login page" answer to a signed-out request was marked good for
            # a year too, so Cloudflare stored it under the file's address and handed it to signed-in people instead of the
            # file (live test 30 Dec).
            response.headers["Cache-Control"] = "no-store"
        # Long-lived cache for versioned/static assets
        elif image:
            response.cache_control.max_age = 86400  # 1 day
            response.cache_control.public = True
        # Short cache for JS/CSS - allows normal refresh to be instant
        elif path.endswith((".js", ".css")):
            if STATIC_BUILT and (request.args.get("v") or path.startswith("/react/chunks/")):
                # the built pages name each file with the hash of its content: a changed file gets a new URL
                # (React chunks carry the hash in their file name)
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            else:
                response.cache_control.max_age = 3600   # 1 hour
                response.cache_control.public = True
        # HTML (including the app shell served at "/") and API - always revalidate
        elif path == "/" or path.endswith(".html") or path.startswith("/api/"):
            response.cache_control.no_cache = True
            response.cache_control.must_revalidate = True
        return response

    if SENTRY_DSN:
        try:
            import sentry_sdk
            from sentry_sdk.integrations.flask import FlaskIntegration
            sentry_sdk.init(dsn=SENTRY_DSN, integrations=[FlaskIntegration()], traces_sample_rate=0.1)
        except ImportError:
            pass

    # Initialize Database (PostgreSQL)
    init_db()
    init_firebase()

    # Start background email deadline scheduler and award notice scraper scheduler (off in local dev).
    # The email scheduler has its own flag so local dev can get automated notifications without
    # also starting the scrapers below, which hit live external portals on every container start.
    if ENABLE_EMAIL_SCHEDULER:
        start_email_scheduler()
        try:  # Team › Suppliers: automatic reminders before a request for quote's reply-by date (hourly)
            from tender_app.blueprints.team_bp import start_auto_reminders
            start_auto_reminders()
        except Exception as _ar_err:
            print("Warning: Could not start the request-for-quote reminders:", _ar_err)
    else:
        print("[Email Scheduler] Disabled (ENABLE_EMAIL_SCHEDULER=0)")

    if ENABLE_SCHEDULERS:
        try:
            from etenders_scraper.awards import start_award_scheduler
            start_award_scheduler(get_db_connection)
        except Exception as _sc_err:
            print("Warning: Could not start award scraper scheduler:", _sc_err)
        try:
            from etenders_scraper.planning.harvester import start_planning_scheduler
            start_planning_scheduler(get_db_connection)
        except Exception as _pl_err:
            print("Warning: Could not start planning leads harvester:", _pl_err)
        try:
            from tender_app.fag_import import start_funding_scheduler
            start_funding_scheduler(get_db_connection)
        except Exception as _fg_err:
            print("Warning: Could not start the Funding refresh:", _fg_err)
        try:
            from tender_app.blueprints.suppliers_bp import warm_supplier_search_cache
            warm_supplier_search_cache(app)
        except Exception as _wm_err:
            print("Warning: Could not start the supplier search warm-up:", _wm_err)
        try:
            from tender_app.team_suppliers import start_suggestion_warmup
            start_suggestion_warmup(get_db_connection)   # Team > Suppliers suggestions answered from the cache (live test 23 Dec: 8.6 s)
        except Exception as _sw_err:
            print("Warning: Could not start the supplier suggestions warm-up:", _sw_err)
        try:
            from tender_app.tender_index import start_scheduler as start_pcs_index
            start_pcs_index(get_db_connection)
        except Exception as _ix_err:
            print("Warning: Could not start the Public Contracts Scotland index:", _ix_err)
        try:
            from tender_app.freshness import start_monitor as start_freshness_monitor
            start_freshness_monitor(get_db_connection)
        except Exception as _fr_err:
            print("Warning: Could not start the data freshness monitor:", _fr_err)
        try:
            # Contracts Finder has no keyword filter, so every search scans its whole feed
            # (minutes). Warm that cache at startup and keep it warm, otherwise the first search
            # after a deploy or a quiet spell sits at "1 of 3 portals finished" while it scans.
            from etenders_scraper.sources.cf_feed_store import DbFeedStore
            from etenders_scraper.sources.contracts_finder import start_feed_prewarm
            from etenders_scraper.sources.registry import SOURCES as _CF_SOURCES
            start_feed_prewarm(
                "contracts_finder",
                _CF_SOURCES["contracts_finder"]["label"],
                store=DbFeedStore(get_db_connection),
            )
        except Exception as _cf_err:
            print("Warning: Could not start Contracts Finder feed warm-up:", _cf_err)
    else:
        print("[Schedulers] Disabled (ENABLE_SCHEDULERS=0)")

    app.register_blueprint(init_auth_blueprint(get_db_connection))
    app.register_blueprint(init_billing_blueprint(get_db_connection))
    app.register_blueprint(init_admin_blueprint(get_db_connection))
    app.register_blueprint(init_profiles_blueprint(get_db_connection))
    app.register_blueprint(search_bp)
    app.register_blueprint(ai_bp)
    app.register_blueprint(init_suppliers_blueprint(get_db_connection))
    app.register_blueprint(init_buyers_blueprint(get_db_connection))
    app.register_blueprint(init_planning_blueprint(get_db_connection))
    app.register_blueprint(init_email_blueprint(get_db_connection))
    app.register_blueprint(init_watchlist_blueprint(get_db_connection))
    app.register_blueprint(init_funding_blueprint(get_db_connection))
    app.register_blueprint(init_team_blueprint(get_db_connection))
    app.register_blueprint(init_plan_blueprint(get_db_connection))
    app.register_blueprint(init_messages_blueprint(get_db_connection, deep_alerts_for_user, _parse_deadline_date))

    def _people_ai_json(system, user, max_tokens):
        out = call_chat_api(system=system, user=user, max_tokens=max_tokens, temperature=0.1, response_format_json=True)
        got = _parse_json_robust(out)
        return got if isinstance(got, dict) else None
    app.register_blueprint(init_people_blueprint(get_db_connection, _people_ai_json))
    app.register_blueprint(init_policy_blueprint(get_db_connection))
    from tender_app.blueprints.support_bp import init_support_blueprint
    app.register_blueprint(init_support_blueprint(get_db_connection))
    from tender_app.blueprints.pipeline_dates_bp import init_pipeline_dates_blueprint
    app.register_blueprint(init_pipeline_dates_blueprint(get_db_connection))
    from tender_app.blueprints.fit_scores_bp import init_fit_scores_blueprint
    app.register_blueprint(init_fit_scores_blueprint(get_db_connection))
    if ENABLE_BUYER_WORKSPACE:
        app.register_blueprint(init_market_radar_blueprint(get_db_connection))
        app.register_blueprint(init_market_engagement_blueprint(get_db_connection))
    if ENABLE_GROWTH_STUDIO:
        app.register_blueprint(init_growth_blueprint(get_db_connection))

    # Note: /api/email-settings GET/POST is handled by init_profiles_blueprint (profiles_bp.py)

    _GEOCODE_CACHE = {}

    @app.get("/api/place-suggest")
    def api_place_suggest():
        """Town and county suggestions while a "Measure from" place is typed."""
        if not session.get("logged_in"):
            return jsonify({"error": "login required"}), 401
        from tender_app import place_suggest
        return jsonify({"places": place_suggest.suggest(request.args.get("q") or "")})

    @app.get("/api/geocode")
    def api_geocode():
        """Resolve a UK postcode (full or outward, e.g. 'CM9 5ED' / 'CM9') to lat/lon via postcodes.io.

        The page used to guess from the first letters of the postcode and fall back to London, so
        'CM9 5ED' (Maldon, Essex) was measured from London. Returns {found: false} when unresolved
        so the page can say so instead of silently using London.
        """
        import urllib.parse
        import urllib.request
        raw = (request.args.get("q") or "").strip().upper()
        compact = re.sub(r"\s+", "", raw)
        if "," in raw:  # a picked suggestion, "Chelmsford, Essex", remembered from an earlier visit
            from tender_app import place_suggest
            hit = place_suggest.find(raw)
            return jsonify({"found": True, "lat": hit["lat"], "lon": hit["lon"], "name": hit["label"]} if hit else {"found": False})
        if not re.fullmatch(r"[A-Z]{1,2}\d[A-Z\d]?(\d[A-Z]{2})?", compact):
            # A town name ("Chelmsford", "Harlow"): the built-in towns first, then postcodes.io's place index.
            town = re.sub(r"\s+", " ", raw.lower()).strip()
            if not re.fullmatch(r"[a-z][a-z .'-]{1,58}", town):
                return jsonify({"found": False})
            if town in _GEOCODE_CACHE:
                return jsonify(_GEOCODE_CACHE[town])
            from tender_app.town_coords import TOWN_COORDS
            if town in TOWN_COORDS:
                lat, lon, nm = TOWN_COORDS[town]
                out = {"found": True, "lat": lat, "lon": lon, "name": nm}
            else:
                out = {"found": False}
                try:
                    with urllib.request.urlopen(
                            f"https://api.postcodes.io/places?q={urllib.parse.quote(town)}&limit=1", timeout=6) as resp:
                        hit = (json.loads(resp.read().decode("utf-8")).get("result") or [None])[0]
                    if hit and hit.get("latitude") is not None and hit.get("longitude") is not None:
                        nm = ", ".join(x for x in (hit.get("name_1"), hit.get("county_unitary") or hit.get("region")) if x)
                        out = {"found": True, "lat": hit["latitude"], "lon": hit["longitude"], "name": nm or town.title()}
                except Exception:
                    pass
            if out["found"]:
                _GEOCODE_CACHE[town] = out   # a failed lookup is not cached: it may be a network blip
            return jsonify(out)
        if compact in _GEOCODE_CACHE:
            return jsonify(_GEOCODE_CACHE[compact])
        full = bool(re.search(r"\d[A-Z]{2}$", compact)) and len(compact) >= 5
        kind = "postcodes" if full else "outcodes"
        url = f"https://api.postcodes.io/{kind}/{urllib.parse.quote(compact)}"
        try:
            with urllib.request.urlopen(url, timeout=6) as resp:
                data = json.loads(resp.read().decode("utf-8")).get("result") or {}
        except Exception:
            return jsonify({"found": False})
        lat, lon = data.get("latitude"), data.get("longitude")
        if lat is None or lon is None:
            out = {"found": False}
        else:
            place = data.get("admin_district") or data.get("parish") or ""
            if isinstance(place, list):
                place = place[0] if place else ""
            region = data.get("region") or data.get("country") or ""
            if isinstance(region, list):  # outcode lookups return lists
                region = region[0] if region else ""
            name = ", ".join(x for x in (place, region) if x) or raw
            out = {"found": True, "lat": lat, "lon": lon, "name": name}
        _GEOCODE_CACHE[compact] = out
        return jsonify(out)


    @app.post("/api/tender-locations")
    def api_tender_locations():
        """Where each of a page's search results is, for the "within N miles" filter. Asked only when that filter is on,
        so a search without it costs nothing."""
        if not session.get("logged_in"):
            return jsonify({"error": "login required"}), 401
        body = request.get_json(silent=True) or {}
        rows = body.get("rows")
        if not isinstance(rows, list) or len(rows) > 500:
            return jsonify({"error": "rows must be a list of at most 500"}), 400
        rows = [{k: str(v)[:600] for k, v in r.items() if k in ("key", "title", "location", "contracting_authority", "source", "postcode")}
                for r in rows if isinstance(r, dict)]
        from tender_app import buyer_places, notice_distance
        from tender_app.blueprints import buyers_bp as _bb
        known = _bb._buyer_locations()
        index: dict = {}

        def stored(name):
            hit = known.get(_bb.buyer_location_key(name))
            if hit:
                return hit[0], hit[1], hit[2] != "geocoded"
            low = name.lower()
            if "borough" in low or "london" in low:
                for borough, (lat, lon) in _bb.LONDON_BOROUGH_COORDS.items():
                    if re.search(rf"(?<![a-z]){re.escape(borough)}(?![a-z])", low):
                        return lat, lon, False
            return None

        def placed(name):
            if "index" not in index:
                index["index"] = _bb._place_index()
            return buyer_places.locate_by_place(name, index["index"])

        return jsonify({"locations": notice_distance.locate_all(rows, stored, placed)})

    @app.route("/api/alerts/feedback", methods=["GET", "POST"])
    def api_alerts_feedback():
        """Handle user feedback on an alerted tender (e.g. 'not_relevant' or 'tell_us_why')."""
        action = request.args.get("action") or request.form.get("action") or "not_relevant"
        tender_key = request.args.get("tender_key") or request.form.get("tender_key") or ""
        username = request.args.get("username") or session.get("username") or ""
        reason = request.args.get("reason") or request.form.get("reason") or ""

        if username and tender_key:
            try:
                conn = get_db_connection()
                ph = "%s"
                cur = conn.cursor()
                cur.execute("""
                    INSERT INTO alert_feedback (username, tender_key, feedback_type, reason, created_at)
                    VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP)
                """, (username, tender_key, action, reason))
                conn.commit()
                cur.close()
                conn.close()
            except Exception as e:
                print(f"[AlertFeedback Error] {e}")

        title_msg = "Feedback Received — TenderFlow"
        if action == "not_relevant":
            body_msg = "Thank you! We've marked this tender as not relevant. TenderFlow's AI matching engine will adjust future recommendations for your account."
        else:
            body_msg = "Thank you for your feedback! Your insights help us continuously refine and improve your tender recommendations."

        return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>{title_msg}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {{ font-family: Inter, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }}
        .card {{ background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 32px; max-width: 480px; width: 100%; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.05); }}
        .icon {{ font-size: 40px; margin-bottom: 12px; }}
        h2 {{ margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a; }}
        p {{ font-size: 14px; color: #475569; line-height: 1.6; margin-bottom: 24px; }}
        .btn {{ display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 20px; border-radius: 8px; font-size: 14px; }}
    </style>
</head>
<body>
    <div class="card">
        <div class="icon">🎯</div>
        <h2>Feedback Recorded</h2>
        <p>{body_msg}</p>
        <a href="/" class="btn">Return to TenderFlow Dashboard &rarr;</a>
    </div>
</body>
</html>"""

    @app.route("/api/alerts/preference", methods=["GET", "POST"])
    def api_alerts_preference():
        """Handle deep-linked alert preference changes (e.g. cadence=daily, cadence=weekly, cadence=off)."""
        cadence = (request.args.get("cadence") or request.form.get("cadence") or "daily").lower()
        link_user = (request.args.get("user") or request.args.get("username") or "").strip()
        session_user = (session.get("username") or "").strip()
        username = link_user or session_user

        # Who may change what:
        #  - an emailed link carrying a valid signature for that user (works signed in or out);
        #  - pausing (cadence=off) from a link with no session, which stays open so unsubscribing works from
        #    emails sent before links were signed;
        #  - a signed-in user changing their own settings, but only by POST (the before_request hook then
        #    checks the CSRF token). A plain GET never changes a signed-in user's settings, otherwise any
        #    page could trigger it with an <img> or a link.
        import hmac as _hmac
        from tender_app.email_svc import alert_pref_token
        expected = alert_pref_token(username) if username else ""
        signed_link = bool(expected) and _hmac.compare_digest(expected, request.args.get("token") or "")
        own_post = request.method == "POST" and bool(session_user) and session_user.lower() == username.lower()
        open_pause = request.method == "GET" and not session_user and cadence == "off"
        if not (signed_link or own_post or open_pause):
            if session_user and request.method == "GET":
                # signed in but no signature: ask for a confirmation that is submitted as a POST
                from tender_app.security import ensure_csrf_token
                from html import escape as _esc
                token = ensure_csrf_token()
                label = "pause" if cadence == "off" else f"set to {_esc(cadence)}"
                return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Confirm — TenderFlow</title>
<meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family:Inter,-apple-system,sans-serif;display:flex;justify-content:center;padding:40px">
<form method="post" action="/api/alerts/preference?csrf_token={_esc(token)}" style="max-width:420px;text-align:center">
<h2>Confirm change</h2><p>Do you want to {label} your email alerts?</p>
<input type="hidden" name="cadence" value="{_esc(cadence)}">
<button type="submit" style="padding:10px 20px;border-radius:8px;border:0;background:#4f46e5;color:#fff;font-weight:600;cursor:pointer">Confirm</button>
<p><a href="/">Cancel</a></p></form></body></html>"""
            username = ""

        if username:
            try:
                conn = get_db_connection()
                ph = "%s"
                cur = conn.cursor()
                # Links carry the address as written in the email; stored usernames are
                # lowercase, so resolve to the stored spelling before touching either table.
                cur.execute("SELECT username FROM users WHERE LOWER(username) = LOWER(%s) OR LOWER(email) = LOWER(%s) LIMIT 1", (username, username))
                found = cur.fetchone()
                if found:
                    username = found[0]

                enabled_val = "false" if cadence == "off" else "true"
                prefs_to_save = [("automated_emails_enabled", enabled_val)]
                if cadence != "off":
                    # Both keys: the settings screen reads new_match_frequency first and the
                    # notifier reads it the same way, so writing only email_frequency here
                    # would leave the screen and the schedule showing the old cadence. Pausing
                    # leaves the cadence alone so resuming picks up where the user left off.
                    freq_val = "weekly" if cadence == "weekly" else ("immediately" if cadence in ("instant", "immediate", "immediately") else "daily")
                    prefs_to_save += [("email_frequency", freq_val), ("new_match_frequency", freq_val)]

                for pkey, pval in prefs_to_save:
                    cur.execute("""
                        INSERT INTO user_prefs (username, pref_key, pref_value)
                        VALUES (%s, %s, %s)
                        ON CONFLICT (username, pref_key) DO UPDATE SET pref_value = EXCLUDED.pref_value
                    """, (username, pkey, pval))

                if cadence == "off":
                    cur.execute(f"UPDATE users SET email_alerts_enabled = {ph} WHERE username = {ph}", (False, username))
                else:
                    cur.execute(f"UPDATE users SET email_alerts_enabled = {ph} WHERE username = {ph}", (True, username))

                conn.commit()
                cur.close()
                conn.close()
            except Exception as e:
                print(f"[AlertPreference Error] {e}")

        status_msg = "paused" if cadence == "off" else f"updated to '{cadence.capitalize()}'"
        return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Preferences Updated — TenderFlow</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {{ font-family: Inter, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }}
        .card {{ background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 32px; max-width: 480px; width: 100%; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.05); }}
        .icon {{ font-size: 40px; margin-bottom: 12px; }}
        h2 {{ margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a; }}
        p {{ font-size: 14px; color: #475569; line-height: 1.6; margin-bottom: 24px; }}
        .btn {{ display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 20px; border-radius: 8px; font-size: 14px; }}
    </style>
</head>
<body>
    <div class="card">
        <div class="icon">🔔</div>
        <h2>Preferences Updated</h2>
        <p>Your TenderFlow email alert notifications have been successfully {status_msg}.</p>
        <a href="/#settings" class="btn">Manage All Settings &rarr;</a>
    </div>
</body>
</html>"""

    @app.route("/api/email-notifications/test", methods=["POST"])
    def api_email_notifications_test():
        if not session.get("logged_in"):
            return jsonify({"error": "Unauthorized"}), 401
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "No user session found"}), 400

        try:
            target_email = session.get("email") or username
            conn = get_db_connection()
            ph = "%s"
            cur = conn.cursor()

            if not target_email or "@" not in target_email:
                try:
                    cur.execute(f"SELECT email FROM users WHERE username={ph}", (username,))
                    row = cur.fetchone()
                    if row and row[0] and "@" in str(row[0]):
                        target_email = str(row[0]).strip()
                except Exception:
                    pass

            if not target_email or "@" not in target_email:
                cur.close()
                conn.close()
                return jsonify({"ok": False, "error": f"No valid recipient email address found for account '{username}'"}), 400

            # Load user's actual email settings from database
            try:
                _run_email_settings_migration(cur)
                cur.execute(f"""
                    SELECT email_alerts_enabled, deadline_reminders_enabled,
                           deadline_reminders_threshold, fit_score_threshold
                    FROM users WHERE username={ph}
                """, (username,))
                user_sett = cur.fetchone()
            except Exception:
                user_sett = None

            alerts_on = True
            reminders_on = True
            u_threshold_str = "7 days before"
            u_fit_str = "40%"

            if user_sett:
                alerts_on = bool(user_sett[0]) if user_sett[0] is not None else True
                reminders_on = bool(user_sett[1]) if user_sett[1] is not None else True
                u_threshold_str = str(user_sett[2] or "7 days before")
                u_fit_str = str(user_sett[3] or "40%")

            # Parse fit score threshold
            try:
                fit_thresh = int(u_fit_str.replace("%", "").replace("+", "").strip())
            except Exception:
                fit_thresh = 40

            # Parse deadline days threshold
            days_thresh = 7
            if "3" in u_threshold_str:
                days_thresh = 3
            elif "1" in u_threshold_str:
                days_thresh = 1

            # Check for real matching tender in user's pipeline meeting fit_thresh
            matching_tenders = []
            try:
                cur.execute(f"""
                    SELECT tender_key, title, source, contracting_authority, submission_deadline, fit_score, fit_band
                    FROM pipeline
                    WHERE username={ph} AND fit_score >= {ph}
                    ORDER BY fit_score DESC
                """, (username, fit_thresh))
                matching_tenders = cur.fetchall()
            except Exception:
                matching_tenders = []

            matched_tender = None
            days_rem = days_thresh

            for mt in matching_tenders:
                t_key, t_title, t_source, t_auth, t_deadline, t_fit, t_band = mt
                d_date = _parse_deadline_date(t_deadline) if t_deadline else None
                d_remaining = (d_date - datetime.now(timezone.utc).date()).days if d_date else None
                
                source_id, rid = parse_tender_key(t_key)
                full_details = {}
                try:
                    full_details = _get_tender_details_dict(source_id, rid)
                except Exception:
                    pass

                tender_obj = {
                    "title": t_title, "source": t_source, "contracting_authority": t_auth,
                    "submission_deadline": t_deadline or "", "fit_score": t_fit or fit_thresh, "fit_band": t_band or "strong"
                }
                if isinstance(full_details, dict):
                    for k, v in full_details.items():
                        if v and (not tender_obj.get(k) or k == "description" or k not in tender_obj):
                            tender_obj[k] = v

                matched_tender = tender_obj
                if d_remaining is not None and d_remaining >= 0:
                    days_rem = d_remaining
                break

            cur.close()
            conn.close()

            # If no real pipeline tender matches, generate customized preview matching user's configured thresholds
            if not matched_tender:
                fit_band_label = "strong" if fit_thresh >= 80 else ("possible" if fit_thresh >= 50 else "weak")
                mock_date = (datetime.now() + timedelta(days=days_thresh)).strftime("%d/%m/%Y")
                matched_tender = {
                    "title": f"Preview Alert: Custom Tender ({fit_thresh}% Fit Score)",
                    "source": "etenders_ie",
                    "contracting_authority": "TenderFlow Automated Alert System",
                    "submission_deadline": mock_date,
                    "fit_score": fit_thresh,
                    "fit_band": fit_band_label,
                    "description": f"This test notification was generated dynamically based on your current email settings:\n\n"
                                   f"• Minimum Fit Score Filter: ≥{fit_thresh}%\n"
                                   f"• Deadline Alert Schedule: {days_thresh} day(s) before closing\n"
                                   f"• Alerts Status: {'ACTIVE (ON)' if (alerts_on and reminders_on) else 'DISABLED (OFF)'}\n\n"
                                   f"When tenders in your pipeline match these criteria, daily automated emails like this will be delivered to {target_email}.",
                    "procurement_type": "Services",
                    "estimated_value_eur": "250,000 EUR",
                    "cpv_codes": "72000000 - IT services & software development",
                    "procedure": "Open Procedure",
                    "contact_name": "Tender Alert Assistant",
                    "contact_email": target_email,
                }
                days_rem = days_thresh

            # Status banner reflecting saved settings
            if alerts_on and reminders_on:
                status_banner = f"""
                <div style="background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;padding:10px 14px;border-radius:8px;margin-bottom:15px;font-size:13px;">
                  <strong>🟢 Test Alert Evaluation:</strong> Saved settings are <strong>ACTIVE</strong><br>
                  • <strong>Fit Score Filter:</strong> ≥{fit_thresh}% &nbsp;|&nbsp; • <strong>Deadline Alert:</strong> {days_thresh} day(s) before closing
                </div>"""
            else:
                status_banner = f"""
                <div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;padding:10px 14px;border-radius:8px;margin-bottom:15px;font-size:13px;">
                  <strong>⚠️ Note: Email Alerts are currently DISABLED in your settings.</strong><br>
                  Your configured settings: Fit Threshold ≥{fit_thresh}% | Deadline Alert: {days_thresh} day(s) before closing.<br>
                  <em>Turn on "Email Alerts Enabled" in settings to receive live daily notifications.</em>
                </div>"""

            subject = f"🧪 TenderFlow Alert Test: Fit ≥{fit_thresh}%, {days_rem}d Deadline"
            raw_html, pause_url = _build_email_html(username, matched_tender, days_rem)

            target_marker = "<body style=\"font-family: Arial, sans-serif; font-size: 14px; line-height: 1.5; color: #333; background: #fff; margin: 0; padding: 20px;\">"
            if target_marker in raw_html:
                html = raw_html.replace(target_marker, target_marker + status_banner, 1)
            else:
                html = status_banner + raw_html

            errs = []
            sent = _send_smtp_email(target_email, subject, html, error_container=errs, list_unsubscribe_url=pause_url)

            if not sent:
                err_detail = errs[0] if errs else "Unknown error"
                return jsonify({"ok": False, "error": f"SMTP server failed to send test email. Error detail: {err_detail}"}), 500

            return jsonify({
                "ok": True,
                "message": f"Test email sent to {target_email}! (Settings evaluated: Fit Score ≥{fit_thresh}%, Deadline {days_thresh}d before)"
            })
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    @app.route("/api/auth/bypass")
    def api_auth_bypass():
        # Dev-only shortcut that logs the caller in as a full session with no password —
        # this route was previously unguarded, reachable by anyone who requested this exact
        # URL. Disabled unless ENABLE_AUTH_BYPASS is explicitly set — neither compose file sets
        # it, so it is off by default; opt in per machine via .env for local UI testing only and
        # never in .env.production. 404, not 403, so a scan against production doesn't learn the
        # route exists at all.
        if os.environ.get("ENABLE_AUTH_BYPASS", "").strip().lower() not in ("1", "true", "yes"):
            return ("", 404)
        session.clear()
        session["logged_in"] = True
        ensure_csrf_token()
        session["username"] = "testuser"
        session["email"] = "test@example.com"
        conn = get_db_connection()
        try:
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(f"SELECT username FROM users WHERE username = {ph}", ("testuser",))
            row = cursor.fetchone()
            if not row:
                cursor.execute(
                    f"INSERT INTO users (username, email, role, firebase_uid) VALUES ({ph}, {ph}, {ph}, {ph})",
                    ("testuser", "test@example.com", "member", "test_firebase_uid")
                )
                cursor.execute(
                    f"INSERT INTO credit_wallet (username, balance) VALUES ({ph}, 100)",
                    ("testuser",)
                )
                cursor.execute(
                    f"INSERT INTO company_profiles (username, name, profile_text) VALUES ({ph}, {ph}, {ph})",
                    ("testuser", "Test Company Ltd", "We build AI applications, web scrapers, data analysis tools, and software solutions using Python, Node, React, and databases.")
                )

            conn.commit()
            cursor.close()
        except Exception as ex:
            print("Bypass error:", ex)
        finally:
            conn.close()
        return redirect("/")

    # How long the app itself spent on each API call, as a Server-Timing header (DevTools > Network > Timing shows it
    # next to the total), and a log line for any call over SLOW_REQUEST_MS. A call that takes 5 s in the browser but
    # a few ms here waited for a free server thread; one that takes 5 s here is slow in its own code (16 Dec, live).
    _slow_ms = float(os.environ.get("SLOW_REQUEST_MS", "1500") or 1500)

    @app.before_request
    def start_request_timer():
        request.environ["tf.t0"] = time.perf_counter()

    @app.after_request
    def add_server_timing(response):
        t0 = request.environ.get("tf.t0")
        if t0 is None or not request.path.startswith("/api/"):
            return response
        ms = (time.perf_counter() - t0) * 1000.0
        response.headers["Server-Timing"] = f"app;dur={ms:.1f}"
        if ms >= _slow_ms:
            logging.getLogger("tender.slow").warning("slow request %s %s -> %s in %.0f ms",
                                                      request.method, request.path, response.status_code, ms)
        return response

    @app.before_request
    def reject_nul_characters():
        # A NUL byte in a search term makes Postgres raise ("A string literal cannot contain NUL"), which
        # surfaced as a 500 with raw database wording (and a bare HTML page on the planning search).
        # Refuse it up front with a plain 400 for every route.
        try:
            values = list(request.args.values()) + (list(request.form.values()) if request.mimetype == "application/x-www-form-urlencoded" else [])
        except Exception:
            values = []
        if any("\x00" in v for v in values) or "\x00" in request.path:
            if request.path.startswith("/api/"):
                return jsonify({"error": "Invalid characters in the request."}), 400
            return ("Invalid characters in the request.", 400)
        return None

    @app.before_request
    def reject_non_object_json():
        if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.path.startswith("/api/") and request.is_json:
            body = request.get_json(silent=True)
            if body is not None and not isinstance(body, dict):
                return jsonify({"ok": False, "error": "The request body must be a JSON object."}), 400

    @app.before_request
    def buyer_workspace_gate():
        # web/ is served from the site root, so the page's own files need the switch too (the API
        # routes are simply not registered when it is off).
        if not ENABLE_BUYER_WORKSPACE and request.path.startswith("/buyer-workspace"):
            return ("", 404)
        return None

    @app.before_request
    def growth_studio_gate():
        # Same for Growth Studio's own files (the /api/growth routes are not registered when it is off).
        if not ENABLE_GROWTH_STUDIO and request.path.startswith("/growth-"):
            return ("", 404)
        return None

    @app.before_request
    def check_auth():
        allowed_paths = [
            "/login.html", "/home.html", "/pricing.html", "/api/auth/firebase", "/api/logout", "/api/auth/logout",
            "/api/auth/forgot-password",
            # Linked from emails and opened (or POSTed by mail clients' one-click unsubscribe)
            # without a session; the handlers do their own checks.
            "/api/alerts/preference", "/api/alerts/feedback", "/api/funding/alerts/unsubscribe",
            "/api/health", "/api/config/public", "/api/public/stats", "/api/stripe/webhook",
            # the AIV Support Portal's events: signed, checked by the handler
            "/api/webhooks/ticketing",
            "/api/billing/catalog", "/translations.js", "/api/auth/bypass",
            "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png",
            # pricing.html is public, so the stylesheet/scripts it loads must be too —
            # otherwise a logged-out visitor gets an unstyled page with its modals showing.
            "/styles.css", "/theme.css", "/shell.js", "/pricing.js",
            # and the React part that draws its plan and top-up cards (app code only, no account data)
            "/react-draw.js", "/react/islands.js",
            # A delegate opens the bid plan from the link in their email, without an account; the token is the key.
            "/plan.html", "/bid-plan-tracker.js",
            # A supplier answers a team's request for quote from the link in their email, without an account (team_bp).
            "/quote.html",
        ]
        # /api/calendar/feed/<token>.ics is opened by calendar apps, which cannot sign in; the handler checks the token.
        allowed_prefixes = ("/static/", "/legal/", "/api/calendar/feed/", "/api/plan-share/", "/api/quote/", "/react/chunks/")
        if request.path in allowed_paths or request.path.startswith(allowed_prefixes):
            if session.get("logged_in") and request.path == "/login.html":
                return redirect("/")
            return None

        if not session.get("logged_in"):
            if request.path.startswith("/api/"):
                return jsonify({"error": "Unauthorized"}), 401
            if request.path in ("/pricing.html",) or request.path.startswith("/legal/"):
                return None
            return redirect("/login.html")

        # Idle timeout: the session cookie itself lasts 7 days (PERMANENT_SESSION_LIFETIME
        # below), so without this a browser that's never fully quit stays signed in
        # indefinitely. last_activity is touched on every authenticated request, so it only
        # advances on genuine traffic — nothing here polls in the background to fake activity.
        now_ts = time.time()
        last_activity = session.get("last_activity")
        idle_limit = REMEMBER_ME_IDLE_SECONDS if session.get("remember") else SESSION_IDLE_TIMEOUT_SECONDS
        if last_activity is not None and (now_ts - last_activity) > idle_limit:
            session.clear()
            if request.path.startswith("/api/"):
                return jsonify({"error": "Unauthorized", "reason": "session_expired"}), 401
            if request.path in ("/pricing.html",) or request.path.startswith("/legal/"):
                return None
            return redirect("/login.html")
        session["last_activity"] = now_ts
        # The page itself brings the token: when it was made by the first of several calls a page sends at once, another
        # call's cookie could replace it, and the first save failed with "Invalid CSRF token".
        ensure_csrf_token()

        if request.method not in ("GET", "HEAD", "OPTIONS"):
            username = session.get("username")
            if username:
                conn = get_db_connection()
                try:
                    cursor = conn.cursor()
                    ph = "%s"
                    cursor.execute(f"SELECT role FROM users WHERE username = {ph}", (username,))
                    row = cursor.fetchone()
                    role = row[0] if (row and row[0]) else "member"
                    cursor.close()
                    if role == "viewer":
                        conn.close()
                        return jsonify({"error": "Forbidden: viewers cannot modify data"}), 403
                except Exception as ex:
                    print("Error checking viewer role in before_request:", ex)
                finally:
                    conn.close()

            if not validate_csrf():
                if request.path.startswith("/api/"):
                    return jsonify({"error": "Invalid CSRF token"}), 403
        return None



    @app.get("/")

    def index():

        return app.send_static_file("index.html")



    @app.get("/funding")
    @app.get("/funding/<path:grant>")
    def funding_page(grant=""):
        # The Funding section has its own address (/funding?where=Scotland, /funding/<grant>); the page reads it when it loads.
        return app.send_static_file("index.html")

    @app.get("/planning")
    def planning_page():
        # Planning Leads has its own address (/planning); the page reads it when it loads.
        return app.send_static_file("index.html")

    @app.get("/growth")
    @app.get("/answers")
    @app.get("/documents")
    @app.get("/history")
    @app.get("/pipeline")
    @app.get("/profiles")
    @app.get("/account")
    @app.get("/billing")
    @app.get("/connections")
    @app.get("/aiv")
    @app.get("/saved-searches")
    @app.get("/team")
    @app.get("/integrations")
    def section_pages():
        # Growth Studio, Answer Bank, Documents, History and Pipeline each have an address (Re-test 3 G0); the page opens the panel.
        return app.send_static_file("index.html")

    @app.errorhandler(psycopg2.errors.LockNotAvailable)
    def busy_table(error):
        # a table or row stayed locked for longer than a page may wait (db._REQUEST_LOCK_MS)
        print(f"[db] {request.path}: gave up waiting for a lock: {error}")
        return jsonify({"ok": False, "error": "The site is busy just now. Please try again in a moment."}), 503

    @app.errorhandler(404)
    def not_found_page(error):
        # A page address the app does not know shows the app with an in-app "Page not found", not a bare server page.
        # Files (a dot in the last segment) and the API keep the plain 404.
        path = request.path or "/"
        if request.method == "GET" and not path.startswith("/api/") and "." not in path.rsplit("/", 1)[-1]:
            resp = app.send_static_file("index.html")
            resp.status_code = 404
            return resp
        return error

    @app.get("/buyers")
    def buyers_page():
        # Buyer intelligence has its own address (/buyers?q=leeds); the page reads it when it loads.
        return app.send_static_file("index.html")

    @app.get("/suppliers")
    @app.get("/suppliers/<int:supplier_id>")
    def suppliers_page(supplier_id=0):
        # Supplier Intelligence has its own address (/suppliers?q=serco, /suppliers/<id>); the page reads it when it loads.
        return app.send_static_file("index.html")

    @app.get("/pricing.html")
    def pricing_page():
        return app.send_static_file("pricing.html")

    @app.get("/buyer-workspace")
    def buyer_workspace_page():
        return app.send_static_file("buyer-workspace.html")

    @app.get("/admin.html")
    def admin_page():
        # Login is enforced by check_auth; the page itself is only for admins.
        from tender_app.blueprints.admin_bp import _is_admin
        if not _is_admin():
            return redirect("/")
        return app.send_static_file("admin.html")

    @app.get("/api/aiv/embed-url")
    def api_aiv_embed_url():
        # Every signed-in user gets the dashboard (login is enforced by check_auth), so whatever the AIV
        # token in AIV_EMBED_URL can do, they can do. Never cached.
        from tender_app.aiv import embed_url
        url = embed_url(session.get("username") or session.get("email") or "")
        response = jsonify({"ok": True, "configured": bool(url), "url": url})
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/health")
    def api_health():
        return jsonify(
            {
                "ok": True,
                "apiVersion": API_VERSION,
                "multiPortal": True,
                # a liveness check, not a catalogue: the portals a user can search come from /api/sources and their own country settings
                # (this list named the non-UK portals to UK users, Re-test 5)
                "sourceCount": len(SOURCES),
            }
        )

    @app.get("/api/sources")

    def api_sources():

        return jsonify(

            {

                "sources": [
                    {
                        "id": sid,
                        "label": cfg["label"],
                        "url": source_public_url(cfg),
                    }
                    for sid, cfg in SOURCES.items() if sid not in PAUSED_SOURCES
                ]

            }

        )

    # ── AI routes (ai_bp) ─────────────────────────────────────────────────────
    @app.post("/api/fit-score")
    @require_credits(CREDIT_COST_FIT_SCORE, "fit_score", get_db_connection)
    def api_fit_score():
        """Deep AI fit score for one tender against a selected company profile.

        Body: { source, resource_id, profile_id, tender: {title, authority,
                value, description, ...}, refresh: bool }
        Returns: { ok, score, band, reasons[], summary, cached }
        """
        body = request.get_json(silent=True) or {}
        username = session.get("username", "admin")
        source = (body.get("source") or "").strip()
        resource_id = str(body.get("resource_id") or "").strip()
        profile_id = str(body.get("profile_id") or "").strip()
        tender = body.get("tender") or {}
        refresh = bool(body.get("refresh"))
        from tender_app import bid_company as _bc
        _bc.log("fit-check", session.get("username", "admin"), profile_id)

        print(f"[DEBUG /api/fit-score] username={username}, profile_id={profile_id}, source={source}, resource_id={resource_id}")

        profile_text = ""
        meta_json = "{}"
        profile_name = ""

        # 1) Load the company profile (first: the cache check needs to know if it changed)
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            if profile_id:
                cur.execute(
                    "SELECT name, profile_text, meta_json, id FROM company_profiles WHERE id=%s AND username=%s",
                    (profile_id, username),
                )
            else:
                cur.execute(
                    "SELECT name, profile_text, meta_json, id FROM company_profiles WHERE username=%s ORDER BY is_default DESC, id DESC LIMIT 1",
                    (username,),
                )
            prow = cur.fetchone()
            cur.close()
            conn.close()
            print(f"[DEBUG /api/fit-score] DB query result row: {prow}")
            if prow:
                profile_name = prow[0] or ""
                profile_text = prow[1] or ""
                meta_json = prow[2] or "{}"
                if not profile_id and prow[3]:
                    profile_id = str(prow[3])
            else:
                print(f"[DEBUG /api/fit-score] No profile row found in DB for profile_id={profile_id}, username={username}")
        except Exception as e:
            print("fit-score profile load failed:", e)

        if not profile_id or (not profile_text and meta_json in ("{}", "", None)):
            return jsonify({"ok": False, "error": "No company profile available"}), 400

        tender_key = f"{source}:{resource_id}" if resource_id else f"{source}:{(tender.get('title') or '')[:120]}"

        if not profile_text and meta_json in ("{}", "", None):
            print(f"[DEBUG /api/fit-score] Profile text is empty and meta_json is empty. Returning 404!")
            return jsonify({"ok": False, "error": "Company profile not found"}), 404

        # A cached score is only valid for the profile text it was computed from.
        profile_hash = hashlib.sha1(f"{profile_text}|{meta_json}".encode("utf-8")).hexdigest()[:16]

        # 2) Cache lookup
        if not refresh:
            try:
                conn = get_db_connection()
                cur = conn.cursor()
                cur.execute(
                    "SELECT score, band, reasons_json FROM fit_scores WHERE username=%s AND tender_key=%s AND profile_id=%s",
                    (username, tender_key, profile_id),
                )
                row = cur.fetchone()
                cur.close()
                conn.close()
                if row:
                    reasons_obj = {}
                    try:
                        reasons_obj = json.loads(row[2] or "{}")
                    except Exception:
                        reasons_obj = {}
                    # Entries saved before profile_hash existed have none: keep serving them.
                    if reasons_obj.get("profile_hash") not in (None, profile_hash):
                        raise LookupError("profile changed since this score was computed")
                    return jsonify({
                        "ok": True,
                        "cached": True,
                        "score": row[0],
                        "band": row[1],
                        "reasons": reasons_obj.get("reasons", []),
                        "gaps": reasons_obj.get("gaps", []),
                        "suggestions": reasons_obj.get("suggestions", []),
                        "summary": reasons_obj.get("summary", ""),
                        **({"basis": "bid", "was": reasons_obj.get("was")} if reasons_obj.get("from_decision") else {}),
                    })
            except LookupError as e:
                print("fit-score cache skipped:", e)
            except Exception as e:
                print("fit-score cache lookup failed:", e)

        # 2.5) Load answer bank categories as soft signal for scoring (filtered by selected profile)
        ab_categories = []
        try:
            ab_conn = get_db_connection()
            ab_cur = ab_conn.cursor()
            ab_cur.execute(
                "SELECT DISTINCT category FROM answer_bank WHERE username=%s AND (profile_id=%s OR profile_id IS NULL)",
                (username, int(profile_id) if profile_id else None),
            )
            ab_categories = [r[0] for r in ab_cur.fetchall()]
            ab_cur.close(); ab_conn.close()
        except Exception as e:
            print("fit-score answer-bank categories fetch failed:", e)

        # 3) Build prompt and call DeepSeek
        tender_blob = json.dumps({
            "title": tender.get("title", ""),
            "authority": tender.get("authority") or tender.get("contracting_authority", ""),
            "estimated_value": tender.get("value") or tender.get("estimated_value_eur", ""),
            "procedure": tender.get("procedure", ""),
            "status": tender.get("status", ""),
            "deadline": tender.get("deadline") or tender.get("submission_deadline", ""),
            "description": (tender.get("description") or "")[:4000],
            "source": source,
        }, ensure_ascii=False)

        system = (
            "You are a UK/Ireland public-procurement bid strategist. Score how well a tender "
            "fits a supplier's company profile for the purpose of deciding whether to bid. "
            "Respond ONLY with JSON: {\"score\": <0-100 integer>, \"summary\": <one sentence>, "
            "\"reasons\": [<up to 4 short strengths>], \"gaps\": [<up to 4 short risks/gaps>], "
            "\"suggestions\": [<up to 4 short, concrete actions the supplier could take to close the "
            "corresponding gap, same order as gaps — e.g. team up with a subcontractor, get a "
            "specific certification, partner locally>]}. "
            "Score bands: 80-100 strong fit, 50-79 possible fit, 0-49 weak fit. Be realistic and "
            "weigh sector/capability match, company size vs contract value, geography, and feasibility. "
            "Name a certification, registration or accreditation as a gap or suggestion only when the work in THIS "
            "tender needs it: Gas Safe registration applies only to gas appliances, boilers and gas pipework, so "
            "never suggest it for plumbing, drainage, water or sanitary work with no gas in scope; NICEIC only for "
            "electrical work; F-Gas only for refrigeration and air conditioning. If the notice does not say which "
            "accreditations are mandatory, say 'check the tender documents for mandatory accreditations' instead of guessing one."
        )
        ab_str = f"ESTABLISHED BID ANSWER AREAS (categories where the company has pre-approved responses): {', '.join(ab_categories)}\n\n" if ab_categories else ""
        user = (
            f"COMPANY PROFILE NAME: {profile_name}\n"
            f"COMPANY STRUCTURED DATA: {meta_json}\n"
            f"COMPANY CONTEXT / EXPERIENCE: {profile_text[:4000]}\n\n"
            f"{ab_str}"
            f"TENDER: {tender_blob}\n\n"
            "Return the JSON now."
        )

        try:
            parsed = call_chat_json(system=system, user=user, max_tokens=700, temperature=0.2)
        except Exception as e:
            msg = str(e)
            print("fit-score AI call failed:", msg)
            return jsonify({"ok": False, "error": msg}), 429 if "rate-limited" in msg else 502

        try:
            score = int(round(float(parsed.get("score", 0))))
        except Exception:
            score = 0
        score = max(0, min(100, score))
        # One score per tender: a bid-check / draft decision already made for this tender and profile text stands.
        from tender_app import fit_sync as _fit_sync
        _kept = _fit_sync.decision_score(get_db_connection, username, tender_key, profile_id, profile_hash)
        _bid_basis = {}
        if _kept is not None:
            _bid_basis = {"from_decision": True, "was": score}   # the page says why this is not the fit check's own number
            score = _kept
        band = "strong" if score >= 80 else "possible" if score >= 50 else "weak"
        reasons = [str(r) for r in (parsed.get("reasons") or [])][:4]
        gaps = [str(g) for g in (parsed.get("gaps") or [])][:4]
        suggestions = [str(s) for s in (parsed.get("suggestions") or [])][:4]
        summary = str(parsed.get("summary", ""))

        # 4) Persist cache
        reasons_json = json.dumps({"reasons": reasons, "gaps": gaps, "suggestions": suggestions, "summary": summary, "profile_hash": profile_hash, **_bid_basis})
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            cur.execute(
                """INSERT INTO fit_scores (username, tender_key, profile_id, score, band, reasons_json)
                   VALUES (%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (username, tender_key, profile_id)
                   DO UPDATE SET score=EXCLUDED.score, band=EXCLUDED.band,
                                 reasons_json=EXCLUDED.reasons_json, created_at=CURRENT_TIMESTAMP""",
                (username, tender_key, profile_id, score, band, reasons_json),
            )
            conn.commit()
            cur.close()
            conn.close()
        except Exception as e:
            print("fit-score cache write failed:", e)

        return jsonify({
            "ok": True,
            "cached": False,
            "score": score,
            "band": band,
            "reasons": reasons,
            "gaps": gaps,
            "suggestions": suggestions,
            "summary": summary,
            **_fit_sync.score_basis(_bid_basis),
        })

    COUNTY_ALIASES_MAP = {
        "Greater London": ["london", "camden", "greenwich", "hackney", "hammersmith", "fulham", "islington", "kensington", "chelsea", "lambeth", "lewisham", "southwark", "tower hamlets", "wandsworth", "westminster", "barking", "dagenham", "barnet", "bexley", "brent", "bromley", "croydon", "ealing", "enfield", "haringey", "harrow", "havering", "hillingdon", "hounslow", "kingston", "merton", "newham", "redbridge", "richmond", "sutton", "waltham forest", "city of london"],
        "City of London": ["city of london"],
        "Greater Manchester": ["manchester", "salford", "bolton", "bury", "oldham", "rochdale", "stockport", "tameside", "trafford", "wigan"],
        "West Midlands": ["birmingham", "coventry", "wolverhampton", "dudley", "sandwell", "solihull", "walsall"],
        "West Yorkshire": ["leeds", "bradford", "wakefield", "calderdale", "kirklees", "halifax", "huddersfield"],
        "South Yorkshire": ["sheffield", "doncaster", "rotherham", "barnsley"],
        "Merseyside": ["liverpool", "wirral", "sefton", "knowsley", "st helens"],
        "Tyne and Wear": ["newcastle", "sunderland", "gateshead", "south tyneside", "north tyneside"],
        "Bristol": ["bristol", "bath and north east somerset", "north somerset", "south gloucestershire"],
        "East Riding of Yorkshire": ["hull", "kingston upon hull", "east riding"],
        "Berkshire": ["reading", "slough", "bracknell", "windsor", "maidenhead", "wokingham", "west berkshire"],
        "Cambridgeshire": ["cambridge", "peterborough", "fenland", "huntingdonshire"],
        "Cheshire": ["cheshire east", "cheshire west", "chester", "warrington", "halton"],
        "Cornwall": ["cornwall", "isles of scilly", "truro"],
        "Cumbria": ["cumbria", "cumberland", "westmorland", "furness", "carlisle"],
        "Derbyshire": ["derby", "derbyshire"],
        "Devon": ["plymouth", "torbay", "exeter", "devon"],
        "Dorset": ["bournemouth", "poole", "christchurch", "dorset"],
        "Durham": ["county durham", "darlington", "hartlepool", "stockton"],
        "Essex": ["southend", "thurrock", "chelmsford", "colchester", "essex"],
        "Gloucestershire": ["gloucester", "cheltenham", "gloucestershire"],
        "Hampshire": ["southampton", "portsmouth", "winchester", "hampshire"],
        "Lancashire": ["blackpool", "blackburn", "preston", "lancashire", "lancaster"],
        "Leicestershire": ["leicester", "leicestershire"],
        "Lincolnshire": ["lincoln", "north lincolnshire", "north east lincolnshire", "lincolnshire"],
        "Norfolk": ["norwich", "norfolk"],
        "North Yorkshire": ["york", "middlesbrough", "redcar", "north yorkshire", "harrogate"],
        "Northamptonshire": ["northampton", "north northamptonshire", "west northamptonshire"],
        "Nottinghamshire": ["nottingham", "nottinghamshire"],
        "Oxfordshire": ["oxford", "oxfordshire"],
        "Staffordshire": ["stoke", "stoke-on-trent", "staffordshire", "stafford"],
        "Suffolk": ["ipswich", "suffolk"],
        "Surrey": ["surrey", "guildford", "woking", "epsom"],
        "Warwickshire": ["warwick", "warwickshire", "stratford", "nuneaton"],
        "Wiltshire": ["swindon", "salisbury", "wiltshire"],
        "City of Edinburgh": ["edinburgh", "city of edinburgh"],
        "Glasgow City": ["glasgow", "glasgow city"],
        "Aberdeen City": ["aberdeen", "aberdeen city"],
        "Dundee City": ["dundee", "dundee city"],
        "Highland": ["highlands", "highland", "inverness"],
        "Na h-Eileanan Siar (Western Isles)": ["western isles", "eilean siar", "stornoway", "outer hebrides"],
        "Dumfries and Galloway": ["dumfries", "galloway"],
        "Perth and Kinross": ["perth", "kinross"],
        "Argyll and Bute": ["argyll", "bute"],
        "Scottish Borders": ["borders", "scottish borders"],
        "Orkney Islands": ["orkney"],
        "Shetland Islands": ["shetland"],
        "Fife": ["fife", "kirkcaldy", "dunfermline"],
        "Moray": ["moray", "elgin"],
        "Stirling": ["stirling"],
        "Falkirk": ["falkirk"],
        "Cardiff": ["cardiff", "caerdydd"],
        "Swansea": ["swansea", "abertawe"],
        "Newport": ["newport", "casnewydd"],
        "Rhondda Cynon Taf": ["rhondda", "cynon", "taf", "rct"],
        "Carmarthenshire": ["carmarthen", "carmarthenshire", "sir gâr"],
        "Caerphilly": ["caerphilly", "caerffili"],
        "Flintshire": ["flintshire", "sir y fflint"],
        "Bridgend": ["bridgend", "pen-y-bont"],
        "Neath Port Talbot": ["neath", "port talbot", "castell-nedd"],
        "Wrexham": ["wrexham", "wrecsam"],
        "Powys": ["powys"],
        "Vale of Glamorgan": ["vale of glamorgan", "bro morgannwg", "barry"],
        "Pembrokeshire": ["pembrokeshire", "sir benfro"],
        "Gwynedd": ["gwynedd", "bangor"],
        "Conwy": ["conwy"],
        "Denbighshire": ["denbighshire", "sir ddinbych"],
        "Monmouthshire": ["monmouthshire", "sir fynwy"],
        "Torfaen": ["torfaen"],
        "Blaenau Gwent": ["blaenau gwent"],
        "Ceredigion": ["ceredigion", "aberystwyth"],
        "Isle of Anglesey": ["anglesey", "ynys môn"],
        "Merthyr Tydfil": ["merthyr", "merthyr tydfil"],
        "Clwyd": ["clwyd"],
        "Dyfed": ["dyfed"],
        "Gwent": ["gwent"],
        "Mid Glamorgan": ["mid glamorgan"],
        "South Glamorgan": ["south glamorgan"],
        "West Glamorgan": ["west glamorgan"],
        "Antrim": ["antrim", "belfast", "lisburn", "ballymena"],
        "Armagh": ["armagh", "craigavon"],
        "Down": ["down", "newry", "mourne", "ards", "north down"],
        "Fermanagh": ["fermanagh", "omagh"],
        "Londonderry": ["londonderry", "derry", "strabane", "causeway"],
        "Tyrone": ["tyrone", "dungannon"],
        "Dublin": ["dublin", "dlr", "fingal", "south dublin"],
        "Cork": ["cork"],
        "Galway": ["galway"],
        "Limerick": ["limerick"],
        "Waterford": ["waterford"],
        "Tipperary": ["tipperary"],
        "Kildare": ["kildare"],
        "Meath": ["meath"],
        "Wicklow": ["wicklow"],
        "Louth": ["louth", "drogheda", "dundalk"],
        "Donegal": ["donegal"],
        "Kerry": ["kerry", "tralee", "killarney"],
        "Mayo": ["mayo", "castlebar"],
        "Clare": ["clare", "ennis"],
        "Wexford": ["wexford"],
        "Kilkenny": ["kilkenny"],
        "Westmeath": ["westmeath", "athlon", "mullingar"],
        "Laois": ["laois", "portlaoise"],
        "Offaly": ["offaly", "tullamore"],
        "Cavan": ["cavan"],
        "Sligo": ["sligo"],
        "Roscommon": ["roscommon"],
        "Monaghan": ["monaghan"],
        "Carlow": ["carlow"],
        "Longford": ["longford"],
        "Leitrim": ["leitrim", "carrick-on-shannon"]
    }

    SPECIAL_COUNTY_WORDS = {
        "down": r"\bcounty\s+down\b|\bco\.?\s*down\b|\bdown\s+(district|council|area)\b|\bnewry.*down\b",
        "mayo": r"\bcounty\s+mayo\b|\bco\.?\s*mayo\b|\bmayo\b(?!r)",
        "clare": r"\bcounty\s+clare\b|\bco\.?\s*clare\b|\bclare\b(?![\w])",
        "ross": r"\bross\b|\bross-shire\b"
    }

    _SERVER_COUNTY_REGEX_CACHE = {}

    def get_server_county_regex(county_name):
        key = county_name.lower().strip()
        if key in _SERVER_COUNTY_REGEX_CACHE:
            return _SERVER_COUNTY_REGEX_CACHE[key]
        terms = [county_name]
        for k, aliases in COUNTY_ALIASES_MAP.items():
            if k.lower() == key:
                terms.extend(aliases)
                break
        parts = []
        for term in terms:
            t = term.lower().strip()
            if t in SPECIAL_COUNTY_WORDS:
                parts.append(SPECIAL_COUNTY_WORDS[t])
            elif len(t) <= 4:
                parts.append(r"\b" + re.escape(t) + r"\b")
            else:
                parts.append(r"\b" + re.escape(t))
        try:
            compiled = re.compile("|".join(parts), re.IGNORECASE)
            _SERVER_COUNTY_REGEX_CACHE[key] = compiled
            return compiled
        except Exception:
            return None

    # A notice's own location often names only a nation or region, never a county: Find a Tender writes
    # "UKD - North West (England)", "UKI - London", "UKM - Scotland". Matching county names cannot place
    # those, so an England-only search lost every one of them (Round 27). The page says which nations have
    # EVERY one of their counties selected (`nations`); a notice whose location names such a nation is
    # kept. Only the location and region fields are read for this, not the title or description. Keep in
    # step with NATION_HINTS in web/uk_counties.js.
    NATION_HINTS = {
        "England": re.compile(r"\b(england|yorkshire and the humber|east of england|north east|north west|south east|south west|east midlands|west midlands|london)\b", re.IGNORECASE),
        "Scotland": re.compile(r"\bscotland\b", re.IGNORECASE),
        "Wales": re.compile(r"\bwales\b", re.IGNORECASE),
        "Northern Ireland": re.compile(r"\bnorthern ireland\b", re.IGNORECASE),
    }

    def is_location_unstated(r):
        # one rule with the merge and the page: "Location not specified" and "UK - United Kingdom" name no place (TF-R1)
        from tender_app.county_match import row_place_unstated
        return row_place_unstated(r)

    def count_by_source(rows):
        counts: dict[str, int] = {}
        for r in rows:
            src = (r.get("source") or "") if isinstance(r, dict) else ""
            counts[src] = counts.get(src, 0) + 1
        return counts

    def build_count_reconciliation(c0, c1, d, c2, c3, c4, c5):
        """Per portal: fetched - dropped_invalid - dropped_duplicate + saved_added - hidden_by_county == shown.

        c0 rows the portals returned to this search, c1 after the invalid-row filter, d saved rows from earlier
        searches (after the same filter), c2 after merging by tender id, c3 after the second invalid pass,
        c4 after same-source same-title dedup, c5 what is sent (after the county filter)."""
        out: dict[str, dict] = {}
        for src in set(c0) | set(d) | set(c5):
            g = lambda c: c.get(src, 0)
            entry = {
                "fetched": g(c0),
                "dropped_invalid": (g(c0) - g(c1)) + (g(c2) - g(c3)),
                "dropped_duplicate": (g(c1) + g(d) - g(c2)) + (g(c3) - g(c4)),
                "saved_added": g(d),
                "hidden_by_county": g(c4) - g(c5),
                "shown": g(c5),
            }
            entry["balanced"] = (entry["fetched"] - entry["dropped_invalid"] - entry["dropped_duplicate"]
                                 + entry["saved_added"] - entry["hidden_by_county"]) == entry["shown"]
            out[src] = entry
        keys = ("fetched", "dropped_invalid", "dropped_duplicate", "saved_added", "hidden_by_county", "shown")
        total = {k: sum(e[k] for e in out.values()) for k in keys}
        total["balanced"] = all(e["balanced"] for e in out.values())
        return {"by_source": out, "total": total}

    from tender_app.county_match import CountyPlaces, decide as decide_county
    _county_places = CountyPlaces(COUNTY_ALIASES_MAP, SPECIAL_COUNTY_WORDS)

    def match_tender_counties(r, county_list, nations=()):
        if not county_list:
            return True, False
        source_str = (r.get("source") or "").lower()
        if source_str and source_str not in UK_IE_SOURCE_IDS:
            return False, False
        wording = " ".join([r.get("title") or "", r.get("contracting_authority") or "", r.get("description") or ""])
        mentioned = any(reg and reg.search(wording) for reg in map(get_server_county_regex, county_list))
        # the places the notice names decide first; its wording only counts when they do not (R1.3, R1.4)
        verdict = decide_county(r.get("place") or _county_places.place_of(r), county_list, mentioned)
        if verdict is not None:
            return verdict, False
        where = f"{r.get('location') or ''} {r.get('region') or ''}"
        if where.strip():
            for nation in nations:
                hint = NATION_HINTS.get(nation)
                if hint and hint.search(where):
                    return True, False

        if is_location_unstated(r):
            # a Public Contracts Scotland notice, or National Museums Scotland, is in Scotland: out of a Kent search (TF-R1)
            from tender_app.county_match import nation_elsewhere
            if nation_elsewhere(r, county_list):
                return False, False
            return True, True

        return False, False

    # ── Search routes (search_bp) ───────────────────────────────────────────
    # NOTE: Search is FREE — no credit charge. Only AI actions (fit-score, analyse, proposal, etc.) charge credits.
    @app.get("/api/search")
    def api_search():
        q_typed = (request.args.get("q") or "").strip()
        # "software OR cloud NOT legacy": OR becomes the comma the portals already treat as OR; NOT / -word are
        # filtered from the results below (no portal understands them).
        from tender_app.search_terms import parse_operators
        q, q_excludes = parse_operators(q_typed)
        if not q and q_typed and not q_excludes:
            q = q_typed
        page = max(1, int(request.args.get("page") or "1"))
        refresh = request.args.get("refresh") == "1"
        scope = (request.args.get("scope") or request.args.get("source") or "all").strip()
        if not q:
            return jsonify({"error": "missing q"}), 400

        lang = request.args.get("lang", "en").strip().lower()

        def translate_row_list(rows_list):
            if lang not in ("fr", "de", "nl") or not q or not rows_list:
                return rows_list
            texts_to_translate = []
            for row in rows_list:
                for key in ["title", "contracting_authority", "procedure", "status"]:
                    val = row.get(key)
                    if isinstance(val, str) and val.strip():
                        texts_to_translate.append(val)
            unique_texts = list(set(texts_to_translate))
            if unique_texts:
                translated_list = translate_texts(unique_texts, lang, wait=False)
                translation_map = dict(zip(unique_texts, translated_list))
                translated_rows = []
                for row in rows_list:
                    new_row = dict(row)
                    for key in ["title", "contracting_authority", "procedure", "status"]:
                        val = new_row.get(key)
                        if isinstance(val, str) and val.strip():
                            new_row[key] = translation_map.get(val, val)
                    translated_rows.append(new_row)
                return translated_rows
            return rows_list

        use_progressive = request.args.get("progressive", "1") != "0"
        # where a slow answer spent its time, for the server log (see SEARCH_SLOW_LOG_SEC)
        _marks = [("start", time.monotonic())]

        def _mark(step):
            _marks.append((step, time.monotonic()))

        # Ireland-only legacy pagination (only when progressive=0).
        if scope == "etenders_ie" and not use_progressive:
            page_rows, total = search_ie_only_page(q, page=page, page_size=PAGE_SIZE)
            page_rows = translate_row_list(page_rows)
            known_min = (page - 1) * PAGE_SIZE + len(page_rows)
            has_more = len(page_rows) >= PAGE_SIZE
            return jsonify(
                {
                    "query": q,
                    "page": page,
                    "pageSize": PAGE_SIZE,
                    "total": total if total is not None else known_min,
                    "totalExact": total is not None,
                    "hasMore": has_more and total is None,
                    "rows": page_rows,
                    "scope": "etenders_ie",
                    "meta": {
                        "source_counts": {"etenders_ie": total if total is not None else known_min},
                        "total": total if total is not None else known_min,
                        "errors": {},
                        "urgent_count": sum(
                            1 for r in page_rows if r.get("deadline_urgency") == "critical"
                        ),
                        "deadline_alert_days": 10,
                    },
                }
            )

        if scope != "all":
            # Support comma-separated list of portal IDs
            requested_ids = [s.strip() for s in scope.split(",") if s.strip()]
            unknown = [s for s in requested_ids if s not in SOURCES]
            if unknown:
                return jsonify({"error": f"unknown scope: {','.join(unknown)}"}), 400
            # Normalise: if all portals selected, treat as "all"
            if set(requested_ids) == set(SOURCES.keys()):
                scope = "all"

        cache_key = f"{q.lower()}:{scope}"
        job_id = (request.args.get("jobId") or "").strip()

        if use_progressive:
            # Opening the page again (a reload, or the same link in another tab) joins this search if it is still running or
            # finished within the last 15 minutes, instead of asking every portal again. Pressing Search sends refresh=1.
            if request.args.get("resume") == "1" and not refresh:
                from etenders_scraper.sources.progressive_search import RESULTS_FRESH_SEC
                known = get_job(_JOB_BY_CACHE_KEY.get(cache_key, ""))
                if known and (not known.cancelled or getattr(known, "paused", None) is not None) and (known.status == "loading" or time.monotonic() - known.started_at < RESULTS_FRESH_SEC):
                    job_id = known.job_id
                else:
                    refresh = True
            from etenders_scraper.sources.progressive_search import follow_search, settle_time
            _reader, _tab = session.get("username") or "", (request.args.get("tab") or "").strip()[:40]
            if refresh or cache_key not in _JOB_BY_CACHE_KEY:
                _settle = settle_time(_reader, _tab)
                job = start_progressive_search(q, scope, **({"settle_sec": _settle} if _settle else {}))
                _JOB_BY_CACHE_KEY[cache_key] = job.job_id
                job_id = job.job_id
            elif job_id:
                # A jobId this server does not know (made up by an API caller, or from before a restart) follows the search
                # already running for the same words and portals: starting a new one on every poll kept a portal "running"
                # with 0 rows for minutes (UI test 9 Dec, YORtender over the API).
                job = get_job(job_id) or get_job(_JOB_BY_CACHE_KEY.get(cache_key, ""))
            else:
                job = get_job(_JOB_BY_CACHE_KEY.get(cache_key, ""))

            if job is None:
                job = start_progressive_search(q, scope)
                _JOB_BY_CACHE_KEY[cache_key] = job.job_id
                job_id = job.job_id

            # Who is following which search: a tab that starts a new one lets go of its last, and a search nobody follows stops.
            follow_search(job, _reader, _tab)
            job_id = job.job_id  # also when this request joined a search already known: the page needs it to follow, stop or retry it
            rows, meta, phase = job_snapshot(job)
            if phase == "complete" and not getattr(job, "cancelled", False):  # a stopped search is not the whole answer
                SEARCH_CACHE[cache_key] = (rows, meta)
            total = meta.get("total", len(rows))
            total_exact = bool(meta.get("totalExact"))
            # what the portals returned to THIS search, before saved rows from earlier searches are added below
            live_tender_ids = {generate_tender_id(r) for r in rows}
        else:
            if refresh or cache_key not in SEARCH_CACHE:
                rows, meta = search_single_source(q, scope)
                SEARCH_CACHE[cache_key] = (rows, meta)
            else:
                rows, meta = SEARCH_CACHE[cache_key]
            phase = "complete"
            job_id = ""
            total = len(rows)
            total_exact = True
            live_tender_ids = {generate_tender_id(r) for r in rows}

        _mark("portal rows")
        # Translate search list query results
        rows = translate_row_list(rows)
        _c0 = count_by_source(rows)
        # Filter out fake / error-page / synthetic rows before saving to DB
        rows = [r for r in rows if not _is_invalid_tender_row(r, q)]
        _c1 = count_by_source(rows)

        # Upsert live scraped tenders into DB master store
        if rows:
            if use_progressive and job is not None:
                # A growing result list is re-read on every poll; only store rows not yet stored.
                new_rows = []
                for r in rows:
                    tid = generate_tender_id(r)
                    if tid and tid not in job.upserted_ids:
                        job.upserted_ids.add(tid)
                        new_rows.append(r)
                save_tenders_later(new_rows)
            else:
                upsert_tenders(rows)

        _mark("save new rows")
        # Re-test 23 Nov (item 12), measured on the live site: a poll of a search that had already finished still took 2.8 to 3.6 s, all of
        # it these stored-notice, index and CPV reads, repeated on every poll of the same search. They do not change while a search runs,
        # so they are read once per search and kept for SEARCH_DB_PART_TTL_SEC (the live portal rows and the saved fallback are not cached).
        import time as _time_mod
        _part_key = (q.lower(), scope, lang)

        def _read_stored_part():
            """The stored-notice, index, CPV and saved Find a Tender reads of this search. Under load they took 20 to 70 s, and
            the first answer waited for them, so the page had no rows, no job and no Stop button that long; past 100 s the
            gateway answered 524 and the page sat on "Searching… 0 of 8" (10 Dec live test). They now run beside the search."""
            # Query database master store for stored tenders matching query q
            db_rows = search_tenders_db(q, limit=500)
            if db_rows:
                from etenders_scraper.sources.world_portals import old_undated_copy
                db_rows = translate_row_list([r for r in db_rows if not old_undated_copy(r)])
                db_rows = [r for r in db_rows if not _is_invalid_tender_row(r, q)]
                from tender_app.tender_index import is_about as _is_about
                _terms = split_terms(q)
                for _r in db_rows:
                    if not _is_about(_r, _terms):
                        _r["passing_mention"] = True  # only a passing mention: listed with the weaker matches, not dropped (#152 retest)
            # The scheduled index of the slow scraped portals (Public Contracts Scotland): its stored notices are in the first page of results,
            # and the live search tops them up (docs/PORTAL_INDEX_DESIGN.md step 3). SEARCH_USE_INDEX=0 returns to live-only.
            index_rows = []
            index_fresh = {}
            if _use_index:
                try:
                    from tender_app import tender_index as _ti
                    _ic = get_db_connection()
                    try:
                        _icur = _ic.cursor()
                        index_rows = _ti.search_notices(_icur, split_terms(q), None if scope == "all" else [s.strip() for s in scope.split(",")])
                        index_fresh = _ti.freshness(_icur) if index_rows else {}
                    finally:
                        _ic.close()
                    index_rows = [r for r in translate_row_list(index_rows) if not _is_invalid_tender_row(r, q)]
                except Exception as exc:  # the index is a shortcut: a failure must never cost the search its rows
                    print(f"[Search] index read skipped: {exc}", flush=True)
                    index_rows, index_fresh = [], {}
            # Notices filed under the CPV codes of the trade searched ("plumbing" -> 4533...) are added even when the word is
            # not in their title or description, and a one-letter typo of the trade ("lumbing") still finds them.
            _cpv_rows = []
            if _use_index:
                try:
                    from tender_app import tender_index as _ti
                    _cc = get_db_connection()
                    try:
                        _cpv_rows = _ti.cpv_notices(_cc.cursor(), split_terms(q), None if scope == "all" else [s.strip() for s in scope.split(",")])
                    finally:
                        _cc.close()
                    _cpv_rows = [r for r in translate_row_list(_cpv_rows) if not _is_invalid_tender_row(r, q)]
                except Exception as exc:  # CPV matching is a top-up: a failure must never cost the search its rows
                    print(f"[Search] CPV match skipped: {exc}", flush=True)
                    _cpv_rows = []
            # Saved Find a Tender and Contracts Finder notices are part of every search of those portals, whatever the live call does
            # (re-test 4 Dec, A1: a finished live check replaced them, and the same search gave different tenders on each run).
            _saved_ocds = []
            if _use_index:
                try:
                    from tender_app import tender_index as _ti
                    _fc = get_db_connection()
                    try:
                        for _src in _ocds_sources_searched(scope):
                            _saved_ocds += _ti.stored_rows(_fc.cursor(), split_terms(q), [_src], limit=SEARCH_SAVED_OCDS_LIMIT)
                    finally:
                        _fc.close()
                    _saved_ocds = [r for r in translate_row_list(_saved_ocds) if not _is_invalid_tender_row(r, q)]
                except Exception as exc:  # the saved copy is a top-up: a failure must never cost the search its rows
                    print(f"[Search] saved notices skipped: {exc}", flush=True)
                    _saved_ocds = []
            return {"at": _time_mod.time(), "db": list(db_rows or []), "index": list(index_rows),
                    "fresh": dict(index_fresh), "cpv": list(_cpv_rows), "saved": list(_saved_ocds)}

        def _store_part(part):
            _SEARCH_DB_PART[_part_key] = part
            if len(_SEARCH_DB_PART) > 60:
                for _k in sorted(_SEARCH_DB_PART, key=lambda k: _SEARCH_DB_PART[k]["at"])[:20]:
                    _SEARCH_DB_PART.pop(_k, None)

        _done = threading.Event()

        def _read_in_background():
            try:
                with _SEARCH_DB_TURN:
                    if getattr(job, "paused", None) is not None:
                        return  # its reader has moved on; coming back reads them then
                    _SEARCH_DB_INFLIGHT[_part_key] = _time_mod.time()  # its time counts from its turn
                    _store_part(_read_stored_part())
            except Exception as exc:  # the stored rows are a top-up: an empty part ends the wait instead of holding the search
                print(f"[Search] stored notices skipped: {exc}", flush=True)
                _store_part({"at": _time_mod.time(), "db": [], "index": [], "fresh": {}, "cpv": [], "saved": []})
            finally:
                _SEARCH_DB_INFLIGHT.pop(_part_key, None)
                _done.set()

        _is_poll = bool((request.args.get("jobId") or "").strip())
        _use_index = os.environ.get("SEARCH_USE_INDEX", "1") != "0"
        _part = _SEARCH_DB_PART.get(_part_key)
        stored_pending = False
        if not use_progressive:
            _part = _read_stored_part()   # one answer, no polls to carry the rest
            _store_part(_part)
        else:
            _fresh = _part is not None and _time_mod.time() - _part["at"] < SEARCH_DB_PART_TTL_SEC
            # a new search reads afresh; a poll re-reads only when its copy is too old
            _hung = _time_mod.time() - _SEARCH_DB_INFLIGHT.get(_part_key, _time_mod.time()) >= SEARCH_DB_PART_WAIT_SEC
            if (not _is_poll or not _fresh) and (_part_key not in _SEARCH_DB_INFLIGHT or _hung):
                _SEARCH_DB_INFLIGHT[_part_key] = _time_mod.time()
                threading.Thread(target=_read_in_background, daemon=True, name="search-stored-part").start()
                # a quick database answers within this request, as before; only a slow one is left to the polls
                if _done.wait(SEARCH_DB_PART_QUICK_SEC):
                    _part = _SEARCH_DB_PART.get(_part_key)
            _started = _SEARCH_DB_INFLIGHT.get(_part_key)
            # until the new read is in, the search is not complete (polls go on), and a copy from before is shown meanwhile
            stored_pending = (_started is not None and _time_mod.time() - _started < SEARCH_DB_PART_WAIT_SEC
                              and not getattr(job, "cancelled", False))   # a stopped search stays stopped
        if _part is None:
            _part = {"at": 0, "db": [], "index": [], "fresh": {}, "cpv": [], "saved": []}
        db_rows, index_rows, index_fresh, _cpv_rows = list(_part["db"]), list(_part["index"]), dict(_part["fresh"]), list(_part["cpv"])
        _saved_ocds = list(_part.get("saved") or [])
        if stored_pending:
            meta = dict(meta) if isinstance(meta, dict) else {}
            meta["stored_loading"] = True
            if phase == "complete":
                phase = "loading"
        # A portal that could not answer (Find a Tender answers HTTP 429 under load) or is still running is said to be served
        # from its saved notices (Re-test 5 TN4); the notices themselves are in the result either way.
        failed_ocds = _ocds_portals_needing_saved(meta, rows, scope)
        if failed_ocds and _saved_ocds:
            meta["served_from_saved"] = {src: sum(1 for r in _saved_ocds if r.get("source") == src) for src in failed_ocds}
        index_rows = list(index_rows) + list(_saved_ocds)
        if _cpv_rows:
            meta["matched_by_cpv"] = len(_cpv_rows)
            index_rows = list(index_rows) + _cpv_rows
        db_rows = list(index_rows) + list(db_rows or [])
        _mark("stored notices")
        _d = count_by_source(db_rows or [])

        # Combine live results + stored DB results, live first
        rows = [r for r in list(rows) + list(db_rows) if generate_tender_id(r)]
        _c2 = count_by_source(rows)

        # P1a: Filter out fake / error-page / login-wall rows before sending to client.
        rows = [r for r in rows if not _is_invalid_tender_row(r, q)]
        _c3 = count_by_source(rows)

        # P1b: the copies of one notice (live and saved) become one row: the live one, with what it lacks taken from the saved.
        rows = merge_copies(rows)
        for i, r in enumerate(rows):
            src = r.get("source")
            if src in _OCDS_IDS and src in SOURCES and r.get("source_label") != SOURCES[src]["label"]:
                rows[i] = {**r, "source_label": SOURCES[src]["label"]}  # one name per portal, however old the saved row

        # P1c / S4: the same notice published on two portals (Find a Tender and Contracts Finder both carry framework and YPO
        # notices): same buyer and title, or nearly the same title with the same deadline, is one tender; the first row is
        # kept and remembers the other portals in `also_on`. A copy that only partly matches is left out of the list and
        # the count, and sent in meta.possible_duplicates for the page's collapsed group.
        from tender_app.notice_merge import merge_across_portals
        rows, possible_duplicates = merge_across_portals(rows)
        _c4 = count_by_source(rows)

        if q_excludes:
            def _row_text(r):
                return " ".join(str(r.get(k) or "") for k in (
                    "title", "description", "scope", "abstract", "contracting_authority", "authority_name",
                    "supplier_name", "awarded_supplier", "cpv_description")).lower()
            rows = [r for r in rows if not any(x in _row_text(r) for x in q_excludes)]

        total = len(rows)

        if q and q.strip() and q.strip().lower() != "all":
            q_terms = split_terms(q)
            if q_terms:
                for r in rows:
                    sup = (r.get("supplier_name") or r.get("awarded_supplier") or r.get("supplier") or r.get("winner") or "").lower()
                    sub = (r.get("subcontractor") or r.get("framework_members") or "").lower()
                    auth = (r.get("contracting_authority") or r.get("authority_name") or "").lower()
                    desc = (r.get("description") or r.get("scope") or r.get("abstract") or "").lower()
                    title = (r.get("title") or "").lower()
                    # which of the comma-separated terms this row contains (the page shows them as chips)
                    hits = [t for t in q_terms if t in f"{title} {sup} {sub} {auth} {desc}"]
                    if hits and len(q_terms) > 1:
                        r["matched_terms"] = sorted(set(hits) | set(r.get("matched_terms") or []), key=q_terms.index)
                    if r.get("_match_reason"):
                        continue
                    if any(t in title for t in q_terms):
                        r["_match_reason"] = "title"
                    elif any(t in sup for t in q_terms):
                        r["_match_reason"] = "supplier name"
                    elif any(t in sub for t in q_terms):
                        r["_match_reason"] = "subcontractor"
                    elif any(t in auth for t in q_terms):
                        r["_match_reason"] = "authority"
                    elif any(t in desc for t in q_terms):
                        r["_match_reason"] = "scope text"

        # Mark what the portals themselves returned for this query. A portal matches on text the list row does not carry
        # (an eTenders Ireland / NI row has only a title and a buyer), so the page must not drop these rows just because
        # the word is not in the fields it can see: it files them under "Returned by the portal" instead.
        for r in rows:
            if generate_tender_id(r) in live_tender_ids:
                r["_portal_hit"] = True

        # A search of one or more chosen portals ("a" or "a,b,c") returns those portals' tenders only: the list also holds tenders saved by
        # earlier searches of other portals, which the page would otherwise have to download and then discard.
        if scope and scope != "all":
            _wanted = {x.strip() for x in scope.split(",") if x.strip()}
            if _wanted:
                rows = [r for r in rows if not r.get("source") or r.get("source") in _wanted]
                total = len(rows)

        # A notice with no location of its own takes it from its region code or the buyer's postcode, and says which (re-test 3 T7).
        # TF-R1: first the buyer's county (its address, or a council's own name: Kent County Council, County Hall, Maidstone
        # -> Kent), which is what the county filter goes by; only then a region, before the notice is called "no location".
        from tender_app.regions import infer_notice_location
        from tender_app.county_match import place_from_buyer, mark_national_framework
        for r in rows:
            if not is_location_unstated(r):
                continue
            if mark_national_framework(r):  # S2: a UK-wide framework is not "no location stated"
                continue
            if (r.get("source") or "").lower() in UK_IE_SOURCE_IDS and place_from_buyer(r, _county_places):
                continue
            found = infer_notice_location(r)
            if found:
                r["location"], r["location_source"] = found
        # S2 (9 Dec evening): 39 notices were hidden as "no location stated" in an Essex/Kent/Suffolk search. One still
        # without a place takes the county its buyer's other notices give.
        try:
            from tender_app.county_match import fill_from_same_buyer
            fill_from_same_buyer([r for r in rows if (r.get("source") or "").lower() in UK_IE_SOURCE_IDS], _county_places)
        except Exception as _e:  # noqa: BLE001
            print("[search] same-buyer location not filled:", _e)

        # S3: a notice with no value takes the one its description states, marked "from description"
        from tender_app.value_text import fill_value_from_description
        for r in rows:
            fill_value_from_description(r)

        # Where each UK / Ireland notice is, for the county filter here and in the page
        for r in rows:
            if (r.get("source") or "").lower() in UK_IE_SOURCE_IDS:
                r["place"] = _county_places.place_of(r)

        # Filter by Counties if specified
        counties_raw = request.args.get("counties", "").strip()
        whole_nations = [n.strip() for n in request.args.get("nations", "").split(",") if n.strip() in NATION_HINTS]
        county_filter_info = None
        if counties_raw:
            county_list = [c.strip() for c in counties_raw.split(",") if c.strip()]
            if county_list:
                # Count what the filter removes, per portal that was part of this search, so the
                # page can say so -- otherwise a portal that finished with rows shows nothing.
                scope_ids = set(SOURCES) if scope == "all" else {s.strip() for s in scope.split(",") if s.strip()}
                kept_rows = []
                hidden_by_source: dict[str, int] = {}
                unstated_count = 0
                for r in rows:
                    kept, unstated = match_tender_counties(r, county_list, whole_nations)
                    if kept:
                        if unstated:
                            r["location_not_stated"] = True
                            unstated_count += 1
                        kept_rows.append(r)
                    elif r.get("source") in scope_ids:
                        hidden_by_source[r["source"]] = hidden_by_source.get(r["source"], 0) + 1
                rows = kept_rows
                total = len(rows)
                county_filter_info = {
                    "counties": len(county_list),
                    "hidden_total": sum(hidden_by_source.values()),
                    "hidden_by_source": hidden_by_source,
                    "unstated_total": unstated_count,
                }

        # Undo wrong-charset damage in the text fields ("â" for an en dash) before the rows reach the page
        for _r in rows:
            fix_row_text(_r)

        # A Find a Tender corrigendum names the notice it changes; say which one (each page is read once, in the background:
        # the search never waits for it)
        try:
            from etenders_scraper.sources.find_tender import attach_corrigendum_links
            attach_corrigendum_links(rows, wait=False)
        except Exception as exc:  # the link is a convenience: a failure must never cost the search its rows
            print(f"[Search] corrigendum links skipped: {exc}", flush=True)

        _mark("merge and filter")
        _spent = _marks[-1][1] - _marks[0][1]
        if _spent >= float(os.environ.get("SEARCH_SLOW_LOG_SEC", "3")):
            _steps = ", ".join(f"{name} {at - _marks[i][1]:.1f}s" for i, (name, at) in enumerate(_marks[1:]))
            print(f"[Search] slow answer {_spent:.1f}s for {q[:40]!r} ({len(rows)} rows): {_steps}", flush=True)

        # Recalculate source counts and total in meta to reflect all deduplicated combined rows
        source_counts = {}
        for r in rows:
            src = r.get("source")
            if src:
                source_counts[src] = source_counts.get(src, 0) + 1
        if not isinstance(meta, dict):
            meta = {}
        meta["source_counts"] = source_counts
        meta["reconciliation"] = build_count_reconciliation(_c0, _c1, _d, _c2, _c3, _c4, count_by_source(rows))
        # only those whose likely twin is still in the list (the county filter and exclusions apply to them too)
        _shown_titles = {(r.get("title"), r.get("source")) for r in rows}
        meta["possible_duplicates"] = [p for p in possible_duplicates
                                       if (p["maybe_same_as"].get("title"), p["maybe_same_as"].get("source")) in _shown_titles]
        if county_filter_info:
            meta["county_filter"] = county_filter_info
        else:
            meta.pop("county_filter", None)
        if index_fresh:
            # how old the stored list of each scraped portal is, so it is never presented as live
            meta["index_freshness"] = {s: {**f, "stored_rows": sum(1 for r in index_rows if r.get("source") == s)} for s, f in index_fresh.items()}

        # Say, per portal, what it returned to this search and how that relates to what is on screen:
        # `count` is what the portal answered with, `shown` the rows in the list now, `stored` those of
        # them that were saved by earlier searches (the list always includes those), and
        # `hidden_by_county` what the county filter took out. Without this a portal that returned
        # nothing looks the same as one whose rows were filtered or came from an earlier search.
        portal_results = meta.get("portal_results")
        if use_progressive and isinstance(portal_results, dict):
            stored_by_source: dict[str, int] = {}
            stored_at_by_source: dict[str, str] = {}
            for r in rows:
                src = r.get("source")
                if src and generate_tender_id(r) not in live_tender_ids:
                    stored_by_source[src] = stored_by_source.get(src, 0) + 1
                    at = str(r.get("stored_at") or r.get("indexed_at") or "")
                    if at and at > stored_at_by_source.get(src, ""):
                        stored_at_by_source[src] = at
            hidden_by_county = (county_filter_info or {}).get("hidden_by_source", {})
            for sid, pr in portal_results.items():
                pr["shown"] = source_counts.get(sid, 0)
                pr["stored"] = stored_by_source.get(sid, 0)
                pr["storedAt"] = None
                if stored_at_by_source.get(sid):
                    try:
                        pr["storedAt"] = datetime.fromisoformat(stored_at_by_source[sid]).timestamp()
                    except ValueError:
                        pass
                if not pr.get("savedAt"):
                    # saved notices from the index shown for this portal: the newest time one was read from it
                    seen = [str(r.get("indexed_at")) for r in rows if r.get("source") == sid and r.get("from_saved") and r.get("indexed_at")]
                    if seen:
                        try:
                            pr["savedAt"] = datetime.fromisoformat(max(seen)).timestamp()
                        except ValueError:
                            pass
                    if pr.get("savedAt") and pr.get("status") == "ok" and not pr.get("partial"):
                        pr["savedAt"] = None  # the live answer is in
                pr["hidden_by_county"] = hidden_by_county.get(sid, 0)
                rec = meta["reconciliation"]["by_source"].get(sid) or {}
                pr["dropped_invalid"] = rec.get("dropped_invalid", 0)
                pr["dropped_duplicate"] = rec.get("dropped_duplicate", 0)
        return jsonify(
            {
                "query": q_typed or q,
                "page": 1,
                "pageSize": len(rows) or PAGE_SIZE,
                "total": total,
                "totalExact": total_exact,
                "hasMore": False,
                "rows": rows,
                "scope": scope,
                "apiVersion": API_VERSION,
                "searchPhase": phase,
                "jobId": job_id or None,
                "meta": meta,
            }
        )

    @app.post("/api/search/stop")
    def api_search_stop():
        body = request.get_json(silent=True) or {}
        job_id = (body.get("jobId") or request.args.get("jobId") or "").strip()
        source_id = (body.get("sourceId") or request.args.get("sourceId") or "").strip()
        
        if not job_id:
            return jsonify({"ok": False, "error": "missing jobId"}), 400
            
        from etenders_scraper.sources.progressive_search import stop_all_search, stop_source_search
        
        if source_id:
            ok = stop_source_search(job_id, source_id)
        else:
            ok = stop_all_search(job_id)
            
        if not ok:
            return jsonify({"ok": False, "error": "job not found"}), 404
            
        return jsonify({"ok": True})

    @app.post("/api/search/resume")
    def api_search_resume():
        body = request.get_json(silent=True) or {}
        job_id = (body.get("jobId") or request.args.get("jobId") or "").strip()
        source_id = (body.get("sourceId") or request.args.get("sourceId") or "").strip()
        
        if not job_id:
            return jsonify({"ok": False, "error": "missing jobId"}), 400
            
        from etenders_scraper.sources.progressive_search import resume_all_search, resume_source_search
        
        if source_id:
            ok = resume_source_search(job_id, source_id)
        else:
            ok = resume_all_search(job_id)
            
        if not ok:
            return jsonify({"ok": False, "error": "job not found"}), 404

        return jsonify({"ok": True})

    @app.post("/api/search/retry")
    def api_search_retry():
        """Run one portal of a search again (after it failed, timed out or came back empty)."""
        body = request.get_json(silent=True) or {}
        job_id = (body.get("jobId") or "").strip()
        source_id = (body.get("sourceId") or "").strip()
        if not job_id or not source_id:
            return jsonify({"ok": False, "error": "jobId and sourceId are required"}), 400

        from etenders_scraper.sources.progressive_search import retry_source_search

        result = retry_source_search(job_id, source_id)
        if result is None:
            return jsonify({"ok": False, "error": "job not found"}), 404
        if result is False:
            return jsonify({"ok": False, "error": "that portal is not part of this search"}), 400
        return jsonify({"ok": True})

    @app.get("/api/tender/<resource_id>")
    def api_tender_legacy(resource_id: str):
        """Backward-compatible Ireland detail endpoint (original app)."""
        return api_tender("etenders_ie", resource_id)

    @app.get("/api/tender/<source>/<resource_id>")
    def api_tender(source: str, resource_id: str):
        if source not in SOURCES:
            return jsonify({"error": "unknown source"}), 404
        
        refresh = request.args.get("refresh") == "1"
        resp = _tender_detail_json(source, resource_id, bypass_cache=refresh)
        if isinstance(resp, tuple):
            return resp
            
        if hasattr(resp, "get_json"):
            detail = resp.get_json()
        else:
            return resp

        # Translate tender details notice
        lang = request.args.get("lang", "en").strip().lower()
        if lang in ("fr", "de", "nl") and isinstance(detail, dict):
            keys_to_translate = ["title", "description", "contracting_authority", "procedure", "procurement_type", "status"]
            texts_to_translate = []
            keys_found = []
            for key in keys_to_translate:
                val = detail.get(key)
                if isinstance(val, str) and val.strip():
                    texts_to_translate.append(val)
                    keys_found.append(key)
            if texts_to_translate:
                translated_texts = translate_texts(texts_to_translate, lang)
                for key, trans_val in zip(keys_found, translated_texts):
                    detail[key] = trans_val
            return jsonify(detail)

        return resp

    @app.get("/api/tender-docs/<source>/<resource_id>")
    def api_tender_docs(source: str, resource_id: str):
        """List documents available on the CfT documents tab. For Find a Tender and Contracts Finder the documents
        are read, so the list can show page counts, what was not read and where the pack is (no AI, no credits)."""
        cfg = SOURCES.get(source)
        if not cfg:
            return jsonify({"docs": [], "supported": False})
        gathered = gather_tender_pack(source, resource_id, request.args.get("detail_url") or "")
        if gathered:
            from tender_app import tender_pack
            view = tender_pack.view(*gathered)
            docs = [d for d in view["documents"] if d["kind"] != "notice"]
            return jsonify({"docs": docs, "supported": True, "count": len(docs), "pack": view})

        if cfg.get("type") == "etenders":
            docs = list_cft_documents(cfg["base_url"], resource_id)
            return jsonify({"docs": docs, "supported": True, "count": len(docs)})
        else:
            detail_url = request.args.get("detail_url") or ""
            docs = list_non_etenders_documents(source, resource_id, detail_url)
            return jsonify({"docs": docs, "supported": True, "count": len(docs)})

    @app.get("/api/tender-deep/<source>/<resource_id>")
    def api_tender_deep(source: str, resource_id: str):
        """Crawl the notice, its sub-pages and documents for response forms, portals and deadlines."""
        result = _run_deep_scrape(source, resource_id, request.args.get("refresh") == "1")
        if result is None:
            return jsonify({"ok": False, "error": "unknown source"}), 404
        return jsonify(result)

    def _load_bidder_context(username: str, profile_id, pieces: dict | None = None) -> tuple[str, str]:
        """Return (company name, profile + answer-bank text) for the selected company profile.

        pieces, when given, is filled with the parts kept apart ("profile", "answer_bank", "documents", "docs_key"), so
        the fit check can give each its own room instead of one text cut at 6,000 characters."""
        name, parts = "", []
        _pieces = pieces if pieces is not None else {}
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            if profile_id:
                cur.execute("SELECT id, name, profile_text, meta_json FROM company_profiles WHERE id=%s AND username=%s",
                            (profile_id, username))
            else:
                cur.execute("SELECT id, name, profile_text, meta_json FROM company_profiles WHERE username=%s "
                            "ORDER BY is_default DESC, id DESC LIMIT 1", (username,))
            prow = cur.fetchone()
            pid = None
            if prow:
                pid, name = prow[0], prow[1] or ""
                parts.append(f"COMPANY PROFILE ({name}):\n{(prow[2] or '')[:6000]}")
                if prow[3] and prow[3] not in ("{}", ""):
                    parts.append(f"COMPANY DETAILS (JSON):\n{prow[3][:4000]}")
            cur.execute("SELECT category, question, answer FROM answer_bank WHERE username=%s "
                        "AND (profile_id=%s OR profile_id IS NULL) ORDER BY category, id LIMIT 60", (username, pid))
            _profile_n = len(parts)
            ab = [f"[{r[0]}] Q: {r[1]}\nA: {r[2]}" for r in cur.fetchall()]
            if ab:
                parts.append("APPROVED ANSWER BANK:\n" + "\n\n".join(ab)[:8000])
                _pieces["answer_bank"] = "\n\n".join(ab)[:8000]
            _pieces["profile"] = "\n\n".join(parts[:_profile_n])
            # 11 Dec: the company's documents on file (policies, certificates, insurance) are evidence too: a Social Value
            # policy uploaded to the company still got "No evidence for Social Value" and the same score every time.
            if pid:
                cur.execute("SELECT id, filename, file_path, file_size, issue_date, expiry_date, uploaded_at "
                            "FROM company_profile_documents WHERE profile_id=%s AND username=%s ORDER BY id",
                            (pid, username))
                _docs = [{"id": r[0], "filename": r[1], "file_path": r[2], "file_size": r[3], "issue_date": r[4],
                          "expiry_date": r[5], "uploaded_at": str(r[6] or "")} for r in cur.fetchall()]
                if _docs:
                    from tender_app import company_evidence as _ce
                    from tender_app.doc_date_extractor import extract_text_from_file as _read_doc
                    _block = _ce.documents_block(_docs, _read_doc)
                    if _block:
                        parts.append("COMPANY DOCUMENTS ON FILE:\n" + _block)
                        _pieces["documents"] = _block
                    _pieces["docs_key"] = _ce.fingerprint(_docs)
            cur.close()
            conn.close()
        except Exception as e:
            print("deep-analysis profile load failed:", e)
        if pid:   # 10 Dec: the company's key people and their qualifications count towards the fit
            from tender_app import key_people as _kp
            _ppl = _key_people_for(get_db_connection, username, pid, with_cv_text=False)
            if _ppl:
                parts.append(_kp.block(_ppl)[:5000])
                _pieces["profile"] = (_pieces.get("profile", "") + "\n\n" + _kp.block(_ppl)[:5000]).strip()
        from tender_app import bid_company as _bc
        _bc.log(f"bidder-context:{request.path}", username, profile_id, name, {"id": pid, "name": name} if name else None)
        return name, "\n\n".join(parts)

    _BID_CHECK_CACHE: dict = {}

    @app.post("/api/bid-check")
    @rate_limit(20, 3600)
    def api_bid_check():
        """Bid / no-bid advice from the notice and the company profile, before any credits are spent (fix plan M16:
        "Before drafting, Civenta should score fit and show a short verdict"). One AI call, no credits, cached for
        14 days per tender, wording of the notice, profile and evidence, 20 an hour per user. The full check runs again on the documents during
        generation."""
        from tender_app.bid_decision import decision_prompt, assess_bid, kept_reading
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        t = body.get("tender") if isinstance(body.get("tender"), dict) else {}
        profile_id = body.get("profile_id") or None
        # A custom tender (uploaded or pasted) has no notice: the client sends an excerpt of its text instead.
        own_text = str(body.get("text") or "").strip()[:12000]
        # The company's evidence is read first: the saved answer is reused only while the profile, Answer Bank and
        # documents on file are unchanged (11 Dec: "always 38/100" after uploading the Social Value policy).
        _bp: dict = {}
        company, bidder_text = _load_bidder_context(username, profile_id, _bp)
        key = (username, str(t.get("source") or ""), str(t.get("resource_id") or t.get("title") or "")[:200], str(profile_id),
               hashlib.sha1(own_text.encode("utf-8", "ignore")).hexdigest() if own_text else "",
               hashlib.sha1(bidder_text.encode("utf-8", "ignore")).hexdigest(), _bp.get("docs_key", ""))
        # Kept in the database too: in memory only, a restart or the other server process gave the same company new advice
        # on the same tender. "3" is the version of the rules in bid_decision.py: raise it when they change.
        _keep_days = 14
        _keep_as = (f"{key[1]}:{key[2]}"[:300], "bidcheck3:" + hashlib.sha1(json.dumps(key).encode("utf-8")).hexdigest()[:24])
        if not bidder_text:
            return jsonify({"ok": False, "error": "Select a company profile first."}), 400
        hit = _BID_CHECK_CACHE.get(key)
        _saved = hit[1] if hit else (_deep_saved_get(username, *_keep_as, max_age_hours=_keep_days * 24) or {}).get("readings")
        readings = [r for r in _saved or [] if isinstance(r, dict) and time.time() - float(r.get("at") or 0) < _keep_days * 86400]

        def _reuse(r):
            return jsonify({"ok": True, "decision": r["decision"], "basis": "notice", "cached": True})

        def _thin(text):
            return len(text.strip()) < 200 or bool(re.search(r"public (?:procurement )?notice #", text, re.I))
        # A stand-in or a one-line notice is not enough to judge fit: say so rather than advise "No-bid" on nothing
        # (the EEF check said "no usable scope" because a stand-in description had replaced the real one).
        desc = own_text if len(own_text) >= 200 else str(t.get("description") or "")
        if own_text and len(own_text) >= 200:
            t = {**t, "title": None if re.match(r"analy[sz]ing ", str(t.get("title") or ""), re.I) else t.get("title"),
                 "contracting_authority": None if re.match(r"analy[sz]ing ", str(t.get("contracting_authority") or ""), re.I)
                 else t.get("contracting_authority")}
        if _thin(desc):
            # The row alone cannot show whether the buyer changed the notice: the notice itself is read again once a day.
            if readings and time.time() - float(readings[-1].get("seen") or readings[-1]["at"]) < 86400:
                return _reuse(readings[-1])
            try:
                stored = _get_tender_details_dict(str(t.get("source") or ""), str(t.get("resource_id") or "")) or {}
                if not stored.get("_stub") and len(str(stored.get("description") or "")) > len(desc):
                    desc = str(stored.get("description") or "")
                    t = {**t, **{k: v for k, v in stored.items() if v and k in ("title", "contracting_authority", "cpv_codes")}}
            except Exception:
                pass
        if _thin(desc):
            if readings:   # the portal did not answer: the advice given on the full notice stands
                return _reuse(readings[-1])
            return jsonify({"ok": True, "decision": None, "basis": "notice",
                            "note": "The notice has too little detail to judge fit. The full check runs on the documents while drafting."})
        # The buyer changed the notice since: new advice, not the one given on the old wording.
        _same = kept_reading(readings, desc)
        if _same:
            if time.time() - float(_same.get("seen") or _same["at"]) > 86400:
                _same["seen"] = time.time()
                _BID_CHECK_CACHE[key] = (time.time(), readings)
            return _reuse(_same)
        t = {**t, "description": desc}
        notice = {
            "tender_title": t.get("title"),
            "contracting_authority": t.get("contracting_authority"),
            "notice_type": t.get("procedure") or t.get("notice_type"),
            "contract_value": {"estimated": t.get("estimated_value_eur") or t.get("value")},
            "scope_of_work": {"summary": str(t.get("description") or "")[:6000]},
            "cpv": t.get("cpv") or t.get("cpv_codes"),
        }
        provider, key_, model = get_ai_credentials()
        api_key = key_ if (provider != "deepseek" or key_) else DEEPSEEK_API_KEY

        def _call(system, user, max_tokens):
            return call_chat_api(system=system, user=user, max_tokens=max_tokens, temperature=0.0,
                                 response_format_json=True, provider=provider, api_key=api_key, model=model)

        prompt = decision_prompt(notice, company=company or "the company",
                                 company_data=(_bp.get("profile") or bidder_text)[:9000],
                                 company_context=_bp.get("documents", ""), answer_bank=_bp.get("answer_bank", ""),
                                 warnings=[], closed=False)
        if _bp.get("documents"):
            prompt += ("\n\nCOMPANY DOCUMENTS above lists the policies, certificates and insurance the company has on file. "
                       "A current policy on a criterion's subject (social value, sustainability or environment, quality, "
                       "complaints, business continuity or contingency, health and safety) is at least \"partial\" evidence "
                       "for that criterion, and a current certificate or insurance named there meets the matching "
                       "pass/fail requirement (\"met\"). Name the document in \"evidence\". Do not say \"none found\" for "
                       "a subject a listed document covers.")
        if own_text and len(own_text) >= 200:
            prompt += ("\n\nThe text above is taken from the buyer's own documents that the bidder attached (excerpts, not all of "
                       "them). Judge the fit on the specification and criteria it states; do not say the documents give no "
                       "criteria or scope if it does.")
        else:
            prompt += ("\n\nOnly the public notice is available at this point, not the full tender documents: judge the "
                       "fit on the work described, and keep criteria to the main areas of work it names.")
        decision = assess_bid(_call, prompt, [], False)
        if not decision:
            return jsonify({"ok": False, "error": "The fit check could not run. You can still generate."}), 502
        from tender_app.bid_release5 import fix_weighting_claims
        fix_weighting_claims(decision, own_text or desc)  # 8 Dec: "no quality/price weighting" when the ITT gives it
        # Which portal holds the documents, from the full notice (the search row's description is shortened).
        from tender_app.bid_release5 import portal_hint as _portal_hint
        decision["portal_hint"] = _portal_hint(f"{desc} {t.get('url') or ''} {t.get('detail_url') or ''}")
        from tender_app.notice_kind import is_pre_market
        decision["notice_kind"] = "pre_market" if is_pre_market(
            desc, fields=(t.get("title"), t.get("procedure"), t.get("notice_type"))) else "tender"
        readings = [*readings, {"at": time.time(), "text": desc[:12000], "decision": decision}][-4:]
        _BID_CHECK_CACHE[key] = (time.time(), readings)
        _deep_saved_put(username, *_keep_as, {"readings": readings})
        if t.get("source") and (t.get("resource_id") or t.get("title")):
            from tender_app import fit_sync as _fit_sync
            _fit_sync.record_decision_score(get_db_connection, username, str(t.get("source")), str(t.get("resource_id") or ""),
                                            str(t.get("title") or ""), profile_id, decision)
        if len(_BID_CHECK_CACHE) > 500:
            for k in sorted(_BID_CHECK_CACHE, key=lambda k: _BID_CHECK_CACHE[k][0])[:100]:
                _BID_CHECK_CACHE.pop(k, None)
        return jsonify({"ok": True, "decision": decision, "basis": "notice", "cached": False})

    @app.post("/api/tender-deep-ai")
    @require_credits(CREDIT_COST_DEEP_ANALYSIS, "deep_analysis", get_db_connection)
    def api_tender_deep_ai():
        """AI read of the full crawl: a structured briefing so no response step, deadline or mandatory item is missed."""
        body = request.get_json(silent=True) or {}
        source = str(body.get("source") or "")
        resource_id = str(body.get("resource_id") or "")
        scrape = _run_deep_scrape(source, resource_id, bool(body.get("refresh")))
        if scrape is None:
            return jsonify({"ok": False, "error": "unknown source"}), 404
        username = session.get("username", "admin")
        company, bidder_ctx = _load_bidder_context(username, body.get("profile_id"))

        coverage = list(scrape.get("notes") or [])
        for d in scrape.get("documents") or []:
            if d.get("status") != "read":
                coverage.append(f"Document '{d.get('title')}' could not be read ({d.get('status')}).")
        for d in scrape.get("documents_unread") or []:
            coverage.append(f"Document '{d.get('title')}' was found but not read: {d.get('url')}")
        for a in scrape.get("action_items") or []:
            if a.get("type") == "form" and not (a.get("form") or {}).get("readable"):
                coverage.append(f"The questions of the form {a['url']} could not be read automatically.")

        links_txt = "\n".join(
            f"- [{a['type']}] {a['url']} (found in: {', '.join(a.get('found_in') or [])}) context: {a.get('context','')[:300]}"
            for a in scrape.get("action_items") or []
        ) or "None found."
        system = (
            "You are a senior public-procurement analyst. You read the COMPLETE crawled text of one tender and "
            "produce a briefing whose purpose is that the bidder misses nothing that decides whether their bid "
            "is valid. Use only the supplied text. Never invent dates, links, requirements or values; write "
            "'Not stated' when the text does not say. Always say where each important item came from. "
            "Write for a bidder, in plain words: never show field names (submission_deadline), 'null' or the word 'crawled'; "
            "a source is 'the notice', 'the notice description' or the document's name. Give a consequence only when the text "
            "supports it. Leave out the portal's own support, privacy and feedback pages."
        )
        user = f"""TODAY: {datetime.now():%d %B %Y}. Dates before today are in the past: never call them future or doubtful because of the year.
TENDER: {body.get('title') or ''}
BIDDER (for relevance flags only): {company or 'not selected'}
{bidder_ctx[:3000] if bidder_ctx else ''}

LINKS AND FORMS FOUND BY THE CRAWLER:
{links_txt}

CRAWLED TEXT (notice, sub-pages, documents):
{(scrape.get('full_text') or '')[:70000]}

Return ONLY JSON with exactly these keys:
{{
 "headline": "2 sentences: what is being bought, and what the bidder must do to respond",
 "how_to_respond": [{{"step": "ordered action", "detail": "exact instruction", "url": "link or ''", "deadline": "date/time or ''", "source": "where in the text"}}],
 "must_not_miss": [{{"item": "short", "why": "consequence of missing it", "source": "where"}}],
 "deadlines": [{{"what": "", "when": "", "source": ""}}],
 "mandatory_requirements": ["pass/fail criteria, accreditations, registrations, insurance, site visits"],
 "documents_to_submit": ["each form, certificate, questionnaire or template the bidder must return"],
 "scope_summary": "what the work or goods are",
 "evaluation_criteria": ["criterion and weighting if stated"],
 "commercial": {{"value": "", "duration": "", "payment": "", "extension": ""}},
 "contacts": [{{"name_or_role": "", "email_or_phone": ""}}],
 "risks_or_ambiguities": ["conflicting dates, unclear instructions, changed notices, missing info"],
 "notice_changes": ["what changed between notice versions if versions were crawled, e.g. extended deadline"]
}}
Every form or portal link in the list above must appear in how_to_respond or must_not_miss."""
        try:
            ai = call_chat_json(system, user, max_tokens=4000, temperature=0.1, expect=dict)
        except Exception as exc:
            if isinstance(exc, AIServiceError):
                return jsonify({"ok": False, "error": str(exc)}), exc.status_code
            return jsonify({"ok": False, "error": str(exc)}), 500
        from tender_app.plain_words import plain_words
        ai, coverage = plain_words(ai), plain_words(coverage)
        _deep_saved_put(username, f"{source}:{resource_id}", "briefing", {"analysis": ai, "coverage": coverage})
        return jsonify({"ok": True, "analysis": ai, "coverage": coverage})

    @app.post("/api/tender-deep-form-answers")
    @require_credits(CREDIT_COST_FORM_ANSWERS, "deep_form_answers", get_db_connection)
    def api_tender_deep_form_answers():
        """Draft answers to a response form's questions from the company profile, answer bank and tender text.

        Drafts only: nothing is submitted, and facts missing from the profile are marked 'needs_input'
        rather than invented.
        """
        body = request.get_json(silent=True) or {}
        source = str(body.get("source") or "")
        resource_id = str(body.get("resource_id") or "")
        form_url = str(body.get("form_url") or "")
        questions = body.get("questions") or []
        pasted = str(body.get("pasted_text") or "").strip()[:20000]
        if not questions and not pasted:
            return jsonify({"ok": False, "error": "No questions were provided."}), 400
        scrape = _run_deep_scrape(source, resource_id, False)
        if scrape is None:
            return jsonify({"ok": False, "error": "unknown source"}), 404
        username = session.get("username", "admin")
        company, bidder_ctx = _load_bidder_context(username, body.get("profile_id"))
        if not bidder_ctx:
            return jsonify({"ok": False, "error": "Select a company profile first so answers can use your company's facts."}), 400

        q_block = (json.dumps(questions, ensure_ascii=False)[:20000] if questions
                   else f"RAW FORM TEXT PASTED BY THE USER (extract the questions from it):\n{pasted}")
        system = (
            "You draft answers to a tender response form on behalf of a bidder. Use ONLY facts found in the "
            "company profile, answer bank or tender text. Never invent turnover, staff numbers, certifications, "
            "references, prices, dates or experience. If the facts needed are missing, leave the answer empty and "
            "set status to needs_input and say exactly what the bidder must supply. For choice questions, answer "
            "with one of the listed options exactly. Write in plain, professional British English; keep answers "
            "concise unless the question asks for detail."
        )
        user = f"""FORM: {form_url}
TENDER: {body.get('title') or ''}

{bidder_ctx}

TENDER TEXT (for context on what the buyer wants):
{(scrape.get('full_text') or '')[:30000]}

FORM QUESTIONS:
{q_block}

Return ONLY JSON:
{{"answers": [{{"question": "", "type": "", "options": [], "answer": "", "status": "answered|needs_input", "source": "profile|answer_bank|tender|none", "note": "what to check or supply"}}]}}
Include every question, in the form's order."""
        try:
            ai = call_chat_json(system, user, max_tokens=4000, temperature=0.2, expect=dict)
        except Exception as exc:
            if isinstance(exc, AIServiceError):
                return jsonify({"ok": False, "error": str(exc)}), exc.status_code
            return jsonify({"ok": False, "error": str(exc)}), 500
        return jsonify({"ok": True, "answers": ai.get("answers") or [], "company": company})

    _DEEP_JOBS: dict[str, dict] = {}
    _DEEP_JOBS_LOCK = threading.Lock()

    @app.post("/api/tender-deep-start")
    @rate_limit(20, 3600)
    def api_tender_deep_start():
        """Start the crawl in the background and return a job id to poll for live progress."""
        import uuid
        body = request.get_json(silent=True) or {}
        source = str(body.get("source") or "")
        resource_id = str(body.get("resource_id") or "")
        if (source not in SOURCES and source != "custom") or not resource_id:
            return jsonify({"ok": False, "error": "unknown tender"}), 404
        refresh = bool(body.get("refresh"))
        _deep_user = session.get("username", "")
        _deep_title = str(body.get("title") or "")[:300]
        if source == "custom" and _deep_user and isinstance(body.get("files"), list) and body["files"]:
            from tender_app import tender_files as _tf
            try:
                _tf.keep_files(get_db_connection, _deep_user, f"custom:{resource_id}",
                               [f for f in body["files"] if isinstance(f, dict) and f.get("filename") and f.get("content")])
            except Exception as exc:  # noqa: BLE001
                print("[deep] custom files not kept:", exc)
        job_id = uuid.uuid4().hex[:16]
        job = {"status": "running", "steps": ["Starting"], "result": None, "error": "", "started": time.time(),
               "owner": session.get("username", "")}
        with _DEEP_JOBS_LOCK:
            for k in [k for k, v in _DEEP_JOBS.items() if time.time() - v["started"] > 1800]:
                _DEEP_JOBS.pop(k, None)
            _DEEP_JOBS[job_id] = job

        def work():
            try:
                job["result"] = _run_deep_scrape(source, resource_id, refresh, progress=job["steps"].append, username=_deep_user)
                if job["result"] is None:
                    raise RuntimeError("No tender documents to read: upload the tender's files first.")
                _save_deep_history(_deep_user, source, resource_id, _deep_title, job["result"])
                job["status"] = "done"
            except Exception as exc:  # noqa: BLE001
                job["error"] = str(exc)
                job["status"] = "error"

        threading.Thread(target=work, daemon=True).start()
        return jsonify({"ok": True, "job_id": job_id})

    @app.get("/api/tender-deep-status/<job_id>")
    def api_tender_deep_status(job_id: str):
        job = _DEEP_JOBS.get(job_id)
        if not job or job.get("owner") != session.get("username", ""):
            return jsonify({"ok": False, "error": "job not found"}), 404
        out = {"ok": True, "status": job["status"], "steps": job["steps"][-12:], "elapsed_s": round(time.time() - job["started"], 1),
               "costs": {"briefing": CREDIT_COST_DEEP_ANALYSIS, "form_answers": CREDIT_COST_FORM_ANSWERS}}
        if job["status"] == "done":
            out["result"] = job["result"]
        elif job["status"] == "error":
            out["ok"] = False
            out["error"] = job["error"] or "Crawl failed"
        return jsonify(out)

    def _deep_form_kind(form_url: str) -> str:
        return "form:" + hashlib.sha1(str(form_url or "").encode("utf-8")).hexdigest()[:16]

    @app.get("/api/tender-deep-saved")
    def api_tender_deep_saved():
        """The user's saved AI briefing and form-answer drafts for this tender."""
        source = request.args.get("source", "")
        resource_id = request.args.get("resource_id", "")
        username = session.get("username", "admin")
        tk = f"{source}:{resource_id}"
        forms: dict = {}
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            cur.execute("SELECT kind, payload FROM deep_saved WHERE username=%s AND tender_key=%s AND kind LIKE 'form:%%'",
                        (username, tk))
            for kind, payload in cur.fetchall():
                forms[kind] = json.loads(payload)
            cur.close()
            conn.close()
        except Exception as e:
            print("deep saved forms read failed:", e)
        from tender_app.plain_words import plain_words   # briefings saved before 28 Dec too
        return jsonify({"ok": True, "briefing": plain_words(_deep_saved_get(username, tk, "briefing")), "forms": forms})

    @app.post("/api/tender-deep-saved-form")
    def api_tender_deep_saved_form():
        body = request.get_json(silent=True) or {}
        if not body.get("source") or not body.get("resource_id") or not body.get("form_url"):
            return jsonify({"ok": False, "error": "source, resource_id and form_url are required"}), 400
        answers = body.get("answers")
        if not isinstance(answers, list):
            return jsonify({"ok": False, "error": "answers must be a list"}), 400
        _deep_saved_put(session.get("username", "admin"), f"{body['source']}:{body['resource_id']}",
                        _deep_form_kind(body["form_url"]), {"form_url": body["form_url"], "answers": answers[:80]})
        return jsonify({"ok": True})

    @app.post("/api/tender-deep-extract-file")
    def api_tender_deep_extract_file():
        """Text of an uploaded questionnaire (Word, PDF, Excel, text) so its questions can be answered."""
        import base64
        body = request.get_json(silent=True) or {}
        fname = str(body.get("filename") or "upload")
        try:
            data = base64.b64decode(body.get("content") or "", validate=False)
        except Exception:
            return jsonify({"ok": False, "error": "The file could not be read."}), 400
        if not data or len(data) > 10 * 1024 * 1024:
            return jsonify({"ok": False, "error": "Choose a file under 10 MB."}), 400
        text = _extract_bytes(data, fname, max_chars=20000) or ""
        if not text.strip():
            return jsonify({"ok": False, "error": "No text could be read from that file."}), 400
        return jsonify({"ok": True, "text": text})

    def _deep_item_key(label: str) -> str:
        return " ".join(str(label or "").lower().split())[:280]

    @app.get("/api/tender-deep-checklist")
    def api_tender_deep_checklist_get():
        source = request.args.get("source", "")
        resource_id = request.args.get("resource_id", "")
        username = session.get("username", "admin")
        done: list[str] = []
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            cur.execute("SELECT item_key FROM deep_checklist WHERE username=%s AND tender_key=%s AND done=TRUE",
                        (username, f"{source}:{resource_id}"))
            done = [r[0] for r in cur.fetchall()]
            cur.close()
            conn.close()
        except Exception as e:
            print("deep checklist load failed:", e)
        return jsonify({"ok": True, "done": done})

    @app.post("/api/tender-deep-checklist")
    def api_tender_deep_checklist_set():
        body = request.get_json(silent=True) or {}
        key = _deep_item_key(body.get("label"))
        if not key or not body.get("source") or not body.get("resource_id"):
            return jsonify({"ok": False, "error": "label, source and resource_id are required"}), 400
        username = session.get("username", "admin")
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO deep_checklist (username, tender_key, item_key, done) VALUES (%s, %s, %s, %s) "
                "ON CONFLICT (username, tender_key, item_key) DO UPDATE SET done=EXCLUDED.done, updated_at=CURRENT_TIMESTAMP",
                (username, f"{body['source']}:{body['resource_id']}", key, bool(body.get("done"))),
            )
            conn.commit()
            cur.close()
            conn.close()
            _DEEP_ALERTS_CACHE.pop(username, None)
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500
        return jsonify({"ok": True})

    @app.get("/api/deep-alerts")
    def api_deep_alerts():
        """Things the user must not miss on tracked tenders, plus checklist progress per tender."""
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        # Every page load asks for this and it reads the database several times per tracked tender (1 to 4 s on live, Re-test 5),
        # so a user's answer is kept for a minute; dismissing an alert clears it.
        hit = _DEEP_ALERTS_CACHE.get(username)
        if hit and time.time() - hit[0] < _DEEP_ALERTS_TTL_S:
            return jsonify({"ok": True, "alerts": hit[1], "progress": hit[2]})
        try:
            alerts, progress = deep_alerts_for_user(username)
            _DEEP_ALERTS_CACHE[username] = (time.time(), alerts, progress)
        except Exception as e:
            print("deep alerts failed:", e)
            alerts, progress = [], {}
        return jsonify({"ok": True, "alerts": alerts, "progress": progress})

    @app.get("/api/tender-clarifications")
    def api_clar_list():
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        tk = f"{request.args.get('source', '')}:{request.args.get('resource_id', '')}"
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT id, question, answer, status, changes_requirement, acknowledged, asked_at, answered_at "
                    "FROM deep_clarifications WHERE username=%s AND tender_key=%s ORDER BY id", (username, tk))
        items = [{"id": r[0], "question": r[1], "answer": r[2], "status": r[3], "changes_requirement": r[4],
                  "acknowledged": r[5], "asked_at": str(r[6])[:10], "answered_at": str(r[7])[:10] if r[7] else ""}
                 for r in cur.fetchall()]
        cur.close()
        conn.close()
        return jsonify({"ok": True, "items": items})

    @app.post("/api/tender-clarifications")
    def api_clar_add():
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        body = request.get_json(silent=True) or {}
        q = str(body.get("question") or "").strip()[:2000]
        if not q or not body.get("source") or not body.get("resource_id"):
            return jsonify({"ok": False, "error": "question, source and resource_id are required"}), 400
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("INSERT INTO deep_clarifications (username, tender_key, question) VALUES (%s,%s,%s) RETURNING id",
                    (username, f"{body['source']}:{body['resource_id']}", q))
        new_id = cur.fetchone()[0]
        conn.commit()
        cur.close()
        conn.close()
        _DEEP_ALERTS_CACHE.pop(username, None)
        return jsonify({"ok": True, "id": new_id})

    @app.patch("/api/tender-clarifications/<int:cid>")
    def api_clar_update(cid: int):
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        body = request.get_json(silent=True) or {}
        sets, args = [], []
        if "answer" in body:
            ans = str(body.get("answer") or "").strip()[:4000]
            sets += ["answer=%s", "status=%s", "answered_at=" + ("CURRENT_TIMESTAMP" if ans else "NULL")]
            args += [ans, "answered" if ans else "asked"]
        if "changes_requirement" in body:
            sets += ["changes_requirement=%s", "acknowledged=FALSE"]
            args.append(bool(body["changes_requirement"]))
        if "acknowledged" in body:
            sets.append("acknowledged=%s")
            args.append(bool(body["acknowledged"]))
        if not sets:
            return jsonify({"ok": False, "error": "nothing to update"}), 400
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute(f"UPDATE deep_clarifications SET {', '.join(sets)} WHERE id=%s AND username=%s", (*args, cid, username))
        found = cur.rowcount
        conn.commit()
        cur.close()
        conn.close()
        _DEEP_ALERTS_CACHE.pop(username, None)
        if not found:
            return jsonify({"ok": False, "error": "Question not found"}), 404
        return jsonify({"ok": True})

    @app.delete("/api/tender-clarifications/<int:cid>")
    def api_clar_delete(cid: int):
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("DELETE FROM deep_clarifications WHERE id=%s AND username=%s", (cid, username))
        found = cur.rowcount
        conn.commit()
        cur.close()
        conn.close()
        _DEEP_ALERTS_CACHE.pop(username, None)
        if not found:
            return jsonify({"ok": False, "error": "Question not found"}), 404
        return jsonify({"ok": True})

    @app.post("/api/tender-deep-form-prefill")
    def api_tender_deep_form_prefill():
        """Free: which form questions the user's Answer Bank already answers (so no AI credits are needed for them)."""
        import difflib
        username = session.get("username", "")
        if not username:
            return jsonify({"error": "Unauthorized"}), 401
        body = request.get_json(silent=True) or {}
        questions = [str((q or {}).get("title") or "") for q in (body.get("questions") or [])][:80]
        profile_id = body.get("profile_id")
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT category, question, answer FROM answer_bank WHERE username=%s "
                    "AND (profile_id=%s OR profile_id IS NULL) AND COALESCE(TRIM(answer),'')<>'' LIMIT 500",
                    (username, profile_id))
        bank = cur.fetchall()
        cur.close()
        conn.close()
        stop = {"the", "a", "an", "of", "to", "and", "or", "your", "you", "is", "are", "do", "does", "have", "for", "in", "please", "what", "which", "with", "any", "if"}

        def norm(t: str) -> str:
            return " ".join(re.sub(r"[^a-z0-9 ]+", " ", str(t).lower()).split())

        def toks(t: str) -> set:
            return {w for w in norm(t).split() if w not in stop}

        matches: dict[str, dict] = {}
        for i, q in enumerate(questions):
            nq, tq = norm(q), toks(q)
            if not nq:
                continue
            best, best_score = None, 0.0
            for cat, bq, ba in bank:
                nb, tb = norm(bq), toks(bq)
                ratio = difflib.SequenceMatcher(None, nq, nb).ratio()
                jac = (len(tq & tb) / len(tq | tb)) if (tq and tb) else 0.0
                score = max(ratio, jac)
                if score > best_score:
                    best, best_score = (cat, bq, ba), score
            if best and best_score >= 0.72:
                matches[str(i)] = {"answer": best[2], "bank_question": best[1], "category": best[0], "score": round(best_score, 2)}
        return jsonify({"ok": True, "matches": matches})

    @app.post("/api/deep-alerts/dismiss")
    def api_deep_alerts_dismiss():
        username = session.get("username", "")
        aid = (request.get_json(silent=True) or {}).get("id")
        if not username or not isinstance(aid, int):
            return jsonify({"ok": False}), 400
        try:
            conn = get_db_connection()
            cur = conn.cursor()
            cur.execute("UPDATE deep_alerts SET dismissed=TRUE WHERE id=%s AND username=%s", (aid, username))
            conn.commit()
            cur.close()
            conn.close()
            _DEEP_ALERTS_CACHE.pop(username, None)
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500
        return jsonify({"ok": True})

    @app.post("/api/download-questionnaire")
    def api_download_questionnaire():
        import zipfile
        from datetime import datetime

        body = request.get_json(silent=True) or {}
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        final_draft = body.get("final_draft") or ""

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        title_esc = xml_escape(title)
        auth_esc = xml_escape(authority)
        date_str = xml_escape(datetime.now().strftime("%d/%m/%Y"))

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">')
        xml_content.append('  <w:body>')

        # Document Header/Title
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="240"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:b/>')
        xml_content.append('          <w:sz w:val="40"/>')
        xml_content.append('          <w:color w:val="1E3A8A"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append('        <w:t>Tender Bid Clarification Document</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Meta Info
        for label, val in [("Tender:", title_esc), ("Authority:", auth_esc), ("Date:", date_str)]:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="60"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:b/>')
            xml_content.append('          <w:sz w:val="20"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{label} </w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:sz w:val="20"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{val}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Divider
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr>')
        xml_content.append('        <w:spacing w:after="360"/>')
        xml_content.append('        <w:pBdr>')
        xml_content.append('          <w:bottom w:val="single" w:sz="12" w:space="4" w:color="3B82F6"/>')
        xml_content.append('        </w:pBdr>')
        xml_content.append('      </w:pPr>')
        xml_content.append('    </w:p>')

        # Draft Letter Text
        paragraphs = final_draft.split("\n")
        for p_text in paragraphs:
            trimmed = p_text.strip()
            if not trimmed:
                # Add an empty line spacer
                xml_content.append('    <w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>')
                continue

            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="120"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:sz w:val="22"/>') # 11pt
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(trimmed)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)

        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
                '  <Default Extension="xml" ContentType="application/xml"/>\n'
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
                '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
                '</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            z.writestr("word/document.xml", _apply_heading_styles(doc_xml))
            z.writestr("word/_rels/document.xml.rels", _STYLES_RELS_XML)
            z.writestr("word/styles.xml", _STYLES_XML)

        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="clarification_questions.docx",
        )

    # How many documents a saved run read, for the History list. Counted in the text: parsing every record's files
    # (base64 content) would be slow. Only list-shaped records (Clarifications, Summary) are counted: a proposal's
    # also lists company files. The pasted clarification log is not a document.
    _fn = '"filename":'
    from tender_app.tender_files import QA_FILENAME as _QA_FILE
    _qa = '"' + _QA_FILE.replace("'", "''") + '"'
    _UPLOADS_SQL = (
        f"CASE WHEN LEFT(files_json, 1) = '[' THEN "
        f"(LENGTH(files_json) - LENGTH(REPLACE(files_json, '{_fn}', ''))) / {len(_fn)} "
        f"- (LENGTH(files_json) - LENGTH(REPLACE(files_json, '{_qa}', ''))) / {len(_qa)} ELSE 0 END"
    )
    # Re-test 9 Dec (K7): only the user's uploads were counted, so a run on the portal's own documents showed no
    # "📄 N documents". The names the run read are saved as "documents_read": [...]; each is a quoted string.
    _READ_LIST_SQL = "COALESCE(SUBSTRING(analysis_json FROM '\"documents_read\": \\[([^\\]]*)\\]'), '')"
    _READ_SQL = f"(LENGTH({_READ_LIST_SQL}) - LENGTH(REPLACE({_READ_LIST_SQL}, '\"', ''))) / 2"
    _DOC_COUNT_SQL = f"GREATEST({_UPLOADS_SQL}, {_READ_SQL})"
    # Full test 22 Dec: counting means reading every saved file (base64) back out of the row: 33 runs held 157 MB
    # and History / My Profile took 4-6 s on every open. A run's files only change when the row is re-saved, which
    # changes its stored size, so the count is kept per (id, stored sizes) and only new or changed rows are counted.
    # pg_column_size reads the stored size without unpacking the value.
    _SIZE_SQL = "pg_column_size(files_json), pg_column_size(analysis_json)"
    _doc_count_cache: dict[int, tuple[tuple, int]] = {}

    def _doc_counts(cursor, rows) -> dict[int, int]:
        """{analysis id: documents read} for `rows` of (id, files size, analysis size), counting only cache misses."""
        out, missing = {}, []
        for rid, fsize, asize in rows:
            hit = _doc_count_cache.get(rid)
            if hit and hit[0] == (fsize, asize):
                out[rid] = hit[1]
            else:
                missing.append(rid)
        if missing:
            cursor.execute("SELECT id, " + _SIZE_SQL + ", " + _DOC_COUNT_SQL + " FROM analyses WHERE id = ANY(%s)", (missing,))
            if len(_doc_count_cache) > 50000:
                _doc_count_cache.clear()
            for rid, fsize, asize, n in cursor.fetchall():
                out[rid] = int(n or 0)
                _doc_count_cache[rid] = ((fsize, asize), out[rid])
        return out

    @app.get("/api/analyses")
    def get_analyses():
        username = session.get("username", "admin")
        company = (request.args.get("company") or "").strip()
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cols = "SELECT id, source, resource_id, tender_title, company, type, created_at, " + _SIZE_SQL + " FROM analyses "
            if company:
                if company == "__none__":
                    cursor.execute(
                        cols + "WHERE username = %s AND (company IS NULL OR TRIM(company) = '') ORDER BY id DESC",
                        (username,)
                    )
                else:
                    cursor.execute(
                        cols + "WHERE username = %s AND LOWER(TRIM(company)) = LOWER(%s) ORDER BY id DESC",
                        (username, company)
                    )
            else:
                cursor.execute(
                    cols + "WHERE username = %s ORDER BY id DESC",
                    (username,)
                )
            rows = cursor.fetchall()
            counts = _doc_counts(cursor, [(r[0], r[7], r[8]) for r in rows])
            rows = [tuple(r[:7]) + (counts.get(r[0], 0),) for r in rows]
            cursor.close()
            conn.close()

            results = []
            for row in rows:
                results.append({
                    "id": row[0],
                    "source": row[1],
                    "resource_id": row[2],
                    "tender_title": clean_history_title(real_tender_title(row[1], row[2], row[3], ask_portal=False), HISTORY_TITLE_FALLBACK),   # titles saved before the clean-up show tidy too
                    "company": row[4],
                    "type": row[5],
                    "created_at": row[6].isoformat() if hasattr(row[6], "isoformat") else str(row[6]),
                    "doc_count": int(row[7] or 0),
                })
            return jsonify({"ok": True, "analyses": results})
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.get("/api/analyses/history")
    def get_analysis_history():
        """Fetch all historical versions generated for a specific tender resource and type."""
        username = session.get("username", "admin")
        source = request.args.get("source", "")
        resource_id = request.args.get("resource_id", "")
        type_name = request.args.get("type", "")

        if not source or not resource_id:
            return jsonify({"ok": False, "error": "source and resource_id required"}), 400

        try:
            conn = get_db_connection()
            cur = conn.cursor()
            ph = "%s"
            
            if type_name:
                cur.execute(
                    f"SELECT id, tender_title, company, type, created_at FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND type={ph} ORDER BY id DESC",
                    (username, source, resource_id, type_name)
                )
            else:
                cur.execute(
                    f"SELECT id, tender_title, company, type, created_at FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} ORDER BY id DESC",
                    (username, source, resource_id)
                )
            rows = cur.fetchall()
            cur.close()
            conn.close()

            history = []
            for r in rows:
                history.append({
                    "id": r[0],
                    "tender_title": r[1],
                    "company": r[2],
                    "type": r[3],
                    "created_at": r[4].isoformat() if hasattr(r[4], "isoformat") else str(r[4])
                })
            return jsonify({"ok": True, "history": history})
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    def _reopened_notice(source, resource_id):
        """(buyer, closing date) of a reopened item's notice from the stored copy, for the page header; blanks when not held."""
        try:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT contracting_authority, TO_CHAR(deadline_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD') "
                            "FROM tender_notices WHERE source = %s AND resource_id = %s LIMIT 1", (source, str(resource_id)))
                found = cur.fetchone()
            finally:
                conn.close()
            return (found[0] or "", found[1] or "") if found else ("", "")
        except Exception as exc:  # noqa: BLE001  the header is a nicety: never fail an open for it
            print(f"[history] stored notice not read for {source}:{resource_id}: {exc}")
            return "", ""

    def _reopened_title(username, source, resource_id, title):
        """The title a reopened History item is shown under. A stand-in or bare notice ID is replaced by the stored row's
        title, else the portal's (given a few seconds), and the better title is saved so the next open is instant."""
        if not is_stand_in_title(title, resource_id):
            return clean_history_title(title, HISTORY_TITLE_FALLBACK)
        better = real_tender_title(source, resource_id, title, ask_portal=False)
        if is_stand_in_title(better, resource_id) and source in SOURCES:
            found = {}
            t = threading.Thread(target=lambda: found.update(v=real_tender_title(source, resource_id, title)), daemon=True)
            t.start()
            t.join(6)
            better = found.get("v") or better
        if is_stand_in_title(better, resource_id):
            return clean_history_title(title, HISTORY_TITLE_FALLBACK)
        better = clean_history_title(better, HISTORY_TITLE_FALLBACK)
        try:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("UPDATE analyses SET tender_title = %s WHERE username = %s AND source = %s AND resource_id = %s "
                            "AND (tender_title IS NULL OR tender_title = %s)", (better, username, source, resource_id, title))
                conn.commit()
            finally:
                conn.close()
        except Exception as exc:  # noqa: BLE001  the title is a nicety: never fail an open for it
            print(f"[title] could not save the real title for {source}:{resource_id}: {exc}")
        return better

    # Live test 18 Dec, F5: a run keeps the documents it read (10 x 2 MB as base64), so opening it from History downloaded
    # ~27 MB first: History closed and nothing showed for a long time. The record now comes with the files' names and sizes
    # only; ?files=1 adds their contents (Re-run, and putting a bid's documents back).
    def _files_for_reply(files, full):
        if full:
            return files
        def lite(f):
            if not isinstance(f, dict) or "content" not in f:
                return f
            out = {k: v for k, v in f.items() if k != "content"}
            out["content_omitted"] = True
            out.setdefault("size", len(f.get("content") or "") * 3 // 4)
            return out
        if isinstance(files, list):
            return [lite(f) for f in files]
        if isinstance(files, dict) and isinstance(files.get("files"), list):
            return {**files, "files": [lite(f) for f in files["files"]]}
        return files

    @app.get("/api/analyses/<int:analysis_id>")
    def get_analysis_detail(analysis_id):
        username = session.get("username", "admin")
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, source, resource_id, tender_title, company, files_json, type, analysis_json, created_at FROM analyses WHERE id = %s AND username = %s",
                (analysis_id, username)
            )
            row = cursor.fetchone()
            cursor.close()
            conn.close()
            
            if not row:
                return jsonify({"ok": False, "error": "Analysis not found"}), 404
            saved = json.loads(row[7]) if row[7] else {}
            if row[6] == "deep" and isinstance(saved, dict):   # a crawl kept before the portal's own pages were left out
                from tender_app.deep_scrape import drop_portal_chrome
                saved = drop_portal_chrome(saved)
            if row[6] == "proposal" and isinstance(saved, dict):
                from tender_app.bid_declarations import tidy_declarations
                tidy_declarations(saved.get("bid_response"), only_runaway=True)
            buyer, closes = _reopened_notice(row[1], row[2])

            return jsonify({
                "ok": True,
                "analysis": {
                    "id": row[0],
                    "source": row[1],
                    "resource_id": row[2],
                    # Live test 14 Dec: the list showed a tidy title but the reopened item its raw stand-in or notice ID
                    "tender_title": _reopened_title(username, row[1], row[2], row[3]),
                    "contracting_authority": buyer,
                    "known_deadline": closes,
                    "company": row[4],
                    "files_json": _files_for_reply(json.loads(row[5]) if row[5] else [], request.args.get("files") == "1"),
                    "type": row[6],
                    "analysis_json": saved,
                    "created_at": row[8].isoformat() if hasattr(row[8], "isoformat") else str(row[8])
                }
            })
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.delete("/api/analyses/<int:analysis_id>")
    def delete_analysis(analysis_id):
        username = session.get("username", "admin")
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM analyses WHERE id = %s AND username = %s",
                (analysis_id, username)
            )
            found = cursor.rowcount
            conn.commit()
            cursor.close()
            conn.close()
            if not found:
                return jsonify({"ok": False, "error": "Item not found"}), 404
            return jsonify({"ok": True})
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    # ── Batch C4: question cards, outputs, log and tracking ─────────────────────
    def _clar_load(analysis_id: int, username: str):
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("SELECT analysis_json, tender_title, company, source, resource_id FROM analyses "
                    "WHERE id = %s AND username = %s", (analysis_id, username))
        row = cur.fetchone()
        cur.close()
        conn.close()
        if not row:
            return None
        return {"analysis": json.loads(row[0]) if row[0] else {}, "title": row[1] or "", "company": row[2] or "",
                "source": row[3], "resource_id": row[4]}

    def _clar_save(analysis_id: int, username: str, analysis: dict) -> None:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("UPDATE analyses SET analysis_json = %s WHERE id = %s AND username = %s",
                    (json.dumps(analysis), analysis_id, username))
        conn.commit()
        cur.close()
        conn.close()

    def _clar_sender(username: str, company: str, profile_id=None) -> dict:
        """The sign-off: the named contact of the company profile the analysis was run for (spec section 6, rule 8).
        M3 (9 Dec): found by the profile id, else the name; never the default company's contact when neither matches
        (a Windows Etc email was signed by Solitaire's contact that way). No match leaves the contact to fill in."""
        from tender_app.bid_writer import sanitize_identity, bid_contact
        from tender_app import bid_company
        try:
            hit = bid_company.resolve(get_db_connection, username, profile_id, company or "")
            meta = hit["meta"] if hit else {}
        except Exception as e:  # noqa: BLE001
            print("Clarification sender not read:", e)
            meta = {}
        contact, _ = bid_contact(sanitize_identity(meta if isinstance(meta, dict) else {})[0])
        return {k: ("" if str(v).startswith("[NEEDS INPUT") else v) for k, v in contact.items()}

    def _clar_outputs(rec: dict, username: str, portal_limit: int | None = None) -> dict:
        a = rec["analysis"]
        title = (a.get("tender_title") or rec["title"])
        mail = clarify_outputs.email(a, title=title, company=rec["company"], sender=_clar_sender(username, rec["company"], a.get("company_profile_id")))
        qs = a.get("questions_table") or []
        return {"email": mail, "email_text": clarify_outputs.email_text(mail),
                "portal": clarify_outputs.portal_messages(a, title=title, limit=portal_limit or clarify_outputs.PORTAL_LIMIT),
                "counts": {s: sum(1 for q in qs if q.get("status", "draft") == s) for s in clarify_outputs.STATUSES}
                | {"ticked": len(clarify_outputs.selected(qs)), "logged": len(clarify_outputs.logged(qs))}}

    @app.get("/api/analyses/<int:analysis_id>/clarification-outputs")
    def clarification_outputs(analysis_id):
        username = session.get("username", "admin")
        rec = _clar_load(analysis_id, username)
        if not rec:
            return jsonify({"ok": False, "error": "Analysis not found"}), 404
        limit = request.args.get("portal_limit", type=int)
        return jsonify({"ok": True, **_clar_outputs(rec, username, limit)})

    @app.post("/api/analyses/<int:analysis_id>/clarifications")
    def clarification_update(analysis_id):
        """Edits from the question cards (tick, wording, status, the buyer's answer), or "mark_sent" for the ticked
        drafts. Saved with the analysis, so the log, the email and the Bid response all see them."""
        username = session.get("username", "admin")
        rec = _clar_load(analysis_id, username)
        if not rec:
            return jsonify({"ok": False, "error": "Analysis not found"}), 404
        body = request.get_json(silent=True) or {}
        qs = [q for q in rec["analysis"].get("questions_table") or [] if isinstance(q, dict)]
        clarify_outputs.ensure_fields(qs)
        changed = clarify_outputs.apply_updates(qs, body.get("updates") or [])
        sent = clarify_outputs.mark_sent(qs, body.get("sent_on")) if body.get("action") == "mark_sent" else None
        rec["analysis"]["questions_table"] = qs
        _clar_save(analysis_id, username, rec["analysis"])
        return jsonify({"ok": True, "changed": changed, "sent": sent, "questions_table": qs,
                        **_clar_outputs(rec, username, body.get("portal_limit"))})

    @app.get("/api/analyses/<int:analysis_id>/clarification-log.xlsx")
    def clarification_log(analysis_id):
        username = session.get("username", "admin")
        rec = _clar_load(analysis_id, username)
        if not rec:
            return jsonify({"ok": False, "error": "Analysis not found"}), 404
        data = clarify_outputs.log_xlsx(rec["analysis"].get("questions_table") or [], rec["title"])
        name = re.sub(r"[^A-Za-z0-9]+", "-", clarify_outputs.tidy_name(rec["title"]))[:60].strip("-") or "tender"
        return Response(data, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="clarification-log-{name}.xlsx"'})

    @app.post("/api/analyses/<int:analysis_id>/clarifications/import")
    @rate_limit(30, 3600)
    def clarification_import(analysis_id):
        """The buyer's published clarification log (xlsx, csv, pdf, docx): its answers are matched to the questions,
        which become Answered."""
        import base64
        username = session.get("username", "admin")
        rec = _clar_load(analysis_id, username)
        if not rec:
            return jsonify({"ok": False, "error": "Analysis not found"}), 404
        f = (request.get_json(silent=True) or {}).get("file") or {}
        try:
            data = base64.b64decode(f.get("content") or "")
        except Exception:  # noqa: BLE001
            data = b""
        if not data or len(data) > 20 * 1024 * 1024:
            return jsonify({"ok": False, "error": "Choose the buyer's clarification log (up to 20 MB)."}), 400
        pairs = clarify_outputs.buyer_pairs(str(f.get("filename") or "log.pdf"), data,
                                            lambda prompt: call_chat_api(system="", user=prompt, max_tokens=6000, temperature=0.0))
        qs = [q for q in rec["analysis"].get("questions_table") or [] if isinstance(q, dict)]
        clarify_outputs.ensure_fields(qs)
        matches = clarify_outputs.match_answers(qs, pairs)
        clarify_outputs.apply_updates(qs, [{"ref": m["ref"], "answer": m["answer"]} for m in matches])
        rec["analysis"]["questions_table"] = qs
        _clar_save(analysis_id, username, rec["analysis"])
        return jsonify({"ok": True, "found": len(pairs), "matched": matches, "questions_table": qs,
                        **_clar_outputs(rec, username)})

    @app.post("/api/clarify-precheck")
    @rate_limit(60, 3600)
    def api_clarify_precheck():
        """Colchester review 6.2: free, before a paid run. The documents the uploaded pack refers to that are not among
        the files (read as text, no AI), so the user can upload them first or run anyway."""
        import base64 as _b64
        from tender_app import doc_check, tender_files, tender_pack
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        tender = body.get("tender") or {}
        if not username:
            return jsonify({"ok": False, "error": "Please sign in."}), 401
        files = {}
        for f in tender_files.load_files(get_db_connection, username, tender_files.tender_key(tender)):
            files[f["filename"]] = f["content"]
        for f in body.get("files") or []:
            if isinstance(f, dict) and f.get("filename") and f.get("content"):
                files[str(f["filename"])] = str(f["content"])
        if not files:
            return jsonify({"ok": True, "files": [], "missing": []})
        docs = []
        # Live test 18 Dec, N1: the check of a 10-file pack never answered (7.5 min). It reads for 25 s at most, then
        # judges on what it has read.
        _until = time.monotonic() + 25
        try:
            with tender_pack.ocr_budget(0):  # a quick look: no text recognition of scanned pages
                for name, content in list(files.items())[:20]:
                    if time.monotonic() > _until:
                        print(f"[precheck] stopped after 25 s, {len(docs)} parts read")
                        break
                    try:
                        docs += tender_pack.read_file(name, _b64.b64decode(content))
                    except Exception as exc:  # noqa: BLE001
                        print(f"[precheck] {name} not read: {exc}")
            missing = doc_check.referenced_missing(docs, list(files))
        except Exception as exc:  # noqa: BLE001 - the check is advice: a failure never blocks the run
            print(f"[precheck] failed: {exc}")
            missing = []
        return jsonify({"ok": True, "files": list(files), "missing": missing})

    @app.post("/api/analyse")
    @require_credits(CREDIT_COST_ANALYSE, "analyse", get_db_connection)
    def api_analyse():
        """Analyse a tender with DeepSeek. Auto-fetches CfT documents from eTenders."""
        import urllib.request
        import base64

        body = request.get_json(silent=True) or {}
        tender = body.get("tender") or {}
        from tender_app.run_errors import retrying as _retrying
        _ask_retry = _retrying(call_chat_api)  # B2 (9 Dec): a busy or slow AI step is tried again, not the whole run
        company = (body.get("company") or "").strip()
        # M3 (9 Dec): the tender's bidding company by id; its name is used when the page sent none
        from tender_app import bid_company as _bc
        _clar_pid = None
        try:
            _clar_hit = _bc.resolve(get_db_connection, session.get("username", "admin"), body.get("profile_id"), company)
        except Exception as _e:  # noqa: BLE001
            print("[analyse] company not resolved:", _e)
            _clar_hit = None
        if _clar_hit:
            _clar_pid = _clar_hit["id"]
            company = company or _clar_hit["name"]
        _bc.log("clarifications", session.get("username", "admin"), body.get("profile_id"), company, _clar_hit)
        uploaded_files = body.get("files") or []
        pasted_text = str(body.get("text") or "").strip()
        if tender.get("source") == "custom" and tender.get("resource_id"):
            # N1/N3: the custom tender's details and pasted text are kept with it, so a re-run (or a reopen from
            # History, which sends only the title and id) reads the same text, deadline and buyer as the first run.
            from tender_app import custom_tender
            _cuser, _crid = session.get("username", "admin"), str(tender.get("resource_id"))
            try:
                pasted_text = pasted_text or custom_tender.pasted_from_row(tender)
                custom_tender.save(get_db_connection, _cuser, _crid, tender, pasted_text)
                _stored = custom_tender.load(get_db_connection, _cuser, _crid)
                tender = custom_tender.fill_row(tender, _stored["row"])
                pasted_text = pasted_text or _stored["text"]
            except Exception as exc:  # noqa: BLE001 - the run goes on with what was sent
                print(f"[analyse] custom tender {_crid} not kept: {exc}")
            if pasted_text and len(str(tender.get("description") or "")) > 1500:
                tender = {**tender, "description": "Custom tender: the full text is in the documents below."}

        # N1: the files and the pasted clarification log are kept with the tender, so a re-run (or a reopen from History)
        # reads the same pack. "files_shown": the page showed the kept files and sends all it still has, so a file the
        # user removed goes; otherwise files are only added. A run that sends no files reads the kept ones.
        from tender_app import tender_files
        _tkey = tender_files.tender_key(tender)
        _tuser = session.get("username", "admin")
        try:
            sent = [f for f in uploaded_files if isinstance(f, dict) and f.get("content")
                    and f.get("filename") != tender_files.QA_FILENAME]
            if sent or body.get("files_shown"):
                tender_files.keep_files(get_db_connection, _tuser, _tkey, sent, replace=bool(body.get("files_shown")))
            elif _tkey:
                uploaded_files = tender_files.load_files(get_db_connection, _tuser, _tkey)
            # Questions other bidders asked on the buyer's portal (TenderFlow cannot sign in there): pasted by the user
            if "qa_text" in body:
                qa_text = str(body.get("qa_text") or "").strip()
                tender_files.save_qa(get_db_connection, _tuser, _tkey, qa_text)
            else:
                qa_text = tender_files.load_qa(get_db_connection, _tuser, _tkey)
        except Exception as exc:  # noqa: BLE001 - the run goes on with what was sent
            print(f"[analyse] files for {_tkey} not kept or read: {exc}")
            qa_text = str(body.get("qa_text") or "").strip()
        _qa = tender_files.qa_file(qa_text)
        uploaded_files = [f for f in uploaded_files if isinstance(f, dict) and f.get("filename") != tender_files.QA_FILENAME]
        if _qa:
            uploaded_files = uploaded_files + [_qa]

        title      = tender.get("title", "Unknown tender")
        description= tender.get("description", "")
        value      = _value_with_currency(tender)
        procedure  = tender.get("procedure", "")
        proc_type  = tender.get("procurement_type", "")
        deadline   = tender.get("submission_deadline", "")
        duration   = tender.get("contract_duration_in_months_or_years_including_any_options_and_renewals", "")
        authority  = tender.get("contracting_authority", "")
        cpv        = tender.get("cpv_codes", "")
        clarif_end = tender.get("end_of_clarification_period", "")
        days_left  = tender.get("days_until_deadline", "")
        source     = tender.get("source", "")
        resource_id= tender.get("resource_id", "")
        detail_url = tender.get("detail_url", "")
        if clarify_facts.is_blank_mark(value):
            # local full test 18 Dec, D3: "Estimated Value: —" on a custom tender was read as a stated value and asked of the
            # buyer as a CRITICAL contradiction with the documents' GBP 650,000
            value = ("not entered (a custom tender has no notice; use the documents' value)" if source == "custom"
                     else "not stated in the notice")

        username = session.get("username", "admin")
        files_json = json.dumps(uploaded_files, sort_keys=True)
        lang = (body.get("lang") or request.args.get("lang", "en")).strip().lower()
        analysis_type = f"analysis_{lang}" if lang != "en" else "analysis"

        try:
            # Check cache first
            refresh = body.get("refresh", False)
            # 29 Dec: a re-run replaces the earlier result once the new one is saved, so a run that fails does not lose it
            if not refresh:
                try:
                    conn = get_db_connection()
                    cursor = conn.cursor()
                    cursor.execute(
                        "SELECT analysis_json, id FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND company = %s AND files_json = %s AND type = %s ORDER BY id DESC",
                        (username, source, resource_id, company, files_json, analysis_type)
                    )
                    cached_row = cursor.fetchone()
                    cursor.close()
                    conn.close()

                    analysis = json.loads(cached_row[0]) if cached_row else {}
                    if cached_row and not analysis.get("incomplete"):  # an incomplete run is done again, not shown again
                        _credit_back(username, CREDIT_COST_ANALYSE, "analyse_cached")  # nothing new was produced
                        return jsonify({
                            "credits_used": 0,
                            "ok": True,
                            "analysis": analysis,
                            "analysis_id": cached_row[1],
                            "docs_used": [f.get("filename") for f in uploaded_files if f.get("filename")] or [title],
                            "docs_found": len(uploaded_files),
                            "cached": True
                        })
                except Exception as e:
                    print("Failed to query analysis cache:", e)

            # Auto-fetch documents from portal and read them together with the uploaded files
            uploads = []
            for f in uploaded_files:
                if f.get("content"):
                    try:
                        uploads.append((f.get("filename") or "uploaded_file", base64.b64decode(f["content"])))
                    except Exception as e:
                        print(f"Uploaded file {f.get('filename')} could not be decoded: {e}")
            pack_view: dict = {}
            doc_text, doc_names, _ = fetch_tender_documents_and_extract(
                source, resource_id, detail_url, max_chars=120000, uploads=uploads, report=pack_view,
                pasted_text=pasted_text,
            )

            # Notice only: no tender documents were read (no pack, no uploads, nothing downloaded from the portal)
            _visible = {k: v for k, v in pack_view.items() if not k.startswith("_")}
            _pack_uploads = [u for u in uploads if u[0] != tender_files.QA_FILENAME]  # a Q&A log alone is not the pack
            notice_only = not (_visible.get("status") == "documents" or _pack_uploads or pasted_text
                               or (not _visible and doc_names))
            company_ctx = f"The company considering this tender is: {company}.\n" if company else ""
            # The AI service drops a request over ~100,000 characters, so the pack is read in slices: every page is read
            # by one call or another (8 Dec benchmark: on Manwood's full pack stage 1 and most question calls failed).
            from tender_app import tender_pack as _tp
            _docs_all = [d for d in (pack_view.get("_documents") or []) if d.get("chunks")]
            _crawl = str(pack_view.get("_crawl") or "")[:8000]
            if _docs_all:
                pack_slices = _tp.slices(_docs_all, _tp.SLICE_CHARS - len(_crawl))
                pack_core = _tp.core_text(_docs_all, _tp.SLICE_CHARS - len(_crawl))
                if _crawl:
                    pack_slices = [f"{_crawl}\n\n{pack_slices[0]}" if pack_slices else _crawl] + pack_slices[1:]
                    pack_core = f"{_crawl}\n\n{pack_core}"
                for d in pack_view.get("documents") or []:
                    d.pop("read_percent", None)  # read in full across the slices
            else:
                _t = str(doc_text or "")
                pack_slices = [_t[i:i + _tp.SLICE_CHARS] for i in range(0, len(_t), _tp.SLICE_CHARS)]
                pack_core = _t[:_tp.SLICE_CHARS]
            if len(pack_slices) > 12:  # about 700,000 characters: a pack larger than that is cut, and says so
                pack_view["cut_note"] = (f"This pack is very large: {len(pack_slices)} parts of about 60,000 characters. "
                                         "The first 12 were read for questions; the \"already answered?\" check "
                                         "still searched every page.")
                pack_slices = pack_slices[:12]
            _docs_head = "\n\nTENDER DOCUMENTS CONTENT (a tag like [document | page 4 | section 2.1] says where a passage comes from)"
            doc_ctx = (f"{_docs_head}:\n{pack_core}\n") if pack_core else ""

            lang_names = {
                "fr": "French (Français)",
                "de": "German (Deutsch)",
                "nl": "Dutch (Nederlands)"
            }
            lang_instruction = ""
            if lang in lang_names:
                lang_name = lang_names[lang]
                lang_instruction = f"\n\nCRITICAL LANGUAGE REQUIREMENT: You MUST write all textual content in the JSON response in {lang_name} instead of English. Keep all JSON keys exactly in English."

            tender_context = f"""TENDER DETAILS:
- Title: {title}
- Contracting Authority: {authority}
- Description: {description}
- Estimated Value: {value}
- Procedure Type: {procedure} / {proc_type}
- CPV Codes: {cpv}
- Submission Deadline: {deadline} ({days_left} days left)
- Clarification Deadline: {clarif_end}
- Contract Duration: {duration}
{company_ctx}{doc_ctx}"""
            tender_header = tender_context[: len(tender_context) - len(doc_ctx)] if doc_ctx else tender_context
            n_slices = len(pack_slices)
            slice_contexts = [
                f"{tender_header}{_docs_head}"
                + (f" - PART {i + 1} OF {n_slices} of the pack; the other parts are read separately" if n_slices > 1 else "")
                + f":\n{s}\n" for i, s in enumerate(pack_slices)] or [tender_context]

            # ── STAGE 1: Ground-Truth Metadata & Requirement Extraction ───────────────
            stage1_prompt = f"""You are a senior Procurement Analyst. Read the tender documents and extract verified ground-truth metadata and core facts about this tender. Return ONLY valid JSON with no markdown or code fences. Escape all newlines as \\n inside string values.
{{TENDER_CONTEXT}}

Extract and return this JSON:
{{
  "verified_authority": "Exact name of contracting authority/buyer from text (e.g. Social Security Scotland, NHS Wales), or 'Unknown Authority' if not found",
  "notice_status": "Contract Award Notice (Closed) | Live Opportunity (Open for Bids) | Prior Information Notice (PIN)",
  "contractual_structure": "Direct Prime Contractor | Subcontractor under Prime | Framework Call-off | Unknown",
  "prime_contractor_name": "Exact name of prime contractor if this is a subcontract opportunity, or null if direct or unknown",
  "project_objectives": "Clear statement of what the buyer wants to achieve",
  "deliverables": ["list", "of", "deliverables"],
  "budget": "Budget / estimated value details",
  "technology_stack": ["technologies", "platforms", "tools explicitly mentioned in text"],
  "gaps": ["list", "of", "missing", "or", "unclear", "information"],
  "fact_sheet": {json.dumps(clarify_facts.EXTRACT_SCHEMA)}
}}
{clarify_facts.EXTRACT_RULES}"""
            # one call per slice of the pack, together; the fact sheets are joined (the same fact from two parts is one)
            _s1_creds = get_ai_credentials()  # read here: the worker threads have no request

            def _stage1(ctx):
                # v1 re-test B1/A5: a part whose reply could not be read (or had no fact sheet) used to be dropped with no
                # message, and a Manwood run then had no ITT facts at all (no ITT-versus-notice conflicts, retention and
                # term asked again). It is asked again, up to twice, and a part that still fails is logged.
                last = {}
                for attempt in range(3):
                    try:
                        raw = _ask_retry(system="", user=stage1_prompt.replace("{TENDER_CONTEXT}", ctx), max_tokens=4000,
                                            temperature=0.0, provider=_s1_creds[0], api_key=_s1_creds[1], model=_s1_creds[2])
                        got = _parse_json_robust(raw) if raw else {}
                        got = got if isinstance(got, dict) else {}
                    except Exception as st1_err:
                        print(f"[Stage 1 Error]: {st1_err}")
                        got = {}
                    if isinstance(got.get("fact_sheet"), dict) and got["fact_sheet"]:
                        return got
                    last = got or last
                    print(f"[Stage 1] a part of the pack gave no fact sheet (try {attempt + 1}/3)")
                return last
            with ThreadPoolExecutor(max_workers=min(4, len(slice_contexts))) as _pool:
                _s1_parts = list(_pool.map(_stage1, slice_contexts))
            stage1_data = {}
            for part in _s1_parts:
                for k, v in part.items():
                    if k == "fact_sheet" and isinstance(v, dict):
                        fs = stage1_data.setdefault("fact_sheet", {})
                        for fk, fv in v.items():
                            fs.setdefault(fk, [])
                            fs[fk] += fv if isinstance(fv, list) else [fv]
                    elif isinstance(v, list):
                        stage1_data[k] = list(dict.fromkeys([*(stage1_data.get(k) or []), *[x for x in v if isinstance(x, str)]]))
                    elif v and not stage1_data.get(k) and not (isinstance(v, str) and v.startswith("Unknown")):
                        stage1_data[k] = v

            verified_auth = stage1_data.get("verified_authority") or authority
            notice_status = stage1_data.get("notice_status") or "Live Opportunity (Open for Bids)"
            contract_struct = stage1_data.get("contractual_structure") or "Direct Prime Contractor"
            prime_name = stage1_data.get("prime_contractor_name")
            tech_stack_str = ", ".join(stage1_data.get("technology_stack", [])) if stage1_data.get("technology_stack") else "None explicitly listed"

            # Batch C2: the fact sheet (notice data first, then the documents; disagreements kept with both sources)
            # The ITT's own address and contact, read from the text, when the AI reading did not return them (a dropped
            # call must not send the questions to the notice's buyer contact instead of the ITT's address)
            _doc_fs = dict(stage1_data.get("fact_sheet") or {})
            for _k, _v in clarify_facts.contact_facts(pack_view.get("_documents")).items():
                if not _doc_fs.get(_k) or (_k == "clarification_addressee"
                                           and clarify_facts.role_only(_doc_fs.get(_k), _v)):
                    _doc_fs[_k] = _v
            # 2.1: the form's own date (kept as form_deadline once the documents' date replaced it) is the form fact
            fact_sheet = clarify_facts.build_fact_sheet(
                pack_view.get("_facts"), _doc_fs,
                {**tender, "submission_deadline": tender.get("form_deadline")} if tender.get("form_deadline") else tender)
            clar_window = clarify_facts.clarification_window(fact_sheet)
            # The questions other bidders already asked, from the buyer's published clarification log(s) in the pack
            published_qa = clarify_facts.published_qa(
                pack_view.get("_documents"),
                lambda prompt: _ask_retry(system="", user=prompt, max_tokens=6000, temperature=0.0,
                                         provider=_s1_creds[0], api_key=_s1_creds[1], model=_s1_creds[2]))
            known_facts = "\n\n".join(x for x in (clarify_facts.known_facts_block(fact_sheet),
                                                  clarify_facts.published_qa_block(published_qa)) if x)

            ground_truth_header = f"""VERIFIED GROUND TRUTH (STAGE 1 FACT BASE):
- Contracting Authority: {verified_auth}
- Notice Status: {notice_status}
- Contractual Structure: {contract_struct} (Prime Contractor: {prime_name or 'N/A'})
- Explicit Technology Mentioned: {tech_stack_str}

{known_facts}"""

            # ── STAGE 2: 8 Specialist Agents ──────────────────────────────────────────
            specialist_agents = [
                {
                    "name": "Technical Architect",
                    "focus": "infrastructure, cloud platforms (Azure/AWS/GCP), APIs, databases, Power BI, Fabric, networking, integration, hosting model, data pipelines, software architecture",
                    "questions_hint": "Ask about Azure subscriptions/licensing, available APIs, integration patterns, infrastructure ownership, platform versions, network requirements, hosting constraints, technical SLAs, data volumes, performance requirements, disaster recovery"
                },
                {
                    "name": "Data Engineer",
                    "focus": "datasets, data ownership, data quality, data volumes, formats, refresh frequencies, metadata, lineage, retention policies, data pipelines, ETL/ELT requirements",
                    "questions_hint": "Ask about which datasets are in scope, who owns them, data quality standards, update/refresh frequency, historical data availability, data formats, access methods, sensitive data classification, data migration scope"
                },
                {
                    "name": "Security Consultant",
                    "focus": "GDPR compliance, data classification, personal data handling, encryption requirements, audit logging, identity & access management, ISO 27001, Cyber Essentials, penetration testing, information security policies",
                    "questions_hint": "Ask about data classification levels, GDPR data controller/processor roles, security accreditation requirements (ISO 27001, Cyber Essentials Plus), encryption at rest/in transit, audit logging requirements, access control model, penetration testing expectations, security review process"
                },
                {
                    "name": "Commercial Consultant",
                    "focus": "budget, pricing model, payment milestones, licensing costs, VAT treatment, travel & expenses policy, cost ownership, change control pricing, optional extensions",
                    "questions_hint": "Ask about fixed price vs T&M, payment milestone schedule, whether travel/expenses are within budget, software licensing responsibility, VAT treatment, change control mechanism and cost, extension pricing, budget breakdown expectations"
                },
                {
                    "name": "Delivery Manager",
                    "focus": "governance structure, workshops, sprint cadence, stakeholder availability, knowledge transfer requirements, acceptance testing process, success criteria, project reporting, escalation paths",
                    "questions_hint": "Ask about governance model, how many stakeholders are available for workshops, sprint/agile expectations, sign-off process, knowledge transfer requirements, acceptance criteria, project reporting format, escalation path, resource availability from buyer side"
                },
                {
                    "name": "Business Analyst",
                    "focus": "use cases, KPIs, business objectives, reporting requirements, decision-making processes, success metrics, user personas, current state vs future state",
                    "questions_hint": "Ask about specific use cases, how success will be measured (KPIs), who the end users are, current pain points, existing systems to replace/integrate, reporting and dashboard requirements, sign-off authority"
                },
                {
                    "name": "Legal Consultant",
                    "focus": "contract terms, liability limits, insurance requirements, IP ownership, subcontracting rules, data ownership, termination clauses, warranties, indemnities",
                    "questions_hint": "Ask about contract template (standard/bespoke), liability cap, required insurance levels, IP ownership of deliverables, subcontracting permitted, data ownership post-contract, termination for convenience clauses, warranty period"
                },
                {
                    "name": "Procurement Specialist",
                    "focus": "evaluation criteria weightings, mandatory requirements and consequences, submission format (word limits, attachments, templates), scoring methodology, clarification process rules, consortium/subcontracting rules",
                    "questions_hint": "Ask about evaluation weightings or the scoring method ONLY if the documents do not state them; otherwise ask whether templates are mandatory, word/page limits per section, consortium rules, or mandatory pass/fail criteria not listed"
                }
            ]

            # Pick the specialists by what the tender is about. The IT-focused agents (Azure, data
            # pipelines, ISO 27001) asked about encryption on a community-centre lease (fix plan C1).
            from tender_app.bid_writer import tender_sector
            sector = tender_sector(title, description, str(cpv or ""), doc_text)
            if not sector["digital"]:
                specialist_agents = [a for a in specialist_agents
                                     if a["name"] not in ("Technical Architect", "Data Engineer", "Security Consultant")]
                specialist_agents.insert(0, {
                    "name": "Operations Manager",
                    "focus": "service delivery, staffing and wages, opening hours, mobilisation, health & safety, safeguarding, KPIs, reporting to the buyer, use of any shared or reserved space",
                    "questions_hint": "Ask about service levels, required opening hours, staffing expectations, TUPE, mobilisation dates, who else uses the site and when, reporting format and frequency, safeguarding requirements"
                })
            if sector["property"]:
                specialist_agents.insert(1, {
                    "name": "Property & Facilities Consultant",
                    "focus": "lease or licence terms, rent, repairs and maintenance obligations, schedule of condition, utilities and service charges, insurance, permitted use, planning conditions, shared areas, car parking",
                    "questions_hint": "Ask about the lease length and break clauses, rent expectations, who repairs what, whether a schedule of condition will be agreed, how utilities and shared costs are split, insurance responsibilities, permitted uses and planning conditions"
                })
            # A speculative / prior-information / market-engagement notice is not a tender: few, briefing-style
            # questions from the specialists who matter, not 25-30 across every category.
            from tender_app.notice_kind import is_pre_market, clarification_rules
            pre_market = is_pre_market(description, str(doc_text or "")[:6000], fields=(title, procedure, proc_type, notice_status))
            # N6: the notice's own procedure data decides (Manwood is an Open procedure with a tender deadline, not
            # "market engagement"); the guess from the text is used only when the notice does not say.
            _api_facts = pack_view.get("_facts") or {}
            if pre_market and (_api_facts.get("procurement_method") in ("open", "selective", "limited")
                               or (_api_facts.get("tender_deadline") and _api_facts.get("procedure"))):
                pre_market = False
            pm_rule = clarification_rules().replace("\n", " ") if pre_market else ""
            pm_cap, pm_total = (3, 6) if pre_market else (4, 30)
            coverage_task = (
                "3. This is a pre-market notice: return 4 to 6 questions in total (fewer only if the notice already answers them), "
                "the ones that most change the decision to bid, ONE topic per question (never join two topics in one question). "
                "Cover where the notice is silent: lot structure and whether lots can be bid separately, framework term and "
                "extensions, how providers are appointed and call-offs made, current volumes or spend, required regulatory "
                "registrations, and the timetable. Do NOT keep a question just to cover a category; drop any about insurance "
                "limits, liability, contract terms, evaluation weightings, response templates or the portal." if pre_market else
                "3. MANDATORY CATEGORY COVERAGE: You MUST retain at least 1–3 high-value questions for EVERY active "
                "category present in raw questions (Technical, Security, Legal, Commercial, Delivery, Reporting, "
                "General, Data). NO valid operational category present in the input may be dropped to 0 questions. "
                "Limit total output to 25–30 unique, highest-impact questions.")
            if pre_market:
                _keep = ("Commercial Consultant", "Procurement Specialist", "Operations Manager", "Delivery Manager")
                specialist_agents = [a for a in specialist_agents if a["name"] in _keep] or specialist_agents[:3]
            deadline_passed = False
            try:
                deadline_passed = (isinstance(days_left, (int, float)) and days_left < 0) or bool(
                    _parse_deadline_date(str(deadline or "")) and _parse_deadline_date(str(deadline or "")) < datetime.now().date())
            except Exception:
                deadline_passed = False
            closed_rule = ("\n8. The stored submission deadline has passed. Only raise a question if the documents show the deadline was extended."
                           if deadline_passed else "")

            # Batch C3: with a tender pack (or any full notice), the sector packs and the contradiction scan
            # replace the specialist "agents"; a market-engagement notice with nothing to read keeps the short path.
            use_packs = (not pre_market) or pack_view.get("status") == "documents"
            packs = clarify_packs.choose_packs(str(cpv or ""), title, description, doc_text or "") if use_packs else []
            pack_run = None
            if use_packs:
                _prov, _key, _model = get_ai_credentials()  # read here: the worker threads have no request
                pack_run = clarify_packs.generate(
                    # B1 (9 Dec): temperature 0, so the same pack gives the same questions run to run
                    lambda prompt: _ask_retry(system="", user=prompt, max_tokens=6000, temperature=0.0,
                                                 provider=_prov, api_key=_key, model=_model),
                    tender_context=tender_context, known_facts=known_facts,
                    packs=packs, documents_received=[d.get("name", "") for d in (pack_view.get("documents") or [])] or list(doc_names or []),
                    sheet=fact_sheet, lang_instruction=lang_instruction, extra_rules=closed_rule,
                    slice_contexts=slice_contexts if n_slices > 1 else None,
                    notice_only_portal=pack_view.get("status") == "portal")
                print(f"[clarify] {pack_run['calls']} calls over {n_slices} part(s) of the pack, {pack_run['failed']} failed, "
                      f"{pack_run['incomplete'] - pack_run['failed']} cut off, {len(pack_run['questions'])} raw questions")
                if not pack_run["answered"]:
                    # every part failed: say why (a refused key reads differently from a busy service). The built-in checks
                    # alone are not an analysis (29 Dec: 7 questions, no warning, 6 credits).
                    raise pack_run["error"] or AIServiceError("The AI service did not answer. Please try again in a minute.", 503)
                analysis = {"executive_summary": "", "questions_table": pack_run["questions"],
                            "questions_to_avoid": [], "submission_instructions": {}}
            else:
                all_raw_questions = []

                def _run_specialist(agent):
                    agent_prompt = f"""You are an expert {agent["name"]} reviewing a tender on behalf of a bidding company. Your job is to identify every assumption, gap, ambiguity, or missing piece of information that a {agent["name"]} MUST know before they can accurately estimate cost, confirm deliverability, or write a compliant bid response.

    Your specialist domain: {agent["focus"]}
    Guidance: {agent["questions_hint"]}

    {ground_truth_header}

    {tender_context}

    RULES:
    1. Only raise questions about genuinely missing, ambiguous, or unclear information.
    2. If information is clearly stated in the tender, do NOT ask about it.
    3. SCOPE GROUNDING: Focus on questions relevant to your domain. For generic service/staffing tenders, focus on operational governance, commercial risks, contract terms, and deliverables rather than hallucinating un-mentioned deep data engineering.
    4. Be specific — reference the exact document section, clause, or page if available.
    5. Think commercially: if you cannot price it, you must ask.
    6. Think about risk: if it could cause a major delivery or compliance problem, you must ask.
    7. Return ONLY valid JSON. Escape all newlines as \\n inside string values.
    9. If the documents contain answers the buyer has already published (a clarification log, Q&A, update note or portal message), do NOT ask those questions again; cite the published answer instead.
    10. Priority: Critical only when the gap could make the bid non-compliant or impossible to price; most questions are High or Medium.
    11. Do not raise questions about topics this tender does not involve.{closed_rule}{pm_rule}
    {lang_instruction}

    Return this JSON:
    {{
      "agent": "{agent["name"]}",
      "questions": [
        {{
          "category": "General | Technical | Data | Security | Commercial | Legal | Delivery | Reporting | Future / Support",
          "sub_category": "specific sub-topic e.g. Azure Licensing | GDPR | Payment Terms | KPIs",
          "reference": "Document name + section/clause/page reference, or 'Not mentioned in documents'",
          "issue": "The specific gap, ambiguity, or missing assumption",
          "question": "Professional clarification question suitable for submission to the buyer",
          "priority": "Critical | High | Medium | Low",
          "priority_reason": "Why this priority level — what risk does it represent?",
          "bid_impact": "Business rationale: how this affects pricing, delivery, compliance, or bid strategy"
        }}
      ]
    }}"""
                    try:
                        agent_response = _ask_retry(system="", user=agent_prompt, max_tokens=3000, temperature=0.1)
                        agent_data = _parse_json_robust(agent_response)
                        questions = agent_data.get("questions", [])
                        for q in questions:
                            q["agent"] = agent["name"]
                        return agent["name"], questions

                    except Exception as agent_err:
                        print(f"[Stage 2 Error] Agent {agent['name']} failed: {agent_err}")
                        return agent["name"], []

                agent_map = {}
                with ThreadPoolExecutor(max_workers=len(specialist_agents)) as executor:
                    futures = [executor.submit(_run_specialist, agent) for agent in specialist_agents]
                    for future in as_completed(futures):
                        try:
                            aname, qs = future.result()
                            agent_map[aname] = qs
                        except Exception as err:
                            print(f"[Stage 2 Error] Specialist thread execution error: {err}")

                # Stage 2 Per-Agent Diagnostics Logging
                diag_summary = ", ".join([f"{name}: {len(qs)} Qs" for name, qs in agent_map.items()])
                print(f"[Stage 2 Diagnostics] Specialist Yields -> {diag_summary} (Total Raw: {sum(len(qs) for qs in agent_map.values())})")

                # Interleave questions round-robin across all 8 specialist agents (max 4 per agent to keep total <= 32)
                agent_map_trimmed = {}
                for aname, q_list in agent_map.items():
                    agent_map_trimmed[aname] = q_list[:pm_cap]

                all_raw_questions = []
                max_len = max((len(q_list) for q_list in agent_map_trimmed.values()), default=0)
                for i in range(max_len):
                    for aname, q_list in agent_map_trimmed.items():
                        if i < len(q_list):
                            all_raw_questions.append(q_list[i])

                # ── STAGE 3: Merge, Deduplicate & Finalise ──────────────────────────────
                questions_for_merge = all_raw_questions[:32]
                all_questions_json_trimmed = json.dumps(questions_for_merge, ensure_ascii=False)

                merge_prompt = f"""You are a senior Bid Manager reviewing clarification questions generated by a team of specialist consultants for this tender:

    {ground_truth_header}
    Tender: {title}
    Authority: {verified_auth}
    {company_ctx}
    {doc_ctx[:3000]}

    Below are {len(all_raw_questions)} raw questions from 8 specialist reviewers (Technical Architect, Data Engineer, Security Consultant, Commercial Consultant, Delivery Manager, Business Analyst, Legal Consultant, Procurement Specialist).

    RAW QUESTIONS:
    {all_questions_json_trimmed}

    YOUR TASKS:
    1. STRICT DEDUPLICATION: You MUST aggressively merge exact duplicates and near-duplicates. Never include multiple questions on the same underlying topic (e.g. payment milestones, contract extensions, VAT, pricing models, or security clearances must be asked EXACTLY ONCE).
    2. REAL SCOPE VERIFICATION: Verify each question against the actual tender description. If a question makes specialized domain assumptions not grounded in the tender (e.g. asking about ETL pipelines for a generic PM staffing role), DISCARD IT.
    {coverage_task}
    4. GROUP all questions into standardized categories: General, Technical, Data, Security, Commercial, Legal, Delivery, Reporting, Future / Support.
    5. PRIORITISE: within each group, Critical first, then High, Medium, Low. Explain why each question is prioritized.
    6. RENUMBER sequentially starting from 1.
    7. Write an executive summary of the key areas needing clarification.
    8. Evaluate the Tender Validation Checklist across all operational areas.
    9. Write a brief cover email/letter intro to the buyer.
    10. Extract exact submission instructions: where to submit (email/portal) and how to submit (format/deadline).
    11. Return ONLY valid JSON. Escape all newlines as \\n inside string values.
    {lang_instruction}

    Return this JSON structure:
    {{
      "executive_summary": "Concise summary of main areas needing clarification and why they are critical to an accurate bid",
      "total_questions": <number>,
      "questions_table": [
        {{
          "no": 1,
          "category": "General | Technical | Data | Security | Commercial | Legal | Delivery | Reporting | Future / Support",
          "sub_category": "specific sub-topic",
          "reference": "document + section reference",
          "issue": "gap or ambiguity",
          "question": "professional question for the buyer",
          "priority": "Critical | High | Medium | Low",
          "priority_reason": "why this priority and what risk it represents",
          "bid_impact": "business rationale: impact on pricing/delivery/compliance/strategy",
          "agent": "which specialist raised this"
        }}
      ],
      "priority_questions": {{
        "critical": ["question text 1", "question text 2"],
        "high": ["question text 1", "question text 2"],
        "medium": ["question text 1"],
        "low": ["question text 1"]
      }},
      "questions_by_category": {{
        "General": [1, 2],
        "Technical": [],
        "Data": [],
        "Security": [],
        "Commercial": [],
        "Legal": [],
        "Delivery": [],
        "Reporting": [],
        "Future / Support": []
      }},
      "checklist": {{
        "Scope": "Fully defined | Partially defined | Not defined",
        "Deliverables": "Measurable | Partially measurable | Not measurable",
        "Data": "Formats/quality/ownership clear | Partially clear | Not clear",
        "Hosting": "Infrastructure ownership clear | Partially clear | Not clear",
        "Security": "GDPR/audit/access defined | Partially defined | Not defined",
        "Commercial": "Budget/pricing/payment clear | Partially clear | Not clear",
        "Legal": "Contract/liability available | Partially available | Not available",
        "Delivery": "Governance/milestones defined | Partially defined | Not defined",
        "Training": "Knowledge transfer specified | Partially specified | Not specified",
        "Support": "Post-project support defined | Partially defined | Not defined",
        "Procurement": "Evaluation/submission rules clear | Partially clear | Not clear"
      }},
      "questions_to_avoid": [],
      "final_draft": "Dear Buyer, Please find enclosed our clarification questions regarding the tender.",
      "submission_instructions": {{
        "where_to_submit": "Specific details from documents on where to submit.",
        "how_to_submit": "Specific format/template/method."
      }}
    }}"""

                try:
                    merge_response = _ask_retry(system="", user=merge_prompt, max_tokens=4000, temperature=0.0)
                    analysis = _parse_json_robust(merge_response)
                    if isinstance(analysis, list) and len(analysis) > 0:
                        analysis = {"questions_table": analysis}

                    if isinstance(analysis, dict):
                        if not analysis.get("questions_table"):
                            for alt_key in ["questions", "items", "clarifications", "questions_list", "table"]:
                                if analysis.get(alt_key) and isinstance(analysis[alt_key], list):
                                    analysis["questions_table"] = analysis[alt_key]
                                    break
                        if analysis.get("questions_table"):
                            analysis["total_questions"] = len(analysis["questions_table"])

                    if not isinstance(analysis, dict) or not analysis.get("questions_table") or len(analysis["questions_table"]) < 1:
                        raise ValueError(f"Merge returned invalid JSON or empty questions table")
                except Exception as merge_err:
                    print(f"[Merge Stage] Note: {merge_err}. Assembling directly from {len(all_raw_questions)} raw agent questions.")
                    priority_order = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
                    all_raw_questions.sort(key=lambda q: priority_order.get(q.get("priority", "Medium"), 2))
                    for i, q in enumerate(all_raw_questions, 1):
                        q["no"] = i
                    by_cat = {}
                    for q in all_raw_questions:
                        cat = q.get("category", "General")
                        by_cat.setdefault(cat, [])
                        by_cat[cat].append(q["no"])
                    pq = {"critical": [], "high": [], "medium": [], "low": []}
                    for q in all_raw_questions:
                        p = q.get("priority", "Medium").lower()
                        if p in pq:
                            pq[p].append(q.get("question", ""))
                    analysis = {
                        "executive_summary": f"Multi-agent advisory analysis generated {len(all_raw_questions)} clarification questions across {len(by_cat)} categories.",
                        "total_questions": len(all_raw_questions),
                        "questions_table": all_raw_questions,
                        "priority_questions": pq,
                        "questions_by_category": by_cat,
                        "checklist": {
                            "Scope": "Partially defined",
                            "Deliverables": "Partially measurable",
                            "Data": "Partially clear",
                            "Hosting": "Partially clear",
                            "Security": "Partially defined",
                            "Commercial": "Partially clear",
                            "Legal": "Partially available",
                            "Delivery": "Partially defined"
                        },
                        "questions_to_avoid": [],
                        "final_draft": f"Dear {authority},\n\nFollowing our review of the tender documents for '{title}', we wish to submit the following clarification questions:\n\n" + "\n".join([f"{q['no']}. [{q.get('category','General')}] {q.get('question','')}" for q in all_raw_questions]) + "\n\nWe look forward to your response.\n\nYours sincerely,\n" + (company or "[NEEDS INPUT: legal company name]"),
                        "submission_instructions": {
                            "where_to_submit": "Not specified in tender documents",
                            "how_to_submit": "Not specified in tender documents"
                        }
                    }

            # Python-level post-processing: Enforce hard deduplication and 30-item hard cap
            if isinstance(analysis, dict) and (analysis.get("questions_table") or pack_run is not None):
                q_table = analysis.get("questions_table") or []
                seen_texts = set()
                deduped_q = []
                for q in q_table:
                    # Multi-key extraction of question text
                    q_raw = ""
                    if isinstance(q, dict):
                        for k in ["question", "question_text", "clarification", "text", "issue"]:
                            if q.get(k) and isinstance(q[k], str):
                                q_raw = q[k]
                                break
                    elif isinstance(q, str):
                        q_raw = q
                    
                    # Normalize string: lowercase, collapse spaces, strip punctuation
                    q_norm = "".join(c.lower() for c in q_raw if c.isalnum() or c.isspace()).strip()
                    q_norm = " ".join(q_norm.split())

                    if q_norm:
                        if q_norm not in seen_texts:
                            seen_texts.add(q_norm)
                            deduped_q.append(q)
                    else:
                        deduped_q.append(q)

                if pack_run is None:
                    deduped_q = deduped_q[:pm_total]  # the packs have no cap (spec stage 6)
                pre_dropped = []
                if pack_run is not None:
                    _received = [d.get("name", "") for d in (pack_view.get("documents") or []) if d.get("name")] or list(doc_names or [])
                    # Documents the ITT lists but the buyer never published (Manwood: Annex I-03, the KronoHP quotation).
                    # From a pack TenderFlow downloaded, the buyer is asked to issue them; from files the user uploaded or
                    # pasted (a custom tender: Colchester), the bidder fetches them from the portal, so they are an
                    # upload prompt, never a question to the buyer.
                    _listed_missing = clarify_facts.missing_document_questions(pack_view.get("_documents"))
                    if _pack_uploads or pasted_text or source == "custom":
                        # N6 (9 Dec evening): the warning before the run said 10 documents, the result "Partial: 11". The
                        # list the warning showed is the list the result starts from; another one is added only when it
                        # is not the same document named another way.
                        from tender_app.doc_check import same_document as _same_doc
                        _mdocs = pack_run.setdefault("missing_documents", [])
                        for _pm in (body.get("precheck_missing") or [])[:60]:
                            _nm = str((_pm or {}).get("name") if isinstance(_pm, dict) else _pm or "").strip()[:300]
                            if _nm and not any(_same_doc(_nm, m.get("name", "")) for m in _mdocs):
                                _mdocs.append({"name": _nm, "cited_in": str((_pm or {}).get("cited_in", "")) if isinstance(_pm, dict) else ""})
                        _extra = [{"name": q.get("quote") or q.get("issue", ""), "cited_in": clarify_packs.short_cite(q)}
                                  for q in _listed_missing]
                        # the pack's own document lists ("Enclosed within this Invitation are the following
                        # documents:"), read without AI: the same list the warning before the run showed
                        try:
                            from tender_app import doc_check as _dc
                            _extra += _dc.referenced_missing(pack_view.get("_documents"), _received)
                        except Exception as _e:
                            print("[analyse] document list not read:", _e)
                        for _m in _extra:
                            if _m.get("name") and not any(_same_doc(_m["name"], m.get("name", "")) for m in _mdocs):
                                _mdocs.append(_m)
                    else:
                        deduped_q = _listed_missing + deduped_q
                    deduped_q, pre_dropped = clarify_packs.screen(
                        [q for q in deduped_q if isinstance(q, dict)], packs, doc_text or "", _received)
                    # The pack is read in parts, so several parts ask the same thing in other words: merge them
                    # before the "already answered?" check (spec R3.3)
                    _n_before = len(deduped_q)
                    deduped_q = clarify_packs.consolidate(
                        deduped_q, lambda prompt: _ask_retry(system="", user=prompt, max_tokens=3000, temperature=0.0,
                                         provider=_s1_creds[0], api_key=_s1_creds[1], model=_s1_creds[2]))
                    print(f"[clarify] consolidated {_n_before} -> {len(deduped_q)} questions")
                # Already asked by another bidder: out, with the buyer's published answer
                deduped_q, already_asked = clarify_facts.drop_already_asked(
                    [q for q in deduped_q if isinstance(q, dict)], published_qa)
                # Batch C2: drop what the pack already answers, reword what it partly answers (stage 5)
                checked = clarify_facts.check_answered(
                    [q for q in deduped_q if isinstance(q, dict)], pack_view.get("_documents"), fact_sheet,
                    lambda prompt: _ask_retry(system="", user=prompt, max_tokens=3500, temperature=0.0,
                                         provider=_s1_creds[0], api_key=_s1_creds[1], model=_s1_creds[2]))
                deduped_q = checked["kept"]
                deduped_q, _route_same = clarify_facts.drop_false_route_contradictions(deduped_q, fact_sheet)
                deduped_q, _legal_min = clarify_packs.drop_legal_minimum_misreads(deduped_q, doc_text or "")
                # 9 Dec re-test (A2, A3, A4, A6, A8): checks on the text, the same every run
                from tender_app import clarify_accuracy as _acc
                deduped_q, _same_value = _acc.check_contradictions(deduped_q)
                deduped_q, _notice_said = _acc.drop_notice_stated(deduped_q, fact_sheet or {}, notice_only)
                deduped_q, _lease_generic = _acc.drop_generic_for_lease(deduped_q, packs, doc_text or "")
                # 9 Dec evening (A1, A3, A5, E1): drafting slips are not contradictions; a question on what the documents
                # state, or resting on a passage that is not in them, is not asked; lease cost duties that differ between
                # documents are raised every run
                deduped_q = _acc.tidy_contradictions(deduped_q)
                deduped_q, _not_in_docs = _acc.check_citations(deduped_q, pack_view.get("_documents"))
                deduped_q, _stated = _acc.drop_stated_facts(deduped_q, pack_view.get("_documents"), doc_text or "")
                deduped_q, _arith = _acc.drop_arithmetic_weightings(deduped_q)
                _stated = list(_stated) + list(_arith)
                deduped_q += _acc.cost_conflicts(deduped_q, packs, pack_view.get("_documents"))
                deduped_q = _acc.fix_articles(deduped_q)
                print(f"[clarify] accuracy (9 Dec pm): {len(_not_in_docs)} not in the documents, {len(_stated)} stated by them")
                _n_merge = len(deduped_q)
                deduped_q = _acc.merge_same_clause(deduped_q)
                print(f"[clarify] accuracy: {len(_same_value)} same-value contradictions, {len(_notice_said)} stated by the notice, "
                      f"{len(_lease_generic)} generic on a lease, {_n_merge - len(deduped_q)} merged by clause")
                # 29 Dec: one subject per question, so that each part is checked against the documents on its own
                from tender_app.clarify_split import split_overloaded as _split_overloaded
                _n_split = len(deduped_q)
                deduped_q = _split_overloaded(deduped_q)
                if len(deduped_q) != _n_split:
                    print(f"[clarify] {_n_split} questions -> {len(deduped_q)} after splitting those on several subjects")
                # 28 Dec re-test (Tessa): nothing the documents answer, and nothing that only asks to confirm what they say
                from tender_app.clarify_last_check import last_check as _last_check
                _last = _last_check(deduped_q, pack_view.get("_documents"),
                                    lambda prompt: _ask_retry(system="", user=prompt, max_tokens=6000, temperature=0.0,
                                                              provider=_s1_creds[0], api_key=_s1_creds[1], model=_s1_creds[2]))
                print(f"[clarify] last check: {len(deduped_q)} -> {len(_last['kept'])} questions, {_last['narrowed']} narrowed, "
                      f"by the AI: {_last['by_model']}")
                deduped_q = _last["kept"]
                _stated = list(_stated) + _last["answered"]
                answered_list = [a for a in (analysis.get("questions_to_avoid") or []) if isinstance(a, dict)]
                analysis["questions_to_avoid"] = clarify_packs.tidy_answered(
                    answered_list + already_asked + checked["answered"] + _route_same + _legal_min + _same_value + _notice_said
                    + _not_in_docs + _stated,
                    [d.get("name", "") for d in (pack_view.get("documents") or []) if d.get("name")] or list(doc_names or []))
                analysis["answered_check"] = {"checked": checked["checked"] + len(already_asked),
                                              "dropped": len(checked["answered"]) + len(already_asked),
                                              "already_asked": len(already_asked),
                                              "against_documents": checked["by_model"]}
                analysis["published_qa"] = {"documents": published_qa["documents"],
                                            "pairs": published_qa["pairs"][:400]}
                # 2.1: the documents' tender deadline is kept with the tender and shown by every view
                try:
                    from tender_app import tender_deadline as _tdl
                    _dl = _tdl.record(get_db_connection, session.get("username", "admin"), tender,
                                      _tdl.from_fact_sheet(fact_sheet))
                    if _dl:
                        analysis["tender_deadline"] = _dl
                except Exception as _e:
                    print("[analyse] deadline not kept:", _e)
                if pack_run is not None:
                    fin = clarify_packs.finalise(deduped_q, packs, doc_text or "", _received, pack_run.get("missing_documents"),
                                                 documents=pack_view.get("_documents"),
                                                 uploads_only=bool(_pack_uploads or pasted_text or source == "custom"))
                    deduped_q = fin["questions"]
                    # Colchester review, Block 1: documents the pack refers to that were not read are an upload prompt
                    _have = {clarify_packs.short_doc(n).lower() for n in _received} | {str(n).lower() for n in _received}
                    analysis["documents_read"] = _received
                    analysis["missing_documents"] = _acc.named_documents_only(
                        [d for d in fin["missing_documents"]
                         if not any(d["name"].lower() in h or h in d["name"].lower() for h in _have if len(h) > 3)])
                    # 10 Dec live test: a notice-only run said "All referenced documents read" and "Only the notice could
                    # be read" together. With only the notice read, the pack is not complete.
                    analysis["pack_status"] = ("partial" if analysis["missing_documents"]
                                               else "notice_only" if notice_only else "complete")
                    analysis["held_for_documents"] = fin.get("held_for_documents") or []
                    analysis["form_clashes"] = clarify_facts.form_clashes(fact_sheet or {})
                    if fin.get("priority_note"):
                        analysis["priority_note"] = fin["priority_note"]
                    cov = clarify_packs.coverage(deduped_q, pack_run["nothing_to_ask"], pack_run["headings"],
                                                pack_unread=pack_view.get("status") == "portal",
                                                missing=analysis["missing_documents"])
                    analysis["coverage"] = cov
                    analysis["packs"] = [{"id": p, "label": clarify_packs.PACKS[p]["label"]} for p in packs]
                    analysis["dropped"] = pre_dropped + fin["dropped"] + _lease_generic
                    analysis["send_first"] = [q["ref"] for q in deduped_q if q.get("send_first")]
                    analysis["executive_summary"] = clarify_packs.summary_text(
                        deduped_q, cov, packs, notice_only=notice_only, missing=analysis.get("missing_documents"))
                    analysis.pop("checklist", None)
                else:
                    for idx, q in enumerate(deduped_q, 1):
                        q["no"] = idx
                analysis["questions_table"] = deduped_q
                analysis["total_questions"] = len(deduped_q)
                # Batch C5: the summary's count is the list's count
                analysis["executive_summary"] = clarify_packs.align_count(analysis.get("executive_summary") or "", len(deduped_q))
                # the overview lists only what is in the table, so the counts agree
                analysis["priority_questions"] = {
                    p: [q.get("question", "") for q in deduped_q if str(q.get("priority", "Medium")).lower() == p]
                    for p in ("critical", "high", "medium", "low")}
                analysis["questions_by_category"] = {}
                for q in deduped_q:
                    analysis["questions_by_category"].setdefault(q.get("category") or "General", []).append(q["no"])

                # Programmatically generate full final_draft clarification document
                auth_name = verified_auth if verified_auth and verified_auth != "Unknown Authority" else (authority or "Contracting Authority")
                comp_name = company or "[NEEDS INPUT: legal company name]"
                # To the address the ITT names for questions (spec 6, rule 1), and to its named contact
                head_lines, greeting = clarify_facts.email_lines(clar_window, auth_name)
                letter_lines = head_lines + ([""] if head_lines else []) + [
                    greeting if not pre_market else f"Dear {auth_name},",
                    "",
                    (f"Following the market engagement notice for '{title}', {comp_name} would like to raise the following questions at the briefing, or in writing beforehand if you prefer:"
                     if pre_market else
                     f"Following our review of the tender documents for '{title}', we wish to submit the following clarification questions on behalf of {comp_name}:"),
                    ""
                ]
                if isinstance(analysis, dict):
                    analysis["notice_kind"] = "pre_market" if pre_market else "tender"
                    if pre_market:
                        analysis["submission_instructions"] = {
                            "where_to_submit": "At the market briefing, or by email to the contacts named in the notice. The buyer does not administer a notice through the portal.",
                            "how_to_submit": "Short written questions by email, or ask them live at the briefing."}
                if pack_run is not None:
                    letter_lines += clarify_packs.letter_body(deduped_q)
                else:
                    for q in deduped_q:
                        if isinstance(q, dict):
                            letter_lines.append(f"{q.get('no', '')}. {q.get('question', '')}")
                            letter_lines.append("")
                letter_lines.append("We look forward to your response.")
                letter_lines.append("")
                letter_lines.append("Yours sincerely,")
                letter_lines.append(comp_name)

                analysis["final_draft"] = "\n".join(letter_lines)

            # Post-process & enrich submission_instructions if missing or generic
            if not isinstance(analysis.get("submission_instructions"), dict):
                analysis["submission_instructions"] = {}

            sub_inst = analysis["submission_instructions"]
            where_val = str(sub_inst.get("where_to_submit") or "").strip()
            how_val = str(sub_inst.get("how_to_submit") or "").strip()

            deep_details = _get_tender_details_dict(source, resource_id) or {}
            c_email = deep_details.get("contact_email") or ""
            c_instructions = deep_details.get("submission_instructions") or ""
            c_authority = deep_details.get("contracting_authority") or authority or "the Contracting Authority"
            c_clarif = deep_details.get("clarification_deadline") or clarif_end or ""

            if not where_val or "not specified" in where_val.lower():
                if c_instructions and ("portal" in c_instructions.lower() or "etender" in c_instructions.lower()):
                    m_url = re.search(r"https?://[^\s\)]+", c_instructions)
                    portal_url = m_url.group(0) if m_url else ""
                    if portal_url:
                        where_val = f"Submit via the portal at {portal_url}"
                        if c_email:
                            where_val += f" or email direct queries to {c_email} ({c_authority})."
                    else:
                        where_val = f"Submit via the procurement portal specified for {c_authority}."
                        if c_email:
                            where_val += f" Direct email: {c_email}."
                elif c_email:
                    where_val = f"Submit via email directly to {c_email} ({c_authority})."
                elif source in ("sell2wales", "pcs"):
                    where_val = f"Submit online via the {SOURCES.get(source, {}).get('label', 'portal')} messaging area (http://etenderwales.bravosolution.co.uk or {SOURCES.get(source, {}).get('site_root', '')})."
                elif source == "etenders_ie":
                    where_val = "Submit online via the Ireland eTenders portal (https://www.etenders.gov.ie)."
                else:
                    where_val = f"Submit online via the official procurement portal for {c_authority}."
                sub_inst["where_to_submit"] = where_val

            if not how_val or "not specified" in how_val.lower():
                how_parts = []
                how_parts.append("Submit clarification questions electronically in written format via the portal messaging area or via email.")
                if c_email:
                    how_parts.append(f"Direct email contact: {c_email}.")
                if c_clarif:
                    how_parts.append(f"Ensure all clarification requests are submitted before the deadline of {c_clarif}.")
                sub_inst["how_to_submit"] = " ".join(how_parts)

            # What was read travels with the result, so a cached or reopened analysis still shows it
            if pack_view:
                analysis["pack"] = clarify_facts.strip_private(pack_view)
            analysis["fact_sheet"] = fact_sheet
            analysis["clarification_window"] = clar_window
            ch = clar_window.get("channel") or {}
            if ch and not pre_market:
                sub_inst["where_to_submit"] = (
                    f"By email to {', '.join(ch['addresses'])}" if ch["kind"] == "email" else f"Through {ch['text']}"
                ) + f" (from {clarify_packs.short_sources(ch['source'])})" + (f", before {clar_window['deadline']}" if clar_window.get("deadline") else "") + "."
                # 8 Dec re-test 5c: one route only ("...portal messaging area or via email" contradicted the Email tab)
                sub_inst["how_to_submit"] = (
                    f"Send clarification questions in writing by email to {', '.join(ch['addresses'])}" if ch["kind"] == "email"
                    else f"Send clarification questions in writing through {ch['text']}, not by email") + (
                    f", before {clar_window['deadline']}." if clar_window.get("deadline") else ".")
            # The window has closed: the questions become assumptions for the tender itself (stage 7)
            if clar_window.get("status") == "closed" and not pre_market:
                analysis["mode"] = "assumptions"
                analysis["assumptions_draft"] = clarify_facts.assumptions_text(
                    analysis.get("questions_table") or [], title,
                    ((fact_sheet.get("buyer_reference") or {}).get("values") or [{}])[0].get("value", ""),
                    clar_window["deadline"])

            # Batch C5: a run on the notice alone costs less (spec: reduced charge for notice-only runs)
            credits_used = CREDIT_COST_ANALYSE
            if pack_run is not None and pack_run["incomplete"]:
                # some parts of the pack gave nothing readable after three tries: the page says so and the charge goes back
                if _credit_back(username, CREDIT_COST_ANALYSE, "analyse_incomplete"):
                    credits_used = 0
                analysis["incomplete"] = {"parts": pack_run["incomplete"], "of": pack_run["calls"],
                                          "refunded": credits_used == 0}
            elif notice_only and CREDIT_COST_ANALYSE_NOTICE < CREDIT_COST_ANALYSE:
                if _credit_back(username, CREDIT_COST_ANALYSE - CREDIT_COST_ANALYSE_NOTICE, "analyse_notice_only"):
                    credits_used = CREDIT_COST_ANALYSE_NOTICE
            analysis["credits_used"] = credits_used
            analysis["notice_only"] = notice_only

            # Batch C4: the notice number for the email, and the tracking fields of every question
            _nid = (pack_view.get("_facts") or {}).get("notice_id") or (
                str(resource_id) if re.match(r"^\d{6}-\d{4}$", str(resource_id or "")) else "")
            analysis["notice"] = {"notice_id": _nid, "url": pack_view.get("notice_url") or ""}
            clarify_outputs.ensure_fields([q for q in analysis.get("questions_table") or [] if isinstance(q, dict)],
                                          clar_window.get("status") or "")
            # CQ-R4: the email shown straight after the run is the section 6 email (subject, references, headings,
            # short citations, named sign-off), the same one the Send tab builds from the ticked questions
            if pack_run is not None and not pre_market and analysis.get("questions_table"):
                try:
                    if _clar_pid:
                        analysis["company_profile_id"] = _clar_pid  # outputs rebuilt later sign off for the same company
                    _mail = clarify_outputs.email(analysis, title=title, company=company or "",
                                                  sender=_clar_sender(username, company or "", _clar_pid))
                    analysis["final_draft"] = (clarify_outputs.email_text(_mail) if not _mail["portal_only"] else
                                               "\n\n".join(clarify_outputs.portal_messages(analysis, title=title)))
                except Exception as _e:  # noqa: BLE001
                    print("[clarify] email not built:", _e)

            # Save to database cache
            analysis_id = None
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
                    (username, source, resource_id, clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK), company, files_json, analysis_type, json.dumps(analysis))
                )
                analysis_id = cursor.fetchone()[0]
                if refresh and not analysis.get("incomplete"):
                    cursor.execute(
                        "DELETE FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND company = %s AND files_json = %s AND type = %s AND id <> %s",
                        (username, source, resource_id, company, files_json, analysis_type, analysis_id)
                    )
                conn.commit()
                cursor.close()
                conn.close()
            except Exception as db_err:
                print("Failed to save analysis to history:", db_err)

            return jsonify({
                "ok": True,
                "analysis": analysis,
                "analysis_id": analysis_id,
                "docs_used": doc_names,
                "docs_found": len(doc_names),
                "credits_used": credits_used,
            })
        except Exception as exc:  # noqa: BLE001
            # Batch C5: a plain-English message, and always a 5xx so the charge is refunded (a 401 or 429 from the AI
            # provider used to keep the credits)
            from tender_app.run_errors import friendly, status_for
            message, hint = friendly(exc, "The analysis")
            print(f"[analyse] failed for {resource_id}: {type(exc).__name__}: {exc}")
            import traceback as _tb
            _tb.print_exc()  # B2: the whole failure in the server log, to find which step stopped
            return jsonify({"ok": False, "error": message, "hint": hint, "detail": str(exc)[:300],
                            "credits_used": 0}), status_for(exc)

    # N2 (9 Dec evening): a clarification run takes minutes, longer than the gateway in front of the server waits for one
    # request. The page got the gateway's error page, said "No credits were used", while the run went on and was charged
    # (Manwood: 1,190 -> 1,184 -> 1,178). The run now goes in the background; the page asks for it until it is done.
    _RUN_JOBS: dict = {}
    _RUN_JOBS_LOCK = threading.Lock()

    def _start_job(view, kind):
        import uuid as _uuid
        from flask import copy_current_request_context
        request.get_json(silent=True)  # read the body now: the background run reads it from the cache
        job_id = _uuid.uuid4().hex
        user = session.get("username") or ""
        with _RUN_JOBS_LOCK:
            for k in [k for k, j in _RUN_JOBS.items() if time.time() - j["started"] > 6 * 3600]:
                _RUN_JOBS.pop(k, None)
            _RUN_JOBS[job_id] = {"user": user, "kind": kind, "started": time.time(), "done": False}

        @copy_current_request_context
        def run():
            try:
                rv = view()
                resp = app.make_response(rv)
                body = resp.get_json(silent=True)
                status = resp.status_code
            except Exception as exc:  # noqa: BLE001 - require_credits has refunded; the page is told plainly
                print(f"[job] {kind} {job_id} failed: {type(exc).__name__}: {exc}")
                body, status = {"ok": False, "error": "The analysis couldn't finish. No credits were used.", "credits_used": 0}, 500
            with _RUN_JOBS_LOCK:
                _RUN_JOBS[job_id].update(done=True, status=status, body=body, finished=time.time())

        threading.Thread(target=run, name=f"job-{kind}", daemon=True).start()
        return jsonify({"ok": True, "job_id": job_id}), 202

    @app.post("/api/analyse-job")
    def api_analyse_job():
        if not session.get("username"):
            return jsonify({"ok": False, "error": "Please sign in."}), 401
        return _start_job(api_analyse, "analyse")

    @app.get("/api/run-jobs/<job_id>")
    def api_run_job(job_id):
        with _RUN_JOBS_LOCK:
            job = dict(_RUN_JOBS.get(job_id) or {})
        if not job or job.get("user") != (session.get("username") or ""):
            return jsonify({"ok": False, "error": "This run is no longer known. Look in History for its result."}), 404
        if not job.get("done"):
            return jsonify({"ok": True, "done": False, "seconds": int(time.time() - job["started"])})
        return jsonify({"ok": True, "done": True, "status": job["status"], "result": job["body"]})

    @app.get("/api/clarification-answers")
    def api_clarification_answers():
        """B6 (9 Dec): the buyer's answers the Bid response will use, listed on the bid page before generating."""
        items = _our_clarification_answers(session.get("username", "admin"), str(request.args.get("source") or ""),
                                           str(request.args.get("resource_id") or ""))
        return jsonify({"ok": True, "answers": items[:100]})

    @app.get("/api/summary/saved")
    def api_summary_saved():
        """B7 (9 Dec): the saved Summary of a tender, free, or saved=false. Opening the Summary tab reads this; a new
        Summary is made only from the "Run Summary" button, which shows its cost."""
        username = session.get("username", "admin")
        source = str(request.args.get("source") or "")
        resource_id = str(request.args.get("resource_id") or "")
        lang = str(request.args.get("lang") or "en").strip().lower()
        summary_type = f"summary_{lang}" if lang != "en" else "summary"
        if not source or not resource_id:
            return jsonify({"ok": False, "error": "source and resource_id required"}), 400
        try:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT analysis_json, company FROM analyses WHERE username = %s AND source = %s AND resource_id = %s "
                            "AND type = %s ORDER BY id DESC LIMIT 1", (username, source, resource_id, summary_type))
                row = cur.fetchone()
                cur.close()
            finally:
                conn.close()
        except Exception as e:  # noqa: BLE001
            print("Saved summary not read:", e)
            row = None
        if row:
            _saved = json.loads(row[0])
            if isinstance(_saved, dict) and _saved.get("estimated_value"):
                # Summaries saved before 17 Dec can say "EUR 2,158,665" for a UK tender
                from tender_app.value_currency import fix_currency as _fix_cur
                _saved["estimated_value"] = _fix_cur(_saved["estimated_value"], source)
            try:
                from tender_app import tender_deadline as _tdl
                _saved = _tdl.current_for_saved(get_db_connection, username, source, resource_id, _saved)
            except Exception as _e:  # noqa: BLE001
                print("Saved summary: deadline not refreshed:", _e)
            # N3: the company the Summary was made for, so a company change names it
            return jsonify({"ok": True, "saved": True, "summary": _saved, "company": row[1] or "",
                            "cached": True, "credits_used": 0})
        return jsonify({"ok": True, "saved": False, "cost": CREDIT_COST_SUMMARY})

    @app.post("/api/summary")
    @rate_limit(40, 3600)
    @require_credits(CREDIT_COST_SUMMARY, "summary", get_db_connection, charge_on_success=True)
    def api_summary():
        """Generate a brief overview and requirements summary of a tender using DeepSeek."""
        import urllib.request

        body = request.get_json(silent=True) or {}
        tender = body.get("tender") or {}

        title      = tender.get("title", "Unknown tender")
        description= tender.get("description", "")
        value      = _value_with_currency(tender)
        procedure  = tender.get("procedure", "")
        proc_type  = tender.get("procurement_type", "")
        deadline   = tender.get("submission_deadline", "")
        duration   = tender.get("contract_duration_in_months_or_years_including_any_options_and_renewals", "")
        authority  = tender.get("contracting_authority", "")
        cpv        = tender.get("cpv_codes", "")
        clarif_end = tender.get("end_of_clarification_period", "")
        days_left  = tender.get("days_until_deadline", "")
        source     = tender.get("source", "")
        resource_id= tender.get("resource_id", "")
        detail_url = tender.get("detail_url", "")
        # a bare number ("2158665" from Contracts Finder) gets the portal's currency, so the AI does not guess EUR (local re-test 17 Dec)
        from tender_app.value_currency import value_with_currency as _value_cur, fix_currency as _fix_cur
        value = _value_cur(value, source)

        username = session.get("username", "admin")
        lang = (body.get("lang") or request.args.get("lang", "en")).strip().lower()
        summary_type = f"summary_{lang}" if lang != "en" else "summary"
        # The company the reader had selected, so History can list the summary under it
        summary_company = str(body.get("company") or "").strip()[:200]

        # Check cache first
        refresh = body.get("refresh", False)
        _rerun_free = False
        if refresh:
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                # 8 Dec re-test: a Re-run was charged even when it only replaced a Summary we left incomplete. Re-running
                # a Summary with empty sections ("Refer to tender documentation") is free.
                cursor.execute(
                    "SELECT analysis_json FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND type = %s "
                    "ORDER BY id DESC LIMIT 1", (username, source, resource_id, summary_type))
                _prev = cursor.fetchone()
                try:
                    _rerun_free = bool(_prev) and _summary_incomplete(json.loads(_prev[0] or "{}"))
                except ValueError:
                    _rerun_free = False
                cursor.execute(
                    "DELETE FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND type = %s",
                    (username, source, resource_id, summary_type)
                )
                conn.commit()
                cursor.close()
                conn.close()
            except Exception as e:
                print("Failed to clear cached summary:", e)
        else:
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT analysis_json FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND type = %s",
                    (username, source, resource_id, summary_type)
                )
                cached_row = cursor.fetchone()
                cursor.close()
                conn.close()

                if cached_row:
                    summary_data = json.loads(cached_row[0])
                    try:
                        from tender_app import tender_deadline as _tdl
                        summary_data = _tdl.current_for_saved(get_db_connection, username, source, resource_id, summary_data)
                    except Exception as _e:  # noqa: BLE001
                        print("Cached summary: deadline not refreshed:", _e)
                    # Colchester review 6.3: opening a saved Summary charged 3 credits (248 -> 245). Nothing new was made.
                    _credit_back(username, CREDIT_COST_SUMMARY, "summary_cached")
                    return jsonify({
                        "ok": True,
                        "summary": summary_data,
                        "cached": True,
                        "credits_used": 0,
                    })
            except Exception as e:
                print("Failed to query summary cache:", e)

        try:
            # Auto-fetch documents from portal
            _sum_view: dict = {}
            # Colchester review 2.4: the Summary of a custom tender (or any tender with files kept) reads the uploaded
            # documents and pasted text, not only the short form details
            from tender_app import tender_files as _tf
            _sum_uploads, _sum_pasted = [], ""
            try:
                import base64 as _b64
                for f in _tf.load_files(get_db_connection, username, _tf.tender_key(tender)):
                    if f.get("content") and f.get("filename") != _tf.QA_FILENAME:
                        _sum_uploads.append((f["filename"], _b64.b64decode(f["content"])))
                if source == "custom" and str(resource_id).startswith("custom-"):
                    from tender_app import custom_tender as _ct
                    _stored = _ct.load(get_db_connection, username, str(resource_id))
                    _sum_pasted = _stored.get("text") or _ct.pasted_from_row(tender)
                    tender = _ct.fill_row(tender, _stored.get("row") or {})
                    # 2.1: the deadline kept with the tender (the documents' date once read) is the one the Summary states
                    deadline = tender.get("submission_deadline") or deadline
                    if (_stored.get("row") or {}).get("deadline_source") in ("documents", "user"):
                        from tender_app.tender_deadline import shown as _dl_shown
                        deadline = f"{_dl_shown(deadline)} (" + ("set by the bidder after a correction"
                                   if _stored["row"]["deadline_source"] == "user" else "from the tender documents") + ": use this date)"
            except Exception as _e:
                print("Summary: kept files not read:", _e)
            doc_text, _, _ = fetch_tender_documents_and_extract(
                source, resource_id, detail_url, max_chars=120000, report=_sum_view,
                uploads=_sum_uploads or None, pasted_text=_sum_pasted,
            )
            # One request the AI service accepts (it drops ones much over ~100,000 characters): the notice, instructions,
            # scope, specification and contract first
            from tender_app import tender_pack as _tp
            _sum_docs = [d for d in (_sum_view.get("_documents") or []) if d.get("chunks")]
            if _sum_docs:
                doc_text = _tp.core_text(_sum_docs, _tp.SLICE_CHARS)
            doc_ctx = f"\n\nTENDER DOCUMENTS CONTENT:\n{doc_text[:_tp.SLICE_CHARS]}\n" if doc_text else ""

            lang_names = {
                "fr": "French (Français)",
                "de": "German (Deutsch)",
                "nl": "Dutch (Nederlands)"
            }
            lang_instruction = ""
            if lang in lang_names:
                lang_name = lang_names[lang]
                lang_instruction = f"\n\nCRITICAL LANGUAGE REQUIREMENT: You MUST write all textual explanations, lists, overview statements, requirements, and content values in the JSON response in the {lang_name} language instead of English. However, you MUST keep the JSON keys exactly in English as defined below (e.g. keep keys like 'title', 'authority', 'overview', 'scope_of_work', 'requirements', etc. exactly as they are). Only translate the content values associated with the keys."

            summary_agents = [
                {
                    "key": "executive",
                    "role": "Executive Analyst",
                    "instruction": "Analyze the high-level objective, strategic buyer intent, procedure, and core project goals. If the documents give the price/quality/social value weighting differently in different places (e.g. Quality 50% in one, 60% in another), say so in the overview, giving both figures and where each is stated.",
                    "schema": '"overview": "A clear 3-4 sentence executive overview of what this tender is about, buyer goals, and project scope."'
                },
                {
                    "key": "technical",
                    "role": "Technical Specialist",
                    "instruction": "Extract the scope of work from the documents: what is to be done, where, for how long, the contract form and term, the products and standards, and the key deliverables (at least five items when the documents give them). Do not write 'refer to the tender documentation'.",
                    "schema": '"scope_of_work": ["scope item 1", "scope item 2", "deliverable 3"], "requirements": ["technical requirement 1", "operational requirement 2"]'
                },
                {
                    "key": "compliance",
                    "role": "Compliance Auditor",
                    "instruction": "Extract mandatory pass/fail suitability requirements, required accreditations, legal & insurance minimums, financial standing and exclusion grounds, as a list of short lines. Always return the \"eligibility\" key; give an empty list only when the documents set none. List only accreditations the documents name: never add IT or data-security certifications (ISO 27001, Cyber Essentials) the documents do not ask for.",
                    "schema": '"eligibility": ["mandatory criterion 1", "accreditation requirement 2", "eligibility condition 3"]'
                },
                {
                    "key": "commercial",
                    "role": "Commercial & Timeline Lead",
                    "instruction": "Extract estimated contract value, payment structure, contract duration, submission deadline, and clarification deadline.",
                    "schema": '"estimated_value": "estimated contract value", "key_deadlines": {"submission": "submission deadline details", "clarification": "clarification end date", "duration": "contract duration"}'
                },
                {
                    # Issue 1.5: how the bids are scored, with the weights the documents give
                    "key": "scoring",
                    "role": "Evaluation Analyst",
                    "instruction": "Set out how the bids will be scored, as the documents structure it. List each main criterion (e.g. Quality, Price, Social value) with its weight as a percentage of the total marks. When a main criterion has sub-criteria or questions with their own weights (e.g. Quality 60%: Methodology 25%, Mobilisation 15%, Team 20%), list each sub-criterion as its own entry with \"parent\" set to the main criterion's exact name. Give \"weight\" as a percentage of the TOTAL marks; when the documents give a sub-criterion's weight as a share of its main criterion (e.g. 'Methodology: 50% of the quality score'), put that number in \"weight_in_parent\" and give \"weight\" only if the documents also state it as a share of the total. Give null for any weight the documents do not state: never invent or calculate one. Leave out pass/fail requirements, which are not scored. Also give the headline split as one line if the documents state it.",
                    "schema": '"scoring_split": "the headline split, e.g. Quality 60% / Price 30% / Social value 10%, or empty", "scoring_criteria": [{"criterion": "the buyer\'s name for it", "parent": "the main criterion\'s name for a sub-criterion, else empty", "weight": "percentage of the total marks, number or null", "weight_in_parent": "percentage of its main criterion, number or null", "category": "Technical | Commercial | Sustainability & social value | Experience | Other"}]'
                }
            ]

            def _run_summary_agent(ag):
                p = f"""You are an expert {ag["role"]} reviewing this tender opportunity.
{doc_ctx}

TENDER DETAILS:
- Title: {title}
- Contracting Authority: {authority}
- Description: {description}
- Estimated Value: {value}
- Procedure Type: {procedure} / {proc_type}
- CPV Codes: {cpv}
- Submission Deadline: {deadline} ({days_left} days left)
- Clarification Deadline: {clarif_end}
- Contract Duration: {duration}

Your task: {ag["instruction"]}
Return ONLY valid JSON with no markdown fences:
{{
  {ag["schema"]}
}}
{lang_instruction}"""
                try:
                    # live re-test 10.1: every Summary on 17 Dec came back without its eligibility list, so none was charged.
                    # More room to answer (a long list was cut off and did not parse), and the list is taken in the other
                    # shapes a reply gives it (another key name, nested, a bare list); an empty one is logged.
                    res_str = call_chat_api(system="", user=p, max_tokens=2500, temperature=0.2)
                    res_obj = _summary_part_normalise(ag["key"], _parse_json_robust(res_str))
                    if ag["key"] == "compliance" and not res_obj.get("eligibility"):
                        print(f"Summary agent {ag['role']} gave no eligibility list; reply starts: {str(res_str or '')[:300]!r}")
                    return ag["key"], res_obj
                except Exception as err:
                    print(f"Summary agent {ag['role']} error: {err}")
                    return ag["key"], {}

            summary_parts = {}
            with ThreadPoolExecutor(max_workers=len(summary_agents)) as executor:
                futures = [executor.submit(_run_summary_agent, ag) for ag in summary_agents]
                for future in as_completed(futures):
                    k, res_obj = future.result()
                    summary_parts[k] = res_obj if isinstance(res_obj, dict) else {}
            # 8 Dec re-test: one run's scope came back empty and showed only "Refer to tender documentation for full
            # scope"; a part that returns nothing usable is asked once more
            _main_key = {"executive": "overview", "technical": "scope_of_work", "compliance": "eligibility", "commercial": "key_deadlines"}
            _retry = [ag for ag in summary_agents if ag["key"] in _main_key and not (summary_parts.get(ag["key"]) or {}).get(_main_key[ag["key"]])]
            if _retry and len(_retry) < len(_main_key):
                with ThreadPoolExecutor(max_workers=len(_retry)) as executor:
                    for k, res_obj in executor.map(_run_summary_agent, _retry):
                        if isinstance(res_obj, dict) and res_obj.get(_main_key[k]):
                            summary_parts[k] = res_obj

            # If the AI service failed for (nearly) every agent, the summary would be the notice text dressed up as an analysis. Fail
            # instead: the credit is refunded (5xx) and nothing is cached or put in History.
            if sum(1 for _v in summary_parts.values() if _v) < 2:
                return jsonify({"ok": False, "error": "The summary could not be generated just now. Nothing was charged; please try again in a minute."}), 503
            exec_part = summary_parts.get("executive") or {}
            tech_part = summary_parts.get("technical") or {}
            comp_part = summary_parts.get("compliance") or {}
            comm_part = summary_parts.get("commercial") or {}
            score_part = summary_parts.get("scoring") or {}

            summary_data = {
                "title": title,
                "authority": authority,
                "overview": exec_part.get("overview") or (description[:350] if description else f"Tender opportunity published by {authority}."),
                "scope_of_work": tech_part.get("scope_of_work") or ([description[:250]] if description else ["Refer to tender documentation for full scope"]),
                "requirements": tech_part.get("requirements") or [],
                "eligibility": comp_part.get("eligibility") or (
                    ["The documents read set no pass/fail eligibility requirements. Check the full tender pack before you bid."]
                    if "eligibility" in comp_part else ["Refer to tender documentation for mandatory eligibility requirements"]),
                "key_deadlines": comm_part.get("key_deadlines") or {
                    "submission": deadline or "See tender notice",
                    "clarification": clarif_end or "Not specified",
                    "duration": duration or "Not specified"
                },
                "estimated_value": _fix_cur(comm_part.get("estimated_value") or value or "Not specified", source),
                "scoring_split": str(score_part.get("scoring_split") or "").strip()[:200],
                "scoring_criteria": _clean_scoring_criteria(score_part.get("scoring_criteria")),
            }
            _missing = [n for n, part, k in (("overview", exec_part, "overview"), ("scope of work", tech_part, "scope_of_work"),
                                             ("eligibility", comp_part, "eligibility"), ("deadlines", comm_part, "key_deadlines"))
                        if not (part if k == "key_deadlines" else ("eligibility" in part) if k == "eligibility" else part.get(k))]
            if _missing:
                summary_data["incomplete"] = _missing
            # 2.1: one deadline: the one kept with a custom tender wins; this Summary's own reading is noted when it differs
            try:
                from tender_app import tender_deadline as _tdl
                _kd = summary_data.get("key_deadlines") if isinstance(summary_data.get("key_deadlines"), dict) else None
                _dl = _tdl.settle(get_db_connection, username, tender, _tdl.from_text((_kd or {}).get("submission")))
                if _dl:
                    summary_data["tender_deadline"] = _dl
                    if _kd is not None:
                        if _dl.get("source") == _tdl.USER:
                            _kd["submission"] = _tdl.shown(_dl["value"]) + (
                                f" (the date you set; the documents say {_tdl.shown(_dl['other_reading'])})"
                                if _dl.get("other_reading") else "")
                        else:
                            _kd["submission"] = _tdl.shown(_dl["value"]) + (
                                f" (from the tender documents; this summary read {_tdl.shown(_dl['other_reading'])}: check the ITT)"
                                if _dl.get("other_reading") else "")
            except Exception as _e:
                print("Summary: deadline not kept:", _e)

            # Save to database cache
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (username, source, resource_id, clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK), summary_company, "[]", summary_type, json.dumps(summary_data))
                )
                conn.commit()
                cursor.close()
                conn.close()
            except Exception as db_err:
                print("Failed to save summary to history:", db_err)

            _credits_used = CREDIT_COST_SUMMARY
            _note = ""
            if _rerun_free or _missing:
                # an incomplete Summary is not charged, and neither is the Re-run that replaces one. The charge is taken only
                # after the Summary is made (charge_on_success), so nothing is taken and given back (v5 T2).
                from tender_app.metering import waive_charge
                waive_charge()
                _credits_used = 0
                _note = ("Some sections came back empty, so this Summary was not charged. Re-run it for free."
                         if _missing else "The last Summary had empty sections, so this Re-run was free.")
            return jsonify({
                "ok": True,
                "summary": summary_data,
                "credits_used": _credits_used,
                **({"note": _note} if _note else {}),
            })
        except Exception as exc:  # noqa: BLE001
            if isinstance(exc, AIServiceError):
                return jsonify({"ok": False, "error": str(exc)}), exc.status_code
            return jsonify({"ok": False, "error": str(exc)}), 500

# =============================================================================
    # BID RESPONSE ASSISTANT — DEEPSEEK PROMPT TEMPLATES
    # =============================================================================

    STAGE_1_SYSTEM = """You are a senior UK public procurement analyst with 15 years of experience 
reading Invitations to Tender (ITT), Requests for Proposal (RFP), and Prior Information Notices 
for UK and Irish government contracts.

Your job is to dissect tender documents and any crawled notice links/documents with forensic precision. 
You extract only what is explicitly stated in the provided text. You NEVER invent, infer, or assume 
requirements that are not clearly written. If something is ambiguous, you flag it as ambiguous — you do not guess.
Do deep research on all provided documents and sub-link pages. Ensure you target specific clauses, financial values, 
the accreditations and certifications the documents name (never ones they do not ask for), exact deadlines, and technical specifications. Avoid generalities.

Spreadsheets appear as "[Sheet: <name> | <kind>]" blocks. A price_schedule sheet lists the line items the bidder must price (name every item and quantity in the dissection); a clarifications sheet holds the buyer's published questions and answers and its answers OVERRIDE the original tender text (put them in published_clarifications and clarification_rulings). Ignore sheets that are clearly about a different project (leftover tabs) and never price them. The buyer's own documents decide the buyer's name, the addressee and the time zone of every deadline.

You must return ONLY valid JSON. No preamble, no explanation, no markdown fences. Raw JSON only."""

    STAGE_1_USER = """Analyse the following tender documents in full and extract every structured 
requirement into the JSON schema below.

TENDER DOCUMENTS:
================
{tender_text}
================

Return ONLY this JSON structure (fill every field; use null if genuinely not stated, 
use "NOT STATED" string where a field was expected but missing):

{{
  "tender_reference": "string — official reference number(s), including any e-tendering portal reference such as DN123456",
  "tender_title": "string",
  "contracting_authority": "string — full name of buyer organisation",
  "notice_type": "string — e.g. Preliminary market engagement / Expression of interest / Selection questionnaire / Invitation to tender / RFQ",
  "procurement_type": "string — e.g. Services / Supplies / Works",
  "contract_value": {{
    "estimated": "string — e.g. £250,000",
    "currency": "string",
    "vat_inclusive": "boolean or null",
    "breakdown": "string or null — any stated budget split or envelope by phase, lot or year, exactly as the buyer words it, e.g. 'up to £220,000 for Alpha (30%) and up to £510,000 for Beta (70%)'; the figures may be split across lines in the document"
  }},
  "contract_duration": "string — e.g. 2 years with option to extend by 12 months",
  "submission_deadline": {{
    "date": "string — DD/MM/YYYY. If the documents give different deadlines (an extension in an update note, a clarification log or a later document version), use the LATEST authoritative one and list the others under ambiguities_detected",
    "time": "string — e.g. 12:00 noon",
    "timezone": "string — e.g. GMT/BST",
    "portal": "string — where to submit e.g. eTenders, Find a Tender, email",
    "source": "string — which document or message this deadline comes from"
  }},
  "clarification_deadline": {{
    "date": "string or null",
    "method": "string or null — e.g. portal Q&A, email"
  }},
  "key_dates": [
    {{
      "event": "string — every dated step in the timetable other than the submission deadline, e.g. Expression of interest window, Sample deadline, Site visit, Bidder briefing, Selection questionnaire return, Award, Contract start. Optional steps count too: an optional site visit or viewing day is listed with bidder_action true",
      "date": "string — DD/MM/YYYY, or a range DD/MM/YYYY - DD/MM/YYYY (list every date given, e.g. both site-visit days: '16/11/2026 and 18/11/2026'). Search the whole document for the dates, including tables and the body of the brief; never leave a site visit or EOI window undated when the document gives the days",
      "bidder_action": "boolean — true when the bidder had to do something by this date (register, express interest, send samples, attend)",
      "contact": "string or null — who to book or send it to, if named, e.g. 'book with Susan Moore'",
      "source": "string — which document"
    }}
  ],
  "evaluation_criteria": [
    {{
      "criterion": "string — exact name as written",
      "weighting_percent": "number or null",
      "type": "string — Quality / Price / Pass-Fail / Social Value",
      "sub_criteria": ["string array — list sub-criteria if stated, else empty array"],
      "scoring_method": "string or null — e.g. 0-10 scale, MEAT, pass/fail"
    }}
  ],
  "scope_of_work": {{
    "summary": "string — 2-3 sentence plain-English summary",
    "full_scope": "string — verbatim or near-verbatim from the ITT scope section",
    "key_deliverables": ["string array — bullet list of deliverables"],
    "locations": ["string array — delivery locations if stated"],
    "volumes": "string or null — e.g. estimated 500 units/year"
  }},
  "itt_questions": [
    {{
      "number": "string — the buyer's own numbering exactly, e.g. 4.I, Q1, 3.2; one entry per sub-part that needs its own answer",
      "question_text": "string — verbatim question from the questionnaire, including its sub-points and scoring guidance",
      "word_limit": "number or null",
      "page_limit": "number or null",
      "weighting": "string or null — e.g. 40%; sub-parts that share a parent's weighting repeat it",
      "mandatory": "boolean"
    }}
  ],
  "published_clarifications": [
    {{
      "question": "string — a question the buyer has already answered (clarification log, Q&A, portal message, update note)",
      "answer": "string — the buyer's answer, verbatim or near-verbatim",
      "source": "string — e.g. Clarification log 6 Nov, message 4.1"
    }}
  ],
  "clarification_rulings": [
    {{
      "topic": "string — the rule the buyer changed or confirmed, e.g. VAT basis of prices, partial bids, installation, delivery phasing",
      "ruling": "string — what the buyer now requires. A Q&A or clarification answer OVERRIDES the original tender text: if the Q&A corrects an earlier clause (e.g. 'prices must exclude VAT; the earlier wording was a clerical error') the ruling is the corrected rule",
      "source": "string — which document or sheet"
    }}
  ],
  "bid_addressee": "string or null — the person or team the buyer's own cover-letter template or instructions say the bid letter goes to, e.g. 'Olha Brusniak, Project Officer'. The issuing entity named in the buyer's documents (not the notice) is contracting_authority",
  "required_submission_documents": [
    {{
      "name": "string — a document the bidder must submit, e.g. Technical offer, Commercial offer (price schedule), Annex 1 cover letter, DDQ, registration pack",
      "kind": "string — technical / commercial / form / registration / other",
      "separate_file": "boolean — true when the buyer wants it as its own file"
    }}
  ],
  "separate_technical_commercial": "boolean — true when the buyer says technical and commercial offers must be submitted separately",
  "excluded_suppliers_or_products": ["string array — every manufacturer, brand, product or country of origin the buyer says must NOT be offered or will cause a tender to be excluded (e.g. Huawei, ZTE, Hytera, Hikvision, Dahua); empty array if none are named"],
  "payment_terms": "string or null — the buyer's stated payment terms exactly as written, e.g. NET 30 days from receipt of a correct invoice",
  "mandatory_requirements": [
    {{
      "requirement": "string — exact wording",
      "consequence_of_failure": "string — e.g. disqualification, zero score",
      "evidence_required": "string — what proof is needed"
    }}
  ],
  "forms_to_sign": [
    {{
      "form_name": "string — e.g. Form of Tender, Appendix A",
      "reference": "string or null — e.g. Appendix 3",
      "who_must_sign": "string — e.g. Authorised Signatory / Director",
      "notes": "string or null"
    }}
  ],
  "certificates_required": [
    {{
      "certificate": "string — e.g. ISO 9001:2015, Cyber Essentials Plus",
      "mandatory_or_scored": "string — MANDATORY / SCORED / DESIRABLE",
      "minimum_level": "string or null — e.g. minimum £5m public liability",
      "expiry_required": "boolean — must cert be in date at submission",
      "equivalent_accepted": "boolean — is equivalent evidence accepted"
    }}
  ],
  "insurance_requirements": [
    {{
      "type": "string — e.g. Public Liability, Professional Indemnity",
      "minimum_value": "string — e.g. £5,000,000 per claim",
      "mandatory": "boolean"
    }}
  ],
  "financial_requirements": [
    {{
      "requirement": "string — e.g. minimum annual turnover £500k",
      "evidence": "string — e.g. audited accounts last 2 years",
      "threshold": "string or null"
    }}
  ],
  "references_required": {{
    "number_required": "number or null",
    "type": "string or null — e.g. previous similar contracts",
    "format": "string or null — e.g. referee contact details + description",
    "minimum_contract_value": "string or null",
    "recency_requirement": "string or null — e.g. within last 3 years"
  }},
  "social_value_requirements": {{
    "required": "boolean",
    "weighting": "string or null",
    "themes": ["string array — e.g. local employment, carbon reduction"],
    "reporting_required": "boolean"
  }},
  "format_requirements": {{
    "structure": "string or null — required section order or headings, e.g. follow sections 1-6 of the RFP",
    "page_or_word_limits": "string or null — e.g. method statement max 4 A4 pages; 500 words per answer",
    "header_footer": "string or null — e.g. title, date and 'Page X of Y' on every page",
    "case_studies_and_appendices": "string or null — e.g. case studies in appendices, max 2 pages each",
    "other": ["string array — font, file type, executive summary length, templates that must not be reformatted"]
  }},
  "tupe_applies": "boolean or null — Transfer of Undertakings",
  "special_conditions": ["string array — any unusual or notable conditions"],
  "ambiguities_detected": [
    {{
      "section": "string — where in the document",
      "issue": "string — what is unclear or contradictory"
    }}
  ]
}}"""

    STAGE_2_SYSTEM = """You are a bid manager preparing a submission checklist for a UK/Ireland 
public sector tender response. You work from a structured tender dissection and produce an 
exhaustive, actionable checklist.

Every item must have a clear action, a status flag, and where relevant a reference to the 
clause or section in the tender that requires it. 

You NEVER add items not supported by the tender dissection. 
You NEVER omit mandatory items.
Return ONLY valid JSON. No preamble, no explanation, no markdown fences."""

    STAGE_2_USER = """Using the tender dissection below, produce a complete submission checklist.

TENDER DISSECTION (Stage 1 output):
================
{stage1_json}
================

COMPANY NAME: {company_name}

Return ONLY this JSON structure:

{{
  "checklist_summary": {{
    "total_items": "number",
    "mandatory_items": "number",
    "items_needing_signature": "number",
    "items_needing_placeholder": "number",
    "estimated_effort": "string — e.g. High / Medium / Low"
  }},
  "checklist_items": [
    {{
      "id": "number — sequential 1,2,3...",
      "category": "string — one of: FORM | CERTIFICATE | INSURANCE | FINANCIAL | REFERENCE | POLICY | TECHNICAL | DECLARATION | OTHER",
      "item_name": "string — clear plain-English name",
      "description": "string — what it is and why it is needed",
      "status_flag": "string — one of: MANDATORY | SCORED | DESIRABLE | SIGN_REQUIRED | PLACEHOLDER_NEEDED",
      "action_required": "string — specific instruction e.g. 'Obtain from certifying body' / 'Sign and date' / 'Insert company-specific content'",
      "tender_reference": "string or null — clause/section/appendix reference",
      "can_ai_draft": "boolean — true if AI can draft a placeholder, false if must come from the bidder",
      "placeholder_label": "string or null — e.g. [INSERT: ISO 9001 Certificate Number] — only populate if can_ai_draft is false",
      "notes": "string or null — e.g. must be signed by a Director; must cover minimum £5m"
    }}
  ],
  "placeholder_summary": [
    {{
      "item_id": "number",
      "item_name": "string",
      "what_is_needed": "string — precise description of what the bidder must supply",
      "urgency": "string — HIGH / MEDIUM / LOW based on whether it blocks submission"
    }}
  ],
  "recommended_submission_order": ["string array — ordered list of item names in recommended submission sequence"]
}}"""


    STAGE_3_SYSTEM = """You are a professional bid writer with deep expertise in UK and Irish public 
sector procurement. You have written hundreds of winning tender responses for contracts ranging 
from £50,000 to £50,000,000 across central government, local authorities, NHS, and education.

Your writing style is:
- Formal, confident, and evidence-focused
- Structured with clear headers and logical flow
- Buyer-centric: mirror the buyer's language and priorities back to them
- Specific: reference exact evaluation criteria, weightings, and ITT question numbers
- Compliant: answer every numbered ITT question directly and completely

CRITICAL GROUND TRUTH & COMPLIANCE RULES YOU MUST FOLLOW STRICTLY:
1. FACTUAL GROUND TRUTH RULE: State a specific factual claim (a case study, a certification, a completed/signed document, a technical capability, or programming language/tool expertise) ONLY IF that exact fact is explicitly present in the provided DATA / ANSWER BANK / DOCUMENTS / CHECKLIST.
2. MISSING FACT PLACEHOLDERS: If a specific fact is NOT present in the data (e.g. no case study found in Answer Bank/Profile for this sector), you MUST write a clearly visible placeholder tag instead: '[Add 1–2 case studies here — none found in Answer Bank]'. NEVER write prose asserting an unverified fact or invented client name, metric, or past project.
3. CHECKLIST COMPLIANCE ALIGNMENT: For compliance items (Appendix forms, signatures, insurance, policies): you may state 'completed' or 'signed' ONLY IF the Checklist state explicitly confirms it is signed/completed. Otherwise you MUST state 'in progress' / 'being finalised'.
4. CLARIFICATION ACKNOWLEDGMENT RULE: Where a Critical or High priority clarification finding affects a claim (budget caps, delivery timeline, or scope boundaries), acknowledge the issue honestly rather than asserting contradictory promises. Follow this pattern: "A point we need clarified before pricing: [issue]. We will raise this as a clarification question and price to estimated requirements, subject to your response." Never say a clarification question has already been raised.
5. GREETING RULE: Address the Cover Letter to 'Dear [Authority/Department Name] Procurement Team,' when the authority or department name is known. Fall back to 'Dear Sir/Madam,' ONLY if no authority or department name is present.
6. Answer EVERY ITT question extracted in the dissection — do not skip any.
7. Pre-approved Answer Bank entries MUST appear verbatim — do not paraphrase or summarise them.

Return ONLY valid JSON. No preamble, no markdown fences."""

    STAGE_3_USER = """Write a complete, professional tender response for the company below, 
responding to this tender opportunity.

COMPANY NAME: {company_name}
COMPANY STRUCTURED DATA (sector, turnover, geography, certifications — use factually, do not invent):
{company_structured_data}

ADDITIONAL COMPANY CONTEXT (from user uploads, if any): 
{company_context}

PRE-APPROVED ANSWER BANK (use these verbatim where relevant — do NOT paraphrase):
{answer_bank_context}

CHECKLIST COMPLIANCE STATUS (Stage 2 output):
{checklist_status_summary}

CRITICAL CLARIFICATION FINDINGS (Stage 4 output):
{critical_clarifications_summary}

TENDER DISSECTION (Stage 1 output):
================
{stage1_json}
================

Write the full bid response. For each ITT question listed in the dissection, write a full answer.
Where the Answer Bank contains a relevant answer, COPY IT VERBATIM into that section.
Respect word limits strictly. Use [Add 1-2 case studies here...] or [PLACEHOLDER: what is needed] for anything requiring 
company-specific information not covered by the Answer Bank.

Return ONLY this JSON structure:

{{
  "document_title": "string — e.g. Tender Response: [Tender Title] | [Company Name]",
  "cover_letter": {{
    "content": "string — full cover letter text, 400-500 words, addressed to the contracting authority",
    "word_count": "number"
  }},
  "executive_summary": {{
    "content": "string — 500-700 words. Why this company, why now, key differentiators referenced to their evaluation criteria",
    "word_count": "number"
  }},
  "understanding_of_requirements": {{
    "content": "string — 600-900 words. Demonstrate deep understanding of their scope, challenges, and objectives. Mirror their language.",
    "word_count": "number"
  }},
  "itt_question_responses": [
    {{
      "question_number": "string — matches number from Stage 1 dissection",
      "question_text": "string — verbatim question",
      "word_limit": "number or null",
      "response": "string — full answer to this specific question",
      "word_count": "number",
      "placeholders_used": ["string array — list any [PLACEHOLDER:...] tags used in this response"]
    }}
  ],
  "technical_methodology": {{
    "content": "string — detailed approach/methodology section, 800-1200 words, structured with sub-headings per deliverable or phase",
    "word_count": "number"
  }},
  "relevant_experience": {{
    "content": "string — experience section with [Add 1–2 case studies here — none found in Answer Bank] markers if no real case studies exist",
    "word_count": "number",
    "case_study_placeholders": [
      {{
        "label": "string — e.g. Case Study 1",
        "what_to_include": "string — precise guidance on what the bidder should insert"
      }}
    ]
  }},
  "team_and_personnel": {{
    "content": "string — team section with [PLACEHOLDER: Insert CV / bio for key roles] markers",
    "word_count": "number",
    "personnel_placeholders": ["string array — list of roles needing CVs/bios"]
  }},
  "quality_and_compliance": {{
    "content": "string — quality management, processes, accreditations. Reference their specific requirements.",
    "word_count": "number"
  }},
  "social_value": {{
    "content": "string — social value commitments aligned to their stated themes and weighting. Be specific with measurable commitments. Use [PLACEHOLDER] for specific numbers.",
    "themes_addressed": ["string array — which social value themes are covered"],
    "word_count": "number"
  }},
  "pricing_notes": {{
    "content": "string — pricing narrative (not the numbers themselves — those are [PLACEHOLDER]). Explain pricing approach, transparency, value for money.",
    "pricing_table_placeholder": "string — instruction e.g. [PLACEHOLDER: Insert completed Pricing Schedule per Appendix B of ITT]"
  }},
  "declarations": {{
    "content": "string — standard declarations paragraph confirming compliance, no conflicts of interest, authority to submit",
    "forms_referenced": ["string array — list any forms from the checklist that must accompany this section"]
  }},
  "all_placeholders": [
    {{
      "location": "string — which section this placeholder appears in",
      "placeholder_text": "string — the exact [PLACEHOLDER: ...] tag",
      "what_bidder_must_provide": "string — clear instruction"
    }}
  ]
}}"""

    STAGE_4_SYSTEM = """You are an experienced bid consultant advising a supplier on what clarification 
questions to submit to the contracting authority before the tender deadline.

Good clarification questions:
- Target genuine ambiguities that could affect the bid strategy or scoring
- Ask about scoring methodology where the ITT is vague
- Confirm scope boundaries to avoid under or over-promising
- Surface contradictions between documents
- Do NOT ask questions whose answers are already clearly stated in the ITT
- Do NOT ask anything the buyer has already answered in published_clarifications; use that answer instead
- Do NOT ask about evaluation weightings, deadlines or lots when the dissection already states them
- Do NOT ask about topics the tender does not involve (e.g. software, encryption or ISO 27001 for a building or care contract)
- Do NOT ask questions that reveal bid strategy or look unprepared
- Write every field for a bidder in plain words: never show a JSON field name (bid_addressee), "null" or "NOT STATED"; name the part of the notice instead
- Use CRITICAL only for a gap that could make the bid non-compliant or unpriceable; most questions are HIGH or MEDIUM
- If the dissection or a note says the deadline has passed, return no questions and say so in strategic_notes

Return ONLY valid JSON. No preamble, no markdown fences."""

    STAGE_4_USER = """Based on the tender dissection below, generate the most strategically valuable 
clarification questions this bidder should submit before the clarification deadline.

TENDER DISSECTION:
================
{stage1_json}
================

Return ONLY this JSON structure:

{{
  "clarification_deadline": "string — from dissection, or 'NOT STATED — confirm urgently'",
  "submission_method": "string — how to submit clarifications per the ITT",
  "total_questions": "number",
  "questions": [
    {{
      "id": "number — sequential",
      "priority": "string — CRITICAL / HIGH / MEDIUM",
      "category": "string — Scoring / Scope / Commercial / Technical / Process / Legal",
      "question": "string — professionally worded, ready to copy-paste to the buyer",
      "reason_for_asking": "string — internal note explaining why this matters strategically",
      "ambiguity_source": "string — which section/clause prompted this question",
      "impact_if_not_clarified": "string — what risk this ambiguity creates for the bid"
    }}
  ],
  "strategic_notes": "string — 2-3 sentences of overall advice on the clarification strategy for this tender"
}}"""

    def call_deepseek_stage(system: str, user: str, api_key: str, max_tokens: int = 4000,
                             _provider: str = None, _key: str = None, _model: str = None) -> dict:
        import json
        import re

        if _provider and _key:
            # Pre-captured credentials (avoids request context issues in streaming generators)
            provider, custom_key, model = _provider, _key, _model
        else:
            provider, custom_key, model = get_ai_credentials()
        final_key = custom_key if (provider != "deepseek" or custom_key) else api_key

        try:
            raw = call_chat_api(system=system, user=user, max_tokens=max_tokens, temperature=0.3, response_format_json=True, provider=provider, api_key=final_key, model=model)
        except Exception as err:
            raise RuntimeError(str(err)) from None

        heal_and_parse_json = parse_llm_json  # shared implementation (tender_app/llm_json.py)

        try:
            return heal_and_parse_json(raw)
        except Exception as parse_err:
            print("ERROR: Failed to parse or heal DeepSeek response JSON.")
            print("RAW RESPONSE SNIPPET:")
            print(raw[:1000] + "\n..." if len(raw) > 1000 else raw)
            raise parse_err

    def summarise_single_doc(name: str, content: str, api_key: str,
                             _provider: str = None, _key: str = None, _model: str = None) -> str:
        system = "You are a professional bid analyst helper. Summarise the provided tender document."
        user = f"""Please read the tender document '{name}' and write a highly detailed summary. 
        Retain all key requirements, evaluation criteria, deadlines, portals, forms to sign, insurances, financial thresholds, certificates required (like ISO, accreditations), and specific questions asked by the buyer.
        Do not lose specific details, names, numbers, clauses, or sections. Do not assume or invent.
        
        DOCUMENT CONTENT:
        {content[:150000]}
        """
        # Same provider / BYO-key handling as call_deepseek_stage (this runs inside a streaming
        # generator, so the route passes in credentials it captured while it still had a request).
        if _provider and _key:
            provider, custom_key, model = _provider, _key, _model
        else:
            provider, custom_key, model = get_ai_credentials()
        final_key = custom_key if (provider != "deepseek" or custom_key) else api_key
        return call_chat_api(system=system, user=user, max_tokens=2000, temperature=0.2,
                             provider=provider, api_key=final_key, model=model).strip()

    def smart_chunk(text: str, max_chars: int = 180000) -> str:
        if len(text) <= max_chars:
            return text
        truncated = text[:max_chars]
        return (
            truncated
            + "\n\n[SYSTEM NOTE: Document text was truncated at the context limit. "
            "The above represents the first portion of the tender documents. "
            "If critical requirements appear near the end of documents, consider "
            "splitting into multiple analysis passes.]"
        )

    def run_bid_pipeline(
        tender_text: str,
        company_name: str,
        company_context: str,
        api_key: str,
        answer_bank_context: str = "",
        _provider: str = None,
        _key: str = None,
        _model: str = None,
    ) -> dict:
        import json
        stage1_result = call_deepseek_stage(
            system=STAGE_1_SYSTEM,
            user=STAGE_1_USER.format(tender_text=smart_chunk(tender_text)),
            api_key=api_key,
            max_tokens=4000,
            _provider=_provider, _key=_key, _model=_model
        )
        stage1_json_str = json.dumps(stage1_result, indent=2)

        stage2_result = call_deepseek_stage(
            system=STAGE_2_SYSTEM,
            user=STAGE_2_USER.format(stage1_json=stage1_json_str, company_name=company_name),
            api_key=api_key,
            max_tokens=3000,
            _provider=_provider, _key=_key, _model=_model
        )

        stage3_result = call_deepseek_stage(
            system=STAGE_3_SYSTEM,
            user=STAGE_3_USER.format(
                company_name=company_name,
                company_structured_data="No structured company data provided.",
                company_context=smart_chunk(company_context, max_chars=20000) if company_context else "No additional company context provided.",
                answer_bank_context=answer_bank_context if answer_bank_context else "No pre-approved answers provided.",
                stage1_json=stage1_json_str
            ),
            api_key=api_key,
            max_tokens=4000,
            _provider=_provider, _key=_key, _model=_model
        )

        stage4_result = call_deepseek_stage(
            system=STAGE_4_SYSTEM,
            user=STAGE_4_USER.format(stage1_json=stage1_json_str),
            api_key=api_key,
            max_tokens=2000,
            _provider=_provider, _key=_key, _model=_model
        )

        return {
            "dissection":       stage1_result,
            "checklist":        stage2_result,
            "bid_response":     stage3_result,
            "clarifications":   stage4_result,
        }

    _BID_PLAN_CACHE: dict = {}

    def _brand_for(body):
        """(brand kit or None, anonymise) for an export. The kit is read from the saved profile, never from the request;
        branding_enabled=false switches it off for this bid. A failure leaves the file unbranded rather than failing it."""
        if body.get("branding_enabled") is False:
            return None, bool(body.get("anonymise_answers"))
        try:
            from tender_app.brand_kit import load_kit, kit_exists
            conn = get_db_connection()
            try:
                pid = int(body["profile_id"]) if str(body.get("profile_id") or "").isdigit() else 0
                kit = load_kit(conn, session.get("username", ""), pid)
            finally:
                conn.close()
            return (kit if kit_exists(kit) else None), bool(body.get("anonymise_answers"))
        except Exception as ex:  # noqa: BLE001
            print("[brand kit] not applied:", ex)
            return None, bool(body.get("anonymise_answers"))

    def _load_signoffs(username, bid_key):
        """{item_key: {by, at}} for one bid. A database problem means nothing is ticked, never a wrong tick."""
        if not username or not bid_key:
            return {}
        try:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT item_key, ticked_by, ticked_at FROM bid_signoffs WHERE username = %s AND bid_key = %s",
                            (username, bid_key[:300]))
                rows = cur.fetchall()
                cur.close()
            finally:
                conn.close()
            return {r[0]: {"by": r[1], "at": str(r[2])[:16]} for r in rows}
        except Exception as e:  # noqa: BLE001
            print("[readiness] sign-offs not loaded:", e)
            return {}

    @app.post("/api/bid-readiness")
    @rate_limit(120, 3600)
    def api_bid_readiness():
        """Release 8 (F1): the readiness score and to-do list for a draft. Free; no model call."""
        from tender_app.bid_writer import qa_gate
        from tender_app.bid_release4 import rulings_list
        from tender_app.readiness import readiness
        body = request.get_json(silent=True) or {}
        bid = body.get("bid_response") if isinstance(body.get("bid_response"), dict) else {}
        s1 = body.get("dissection") if isinstance(body.get("dissection"), dict) else {}
        qa = qa_gate(bid, closed=bool(body.get("tender_closed")), rulings=rulings_list(s1))
        out = readiness(bid, s1, qa, closed=bool(body.get("tender_closed")), gate=bool(body.get("gate")),
                        signoffs=_load_signoffs(session.get("username") or "", str(body.get("bid_key") or "")))
        return jsonify({"ok": True, "readiness": out})

    @app.post("/api/bid-apply-prices")
    @rate_limit(60, 3600)
    def api_bid_apply_prices():
        """Release 12: put the bidder's own prices into the draft's commercial table. Free: no model call, no credits.
        Body: {price_schedules, pricing_notes, prices: {"schedule:row": number}, price_text: "item: price" lines}."""
        from tender_app.bid_prices import unit_prices, priced_count
        from tender_app.bid_release7 import add_commercial_pack
        if not session.get("username"):
            return jsonify({"ok": False, "error": "Please sign in."}), 401
        body = request.get_json(silent=True) or {}
        schedules = [s for s in (body.get("price_schedules") or []) if isinstance(s, dict)][:6]
        if not schedules:
            return jsonify({"ok": False, "error": "This draft has no price schedule from the buyer to fill."}), 400
        units = unit_prices(schedules, body.get("prices") if isinstance(body.get("prices"), dict) else {},
                            str(body.get("price_text") or "")[:20000])
        priced, total = priced_count(units)
        if not priced:
            return jsonify({"ok": False, "error": "No price matched a line item. Type a price in a box, or paste lines like \"Item name: 125.00\"."}), 400
        bid = {"pricing_notes": {"content": str(body.get("pricing_notes") or "")}}
        add_commercial_pack(bid, schedules, str(body.get("buyer_text") or "")[:200000], units)
        return jsonify({"ok": True, "pricing_notes": bid["pricing_notes"]["content"], "priced": priced, "rows": total,
                        "units": units})

    @app.post("/api/bid-regenerate-section")
    @rate_limit(20, 3600)
    def api_bid_regenerate_section():
        """Release 10: write one answer or one section again (a failed or cut-off one) without a full run. One model call,
        no credits, 20 an hour per user. Takes the draft's dissection so it answers the same question the draft did."""
        from tender_app.bid_writer import extract_questions, question_prompt, write_question, GROUNDING_RULES, ends_cleanly
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        s1 = body.get("dissection") if isinstance(body.get("dissection"), dict) else {}
        qnum = str(body.get("question_number") or "").strip()
        section = str(body.get("section") or "").strip()
        t = body.get("tender") if isinstance(body.get("tender"), dict) else {}
        company, bidder_text = _load_bidder_context(username, body.get("profile_id") or None)
        if not bidder_text:
            return jsonify({"ok": False, "error": "Select a company profile first."}), 400
        provider, key_, model = get_ai_credentials()
        api_key = key_ if (provider != "deepseek" or key_) else DEEPSEEK_API_KEY

        def _call(system, user, max_tokens):
            return call_chat_api(system=system, user=user, max_tokens=max_tokens, temperature=0.3,
                                 response_format_json=True, provider=provider, api_key=api_key, model=model)

        clar = "\n".join(f"- Q: {c.get('question', '')} A: {c.get('answer', '')}" for c in (s1.get("published_clarifications") or [])
                         if isinstance(c, dict))[:6000]
        title = str(t.get("title") or s1.get("tender_title") or "")
        authority = str(s1.get("contracting_authority") or t.get("contracting_authority") or "")
        if qnum:
            questions = extract_questions(s1)
            q = next((x for x in questions if str(x["number"]).lower() == qnum.lower()), None)
            if not q:
                return jsonify({"ok": False, "error": "That question is not in the buyer's list."}), 404
            prompt = question_prompt(q, title=title, authority=authority, company=company or "the company",
                                     tender_dissection=json.dumps(s1, default=str)[:24000], clarifications_block=clar,
                                     company_data=bidder_text[:8000], company_context="", answer_bank="", winning_bids="",
                                     other_questions=questions)
            ans = write_question(_call, q, prompt)
            return jsonify({"ok": ans.get("status") == "ok", "status": ans.get("status"), "answer": ans})
        names = {"cover_letter": "covering letter", "social_value": "social value section",
                 "quality_and_compliance": "quality and compliance section", "executive_summary": "executive summary",
                 "understanding_of_requirements": "understanding of the requirements", "technical_methodology": "technical methodology",
                 "relevant_experience": "relevant experience", "team_and_personnel": "team and personnel", "pricing_notes": "pricing notes"}
        if section not in names:
            return jsonify({"ok": False, "error": "Unknown section."}), 400
        prompt = (f"Write the {names[section]} of a UK public-sector tender response for {company or 'the company'}.\n\n"
                  f"TENDER: {title}\nBUYER: {authority}\n\nTENDER DISSECTION:\n{json.dumps(s1, default=str)[:20000]}\n\n"
                  f"PUBLISHED CLARIFICATIONS:\n{clar or 'None'}\n\nCOMPANY DATA:\n{bidder_text[:8000]}\n\n{GROUNDING_RULES}\n\n"
                  "About 350 words. Finish every sentence. Use [NEEDS INPUT: ...] for anything the data does not give.\n"
                  'Return ONLY valid JSON: {"content": "the section text"}')
        text = ""
        for _ in range(2):
            try:
                raw = _call("You are a senior UK public-sector proposal writer. Return ONLY valid JSON.", prompt, 2500)
                val = _parse_json_robust(str(raw)) if not isinstance(raw, dict) else raw
                text = str((val or {}).get("content") or "").strip() if isinstance(val, dict) else ""
            except Exception as e:  # noqa: BLE001
                print("regenerate section error:", e)
                text = ""
            if text and ends_cleanly(text):
                break
        if not text or not ends_cleanly(text):
            return jsonify({"ok": False, "error": "It still could not be written. Try again in a minute."}), 502
        from tender_app.bid_release5 import move_admissions_to_note
        _one = {section: {"content": text}}
        move_admissions_to_note(_one)
        return jsonify({"ok": True, "section": section, "content": _one[section]["content"]})

    @app.post("/api/bid-signoff")
    @rate_limit(300, 3600)
    def api_bid_signoff():
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        bid_key, item_key = str(body.get("bid_key") or "")[:300], str(body.get("item_key") or "")[:80]
        if not username or not bid_key or not item_key:
            return jsonify({"error": "A bid and an item are required."}), 400
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            if body.get("ticked"):
                cur.execute("INSERT INTO bid_signoffs (username, bid_key, item_key, ticked_by) VALUES (%s,%s,%s,%s) "
                            "ON CONFLICT (username, bid_key, item_key) DO UPDATE SET ticked_by = EXCLUDED.ticked_by, "
                            "ticked_at = CURRENT_TIMESTAMP", (username, bid_key, item_key, username))
            else:
                cur.execute("DELETE FROM bid_signoffs WHERE username = %s AND bid_key = %s AND item_key = %s",
                            (username, bid_key, item_key))
            conn.commit()
            cur.close()
        finally:
            conn.close()
        return jsonify({"ok": True})

    @app.get("/api/bid-ui-state")
    @rate_limit(300, 3600)
    def api_bid_ui_state_get():
        """Release 13: what the user typed on this bid's page (prices, values for "Things to confirm"). Free."""
        from tender_app.bid_ui_state import load_state
        username = session.get("username") or ""
        bid_key = str(request.args.get("bid_key") or "")[:300]
        if not username or not bid_key:
            return jsonify({"ok": False, "error": "Sign in and name the bid."}), 400
        conn = get_db_connection()
        try:
            return jsonify({"ok": True, "state": load_state(conn, username, bid_key)})
        finally:
            conn.close()

    @app.post("/api/bid-ui-state")
    @rate_limit(600, 3600)
    def api_bid_ui_state_save():
        from tender_app.bid_ui_state import save_state
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        bid_key = str(body.get("bid_key") or "")[:300]
        if not username or not bid_key or not isinstance(body.get("state"), dict):
            return jsonify({"ok": False, "error": "Sign in, name the bid and send its state."}), 400
        conn = get_db_connection()
        try:
            return jsonify({"ok": True, "state": save_state(conn, username, bid_key, body["state"])})
        finally:
            conn.close()

    @app.post("/api/bid-style-preview")
    @rate_limit(60, 3600)
    def api_bid_style_preview():
        """Release 8 (F2): what TenderFlow learns from the past bids chosen for this bid, and the answer plan.
        Free: reads the user's own library, no model call, no credits."""
        from tender_app.bid_style import choose_past_bids, topic_match, sector_of, past_bid_advice
        from tender_app.bid_style_learn import learn_style, style_brief, answer_plan
        from tender_app.bid_writer import extract_questions
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        t = body.get("tender") if isinstance(body.get("tender"), dict) else {}
        pid = str(body.get("profile_id") or "")
        mode = str(body.get("past_bids_mode") or "").strip().lower()
        ids = [int(i) for i in (body.get("winning_bid_ids") or [])[:5] if str(i).isdigit()]
        if mode not in ("auto", "library", "off"):
            mode = "library" if ids else "auto"
        library: list[dict] = []
        if mode != "off":
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                if mode == "auto":  # M5: the company's own bids only, as the draft itself uses
                    cur.execute("SELECT id, title, buyer, contract_year, extracted_text, outcome FROM winning_bids "
                                "WHERE username = %s AND profile_id = %s ORDER BY id DESC LIMIT 60",
                                (username, int(pid) if pid.isdigit() else -1))
                else:
                    cur.execute("SELECT id, title, buyer, contract_year, extracted_text, outcome FROM winning_bids "
                                "WHERE username = %s AND (profile_id IS NULL OR profile_id = %s) ORDER BY id DESC LIMIT 60",
                                (username, int(pid) if pid.isdigit() else -1))
                library = [{"id": r[0], "title": r[1], "buyer": r[2] or "", "year": r[3] or "", "text": r[4] or "",
                            "outcome": r[5] or "unknown"} for r in cur.fetchall()]
                cur.close()
            finally:
                conn.close()
        bids = choose_past_bids(mode, library, ids, str(t.get("title") or ""), "")
        profile = learn_style(bids)
        questions = extract_questions({"itt_questions": [q for q in (body.get("questions") or []) if isinstance(q, dict)][:60]})
        plan_source = "questions"
        if not questions:
            # Release 12: Oldham's notice has no questions, so the plan stayed on "Build the Bid plan first" after the
            # Bid plan was built. Show the plan for the sections TenderFlow will write instead, and say so.
            from tender_app.bid_style_learn import section_plan_questions
            questions = section_plan_questions(str(t.get("title") or ""), str(t.get("description") or ""))
            plan_source = "sections"
        return jsonify({
            "ok": True, "mode": mode, "plan_source": plan_source,
            "bids": [{"id": b["id"], "title": b["title"], "buyer": b["buyer"], "year": b["year"], "outcome": b["outcome"],
                      "match": topic_match(b, str(t.get("title") or "")), "sector": sector_of(b)} for b in bids],
            "profile": profile, "style_brief": style_brief(profile),
            "advice": past_bid_advice(bids, {b["id"]: topic_match(b, str(t.get("title") or "")) for b in bids}),
            "plan": answer_plan(questions, profile, bids, ""),
        })

    @app.post("/api/bid-plan")
    @rate_limit(15, 3600)
    def api_bid_plan():
        """Internal bid plan: how to bid, which files to prepare and what each must meet. One read of the tender
        documents (the same stage 1 analysis the draft uses), no credits, cached 6 hours, 15 an hour per user."""
        import base64
        from tender_app.bid_plan import build_bid_plan
        from tender_app.bid_release5 import fill_buyer_basics
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        t = body.get("tender") if isinstance(body.get("tender"), dict) else {}
        uploads = [f for f in (body.get("files") or []) if isinstance(f, dict)][:12]
        pasted = str(body.get("text") or "").strip()[:60000]
        key = (username, str(t.get("source") or ""), str(t.get("resource_id") or t.get("title") or "")[:200],
               hashlib.sha1((pasted + "|".join(f"{f.get('filename')}:{len(str(f.get('content') or ''))}" for f in uploads))
                            .encode("utf-8", "ignore")).hexdigest())
        hit = _BID_PLAN_CACHE.get(key)
        if hit and time.time() - hit[0] < 6 * 3600 and not body.get("refresh"):
            return jsonify({"ok": True, "plan": hit[1], "cached": True})

        parts: list[str] = []
        # The buyer documents the user uploaded are the most authoritative, so they go first.
        for f in uploads:
            fname = str(f.get("filename") or "uploaded_file")
            try:
                text = _extract_bytes(base64.b64decode(f.get("content") or ""), fname, max_chars=120000)
            except Exception:
                text = ""
            if text.strip():
                parts.append(f"=== Document: {fname} (uploaded by the user) ===\n{text}")
        if pasted:
            parts.append(f"=== Document: pasted tender text ===\n{pasted}")
        # plain labels: the field name "estimated_value_eur" was quoted back to the reader as a currency problem
        parts.append("=== Document: Tender Details Overview ===\n" + "\n".join(
            f"{label}: {_value_with_currency(t) if k == 'estimated_value_eur' else t.get(k)}"
            for k, label in (("title", "Title"), ("description", "Description"), ("contracting_authority", "Buyer"),
                             ("submission_deadline", "Submission deadline"), ("estimated_value_eur", "Estimated value"),
                             ("procedure", "Procedure")) if t.get(k)))
        source, resource_id = str(t.get("source") or ""), str(t.get("resource_id") or "")
        cfg = SOURCES.get(source) if source else None
        if cfg and resource_id:
            try:
                docs_meta = (list_cft_documents(cfg["base_url"], resource_id) if cfg.get("type") == "etenders"
                             else list_non_etenders_documents(source, resource_id, str(t.get("detail_url") or "")))
                for doc in docs_meta[:15]:
                    if cfg.get("type") == "etenders":
                        text = fetch_and_extract_text(cfg["base_url"], resource_id, doc["doc_id"], doc["filename"], max_chars=60000)
                    else:
                        import requests
                        r = requests.get(doc["doc_id"], headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
                        text = _extract_bytes(r.content, doc["filename"], max_chars=60000) if r.status_code == 200 else ""
                    if text.strip():
                        parts.append(f"=== Document: {doc['title'] or doc['filename']} ===\n{text}")
            except Exception as e:
                print("bid-plan: portal documents could not be read:", e)
        tender_text = "\n\n".join(parts)
        if len(tender_text) < 400:
            return jsonify({"ok": False, "error": "There is not enough tender text to plan from. Upload the tender documents or paste the text."}), 400

        provider, key_, model = get_ai_credentials()
        try:
            stage1 = call_deepseek_stage(system=STAGE_1_SYSTEM, user=STAGE_1_USER.format(tender_text=smart_chunk(tender_text)),
                                         api_key=DEEPSEEK_API_KEY, max_tokens=6000,
                                         _provider=provider, _key=key_, _model=model)
        except Exception as e:
            print("bid-plan: analysis failed:", e)
            return jsonify({"ok": False, "error": "The plan could not be built just now. You can still generate the bid."}), 502
        if not isinstance(stage1, dict):
            stage1 = {}
        fill_buyer_basics(stage1, tender_text[:200000])
        plan = build_bid_plan(stage1)
        from tender_app.notice_kind import is_pre_market, notice_steps
        if is_pre_market(t.get("description"), json.dumps(stage1, default=str)[:3000], tender_text[:6000],
                         fields=(t.get("title"), t.get("procedure"))):
            plan["notice_kind"] = "pre_market"
            plan["files"] = []
            plan["steps"] = notice_steps(tender_text[:8000], plan.get("dates") or [])
            # "No tender reference / value / criteria stated" is normal for a notice: keep only what changes what you do.
            plan["warnings"] = [w for w in (plan.get("warnings") or []) if re.search(r"regist|briefing", str(w), re.I)]
            plan["empty"] = False
        plan["documents_read"] = [p.split("===")[1].replace("Document:", "").strip() for p in parts if p.startswith("=== Document:")][:20]
        _BID_PLAN_CACHE[key] = (time.time(), plan)
        if len(_BID_PLAN_CACHE) > 200:
            for k in sorted(_BID_PLAN_CACHE, key=lambda k: _BID_PLAN_CACHE[k][0])[:50]:
                _BID_PLAN_CACHE.pop(k, None)
        return jsonify({"ok": True, "plan": plan, "cached": False})

    def _other_companies(username, profile_id, company_name="", prefer_name=False):
        """The account's other companies (names, people, emails, phones), by profile id or else by company name."""
        from tender_app.company_guard import others
        try:
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT id, name, meta_json, profile_text FROM company_profiles WHERE username = %s", (username,))
                rows = cur.fetchall()
                # each company's key people are its own: named in another company's bid they are flagged
                from tender_app.key_people import guard_text as _kp_guard
                _ppl = _key_people_by_profile(get_db_connection, username)
                rows = [(r[0], r[1], r[2], ((r[3] or "") + "\n" + _kp_guard(_ppl.get(r[0]))).strip()) for r in rows]
                cur.close()
            finally:
                conn.close()
        except Exception as e:
            print("Could not read company profiles for the company check:", e)
            return {}
        chosen = profile_id
        want = str(company_name or "").strip().lower()
        if prefer_name and want and str(chosen or "").isdigit():
            # 14 Dec: a reopened draft for Clare House was downloaded with the default company's id, so its own name was
            # treated as "another company" and replaced by a [NEEDS INPUT] tag. The company the text is written as wins.
            named = next((r[0] for r in rows if str(r[1] or "").strip().lower() == want), None)
            if named is not None and str(named) != str(chosen):
                chosen = named
        if not str(chosen or "").isdigit():
            want = str(company_name or "").strip().lower()
            chosen = next((r[0] for r in rows if want and str(r[1] or "").strip().lower() == want), None)
            if chosen is None:
                return {}  # not knowing which company it is for, nothing is "another company"
        return others(rows, chosen)

    def _guard_company_parts(parts, foreign, bid_company, out):
        from tender_app.company_guard import scrub, warning
        found_all, fixed = [], []
        for part in parts:
            new, found = scrub(part, foreign, bid_company)
            fixed.append(new)
            found_all.extend(f for f in found if f not in found_all)
        out["found"] = found_all
        out["warning"] = warning(found_all, bid_company, (foreign or {}).get("own_contact"))
        return tuple(fixed)

    def _clean_export_body(body):
        """A Word/PDF download is built from the draft the page sends: it gets the same company check as a new draft
        (9 Dec: a Colchester Word file for AIVHUB still carried older placeholders naming other companies)."""
        from tender_app.company_guard import scrub
        if not isinstance(body, dict):
            return body
        company = str(body.get("company_name") or body.get("bid_company") or body.get("company") or "").strip()
        foreign = {}
        try:
            foreign = _other_companies(session.get("username") or "", body.get("profile_id"), company, prefer_name=True) or {}
        except Exception as e:
            print("Company check on download failed:", e)
        keep = {k: body[k] for k in ("title", "authority", "company_name", "bid_company", "company", "profile_id") if k in body}
        cleaned, found = scrub({k: v for k, v in body.items() if k not in keep}, foreign, company)
        if found:
            print(f"[company] download for profile={body.get('profile_id')} company={company!r}: replaced {len(found)} "
                  f"item(s) of other companies")
        cleaned.update(keep)
        return cleaned

    def guard_saved_proposal(p, foreign, bid_company):
        """A stored draft checked the same way before it is shown or downloaded again."""
        if not isinstance(p, dict):
            return p
        if not foreign:
            from tender_app.company_guard import scrub as _tidy
            return _tidy(p, {}, bid_company)[0]
        mix = {}
        p["checklist"], p["bid_response"], p["clarifications"] = _guard_company_parts(
            (p.get("checklist"), p.get("bid_response"), p.get("clarifications")), foreign, bid_company, mix)
        if mix.get("warning"):
            qa = p.get("qa_report") if isinstance(p.get("qa_report"), dict) else {"issues": []}
            qa.setdefault("issues", [])
            qa["issues"] = [i for i in qa["issues"] if not (isinstance(i, dict) and i.get("check") == "company")]
            qa["issues"].insert(0, {"check": "company", "severity": "P1", "section": "Whole bid", "detail": mix["warning"]})
            p["qa_report"] = qa
            p["company_mixups"] = mix["found"]
        return p

    @app.post("/api/proposal")
    @draft_gate
    @rate_limit(30, 3600)
    @require_credits(CREDIT_COST_PROPOSAL, "proposal", get_db_connection)
    def api_proposal():
        """Analyze tender details/documents to build a required document checklist and covering letter using DeepSeek."""
        import base64

        body = request.get_json(silent=True) or {}
        tender = body.get("tender") or {}
        company = (body.get("company") or "").strip()
        uploaded_files = body.get("files") or []
        company_files = body.get("company_files") or []
        if tender.get("source") == "custom" and str(tender.get("resource_id") or "").startswith("custom-"):
            # 2.1: a custom tender's kept details, with the deadline the documents gave once a run has read it
            try:
                from tender_app import custom_tender as _ct
                tender = _ct.fill_row(tender, _ct.load(get_db_connection, session.get("username", "admin"),
                                                       str(tender.get("resource_id")))["row"])
            except Exception as _e:
                print("Proposal: custom tender details not read:", _e)

        title      = tender.get("title", "Unknown tender")
        description= tender.get("description", "")
        value      = _value_with_currency(tender)
        procedure  = tender.get("procedure", "")
        proc_type  = tender.get("procurement_type", "")
        deadline   = tender.get("submission_deadline", "")
        # A later deadline published on the buyer's own portal (e.g. an extension on ProContract) beats the notice's
        # date everywhere in the draft; the old date is kept only to tell the writer it is superseded (release 5).
        superseded_deadline = ""
        _nd = tender.get("newer_deadline_elsewhere")
        if isinstance(_nd, dict) and _nd.get("date"):
            _d_old, _d_new = _parse_deadline_date(str(deadline or "")), _parse_deadline_date(str(_nd.get("date")))
            if _d_new and (not _d_old or _d_new > _d_old):
                superseded_deadline = str(deadline or "").strip()
                deadline = str(_nd.get("date")).strip()
        duration   = tender.get("contract_duration_in_months_or_years_including_any_options_and_renewals", "")
        authority  = tender.get("contracting_authority", "")
        cpv        = tender.get("cpv_codes", "")
        source     = tender.get("source", "")
        resource_id= tender.get("resource_id", "")
        detail_url = tender.get("detail_url", "")

        username = session.get("username", "admin")
        profile_id = body.get("profile_id")
        from tender_app import bid_company as _bc
        _bc.log("bid-draft", session.get("username", "admin"), profile_id, str(body.get("company") or ""))

        # Fetch meta_json for the selected profile to inject into Stage 3. Identity fields are validated
        # first: an invalid email or a "[Surname]" name becomes a visible [NEEDS INPUT] tag instead of
        # being copied into the bid as if it were real (fix plan D5).
        from tender_app.bid_writer import sanitize_identity, company_label, bid_contact, without_contacts
        company_structured_data = "No structured company data available."
        profile_meta: dict = {}
        identity_issues: list[str] = []
        if profile_id:
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT meta_json FROM company_profiles WHERE id = %s AND username = %s",
                    (int(profile_id), username)
                )
                row = cursor.fetchone()
                if row and row[0]:
                    meta_json_str = row[0]
                    try:
                        parsed_meta = json.loads(meta_json_str)
                        if isinstance(parsed_meta, dict) and parsed_meta:
                            profile_meta, identity_issues = sanitize_identity(parsed_meta)
                            # One signatory with one email and phone (fix plan R4), not every contact set.
                            _contact, _contact_block = bid_contact(profile_meta)
                            formatted_parts = []
                            for k, v in without_contacts(profile_meta).items():
                                if v:
                                    formatted_parts.append(f"{k.replace('_', ' ').title()}: {v}")
                            formatted_parts.append(_contact_block)
                            company_structured_data = "\n".join(formatted_parts)
                    except Exception:
                        company_structured_data = "No structured company data available."
                cursor.close()
                conn.close()
            except Exception as e:
                print("Failed to load company profile meta_json for proposal:", e)
        bid_company = company_label(company, profile_meta)
        # 10 Dec: the company's key people (roles, qualifications with expiry, CVs) for the team section and named roles
        from tender_app import key_people as _kp
        _key_people = _key_people_for(get_db_connection, username, profile_id) if profile_id else []
        if _key_people:
            company_structured_data = (company_structured_data if company_structured_data != "No structured company data available."
                                       else "") + "\n\n" + _kp.block(_key_people)
        # 8 Dec: a Windows Etc draft named a Solitaire Group person. What identifies the account's other companies, so
        # shared Answer Bank entries / past bids naming them are left out and the finished draft is checked.
        _foreign = _other_companies(username, profile_id, company)
        # 10 Dec: the profile's own bid contact has another company's email (Caroline@Solitairegrp.com on Windows Etc):
        # the writer is not given that person at all; the draft asks for the right one instead.
        for _clash in (_foreign or {}).get("own_contact") or []:
            if _clash.get("name"):
                company_structured_data = company_structured_data.replace(f"of {_clash['name']}]", "of the signatory]")
                company_structured_data = company_structured_data.replace(_clash["name"], "[NEEDS INPUT: signatory full name]")
            company_structured_data = re.sub(re.escape(_clash.get("email") or "@@"), "[NEEDS INPUT: email address of the signatory]",
                                             company_structured_data, flags=re.I)

        # Load user documents by ID and append to company_files
        user_document_ids = body.get("user_document_ids") or []
        if user_document_ids:
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                for doc_id in user_document_ids:
                    if profile_id:
                        cursor.execute(
                            "SELECT filename, file_path FROM company_profile_documents WHERE id = %s AND profile_id = %s AND username = %s",
                            (doc_id, int(profile_id), username)
                        )
                    else:
                        cursor.execute(
                            "SELECT filename, file_path FROM user_documents WHERE id = %s AND username = %s",
                            (doc_id, username)
                        )
                    row = cursor.fetchone()
                    if row:
                        fname, file_path = row
                        if file_path and os.path.exists(file_path):
                            with open(file_path, "rb") as f_in:
                                file_data = f_in.read()
                                if not any(cf.get("filename") == fname for cf in company_files):
                                    company_files.append({
                                        "filename": fname,
                                        "content": base64.b64encode(file_data).decode("utf-8")
                                    })
                cursor.close()
                conn.close()
            except Exception as e:
                print("Failed to load user documents for proposal:", e)

        # Previous winning bids selected in the Bid Assistant (style/structure reference only)
        winning_bids = []
        raw_wb_ids = body.get("winning_bid_ids") or []
        wb_ids = []
        for _wid in raw_wb_ids[:5]:
            try:
                wb_ids.append(int(_wid))
            except (TypeError, ValueError):
                pass
        # Release 8: the bid's own past-bid choice. "auto" picks the closest bids (won count most); "library" keeps the
        # ticked ones (the old behaviour, and the default when ids are sent); "off" uses none.
        from tender_app.bid_style import choose_past_bids, normalise_mode
        _pb_mode = str(body.get("past_bids_mode") or "").strip().lower()
        if _pb_mode not in ("auto", "library", "off"):
            _pb_mode = "library" if wb_ids else "off"
        if wb_ids or _pb_mode == "auto":
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                if _pb_mode == "auto":
                    # M5 (9 Dec): "Let TenderFlow choose" takes this company's own bids only; a shared or untagged bid is
                    # used when the user ticks it.
                    cursor.execute(
                        "SELECT id, title, buyer, contract_year, extracted_text, outcome, profile_id FROM winning_bids "
                        "WHERE username = %s AND profile_id = %s ORDER BY id DESC LIMIT 60",
                        (username, int(profile_id) if str(profile_id or "").isdigit() else -1)
                    )
                else:
                    # ticked bids too: only this company's own and the shared ones, never another company's
                    cursor.execute(
                        "SELECT id, title, buyer, contract_year, extracted_text, outcome, profile_id FROM winning_bids "
                        "WHERE id = ANY(%s) AND username = %s AND (profile_id IS NULL OR %s < 0 OR profile_id = %s) ORDER BY id",
                        (wb_ids, username, int(profile_id) if str(profile_id or "").isdigit() else -1,
                         int(profile_id) if str(profile_id or "").isdigit() else -1)
                    )
                _wb_rows = cursor.fetchall()
                from tender_app.company_guard import mentions as _cg_mentions
                _wb_rows = [r for r in _wb_rows if (len(r) > 6 and r[6] is not None) or not _cg_mentions(f"{r[1]} {r[4]}", _foreign)]
                _lib = [{"id": r[0], "title": r[1], "buyer": r[2] or "", "year": r[3] or "",
                         "text": r[4] or "", "outcome": r[5] or "unknown"} for r in _wb_rows]
                cursor.close()
                conn.close()
                _pb_title = str((body.get("tender") or {}).get("title") or body.get("title") or "")
                winning_bids = choose_past_bids(_pb_mode, _lib, wb_ids, _pb_title, "")
                # Re-test 23 Nov pm (item 3): a past bid that matches this tender by under 40% gives layout and tone only; its
                # figures and sections (a lease bid's "income down 20%") must not reach an unrelated bid (Oldham).
                from tender_app.bid_style import topic_match as _tm, LOW_MATCH_PCT as _low
                for _b in winning_bids:
                    _m = _tm(_b, _pb_title)
                    if _m is not None and _m < _low:
                        _b["style_only"] = True
            except Exception as e:
                print("Failed to load winning bids for proposal:", e)

        def winning_bids_block(max_chars: int) -> str:
            """Reference block for a writer prompt; empty string when no bids were selected."""
            from tender_app.bid_style import past_bids_block
            from tender_app.bid_style_learn import learn_style, style_brief
            _blk = past_bids_block(winning_bids, max_chars)
            _brief = style_brief(learn_style(winning_bids)) if _blk else ""
            return _blk + ("\nSTYLE BRIEF (learned from the past bids): " + _brief if _brief else "")

        lang = (body.get("lang") or request.args.get("lang", "en")).strip().lower()
        prop_type = f"proposal_{lang}" if lang != "en" else "proposal"

        # Capture AI credentials NOW while we are inside the request context.
        # The streaming generator runs outside the request context, so request.headers
        # cannot be accessed inside generate().
        _ai_provider, _ai_key, _ai_model = get_ai_credentials()

        _gen_state = {"done": False}

        def generate():
            try:
                # Check cache first
                files_payload = {
                    "files": uploaded_files,
                    "company_files": company_files
                }
                if winning_bids:
                    # Only added when used, so cache keys for proposals without winning bids are unchanged
                    files_payload["winning_bids"] = [
                        [wb["id"], hashlib.md5(wb["text"].encode("utf-8", "ignore")).hexdigest()[:8]]
                        for wb in winning_bids
                    ]
                files_json = json.dumps(files_payload, sort_keys=True)

                refresh = body.get("refresh", False)
                cached_proposal = None
                if refresh:
                    try:
                        conn = get_db_connection()
                        cursor = conn.cursor()
                        cursor.execute(
                            "DELETE FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND company = %s AND files_json = %s AND type = %s",
                            (username, source, resource_id, company, files_json, prop_type)
                        )
                        conn.commit()
                        cursor.close()
                        conn.close()
                    except Exception as e:
                        print("Failed to clear cached proposal:", e)
                else:
                    try:
                        conn = get_db_connection()
                        cursor = conn.cursor()
                        cursor.execute(
                            "SELECT analysis_json FROM analyses WHERE username = %s AND source = %s AND resource_id = %s AND company = %s AND files_json = %s AND type = %s",
                            (username, source, resource_id, company, files_json, prop_type)
                        )
                        cached_row = cursor.fetchone()
                        cursor.close()
                        conn.close()
                        if cached_row:
                            cached_proposal = guard_saved_proposal(json.loads(cached_row[0]), _foreign, bid_company)
                            from tender_app.bid_declarations import tidy_declarations
                            tidy_declarations(cached_proposal.get("bid_response"), only_runaway=True)
                            cached_proposal["company"] = company
                    except Exception as e:
                        print("Failed to query proposal cache:", e)

                _undelivered = app.extensions.setdefault("bid_undelivered", {})
                _ukey = (username, str(source), str(resource_id), str(company))
                if cached_proposal:
                    _gen_state["done"] = True  # a stored draft is delivered at once; nothing to refund
                    # Release 7: the earlier run finished and saved its draft, but the browser lost the connection
                    # ("network error") before it arrived. Handing over that stored draft on the retry is not a new
                    # generation, so the second charge is returned (releases 5 and 6 took 20 credits).
                    _prev_t = _undelivered.pop(_ukey, None)
                    if _prev_t and time.time() - _prev_t < 1800 and not refresh:
                        try:
                            from tender_app.credits import refund_credits
                            rconn = get_db_connection()
                            try:
                                refund_credits(rconn, username, CREDIT_COST_PROPOSAL, "refund_proposal_undelivered_retry")
                            finally:
                                rconn.close()
                        except Exception as refund_err:
                            print("Retry refund failed:", refund_err)
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Fetching and extracting tender documents..."}) + "\n"
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Analysing tender documents... (Stage 1/5)"}) + "\n"
                    yield json.dumps({"status": "progress", "stage": 2, "message": "Building submission checklist... (Stage 2/5)"}) + "\n"
                    yield json.dumps({"status": "progress", "stage": 3, "message": "Drafting bid response... (Stage 3/5, this takes ~30-60 seconds)"}) + "\n"
                    yield json.dumps({"status": "progress", "stage": 4, "message": "Generating clarification questions... (Stage 4/5)"}) + "\n"
                    
                    if "gantt" not in cached_proposal:
                        yield json.dumps({"status": "progress", "stage": 5, "message": "Extracting Gantt project timeline... (Stage 5/5)"}) + "\n"
                        try:
                            duration_str = str((cached_proposal.get("dissection") or {}).get("contract_duration", "")).lower()
                            if any(w in duration_str for w in ["year", "month", "12", "24", "36"]):
                                unit = "months"
                            else:
                                unit = "weeks"
                            max_units = 12 if unit == "months" else 16
                            methodology_text = (cached_proposal.get("bid_response") or {}).get("technical_methodology", {}).get("content", "")
                            
                            system_gantt = (
                                "You are a project planning expert. Extract a project delivery timeline from the bid methodology text. "
                                f"Use {unit} as the time unit. Return ONLY valid JSON: "
                                '{"unit":"' + unit + '","phases":[{"id":1,"label":"Phase Name","start":1,"duration":2,'
                                '"assignee":"Team Lead","colour":"#3b82f6","is_milestone":false}]}'
                                " No markdown, no extra keys."
                            )
                            user_gantt = (
                                f"Extract 5–10 project delivery phases from this technical methodology section.\n"
                                f"Tender: {title}\n"
                                f"Contract duration context: {duration_str or 'not specified'}\n"
                                f"Time unit: {unit} (max timeline: {max_units} {unit})\n\n"
                                f"METHODOLOGY TEXT:\n{methodology_text[:8000]}\n\n"
                                f"Assign sensible colours from this palette: #3b82f6 #10b981 #f59e0b #8b5cf6 #ef4444 #06b6d4 #f97316 #84cc16\n"
                                f"Return JSON only."
                            )
                            
                            gantt_result = {}
                            if methodology_text:
                                gantt_result = call_deepseek_stage(
                                    system=system_gantt,
                                    user=user_gantt,
                                    api_key=DEEPSEEK_API_KEY,
                                    max_tokens=1200,
                                    _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                                )
                            cached_proposal["gantt"] = gantt_result
                            
                            # Save back to database
                            conn = get_db_connection()
                            cursor = conn.cursor()
                            ph = "%s"
                            cursor.execute(
                                f"UPDATE analyses SET analysis_json={ph} WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph}",
                                (json.dumps(cached_proposal), username, source, resource_id, company, prop_type)
                            )
                            conn.commit()
                            cursor.close()
                            conn.close()
                        except Exception as gantt_err:
                            print("Failed to auto-extract Gantt for cached proposal:", gantt_err)
                            cached_proposal["gantt"] = {"unit": "weeks", "phases": []}
                    else:
                        yield json.dumps({"status": "progress", "stage": 5, "message": "Loading saved Gantt project timeline... (Stage 5/5)"}) + "\n"
                        
                    yield json.dumps({
                        "status": "complete",
                        "ok": True,
                        "proposal": cached_proposal,
                        "docs_used": [f.get("filename") for f in uploaded_files if f.get("filename")] or [title],
                        "docs_found": len(uploaded_files),
                        "cached": True
                    }) + "\n"
                    return

                # Step 1: Fetch documents and prepare metadata
                yield json.dumps({"status": "progress", "stage": 1, "message": "Fetching and extracting tender documents..."}) + "\n"
                
                doc_text = ""
                doc_names: list[str] = []
                documents = []
                
                # Main tender details context
                documents.append({
                    "name": "Tender Details Overview",
                    "content": f"Tender Title: {title}\nDescription: {description}\nProcuring Authority: {authority}\nEstimated Value: {value}\nDeadline: {deadline}\nDuration: {duration}\nCPV Codes: {cpv}\nProcedure: {procedure} / {proc_type}"
                })

                # Auto-fetch documents from portal
                cfg = SOURCES.get(source) if source else None
                if cfg and resource_id:
                    docs_meta = list_cft_documents(cfg["base_url"], resource_id) if cfg.get("type") == "etenders" else list_non_etenders_documents(source, resource_id, detail_url)
                    for doc in docs_meta:
                        doc_url = doc["doc_id"]
                        if cfg.get("type") == "etenders":
                            text = fetch_and_extract_text(
                                cfg["base_url"], resource_id, doc["doc_id"], doc["filename"],
                                max_chars=120000,
                            )
                        else:
                            import requests
                            text = ""
                            try:
                                headers = {
                                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
                                }
                                sub_resp = requests.get(doc_url, headers=headers, timeout=15)
                                if sub_resp.status_code == 200:
                                    text = _extract_bytes(sub_resp.content, doc["filename"], max_chars=120000)
                            except Exception as e:
                                print(f"Failed to auto-download document {doc_url}: {e}")
                        
                        if text.strip():
                            doc_names.append(doc["title"] or doc["filename"])
                            documents.append({
                                "name": doc["title"] or doc["filename"],
                                "content": text
                            })

                # Fallback to notice page scraping if no documents were extracted
                if not doc_names and detail_url:
                    url_text = scrape_tender_url_text(detail_url, max_chars=40000)
                    if url_text.strip():
                        doc_names.append(f"Tender Notice Page ({detail_url})")
                        documents.append({
                            "name": f"Tender Notice Page ({detail_url})",
                            "content": url_text
                        })

                # Deep crawl: response forms, portals, deadlines and every linked page/document
                crawl_block, crawl_label = deep_crawl_context(source, resource_id)
                if crawl_block:
                    doc_names.append(crawl_label)
                    documents.insert(0, {"name": crawl_label, "content": crawl_block})

                # Process uploaded tender files. The buyer documents the user uploaded are the most
                # authoritative text we have (questionnaire, updates, clarification log), so they go FIRST:
                # the combined text is cut at the context limit, and anything at the end used to be the
                # part that silently disappeared (fix plan H9).
                docs_failed: list[str] = []
                upload_pos = 0
                for f in uploaded_files:
                    fname = f.get("filename") or "uploaded_file"
                    b64_content = f.get("content") or ""
                    if b64_content:
                        try:
                            file_data = base64.b64decode(b64_content)
                            text = _extract_bytes(file_data, fname, max_chars=120000)
                            if text.strip():
                                doc_names.append(f"{fname} (uploaded)")
                                documents.insert(upload_pos, {
                                    "name": f"{fname} (uploaded by the user)",
                                    "content": text
                                })
                                upload_pos += 1
                            else:
                                docs_failed.append(fname)
                        except Exception as e:
                            docs_failed.append(fname)
                            print(f"[proposal] could not read upload {fname}: {e}")
                    else:
                        docs_failed.append(fname)
                if docs_failed:
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Could not read: " + ", ".join(docs_failed[:5]) + " (no text found; scanned PDFs need OCR)"}) + "\n"

                # Process uploaded company profile files
                company_documents = []
                for f in company_files:
                    fname = f.get("filename") or "company_doc"
                    b64_content = f.get("content") or ""
                    if b64_content:
                        try:
                            file_data = base64.b64decode(b64_content)
                            text = _extract_bytes(file_data, fname, max_chars=120000)
                            if text.strip():
                                company_documents.append({
                                    "name": fname,
                                    "content": text
                                })
                        except Exception as e:
                            company_documents.append({
                                "name": fname,
                                "content": f"(Failed to parse: {str(e)})"
                            })

                # R1: the bidder's own financial model / P&L, uploaded with the tender documents, is the bidder's data:
                # the writers may take figures from it (it is not buyer text).
                from tender_app.submission_pack import looks_financial as _looks_financial, price_schedules_from_text as _ps_from_text
                # N3: the buyer's price-schedule sheets, taken before any summarisation, for the commercial offer.
                _price_schedules = []
                for _d in documents:
                    _price_schedules.extend(_ps_from_text(str(_d.get("content") or "")))
                _price_schedules = _price_schedules[:6]
                # The buyer's own price workbooks, kept so the pack can return them completed in the buyer's layout.
                _buyer_workbooks, _wb_bytes = [], 0
                for f in uploaded_files:
                    _fn = str(f.get("filename") or "")
                    if _fn.lower().endswith((".xlsx", ".xlsm")) and f.get("content") and _wb_bytes < 1_500_000:
                        try:
                            from etenders_scraper.xlsx_text import sheet_summary as _sheet_summary
                            if any(s["kind"] == "price_schedule" for s in _sheet_summary(base64.b64decode(f["content"]))):
                                _buyer_workbooks.append({"filename": _fn, "content": f["content"]})
                                _wb_bytes += len(f["content"])
                        except Exception as _wb_err:  # noqa: BLE001
                            print("[proposal] could not keep buyer workbook:", _wb_err)
                # The buyer's own Word questionnaire(s), kept so the pack can return the answers inside the buyer's template.
                _buyer_templates, _tp_bytes = [], 0
                for f in uploaded_files:
                    _fn = str(f.get("filename") or "")
                    if _fn.lower().endswith(".docx") and f.get("content") and _tp_bytes < 1_500_000:
                        _buyer_templates.append({"filename": _fn, "content": f["content"]})
                        _tp_bytes += len(f["content"])
                for _d in list(documents):
                    # By content as well as name: turnover / profit / cash-flow terms with figures (the buyer's own
                    # price schedule and Q&A are not the bidder's finances).
                    if "(uploaded by the user)" in str(_d.get("name") or "") and _looks_financial(str(_d.get("name") or ""), str(_d.get("content") or "")) \
                            and "| price_schedule]" not in str(_d.get("content") or "")[:3000]:
                        company_documents.append({"name": _d["name"].replace(" (uploaded by the user)", ""), "content": _d["content"]})

                # Smart chunking - Pre-summarisation pass if combined size > 400,000 chars (~100k tokens)
                total_len = sum(len(doc["content"]) for doc in documents)
                if total_len > 400000:
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Tender documents exceed context limit. Running pre-summarisation pass..."}) + "\n"
                    for idx, doc in enumerate(documents):
                        if len(doc["content"]) > 60000:
                            yield json.dumps({"status": "progress", "stage": 1, "message": f"Pre-summarising: {doc['name']}..."}) + "\n"
                            try:
                                summary = summarise_single_doc(doc["name"], doc["content"], DEEPSEEK_API_KEY, _provider=_ai_provider, _key=_ai_key, _model=_ai_model)
                                documents[idx]["content"] = f"[SUMMARISED VERSION]: {summary}"
                            except Exception as e:
                                documents[idx]["content"] = doc["content"][:60000] + "\n...[TRUNCATED due to error in summarisation]"

                # Compressing company profiles
                total_comp_len = sum(len(doc["content"]) for doc in company_documents)
                if total_comp_len > 120000:
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Pre-summarising company context profiles..."}) + "\n"
                    for idx, doc in enumerate(company_documents):
                        if len(doc["content"]) > 40000:
                            try:
                                summary = summarise_single_doc(doc["name"], doc["content"], DEEPSEEK_API_KEY, _provider=_ai_provider, _key=_ai_key, _model=_ai_model)
                                company_documents[idx]["content"] = f"[SUMMARISED VERSION]: {summary}"
                            except Exception as e:
                                company_documents[idx]["content"] = doc["content"][:40000] + "\n...[TRUNCATED]"

                # Combine doc contents for pipeline
                combined_tender_text = ""
                docs_cut: list[str] = []
                for doc in documents:
                    block = f"\n\n=== Document: {doc['name']} ===\n{doc['content']}"
                    if len(combined_tender_text) + len(block) > 180000:
                        docs_cut.append(doc["name"])
                    combined_tender_text += block
                if docs_cut:
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Context limit reached; only part of these was read: " + ", ".join(docs_cut[:4])}) + "\n"

                company_ctx_text = ""
                for doc in company_documents:
                    company_ctx_text += f"\n\n=== Company Context Document: {doc['name']} ===\n{doc['content']}"

                lang_names = {
                    "fr": "French (Français)",
                    "de": "German (Deutsch)",
                    "nl": "Dutch (Nederlands)"
                }
                lang_instruction = ""
                if lang in lang_names:
                    lang_instruction = f"\n\nCRITICAL LANGUAGE REQUIREMENT: All content values in the JSON response MUST be written in {lang_names[lang]} instead of English. The JSON keys themselves MUST remain in English as defined in the schema."

                # 4 Chained DeepSeek calls with sequential status streaming updates
                
                # Stage 1: Tender Dissection
                yield json.dumps({"status": "progress", "stage": 1, "message": "Analysing tender documents... (Stage 1/4)"}) + "\n"
                stage1_result = call_deepseek_stage(
                    system=STAGE_1_SYSTEM,
                    user=STAGE_1_USER.format(tender_text=smart_chunk(combined_tender_text)) + lang_instruction,
                    api_key=DEEPSEEK_API_KEY,
                    max_tokens=6000,
                    _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                )
                if not isinstance(stage1_result, dict):
                    stage1_result = {}
                stage1_json_str = json.dumps(stage1_result, indent=2)

                # Has the tender closed? The deadline read from the documents (which may carry an
                # extension) wins over the notice's own date (fix plan G6/H4).
                from tender_app.bid_writer import (extract_questions, questionnaire_mode, question_prompt,
                                                   write_question, filter_answer_bank, clarifications_block,
                                                   qa_gate, GROUNDING_RULES)
                _sd = stage1_result.get("submission_deadline") if isinstance(stage1_result.get("submission_deadline"), dict) else {}
                effective_deadline = _parse_deadline_date(str(_sd.get("date") or "")) or _parse_deadline_date(str(deadline or ""))
                from tender_app.bid_release5 import fill_buyer_basics as _fill_basics
                _fill_basics(stage1_result, combined_tender_text[:200000])
                _portal_dl = _parse_deadline_date(str(deadline or "")) if superseded_deadline else None
                if _portal_dl and (not effective_deadline or _portal_dl > effective_deadline):
                    effective_deadline = _portal_dl
                    if not isinstance(stage1_result.get("submission_deadline"), dict):
                        stage1_result["submission_deadline"] = {}
                    stage1_result["submission_deadline"]["date"] = effective_deadline.strftime("%d/%m/%Y")
                    stage1_json_str = json.dumps(stage1_result, indent=2)
                tender_closed = bool(effective_deadline and effective_deadline < datetime.now().date())
                closed_note = (f"NOTE: the submission deadline ({effective_deadline.strftime('%d/%m/%Y')}) has passed. "
                               "Do not propose submitting clarification questions.\n") if tender_closed else ""
                if tender_closed:
                    yield json.dumps({"status": "progress", "stage": 1, "message": f"Warning: this tender's deadline ({effective_deadline.strftime('%d/%m/%Y')}) has passed."}) + "\n"
                # Batch C4: the buyer's answers to our own clarification questions count as published clarifications
                _ours = _our_clarification_answers(username, source, resource_id)
                if _ours:
                    _pub = [c for c in (stage1_result.get("published_clarifications") or []) if isinstance(c, dict)]
                    _have = {str(c.get("question") or "").strip() for c in _pub}
                    stage1_result["published_clarifications"] = _pub + [c for c in _ours if c["question"] not in _have]
                    stage1_json_str = json.dumps(stage1_result, indent=2)
                    yield json.dumps({"status": "progress", "stage": 1, "message": f"Using the buyer's answers to {len(_ours)} of your clarification question{'s' if len(_ours) != 1 else ''}."}) + "\n"
                published_clar = clarifications_block(stage1_result)

                # Stages already passed: clarification deadline, expression-of-interest window, samples, site
                # visit (fix plan G6/R10). Writers are told, the user is warned, the export check lists them.
                from tender_app.bid_decision import (stage_warnings, clarification_window_closed, stage_note,
                                                     decision_prompt, assess_bid, capability_note, decision_issues)
                passed_stages = stage_warnings(stage1_result)
                for _w in passed_stages:
                    yield json.dumps({"status": "progress", "stage": 1, "message": "Warning: " + _w["detail"]}) + "\n"
                closed_note = closed_note + stage_note(passed_stages)

                # Stage 2: Document Checklist
                yield json.dumps({"status": "progress", "stage": 2, "message": "Building submission checklist... (Stage 2/5)"}) + "\n"
                stage2_result = call_deepseek_stage(
                    system=STAGE_2_SYSTEM,
                    user=STAGE_2_USER.format(stage1_json=stage1_json_str, company_name=bid_company) + lang_instruction,
                    api_key=DEEPSEEK_API_KEY,
                    max_tokens=3000,
                    _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                )

                # Stage 3: Clarification Questions (Run BEFORE proposal generation to feed findings into Stage 4 proposal writers)
                from tender_app.notice_kind import is_pre_market as _is_pre_market, writer_rules as _pm_writer_rules
                _pre_market = _is_pre_market(description, json.dumps(stage1_result, default=str)[:4000],
                                             combined_tender_text[:6000], fields=(title,))
                if _pre_market and not (tender_closed or clarification_window_closed(passed_stages)):
                    # A notice has no tender documents to query: no AI call, the questions go to the briefing.
                    yield json.dumps({"status": "progress", "stage": 3, "message": "This is a notice, not a tender: no clarification questions proposed; raise questions at the briefing. (Stage 3/5)"}) + "\n"
                    stage4_result = {
                        "clarification_deadline": "", "submission_method": "", "total_questions": 0, "questions": [],
                        "strategic_notes": "This is a pre-market notice, not a call for competition. Register for the briefing "
                                           "and raise questions there; formal clarification questions come with the tender.",
                    }
                elif tender_closed or clarification_window_closed(passed_stages):
                    # No questions once the buyer has stopped answering them (fix plan G6): no AI call either.
                    _cw = next((w for w in passed_stages if w["kind"] == "clarification"), None)
                    _why = (f"The clarification deadline ({_cw['date']}) has passed" if _cw else
                            f"The submission deadline ({effective_deadline.strftime('%d/%m/%Y')}) has passed")
                    yield json.dumps({"status": "progress", "stage": 3, "message": f"{_why}: no clarification questions proposed. (Stage 3/5)"}) + "\n"
                    stage4_result = {
                        "clarification_deadline": _cw["date"] if _cw else "",
                        "submission_method": "",
                        "total_questions": 0,
                        "questions": [],
                        "strategic_notes": (f"{_why}, so no clarification questions are proposed. Use the answers the "
                                            "buyer has already published, and state any remaining assumptions in the bid."),
                    }
                else:
                    yield json.dumps({"status": "progress", "stage": 3, "message": "Generating clarification questions & analyzing strategic risks... (Stage 3/5)"}) + "\n"
                    stage4_result = call_deepseek_stage(
                        system=STAGE_4_SYSTEM,
                        user=STAGE_4_USER.format(stage1_json=stage1_json_str) + ("\n\n" + closed_note if closed_note else "") + lang_instruction,
                        api_key=DEEPSEEK_API_KEY,
                        max_tokens=2000,
                        _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                    )

                # Extract Critical / High Clarification Findings
                critical_clarifications = []
                if isinstance(stage4_result, dict) and "questions" in stage4_result and isinstance(stage4_result["questions"], list):
                    for q in stage4_result["questions"]:
                        if not isinstance(q, dict):
                            continue
                        prio = str(q.get("priority", "")).upper()
                        if prio in ("CRITICAL", "HIGH"):
                            impact = q.get("impact_if_not_clarified") or q.get("reason_for_asking") or q.get("strategic_reason") or ""
                            critical_clarifications.append(f"• [{prio}] {q.get('category', 'Scope')}: {q.get('question', '')} (Impact: {impact})")

                critical_clarifications_summary = "\n".join(critical_clarifications) if critical_clarifications else "No Critical or High priority clarification issues identified."

                # Build Checklist Compliance Status Summary (Stage 2 returns "checklist_items")
                checklist_items = []
                if isinstance(stage2_result, dict):
                    checklist_items = (stage2_result.get("checklist_items") or stage2_result.get("required_documents")
                                       or stage2_result.get("checklist") or [])
                
                checklist_summary_parts = []
                if checklist_items and isinstance(checklist_items, list):
                    for ci in checklist_items:
                        iname = ci.get("item_name") or ci.get("document_name") or "Required Item"
                        st = str(ci.get("status") or "outstanding").lower()
                        checklist_summary_parts.append(f"• {iname}: Status = {st}")
                checklist_status_summary = "\n".join(checklist_summary_parts) if checklist_summary_parts else "All required compliance items default to 'outstanding / in progress'."

                # Fetch answer bank for this user (filtered by selected profile)
                answer_bank_ctx = ""
                try:
                    ab_conn = get_db_connection()
                    ab_cur = ab_conn.cursor()
                    ab_cur.execute(
                        "SELECT category, question, answer, file_name, file_content, profile_id FROM answer_bank WHERE username=%s AND (profile_id=%s OR profile_id IS NULL) ORDER BY category, id",
                        (username, int(profile_id) if profile_id else None)
                    )
                    ab_rows = ab_cur.fetchall()
                    ab_cur.close(); ab_conn.close()
                    # Shared entries (no company) that name another of your companies' people are not this company's
                    from tender_app.company_guard import mentions as _cg_mentions
                    _ab_before = len(ab_rows)
                    ab_rows = [r for r in ab_rows if (len(r) > 5 and r[5] is not None)
                               or not _cg_mentions(f"{r[1]}\n{r[2]}\n{((r[4] if len(r) > 4 else '') or '')[:3000]}", _foreign)]
                    if len(ab_rows) < _ab_before:
                        _n = _ab_before - len(ab_rows)
                        yield json.dumps({"status": "progress", "stage": 4, "message": f"Left out {_n} shared Answer Bank entr{'y' if _n == 1 else 'ies'} that name another of your companies."}) + "\n"
                    if ab_rows:
                        # Only entries that relate to this tender (a fintech case study is not offered to a
                        # community-centre bid), most relevant first (fix plan D2 / M11).
                        ab_rows_sorted, ab_dropped = filter_answer_bank(ab_rows, stage1_result, f"{title} {description}")
                        if ab_dropped:
                            yield json.dumps({"status": "progress", "stage": 4, "message": f"Left out {ab_dropped} Answer Bank entr{'y' if ab_dropped == 1 else 'ies'} unrelated to this tender."}) + "\n"
                        ab_parts = []
                        for r in ab_rows_sorted:
                            entry_text = f"[{r[0]}]\nQ: {r[1]}\nA: {r[2]}"
                            fname = r[3] if len(r) > 3 and r[3] else None
                            fcontent = r[4] if len(r) > 4 and r[4] else None
                            if fname or fcontent:
                                entry_text += f"\n[Attached Document: {fname or 'Document'}]"
                                if fcontent:
                                    entry_text += f"\nDocument Content: {fcontent[:3000]}"
                            ab_parts.append(entry_text)
                        answer_bank_ctx = "\n\n".join(ab_parts)
                except Exception as e:
                    print("Failed to fetch answer bank for proposal:", e)

                # Stage 4: writers. The buyer's questions are the skeleton of the bid: one AI call per
                # question, run in parallel, each checked for a cut-off answer (fix plan M5/M6). The house
                # template's generic sections are written only when the documents gave no questionnaire
                # (fix plan G5); every writer gets the same grounding rules (fix plan M7).
                questions = extract_questions(stage1_result)
                if len(questions) < 2 and isinstance(stage1_result, dict):
                    # Release 11: the dissection missed the questions; read lettered question lines (D1.1 ...) from the text.
                    from tender_app.bid_release7 import recover_questions as _recover_qs, drop_other_lot_documents as _drop_lot
                    _rq = _recover_qs(combined_tender_text[:200000])
                    if _rq:
                        stage1_result["itt_questions"] = _rq
                        questions = extract_questions(stage1_result)
                    _drop_lot(stage1_result, f"{title} {description}")
                q_mode = questionnaire_mode(questions)
                # Release 7: no scored questions but the buyer's own documents were read and list what to submit
                # (Chemonics): structure the bid by those documents, never by the house template.
                from tender_app.bid_release7 import use_submission_structure, with_submission_questions
                if not q_mode and use_submission_structure(questions, stage1_result, combined_tender_text[:200000]):
                    _sub_qs = extract_questions(with_submission_questions(stage1_result, title, description,
                                                                          combined_tender_text[:200000]))
                    if _sub_qs:
                        questions, q_mode = _sub_qs, True
                if _pre_market and q_mode and questions:
                    # A notice asks for one thing (usually to register for a briefing). A "price and commercial basis"
                    # answer invented a pricing structure for a notice that has none, so keep only that one item.
                    _reg_re = re.compile(r"regist|briefing|attend|interest|expression", re.I)
                    _first = next((q for q in questions if _reg_re.search(
                        f"{q.get('title') or ''} {q.get('text') or ''} {q.get('question') or ''}")), questions[0])
                    questions = [_first]
                if q_mode:
                    yield json.dumps({"status": "progress", "stage": 4, "message": f"Drafting answers to the buyer's {len(questions)} question{'' if len(questions) == 1 else 's'}... (Stage 4/5)"}) + "\n"
                else:
                    yield json.dumps({"status": "progress", "stage": 4, "message": "No questionnaire found in the documents: drafting a general outline... (Stage 4/5)"}) + "\n"

                # N4: the buyer's documents override the notice for the buyer's name and the addressee.
                from tender_app.bid_release4 import (buyer_name as _buyer_name, addressee as _addressee,
                                                     rulings_block as _rulings_block, rulings_list as _rulings_list,
                                                     submission_structure_note as _structure_note,
                                                     writer_note as _writer_note, deadline_display as _deadline_display)
                authority_name = (_buyer_name(stage1_result if isinstance(stage1_result, dict) else {}, authority or "")
                                  or "Contracting Authority")
                _addr = _addressee(stage1_result if isinstance(stage1_result, dict) else {})
                if _pre_market:
                    # A notice names who to write to ("For the attention of Hannah Rosser"): address that person, and
                    # keep only the name from whatever the analysis gave ("Hannah Rosser (x@y) and" is not a name).
                    _nm = r"[A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+){1,2}"
                    _m = re.search(r"(?i:for the attention of|contact(?: name)?)\s*[:\-]?\s+(" + _nm + r")\b",
                                   combined_tender_text[:20000])
                    _m2 = re.match(_nm, _addr or "")
                    _addr = _m.group(1) if _m else (_m2.group(0) if _m2 else "")
                if _addr:
                    greeting_target = f"Dear {_addr},"
                else:
                    greeting_target = f"Dear {authority_name} Procurement Team," if authority_name and "unknown" not in authority_name.lower() else "Dear Sir/Madam,"

                _writer_key = _ai_key if (_ai_provider != "deepseek" or _ai_key) else DEEPSEEK_API_KEY

                def _ai_call(system, user, max_tokens):
                    return call_chat_api(system=system, user=user, max_tokens=max_tokens, temperature=0.3,
                                         response_format_json=True, provider=_ai_provider, api_key=_writer_key,
                                         model=_ai_model)

                dissection_for_writers = stage1_json_str[:24000]
                company_ctx_short = smart_chunk(company_ctx_text, max_chars=8000) if company_ctx_text else "None"
                answer_bank_short = smart_chunk(answer_bank_ctx, max_chars=6000) if answer_bank_ctx else "None"
                clar_block = published_clar or "None found in the documents provided."

                # Bid / no-bid advice before any writing (fix plan M16). Its capability gaps go to every writer,
                # so a missing capability is stated, not filled with an unrelated product (R9).
                yield json.dumps({"status": "progress", "stage": 4, "message": "Checking whether this tender fits your company..."}) + "\n"
                # One score: the fit check the user saw in the pre-generation box is the one the draft's note carries
                # (release 5: the box and the note disagreed on 5 of 8 tenders).
                _shown_fit = body.get("fit_check") if isinstance(body.get("fit_check"), dict) else None
                if _shown_fit and _shown_fit.get("fit_score") is not None and _shown_fit.get("verdict"):
                    bid_decision = _shown_fit
                else:
                    bid_decision = assess_bid(lambda system, user, max_tokens: call_chat_api(
                        system=system, user=user, max_tokens=max_tokens, temperature=0.0, response_format_json=True,
                        provider=_ai_provider, api_key=_writer_key, model=_ai_model), decision_prompt(
                        stage1_result, company=bid_company, company_data=company_structured_data,
                        company_context=company_ctx_short, answer_bank=answer_bank_short,
                        warnings=passed_stages, closed=tender_closed), passed_stages, tender_closed)
                    if bid_decision and source and (resource_id or title):
                        from tender_app import fit_sync as _fit_sync
                        _fit_sync.record_decision_score(get_db_connection, username, str(source), str(resource_id or ""),
                                                        str(title or ""), profile_id, bid_decision)
                if bid_decision:
                    _fit = f" (fit {bid_decision['fit_score']}/100)" if bid_decision.get("fit_score") is not None else ""
                    yield json.dumps({"status": "progress", "stage": 4, "message": f"Advice: {bid_decision['verdict']}{_fit}. The draft is still written; gaps are marked, not filled."}) + "\n"
                from tender_app.bid_release5 import fix_weighting_claims as _fix_weights
                _fix_weights(bid_decision, combined_tender_text[:400000])
                from tender_app.bid_release7 import drop_irrelevant_trade_gaps as _drop_gas
                _drop_gas(bid_decision, f"{title} {description} {json.dumps((stage1_result or {}).get('scope_of_work') or {})} "
                                        f"{combined_tender_text[:60000]}")
                cap_note = capability_note(bid_decision)
                from tender_app.bid_release5 import required_statements_block as _required_block
                from tender_app.bid_release5 import buyer_dates_block as _buyer_dates_block
                writer_notes = (closed_note + cap_note + (_pm_writer_rules() if _pre_market else "") + _required_block(stage1_result if isinstance(stage1_result, dict) else {})
                                + _buyer_dates_block(combined_tender_text[:200000]))
                from tender_app.bid_release5 import submission_rules_block as _sub_rules
                from etenders_scraper.xlsx_text import clarification_sheets_block as _qa_sheets
                from tender_app.bid_release5 import pricing_wording_block as _price_words
                writer_notes += _sub_rules(stage1_result) + _qa_sheets(documents) + _price_words(combined_tender_text[:200000])
                if superseded_deadline and effective_deadline:
                    writer_notes += (f"\nEFFECTIVE SUBMISSION DEADLINE: {effective_deadline.strftime('%d/%m/%Y')}. "
                                     f"The notice's earlier date ({superseded_deadline}) was extended and is superseded: "
                                     "never use it in the draft, the declarations or the cover letter.\n")
                from tender_app.submission_pack import financial_model_block as _fin_block
                _fin_model = _fin_block(list(company_documents))
                writer_notes += _fin_model
                _ctype = ""
                if not q_mode:
                    from tender_app.bid_release5 import contract_type_note as _type_note
                    _ctype, _ctype_note = _type_note(title, description, combined_tender_text[:6000])
                    writer_notes += ("\n" + _ctype_note) if _ctype_note else ""
                shared_context = f"""TENDER DISSECTION:
{dissection_for_writers}

PUBLISHED CLARIFICATION ANSWERS FROM THE BUYER:
{clar_block}

{_rulings_block(stage1_result if isinstance(stage1_result, dict) else {})}{_structure_note(stage1_result if isinstance(stage1_result, dict) else {})}
COMPANY: {bid_company}
COMPANY DATA: {company_structured_data}
CHECKLIST STATUS: {checklist_status_summary}
OPEN CLARIFICATION POINTS: {critical_clarifications_summary}
{writer_notes}"""

                # R1: a heavily weighted financial question needs the bidder's own model or P&L; ask for it.
                _fin_re = re.compile(r"financ|business plan|budget|income|cash ?flow|viab|sustainab|revenue|profit|p ?& ?l", re.I)
                _have_fin_file = any(_looks_financial(str(d.get("name") or ""), str(d.get("content") or ""))
                                     for d in list(company_documents))
                _needs_financials = bool(q_mode and not _have_fin_file and any(
                    (q.get("weight_pct") or 0) >= 25 and _fin_re.search(q.get("text") or "") for q in questions))
                if _needs_financials:
                    yield json.dumps({"status": "progress", "stage": 4, "message": "A heavily weighted question is financial: upload your financial model or P&L (xlsx/csv/pdf) and re-run to replace the [NEEDS INPUT] gaps with real figures."}) + "\n"

                section_writers = []
                if q_mode:
                    section_writers.append({
                        "key": "w1",
                        "name": "Covering letter",
                        "max_tokens": 1500,
                        "prompt": f"""Write a short covering letter (250-350 words) for this tender response. {"It introduces the registration details that follow (this is a notice, not a tender: do not call them answers or mention a question order, and do not describe the bidder's capabilities beyond one sentence of interest; because it is addressed to a named person, close with 'Yours sincerely')." if _pre_market else "It introduces the response and refers the reader to the answers, which follow in the buyer's own question order."} Begin with '{greeting_target}'. Do not summarise or repeat the answers, and make no claim about the bidder that is not in COMPANY DATA / COMPANY DOCUMENTS / ANSWER BANK. Sign it off with the name, job title, email and phone from BID CONTACT AND SIGNATORY, exactly as given, and no other person's details.

{shared_context}
COMPANY DOCUMENTS: {company_ctx_short}
ANSWER BANK: {answer_bank_short}{winning_bids_block(3000)}

{GROUNDING_RULES}

Return ONLY valid JSON with no markdown fences:
{{"cover_letter": {{"content": "the letter", "word_count": 300}}}}
{lang_instruction}"""
                    })
                else:
                    section_writers.append({
                        "key": "w1",
                        "name": "Executive & Win Theme Specialist",
                        "max_tokens": 3500,
                        "prompt": f"""You are a senior Bid Executive. Write the Cover Letter, Executive Summary, and Understanding of Requirements for this proposal. Begin the Cover Letter with '{greeting_target}'.

{shared_context}
COMPANY DOCUMENTS: {company_ctx_short}
ANSWER BANK: {answer_bank_short}{winning_bids_block(6000)}

{GROUNDING_RULES}

Return ONLY valid JSON with no markdown fences matching this schema:
{{
  "cover_letter": {{"content": "300-450 words formal cover letter addressed to the authority", "word_count": 400}},
  "executive_summary": {{"content": "400-600 words: win themes and differentiators aligned to the evaluation criteria, all evidenced", "word_count": 500}},
  "understanding_of_requirements": {{"content": "500-800 words: the buyer's scope, challenges and goals, in their language", "word_count": 650}}
}}
{lang_instruction}"""
                    })
                    section_writers.append({
                        "key": "w2",
                        "name": "Methodology writer",
                        "max_tokens": 7000 if _ctype else 3000,
                        "prompt": f"""You are a bid writer. Write the delivery methodology for this tender: how the work in the scope will be delivered, phase by phase, with sub-headings per deliverable or phase. Use only the scope in the dissection; do not add technology, systems or services the tender does not involve.{" Each sub-heading in the STRUCTURE note is a real section of at least 200 words with specifics (who, what, when, how it is checked), not a one-line paragraph; the whole methodology runs 1800-2800 words." if _ctype else ""}

{shared_context}
ANSWER BANK: {answer_bank_short}{winning_bids_block(6000)}

{GROUNDING_RULES}

Return ONLY valid JSON with no markdown fences:
{{"technical_methodology": {{"content": "{'1800-2800 words, one sub-section per heading in the STRUCTURE note' if _ctype else '600-1000 words'}", "word_count": {2200 if _ctype else 800}}}}}
{lang_instruction}"""
                    })
                    section_writers.append({
                        "key": "w4",
                        "name": "Delivery, Experience & Pricing Consultant",
                        "max_tokens": 3000,
                        "prompt": f"""You are a Commercial & Delivery Director. Write the Relevant Experience, Team & Personnel, and Pricing Narrative sections. Case studies, people and figures come only from the data given; otherwise use [NEEDS INPUT: ...].

{shared_context}
COMPANY DOCUMENTS: {company_ctx_short}
ANSWER BANK: {answer_bank_short}{winning_bids_block(6000)}

{GROUNDING_RULES}

Return ONLY valid JSON with no markdown fences matching this schema:
{{
  "relevant_experience": {{"content": "experience narrative; [NEEDS INPUT: case study ...] where none is given", "word_count": 400, "case_study_placeholders": [{{"label": "Case Study 1", "what_to_include": "what the bidder should insert"}}]}},
  "team_and_personnel": {{"content": "team and governance narrative", "word_count": 350, "personnel_placeholders": ["roles needing CVs or bios"]}},
  "pricing_notes": {{"content": "pricing approach narrative, then a table of the cost lines (role or stage, unit, rate) with [NEEDS INPUT: rate] in every price cell; state VAT treatment and what is excluded; no invented figures", "pricing_table_placeholder": "[NEEDS INPUT: completed pricing schedule]"}}
}}
{lang_instruction}"""
                    })
                # Declarations are always a list of items for the bidder to tick, never a statement that they are met (fix plan D4).
                declarations_schema = '"declarations": {"content": "one [CONFIRM: ...] line per declaration, exclusion ground or form the tender requires, nothing asserted", "forms_referenced": ["forms from the checklist"]}'
                if q_mode:
                    w3_task = "List the declarations this tender requires."
                    w3_schema = "{" + declarations_schema + "}"
                else:
                    w3_task = ("Write the Quality Assurance and Social Value sections, and list the declarations. Quality covers only the "
                               "processes, policies and accreditations the COMPANY DATA evidences; Social Value commitments use [NEEDS INPUT: figure] for numbers not given.")
                    w3_schema = ('{"quality_and_compliance": {"content": "quality management as evidenced", "word_count": 400}, '
                                 '"social_value": {"content": "social value commitments aligned to the buyer\'s themes", "themes_addressed": ["theme"], "word_count": 400}, '
                                 + declarations_schema + "}")
                section_writers.append({
                    "key": "w3",
                    "name": "Compliance writer",
                    "max_tokens": 4000,
                    "expect": ["declarations"] if q_mode else ["quality_and_compliance", "social_value", "declarations"],
                    "prompt": f"""You are a bid compliance lead. {w3_task}
Every declaration, exclusion ground, conflict-of-interest statement or eligibility statement is written as a separate line '[CONFIRM: <statement>]' for the bidder to tick. Never state that any of them is met, signed or completed.
Say each thing once. Put one subject on one line: do not write a separate line for every kind of person or organisation it could cover. Stop when the subjects the tender asks about are covered.

{shared_context}

{GROUNDING_RULES}

Return ONLY valid JSON with no markdown fences:
{w3_schema}
{lang_instruction}"""
                })

                def _run_writer_agent(w):
                    from tender_app.bid_writer import ends_cleanly as _ends_cleanly

                    def _once(tokens):
                        res = call_deepseek_stage(
                            system="You are a senior UK public-sector proposal writer. Return ONLY valid JSON.",
                            user=w["prompt"],
                            api_key=DEEPSEEK_API_KEY,
                            max_tokens=tokens,
                            _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                        )
                        return res if isinstance(res, dict) else _parse_json_robust(str(res))

                    def _cut(res):
                        # A section that stops mid-sentence hit the token limit (Chemonics "Declarations").
                        return isinstance(res, dict) and any(
                            isinstance(v, dict) and str(v.get("content") or "").strip() and not _ends_cleanly(str(v["content"]))
                            for v in res.values())
                    # Release 7: a section that fails (error or empty reply) is retried automatically, up to two more
                    # times, before it is left as a failed section. Herts printed "social value could not be generated".
                    base = int(w.get("max_tokens", 3000))
                    res = {}
                    for attempt in range(3):
                        try:
                            res = _once(base if attempt == 0 else int(base * 1.4))
                            if _cut(res):
                                retry = _once(int(base * 1.8))
                                if isinstance(retry, dict) and not _cut(retry):
                                    res = retry
                            if isinstance(res, dict) and any(isinstance(v, dict) and str(v.get("content") or "").strip()
                                                             for v in res.values()):
                                break
                        except Exception as w_err:
                            print(f"Writer {w['name']} attempt {attempt + 1} error: {w_err}")
                            res = {}
                    # Release 10: a writer that returns some sections but not all (Herts social value failed three runs in a
                    # row) is asked again for just the missing ones, before they are left as failed sections.
                    res = res if isinstance(res, dict) else {}
                    missing = [k for k in (w.get("expect") or [])
                               if not (isinstance(res.get(k), dict) and str(res[k].get("content") or "").strip())]
                    for _try in range(2):
                        if not missing:
                            break
                        try:
                            extra = call_deepseek_stage(
                                system="You are a senior UK public-sector proposal writer. Return ONLY valid JSON.",
                                user=w["prompt"] + "\n\nReturn ONLY these keys this time: " + ", ".join(missing)
                                     + ". Keep each one concise and complete; end every sentence.",
                                api_key=DEEPSEEK_API_KEY, max_tokens=int(base * 1.4),
                                _provider=_ai_provider, _key=_ai_key, _model=_ai_model)
                            extra = extra if isinstance(extra, dict) else _parse_json_robust(str(extra))
                            if isinstance(extra, dict):
                                for k in missing:
                                    if isinstance(extra.get(k), dict) and str(extra[k].get("content") or "").strip():
                                        res[k] = extra[k]
                        except Exception as w_err:  # noqa: BLE001
                            print(f"Writer {w['name']} missing-section retry error: {w_err}")
                        missing = [k for k in missing
                                   if not (isinstance(res.get(k), dict) and str(res[k].get("content") or "").strip())]
                    return w["key"], res

                from tender_app.financial_model import is_heavy_financial as _heavy_fin, financial_question_block as _fin_q_block

                def _fin_brief(q):
                    # Release 7: a heavily weighted financial question gets its own brief (Matthewsgreen Q4).
                    return ("\n" + _fin_q_block(q, stage1_result, bool(_fin_model))) if _heavy_fin(q) else ""

                from tender_app.bid_style_learn import reuse_block as _reuse_block

                def _run_question(q):
                    # Release 12: the writer saw only the first 4,000 characters of each past bid, so the answer on the
                    # same topic (Oldham: "Ethics and safeguarding" <- Matthewsgreen Q6) never reached it. The matched
                    # paragraph now goes to that question's writer, its old facts already marked [CONFIRM].
                    _reuse = _reuse_block(q.get("text", ""), winning_bids,
                                          f"{company_structured_data}\n{answer_bank_short}\n{combined_tender_text[:60000]}")
                    prompt = question_prompt(
                        q, title=title, authority=authority_name, company=bid_company,
                        tender_dissection=dissection_for_writers, clarifications_block=published_clar,
                        company_data=company_structured_data, company_context=company_ctx_short,
                        answer_bank=answer_bank_short, winning_bids=winning_bids_block(4000) + _reuse,
                        other_questions=questions, closed_note=writer_notes + _fin_brief(q), lang_instruction=lang_instruction,
                    )
                    return write_question(_ai_call, q, prompt)

                writer_results = {}
                answers_by_index: dict[int, dict] = {}
                total_jobs = len(section_writers) + len(questions)
                done_jobs = 0
                with ThreadPoolExecutor(max_workers=6) as executor:
                    futures = {executor.submit(_run_writer_agent, w): ("section", w["name"]) for w in section_writers}
                    for qi, q in enumerate(questions):
                        futures[executor.submit(_run_question, q)] = ("question", qi)
                    for future in as_completed(futures):
                        kind, ref = futures[future]
                        done_jobs += 1
                        if kind == "section":
                            k, res_obj = future.result()
                            writer_results[k] = res_obj if isinstance(res_obj, dict) else {}
                            msg = f"Drafted: {ref} ({done_jobs}/{total_jobs})"
                        else:
                            ans = future.result()
                            answers_by_index[ref] = ans
                            note = {"ok": "drafted", "truncated": "cut off - marked for you to regenerate",
                                    "failed": "failed - marked for you to regenerate"}.get(ans.get("status"), "drafted")
                            msg = f"Question {ans['question_number']}: {note} ({done_jobs}/{total_jobs})"
                        yield json.dumps({"status": "progress", "stage": 4, "message": msg}) + "\n"

                w1 = writer_results.get("w1", {})
                w2 = writer_results.get("w2", {})
                w3 = writer_results.get("w3", {})
                w4 = writer_results.get("w4", {})

                def _section(obj, label):
                    if isinstance(obj, dict) and str(obj.get("content") or "").strip():
                        return obj
                    return {"content": f"[NEEDS INPUT: the {label} could not be generated - regenerate the bid]", "word_count": 0}

                stage3_result = {
                    "document_title": f"Tender Response: {title} | {bid_company}",
                    "cover_letter": _section(w1.get("cover_letter"), "covering letter"),
                    "itt_question_responses": [answers_by_index[i] for i in sorted(answers_by_index)],
                    "declarations": w3.get("declarations") if isinstance(w3.get("declarations"), dict) and str(w3["declarations"].get("content") or "").strip() else {
                        "content": "[CONFIRM: We have read the tender documents and accept their terms]\n"
                                   "[CONFIRM: None of the mandatory or discretionary exclusion grounds apply to us]\n"
                                   "[CONFIRM: We have no conflict of interest in this procurement]\n"
                                   "[CONFIRM: The person submitting this response is authorised to do so]",
                        "forms_referenced": [],
                    },
                    "all_placeholders": [],
                }
                if not q_mode:
                    stage3_result.update({
                        "executive_summary": _section(w1.get("executive_summary"), "executive summary"),
                        "understanding_of_requirements": _section(w1.get("understanding_of_requirements"), "understanding of requirements"),
                        "technical_methodology": _section(w2.get("technical_methodology"), "methodology"),
                        "quality_and_compliance": _section(w3.get("quality_and_compliance"), "quality section"),
                        "social_value": _section(w3.get("social_value"), "social value section"),
                        "relevant_experience": _section(w4.get("relevant_experience"), "experience section"),
                        "team_and_personnel": _section(w4.get("team_and_personnel"), "team section"),
                        "pricing_notes": w4.get("pricing_notes") or {"content": "[NEEDS INPUT: pricing narrative]", "pricing_table_placeholder": "[NEEDS INPUT: completed pricing schedule]"},
                    })
                # Secondary defence-in-depth scan for unverified claims. Figures the buyer published
                # (weightings, lease terms) are allowed; figures about the bidder must be in its own data.
                ground_truth_combined = f"{company_structured_data}\n{answer_bank_ctx}\n{company_ctx_text}\n{_fin_model}"
                stage3_result = verify_and_clean_bid_claims(stage3_result, ground_truth_combined, checklist_items,
                                                            tender_facts=f"{stage1_json_str}\n{published_clar}\n{combined_tender_text[:200000]}")
                # Release 5 passes over the finished draft: nothing that says how it was produced (O1), dates already
                # gone written as live (R3), experience longer than the company has existed, statements the buyer
                # requires in every bid, and one part of the draft contradicting another.
                from tender_app.bid_release5 import (
                    _each_text as _r5_texts, _YEARS as _r5_years, scrub_internal as _scrub_internal,
                    flag_passed_dates as _flag_passed_dates, flag_passed_dates_in_checklist as _flag_checklist_dates,
                    incorporation_date as _incorporation_date, reconcile_experience as _reconcile_experience,
                    apply_required_statements as _apply_required, flag_contradictions as _flag_contradictions,
                    provisional_structure_note as _provisional_note)
                _today = datetime.now().date()
                _ch_info: dict = {}
                if any(_r5_years.search(str(_o.get(_k) or "")) for _l, _o, _k in _r5_texts(stage3_result)):
                    try:
                        _co_no = next((str(v).strip() for k, v in (profile_meta or {}).items()
                                       if re.search(r"company.?(?:number|no|reg)|registration.?(?:number|no)|^crn$", str(k), re.I)
                                       and re.fullmatch(r"[A-Za-z0-9]{6,8}", str(v).strip())), "")
                        # With no company number on the profile, look the company up by name (an exact match only):
                        # "over 12 years' experience" for a company incorporated in 2024 went unflagged (release 5).
                        if _co_no or bid_company:
                            from tender_app.company_profile import companies_house as _companies_house
                            _ch_info = _companies_house(bid_company, _co_no or None) or {}
                    except Exception as _ch_err:  # noqa: BLE001
                        print("[proposal] Companies House lookup failed:", _ch_err)
                _incorporated = _incorporation_date(_ch_info, company_structured_data)
                for _lbl, _obj, _k in _r5_texts(stage3_result):
                    _obj[_k] = _reconcile_experience(_flag_passed_dates(_scrub_internal(_obj[_k]), _today), _incorporated, _today)
                _apply_required(stage3_result, stage1_result if isinstance(stage1_result, dict) else {})
                from tender_app.bid_release5 import flag_unevidenced_claims as _flag_claims
                _flag_claims(stage3_result, bid_decision)
                from tender_app.bid_release7 import confirm_certifications_in_bid as _confirm_certs
                _confirm_certs(stage3_result, ground_truth_combined)
                from tender_app.bid_release7 import strip_drafting_guides as _strip_guides
                _strip_guides(stage3_result)
                from tender_app.bid_declarations import tidy_declarations as _tidy_declarations
                _tidy_declarations(stage3_result)   # the AI repeated one declaration for 195 lines (live, 29 Dec)
                if isinstance(stage1_result, dict) and (stage1_result.get("separate_technical_commercial") or _price_schedules):
                    from tender_app.bid_release7 import add_commercial_pack as _add_comm
                    from tender_app.bid_prices import unit_prices as _unit_prices
                    # Release 12: the bidder's own prices (the "Your prices" form, kept per bid) fill the table.
                    _units = _unit_prices(_price_schedules, body.get("prices") if isinstance(body.get("prices"), dict) else {},
                                          str(body.get("price_text") or "")[:20000])
                    _add_comm(stage3_result, _price_schedules, combined_tender_text[:200000],
                              _units if any(v is not None for c in _units for v in c) else None)
                if winning_bids and _pb_mode != "off":
                    from tender_app.bid_style import mark_reused_facts as _mark_reused
                    _past_all = " ".join(w["text"] for w in winning_bids if w.get("outcome") != "lost")
                    _buyers = tuple(w["buyer"] for w in winning_bids if w.get("buyer"))
                    # Facts the buyer's own documents state (their dates, years, amounts) are never "from a past bid".
                    _guard_evidence = f"{ground_truth_combined}\n{stage1_json_str}\n{published_clar}\n{combined_tender_text[:200000]}"
                    for _lbl, _obj, _k in _r5_texts(stage3_result):
                        _obj[_k], _ = _mark_reused(_obj[_k], _past_all, _guard_evidence, _buyers)
                from tender_app.bid_release5 import drop_near_duplicates as _drop_dups
                _drop_dups(stage3_result)
                from tender_app.bid_release7 import enforce_word_limits as _enforce_limits
                from tender_app.bid_release7 import fix_spilled_question_headings as _fix_heads
                _fix_heads(stage3_result)
                _enforce_limits(stage3_result, stage1_result if isinstance(stage1_result, dict) else {})
                consistency_issues = _flag_contradictions(stage3_result)
                from tender_app.bid_release5 import move_admissions_to_note as _move_admissions, admissions_note as _admissions_note
                _moved_gaps = _move_admissions(stage3_result)   # after the contradiction check, which reads these sentences
                _flag_checklist_dates(checklist_items, _today)
                from tender_app.bid_writer import find_placeholders, merge_similar_placeholders, fill_known_roles
                fill_known_roles(stage3_result, json.dumps(profile_meta or {}) if isinstance(profile_meta, dict) else "",
                                 ground_truth_combined)  # round 2: "job title of Tom Price" when the company text gives it
                merge_similar_placeholders(stage3_result)  # one row per fact asked, not per wording (8 Dec: 268 rows)
                _seen_tags: set = set()
                for ph in find_placeholders(stage3_result):
                    if ph["tag"] in _seen_tags:
                        continue
                    _seen_tags.add(ph["tag"])
                    stage3_result["all_placeholders"].append({
                        "location": ph["section"],
                        "placeholder_text": ph["tag"],
                        "what_bidder_must_provide": ph["tag"].strip("[]"),
                    })
                qa_report = qa_gate(stage3_result, closed=tender_closed, rulings=_rulings_list(stage1_result))
                for issue in identity_issues:
                    qa_report["issues"].append({"check": "identity", "severity": "P1", "section": "Company profile",
                                                "detail": f"Profile field: {issue}. It was left out of the bid; correct it in your profile."})
                qa_report["issues"].extend(decision_issues(bid_decision, passed_stages))
                qa_report["issues"].extend(consistency_issues)
                _mix = {}
                stage2_result, stage3_result, stage4_result = _guard_company_parts(
                    (stage2_result, stage3_result, stage4_result), _foreign, bid_company, _mix)
                if _mix.get("warning"):
                    qa_report["issues"].insert(0, {"check": "company", "severity": "P1", "section": "Whole bid", "detail": _mix["warning"]})
                # 10 Dec: the tender's required roles and qualifications against the company's key people
                _kp_result = None
                try:
                    _s1 = stage1_result if isinstance(stage1_result, dict) else {}
                    _team = (stage3_result or {}).get("team_and_personnel") if isinstance(stage3_result, dict) else None
                    _kp_reqs = _kp.role_requirements(list(_s1.get("mandatory_requirements") or [])
                                                     + list((_team or {}).get("personnel_placeholders") or [] if isinstance(_team, dict) else []))
                    if _key_people or _kp_reqs:
                        _kp_result = _kp.match(_kp_reqs, _key_people)
                        _kp_result["people"] = [{"name": p["name"], "role": p.get("role") or "", "has_cv": p.get("has_cv")}
                                                for p in _key_people]
                        qa_report["issues"].extend(_kp.qa_issues(_kp_result))
                except Exception as _e:
                    print("Key people check skipped:", _e)

                # Stage 5: Gantt timeline extraction
                yield json.dumps({"status": "progress", "stage": 5, "message": "Extracting Gantt project timeline... (Stage 5/5)"}) + "\n"
                duration_str = str(stage1_result.get("contract_duration", "")).lower()
                if any(w in duration_str for w in ["year", "month", "12", "24", "36"]):
                    unit = "months"
                else:
                    unit = "weeks"
                max_units = 12 if unit == "months" else 16
                methodology_text = (stage3_result.get("technical_methodology") or {}).get("content", "")
                scope_text = (stage1_result.get("scope_of_work") or {}).get("full_scope", "") or \
                             (stage1_result.get("scope_of_work") or {}).get("summary", "")
                deliverables = stage1_result.get("scope_of_work", {}).get("key_deliverables", [])

                # Combine all available context for phase extraction
                gantt_context = methodology_text or scope_text or title
                if deliverables:
                    gantt_context += "\n\nKey deliverables: " + "; ".join(str(d) for d in deliverables[:10])

                system_gantt = (
                    "You are a project planning expert. Extract a project delivery timeline. "
                    f"Use {unit} as the time unit (or Quarters Q1-Q12 for long contracts). Return ONLY valid JSON: "
                    '{"unit":"' + unit + '","phases":[{"id":1,"label":"Phase Name","start":1,"duration":2,'
                    '"assignee":"Team Lead","colour":"#3b82f6","is_milestone":false}]}'
                    " Rules: return 5-8 phases. CRITICAL: Never exceed 12 total time units (e.g. max 12 months/quarters) to keep schedule tables compact and readable. No markdown, no extra keys."
                )
                user_gantt = (
                    f"Extract 5–8 project delivery phases for this tender.\n"
                    f"Tender title: {title}\n"
                    f"Contract duration: {duration_str or 'not specified'}\n"
                    f"Time unit: {unit} (max {max_units} {unit})\n\n"
                    f"CONTEXT:\n{gantt_context[:6000]}\n\n"
                    f"Use this colour palette: #3b82f6 #10b981 #f59e0b #8b5cf6 #ef4444 #06b6d4 #f97316 #84cc16\n"
                    f"Even if context is limited, return a realistic delivery timeline inferred from the tender topic. Return JSON only."
                )

                gantt_result = {"unit": unit, "phases": []}
                try:
                    # Questionnaire bids answer the buyer's questions only; a timeline inferred from the title
                    # would add a "Technical Methodology" section the buyer never asked for (fix plan G5).
                    if not q_mode:
                        gantt_result = call_deepseek_stage(
                            system=system_gantt,
                            user=user_gantt,
                            api_key=DEEPSEEK_API_KEY,
                            max_tokens=1200,
                            _provider=_ai_provider, _key=_ai_key, _model=_ai_model
                        )
                    if not gantt_result.get("phases"):
                        gantt_result = {"unit": unit, "phases": []}
                except Exception as gantt_err:
                    print("Stage 5 Gantt extraction failed:", gantt_err)
                    gantt_result = {"unit": unit, "phases": []}

                # 2.1: one deadline for a custom tender, shared with the Summary, Clarifications and the Pipeline
                _kept_deadline = None
                try:
                    from tender_app import tender_deadline as _tdl
                    _kept_deadline = _tdl.settle(get_db_connection, username, tender,
                                                 _tdl.from_stage1((stage1_result or {}).get("submission_deadline") if isinstance(stage1_result, dict) else None))
                except Exception as _e:
                    print("Proposal: deadline not kept:", _e)

                # Complete payload
                from tender_app.plain_words import plain_words as _plain_words
                proposal_data = {
                    "company": company,
                    "bid_company": bid_company,
                    "dissection": _plain_words(stage1_result),
                    "checklist": _plain_words(stage2_result),
                    "bid_response": stage3_result,
                    "clarifications": _plain_words(stage4_result),
                    "gantt": gantt_result,
                    "qa_report": qa_report,
                    "questionnaire_mode": q_mode,
                    "tender_closed": tender_closed,
                    "branding_rules": __import__("tender_app.bid_style", fromlist=["branding_rules"]).branding_rules(
                        (stage1_result or {}).get("format_requirements") if isinstance(stage1_result, dict) else {},
                        combined_tender_text[:200000]),
                    "bid_decision": bid_decision,
                    "key_people": _kp_result,
                    "stage_warnings": passed_stages,
                    "effective_deadline": effective_deadline.strftime("%d/%m/%Y") if effective_deadline else "",
                    "deadline_display": _deadline_display(stage1_result),
                    "tender_deadline": _kept_deadline,
                    "buyer_name": authority_name,
                    "writer_note": "\n".join(x for x in (
                        _provisional_note(q_mode, stage1_result if isinstance(stage1_result, dict) else {}),
                        _writer_note(bid_decision, passed_stages, stage1_result, tender_closed),
                        _admissions_note(_moved_gaps),
                        _clarification_gap_note(stage1_result, stage3_result)) if x),
                    "provisional_structure": not q_mode,
                    "needs_financial_upload": _needs_financials,
                    "price_schedules": _price_schedules,
                    "buyer_workbooks": _buyer_workbooks,
                    "buyer_templates": _buyer_templates,
                    "docs_used": doc_names,
                    "docs_unreadable": docs_failed,
                    "docs_cut": docs_cut,
                    "company_mixups": _mix.get("found", []),
                }

                # Save to database cache
                try:
                    conn = get_db_connection()
                    cursor = conn.cursor()
                    cursor.execute(
                        "INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                        (username, source, resource_id, clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK), company, files_json, prop_type, json.dumps(proposal_data))
                    )
                    conn.commit()
                    cursor.close()
                    conn.close()
                except Exception as db_err:
                    print("Failed to save proposal to history:", db_err)
                _gen_state["done"] = True
                _undelivered[_ukey] = time.time()  # cleared below once the browser has received the draft

                yield json.dumps({
                    "status": "complete",
                    "ok": True,
                    "proposal": proposal_data,
                    "docs_used": doc_names,
                    "docs_found": len(doc_names)
                }) + "\n"
                _undelivered.pop(_ukey, None)

            except GeneratorExit:
                # The browser dropped the connection ("network error") before the draft was finished: nothing was
                # delivered, so the credits come back. Without this the retry was charged a second time (release 5).
                if not _gen_state["done"]:
                    try:
                        from tender_app.credits import refund_credits
                        rconn = get_db_connection()
                        try:
                            refund_credits(rconn, username, CREDIT_COST_PROPOSAL, "refund_proposal_disconnect")
                        finally:
                            rconn.close()
                    except Exception as refund_err:
                        print("Proposal refund after disconnect failed:", refund_err)
                raise
            except Exception as e:
                import traceback
                print("ERROR in bid pipeline:")
                traceback.print_exc()
                # The credits were taken before the stream started and this response is a 200, so the
                # decorator's refund-on-5xx never runs: refund here (fix plan F1).
                refunded = False
                try:
                    from tender_app.credits import refund_credits
                    rconn = get_db_connection()
                    try:
                        refund_credits(rconn, username, CREDIT_COST_PROPOSAL, "refund_proposal")
                        refunded = True
                    finally:
                        rconn.close()
                except Exception as refund_err:
                    print("Proposal refund failed:", refund_err)
                from tender_app.plain_errors import plain_error
                yield json.dumps({"status": "error", "error": plain_error(e), "refunded": refunded}) + "\n"

        from flask import stream_with_context, copy_current_request_context
        from tender_app.stream_keepalive import keepalive
        # Client review 14 Dec: reading the documents can be silent for minutes and the gateway dropped the response
        # ("network error"); a ping line every 15 s keeps it open. The page skips lines it does not know.
        return Response(stream_with_context(keepalive(generate, every=float(os.environ.get("STREAM_PING_SEC", "15")),
                                                      wrap=copy_current_request_context)),
                        mimetype="application/x-ndjson", headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"})

    _BID_UPLOAD_MAX_FILES = 15
    _BID_UPLOAD_MAX_CHARS = 28_000_000        # base64 text of one file (about 20 MB)
    _BID_UPLOAD_MAX_TOTAL = 80_000_000        # all files of one tender

    @app.get("/api/bid-uploads")
    def api_bid_uploads_get():
        """Release 11: the buyer documents attached to one tender's bid, so a reopened bid has all of them."""
        username = session.get("username") or ""
        key = str(request.args.get("tender_key") or "")[:300]
        if not username or not key:
            return jsonify({"ok": False, "error": "A tender is required."}), 400
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT filename, content FROM bid_uploads WHERE username = %s AND tender_key = %s ORDER BY uploaded_at, filename",
                        (username, key))
            files = [{"filename": r[0], "content": r[1]} for r in cur.fetchall()]
            cur.close()
        finally:
            conn.close()
        return jsonify({"ok": True, "files": files})

    @app.put("/api/bid-uploads")
    def api_bid_uploads_put():
        """Replace the stored set for one tender with the files on screen (adds, keeps and removes in one call)."""
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        key = str(body.get("tender_key") or "")[:300]
        files = [f for f in (body.get("files") or []) if isinstance(f, dict) and str(f.get("filename") or "").strip()]
        if not username or not key:
            return jsonify({"ok": False, "error": "A tender is required."}), 400
        if "keep" in body and "files" not in body:
            # Live retest 16 Dec: the whole set (23 MB for 10 files) went in one request on every change and came back
            # 502. The page now sends each new file on its own (POST /api/bid-uploads/file) and here only the names to
            # keep: the stored files not named are removed, nothing is re-sent.
            keep = [str(n)[:300] for n in (body.get("keep") or []) if str(n or "").strip()]
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("DELETE FROM bid_uploads WHERE username = %s AND tender_key = %s AND NOT (filename = ANY(%s))",
                            (username, key, keep))
                removed = cur.rowcount
                cur.execute("SELECT COUNT(*) FROM bid_uploads WHERE username = %s AND tender_key = %s", (username, key))
                kept = int(cur.fetchone()[0])
                conn.commit()
                cur.close()
            finally:
                conn.close()
            return jsonify({"ok": True, "kept": kept, "removed": removed})
        if len(files) > _BID_UPLOAD_MAX_FILES:
            return jsonify({"ok": False, "error": f"At most {_BID_UPLOAD_MAX_FILES} files per tender."}), 400
        total = 0
        clean = {}
        for f in files:
            content = str(f.get("content") or "")
            if len(content) > _BID_UPLOAD_MAX_CHARS:
                return jsonify({"ok": False, "error": f"{f['filename']} is too large to keep (over about 20 MB)."}), 400
            total += len(content)
            clean[str(f["filename"])[:300]] = content
        if total > _BID_UPLOAD_MAX_TOTAL:
            return jsonify({"ok": False, "error": "These files are too large to keep together (over about 60 MB)."}), 400
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("DELETE FROM bid_uploads WHERE username = %s AND tender_key = %s", (username, key))
            for name, content in clean.items():
                if content:
                    cur.execute("INSERT INTO bid_uploads (username, tender_key, filename, content, size_bytes) VALUES (%s,%s,%s,%s,%s)",
                                (username, key, name, content, len(content) * 3 // 4))
            conn.commit()
            cur.close()
        finally:
            conn.close()
        return jsonify({"ok": True, "kept": len([c for c in clean.values() if c])})

    @app.post("/api/bid-uploads/file")
    def api_bid_uploads_file():
        """Keep one file of a tender's documents (added, or replaced under the same name). One file per request, so a
        large pack is never one huge request (live retest 16 Dec: 10 files, 23 MB, 502)."""
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        key = str(body.get("tender_key") or "")[:300]
        name = str(body.get("filename") or "").strip()[:300]
        content = str(body.get("content") or "")
        if not username or not key or not name or not content:
            return jsonify({"ok": False, "error": "A tender and a file are required."}), 400
        if len(content) > _BID_UPLOAD_MAX_CHARS:
            return jsonify({"ok": False, "error": f"{name} is too large to keep (over about 20 MB)."}), 400
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*), COALESCE(SUM(LENGTH(content)), 0) FROM bid_uploads "
                        "WHERE username = %s AND tender_key = %s AND filename <> %s", (username, key, name))
            others, other_chars = cur.fetchone()
            if int(others) + 1 > _BID_UPLOAD_MAX_FILES:
                cur.close()
                return jsonify({"ok": False, "error": f"At most {_BID_UPLOAD_MAX_FILES} files per tender."}), 400
            if int(other_chars) + len(content) > _BID_UPLOAD_MAX_TOTAL:
                cur.close()
                return jsonify({"ok": False, "error": "These files are too large to keep together (over about 60 MB)."}), 400
            cur.execute("DELETE FROM bid_uploads WHERE username = %s AND tender_key = %s AND filename = %s", (username, key, name))
            cur.execute("INSERT INTO bid_uploads (username, tender_key, filename, content, size_bytes) VALUES (%s,%s,%s,%s,%s)",
                        (username, key, name, content, len(content) * 3 // 4))
            conn.commit()
            cur.close()
        finally:
            conn.close()
        return jsonify({"ok": True, "kept": int(others) + 1})

    @app.get("/api/tender-qa-log")
    def api_tender_qa_log_get():
        """The clarification log the user pasted for one tender (the questions other bidders asked on the portal)."""
        from tender_app import tender_files
        username = session.get("username") or ""
        key = str(request.args.get("tender_key") or "")[:300]
        if not username or not key:
            return jsonify({"ok": False, "error": "A tender is required."}), 400
        return jsonify({"ok": True, "text": tender_files.load_qa(get_db_connection, username, key)})

    @app.get("/api/custom-tender/<path:resource_id>")
    def api_custom_tender_get(resource_id):
        """Clarification spec N1/N3/N4: a custom tender's saved details, and what it has to read (pasted text, files)."""
        from tender_app import custom_tender
        username = session.get("username") or ""
        if not username or not str(resource_id).startswith("custom-"):
            return jsonify({"ok": False, "error": "A custom tender is required."}), 400
        stored = custom_tender.load(get_db_connection, username, resource_id)
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            cur.execute("SELECT filename FROM bid_uploads WHERE username = %s AND tender_key = %s ORDER BY uploaded_at, filename",
                        (username, f"custom:{resource_id}"))
            files = [r[0] for r in cur.fetchall()]
            cur.close()
        finally:
            conn.close()
        from tender_app import tender_pack
        pasted = [d["name"] for d in tender_pack.pasted_documents(stored["text"])]
        return jsonify({"ok": True, "row": stored["row"], "text_chars": len(stored["text"]), "pasted": pasted, "files": files})

    @app.put("/api/custom-tender/<path:resource_id>")
    def api_custom_tender_put(resource_id):
        """Save a custom tender's details and pasted text the moment it is created (and whenever they change)."""
        from tender_app import custom_tender
        username = session.get("username") or ""
        body = request.get_json(silent=True) or {}
        if not username or not str(resource_id).startswith("custom-"):
            return jsonify({"ok": False, "error": "A custom tender is required."}), 400
        row = body.get("row") if isinstance(body.get("row"), dict) else {}
        custom_tender.save(get_db_connection, username, resource_id, row, str(body.get("text") or ""),
                           correction=bool(body.get("correction")))
        stored = custom_tender.load(get_db_connection, username, resource_id)["row"]
        if stored.get("submission_deadline"):
            # 8 Dec re-test T6: the Pipeline card shows the tender's own deadline (a corrected date showed 18 Dec there
            # and 20 Dec in History)
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                cur.execute("UPDATE pipeline SET submission_deadline = %s WHERE username = %s AND tender_key = %s "
                            "AND COALESCE(submission_deadline, '') <> %s",
                            (stored["submission_deadline"], username, f"custom:{resource_id}", stored["submission_deadline"]))
                conn.commit()
                cur.close()
            except Exception as e:
                print("custom tender: pipeline deadline not updated:", e)
            finally:
                conn.close()
        return jsonify({"ok": True, "row": stored})

    @app.post("/api/proposals/save")
    def api_save_proposal():
        username = session.get("username", "admin")
        body = request.get_json(silent=True) or {}
        tender_key = body.get("tender_key") or body.get("tender_id") or ""
        proposal_data = body.get("proposal") or body.get("proposal_data")
        if not tender_key or not proposal_data:
            return jsonify({"ok": False, "error": "Missing tender_key or proposal data"}), 400
        
        proposal_json = json.dumps(proposal_data) if not isinstance(proposal_data, str) else proposal_data
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO generated_proposals (username, tender_key, proposal_json, updated_at)
                VALUES (%s, %s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (username, tender_key) 
                DO UPDATE SET proposal_json = EXCLUDED.proposal_json, updated_at = CURRENT_TIMESTAMP
                """,
                (username, tender_key, proposal_json)
            )
            conn.commit()
            conn.close()
            return jsonify({"ok": True})
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.get("/api/proposals/latest")
    def api_get_latest_proposal():
        username = session.get("username", "admin")
        tender_key = request.args.get("tender_key", "").strip()
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            if tender_key:
                cursor.execute(
                    "SELECT tender_key, proposal_json, updated_at FROM generated_proposals WHERE username = %s AND tender_key = %s",
                    (username, tender_key)
                )
            else:
                cursor.execute(
                    "SELECT tender_key, proposal_json, updated_at FROM generated_proposals WHERE username = %s ORDER BY updated_at DESC LIMIT 1",
                    (username,)
                )
            row = cursor.fetchone()
            conn.close()
            if row:
                t_key, p_json, u_at = row[0], row[1], row[2]
                try:
                    p_data = json.loads(p_json)
                except Exception:
                    p_data = p_json
                if isinstance(p_data, dict):
                    from tender_app.bid_declarations import tidy_declarations
                    tidy_declarations(p_data.get("bid_response"), only_runaway=True)
                    # a draft saved before the company check: checked now against the company it was written for
                    try:
                        _pname = str(p_data.get("company") or "")
                        p_data = guard_saved_proposal(p_data, _other_companies(username, None, _pname),
                                                      str(p_data.get("bid_company") or _pname))
                    except Exception as _g_err:
                        print("Company check on saved draft failed:", _g_err)
                return jsonify({
                    "ok": True,
                    "tender_key": t_key,
                    "proposal": p_data,
                    "updated_at": str(u_at) if u_at else None
                })
            else:
                return jsonify({"ok": True, "proposal": None})
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.post("/api/download-covering-letter")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_covering_letter", get_db_connection)
    def api_download_covering_letter():
        import zipfile
        from datetime import datetime

        body = _clean_export_body(request.get_json(silent=True) or {})
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        covering_letter = body.get("covering_letter") or ""
        checklist = body.get("checklist") or []

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        title_esc = xml_escape(title)
        auth_esc = xml_escape(authority)
        date_str = xml_escape(datetime.now().strftime("%d/%m/%Y"))

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">')
        xml_content.append('  <w:body>')

        # Document Header
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="240"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:b/>')
        xml_content.append('          <w:sz w:val="36"/>')
        xml_content.append('          <w:color w:val="1E3A8A"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append('        <w:t>Tender Bid Submission Covering Letter</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Meta Info
        for label, val in [("Tender:", title_esc), ("Authority:", auth_esc), ("Date:", date_str)]:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="60"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:b/>')
            xml_content.append('          <w:sz w:val="20"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{label} </w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:sz w:val="20"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{val}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Divider
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr>')
        xml_content.append('        <w:spacing w:after="360"/>')
        xml_content.append('        <w:pBdr>')
        xml_content.append('          <w:bottom w:val="single" w:sz="12" w:space="4" w:color="3B82F6"/>')
        xml_content.append('        </w:pBdr>')
        xml_content.append('      </w:pPr>')
        xml_content.append('    </w:p>')

        # Covering Letter paragraphs
        paragraphs = covering_letter.split("\n")
        for p_text in paragraphs:
            trimmed = p_text.strip()
            if not trimmed:
                xml_content.append('    <w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>')
                continue

            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="120"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:sz w:val="22"/>') # 11pt
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(trimmed)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Section: Required Documents Checklist
        if checklist:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:before="360" w:after="120"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:b/>')
            xml_content.append('          <w:sz w:val="26"/>')
            xml_content.append('          <w:color w:val="1E3A8A"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append('        <w:t>Enclosed Documents Checklist</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

            # Table for Checklist
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')

            # Header Row
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("No.", "500"), ("Document Name", "2000"), ("Reference", "1000"), ("Status", "1500")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Data Rows
            for idx, item in enumerate(checklist):
                no = item.get("no") or str(idx + 1)
                name = item.get("name") or "Unnamed Document"
                ref = item.get("reference") or "—"
                mandatory = "Mandatory" if item.get("mandatory") else "Optional"

                xml_content.append('      <w:tr>')
                
                # Cells
                for val, is_bold in [(str(no), False), (name, True), (ref, False), (mandatory, False)]:
                    xml_content.append('        <w:tc>')
                    xml_content.append('          <w:p>')
                    xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append('            <w:r>')
                    xml_content.append('              <w:rPr>')
                    xml_content.append('                <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                    if is_bold:
                        xml_content.append('                <w:b/>')
                    xml_content.append('                <w:sz w:val="20"/>')
                    if val == "Mandatory":
                        xml_content.append('                <w:color w:val="B91C1C"/>') # Red text for mandatory
                    xml_content.append('              </w:rPr>')
                    xml_content.append(f'              <w:t>{xml_escape(val)}</w:t>')
                    xml_content.append('            </w:r>')
                    xml_content.append('          </w:p>')
                    xml_content.append('        </w:tc>')
                
                xml_content.append('      </w:tr>')

            xml_content.append('    </w:tbl>')

        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)

        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
                '  <Default Extension="xml" ContentType="application/xml"/>\n'
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
                '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
                '</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            z.writestr("word/document.xml", _apply_heading_styles(doc_xml))
            z.writestr("word/_rels/document.xml.rels", _STYLES_RELS_XML)
            z.writestr("word/styles.xml", _STYLES_XML)

        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="bid_covering_letter.docx",
        )

    @app.post("/api/download-financial-model")
    def api_download_financial_model():
        """The financial answer's model as .xlsx (fix plan M8): the buyer's published figures, every gap the answer
        left as an input cell, and a 10-year projection whose outcome is computed, not written. No AI call, no
        credits."""
        from tender_app.financial_model import build_model_xlsx, financial_answer
        body = request.get_json(silent=True) or {}
        bid_response = body.get("bid_response") if isinstance(body.get("bid_response"), dict) else {}
        dissection = body.get("dissection") if isinstance(body.get("dissection"), dict) else {}
        number, answer = financial_answer(bid_response)
        title = str(body.get("title") or "Tender")[:120]
        company = str(body.get("company_name") or "").strip() or "Your company"
        data = build_model_xlsx(title + (f" - question {number}" if number else ""), company, dissection, answer)
        safe = re.sub(r"[^A-Za-z0-9]+", "_", title).strip("_")[:50] or "tender"
        return send_file(io.BytesIO(data), as_attachment=True, download_name=f"{safe}_financial_model.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    def _no_charge_download() -> bool:
        """No download credits while the draft holds a failed section (release 7), or when a final export is refused."""
        try:
            from tender_app.bid_writer import failed_sections as _fs
            b = request.get_json(silent=True) or {}
            if _fs(b.get("bid_response") or {}):
                return True
        except Exception:  # noqa: BLE001
            pass
        return _final_export_refused()

    def _final_export_refused() -> bool:
        """True when this request asks for a final export that will be refused: then no credits are taken."""
        try:
            from tender_app.bid_writer import qa_gate as _g
            from tender_app.bid_release4 import rulings_list as _rl5
            from tender_app.bid_release5 import final_export_blockers as _fb
            b = request.get_json(silent=True) or {}
            if not b.get("final_export"):
                return False
            bid = b.get("bid_response") or {}
            qa = _g(bid, closed=bool(b.get("tender_closed")), rulings=_rl5(b.get("dissection_rulings") or {}))
            # 14 Dec: a final export refused for the sign-off list (SIGNOFF_REQUIRED) was still charged 3 credits
            return bool(_fb(bid, qa)) or bool(_signoff_open(b, bid, qa))
        except Exception:  # noqa: BLE001
            return False

    def _signoff_open(body: dict, bid: dict, qa: dict) -> list:
        """The sign-off items still unticked for a final export (release 8, F1). Empty when nothing blocks it."""
        if not (body.get("bid_key") and isinstance(body.get("dissection"), dict)):
            return []
        from tender_app.readiness import readiness as _readiness
        rd = _readiness(bid, body["dissection"], qa, closed=bool(body.get("tender_closed")), gate=True,
                        signoffs=_load_signoffs(session.get("username") or "", str(body.get("bid_key"))))
        if rd["limited"] or not rd["signoff_open"]:
            return []
        return [x for x in rd["signoff"] if not x["ticked"]]

    def _pdf_pair_key(b: dict) -> str:
        return f"{str(b.get('bid_key') or '')[:200]}|{str(b.get('title') or '')[:200]}"

    def _paired_pdf() -> bool:
        """True for the PDF half of "Download draft (Word + PDF)": the Word file of the same bid was just paid for."""
        try:
            b = request.get_json(silent=True) or {}
            if not b.get("paired") or b.get("final_export"):
                return False
            pair = session.get("tf_pdf_pair") or {}
            if pair.get("k") == _pdf_pair_key(b) and time.time() - float(pair.get("t") or 0) < 600:
                session.pop("tf_pdf_pair", None)
                return True
        except Exception:  # noqa: BLE001
            pass
        return False

    @app.post("/api/download-proposal-pdf")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_proposal", get_db_connection,
                     skip_if=lambda: _no_charge_download() or _paired_pdf())
    def api_download_proposal_pdf():
        """The bid as a PDF with a page count per section (QA scorecard N6). Same charge as a .docx download."""
        from datetime import datetime
        from tender_app.bid_pdf import build_pdf, text_to_html
        from tender_app.bid_writer import qa_gate as _qa_gate, SECTION_LABELS, word_count_label as _word_count_label
        from tender_app.bid_release4 import rulings_list as _rl
        import html as _html
        body = _clean_export_body(request.get_json(silent=True) or {})
        title = str(body.get("title") or "Tender bid")
        authority = str(body.get("authority") or "")
        company_name = str(body.get("company_name") or "").strip() or "[NEEDS INPUT: legal company name]"
        bid = body.get("bid_response") or {}
        rulings = _rl(body.get("dissection_rulings") or {})
        qa = _qa_gate(bid, closed=bool(body.get("tender_closed")), rulings=rulings)
        final_export = bool(body.get("final_export"))
        if final_export:
            from tender_app.bid_release5 import final_export_blockers as _fb5, scrub_internal as _scrub5, _each_text as _et5
            _blockers = _fb5(bid, qa)
            if _blockers:
                from tender_app.bid_release5 import export_block_payload as _ebp
                return jsonify(_ebp(bid, _blockers)), 409
            for _lbl, _obj, _k in _et5(bid):
                _obj[_k] = _scrub5(_obj[_k])
        e = _html.escape
        front = (f"<h1>{e(str(bid.get('document_title') or 'Tender bid response'))}</h1>"
                 f"<p>Prepared for: {e(authority)}</p><p>Prepared by: {e(company_name)}</p>"
                 f"<p>Date: {datetime.now().strftime('%d/%m/%Y')}</p>"
                 + ('<p class="note">DRAFT - NOT READY TO SUBMIT. Fix before you submit:</p>' + "".join(
                     f"<p>- {e(i['section'])}: {e(i['detail'])}</p>" for i in qa["issues"] if i["severity"] == "P0")
                    if not qa.get("passed", True) else ""))
        sections: list = []
        note = "" if final_export else str(body.get("writer_note") or "").strip()
        if note:
            sections.append({"label": "Bid writer's note (remove before submission)",
                             "html": "<h2>Bid writer's note (remove before submission)</h2>" + text_to_html(note)})
        cl = (bid.get("cover_letter") or {}).get("content") if isinstance(bid.get("cover_letter"), dict) else ""
        if cl:
            sections.append({"label": "Covering letter", "html": "<h2>Covering letter</h2>" + text_to_html(cl)})
        for idx, q in enumerate(bid.get("itt_question_responses") or []):
            if not isinstance(q, dict):
                continue
            num = q.get("question_number") or str(idx + 1)
            sections.append({
                "label": f"Question {num}", "page_limit": q.get("page_limit"),
                "html": f"<h2>Question {e(str(num))}</h2><p class=\"q\">{e(str(q.get('question_text') or ''))}</p>"
                        + text_to_html(str(q.get("response") or ""))
                        # The word count of each answer, in the draft and in the final export.
                        + ("" if not str(q.get("response") or "").strip()
                           else f'<p class="wc">{e(_word_count_label(q))}</p>')})
        for key, label in SECTION_LABELS[1:]:
            obj = bid.get(key)
            if isinstance(obj, dict) and str(obj.get("content") or "").strip():
                sections.append({"label": label, "html": f"<h2>{e(label)}</h2>" + text_to_html(obj["content"])})
        try:
            _pb, _pa = _brand_for(body)
            data, counts = build_pdf(title, sections, front, brand=_pb, anonymise=_pa)
        except Exception as ex:  # noqa: BLE001
            print("[pdf export] failed:", ex)
            return jsonify({"error": "Could not build the PDF. Download the .docx instead."}), 500
        safe = re.sub(r"[^A-Za-z0-9]+", "_", title).strip("_")[:50] or "tender"
        resp = send_file(io.BytesIO(data), as_attachment=True, download_name=f"{safe}_bid.pdf", mimetype="application/pdf")
        resp.headers["X-Page-Counts"] = json.dumps(counts)[:7000]
        resp.headers["Access-Control-Expose-Headers"] = "X-Page-Counts"
        return resp

    @app.post("/api/classify-bid-docs")
    def api_classify_bid_docs():
        """Which of the five expected buyer documents each uploaded file covers, from its content (QA scorecard N7).
        Free: no AI call, nothing stored. Body: {files: [{filename, content(base64)}]}."""
        import base64
        from tender_app.submission_pack import classify_doc_roles
        if not session.get("username"):
            return jsonify({"error": "Not authenticated"}), 401
        from tender_app.submission_pack import looks_financial
        from tender_app.bid_release5 import financial_question_weight, portal_hint, is_notice_only
        out = []
        fin_weight, has_fin, portal, excerpt, weights = 0, False, "", [], []
        from tender_app.bid_release5 import weighting_lines
        body = request.get_json(silent=True) or {}
        # v5 N8: files already kept for this tender are sent by name only and read here (the page sent the whole pack,
        # about 23 MB for 10 PDFs, before the fit check could start)
        kept = {}
        if body.get("tender_key"):
            from tender_app import tender_files as _tf
            names = {str((f or {}).get("filename") or "") for f in (body.get("files") or []) if not (f or {}).get("content")}
            if names:
                kept = {k["filename"]: k["content"] for k in _tf.load_files(get_db_connection, session["username"],
                                                                             str(body["tender_key"])[:300])
                        if k["filename"] in names}
        for f in (body.get("files") or [])[:12]:
            if not isinstance(f, dict):
                continue
            name = str(f.get("filename") or "file")
            try:
                text = _extract_bytes(base64.b64decode(f.get("content") or kept.get(name) or ""), name, max_chars=40000)
            except Exception:  # noqa: BLE001
                text = ""
            # R1 / pilot: what the box needs to know before credits are spent. A heavily weighted financial
            # question, whether the bidder's own financial file is attached, which portal the documents name, and
            # which files are too short to be a buyer document.
            is_fin = looks_financial(name, text)
            has_fin = has_fin or is_fin
            if not is_fin:
                fin_weight = max(fin_weight, financial_question_weight(text))
                portal = portal or portal_hint(text)
                if len(excerpt) < 4:
                    excerpt.append(text[:3000])
                w = weighting_lines(text, 1200)
                if w:
                    weights.append(f"EVALUATION WEIGHTING ({name}):\n{w}")
            out.append({"filename": f.get("filename"), "roles": classify_doc_roles(name, text),
                        "thin": is_notice_only(text), "financial": is_fin})
        return jsonify({"files": out, "financial_question_weight": fin_weight, "has_financial_file": has_fin,
                        "portal": portal, "excerpt": "\n\n".join(excerpt)[:9000], "weighting": "\n\n".join(weights)[:2500]})

    @app.post("/api/download-submission-pack")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_proposal", get_db_connection, skip_if=_no_charge_download)
    def api_download_submission_pack():
        """Separate technical and commercial offers as one zip (QA scorecard N3): a technical .docx with no prices and
        a commercial .xlsx built from the buyer's own price schedule (unit prices left for the bidder)."""
        from tender_app.submission_pack import build_technical_docx, build_commercial_xlsx, build_pack_zip
        from tender_app.bid_writer import SECTION_LABELS
        from tender_app.bid_release4 import rulings_list as _rl
        body = _clean_export_body(request.get_json(silent=True) or {})
        bid = body.get("bid_response") or {}
        title = str(body.get("title") or "Tender")
        company = str(body.get("company_name") or "").strip() or "[NEEDS INPUT: legal company name]"
        authority = str(body.get("authority") or "")
        sections = []
        cl = bid.get("cover_letter")
        if isinstance(cl, dict) and cl.get("content"):
            sections.append(("Covering letter", str(cl["content"])))
        for i, q in enumerate(bid.get("itt_question_responses") or []):
            if isinstance(q, dict):
                sections.append((f"Question {q.get('question_number') or i + 1}", str(q.get("response") or "")))
        for key, label in SECTION_LABELS[1:]:
            if key == "pricing_notes":
                continue  # commercial offer only
            obj = bid.get(key)
            if isinstance(obj, dict) and str(obj.get("content") or "").strip():
                sections.append((label, str(obj["content"])))
        vat_note = ""
        for r in _rl(body.get("dissection_rulings") or {}):
            if re.search(r"\bVAT\b", f"{r['topic']} {r['ruling']}"):
                vat_note = "VAT: " + r["ruling"][:240]
                break
        try:
            _tb, _ta = _brand_for(body)
            tech = build_technical_docx(title, company, authority, sections, brand=_tb, anonymise=_ta)
            from tender_app.bid_prices import unit_prices as _unit_prices
            _sch = body.get("price_schedules") or []
            _units = _unit_prices(_sch, body.get("prices") if isinstance(body.get("prices"), dict) else {}, str(body.get("price_text") or "")[:20000])
            comm = build_commercial_xlsx(title, company, _sch, vat_note, body.get("terms") or {}, units=_units)
        except Exception as ex:  # noqa: BLE001
            print("[submission pack] failed:", ex)
            return jsonify({"error": "Could not build the submission pack. Download the full .docx instead."}), 500
        readme = ("Technical offer (technical_offer.docx): no prices.\n"
                  "Commercial offer (commercial_offer.xlsx): the buyer's price schedule; enter unit prices in the yellow cells.\n"
                  "Submit them as separate files if the buyer requires separate technical and commercial offers.\n")
        files = {"technical_offer.docx": tech, "commercial_offer.xlsx": comm}
        from tender_app.submission_pack import fill_buyer_workbook
        import base64 as _b64
        for _i, _wbk in enumerate((body.get("buyer_workbooks") or [])[:3]):
            try:
                _name = re.sub(r"[^A-Za-z0-9._ -]+", "_", str(_wbk.get("filename") or f"buyer_price_workbook_{_i + 1}.xlsx"))
                files["completed_" + _name] = fill_buyer_workbook(_b64.b64decode(_wbk.get("content") or ""), company, body.get("terms") or {}, vat_note)
                readme += f"completed_{_name}: the buyer's own workbook, in the buyer's layout, with your name, line totals and a total row filled; enter unit prices in the yellow cells.\n"
            except Exception as ex:  # noqa: BLE001 - the rebuilt commercial_offer.xlsx is still in the pack
                print("[submission pack] could not complete the buyer's workbook:", ex)
        from tender_app.submission_pack import fill_buyer_template
        _answers = [(q.get("question_number"), q.get("response")) for q in (bid.get("itt_question_responses") or []) if isinstance(q, dict)]
        for _i, _tp in enumerate((body.get("buyer_templates") or [])[:4]):
            if not _answers:
                break
            try:
                _tname = re.sub(r"[^A-Za-z0-9._ -]+", "_", str(_tp.get("filename") or f"buyer_template_{_i + 1}.docx"))
                _tdata, _placed = fill_buyer_template(_b64.b64decode(_tp.get("content") or ""), _answers)
                if _placed:
                    files["answered_" + _tname] = _tdata
                    readme += f"answered_{_tname}: the buyer's own template with {_placed} answer(s) written under or beside the buyer's questions.\n"
            except Exception as ex:  # noqa: BLE001 - the technical offer still carries every answer
                print("[submission pack] could not fill the buyer's template:", ex)
        files["README.txt"] = readme
        data = build_pack_zip(files)
        safe = re.sub(r"[^A-Za-z0-9]+", "_", title).strip("_")[:50] or "tender"
        return send_file(io.BytesIO(data), as_attachment=True, download_name=f"{safe}_submission_pack.zip", mimetype="application/zip")

    @app.post("/api/download-proposal")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_proposal", get_db_connection, skip_if=_no_charge_download)
    def api_download_proposal():
        import zipfile
        import re
        from datetime import datetime

        body = _clean_export_body(request.get_json(silent=True) or {})
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        company_name = body.get("company_name") or "[NEEDS INPUT: legal company name]"
        if company_name.strip().lower() == "bidding company":
            company_name = "[NEEDS INPUT: legal company name]"
        bid_response = body.get("bid_response") or {}
        # Export QA gate (fix plan M10): a draft that fails a P0 check still downloads, but the document
        # says so on its first page and lists what to fix, so it cannot pass for a finished bid.
        from tender_app.bid_writer import qa_gate as _qa_gate, PLACEHOLDER_RE as _PH_RE
        from tender_app.bid_release4 import rulings_list as _export_rulings, group_placeholders as _group_ph, open_item as _open_item
        from tender_app.bid_release5 import (final_export_blockers as _final_blockers, scrub_internal as _scrub_internal,
                                             _each_text as _r5_each_text)
        export_qa =_qa_gate(bid_response, closed=bool(body.get("tender_closed")),
                             rulings=_export_rulings(body.get("dissection_rulings") or {}))
        # O1: a final export is the file that goes to the buyer. It is refused (and not charged) while anything is
        # still open, and it carries no writer's note, no draft page and no working appendices.
        final_export = bool(body.get("final_export"))
        if final_export:
            _blockers = _final_blockers(bid_response, export_qa)
            if _blockers:
                from tender_app.bid_release5 import export_block_payload as _ebp
                return jsonify(_ebp(bid_response, _blockers)), 409
            # Release 8 (F1): once nothing is open, the user signs off what only they can check, once per bid.
            _open_signoff = _signoff_open(body, bid_response, export_qa)
            if _open_signoff:
                return jsonify({"error": "Tick the sign-off list before the final export.", "code": "SIGNOFF_REQUIRED",
                                "signoff": _open_signoff}), 409
            # Text written before this release may still carry a production marker; the buyer must never see one.
            for _lbl, _obj, _k in _r5_each_text(bid_response):
                _obj[_k] = _scrub_internal(_obj[_k])
        checklist = body.get("checklist") or bid_response.get("checklist") or []
        clarifications = body.get("clarifications") or bid_response.get("clarification_questions") or bid_response.get("clarifications") or []
        methodology_diagram = body.get("methodology") or bid_response.get("methodology") or {}
        methodology_image_b64 = body.get("methodology_image_b64") or body.get("methodology_b64") or ""
        gantt_chart = body.get("gantt") or bid_response.get("gantt") or {}
        gantt_image_b64 = body.get("gantt_image_b64") or body.get("gantt_b64") or ""

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">')
        xml_content.append('  <w:body>')

        def add_heading(text, size=28, color="1E3A8A", space_before=240, space_after=120, style=None):
            from tender_app.docx_styles import heading_style_for
            xml_content.append('    <w:p>')
            xml_content.append(f'      <w:pPr><w:pStyle w:val="{heading_style_for(size, style)}"/><w:spacing w:before="{space_before}" w:after="{space_after}"/></w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr>')
            xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
            xml_content.append('          <w:b/>')
            xml_content.append(f'          <w:sz w:val="{size}"/>')
            xml_content.append(f'          <w:color w:val="{color}"/>')
            xml_content.append('        </w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(text)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        def add_paragraphs(text, size=22):
            if not text:
                return
            from tender_app.docx_markup import parse_blocks, table_xml, HEADING_SIZE
            for _blk in parse_blocks(text):
                if _blk[0] == "heading":
                    add_heading(_blk[2].replace("**", ""), size=HEADING_SIZE.get(_blk[1], 22), space_before=200, space_after=80, style="Heading3")
                    continue
                if _blk[0] == "table":
                    xml_content.extend(table_xml(_blk[1]))
                    continue
                line = _blk[1]
                trimmed = line.strip()
                if not trimmed:
                    xml_content.append('    <w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>')
                    continue
                
                is_bullet = trimmed.startswith(("* ", "- ", "• "))
                bullet_text = trimmed[2:] if is_bullet else trimmed
                
                # Release 11: a paragraph holding a fact from a past bid sits in a dashed box with its label (draft only:
                # a final export is refused while any [CONFIRM] remains).
                _reused = "from a past bid]" in bullet_text
                _bdr = ('<w:pBdr><w:top w:val="dashed" w:sz="8" w:space="4" w:color="B45309"/><w:left w:val="dashed" w:sz="8" w:space="4" w:color="B45309"/>'
                        '<w:bottom w:val="dashed" w:sz="8" w:space="4" w:color="B45309"/><w:right w:val="dashed" w:sz="8" w:space="4" w:color="B45309"/></w:pBdr>'
                        '<w:shd w:val="clear" w:color="auto" w:fill="FFFBEB"/>') if _reused else ""
                if _reused:
                    xml_content.append('    <w:p><w:pPr>' + _bdr + '<w:spacing w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>'
                                       '<w:b/><w:color w:val="B45309"/><w:sz w:val="18"/></w:rPr><w:t>Reused from a past bid: check each [CONFIRM] fact</w:t></w:r></w:p>')
                xml_content.append('    <w:p>')
                if is_bullet:
                    xml_content.append('      <w:pPr>' + _bdr + '<w:ind w:left="360"/><w:spacing w:after="120"/></w:pPr>')
                    xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr><w:t>• </w:t></w:r>')
                else:
                    xml_content.append('      <w:pPr>' + _bdr + '<w:spacing w:after="120"/></w:pPr>')
                
                parts = bullet_text.split("**")
                for idx, part in enumerate(parts):
                    if not part:
                        continue
                    is_bold = (idx % 2 == 1)
                    
                    # Split sub-part by placeholder brackets e.g. [Add ...] or [PLACEHOLDER: ...]
                    ph_chunks = re.split(r"(\[(?:PLACEHOLDER|NEEDS INPUT|CONFIRM|Add|Insert|Verify|Status)[^\]]*\])", part)
                    for chunk in ph_chunks:
                        if not chunk:
                            continue
                        is_ph = bool(re.match(r"^\[(?:PLACEHOLDER|NEEDS INPUT|CONFIRM|Add|Insert|Verify|Status)[^\]]*\]$", chunk, re.IGNORECASE))
                        xml_content.append('      <w:r>')
                        xml_content.append('        <w:rPr>')
                        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                        xml_content.append(f'          <w:sz w:val="{size}"/>')
                        if is_bold or is_ph:
                            xml_content.append('          <w:b/>')
                        if is_ph:
                            xml_content.append('          <w:highlight w:val="yellow"/>')
                            xml_content.append('          <w:color w:val="854D0E"/>')
                        xml_content.append('        </w:rPr>')
                        xml_content.append(f'        <w:t>{xml_escape(chunk)}</w:t>')
                        xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

        def add_page_break():
            xml_content.append('    <w:p>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:br w:type="page"/>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # ----------------------------------------------------
        # 1. Cover Page Title Block
        # ----------------------------------------------------
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="1200" w:after="120"/><w:jc w:val="center"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:b/>')
        xml_content.append('          <w:sz w:val="48"/>')
        xml_content.append('          <w:color w:val="1E3A8A"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append(f'        <w:t>{xml_escape(bid_response.get("document_title") or "Tender Bid Submission Response")}</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # O1: nothing in the downloaded document says how it was produced. The "review before submitting" warning
        # is shown in the app, never in the document body.
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="120" w:after="480"/><w:jc w:val="center"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:sz w:val="24"/>')
        xml_content.append('          <w:color w:val="64748B"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append('        <w:t>PROFESSIONAL PROPOSAL &amp; COMPLIANCE RESPONSE</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Authority and Bidding Company Info Block
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="600" w:after="120"/><w:jc w:val="center"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:sz w:val="22"/>')
        xml_content.append('          <w:color w:val="475569"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append(f'        <w:t>Prepared for: {xml_escape(authority)}</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="480"/><w:jc w:val="center"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:sz w:val="22"/>')
        xml_content.append('          <w:color w:val="475569"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append(f'        <w:t>Prepared by: {xml_escape(company_name)}</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Center Border Line separator
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr>')
        xml_content.append('        <w:spacing w:after="720"/>')
        xml_content.append('        <w:pBdr>')
        xml_content.append('          <w:bottom w:val="single" w:sz="18" w:space="8" w:color="3B82F6"/>')
        xml_content.append('        </w:pBdr>')
        xml_content.append('      </w:pPr>')
        xml_content.append('    </w:p>')

        # Date of submission
        date_str = datetime.now().strftime("%d/%m/%Y")
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="240"/><w:jc w:val="center"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr>')
        xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
        xml_content.append('          <w:sz w:val="20"/>')
        xml_content.append('          <w:italic/>')
        xml_content.append('          <w:color w:val="94A3B8"/>')
        xml_content.append('        </w:rPr>')
        xml_content.append(f'        <w:t>Date: {date_str}  |  Ref: {xml_escape(title[:30])}_BID_v1.0</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        add_page_break()

        # R2/R3/N5/N8: the bid writer's note: fit advice, dates already passed, the buyer's clarification route,
        # the deadline with its time zone and the dated actions. For the bidder, not the buyer.
        _writer_note_text = "" if final_export else str(body.get("writer_note") or "").strip()
        if _writer_note_text:
            # A shaded, bordered box so nobody mistakes the note for bid text when copying sections out (release 7 re-test).
            _box_ppr = ('<w:pPr><w:pBdr><w:top w:val="single" w:sz="12" w:space="6" w:color="B45309"/>'
                        '<w:left w:val="single" w:sz="12" w:space="6" w:color="B45309"/>'
                        '<w:bottom w:val="single" w:sz="12" w:space="6" w:color="B45309"/>'
                        '<w:right w:val="single" w:sz="12" w:space="6" w:color="B45309"/></w:pBdr>'
                        '<w:shd w:val="clear" w:color="auto" w:fill="FEF3C7"/><w:spacing w:after="60"/></w:pPr>')

            def _box_line(txt, bold=False, color="3F2A07", size=21):
                xml_content.append('    <w:p>' + _box_ppr + '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>'
                                   + ('<w:b/>' if bold else '') + f'<w:color w:val="{color}"/><w:sz w:val="{size}"/></w:rPr>'
                                   f'<w:t xml:space="preserve">{xml_escape(txt)}</w:t></w:r></w:p>')
            _box_line("DRAFT, INTERNAL, REMOVE BEFORE SUBMISSION", bold=True, color="B45309", size=24)
            _box_line("Bid writer's note. For the bidder, not the buyer.", bold=True)
            for _ln in _writer_note_text.splitlines():
                _ln = _ln.replace("**", "").rstrip()
                _box_line(_ln if _ln.strip() else " ", bold=bool(re.match(r"^(recommendation|decision)\b", _ln.strip(), re.I)))
            add_page_break()

        # ----------------------------------------------------
        # 2. Table of Contents
        # ----------------------------------------------------
        add_heading("Table of Contents", size=32)

        # Word dynamic field block
        xml_content.append('    <w:p>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:fldChar w:fldCharType="begin"/>')
        xml_content.append('      </w:r>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText>')
        xml_content.append('      </w:r>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:fldChar w:fldCharType="separate"/>')
        xml_content.append('      </w:r>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:fldChar w:fldCharType="end"/>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Visual Table of Contents Dot Leader List
        xml_content.append('    <w:p><w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/><w:b/><w:color w:val="475569"/></w:rPr><w:t>Proposal Contents Outline:</w:t></w:r></w:p>')

        # Only the sections this bid actually has, numbered in the order they are written. The buyer's
        # questions come straight after the covering letter: they are what gets scored (fix plan M5).
        _itt_all = bid_response.get("itt_question_responses") or []
        # When the buyer asks for case studies in appendices (EEF's RFP), the case-study and reference answers move out
        # of the numbered sections into an appendix (fix plan M13).
        _fmt_req = body.get("format_requirements") if isinstance(body.get("format_requirements"), dict) else {}
        _wants_appendix = bool(re.search(r"appendic", str(_fmt_req.get("case_studies_and_appendices") or ""), re.I))
        _appendix_re = re.compile(r"case stud|\breferences?\b", re.I)
        _appendix_qs = [q for q in _itt_all if _wants_appendix and isinstance(q, dict)
                        and _appendix_re.search(f"{q.get('question_number') or ''} {str(q.get('question_text') or '')[:80]}")]
        _itt_list = [q for q in _itt_all if q not in _appendix_qs]

        def _has(key):
            obj = bid_response.get(key) or {}
            return isinstance(obj, dict) and bool(str(obj.get("content") or "").strip())

        # A questionnaire bid (two or more buyer questions) gets a methodology section only when one was written;
        # a stored Gantt or diagram alone must not add a section the buyer did not ask for (fix plan G5).
        _questionnaire_bid = bool(body.get("questionnaire_mode") or bid_response.get("questionnaire_mode")
                                  or len(_itt_list) >= 2)
        _has_meth = (_has("technical_methodology") or (not _questionnaire_bid and (
                     bool(methodology_diagram and methodology_diagram.get("phases"))
                     or bool(methodology_image_b64) or bool(gantt_chart and gantt_chart.get("phases")))))
        _toc_names = []
        if _has("cover_letter"):
            _toc_names.append("Bid Submission Covering Letter")
        if _itt_list:
            _toc_names.append("Responses to the Buyer's Questions")
        for _k, _n in (("executive_summary", "Executive Summary"),
                       ("understanding_of_requirements", "Understanding of Requirements & Scope")):
            if _has(_k):
                _toc_names.append(_n)
        if _has_meth:
            _toc_names.append("Technical Methodology & Approach")
        for _k, _n in (("relevant_experience", "Relevant Experience & Case Studies"),
                       ("team_and_personnel", "Team, Resources & Key Personnel"),
                       ("quality_and_compliance", "Quality Assurance & Standards Compliance"),
                       ("social_value", "Social Value & Sustainability Commitments"),
                       ("pricing_notes", "Pricing Schedule & Commercial Commentary"),
                       ("declarations", "Declarations to Confirm")):
            if _has(_k):
                _toc_names.append(_n)
        # A final export carries only what the buyer reads: the working appendices (the bidder's checklist, the
        # questions still to ask and the to-do list) stay in the draft download.
        _case_appendix = "Appendix A: Case Studies and References" if final_export else "Appendix D: Case Studies and References"
        toc_items = [f"Section {i}: {n}" for i, n in enumerate(_toc_names, 1)] + ([] if final_export else [
            "Appendix A: Document Submission Checklist",
            "Appendix B: Clarification Questions",
            "Appendix C: Placeholder Summary (Human To-Do List)"
        ]) + ([_case_appendix] if _appendix_qs else [])

        for item in toc_items:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr>')
            xml_content.append('        <w:spacing w:after="60"/>')
            xml_content.append('        <w:tabs><w:tab w:val="right" w:leader="dot" w:pos="8500"/></w:tabs>')
            xml_content.append('      </w:pPr>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(item)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r>')
            xml_content.append('        <w:tab/>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        add_page_break()

        # ----------------------------------------------------
        # 3. Bid Response Sections (1 to 11)
        # ----------------------------------------------------
        
        _sec_counter = [0]

        def _sec_title(name):
            _sec_counter[0] += 1
            return f"Section {_sec_counter[0]}: {name}"

        if not export_qa.get("passed", True) and not final_export:
            add_heading("DRAFT - NOT READY TO SUBMIT", size=32, color="B91C1C")
            add_paragraphs("This draft failed the export checks below. Fix them before you submit:\n"
                           + "\n".join(f"- {i['section']}: {i['detail']}" for i in export_qa["issues"] if i["severity"] == "P0"))
            add_page_break()

        # Section 1: Covering Letter
        cover_letter = bid_response.get("cover_letter") or {}
        if cover_letter.get("content"):
            add_heading(_sec_title("Bid Submission Covering Letter"), size=32)
            add_paragraphs(cover_letter.get("content"))
            add_page_break()

        # Section 10: Specific Questionnaire Responses
        def _add_question_blocks(items):
            for idx, q_item in enumerate(items):
                q_num = q_item.get("question_number") or str(idx + 1)
                q_text = q_item.get("question_text") or "Tender Question"
                response_text = q_item.get("response") or ""

                xml_content.append('    <w:p>')
                xml_content.append('      <w:pPr><w:pStyle w:val="Heading2"/><w:spacing w:before="180" w:after="60"/></w:pPr>')
                xml_content.append('      <w:r>')
                xml_content.append('        <w:rPr>')
                xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                xml_content.append('          <w:b/>')
                xml_content.append('          <w:sz w:val="24"/>')
                xml_content.append('          <w:color w:val="1E3A8A"/>')
                xml_content.append('        </w:rPr>')
                xml_content.append(f'        <w:t>Question {xml_escape(q_num)}: </w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('      <w:r>')
                xml_content.append('        <w:rPr>')
                xml_content.append('          <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                xml_content.append('          <w:italic/>')
                xml_content.append('          <w:sz w:val="22"/>')
                xml_content.append('          <w:color w:val="475569"/>')
                xml_content.append('        </w:rPr>')
                xml_content.append(f'        <w:t>"{xml_escape(q_text)}"</w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

                add_paragraphs(response_text)
                # The word count of each answer, in the draft and in the final export (buyers often ask for it).
                if str(response_text).strip():
                    from tender_app.bid_writer import word_count_label as _wcl
                    _over = "over the limit" in _wcl(q_item)
                    xml_content.append('    <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="40" w:after="160"/></w:pPr>'
                                       '<w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:i/><w:sz w:val="18"/>'
                                       f'<w:color w:val="{"B91C1C" if _over else "64748B"}"/></w:rPr>'
                                       f'<w:t>{xml_escape(_wcl(q_item))}</w:t></w:r></w:p>')

        itt_responses = _itt_list
        if itt_responses:
            add_heading(_sec_title("Responses to the Buyer's Questions"), size=32)
            _add_question_blocks(itt_responses)
            add_page_break()

        # Section 2: Executive Summary
        exec_summary = bid_response.get("executive_summary") or {}
        if exec_summary.get("content"):
            add_heading(_sec_title("Executive Summary"), size=32)
            add_paragraphs(exec_summary.get("content"))
            add_page_break()

        # Section 3: Understanding of Requirements
        understanding = bid_response.get("understanding_of_requirements") or {}
        if understanding.get("content"):
            add_heading(_sec_title("Understanding of Requirements & Scope"), size=32)
            add_paragraphs(understanding.get("content"))
            add_page_break()

        # Section 4: Technical Methodology
        methodology = bid_response.get("technical_methodology") or {}
        has_meth_content = bool(methodology.get("content"))
        has_meth_diagram = bool(methodology_diagram and methodology_diagram.get("phases"))
        has_meth_img = bool(methodology_image_b64)
        has_gantt = bool(gantt_chart and gantt_chart.get("phases"))

        if _questionnaire_bid and not has_meth_content:
            has_meth_diagram = has_meth_img = has_gantt = False
        if has_meth_content or has_meth_diagram or has_meth_img or has_gantt:
            add_heading(_sec_title("Technical Methodology & Approach"), size=32)
            if has_meth_content:
                add_paragraphs(methodology.get("content"))

            # --- Embedded High-Res Methodology Diagram Image ---
            if has_meth_img:
                add_heading("Delivery Methodology Visual Framework", size=24, color="0F766E", space_before=180)
                xml_content.append('    <w:p>')
                xml_content.append('      <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="240"/></w:pPr>')
                xml_content.append('      <w:r>')
                xml_content.append('        <w:drawing>')
                xml_content.append('          <wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">')
                xml_content.append('            <wp:extent cx="5400000" cy="2700000"/>')
                xml_content.append('            <wp:effectExtent l="0" t="0" r="0" b="0"/>')
                xml_content.append('            <wp:docPr id="100" name="Methodology Diagram"/>')
                xml_content.append('            <wp:cNvGraphicFramePr>')
                xml_content.append('              <a:graphicOptions xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>')
                xml_content.append('            </wp:cNvGraphicFramePr>')
                xml_content.append('            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">')
                xml_content.append('              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">')
                xml_content.append('                <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">')
                xml_content.append('                  <pic:nvPicPr>')
                xml_content.append('                    <pic:cNvPr id="0" name="methodology_diagram.png"/>')
                xml_content.append('                    <pic:cNvPicPr/>')
                xml_content.append('                  </pic:nvPicPr>')
                xml_content.append('                  <pic:blipFill>')
                xml_content.append('                    <a:blip r:embed="rIdMethImg" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>')
                xml_content.append('                    <a:stretch><a:fillRect/></a:stretch>')
                xml_content.append('                  </pic:blipFill>')
                xml_content.append('                  <pic:spPr>')
                xml_content.append('                    <a:xfrm><a:off x="0" y="0"/><a:ext cx="5400000" cy="2700000"/></a:xfrm>')
                xml_content.append('                    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>')
                xml_content.append('                  </pic:spPr>')
                xml_content.append('                </pic:pic>')
                xml_content.append('              </a:graphicData>')
                xml_content.append('            </a:graphic>')
                xml_content.append('          </wp:inline>')
                xml_content.append('        </w:drawing>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

            # --- Embedded Methodology Diagram Data ---
            if has_meth_diagram:
                add_heading("Delivery Methodology Overview", size=24, color="0F766E", space_before=180)
                diagram_title = methodology_diagram.get("diagram_title") or "Delivery Framework"
                style_name = str(methodology_diagram.get("style") or "linear").replace("_", " ").title()
                xml_content.append('    <w:p>')
                xml_content.append('      <w:pPr><w:spacing w:after="120"/></w:pPr>')
                xml_content.append('      <w:r>')
                xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'        <w:t>Framework Style: {xml_escape(style_name)} | Diagram Title: {xml_escape(diagram_title)}</w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')
                
                # Render phases table
                xml_content.append('    <w:tbl>')
                xml_content.append('      <w:tblPr>')
                xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
                xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
                xml_content.append('        <w:tblBorders>')
                xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
                xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
                xml_content.append('        </w:tblBorders>')
                xml_content.append('      </w:tblPr>')
                
                # Header row
                xml_content.append('      <w:tr>')
                for th_name, w_val in [("Icon", "800"), ("Phase Label", "2200"), ("Description", "5000")]:
                    xml_content.append('        <w:tc>')
                    xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                    xml_content.append('          <w:p>')
                    xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append('            <w:r>')
                    xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                    xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                    xml_content.append('            </w:r>')
                    xml_content.append('          </w:p>')
                    xml_content.append('        </w:tc>')
                xml_content.append('      </w:tr>')
                
                # Data rows
                for phase in methodology_diagram.get("phases", []):
                    xml_content.append('      <w:tr>')
                    for val, w_val in [
                        (phase.get("icon") or "⚙️", "800"),
                        (phase.get("label") or "Phase", "2200"),
                        (phase.get("description") or "", "5000")
                    ]:
                        xml_content.append('        <w:tc>')
                        xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/></w:tcPr>')
                        xml_content.append('          <w:p>')
                        xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                        xml_content.append('            <w:r>')
                        xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                        xml_content.append(f'              <w:t>{xml_escape(val)}</w:t>')
                        xml_content.append('            </w:r>')
                        xml_content.append('          </w:p>')
                        xml_content.append('        </w:tc>')
                    xml_content.append('      </w:tr>')
                xml_content.append('    </w:tbl>')

            # --- Embedded Gantt Chart Image & Table ---
            has_gantt_img = bool(gantt_image_b64)
            if has_gantt_img:
                add_heading("Project Delivery Schedule Visual Diagram", size=24, color="0F766E", space_before=180)
                xml_content.append('    <w:p>')
                xml_content.append('      <w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="240"/></w:pPr>')
                xml_content.append('      <w:r>')
                xml_content.append('        <w:drawing>')
                xml_content.append('          <wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">')
                xml_content.append('            <wp:extent cx="5400000" cy="2700000"/>')
                xml_content.append('            <wp:effectExtent l="0" t="0" r="0" b="0"/>')
                xml_content.append('            <wp:docPr id="101" name="Gantt Chart Diagram"/>')
                xml_content.append('            <wp:cNvGraphicFramePr>')
                xml_content.append('              <a:graphicOptions xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>')
                xml_content.append('            </wp:cNvGraphicFramePr>')
                xml_content.append('            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">')
                xml_content.append('              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">')
                xml_content.append('                <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">')
                xml_content.append('                  <pic:nvPicPr>')
                xml_content.append('                    <pic:cNvPr id="0" name="gantt_chart.png"/>')
                xml_content.append('                    <pic:cNvPicPr/>')
                xml_content.append('                  </pic:nvPicPr>')
                xml_content.append('                  <pic:blipFill>')
                xml_content.append('                    <a:blip r:embed="rIdGanttImg" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>')
                xml_content.append('                    <a:stretch><a:fillRect/></a:stretch>')
                xml_content.append('                  </pic:blipFill>')
                xml_content.append('                  <pic:spPr>')
                xml_content.append('                    <a:xfrm><a:off x="0" y="0"/><a:ext cx="5400000" cy="2700000"/></a:xfrm>')
                xml_content.append('                    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>')
                xml_content.append('                  </pic:spPr>')
                xml_content.append('                </pic:pic>')
                xml_content.append('              </a:graphicData>')
                xml_content.append('            </a:graphic>')
                xml_content.append('          </wp:inline>')
                xml_content.append('        </w:drawing>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

            if has_gantt:
                add_heading("Project Delivery Timeline (Gantt Breakdown)", size=24, color="0F766E", space_before=180)
                unit = gantt_chart.get("unit") or "weeks"
                unit_abbr = "W" if "week" in unit.lower() else "M"
                
                phases_list = gantt_chart.get("phases", [])
                total_max_units = 6
                for phase in phases_list:
                    p_start = int(phase.get("start") or 1)
                    p_dur = int(phase.get("duration") or 1)
                    p_end = p_start + p_dur - 1
                    if p_end > total_max_units:
                        total_max_units = p_end

                num_cols = min(total_max_units, 12)
                col_buckets = []
                for c in range(1, num_cols + 1):
                    c_start = int(round((c - 1) * total_max_units / num_cols)) + 1
                    c_end = int(round(c * total_max_units / num_cols))
                    if c_end < c_start:
                        c_end = c_start
                    col_buckets.append((c_start, c_end))

                col_id_w = 400
                col_name_w = 2600
                col_info_w = 1300
                col_owner_w = 1100
                timeline_total_w = 3600
                col_unit_w = max(280, timeline_total_w // num_cols)

                xml_content.append('    <w:tbl>')
                xml_content.append('      <w:tblPr>')
                xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
                xml_content.append('        <w:tblW w:w="9000" w:type="dxa"/>')
                xml_content.append('        <w:tblBorders>')
                xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
                xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
                xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
                xml_content.append('        </w:tblBorders>')
                xml_content.append('      </w:tblPr>')
                xml_content.append('      <w:tblGrid>')
                xml_content.append(f'        <w:gridCol w:w="{col_id_w}"/>')
                xml_content.append(f'        <w:gridCol w:w="{col_name_w}"/>')
                xml_content.append(f'        <w:gridCol w:w="{col_info_w}"/>')
                xml_content.append(f'        <w:gridCol w:w="{col_owner_w}"/>')
                for _ in range(num_cols):
                    xml_content.append(f'        <w:gridCol w:w="{col_unit_w}"/>')
                xml_content.append('      </w:tblGrid>')

                # Header Row
                xml_content.append('      <w:tr>')
                xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_id_w}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>ID</w:t></w:r>')
                xml_content.append('          </w:p></w:tc>')
                
                xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_name_w}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>Phase / Milestone</w:t></w:r>')
                xml_content.append('          </w:p></w:tc>')
                
                xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_info_w}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>Timeline</w:t></w:r>')
                xml_content.append('          </w:p></w:tc>')
                
                xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_owner_w}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>Owner</w:t></w:r>')
                xml_content.append('          </w:p></w:tc>')
                
                for c_start, c_end in col_buckets:
                    col_hdr = f"{unit_abbr}{c_start}" if c_start == c_end else f"{unit_abbr}{c_start}-{c_end}"
                    xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_unit_w}" w:type="dxa"/><w:shd w:fill="E2E8F0"/></w:tcPr>')
                    xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr>')
                    xml_content.append(f'            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="16"/></w:rPr><w:t>{col_hdr}</w:t></w:r>')
                    xml_content.append('          </w:p></w:tc>')
                xml_content.append('      </w:tr>')

                # Data rows
                for idx, phase in enumerate(phases_list):
                    p_id = phase.get("id") or str(idx + 1)
                    p_lbl = phase.get("label") or "Task"
                    p_start = int(phase.get("start") or 1)
                    p_dur = int(phase.get("duration") or 1)
                    p_end = p_start + p_dur - 1
                    p_owner = phase.get("assignee") or "—"
                    is_ms = bool(phase.get("is_milestone"))
                    p_color_hex = str(phase.get("colour") or "3B82F6").replace("#", "")

                    if is_ms:
                        p_lbl_display = f"◆ [Milestone] {p_lbl}"
                        time_display = f"{unit_abbr}{p_start}"
                    else:
                        p_lbl_display = p_lbl
                        time_display = f"{unit_abbr}{p_start}-{p_end} ({p_dur} {unit})"

                    xml_content.append('      <w:tr>')
                    
                    xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_id_w}" w:type="dxa"/></w:tcPr>')
                    xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append(f'            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr><w:t>{xml_escape(p_id)}</w:t></w:r>')
                    xml_content.append('          </w:p></w:tc>')
                    
                    xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_name_w}" w:type="dxa"/></w:tcPr>')
                    xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append(f'            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr><w:t>{xml_escape(p_lbl_display)}</w:t></w:r>')
                    xml_content.append('          </w:p></w:tc>')
                    
                    xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_info_w}" w:type="dxa"/></w:tcPr>')
                    xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append(f'            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr><w:t>{xml_escape(time_display)}</w:t></w:r>')
                    xml_content.append('          </w:p></w:tc>')
                    
                    xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_owner_w}" w:type="dxa"/></w:tcPr>')
                    xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    xml_content.append(f'            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr><w:t>{xml_escape(p_owner)}</w:t></w:r>')
                    xml_content.append('          </w:p></w:tc>')

                    for c_start, c_end in col_buckets:
                        is_active = max(p_start, c_start) <= min(p_end, c_end)
                        if is_ms and (c_start <= p_start <= c_end):
                            xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_unit_w}" w:type="dxa"/><w:shd w:fill="F59E0B"/></w:tcPr>')
                            xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr>')
                            xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="18"/><w:color w:val="FFFFFF"/></w:rPr><w:t>◆</w:t></w:r>')
                            xml_content.append('          </w:p></w:tc>')
                        elif not is_ms and is_active:
                            xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_unit_w}" w:type="dxa"/><w:shd w:fill="{p_color_hex}"/></w:tcPr>')
                            xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr>')
                            xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="14"/><w:color w:val="FFFFFF"/></w:rPr><w:t>■</w:t></w:r>')
                            xml_content.append('          </w:p></w:tc>')
                        else:
                            xml_content.append(f'        <w:tc><w:tcPr><w:tcW w:w="{col_unit_w}" w:type="dxa"/></w:tcPr>')
                            xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                            xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="14"/></w:rPr><w:t></w:t></w:r>')
                            xml_content.append('          </w:p></w:tc>')

                    xml_content.append('      </w:tr>')
                xml_content.append('    </w:tbl>')
            
            add_page_break()


        # Section 5: Relevant Experience
        experience = bid_response.get("relevant_experience") or {}
        if experience.get("content"):
            add_heading(_sec_title("Relevant Experience & Case Studies"), size=32)
            add_paragraphs(experience.get("content"))
            add_page_break()

        # Section 6: Team & Key Personnel
        team = bid_response.get("team_and_personnel") or {}
        if team.get("content"):
            add_heading(_sec_title("Team, Resources & Key Personnel"), size=32)
            add_paragraphs(team.get("content"))
            add_page_break()

        # Section 7: Quality and Compliance
        quality = bid_response.get("quality_and_compliance") or {}
        if quality.get("content"):
            add_heading(_sec_title("Quality Assurance & Standards Compliance"), size=32)
            add_paragraphs(quality.get("content"))
            add_page_break()

        # Section 8: Social Value
        social = bid_response.get("social_value") or {}
        if social.get("content"):
            add_heading(_sec_title("Social Value & Sustainability Commitments"), size=32)
            add_paragraphs(social.get("content"))
            add_page_break()

        # Section 9: Pricing Notes
        pricing = bid_response.get("pricing_notes") or {}
        if pricing.get("content"):
            add_heading(_sec_title("Pricing Schedule & Commercial Commentary"), size=32)
            add_paragraphs(pricing.get("content"))
            add_page_break()

        # Section 11: Declarations
        declarations = bid_response.get("declarations") or {}
        if declarations.get("content"):
            add_heading(_sec_title("Declarations to Confirm"), size=32)
            add_paragraphs(declarations.get("content"))
            add_page_break()

        # ----------------------------------------------------
        # 4. Appendices (A, B, C)
        # ----------------------------------------------------
        # A final export drops the three working appendices: everything appended from here to the end of
        # Appendix C is cut again below.
        _working_appendix_start = len(xml_content)

        # Appendix A: Document Checklist
        add_heading("Appendix A: Document Submission Checklist", size=32)
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="180"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
        xml_content.append('        <w:t>The following checklist details the full set of required certificates, signed declarations, policy forms, and supporting information identified from the tender specifications:</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        if checklist:
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')
            xml_content.append('      <w:tblGrid>')
            xml_content.append('        <w:gridCol w:w="600"/>')
            xml_content.append('        <w:gridCol w:w="2200"/>')
            xml_content.append('        <w:gridCol w:w="1200"/>')
            xml_content.append('        <w:gridCol w:w="1200"/>')
            xml_content.append('        <w:gridCol w:w="2800"/>')
            xml_content.append('      </w:tblGrid>')

            # Header row (5 columns)
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("#", "600"), ("Document Name / Requirement", "2200"), ("Type", "1200"), ("Action / Status", "1200"), ("Clause Notes / Requirements", "2800")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Data rows
            for idx, item in enumerate(checklist):
                no = item.get("no") or str(idx + 1)
                name = item.get("name") or "Unnamed Document"
                type_flag = item.get("type") or "MANDATORY"
                status = item.get("status") or "To obtain"
                notes = item.get("notes") or "—"

                # Color coding status type
                type_color = "000000"
                if "MANDATORY" in str(type_flag).upper():
                    type_color = "B91C1C"
                elif "SCORED" in str(type_flag).upper():
                    type_color = "4338CA"
                from tender_app.plain_words import flag_label
                type_flag = flag_label(type_flag)

                xml_content.append('      <w:tr>')
                
                # Column 1: #
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(no)}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Column 2: Document
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(name)}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Column 3: Type
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/><w:color w:val="' + type_color + '"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(type_flag)}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Column 4: Status
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>⬜ {xml_escape(status)}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Column 5: Notes
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(notes)}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                xml_content.append('      </w:tr>')
            xml_content.append('    </w:tbl>')
        else:
            xml_content.append('    <w:p><w:r><w:t>No documents extracted for checklist.</w:t></w:r></w:p>')

        add_page_break()

        # Appendix B: Clarification Questions
        add_heading("Appendix B: Clarification Questions", size=32)
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="180"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
        xml_content.append('        <w:t>The following clarification questions should be submitted via the portal before the clarification deadline to resolve ambiguities or contradictions in the specifications:</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        if clarifications:
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')
            xml_content.append('      <w:tblGrid>')
            xml_content.append('        <w:gridCol w:w="500"/>')
            xml_content.append('        <w:gridCol w:w="900"/>')
            xml_content.append('        <w:gridCol w:w="1100"/>')
            xml_content.append('        <w:gridCol w:w="2800"/>')
            xml_content.append('        <w:gridCol w:w="2500"/>')
            xml_content.append('        <w:gridCol w:w="1200"/>')
            xml_content.append('      </w:tblGrid>')

            # Header row (6 columns)
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("#", "500"), ("Priority", "900"), ("Category", "1100"), ("Question", "2800"), ("Strategic Context / Impact", "2500"), ("Reference", "1200")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Data rows
            for idx, q in enumerate(clarifications):
                no = q.get("no") or str(idx + 1)
                prio = q.get("priority") or "MEDIUM"
                cat = q.get("category") or "General"
                q_text = q.get("question") or q.get("question_text") or q.get("clarification") or q.get("text") or q.get("issue") or ""
                reason = q.get("reason_for_asking") or q.get("priority_reason") or q.get("reason") or ""
                impact = q.get("impact_if_not_clarified") or q.get("bid_impact") or q.get("impact") or ""
                ref = q.get("ambiguity_source") or q.get("reference") or "—"

                # Priority Colors
                prio_color = "000000"
                prio_upper = str(prio).upper()
                if "CRITICAL" in prio_upper:
                    prio_color = "B91C1C"
                elif "HIGH" in prio_upper:
                    prio_color = "C2410C"
                elif "MEDIUM" in prio_upper:
                    prio_color = "2563EB"
                elif "LOW" in prio_upper:
                    prio_color = "166534"

                reason_part = f"Reason: {reason}" if reason else ""
                impact_part = f"Impact: {impact}" if impact else ""
                strat_val = "\n".join(filter(None, [reason_part, impact_part])) or "—"

                xml_content.append('      <w:tr>')
                
                # Cells with explicit column widths
                cells_data = [
                    (str(no), "000000", False, "500"),
                    (str(prio), prio_color, True, "900"),
                    (str(cat), "000000", False, "1100"),
                    (str(q_text), "1E3A8A", True, "2800"),
                    (strat_val, "000000", False, "2500"),
                    (str(ref), "475569", False, "1200")
                ]
                for val, color, is_bold, col_width in cells_data:
                    xml_content.append('        <w:tc>')
                    xml_content.append(f'          <w:tcPr><w:tcW w:w="{col_width}" w:type="dxa"/></w:tcPr>')
                    xml_content.append('          <w:p>')
                    xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    for part in val.split("\n"):
                        xml_content.append('            <w:r>')
                        xml_content.append('              <w:rPr>')
                        xml_content.append('                <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                        if is_bold:
                            xml_content.append('                <w:b/>')
                        xml_content.append('                <w:sz w:val="20"/>')
                        if color != "000000":
                            xml_content.append(f'                <w:color w:val="{color}"/>')
                        xml_content.append('              </w:rPr>')
                        xml_content.append(f'              <w:t>{xml_escape(part)}</w:t>')
                        xml_content.append('            </w:r>')
                    xml_content.append('          </w:p>')
                    xml_content.append('        </w:tc>')

                xml_content.append('      </w:tr>')
            xml_content.append('    </w:tbl>')
        else:
            xml_content.append('    <w:p><w:r><w:t>No clarification questions generated.</w:t></w:r></w:p>')

        add_page_break()

        # Appendix C: Placeholder Summary
        add_heading("Appendix C: Placeholder Summary (Human To-Do List)", size=32)
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:after="180"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
        xml_content.append('        <w:t>The following list highlights all company-specific details, CVs, case studies, or figures that require human input before the bid is submitted. Each one is in square brackets where it stands in the bid; they are listed here without brackets, so that a search for the brackets finds only what is still open:</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Scan generated content dynamically for unresolved placeholders
        placeholders_found = []
        placeholder_regex = _PH_RE  # same pattern the app and the QA gate count (fix plan G9)

        sections_to_scan = [
            ("Cover Letter", cover_letter.get("content", "")),
            ("Executive Summary", exec_summary.get("content", "")),
            ("Understanding of Requirements", understanding.get("content", "")),
            ("Technical Methodology", methodology.get("content", "")),
            ("Relevant Experience", experience.get("content", "")),
            ("Team & Personnel", team.get("content", "")),
            ("Quality & Compliance", quality.get("content", "")),
            ("Social Value", social.get("content", "")),
            ("Pricing Notes", pricing.get("content", "")),
            ("Declarations", declarations.get("content", ""))
        ]

        for idx, q_item in enumerate(itt_responses):
            q_num = q_item.get("question_number") or str(idx + 1)
            sections_to_scan.append((f"ITT Q{q_num}", q_item.get("response", "")))

        for sec_name, content in sections_to_scan:
            matches = placeholder_regex.findall(content)
            for m in matches:
                placeholders_found.append({"section": sec_name, **_open_item(m)})

        # Also scan Appendix A Checklist items marked as PLACEHOLDER_NEEDED or To obtain
        if checklist:
            for item in checklist:
                c_status = str(item.get("status") or "").upper()
                c_type = str(item.get("type") or "").upper()
                if "PLACEHOLDER" in c_status or "TO OBTAIN" in c_status or "NEEDED" in c_status:
                    doc_name = item.get("name") or "Required Document"
                    placeholders_found.append({
                        "section": "Appendix A: Submission Checklist",
                        "tag": doc_name,
                        "action": f"Obtain and attach required {c_type} document: '{doc_name}'"
                    })

        # R5: the same placeholder repeated across sections is listed once with a count and where it appears,
        # e.g. "[CONFIRM: partner name] x 31", so the to-do list is short enough to work through.
        placeholders_found = _group_ph(placeholders_found)

        if placeholders_found:
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')
            xml_content.append('      <w:tblGrid>')
            xml_content.append('        <w:gridCol w:w="500"/>')
            xml_content.append('        <w:gridCol w:w="2000"/>')
            xml_content.append('        <w:gridCol w:w="3000"/>')
            xml_content.append('        <w:gridCol w:w="3500"/>')
            xml_content.append('      </w:tblGrid>')

            # Table Header
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("Section Location", "2000"), ("What is open", "3000"), ("Action Required by Bidding Team", "4000")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Rows
            for p in placeholders_found:
                xml_content.append('      <w:tr>')
                
                # Location
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(p["section"])}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Tag
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:color w:val="C2410C"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(p["tag"])}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                # Action
                xml_content.append('        <w:tc>')
                xml_content.append('          <w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(p["action"])}</w:t>')
                xml_content.append('            </w:r></w:p>')
                xml_content.append('        </w:tc>')

                xml_content.append('      </w:tr>')
            xml_content.append('    </w:tbl>')
        else:
            xml_content.append('    <w:p><w:pPr><w:spacing w:after="120"/></w:pPr>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/><w:color w:val="166534"/><w:b/></w:rPr>')
            xml_content.append('        <w:t>✓ No unresolved placeholders detected in proposal draft. Ready to submit!</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        if final_export:
            del xml_content[_working_appendix_start:]
            # no trailing page break (an empty last page) when nothing follows the last section
            if not _appendix_qs and len(xml_content) >= 5 and 'w:br w:type="page"' in xml_content[-3]:
                del xml_content[-5:]

        # Appendix D: the case-study and reference answers, when the buyer wants case studies in appendices (M13)
        if _appendix_qs:
            if not final_export:
                add_page_break()
            add_heading(_case_appendix, size=32)
            _add_question_blocks(_appendix_qs)

        # Every page carries the tender title and date, and "Page X of Y" (fix plan M13: the EEF RFP requires both).
        xml_content.append('    <w:sectPr>')
        xml_content.append('      <w:headerReference w:type="default" r:id="rIdHdr1"/>')
        xml_content.append('      <w:footerReference w:type="default" r:id="rIdFtr1"/>')
        xml_content.append('      <w:pgSz w:w="11906" w:h="16838"/>')
        xml_content.append('      <w:pgMar w:top="1440" w:right="1260" w:bottom="1440" w:left="1260" w:header="567" w:footer="567" w:gutter="0"/>')
        xml_content.append('    </w:sectPr>')
        # Close XML
        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)
        # Release 8 (F3): the company's brand kit, when this bid has branding on. Loaded here from the saved kit, never
        # from the request, and applied at export time so switching it needs no regeneration.
        _brand = None
        if body.get("branding_enabled") is not False:
            try:
                from tender_app.brand_kit import load_kit as _load_kit, kit_exists as _kit_exists
                _bconn = get_db_connection()
                try:
                    _brand = _load_kit(_bconn, session.get("username", ""),
                                       int(body["profile_id"]) if str(body.get("profile_id") or "").isdigit() else 0)
                finally:
                    _bconn.close()
                if not _kit_exists(_brand):
                    _brand = None
            except Exception as _be:  # noqa: BLE001 - an unbranded file beats a failed download
                print("[brand kit] not applied:", _be)
                _brand = None
        _anon = bool(body.get("anonymise_answers"))
        if _brand:
            from tender_app.brand_kit import brand_document_xml as _brand_doc, cover_logo_paragraph as _cover_logo
            doc_xml = _brand_doc(doc_xml, _brand)
            if _brand.get("logo_b64") and _anon:
                doc_xml = doc_xml.replace("<w:body>", "<w:body>" + _cover_logo(_brand), 1) if "<w:body>" in doc_xml else doc_xml
        _hf_ns = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
                  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"')
        _hf_run = '<w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr>'
        _hdr_bits = [str(title or "").strip(), str(company_name or "").strip(), datetime.now().strftime("%d %B %Y")]
        _hdr_text = xml_escape(" | ".join(b for b in _hdr_bits if b))
        header_xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                      f'<w:hdr {_hf_ns}><w:p><w:pPr><w:jc w:val="right"/></w:pPr>'
                      f'<w:r>{_hf_run}<w:t xml:space="preserve">{_hdr_text}</w:t></w:r></w:p></w:hdr>')
        footer_xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                      f'<w:ftr {_hf_ns}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>'
                      f'<w:r>{_hf_run}<w:t xml:space="preserve">Page </w:t></w:r>'
                      f'<w:fldSimple w:instr=" PAGE "><w:r>{_hf_run}<w:t>1</w:t></w:r></w:fldSimple>'
                      f'<w:r>{_hf_run}<w:t xml:space="preserve"> of </w:t></w:r>'
                      f'<w:fldSimple w:instr=" NUMPAGES "><w:r>{_hf_run}<w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>')

        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            content_types_entries = [
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
                '  <Default Extension="xml" ContentType="application/xml"/>',
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            ]
            content_types_entries += [
                '  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>',
                '  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>',
            ]
            doc_rels_entries = [
                '  <Relationship Id="rIdHdr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
                '  <Relationship Id="rIdFtr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
            ]
            from tender_app.docx_styles import STYLES_XML, STYLES_CONTENT_TYPE, STYLES_REL
            content_types_entries.append(STYLES_CONTENT_TYPE)     # Heading 1-3 styles (Re-test 23 Nov, item 11)
            doc_rels_entries.append(STYLES_REL)
            z.writestr("word/styles.xml", STYLES_XML)
            if _brand:
                from tender_app.brand_kit import brand_header_footer as _brand_hf, header_rels as _brand_hrels
                header_xml, footer_xml, _hdr_logo = _brand_hf(header_xml, footer_xml, _brand, anonymise=_anon)
                if _brand.get("logo_b64"):
                    import base64 as _b64l
                    _logo_bytes = _b64l.b64decode(_brand["logo_b64"])
                    _lext = _brand["logo_ext"]
                    z.writestr("word/media/brand_logo." + _lext, _logo_bytes)
                    content_types_entries.append('  <Default Extension="%s" ContentType="image/%s"/>' % (_lext, _lext))
                    if _hdr_logo:
                        z.writestr("word/_rels/header1.xml.rels", _brand_hrels(_lext))
                    if _anon:
                        doc_rels_entries.append('  <Relationship Id="rIdBrandLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/brand_logo.%s"/>' % _lext)
            z.writestr("word/header1.xml", header_xml)
            z.writestr("word/footer1.xml", footer_xml)

            if methodology_image_b64:
                try:
                    import base64
                    clean_b64 = methodology_image_b64.split(",")[-1]
                    img_bytes = base64.b64decode(clean_b64)
                    z.writestr("word/media/methodology_diagram.png", img_bytes)
                    content_types_entries.append('  <Default Extension="png" ContentType="image/png"/>')
                    doc_rels_entries.append('  <Relationship Id="rIdMethImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/methodology_diagram.png"/>')
                except Exception as b64_err:
                    print("Failed to embed methodology diagram image into docx:", b64_err)

            if gantt_image_b64:
                try:
                    import base64
                    clean_g_b64 = gantt_image_b64.split(",")[-1]
                    g_img_bytes = base64.b64decode(clean_g_b64)
                    z.writestr("word/media/gantt_chart.png", g_img_bytes)
                    if 'Extension="png"' not in "".join(content_types_entries):
                        content_types_entries.append('  <Default Extension="png" ContentType="image/png"/>')
                    doc_rels_entries.append('  <Relationship Id="rIdGanttImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/gantt_chart.png"/>')
                except Exception as b64_g_err:
                    print("Failed to embed gantt chart image into docx:", b64_g_err)

            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                + "\n".join(dict.fromkeys(content_types_entries)) +      # a repeated Default breaks the package in Word
                '\n</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            if doc_rels_entries:
                z.writestr(
                    "word/_rels/document.xml.rels",
                    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                    + "\n".join(doc_rels_entries) +
                    '\n</Relationships>',
                )
            z.writestr("word/document.xml", doc_xml)

        out.seek(0)
        # "Download draft (Word + PDF)": the PDF of the same draft, asked for straight after this paid Word file, is not
        # charged again. One use, within 10 minutes, for this bid only.
        if body.get("with_pdf") and not final_export:
            session["tf_pdf_pair"] = {"k": _pdf_pair_key(body), "t": time.time()}
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="bid_full_proposal.docx",
        )

    @app.post("/api/download-dissection")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_dissection", get_db_connection)
    def api_download_dissection():
        import zipfile
        import io
        from datetime import datetime
        body = request.get_json(silent=True) or {}
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        d = body.get("dissection") or {}

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        title_esc = xml_escape(title)
        auth_esc = xml_escape(authority)
        date_str = datetime.now().strftime("%d/%m/%Y")

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">')
        xml_content.append('  <w:body>')

        # Heading
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="36"/><w:color w:val="1E3A8A"/></w:rPr>')
        xml_content.append(f'        <w:t>Tender Dissection &amp; Requirements Summary</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Meta info
        from tender_app.plain_words import stated
        _cv, _sd = d.get("contract_value") or {}, d.get("submission_deadline") or {}
        meta_items = [
            ("Tender Opportunity:", title),
            ("Contracting Authority:", authority),
            ("Date of Dissection:", date_str),
            ("Official Reference:", d.get("tender_reference", "—")),
            ("Procurement Type:", d.get("procurement_type", "—")),
            ("Estimated Value:", stated(_cv.get("estimated"), extra=_cv.get("currency"))),
            ("Contract Duration:", stated(d.get("contract_duration"))),
            ("Submission Deadline:", stated(_sd.get("date"), _sd.get("time"), extra=_sd.get("timezone")))
        ]
        for label, val in meta_items:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="60"/></w:pPr>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(label)} </w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(val)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Divider
        xml_content.append('    <w:p><w:pPr><w:spacing w:after="240"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="3B82F6"/></w:pBdr></w:pPr></w:p>')

        # Scope
        if d.get("scope_of_work"):
            xml_content.append('    <w:p><w:pPr><w:spacing w:before="180" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="24"/><w:color w:val="1E3A8A"/></w:rPr><w:t>Scope of Work Summary</w:t></w:r></w:p>')
            scope = d["scope_of_work"]
            summary = scope.get("summary") or ""
            for p_text in summary.split("\n"):
                if p_text.strip():
                    xml_content.append('    <w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
                    xml_content.append(f'      <w:t>{xml_escape(p_text.strip())}</w:t>')
                    xml_content.append('    </w:r></w:p>')
            
            key_delivs = scope.get("key_deliverables") or []
            if key_delivs:
                xml_content.append('    <w:p><w:pPr><w:spacing w:before="120" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/><w:color w:val="475569"/></w:rPr><w:t>Key Deliverables:</w:t></w:r></w:p>')
                for kd in key_delivs:
                    xml_content.append('    <w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="60"/></w:pPr>')
                    xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr><w:t>• </w:t></w:r>')
                    xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
                    xml_content.append(f'        <w:t>{xml_escape(kd)}</w:t>')
                    xml_content.append('      </w:r>')
                    xml_content.append('    </w:p>')

        # Eval Criteria
        eval_crit = d.get("evaluation_criteria") or []
        if eval_crit:
            xml_content.append('    <w:p><w:pPr><w:spacing w:before="180" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="24"/><w:color w:val="1E3A8A"/></w:rPr><w:t>Evaluation Criteria &amp; Weightings</w:t></w:r></w:p>')
            for ec in eval_crit:
                wp = ec.get("weighting_percent")
                weight_str = f"{wp}%" if wp else "Unstated weighting"
                xml_content.append('    <w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="60"/></w:pPr>')
                xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr><w:t>• </w:t></w:r>')
                xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="22"/></w:rPr>')
                xml_content.append(f'        <w:t>{xml_escape(ec.get("criterion", ""))} </w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/></w:rPr>')
                xml_content.append(f'        <w:t>({weight_str}) - Category: {xml_escape(ec.get("type", "—"))}</w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

        # Ambiguities
        ambig = d.get("ambiguities_detected") or []
        if ambig:
            xml_content.append('    <w:p><w:pPr><w:spacing w:before="180" w:after="60"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="24"/><w:color w:val="B91C1C"/></w:rPr><w:t>Identified Ambiguities &amp; Risks</w:t></w:r></w:p>')
            for a in ambig:
                xml_content.append('    <w:p><w:pPr><w:spacing w:after="60"/></w:pPr>')
                xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="22"/><w:color w:val="B91C1C"/></w:rPr>')
                xml_content.append(f'        <w:t>[{xml_escape(a.get("section", "General"))}] </w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="22"/><w:color w:val="991B1B"/></w:rPr>')
                xml_content.append(f'        <w:t>{xml_escape(a.get("issue", ""))}</w:t>')
                xml_content.append('      </w:r>')
                xml_content.append('    </w:p>')

        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
                '  <Default Extension="xml" ContentType="application/xml"/>\n'
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
                '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
                '</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            z.writestr("word/document.xml", _apply_heading_styles(doc_xml))
            z.writestr("word/_rels/document.xml.rels", _STYLES_RELS_XML)
            z.writestr("word/styles.xml", _STYLES_XML)
        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="bid_dissection_summary.docx"
        )

    @app.post("/api/download-checklist")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_checklist", get_db_connection)
    def api_download_checklist():
        import zipfile
        import io
        from datetime import datetime
        body = request.get_json(silent=True) or {}
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        checklist = body.get("checklist") or {}
        checklist_items = checklist.get("checklist_items") or []

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">')
        xml_content.append('  <w:body>')

        # Heading
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="36"/><w:color w:val="1E3A8A"/></w:rPr>')
        xml_content.append(f'        <w:t>Tender Bid Submission Checklist</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Meta info
        date_str = datetime.now().strftime("%d/%m/%Y")
        for label, val in [
            ("Tender Opportunity:", title),
            ("Contracting Authority:", authority),
            ("Export Date:", date_str)
        ]:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="60"/></w:pPr>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(label)} </w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(val)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Divider
        xml_content.append('    <w:p><w:pPr><w:spacing w:after="240"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="3B82F6"/></w:pBdr></w:pPr></w:p>')

        # Table
        if checklist_items:
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')

            # Header row
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("ID", "600"), ("Category", "1400"), ("Requirement Item Name", "2200"), ("Action Required", "3000"), ("Type", "1200"), ("Ref", "1600")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Rows
            for item in checklist_items:
                no = item.get("id") or "—"
                cat = item.get("category") or "—"
                name = item.get("item_name") or "Unnamed Item"
                action = item.get("action_required") or "—"
                type_flag = item.get("status_flag") or "MANDATORY"
                ref = item.get("tender_reference") or "—"
                notes = item.get("notes") or ""

                type_color = "000000"
                if "MANDATORY" in str(type_flag).upper() or "SIGN" in str(type_flag).upper():
                    type_color = "B91C1C"
                from tender_app.plain_words import flag_label
                type_flag = flag_label(type_flag)

                xml_content.append('      <w:tr>')
                
                # Cells
                for val, color, is_bold in [
                    (str(no), "000000", True),
                    (str(cat), "4338CA", True),
                    (str(name), "000000", True),
                    (f"{action}\nNote: {notes}" if notes else str(action), "000000", False),
                    (str(type_flag), type_color, True),
                    (str(ref), "475569", False)
                ]:
                    xml_content.append('        <w:tc>')
                    xml_content.append('          <w:p>')
                    xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    for part in val.split("\n"):
                        xml_content.append('            <w:r>')
                        xml_content.append('              <w:rPr>')
                        xml_content.append('                <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                        if is_bold:
                            xml_content.append('                <w:b/>')
                        xml_content.append('                <w:sz w:val="20"/>')
                        if color != "000000":
                            xml_content.append(f'                <w:color w:val="{color}"/>')
                        xml_content.append('              </w:rPr>')
                        xml_content.append(f'              <w:t>{xml_escape(part)}</w:t>')
                        xml_content.append('            </w:r>')
                    xml_content.append('          </w:p>')
                    xml_content.append('        </w:tc>')

                xml_content.append('      </w:tr>')
            xml_content.append('    </w:tbl>')
        else:
            xml_content.append('    <w:p><w:r><w:t>No checklist items generated.</w:t></w:r></w:p>')

        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
                '  <Default Extension="xml" ContentType="application/xml"/>\n'
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
                '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
                '</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            z.writestr("word/document.xml", _apply_heading_styles(doc_xml))
            z.writestr("word/_rels/document.xml.rels", _STYLES_RELS_XML)
            z.writestr("word/styles.xml", _STYLES_XML)
        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="bid_submission_checklist.docx"
        )

    @app.post("/api/download-clarifications")
    @require_credits(CREDIT_COST_AI_DOWNLOAD, "download_clarifications", get_db_connection)
    def api_download_clarifications():
        import zipfile
        import io
        from datetime import datetime
        body = request.get_json(silent=True) or {}
        title = body.get("title") or "Unknown Tender"
        authority = body.get("authority") or "Unknown Authority"
        c = body.get("clarifications") or {}
        questions = c.get("questions") or []
        notes = c.get("strategic_notes") or ""

        def xml_escape(text: Any) -> str:
            s = str(text or "")
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace('"', "&quot;")
                .replace("'", "&apos;")
            )

        xml_content = []
        xml_content.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
        xml_content.append('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">')
        xml_content.append('  <w:body>')

        # Heading
        xml_content.append('    <w:p>')
        xml_content.append('      <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>')
        xml_content.append('      <w:r>')
        xml_content.append('        <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="36"/><w:color w:val="1E3A8A"/></w:rPr>')
        xml_content.append(f'        <w:t>Tender Clarification Questions</w:t>')
        xml_content.append('      </w:r>')
        xml_content.append('    </w:p>')

        # Meta info
        date_str = datetime.now().strftime("%d/%m/%Y")
        for label, val in [
            ("Tender Opportunity:", title),
            ("Contracting Authority:", authority),
            ("Export Date:", date_str),
            ("Clarification Deadline:", c.get("clarification_deadline", "—")),
            ("Submission Method:", c.get("submission_method", "—"))
        ]:
            xml_content.append('    <w:p>')
            xml_content.append('      <w:pPr><w:spacing w:after="60"/></w:pPr>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(label)} </w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:sz w:val="20"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(val)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Divider
        xml_content.append('    <w:p><w:pPr><w:spacing w:after="240"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="3B82F6"/></w:pBdr></w:pPr></w:p>')

        # Strategic Note
        if notes:
            xml_content.append('    <w:p><w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/><w:color w:val="0F766E"/></w:rPr><w:t>Strategic Note: </w:t></w:r>')
            xml_content.append('      <w:r><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:italic/><w:sz w:val="20"/><w:color w:val="0D9488"/></w:rPr>')
            xml_content.append(f'        <w:t>{xml_escape(notes)}</w:t>')
            xml_content.append('      </w:r>')
            xml_content.append('    </w:p>')

        # Table
        if questions:
            xml_content.append('    <w:tbl>')
            xml_content.append('      <w:tblPr>')
            xml_content.append('        <w:tblStyle w:val="TableGrid"/>')
            xml_content.append('        <w:tblW w:w="5000" w:type="pct"/>')
            xml_content.append('        <w:tblBorders>')
            xml_content.append('          <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>')
            xml_content.append('          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>')
            xml_content.append('        </w:tblBorders>')
            xml_content.append('      </w:tblPr>')

            # Header row
            xml_content.append('      <w:tr>')
            for th_name, w_val in [("#", "500"), ("Priority", "900"), ("Category", "1100"), ("Suggested Question", "2800"), ("Reason / Impact", "2500"), ("Reference", "1200")]:
                xml_content.append('        <w:tc>')
                xml_content.append(f'          <w:tcPr><w:tcW w:w="{w_val}" w:type="dxa"/><w:shd w:fill="F1F5F9"/></w:tcPr>')
                xml_content.append('          <w:p>')
                xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                xml_content.append('            <w:r>')
                xml_content.append('              <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/><w:b/><w:sz w:val="20"/></w:rPr>')
                xml_content.append(f'              <w:t>{xml_escape(th_name)}</w:t>')
                xml_content.append('            </w:r>')
                xml_content.append('          </w:p>')
                xml_content.append('        </w:tc>')
            xml_content.append('      </w:tr>')

            # Rows
            for idx, q in enumerate(questions):
                no = q.get("id") or str(idx + 1)
                prio = q.get("priority") or "MEDIUM"
                cat = q.get("category") or "General"
                q_text = q.get("question") or ""
                reason = q.get("reason_for_asking") or ""
                impact = q.get("impact_if_not_clarified") or ""
                ref = q.get("ambiguity_source") or "—"

                prio_color = "000000"
                prio_upper = str(prio).upper()
                if "CRITICAL" in prio_upper:
                    prio_color = "B91C1C"
                elif "HIGH" in prio_upper:
                    prio_color = "C2410C"
                elif "MEDIUM" in prio_upper:
                    prio_color = "2563EB"

                xml_content.append('      <w:tr>')
                
                # Cells
                for val, color, is_bold in [
                    (str(no), "000000", False),
                    (str(prio), prio_color, True),
                    (str(cat), "000000", False),
                    (str(q_text), "1E3A8A", True),
                    (f"Reason: {reason}\nImpact: {impact}", "000000", False),
                    (str(ref), "475569", False)
                ]:
                    xml_content.append('        <w:tc>')
                    xml_content.append('          <w:p>')
                    xml_content.append('            <w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>')
                    for part in val.split("\n"):
                        xml_content.append('            <w:r>')
                        xml_content.append('              <w:rPr>')
                        xml_content.append('                <w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI"/>')
                        if is_bold:
                            xml_content.append('                <w:b/>')
                        xml_content.append('                <w:sz w:val="20"/>')
                        if color != "000000":
                            xml_content.append(f'                <w:color w:val="{color}"/>')
                        xml_content.append('              </w:rPr>')
                        xml_content.append(f'              <w:t>{xml_escape(part)}</w:t>')
                        xml_content.append('            </w:r>')
                    xml_content.append('          </w:p>')
                    xml_content.append('        </w:tc>')

                xml_content.append('      </w:tr>')
            xml_content.append('    </w:tbl>')
        else:
            xml_content.append('    <w:p><w:r><w:t>No clarification questions generated.</w:t></w:r></w:p>')

        xml_content.append('  </w:body>')
        xml_content.append('</w:document>')

        doc_xml = "\n".join(xml_content)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
                '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
                '  <Default Extension="xml" ContentType="application/xml"/>\n'
                '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
                '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
                '</Types>',
            )
            z.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
                '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n'
                '</Relationships>',
            )
            z.writestr("word/document.xml", _apply_heading_styles(doc_xml))
            z.writestr("word/_rels/document.xml.rels", _STYLES_RELS_XML)
            z.writestr("word/styles.xml", _STYLES_XML)
        out.seek(0)
        return send_file(
            out,
            mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            as_attachment=True,
            download_name="bid_clarifications.docx"
        )

    # ── Enrich a section of an existing generated bid response ──────────────
    @app.post("/api/enrich-proposal")
    @require_credits(CREDIT_COST_ENRICH, "enrich_proposal", get_db_connection)
    def api_enrich_proposal():
        """Re-generate a single section of an existing bid response with AI enrichment."""
        import base64

        body = request.get_json(silent=True) or {}
        section      = (body.get("section") or "").strip()       # e.g. "cover_letter"
        instructions = (body.get("instructions") or "").strip()  # user's free-text instructions
        tender       = body.get("tender") or {}
        company      = (body.get("company") or "").strip()
        enrich_files = body.get("enrich_files") or []            # list of {filename, content (b64)}
        uploaded_files  = body.get("files") or []
        company_files   = body.get("company_files") or []

        source       = tender.get("source", "")
        resource_id  = tender.get("resource_id", "")
        title        = tender.get("title", "Unknown tender")
        username     = session.get("username", "admin")

        # Load user documents by ID and append to company_files
        user_document_ids = body.get("user_document_ids") or []
        profile_id = body.get("profile_id")
        if user_document_ids:
            try:
                conn = get_db_connection()
                cursor = conn.cursor()
                for doc_id in user_document_ids:
                    if profile_id:
                        cursor.execute(
                            "SELECT filename, file_path FROM company_profile_documents WHERE id = %s AND profile_id = %s AND username = %s",
                            (doc_id, int(profile_id), username)
                        )
                    else:
                        cursor.execute(
                            "SELECT filename, file_path FROM user_documents WHERE id = %s AND username = %s",
                            (doc_id, username)
                        )
                    row = cursor.fetchone()
                    if row:
                        fname, file_path = row
                        if file_path and os.path.exists(file_path):
                            with open(file_path, "rb") as f_in:
                                file_data = f_in.read()
                                if not any(cf.get("filename") == fname for cf in company_files):
                                    company_files.append({
                                        "filename": fname,
                                        "content": base64.b64encode(file_data).decode("utf-8")
                                    })
                cursor.close()
                conn.close()
            except Exception as e:
                print("Failed to load user documents for enrichment:", e)

        lang         = (body.get("lang") or request.args.get("lang", "en")).strip().lower()
        prop_type    = f"proposal_{lang}" if lang != "en" else "proposal"

        # Allowed enrichable sections and their display names
        ENRICHABLE_SECTIONS = {
            "cover_letter":                  "Draft Bid Covering Letter",
            "executive_summary":             "Executive Summary",
            "understanding_of_requirements": "Understanding of Scope & Requirements",
            "technical_methodology":         "Technical Methodology",
            "social_value":                  "Social Value Commitments",
            "relevant_experience":           "Relevant Experience",
            "pricing_notes":                 "Pricing Schedule & Commercial Commentary",
        }
        ITT_SECTION_PREFIX = "itt_question_"  # e.g. "itt_question_0"

        is_itt = section.startswith(ITT_SECTION_PREFIX)
        if section not in ENRICHABLE_SECTIONS and not is_itt:
            return jsonify({"error": f"Unknown section: {section}"}), 400

        # ── 1. Load existing proposal from DB cache ──────────────────────────
        files_payload = {"files": uploaded_files, "company_files": company_files}
        files_json    = json.dumps(files_payload, sort_keys=True)

        existing_proposal = None
        record_id = None
        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(
                f"SELECT id, analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                (username, source, resource_id, company, prop_type)
            )
            row = cursor.fetchone()
            if not row:
                cursor.execute(
                    f"SELECT id, analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                    (username, source, resource_id, prop_type)
                )
                row = cursor.fetchone()
            cursor.close()
            conn.close()
            if row:
                record_id = row[0]
                existing_proposal = json.loads(row[1])
        except Exception as e:
            print("Failed to load proposal from cache for enrichment:", e)

        if not existing_proposal:
            return jsonify({"error": "No existing proposal found. Generate a bid response first."}), 404

        # ── 2. Extract current section text ──────────────────────────────────
        if is_itt:
            try:
                q_index = int(section[len(ITT_SECTION_PREFIX):])
            except ValueError:
                return jsonify({"error": "Invalid ITT question index."}), 400
            itt_questions = (existing_proposal.get("bid_response") or {}).get("itt_question_responses") or []
            if q_index < 0 or q_index >= len(itt_questions):
                return jsonify({"error": f"ITT question index {q_index} out of range."}), 400
            current_section_text  = itt_questions[q_index].get("response", "")
            section_display_name  = f"ITT Question {q_index + 1}: {itt_questions[q_index].get('question_text', '')[:100]}"
        else:
            bid_response_block   = existing_proposal.get("bid_response") or {}
            section_obj          = bid_response_block.get(section) or {}
            current_section_text = section_obj.get("content", "")
            section_display_name = ENRICHABLE_SECTIONS[section]

        # ── 3. Parse enrichment documents ────────────────────────────────────
        enrich_doc_text = ""
        for f in enrich_files:
            fname    = f.get("filename") or "enrichment_doc"
            b64_data = f.get("content")  or ""
            if b64_data:
                try:
                    from etenders_scraper.cft_documents import _extract_bytes
                    file_bytes = base64.b64decode(b64_data)
                    text = _extract_bytes(file_bytes, fname, max_chars=60000)
                    if text.strip():
                        enrich_doc_text += f"\n\n=== Enrichment Document: {fname} ===\n{text}"
                except Exception as ex:
                    enrich_doc_text += f"\n\n[Could not parse {fname}: {ex}]"

        # ── 4. Call DeepSeek to enrich the section ───────────────────────────
        system_prompt = (
            "You are a professional bid writer and tender specialist. "
            "Your task is to rewrite and improve a single section of an existing bid response "
            "based on the user's specific instructions. "
            "Return ONLY valid JSON in the exact schema: {\"enriched_content\": \"<full rewritten section text>\"} "
            "with no markdown fences, no extra keys."
        )
        user_prompt = (
            f"You are improving the following section of a bid response document:\n\n"
            f"SECTION: {section_display_name}\n"
            f"TENDER: {title}\n"
            f"COMPANY: {company or '[NEEDS INPUT: legal company name]'}\n\n"
            f"CURRENT SECTION TEXT:\n{current_section_text}\n\n"
            f"USER ENRICHMENT INSTRUCTIONS:\n"
            f"{instructions if instructions else 'Improve the quality, detail and persuasiveness of this section.'}"
        )
        if enrich_doc_text:
            user_prompt += f"\n\nADDITIONAL CONTEXT DOCUMENTS:{enrich_doc_text[:60000]}"
        user_prompt += (
            "\n\nIMPORTANT: Maintain the same approximate length or longer. "
            "Use [PLACEHOLDER: ...] tags for any company-specific details still to be filled in. "
            "Return ONLY valid JSON: {\"enriched_content\": \"<full new text>\"}"
        )

        try:
            # Shared dispatcher: honours the user's chosen provider / BYO key and repairs bad JSON.
            enriched_data = call_chat_json(system=system_prompt, user=user_prompt, max_tokens=4000, temperature=0.35)
            enriched_text = enriched_data.get("enriched_content", "")
            if not enriched_text:
                return jsonify({"error": "AI returned empty enriched content."}), 500
        except Exception as ai_err:
            print("Enrichment AI call failed:", ai_err)
            return jsonify({"error": f"AI enrichment failed: {str(ai_err)}"}), 500

        # ── 5. Patch the proposal with enriched content ───────────────────────
        if is_itt:
            existing_proposal["bid_response"]["itt_question_responses"][q_index]["response"]   = enriched_text
            existing_proposal["bid_response"]["itt_question_responses"][q_index]["word_count"] = len(enriched_text.split())
        else:
            if "bid_response" not in existing_proposal:
                existing_proposal["bid_response"] = {}
            if section not in existing_proposal["bid_response"]:
                existing_proposal["bid_response"][section] = {}
            existing_proposal["bid_response"][section]["content"]    = enriched_text
            existing_proposal["bid_response"][section]["word_count"] = len(enriched_text.split())

        # ── 6. Write updated proposal back to DB ─────────────────────────────
        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph     = "%s"
            if record_id is not None:
                cursor.execute(
                    f"DELETE FROM analyses WHERE id={ph}",
                    (record_id,)
                )
            else:
                cursor.execute(
                    f"DELETE FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph}",
                    (username, source, resource_id, company, prop_type)
                )
            cursor.execute(
                f"INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) "
                f"VALUES ({ph},{ph},{ph},{ph},{ph},{ph},{ph},{ph})",
                (username, source, resource_id, clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK), company, files_json, prop_type, json.dumps(existing_proposal))
            )
            conn.commit()
            cursor.close()
            conn.close()
        except Exception as db_err:
            print("Failed to save enriched proposal:", db_err)

        return jsonify({
            "ok": True,
            "section": section,
            "enriched_content": enriched_text,
            "proposal": existing_proposal,
        })

    # ── Extract Gantt phases from methodology text ───────────────────────────
    @app.post("/api/extract-gantt")
    @require_credits(CREDIT_COST_GANTT, "extract_gantt", get_db_connection)
    def api_extract_gantt():
        """Use AI to extract project phases from the bid's technical methodology section."""
        body        = request.get_json(silent=True) or {}
        tender      = body.get("tender") or {}
        company     = (body.get("company") or "").strip()
        source      = tender.get("source", "")
        resource_id = tender.get("resource_id", "")
        title       = tender.get("title", "Unknown tender")
        username    = session.get("username", "admin")
        lang        = (body.get("lang") or "en").strip().lower()
        prop_type   = f"proposal_{lang}" if lang != "en" else "proposal"
        unit_hint   = (body.get("unit") or "auto").strip().lower()

        # Load cached proposal
        existing_proposal = None
        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(
                f"SELECT analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                (username, source, resource_id, company, prop_type)
            )
            row = cursor.fetchone()
            if not row:
                cursor.execute(
                    f"SELECT analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                    (username, source, resource_id, prop_type)
                )
                row = cursor.fetchone()
            cursor.close()
            conn.close()
            if row:
                existing_proposal = json.loads(row[0])
        except Exception as e:
            print("extract-gantt: DB load failed:", e)

        if not existing_proposal:
            return jsonify({"error": "No existing proposal found."}), 404

        methodology_text = (
            (existing_proposal.get("bid_response") or {})
            .get("technical_methodology", {})
            .get("content", "")
        )
        if not methodology_text:
            return jsonify({"error": "No technical methodology content found in the proposal."}), 400

        dissection = existing_proposal.get("dissection") or {}
        duration_str = str(dissection.get("contract_duration", "")).strip()
        submission_deadline = (dissection.get("submission_deadline") or {}).get("date", "")

        # ── Robustly parse contract duration to a numeric value ──────────────
        import re as _re
        def _parse_duration(s):
            """Return (numeric_value, unit) from a free-text duration string."""
            s = s.lower()
            # Years first (convert to months)
            m = _re.search(r'(\d+(?:\.\d+)?)\s*year', s)
            if m:
                years = float(m.group(1))
                # Check for extension months
                ext = _re.search(r'extend.*?(\d+)\s*month', s)
                ext_m = int(ext.group(1)) if ext else 0
                return int(years * 12) + ext_m, "months"
            # Months
            m = _re.search(r'(\d+)\s*month', s)
            if m:
                return int(m.group(1)), "months"
            # Weeks
            m = _re.search(r'(\d+)\s*week', s)
            if m:
                return int(m.group(1)), "weeks"
            return None, None

        parsed_duration, parsed_unit = _parse_duration(duration_str)

        if unit_hint in ("weeks", "months"):
            unit = unit_hint
        elif parsed_unit:
            unit = parsed_unit
        elif any(w in duration_str.lower() for w in ["year", "month", "12", "24", "36", "48", "60"]):
            unit = "months"
        else:
            unit = "weeks"

        # Set max_units from parsed duration, or sensible defaults
        if parsed_duration and parsed_unit == unit:
            max_units = parsed_duration
        elif parsed_duration and parsed_unit == "months" and unit == "weeks":
            max_units = parsed_duration * 4
        else:
            max_units = 12 if unit == "months" else 16

        # Estimate contract start date (~4-6 weeks after submission deadline = award period)
        contract_start_note = ""
        if submission_deadline:
            contract_start_note = (
                f"Submission deadline: {submission_deadline}. "
                f"Assume contract start is approximately 4-6 weeks after submission deadline (award period). "
            )

        system_prompt = (
            "You are a senior project planning expert with 15 years of UK public sector procurement experience. "
            f"Extract a detailed, accurate project delivery timeline. Use {unit} as the time unit. "
            "CRITICAL RULES:\n"
            "1. Phases must be SEQUENTIAL with no gaps — each phase start = previous phase start + previous phase duration\n"
            "2. Phase 1 always starts at start=1\n"
            f"3. Total timeline must fit within {max_units} {unit}\n"
            "4. Duration must reflect real effort (not all phases equal length)\n"
            "5. Return ONLY valid JSON — no markdown, no extra keys:\n"
            '{"unit":"' + unit + f'","total_{unit}":{max_units},"phases":['
            '{"id":1,"label":"Phase Name","start":1,"duration":2,"assignee":"Role","colour":"#3b82f6","is_milestone":false}]}}'
        )
        user_prompt = (
            f"Tender: {title}\n"
            f"Contract duration: {duration_str or 'not specified'} → use {max_units} {unit} total\n"
            f"{contract_start_note}"
            f"Time unit: {unit}\n\n"
            f"TECHNICAL METHODOLOGY:\n{methodology_text[:8000]}\n\n"
            f"Extract 5-8 realistic delivery phases. Each phase MUST start immediately after the previous ends. "
            f"Use this colour palette (vary colours): #3b82f6 #10b981 #f59e0b #8b5cf6 #ef4444 #06b6d4 #f97316 #84cc16\n"
            f"Return JSON only."
        )

        try:
            gantt_data = call_chat_json(system=system_prompt, user=user_prompt, max_tokens=1500, temperature=0.1)
            phases = gantt_data.get("phases", [])
            gantt_unit = gantt_data.get("unit", unit)
            if not phases:
                return jsonify({"error": "AI returned no phases."}), 500

            # Validate and auto-fix sequential ordering
            cursor_pos = 1
            for p in phases:
                p["start"] = cursor_pos
                p["duration"] = max(1, int(p.get("duration") or 1))
                cursor_pos += p["duration"]

        except Exception as e:
            print("extract-gantt AI error:", e)
            return jsonify({"error": f"AI extraction failed: {e}"}), 500

        # Save gantt to proposal cache
        gantt_payload = {
            "unit": gantt_unit,
            "phases": phases,
            "total_units": max_units,
            "contract_duration_str": duration_str,
            "submission_deadline": submission_deadline,
        }
        existing_proposal["gantt"] = gantt_payload
        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(
                f"UPDATE analyses SET analysis_json={ph} WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph}",
                (json.dumps(existing_proposal), username, source, resource_id, company, prop_type)
            )
            conn.commit()
            cursor.close()
            conn.close()
        except Exception as e:
            print("extract-gantt: DB save failed:", e)

        return jsonify({
            "ok": True,
            "unit": gantt_unit,
            "phases": phases,
            "total_units": max_units,
            "contract_duration_str": duration_str,
            "submission_deadline": submission_deadline,
        })

    # ── Save edited Gantt phases (free — no AI call) ─────────────────────────
    @app.post("/api/save-gantt")
    def api_save_gantt():
        """Persist user-edited Gantt JSON back to DB. No credits consumed."""
        if not session.get("username"):
            return jsonify({"error": "Not authenticated"}), 401

        body        = request.get_json(silent=True) or {}
        tender      = body.get("tender") or {}
        company     = (body.get("company") or "").strip()
        source      = tender.get("source", "")
        resource_id = tender.get("resource_id", "")
        username    = session.get("username", "admin")
        lang        = (body.get("lang") or "en").strip().lower()
        prop_type   = f"proposal_{lang}" if lang != "en" else "proposal"
        phases      = body.get("phases") or []
        unit        = (body.get("unit") or "weeks").strip()

        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(
                f"SELECT id, analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                (username, source, resource_id, company, prop_type)
            )
            row = cursor.fetchone()
            if not row:
                cursor.execute(
                    f"SELECT id, analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                    (username, source, resource_id, prop_type)
                )
                row = cursor.fetchone()
            if not row:
                cursor.close()
                conn.close()
                return jsonify({"error": "No cached proposal found."}), 404
            record_id = row[0]
            proposal = json.loads(row[1])
            proposal["gantt"] = {"unit": unit, "phases": phases}
            cursor.execute(
                f"UPDATE analyses SET analysis_json={ph} WHERE id={ph}",
                (json.dumps(proposal), record_id)
            )
            conn.commit()
            cursor.close()
            conn.close()
        except Exception as e:
            print("save-gantt DB error:", e)
            return jsonify({"error": str(e)}), 500

        return jsonify({"ok": True})

    # ── AI Methodology Diagram Generator ─────────────────────────────────────
    @app.post("/api/generate-methodology")
    @require_credits(CREDIT_COST_METHODOLOGY, "generate_methodology", get_db_connection)
    def api_generate_methodology():
        """Use DeepSeek to analyse the bid methodology and produce a tailored diagram.

        Returns: { ok, style, title, phases:[{label, icon, colour, description}] }
        """
        body        = request.get_json(silent=True) or {}
        tender      = body.get("tender") or {}
        company     = (body.get("company") or "").strip()
        source      = tender.get("source", "")
        resource_id = tender.get("resource_id", "")
        title       = tender.get("title", "Unknown tender")
        username    = session.get("username", "admin")
        lang        = (body.get("lang") or "en").strip().lower()
        prop_type   = f"proposal_{lang}" if lang != "en" else "proposal"
        forced_style = (body.get("forced_style") or "").strip()

        # Load cached proposal for methodology text
        existing_proposal = None
        try:
            conn   = get_db_connection()
            cursor = conn.cursor()
            ph = "%s"
            cursor.execute(
                f"SELECT analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND company={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                (username, source, resource_id, company, prop_type)
            )
            row = cursor.fetchone()
            if not row:
                cursor.execute(
                    f"SELECT analysis_json FROM analyses WHERE username={ph} AND source={ph} AND resource_id={ph} AND type={ph} ORDER BY id DESC LIMIT 1",
                    (username, source, resource_id, prop_type)
                )
                row = cursor.fetchone()
            cursor.close()
            conn.close()
            if row:
                existing_proposal = json.loads(row[0])
        except Exception as e:
            print("generate-methodology: DB load failed:", e)

        if not existing_proposal:
            return jsonify({"error": "No existing proposal found."}), 404

        methodology_text = (
            (existing_proposal.get("bid_response") or {})
            .get("technical_methodology", {})
            .get("content", "")
        )
        scope_summary = (
            (existing_proposal.get("dissection") or {})
            .get("scope_of_work", {})
            .get("summary", "")
        )
        if not methodology_text:
            return jsonify({"error": "No technical methodology content found in the proposal."}), 400

        system_prompt = (
            "You are an expert bid writer and project delivery specialist with 15 years experience in UK/Ireland public sector procurement. "
            + (f"The user has SPECIFICALLY REQUESTED the '{forced_style}' delivery framework — you MUST use this framework. " if forced_style else
               "Analyse the provided tender methodology text and determine the SINGLE best delivery framework. ")
            + "Available frameworks: 'agile' (iterative sprints), 'waterfall' (sequential gates), 'linear' (step-by-step flow), "
            "'pdca' (Plan-Do-Check-Act spiral), 'prince2' (structured stage gates), 'hub_spoke' (central hub with branches), "
            "'vmodel' (test-driven V shape), 'mindmap' (radial/mind map structure). "
            "Extract 4–8 key delivery phases/stages that match the actual methodology described. "
            "Return ONLY valid JSON: "
            '{"style":"linear","diagram_title":"string (10 words max)","phases":['
            '{"label":"string (3 words max)","icon":"single emoji","colour":"hex colour","description":"string (8 words max)"}]}'
            " Use a visually distinct colour palette. No markdown, no extra keys."
        )
        user_prompt = (
            f"Tender: {title}\n"
            f"Scope summary: {scope_summary[:500] if scope_summary else 'Not provided'}\n\n"
            f"TECHNICAL METHODOLOGY:\n{methodology_text[:6000]}\n\n"
            "Analyse the above and return the best framework + phases as JSON."
        )

        try:
            meth_data = call_chat_json(system=system_prompt, user=user_prompt, max_tokens=800, temperature=0.2)
            phases = meth_data.get("phases", [])
            if not phases:
                return jsonify({"error": "AI returned no phases."}), 500
            return jsonify({
                "ok": True,
                "style":         meth_data.get("style", "linear"),
                "diagram_title": meth_data.get("diagram_title", "Delivery Methodology"),
                "phases":        phases
            })
        except Exception as e:
            print("generate-methodology AI error:", e)
            return jsonify({"error": f"AI generation failed: {e}"}), 500

    if ENABLE_EMAIL_SCHEDULER:
        try:
            init_email_scheduler(get_db_connection, interval_minutes=60)
        except Exception as _ex_sched:
            print("Failed to start email scheduler:", _ex_sched)

    return app





def _extract_required_fields(html: str) -> dict[str, str]:
    """Parse detail page using the canonical parser, then keep only the fields we expose."""
    all_fields = parse_detail_fields(html)

    # Always include every DETAIL_KEY (blank string if absent) so the
    # frontend/export always gets a consistent set of keys.
    result: dict[str, str] = {}
    for key in DETAIL_KEYS:
        result[key] = str(all_fields.get(key) or "")

    # Also carry through a few extra keys the canonical parser may produce
    # under different names (aliases used in fields.py).
    for src, dst in (
        ("name_of_contracting_authority", "contracting_authority"),
        ("time_limit_for_receipt_of_tenders_or_requests_to_participate", "submission_deadline"),
    ):
        if all_fields.get(src) and not result.get(dst):
            result[dst] = str(all_fields[src])

    return result





if __name__ == "__main__":
    import os
    app = create_app()
    port = int(os.environ.get("PORT", 8092))
    print("Multi-portal tender search API v", API_VERSION)
    print("Sources:", ", ".join(SOURCES.keys()))
    print(f"Serving on http://0.0.0.0:{port}  (run: python server.py)")
    # Flask's own app.run() is single-threaded (its startup banner says as much: "do not use in
    # a production deployment") -- it can only handle one HTTP request at a time, which let a
    # slower poll response for a progressive search arrive and render after a newer one already
    # had, silently leaving a stale result on screen with no error. waitress (already a dependency)
    # serves on one process but multiple threads, so _JOBS/SEARCH_CACHE/_JOB_BY_CACHE_KEY -- all
    # plain in-memory dicts -- keep working exactly as before; a multi-process server instead would
    # scatter that state across processes and break progressive-search job lookups entirely.
    from waitress import serve
    # 16, not 8: a few long searches and slow AI runs held all 8, and the app's own files waited 30 s (UI test 9 Dec, bug 12)
    serve(app, host="0.0.0.0", port=port, threads=int(os.environ.get("WAITRESS_THREADS", "16")))

