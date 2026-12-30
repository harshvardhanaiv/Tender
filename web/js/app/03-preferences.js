// ── Persistence (recent + saved searches, view preference) ────────────────
const LS_RECENT = "tf_recent_searches";
// Saved / recent chips ticked to be searched together (keys are "kind:query|scope").
const _chipSelection = new Set();
const LS_SAVED = "tf_saved_searches";
const LS_VIEW = "tf_results_view";
const LS_PROFILE = "tf_active_profile";
const LS_THEME = "tf_theme";
const LS_SEARCH_COLLAPSED = "tf_search_collapsed";
const LS_FILTERS_COLLAPSED = "tf_filters_collapsed";
const LS_PORTAL = "tf_selected_portals";
const LS_MANAGED_COUNTRIES = "tf_managed_countries";
const LS_UK_COUNTIES = "tf_selected_uk_counties";
const LS_HIDE_UNSTATED_LOCATION = "tf_hide_unstated_location";
const LS_STATUS_FILTER = "tf_status_filter";
const LS_KEYWORD_SCOPE = "tf_keyword_scope";

const LEGACY_KEYS = [
  'tf_active_profile', 'tf_recent_searches', 'tf_saved_searches',
  'tf_selected_portals', 'tf_search_collapsed', 'tf_filters_collapsed',
  'tf_sidebar_collapsed', 'tf_results_view', 'tf_lang', 'tf_theme'
];
LEGACY_KEYS.forEach(k => {
  try {
    localStorage.removeItem(k);
  } catch (e) { }
});

function lsGet(key, fallback) {
  try {
    const raw = localStorage.getItem(storageKey(key));
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// The company picked in the search bar during this visit (this tab, until sign-out), so a reload keeps it.
function visitCompanyGet() {
  try { return String(sessionStorage.getItem(storageKey("visit_company")) || ""); } catch { return ""; }
}
function visitCompanySet(id) {
  try {
    if (id) sessionStorage.setItem(storageKey("visit_company"), String(id));
    else sessionStorage.removeItem(storageKey("visit_company"));
  } catch { /* storage blocked: the visit starts with the default again */ }
}

function lsSet(key, value) {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(value));
  } catch {
    /* storage unavailable — ignore */
  }
}

function syncStatusFilterUI() {
  const cur = state.statusFilter || "opportunities";
  const statusContainer = $("rmStatusPills");
  if (statusContainer) {
    const status = cur === "awards" ? "awarded" : cur;
    statusContainer.querySelectorAll(".rm-pill").forEach(pill => {
      pill.classList.toggle("active", pill.dataset.status === status);
    });
  }
}

const DEFAULT_MANAGED_COUNTRIES = ["United Kingdom"];

// Drops entries that no longer correspond to a real, selectable country (e.g. "Northern Ireland",
// which used to be its own portal country before eTenders NI was folded into "United Kingdom").
// Stale values like this can otherwise linger forever in localStorage/server prefs.
function sanitizeManagedCountries(list) {
  const valid = new Set(getAvailableCountries().map(c => c.name));
  const cleaned = Array.isArray(list) ? list.filter(name => valid.has(name)) : [];
  return cleaned.length > 0 ? cleaned : [...DEFAULT_MANAGED_COUNTRIES];
}

// The reader's own countries, without the ones a search brought with it (useSearchPortals). Only these are ever saved.
function ownCountries() {
  const all = Array.isArray(state.managedCountries) && state.managedCountries.length ? state.managedCountries : DEFAULT_MANAGED_COUNTRIES;
  const own = all.filter((c) => !(state._broughtCountries || []).includes(c));
  return own.length ? own : [...all];
}

function setOwnCountries(list) {
  state._broughtCountries = (state._broughtCountries || []).filter((c) => !list.includes(c));
  state.managedCountries = [...list, ...state._broughtCountries];
}

// The portals of a link, a saved search or a recent one (null: every portal). A portal whose country is not ticked used to
// be dropped, and the reader's own portals were searched instead without a word (30 Dec). Its country is now on while that
// search is on the page, and is not saved as the reader's choice. searched: the ones really asked, when not all of ids were.
function useSearchPortals(ids, searched) {
  const known = new Set(PORTALS.map((p) => p.id));
  const picked = (ids || []).filter((id) => known.has(id));
  _selectedPortals = picked.length && picked.length < PORTALS.length ? new Set(picked) : null;
  state._portalsOfSearch = !!_selectedPortals; // this search's, so savePortalSelection leaves the reader's own as they were
  const asked = (searched || picked).filter((id) => !picked.length || picked.includes(id));
  const own = ownCountries();
  state._broughtCountries = [...new Set(PORTALS.filter((p) => asked.includes(p.id)).map((p) => p.country))].filter((c) => !own.includes(c));
  state.managedCountries = [...own, ...state._broughtCountries];
  if (typeof syncNativeScope === "function") syncNativeScope();
  if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
}

