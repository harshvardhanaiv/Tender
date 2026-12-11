// ── Pipeline Dashboard ───────────────────────────────────────────────────────

function dashDaysLeft(deadline, now = Date.now()) {
  if (!deadline) return null;
  // Portals publish day first ("01/11/2026 12:00" is 1 November): new Date() reads that as 11 January, so only an ISO
  // string goes to it (it keeps the time of day); everything else is read day first by parseDate, with the time added back.
  const s = String(deadline).trim();
  let d = /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(s) : null;
  if (!d && typeof parseDate === "function") {
    d = parseDate(s);
    const t = d && s.match(/\s(\d{1,2}):(\d{2})/);
    if (t) d.setHours(+t[1], +t[2], 0, 0);
  }
  if (!d || isNaN(d)) return null;   // text that is not a date (a blank, "N/A", "Deadline Time:") has no days left
  return Math.ceil((d - now) / 86400000);
}

// "All companies" plus each company a tracked tender is for (R3.6). Hidden while every tender is for the same company.
function populatePipelineCompanyFilter() {
  const select = $("pipelineCompanyFilter");
  if (!select) return;
  const currentVal = select.value || "";
  const allItems = Object.values(state.pipeline);
  const counts = {};
  allItems.forEach((i) => { const c = String(i.company || "").trim(); counts[c] = (counts[c] || 0) + 1; });
  const named = Object.keys(counts).filter(Boolean).sort((a, b) => a.localeCompare(b));
  let optionsHtml = `<option value="">All companies (${allItems.length})</option>`;
  named.forEach((c) => { optionsHtml += `<option value="${esc(c)}">${esc(c)} (${counts[c]})</option>`; });
  if (counts[""] && named.length) optionsHtml += `<option value="__none__">No company set (${counts[""]})</option>`;
  if (select.dataset.lastOptions !== optionsHtml) {
    select.dataset.lastOptions = optionsHtml;
    select.innerHTML = optionsHtml;
    select.value = currentVal;
    if (select.value !== currentVal) select.value = "";
  }
  const show = named.length > 1 || (named.length === 1 && counts[""] > 0);
  select.hidden = !show;
  if (!show) select.value = "";
  select.classList.toggle("is-set", Boolean(select.value));
}

function populatePipelinePortalFilter() {
  const select = $("pipelinePortalFilter");
  if (!select) return;
  const currentVal = select.value || "";

  const allItems = Object.values(state.pipeline);
  const sourceCounts = {};
  allItems.forEach(i => {
    const src = i.source || "unknown";
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
  });

  const sources = Object.keys(sourceCounts).sort();

  let optionsHtml = `<option value="">All portals (${allItems.length})</option>`;
  sources.forEach(src => {
    const label = SOURCES_LABEL[src] || src;
    const count = sourceCounts[src];
    optionsHtml += `<option value="${esc(src)}">${esc(label)} (${count})</option>`;
  });

  if (select.dataset.lastOptions !== optionsHtml) {
    select.dataset.lastOptions = optionsHtml;
    select.innerHTML = optionsHtml;
    select.value = currentVal;
  }
}

// The score a tracked tender shows must be the Keyword Score the search results show for the same tender (the cached
// quick score), so a 69 reads 69 "possible" in both places. The AI deep score is a different measure with its own column
// in search; the Pipeline shows it as a separate ★ chip (pipelineItemDeep) and never lets it replace the Keyword Score.
// The pipeline used to show only the figure frozen when the tender was tracked (87 in the pipeline against 15 in search
// once the profile or the full description changed), and counted "High fit" from it. A deep score stands in only for a
// tender that has no keyword score cached.
function pipelineItemFit(item) {
  const bandFor = (s) => (typeof fitBandFor === "function" ? fitBandFor(s) : s >= 80 ? "strong" : s >= 50 ? "possible" : "weak");
  const cached = state.fitCache && item ? state.fitCache[item.tender_key] : null;
  const live = cached && (cached.quick || cached.deep);
  if (live && live.score != null) return { score: live.score, band: live.band || bandFor(live.score) };
  if (item && item.fit_score != null) return { score: item.fit_score, band: item.fit_band || bandFor(item.fit_score) };
  return null;
}

