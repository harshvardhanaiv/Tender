// ── Pipeline Dashboard ───────────────────────────────────────────────────────

function dashDaysLeft(deadline, now = Date.now()) {
  if (!deadline) return null;
  // Portals publish day first ("01/11/2026 12:00" is 1 November): new Date() reads that as 11 January, so only an ISO
  // string goes to it (it keeps the time of day); everything else is read day first by parseDate, with the time added back.
  const s = String(deadline).trim();
  let d = /^\d{4}-\d{2}-\d{2}[T ]/.test(s) ? new Date(s) : null;
  if (!d && typeof parseDate === "function") {
    d = parseDate(s);
    const t = d && s.match(/\s(\d{1,2}):(\d{2})/);
    if (t) d.setHours(+t[1], +t[2], 0, 0);
  }
  if (!d || isNaN(d)) return null;   // text that is not a date (a blank, "N/A", "Deadline Time:") has no days left
  // Counted in calendar days, as people count them: a time of day used to be rounded up, so two tenders due on the same day
  // showed "33d left" and "32d left". 0 is today; a deadline whose time went by earlier today is closed (-1).
  const day = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const t0 = new Date(now), days = Math.round((day(d) - day(t0)) / 86400000);
  const hasTime = /\d{1,2}:\d{2}/.test(s) && (d.getHours() || d.getMinutes());
  return days === 0 && hasTime && d < t0 ? -1 : days;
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
    const label = src === "custom" ? "Added by you" : SOURCES_LABEL[src] || src;
    const count = sourceCounts[src];
    optionsHtml += `<option value="${esc(src)}">${esc(label)} (${count})</option>`;
  });

  if (select.dataset.lastOptions !== optionsHtml) {
    select.dataset.lastOptions = optionsHtml;
    select.innerHTML = optionsHtml;
    select.value = currentVal;
  }
}

// One score everywhere (28 Dec, S1): the AI fit check of the company chosen now once there is one (ai: true, shown with a ★),
// else the keyword match the search list shows, else the figure stored when the tender was tracked. The board used to show
// the keyword match and the AI score side by side, and a third number in the bid check.
function pipelineItemFit(item) {
  const bandFor = (s) => (typeof fitBandFor === "function" ? fitBandFor(s) : s >= 80 ? "strong" : s >= 50 ? "possible" : "weak");
  if (!item) return null;
  const cached = state.fitCache ? state.fitCache[item.tender_key] : null;
  const deep = (cached && cached.deep) || (typeof aiFitOf === "function" ? aiFitOf(item.tender_key) : null);
  if (deep && deep.score != null) return { score: deep.score, band: deep.band || bandFor(deep.score), ai: true };
  const quick = cached && cached.quick;
  if (quick && quick.score != null) return { score: quick.score, band: quick.band || bandFor(quick.score), ai: false };
  // saved before the keyword match was corrected (28 Dec): "Good fit 100" on the card of a cleaning tender, 45 in its details
  if (item.old_fit) {
    const meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null;
    const again = meta && computeQuickFit(item, meta);
    if (again) return { score: again.score, band: again.band, ai: false };
  }
  if (item.fit_score != null) return { score: item.fit_score, band: item.fit_band || bandFor(item.fit_score), ai: false };
  return null;
}

// ---- "Needs attention" (28 Dec, S3): what has to be done this week, at the top of the board ----
// Tenders you watch or bid for that close within 7 days, dates in the tender documents (questions to the buyer, site visits),
// and your team's late or due tasks and quotes. Team tasks and document dates are read when the Pipeline opens.
let _needsTasks = [];   // open team tasks with a due date (a quote request's "Quotes due" task has rfq_id)
let _needsDates = [];   // [{ tender_key, kind: "clarification" | "site_visit", label, iso }]
let _needsAt = 0;
let _needsAll = false;
async function loadPipelineNeeds() {
  if (Date.now() - _needsAt < 60000) return;   // opened again within a minute: what is there still holds
  _needsAt = Date.now();
  const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const [team, dates] = await Promise.all([get("/api/team"), get("/api/pipeline/key-dates")]);
  _needsTasks = (team.tasks || []).filter((x) => x.due && !x.done && (!x.assignee || x.assignee === team.me || x.rfq_id));
  _needsDates = dates.dates || [];
  if (_needsTasks.length || _needsDates.length) renderPipelineBoard();
}