// The portals of this search that are the reader's own, which is what Recent searches keep ("" when there are none). An
// e-mail alert on the same words watches the portals kept there, and the recommendation e-mails look there too: a link
// from somebody else must not move them to another country.
function ownScope() {
  const brought = state._broughtCountries || [];
  if (!brought.length) return state.scope;
  return state.scope.split(",").filter((id) => !brought.includes(PORTALS.find((p) => p.id === id)?.country)).join(",");
}

// TF-R3 (F2/C.3): the search page opened from a link (?q=..., or only filters such as ?days=60&counties=Kent). Such a visit
// uses exactly the link's filters; the reader's remembered ones are for a plain visit and are left as they were.
function _isSearchLink() {
  if (typeof SearchUrl === "undefined" || !SearchUrl.isLink) return false;
  if (!(location.pathname === "/" || /^\/index\.html$/.test(location.pathname))) return false;
  return SearchUrl.isLink(location.search);
}

function loadPrefs() {
  const savedCountries = lsGet(LS_MANAGED_COUNTRIES, null);
  const cleanedCountries = sanitizeManagedCountries(savedCountries);
  setOwnCountries(cleanedCountries);
  if (JSON.stringify(cleanedCountries) !== JSON.stringify(savedCountries)) {
    lsSet(LS_MANAGED_COUNTRIES, cleanedCountries);
    savePrefsToServer({ managed_countries: JSON.stringify(cleanedCountries) });
  }

  const savedCounties = lsGet(LS_UK_COUNTIES, null);
  // null (never saved) and [] (saved by the old county Clear button) both mean every county: no county filter (10 Dec D.3)
  state.selectedUkCounties = Array.isArray(savedCounties) && savedCounties.length
    ? savedCounties
    : (typeof UK_COUNTIES !== "undefined" ? UK_COUNTIES.map(c => c.name) : []);

  // Default ON: with a county selected, a notice that names no place can't be shown to be in it, so it is hidden
  // (it used to leak through, e.g. Swindon and Trafford notices under an Essex filter). The reader can turn it off.
  state.hideLocationNotStated = lsGet(LS_HIDE_UNSTATED_LOCATION, true) !== false;
  // Tender Search opens on the tab the reader last used (Opportunities the first time). A link with a search in it says its own mode
  // (?mode=awards, see SearchUrl; no mode means Opportunities), so a shared link shows what the sender saw, not the reader's saved tab.
  const savedStatus = lsGet(LS_STATUS_FILTER, "opportunities");
  state.statusFilter = ["opportunities", "awards", "all"].includes(savedStatus) ? savedStatus : "opportunities";
  // These saved choices are read once the account is known, after the link was: the link's own tab and counties win
  // (re-test C3: a shared "All" link opened on Opportunities, and a Kent link on the reader's own counties).
  if (_isSearchLink()) {
    state.statusFilter = SearchUrl.fromSearch(location.search).mode;
    const linked = SearchUrl.linkCounties(location.search);
    const known = typeof UK_COUNTIES !== "undefined" ? new Set(UK_COUNTIES.map((c) => (typeof c === "object" ? c.name : c))) : null;
    // for this visit only: the reader's saved counties stay as they were
    if (linked && known) state.selectedUkCounties = linked.filter((c) => known.has(c));
  }
  syncStatusFilterUI();

  // Restore keyword scope selection (persisted so it survives refresh)
  const savedScope = lsGet(LS_KEYWORD_SCOPE, "all");
  const validScopes = ["all", "title", "supplier", "buyer"];
  state.keywordScope = validScopes.includes(savedScope) ? savedScope : "all";

  const rawRecent = lsGet(LS_RECENT, []);
  // Deduplicate stored recent searches by query text (keep newest per query)
  const seenQ = new Set();
  state.recentSearches = rawRecent.filter(r => {
    const key = (r.q || "").toLowerCase();
    if (seenQ.has(key)) return false;
    seenQ.add(key);
    return true;
  });
  state.savedSearches = lsGet(LS_SAVED, []);
  const hasViewPref = localStorage.getItem(storageKey(LS_VIEW)) !== null;
  const v = lsGet(LS_VIEW, null);
  if (!hasViewPref && window.matchMedia("(max-width: 760px)").matches) {
    state.view = "card";
  } else {
    state.view = v === "card" ? "card" : "table";
  }
  _wideView = null;
  applyPhoneView();
  // a company already picked on this visit (or by a shared link, re-test C3) is not replaced by the saved one.
  // 14 Dec live test: a reload is the same visit, so the company picked in the search bar of this tab comes back
  // (it used to fall back to the default). A new tab or a new sign-in still starts with the default.
  if (!state.profileChosenThisVisit) {
    const kept = visitCompanyGet();
    if (kept) { state.profileChosenThisVisit = true; state.activeProfileId = kept; }
    else state.activeProfileId = lsGet(LS_PROFILE, "") || "";
  }

  const cachedBalance = lsGet("tf_credit_balance", null);
  if (cachedBalance != null) {
    state.creditBalance = Number(cachedBalance);
  }
  const cachedPlan = lsGet("tf_user_plan", null);
  if (cachedPlan) {
    state.plan = cachedPlan;
    updatePlanBadge(); // show the real plan from the first paint, not the markup's placeholder
  }
  updateCreditDisplay();

  if (typeof loadPortalPrefs === "function") {
    loadPortalPrefs();
  }

  initTheme();
}

