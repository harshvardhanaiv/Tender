"""Planning Leads Flask Blueprint for TenderFlow.

Serves UK planning applications harvested nightly from PlanIt into
planning_applications (see etenders_scraper/planning). Unlike /api/search, nothing here
calls an external service: every request is a query against our own table, so filtering,
sorting and paging are done in SQL rather than in the browser.

Planning applications are pre-tender leads, not tenders. There is deliberately no value
field or filter: planning registers do not publish contract values and none is
estimated.
"""
from __future__ import annotations

import math
import re
import threading
from datetime import date
from typing import Any

from flask import Blueprint, jsonify, request, session

from etenders_scraper.planning import applicant, harvester
from etenders_scraper.planning.scoring import explain_lead_score
from tender_app.config import (
    ADMIN_EMAILS,
    CREDIT_COST_PLANNING_SEARCH,
    PLANNING_MIN_PLAN,
    RATE_LIMIT_SEARCH,
)
from tender_app.geo import geo_radius_clause
from tender_app.metering import require_credits
from tender_app.security import csrf_required, rate_limit

planning_bp = Blueprint("planning_bp", __name__)

_get_db = None

MAX_PER_PAGE = 100
DEFAULT_PER_PAGE = 25
NEARBY_RADIUS_KM = 2.0
MAX_RADIUS_KM = 200.0

# Plan tiers, low to high. professional/business are aliases of standard/advance, as in
# config.PLAN_CREDITS.
PLAN_RANK = {"free": 0, "starter": 1, "standard": 2, "professional": 2, "advance": 3, "business": 3}
# Subscription statuses under which the paid plan is actually in force.
ENTITLED_STATUSES = ("active", "trialing")

VALID_SIZES = ("Large", "Medium", "Small")
VALID_STATES = ("Undecided", "Permitted", "Conditions", "Rejected", "Withdrawn", "Referred", "Unresolved", "Other")
VALID_TYPES = ("Full", "Outline", "Amendment", "Conditions", "Heritage", "Trees", "Advertising", "Telecoms", "Other")

# Must match idx_planning_fts in tender_app/db_ext.py exactly, or Postgres cannot use the
# index and falls back to a sequential scan.
FTS_DOCUMENT = "to_tsvector('english', coalesce(description, '') || ' ' || coalesce(address, ''))"

# The default view: new, tender-scale opportunities. low_value_reason is set at harvest
# time (and by `scripts/planning_backfill.py --rescore-all`) for follow-up paperwork and
# householder-scale minor works — see etenders_scraper/planning/scoring.py.
OPPORTUNITIES_SQL = "low_value_reason IS NULL"

LIST_COLUMNS = (
    "id", "uid", "planning_portal_id", "authority", "country", "region",
    "description", "address", "postcode", "latitude", "longitude",
    "app_size", "app_state", "app_type", "n_dwellings", "low_value_reason",
    "applicant_name", "applicant_company", "agent_name", "agent_company",
    "start_date", "decided_date", "target_decision_date", "decision",
    "docs_url", "detail_url", "planit_url", "lead_score",
)
DETAIL_COLUMNS = LIST_COLUMNS + (
    "agent_address", "case_officer", "ward_name", "consultation_end_date", "updated_at",
)

def init_planning_blueprint(get_db_connection):
    global _get_db
    _get_db = get_db_connection
    return planning_bp


def _get_connection():
    if _get_db is None:
        raise RuntimeError("Planning blueprint not initialized with database connection")
    return _get_db()


