"""Extended schema migrations for SaaS tables (Postgres)."""
from __future__ import annotations

from typing import Any


def _pg_column_exists(cursor, table: str, column: str) -> bool:
    cursor.execute(
        """
        SELECT EXISTS (
            SELECT FROM information_schema.columns
            WHERE table_name = %s AND column_name = %s
        )
        """,
        (table, column),
    )
    return bool(cursor.fetchone()[0])


def migrate_users_table(cursor) -> None:
    """Add Firebase columns and role to users table."""
    cols = [
        ("firebase_uid", "VARCHAR(128) UNIQUE"),
        ("email", "VARCHAR(255)"),
        ("display_name", "VARCHAR(255)"),
        ("legacy_username", "VARCHAR(100)"),
        ("role", "VARCHAR(50) DEFAULT 'member'"),
    ]
    for name, typedef in cols:
        if not _pg_column_exists(cursor, "users", name):
            cursor.execute(f"ALTER TABLE users ADD COLUMN {name} {typedef}")
    # password_hash nullable for Firebase-only users
    cursor.execute(
        "ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL"
    )


def create_saas_tables(cursor) -> None:
    """Create credit, subscription, and webhook tables."""
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS credit_wallet (
            username VARCHAR(100) PRIMARY KEY,
            balance INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS credit_ledger (
            id SERIAL PRIMARY KEY,
            username VARCHAR(100) NOT NULL,
            delta INTEGER NOT NULL,
            balance_after INTEGER NOT NULL,
            reason VARCHAR(100) NOT NULL,
            ref_id VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_credit_ledger_username
        ON credit_ledger(username);
    """)
    # Credits expire per grant. credit_wallet.balance stays the sum of amount_left.
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS credit_lots (
            id SERIAL PRIMARY KEY,
            username VARCHAR(100) NOT NULL,
            amount_left INTEGER NOT NULL,
            source VARCHAR(100) NOT NULL DEFAULT '',
            granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMP NOT NULL,
            reminded_at TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_credit_lots_username
        ON credit_lots(username, expires_at);
    """)
    # Balances held before expiry existed: one lot per wallet, expiring CREDIT_EXPIRY_DAYS
    # after the first start with this code. Wallets that already have lots are skipped, so
    # re-running changes nothing.
    from tender_app.credits import CREDIT_EXPIRY_DAYS
    cursor.execute(
        """
        INSERT INTO credit_lots (username, amount_left, source, expires_at)
        SELECT w.username, w.balance, 'legacy',
               CURRENT_TIMESTAMP + (%s * INTERVAL '1 day')
        FROM credit_wallet w
        WHERE w.balance > 0
          AND NOT EXISTS (SELECT 1 FROM credit_lots l WHERE l.username = w.username)
        """,
        (CREDIT_EXPIRY_DAYS,),
    )
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS subscriptions (
            id SERIAL PRIMARY KEY,
            username VARCHAR(100) NOT NULL UNIQUE,
            stripe_customer_id VARCHAR(100),
            stripe_subscription_id VARCHAR(100),
            plan VARCHAR(50) NOT NULL DEFAULT 'free',
            status VARCHAR(50) NOT NULL DEFAULT 'trialing',
            current_period_end TIMESTAMP,
            monthly_credits INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS stripe_events (
            event_id VARCHAR(100) PRIMARY KEY,
            processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS admin_audit_log (
            id SERIAL PRIMARY KEY,
            admin_email VARCHAR(255) NOT NULL,
            action VARCHAR(100) NOT NULL,
            target_username VARCHAR(100),
            details_json TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS generated_proposals (
            id SERIAL PRIMARY KEY,
            username VARCHAR(100) NOT NULL,
            tender_key TEXT NOT NULL,
            title TEXT,
            company_name TEXT,
            proposal_json TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    migrate_generated_proposals_key(cursor)


def migrate_generated_proposals_key(cursor) -> None:
    """One draft per user and tender. /api/proposals/save upserts on that pair, which needs a
    unique index; without it every save failed. tender_key can be a long title, hence TEXT."""
    cursor.execute("SELECT 1 FROM pg_indexes WHERE indexname = 'uq_gen_prop_user_key'")
    if cursor.fetchone():
        return
    cursor.execute("ALTER TABLE generated_proposals ALTER COLUMN tender_key TYPE TEXT")
    cursor.execute(
        "DELETE FROM generated_proposals a USING generated_proposals b "
        "WHERE a.username = b.username AND a.tender_key = b.tender_key AND a.id < b.id"
    )
    cursor.execute("CREATE UNIQUE INDEX uq_gen_prop_user_key ON generated_proposals (username, tender_key)")
    cursor.execute("DROP INDEX IF EXISTS idx_gen_prop_user_key")


def migrate_suppliers_table(cursor) -> None:
    """Add the phone column that award ingestion and the suppliers API read and write, plus the
    coordinates used by the Supplier Intelligence map/proximity filter (see
    scripts/geocode_suppliers.py, which fills them from the supplier's address)."""
    if not _pg_column_exists(cursor, "suppliers", "phone"):
        cursor.execute("ALTER TABLE suppliers ADD COLUMN phone VARCHAR(255)")
    for name, typedef in (("latitude", "NUMERIC"), ("longitude", "NUMERIC"), ("geo_accuracy", "VARCHAR(20)")):
        if not _pg_column_exists(cursor, "suppliers", name):
            cursor.execute(f"ALTER TABLE suppliers ADD COLUMN {name} {typedef}")
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_suppliers_geo ON suppliers (latitude, longitude) "
        "WHERE latitude IS NOT NULL"
    )
    # Name-identity lookup used by etenders_scraper.awards.resolve_supplier_company_number; the
    # expression must match awards.SUPPLIER_NAME_KEY_SQL exactly for Postgres to use the index.
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_suppliers_name_key "
        "ON suppliers (UPPER(REGEXP_REPLACE(name, '[^A-Za-z0-9]', '', 'g')))"
    )


def migrate_contract_awards_table(cursor) -> None:
    """Add contract end date, framework flag, buyer type, and lat/long to contract_awards table."""
    cols_def = [
        ("contract_start_date", "VARCHAR(50)"),
        ("contract_end_date", "VARCHAR(50)"),
        ("is_framework", "INT DEFAULT 0"),
        ("buyer_type", "VARCHAR(100)"),
        ("latitude", "NUMERIC"),
        ("longitude", "NUMERIC"),
    ]
    for name, typedef in cols_def:
        if not _pg_column_exists(cursor, "contract_awards", name):
            cursor.execute(f"ALTER TABLE contract_awards ADD COLUMN {name} {typedef}")
    # The buyer pages match awards by normalised buyer name (buyers_bp._norm_auth_sql). Without an
    # index on that expression every lookup normalises all ~380k rows with a regex.
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_awards_authority_norm "
        "ON contract_awards (UPPER(TRIM(REGEXP_REPLACE(authority_name, '\\s+', ' ', 'g'))))"
    )
    # That index no longer matches: the buyer key was widened ("&" -> AND, leading "THE", trailing "COUNCIL",
    # punctuation), so a buyer lookup normalised all ~500k rows (a profile took ~30 s). Index the current key.
    # The index name carries a hash of the expression: "CREATE INDEX IF NOT EXISTS" keeps an existing index of the same
    # name even when the expression it was built from has changed, which silently stops it matching the queries.
    import hashlib
    from tender_app.blueprints.buyers_bp import _norm_auth_sql
    key_sql = _norm_auth_sql("authority_name")
    index_name = "idx_awards_buyer_key_" + hashlib.md5(key_sql.encode("utf-8")).hexdigest()[:8]
    cursor.execute(f"CREATE INDEX IF NOT EXISTS {index_name} ON contract_awards (({key_sql}))")
    cursor.execute(
        "SELECT indexname FROM pg_indexes WHERE tablename = 'contract_awards' "
        "AND (indexname LIKE 'idx_awards_buyer_key%%' OR indexname = 'idx_awards_authority_norm_key') AND indexname <> %s",
        (index_name,),
    )
    for (old_name,) in cursor.fetchall():   # a key from an earlier version of the expression is just dead weight
        cursor.execute(f"DROP INDEX IF EXISTS {old_name}")


def _widen_text_columns(cursor, table: str, columns) -> None:
    """Older databases made these columns VARCHAR(50); CREATE TABLE IF NOT EXISTS never
    changes an existing table, so a long portal list in `scope` failed every save with
    'value too long for type character varying(50)' (10 Dec live test, F.2)."""
    cursor.execute(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_name = %s AND data_type = 'character varying' "
        "AND character_maximum_length IS NOT NULL AND character_maximum_length < 2000",
        (table,),
    )
    short = {r[0] for r in cursor.fetchall()}
    for col in columns:
        if col in short:
            cursor.execute(f"ALTER TABLE {table} ALTER COLUMN {col} TYPE TEXT")


def migrate_saved_searches_table(cursor) -> None:
    """Add the freshness timestamp saved-search cache refreshes update."""
    if not _pg_column_exists(cursor, "saved_searches", "last_refreshed_at"):
        cursor.execute("ALTER TABLE saved_searches ADD COLUMN last_refreshed_at TIMESTAMP")
    _widen_text_columns(cursor, "saved_searches", ("name", "query", "scope"))


def migrate_recent_searches_table(cursor) -> None:
    """Add per-search email alert opt-in and the freshness timestamp its cache refreshes update."""
    if not _pg_column_exists(cursor, "recent_searches", "last_refreshed_at"):
        cursor.execute("ALTER TABLE recent_searches ADD COLUMN last_refreshed_at TIMESTAMP")
    if not _pg_column_exists(cursor, "recent_searches", "email_alerts_enabled"):
        cursor.execute("ALTER TABLE recent_searches ADD COLUMN email_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE")
    _widen_text_columns(cursor, "recent_searches", ("query", "scope"))


def create_search_cache_tables(cursor) -> None:
    """Fast-path result cache for saved/recent searches: powers instant re-open and
    the email digest's last-4-recent + saved search sync, without re-scraping live."""
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS saved_search_cache (
            id SERIAL PRIMARY KEY,
            saved_search_id INTEGER NOT NULL,
            tender_id VARCHAR(255) NOT NULL,
            first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_confirmed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            tender_data TEXT NOT NULL,
            UNIQUE(saved_search_id, tender_id)
        );
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS recent_search_cache (
            id SERIAL PRIMARY KEY,
            recent_search_id INTEGER NOT NULL,
            tender_id VARCHAR(255) NOT NULL,
            first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_confirmed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            tender_data TEXT NOT NULL,
            UNIQUE(recent_search_id, tender_id)
        );
    """)


def create_planning_tables(cursor) -> None:
    """Planning Leads: UK planning applications harvested nightly from PlanIt.

    Unlike tenders_master (all TEXT, live-search side-effect cache) this table is the
    primary store and is properly typed, because the Planning Leads API filters and
    sorts in SQL rather than shipping every row to the browser.

    Deliberately absent: any monetary value column. Planning registers carry no
    contract value and one must never be synthesised — same standard applied in
    awards.py, where eTenders IE/NI are excluded from supplier intelligence rather
    than invent a winner. Also absent: agent_tel and applicant_address, which are
    personal data of private individuals under UK GDPR and are not needed here.
    """
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS planning_applications (
            id                    VARCHAR(255) PRIMARY KEY,
            uid                   VARCHAR(255),
            planning_portal_id    VARCHAR(64),
            authority             VARCHAR(255),
            authority_id          INTEGER,
            country               VARCHAR(32),
            region                VARCHAR(128),
            description           TEXT,
            address               TEXT,
            postcode              VARCHAR(16),
            latitude              DOUBLE PRECISION,
            longitude             DOUBLE PRECISION,
            app_size              VARCHAR(16),
            app_state             VARCHAR(32),
            app_type              VARCHAR(32),
            n_dwellings           INTEGER,
            low_value_reason      VARCHAR(20),
            applicant_name        TEXT,
            applicant_company     TEXT,
            agent_name            TEXT,
            agent_company         TEXT,
            agent_address         TEXT,
            case_officer          TEXT,
            ward_name             VARCHAR(255),
            start_date            DATE,
            decided_date          DATE,
            consultation_end_date DATE,
            target_decision_date  DATE,
            decision              TEXT,
            docs_url              TEXT,
            detail_url            TEXT,
            planit_url            TEXT,
            lead_score            SMALLINT,
            raw_json              TEXT,
            last_changed          TIMESTAMP,
            created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    # Added after the table first shipped: paperwork and householder-scale works PlanIt
    # mistypes or oversizes as a genuine opportunity (see etenders_scraper/planning/
    # scoring.py:low_value_reason). Existing rows are classified by
    # `scripts/planning_backfill.py --rescore-all`.
    if not _pg_column_exists(cursor, "planning_applications", "low_value_reason"):
        cursor.execute(
            "ALTER TABLE planning_applications ADD COLUMN low_value_reason VARCHAR(20)"
        )
    for name, cols in [
        ("idx_planning_authority", "authority"),
        ("idx_planning_country", "country"),
        ("idx_planning_size", "app_size"),
        ("idx_planning_state", "app_state"),
        ("idx_planning_type", "app_type"),
        ("idx_planning_start", "start_date DESC"),
        ("idx_planning_decided", "decided_date DESC"),
        ("idx_planning_score", "lead_score DESC"),
        ("idx_planning_low_value", "low_value_reason"),
    ]:
        cursor.execute(
            f"CREATE INDEX IF NOT EXISTS {name} ON planning_applications({cols});"
        )
    # Full-text index backing the ?q= keyword filter. Expression must match the
    # to_tsvector(...) built in planning_bp._search_sql exactly or Postgres will
    # fall back to a sequential scan.
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_planning_fts ON planning_applications
        USING GIN (to_tsvector('english',
            coalesce(description, '') || ' ' || coalesce(address, '')));
    """)

    # PlanIt authority lookup. country is derived from the ONS GSS code prefix
    # (E/W/S/N), which is authoritative, so it never has to be guessed from a name.
    # Refreshed weekly by the harvester — it costs two requests of the daily budget.
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS planning_areas (
            area_id     INTEGER PRIMARY KEY,
            area_name   VARCHAR(255),
            long_name   VARCHAR(255),
            area_type   VARCHAR(128),
            gss_code    VARCHAR(16),
            country     VARCHAR(32),
            region      VARCHAR(128),
            is_planning BOOLEAN,
            updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    # Removal requests (e.g. UK GDPR erasure). Deleting the row alone is not enough: the
    # next nightly harvest would re-insert it, so the upsert skips any id listed here.
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS planning_suppressions (
            id          VARCHAR(255) PRIMARY KEY,
            reason      TEXT,
            created_by  VARCHAR(255),
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    # Harvest bookkeeping. requests_today/requests_date enforce PlanIt's requested
    # 300-requests-per-day ceiling across process restarts, not just within one run.
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS planning_harvest_state (
            source         VARCHAR(50) PRIMARY KEY,
            last_success_at TIMESTAMP,
            last_run_at    TIMESTAMP,
            last_status    VARCHAR(50),
            last_error     TEXT,
            requests_today INTEGER DEFAULT 0,
            requests_date  DATE,
            cursor_state   TEXT
        );
    """)


def create_buyer_locations_table(cursor) -> None:
    """Where each buyer (contracting authority) is, for the buyer map and distance filter.

    Award rows only carry a coordinate when the source gave one, and the stored ones turned out
    to be a single England-wide placeholder, so buyer positions are kept here instead.
    authority_key is the buyer name upper-cased with whitespace collapsed (the same
    normalisation buyers_bp groups by). accuracy: 'council_centroid' (middle of the council's
    planning applications), 'geocoded' (a name-matched point in OpenStreetMap Nominatim), 'area_centroid'
    (a Nominatim match that is an administrative area, so approximate), or 'miss'
    (looked up, nothing trustworthy found; kept so it is not retried, coordinates NULL).
    """
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS buyer_locations (
            authority_key   TEXT PRIMARY KEY,
            authority_name  TEXT NOT NULL,
            latitude        DOUBLE PRECISION,
            longitude       DOUBLE PRECISION,
            accuracy        TEXT NOT NULL,
            matched_name    TEXT,
            source          TEXT,
            updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )


def create_market_engagement_tables(cursor) -> None:
    """Preliminary market engagement (PME) workspace for public sector buyers (see
    tender_app/blueprints/market_engagement_bp.py). Rows belong to the user who created them."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS market_engagements (
            id                  SERIAL PRIMARY KEY,
            username            VARCHAR(255) NOT NULL,
            organisation        TEXT,
            title               TEXT NOT NULL,
            category_json       TEXT,
            category_label      TEXT,
            est_value           NUMERIC,
            term_years          NUMERIC,
            engagement_type     VARCHAR(24) NOT NULL DEFAULT 'questionnaire',
            objectives          TEXT,
            supplier_day_at     TEXT,
            supplier_day_place  TEXT,
            response_deadline   DATE,
            contact_name        TEXT,
            contact_email       TEXT,
            status              VARCHAR(16) NOT NULL DEFAULT 'draft',
            notice_text         TEXT,
            published_url       TEXT,
            published_at        TIMESTAMP,
            closed_at           TIMESTAMP,
            converted_at        TIMESTAMP,
            created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_market_engagements_user ON market_engagements (username, updated_at DESC)"
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS market_engagement_suppliers (
            id              SERIAL PRIMARY KEY,
            engagement_id   INTEGER NOT NULL REFERENCES market_engagements(id) ON DELETE CASCADE,
            supplier_key    TEXT NOT NULL,
            supplier_name   TEXT NOT NULL,
            supplier_id     INTEGER,
            source          VARCHAR(12) NOT NULL DEFAULT 'matched',
            included        BOOLEAN NOT NULL DEFAULT TRUE,
            status          VARCHAR(16) NOT NULL DEFAULT 'not_contacted',
            note            TEXT,
            stats_json      TEXT,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (engagement_id, supplier_key)
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS market_engagement_log (
            id              SERIAL PRIMARY KEY,
            engagement_id   INTEGER NOT NULL REFERENCES market_engagements(id) ON DELETE CASCADE,
            at              TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            kind            VARCHAR(24) NOT NULL,
            message         TEXT NOT NULL
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_market_engagement_log_eng ON market_engagement_log (engagement_id, at)"
    )


def create_growth_tables(cursor) -> None:
    """Growth Studio (tender_app/blueprints/growth_bp.py): a supplier's outreach campaigns and their
    targets, which signals they dismissed, and the buyers who asked not to be contacted. Every row
    belongs to the user who made it. profile_id has no foreign key on purpose: deleting a company
    profile must not delete the campaigns run under it (profile_name keeps what it was called)."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_campaigns (
            id                SERIAL PRIMARY KEY,
            username          VARCHAR(255) NOT NULL,
            profile_id        INTEGER,
            profile_name      TEXT,
            name              TEXT NOT NULL,
            filters_json      TEXT,
            category_label    TEXT,
            channel           VARCHAR(12) NOT NULL DEFAULT 'email',
            status            VARCHAR(12) NOT NULL DEFAULT 'draft',
            subject           TEXT NOT NULL DEFAULT '',
            body              TEXT NOT NULL DEFAULT '',
            created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_activity_at  TIMESTAMP
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_growth_campaigns_user ON growth_campaigns (username, updated_at DESC)"
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_campaign_targets (
            id             SERIAL PRIMARY KEY,
            campaign_id    INTEGER NOT NULL REFERENCES growth_campaigns(id) ON DELETE CASCADE,
            buyer_key      TEXT NOT NULL,
            buyer_name     TEXT NOT NULL,
            signal_key     TEXT NOT NULL,
            signal_type    VARCHAR(12) NOT NULL,
            snapshot_json  TEXT,
            included       BOOLEAN NOT NULL DEFAULT TRUE,
            contact_email  TEXT,
            status         VARCHAR(12) NOT NULL DEFAULT 'not_sent',
            sent_at        TIMESTAMP,
            replied_at     TIMESTAMP,
            meeting_at     TIMESTAMP,
            note           TEXT,
            created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (campaign_id, buyer_key)
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_signal_state (
            username    VARCHAR(255) NOT NULL,
            profile_id  INTEGER NOT NULL DEFAULT 0,
            signal_key  TEXT NOT NULL,
            state       VARCHAR(12) NOT NULL DEFAULT 'dismissed',
            updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (username, profile_id, signal_key)
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_suppressions (
            username    VARCHAR(255) NOT NULL,
            buyer_key   TEXT NOT NULL,
            buyer_name  TEXT,
            reason      VARCHAR(24),
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (username, buyer_key)
        )
        """
    )
    # One Outreach email campaign per campaign target (tender_app/growth_outreach.py): made, then approved so
    # that Outreach sends it. UNIQUE (target_id) is what makes sending the same buyer twice impossible.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_outreach_drafts (
            id           SERIAL PRIMARY KEY,
            username     VARCHAR(255) NOT NULL,
            campaign_id  INTEGER NOT NULL REFERENCES growth_campaigns(id) ON DELETE CASCADE,
            target_id    INTEGER NOT NULL REFERENCES growth_campaign_targets(id) ON DELETE CASCADE,
            outreach_id  TEXT,
            mode         VARCHAR(8) NOT NULL DEFAULT 'test',
            status       VARCHAR(40),
            approval     VARCHAR(40),
            error        TEXT,
            created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            checked_at   TIMESTAMP,
            body_hash    VARCHAR(16),
            UNIQUE (target_id)
        )
        """
    )
    # body_hash: which message text this draft was made from, so an edited message is never sent under an old draft
    cursor.execute("ALTER TABLE growth_outreach_drafts ADD COLUMN IF NOT EXISTS body_hash VARCHAR(16)")
    # mail_account_id: which of the user's email accounts (user_mail_accounts.id) a mode 'smtp' draft was sent from, so each account's
    # daily limit counts only its own sends. NULL on older rows and on Outreach sends.
    cursor.execute("ALTER TABLE growth_outreach_drafts ADD COLUMN IF NOT EXISTS mail_account_id INTEGER")
    # A formatted message (tender_app/email_rich.py): body_html is the cleaned HTML the editor produced, NULL for a plain message.
    # `body` always holds its plain-text twin, so everything that reads the text (preview, export, checks) keeps working.
    cursor.execute("ALTER TABLE growth_campaigns ADD COLUMN IF NOT EXISTS body_html TEXT")
    # Files attached to every email of a campaign. Kept in the row (at most 10 MB per campaign) and only sent from the user's own email account.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_campaign_files (
            id            SERIAL PRIMARY KEY,
            campaign_id   INTEGER NOT NULL REFERENCES growth_campaigns(id) ON DELETE CASCADE,
            username      VARCHAR(255) NOT NULL,
            filename      TEXT NOT NULL,
            content_type  VARCHAR(120) NOT NULL,
            size_bytes    INTEGER NOT NULL,
            data          BYTEA NOT NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_growth_campaign_files_campaign ON growth_campaign_files (campaign_id)")
    # Social posts and phone calls made through Outreach (tender_app/outreach_channels.py). A post waits here as
    # needs_approval until the user approves it; a call is one row per number the user chose to call.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_social_posts (
            id            SERIAL PRIMARY KEY,
            username      VARCHAR(255) NOT NULL,
            outreach_id   TEXT,
            prompt        TEXT NOT NULL,
            channels      TEXT NOT NULL DEFAULT '',
            publish_at    VARCHAR(40),
            mode          VARCHAR(8) NOT NULL DEFAULT 'test',
            status        VARCHAR(40),
            caption       TEXT,
            preview_url   TEXT,
            published_url TEXT,
            error         TEXT,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            checked_at    TIMESTAMP,
            decided_at    TIMESTAMP
        )
        """
    )
    cursor.execute("ALTER TABLE growth_social_posts ADD COLUMN IF NOT EXISTS image_url TEXT")
    cursor.execute("ALTER TABLE growth_social_posts ADD COLUMN IF NOT EXISTS variants_json TEXT")
    cursor.execute("ALTER TABLE growth_social_posts ADD COLUMN IF NOT EXISTS profile_id INTEGER")
    cursor.execute("ALTER TABLE growth_social_posts ADD COLUMN IF NOT EXISTS company_name TEXT")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_growth_social_posts_user ON growth_social_posts (username, created_at DESC)")
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_voice_calls (
            id               SERIAL PRIMARY KEY,
            username         VARCHAR(255) NOT NULL,
            buyer_key        TEXT,
            buyer_name       TEXT NOT NULL,
            to_number        VARCHAR(20) NOT NULL,
            goal             TEXT,
            outreach_id      TEXT,
            mode             VARCHAR(8) NOT NULL DEFAULT 'test',
            status           VARCHAR(40),
            outcome          VARCHAR(40),
            duration_seconds INTEGER,
            meeting_booked   BOOLEAN,
            error            TEXT,
            created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            checked_at       TIMESTAMP
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_growth_voice_calls_user ON growth_voice_calls (username, created_at DESC)")
    # Inbox: which Outreach replies the user has opened (so the unread ones can be marked).
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_inbox_seen (
            username   VARCHAR(255) NOT NULL,
            message_id VARCHAR(64) NOT NULL,
            seen_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (username, message_id)
        )
        """
    )
    create_growth_inbox_hidden(cursor)
    create_user_mail_accounts(cursor)


def create_user_mail_accounts(cursor) -> None:
    """The user's own sending mailboxes (tender_app/mail_account.py, sending in tender_app/user_mailer.py): several per user, one
    of them the default. password_enc is Fernet ciphertext, never returned."""
    from tender_app.db import schema_cursor
    cursor = schema_cursor(cursor)
    # A send through one is recorded in growth_outreach_drafts with mode 'smtp', mail_account_id and outreach_id = the Message-ID.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS user_mail_accounts (
            id           SERIAL PRIMARY KEY,
            username     VARCHAR(255) NOT NULL,
            provider     VARCHAR(16) NOT NULL DEFAULT 'custom',
            host         VARCHAR(253) NOT NULL,
            port         INTEGER NOT NULL,
            security     VARCHAR(10) NOT NULL,
            login        VARCHAR(254) NOT NULL,
            password_enc TEXT NOT NULL,
            from_email   VARCHAR(254) NOT NULL,
            from_name    VARCHAR(120),
            reply_to     VARCHAR(254),
            daily_cap    INTEGER NOT NULL DEFAULT 100,
            verified_at  TIMESTAMP,
            last_error   TEXT,
            updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            is_default   BOOLEAN NOT NULL DEFAULT FALSE
        )
        """
    )
    # A table made when a user could have one account has username as its key: add the id and the default flag, key on the id,
    # and make the first account of each user their default.
    cursor.execute("ALTER TABLE user_mail_accounts ADD COLUMN IF NOT EXISTS id SERIAL")
    cursor.execute("ALTER TABLE user_mail_accounts ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE")
    cursor.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
                       WHERE c.conname = 'user_mail_accounts_pkey' AND c.conrelid = 'user_mail_accounts'::regclass AND a.attname = 'username') THEN
                ALTER TABLE user_mail_accounts DROP CONSTRAINT user_mail_accounts_pkey;
                ALTER TABLE user_mail_accounts ADD PRIMARY KEY (id);
            END IF;
        END $$
        """
    )
    cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS user_mail_accounts_user_from ON user_mail_accounts (username, LOWER(from_email))")
    cursor.execute(
        """UPDATE user_mail_accounts SET is_default = TRUE
           WHERE id IN (SELECT MIN(id) FROM user_mail_accounts GROUP BY username HAVING NOT BOOL_OR(is_default))"""
    )


def create_supplier_contact_tables(cursor) -> None:
    """What tender_app/supplier_contacts.py found on a supplier's own website (kept apart from suppliers.email/phone/
    website, which come from the notice and are never overwritten). emails/phones/social are JSON text."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS supplier_contact_enrichment (
            supplier_id  INTEGER PRIMARY KEY REFERENCES suppliers(id) ON DELETE CASCADE,
            status       TEXT NOT NULL,
            website      TEXT,
            emails       TEXT,
            phones       TEXT,
            social       TEXT,
            source_url   TEXT,
            verified_by  TEXT,
            checked_at   TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )


def create_entity_watchlist(cursor) -> None:
    """A user's watched buyers and suppliers (tender_app/entity_watchlist.py); added_from names the section they added it in."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS entity_watchlist (
            id          SERIAL PRIMARY KEY,
            username    VARCHAR(100) NOT NULL,
            kind        VARCHAR(20) NOT NULL,
            entity_key  VARCHAR(200) NOT NULL,
            name        TEXT NOT NULL,
            added_from  VARCHAR(40) NOT NULL DEFAULT 'other',
            note        TEXT,
            created_at  TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
            UNIQUE (username, kind, entity_key)
        )
        """
    )
    cursor.execute("ALTER TABLE IF EXISTS pipeline ADD COLUMN IF NOT EXISTS added_from VARCHAR(40)")
    # the company the tender was tracked for, so the Pipeline can be filtered by company (client feedback R3.6)
    cursor.execute("ALTER TABLE IF EXISTS pipeline ADD COLUMN IF NOT EXISTS company VARCHAR(200)")


def create_grant_awards(cursor) -> None:
    """Research and innovation grants from UKRI Gateway to Research (tender_app/gtr_import.py). Kept apart from
    contract_awards on purpose: a grant is not a contract win, so it must never reach a supplier's contract
    totals, win counts or the buyer league tables."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS grant_awards (
            id              SERIAL PRIMARY KEY,
            gtr_project_id  VARCHAR(64) NOT NULL UNIQUE,
            supplier_id     INT REFERENCES suppliers(id) ON DELETE SET NULL,
            supplier_name   TEXT NOT NULL,
            name_key        TEXT NOT NULL,
            company_number  VARCHAR(100),
            postcode        VARCHAR(20),
            region          VARCHAR(100),
            website         TEXT,
            funder          TEXT NOT NULL,
            programme       TEXT,
            title           TEXT NOT NULL,
            abstract        TEXT,
            status          VARCHAR(40),
            value_gbp       NUMERIC,
            start_date      VARCHAR(10),
            end_date        VARCHAR(10),
            project_ref     VARCHAR(40),
            url             TEXT,
            created_at      TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_grant_awards_supplier ON grant_awards(supplier_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_grant_awards_name_key ON grant_awards(name_key)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_grant_awards_start ON grant_awards(start_date DESC)")


def create_funding_opportunities(cursor) -> None:
    """Open government grants from Find a Grant (tender_app/fag_import.py). A grant to apply for is not a
    tender or an award, so it has its own table and never reaches search results or contract totals."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS funding_opportunities (
            id           SERIAL PRIMARY KEY,
            label        VARCHAR(300) NOT NULL UNIQUE,
            name         TEXT NOT NULL,
            funder       TEXT,
            summary      TEXT,
            min_award    NUMERIC,
            max_award    NUMERIC,
            total_award  NUMERIC,
            locations    TEXT[] NOT NULL DEFAULT '{}',
            applicants   TEXT[] NOT NULL DEFAULT '{}',
            open_date    VARCHAR(10),
            close_date   VARCHAR(10),
            ongoing      BOOLEAN NOT NULL DEFAULT FALSE,
            apply_url    TEXT,
            eligibility  TEXT,
            url          TEXT,
            seen_at      TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )
    cursor.execute("ALTER TABLE funding_opportunities ADD COLUMN IF NOT EXISTS close_at VARCHAR(16)")  # UK local "YYYY-MM-DDTHH:MM"
    cursor.execute("ALTER TABLE funding_opportunities ADD COLUMN IF NOT EXISTS first_seen TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')")  # the weekly email only names grants new since the last one
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_funding_close ON funding_opportunities(close_date)")


