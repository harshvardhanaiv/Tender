// ── Pipeline ─────────────────────────────────────────────────────────────────
const PIPELINE_STAGES = ["watching", "bidding", "submitted", "won", "lost"];
const STAGE_LABEL = {
  watching: "Watching",
  bidding: "Bidding",
  submitted: "Submitted",
  won: "Won",
  lost: "Lost",
};
const STAGE_COLOR = {
  watching: "stage--watching",
  bidding: "stage--bidding",
  submitted: "stage--submitted",
  won: "stage--won",
  lost: "stage--lost",
};

async function loadPipeline() {
  try {
    const res = await fetch("/api/pipeline");
    if (!res.ok) return;
    const data = await res.json();
    state.pipeline = {};
    for (const item of (data.items || [])) {
      state.pipeline[item.tender_key] = item;
    }
    try { updatePipelineDueBadge(); } catch (e) { /* badge only */ }
    loadDeepAlerts();
  } catch {/* ignore */ }
}

// Message center (web/message-center.js): how its "Open tender" and "Open bid plan" buttons open things here.
function _mcRowFor(key, title) {
  const k = String(key || "");
  const row = (state.rows || []).find(r => rowKey(r) === k) || state.pipeline[k]
    || Object.values(state.pipeline || {}).find(p => deepAlertKey(p.tender_key) === deepAlertKey(k));
  if (row) return row;
  const i = k.indexOf(":");
  return i > 0 ? { source: k.slice(0, i), resource_id: k.slice(i + 1), title: String(title || "").replace(/^.*?:\s*/, "") } : null;
}
if (typeof window !== "undefined") {
  window.TFMessageCenter = window.TFMessageCenter || { open: {} };
  window.TFMessageCenter.open = Object.assign(window.TFMessageCenter.open || {}, {
    tender: (a, m) => {
      const row = _mcRowFor(a.tender_key, m && m.title);
      if (!row) return $("btnDashboard")?.click();
      if (!$("dashboardModal")?.classList.contains("hidden")) closeDashboard();
      state.autoExpandDetails = true;
      loadDetails(row);
    },
    bidplan: async (a, m) => {
      const row = _mcRowFor(a.tender_key, m && m.title);
      if (!row) return;
      // Live test 18 Dec, G7: from a message the KML tender opened as the default company, with "Which company is
      // bidding?" on AIVHUB. With no company remembered for it in this browser (or the companies not read yet), the
      // tender is bid as the company of its saved bid, as History and Pipeline do.
      try {
        if (!(state.companyProfiles || []).length && typeof loadCompanyProfiles === "function") await loadCompanyProfiles();
        const key = rowKey(row);
        if (!rememberedBidProfile(key) && !pipelineCompanyId(key)) {
          const rec = await savedRecordFor(row, "proposal", "");
          const name = String((rec && (rec.company || (rec.analysis_json || {}).bid_company)) || "").trim().toLowerCase();
          const hit = name && (state.companyProfiles || []).find((p) => String(p.name || "").trim().toLowerCase() === name);
          if (hit) rememberBidProfile(key, hit.id);
        }
      } catch (_) { /* the company question is asked as before */ }
      openBidModal(row);
      // the saved plan (with its ticks and the delegate's changes) opens without any credits
      setTimeout(() => { if (_bidRow && rowKey(_bidRow) === rowKey(row)) runBidPlan(null, false); }, 300);
    },
  });
}

// ── Deep-analysis alerts: changed deadlines / new forms from the nightly re-crawl, and response forms not yet ticked as done ──
let _deepAlerts = [];
let _deepProgress = {};

function deepProgressChip(key) { return deepProgressView(deepProgressModel(key)); }
function deepProgressModel(key) {
  const p = _deepProgress[deepAlertKey(key)];
  return p && p.total ? { done: p.done, total: p.total } : null;
}
function deepProgressView(p) {
  if (!p) return "";
  const full = p.done >= p.total;
  return `<span class="deep-prog-chip${full ? " deep-prog-chip--full" : ""}" title="Response steps ticked off in Deep analysis">✔ ${p.done}/${p.total}</span>`;
}

function deepAlertKey(key) {
  const k = String(key || "");
  return k.includes(":") ? k : `etenders_ie:${k}`;
}

function deepAlertsFor(key) {
  const k = deepAlertKey(key);
  return _deepAlerts.filter(a => deepAlertKey(a.tender_key) === k);
}