function needsWhen(days) {
  return days < 0 ? `${-days} day${days === -1 ? "" : "s"} overdue` : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

// items: the tenders on the board now; tasks and dates as loaded above. Late first, then the nearest date.
function pipelineNeedsModel(items, tasks, dates, now, showAll) {
  const rows = [];
  const byKey = {};
  items.forEach((i) => {
    byKey[i.tender_key] = i;
    if (!["watching", "bidding"].includes(i.stage || "watching")) return;
    const d = dashDaysLeft(i.submission_deadline, now);
    if (d !== null && d >= 0 && d <= 7) rows.push({ days: d, open: "tender", key: i.tender_key, what: "Deadline", title: i.title || i.tender_key });
  });
  (dates || []).forEach((x) => {
    const i = byKey[x.tender_key];
    if (!i || !["watching", "bidding"].includes(i.stage || "watching")) return;
    const d = dashDaysLeft(x.iso, now);
    if (d !== null && d >= 0 && d <= 7) rows.push({ days: d, open: "tender", key: i.tender_key, what: x.kind === "site_visit" ? "Site visit" : "Last day for questions", title: i.title || i.tender_key });
  });
  (tasks || []).forEach((x) => {
    const d = dashDaysLeft(x.due, now);
    if (d !== null && d <= 7) rows.push({ days: d, open: x.rfq_id ? "rfq" : "task", key: String(x.rfq_id || x.id), what: x.rfq_id ? "Quotes due" : "Task", title: String(x.title || "").replace(/^Quotes due:\s*/i, "") });
  });
  if (!rows.length) return null;
  rows.sort((a, b) => a.days - b.days || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0));
  return { total: rows.length, showAll: !!showAll,
    rows: (showAll ? rows : rows.slice(0, 5)).map((r) => ({ ...r, when: needsWhen(r.days), tone: r.days < 0 ? "late" : r.days <= 2 ? "soon" : "week" })) };
}

function pipelineNeedsView(n) {
  if (!n) return "";
  return `<section class="dash-needs" aria-label="Needs attention"><div class="dash-needs__head"><h3>Needs attention</h3><span class="dash-acc__count">${n.total}</span>`
    + (n.total > 5 ? `<button type="button" class="dash-profile-link" data-needs-all>${n.showAll ? "Show fewer" : `Show all ${n.total}`}</button>` : "") + `</div><ul>`
    + n.rows.map((r) => `<li><button type="button" class="dash-needs__row" data-needs-open="${esc(r.open)}" data-key="${esc(r.key)}"><span class="dash-needs__when dash-needs__when--${r.tone}">${esc(r.when)}</span>`
      + `<span class="dash-needs__what">${esc(r.what)}</span><span class="dash-needs__title">${esc(r.title)}</span></button></li>`).join("") + `</ul></section>`;
}

function openPipelineTender(key) {
  const row = state.rows.find((r) => rowKey(r) === key) || state.pipeline[key];
  if (!row) return;
  closeDashboard();
  state.autoExpandDetails = true;
  loadDetails(row);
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
  return `<div class="dash-card dash-card--entity" data-kind="${esc(w.kind)}" data-key="${esc(w.key)}">
    <div class="dash-card__top" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
      <span class="dash-card__kind dash-card__kind--${esc(w.kind)}">${isBuyer ? "🏛️ Buyer" : "🏢 Supplier"}</span>
      <span class="dash-card__from" title="Where you added it">+ ${esc(w.from)}</span>
      <button class="dash-card__remove dash-card__remove--top" data-unwatch="1" data-kind="${esc(w.kind)}" data-key="${esc(w.key)}" aria-label="Remove ${esc(w.name)} from the watchlist" title="Remove from watchlist">×</button>
    </div>
    <div class="dash-card__title">${esc(w.display)}</div>
    <div class="dash-card__actions"><button type="button" class="btn btn--xs" data-open-watched="1" data-kind="${esc(w.kind)}" data-key="${esc(w.key)}" data-name="${esc(w.name)}" title="Open ${isBuyer ? "Buyer" : "Supplier"} Intelligence">View</button></div>
  </div>`;
}

// The inside of a pipeline filter pill: { label, count }. React draws it in the built app (PillCount in Labels.tsx).
function pillCountHtml(m) {
  return `${esc(m.label)} <span class="pill__count">${esc(m.count)}</span>`;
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
    const m = { label: b.dataset.label, count: String(n[b.dataset.kind] ?? 0) };
    if (!window.TFDraw || !window.TFDraw("pillCount", b, m)) b.innerHTML = pillCountHtml(m);
  });
}