def create_charity_tables(cursor) -> None:
    """The Charity Commission register (tender_app/charity_import.py) and which supplier is which charity."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS charity_register (
            charity_number  INT PRIMARY KEY,
            name            TEXT NOT NULL,
            name_key        TEXT NOT NULL,
            company_number  VARCHAR(20),
            registered_on   VARCHAR(10),
            income          NUMERIC,
            expenditure     NUMERIC,
            year_end        VARCHAR(10),
            postcode        VARCHAR(20),
            phone           TEXT,
            email           TEXT,
            website         TEXT,
            is_cio          BOOLEAN NOT NULL DEFAULT FALSE,
            activities      TEXT,
            updated_at      TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_charity_register_name_key ON charity_register(name_key)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_charity_register_company ON charity_register(company_number)")
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS supplier_charity (
            supplier_id     INT PRIMARY KEY REFERENCES suppliers(id) ON DELETE CASCADE,
            charity_number  INT NOT NULL,
            match_kind      VARCHAR(20) NOT NULL,
            matched_at      TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )


def create_growth_inbox_hidden(cursor) -> None:
    """Emails the user deleted from their Growth Studio inbox. Outreach's API has no way to erase a sent email or a reply,
    so deleting hides it here, for this user only, and can be undone (the row is removed)."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_inbox_hidden (
            username   VARCHAR(255) NOT NULL,
            message_id VARCHAR(64) NOT NULL,
            hidden_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (username, message_id)
        )
        """
    )


def create_growth_services(cursor) -> None:
    """Services users add to Growth Studio (tender_app/growth_services.py). cpv is comma-separated prefixes, keywords are
    pipe-separated phrases; visibility is private, suggested (offered to everyone) or shared (approved by an administrator)."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS growth_services (
            id          SERIAL PRIMARY KEY,
            owner       VARCHAR(255) NOT NULL,
            name        VARCHAR(80) NOT NULL,
            cpv         TEXT NOT NULL DEFAULT '',
            keywords    TEXT NOT NULL DEFAULT '',
            visibility  VARCHAR(12) NOT NULL DEFAULT 'private',
            created_at  TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )
    cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS growth_services_owner_name ON growth_services (owner, LOWER(name))")


