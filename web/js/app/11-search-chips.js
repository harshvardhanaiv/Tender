// ── What each portal did in this search ───────────────────────────────────────────────────────
// The server describes every portal of a search (ok / empty / error / timeout / stopped / running,
// with its count and reason). Everything the page says about progress and outcome is worked out from
// that one list by search-status.js, so the progress line, this summary, the results header and the
// empty state cannot disagree.
function currentPortalList() {
  if (typeof SearchStatus === "undefined") return [];
  if (state._starting) return state._starting; // Search pressed, the server has not answered yet
  const list = SearchStatus.portalList(state.meta, (id) => SOURCES_LABEL[id] || id);
  // One count (TF-R2, F7): each portal says how many of its tenders the table shows and how many the filters hide, the same
  // figures as the table and the "N results found" line, not the size of the portal's raw answer.
  try {
    if ((state.q || "").trim() && state.rows && state.rows.length) {
      const by = (rows) => { const n = {}; for (const r of rows) if (r && r.source) n[r.source] = (n[r.source] || 0) + 1; return n; };
      const shown = by(filteredAndSortedRows());
      const found = by(rowsWithoutFilters());
      for (const p of list) {
        p.inTable = shown[p.id] || 0;
        p.hiddenByFilters = Math.max(0, (found[p.id] || 0) - p.inTable);
      }
    }
  } catch (e) { /* the raw counts stay */ }
  // a Retry / Pause / Resume just pressed shows at once, before the server's next answer (live retest 6.4)
  if (state._portalOverrides && typeof SearchStatus.withPortalOverrides === "function") {
    // a new search starts clean
    Object.keys(state._portalOverrides).forEach((id) => { if (state._portalOverrides[id].job !== state.jobId) delete state._portalOverrides[id]; });
    const { list: shown, done } = SearchStatus.withPortalOverrides(list, state._portalOverrides, Date.now());
    done.forEach((id) => delete state._portalOverrides[id]);
    return shown;
  }
  return list;
}

// Show a portal's new state on its chip now; `undo` takes it back when the request fails
function markPortalChip(sourceId, status, message) {
  const was = (typeof SearchStatus !== "undefined" ? SearchStatus.portalList(state.meta, (id) => SOURCES_LABEL[id] || id) : [])
    .find((p) => p.id === sourceId);
  if (!was) return () => {};
  state._portalOverrides = state._portalOverrides || {};
  const mark = { status, message, from: was.status, fromMs: was.durationMs, at: Date.now(), job: state.jobId };
  state._portalOverrides[sourceId] = mark;
  renderPortalSummary();
  // the override lapses after 30 s even if no new answer comes to redraw the chips
  setTimeout(() => { if (state._portalOverrides && state._portalOverrides[sourceId] === mark) renderPortalSummary(); }, 30500);
  return () => {
    if (state._portalOverrides && state._portalOverrides[sourceId] === mark) delete state._portalOverrides[sourceId];
    renderPortalSummary();
  };
}

function renderPortalSummary() {
  const wrap = $("portalSummary");
  if (!wrap) return;
  const chipsEl = $("portalSummaryChips");
  const noteEl = $("portalSummaryNote");
  const list = (state.q || "").trim() && (state.jobId || state._starting) ? currentPortalList() : [];
  if (!list.length) {
    wrap.classList.add("hidden");
    wrap.classList.remove("portal-summary--live");
    if (chipsEl) chipsEl._html = "";
    if (chipsEl) chipsEl.innerHTML = "";
    if (noteEl) { noteEl.innerHTML = ""; noteEl.classList.add("hidden"); }
    return;
  }
  // opened by itself only when there is nothing else to look at: the empty list then points to its Retry buttons
  const live = state.searchPhase === "loading";
  const m = SearchStatus.portalSummaryModel(list, { live, open: !state.rows.length });
  const chips = SearchStatus.portalSummaryHtml(m, esc);
  if (chipsEl._html !== chips) { // unchanged chips keep spinning smoothly
    const at = chipsEl.firstElementChild?.scrollLeft || 0; // a redraw must not jump the portal line back to its start
    // React keeps the chips that did not change, and the line keeps its sideways scroll (Phase 3 step 8, filters)
    if (!window.TFDraw || !window.TFDraw("portalSummary", chipsEl, m)) chipsEl.innerHTML = chips;
    chipsEl._html = chips;
    if (at && chipsEl.firstElementChild && chipsEl.firstElementChild.scrollLeft !== at) chipsEl.firstElementChild.scrollLeft = at;
  }
  wrap.classList.toggle("portal-summary--live", live && !m.empty);
  // The "N results hidden by your county filter" banner was removed on request; the county chip in the
  // filter bar already shows what is applied.
  if (noteEl) { noteEl.innerHTML = ""; noteEl.classList.add("hidden"); }
  wrap.classList.toggle("hidden", m.empty);
}

// The search terms and the portals each sit on one line that scrolls sideways; an ordinary mouse wheel moves it too.
document.addEventListener("wheel", (e) => {
  const line = e.target.closest?.(".results-terms, .portal-summary__chips--live");
  if (!line || line.scrollWidth <= line.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const before = line.scrollLeft;
  line.scrollLeft += e.deltaY;
  if (line.scrollLeft !== before) e.preventDefault(); // at either end the page scrolls as usual
}, { passive: false });

// Retry / Resume buttons on the summary chips
$("portalSummary")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-portal-action]");
  if (!btn) return;
  e.preventDefault();
  if (btn.dataset.portalAction === "retry") retryPortalSearch(btn.dataset.portal);
  else if (btn.dataset.portalAction === "resume") resumePortalSearch(btn.dataset.portal);
  else if (btn.dataset.portalAction === "pause") pausePortalSearch(btn.dataset.portal);
});