def _serialize(row: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in row.items():
        out[k] = v.isoformat() if hasattr(v, "isoformat") else v
    if "applicant_company" in row:
        # a register's placeholder ("C/O Agent") is not an applicant; a company the description names is, and says so (Re-test 4 P2)
        company, source = applicant.resolve(row)
        out["applicant_company"] = company
        out["applicant_source"] = source
        if applicant.clean_party(row.get("applicant_name")) is None:
            out["applicant_name"] = None
    return out


def _with_breakdown(row: dict[str, Any]) -> dict[str, Any]:
    serialized = _serialize(row)
    serialized["lead_score_breakdown"] = explain_lead_score(row)
    return serialized


# EIA scoping / screening requests and Habitats Regulations consultations are not development proposals: they are
# not "approved outline applications" and are not leads worth a top score.
#
# The pattern is written once with \y (Postgres word boundary) so the database can sort and filter on the same rule
# the display applies; Python reads \y as \b.
_CONSULTATION_PATTERN = (
    # "screen" as well as "screening": "EIA screen opinion" scored 63 uncapped (live test 2026-12-14)
    r"(screen(ing)?|scoping)\s+(opinion|request|direction)|\y(eia|environmental impact assessment)\)?\s*[-:]?\s*(screen(ing)?|scoping)\y"
    r"|scoping\s+(for|of)\s+pre[- ]?app|habitats?\s+regulations?(\s+assessment)?|regulation\s+(63|68)\y"
    r"|\yhra\y\s+(consultation|screening)"
    # a neighbouring authority asking this council for its view ("Consultation from Central Bedfordshire Council on application ...")
    r"|^\s*consultation\s+(from|by|on|request|response)\y"
    # "Courtesy consultation ...", "Adjacent Authority Consultation : ...", "Neigbouring Authority Consultation: ..." (live check 2026-11-05)
    r"|^\s*(formal\s+|courtesy\s+|adjacent\s+|adjoining\s+|neighbou?ring\s+|neigbouring\s+|out\s+of\s+district\s+(planning\s+)?)+"
    r"(authority\s+|authoirty\s+|borough\s+|district\s+|council\s+)?(re)?consultation\y"
    r"|^\s*(re)?consultation\s*(only\y|[-:]|request\y|in\s+relation|with\s+(adjoining|adjacent|neighbou?ring)|(outline|full|reserved|variation)\y)"
)
_CONSULTATION_RE = re.compile(_CONSULTATION_PATTERN.replace(r"\y", r"\b"), re.I)
_CONSULTATION_SCORE_CAP = 25
# The rule is evaluated once per row, by a trigger, into planning_applications.is_consultation: running the text match over every
# row on each sort took Planning Leads from 2 s to 11 s on 18,000 rows (live check, 2026-10-30).
_CONSULTATION_REGEX_SQL = f"(COALESCE(description, '') ~* '{_CONSULTATION_PATTERN}')"
_IS_CONSULTATION_SQL = "COALESCE(is_consultation, FALSE)"
# The score a lead shows: consultations are capped, and "best leads first" must sort on that, not the raw score.
_EFFECTIVE_SCORE_SQL = (
    f"(CASE WHEN {_IS_CONSULTATION_SQL} THEN LEAST(COALESCE(lead_score, 0), {_CONSULTATION_SCORE_CAP}) ELSE lead_score END)"
)

SORTS = {
    "lead_score": f"{_EFFECTIVE_SCORE_SQL} DESC NULLS LAST, n_dwellings DESC NULLS LAST, start_date DESC NULLS LAST",
    "newest": f"start_date DESC NULLS LAST, {_EFFECTIVE_SCORE_SQL} DESC NULLS LAST",
    "decided": f"decided_date DESC NULLS LAST, {_EFFECTIVE_SCORE_SQL} DESC NULLS LAST",
    "dwellings": f"n_dwellings DESC NULLS LAST, {_EFFECTIVE_SCORE_SQL} DESC NULLS LAST",
}


def _mark_consultation(row: dict[str, Any]) -> dict[str, Any]:
    if not _CONSULTATION_RE.search(str(row.get("description") or "")):
        return row
    row["is_consultation"] = True
    row["app_type"] = "Consultation / screening request"
    if row.get("app_state") in ("Permitted", "Conditions", "Approved"):
        row["app_state"] = "Consultation"
    try:
        if row.get("lead_score") is not None and float(row["lead_score"]) > _CONSULTATION_SCORE_CAP:
            before = float(row["lead_score"])
            row["lead_score"] = _CONSULTATION_SCORE_CAP
            # The detail breakdown must add up to the capped score: the cap is a negative line (points removed), as
            # for the other caps in explain_lead_score, so the parts plus "cap" equal the score shown.
            breakdown = row.get("lead_score_breakdown")
            if isinstance(breakdown, dict):
                breakdown["cap"] = round(float(breakdown.get("cap") or 0) + (_CONSULTATION_SCORE_CAP - before), 2)
            row["low_value_reason"] = "consultation"
    except (TypeError, ValueError):
        pass
    return row


def _fetch_dicts(cursor) -> list[dict[str, Any]]:
    cols = [c[0] for c in cursor.description]
    return [dict(zip(cols, r)) for r in cursor.fetchall()]


# ---------------------------------------------------------------------------
# Access control
# ---------------------------------------------------------------------------

def _is_admin(conn) -> bool:
    email = (session.get("email") or session.get("username") or "").lower()
    if email and email in ADMIN_EMAILS:
        return True
    with conn.cursor() as cur:
        cur.execute(
            "SELECT role FROM users WHERE LOWER(username) = %s OR LOWER(email) = %s",
            (email, email),
        )
        row = cur.fetchone()
    return bool(row and row[0] == "admin")


def _effective_plan(conn, username: str) -> str:
    with conn.cursor() as cur:
        cur.execute("SELECT plan, status FROM subscriptions WHERE username = %s", (username,))
        row = cur.fetchone()
    if not row or (row[1] or "").lower() not in ENTITLED_STATUSES:
        return "free"
    return (row[0] or "free").lower()


def _plan_gate():
    """Return a 403 response if PLANNING_MIN_PLAN is set and the user's plan is below
    it, else None. Admins always pass so they can support customers."""
    if not PLANNING_MIN_PLAN:
        return None
    required = PLAN_RANK.get(PLANNING_MIN_PLAN)
    if required is None:
        # A typo in the env var must not silently open or close the module to everyone.
        return jsonify({"error": f"Planning Leads misconfigured: unknown PLANNING_MIN_PLAN {PLANNING_MIN_PLAN!r}"}), 500
    conn = _get_connection()
    try:
        if _is_admin(conn):
            return None
        plan = _effective_plan(conn, session.get("username", ""))
    finally:
        conn.close()
    if PLAN_RANK.get(plan, 0) >= required:
        return None
    return jsonify({
        "error": "Planning Leads is not included in your plan",
        "code": "PLAN_REQUIRED",
        "required_plan": PLANNING_MIN_PLAN,
        "current_plan": plan,
    }), 403


def _require_admin():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    conn = _get_connection()
    try:
        if not _is_admin(conn):
            return jsonify({"error": "Forbidden"}), 403
    finally:
        conn.close()
    return None


# ---------------------------------------------------------------------------
# Query parsing
# ---------------------------------------------------------------------------

class BadRequest(ValueError):
    pass


def _multi(name: str, allowed: tuple[str, ...] | None = None) -> list[str]:
    """Comma-separated or repeated query param. Values are matched case-insensitively
    against `allowed` and returned in canonical case."""
    raw: list[str] = []
    for v in request.args.getlist(name):
        raw.extend(p.strip() for p in v.split(","))
    values = [v for v in raw if v]
    if allowed is None:
        return values
    canon = {a.lower(): a for a in allowed}
    bad = [v for v in values if v.lower() not in canon]
    if bad:
        raise BadRequest(f"Invalid {name}: {', '.join(bad)}. Allowed: {', '.join(allowed)}")
    return [canon[v.lower()] for v in values]


def _int_arg(name: str, default: int | None = None, lo: int | None = None, hi: int | None = None) -> int | None:
    raw = request.args.get(name)
    if raw in (None, ""):
        return default
    try:
        n = int(raw)
    except ValueError:
        raise BadRequest(f"{name} must be an integer")
    if lo is not None and n < lo:
        raise BadRequest(f"{name} must be >= {lo}")
    if hi is not None and n > hi:
        raise BadRequest(f"{name} must be <= {hi}")
    return n


def _float_arg(name: str) -> float | None:
    raw = request.args.get(name)
    if raw in (None, ""):
        return None
    try:
        return float(raw)
    except ValueError:
        raise BadRequest(f"{name} must be a number")


def _date_arg(name: str) -> date | None:
    raw = request.args.get(name)
    if raw in (None, ""):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise BadRequest(f"{name} must be a date in YYYY-MM-DD format")



_flag_state = {"ready": False}
_flag_lock = threading.Lock()


def _ensure_consultation_flag() -> None:
    """Adds is_consultation and the trigger that keeps it right, once per process; existing rows are filled in the background.
    Until that finishes a row is treated as not a consultation, so a few scoping requests can show for a few seconds."""
    if _flag_state["ready"]:
        return
    with _flag_lock:
        if _flag_state["ready"]:
            return
        conn = _get_connection()
        try:
            from tender_app.db import schema_cursor
            cur = schema_cursor(conn.cursor())
            cur.execute("ALTER TABLE planning_applications ADD COLUMN IF NOT EXISTS is_consultation BOOLEAN")
            cur.execute(
                "CREATE OR REPLACE FUNCTION planning_set_consultation() RETURNS trigger AS $fn$ BEGIN "
                f"NEW.is_consultation := COALESCE(NEW.description, '') ~* $re${_CONSULTATION_PATTERN}$re$; RETURN NEW; END $fn$ LANGUAGE plpgsql")
            # the trigger runs whatever the function above says now, so one that is there is left alone (making it again locks the table)
            cur.execute("SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('planning_applications') AND tgname = 'planning_consultation_flag'")
            if not cur.fetchone():
                cur.execute("CREATE TRIGGER planning_consultation_flag BEFORE INSERT OR UPDATE OF description ON planning_applications "
                            "FOR EACH ROW EXECUTE PROCEDURE planning_set_consultation()")
            conn.commit()
        finally:
            conn.close()
        _flag_state["ready"] = True
        threading.Thread(target=_backfill_consultation_flag, name="planning-consultation-flag", daemon=True).start()


def _backfill_consultation_flag() -> None:
    try:
        conn = _get_connection()
        try:
            cur = conn.cursor()
            cur.execute(f"UPDATE planning_applications SET is_consultation = {_CONSULTATION_REGEX_SQL} WHERE is_consultation IS NULL")
            # rows flagged before the neighbouring-authority wording was added to the rule (Re-test 8 P1); only ever turns the flag on
            cur.execute(f"UPDATE planning_applications SET is_consultation = TRUE WHERE is_consultation IS NOT TRUE AND {_CONSULTATION_REGEX_SQL}")
            conn.commit()
        finally:
            conn.close()
    except Exception as exc:  # noqa: BLE001
        print(f"[planning] consultation flag backfill failed: {exc}")


def _build_search() -> dict[str, Any]:
    _ensure_consultation_flag()
    where: list[str] = []
    params: list[Any] = []

    q = (request.args.get("q") or "").strip()
    if q:
        where.append(f"{FTS_DOCUMENT} @@ websearch_to_tsquery('english', %s)")
        params.append(q)

    developer = (request.args.get("developer") or "").strip()
    if developer:
        where.append("(agent_company ILIKE %s OR applicant_company ILIKE %s OR agent_name ILIKE %s OR applicant_name ILIKE %s)")
        like = "%" + developer.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        params.extend([like] * 4)

    for column, values in (
        ("country", _multi("country")),
        ("authority", _multi("authority")),
        ("app_size", _multi("size", VALID_SIZES)),
        ("app_state", _multi("state", VALID_STATES)),
    ):
        if values:
            where.append(f"{column} = ANY(%s)")
            params.append(values)

    types = _multi("type", VALID_TYPES)
    include_low_value = request.args.get("include_low_value") in ("1", "true")
    if types:
        where.append("app_type = ANY(%s)")
        params.append(types)
    if not include_low_value:
        where.append(OPPORTUNITIES_SQL)
        # Screening and scoping requests are early signals, not schemes: they stay out of the default list.
        where.append(f"NOT {_IS_CONSULTATION_SQL}")

    min_dwellings = _int_arg("min_dwellings", lo=0)
    if min_dwellings:
        where.append("n_dwellings >= %s")
        params.append(min_dwellings)

    min_score = _int_arg("min_score", lo=0, hi=100)
    if min_score:
        where.append(f"{_EFFECTIVE_SCORE_SQL} >= %s")
        params.append(min_score)

    for arg, column, op in (
        ("submitted_from", "start_date", ">="),
        ("submitted_to", "start_date", "<="),
        ("decided_from", "decided_date", ">="),
        ("decided_to", "decided_date", "<="),
    ):
        d = _date_arg(arg)
        if d:
            where.append(f"{column} {op} %s")
            params.append(d)

    sort_key = request.args.get("sort") or "lead_score"
    distance_select = "NULL::double precision"
    distance_params: list[Any] = []
    lat, lng = _float_arg("lat"), _float_arg("lng")
    if (lat is None) != (lng is None):
        raise BadRequest("lat and lng must be given together")
    if lat is not None:
        radius = _float_arg("radius_km")
        radius = 10.0 if radius is None else radius
        if not (0 < radius <= MAX_RADIUS_KM):
            raise BadRequest(f"radius_km must be greater than 0 and at most {MAX_RADIUS_KM:g}")
        geo = geo_radius_clause(lat, lng, radius)
        where.append(geo["where_sql"])
        params.extend(geo["where_params"])
        distance_select = geo["distance_sql"]
        distance_params = geo["distance_params"]
    elif sort_key == "distance":
        raise BadRequest("sort=distance requires lat and lng")

    if sort_key == "distance":
        order_by = "distance_km ASC, lead_score DESC NULLS LAST"
    elif sort_key in SORTS:
        order_by = SORTS[sort_key]
    else:
        raise BadRequest(f"Invalid sort. Allowed: {', '.join([*SORTS, 'distance'])}")

    return {
        "where": " AND ".join(where) if where else "TRUE",
        "params": params,
        "order_by": order_by,
        "distance_select": distance_select,
        "distance_params": distance_params,
    }


# Params that page or order a result set without narrowing it.
# include_low_value only widens the list (the page's default shows everything), so it is not a paid filter either.
_NON_FILTER_ARGS = {"page", "per_page", "sort", "include_low_value"}


def _is_free_request() -> bool:
    """Free: paging through a query already paid for on page 1, and the unfiltered
    default list, which is what opening Planning Leads shows. Only a keyword or filter
    search costs credits, so looking at the module never spends one by surprise."""
    try:
        if int(request.args.get("page") or 1) > 1:
            return True
    except ValueError:
        return False
    return not any(v.strip() for k, v in request.args.items(multi=True) if k not in _NON_FILTER_ARGS)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@planning_bp.route("/api/planning/search", methods=["GET"])
@rate_limit(RATE_LIMIT_SEARCH)
def planning_search():
    gate = _plan_gate()
    if gate:
        return gate
    try:
        built = _build_search()
        page = _int_arg("page", 1, lo=1)
        per_page = _int_arg("per_page", DEFAULT_PER_PAGE, lo=1, hi=MAX_PER_PAGE)
    except BadRequest as exc:
        return jsonify({"error": str(exc)}), 400
    return _charged_search(built, page, per_page)


# Charging is applied only after validation above, so a malformed request never costs a
# credit. The lambda resolves the connection factory at call time because
# init_planning_blueprint() runs after this module is imported.
@require_credits(CREDIT_COST_PLANNING_SEARCH, "planning_search", lambda: _get_connection(), ref=lambda _c: request.args.get("q") and f"Search: {request.args.get('q')}",
                 skip_if=_is_free_request)
def _charged_search(built: dict[str, Any], page: int, per_page: int):
    sql = f"""
        SELECT {", ".join(LIST_COLUMNS)},
               {built["distance_select"]} AS distance_km,
               COUNT(*) OVER () AS _total
        FROM planning_applications
        WHERE {built["where"]}
        ORDER BY {built["order_by"]}
        LIMIT %s OFFSET %s
    """
    params = built["distance_params"] + built["params"] + [per_page, (page - 1) * per_page]
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = _fetch_dicts(cur)
    finally:
        conn.close()

    total = rows[0].pop("_total") if rows else 0
    # The same application is often registered twice with different reference numbers (a resubmission, or a
    # parent and a linked record): same authority, site and wording, listed back to back. Show it once.
    seen_apps: set[tuple] = set()
    unique_rows = []
    for r in rows:
        key = (
            r.get("authority"),
            " ".join(str(r.get("description") or "").lower().split()),
            " ".join(str(r.get("address") or "").lower().split()),
            str(r.get("start_date") or ""),
        )
        if key[1] and key in seen_apps:
            continue
        seen_apps.add(key)
        unique_rows.append(r)
    rows = unique_rows
    results = []
    for r in rows:
        r.pop("_total", None)
        if r.get("distance_km") is not None:
            r["distance_km"] = round(r["distance_km"], 2)
        else:
            r.pop("distance_km", None)
        results.append(_mark_consultation(_with_breakdown(r)))

    return jsonify({
        "results": results,
        "total": total,
        "page": page,
        "per_page": per_page,
        "pages": math.ceil(total / per_page) if total else 0,
        "source": "UK PlanIt (planit.org.uk), from local planning authority public registers",
    })


# Enough pins to see a region's pattern, few enough to render instantly and to keep this
# endpoint from being a bulk export. The client narrows with the viewport box to see more.
MAP_MAX_POINTS = 500


@planning_bp.route("/api/planning/map", methods=["GET"])
@rate_limit(RATE_LIMIT_SEARCH)
def planning_map():
    """Compact map points for the current filters, optionally limited to the visible map box.

    Takes every filter /api/planning/search takes, plus south/west/north/east (all four or none).
    Returns the highest-scoring MAP_MAX_POINTS applications that have coordinates. Not charged:
    it is another view of a query the list already ran (which the list itself charges for), and
    it carries no description text beyond a short excerpt.
    """
    gate = _plan_gate()
    if gate:
        return gate
    try:
        built = _build_search()
        box = {k: _float_arg(k) for k in ("south", "west", "north", "east")}
        given = [v is not None for v in box.values()]
        if any(given) and not all(given):
            raise BadRequest("south, west, north and east must be given together")
        if all(given) and not (-90 <= box["south"] < box["north"] <= 90 and -180 <= box["west"] < box["east"] <= 180):
            raise BadRequest("Invalid map bounds")
    except BadRequest as exc:
        return jsonify({"error": str(exc)}), 400

    where = f"({built['where']}) AND latitude IS NOT NULL AND longitude IS NOT NULL"
    params: list[Any] = list(built["params"])
    if all(given):
        where += " AND latitude BETWEEN %s AND %s AND longitude BETWEEN %s AND %s"
        params += [box["south"], box["north"], box["west"], box["east"]]

    sql = f"""
        SELECT id, latitude, longitude, lead_score, app_size, app_state, app_type, authority, address,
               LEFT(description, 160) AS description, agent_company,
               COUNT(*) OVER () AS _total
        FROM planning_applications
        WHERE {where}
        ORDER BY {SORTS["lead_score"]}
        LIMIT %s
    """
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params + [MAP_MAX_POINTS])
            rows = _fetch_dicts(cur)
    finally:
        conn.close()

    total = rows[0]["_total"] if rows else 0
    points = []
    for r in rows:
        r.pop("_total", None)
        r["latitude"], r["longitude"] = float(r["latitude"]), float(r["longitude"])
        points.append(r)
    return jsonify({
        "points": points,
        "total_with_location": total,
        "shown": len(points),
        "capped": total > len(points),
        "max_points": MAP_MAX_POINTS,
    })