def create_buyer_contact_cache(cursor) -> None:
    """Buyer inboxes found by tender_app/buyer_contacts.py, kept per buyer (growth_campaign_targets.buyer_key) so the
    same buyer is looked up once, not once per campaign. candidates is JSON text."""
    from tender_app.db import schema_cursor
    cursor = schema_cursor(cursor)
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS buyer_contact_cache (
            buyer_key   TEXT PRIMARY KEY,
            status      TEXT NOT NULL,
            email       TEXT,
            candidates  TEXT,
            source      TEXT,
            source_url  TEXT,
            website     TEXT,
            checked_at  TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
        )
        """
    )
    # an answer found by an older, weaker lookup (version 1) is looked up again instead of being believed for days
    # (checked first, so the usual request does not take the table lock an ALTER needs)
    cursor.execute("SELECT 1 FROM information_schema.columns WHERE table_name = 'buyer_contact_cache' AND column_name = 'lookup_version'")
    if not cursor.fetchone():
        cursor.execute("ALTER TABLE buyer_contact_cache ADD COLUMN IF NOT EXISTS lookup_version INTEGER NOT NULL DEFAULT 1")


def create_email_send_tables(cursor) -> None:
    """Email sent through Outreach (tender_app/email_send.py, email_send_service.py, blueprints/email_bp.py).

    email_sends has one row per recipient per message. UNIQUE (dedupe_hash) is what makes sending the same text to
    the same address twice impossible, even from two requests at once: a row is claimed before Outreach is called.
    status: pending (claimed, outcome not confirmed), failed / not_sent (retryable), created (a campaign exists
    in Outreach but was never approved, so it sends nothing), approved (campaign approved: sends inside its
    sending window), sent, replied, bounced. A refresh never moves a row backwards.
    """
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS email_sends (
            id              SERIAL PRIMARY KEY,
            username        VARCHAR(255) NOT NULL,
            batch_id        VARCHAR(40) NOT NULL,
            recipient_email VARCHAR(254) NOT NULL,
            first_name      VARCHAR(120),
            company         VARCHAR(200),
            subject         TEXT NOT NULL,
            dedupe_hash     CHAR(64) NOT NULL,
            mode            VARCHAR(10) NOT NULL,
            key_mode        VARCHAR(8) NOT NULL DEFAULT 'test',
            outreach_id     TEXT,
            message_id      TEXT,
            status          VARCHAR(20) NOT NULL DEFAULT 'pending',
            campaign_state  VARCHAR(60),
            error           TEXT,
            sent_at         TIMESTAMP,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            checked_at      TIMESTAMP,
            UNIQUE (dedupe_hash)
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS email_sends_user_idx ON email_sends (username, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS email_sends_outreach_idx ON email_sends (outreach_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS email_sends_day_idx ON email_sends (mode, status, sent_at)")
    # Who may use the feature (administrators always may), and a record of every send action.
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS email_send_permissions (
            username   VARCHAR(255) PRIMARY KEY,
            granted_by VARCHAR(255),
            granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS email_send_audit (
            id         SERIAL PRIMARY KEY,
            username   VARCHAR(255) NOT NULL,
            batch_id   VARCHAR(40) NOT NULL,
            route      VARCHAR(20),
            key_mode   VARCHAR(8),
            requested  INTEGER NOT NULL DEFAULT 0,
            sent       INTEGER NOT NULL DEFAULT 0,
            campaigns  INTEGER NOT NULL DEFAULT 0,
            skipped    INTEGER NOT NULL DEFAULT 0,
            failed     INTEGER NOT NULL DEFAULT 0,
            deferred   INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    # Addresses we must not email again (recorded by a user, or when Outreach reports a bounce).
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS email_send_suppressions (
            email      VARCHAR(254) PRIMARY KEY,
            reason     VARCHAR(40),
            added_by   VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )


def run_saas_migrations(conn: Any) -> None:
    from tender_app.db import schema_cursor
    cursor = schema_cursor(conn.cursor(), conn=conn, tries=3)   # locks a table only when it has to be changed, one at a time
    try:
        create_buyer_locations_table(cursor)
        from tender_app.stats import ensure_stats_tables
        ensure_stats_tables(cursor)
        migrate_users_table(cursor)
        create_saas_tables(cursor)
        migrate_suppliers_table(cursor)
        migrate_contract_awards_table(cursor)
        migrate_saved_searches_table(cursor)
        migrate_recent_searches_table(cursor)
        create_search_cache_tables(cursor)
        create_planning_tables(cursor)
        create_market_engagement_tables(cursor)
        create_growth_tables(cursor)
        create_email_send_tables(cursor)
        create_supplier_contact_tables(cursor)
        create_buyer_contact_cache(cursor)
        create_entity_watchlist(cursor)
        create_grant_awards(cursor)
        create_charity_tables(cursor)
        create_funding_opportunities(cursor)
        create_growth_services(cursor)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cursor.close()
