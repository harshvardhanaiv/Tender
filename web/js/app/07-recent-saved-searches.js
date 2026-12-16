// How many recent searches the chips show.
const RECENT_SHOWN = 12;

// The server keeps one row per word and portal list, so "software" searched with two portal lists came back twice.
// The list keeps the newest of each word (it comes newest first).
function dedupeRecentSearches(list) {
  const seen = new Set();
  return (list || []).filter((r) => {
    const k = String(r && r.q || "").trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// The same portals in any order are one search (live retest 16 Dec, 3.4): written in order, as the server keeps them.
function canonicalScope(scope) {
  const text = String(scope || "").trim().toLowerCase();
  if (!text.includes(",")) return text || "all";
  return [...new Set(text.split(",").map((p) => p.trim()).filter(Boolean))].sort().join(",") || "all";
}

function pushRecentSearch(q, scope) {
  scope = scope ? canonicalScope(scope) : scope;
  // "a, b" is two searches: remember each word on its own, never the combined text
  const parts = String(q || "").split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    parts.slice(0, 5).reverse().forEach((p) => pushRecentSearch(p, scope));
    return;
  }
  const term = (q || "").trim();
  if (!term) return;
  // alerts stay off until the user switches them on (10 Dec live test E.1)
  const existing = state.recentSearches.find((r) => r.q.toLowerCase() === term.toLowerCase());
  const entry = existing
    ? { ...existing, q: term, scope: scope || existing.scope || "all" }
    : { q: term, scope: scope || "all", id: null, emailAlertsEnabled: false, lastRefreshedAt: null };
  // a repeat goes back to the top, so the list is really "most recent first" (10 Dec live test E.1)
  state.recentSearches = [
    entry,
    ...state.recentSearches.filter((r) => r !== existing),
  ].slice(0, RECENT_SHOWN);
  lsSet(LS_RECENT, state.recentSearches);
  renderSearchChips();
  // Persist to server so recent searches survive browser switches, and pick up
  // the durable server-assigned ids (needed for the fast cached-results path).
  // Only this search is sent: sending the whole list marked every item as searched just now.
  fetch("/api/recent-searches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ searches: [{ q: entry.q, scope: entry.scope }] }),
  }).then(r => r.json()).then(data => {
    if (Array.isArray(data.searches)) {
      const byKey = new Map(data.searches.map(s => [`${s.q.toLowerCase()}::${canonicalScope(s.scope)}`, s]));
      state.recentSearches = state.recentSearches.map(r => {
        const match = byKey.get(`${r.q.toLowerCase()}::${canonicalScope(r.scope)}`);
        if (!match) return r;
        return { ...r, id: match.id, emailAlertsEnabled: !!match.emailAlertsEnabled, lastRefreshedAt: match.lastRefreshedAt || null };
      });
      lsSet(LS_RECENT, state.recentSearches);
      renderSearchChips();
    }
  }).catch(() => {/* non-critical */ });
}

// What a saved search keeps besides its words (TF-R3, B.2): the notice type, portals, counties, date, value and distance,
// all put back when it is run (savedSearchFilters).
function currentFilterSnapshot() {
  const f = _pageFilters();
  return {
    sourceFilter: state.sourceFilter,
    statusFilter: state.statusFilter,
    dateFilterPreset: state.dateFilterPreset,
    dateFilterType: state.dateFilterType,
    valueMin: state.valueMin,
    valueMax: state.valueMax,
    valueIncludeUnstated: state.valueIncludeUnstated,
    counties: f.counties,
    portals: _selectedPortals ? [..._selectedPortals] : null,
    distance: f.miles > 0 && f.from ? { miles: f.miles, from: f.from, unknown: f.distanceUnknown, partly: f.distancePartly } : null,
  };
}

// A saved search's snapshot in applyLinkFilters's shape. Searches saved before TF-R3 kept no counties: theirs stay as
// they are on the page (exact is false for them).
function savedSearchFilters(snap) {
  snap = snap || {};
  const f = {};
  if (Array.isArray(snap.counties) && snap.counties.length) f.counties = snap.counties;
  if (snap.dateFilterPreset && snap.dateFilterPreset !== "all" && snap.dateFilterPreset !== "custom") f.days = String(snap.dateFilterPreset);
  if (snap.valueMin != null) f.valueMin = Number(snap.valueMin);
  if (snap.valueMax != null) f.valueMax = Number(snap.valueMax);
  if (snap.valueIncludeUnstated === false) f.valueUnstated = false;
  const d = snap.distance;
  if (d && d.miles > 0 && d.from) Object.assign(f, { miles: d.miles, from: d.from, distanceUnknown: !!d.unknown, distancePartly: !!d.partly });
  return { filters: f, exact: Array.isArray(snap.counties) };
}

// Running a saved search puts its filters back first, so the cache key and the search use them.
function applySavedSearchFilters(entry) {
  const snap = entry && entry.filters;
  if (!snap || typeof snap !== "object") return;
  const { filters, exact } = savedSearchFilters(snap);
  if (["opportunities", "awards", "all"].includes(snap.statusFilter) && snap.statusFilter !== state.statusFilter) {
    state.statusFilter = snap.statusFilter;
    if (typeof syncStatusFilterUI === "function") syncStatusFilterUI();
  }
  if (Array.isArray(snap.portals) || exact) {
    const valid = new Set(PORTALS.map((p) => p.id));
    const ids = (snap.portals || []).filter((id) => valid.has(id));
    _selectedPortals = ids.length && ids.length < PORTALS.length ? new Set(ids) : null;
    if (typeof syncNativeScope === "function") syncNativeScope();
  }
  // older saved searches: date, value and distance (date and value were always kept), the counties left as they are
  applyLinkFilters(filters, true, !exact);
}

async function loadServerRecentSearches() {
  try {
    const res = await fetch("/api/recent-searches");
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.searches)) {
      state.recentSearches = data.searches.map(s => ({
        id: s.id,
        q: s.q,
        scope: s.scope || "all",
        emailAlertsEnabled: !!s.emailAlertsEnabled,
        lastRefreshedAt: s.lastRefreshedAt || null,
      }));
      state.recentSearches = dedupeRecentSearches(state.recentSearches).slice(0, RECENT_SHOWN);
      lsSet(LS_RECENT, state.recentSearches);
      renderSearchChips();
    }
  } catch {/* ignore */ }
}