@planning_bp.route("/api/planning/application/<path:app_id>", methods=["GET"])
def planning_application(app_id: str):
    gate = _plan_gate()
    if gate:
        return gate
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"SELECT {', '.join(DETAIL_COLUMNS)} FROM planning_applications WHERE id = %s",
                (app_id,),
            )
            rows = _fetch_dicts(cur)
            if not rows:
                return jsonify({"error": "Not found"}), 404
            app = rows[0]

            nearby: list[dict[str, Any]] = []
            if app.get("latitude") is not None and app.get("longitude") is not None:
                geo = geo_radius_clause(app["latitude"], app["longitude"], NEARBY_RADIUS_KM)
                cur.execute(
                    f"""
                    SELECT id, description, address, app_size, app_state, app_type,
                           n_dwellings, start_date, lead_score, {geo["distance_sql"]} AS distance_km
                    FROM planning_applications
                    WHERE id <> %s AND {geo["where_sql"]} AND {OPPORTUNITIES_SQL}
                    ORDER BY lead_score DESC NULLS LAST
                    LIMIT 5
                    """,
                    [*geo["distance_params"], app_id, *geo["where_params"]],
                )
                for n in _fetch_dicts(cur):
                    n["distance_km"] = round(n["distance_km"], 2)
                    nearby.append(_serialize(n))
    finally:
        conn.close()

    result = _mark_consultation(_with_breakdown(app))
    result["nearby"] = nearby
    return jsonify(result)


