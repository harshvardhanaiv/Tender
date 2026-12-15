// The filters on the page, in SearchUrl.filtersToParams's shape
function _pageFilters() {
  return {
    counties: typeof activeCountySelection === "function" ? activeCountySelection() : [],
    days: state.dateFilterPreset,
    valueMin: state.valueMin, valueMax: state.valueMax, valueUnstated: state.valueIncludeUnstated !== false,
    miles: state.distanceMiles, from: state.distanceOrigin && state.distanceOrigin.label,
    distanceUnknown: !!state.distanceIncludeUnknown, distancePartly: state.distanceStrict === false,
    company: state.activeProfileId,
  };
}

// Whether the page still shows the search in the link it was opened from (TF-R3: the address is left as it was opened,
// not rewritten with "portals=a,b,c" for "all" or with the reader's company). link: the opened location.search.
function _sameAsOpenedLink(link, asked, ticked, offered, f) {
  const norm = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
  const p = new URLSearchParams(link);
  if (norm(p.get("q")) !== norm(asked)) return false;
  const want = SearchUrl.fromSearch(link, PORTALS.map((x) => x.id));
  const mode = ["awards", "all"].includes(state.statusFilter) ? state.statusFilter : "opportunities";
  if (mode !== want.mode) return false;
  const scope = ["title", "supplier", "buyer"].includes(state.keywordScope) ? state.keywordScope : null;
  if (scope !== (want.scope || null)) return false;
  const pick = want.portals ? want.portals.filter((id) => offered.includes(id)) : offered;
  if (pick.length !== ticked.length || pick.some((id) => !ticked.includes(id))) return false;
  const linked = SearchUrl.filtersFromSearch(link);
  const mine = { ...f, counties: [...(f.counties || [])].sort() };
  const theirs = { ...linked, counties: [...(linked.counties || [])].sort() };
  if (!linked.company) delete mine.company; // the reader's own company is not part of a link that names none
  if (mine.miles > 0 && mine.miles === theirs.miles && mine.from && theirs.from) mine.from = theirs.from; // the place as typed vs as found
  return SearchUrl.filtersToParams(mine).toString() === SearchUrl.filtersToParams(theirs).toString();
}

// The search lives in the address (/?q=...&mode=awards&portals=...&scope=title) so a reload or a shared link repeats it (re-test T6);
// initAll reads it back. Other parameters in the address (open=, source=, id=) are left alone.
function syncSearchUrl() {
  try {
    if (!(location.pathname === "/" || /^\/index\.html$/.test(location.pathname)) || typeof SearchUrl === "undefined") return;
    // the words that were searched, not what is half typed in the box when the list redraws
    const asked = String(state.searchedQ || state.q || "").trim();
    if (!asked) return;
    const u = new URL(location.href);
    for (const k of ["q", "mode", "portals", "scope", ...((typeof SearchUrl !== "undefined" && SearchUrl.FILTER_KEYS) || [])]) u.searchParams.delete(k);
    // only the portals ticked among those on offer; "all" only when every portal there is gets searched
    const countries = state.managedCountries || [];
    const matching = PORTALS.filter((p) => countries.includes(p.country));
    const offered = matching.length ? matching : PORTALS;
    const ticked = offered.filter((p) => !_selectedPortals || _selectedPortals.has(p.id)).map((p) => p.id);
    // every portal on offer ticked is "all" (portals=all), not a list: a list written while the account's countries were
    // still loading left Ireland eTenders out, and a reload showed "8 of 9 portals selected" (8 Dec)
    const allOffered = !_selectedPortals || offered.every((p) => _selectedPortals.has(p.id));
    const want = SearchUrl.toParams({ ...state, q: asked }, ticked.length && !allOffered && ticked.length < PORTALS.length ? ticked : null, true);
    want.forEach((v, k) => u.searchParams.set(k, v));
    // and the filters, so a shared link shows the same search (re-test C3). Not written while a link's own filters are
    // still being applied, or they would be wiped by the first redraw.
    if (SearchUrl.filtersToParams && !state._linkFilters) {
      const f = _pageFilters();
      // TF-R3: a link that was opened stays in the address as it is while the page shows that same search
      if (state._openedLink != null) {
        if (_sameAsOpenedLink(state._openedLink, asked, ticked, offered.map((p) => p.id), f)) return;
        state._openedLink = null;
      }
      SearchUrl.filtersToParams(f).forEach((v, k) => u.searchParams.set(k, v));
    } else if (state._linkFilters) {
      return;
    }
    const next = u.pathname + u.search + u.hash;
    if (next !== location.pathname + location.search + location.hash) history.replaceState(null, "", next);
  } catch (_) { /* no history */ }
}

async function search() {
  state._cacheOpenToken++; // invalidate any in-flight background refresh from a cached-search open
  let q = ($("rmSearchKeywordInput")?.value || $("q")?.value || state.q || "").trim();
  // A search from a link, a saved search or a button can carry more than the box allows
  const capped = typeof SearchCache !== "undefined" && SearchCache.capQuery ? SearchCache.capQuery(q) : { text: q, dropped: [] };
  q = capped.text;
  if (!q || (q.length < 2 && !/^[\u0080-\uFFFF]$/.test(q))) {
    const qEl = $("rmSearchKeywordInput") || $("q");
    if (qEl) {
      qEl.classList.add("input--invalid");
      qEl.focus();
    }
    await showAlert("Please enter a search keyword of at least 2 characters to search for tenders.", "Search Criteria");
    return;
  }

  state.q = q;
  state.searchedQ = q;
  if (state._skel) clearTimeout(state._skel.timer);
  state._skel = null; // a new search: its own 15 s before "Still searching"
  if (state.profileSearch && !sameSearchText(q, state.profileSearch.q)) setProfileSearch(null);
  state._leftOut = capped.dropped.length ? { q, terms: capped.dropped } : null;
  if (capped.dropped.length) { _termLimitSaidAt = 0; sayTermLimit(capped.dropped); }
  syncKeywordScopeFromInput(q);
  _resetCollapsedMatchGroups();
  state.scope = getScopeValue();
  syncNativeScope();
  pushRecentSearch(q, state.scope);
  syncSearchUrl();
  state.activeKey = null;
  state.sort = null;
  setDetailsPanelVisible(false);
  clearDetailsPanel();
  if (typeof syncSaveSearchButtonStates === "function") syncSaveSearchButtonStates();
  updateSearchPanelSummary();
  
  // Retain and synchronize the search keyword across search input fields
  const qEl = $("q");
  if (qEl) qEl.value = q;
  if ($("rmSearchKeywordInput")) $("rmSearchKeywordInput").value = q;
  if ($("rmSearchInput")) $("rmSearchInput").value = q;
  updateTermCount();

  // Collapse expanded Rightmove filter drawer if open so table/card view and topbar are visible
  const rmDrawer = $("rmFilterDrawer");
  if (rmDrawer && !rmDrawer.classList.contains("hidden")) {
    rmDrawer.classList.add("hidden");
    const btnToggle = $("btnToggleRmDrawer");
    if (btnToggle) {
      btnToggle.classList.remove("active");
      btnToggle.setAttribute("aria-expanded", "false");
    }
    document.body.classList.remove("rm-drawer-expanded");
  }

  // Show active search badge near table/card toggle immediately while searching starts
  state.searchPhase = "loading";
  if (typeof updateActiveSearchKeywordBadge === "function") {
    updateActiveSearchKeywordBadge();
  }
  
  // Automatically collapse left sidebar for full screen view of tender list
  if (typeof setSidebarCollapsed === "function") {
    setSidebarCollapsed(true);
  }
  
  await loadPage(true);
}