function pipelineItemDeep(item) {
  const cached = state.fitCache && item ? state.fitCache[item.tender_key] : null;
  const d = cached && cached.deep;
  return d && d.score != null ? { score: d.score, band: d.band || fitBandFor(d.score) } : null;
}

let _pipelineShowAllHighFit = false;

let _pipelineKind = "all";            // all | tender | buyer | supplier | grant
const _pipelineAccOpen = { all: false };   // closed on every visit; stays as the user leaves it until the page is reloaded

// Buyers and suppliers on the global watchlist (web/watchlist.js) that the board's search and kind filter let through.
function pipelineEntities(searchQuery, portalFilter) {
  if (portalFilter || !window.TFWatch || !["all", "buyer", "supplier"].includes(_pipelineKind)) return [];
  return window.TFWatch.items().filter((w) => (_pipelineKind === "all" || w.kind === _pipelineKind)
    && (!searchQuery || `${w.name} ${w.added_from_label}`.toLowerCase().includes(searchQuery)));
}

// A watched buyer or supplier as a card in the Watching column, tagged with the section it was added from.
function pipelineEntityCardHtml(w) {
  const isBuyer = w.kind === "buyer";
  return `<div class="dash-card dash-card--entity" data-kind="${esc(w.kind)}" data-key="${esc(w.entity_key)}">
    <div class="dash-card__top" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
      <span class="dash-card__kind dash-card__kind--${esc(w.kind)}">${isBuyer ? "🏛️ Buyer" : "🏢 Supplier"}</span>
      <span class="dash-card__from" title="Where you added it">+ ${esc(w.added_from_label)}</span>
      <button class="dash-card__remove dash-card__remove--top" data-unwatch="1" data-kind="${esc(w.kind)}" data-key="${esc(w.entity_key)}" aria-label="Remove ${esc(w.name)} from the watchlist" title="Remove from watchlist">×</button>
    </div>
    <div class="dash-card__title">${esc(displayName(w.name))}</div>
    <div class="dash-card__actions"><button type="button" class="btn btn--xs" data-open-watched="1" data-kind="${esc(w.kind)}" data-key="${esc(w.entity_key)}" data-name="${esc(w.name)}" title="Open ${isBuyer ? "Buyer" : "Supplier"} Intelligence">View</button></div>
  </div>`;
}

// One accordion (one row) for every list above the board. The summary shows each part's count; the body lays the parts side by side.
function pipelineAccordionHtml(parts) {
  const shown = parts.filter((p) => p.count > 0);
  if (!shown.length) return "";
  const open = _pipelineAccOpen.all === true;
  const summary = shown.map((p) => `<span class="dash-acc__part">${p.title} <span class="dash-acc__count">${p.count}</span></span>`).join("");
  return `<div class="dash-section dash-acc-wrap"><details class="dash-acc" data-acc="all"${open ? " open" : ""}>
    <summary class="dash-acc__head">${summary}</summary>
    <div class="dash-acc__body dash-acc__cols">${shown.map((p) => `<div class="dash-acc__col"><div class="dash-acc__coltitle">${p.title}</div>${p.html}</div>`).join("")}</div>
  </details></div>`;
}

// The number on each kind pill: everything tracked or watched of that kind, whatever the search or portal filter says.
function updatePipelineKindCounts() {
  const watched = window.TFWatch ? window.TFWatch.items() : [];
  const n = {
    tender: Object.keys(state.pipeline || {}).length,
    buyer: watched.filter((w) => w.kind === "buyer").length,
    supplier: watched.filter((w) => w.kind === "supplier").length,
  };
  n.all = n.tender + n.buyer + n.supplier;
  if (window.TFGrantsBoard) { window.TFGrantsBoard.ensure(); n.grant = window.TFGrantsBoard.count(); }  // saved grants are counted apart from tenders
  $("pipelineKindPills")?.querySelectorAll("button[data-kind]").forEach((b) => {
    if (!b.dataset.label) b.dataset.label = b.textContent.trim();
    b.innerHTML = `${esc(b.dataset.label)} <span class="pill__count">${n[b.dataset.kind] ?? 0}</span>`;
  });
}