@planning_bp.route("/api/planning/application/<path:app_id>/find-applicant", methods=["POST"])
@csrf_required
@rate_limit(RATE_LIMIT_SEARCH)
def planning_find_applicant(app_id: str):
    """Ask the council's own page who the applicant is (one request). A company found is kept on the application, so it is asked once."""
    gate = _plan_gate()
    if gate:
        return gate
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT detail_url, applicant_company, description FROM planning_applications WHERE id = %s", (app_id,))
            row = cur.fetchone()
            if not row:
                return jsonify({"error": "Not found"}), 404
            detail_url, stored, description = row
            known, source = applicant.resolve({"applicant_company": stored, "description": description})
            if known:
                return jsonify({"applicant": known, "source": source, "reason": None})
            found = applicant.fetch_council_applicant(detail_url)
            if found.get("applicant") and found.get("company"):
                cur.execute("UPDATE planning_applications SET applicant_company = %s WHERE id = %s AND COALESCE(applicant_company, '') = ''",
                            (found["applicant"][:255], app_id))
                conn.commit()
                return jsonify({"applicant": found["applicant"], "source": "council", "reason": None})
            if found.get("applicant"):   # a private individual: shown to nobody, and not stored
                return jsonify({"applicant": None, "source": None, "reason": "The applicant is a private individual, so the name is not shown."})
            return jsonify({"applicant": None, "source": None, "reason": found.get("reason")})
    finally:
        conn.close()