function updateStopButton() {
  const btn = $("btnStopSearch");
  const sBtn = $("btnSidebarStopSearch");
  const hasStopped = state.meta?.source_progress && Object.values(state.meta.source_progress).includes("stopped");

  const updateBtn = (b) => {
    if (!b) return;
    // shown from the moment a search starts, not only once the server has named its job (10 Dec live test G.3)
    if (state.searchPhase === "loading" && (state.jobId || !document.body.classList.contains("search-quiet"))) {
      b.classList.remove("hidden");
      b.textContent = "Stop";
      b.className = "btn btn--danger";
      if (b === sBtn) {
        b.style.flex = "1";
        b.style.height = "34px";
        b.style.justifyContent = "center";
        b.style.padding = "0 10px";
        b.style.fontSize = "12.5px";
      } else {
        b.style.marginLeft = "8px";
      }
    } else if (state.searchPhase === "complete" && state.jobId && hasStopped) {
      b.classList.remove("hidden");
      b.textContent = "Resume";
      b.className = "btn btn--primary";
      if (b === sBtn) {
        b.style.flex = "1";
        b.style.height = "34px";
        b.style.justifyContent = "center";
        b.style.padding = "0 10px";
        b.style.fontSize = "12.5px";
      } else {
        b.style.marginLeft = "8px";
      }
    } else {
      b.classList.add("hidden");
    }
  };

  updateBtn(btn);
  updateBtn(sBtn);
  updateBtn($("btnRmDrawerStop"));

  const mainSidebarSearchBtn = $("btnSidebarSearch");
  if (mainSidebarSearchBtn) {
    if (state.searchPhase === "loading" || (state.searchPhase === "complete" && state.jobId && hasStopped)) {
      mainSidebarSearchBtn.classList.add("hidden");
    } else {
      mainSidebarSearchBtn.classList.remove("hidden");
    }
  }
  const drawerSearchBtn = $("btnRmDrawerSearch");
  if (drawerSearchBtn) {
    if (state.searchPhase === "loading" || (state.searchPhase === "complete" && state.jobId && hasStopped)) {
      drawerSearchBtn.classList.add("hidden");
    } else {
      drawerSearchBtn.classList.remove("hidden");
    }
  }
}

async function stopSearch() {
  if (!state.jobId) {
    // still starting: nothing on the server to stop yet, so the start is dropped (a later answer is ignored)
    if (state.searchPhase !== "loading") return;
    _searchGeneration++;
    try { state._startCtrl?.abort("stopped"); } catch (e) { /* already done */ }
    state._userStopped = true;
    _endSearchWithError("Search stopped before any portal answered. Press Search to run it again.");
    renderRows();
    return;
  }
  try {
    const res = await fetch("/api/search/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId })
    });
    stopSearchPoll();
    state._userStopped = true;
    state.searchPhase = "stopped";
    state.searchPaused = false;
    updateStopButton();
    updateSearchProgressUI();
    await loadPage(false, true);
    // Belt-and-suspenders: loadPage() already renders on success, but if its own generation
    // guard caused an early return (e.g. a newer search started between clicking Stop and this
    // fetch resolving), the table must still reflect whatever state.rows actually ended up as --
    // never leave it frozen on the pre-stop partial render under a status line that moved on.
    renderRows();
  } catch (err) {
    console.error("Failed to stop search:", err);
  }
}

async function resumeSearch() {
  if (!state.jobId) return;
  state._userStopped = false;
  try {
    const res = await fetch("/api/search/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId })
    });
    if (res.ok) {
      state.searchPhase = "loading";
      updateStopButton();
      await loadPage(false, true);
    }
  } catch (err) {
    console.error("Failed to resume search:", err);
  }
}

// Pause one portal of the running search; the others carry on. Resume on its chip searches it again.
async function pausePortalSearch(sourceId) {
  if (!state.jobId) return;
  try {
    const res = await fetch("/api/search/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId, sourceId: sourceId })
    });
    if (res.ok) await loadPage(false, true);
  } catch (err) {
    console.error(`Failed to pause search for source ${sourceId}:`, err);
  }
}

async function resumePortalSearch(sourceId) {
  if (!state.jobId) return;
  try {
    const res = await fetch("/api/search/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId, sourceId: sourceId })
    });
    if (res.ok) {
      state.searchPhase = "loading";
      updateStopButton();
      await loadPage(false, true);
    }
  } catch (err) {
    console.error(`Failed to resume search for source ${sourceId}:`, err);
  }
}

// Run one portal of the current search again (it failed, timed out, or came back empty). The other
// portals' results stay; polling picks the retry up like any other portal still loading.
async function retryPortalSearch(sourceId) {
  if (!state.jobId) return;
  try {
    const res = await fetch("/api/search/retry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId, sourceId: sourceId })
    });
    if (res.status === 404) {
      // the server no longer has this search (restarted, or too old): run the whole search again
      await loadPage(true);
      return;
    }
    if (!res.ok) {
      _showToast(`Could not retry ${SOURCES_LABEL[sourceId] || sourceId}. Please search again.`, "error");
      return;
    }
    state.searchPhase = "loading";
    state.searchPaused = false;
    updateStopButton();
    await loadPage(false, true);
  } catch (err) {
    console.error(`Failed to retry search for source ${sourceId}:`, err);
    _showToast(`Could not retry ${SOURCES_LABEL[sourceId] || sourceId}. Check your connection and try again.`, "error");
  }
}

async function cancelPortalSearch(sourceId) {
  if (!state.jobId) return;
  try {
    const res = await fetch("/api/search/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: state.jobId, sourceId: sourceId })
    });
    if (res.ok) {
      await loadPage(false, true);
    }
  } catch (err) {
    console.error(`Failed to stop search for source ${sourceId}:`, err);
  }
}