async function loadServerSavedSearches() {
  try {
    const res = await fetch("/api/saved-searches");
    state.savedSearchesFailed = !res.ok;
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.searches)) {
      state.savedSearches = data.searches.map(s => ({
        id: s.id,
        name: s.name || s.query,
        q: s.query,
        scope: s.scope,
        filters: s.filters || {},
        emailAlertsEnabled: !!s.emailAlertsEnabled,
        savedAt: new Date(s.created_at).getTime(),
      }));
      lsSet(LS_SAVED, state.savedSearches);
      renderSearchChips();
      if (typeof syncSaveSearchButtonStates === "function") syncSaveSearchButtonStates();
      if (typeof renderSavedSearchesModal === "function") renderSavedSearchesModal();
    }
  } catch { state.savedSearchesFailed = true; }
}

function syncSaveSearchButtonStates() {
  const activeQ = (state.q || "").trim();
  const scope = state.scope || "all";
  const isSearchOn = Boolean(
    activeQ ||
    state.searchPhase === "loading" ||
    (state.searchPhase === "complete" && state.rows && state.rows.length > 0)
  );

  const isSaved = isSearchOn && activeQ ? state.savedSearches.some(
    (s) => s.q.toLowerCase() === activeQ.toLowerCase() && s.scope === scope
  ) : false;

  const saveBtns = [$("btnRmSaveSearch")].filter(Boolean);

  saveBtns.forEach(btn => {
    // Compact buttons (the search filter bar) show only the star; the words go to aria-label
    const setLabel = (text) => {
      btn.textContent = btn.dataset.compact === "true" ? text.charAt(0) : text;
      btn.setAttribute("aria-label", text.slice(2));
    };
    if (!isSearchOn) {
      btn.disabled = true;
      btn.style.opacity = "0.45";
      btn.style.cursor = "not-allowed";
      btn.style.pointerEvents = "none";
      btn.title = "Run a search first to enable Save search";
      btn.classList.remove("btn--save-search-active", "active");
      setLabel(t("btn_save_search"));
    } else {
      btn.disabled = false;
      btn.style.opacity = "1";
      btn.style.cursor = "pointer";
      btn.style.pointerEvents = "auto";
      if (isSaved) {
        setLabel("★ Saved search");
        btn.classList.add("btn--save-search-active", "active");
        btn.title = "Click to remove from saved search presets";
      } else {
        setLabel(t("btn_save_search"));
        btn.classList.remove("btn--save-search-active", "active");
        btn.title = "Save this filter preset for quick access";
      }
    }
  });
}