// Whether a chip is the search in the box now (it is marked search-chip--active): its words or its label are what is typed.
function chipActiveTest() {
  const rawVal = ($("rmSearchKeywordInput")?.value || state.q || "").trim();
  const parsed = parseKeywordQuery(rawVal, state.keywordScope || "all");
  const activeQueryClean = (parsed.query || "").trim().toLowerCase();
  const rawValLower = rawVal.toLowerCase();
  return (q, text) => {
    const chipQ = String(q || "").trim().toLowerCase();
    const chipText = String(text || "").trim().toLowerCase();
    return (activeQueryClean.length > 0 || rawValLower.length > 0) && (
      chipQ === activeQueryClean ||
      chipQ === rawValLower ||
      chipText === activeQueryClean ||
      chipText === rawValLower
    );
  };
}

function updateActiveChipHighlight() {
  // React's chips are drawn again with the mark in their model (React must not have its markup changed underneath it)
  if ([$("rmSearchChips")].some((el) => el && el.dataset.react === "searchChips")) { renderSearchChips(); return; }
  const isActive = chipActiveTest();
  document.querySelectorAll(".search-chip").forEach(chip => {
    chip.classList.toggle("search-chip--active", isActive(chip.dataset.q, chip.querySelector(".search-chip__text")?.textContent));
  });
}

// The recent and saved search chips (#rmSearchChips under "Recent searches") as a plain
// model (Phase 3 step 8, filters: frontend SearchFilters.tsx draws the same from it). Each chip says what it is
// (data-kind, data-q, data-scope), whether it is ticked for "Search together" and whether it is the search in the box.
function searchChipsModel(saved, recentToShow) {
  const isActive = chipActiveTest();
  const savedChips = saved.map((s) => {
    const label = s.name && s.name !== s.q ? s.name : translateKeyword(s.q, state.lang);
    const key = _chipKey("saved", s.q);
    return { kind: "saved", key, id: s.id ?? "", hasId: s.id != null, q: s.q, scope: s.scope || "all",
      scopeLabel: s.scope && s.scope !== "all" ? SOURCES_LABEL[s.scope] || s.scope : "All",
      label, selected: _chipSelected(key), alertOn: !!s.emailAlertsEnabled, active: isActive(s.q, label) };
  });
  const recentChips = recentToShow.map((r) => {
    const label = translateKeyword(r.q, state.lang);
    const key = _chipKey("recent", r.q);
    return { kind: "recent", key, id: r.id ?? "", hasId: r.id != null, q: r.q, scope: r.scope || "all", scopeLabel: "",
      label, selected: _chipSelected(key), alertOn: !!r.emailAlertsEnabled, active: isActive(r.q, label) };
  });
  const picked = _chipSelection.size;
  const over = picked ? _selectedChipTerms(saved, state.recentSearches || []).length > SearchCache.MAX_TERMS : false;
  return {
    saved: savedChips, recent: recentChips,
    savedLabel: t("chip_saved"), recentLabel: t("chip_recent"),
    multi: picked ? { picked, over, tip: over ? _tooManyChipsText() : "" } : null,
  };
}

function searchChipHtml(c) {
  const alertBtn = !c.hasId ? ""
    : c.kind === "saved"
      ? `<button class="search-chip__alert${c.alertOn ? " search-chip__alert--on" : ""}" data-toggle-saved-alert="1" data-id="${esc(c.id)}" title="${c.alertOn ? "Email alerts on — click to turn off" : "Turn on email alerts for this saved search"}" aria-label="Toggle saved search email alerts">${c.alertOn ? "🔔" : "🔕"}</button>`
      : `<button class="search-chip__alert${c.alertOn ? " search-chip__alert--on" : ""}" data-toggle-alert="1" data-id="${esc(c.id)}" title="${c.alertOn ? "Email alerts on for this search — click to turn off" : "Turn on email alerts for this search"}" aria-label="Toggle email alerts">${c.alertOn ? "🔔" : "🔕"}</button>`;
  const cls = `search-chip${c.kind === "saved" ? " search-chip--saved" : ""}${c.selected ? " search-chip--selected" : ""}${c.active ? " search-chip--active" : ""}`;
  return `<span class="${cls}" data-skey="${esc(c.key)}" data-kind="${c.kind}" data-id="${esc(c.id)}" data-q="${esc(c.q)}" data-scope="${esc(c.scope)}"${c.kind === "saved" ? ` data-scope-label="${esc(c.scopeLabel)}"` : ""}>`
    + `<button class="search-chip__select" data-select="1" aria-pressed="${c.selected}" title="Add to this search" aria-label="Select ${esc(c.label)}">${c.selected ? "✓" : "+"}</button>`
    + `<span class="search-chip__text">${esc(c.label)}</span>`
    + alertBtn
    + (c.kind === "saved"
      ? `<button class="search-chip__remove" data-remove="1" data-q="${esc(c.q)}" data-scope="${esc(c.scope)}" title="Remove saved search" aria-label="Remove">×</button>`
      : `<button class="search-chip__remove" data-remove-recent="1" data-q="${esc(c.q)}" data-scope="${esc(c.scope)}" title="Remove recent search" aria-label="Remove">×</button>`)
    + `</span>`;
}

