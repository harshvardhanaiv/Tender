import os
import re
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable

from ..deadline import enrich_deadline_fields
from ..scraper import EtendersScraper
from tender_app.search_terms import clean_text, split_terms
from . import find_tender
from .bravo_search import search_bravo_first_page
from .registry import (
    PAUSED_SOURCES,
    SOURCES,
    _fetch_ie_batch,
    _fetch_ni_portal,
    _fetch_source_batch,
    _row_identity,
    _interleave_sources,
    fan_out_terms,
    merge_term_rows,
    _sort_key,
)
from .world_portals import WORLD_PORTALS, search_world_portal

_FIRST_PAGE_SIZE = 100

# A portal's progress, as the job records it. These are the states in which a portal is finished with,
# whether or not it succeeded; every other state means the search is still waiting for it.
SETTLED_STATES = frozenset({"complete", "error", "stopped", "timeout"})
UNSETTLED_STATES = frozenset({"pending", "loading", "first_page", "fetching_all"})

# How long a search waits for one portal. A portal that has produced nothing at all within
# FIRST_PAGE_BUDGET_SEC is marked "timeout"; one that is still adding rows after FULL_LIST_BUDGET_SEC is
# marked "timeout" too, keeping the rows it had. Without a limit a single stalled portal held the whole
# search at "2 of 3 finished" for minutes (Round 27). Portals that fetch everything in one go or have to
# solve a captcha get longer. The worker thread is not killed: if it finishes late its rows are kept.
FIRST_PAGE_BUDGET_SEC = float(os.environ.get("SEARCH_PORTAL_TIMEOUT_SEC", "45"))
FULL_LIST_BUDGET_SEC = float(os.environ.get("SEARCH_PORTAL_FULL_TIMEOUT_SEC", "150"))
# Find a Tender answers in a few seconds when healthy, but every request this server makes to it waits its turn
# (one a second, more after an HTTP 429), so under load 45 s ran out while the search was still queueing.
_FIRST_PAGE_BUDGET_OVERRIDES = {"etenders_ni": 100.0, "pcs": 180.0}
# Every portal must be finished with inside 30 s (client feedback, 3 Dec: R1.1, R1.6), however many phrases: what has
# arrived by then is shown, otherwise the saved results with their time, and Retry asks again. No extra wait either.
# The portal's request is not cancelled: a late answer's rows are still kept and saved, so the next search starts from
# them. The longer limits below are what a portal would get if it were taken out of the 30 s rule with
# SEARCH_UNCAPPED_PORTALS (comma-separated portal ids), e.g. Public Contracts Scotland, which needs 2.5 to 3 minutes.
class _CappedPortals:
    """Every portal id, except those listed in SEARCH_UNCAPPED_PORTALS. Tests may swap in a plain set."""

    def __init__(self, uncapped: str = ""):
        self.uncapped = frozenset(s.strip() for s in uncapped.split(",") if s.strip())

    def __contains__(self, source_id: object) -> bool:
        return source_id not in self.uncapped


# Public Contracts Scotland is out of the limit by default: a broad search needs 2.5 to 3 minutes to read it in full.
# SEARCH_UNCAPPED_PORTALS= (empty) caps every portal. Find a Tender is back inside it (client re-test 4 Dec, A2): its saved
# notices are part of every search, so stopping the live check loses nothing that was already found.
DEFAULT_UNCAPPED_PORTALS = "pcs"
QUICK_PORTALS = _CappedPortals(os.environ.get("SEARCH_UNCAPPED_PORTALS", DEFAULT_UNCAPPED_PORTALS))
# 30 s, the client's figure (TF-R2, R2.1: "every portal finishes or stops within 30 s"). It was 45 s from 4 Dec to 7 Dec.
QUICK_PORTAL_SEC = float(os.environ.get("SEARCH_QUICK_PORTAL_SEC", "30"))
# Find a Tender's own, shorter limit: the client asked for its live check to stop at 30 s
FIND_TENDER_LIMIT_SEC = float(os.environ.get("SEARCH_FIND_TENDER_SEC", "30"))


def quick_limit(source_id: str) -> float:
    return min(QUICK_PORTAL_SEC, FIND_TENDER_LIMIT_SEC) if source_id == "find_tender" else QUICK_PORTAL_SEC
# Find a Tender stops asking for more pages this long before its limit, so it ends with its own rows and reason
_STOP_EARLY_SEC = 4.0
# v5 T5: Find a Tender keeps reading in the background for this long after the search has shown its limit. The search
# still ends at the limit (the portal says it is still reading), and what arrives later is added to the list without a
# click: the page keeps asking while a portal is "late" (late_pending), for up to 8 minutes. 0 = stop at the limit.
FIND_TENDER_LATE_SEC = float(os.environ.get("SEARCH_FIND_TENDER_LATE_SEC", "180"))
# Public Contracts Scotland answers slowly (2.5 to 3 minutes for a broad word on live, ~2 MB of page state per result page),
# so, when it is taken out of the 30 s rule, it gets 3 minutes for its first page and 10 minutes to finish listing (every other
# portal has 150 s), and keeps the rows it had if it still runs out.
# Contracts Finder has no keyword filter, so a cold search downloads its whole 180-day feed (about 400 pages) in three
# parallel windows, roughly 3 to 4 minutes, streaming matches into the results as they arrive.
_FULL_LIST_BUDGET_OVERRIDES = {"pcs": 600.0, "contracts_finder": 420.0}
WATCHDOG_TICK_SEC = 0.5

# Searches used to run to the end whether or not anyone still wanted them: 18 opened within minutes kept every portal
# request going, took all the processor and stopped the site answering (test, 31 Dec 2026). So:
#  - a tab that starts a new search lets go of its last one, and a search nobody follows any more is paused;
#  - a search nobody has asked about for this long is paused too (a closed tab). A hidden tab still asks about once a
#    minute, so it must stay well above 60 s. Coming back to a paused search carries on with the portals it was missing;
UNWATCHED_PAUSE_SEC = float(os.environ.get("SEARCH_UNWATCHED_PAUSE_SEC", "120"))
UNWATCHED_TICK_SEC = 5.0
#  - one portal is asked by at most this many searches at once; the others wait their turn, and the wait does not count
#    against the portal's own limit. After a wait as long as that limit the portal is given up on, saying why.
PORTAL_SLOTS = max(1, int(os.environ.get("SEARCH_PORTAL_SLOTS", "6")))
#    A request already sent cannot be cut off. One whose search was paused, or whose time ran out, no longer takes a place
#    from a live search, but both kinds together stay under PORTAL_SLOTS times this.
PORTAL_SLOTS_ALL_FACTOR = 2
#  - someone flicking through searches (a new one within FLICK_SEC of the last): the portals are asked only once they have
#    stayed on one for SETTLE_SEC. Saved results are on screen meanwhile.
FLICK_SEC = 10.0
SETTLE_SEC = 2.0


class _PortalQueue:
    """First come, first served places for each portal."""

    def __init__(self):
        self._cv = threading.Condition()
        self._busy: dict[str, dict[object, Callable[[], bool]]] = {}  # place -> is its search still waiting for it?
        self._line: dict[str, list[object]] = {}

    def wanted(self, source_id: str) -> bool:
        """True when a search is waiting for a place on this portal."""
        return bool(self._line.get(source_id))

    def _full(self, source_id: str) -> bool:
        places = self._busy.get(source_id, {})
        return (len(places) >= PORTAL_SLOTS * PORTAL_SLOTS_ALL_FACTOR
                or sum(1 for awaited in places.values() if awaited()) >= PORTAL_SLOTS)

    def enter(self, source_id: str, wait_sec: float, give_up: Callable[[], bool], awaited: Callable[[], bool]) -> object | None:
        """A place on the portal (hand it back with leave), or None when the wait ran out or give_up() said so."""
        ticket = object()
        end = time.monotonic() + wait_sec
        with self._cv:
            line = self._line.setdefault(source_id, [])
            line.append(ticket)
            try:
                while line[0] is not ticket or self._full(source_id):
                    left = end - time.monotonic()
                    if left <= 0 or give_up():
                        return None
                    self._cv.wait(min(left, 0.5))
                self._busy.setdefault(source_id, {})[ticket] = awaited
                return ticket
            finally:
                line.remove(ticket)
                self._cv.notify_all()

    def leave(self, source_id: str, place: object) -> None:
        with self._cv:
            self._busy[source_id].pop(place, None)
            self._cv.notify_all()


_PORTAL_QUEUE = _PortalQueue()
# Each Retry the user presses on a portal stopped by the 30 s limit gives it twice its limit longer (60 s), up to 8 times
RETRY_EXTRA_FACTOR = 2.0
RETRY_EXTRA_MAX_FACTOR = 8.0

# Before a portal is shown as failed the search tries once more by itself, so a passing fault or limit is not something
# the reader has to deal with. SEARCH_AUTO_RETRY=0 switches both off.
#  - a portal that failed, or Find a Tender cut short by its rate limit, is asked again after a pause;
#  - a portal that runs out of time is waited for a little longer instead: its request is still out, and starting it
#    again would throw that answer away.
AUTO_RETRY = os.environ.get("SEARCH_AUTO_RETRY", "1") != "0"
AUTO_RETRY_PAUSE_SEC = 10.0
AUTO_RETRY_RATE_LIMIT_PAUSE_SEC = 60.0
AUTO_GRACE_CAP_SEC = 90.0
_RATE_LIMITED = re.compile(r"429|rate.?limit|limiting requests", re.I)
# asking again by itself would not help: a bot check, a planned shutdown, a portal with no key
_BOT_CHECK = re.compile(r"captcha|bot check|switched off by its owner|not set up on this site", re.I)


# A comma-separated search asks a portal once per phrase, two at a time, so it gets longer (3 Dec 2026, three phrases: Sell2Wales
# needed 80 to 104 s for its first page against a 45 s limit, was shown as timed out, and each "Retry" started it over; the search ran
# 12 minutes). Contracts Finder checks every phrase against one download, so it keeps its limits.
_SEVERAL_FIRST_FACTOR, _SEVERAL_FIRST_CAP = 2.5, 360.0
_SEVERAL_FULL_FACTOR, _SEVERAL_FULL_CAP = 2.0, 600.0