function stopSearchPoll() {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
}

// The portals a search of `scope` covers, all shown as searching the moment Search is pressed: the server's first
// answer can take several seconds, and until it came nothing said what was being searched.
function startingPortals(scope) {
  if (typeof SearchStatus === "undefined" || !(state.q || "").trim()) return null;
  const ids = scope && scope !== "all"
    ? scope.split(",").map((s) => s.trim()).filter(Boolean)
    : PORTALS.filter((p) => state.managedCountries.includes(p.country) && BACKEND_PORTAL_IDS.includes(p.id)).map((p) => p.id);
  return ids.length ? SearchStatus.startingList(ids, (id) => SOURCES_LABEL[id] || id) : null;
}

// The search ended without an answer (error status, no connection, unreadable reply): leave "loading" so the
// "Searching:" badge, spinner and Stop button go away, and say why.
function _endSearchWithError(message) {
  stopSearchPoll();
  document.body.classList.remove("search-quiet");
  state.searchPhase = "stopped";
  state._starting = null;
  try { updateStopButton(); updateSearchProgressUI(); updateActiveSearchKeywordBadge(); renderPortalSummary(); } catch (e) { /* non-critical */ }
  if (message) setStatus(message);
}

// Bumped on every fresh search; a poll or fetch started under an older generation checks this
// after its await and bails out if a newer search has since started -- otherwise a slow response
// for an already-abandoned query (e.g. an earlier keystroke while the user kept editing) can land
// after a faster, newer response already rendered, silently overwriting the correct state/count.
let _searchGeneration = 0;
let _lastSettledRowCount = 0;
// When the current search started (the start request's own time limit counts from it).
let _searchStartedAt = 0;
// How long the request that starts a search may take before the page gives up and says so.
const START_TIMEOUT_MS = 60000;

// One progress request at a time. The timer, returning to the tab, a filter change and Retry / Stop / Resume could each
// ask while an earlier request was still out; on a slow server they piled up (five at once on the live site, 3 Dec 2026)
// and slowed it further.
let _pollRunning = null;

function _pollInTurn() {
  const running = _pollRunning;
  if (running && running.generation === _searchGeneration) {
    running.again = true; // something may have changed since that request left: ask once more when it answers
    return running.promise;
  }
  const mine = { generation: _searchGeneration, again: false, promise: null };
  _pollRunning = mine;
  mine.promise = (async () => {
    try {
      do {
        mine.again = false;
        stopSearchPoll(); // a timer set by the previous answer would only ask the same thing again
        await loadPage(false, true, true);
      } while (mine.again && mine.generation === _searchGeneration);
    } catch (err) {
      // the timer may have come and gone while this request was out, so the next try is set here
      if (mine.generation === _searchGeneration && state.searchPhase === "loading" && state.jobId && !state.searchPaused) {
        state.pollTimer = setTimeout(() => pollSearchProgress(), 3000);
      }
      throw err;
    } finally {
      if (_pollRunning === mine) _pollRunning = null;
    }
  })();
  return mine.promise;
}