function searchChipsHtml(m) {
  let html = "";
  if (m.saved.length) {
    html += `<div class="chip-row chip-row--saved">`;
    html += `<span class="chip-row__label">${m.savedLabel}</span>`;
    html += m.saved.map(searchChipHtml).join("");
    html += `</div>`;
  }
  if (m.recent.length) {
    html += `<div class="chip-row chip-row--recent" ${m.saved.length ? 'style="margin-top: 6px;"' : ''}>`;
    html += `<span class="chip-row__label">${m.recentLabel}</span>`
      + `<button class="clear-recent-btn" data-clear-recent="1" title="Clear all" aria-label="Clear all">`
      + `<span class="clear-recent-btn__icon">`
      + `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">`
      + `<path d="M16.5 3.5a1.5 1.5 0 0 1 2.12 0l1.88 1.88a1.5 1.5 0 0 1 0 2.12l-3 3-4-4 3-3z"/>`
      + `<path d="M10.8 8.8a1.5 1.5 0 0 1 2.12 0l2.28 2.28a1.5 1.5 0 0 1 0 2.12l-1.2 1.2a1.5 1.5 0 0 1-2.12 0l-2.28-2.28a1.5 1.5 0 0 1 0-2.12l1.2-1.2z"/>`
      + `<path d="M11.5 13.2l-5.8 5.8c-1 1-1.7 2.2-1.7 3.5 1.3 0 2.5-.7 3.5-1.7l1.7-1.7 1.6.8 3.7-3.7-3-3z"/>`
      + `</svg>`
      + `</span></button>`;
    html += m.recent.map(searchChipHtml).join("");
    html += `</div>`;
  }
  if (m.multi) {
    const { picked, over, tip } = m.multi;
    html += `<div class="chip-multibar${over ? " chip-multibar--over" : ""}" role="group" aria-label="Combine searches">`
      + `<span class="chip-multibar__text">${picked} selected</span>`
      + `<button type="button" class="btn btn--primary btn--small" data-multi-search="1"${picked < 2 || over ? " disabled" : ""}${over ? ` title="${esc(tip)}"` : ""}>Search together</button>`
      + `<button type="button" class="btn btn--small" data-multi-clear="1">Clear</button>`
      + (over ? `<span class="chip-multibar__warn" role="alert">${esc(tip)}</span>` : "")
      + `</div>`;
  }
  return html;
}

function renderSearchChips() {
  const elements = [$("rmSearchChips")].filter(Boolean);
  if (elements.length === 0) return;
  const recent = state.recentSearches || [];
  const saved = state.savedSearches || [];

  if (!recent.length && !saved.length) {
    elements.forEach(el => {
      el.classList.add("hidden");
      el.innerHTML = "";
    });
    return;
  }

  const manageBtn = $("btnManageSavedSearches");
  if (manageBtn) manageBtn.textContent = saved.length ? `Saved searches (${saved.length})` : "Saved searches";

  // Deduplicate by query text — keep only the most recent entry per query. Capped at 8 to
  // match the limit state.recentSearches itself is capped at (pushRecentSearch), so every
  // tracked recent search is shown, not just a subset of them.
  const seenQ = new Set();
  const recentToShow = [];
  for (const r of recent) {
    const key = r.q.toLowerCase();
    if (seenQ.has(key)) continue;
    seenQ.add(key);
    recentToShow.push(r);
    if (recentToShow.length >= 8) break;
  }

  const liveKeys = new Set([
    ...saved.map((x) => _chipKey("saved", x.q)),
    ...recent.map((x) => _chipKey("recent", x.q)),
  ]);
  [..._chipSelection].forEach((k) => { if (!liveKeys.has(k)) _chipSelection.delete(k); });

  const m = searchChipsModel(saved, recentToShow);
  let html = null;
  elements.forEach(el => {
    if (!window.TFDraw || !window.TFDraw("searchChips", el, m)) el.innerHTML = html == null ? (html = searchChipsHtml(m)) : html;
    el.classList.remove("hidden");
  });
}