async function saveCurrentSearch() {
  const activeQ = (state.q || "").trim();
  const isSearchOn = Boolean(
    activeQ ||
    state.searchPhase === "loading" ||
    (state.searchPhase === "complete" && state.rows && state.rows.length > 0)
  );
  if (!isSearchOn || !activeQ) {
    _showToast("Please run a tender search first to save search filters.", "error");
    return;
  }
  const q = activeQ;
  const scope = state.scope || "all";
  const filters = currentFilterSnapshot();
  const name = q; // use query as name for simplicity
  // Optimistic local update
  const exists = state.savedSearches.some(
    (s) => s.q.toLowerCase() === q.toLowerCase() && s.scope === scope
  );
  if (exists) {
    // Unsave — remove locally and from server
    const toRemove = state.savedSearches.find(
      (s) => s.q.toLowerCase() === q.toLowerCase() && s.scope === scope
    );
    state.savedSearches = state.savedSearches.filter(
      (s) => !(s.q.toLowerCase() === q.toLowerCase() && s.scope === scope)
    );
    lsSet(LS_SAVED, state.savedSearches);
    renderSearchChips();
    syncSaveSearchButtonStates();
    _showToast(`Removed "${q}" from saved search presets.`);
    if (toRemove?.id) {
      fetch(`/api/saved-searches/${toRemove.id}`, { method: "DELETE" }).catch(() => { });
    }
  } else {
    // TF-R3: a new saved search sends no emails until the user switches its alerts on
    const entry = { q, name, scope, filters, savedAt: Date.now(), emailAlertsEnabled: false };
    state.savedSearches = [entry, ...state.savedSearches].slice(0, 30);
    lsSet(LS_SAVED, state.savedSearches);
    renderSearchChips();
    syncSaveSearchButtonStates();
    try {
      const res = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, query: q, scope, filters, alerts_enabled: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) throw new Error(data.error || `the server answered ${res.status}`);
      const idx = state.savedSearches.findIndex(s => s.q === q && s.scope === scope);
      if (idx !== -1) state.savedSearches[idx].id = data.id;
      lsSet(LS_SAVED, state.savedSearches);
      renderSearchChips(); // rename and alerts need the id
      renderSavedSearchesModal();
      _showToast(`Saved "${q}" with its filters. Email alerts are off: switch them on in Saved searches.`, "success");
    } catch (err) {
      // not stored on the account: it must not look saved (re-test 4 Dec, B2: gone after a reload)
      state.savedSearches = state.savedSearches.filter(s => s !== entry);
      lsSet(LS_SAVED, state.savedSearches);
      renderSearchChips();
      syncSaveSearchButtonStates();
      renderSavedSearchesModal();
      _showToast(`"${q}" was not saved: ${err.message}. Please try again.`, "error");
    }
  }
}

function removeSavedSearch(q, scope) {
  const toRemove = state.savedSearches.find(
    (s) => s.q.toLowerCase() === q.toLowerCase() && s.scope === scope
  );
  state.savedSearches = state.savedSearches.filter(
    (s) => !(s.q.toLowerCase() === q.toLowerCase() && s.scope === scope)
  );
  lsSet(LS_SAVED, state.savedSearches);
  renderSearchChips();
  if (toRemove?.id) {
    fetch(`/api/saved-searches/${toRemove.id}`, { method: "DELETE" }).catch(() => { });
  }
}

function removeRecentSearch(q, scope) {
  state.recentSearches = state.recentSearches.filter((r) => r.q.toLowerCase() !== q.toLowerCase());
  lsSet(LS_RECENT, state.recentSearches);
  renderSearchChips();
  // Sync to server so deletions propagate. Every portal list's copy goes: one left behind came back
  // after a reload (10 Dec live test E.7, "bathrooms").
  const url = `/api/recent-searches?q=${encodeURIComponent(q)}&scope=*`;
  fetch(url, { method: "DELETE" }).catch(() => { });
}

function clearAllRecent() {
  state.recentSearches = [];
  lsSet(LS_RECENT, state.recentSearches);
  renderSearchChips();
  // Sync to server
  fetch("/api/recent-searches", { method: "DELETE" }).catch(() => { });
}