function renderPipelineBoard() {
  const body = $("dashboardBody");
  if (!body) return;
  // Built when the Pipeline is opened, not behind another page (/buyers used to render it off-screen, re-test 3 BN4).
  if ($("dashboardModal")?.classList.contains("hidden")) { updatePipelineKindCounts(); return; }
  if (_pipelineKind === "grant" && window.TFGrantsBoard) {  // saved grants: their own board (web/grants-board.js)
    updatePipelineKindCounts();
    window.TFGrantsBoard.render(body);
    return;
  }

  populatePipelinePortalFilter();
  populatePipelineCompanyFilter();
  updatePipelineKindCounts();

  const searchQuery = ($("pipelineSearchInput")?.value || "").toLowerCase().trim();
  const portalFilter = ($("pipelinePortalFilter")?.value || "").trim();

  let items = (_pipelineKind === "all" || _pipelineKind === "tender" ? Object.values(state.pipeline) : []).map((item) => {
    const fit = pipelineItemFit(item);
    const deep = pipelineItemDeep(item);
    return { ...item, ...(fit ? { fit_score: fit.score, fit_band: fit.band } : {}), ai_score: deep ? deep.score : null, ai_band: deep ? deep.band : null };
  });
  const entities = pipelineEntities(searchQuery, portalFilter);

  if (portalFilter) {
    items = items.filter(item => (item.source || "") === portalFilter);
  }
  const companyFilter = ($("pipelineCompanyFilter")?.value || "").trim();
  if (companyFilter) {
    items = items.filter(item => (companyFilter === "__none__" ? !String(item.company || "").trim() : String(item.company || "").trim() === companyFilter));
  }

  if (searchQuery) {
    items = items.filter(item => {
      const title = (item.title || "").toLowerCase();
      const key = (item.tender_key || "").toLowerCase();
      const auth = (item.contracting_authority || "").toLowerCase();
      const notes = (item.notes || "").toLowerCase();
      return title.includes(searchQuery) || key.includes(searchQuery) || auth.includes(searchQuery) || notes.includes(searchQuery);
    });
  }
  const now = Date.now();
  const hasProfiles = state.companyProfiles && state.companyProfiles.length > 0;
  // Fit scores need a company profile; the High fit tile and the empty pipeline offer to set one up
  const profilePromptHtml = hasProfiles ? "" : `<button type="button" class="dash-profile-link" id="dashBtnCreateProfile">Set up a company profile to get fit scores</button>`;

  if (!items.length && !entities.length) {
    const emptyMessage = searchQuery || _pipelineKind !== "all"
      ? `<div class="dashboard-empty">
          <div class="dashboard-empty__icon">🔍</div>
          <div class="dashboard-empty__title">${_pipelineKind === "buyer" ? "No watched buyers" : _pipelineKind === "supplier" ? "No watched suppliers" : "No matching tenders found"}</div>
          <div class="dashboard-empty__msg">Try refining your search keyword.</div>
         </div>`
      : `<div class="dashboard-empty">
          <div class="dashboard-empty__icon">📋</div>
          <div class="dashboard-empty__title">No tenders tracked yet</div>
          <div class="dashboard-empty__msg">Search for tenders and use <strong>+ Track</strong> to build your pipeline.</div>
          ${profilePromptHtml}
         </div>`;

    body.innerHTML = emptyMessage;
    wireDashboardActions(body);
    return;
  }

  const urgent = items
    .map(i => ({ ...i, daysLeft: dashDaysLeft(i.submission_deadline, now) }))
    .filter(i => i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // a tender whose deadline has gone is not an opportunity any more, however well it fitted
  const hasClosed = i => { const d = dashDaysLeft(i.submission_deadline, now); return d !== null && d < 0; };
  const highFit = items
    .filter(i => i.fit_score != null && i.fit_score >= 60 && !hasClosed(i))
    .sort((a, b) => (b.fit_score || 0) - (a.fit_score || 0));

  const entityOnlyView = _pipelineKind === "buyer" || _pipelineKind === "supplier";
  const weekAgo = now - 7 * 864e5;
  const entityStatsHtml = `
    <div class="dash-stats">
      <div class="dash-stat"><span class="dash-stat__num">${entities.length}</span><span class="dash-stat__label">Watched ${_pipelineKind === "buyer" ? "buyers" : "suppliers"}</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${entities.filter(w => Date.parse(w.created_at) >= weekAgo).length}</span><span class="dash-stat__label">Added in 7 days</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${new Set(entities.map(w => w.added_from_label)).size}</span><span class="dash-stat__label">Sources</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${entities.filter(w => w.note).length}</span><span class="dash-stat__label">With notes</span></div>
    </div>`;
  const recentEntities = entities.slice().sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)).slice(0, 5);
  const entityListHtml = recentEntities.length ? `<div class="dash-list">${recentEntities.map(w => `
      <button type="button" class="dash-list__item" data-open-watched="1" data-kind="${esc(w.kind)}" data-key="${esc(w.entity_key)}" data-name="${esc(w.name)}">
        <span class="dash-list__info"><span class="dash-list__title">${esc(displayName(w.name))}</span><span class="dash-list__meta">+ ${esc(w.added_from_label)}</span></span>
      </button>`).join("")}</div>` : "";
  const statsHtml = entityOnlyView ? entityStatsHtml : `
    <div class="dash-stats">
      <div class="dash-stat"><span class="dash-stat__num">${items.length}</span><span class="dash-stat__label">Tracked tenders</span></div>
      ${_pipelineKind === "all" ? `<div class="dash-stat" title="Buyers and suppliers you watch; they sit in the Watching column with your tenders"><span class="dash-stat__num">${entities.length}</span><span class="dash-stat__label">Watched buyers &amp; suppliers</span></div>` : ""}
      <div class="dash-stat dash-stat--urgent"><span class="dash-stat__num">${urgent.filter(i => i.daysLeft <= 7).length}</span><span class="dash-stat__label">Deadline ≤7 days</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${items.filter(i => i.stage === "bidding").length}</span><span class="dash-stat__label">Bidding</span></div>
      <div class="dash-stat dash-stat--fit"><span class="dash-stat__num">${highFit.length}</span><span class="dash-stat__label">High fit (≥60)</span>${profilePromptHtml}</div>
    </div>`;

  const urgentHtml = urgent.length ? `
      <div class="dash-list">
        ${urgent.slice(0, 5).map(item => `
          <button type="button" class="dash-list__item" data-key="${esc(item.tender_key)}">
            <span class="dash-list__days ${item.daysLeft <= 7 ? "dash-list__days--urgent" : ""}">${item.daysLeft}d</span>
            <span class="dash-list__info">
              <span class="dash-list__title">${esc(item.title || item.tender_key)}</span>
              <span class="dash-list__meta">${STAGE_LABEL[item.stage] || item.stage}${item.submission_deadline ? " · " + esc(item.submission_deadline) : ""}</span>
            </span>
          </button>`).join("")}
      </div>` : "";

  const highFitShown = _pipelineShowAllHighFit ? highFit : highFit.slice(0, 5);
  const highFitMore = highFit.length > 5
    ? ` <button type="button" class="dash-profile-link" id="dashToggleHighFit">${_pipelineShowAllHighFit ? "Show top 5" : `Show all ${highFit.length}`}</button>`
    : "";
  const highFitHtml = highFit.length ? `
      <div class="dash-acc__note">Showing ${highFitShown.length} of ${highFit.length}${highFitMore}</div>
      <div class="dash-list">
        ${highFitShown.map(item => `
          <button type="button" class="dash-list__item" data-key="${esc(item.tender_key)}">
            <span class="fit-badge fit-badge--${item.fit_band || "possible"}">${item.fit_score}</span>
            <span class="dash-list__info">
              <span class="dash-list__title">${esc(item.title || item.tender_key)}</span>
              <span class="dash-list__meta">${STAGE_LABEL[item.stage] || item.stage}</span>
            </span>
          </button>`).join("")}
      </div>` : "";
  const accordionHtml = pipelineAccordionHtml(entityOnlyView
    ? [{ id: "recent", title: "🕒 Recently watched", count: recentEntities.length, html: entityListHtml }]
    : [
      { id: "deadlines", title: "⏰ Upcoming deadlines", count: urgent.length, html: urgentHtml },
      { id: "highfit", title: "🎯 High-fit tracked tenders", count: highFit.length, html: highFitHtml },
    ]);

  const colsHtml = PIPELINE_STAGES.map(stage => {
    const stageItems = items.filter(i => i.stage === stage);
    const cardHtml = item => {
      const key = item.tender_key;
      const daysLeft = dashDaysLeft(item.submission_deadline, now);
      const daysHtml = daysLeft !== null
        ? `<span class="dash-card__days ${daysLeft <= 7 ? "dash-card__days--urgent" : ""}">${daysLeft >= 0 ? daysLeft + "d left" : "Closed " + esc((() => { const d = parseDate(item.submission_deadline); return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : (item.submission_deadline || ""); })())}</span>`
        : "";
      const aiChip = item.ai_score != null
        ? `<span class="fit-badge-deep-pill fit-badge-deep-pill--${item.ai_band}" title="AI deep score: ${item.ai_score}/100 (a separate measure from the Keyword Score)">★ ${item.ai_score}</span>`
        : "";
      const fitHtml = item.fit_score != null
        ? `<span class="fit-badge fit-badge--${item.fit_band || "weak"}" title="Keyword Score: ${item.fit_score}/100">${item.fit_score}</span>${aiChip}`
        : aiChip;
      const sourceLabel = SOURCES_LABEL[item.source] || item.source || "";
      const sourceBadge = sourceLabel
        ? `<span class="dash-card__source" title="Portal: ${esc(sourceLabel)}" style="font-size:9.5px;font-weight:600;color:var(--muted);background:var(--surface-2,#f1f5f9);padding:1px 5px;border-radius:4px;border:1px solid var(--border,#e2e8f0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;">${esc(sourceLabel)}</span>`
        : "";
      const stageSelectOptions = PIPELINE_STAGES.map(s => `<option value="${s}" ${s === stage ? "selected" : ""}>${STAGE_LABEL[s]}</option>`).join("");
      const addedFromBadge = item.added_from && window.TFWatch
        ? `<span class="dash-card__from" title="Where you added this lead">+ ${esc(window.TFWatch.sourceLabel(item.added_from))}</span>` : "";
      const companyBadge = item.company && !($("pipelineCompanyFilter")?.hidden)
        ? `<span class="dash-card__company" title="Tracked for ${esc(item.company)}">${esc(item.company)}</span>` : "";
      return `
        <div class="dash-card${(state.companyProfiles || []).length && !String(item.company || "").trim() ? " dash-card--nocompany" : ""}" data-key="${esc(key)}" data-stage="${esc(stage)}" draggable="true">
          <div class="dash-card__top" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">${sourceBadge}${companyBadge}${addedFromBadge}${fitHtml}${daysHtml}${deepProgressChip(key)}<button class="dash-card__remove dash-card__remove--top" data-key="${esc(key)}" title="Remove from pipeline" aria-label="Remove from pipeline">✕</button></div>
          <div class="dash-card__title">${esc(item.title || key)}</div>
          ${item.contracting_authority ? `<div class="dash-card__auth">${esc(item.contracting_authority)}</div>` : ""}
          ${item.notes ? `<div class="dash-card__notes">${esc(item.notes)}</div>` : ""}
          ${deepAlertStripHtml(key)}
          <div class="dash-card__actions">
            <select class="dash-card__stage-select" data-key="${esc(key)}" title="Change stage" aria-label="Change stage">
              ${stageSelectOptions}
            </select>
            ${pipelineCompanySelectHtml(key, item.company)}
            <button class="btn btn--xs dash-card__view" data-key="${esc(key)}" title="Open tender">View</button>
          </div>
        </div>`;
    };
    // closed tenders nobody bid for are folded away under the column; later stages keep them in place
    const lapsed = stage === "watching" ? stageItems.filter(hasClosed) : [];
    const liveItems = stageItems.filter(i => !lapsed.includes(i));
    const cardsHtml = liveItems.map(cardHtml).join("");
    const lapsedHtml = lapsed.length
      ? `<details class="dash-col__lapsed"><summary>Deadline passed (${lapsed.length})</summary>${lapsed.map(cardHtml).join("")}</details>` : "";

    const entityCards = stage === "watching" ? entities.map(pipelineEntityCardHtml).join("") : "";
    // the number counts tenders; watched buyers and suppliers are named beside it, not added into it
    const watchedHere = stage === "watching" && entities.length;
    const onlyEntities = _pipelineKind === "buyer" || _pipelineKind === "supplier";
    const count = onlyEntities ? entities.length : `${liveItems.length}${watchedHere ? ` + ${entities.length} watched` : ""}`;
    return `
      <div class="dash-col" data-stage="${esc(stage)}">
        <div class="dash-col__head ${STAGE_COLOR[stage]}">
          <span>${STAGE_LABEL[stage]}</span>
          <span class="dash-col__count">${count}</span>
        </div>
        <div class="dash-col__body">${(cardsHtml + entityCards) || `<div class="dash-col__empty">${lapsed.length ? "No open tenders" : "No tenders"}</div>`}${lapsedHtml}</div>
      </div>`;
  }).filter((html, idx) => _pipelineKind === "buyer" || _pipelineKind === "supplier" ? PIPELINE_STAGES[idx] === "watching" : true).join("");

  const entityOnly = _pipelineKind === "buyer" || _pipelineKind === "supplier";
  body.innerHTML = (entityOnly ? "" : deepAlertsBannerHtml() + pipelineNoCompanyBarHtml()) + statsHtml + accordionHtml +
    `<div class="dash-section"><div class="dash-section__title">Pipeline board${entities.length ? ` <span class="dash-acc__count" title="Watched buyers and suppliers are in the Watching column">${entities.length} watched</span>` : ""}</div></div>` +
    `<div class="dash-kanban${entityOnly ? " dash-kanban--single" : ""}">${colsHtml}</div>`;

  wireDashboardActions(body);
}

