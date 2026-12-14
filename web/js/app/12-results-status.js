const PORTAL_CHIP_STATE = {
  pending: { cls: "is-pending", icon: "○", text: "Waiting" },
  loading: { cls: "is-loading", icon: "◐", text: "Loading" },
  first_page: { cls: "is-loading", icon: "◐", text: "Loading" },
  fetching_all: { cls: "is-loading", icon: "◐", text: "Loading" },
  complete: { cls: "is-done", icon: "✓", text: "Done" },
  error: { cls: "is-error", icon: "⚠", text: "Failed" },
  stopped: { cls: "is-stopped", icon: "⏹", text: "Stopped" },
};

function renderPortalChips() {
  const el = $("portalChips");
  if (!el) return;

  const portals =
    state.scope === "all"
      ? PORTALS
      : (() => {
        const ids = new Set(state.scope.split(",").map(s => s.trim()).filter(Boolean));
        return PORTALS.filter((p) => ids.has(p.id));
      })();

  const noActivity =
    state.searchPhase === "complete" && !state.q;
  if (noActivity || !portals.length) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }

  const progress = state.meta?.source_progress || {};
  const counts = state.meta?.source_counts || {};
  const errors = state.meta?.errors || {};

  let html = "";
  for (const p of portals) {
    let st = progress[p.id] || (state.searchPhase === "loading" ? "loading" : "complete");
    if (errors[p.id]) st = "error";
    let n = counts[p.id];
    if (n == null && state.rows && state.rows.length > 0) {
      n = state.rows.filter(r => r.source === p.id).length;
    }
    const captcha = errors[p.id] && /captcha/i.test(errors[p.id]);
    const rateLimited = errors[p.id] && /429|rate-limit|rate_limit|rate limit/i.test(errors[p.id]);
    const isMetaUnavailable = errors[p.id] && /500|INKApi|meta|unavailable|indexer/i.test(errors[p.id]);
    const countText = n != null ? ` · ${n}` : "";
    const title = errors[p.id] ? esc(errors[p.id]) : meta.text;

    const noteHtml = captcha
      ? `<span class="portal-chip__note">captcha</span>`
      : rateLimited
        ? `<span class="portal-chip__note" style="background:#fff7ed; color:#c2410c; border-color:#ffedd5;">rate limited</span>`
        : isMetaUnavailable
          ? `<span class="portal-chip__note" style="background:#fee2e2; color:#991b1b; border-color:#fca5a5;">unavailable</span>`
          : "";

    // Add close button to cancel individual search
    const canCancel = state.searchPhase === "loading" && (st === "pending" || st === "loading" || st === "first_page" || st === "fetching_all");
    const cancelBtn = canCancel
      ? `<button type="button" class="portal-chip__cancel-btn" onclick="event.stopPropagation(); cancelPortalSearch('${p.id}')" title="Stop searching this portal" style="background:none; border:none; color:inherit; padding:0 6px 0 0; cursor:pointer; font-weight:bold; font-size:10px; display:inline-flex; align-items:center;">×</button>`
      : "";

    // Add resume button for individual stopped search
    const canResume = st === "stopped";
    const resumeBtn = canResume
      ? `<button type="button" class="portal-chip__resume-btn" onclick="event.stopPropagation(); resumePortalSearch('${p.id}')" title="Resume searching this portal" style="background:none; border:none; color:inherit; padding:0 6px 0 0; cursor:pointer; font-weight:bold; font-size:10px; display:inline-flex; align-items:center;">↻</button>`
      : "";

    html += `<span class="portal-chip ${meta.cls}" title="${title}">`
      + cancelBtn
      + resumeBtn
      + `<span class="portal-chip__icon">${meta.icon}</span>`
      + `<span class="portal-chip__label">${esc(p.label)}${countText}</span>`
      + noteHtml
      + `</span>`;
  }
  el.innerHTML = html;
  el.classList.remove("hidden");
}