@planning_bp.route("/api/planning/track/<path:app_id>", methods=["GET", "POST", "DELETE"])
@csrf_required
def planning_track(app_id: str):
    """GET: is this lead tracked, and at what stage. POST: add it to Pipeline and watch its stage. DELETE: stop (re-test 3 PN3)."""
    gate = _plan_gate()
    if gate:
        return gate
    username = session.get("username", "")
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    from tender_app import planning_track as pt
    conn = _get_connection()
    try:
        if request.method == "POST":
            info = pt.track(conn, username, app_id)
            if info is None:
                return jsonify({"error": "Not found"}), 404
            return jsonify({"ok": True, "tracked": True, **info})
        if request.method == "DELETE":
            pt.untrack(conn, username, app_id)
            return jsonify({"ok": True, "tracked": False})
        return jsonify({"ok": True, "tracked": app_id in pt.tracked_ids(conn, username)})
    finally:
        conn.close()


@planning_bp.route("/api/planning/authorities", methods=["GET"])
def planning_authorities():
    gate = _plan_gate()
    if gate:
        return gate
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT authority, country, COUNT(*) AS applications
                FROM planning_applications
                WHERE authority IS NOT NULL
                GROUP BY authority, country
                ORDER BY authority
            """)
            rows = _fetch_dicts(cur)
    finally:
        conn.close()
    return jsonify({"authorities": rows})


@planning_bp.route("/api/planning/stats", methods=["GET"])
def planning_stats():
    gate = _plan_gate()
    if gate:
        return gate
    # Takes every filter /api/planning/search takes (nation, county/authority, keyword, dates,
    # etc.) so the summary banner can reflect the active filters instead of always showing the
    # unfiltered UK-wide total -- previously the frontend just hid the banner under any filter
    # rather than show a stale, contradicting figure.
    try:
        built = _build_search()
    except BadRequest as exc:
        return jsonify({"error": str(exc)}), 400
    where, params = built["where"], built["params"]

    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(f"""
                SELECT COUNT(*),
                       COUNT(*) FILTER (WHERE start_date >= CURRENT_DATE - 7),
                       COUNT(*) FILTER (WHERE decided_date >= CURRENT_DATE - 7
                                        AND app_state IN ('Permitted', 'Conditions'))
                FROM planning_applications
                WHERE {where}
            """, params)
            total, new_7d, approved_7d = cur.fetchone()
            # One "updated" date for the whole dataset: it used to be the newest row of the filtered result, so it read
            # 30 Oct on load and 29 Oct after a keyword search (re-test 3 P6).
            cur.execute("SELECT MAX(updated_at) FROM planning_applications")
            last_updated = cur.fetchone()[0]

            breakdowns = {}
            for key, column in (("country", "country"), ("size", "app_size"),
                                ("state", "app_state"), ("type", "app_type")):
                cur.execute(
                    f"SELECT COALESCE({column}, 'Unknown'), COUNT(*) FROM planning_applications "
                    f"WHERE {where} GROUP BY 1 ORDER BY 2 DESC",
                    params
                )
                breakdowns[key] = {k: n for k, n in cur.fetchall()}
    finally:
        conn.close()
    return jsonify({
        "total": total,
        "new_last_7_days": new_7d,
        "approved_last_7_days": approved_7d,
        "last_updated": last_updated.isoformat() if last_updated else None,
        "by": breakdowns,
        "includes_low_value": request.args.get("include_low_value") in ("1", "true"),
        "excludes": "" if request.args.get("include_low_value") in ("1", "true")
        else "paperwork and householder-scale minor works (see low_value_reason on each application)",
        # Shown in the UI before searching, so a credit is never spent by surprise.
        "credit_cost_per_search": CREDIT_COST_PLANNING_SEARCH,
    })


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------

@planning_bp.route("/api/admin/planning/scheduler-status", methods=["GET"])
def planning_scheduler_status():
    denied = _require_admin()
    if denied:
        return denied
    conn = _get_connection()
    try:
        state = harvester.get_harvest_state(conn)
        with conn.cursor() as cur:
            # Authorities with no submission or decision in 60 days: usually a stale
            # PlanIt scraper for that council rather than a quiet council. Both dates
            # count, because the nightly harvest pulls decisions on old applications —
            # judging by submissions alone flags healthy authorities as stale.
            cur.execute("""
                SELECT authority, country,
                       GREATEST(MAX(start_date), MAX(decided_date)) AS latest_activity,
                       COUNT(*) AS applications
                FROM planning_applications
                GROUP BY authority, country
                HAVING GREATEST(MAX(start_date), MAX(decided_date)) < CURRENT_DATE - 60
                ORDER BY latest_activity
                LIMIT 50
            """)
            stale = [_serialize(r) for r in _fetch_dicts(cur)]
    finally:
        conn.close()
    return jsonify({
        "scheduler": harvester.get_planning_scheduler_status(),
        "harvest_state": _serialize(state),
        "possibly_stale_authorities": stale,
    })


@planning_bp.route("/api/admin/planning/harvest", methods=["POST"])
@csrf_required
def planning_trigger_harvest():
    denied = _require_admin()
    if denied:
        return denied
    if harvester.get_planning_scheduler_status().get("running"):
        return jsonify({"status": "already_running"}), 409
    # A harvest takes several minutes at PlanIt's one-request-a-minute pace, so it runs
    # in the background; poll scheduler-status for the result.
    threading.Thread(
        target=harvester.run_planning_harvest, args=(_get_db,), daemon=True, name="planning-harvest-manual",
    ).start()
    return jsonify({"status": "started"}), 202


@planning_bp.route("/api/admin/planning/suppress", methods=["POST"])
@csrf_required
def planning_suppress():
    """Remove an application and stop future harvests re-adding it (e.g. UK GDPR erasure)."""
    denied = _require_admin()
    if denied:
        return denied
    body = request.get_json(silent=True) or {}
    app_id = (body.get("id") or "").strip()
    reason = (body.get("reason") or "").strip() or None
    if not app_id:
        return jsonify({"error": "id is required"}), 400
    conn = _get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO planning_suppressions (id, reason, created_by) VALUES (%s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET reason = EXCLUDED.reason, created_by = EXCLUDED.created_by
                """,
                (app_id, reason, session.get("email") or session.get("username")),
            )
            cur.execute("DELETE FROM planning_applications WHERE id = %s", (app_id,))
            deleted = cur.rowcount
        conn.commit()
    finally:
        conn.close()
    return jsonify({"status": "suppressed", "id": app_id, "deleted": deleted})