async function loadPage(isNewSearch = false, isPoll = false, hasTurn = false) {
  if (isPoll && !isNewSearch && !hasTurn) return _pollInTurn();
  if (isNewSearch) _searchGeneration++;
  const myGeneration = _searchGeneration;
  state.scope = getScopeValue() || state.scope || "all";
  const scope = state.scope || "all";
  if (isNewSearch) {
    state._userStopped = false;
    state._pollFailures = 0;
    state.lateUntil = 0;
    state._keptExtras = null;
    state.selectedKeys?.clear(); // ticks belong to the list they were made in
    stopSearchPoll();
    state.jobId = null;
    state.total = null;
    state.rows = [];
    state.searchPhase = "loading";
    _searchStartedAt = Date.now();
    // The last search's row count says nothing about this one: left in place, a narrower search kept the table
    // empty until its slowest portal finished, however many rows the others had returned.
    _lastSettledRowCount = 0;
    state.meta = null;
    state._searchedWith = { scope, counties: activeCountySelection() };
    state._starting = startingPortals(scope);
    try { renderPortalSummary(); updateSearchProgressUI(); } catch (e) { console.error("renderPortalSummary error:", e); }
    // the header's total and per-word counts belonged to the last search until this one's first answer (10 Dec live test)
    try { updateResultsTotal(); } catch (e) { /* non-critical */ }
  }
  if (!isPoll) {
    setStatus(
      scope === "all"
        ? "Results appear as each portal responds (like opening separate sites)…"
        : "Loading…"
    );
    state.searchPhase = "loading";
    if (!state.rows || !state.rows.length) {
      renderSkeletonRows();
    }
    renderPortalChips();
    renderPortalsInCountries();
    if (typeof updateActiveSearchKeywordBadge === "function") {
      updateActiveSearchKeywordBadge();
    }
  }
  updateStopButton();

  // A search started by opening the page (reload or link) joins the same search on the server if it is running or recent.
  const refresh = isNewSearch ? (state._resumeOnLoad ? "&resume=1" : "&refresh=1") : "";
  state._resumeOnLoad = false;
  const jobParam = state.jobId && !isNewSearch ? `&jobId=${encodeURIComponent(state.jobId)}` : "";
  const langParam = state.lang ? `&lang=${state.lang}` : "";
  const parsedKeyword = parseKeywordQuery(state.q, state.keywordScope || "all");
  const cleanQ = parsedKeyword.query;
  const engQ = translateKeyword(cleanQ, "en");
  const isUkActive = typeof isUkCountryActive === "function" ? isUkCountryActive() : true;
  // `nations`: the nations whose every county is selected, so the server can keep notices whose location
  // names only that nation (see NATION_HINTS in uk_counties.js)
  const searchCounties = activeCountySelection();
  const wholeNations = typeof fullySelectedNations === "function" ? fullySelectedNations(searchCounties) : [];
  const countiesParam = (searchCounties.length > 0 && isUkActive)
    ? `&counties=${encodeURIComponent(searchCounties.join(','))}${wholeNations.length ? `&nations=${encodeURIComponent(wholeNations.join(','))}` : ''}`
    : '';
  const url = `/api/search?q=${encodeURIComponent(engQ)}&scope=${encodeURIComponent(scope)}&progressive=1${jobParam}${refresh}${langParam}${countiesParam}`;
  const cacheCountiesKey = `${searchCounties.join(",")}/${wholeNations.join(",")}`;
  if (isNewSearch) {
    document.body.classList.remove("search-quiet");
    state.termFilter = null;
    state._pendingNew = [];
    state._releaseNew = false;
    state.termFilter = null;
    // Searched before: show those results at once and keep searching the portals underneath.
    const hit = typeof SearchCache !== "undefined" ? SearchCache.lookup(engQ, scope, cacheCountiesKey) : null;
    if (hit) {
      state.rows = hit.rows.map(normalizeRow);
      state.total = hit.total;
      _lastSettledRowCount = state.rows.length;
      state.instantFrom = hit.at;
      state._instantRows = state.rows;
      // Already on screen: the portals are re-checked quietly, with no progress bar, pill or Stop button.
      document.body.classList.add("search-quiet");
      const when = new Date(hit.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setStatus(`Showing ${hit.assembled ? "results combined from your earlier searches" : "your saved results"} from ${when} while the portals are searched again…`);
      renderRows();
      try { updateResultsTotal(); } catch (e) { /* non-critical */ }
    } else {
      state.instantFrom = null;
      state._instantRows = null;
    }
  }
  // A search that cannot be read must end in "stopped": left on "loading" it showed "Searching: ..." with a spinner
  // for ever. A poll throws instead, so pollSearchProgress retries a few times and then says the server is gone.
  // The start answers at once now; one that hangs (the gateway gave up at 100 s with a 524 while the page sat on
  // "Searching… 0 of 8", 10 Dec live test) ends with a message after START_TIMEOUT_MS. Stop also cancels it.
  let res;
  const ctrl = !isPoll && typeof AbortController !== "undefined" ? new AbortController() : null;
  const startTimer = ctrl ? setTimeout(() => ctrl.abort("timeout"), START_TIMEOUT_MS) : null;
  if (ctrl) state._startCtrl = ctrl;
  try {
    res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
  } catch (err) {
    if (myGeneration !== _searchGeneration) return;
    if (isPoll) throw err;
    _endSearchWithError(ctrl && ctrl.signal.aborted && ctrl.signal.reason === "timeout"
      ? "The server is busy and did not start this search within a minute. Press Search to try again."
      : "Could not reach the server, so this search did not run. Check your connection and press Search to try again.");
    return;
  } finally {
    if (startTimer) clearTimeout(startTimer);
    if (ctrl && state._startCtrl === ctrl) state._startCtrl = null;
  }
  if (myGeneration !== _searchGeneration) return; // superseded by a newer search while this was in flight
  if (!res.ok) {
    if (isPoll) throw new Error(`Search poll failed (HTTP ${res.status})`);
    let detail = "";
    try { detail = await res.text(); } catch (e) { /* the status line below still says it failed */ }
    if (myGeneration !== _searchGeneration) return;
    // a gateway's error page is a whole HTML document: say what happened instead of printing it
    const gateway = res.status === 502 || res.status === 503 || res.status === 504 || res.status === 524 || /^\s*</.test(detail);
    _endSearchWithError(gateway
      ? `The server is busy and did not answer (HTTP ${res.status}), so this search did not run. Press Search to try again.`
      : `Error: ${detail || `HTTP ${res.status}`}`);
    return;
  }
  if (isNewSearch) {
    refreshCredits();
    _resetCollapsedMatchGroups();
  }
  let data;
  try {
    data = await res.json();
  } catch (err) {
    if (myGeneration !== _searchGeneration) return;
    if (isPoll) throw err;
    _endSearchWithError("The server's answer could not be read, so this search did not finish. Press Search to try again.");
    return;
  }
  if (isPoll) state._pollFailures = 0; // answered, whoever asked: the count of failures starts again
  const incomingRows = keepKnownPlaces((data.rows || []).map(normalizeRow), (state.rows || []).concat(state._instantRows || []));
  const incomingPhase = data.searchPhase || "complete";
  // asking a finished search for the answers of portals that ran past their time
  const followingLate = isPoll && state.searchPhase === "complete" && state.lateUntil > 0;
  if (followingLate && data.jobId !== state.jobId) {
    state.lateUntil = 0; // the server no longer has that search (restarted): keep what is on screen
    return;
  }
  const rowsBefore = (state.rows || []).length;
  // A combined (comma) search painted from saved results keeps that list, and its count, until every word is done.
  const holdForTerms = incomingPhase === "loading" && state.instantFrom && state.rows.length
    && typeof SearchCache !== "undefined" && SearchCache.splitTerms(engQ).length > 1;
  let shownRows = incomingRows;
  if (incomingPhase === "complete" && state._instantRows && state._instantRows.length) {
    // A portal that answers "nothing" on the refresh must not wipe the rows it gave earlier.
    const answered = new Set(incomingRows.map((r) => r.source));
    const kept = state._instantRows.filter((r) => r.source && !answered.has(r.source));
    let extra = kept;
    // A portal that failed or timed out on the refresh may have sent only part of its list: keep the rows it
    // gave before that this refresh did not bring back, so a partial refresh never shows fewer tenders.
    const prog = data.meta?.source_progress || {};
    const errs = data.meta?.errors || {};
    const failed = new Set(Object.keys(prog).filter((id) => prog[id] === "error" || prog[id] === "timeout").concat(Object.keys(errs)));
    if (failed.size && typeof SearchCache !== "undefined") {
      const have = new Set(incomingRows.map((r) => SearchCache.rowIdentity(r)));
      const lost = state._instantRows.filter((r) => failed.has(r.source) && answered.has(r.source) && !have.has(SearchCache.rowIdentity(r)));
      extra = extra.concat(lost);
    }
    if (extra.length) shownRows = incomingRows.concat(extra);
    state._keptExtras = extra;
  } else if (followingLate && state._keptExtras && state._keptExtras.length && typeof SearchCache !== "undefined") {
    const have = new Set(incomingRows.map((r) => SearchCache.rowIdentity(r)));
    shownRows = incomingRows.concat(state._keptExtras.filter((r) => !have.has(SearchCache.rowIdentity(r))));
  }
  if (incomingPhase === "complete") state._instantRows = null;
  // While portals are still reporting, rows already on screen keep their place and new rows are added after them, instead of the
  // whole list being re-ordered on every poll (re-test T3). The final order is taken once the search completes.
  if ((incomingPhase === "loading" || followingLate) && isPoll && state.rows.length && !state.sort) {
    const place = new Map();
    state.rows.forEach((r, i) => { const k = rowKey(r); if (k && !place.has(k)) place.set(k, i); });
    const kept = [], fresh = [];
    for (const r of shownRows) { const k = rowKey(r); (k && place.has(k) ? kept : fresh).push(r); }
    kept.sort((a, b) => place.get(rowKey(a)) - place.get(rowKey(b)));
    shownRows = kept.concat(fresh);
  }
  // A list painted from saved results is the one the reader is already looking at: rows the portals add are held behind a
  // "12 new results: show" bar instead of being slotted into it while they read (Re-test 4 T3).
  let displayRows = shownRows;
  if (followingLate) state._pendingNew = []; // every row goes on screen now: a "show new results" bar left behind would add them twice
  if (state.instantFrom && state.rows.length && !state._releaseNew && typeof rowKey === "function") {
    const onScreen = new Map();
    state.rows.forEach((r, i) => { const k = rowKey(r); if (k && !onScreen.has(k)) onScreen.set(k, i); });
    const keptNow = [], fresh = [];
    for (const r of shownRows) { const k = rowKey(r); (k && onScreen.has(k) ? keptNow : fresh).push(r); }
    keptNow.sort((a, b) => onScreen.get(rowKey(a)) - onScreen.get(rowKey(b)));
    // N5 (9 Dec evening): "Boiler Replacement" notices sat behind "8 new results found · Show" for a "boiler replacement"
    // search. A new row whose title has every word searched goes into the list at once, with the other title matches first.
    const titleHit = fresh.filter((r) => titleMatchesSearch(r));
    const held = fresh.filter((r) => !titleMatchesSearch(r));
    const keptTitle = keptNow.filter((r) => titleMatchesSearch(r));
    displayRows = titleHit.length ? keptTitle.concat(titleHit, keptNow.filter((r) => !titleMatchesSearch(r))) : keptNow;
    state._pendingNew = held;
  }
  // Rows go on screen as soon as any portal returns them (10 Dec: "when any tender loads it should show in table/card so the user
  // doesn't need to wait"). Held back only when the answer has none yet, or has fewer than a list already painted from saved results.
  const _wouldShrink = incomingPhase === "loading" && (
    (incomingRows.length === 0 && state.rows.length > 0) || (state.instantFrom && incomingRows.length < _lastSettledRowCount));
  if (!holdForTerms && !_wouldShrink) {
    state.rows = displayRows;
  }
  state.total = data.total != null ? data.total + (shownRows.length - incomingRows.length) : null;
  state.totalExact = data.totalExact !== false;
  state.hasMore = Boolean(data.hasMore);
  state._starting = null;
  state.meta = data.meta || null;
  state.jobId = data.jobId || null;
  // A search the reader stopped stays "stopped" (the server reports the stopped job as complete)
  state.searchPhase = (isPoll && state._userStopped && incomingPhase !== "loading") ? "stopped" : incomingPhase;
  updateStopButton();
  if (state.total == null && state.meta?.total != null) {
    state.total = state.meta.total;
  }
  if (incomingPhase === "complete") {
    _lastSettledRowCount = state.rows.length;
    if (typeof SearchCache !== "undefined" && shownRows.length) {
      try { SearchCache.store(engQ, scope, cacheCountiesKey, shownRows, state.total); } catch (e) { /* cache is best effort */ }
    }
    state.instantFrom = null;
    document.body.classList.remove("search-quiet");
  }

  const apiScope = data.scope || "?";
  const counts = state.meta?.source_counts || {};
  const multiPortalOk =
    scope === "all" &&
    data.apiVersion === EXPECTED_API_VERSION &&
    Object.keys(counts).length > 1;

  if (scope === "all" && !multiPortalOk && $("serverWarning")) {
    $("serverWarning").classList.remove("hidden");
    $("serverWarning").innerHTML =
      "<strong>All portals was selected but only one source responded.</strong> " +
      "Stop the server (Ctrl+C), run <code>python server.py</code> again, wait ~30s for the search to finish, then search again.";
  } else if (data.apiVersion === EXPECTED_API_VERSION && $("serverWarning")) {
    $("serverWarning").classList.add("hidden");
  }

  const uniqueSources = new Set(state.rows.map((r) => r.source).filter(Boolean));
  if (scope === "all" && state.rows.length > 0 && uniqueSources.size === 1) {
    const only = [...uniqueSources][0];
    const warn = document.getElementById("sourceErrors");
    if (warn && !(state.meta?.errors && Object.keys(state.meta.errors).length)) {
      warn.classList.remove("hidden");
      warn.innerHTML =
        `<strong>Only ${esc(SOURCES_LABEL[only] || only)} returned results.</strong> ` +
        "Wales/Scotland may have timed out, or the server needs a restart. Check counts below.";
    }
  }
  const parts = Object.entries(counts)
    .map(([k, v]) => `${SOURCES_LABEL[k] || k}: ${v}`)
    .join(" · ");
  const err = state.meta?.errors || {};
  const errMsg = Object.keys(err).length
    ? ` — ${Object.entries(err).map(([k, v]) => `${SOURCES_LABEL[k] || k}: ${v}`).join("; ")}`
    : "";
  const timings = state.meta?.source_timings_sec || {};
  const timingMsg = Object.keys(timings).length
    ? ` (fetch: ${Object.entries(timings)
      .map(([k, s]) => `${SOURCES_LABEL[k] || k} ${s}s`)
      .join(", ")})`
    : "";

  const loadingSources = state.meta?.loading_sources || [];
  const loadingNote =
    state.searchPhase === "loading" && loadingSources.length
      ? ` — still loading full lists: ${loadingSources.map((s) => SOURCES_LABEL[s] || s).join(", ")}`
      : state.searchPhase === "loading"
        ? " — loading full lists in parallel…"
        : "";

  const hasRows = state.rows.length > 0;
  const scopeNote = scope === "all" ? ` [${apiScope}]` : "";
  if (!hasRows) {
    setStatus(`No results.${scopeNote}${errMsg}${loadingNote}`);
  } else if (state.totalExact && state.total) {
    setStatus(`Found ${state.total} results.${scopeNote}${parts ? ` ${parts}` : ""}${timingMsg}${errMsg}`);
  } else if (state.total) {
    setStatus(
      `Showing ${state.total} results so far (more loading)${scopeNote}.${parts ? ` ${parts}` : ""}${timingMsg}${errMsg}${loadingNote}`
    );
  } else {
    setStatus(
      `Showing ${state.rows.length} results.${parts ? ` ${parts}` : ""}${errMsg}${loadingNote}`
    );
  }

  try { updateSearchProgressUI(); } catch (e) { console.error("updateSearchProgressUI error:", e); }
  try { updateDeadlineAlert(); } catch (e) { console.error("updateDeadlineAlert error:", e); }
  try { updateSourceErrors(); } catch (e) { console.error("updateSourceErrors error:", e); }
  try { updateCountyFilterNote(); } catch (e) { console.error("updateCountyFilterNote error:", e); }
  try { renderPortalSummary(); } catch (e) { console.error("renderPortalSummary error:", e); }
  try { renderPortalChips(); } catch (e) { console.error("renderPortalChips error:", e); }
  try { renderPortalsInCountries(); } catch (e) { console.error("renderPortalsInCountries error:", e); }
  try { updateDateSliderBounds(); } catch (e) { console.error("updateDateSliderBounds error:", e); }
  try { updateResultsTotal(); } catch (e) { console.error("updateResultsTotal error:", e); }
  // A poll that brings no new tender leaves the list as it is: redrawing it every second while a slow portal was still
  // running made clicks on a row miss (10 Dec live test). Any new row, a page or view change, or the end of the search redraws.
  const _pollSig = isPoll && state.searchPhase === "loading"
    ? `${state.view}|${state.currentPage}|${state.pageSize}|${state.rows.map(rowKey).join(",")}`
    : null;
  if (!_pollSig || _pollSig !== state._lastPollSig) renderRows();
  state._lastPollSig = _pollSig;
  try { updateSearchPanelSummary(); } catch (e) { console.error("updateSearchPanelSummary error:", e); }

  if (state.searchPhase === "loading" && state.jobId && !state.searchPaused) {
    stopSearchPoll();
    // Each poll returns the whole row list, so poll less often once it is large.
    let pollDelayMs = (state.rows?.length || 0) > 1000 ? 3000 : 1000;
    // Ask again just after the 30 s limit, so a portal it stopped shows as stopped at 30 s, not 31-32 s (UI test 9 Dec, bug 5)
    const limitMs = Number(state.meta?.quick_limit_sec) * 1000;
    if (limitMs > 0 && _searchStartedAt > 0) {
      const untilLimit = _searchStartedAt + limitMs + 300 - Date.now();
      if (untilLimit > 0 && untilLimit < pollDelayMs) pollDelayMs = untilLimit;
    }
    // The server says when its next portal reaches the limit (its clock, not ours: a portal asked late, or a Retry,
    // has its own). Ask just after its half-second check has run.
    const nextLimit = Number(state.meta?.next_limit_in_sec);
    if (Number.isFinite(nextLimit) && nextLimit >= 0) {
      const at = Math.round(nextLimit * 1000) + 650;
      if (at < pollDelayMs) pollDelayMs = Math.max(250, at);
    }
    state.pollTimer = setTimeout(() => pollSearchProgress(), pollDelayMs);
  } else {
    stopSearchPoll();
    if (state.searchPhase === "complete") {
      const added = followingLate ? state.rows.length - rowsBefore : 0;
      if (!followingLate || added) syncActiveSearchCache();
      if (added > 0) _showToast(`${added.toLocaleString()} late result${added === 1 ? "" : "s"} added`, "info");
      followLateResults();
    }
  }
}

// A portal that ran past its time is still working on the server after the search says "finished". The page keeps
// asking, quietly, until those portals have answered or LATE_FOLLOW_MS is up.
const LATE_ASK_EVERY_MS = 15000;
const LATE_FOLLOW_MS = 8 * 60 * 1000;

function followLateResults() {
  const pending = state.meta?.late_pending || [];
  if (!pending.length || !state.jobId || state.searchPaused) {
    state.lateUntil = 0;
    return;
  }
  if (!state.lateUntil) state.lateUntil = Date.now() + LATE_FOLLOW_MS;
  if (Date.now() < state.lateUntil) state.pollTimer = setTimeout(askForLateResults, LATE_ASK_EVERY_MS);
}

async function askForLateResults() {
  if (state.searchPhase !== "complete" || !state.jobId) return;
  const generation = _searchGeneration;
  try {
    await _pollInTurn();
  } catch (err) {
    // one unanswered request: ask again later, the results on screen are complete as far as they go
    if (generation === _searchGeneration && state.searchPhase === "complete") followLateResults();
  }
}

// Once a search truly finishes, write the full result set straight into the matching
// recent/saved search's cache — this is what makes re-opening that search later show
// everything it originally found, instead of a time-boxed re-scrape's partial snapshot.
function syncActiveSearchCache() {
  if (!state.rows || !state.rows.length) return;
  const q = (state.q || "").trim();
  if (!q) return;
  const scope = state.scope || "all";
  const matchKey = (s) => s.q.toLowerCase() === q.toLowerCase() && (s.scope || "all").toLowerCase() === scope.toLowerCase();

  const recentMatch = (state.recentSearches || []).find(matchKey);
  if (recentMatch && recentMatch.id) {
    fetch(`/api/recent-searches/${recentMatch.id}/sync-cache`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: state.rows }),
    }).catch(() => {/* non-critical */ });
  }

  const savedMatch = (state.savedSearches || []).find(matchKey);
  if (savedMatch && savedMatch.id) {
    fetch(`/api/saved-searches/${savedMatch.id}/sync-cache`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: state.rows }),
    }).catch(() => {/* non-critical */ });
  }
}