function renderSkeletonRows() {
  const isCard = state.view === "card";
  const tableEl = document.querySelector(".table");
  const cardsWrap = $("resultsCards");
  const body = $("resultsBody");
  if (tableEl) tableEl.classList.toggle("hidden", isCard);
  if (cardsWrap) cardsWrap.classList.toggle("hidden", !isCard);

  // The tip about a long phrase belongs here, while nothing has arrived; after 15 s the grey rows say the search is still
  // running, in words (re-test 4 Dec, B1: two minutes of grey rows and no tip).
  const searched = (state.searchedQ || state.q || "").trim();
  if (!state._skel || state._skel.q !== searched) state._skel = { q: searched, since: Date.now() };
  const waited = Date.now() - state._skel.since;
  clearTimeout(state._skel.timer);
  if (waited < STILL_SEARCHING_AFTER_MS) {
    state._skel.timer = setTimeout(() => {
      if (state.searchPhase === "loading" && !state.rows.length) renderRows();
    }, STILL_SEARCHING_AFTER_MS - waited + 50);
  }
  const card = !!(isCard && cardsWrap);
  const m = { card, note: loadingNoteModel(searched, waited >= STILL_SEARCHING_AFTER_MS), skeletons: waited < STILL_SEARCHING_AFTER_MS };
  const el = card ? cardsWrap : body;
  if (el && !(window.TFDraw && window.TFDraw("searchWait", el, m))) el.innerHTML = searchWaitHtml(m);
}

const STILL_SEARCHING_AFTER_MS = 15000;

/* What stands above (or, after a while, instead of) the loading rows: { still: after 15 s, advice: [lines] } */
function loadingNoteModel(query, long) {
  const advice = typeof SearchCache !== "undefined" && SearchCache.queryAdvice ? SearchCache.queryAdvice(query) : [];
  return { still: !!long, advice: advice.map(String) };
}

function loadingNoteViewHtml(n) {
  return (n.still ? `<p role="status"><strong>Still searching…</strong> No matching tender has arrived yet. The list fills as each portal answers.</p>` : "")
    + n.advice.map((a) => `<p class="results-advice" role="note">${esc(a)}</p>`).join("");
}

function loadingNoteHtml(query, long) {
  return loadingNoteViewHtml(loadingNoteModel(query, long));
}

// The loading rows (or cards) while a search has found nothing yet: { card, note, skeletons }
function searchWaitHtml(m) {
  const note = loadingNoteViewHtml(m.note);
  const skelCard = `
    <div class="skel-card">
      <div class="skel-line skel-line--badge"></div>
      <div class="skel-line skel-line--title"></div>
      <div class="skel-line skel-line--meta"></div>
    </div>`;
  if (m.card) {
    return (note ? `<div class="search-wait">${note}</div>` : "")
      + (m.skeletons ? Array.from({ length: 6 }).map(() => skelCard).join("") : "");
  }
  const cell = `<td><div class="skel-line"></div></td>`;
  const rowHtml = `<tr class="skel-row">${cell.repeat(13)}</tr>`;
  return (note ? `<tr class="search-wait-row"><td colspan="13"><div class="search-wait">${note}</div></td></tr>` : "")
    + (m.skeletons ? rowHtml.repeat(8) : "");
}

document.addEventListener("click", (ev) => {
  const termBtn = ev.target.closest && ev.target.closest(".term-chip[data-term]");
  if (termBtn) {
    const term = termBtn.dataset.term;
    state.termFilter = state.termFilter === term ? null : term;
    state.currentPage = 1;
    renderRows();
    updateResultsTotal();
    return;
  }
  const showNew = ev.target.closest && ev.target.closest("[data-show-new]");
  if (showNew) {
    ev.preventDefault();
    state._releaseNew = true;
    state.rows = state.rows.concat(state._pendingNew || []);
    state._pendingNew = [];
    state.currentPage = 1;
    renderRows();
    updateResultsTotal();
    return;
  }
  const loose = ev.target.closest && ev.target.closest("[data-toggle-loose]");
  if (loose) {
    ev.preventDefault();
    state.showLooseMatches = !state.showLooseMatches;
    state.currentPage = 1;
    renderRows();
    updateResultsTotal();
    return;
  }
  const link = ev.target.closest && ev.target.closest("[data-show-all-status]");
  if (!link) return;
  ev.preventDefault();
  const pill = document.querySelector('.rm-pill[data-status="all"]');
  if (pill) pill.click();
});