// The distinct search terms in the ticked chips. "Search together" runs them as one search, which takes at most
// SearchCache.MAX_TERMS terms; above that nothing is searched, rather than quietly leaving some out.
function _selectedChipTerms(saved, recent) {
  const terms = new Set();
  [...(saved || []).map((x) => ["saved", x.q]), ...(recent || []).map((x) => ["recent", x.q])].forEach(([kind, q]) => {
    if (_chipSelection.has(_chipKey(kind, q))) SearchCache.splitTerms(q, Infinity).forEach((t) => terms.add(t));
  });
  return [...terms];
}
function _tooManyChipsText() {
  const n = _selectedChipTerms(state.savedSearches || [], state.recentSearches || []).length;
  return `${n} search terms are ticked. Search together takes up to ${SearchCache.MAX_TERMS} at once: untick ${n - SearchCache.MAX_TERMS} to search.`;
}
// One key per chip: the word only (ignoring case and spacing). A search can change a chip's scope or its
// server id, and a key that included those would orphan the tick.
function _chipKey(kind, q) {
  return `${kind}:${String(q == null ? "" : q).trim().replace(/\s+/g, " ").toLowerCase()}`;
}
// At most five comma-separated searches at once (SearchCache.MAX_TERMS; the server applies the same limit).
let _termLimitSaidAt = 0;
function sayTermLimit(dropped) {
  if (Date.now() - _termLimitSaidAt < 3000) return;
  _termLimitSaidAt = Date.now();
  const left = dropped && dropped.length ? ` Left out: ${dropped.join(", ")}.` : "";
  _showToast(`You can search up to ${SearchCache.MAX_TERMS} terms at once, separated by commas.${left}`, "info");
}
// Called as the keyword box changes. A keystroke that would start a sixth term is undone; a pasted list keeps its first five.
function holdTermLimit(input, inputType) {
  if (typeof SearchCache === "undefined" || !SearchCache.capQuery) return;
  const before = input._tfBefore;
  const count = SearchCache.countTerms(input.value);
  if (count <= SearchCache.MAX_TERMS || (before && count <= SearchCache.countTerms(before.value))) return;
  // Only a single typed character is undone: text put in all at once (paste, dictation) keeps its first five terms instead.
  if (before && input.value.length - before.value.length <= 1 && !/paste|drop|replacement/i.test(inputType || "")) {
    input.value = before.value;
    try { input.setSelectionRange(before.start, before.end); } catch (e) { /* not a text box */ }
    sayTermLimit();
    return;
  }
  const capped = SearchCache.capQuery(input.value);
  input.value = capped.text;
  sayTermLimit(capped.dropped);
}
function updateTermCount() {
  const el = $("rmTermCount");
  if (!el || typeof SearchCache === "undefined" || !SearchCache.countTerms) return;
  const n = SearchCache.countTerms($("rmSearchKeywordInput")?.value || "");
  el.classList.toggle("hidden", n < 2);
  el.classList.toggle("tf-term-count--full", n >= SearchCache.MAX_TERMS);
  el.textContent = `${Math.min(n, SearchCache.MAX_TERMS)} of ${SearchCache.MAX_TERMS}`;
}
// Terms (comma separated) of what is in the search box right now.
function _currentSearchTerms() {
  const raw = ($("rmSearchInput")?.value || $("rmSearchKeywordInput")?.value || state.q || "").trim();
  const q = parseKeywordQuery(raw, state.keywordScope || "all").query || "";
  return String(q).split(/[,;]+/).map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean);
}
function _chipTerms(q) {
  return String(q == null ? "" : q).split(/[,;]+/).map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean);
}
// A chip shows ticked when it was picked for "Search together", or when all its words are already in the search box.
function _chipSelected(key) {
  if (_chipSelection.has(key)) return true;
  const terms = _chipTerms(String(key).slice(String(key).indexOf(":") + 1));
  if (!terms.length) return false;
  const cur = _currentSearchTerms().map((t) => t.toLowerCase());
  return cur.length > 1 && terms.every((t) => cur.includes(t.toLowerCase()));
}
// "+" on a chip: add that word to what is on screen (or take it out again) using the results already stored for
// the recent / saved search. No portal is searched.
async function _addChipToSearch(chipEl) {
  const cur = _currentSearchTerms();
  const add = _chipTerms(chipEl.dataset.q);
  if (!add.length) return false;
  const lc = (x) => String(x).toLowerCase();
  const has = (list, t) => list.some((x) => lc(x) === lc(t));
  const allIn = add.every((t) => has(cur, t));
  if (allIn && cur.length <= add.length) return false; // it is the only search already

  const tag = (rows, terms) => (rows || []).map((r) => ({
    ...r,
    matched_terms: [...new Set([...(r.matched_terms || []), ...terms.map(lc)])],
  }));
  let next;
  let rows;
  if (allIn) {
    // Take the word out: keep rows another remaining word found (rows with no record of why stay)
    next = cur.filter((t) => !has(add, t));
    const keep = new Set(next.map(lc));
    rows = (state.rows || []).map((r) => ({ ...r })).filter((r) => {
      const mt = (r.matched_terms || []).map(lc);
      return !mt.length || mt.some((t) => keep.has(t));
    });
  } else {
    next = [...cur, ...add.filter((t) => !has(cur, t))];
    if (typeof SearchCache !== "undefined" && next.length > SearchCache.MAX_TERMS) {
      sayTermLimit(next.slice(SearchCache.MAX_TERMS));
      return true;
    }
    const chip = { q: chipEl.dataset.q, scope: chipEl.dataset.scope, id: chipEl.dataset.id, kind: chipEl.dataset.kind };
    const { scope, countiesKey } = _searchCacheKeys();
    const own = typeof SearchCache !== "undefined"
      ? SearchCache.lookup(translateKeyword(chip.q, "en"), scope, countiesKey) : null;
    const added = own ? own.rows.map((r) => ({ ...r })) : await _storedChipRows(chip);
    if (!added.length) {
      _showToast(`No stored results for "${chip.q}" yet. Open it once to store them.`);
      renderRows();
      return true;
    }
    const lists = [tag(state.rows, cur), tag(added, add)];
    const merged = typeof SearchCache !== "undefined" ? SearchCache.mergeRows(lists) : [...lists[0], ...lists[1]];
    const termsByRow = new Map();
    lists.forEach((l) => l.forEach((r) => {
      const id = SearchCache.rowIdentity(r);
      termsByRow.set(id, [...new Set([...(termsByRow.get(id) || []), ...r.matched_terms])]);
    }));
    merged.forEach((r) => { r.matched_terms = termsByRow.get(SearchCache.rowIdentity(r)); });
    rows = merged;
  }

  if (_chipSelection.size) _chipSelection.clear();
  _primeSearchInputsForChip(next.join(", "), undefined);
  stopSearchPoll();
  state.jobId = null;
  state._starting = null;
  state.activeKey = null;
  state.rows = rows;
  state.total = rows.length;
  state.totalExact = true;
  state.hasMore = false;
  state.searchPhase = "complete";
  state.currentPage = 1;
  if (typeof updateStopButton === "function") updateStopButton();
  renderRows();
  try { updateResultsTotal(); } catch (e) { /* non-critical */ }
  renderSearchChips();
  return true;
}
function _toggleChipSelection(key) {
  if (_chipSelection.has(key)) _chipSelection.delete(key);
  else _chipSelection.add(key);
  renderSearchChips();
}
// The scope and county parts of a results-cache key for the search the page would run right now.
function _searchCacheKeys() {
  const sc = activeCountySelection();
  const nations = typeof fullySelectedNations === "function" ? fullySelectedNations(sc) : [];
  return { scope: getScopeValue() || "all", countiesKey: `${sc.join(",")}/${nations.join(",")}` };
}