def first_page_budget(source_id: str, phrases: int = 1) -> float:
    base = max(FIRST_PAGE_BUDGET_SEC, _FIRST_PAGE_BUDGET_OVERRIDES.get(source_id, 0.0))
    if source_id in QUICK_PORTALS:
        return min(base, quick_limit(source_id))
    if phrases > 1 and source_id != "contracts_finder":
        return max(base, min(base * _SEVERAL_FIRST_FACTOR, _SEVERAL_FIRST_CAP))
    return base


def full_list_budget(source_id: str, phrases: int = 1) -> float:
    base = max(FULL_LIST_BUDGET_SEC, _FULL_LIST_BUDGET_OVERRIDES.get(source_id, 0.0))
    if source_id in QUICK_PORTALS:
        return min(base, quick_limit(source_id))
    if phrases > 1 and source_id != "contracts_finder":
        base = max(base, min(base * _SEVERAL_FULL_FACTOR, _SEVERAL_FULL_CAP))
    return max(base, first_page_budget(source_id, phrases))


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

def is_invalid_tender_row(row: dict, query: str = "") -> bool:
    """Return True if row is an error page, invalid page, or synthetic fake tender."""
    if not isinstance(row, dict):
        return True
    title = str(row.get("title") or "").strip()
    desc = str(row.get("description") or "").strip()
    auth = str(row.get("contracting_authority") or "").strip()
    title_lower = title.lower()
    desc_lower = desc.lower()
    auth_lower = auth.lower()

    if not title_lower or len(title_lower) < 8:
        return True

    if any(p in title_lower or p in desc_lower for p in _INVALID_ROW_PATTERNS):
        return True

    if any(p in title_lower for p in _SYNTHETIC_ROW_PATTERNS):
        return True

    if re.search(r"contract\s*#\s*0?\d+", title_lower):
        return True

    if re.search(r"&\s*technical\s+solutions", title_lower):
        return True

    if re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", title_lower):
        return True

    if query and query.strip() and query.strip().lower() != "all":
        kw = query.strip().lower()
        prefix_match = re.match(r"^(?:supplier|winner|contractor|buyer|authority|title):\s*(.*)$", kw, re.I)
        if prefix_match:
            kw = prefix_match.group(1).strip()
        if kw and len(kw) >= 3:
            if kw in auth_lower and any(pat in auth_lower for pat in ["department of", "ministry of", "authority", "directorate", "agency"]):
                if any(phrase in auth_lower for phrase in ["housing, local government &", "& technology", "executive agency for", "government digital &", "infrastructure &"]):
                    return True
            if kw in title_lower and any(p in title_lower for p in ["technical solutions", "contract #", "implementation of", "provision of digital infrastructure"]):
                return True

    return False



# Portals whose own keyword search returns loosely related notices, so their rows must contain a query word. None at
# present: Public Contracts Scotland was here (fix plan H5) because its word was never submitted (bravo_search); it
# matches on notice text its result rows do not carry, so a local check dropped real matches.
LOOSE_MATCH_SOURCES: set[str] = set()
# Too slow to be asked a second time with another spelling.
NO_SPELLING_RETRY = {"pcs"}
_QUERY_STOP = {"and", "the", "for", "with", "from", "into", "of", "to", "in", "on", "at", "by", "a", "an", "or",
               "services", "service", "contract", "contracts", "tender", "tenders", "provision", "supply", "framework",
               "lot", "dps", "uk", "new"}


def query_terms(query: str) -> list[str]:
    q = (query or "").strip().lower()
    if not q or q == "all":
        return []
    q = re.sub(r"^(?:supplier|winner|contractor|buyer|authority|title):\s*", "", q)
    q = q.replace("&", " and ")
    return [w for w in re.findall(r"[a-z0-9]+", q) if len(w) >= 3 and w not in _QUERY_STOP]