function stopSearchPoll() {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
}

function pauseSearchUI() {
  state.searchPaused = true;
  stopSearchPoll();
  updateSearchProgressUI();
}

function resumeSearchUI() {
  state.searchPaused = false;
  updateSearchProgressUI();
  pollSearchProgress();
}

function toggleSearchPause() {
  if (state.searchPaused) {
    resumeSearchUI();
  } else {
    pauseSearchUI();
  }
}

// Pause, Resume and Stop only make sense while a search is running: once it has finished the banner kept offering
// them next to "Search complete 100%" (Round 28 3.4).
function setSearchControlsHidden(hidden) {
  ["btnPauseSearch", "btnResumeSearch", "btnStopSearchBanner"].forEach((id) => {
    const el = $(id);
    if (el) el.classList.toggle("hidden", hidden);
  });
}

// Which portals have answered and which are still working, on one line.
// Which portals are still working, failed or answered, for the end of the "Searching portals" line: null with no list
function searchProgressDetailModel(portalList) {
  if (!portalList || !portalList.length) return null;
  const waiting = portalList.filter((p) => p.status === "pending" || p.status === "running").map((p) => p.label);
  const done = portalList.filter((p) => p.status === "ok" || p.status === "empty").map((p) => `${p.label}${p.count ? " (" + p.count.toLocaleString() + ")" : ""}`);
  const failed = portalList.filter((p) => p.status === "error" || p.status === "timeout").map((p) => p.label);
  const plain = [];
  if (waiting.length) plain.push("Still working: " + waiting.join(", "));
  if (failed.length) plain.push("No answer: " + failed.join(", "));
  if (done.length) plain.push("Answered: " + done.join(", "));
  return { waiting, failed, done, tip: plain.join(" · ") };
}