async function loadDeepAlerts() {
  try {
    const res = await fetch("/api/deep-alerts");
    if (!res.ok) return;
    const data = await res.json();
    _deepAlerts = data.alerts || [];
    _deepProgress = data.progress || {};
    if (window.TFMessageCenter && window.TFMessageCenter.refresh) window.TFMessageCenter.refresh();
    if (typeof renderRows === "function") renderRows();
    if ($("dashboardBody") && !$("dashboardBody").closest(".hidden")) renderPipelineBoard();
  } catch {/* alerts are optional */ }
}

// One tracked tender can carry many alerts (a date that moved five times). The card shows one line; a click opens the full list.
function deepAlertStripHtml(key) { return deepAlertStripView(deepAlertStripModel(key)); }
// One line per kind of change, its latest message: a deadline moved twelve times is "changed 12 times", not twelve rows
// (client re-test E6: "+11 more" on a card). The full history stays one click further in.
function deepAlertStripModel(key) {
  const list = deepAlertsFor(key);
  if (!list.length) return null;
  return groupDeepAlerts(list).map((g) => ({ latest: { message: g.latest.message }, all: g.all.map((a) => ({ message: a.message })) }));
}
function deepAlertStripView(groups) {
  if (!groups) return "";
  const top = groups[0];
  const times = (g) => (g.all.length > 1 ? ` <span class="deep-alert-strip__n">changed ${g.all.length} times</span>` : "");
  const others = groups.length > 1 ? ` <span class="deep-alert-strip__n">+${groups.length - 1} other change${groups.length === 2 ? "" : "s"}</span>` : "";
  const historyOf = (g) => (g.all.length > 1
    ? `<details class="deep-alert-strip__history"><summary>Earlier changes (${g.all.length - 1})</summary>${g.all.slice(0, -1).reverse().map((a) => `<div>${esc(a.message)}</div>`).join("")}</details>` : "");
  return `<details class="deep-alert-strip"><summary title="Click to see what changed">⚠ <span class="deep-alert-strip__t">${esc(top.latest.message)}</span>${times(top)}${others}</summary>`
    + `<div class="deep-alert-strip__all">${groups.map((g) => `<div><strong>${esc(g.latest.message)}</strong>${times(g)}${historyOf(g)}</div>`).join("")}</div></details>`;
}

function deepAlertChip(key) {
  return deepAlertChipHtml(deepAlertChipModel(key));
}

// The alert chip beside a tracked tender's title as data: null, or { red, tip, text }
function deepAlertChipModel(key) {
  const list = deepAlertsFor(key);
  if (!list.length) return null;
  return { red: list.some(a => a.severity === "red"), tip: list.map(a => a.message).join(" "),
    text: list.some(a => a.kind === "form_due") ? "Form due" : "Changed" };
}

function deepAlertChipHtml(m) {
  if (!m) return "";
  return `<span class="deep-alert-chip${m.red ? " deep-alert-chip--red" : ""}" title="${esc(m.tip)}">⚠ ${m.text}</span>`;
}

// A readable name for a tracked tender in an alert: never a URL, a raw "pcs:SEP564280" key or link text
// such as "View Notice" (fix plan E2).
function cleanAlertTitle(raw, key) {
  let t = String(raw || "").replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();
  if (/^(view|open|see)?\s*(notice|details|tender|opportunity|more|link)?$/i.test(t)) t = "";
  if (/^[a-z_]+:\S+$/i.test(t) || t === String(key || "")) t = "";
  if (t.length < 4) t = "";
  if (t) return t;
  const src = String(key || "").split(":")[0];
  const label = (typeof SOURCES_LABEL !== "undefined" && SOURCES_LABEL && SOURCES_LABEL[src]) || src.replace(/_/g, " ");
  return `A tracked tender${label ? " on " + label : ""}`;
}