// Results already stored for one saved / recent search (server side), as page rows. [] when it has none.
async function _storedChipRows(chip) {
  if (!chip.id) return [];
  const endpoint = chip.kind === "saved" ? `/api/saved-searches/${chip.id}/results` : `/api/recent-searches/${chip.id}/results`;
  try {
    const res = await fetch(endpoint);
    if (!res.ok) return [];
    const data = await res.json();
    // These rows are what that search returned, so the page keeps them even when the word is not in the visible fields
    return (data.rows || []).map(normalizeRow).map((r) => (r._portal_hit === undefined ? { ...r, _portal_hit: true } : r));
  } catch (e) {
    return [];
  }
}

async function _searchSelectedChips() {
  const chips = [...document.querySelectorAll(".search-chip[data-skey]")]
    .filter((c) => _chipSelection.has(c.dataset.skey))
    .map((c) => ({ q: c.dataset.q, scope: c.dataset.scope, id: c.dataset.id, kind: c.dataset.kind }));
  if (chips.length < 2) return;
  if (new Set(chips.flatMap((c) => SearchCache.splitTerms(c.q, Infinity))).size > SearchCache.MAX_TERMS) {
    _showToast(_tooManyChipsText(), "info");
    return;
  }
  const combo = SearchCache.combineChips(chips);
  const asked = new Set(chips.flatMap((c) => SearchCache.splitTerms(c.q, Infinity)));
  if (asked.size > combo.terms.length) sayTermLimit([...asked].filter((t) => !combo.terms.includes(t)));
  // The ticks stay on, so a further chip can be ticked and "Search together" run again with it added.
  renderSearchChips();
  if (combo.mixedScopes) _showToast("These searches use different fields, so the combined search looks in all fields.");

  // Show the combined results at once: from this browser's cache if every part is there, otherwise from the
  // results each saved / recent search already has on the server. The live search then runs underneath and
  // replaces them (loadPage paints anything found in the cache before it asks the portals).
  const { scope, countiesKey } = _searchCacheKeys();
  const engQ = translateKeyword(combo.q, "en");
  if (!SearchCache.lookup(engQ, scope, countiesKey)) {
    _primeSearchInputsForChip(combo.q, combo.scope);
    renderSkeletonRows();
    // Prefer what this browser already holds for each word (a finished search, e.g. all 3,153 "services");
    // the server's saved copy can be partial, so it only fills in words the browser has not seen.
    const parts = await Promise.all(chips.map(async (c) => {
      const own = SearchCache.lookup(translateKeyword(c.q, "en"), scope, countiesKey);
      return { chip: c, rows: own ? own.rows.map((r) => ({ ...r })) : await _storedChipRows(c) };
    }));
    const lists = parts.map(({ chip, rows }) => {
      const terms = SearchCache.splitTerms(chip.q);
      return rows.map((r) => ({ ...r, matched_terms: [...new Set([...(r.matched_terms || []), ...terms])] }));
    });
    const merged = SearchCache.mergeRows(lists);
    if (merged.length) {
      // a row several searches share keeps every term that found it
      const termsByRow = new Map();
      lists.forEach((rows) => rows.forEach((r) => {
        const id = SearchCache.rowIdentity(r);
        termsByRow.set(id, [...new Set([...(termsByRow.get(id) || []), ...r.matched_terms])]);
      }));
      merged.forEach((r) => { r.matched_terms = termsByRow.get(SearchCache.rowIdentity(r)); });
      SearchCache.store(engQ, scope, countiesKey, merged, merged.length);
    }
  }
  runChipSearch(combo.q, combo.scope);
}

function _primeSearchInputsForChip(q, scope) {
  const displayQ = translateKeyword(q, state.lang);
  state.q = displayQ;
  state.searchedQ = displayQ;
  if ($("rmSearchKeywordInput")) $("rmSearchKeywordInput").value = displayQ;
  if ($("rmSearchInput")) $("rmSearchInput").value = displayQ;
  if (scope) {
    setKeywordScope(scope, true);
  }
  if (typeof updateActiveSearchKeywordBadge === "function") {
    updateActiveSearchKeywordBadge();
  }
  updateTermCount();
  updateActiveChipHighlight();
}