// The line is one row that is cut short when it is long, so the portals still to answer come first, then any that failed,
// then the ones already in; the whole list is in the tooltip.
function searchProgressDetailHtml(d) {
  if (!d) return "";
  const parts = [];
  if (d.waiting.length) parts.push(`<span class="sp-wait" title="Still working">⏳ ${d.waiting.map(esc).join(", ")}</span>`);
  if (d.failed.length) parts.push(`<span class="sp-fail" title="No answer">No answer: ${d.failed.map(esc).join(", ")}</span>`);
  if (d.done.length) parts.push(`<span class="sp-done" title="Answered">✓ ${d.done.map(esc).join(", ")}</span>`);
  return `<span class="sp-sources" title="${esc(d.tip)}">${parts.join(" · ")}</span>`;
}

// The search progress line (#searchProgressText). v.kind: "finished" (with portals that gave no full answer), "complete",
// "stopped" / "paused" (label, detail), "background" (results ready, some portals still out), "searching"
function searchLineHtml(v) {
  if (v.kind === "finished") return `✓ Search finished — ${esc(v.shown)} found. No full answer from ${v.failed.map(esc).join(", ")}.${v.late ? " Late answers will be added as they arrive." : ""}`;
  if (v.kind === "complete") return `✓ ${esc(v.text)}`;
  if (v.kind === "stopped" || v.kind === "paused") return `<span class="search-progress-state search-progress-state--${v.kind}">${esc(v.label)}</span> — ${esc(v.detail)}`;
  if (v.kind === "background") {
    return `<span title="${esc(v.stillOut)}"><strong>Results ready to use</strong> — ${v.slow
      ? `${esc(v.stillOut)} is still being searched (it takes 2–3 minutes); its tenders are added when it answers`
      : `still checking ${v.left} portal${v.left === 1 ? "" : "s"}`}${v.saved ? ` (showing ${esc(v.saved)})` : ""}</span>`;
  }
  return `<span class="search-progress-spinner"></span> Searching portals: ${v.done} of ${v.all} finished${esc(v.wait)}...${searchProgressDetailHtml(v.detail)}`;
}
function drawSearchLine(el, v) {
  if (!window.TFDraw || !window.TFDraw("searchLine", el, v)) el.innerHTML = searchLineHtml(v);
}