// 23 Dec: tenders you are watching or bidding for that close within 7 days, as a number on the Pipeline menu button, so a
// deadline is seen without opening the Pipeline. Submitted, won and lost tenders, and closed ones, are not counted.
function pipelineDueSoonCount(items, now = Date.now()) {
  return (items || []).filter((p) => {
    if (!p || !["watching", "bidding"].includes(p.stage || "watching")) return false;
    const d = dashDaysLeft(p.submission_deadline, now);
    return d !== null && d >= 0 && d <= 7;
  }).length;
}
function updatePipelineDueBadge() {
  const btn = $("btnDashboard");
  if (!btn) return;
  const n = pipelineDueSoonCount(Object.values(state.pipeline || {}));
  let badge = btn.querySelector(".tf-nav__due");
  if (!n) {
    if (badge) badge.remove();
    delete btn.dataset.ariaExtra;
  } else {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "tf-nav__due";
      badge.setAttribute("aria-hidden", "true");
      btn.appendChild(badge);
    }
    badge.textContent = n > 99 ? "99+" : String(n);
    btn.dataset.ariaExtra = `${n} closing within 7 days`;
    btn.title = `Pipeline: ${n} tender${n === 1 ? "" : "s"} you are watching or bidding for close${n === 1 ? "s" : ""} within 7 days`;
  }
  if (typeof labelRailButtons === "function") labelRailButtons();
}
if (typeof setInterval === "function" && typeof document !== "undefined") setInterval(() => { try { updatePipelineDueBadge(); } catch (e) { /* badge only */ } }, 30 * 60 * 1000);

function renderPipelineBoard() {
  try { updatePipelineDueBadge(); } catch (e) { /* the badge must never stop the board */ }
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

  const m = pipelineBoardModel(Date.now());
  if (!window.TFDraw || !window.TFDraw("pipelineBoard", body, m)) body.innerHTML = pipelineBoardHtml(m);
  wireDashboardActions(body);
}