function initTheme() {
  const saved = localStorage.getItem(storageKey(LS_THEME));
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
  if (typeof refreshAccentForTheme === "function") refreshAccentForTheme();
  const label = $("themeLabel");
  if (label) label.textContent = theme === "dark" ? "Light mode" : "Dark mode";
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  if (typeof refreshAccentForTheme === "function") refreshAccentForTheme();
  localStorage.setItem(storageKey(LS_THEME), next);
  rememberPick("theme", next);
  const label = $("themeLabel");
  if (label) label.textContent = next === "dark" ? "Light mode" : "Dark mode";
  savePrefsToServer({ theme: next });
}

// Rail collapse: shrinks the sidebar to an icon-only strip (labels hidden, native
// title tooltips take over). Toggled from the button next to "Find work".
const LS_RAIL_COLLAPSED = "tf_rail_collapsed";

function applyRailCollapsed(on) {
  document.body.classList.toggle("tf-rail-collapsed", !!on);
  const btn = $("btnRailCollapse");
  if (btn) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = on ? "Expand sidebar" : "Collapse sidebar to icons";
  }
}

function toggleRailCollapsed() {
  const isOn = document.body.classList.contains("tf-rail-collapsed");
  const next = !isOn;
  applyRailCollapsed(next);
  try { localStorage.setItem(LS_RAIL_COLLAPSED, next ? "1" : "0"); } catch (e) {}
}