const SEARCH_BACKGROUND_MS = 60000;

function updateSearchProgressUI() {
  const track = $("searchProgressTrack");
  const fill = $("searchProgressBar");
  const textEl = $("searchProgressText");
  const pctEl = $("searchProgressPct");
  const btnPause = $("btnPauseSearch");
  const btnResume = $("btnResumeSearch");
  const btnStop = $("btnStopSearchBanner");
  if (!track || !fill || !textEl) return;

  const starting = !!state._starting && state.searchPhase === "loading" && !state.jobId;
  const isSearching = starting || ((state.searchPhase === "loading" || state.searchPhase === "stopped") && state.jobId);
  if (!isSearching) {
    if (state.searchPhase === "complete" && track.getAttribute("data-active") === "true") {
      setSearchControlsHidden(true);
      fill.style.width = "100%";
      if (pctEl) pctEl.textContent = "100%";
      // The same count the results header shows (what is left after the page's own filters), with the raw
      // total beside it when they differ: this banner used to say "370 tenders found" over a header that
      // said "9 tenders".
      const portalList = currentPortalList();
      const shownCount = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows().length : state.rows.length;
      // the raw total counts only this search's portals (the list also holds tenders saved from earlier searches of other portals)
      const searchedIds = new Set(portalList.map((p) => p.id));
      const inSearch = searchedIds.size ? state.rows.filter((r) => searchedIds.has(r.source)).length : state.rows.length;
      const shownText = tl(shownCount === 1 ? "n_tender" : "n_tenders", { n: shownCount.toLocaleString() });

      const errors = state.meta?.errors || {};
      const progressMap = state.meta?.source_progress || {};
      // portals that gave no answer: from the server's typed results when it sent them
      const failedPortals = portalList.length
        ? SearchStatus.failedPortals(portalList).map((p) => p.id)
        : Object.keys(progressMap).filter(
          (id) => progressMap[id] === "error" || progressMap[id] === "timeout" || errors[id]
        );

      if (failedPortals.length > 0) {
        drawSearchLine(textEl, { kind: "finished", shown: shownText, failed: failedPortals.map((id) => SOURCES_LABEL[id] || id), late: (state.meta?.late_pending || []).length > 0 });
        setTimeout(() => {
          if (state.searchPhase === "complete") {
            track.classList.add("hidden");
            track.removeAttribute("data-active");
            state.searchPaused = false;
            if (typeof updateActiveSearchKeywordBadge === "function") {
              updateActiveSearchKeywordBadge();
            }
          }
        }, 5000);
      } else {
        drawSearchLine(textEl, { kind: "complete", text: tl("search_complete", { n: shownText }) });
        setTimeout(() => {
          if (state.searchPhase === "complete") {
            track.classList.add("hidden");
            track.removeAttribute("data-active");
            state.searchPaused = false;
            if (typeof updateActiveSearchKeywordBadge === "function") {
              updateActiveSearchKeywordBadge();
            }
          }
        }, 1500);
      }
    } else {
      track.classList.add("hidden");
    }
    if (typeof updateActiveSearchKeywordBadge === "function") {
      updateActiveSearchKeywordBadge();
    }
    return;
  }

  track.classList.remove("hidden");
  track.setAttribute("data-active", "true");
  setSearchControlsHidden(false);
  // nothing to pause until the server has the search; Stop works at once (it drops the start: 10 Dec live test G.3)
  if (starting) ["btnPauseSearch", "btnResumeSearch"].forEach((id) => $(id)?.classList.add("hidden"));
  // "N of M finished" and who is being waited for both come from the same per-portal list, so the
  // line can only ever name portals that have genuinely not settled.
  const portalList = currentPortalList();
  const loadingSources = portalList.length
    ? SearchStatus.progress(portalList).waiting.map((p) => p.id)
    : (state.meta?.loading_sources || []);
  const selectedPortalsCount = typeof getActiveSelectedPortalsCount === "function" ? getActiveSelectedPortalsCount() : 1;
  const allPortals = portalList.length || state.meta?.total_sources_count || selectedPortalsCount;
  const completedCount = Math.max(0, allPortals - loadingSources.length);
  let pct = Math.round((completedCount / Math.max(1, allPortals)) * 100);
  if (pct < 15) pct = 15;
  if (pct > 95) pct = 95;

  fill.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;

  // The results header carries the one tender count; a second running total here disagreed with it.

  if (state.searchPhase === "stopped") {
    if (btnPause) btnPause.disabled = true;
    // Resume asks the stopped portals again (UI test 9 Dec: it stayed disabled after Stop)
    // Re-test 9 Dec: until the server's answer to Stop arrives, the portals still running read as finished
    // ("7 of 7 portals finished" for 2 s). A portal not settled when Stop was pressed is a stopped one.
    const stoppedIds = [...new Set([
      ...Object.entries(state.meta?.source_progress || {}).filter(([, v]) => v === "stopped").map(([k]) => k),
      ...loadingSources])];
    if (btnResume) btnResume.disabled = !stoppedIds.length;
    if (btnStop) btnStop.disabled = true;
    const finished = Math.max(0, allPortals - stoppedIds.length);
    const detailText = tl("portals_finished", { n: finished, m: allPortals }) + (stoppedIds.length ? ", " + tl("portals_stopped", { k: stoppedIds.length }) : "");
    drawSearchLine(textEl, { kind: "stopped", label: t("search_stopped"), detail: detailText });
  } else if (state.searchPaused) {
    if (btnPause) btnPause.disabled = true;
    if (btnResume) btnResume.disabled = false;
    if (btnStop) btnStop.disabled = false;
    const detailText = tl("portals_finished", { n: completedCount, m: allPortals });
    drawSearchLine(textEl, { kind: "paused", label: t("search_paused"), detail: detailText });
  } else {
    if (btnPause) btnPause.disabled = false;
    if (btnResume) btnResume.disabled = true;
    if (btnStop) btnStop.disabled = false;
    // Name the portal(s) a search is still waiting on once only one or two are left -- a bare
    // "2 of 3 finished" for a minute reads as a hang, while "waiting on Contracts Finder" says why.
    const waitNote = portalList.length
      ? SearchStatus.waitingNote(portalList, (s) => s)
      : (loadingSources.length > 0 && loadingSources.length <= 2
        ? ` — waiting on ${loadingSources.map((id) => SOURCES_LABEL[id] || id).join(" and ")}`
        : "")
      // every portal is in but the saved notices of earlier searches are still being read (server: meta.stored_loading)
      + (!loadingSources.length && state.meta?.stored_loading ? " — adding saved notices…" : "");
    // Some portals take several minutes. After a minute, with others in, say the results are ready to use and the
    // rest are still being added, instead of showing the whole search as unfinished.
    const startedAt = typeof _searchStartedAt === "number" ? _searchStartedAt : 0;
    // Only the slow, uncapped portals (Public Contracts Scotland, 2-3 minutes) left: the results are ready now, not after
    // a minute more (UI test 9 Dec: a UK search read "Searching" for 200 s while every other portal was done by 33 s)
    const uncapped = new Set(state.meta?.uncapped || []);
    const onlySlowLeft = completedCount > 0 && loadingSources.length > 0 && loadingSources.every((id) => uncapped.has(id));
    const background = onlySlowLeft
      || (completedCount > 0 && loadingSources.length > 0 && startedAt > 0 && Date.now() - startedAt >= SEARCH_BACKGROUND_MS);
    track.classList.toggle("search-progress-track--background", !!background);
    // Once the results are usable this is one quiet line; which portals are still out is in its tooltip.
    const stillOut = portalList.filter((p) => loadingSources.includes(p.id)).map((p) => p.label).join(", ");
    const savedShown = portalList.filter((p) => loadingSources.includes(p.id) && p.savedAt)
      .map((p) => `${p.label} results saved at ${SearchStatus.savedLabel(p.savedAt)}`).join(", ");
    drawSearchLine(textEl, background
      ? { kind: "background", stillOut, slow: !!(onlySlowLeft && stillOut), left: loadingSources.length, saved: savedShown }
      : { kind: "searching", done: completedCount, all: allPortals, wait: waitNote, detail: searchProgressDetailModel(portalList) });
  }
  if (typeof updateActiveSearchKeywordBadge === "function") {
    updateActiveSearchKeywordBadge();
  }
}