// Fast path: load a saved/recent search's cached results instantly instead of
// re-scraping live. Falls back to a normal live search if the cache miss or errors.
async function _openCachedSearch(kind, searchId, q, scope) {
  if (_chipSelection.size) { _chipSelection.clear(); renderSearchChips(); } // opening one search on its own ends the combination
  if (!searchId) {
    runChipSearch(q, scope);
    return;
  }
  // Already in the browser's own cache: the normal search paints it at once and refreshes underneath.
  if (typeof SearchCache !== "undefined") {
    const eng = translateKeyword(parseKeywordQuery(q, scope || "all").query, "en");
    const keys = _searchCacheKeys();
    if (SearchCache.lookup(eng, keys.scope, keys.countiesKey)) {
      runChipSearch(q, scope);
      return;
    }
  }
  const myToken = ++state._cacheOpenToken;
  _primeSearchInputsForChip(q, scope);

  stopSearchPoll();
  state.jobId = null;
  state._starting = null;
  state.activeKey = null;
  state.sort = null;
  setDetailsPanelVisible(false);
  clearDetailsPanel();
  if (typeof syncSaveSearchButtonStates === "function") syncSaveSearchButtonStates();

  state.searchPhase = "loading";
  renderSkeletonRows();

  const endpoint = kind === "saved" ? `/api/saved-searches/${searchId}/results` : `/api/recent-searches/${searchId}/results`;
  // A slow answer (or a 524 after a minute) must not take over a search the user started since: it used to run this
  // search live over "Search together" about 70 s later (10 Dec live test E.4).
  const superseded = () => myToken !== state._cacheOpenToken;
  try {
    const res = await fetch(endpoint);
    if (superseded()) return;
    if (!res.ok) {
      console.warn(`Cached ${kind} search fetch failed, falling back to live search`);
      runChipSearch(q, scope);
      return;
    }
    const data = await res.json();
    if (superseded()) return;
    if (!data.success && data.rows === undefined) {
      runChipSearch(q, scope);
      return;
    }

    state.rows = (data.rows || []).map(normalizeRow);
    state.total = data.total != null ? data.total : state.rows.length;
    state.totalExact = true;
    state.hasMore = false;
    state.searchPhase = "complete";
    state.currentPage = 1;
    if (typeof updateStopButton === "function") updateStopButton();

    renderRows();
    try { updateResultsTotal(); } catch (e) { /* non-critical */ }

    // Cached results are shown instantly above; now silently check live in the
    // background for anything published since the cache was last filled, and
    // merge it in without disturbing what's already on screen.
    _backgroundRefreshCachedSearch(kind, searchId, myToken);
  } catch (err) {
    if (superseded()) return;
    console.error(`Error opening ${kind} search:`, err);
    runChipSearch(q, scope);
  }
}