// Re-test 23 Nov (item 13): one card listed every deadline change ("was 16/11, now 18/11 ... was 18/11, now 20/11 ...") and the
// header said "50 alerts". Alerts of one kind on one tender are now one row: the latest message, with "changed N times" opening
// the full history. Dismissing the row dismisses all of them.
function groupDeepAlerts(list) {
  const groups = new Map();
  [...(list || [])].sort((x, y) => (Number(x.id) || 0) - (Number(y.id) || 0)).forEach(a => {
    const k = `${deepAlertKey(a.tender_key)}|${a.kind || ""}`;
    const g = groups.get(k) || { latest: a, all: [], ids: [] };
    g.latest = a; g.all.push(a); if (a.id) g.ids.push(a.id);
    groups.set(k, g);
  });
  return [...groups.values()].sort((x, y) => (Number(y.latest.id) || 0) - (Number(x.latest.id) || 0));
}
function deepAlertsBannerHtml() { return deepAlertsBannerView(deepAlertsBannerModel()); }
function deepAlertsBannerModel() {
  if (!_deepAlerts.length) return null;
  const groups = groupDeepAlerts(_deepAlerts);
  const rows = groups.slice(0, 8).map(g => {
    const a = g.latest;
    const rawTitle = state.pipeline[a.tender_key]?.title || Object.values(state.pipeline).find(p => deepAlertKey(p.tender_key) === deepAlertKey(a.tender_key))?.title || a.title || "";
    const keyAttr = Object.values(state.pipeline).find(p => deepAlertKey(p.tender_key) === deepAlertKey(a.tender_key))?.tender_key || a.tender_key;
    return { key: keyAttr, title: cleanAlertTitle(rawTitle, a.tender_key), message: a.message,
      history: g.all.length > 1 ? g.all.map(x => x.message) : null, ids: g.ids.join(",") };
  });
  return { open: _deepAlertsOpen, count: groups.length, rows };
}
// Pure view (frontend/src/screens/PipelineBoard.tsx draws the same markup)
function deepAlertsBannerView(b) {
  if (!b) return "";
  const rows = b.rows.map(r => {
    const history = r.history
      ? `<details style="font-size:11.5px;margin-top:2px"><summary style="cursor:pointer">Changed ${r.history.length} times: see every change</summary>${r.history.map(x => `<div>${esc(x)}</div>`).join("")}</details>` : "";
    return `<div style="display:flex;gap:8px;align-items:flex-start;margin-bottom:4px">
      <span>⚠</span><div style="flex:1"><button type="button" class="dash-profile-link" data-deep-alert-open="${esc(r.key)}" style="font-weight:700">${esc(r.title)}</button>
      <div style="font-size:12px">${esc(r.message)}</div>${history}</div>
      ${r.ids ? `<button type="button" class="btn" style="font-size:11px;padding:1px 8px" data-deep-alert-dismiss="${r.ids}">Dismiss</button>` : ""}</div>`;
  }).join("");
  return `<details class="deep-alert-banner" id="deepAlertBanner"${b.open ? " open" : ""}><summary style="font-weight:700;cursor:pointer">Must not miss: ${b.count} alert${b.count === 1 ? "" : "s"} on tenders you are tracking</summary><div style="margin-top:6px">${rows}</div></details>`;
}
// Collapsed on every visit, like the lists under it; it stays as the reader leaves it until the page is reloaded.
let _deepAlertsOpen = false;
document.addEventListener("toggle", (e) => { if (e.target && e.target.id === "deepAlertBanner") _deepAlertsOpen = e.target.open; }, true);