// Everything the board shows, read from the page's state (the filters, the pipeline, the watchlist, deep alerts);
// pipelineBoardHtml(m) and frontend/src/screens/PipelineBoard.tsx draw it.
function pipelineBoardModel(now) {
  const searchQuery = ($("pipelineSearchInput")?.value || "").toLowerCase().trim();
  const portalFilter = ($("pipelinePortalFilter")?.value || "").trim();

  let items = (_pipelineKind === "all" || _pipelineKind === "tender" ? Object.values(state.pipeline) : []).map((item) => {
    const fit = pipelineItemFit(item);
    return { ...item, ...(fit ? { fit_score: fit.score, fit_band: fit.band, fit_ai: fit.ai } : {}) };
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
  const hasProfiles = state.companyProfiles && state.companyProfiles.length > 0;
  const kind = _pipelineKind;
  if (!items.length && !entities.length) return { empty: { kind, search: !!searchQuery, profilePrompt: !hasProfiles } };

  const urgent = items
    .map(i => ({ ...i, daysLeft: dashDaysLeft(i.submission_deadline, now) }))
    .filter(i => i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  // a tender whose deadline has gone is not an opportunity any more, however well it fitted
  const hasClosed = i => { const d = dashDaysLeft(i.submission_deadline, now); return d !== null && d < 0; };
  const highFit = items
    .filter(i => i.fit_score != null && i.fit_score >= 80 && !hasClosed(i))
    .sort((a, b) => (b.fit_score || 0) - (a.fit_score || 0));
  const entityOnly = kind === "buyer" || kind === "supplier";
  const weekAgo = now - 7 * 864e5;
  const ent = (w) => ({ kind: w.kind, key: w.entity_key, name: w.name, display: displayName(w.name), from: w.added_from_label });
  const recentEntities = entities.slice().sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)).slice(0, 5);
  const stageText = (st) => STAGE_LABEL[st] || st;
  const stats = entityOnly
    ? { entity: { n: entities.length, week: entities.filter(w => Date.parse(w.created_at) >= weekAgo).length,
        sources: new Set(entities.map(w => w.added_from_label)).size, notes: entities.filter(w => w.note).length } }
    : { tracked: items.length, watched: kind === "all" ? entities.length : null, urgent7: urgent.filter(i => i.daysLeft <= 7).length,
        bidding: items.filter(i => i.stage === "bidding").length, highFit: highFit.length };
  const highFitShown = _pipelineShowAllHighFit ? highFit : highFit.slice(0, 5);
  const parts = entityOnly
    ? [{ id: "recent", title: "🕒 Recently watched", count: recentEntities.length, recent: recentEntities.map(ent) }]
    : [
      { id: "deadlines", title: "⏰ Upcoming deadlines", count: urgent.length,
        urgent: urgent.slice(0, 5).map(i => ({ key: i.tender_key, title: i.title || i.tender_key, days: i.daysLeft, meta: `${stageText(i.stage)}${i.submission_deadline ? " · " + i.submission_deadline : ""}` })) },
      { id: "highfit", title: "🎯 Good-fit tracked tenders", count: highFit.length, total: highFit.length, showAll: _pipelineShowAllHighFit,
        highFit: highFitShown.map(i => ({ key: i.tender_key, title: i.title || i.tender_key, score: i.fit_score, band: i.fit_band || "possible", meta: stageText(i.stage) })) },
    ];
  const companyShown = !($("pipelineCompanyFilter")?.hidden);
  const card = (item, stage) => {
    const key = item.tender_key;
    const daysLeft = dashDaysLeft(item.submission_deadline, now);
    const sourceLabel = item.source === "custom" ? "Added by you" : SOURCES_LABEL[item.source] || item.source || "";
    return {
      key, stage, title: item.title || key, auth: item.contracting_authority || "", notes: item.notes || "",
      nocompany: !!(state.companyProfiles || []).length && !String(item.company || "").trim(),
      source: sourceLabel, company: item.company && companyShown ? item.company : "",
      // "+ Tender search" said nothing: nearly every tender comes from there (S4)
      addedFrom: item.added_from && item.added_from !== "tender_search" && window.TFWatch ? window.TFWatch.sourceLabel(item.added_from) : "",
      fit: item.fit_score != null ? { score: item.fit_score, band: item.fit_band || "weak", ai: !!item.fit_ai, label: fitWord(item.fit_band || "weak") } : null,
      // v5 D3: the date in use came from the tender documents, not the one entered: said on the card
      dlNote: item.deadline_source === "documents" && item.form_deadline && typeof enteredDate === "function"
        && (typeof deadlineOtherDay !== "function" || deadlineOtherDay(item.form_deadline, item.submission_deadline))
        ? `Date from the documents (you entered ${enteredDate(item.form_deadline)})` : "",
      days: daysLeft === null ? null : { left: daysLeft,
        closed: daysLeft >= 0 ? "" : (() => { const d = parseDate(item.submission_deadline); return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : (item.submission_deadline || ""); })() },
      prog: deepProgressModel(key), alerts: deepAlertStripModel(key), companySelect: pipelineCompanySelectModel(item.company),
    };
  };
  const cols = PIPELINE_STAGES.filter((stage) => !entityOnly || stage === "watching").map((stage) => {
    const stageItems = items.filter(i => i.stage === stage);
    // closed tenders nobody bid for are folded away under the column; later stages keep them in place
    const lapsed = stage === "watching" ? stageItems.filter(hasClosed) : [];
    const liveItems = stageItems.filter(i => !lapsed.includes(i));
    // the number counts tenders; watched buyers and suppliers are counted beside it, not added into it ("23 + 1"). In words
    // ("23 + 1 watched") it broke onto a second line in English and not in Dutch, and was never translated (live test 30 Dec);
    // how many are watched is in the heading above the board.
    const watchedHere = stage === "watching" && !entityOnly && entities.length;
    return { stage, label: STAGE_LABEL[stage], color: STAGE_COLOR[stage],
      count: entityOnly ? entities.length : `${liveItems.length}${watchedHere ? ` + ${entities.length}` : ""}`,
      countTitle: watchedHere ? `${liveItems.length} tenders + ${entities.length} watched buyers or suppliers` : "",
      cards: liveItems.map(i => card(i, stage)), entities: stage === "watching" ? entities.map(ent) : [], lapsed: lapsed.map(i => card(i, stage)) };
  });
  return { kind, entityOnly, banner: entityOnly ? null : deepAlertsBannerModel(), noCompany: entityOnly ? null : pipelineNoCompanyModel(),
    needs: entityOnly ? null : pipelineNeedsModel(items, kind === "all" && !searchQuery && !portalFilter && !companyFilter ? _needsTasks : [], _needsDates, now, _needsAll),
    stats, profilePrompt: !hasProfiles, acc: { open: _pipelineAccOpen.all === true, parts: parts.filter(p => p.count > 0) },
    watched: entities.length, cols };
}

// Pure view of the board (frontend/src/screens/PipelineBoard.tsx draws the same markup)
function pipelineBoardHtml(m) {
  const profilePromptHtml = `<button type="button" class="dash-profile-link" id="dashBtnCreateProfile">Set up a company profile to get fit scores</button>`;
  if (m.empty) {
    const e = m.empty;
    return e.search || e.kind !== "all"
      ? `<div class="dashboard-empty">
          <div class="dashboard-empty__icon">🔍</div>
          <div class="dashboard-empty__title">${e.kind === "buyer" ? "No watched buyers" : e.kind === "supplier" ? "No watched suppliers" : "No matching tenders found"}</div>
          <div class="dashboard-empty__msg">Try refining your search keyword.</div>
         </div>`
      : `<div class="dashboard-empty">
          <div class="dashboard-empty__icon">📋</div>
          <div class="dashboard-empty__title">No tenders tracked yet</div>
          <div class="dashboard-empty__msg">Search for tenders and use <strong>+ Track</strong> to build your pipeline.</div>
          ${e.profilePrompt ? profilePromptHtml : ""}
         </div>`;
  }
  const st = m.stats;
  const statsHtml = m.entityOnly ? `
    <div class="dash-stats">
      <div class="dash-stat"><span class="dash-stat__num">${st.entity.n}</span><span class="dash-stat__label">Watched ${m.kind === "buyer" ? "buyers" : "suppliers"}</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${st.entity.week}</span><span class="dash-stat__label">Added in 7 days</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${st.entity.sources}</span><span class="dash-stat__label">Sources</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${st.entity.notes}</span><span class="dash-stat__label">With notes</span></div>
    </div>` : `
    <div class="dash-stats">
      <div class="dash-stat"><span class="dash-stat__num">${st.tracked}</span><span class="dash-stat__label">Tracked tenders</span></div>
      ${st.watched != null ? `<div class="dash-stat" title="Buyers and suppliers you watch; they sit in the Watching column with your tenders"><span class="dash-stat__num">${st.watched}</span><span class="dash-stat__label">Watched buyers &amp; suppliers</span></div>` : ""}
      <div class="dash-stat dash-stat--urgent"><span class="dash-stat__num">${st.urgent7}</span><span class="dash-stat__label">Deadline ≤7 days</span></div>
      <div class="dash-stat"><span class="dash-stat__num">${st.bidding}</span><span class="dash-stat__label">Bidding</span></div>
      <div class="dash-stat dash-stat--fit"><span class="dash-stat__num">${st.highFit}</span><span class="dash-stat__label">Good fit (80+)</span>${m.profilePrompt ? profilePromptHtml : ""}</div>
    </div>`;
  const partHtml = (p) => {
    if (p.recent) return `<div class="dash-list">${p.recent.map(w => `
      <button type="button" class="dash-list__item" data-open-watched="1" data-kind="${esc(w.kind)}" data-key="${esc(w.key)}" data-name="${esc(w.name)}">
        <span class="dash-list__info"><span class="dash-list__title">${esc(w.display)}</span><span class="dash-list__meta">+ ${esc(w.from)}</span></span>
      </button>`).join("")}</div>`;
    if (p.urgent) return `
      <div class="dash-list">
        ${p.urgent.map(item => `
          <button type="button" class="dash-list__item" data-key="${esc(item.key)}">
            <span class="dash-list__days ${item.days <= 7 ? "dash-list__days--urgent" : ""}">${item.days}d</span>
            <span class="dash-list__info">
              <span class="dash-list__title">${esc(item.title)}</span>
              <span class="dash-list__meta">${esc(item.meta)}</span>
            </span>
          </button>`).join("")}
      </div>`;
    const more = p.total > 5 ? ` <button type="button" class="dash-profile-link" id="dashToggleHighFit">${p.showAll ? "Show top 5" : `Show all ${p.total}`}</button>` : "";
    return `
      <div class="dash-acc__note">Showing ${p.highFit.length} of ${p.total}${more}</div>
      <div class="dash-list">
        ${p.highFit.map(item => `
          <button type="button" class="dash-list__item" data-key="${esc(item.key)}">
            <span class="fit-badge fit-badge--${item.band}">${item.score}</span>
            <span class="dash-list__info">
              <span class="dash-list__title">${esc(item.title)}</span>
              <span class="dash-list__meta">${esc(item.meta)}</span>
            </span>
          </button>`).join("")}
      </div>`;
  };
  const accordionHtml = m.acc.parts.length ? `<div class="dash-section dash-acc-wrap"><details class="dash-acc" data-acc="all"${m.acc.open ? " open" : ""}>
    <summary class="dash-acc__head">${m.acc.parts.map((p) => `<span class="dash-acc__part">${p.title} <span class="dash-acc__count">${p.count}</span></span>`).join("")}</summary>
    <div class="dash-acc__body dash-acc__cols">${m.acc.parts.map((p) => `<div class="dash-acc__col"><div class="dash-acc__coltitle">${p.title}</div>${partHtml(p)}</div>`).join("")}</div>
  </details></div>` : "";
  const cardHtml = c => {
    const daysHtml = c.days ? `<span class="dash-card__days ${c.days.left <= 7 ? "dash-card__days--urgent" : ""}">${c.days.left >= 0 ? (c.days.left === 0 ? "Due today" : c.days.left + "d left") : "Closed " + esc(c.days.closed)}</span>` : "";
    const dlNoteHtml = c.dlNote ? `<span class="dash-card__dlnote" title="${esc(c.dlNote)}">${esc(c.dlNote)}</span>` : "";
    const fitHtml = c.fit ? `<span class="fit-badge fit-badge--${c.fit.band}" title="${c.fit.ai ? "AI fit check" : "Keyword match (rough guide)"}: ${c.fit.score}/100">${esc(c.fit.label)} ${c.fit.ai ? "★ " : ""}${c.fit.score}</span>` : "";
    const sourceBadge = c.source
      ? `<span class="dash-card__source" title="Portal: ${esc(c.source)}" style="font-size:9.5px;font-weight:600;color:var(--muted);background:var(--surface-2,#f1f5f9);padding:1px 5px;border-radius:4px;border:1px solid var(--border,#e2e8f0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;">${esc(c.source)}</span>` : "";
    const stageSelectOptions = PIPELINE_STAGES.map(s => `<option value="${s}" ${s === c.stage ? "selected" : ""}>${STAGE_LABEL[s]}</option>`).join("");
    const addedFromBadge = c.addedFrom ? `<span class="dash-card__from" title="Where you added this lead">+ ${esc(c.addedFrom)}</span>` : "";
    const companyBadge = c.company ? `<span class="dash-card__company" title="Tracked for ${esc(c.company)}">${esc(c.company)}</span>` : "";
    return `
        <div class="dash-card${c.nocompany ? " dash-card--nocompany" : ""}" data-key="${esc(c.key)}" data-stage="${esc(c.stage)}" draggable="true">
          <div class="dash-card__top" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">${sourceBadge}${companyBadge}${addedFromBadge}${fitHtml}${daysHtml}${dlNoteHtml}${deepProgressView(c.prog)}<button class="dash-card__remove dash-card__remove--top" data-key="${esc(c.key)}" title="Remove from pipeline" aria-label="Remove from pipeline">✕</button></div>
          <div class="dash-card__title"><button type="button" class="dash-card__open" data-key="${esc(c.key)}" title="Open this tender">${esc(c.title)}</button></div>
          ${c.auth ? `<div class="dash-card__auth">${esc(c.auth)}</div>` : ""}
          ${c.notes ? `<div class="dash-card__notes">${esc(c.notes)}</div>` : ""}
          ${deepAlertStripView(c.alerts)}
          <div class="dash-card__actions">
            <select class="dash-card__stage-select" data-key="${esc(c.key)}" title="Change stage" aria-label="Change stage">
              ${stageSelectOptions}
            </select>
            ${pipelineCompanySelectView(c.key, c.companySelect)}
            <button class="btn btn--xs dash-card__view" data-key="${esc(c.key)}" title="Open tender">View</button>
          </div>
        </div>`;
  };
  const colsHtml = m.cols.map(col => {
    const lapsedHtml = col.lapsed.length
      ? `<details class="dash-col__lapsed"><summary>Deadline passed (${col.lapsed.length})</summary>${col.lapsed.map(cardHtml).join("")}</details>` : "";
    const inner = col.cards.map(cardHtml).join("") + col.entities.map(pipelineEntityCardHtml).join("");
    return `
      <div class="dash-col" data-stage="${esc(col.stage)}">
        <div class="dash-col__head ${col.color}">
          <span>${col.label}</span>
          <span class="dash-col__count"${col.countTitle ? ` title="${esc(col.countTitle)}"` : ""}>${col.count}</span>
        </div>
        <div class="dash-col__body">${inner || `<div class="dash-col__empty">${col.lapsed.length ? "No open tenders" : "No tenders"}</div>`}${lapsedHtml}</div>
      </div>`;
  }).join("");
  return (m.entityOnly ? "" : deepAlertsBannerView(m.banner) + pipelineNoCompanyView(m.noCompany)) + pipelineNeedsView(m.needs) + statsHtml + accordionHtml +
    `<div class="dash-section"><div class="dash-section__title">Pipeline board${m.watched ? ` <span class="dash-acc__count" title="Watched buyers and suppliers are in the Watching column">${m.watched} watched</span>` : ""}</div></div>` +
    `<div class="dash-kanban${m.entityOnly ? " dash-kanban--single" : ""}">${colsHtml}</div>`;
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
    btn.addEventListener("click", () => openPipelineTender(btn.dataset.key));
  });
  // The title, or any empty part of the card, opens the tender (S4). Its own buttons, lists and links keep their work.
  body.querySelectorAll(".dash-card[draggable='true']").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".dash-card__open")) { openPipelineTender(card.dataset.key); return; }
      if (e.target.closest("button, select, option, a, input, label, summary, details")) return;
      if (String(window.getSelection ? window.getSelection() : "").trim()) return;   // selecting text is not a click
      openPipelineTender(card.dataset.key);
    });
  });
  body.querySelector("[data-needs-all]")?.addEventListener("click", () => { _needsAll = !_needsAll; renderPipelineBoard(); });
  body.querySelectorAll("[data-needs-open]").forEach((b) => {
    b.addEventListener("click", () => {
      if (b.dataset.needsOpen === "tender") { openPipelineTender(b.dataset.key); return; }
      closeDashboard();
      if (window.TFTeam && window.TFTeam.openAt) window.TFTeam.openAt(b.dataset.needsOpen, b.dataset.key);
    });
  });
  // A tender card's ✕ asks first (live retest 8: one click deleted it). A watched buyer's or supplier's ✕ has its own
  // handler above; it no longer also calls untrackTender with the watchlist key.
  body.querySelectorAll(".dash-card__remove:not([data-unwatch])").forEach(btn => {
    btn.addEventListener("click", async () => {
      const key = btn.dataset.key;
      if (!(await confirmPipelineRemove(key))) return;
      untrackTender(key);
    });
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
    btn.addEventListener("click", () => openPipelineTender(btn.dataset.key));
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
  loadPipelineNeeds();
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


// React's file arrived while the Pipeline was open: draw the board again with React (it looks the same)
window.addEventListener("tf:react-screens", () => {
  if ($("dashboardModal") && !$("dashboardModal").classList.contains("hidden")) renderPipelineBoard();
});

// The question before a tender leaves the Pipeline: what goes (its stage, notes and company here) and what stays (its
// Summaries and bid drafts in History). The server deletes only the Pipeline entry.
function pipelineRemoveMessage(item) {
  const title = String((item && item.title) || "").trim();
  const name = title ? `“${title.length > 90 ? title.slice(0, 87) + "…" : title}”` : "this tender";
  return `Remove ${name} from your pipeline? Its stage, notes and company here are removed. `
    + "Its Summaries and bid drafts stay in History.";
}
async function confirmPipelineRemove(key) {
  const msg = pipelineRemoveMessage(state.pipeline && state.pipeline[key]);
  return typeof window.showConfirm === "function"
    ? window.showConfirm(msg, "Remove from pipeline", { okText: "Remove", cancelText: "Keep it", danger: true })
    : window.confirm(msg);
}

// "Add deadlines to my calendar" in the Pipeline header opens Integrations, where the private calendar link is made
document.addEventListener("click", (e) => {
  if (!(e.target.closest && e.target.closest("#btnPipelineCalendar"))) return;
  if (typeof closeDashboard === "function") closeDashboard();
  $("btnIntegrations")?.click();
});