async function _backgroundRefreshCachedSearch(kind, searchId, token) {
  const endpoint = kind === "saved" ? `/api/saved-searches/${searchId}/refresh` : `/api/recent-searches/${searchId}/refresh`;
  try {
    const res = await fetch(endpoint, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    // Bail if the user has since opened a different search — don't stomp on their new view.
    if (token !== state._cacheOpenToken) return;

    const incomingRows = (data.rows || []).map(normalizeRow);
    const existingKeys = new Set((state.rows || []).map(rowKey).filter(Boolean));
    const brandNewRows = [];
    const seenIncoming = new Set();
    incomingRows.forEach(r => {
      const k = rowKey(r);
      if (!k || seenIncoming.has(k)) return;
      seenIncoming.add(k);
      if (!existingKeys.has(k)) brandNewRows.push(r);
    });
    if (brandNewRows.length === 0) return;

    // Put newly-found tenders at the front, not appended after everything already
    // shown — otherwise, with pagination, they land on the last page and are
    // effectively invisible unless someone happens to page all the way through.
    state.rows = [...brandNewRows, ...(state.rows || [])];
    state.total = Math.max(state.rows.length, data.total || 0);
    state.currentPage = 1;
    renderRows();
    try { updateResultsTotal(); } catch (e) { /* non-critical */ }
    const newCount = brandNewRows.length;
    _showToast(`${newCount} new tender${newCount === 1 ? "" : "s"} found since you last opened this search.`, "success");
  } catch (err) {
    console.error(`Background refresh error for ${kind} search:`, err);
  }
}

function openSavedSearch(searchId, q, scope) {
  const entry = (state.savedSearches || []).find((s) => searchId != null && String(s.id) === String(searchId))
    || (state.savedSearches || []).find((s) => s.q === q && (s.scope || "all") === (scope || "all"));
  try { applySavedSearchFilters(entry); } catch (err) { console.warn("The saved search's filters could not be applied:", err); }
  return _openCachedSearch("saved", searchId, q, scope);
}

function openRecentSearch(searchId, q, scope) {
  // It opens with the portals chosen now. When none of its own are among them (it came from a link), every row of it
  // would be hidden, so it opens with its own.
  const ids = String(scope || "").split(",").filter((id) => PORTALS.some((p) => p.id === id));
  const now = getScopeValue().split(",");
  if (ids.length && !now.includes("all") && !ids.some((id) => now.includes(id))) {
    useSearchPortals(ids);
    if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  }
  return _openCachedSearch("recent", searchId, q, scope);
}

async function toggleRecentSearchAlert(searchId) {
  try {
    const res = await fetch(`/api/recent-searches/${searchId}/toggle-alert`, { method: "POST" });
    if (!res.ok) {
      _showToast("Could not update alert preferences.", "error");
      return;
    }
    const data = await res.json();
    const isEnabled = !!data.email_alerts_enabled;
    const entry = (state.recentSearches || []).find(r => String(r.id) === String(searchId));
    if (entry) {
      entry.emailAlertsEnabled = isEnabled;
      lsSet(LS_RECENT, state.recentSearches);
    }
    renderSearchChips();
    const queryName = data.query || entry?.q || "this search";
    if (isEnabled) {
      _showToast(`Email alerts turned ON for "${queryName}".`, "success");
    } else {
      _showToast(`Email alerts turned OFF for "${queryName}".`);
    }
  } catch (err) {
    console.error("toggleRecentSearchAlert error:", err);
    _showToast("Error updating alert settings.", "error");
  }
}

function runChipSearch(q, scope) {
  _primeSearchInputsForChip(q, scope);
  search();
}

function handleSearchChipsClick(e) {
  const selectBtn = e.target.closest("[data-select]");
  if (selectBtn) {
    e.stopPropagation();
    const chipEl = selectBtn.closest(".search-chip");
    // With a search already in the box, "+" adds this word to it straight away.
    if (chipEl && !_chipSelection.size && _currentSearchTerms().length) { _addChipToSearch(chipEl); return; }
    const k = chipEl?.dataset.skey;
    if (k) _toggleChipSelection(k);
    return;
  }
  if (e.target.closest("[data-multi-search]")) { e.stopPropagation(); _searchSelectedChips(); return; }
  if (e.target.closest("[data-multi-clear]")) { e.stopPropagation(); _chipSelection.clear(); renderSearchChips(); return; }
  // Ctrl / Cmd / Shift-click also ticks a chip instead of running it
  const modChip = (e.ctrlKey || e.metaKey || e.shiftKey) ? e.target.closest(".search-chip") : null;
  if (modChip && modChip.dataset.skey && !e.target.closest("button")) {
    e.preventDefault();
    _toggleChipSelection(modChip.dataset.skey);
    return;
  }
  const savedAlertBtn = e.target.closest("[data-toggle-saved-alert]");
  if (savedAlertBtn) {
    e.stopPropagation();
    const id = savedAlertBtn.dataset.id;
    if (id) toggleSavedSearchAlert(id);
    return;
  }
  const alertToggleBtn = e.target.closest("[data-toggle-alert]");
  if (alertToggleBtn) {
    e.stopPropagation();
    const id = alertToggleBtn.dataset.id;
    if (id) toggleRecentSearchAlert(id);
    return;
  }
  const removeBtn = e.target.closest("[data-remove]");
  if (removeBtn) {
    e.stopPropagation();
    removeSavedSearch(removeBtn.dataset.q, removeBtn.dataset.scope);
    return;
  }
  const removeRecentBtn = e.target.closest("[data-remove-recent]");
  if (removeRecentBtn) {
    e.stopPropagation();
    removeRecentSearch(removeRecentBtn.dataset.q, removeRecentBtn.dataset.scope);
    return;
  }
  const clearRecentBtn = e.target.closest("[data-clear-recent]");
  if (clearRecentBtn) {
    e.stopPropagation();
    showConfirm("Clear all saved and recent searches? This cannot be undone.", "Clear All Searches").then(confirmed => {
      if (confirmed) {
        clearAllRecent();
      }
    });
    return;
  }
  const chip = e.target.closest(".search-chip");
  if (!chip) return;

  // While chips are ticked, clicking another chip adds it to the selection instead of opening it alone
  if (_chipSelection.size && chip.dataset.skey) { _toggleChipSelection(chip.dataset.skey); return; }

  // Highlight clicked recent chip, clear others
  if (chip.dataset.kind === "recent") {
    const allRecent = document.querySelectorAll(".search-chip[data-kind='recent']");
    allRecent.forEach(c => c.classList.remove("search-chip--active"));
    chip.classList.add("search-chip--active");
  }

  const chipId = chip.dataset.id;
  if (chipId && chip.dataset.kind === "saved") {
    openSavedSearch(chipId, chip.dataset.q, chip.dataset.scope);
  } else if (chipId && chip.dataset.kind === "recent") {
    openRecentSearch(chipId, chip.dataset.q, chip.dataset.scope);
  } else {
    runChipSearch(chip.dataset.q, chip.dataset.scope);
  }
}

$("rmSearchChips")?.addEventListener("click", handleSearchChipsClick);
$("btnRmSaveSearch")?.addEventListener("click", saveCurrentSearch);

async function toggleSavedSearchAlert(searchId, explicitState) {
  const entry = state.savedSearches.find(s => String(s.id) === String(searchId));
  const next = explicitState !== undefined ? !!explicitState : !(entry && entry.emailAlertsEnabled);
  try {
    const res = await fetch(`/api/saved-searches/${encodeURIComponent(searchId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email_alerts_enabled: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      _showToast(data.error || "Could not update alert setting", "error");
      return;
    }
    if (entry) entry.emailAlertsEnabled = !!data.emailAlertsEnabled;
    lsSet(LS_SAVED, state.savedSearches);
    renderSearchChips();
    renderSavedSearchesModal();
    _showToast(data.emailAlertsEnabled ? "Email alerts enabled for saved search." : "Email alerts turned off.", "success");
  } catch {
    _showToast("Failed to update saved search alert.", "error");
  }
}

async function renameSavedSearch(searchId, newName) {
  const trimmed = String(newName || "").trim();
  if (!trimmed) return;
  try {
    const res = await fetch(`/api/saved-searches/${encodeURIComponent(searchId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      _showToast(data.error || "Could not rename saved search", "error");
      return;
    }
    const entry = state.savedSearches.find(s => String(s.id) === String(searchId));
    if (entry) entry.name = data.name || trimmed;
    lsSet(LS_SAVED, state.savedSearches);
    renderSearchChips();
    renderSavedSearchesModal();
    _showToast(`Renamed to "${trimmed}".`, "success");
  } catch {
    _showToast("Failed to rename saved search.", "error");
  }
}

// The Saved searches window's body. The model holds only plain text: kind "failed", "empty" or "list".
function savedSearchesModel(saved, failed) {
  if (!saved.length) return { kind: failed ? "failed" : "empty", rows: [] };
  return {
    kind: "list",
    rows: saved.map(s => ({
      id: s.id == null ? null : String(s.id),
      label: String(s.name || s.q || ""),
      q: String(s.q == null ? "" : s.q),
      scope: String(s.scope || "all"),
      scopeText: String(s.scope && s.scope !== "all" ? (SOURCES_LABEL[s.scope] || s.scope) : "All portals"),
      alertOn: !!s.emailAlertsEnabled,
    })),
  };
}

function savedSearchesHtml(m) {
  if (m.kind === "failed") return `<p class="muted" role="alert" style="margin:12px 0;">Your saved searches could not be loaded just now. Close this window and open it again.</p>`;
  if (m.kind === "empty") return `<p class="muted" style="margin:12px 0;">No saved searches yet. Run a search and click <strong>☆</strong> to save it here.</p>`;
  return m.rows.map(r => `<div class="saved-search-row" data-id="${esc(r.id ?? "")}">
      <div class="saved-search-row__text">
        <div style="font-weight:600;">${esc(r.label)}</div>
        <div class="muted" style="font-size:12px;">Search: <code>${esc(r.q)}</code> · ${esc(r.scopeText)}</div>
      </div>
      <div class="saved-search-row__actions">
        <button type="button" class="btn btn--small btn--primary" data-saved-run="${esc(r.id ?? "")}" data-q="${esc(r.q)}" data-scope="${esc(r.scope)}">Run</button>
        ${r.id != null ? `<button type="button" class="btn btn--small btn--secondary" data-saved-rename="${esc(r.id)}">Rename</button>` : ""}
        ${r.id != null ? `<button type="button" class="btn btn--small ${r.alertOn ? "btn--primary" : "btn--secondary"}" data-saved-alert="${esc(r.id)}" title="Toggle email alerts">${r.alertOn ? "🔔 Alerts on" : "🔕 Alerts off"}</button>` : ""}
        <button type="button" class="btn btn--small btn--secondary" data-saved-delete="1" data-q="${esc(r.q)}" data-scope="${esc(r.scope)}" aria-label="Delete">Delete</button>
      </div>
    </div>`).join("");
}

function renderSavedSearchesModal() {
  const body = $("savedSearchesModalBody");
  if (!body) return;
  const m = savedSearchesModel(state.savedSearches || [], !!state.savedSearchesFailed);
  if (!window.TFDraw || !window.TFDraw("savedSearches", body, m)) body.innerHTML = savedSearchesHtml(m);
}

function openSavedSearchesModal() {
  renderSavedSearchesModal();
  $("savedSearchesModal")?.classList.remove("hidden");
}

function closeSavedSearchesModal() {
  $("savedSearchesModal")?.classList.add("hidden");
}

$("btnManageSavedSearches")?.addEventListener("click", () => {
  openSavedSearchesModal();
  loadServerSavedSearches(); // the account's list, not only what this browser remembers
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("savedSearchesModal") && !$("savedSearchesModal").classList.contains("hidden")) closeSavedSearchesModal();
});
$("savedSearchesModal")?.addEventListener("click", async (e) => {
  if (e.target === e.currentTarget || e.target.closest("[data-close-saved-modal]")) {
    closeSavedSearchesModal();
    return;
  }
  const runBtn = e.target.closest("[data-saved-run]");
  if (runBtn) {
    closeSavedSearchesModal();
    const id = runBtn.dataset.savedRun;
    openSavedSearch(id || null, runBtn.dataset.q, runBtn.dataset.scope);
    return;
  }
  const renameBtn = e.target.closest("[data-saved-rename]");
  if (renameBtn) {
    const id = renameBtn.dataset.savedRename;
    const entry = state.savedSearches.find(s => String(s.id) === String(id));
    const current = (entry && (entry.name || entry.q)) || "";
    const next = typeof window.prompt === "function" ? window.prompt("Rename saved search:", current) : null;
    if (next && next.trim() && next.trim() !== current) {
      await renameSavedSearch(id, next.trim());
    }
    return;
  }
  const alertBtn = e.target.closest("[data-saved-alert]");
  if (alertBtn) {
    await toggleSavedSearchAlert(alertBtn.dataset.savedAlert);
    return;
  }
  const delBtn = e.target.closest("[data-saved-delete]");
  if (delBtn) {
    removeSavedSearch(delBtn.dataset.q, delBtn.dataset.scope);
    renderSavedSearchesModal();
  }
});