// The link after the count for portal hits that only loosely match the words searched. The count in the header already includes
// them while they are shown, so the wording says so: "12 weaker matches are in the count above" (re-test 3 T5).
// As data: null, or { what, press }
function looseHintModel(loose, showing) {
  if (!(loose > 0)) return null;
  const noun = loose === 1 ? "weaker match" : "weaker matches";
  const what = `${Number(loose).toLocaleString()} ${noun} ${showing ? "included in this count" : "not counted"}`;
  const press = `${showing ? "Hide" : "Show"} ${loose === 1 ? "it" : "them"}`;
  return { what, press };
}
function looseHintViewHtml(h) {
  return ` · <span class="results-total__hint results-total__note" title="Notices a portal returned for your search that do not contain all of your words">${esc(h.what)}`
    + `<button type="button" class="results-total__btn" data-toggle-loose="1">${esc(h.press)}</button></span>`;
}
function looseHintHtml(loose, showing) {
  const h = looseHintModel(loose, showing);
  return h ? looseHintViewHtml(h) : "";
}

// Beside the count: what the Opportunities / Awarded tab leaves out, in words, with a button that shows it. A link
// reading "8,171 closed hidden — see Awarded / All" was not understood.
// As data: { n, what, why }
function hiddenStatusModel(hidden, tabFilter, openCount) {
  const closed = tabFilter === "opportunities";
  const plural = (n) => (n === 1 ? "" : "s");
  // the Awarded tab also leaves out closed tenders with no award notice: they were all called "still open" (280 for 105 open,
  // 10 Dec live test D.1)
  const open = Number.isFinite(openCount) ? Math.min(openCount, hidden) : hidden;
  const noAward = closed ? 0 : hidden - open;
  const what = closed
    ? `closed or awarded tender${plural(hidden)}`
    : noAward > 0
      ? `tender${plural(hidden)} (${open.toLocaleString()} still open, ${noAward.toLocaleString()} closed with no award notice)`
      : `still open tender${plural(hidden)}`;
  const why = closed
    ? "You are looking at Opportunities, which lists only tenders you can still bid for"
    : "You are looking at Awarded, which leaves out tenders that are still open";
  return { n: Number(hidden).toLocaleString(), what, why };
}
function hiddenStatusViewHtml(h) {
  return `<span class="results-total__hint results-total__note" title="${esc(h.why)}">${esc(h.n)} ${esc(h.what)} not shown`
    + `<button type="button" class="results-total__btn" data-show-all-status="1">Show all</button></span>`;
}
function hiddenStatusHtml(hidden, tabFilter, openCount) {
  return hiddenStatusViewHtml(hiddenStatusModel(hidden, tabFilter, openCount));
}

// `rowsNow` is the list renderRows() is drawing: the "N tenders" count, the pagination and the visible rows must
// come from the same list (D11). It is optional so older callers that only refresh the header still work.
function updateResultsTotal(rowsNow) {
  const el = $("resultsTotal");
  if (!el) return;
  const filteredRows = Array.isArray(rowsNow)
    ? rowsNow
    : (typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []));
  const filteredCount = filteredRows.length;

  if (typeof renderPortalsInCountries === "function") {
    renderPortalsInCountries();
  }

  try {
    if (typeof renderPortalSummary === "function") {
      renderPortalSummary();
    }
  } catch (e) {
    /* non-critical banner refresh */
  }

  const m = resultsTotalModel(filteredRows);
  _resultsTotal = m;
  if (!m) {
    if (!(window.TFDraw && window.TFDraw("resultsTotal", el, { none: true }))) el.innerHTML = "";
    return;
  }
  // how the portal, saved and filtered numbers add up: kept as the hover text of the count, not a line on the page
  el.title = m.recon;

  const termsAt = el.querySelector?.(".results-terms")?.scrollLeft || 0;
  if (!(window.TFDraw && window.TFDraw("resultsTotal", el, m))) el.innerHTML = resultsTotalHtml(m);
  const termsLine = termsAt ? el.querySelector(".results-terms") : null;
  if (termsLine) termsLine.scrollLeft = termsAt;

  try {
    updateActiveSearchKeywordBadge();
  } catch (e) {}
}