// Small screens: ☰ shows the menu with its labels; choosing a page, Escape or a tap outside closes it
(function initRailMenu() {
  const btn = $("btnRailMenu");
  if (!btn) return;
  const set = (on) => { document.body.classList.toggle("tf-rail-open", on); btn.setAttribute("aria-expanded", on ? "true" : "false"); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); set(!document.body.classList.contains("tf-rail-open")); });
  document.addEventListener("click", (e) => {
    if (!document.body.classList.contains("tf-rail-open")) return;
    const inRail = e.target instanceof Element && e.target.closest(".tf-rail");
    if (!inRail || e.target.closest(".tf-nav")) set(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
})();

(function initRailCollapsed() {
  let saved = "0";
  try { saved = localStorage.getItem(LS_RAIL_COLLAPSED) || "0"; } catch (e) {}
  applyRailCollapsed(saved === "1");
  $("btnRailCollapse")?.addEventListener("click", toggleRailCollapsed);
})();

// ── Server-side preference sync (cross-browser) ───────────────────────────
// Debounced: batches rapid changes (e.g. portal picks) into one request
let _prefsSaveTimer = null;
let _pendingPrefs = {};

function flushPendingPrefs(e) {
  if (!state.username || Object.keys(_pendingPrefs).length === 0) return;
  const csrf = _csrfToken || sessionStorage.getItem("tf_csrf") || "";
  const toSend = { ..._pendingPrefs };
  _pendingPrefs = {};
  if (_prefsSaveTimer) {
    clearTimeout(_prefsSaveTimer);
    _prefsSaveTimer = null;
  }
  // Leaving the page before its token arrived: no request could wait for it, so the save goes with the next page
  if (e && (e.type === "pagehide" || e.type === "beforeunload") && !_csrfFresh) {
    try {
      const kept = JSON.parse(localStorage.getItem(_UNSENT_PREFS) || "{}") || {};
      localStorage.setItem(_UNSENT_PREFS, JSON.stringify({ ...kept, ...toSend }));
    } catch { /* storage blocked */ }
    return;
  }
  try {
    const payload = JSON.stringify({ prefs: toSend, csrf_token: csrf });
    const headers = { "Content-Type": "application/json" };
    if (csrf) headers["X-CSRF-Token"] = csrf;
    fetch("/api/user-prefs", {
      method: "POST",
      headers,
      body: payload,
      keepalive: true
    }).catch(() => {/* non-critical */ });
  } catch (e) {}
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", flushPendingPrefs);
  window.addEventListener("pagehide", flushPendingPrefs);
}

function savePrefsToServer(prefs, immediate = false) {
  if (!state.username) return; // only when logged in
  
  // Update state.userPrefs immediately with new preferences
  if (!state.userPrefs) state.userPrefs = {};
  Object.assign(state.userPrefs, prefs);
  
  Object.assign(_pendingPrefs, prefs);

  if (immediate) {
    flushPendingPrefs();
    return;
  }

  clearTimeout(_prefsSaveTimer);
  _prefsSaveTimer = setTimeout(() => {
    flushPendingPrefs();
  }, 600);
}

// Done once the account's countries and portals are known (or could not be read). A search that starts from a link waits for it:
// before that only the default countries were searched, and Ireland was left out (live test 28 Dec, L2).
let _accountPrefsDone;
const accountPrefsReady = new Promise((done) => { _accountPrefsDone = done; });

// A language or theme picked on this page is newer than the saved one. Picked in the first seconds, before the saved settings
// had arrived, it was put back to the old one (live test 30 Dec).
const _pickedHere = {};
function rememberPick(key, value) { _pickedHere[key] = value; }

async function loadPrefsFromServer() {
  try {
    const res = await fetch("/api/user-prefs");
    if (!res.ok) return;
    const data = await res.json();
    if (!data.ok || !data.prefs) return;
    const p = { ...data.prefs, ..._pickedHere };
    const unsaved = Object.keys(_pickedHere).filter((k) => data.prefs[k] !== _pickedHere[k]);
    if (unsaved.length) savePrefsToServer(Object.fromEntries(unsaved.map((k) => [k, _pickedHere[k]])));

    // Initialize state.userPrefs to hold all preferences in memory
    if (!state.userPrefs) state.userPrefs = {};
    state.userPrefs = { ...p };

    // Theme
    if (p.theme) {
      localStorage.setItem(storageKey(LS_THEME), p.theme);
    }
    // Language
    if (p.lang) {
      localStorage.setItem(storageKey("tf_lang"), p.lang);
      state.lang = p.lang;
    }
    // View mode
    if (p.view) {
      localStorage.setItem(storageKey(LS_VIEW), JSON.stringify(p.view));
    }
    if (p.table_columns) {
      try { localStorage.setItem(storageKey(LS_TABLE_COLUMNS), JSON.stringify(JSON.parse(p.table_columns))); } catch { /* keep the local choice */ }
    }
    // Panel states
    if (p.search_collapsed !== undefined) {
      localStorage.setItem(storageKey(LS_SEARCH_COLLAPSED), p.search_collapsed);
    }
    if (p.filters_collapsed !== undefined) {
      localStorage.setItem(storageKey(LS_FILTERS_COLLAPSED), p.filters_collapsed);
    }
    // Portal selections
    if (p.selected_portals !== undefined) {
      try {
        const parsed = p.selected_portals === "null" ? null : JSON.parse(p.selected_portals);
        localStorage.setItem(storageKey(LS_PORTAL), JSON.stringify(parsed));
      } catch { /* ignore parse error */ }
    }
    // Managed countries
    if (p.managed_countries !== undefined) {
      try {
        const parsed = typeof p.managed_countries === "string"
          ? JSON.parse(p.managed_countries)
          : p.managed_countries;
        const own = sanitizeManagedCountries(parsed);
        setOwnCountries(own);
        localStorage.setItem(storageKey(LS_MANAGED_COUNTRIES), JSON.stringify(own));
        if (JSON.stringify(own) !== JSON.stringify(parsed)) {
          savePrefsToServer({ managed_countries: JSON.stringify(own) });
        }
      } catch { /* ignore parse error */ }
    }
    // Status filter
    // (the saved notice type is no longer applied: the page opens on Opportunities, or on the mode in the address)
    // Active profile
    if (p.active_profile !== undefined) {
      localStorage.setItem(storageKey(LS_PROFILE), JSON.stringify(p.active_profile));
    }
    // Bid Step Checks & Selected Documents from server
    if (p.tf_bid_step_checks !== undefined && p.tf_bid_step_checks !== null) {
      try {
        localStorage.setItem(storageKey("tf_bid_step_checks"), p.tf_bid_step_checks);
      } catch {}
    }
    for (const key in p) {
      if (key.startsWith("bid_doc_ids_") || key.startsWith("bid_selected_doc_ids_")) {
        try {
          if (p[key] !== undefined && p[key] !== null) {
            localStorage.setItem(storageKey(key), p[key]);
          }
        } catch {}
      }
    }
  } catch {/* ignore */ }
}