def matches_query(row: dict, query: str, strict: bool = False) -> bool:
    """True when the row mentions a meaningful word of the query (or the query has none). "&" counts as "and".
    strict (portals that ignore the query): at least half of the words must appear, so "Thetford Activity
    Interpretation" no longer keeps every notice that says "activity" (release 5: 60 and 102 results for one real one).
    Comma-separated phrases are alternatives: a row needs to satisfy one of them, not half the words of all of them
    (3 Dec 2026: "analytics, intelligence, platform" dropped all 50 Public Contracts Scotland rows)."""
    phrases = [p for p in split_terms(query or "") if query_terms(p)]
    if len(phrases) > 1:
        return any(matches_query(row, p, strict) for p in phrases)
    terms = query_terms(query)
    if not terms:
        return True
    hay = " ".join(str(row.get(k) or "") for k in ("title", "description", "contracting_authority", "cpv", "cpv_codes",
                                                   "reference", "resource_id")).lower().replace("&", " and ")
    words = set(re.findall(r"[a-z0-9]+", hay))
    hits = sum(1 for t in terms if t in words or (len(t) >= 5 and t in hay))
    return hits >= (max(1, -(-len(terms) // 2)) if strict else 1)


@dataclass
class SearchJob:
    job_id: str
    query: str
    scope: str
    status: str  # loading | complete | error
    rows: list[dict[str, Any]] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)
    lock: threading.Lock = field(default_factory=threading.Lock)
    started_at: float = field(default_factory=time.monotonic)
    cancelled: bool = False
    cancelled_sources: set[str] = field(default_factory=set)
    # Tender ids already written to the master store for this job, so repeated polls of a
    # growing result list only store the new rows.
    upserted_ids: set[str] = field(default_factory=set)
    # True while a watchdog thread is timing this job's portals (see _watch_job)
    watchdog_running: bool = False
    # Who follows this search ("user:tab" -> when they last asked), see follow_search
    viewers: dict[str, float] = field(default_factory=dict)
    last_seen: float = field(default_factory=time.monotonic)
    # Paused because nobody follows it: the portals that were still working. None = not paused (Stop is not a pause).
    paused: list[str] | None = None
    # Its portals are not asked before this time (see SETTLE_SEC)
    ask_from: float = 0.0


_JOBS: dict[str, SearchJob] = {}
_JOBS_LOCK = threading.Lock()
# (keyword, portal) -> (rows, warning, saved at, the portal's notes). Only answers worth reusing go in:
# a portal that failed outright is not remembered, so searching again tries it again.
_PORTAL_RESULTS_CACHE: dict[tuple[str, str], tuple[list[dict[str, Any]], str | None, float, dict[str, Any]]] = {}
# The same query gives the same answer for 15 minutes (pilot, 13 Nov: "Hertfordshire Police" returned 7 tenders, then
# 6 a few minutes later, because Find a Tender rate-limited the second search). "Retry" on a portal still refetches.
RESULTS_FRESH_SEC = 900
# When a portal fails or times out, its last good answer to this query (up to 6 hours old) is shown and labelled
# with its time, rather than dropping tenders the user saw a moment ago.
RESULTS_STALE_SEC = 6 * 3600


def _stale_answer(keyword: str, source_id: str):
    hit = _PORTAL_RESULTS_CACHE.get(((keyword or "").strip().lower(), source_id))
    if not hit:
        return None
    rows, _err, saved, notes = hit
    if not rows or time.time() - saved > RESULTS_STALE_SEC:
        return None
    return rows, saved, notes


def _stale_message(label: str, saved: float, why: str) -> str:
    why = (why or "the portal did not answer").strip().rstrip(".")
    return (f"{label} results are from {time.strftime('%H:%M', time.localtime(saved))} ({why[:140]}). "
            "Retry this portal to refresh them.")


def get_job(job_id: str) -> SearchJob | None:
    with _JOBS_LOCK:
        return _JOBS.get(job_id)


def _log(job: SearchJob, message: str) -> None:
    """One server-log line per portal milestone and one when the search finishes, so a report like
    "it completed but a portal's rows are missing" can be traced to what each portal returned."""
    print(f"[search {job.job_id[:8]} {job.query[:40]!r}] {message}", flush=True)


def _sources_for_scope(scope: str) -> dict[str, dict[str, str]]:
    if scope == "all":
        return {sid: cfg for sid, cfg in SOURCES.items() if sid not in PAUSED_SOURCES}
    # Support comma-separated list of portal IDs
    ids = [s.strip() for s in scope.split(",") if s.strip()]
    if len(ids) == 1:
        return {ids[0]: SOURCES[ids[0]]} if ids[0] in SOURCES else {}
    return {sid: SOURCES[sid] for sid in ids if sid in SOURCES and sid not in PAUSED_SOURCES}


def _fetch_source_first_page(
    source_id: str, cfg: dict[str, str], keyword: str, notes: dict[str, Any] | None = None,
    *,
    on_partial: Callable[[list[dict[str, Any]]], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> tuple[str, list[dict[str, Any]], str | None, int | None]:
    """First page per portal. A comma-separated keyword is searched term by term and merged (Contracts
    Finder checks all terms against one feed instead). `on_partial` is given the rows of the terms answered so
    far, so a five-phrase search shows each phrase's results as they come and keeps them if a later one stalls."""
    if cfg["type"] != "contracts_finder":
        sub_notes: dict[str, dict[str, Any]] = {}
        answered: dict[str, list[dict[str, Any]]] = {}
        answered_lock = threading.Lock()

        def one(term: str):
            n: dict[str, Any] = {}
            sub_notes[term] = n
            if should_stop and should_stop():
                return source_id, [], None, None
            result = _fetch_one_with_variant(source_id, cfg, term, n)
            if on_partial and not result[2]:
                with answered_lock:
                    answered[term] = [dict(r) for r in result[1]]
                    so_far = merge_term_rows([(t, [dict(r) for r in rows]) for t, rows in answered.items()])
                    on_partial(so_far)
            return result

        fanned = fan_out_terms(keyword, one)
        if fanned is not None:
            good = [(t, r) for t, r in fanned if not isinstance(r, Exception)]
            if not good:
                raise next(r for _, r in fanned if isinstance(r, Exception))
            if notes is not None:
                avail = [n.get("available") for n in sub_notes.values() if n.get("available") is not None]
                if avail:
                    notes["available"] = sum(avail)
            errs = [r[2] for _, r in good if r[2]] + [str(r) for _, r in fanned if isinstance(r, Exception)]
            hints = [r[3] for _, r in good if r[3] is not None]
            return source_id, merge_term_rows([(t, r[1]) for t, r in good]), (errs[0] if errs and not any(r[1] for _, r in good) else None), (sum(hints) if hints else None)
    return _fetch_one_with_variant(source_id, cfg, keyword, notes)


def ampersand_variant(term: str) -> str | None:
    """"Print and Signage" <-> "Print & Signage": portals match titles literally (fix plan R11)."""
    t = term or ""
    if len(t.split()) > 6:  # a pasted paragraph, not a name: a second request would find nothing either
        return None
    if "&" in t:
        return re.sub(r"\s*&\s*", " and ", t).strip()
    if re.search(r"\band\b", t, re.I):
        return re.sub(r"\s+and\s+", " & ", t, flags=re.I).strip()
    return None


def _fetch_one_with_variant(source_id: str, cfg: dict[str, str], keyword: str, notes: dict[str, Any] | None = None):
    """One portal query; if it finds nothing and the keyword has "&" or "and", try the other spelling once."""
    sid, rows, err, hint = _fetch_source_first_page_one(source_id, cfg, keyword, notes)
    alt = ampersand_variant(keyword) if not rows else None
    if alt and alt != keyword:
        try:
            sid2, rows2, err2, hint2 = _fetch_source_first_page_one(source_id, cfg, alt, notes)
            if rows2:
                return sid2, rows2, err2, hint2
        except Exception:  # noqa: BLE001 - the first answer stands
            pass
    return sid, rows, err, hint


def _fetch_source_first_page_one(
    source_id: str, cfg: dict[str, str], keyword: str, notes: dict[str, Any] | None = None
) -> tuple[str, list[dict[str, Any]], str | None, int | None]:
    """One page per portal. `notes`, when given, receives extra facts about the answer (`available`:
    how many notices the portal says match, where it tells us)."""
    if cfg["type"] == "etenders":
        if source_id == "etenders_ie":
            scraper = EtendersScraper(
                delay_seconds=0.15,
                page_size=_FIRST_PAGE_SIZE,
                base_url=cfg["base_url"],
            )
            rows, summary = scraper.search_description_page(keyword, page=1)
            for row in rows:
                row["source"] = source_id
                row["source_label"] = cfg["label"]
            total = summary["total"] if summary else None
            return source_id, rows, None, total
        batch, err = _fetch_ni_portal(source_id, cfg, keyword)
        return source_id, batch, err, None
    elif cfg["type"] == "find_tender":
        from .find_tender import search_find_tender_first_page
        info: dict[str, Any] = {}
        batch = search_find_tender_first_page(
            keyword=keyword,
            source_id=source_id,
            source_label=cfg["label"],
            info=info,
        )
        if notes is not None and info.get("total") is not None:
            notes["available"] = info["total"]
        return source_id, batch, None, None
    elif cfg["type"] == "contracts_finder":
        from .contracts_finder import search_contracts_finder_first_page
        batch = search_contracts_finder_first_page(
            keyword=keyword,
            source_id=source_id,
            source_label=cfg["label"],
        )
        return source_id, batch, None, None
    elif cfg["type"] == "procontract":
        # No dedicated first-page-only fetcher -- ProContract is capped at 15 pages / 150
        # results (see procontract._MAX_PAGES), small enough that running the full fetch here
        # and skipping phase 2 below (see the etenders_ni/meta skip a few lines down in
        # _portal_worker) is simpler and cheaper than a second, duplicate full pass. Without
        # this branch, cfg["type"] "procontract" matched none of the elifs above and fell
        # through to the Bravo/PCS fallback at the bottom of this function, which built a
        # search URL against the wrong site (PCS's Search_MainPage.aspx, not ProContract's
        # Opportunities/Index) and could take its full 120s per-request timeout to fail --
        # this was the Round 20 "3rd of 3 portals never completes" hang (procontract was the
        # 3rd England portal; see REGION_PORTAL_IDS.England in app.js).
        from .procontract import search_procontract
        try:
            batch = search_procontract(
                keyword=keyword,
                source_id=source_id,
                source_label=cfg["label"],
            )
            return source_id, batch, None, None
        except Exception as exc:
            return source_id, [], str(exc), None
    elif cfg["type"] == "nepo_open":
        # One request for the whole public list, filtered here, so phase 2 is skipped for it below.
        from .nepo_open import search_nepo_open
        try:
            batch = search_nepo_open(
                keyword=keyword,
                source_id=source_id,
                source_label=cfg["label"],
            )
            return source_id, batch, None, None
        except Exception as exc:
            return source_id, [], str(exc), None
    elif cfg["type"] == "eu_supply_ctm":
        # A complete fetch (one to three pages of 100), so phase 2 is skipped for it below.
        from .eu_supply_ctm import search_eu_supply_ctm
        try:
            batch = search_eu_supply_ctm(
                keyword=keyword,
                site_root=cfg["site_root"],
                branding=cfg["branding"],
                source_id=source_id,
                source_label=cfg["label"],
            )
            return source_id, batch, None, None
        except Exception as exc:
            return source_id, [], str(exc), None
    elif cfg["type"] == "gca_agreements" or source_id == "gca_agreements":
        from .gca_agreements import search_gca_agreements_first_page
        batch = search_gca_agreements_first_page(
            keyword=keyword,
            source_id=source_id,
            source_label=cfg["label"],
        )
        return source_id, batch, None, None
    elif source_id in WORLD_PORTALS:
        batch, err = search_world_portal(source_id, keyword, notes)
        return source_id, batch, err, None
    elif cfg["type"] == "meta":
        from .meta_search import search_meta_portal
        batch = search_meta_portal(
            keyword=keyword,
            source_id=source_id,
            source_label=cfg["label"],
            domain=cfg["domain"],
        )
        return source_id, batch, None, None
    elif source_id == "boamp" or cfg.get("type") == "boamp":
        from .boamp_api import search_boamp_api
        batch, err = search_boamp_api(keyword=keyword)
        return source_id, batch, err, None

    batch = search_bravo_first_page(
        site_root=cfg["site_root"],
        keyword=keyword,
        source_id=source_id,
        source_label=cfg["label"],
    )
    return source_id, batch, None, None


def _rows_by_source(
    merged: list[dict[str, Any]], sources: dict[str, dict[str, str]]
) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {sid: [] for sid in sources}
    for row in merged:
        sid = row.get("source")
        if sid in out:
            out[sid].append(row)
    return out


def _finalize_job_meta(
    job: SearchJob,
    sources: dict[str, dict[str, str]],
    rows_by_source: dict[str, list[dict[str, Any]]],
) -> None:
    merged = _interleave_sources(rows_by_source)
    job.rows = merged
    # The portals outside the 30 s limit (Public Contracts Scotland): once only they are left the page calls the results
    # ready instead of "searching" for another 2-3 minutes (UI test 9 Dec, bug 7)
    job.meta["uncapped"] = sorted(sid for sid in sources if sid not in QUICK_PORTALS)
    job.meta["quick_limit_sec"] = QUICK_PORTAL_SEC
    # Use API-reported total_hint for portals still loading their full list,
    # so the sidebar immediately shows the correct total (e.g. 549) rather
    # than just the first-page batch count (e.g. 50).
    totals_hint = job.meta.get("source_totals_hint", {})
    progress = job.meta.get("source_progress", {})
    still_loading_states = {"loading", "first_page", "fetching_all", "pending"}
    source_counts = {}
    for sid in sources:
        fetched = len(rows_by_source.get(sid, []))
        hint = totals_hint.get(sid)
        is_loading = progress.get(sid, "pending") in still_loading_states
        # If still loading and we have an API hint that is larger than
        # what we've fetched so far, show the hint so the sidebar is accurate.
        if hint is not None and is_loading and hint > fetched:
            source_counts[sid] = hint
        else:
            source_counts[sid] = fetched
    job.meta["source_counts"] = source_counts
    job.meta["total"] = len(merged)
    # "loading" is exactly the portals the search is still waiting for: every portal that is finished
    # with, successfully or not (stopped and timed-out ones included), is settled and not listed.
    loading = [
        sid
        for sid in sources
        if job.meta.get("source_progress", {}).get(sid) not in SETTLED_STATES
    ]
    job.meta["loading_sources"] = loading
    job.meta["pending_sources"] = list(loading)
    job.meta["total_sources_count"] = len(sources)
    job.meta["totalExact"] = not loading
    job.meta["urgent_count"] = sum(
        1 for r in merged if r.get("deadline_urgency") == "critical"
    )
    job.meta["soon_count"] = sum(1 for r in merged if r.get("deadline_urgency") == "soon")


def _set_state(job: SearchJob, source_id: str, state: str) -> None:
    """Record a portal's progress as its worker reports it (job.lock held).

    Once a portal has settled (finished, failed, been stopped, or been given up on) its state is final
    as far as workers go: a page or a failure that arrives afterwards keeps its rows but cannot re-open
    the portal or change how it ended. The one exception is a portal that was timed out and then
    answers successfully after all: it becomes "complete", flagged `late`, and its rows are kept.
    (Retrying or resuming a portal resets it explicitly, outside this function.) The moment a portal
    settles is remembered, for its duration."""
    progress = job.meta.setdefault("source_progress", {})
    current = progress.get(source_id)
    if current in SETTLED_STATES:
        if not (current == "timeout" and state == "complete"):
            return
        job.meta.setdefault("_late", {})[source_id] = True
        job.meta.setdefault("errors", {}).pop(source_id, None)  # the "did not respond in time" note is out of date
    progress[source_id] = state
    if state in SETTLED_STATES:
        job.meta.setdefault("_portal_times", {}).setdefault(source_id, {}).setdefault("end", time.monotonic())


def _update_job_portal(
    job: SearchJob,
    sources: dict[str, dict[str, str]],
    source_id: str,
    batch: list[dict[str, Any]],
    *,
    progress: str,
    err: str | None = None,
    elapsed_sec: float | None = None,
    total_hint: int | None = None,
) -> None:
    # Filter out fake / error / synthetic rows before updating job state
    batch = [r for r in batch if not is_invalid_tender_row(r, job.query)]
    if source_id in LOOSE_MATCH_SOURCES:
        batch = [r for r in batch if matches_query(r, job.query, strict=True)]
    for row in batch:
        enrich_deadline_fields(row)
    batch.sort(key=_sort_key)

    with job.lock:
        # Stopped by the user: an answer still on its way is dropped, so Stop really stops the list changing (UI test
        # 9 Dec: "5 of 7 portals finished" became "7 of 7" and the rows changed after Stop). Resume asks the portal again.
        if (job.cancelled or source_id in job.cancelled_sources) and \
                (job.meta.get("source_progress") or {}).get(source_id) == "stopped":
            return
        rows_by_source = _rows_by_source(job.rows, sources)
        seeded = (job.meta.get("_seeded") or {}).get(source_id)
        # A retried portal keeps what it had until the new attempt reads the whole list without a warning: its first
        # page, or another cut-short answer, must not shrink the table.
        kept = (job.meta.get("_kept") or {}).get(source_id)
        if kept:
            if progress == "complete" and not err:
                job.meta["_kept"].pop(source_id, None)
            elif batch:
                batch = _keeping(batch, kept)
                batch.sort(key=_sort_key)
        if batch or not rows_by_source.get(source_id):
            rows_by_source[source_id] = batch
            if seeded and batch:
                job.meta["_seeded"].pop(source_id, None)
        elif seeded and progress == "complete" and not err:
            rows_by_source[source_id] = []  # the portal answered and has nothing now: the saved copy is out of date
            job.meta["_seeded"].pop(source_id, None)
        _set_state(job, source_id, progress)
        job.meta.setdefault("source_timings_sec", {})
        if elapsed_sec is not None:
            job.meta["source_timings_sec"][source_id] = elapsed_sec
        if total_hint is not None:
            job.meta.setdefault("source_totals_hint", {})[source_id] = total_hint
        if err:
            job.meta.setdefault("errors", {})[source_id] = err
        elif batch and source_id in (job.meta.get("errors") or {}):
            job.meta["errors"].pop(source_id, None)
        _finalize_job_meta(job, sources, rows_by_source)
        _complete_if_settled(job, sources)
        if job.cancelled or source_id in job.cancelled_sources:
            return


def _keeping(rows: list[dict[str, Any]], earlier: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`rows` plus any row of `earlier` it does not contain."""
    have = {_row_identity(r) for r in rows}
    return rows + [dict(r) for r in earlier if _row_identity(r) not in have]


def _portal_worker(
    job: SearchJob,
    source_id: str,
    cfg: dict[str, str],
    keyword: str,
    sources: dict[str, dict[str, str]],
) -> None:
    keyword = keyword.strip()
    cache_key = (keyword.lower(), source_id)
    with job.lock:
        attempts = job.meta.setdefault("_attempts", {})
        attempt = attempts[source_id] = attempts.get(source_id, 0) + 1

    def replaced() -> bool:
        """A retry or resume has started this portal again: what this thread still brings belongs to no one."""
        return job.meta["_attempts"].get(source_id) != attempt

    def unwanted() -> bool:
        return replaced() or job.cancelled or source_id in job.cancelled_sources

    def awaited() -> bool:
        return not unwanted() and source_id not in job.meta.get("_gave_up", ())

    place = None

    with job.lock:
        # when this portal was first asked: an automatic second try is part of the same wait, for the limit and the time shown
        first_asked = job.meta.setdefault("_first_asked", {}).setdefault(source_id, time.monotonic())
    began = first_asked if source_id in QUICK_PORTALS else time.monotonic()

    def time_left() -> float:
        extra = (job.meta.get("_grace") or {}).get(source_id, 0.0)  # a Retry's longer wait (RETRY_EXTRA_SEC)
        return full_list_budget(source_id, len(split_terms(keyword))) + extra - (time.monotonic() - began)

    def stop_reading() -> bool:
        limit = full_list_budget(source_id, len(split_terms(keyword))) + (job.meta.get("_grace") or {}).get(source_id, 0.0)
        if unwanted():
            return True
        if source_id == "find_tender" and FIND_TENDER_LATE_SEC > 0:
            # read on past the limit; the rows come in as late results. Another search waiting for its turn goes first.
            return time_left() <= -FIND_TENDER_LATE_SEC or (time_left() <= 0 and _PORTAL_QUEUE.wanted(source_id))
        return source_id in QUICK_PORTALS and time_left() <= min(_STOP_EARLY_SEC, limit * 0.15)

    with job.lock:
        # the watchdog times a portal from here, not from when the search was submitted
        job.meta.setdefault("_portal_times", {})[source_id] = {"start": began}
        job.meta.setdefault("_late", {}).pop(source_id, None)
        job.meta.setdefault("_gave_up", set()).discard(source_id)
        job.meta.setdefault("_working", set()).add(source_id)
    try:
        # Check cache
        if cache_key in _PORTAL_RESULTS_CACHE:
            batch, err, timestamp, cached_notes = _PORTAL_RESULTS_CACHE[cache_key]
            if time.time() - timestamp < RESULTS_FRESH_SEC:
                if cached_notes:
                    with job.lock:
                        job.meta.setdefault("portal_notes", {}).setdefault(source_id, {}).update(cached_notes)
                _update_job_portal(
                    job,
                    sources,
                    source_id,
                    batch,
                    progress="complete",
                    err=err,
                    elapsed_sec=0.0,
                )
                return

        # Check if cancelled
        if job.cancelled or source_id in job.cancelled_sources:
            with job.lock:
                _set_state(job, source_id, "stopped")
                _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
            return

        asked_for_place = time.monotonic()
        while time.monotonic() < job.ask_from and not unwanted():
            time.sleep(0.1)
        if not unwanted():
            place = _PORTAL_QUEUE.enter(source_id, first_page_budget(source_id), unwanted, awaited)
        waited = time.monotonic() - asked_for_place
        if unwanted():
            return
        if place is None:
            with job.lock:
                _give_up_on_portal(job, sources, source_id, waited, "was not asked, because many searches are running at the moment",
                                   asked=False)
            return
        if waited > 0.2:
            with job.lock:  # the wait for a turn is not the portal's time
                began += waited
                job.meta["_first_asked"][source_id] = job.meta["_first_asked"].get(source_id, began) + waited
                job.meta["_portal_times"][source_id] = {"start": began}

        with job.lock:
            _set_state(job, source_id, "loading")
            # The last answer to this search (older than the 15-minute window) is shown at once, while the portal is
            # asked again; the fresh answer replaces it (or empties it, if the portal now has nothing).
            seed = _stale_answer(keyword, source_id)
            if seed and not _rows_by_source(job.rows, sources).get(source_id):
                seeded_rows = [dict(r) for r in seed[0]]
                rows_now = _rows_by_source(job.rows, sources)
                rows_now[source_id] = seeded_rows
                job.meta.setdefault("_seeded", {})[source_id] = seed[1]
                job.meta.setdefault("_saved_at", {})[source_id] = seed[1]
                _finalize_job_meta(job, sources, rows_now)

        # Stagger requests going to the same family of gov.uk domains (Find a Tender and Contracts Finder)
        if source_id == "contracts_finder":
            time.sleep(1.5)

        # Phase 1 — first page (show in UI as soon as this portal responds)
        t0 = time.monotonic()
        notes: dict[str, Any] = {}
        extra: dict[str, Any] = {}
        if len(split_terms(keyword)) > 1 and cfg.get("type") != "contracts_finder":
            def _push_term(rows: list[dict[str, Any]]) -> None:
                if not replaced():
                    _update_job_portal(job, sources, source_id, rows, progress="first_page")

            extra = {"on_partial": _push_term, "should_stop": unwanted}
        sid, preview, err, total_hint = _fetch_source_first_page(source_id, cfg, keyword, notes, **extra)
        if replaced():
            return
        first_page_sec = round(time.monotonic() - t0, 1)
        if notes:
            with job.lock:
                job.meta.setdefault("portal_notes", {}).setdefault(source_id, {}).update(notes)
        _update_job_portal(
            job,
            sources,
            sid,
            preview,
            progress="first_page",
            err=err,
            elapsed_sec=first_page_sec,
            total_hint=total_hint,
        )
        _log(job, f"{source_id} first page: {len(preview)} rows in {first_page_sec}s" + (f", error: {err}" if err else ""))

        if err and not preview:
            stale = _stale_answer(keyword, source_id)
            if stale:
                with job.lock:
                    job.meta.setdefault("_saved_at", {})[source_id] = stale[1]
                _update_job_portal(job, sources, source_id, stale[0], progress="complete",
                                   err=_stale_message(cfg.get("label", source_id), stale[1], str(err)))
                return
            with job.lock:
                _set_state(job, source_id, "error")
                _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
            return

        # NI, Meta and ProContract are each already a complete fetch in phase 1 above
        # (captcha/time/domain for NI and Meta; ProContract's own small page cap) -- skip a
        # second, duplicate full pass.
        if (source_id == "etenders_ni" or source_id in WORLD_PORTALS
                or cfg.get("type") in ("meta", "procontract", "eu_supply_ctm", "nepo_open")):
            if not err and (job.meta.get("_kept") or {}).get(source_id):
                # a retry that read everything: the fresh list replaces the one kept from before
                _update_job_portal(job, sources, sid, preview, progress="complete")
            with job.lock:
                _set_state(job, source_id, "complete")
                # loading_sources is derived from source_progress and only _finalize_job_meta
                # recomputes it. Without this, a portal that finished here stayed listed as still
                # loading until some other portal happened to update the job, so the "N of M
                # finished" banner under-counted (e.g. "1 of 3" with two portals already done).
                _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
                _complete_if_settled(job, sources)
            _PORTAL_RESULTS_CACHE[cache_key] = (preview, err, time.time(), dict(notes))
            return

        # Phase 2 — full list for this portal (continues in parallel with other portals)
        # Check if cancelled
        if job.cancelled or source_id in job.cancelled_sources:
            with job.lock:
                _set_state(job, source_id, "stopped")
                _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
            return

        with job.lock:
            _set_state(job, source_id, "fetching_all")

        t1 = time.monotonic()
        full_notes: dict[str, Any] = {}
        if source_id == "etenders_ie":
            # Ireland has no result cap, so a big search takes a while: show rows as pages
            # arrive instead of only when the whole list is done.
            def _push_partial(partial: list[dict[str, Any]]) -> None:
                _update_job_portal(job, sources, source_id, _keeping(partial, preview), progress="fetching_all")

            sid = source_id
            full_batch, completed = _fetch_ie_batch(
                source_id,
                cfg,
                keyword,
                on_progress=_push_partial,
                should_stop=unwanted,
            )
            full_err = None
            if not completed:
                return  # stopped part-way: keep the rows found so far, don't cache a partial list
            if len(split_terms(keyword)) > 1:
                full_batch = _keeping(full_batch, preview)
        else:
            if source_id == "contracts_finder":
                # a cold Contracts Finder scan takes minutes: show matches as the feed downloads
                def _push_cf_partial(partial: list[dict[str, Any]]) -> None:
                    _update_job_portal(job, sources, source_id, partial, progress="fetching_all")

                sid, full_batch, full_err = _fetch_source_batch(
                    source_id, cfg, keyword, full_notes,
                    on_progress=_push_cf_partial,
                    should_stop=unwanted,
                )
                if unwanted():
                    return  # stopped part-way: what was read is not the whole answer, so it is not kept for the next search
            elif cfg.get("type") == "find_tender":
                def _push_full(rows: list[dict[str, Any]]) -> None:
                    if not replaced():
                        _update_job_portal(job, sources, source_id, _keeping(rows, preview), progress="fetching_all")

                several = len(split_terms(keyword)) > 1
                sid, full_batch, full_err = _fetch_source_batch(source_id, cfg, keyword, full_notes,
                                                                on_progress=_push_full if several else None,
                                                                should_stop=stop_reading)
                if replaced():
                    return
                if unwanted():
                    return  # stopped part-way: keep the rows already shown, don't cache a partial list
                read_something = bool(full_batch)  # a full read that got nothing is not an answer worth reusing
                if several or full_err:  # a read cut short still has the rows the first page gave
                    full_batch = _keeping(full_batch, preview)
                if time_left() > _STOP_EARLY_SEC:
                    try:  # nationwide notices are placed by the buyer's address, for the county filter
                        find_tender.attach_buyer_places(full_batch, budget_sec=min(6.0, time_left() - _STOP_EARLY_SEC))
                    except Exception as exc:  # noqa: BLE001 - a refinement: never cost the search its rows
                        _log(job, f"buyer addresses skipped: {exc}")
            elif source_id == "sell2wales":
                # rows as each result page arrives, so a list stopped at its limit keeps every page read so far
                # (re-test 9 Dec: Retry waited 90 s and still ended with the first page's 30 rows)
                def _push_wales(rows: list[dict[str, Any]]) -> None:
                    if not replaced():
                        _update_job_portal(job, sources, source_id, _keeping(rows, preview), progress="fetching_all")

                sid, full_batch, full_err = _fetch_source_batch(source_id, cfg, keyword, full_notes,
                                                                on_progress=_push_wales, should_stop=stop_reading)
                if replaced() or unwanted():
                    return
                if stop_reading():
                    return  # stopped part-way at the limit: the rows read stay on screen, the watchdog says so
            elif source_id == "pcs":
                sid, full_batch, full_err = _fetch_source_batch(source_id, cfg, keyword, full_notes, should_stop=unwanted)
                if unwanted():
                    return
            else:
                sid, full_batch, full_err = _fetch_source_batch(source_id, cfg, keyword, full_notes)
            if full_notes:
                with job.lock:
                    job.meta.setdefault("portal_notes", {}).setdefault(source_id, {}).update(full_notes)
        if full_err:
            full_batch = _keeping(full_batch, (job.meta.get("_kept") or {}).get(source_id) or [])
        if (full_batch or not full_err) and not (full_err and cfg.get("type") == "find_tender" and not read_something):
            _PORTAL_RESULTS_CACHE[cache_key] =(full_batch, full_err, time.time(), {**notes, **full_notes})
        full_sec = round(time.monotonic() - t1, 1)
        _update_job_portal(
            job,
            sources,
            sid,
            full_batch,
            progress="complete",
            err=full_err,
            elapsed_sec=full_sec,
        )
        _log(job, f"{source_id} complete: {len(full_batch)} rows in {full_sec}s" + (f", warning: {full_err}" if full_err else ""))
    except Exception as exc:  # noqa: BLE001
        if replaced():
            return
        _log(job, f"{source_id} FAILED: {exc}")
        stale = _stale_answer(keyword, source_id)
        if stale:
            try:
                with job.lock:
                    job.meta.setdefault("_saved_at", {})[source_id] = stale[1]
                _update_job_portal(job, sources, source_id, stale[0], progress="complete",
                                   err=_stale_message(cfg.get("label", source_id), stale[1], str(exc)))
                return
            except Exception as stale_exc:  # noqa: BLE001 - fall through to the plain error
                _log(job, f"{source_id} stale fallback failed: {stale_exc}")
        with job.lock:
            job.meta.setdefault("errors", {})[source_id] = str(exc)
            _set_state(job, source_id, "error")  # one the search already gave up on stays "timeout"
            _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
    finally:
        if place is not None:
            _PORTAL_QUEUE.leave(source_id, place)
        with job.lock:
            if replaced():
                pass  # the newer attempt reports how this portal ends
            else:
                job.meta["_working"].discard(source_id)
                if job.meta.get("source_progress", {}).get(source_id) not in SETTLED_STATES:
                    # the worker ended without saying how: a recorded error means it failed, otherwise it finished
                    _set_state(job, source_id, "error" if source_id in (job.meta.get("errors") or {}) else "complete")
            _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
            _complete_if_settled(job, sources)


def _one_edit_apart(a: str, b: str) -> bool:
    """True when two different words differ by one letter added, dropped, changed or swapped ("matthewsgreen" /
    "mathewsgreen", "plumbing" / "lumbing")."""
    if a == b or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        diff = [i for i in range(len(a)) if a[i] != b[i]]
        return len(diff) == 1 or (len(diff) == 2 and diff[1] == diff[0] + 1
                                  and a[diff[0]] == b[diff[1]] and a[diff[1]] == b[diff[0]])
    short, long_ = (a, b) if len(a) < len(b) else (b, a)
    i = 0
    while i < len(short) and short[i] == long_[i]:
        i += 1
    return short[i:] == long_[i + 1:]


def _plural_pair(a: str, b: str) -> bool:
    """"boiler" / "boilers": the same word, not a typo. Asking a portal again for the plural only cost time (TF-R2)."""
    return a + "s" == b or b + "s" == a


def spelling_variants(query: str, rows: list[dict[str, Any]], limit: int = 2) -> list[str]:
    """The query respelled the way a result's title spells it. A buyer who writes "Mathewsgreen" is found by a
    search for "Matthewsgreen" on the portal that matched the description, and the other portals, which match titles
    literally, are then asked for the buyer's spelling (QA S1)."""
    words = [w for w in re.findall(r"[a-z0-9]+", (query or "").lower()) if len(w) >= 6]
    out: list[str] = []
    if not words:
        # "lumbing" is 7 letters, but a short typo ("gas") is not worth guessing
        words = []
    for row in rows:
        for tw in set(re.findall(r"[a-z0-9]+", str(row.get("title") or "").lower())):
            if len(tw) < 5:
                continue
            for w in words:
                if _one_edit_apart(w, tw) and not _plural_pair(w, tw):
                    variant = re.sub(r"(?<![A-Za-z0-9])" + re.escape(w) + r"(?![A-Za-z0-9])", tw, query.lower()).strip()
                    if variant and variant != query.lower() and variant not in out:
                        out.append(variant)
                        if len(out) >= limit:
                            return out
    # A word that is not a known trade word but is one letter from one ("lumbing" -> "plumbing") is a typo even when
    # no result's title shows the right spelling.
    for w in [w for w in re.findall(r"[a-z]+", (query or "").lower()) if len(w) >= 5 and w not in SEARCH_VOCAB]:
        for v in sorted(SEARCH_VOCAB):
            if _one_edit_apart(w, v) and not _plural_pair(w, v):
                variant = re.sub(r"(?<![A-Za-z0-9])" + re.escape(w) + r"(?![A-Za-z0-9])", v, query.lower()).strip()
                if variant and variant not in out:
                    out.append(variant)
                break
        if len(out) >= limit:
            break
    return out[:limit]


SEARCH_VOCAB = frozenset("""plumbing drainage heating electrical cleaning catering security maintenance construction refurbishment
roofing painting decorating landscaping grounds flooring joinery carpentry glazing scaffolding demolition asbestos
legionella ventilation lifts fire alarms lighting generators boilers gas water waste recycling transport vehicles
fleet laundry uniforms stationery furniture software hardware telecoms consultancy engineering surveying architect
planning training recruitment printing signage pest control insurance legal audit accountancy catering healthcare
nursing pharmacy ambulance housing repairs voids social care mechanical building facilities management""".split())


def _spelling_worker(job: SearchJob, source_id: str, cfg: dict[str, str], variant: str,
                     sources: dict[str, dict[str, str]]) -> None:
    """Ask one portal that found nothing for the buyer's spelling of the query, and add what it returns."""
    rows: list[dict[str, Any]] = []
    try:
        _sid, rows, _err, _hint = _fetch_source_first_page_one(source_id, cfg, variant, None)
    except Exception as exc:  # noqa: BLE001 - the portal's first answer (nothing found) stands
        _log(job, f"{source_id} spelling retry '{variant}' failed: {exc}")
        rows = []
    try:
        if rows:
            for row in rows:
                row.setdefault("matched_spelling", variant)
            _log(job, f"{source_id} spelling retry '{variant}': {len(rows)} rows")
            _update_job_portal(job, sources, source_id, rows, progress="complete")
    finally:
        with job.lock:
            _set_state(job, source_id, "complete")
            job.meta.setdefault("_portal_times", {}).setdefault(source_id, {})["end"] = time.monotonic()
            _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
            _complete_if_settled(job, sources)


EARLY_SPELLING_AFTER_SEC = 12.0
_SPELLING_MIN_LEFT_SEC = 6.0
EARLY_SPELLING_SHARE = 0.7


def _start_spelling_pass(job: SearchJob, sources: dict[str, dict[str, str]], early: bool = False) -> bool:
    """Once (job.lock held): portals that returned nothing are asked again with the spelling the results use. Normally
    that waits for every portal; `early` starts it once most portals have answered, so one slow portal (Public Contracts
    Scotland can take minutes) does not hold the retry back. An early attempt that has nothing to retry yet does not use
    up the one go. Returns True when a retry was started, so the job is not marked complete yet."""
    if job.meta.get("_spelling_pass") or job.cancelled:
        return False
    variants = spelling_variants(job.query, job.rows)
    if early:
        if not variants:
            return False
        progress0 = job.meta.get("source_progress", {})
        by0 = _rows_by_source(job.rows, sources)
        if not [sid for sid in sources if progress0.get(sid) == "complete" and not by0.get(sid)
                and sid not in (job.meta.get("errors") or {}) and sid not in job.cancelled_sources
                and sid not in NO_SPELLING_RETRY]:
            return False
    job.meta["_spelling_pass"] = True
    if not variants:
        return False
    progress = job.meta.get("source_progress", {})
    by_source = _rows_by_source(job.rows, sources)
    empty = [sid for sid in sources if progress.get(sid) == "complete" and not by_source.get(sid)
             and sid not in (job.meta.get("errors") or {}) and sid not in job.cancelled_sources
             and sid not in NO_SPELLING_RETRY]
    if not empty:
        return False
    # A capped portal's retry is part of the same 30 s as its first answer (TF-R2, R2.1): one with too little of it left
    # is not asked again. The time shown is the time the portal spent working, not the wait for the others in between.
    now = time.monotonic()
    phrases = len(split_terms(job.query))
    times = job.meta.setdefault("_portal_times", {})
    asked_at = job.meta.get("_first_asked") or {}
    ready = []
    for sid in empty:
        t = times.get(sid, {})
        asked = asked_at.get(sid, t.get("start", now))
        if sid in QUICK_PORTALS and full_list_budget(sid, phrases) - (now - asked) < _SPELLING_MIN_LEFT_SEC:
            continue
        ready.append(sid)
    if not ready:
        return False
    empty = ready
    job.meta["spelling_variant"] = variants[0]
    for sid in empty:
        t = times.get(sid, {})
        asked = asked_at.get(sid, t.get("start", now))
        job.meta.setdefault("_spent_before", {})[sid] = max(0.0, t.get("end", now) - asked)
        progress[sid] = "loading"
        times[sid] = {"start": now, "limit_from": asked if sid in QUICK_PORTALS else now}
        threading.Thread(target=_spelling_worker, args=(job, sid, sources[sid], variants[0], sources),
                         name=f"spelling-{job.job_id}-{sid}", daemon=True).start()
    _finalize_job_meta(job, sources, by_source)
    _log(job, f"spelling retry '{variants[0]}' on {', '.join(empty)}")
    return True


def _complete_if_settled(job: SearchJob, sources: dict[str, dict[str, str]]) -> None:
    """Mark the job complete once every portal is settled (job.lock must be held).

    "Complete" is derived from this and nothing else: not from a timer, a row count or a worker tally,
    so the search can never report itself finished while a portal is still outstanding, nor stay
    unfinished after the last one settles."""
    progress = job.meta.get("source_progress", {})
    if job.status != "loading":
        return
    _schedule_auto_retries(job, sources)
    if not all(progress.get(sid) in SETTLED_STATES for sid in sources):
        settled = sum(1 for sid in sources if progress.get(sid) in SETTLED_STATES)
        if (sources and settled >= EARLY_SPELLING_SHARE * len(sources)
                and time.monotonic() - job.started_at >= EARLY_SPELLING_AFTER_SEC):
            try:
                _start_spelling_pass(job, sources, early=True)
            except Exception as exc:  # noqa: BLE001
                _log(job, f"early spelling pass failed: {exc}")
        return
    try:
        if _start_spelling_pass(job, sources):
            return
    except Exception as exc:  # noqa: BLE001 - a spelling retry is a nicety; never hold the search up on it
        _log(job, f"spelling pass failed: {exc}")
    job.status = "complete"
    _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
    counts = job.meta.get("source_counts", {})
    errors = job.meta.get("errors", {})
    _log(
        job,
        f"finished in {round(time.monotonic() - job.started_at, 1)}s, {job.meta.get('total', 0)} rows: "
        + ", ".join(f"{sid}={progress.get(sid)}({counts.get(sid, 0)})" for sid in sources)
        + (f"; errors: { {k: str(v)[:80] for k, v in errors.items()} }" if errors else ""),
    )


# ── trying again without being asked ─────────────────────────────────────────────────────────

def _reset_portal(job: SearchJob, source_id: str, sources: dict[str, dict[str, str]], forget_answer: bool = True) -> None:
    """Put one portal back to "pending" for a fresh attempt, keeping the rows it had (job.lock held)."""
    job.cancelled_sources.discard(source_id)
    job.meta.setdefault("errors", {}).pop(source_id, None)
    job.meta.setdefault("portal_notes", {}).pop(source_id, None)
    job.meta.setdefault("_late", {}).pop(source_id, None)
    job.meta.setdefault("_gave_up", set()).discard(source_id)
    job.meta.setdefault("_portal_times", {}).pop(source_id, None)  # not timed again until its worker starts
    job.meta.setdefault("_first_asked", {}).pop(source_id, None)
    job.meta.setdefault("_spent_before", {}).pop(source_id, None)
    job.meta.setdefault("_kept", {})[source_id] = list(_rows_by_source(job.rows, sources).get(source_id) or [])
    job.meta["source_progress"][source_id] = "pending"
    if forget_answer:
        _PORTAL_RESULTS_CACHE.pop((job.query.strip().lower(), source_id), None)


def _auto_retry_pause(job: SearchJob, source_id: str) -> float | None:
    """Seconds to wait before asking this settled portal again by itself, or None when it should be left as it is."""
    state = job.meta.get("source_progress", {}).get(source_id)
    message = str((job.meta.get("errors") or {}).get(source_id) or "")
    if _BOT_CHECK.search(message):
        return None
    limited = bool(_RATE_LIMITED.search(message))
    if state == "error" or (state == "complete" and source_id == "find_tender" and limited):
        return AUTO_RETRY_RATE_LIMIT_PAUSE_SEC if limited else AUTO_RETRY_PAUSE_SEC
    return None


def _schedule_auto_retries(job: SearchJob, sources: dict[str, dict[str, str]]) -> None:
    """Once per portal per search (job.lock held). The portal shows as still being searched during the pause."""
    if not AUTO_RETRY or job.cancelled:
        return
    done = job.meta.setdefault("_auto_retried", set())
    for source_id in sources:
        if source_id in done or source_id in job.cancelled_sources:
            continue
        pause = _auto_retry_pause(job, source_id)
        if pause is None:
            continue
        asked = job.meta.get("_first_asked", {}).get(source_id)
        if source_id in QUICK_PORTALS and asked is not None and time.monotonic() - asked + pause >= full_list_budget(source_id):
            continue  # there is no time left inside its limit: the Retry button asks again
        done.add(source_id)
        _log(job, f"{source_id} will be tried again in {int(pause)}s: {str((job.meta.get('errors') or {}).get(source_id))[:120]}")
        _reset_portal(job, source_id, sources)
        if asked is not None:
            job.meta["_first_asked"][source_id] = asked  # the automatic second try is part of the same wait
        attempts = job.meta.setdefault("_attempts", {})
        attempt = attempts[source_id] = attempts.get(source_id, 0) + 1  # anything the old worker still does is ignored
        _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
        timer = threading.Timer(pause, _run_auto_retry, args=(job, source_id, sources, attempt))
        timer.daemon = True
        timer.start()


def _run_auto_retry(job: SearchJob, source_id: str, sources: dict[str, dict[str, str]], attempt: int) -> None:
    with job.lock:
        if (job.cancelled or source_id in job.cancelled_sources or job.meta.get("_attempts", {}).get(source_id) != attempt
                or job.meta.get("source_progress", {}).get(source_id) != "pending"):
            return  # stopped, or already started again, during the pause
        _start_worker(job, source_id, sources[source_id], sources)


# ── time limits ──────────────────────────────────────────────────────────────────────────────

def _give_up_on_portal(job: SearchJob, sources: dict[str, dict[str, str]], source_id: str, waited: float, why: str,
                       asked: bool = True) -> None:
    """Mark one portal "timeout" (job.lock held). Its rows so far stay in the results. asked=False: it never had its turn,
    so nothing more will come from it."""
    label = sources.get(source_id, {}).get("label", source_id)
    if asked:
        job.meta.setdefault("_gave_up", set()).add(source_id)  # its worker is still out: what it brings is still wanted
    rows_now = _rows_by_source(job.rows, sources)
    stale =None if rows_now.get(source_id) else _stale_answer(job.query, source_id)
    if stale:
        # Timed out with nothing new: keep the tenders this portal gave for the same query earlier.
        rows_now[source_id] = [dict(r) for r in stale[0]]
        job.meta.setdefault("_saved_at", {})[source_id] = stale[1]
        job.meta.setdefault("source_progress", {})[source_id] = "complete"
        msg = _stale_message(label, stale[1], f"{label} {why} just now")
        if asked and source_id == "find_tender" and FIND_TENDER_LATE_SEC > 0:
            # live re-test 12.1: with saved rows for the query it said "Retry this portal", though it reads on and adds
            # what it finds by itself, as it says when there are no saved rows
            msg = (msg.replace(" Retry this portal to refresh them.", "")
                   + f" It is still reading and adds what it finds here in the next {int(FIND_TENDER_LATE_SEC // 60)} minutes; press Retry only if nothing arrives")
        job.meta.setdefault("errors", {})[source_id] = msg
        job.meta.setdefault("_portal_times", {}).setdefault(source_id, {}).setdefault("end", time.monotonic())
        _log(job, f"{source_id} TIMEOUT after {int(waited)}s ({why}); showing {len(stale[0])} saved rows")
        _finalize_job_meta(job, sources, rows_now)
        _complete_if_settled(job, sources)
        return
    job.meta.setdefault("source_progress", {})[source_id] = "timeout"
    # Re-test 9 Dec: the Retry hint was only on the message a portal writes itself; one stopped here had none
    hint = ". Press Retry to read further (each Retry waits longer), or narrow the keyword" if rows_now.get(source_id) else ""
    if not asked:
        hint = ". Press Retry to ask it now"
    elif source_id == "find_tender" and FIND_TENDER_LATE_SEC > 0:
        # v5 T5: it reads on in the background, and what it finds is added to the list by itself
        hint = f". It is still reading and adds what it finds here in the next {int(FIND_TENDER_LATE_SEC // 60)} minutes; press Retry only if nothing arrives"
    job.meta.setdefault("errors", {})[source_id] = f"{label} {why} (waited {int(waited)} s){hint}"
    job.meta.setdefault("_portal_times", {}).setdefault(source_id, {}).setdefault("end", time.monotonic())
    _log(job, f"{source_id} TIMEOUT after {int(waited)}s ({why})")
    _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
    _complete_if_settled(job, sources)


def _check_time_limits(job: SearchJob, sources: dict[str, dict[str, str]], now: float) -> None:
    """Time out every portal that has used up its budget (job.lock held)."""
    progress = job.meta.get("source_progress", {})
    times = job.meta.get("_portal_times", {})
    rows_by_source = _rows_by_source(job.rows, sources)
    phrases = len(split_terms(job.query))
    # When the next portal reaches its limit, so the page can ask just after it (re-test 9 Dec: a stopped portal showed
    # 2-7 s late, waiting for the next 1-5 s poll)
    soonest: float | None = None
    for sid in sources:
        state = progress.get(sid)
        started = times.get(sid, {}).get("limit_from", times.get(sid, {}).get("start"))
        if started is None and sid in QUICK_PORTALS and state in UNSETTLED_STATES:
            # S1 (9 Dec): a capped portal with no timer of its own yet (waiting for its turn, or between a try and its
            # automatic second try) is still inside the same 30 s, counted from when it was first asked. Find a Tender
            # showed "checking" with no time after 100 s on a three-keyword company search.
            started = (job.meta.get("_first_asked") or {}).get(sid) or job.started_at
        if state not in UNSETTLED_STATES or started is None:
            continue
        waited = now - started
        budget = first_page_budget(sid, phrases) if state == "loading" else full_list_budget(sid, phrases)
        grace = job.meta.setdefault("_grace", {})
        if waited <= budget + grace.get(sid, 0.0):
            left = budget + grace.get(sid, 0.0) - waited
            soonest = left if soonest is None else min(soonest, left)
            continue
        if AUTO_RETRY and AUTO_GRACE_CAP_SEC > 0 and sid not in grace and sid not in QUICK_PORTALS:
            grace[sid] = min(budget, AUTO_GRACE_CAP_SEC)
            _log(job, f"{sid} has taken {int(waited)}s; waiting up to {int(grace[sid])}s more")
            continue
        if state == "loading":
            why = "did not respond in time"
            if sid == "find_tender" and find_tender.recently_rate_limited():
                why = "is limiting requests from this server (HTTP 429), so it could not answer in time"
            _give_up_on_portal(job, sources, sid, waited, why)
        elif state in ("first_page", "fetching_all"):
            have = len(rows_by_source.get(sid, []))
            _give_up_on_portal(
                job, sources, sid, waited,
                f"stopped loading after the first {have} result{'' if have == 1 else 's'}" if have else "did not respond in time",
            )
    job.meta["_next_limit_at"] = None if soonest is None else now + soonest


def _watch_job(job: SearchJob, sources: dict[str, dict[str, str]]) -> None:
    """Apply the portals' time limits for as long as the job is running."""
    while True:
        time.sleep(WATCHDOG_TICK_SEC)
        with job.lock:
            if job.status != "loading":
                # Cleared under the job lock, so a retry that re-opens the job (it sets the status under
                # this same lock, then asks for a watchdog) either is seen here or starts a new one.
                with _WATCHDOG_LOCK:
                    job.watchdog_running = False
                return
            _check_time_limits(job, sources, time.monotonic())


_WATCHDOG_LOCK = threading.Lock()


def _ensure_watchdog(job: SearchJob, sources: dict[str, dict[str, str]]) -> None:
    with _WATCHDOG_LOCK:
        if job.watchdog_running:
            return
        job.watchdog_running = True
    threading.Thread(target=_watch_job, args=(job, sources), daemon=True, name=f"watchdog-{job.job_id[:8]}").start()


def _start_worker(job: SearchJob, source_id: str, cfg: dict[str, str], sources: dict[str, dict[str, str]]) -> None:
    threading.Thread(
        target=_portal_worker,
        args=(job, source_id, cfg, job.query, sources),
        daemon=True,
        name=f"portal-{source_id}-{job.job_id[:8]}",
    ).start()


# ── searches nobody is following ─────────────────────────────────────────────────────────────

def _pause_search(job: SearchJob, why: str) -> None:
    """Stop the portals still working for this search, remembering which, so that following it again carries on."""
    with job.lock:
        if job.cancelled or (job.status != "loading" and not job.meta.get("_working")):
            return
        progress = job.meta.get("source_progress", {})
        stopped = job.paused = [sid for sid, state in progress.items() if state in UNSETTLED_STATES]
        job.cancelled = True
        for sid in stopped:
            progress[sid] = "stopped"
        job.status = "complete"
        sources = _sources_for_scope(job.scope)
        _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
    _log(job, f"paused, {why}: {', '.join(stopped) or 'only late answers were still coming'}")


def _carry_on(job: SearchJob) -> None:
    """Undo a pause: ask the portals it stopped again, keeping the rows each had until the new answer is complete."""
    with job.lock:
        if job.paused is None:
            return
        missing, job.paused = job.paused, None
        job.cancelled = False
        sources = _sources_for_scope(job.scope)
        missing = [sid for sid in missing if sid in sources and sid not in job.cancelled_sources]
        if not missing:
            return
        job.status = "loading"
        for sid in missing:
            _reset_portal(job, sid, sources, forget_answer=False)
        _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
        for sid in missing:
            _start_worker(job, sid, sources[sid], sources)
    _log(job, f"followed again, asking {', '.join(missing)}")
    _ensure_watchdog(job, sources)


def follow_search(job: Any, username: str, tab: str) -> None:
    """A page asked about this search. A tab follows one search at a time: the one it followed before is paused, unless
    someone else is still following it (two people searching the same words share one search).

    `tab` is "name.number", the number going up with each search the tab starts. On a busy server requests are answered out
    of order: one from an earlier search must not pause the search the reader is on now (31 Dec 2026: it did, and the page
    said "complete, 0 tenders")."""
    if not isinstance(job, SearchJob):
        return
    now = time.monotonic()
    viewer, number = _viewer(username, tab)
    unfollowed: list[SearchJob] = []
    with _JOBS_LOCK:
        outdated = bool(tab) and number < _TABS.get(viewer, (0, 0.0))[0]
        if outdated:
            if not job.viewers:
                unfollowed.append(job)
        else:
            job.viewers[viewer] = job.last_seen = now
            for other in _JOBS.values() if tab else ():
                if other is not job and other.viewers.pop(viewer, None) is not None and not any(
                        now - seen < UNWATCHED_PAUSE_SEC for seen in other.viewers.values()):
                    unfollowed.append(other)
    for other in unfollowed:
        _pause_search(other, "its reader started another search")
    if not outdated:
        _carry_on(job)


# tab -> (the number of its newest search, when that started)
_TABS: dict[str, tuple[int, float]] = {}


def _viewer(username: str, tab: str) -> tuple[str, int]:
    name, _, number = tab.partition(".")
    return f"{username}:{name}", int(number) if number.isdecimal() else 0


def settle_time(username: str, tab: str) -> float:
    """Called as this tab starts a search: how long to wait before asking portals. 0, unless its last one only just started
    (or a newer one already has)."""
    if not tab:
        return 0.0
    now = time.monotonic()
    viewer, number = _viewer(username, tab)
    with _JOBS_LOCK:
        newest, at = _TABS.get(viewer, (0, float("-inf")))
        if number >= newest:
            _TABS.pop(viewer, None)
            _TABS[viewer] = (number, now)  # last in, so the oldest tabs are the first forgotten
            while len(_TABS) > 500:
                _TABS.pop(next(iter(_TABS)))
    return SETTLE_SEC if now - at < FLICK_SEC else 0.0


def _pause_unwatched() -> None:
    now = time.monotonic()
    with _JOBS_LOCK:
        idle = [j for j in _JOBS.values() if now - j.last_seen >= UNWATCHED_PAUSE_SEC]
    for job in idle:
        _pause_search(job, "nobody has asked about it for a while")


def _unwatched_loop() -> None:
    while True:
        time.sleep(UNWATCHED_TICK_SEC)
        try:
            _pause_unwatched()
        except Exception as exc:  # noqa: BLE001 - this check must outlive one odd search
            print(f"[search] unwatched check failed: {exc}", flush=True)


_unwatched_check_started = False


def _ensure_unwatched_check() -> None:
    global _unwatched_check_started
    with _JOBS_LOCK:
        if _unwatched_check_started:
            return
        _unwatched_check_started = True
    threading.Thread(target=_unwatched_loop, daemon=True, name="search-unwatched").start()


def start_progressive_search(keyword: str, scope: str, settle_sec: float = 0.0) -> SearchJob:
    """Return immediately; each portal updates the job on its own schedule (parallel), after settle_sec (see SETTLE_SEC)."""
    sources = _sources_for_scope(scope)
    job_id = str(uuid.uuid4())
    job = SearchJob(
        job_id=job_id,
        query=clean_text(keyword).strip(),
        scope=scope,
        status="loading",
        rows=[],
        meta={
            "errors": {},
            "source_counts": {sid: 0 for sid in sources},
            "source_progress": {sid: "pending" for sid in sources},
            "source_timings_sec": {},
            "source_totals_hint": {},
            "loading_sources": list(sources.keys()),
            "pending_sources": list(sources.keys()),
            "total_sources_count": len(sources),
            "total": 0,
            "totalExact": False,
            "urgent_count": 0,
            "soon_count": 0,
            "deadline_alert_days": 10,
        },
        ask_from=time.monotonic() + settle_sec,
    )
    with _JOBS_LOCK:
        _JOBS[job_id] = job
        if len(_JOBS) > 50:
            # the ones nobody has asked about for longest; once forgotten here a search can no longer be followed or stopped
            dropped = sorted((j for j in _JOBS.values() if j is not job), key=lambda j: j.last_seen)[:10]
            for old in dropped:
                _JOBS.pop(old.job_id, None)
        else:
            dropped = []
    for old in dropped:
        _pause_search(old, "too many searches are remembered")
    _ensure_unwatched_check()

    if not sources:  # nothing to wait for
        with job.lock:
            job.status = "complete"
        return job

    # Start the watchdog first: a worker that stalls straight away must still be timed out.
    _ensure_watchdog(job, sources)
    for source_id, cfg in sources.items():
        _start_worker(job, source_id, cfg, sources)

    return job


# ── what each portal did, for the page ───────────────────────────────────────────────────────

def build_portal_results(
    meta: dict[str, Any],
    rows: list[dict[str, Any]],
    sources: dict[str, dict[str, str]],
    now: float | None = None,
) -> dict[str, dict[str, Any]]:
    """One typed record per portal in the search, so the page can say exactly what each one did.

        status       pending | running | ok | empty | timeout | error | stopped
        count        rows this portal returned to this search (not rows saved from earlier searches)
        durationMs   how long the portal took (so far, if it is still running)
        message      the reason, for timeout / error, or a warning when `partial`
        partial      rows were returned but are known to be incomplete
        available    how many notices the portal reports for the search, where it says (Find a Tender)
        late         the portal answered after its time limit (its rows are kept)

    "empty" means the portal answered and had nothing: it is only ever reported for a successful call."""
    now = now if now is not None else time.monotonic()
    progress = meta.get("source_progress", {})
    errors = meta.get("errors", {}) or {}
    times = meta.get("_portal_times", {}) or {}
    notes = meta.get("portal_notes", {}) or {}
    late = meta.get("_late", {}) or {}
    live = _rows_by_source(rows, sources)
    out: dict[str, dict[str, Any]] = {}
    for sid, cfg in sources.items():
        state = progress.get(sid, "pending")
        message = str(errors[sid]) if errors.get(sid) else None
        count = len(live.get(sid, []))
        t = times.get(sid, {})
        end = t.get("end", now if "start" in t else None)
        before = (meta.get("_spent_before") or {}).get(sid)
        since = t.get("start") if before is not None else (meta.get("_first_asked") or {}).get(sid, t.get("start"))
        duration = int((end - since + (before or 0.0)) * 1000) if end is not None and "start" in t else None
        partial = False
        if state == "pending":
            status = "pending"
        elif state in UNSETTLED_STATES:
            status = "running"
        elif state == "timeout":
            status, partial = "timeout", count > 0
        elif state == "stopped":
            status = "stopped"
        elif state == "error":
            status, partial = ("ok", True) if count else ("error", False)
            if not count and not message:
                message = "The portal returned an error"
        else:  # complete
            if count:
                status, partial = "ok", bool(message)  # a warning alongside rows: incomplete, not failed
            elif message:
                status = "error"
            else:
                status = "empty"
        out[sid] = {
            "portal": sid,
            "label": cfg.get("label", sid),
            "status": status,
            "count": count,
            "durationMs": duration,
            "message": message,
            "partial": partial,
            "available": notes.get(sid, {}).get("available"),
            "late": bool(late.get(sid)) and state == "complete",
            # saved rows of this search were shown (from this time); "updated" once the live answer replaced them
            "savedAt": (meta.get("_saved_at") or {}).get(sid),
            "updated": bool((meta.get("_saved_at") or {}).get(sid)) and status in ("ok", "empty") and not partial
            and sid not in (meta.get("_seeded") or {}),
        }
    return out


def job_snapshot(job: SearchJob) -> tuple[list[dict[str, Any]], dict[str, Any], str]:
    """(rows, meta, status) as one consistent view. meta carries `portal_results`; the job's private
    bookkeeping (keys starting with "_") is left out."""
    job.last_seen = time.monotonic()
    with job.lock:
        rows = list(job.rows)
        meta = {k: v for k, v in job.meta.items() if not k.startswith("_")}
        meta["portal_results"] = build_portal_results(job.meta, rows, _sources_for_scope(job.scope))
        # Portals the search gave up waiting for whose request is still out. The page keeps asking while this is not
        # empty: without that, rows that arrived after "finished" never reached the screen (629 shown, 1,179 held).
        late = set() if job.cancelled else (job.meta.get("_gave_up", set()) & job.meta.get("_working", set())) - job.cancelled_sources
        meta["late_pending"] = sorted(late)
        nxt = job.meta.get("_next_limit_at")
        if nxt is not None and job.status == "loading":
            meta["next_limit_in_sec"] = round(max(0.0, nxt - time.monotonic()), 2)
        status = job.status
    # The same tender on two portals is linked, so a stale "Closed" on one shows the other's later date (A1).
    from etenders_scraper.sources.notice_links import link_same_tender
    try:
        rows = link_same_tender(rows)
    except Exception:  # noqa: BLE001 - linking is a nicety; never break the search on it
        pass
    return rows, meta, status


def stop_all_search(job_id: str) -> bool:
    job = get_job(job_id)
    if not job:
        return False
    with job.lock:
        job.paused = None  # the reader stopped it: only Resume starts it again
        job.cancelled = True
        for sid in job.meta.get("source_progress", {}):
            progress = job.meta["source_progress"][sid]
            if progress in ("pending", "loading", "fetching_all", "first_page"):
                job.meta["source_progress"][sid] = "stopped"
        job.meta["loading_sources"] = []
        job.status = "complete"
        
        sources = _sources_for_scope(job.scope)
        rows_by_source = _rows_by_source(job.rows, sources)
        _finalize_job_meta(job, sources, rows_by_source)
    return True


def stop_source_search(job_id: str, source_id: str) -> bool:
    job = get_job(job_id)
    if not job:
        return False
    with job.lock:
        job.cancelled_sources.add(source_id)
        progress = job.meta.get("source_progress", {}).get(source_id)
        if progress in ("pending", "loading", "fetching_all", "first_page"):
            job.meta.setdefault("source_progress", {})[source_id] = "stopped"
        if source_id in job.meta.get("loading_sources", []):
            job.meta["loading_sources"].remove(source_id)
        
        all_done = True
        for sid in job.meta.get("source_progress", {}):
            if job.meta["source_progress"][sid] in ("pending", "loading", "fetching_all", "first_page"):
                all_done = False
                break
        if all_done:
            job.status = "complete"
            job.meta["loading_sources"] = []
            
        sources = _sources_for_scope(job.scope)
        rows_by_source = _rows_by_source(job.rows, sources)
        _finalize_job_meta(job, sources, rows_by_source)
    return True


def resume_all_search(job_id: str) -> bool:
    job = get_job(job_id)
    if not job:
        return False
    with job.lock:
        if not job.cancelled and not job.cancelled_sources:
            return True
        job.paused = None
        job.cancelled = False
        sources_to_resume = []
        for sid, progress in job.meta.get("source_progress", {}).items():
            if progress == "stopped":
                sources_to_resume.append(sid)
                
        if not sources_to_resume:
            return True

        job.status = "loading"
        sources = _sources_for_scope(job.scope)
        for sid in sources_to_resume:
            job.cancelled_sources.discard(sid)
            job.meta.setdefault("_first_asked", {}).pop(sid, None)  # asked again by the reader: a new wait
            job.meta.setdefault("_spent_before", {}).pop(sid, None)
            job.meta["source_progress"][sid] = "pending"
            if sid not in job.meta.setdefault("loading_sources", []):
                job.meta["loading_sources"].append(sid)
            cfg = sources.get(sid)
            if cfg:
                _start_worker(job, sid, cfg, sources)
    _ensure_watchdog(job, _sources_for_scope(job.scope))
    return True


def resume_source_search(job_id: str, source_id: str) -> bool:
    job = get_job(job_id)
    if not job:
        return False
    with job.lock:
        progress = job.meta.get("source_progress", {}).get(source_id)
        if progress != "stopped":
            return True
            
        job.status = "loading"
        job.cancelled_sources.discard(source_id)
        job.meta.setdefault("_first_asked", {}).pop(source_id, None)  # asked again by the reader: a new wait
        job.meta.setdefault("_spent_before", {}).pop(source_id, None)
        job.meta["source_progress"][source_id] = "pending"
        if source_id not in job.meta.setdefault("loading_sources", []):
            job.meta["loading_sources"].append(source_id)
        sources = _sources_for_scope(job.scope)
        cfg = sources.get(source_id)
        if cfg:
            _start_worker(job, source_id, cfg, sources)
    _ensure_watchdog(job, _sources_for_scope(job.scope))
    return True


def retry_source_search(job_id: str, source_id: str) -> bool | None:
    """Run one portal of a finished (or running) search again, keeping the other portals' results.

    Returns None when the job is unknown, False when the portal is not part of it, True otherwise (also
    when the portal is already running, so a double click does not start it twice). The rows the portal
    had are replaced only if the new attempt brings rows, so a failed retry never empties the table."""
    job = get_job(job_id)
    if not job:
        return None
    sources = _sources_for_scope(job.scope)
    cfg = sources.get(source_id)
    if cfg is None:
        return False
    _carry_on(job)  # a search paused while nobody looked would stop the retry at once
    with job.lock:
        state = job.meta.get("source_progress", {}).get(source_id)
        if state in UNSETTLED_STATES:
            return True
        # a fresh attempt: forget what the old one said (a late answer from it is ignored by the
        # settled-state guard in _update_job_portal only while it is still marked settled)
        _reset_portal(job, source_id, sources)
        if source_id in QUICK_PORTALS:
            # Retry on a portal the 30 s limit stopped gets longer each time, so it reads further than the first try
            # (UI test 9 Dec: Find a Tender stopped at the same 79 of 16,516 rows after Retry).
            grace = job.meta.setdefault("_grace", {})
            limit = full_list_budget(source_id, len(split_terms(job.query)))
            grace[source_id] = min(grace.get(source_id, 0.0) + RETRY_EXTRA_FACTOR * limit, RETRY_EXTRA_MAX_FACTOR * limit)
        job.status = "loading"
        _finalize_job_meta(job, sources, _rows_by_source(job.rows, sources))
        _start_worker(job, source_id, cfg, sources)
    _log(job, f"{source_id} retry requested")
    _ensure_watchdog(job, sources)
    return True