let _resultsTotal = null;

// The line above the results as data (Phase 3 step 8c); null when there is nothing to count. Worked out exactly as
// updateResultsTotal() used to, including the passes over the list with a filter lifted (each put back afterwards).
// { main, sub, recon, index, pendingNew: {n, one}|null, partial: {n, one}|null, unchecked: {n, one}|null,
//   hidden: hiddenStatusModel()|null, loose: looseHintModel()|null, terms: [{term, count, hidden, tip, active}]|null,
//   profileNote: {name}|null, advice: [line], leftOut: text|null }
function resultsTotalModel(filteredRows) {
  const filteredCount = filteredRows.length;
  if (!filteredCount && (!state.rows || !state.rows.length)) return null;
  // Calculate portals and countries count
  const activePortals = PORTALS.filter(p => state.managedCountries.includes(p.country));
  const checkedPortals = activePortals.filter(p => !_selectedPortals || _selectedPortals.has(p.id));
  const checkedPortalsCount = checkedPortals.length;
  const checkedCountriesCount = new Set(checkedPortals.map(p => p.country)).size;

  // Once a search is over this counts the portals that ANSWERED ("2 of 3 portals answered"), not the
  // portals that were selected; with no search information it falls back to the selection.
  const portalList = (state.q || "").trim() && state.jobId ? currentPortalList() : [];
  const sub = typeof SearchStatus !== "undefined"
    ? SearchStatus.headerSub(portalList, checkedPortalsCount, checkedCountriesCount, state.searchPhase === "loading")
    : `Across ${checkedPortalsCount} portal${checkedPortalsCount !== 1 ? 's' : ''} in ${checkedCountriesCount} countr${checkedCountriesCount !== 1 ? 'ies' : 'y'}`;

  const headline = typeof SearchStatus !== "undefined" && SearchStatus.resultsHeadline
    ? SearchStatus.resultsHeadline(filteredCount, state.searchPhase === "loading")
    : { main: `${filteredCount.toLocaleString()} tender${filteredCount !== 1 ? 's' : ''}` };

  const recon = typeof SearchStatus !== "undefined" && SearchStatus.reconciliationText && (state.q || "").trim()
    ? SearchStatus.reconciliationText(state.meta?.reconciliation, filteredCount) : "";

  // Rows the Opportunities / Awarded tab is hiding: say so, with a way to see them (the count used to read
  // "35 tenders" while hundreds of closed notices sat behind the tab with no hint).
  let hiddenHint = null;
  const tabFilter = state.statusFilter;
  if ((tabFilter === "opportunities" || tabFilter === "awards") && (state.q || "").trim()) {
    const looseWas = state.showLooseMatches;
    try {
      // Counted over the same set whether or not the weaker matches are shown, so the figure does not change when they are toggled
      // (re-test 4 TN3: 114, 80, then 183 closed hidden during one search).
      state.showLooseMatches = true;
      state.statusFilter = tabFilter;
      const tabCount = filteredAndSortedRows().length;
      state.statusFilter = "all";
      const withAll = filteredAndSortedRows().length;
      const hidden = withAll - tabCount;
      let openCount;
      if (tabFilter === "awards" && hidden > 0) {
        state.statusFilter = "opportunities";
        openCount = filteredAndSortedRows().length;
      }
      if (hidden > 0) {
        hiddenHint = hiddenStatusModel(hidden, tabFilter, openCount);
      }
    } finally {
      state.statusFilter = tabFilter;
      state.showLooseMatches = looseWas;
      filteredAndSortedRows(); // restore the per-row match labels for the real filter
    }
  }

  // Portal hits whose text lacks the words searched ("Vertical Application Solutions" for "business intelligence") are
  // left out of the list; say how many, and let the reader see them (Re-test 3 T1/T5 counted them as missing tenders).
  let looseHint = null;
  if ((state.q || "").trim()) {
    const wasShowing = !!state.showLooseMatches;
    try {
      state.showLooseMatches = true;
      const loose = filteredAndSortedRows().filter((r) => r._loose).length;
      looseHint = looseHintModel(loose, wasShowing);
    } finally {
      state.showLooseMatches = wasShowing;
      filteredAndSortedRows(); // restore the per-row match labels for the real filter
    }
  }

  // A portal whose stored list is in the results while it is still being searched live says how old that list is (never passed off as live).
  let indexHint = "";
  const idx = state.meta && state.meta.index_freshness;
  const stillLoading = (state.meta && state.meta.loading_sources) || [];
  if (idx && state.searchPhase === "loading") {
    const parts = Object.keys(idx).filter((id) => stillLoading.includes(id) && idx[id].stored_rows).map((id) => {
      const at = idx[id].finished_at ? new Date(idx[id].finished_at).getTime() : NaN;
      const mins = Number.isFinite(at) ? Math.max(0, Math.round((Date.now() - at) / 60000)) : null;
      const age = mins == null ? "earlier" : mins < 60 ? `${mins} min ago` : mins < 2880 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
      return `${SOURCES_LABEL[id] || id}: stored list from ${age}, live search still running`;
    });
    if (parts.length) indexHint = parts.join("; ");
  }
  const count = (n) => (n ? { n: n.toLocaleString(), one: n === 1 } : null);
  const pendingNew = count(Array.isArray(state._pendingNew) ? state._pendingNew.length : 0);
  const unchecked = count(filteredRows.filter((r) => r && r._unchecked).length);
  const partial = count(filteredRows.filter((r) => r && r._partial && !r._unchecked).length);


  // Comma search: one chip per term with how many of the shown tenders it accounts for
  // the search the rows are for: typing in the box (or clearing it) changes state.q before anything is searched
  const shownQ = (state.searchedQ || state.q || "").trim();
  const searchTerms = typeof SearchCache !== "undefined" && shownQ
    ? SearchCache.splitTerms(parseKeywordQuery(shownQ, state.keywordScope || "all").query) : [];
  let terms = null;
  if (searchTerms.length > 1) {
    const picked = state.termFilter;
    state.termFilter = null;
    let base = [];
    try { base = filteredAndSortedRows(); } finally { state.termFilter = picked; }
    const counts = SearchCache.termCounts(base, searchTerms, rowHasTerm);
    // and how many more each word found that the filters hide (client re-test E3: "retrofit 0" while one was hidden)
    const found = new Map(SearchCache.termCounts(state.rows || [], searchTerms, rowHasTerm).map((c) => [c.term, c.count]));
    terms = counts.map((c) => {
      const hidden = Math.max(0, (found.get(c.term) || 0) - c.count);
      const tip = hidden ? `${c.term}: ${c.count.toLocaleString()} shown, ${hidden.toLocaleString()} hidden by your filters` : c.term;
      return { term: String(c.term), count: c.count.toLocaleString(), hidden: hidden ? hidden.toLocaleString() : "", tip: String(tip), active: picked === c.term };
    });
  }
  // Only the first five phrases are searched, and a phrase with no commas needs every one of its words: say so
  const advice = typeof SearchCache !== "undefined" && SearchCache.queryAdvice ? SearchCache.queryAdvice(state.q || "").map(String) : [];
  const leftOut = state._leftOut && state._leftOut.q === state.q ? state._leftOut.terms.join(", ") : null;
  return {
    main: String(headline.main), sub: String(sub), recon: recon || "", index: indexHint, pendingNew, partial, unchecked,
    hidden: hiddenHint, loose: looseHint, terms, profileNote: profileSearchNoteModel(), advice, leftOut,
  };
}