function wireDashboardActions(body) {
  body.querySelectorAll("details.dash-acc").forEach((d) => d.addEventListener("toggle", () => { _pipelineAccOpen[d.dataset.acc] = d.open; }));
  body.querySelectorAll("[data-open-watched]").forEach((btn) => {
    btn.addEventListener("click", () => {
      closeDashboard();
      if (btn.dataset.kind === "buyer") openBuyerProfileDrawer(btn.dataset.name);
      else if (typeof openSupplierIntelligenceModal === "function") { openSupplierIntelligenceModal(); loadSupplierDetail(btn.dataset.key); }
    });
  });
  body.querySelectorAll("[data-unwatch]").forEach((btn) => {
    btn.addEventListener("click", (ev) => { ev.stopPropagation(); window.TFWatch.remove(btn.dataset.kind, btn.dataset.key); });
  });
  const toggleHighFit = body.querySelector("#dashToggleHighFit");
  if (toggleHighFit) {
    toggleHighFit.addEventListener("click", (ev) => {
      ev.preventDefault();
      _pipelineShowAllHighFit = !_pipelineShowAllHighFit;
      renderPipelineBoard();
    });
  }
  body.querySelectorAll(".dash-card__view").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const row = state.rows.find(r => rowKey(r) === key) || state.pipeline[key];
      if (row) {
        closeDashboard();
        state.autoExpandDetails = true;
        loadDetails(row);
      }
    });
  });
  body.querySelectorAll(".dash-card__remove").forEach(btn => {
    btn.addEventListener("click", () => untrackTender(btn.dataset.key));
  });
  body.querySelectorAll(".dash-card__company-select").forEach((sel) => {
    sel.addEventListener("click", (e) => e.stopPropagation());
    sel.addEventListener("change", (e) => { e.stopPropagation(); setPipelineCompany([sel.dataset.key], sel.value); });
  });
  wirePipelineNoCompanyBar(body);
  body.querySelectorAll(".dash-card__stage-select").forEach(sel => {
    sel.addEventListener("change", (e) => {
      e.stopPropagation();
      const key = sel.dataset.key;
      const newStage = sel.value;
      const item = state.pipeline[key] || state.rows.find(r => rowKey(r) === key);
      if (item && newStage && newStage !== item.stage) {
        trackTender(item, newStage, key);
      }
    });
  });

  // Drag and drop setup for Kanban cards and columns
  body.querySelectorAll(".dash-card[draggable='true']").forEach(card => {
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", card.dataset.key);
      e.dataTransfer.effectAllowed = "move";
      card.classList.add("dash-card--dragging");
      // Show every column as a place the card can go, and which one it came from.
      const board = card.closest(".dash-kanban");
      if (board) board.classList.add("dash-kanban--dragging");
      const from = card.closest(".dash-col");
      if (from) from.classList.add("dash-col--drag-source");
    });
    card.addEventListener("dragend", () => {
      card.classList.remove("dash-card--dragging");
      body.querySelectorAll(".dash-kanban").forEach(b => b.classList.remove("dash-kanban--dragging"));
      body.querySelectorAll(".dash-col").forEach(col => col.classList.remove("dash-col--drop-target", "dash-col--drag-source"));
    });
  });

  body.querySelectorAll(".dash-col").forEach(col => {
    col.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (!col.classList.contains("dash-col--drop-target")) {
        // The one column the card is over lights up and says what will happen.
        body.querySelectorAll(".dash-col--drop-target").forEach(c => c.classList.remove("dash-col--drop-target"));
        const name = (col.querySelector(".dash-col__head span") || {}).textContent || col.dataset.stage || "";
        col.dataset.dropLabel = col.classList.contains("dash-col--drag-source") ? "Already here" : "Drop to move to " + name.trim();
        col.classList.add("dash-col--drop-target");
      }
    });
    col.addEventListener("dragleave", (e) => {
      if (!col.contains(e.relatedTarget)) {
        col.classList.remove("dash-col--drop-target");
      }
    });
    col.addEventListener("drop", (e) => {
      e.preventDefault();
      col.classList.remove("dash-col--drop-target");
      body.querySelectorAll(".dash-kanban").forEach(b => b.classList.remove("dash-kanban--dragging"));
      const key = e.dataTransfer.getData("text/plain");
      const targetStage = col.dataset.stage;
      if (!key || !targetStage) return;
      const item = state.pipeline[key] || state.rows.find(r => rowKey(r) === key);
      if (item && item.stage !== targetStage) {
        trackTender(item, targetStage, key);
      }
    });
  });

  body.querySelectorAll(".dash-list__item").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      const row = state.rows.find(r => rowKey(r) === key) || state.pipeline[key];
      if (row) {
        closeDashboard();
        state.autoExpandDetails = true;
        loadDetails(row);
      }
    });
  });
  $("dashBtnCreateProfile")?.addEventListener("click", () => {
    closeDashboard();
    openCpModalForOnboarding();
  });
}