const POLL_GIVE_UP_MS = 90000;

async function pollSearchProgress() {
  if (!state.jobId || state.searchPhase === "complete" || state.searchPaused) return;
  if (_pollRunning && _pollRunning.generation === _searchGeneration) return; // the request that is out sets the next one
  try {
    await loadPage(false, true);
    state._pollFailures = 0;
  } catch (err) {
    // The server did not answer mid-search. A busy or restarting server is usually back within a minute (3 Dec 2026:
    // four quick failures, about 10 s, ended a search), so keep asking, a little less often each time, and only then
    // say so instead of an endless progress strip.
    state._pollFailures = (state._pollFailures || 0) + 1;
    if (state._pollFailures === 1) state._pollFailedSince = Date.now();
    // a restarted server runs the search again from nothing: what is on screen must not shrink to its first answers
    _lastSettledRowCount = Math.max(_lastSettledRowCount, (state.rows || []).length);
    if (state._pollFailures < 4 || Date.now() - state._pollFailedSince < POLL_GIVE_UP_MS) {
      stopSearchPoll();
      state.pollTimer = setTimeout(() => pollSearchProgress(), Math.min(3000 * state._pollFailures, 15000));
      const line = $("searchProgressText");
      // plain text: when React drew the line, the mount sees the change and draws afresh next time
      if (line && state._pollFailures > 1) line.textContent = "Reconnecting to the server… results found so far stay on screen.";
      return;
    }
    state._pollFailures = 0;
    stopSearchPoll();
    state.searchPhase = "stopped";
    document.body.classList.remove("search-quiet");
    state.jobId = null;
    try { updateStopButton(); updateSearchProgressUI(); updateActiveSearchKeywordBadge(); renderPortalSummary(); } catch (e) { /* non-critical */ }
    setStatus("Lost contact with the server, so this search stopped. Showing what was found so far. Press Search to try again.");
    _showToast("Lost contact with the server. Search stopped.", "error");
  }
}

// Browsers slow a hidden tab's timers to about one a minute, so a search left in another tab looked stuck on its last portal
// ("waiting on Find a Tender") long after the server had finished. Coming back asks for the answer straight away.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !state.jobId || state.searchPhase !== "loading" || state.searchPaused) return;
  stopSearchPoll();
  pollSearchProgress();
});

$("btnCloseDetails")?.addEventListener("click", closeDetailsPanel);

// On narrow windows the tender-details side panel becomes a fixed, full-height overlay (see
// styles.css's "Tender Details Drawer as Fullscreen Overlay on Mobile" rule) so it can sit above
// the sidebar rail/masthead without squeezing the page. If a user opens a tender's details there
// and then picks a different section from the sidebar without first closing it, that overlay
// stayed open underneath the newly-opened section -- invisible (everything else renders behind
// it), but still there at a higher z-index, so clicks on the new section's own content landed on
// it instead and appeared to do nothing. Closing it whenever a sidebar section link is used means
// there's nothing left over to block the section that's actually being opened.
document.querySelector(".tf-rail__list")?.addEventListener("click", (e) => {
  if (e.target.closest(".tf-nav")) closeDetailsPanel();
}, true);