function resultsTotalHtml(m) {
  const n = m.pendingNew, p = m.partial, u = m.unchecked;
  let html = `<div class="results-total__main">${esc(m.main)}</div>`;
  html += `<div class="results-total__sub">${esc(m.sub)}`
    + (m.index ? ` · <span class="results-total__hint">${esc(m.index)}</span>` : "")
    + (n ? ` · <span class="results-total__hint results-total__note" title="Found by the portals since your saved results were stored. They are held back so the list does not move while you read it.">${esc(n.n)} new result${n.one ? "" : "s"} found`
      + `<button type="button" class="results-total__btn" data-show-new="1">Show</button></span>` : "")
    + (p ? ` · <span class="results-total__hint" title="These notices contain some, not all, of your words. They are listed after the full matches.">${esc(p.n)} partial match${p.one ? "" : "es"}, listed last</span>` : "")
    + (u ? ` · <span class="results-total__hint" title="The portal returned these for your search but shows only a title, so we cannot confirm your words are in them. They are listed last; open one to check.">${esc(u.n)} unconfirmed (title only), listed last</span>` : "")
    + (m.hidden ? ` · ${hiddenStatusViewHtml(m.hidden)}` : "")
    + (m.loose ? looseHintViewHtml(m.loose) : "")
    + `</div>`;
  const profileNote = m.profileNote ? profileSearchNoteViewHtml(m.profileNote) : "";
  if (m.terms) {
    const chip = (c) => `<button type="button" class="term-chip${c.active ? " is-active" : ""}" data-term="${esc(c.term)}" aria-pressed="${c.active}" title="${esc(c.tip)}"><span>${esc(c.term)}</span> <b>${esc(c.count)}</b>`
      + (c.hidden ? `<small class="term-chip__hidden">+${esc(c.hidden)} hidden</small>` : "") + `</button>`;
    html += `<div class="results-terms" role="group" aria-label="Filter by search term">`
      + m.terms.map(chip).join("")
      + profileNote
      + `</div>`;
  } else {
    html += profileNote;
  }
  html += m.advice.map((a) => `<div class="results-advice" role="note">${esc(a)}</div>`).join("");
  if (m.leftOut != null) {
    html += `<div class="results-advice" role="note">Up to 5 terms are searched at once. Left out: ${esc(m.leftOut)}. Search those separately.</div>`;
  }
  return html;
}