function openDashboard() {
  _pipelineKind = "all";
  $("pipelineKindPills")?.querySelectorAll("button").forEach((x) => { const on = x.dataset.kind === "all"; x.classList.toggle("active", on); x.setAttribute("aria-pressed", String(on)); });
  if ($("pipelineSearchInput")) $("pipelineSearchInput").value = "";
  if ($("pipelinePortalFilter")) $("pipelinePortalFilter").value = "";
  if ($("pipelineCompanyFilter")) $("pipelineCompanyFilter").value = "";
  $("dashboardModal")?.classList.remove("hidden");
  renderPipelineBoard();
  document.body.classList.add("modal-open");
}
function closeDashboard() {
  $("dashboardModal")?.classList.add("hidden");
  document.body.classList.remove("modal-open");
}

$("btnDashboard")?.addEventListener("click", openDashboard);
if (window.TFWatch) window.TFWatch.onChange(() => { if (!$("dashboardModal")?.classList.contains("hidden")) renderPipelineBoard(); });
$("btnCloseDashboard")?.addEventListener("click", closeDashboard);
$("pipelineSearchInput")?.addEventListener("input", renderPipelineBoard);
$("pipelineKindPills")?.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-kind]");
  if (!b) return;
  _pipelineKind = b.dataset.kind;
  $("pipelineKindPills").querySelectorAll("button").forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", String(x === b)); });
  renderPipelineBoard();
});
$("pipelinePortalFilter")?.addEventListener("change", renderPipelineBoard);
$("pipelineCompanyFilter")?.addEventListener("change", renderPipelineBoard);
$("dashboardModal")?.addEventListener("click", (e) => {
  if (e.target === $("dashboardModal")) closeDashboard();
});