document.addEventListener("click", async (e) => {
  const dis = e.target.closest?.("[data-deep-alert-dismiss]");
  if (dis) {
    const ids = String(dis.getAttribute("data-deep-alert-dismiss")).split(",").map(Number).filter(Boolean);
    try {
      for (const id of ids) await fetch("/api/deep-alerts/dismiss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      _deepAlerts = _deepAlerts.filter(a => !ids.includes(a.id));
      renderPipelineBoard();
      if (typeof renderRows === "function") renderRows();
    } catch {/* ignore */ }
    return;
  }
  const open = e.target.closest?.("[data-deep-alert-open]");
  if (open) {
    const key = open.getAttribute("data-deep-alert-open");
    const item = state.pipeline[key];
    if (item) {
      const [src, ...rest] = String(deepAlertKey(key)).split(":");
      openDeepModal({ source: src, resource_id: rest.join(":"), title: item.title });
    }
  }
});

// `existingKey` is the key a tracked tender already has (moving a card on the board): a pipeline item carries no resource id, so
// rowKey(item) would make a different, title-based key and the move would save a second card and lose the original's tag.
// After a tender is moved to another stage, light up its card in its new column so the user sees where it landed.
function highlightMovedCard(key) {
  try {
    const card = document.querySelector(`.dash-card[data-key="${CSS.escape(key)}"]`);
    if (!card) return;
    document.querySelectorAll(".dash-card--landed").forEach(c => c.classList.remove("dash-card--landed"));
    const stage = card.closest(".dash-col")?.querySelector(".dash-col__head span")?.textContent?.trim() || "";
    card.dataset.landedLabel = stage ? "Moved to " + stage : "Moved";
    card.classList.add("dash-card--landed");
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    setTimeout(() => card.classList.remove("dash-card--landed"), 4000);
  } catch (_) { /* highlighting is cosmetic */ }
}

async function trackTender(row, stage, existingKey, companyName) {
  const key = existingKey || row.tender_key || rowKey(row); // a pipeline item opened in the details panel has its key too
  const known = existingKey || row.tender_key ? state.pipeline[key] : null;
  // the score the list is showing for this row (computed now if the row was never scored), not whatever happened to be cached;
  // a card that is only being moved keeps the score it was saved with
  // (the Keyword Score: the Pipeline shows that one, with the AI deep score beside it when there is one)
  const fit = known ? { score: known.fit_score, band: known.fit_band } : (typeof getQuickFit === "function" && getQuickFit(row)) || getRowFit(row) || null;
  const body = {
    tender_key: key,
    stage,
    title: row.title || "",
    source: row.source || "",
    contracting_authority: row.contracting_authority || "",
    submission_deadline: row.submission_deadline || "",
    estimated_value: String(row.estimated_value_eur || row.estimated_value || ""),
    fit_score: fit?.score ?? null,
    fit_band: fit?.band ?? null,
    added_from: state.pipeline[key]?.added_from || (state.activeKey === key ? "open_opportunity" : "tender_search"),
    // the company it is tracked for (the one its fit was scored against), kept once set, so the Pipeline can be filtered by company (R3.6)
    company: state.pipeline[key]?.company || companyName || (typeof getActiveProfile === "function" && getActiveProfile()?.name) || "",
  };
  const res = await fetch("/api/pipeline", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) {
    state.pipeline[key] = { ...body, notes: state.pipeline[key]?.notes || "" };
    renderRows();
    renderPipelineBoard();
    highlightMovedCard(key);
    // Refresh the track panel in the details panel if this is the active tender.
    if (state.activeKey === key && window._detailRow) refreshTrackPanel(window._detailRow);
  }
}

async function untrackTender(key) {
  const removed = state.pipeline[key] ? { ...state.pipeline[key] } : null;
  const res = await fetch(`/api/pipeline/${encodeURIComponent(key)}`, { method: "DELETE" });
  if (res.ok) {
    delete state.pipeline[key];
    renderRows();
    renderPipelineBoard();
    if (state.activeKey === key && window._detailRow) refreshTrackPanel(window._detailRow);
    if (removed) showPipelineUndo(key, removed);
  }
}

// Removing a tender from the Pipeline can be undone for a few seconds (client feedback R3.7): Undo puts it back with its
// stage, notes, score, company and where it was added from.
// The "Removed … from your pipeline" notice: { title } (already shortened; "" for none). React draws it in the built app
// (PipelineUndo in frontend/src/screens/Labels.tsx); showPipelineUndo() wires the Undo button after each draw.
function pipelineUndoHtml(m) {
  return `<span>Removed${m.title ? ` <strong>${esc(m.title)}</strong>` : ""} from your pipeline</span>`
    + `<button type="button" class="pipeline-undo-toast__btn">Undo</button>`;
}

let _pipelineUndoTimer = null;
function showPipelineUndo(key, item) {
  document.getElementById("pipelineUndoToast")?.remove();
  clearTimeout(_pipelineUndoTimer);
  const el = document.createElement("div");
  el.id = "pipelineUndoToast";
  el.className = "pipeline-undo-toast";
  el.setAttribute("role", "status");
  const title = String(item.title || "").trim();
  const m = { title: title.length > 60 ? title.slice(0, 57) + "…" : title };
  if (!window.TFDraw || !window.TFDraw("pipelineUndo", el, m)) el.innerHTML = pipelineUndoHtml(m);
  el.querySelector("button").addEventListener("click", async () => {
    clearTimeout(_pipelineUndoTimer);
    el.remove();
    await restorePipelineItem(key, item);
  });
  document.body.appendChild(el);
  _pipelineUndoTimer = setTimeout(() => el.remove(), 8000);
}

async function restorePipelineItem(key, item) {
  const body = {
    tender_key: key, stage: item.stage || "watching", title: item.title || "", source: item.source || "",
    contracting_authority: item.contracting_authority || "", submission_deadline: item.submission_deadline || "",
    estimated_value: item.estimated_value || "", notes: item.notes || "", fit_score: item.fit_score ?? null,
    fit_band: item.fit_band || "", added_from: item.added_from || "", company: item.company || "",
  };
  try {
    const res = await fetch("/api/pipeline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error();
    state.pipeline[key] = { ...item };
    renderRows();
    renderPipelineBoard();
    if (state.activeKey === key && window._detailRow) refreshTrackPanel(window._detailRow);
  } catch {
    _showToast("Could not put it back. Please track it again.", "error");
  }
}

async function savePipelineNotes(key, notes) {
  state.pipeline[key].notes = notes;
  await fetch(`/api/pipeline/${encodeURIComponent(key)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notes }),
  });
}

function pipelineStageOf(key) {
  return state.pipeline[key]?.stage || null;
}

// HTML for the track/stage button used in rows and cards
function trackBtnHtml(row) {
  return trackBtnViewHtml(trackBtnModel(row));
}

// The Track button as data: { key, stage, label, color } (stage "" when not tracked)
function trackBtnModel(row) {
  let key = rowKey(row);
  let stage = pipelineStageOf(key);
  if (!stage && Array.isArray(row && row.linked_notices)) {
    // Two portal records merged into one row: a tender tracked under the other copy is still tracked (Matthewsgreen showed "+ Track").
    const other = row.linked_notices.find((l) => l && l.tender_key && pipelineStageOf(l.tender_key));
    if (other) { key = other.tender_key; stage = pipelineStageOf(key); }
  }
  return stage ? { key, stage: String(stage), label: String(STAGE_LABEL[stage]), color: String(STAGE_COLOR[stage]) } : { key, stage: "", label: "", color: "" };
}

function trackBtnViewHtml(m) {
  if (m.stage) {
    return `<button class="track-btn track-btn--active ${m.color}" data-key="${esc(m.key)}"
      title="Change stage or remove">${m.label}</button>`;
  }
  return `<button class="track-btn" data-key="${esc(m.key)}" title="Track this tender">＋ Track</button>`;
}

function watchlistBtnHtml(row) {
  return watchlistBtnViewHtml(watchlistBtnModel(row));
}

// The watchlist star as data: { key, on }
function watchlistBtnModel(row) {
  const key = rowKey(row);
  return { key, on: pipelineStageOf(key) === "watching" };
}

function watchlistBtnViewHtml(m) {
  return `<button class="watchlist-btn${m.on ? " watchlist-btn--active" : ""}" data-key="${esc(m.key)}" title="${m.on ? "Remove from watchlist" : "Add to watchlist"}">${m.on ? "★" : "☆"}</button>`;
}

// Show a popover to pick stage or remove
function showStagePopover(anchorEl, row) {
  document.querySelectorAll(".stage-popover").forEach(p => p.remove());
  const key = rowKey(row);
  const current = pipelineStageOf(key);

  const pop = document.createElement("div");
  pop.className = "stage-popover";

  if (current) {
    const removeBtn = document.createElement("button");
    removeBtn.className = "stage-popover__remove";
    removeBtn.textContent = "✕ Remove from pipeline";
    removeBtn.addEventListener("click", () => { pop.remove(); untrackTender(key); });
    pop.appendChild(removeBtn);
    const sep = document.createElement("div");
    sep.className = "stage-popover__sep";
    pop.appendChild(sep);
  }

  for (const s of PIPELINE_STAGES) {
    const btn = document.createElement("button");
    btn.className = `stage-popover__item ${STAGE_COLOR[s]}${s === current ? " stage-popover__item--active" : ""}`;
    btn.textContent = STAGE_LABEL[s];
    btn.addEventListener("click", () => { pop.remove(); trackTender(row, s); });
    pop.appendChild(btn);
  }

  document.body.appendChild(pop);
  const rect = anchorEl.getBoundingClientRect();
  pop.style.top = (rect.bottom + window.scrollY + 4) + "px";
  pop.style.left = (rect.left + window.scrollX) + "px";

  const dismiss = (e) => { if (!pop.contains(e.target) && e.target !== anchorEl) { pop.remove(); document.removeEventListener("click", dismiss, true); } };
  setTimeout(() => document.addEventListener("click", dismiss, true), 0);
}