function sameSearchText(a, b) {
  const norm = (v) => String(v || "").toLowerCase().split(/[,;]+/).map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean).join(",");
  return norm(a) === norm(b);
}

// "Find tenders for <company>" searches the company profile's own words; the note beside the box says so while
// the box still shows those words. Kept for the tab, so a reload of the same search keeps it.
const SS_PROFILE_SEARCH = "tf_profile_search";
function setProfileSearch(q, name) {
  state.profileSearch = q && name ? { q, name } : null;
  try {
    if (state.profileSearch) sessionStorage.setItem(SS_PROFILE_SEARCH, JSON.stringify(state.profileSearch));
    else sessionStorage.removeItem(SS_PROFILE_SEARCH);
  } catch (_) { /* storage blocked */ }
  updateProfileSearchNote();
}
function profileSearchFor(q) {
  if (state.profileSearch === undefined) {
    try { state.profileSearch = JSON.parse(sessionStorage.getItem(SS_PROFILE_SEARCH) || "null"); } catch (_) { state.profileSearch = null; }
  }
  const ps = state.profileSearch;
  return ps && ps.name && q && sameSearchText(q, ps.q) ? ps : null;
}
// The note sits beside the keyword chips (or the summary, for a one-word search): it is about the results on screen.
function profileSearchNoteModel() {
  const ps = profileSearchFor((state.searchedQ || "").trim());
  return ps ? { name: String(ps.name) } : null;
}
function profileSearchNoteViewHtml(p) {
  return `<span class="results-profile-note" title="These keywords were taken from the ${esc(p.name)} company profile">Suggested keywords based on ${esc(p.name)} company profile</span>`;
}
function profileSearchNoteHtml() {
  const p = profileSearchNoteModel();
  return p ? profileSearchNoteViewHtml(p) : "";
}
function updateProfileSearchNote() {
  const box = $("resultsTotal");
  if (!box) return;
  // React's line is drawn again with the note where a fresh draw puts it
  if (box.dataset.react === "resultsTotal" && _resultsTotal) {
    const note = profileSearchNoteModel();
    if (!!note === !!_resultsTotal.profileNote) return;
    _resultsTotal = { ..._resultsTotal, profileNote: note };
    window.TFDraw("resultsTotal", box, _resultsTotal);
    return;
  }
  const html = profileSearchNoteHtml();
  const el = box.querySelector(".results-profile-note");
  if (!html) { el?.remove(); return; }
  if (el) return;
  (box.querySelector(".results-terms") || box).insertAdjacentHTML("beforeend", html);
}

function updateActiveSearchKeywordBadge() {
  const badge = $("activeSearchKeywordBadge");
  if (!badge) return;

  // The keywords the results on screen are for. The box can be edited or emptied after a search; the badge then still
  // says what was searched. While the box shows the same words the badge only repeats it (hidden on wide screens).
  const q = (state.searchedQ || state.q || $("q")?.value || $("rmSearchKeywordInput")?.value || "").trim();
  const boxQ = ($("rmSearchKeywordInput")?.value || "").trim();
  const dup = !!q && (typeof sameSearchText === "function" ? sameSearchText(boxQ, q) : boxQ === q);
  if (dup) badge.classList.add("is-dup"); else badge.classList.remove("is-dup");
  if (typeof updateProfileSearchNote === "function") updateProfileSearchNote();
  if (!q) {
    badge.classList.add("hidden");
    badge.style.display = "none";
    badge.classList.remove("is-searching");
    return;
  }

  badge.classList.remove("hidden");
  badge.style.display = "inline-flex";
  const isSearching = state.searchPhase === "loading";
  const labelEl = $("activeKeywordLabel");
  const textEl = $("activeKeywordText");
  const spinnerEl = badge.querySelector(".active-keyword-spinner");
  const searchIcon = badge.querySelector(".active-keyword-search-icon");

  const searchingText = typeof t === "function" ? t("searching_keyword") : "Searching:";
  const keywordText = typeof t === "function" ? t("keyword_label") : "Keyword:";

  if (textEl) {
    textEl.textContent = `"${q}"`;
    textEl.title = q;
  }

  if (isSearching) {
    badge.classList.add("is-searching");
    badge.setAttribute("title", `Searching for "${q}"...`);
    if (labelEl) labelEl.textContent = searchingText || "Searching:";
    if (spinnerEl) spinnerEl.classList.remove("hidden");
    if (searchIcon) searchIcon.classList.add("hidden");
  } else {
    badge.classList.remove("is-searching");
    badge.setAttribute("title", `Active keyword: "${q}" (click to edit)`);
    if (labelEl) labelEl.textContent = keywordText || "Keyword:";
    if (spinnerEl) spinnerEl.classList.add("hidden");
    if (searchIcon) searchIcon.classList.remove("hidden");
  }
}

async function clearActiveKeywordSearch() {
  state.q = "";
  state.searchedQ = "";
  if ($("q")) $("q").value = "";
  if ($("rmSearchKeywordInput")) $("rmSearchKeywordInput").value = "";
  if ($("rmSearchInput")) $("rmSearchInput").value = "";
  updateActiveSearchKeywordBadge();
  if (typeof renderSearchChips === "function") renderSearchChips();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
  await loadPage(true);
}


function setDetailsPanelVisible(visible) {
  const panel = $("detailsPanel");
  const grid = $("resultsGrid");
  panel.classList.toggle("hidden", !visible);
  panel.setAttribute("aria-hidden", visible ? "false" : "true");
  grid.classList.toggle("grid--with-details", visible);
}

function closeDetailsPanel() {
  state.activeKey = null;
  setDetailsPanelVisible(false);
  clearDetailsPanel();
  const btnA = $("btnAnalyse");
  if (btnA) btnA.disabled = true;
  const btnS = $("btnSummary");
  if (btnS) btnS.disabled = true;
  const btnR = $("btnReadyBid");
  if (btnR) btnR.disabled = true;
  const btnD = $("btnDeepAnalysis");
  if (btnD) btnD.disabled = true;
  const btnTab = $("btnOpenNewTab");
  if (btnTab) btnTab.classList.add("hidden");
  renderRows();
}

