/* Pipeline > Grants: the grants a user saved on the Funding page, as a board by stage. Data: /api/funding/tracked.
   Grants are kept apart from tenders (own table), so they never reach tender counts, totals or tender emails. */
(function () {
  "use strict";

  const state = { items: null, stages: [], loading: false, failed: false };
  const STAGE_CLASS = { interested: "stage--watching", applying: "stage--bidding", submitted: "stage--submitted", awarded: "stage--won", not_funded: "stage--lost" };
  const DEFAULT_STAGES = [["interested", "Interested"], ["applying", "Applying"], ["submitted", "Submitted"], ["awarded", "Awarded"], ["not_funded", "Not funded"]];
  const byId = (id) => document.getElementById(id);

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function money(n) {
    if (n >= 1e6) return "£" + (n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace(/\.0$/, "") + "m";
    if (n >= 1e4) return "£" + (n / 1e3).toFixed(n % 1e3 ? 1 : 0).replace(/\.0$/, "") + "k";
    return "£" + Math.round(n).toLocaleString("en-GB");
  }

  function awardText(g) {
    if (g.min_award != null && g.max_award != null && g.min_award !== g.max_award) return money(g.min_award) + " to " + money(g.max_award);
    const one = g.max_award != null ? g.max_award : g.min_award;
    if (one != null) return (g.max_award != null && g.min_award == null ? "Up to " : g.max_award == null ? "From " : "") + money(one);
    return g.total_award != null ? "Pot " + money(g.total_award) : "";
  }

  // What the closing chip says: off (no longer listed), rolling, or a date with the days left (soon within 7 days)
  function closesModel(g) {
    if (!g.listed) return { kind: "off" };
    if (g.ongoing) return { kind: "rolling" };
    if (!g.close_date) return null;
    const d = g.days_left;
    const when = d == null ? "" : d < 0 ? " · closed" : d === 0 ? " · closes today" : " · " + d + (d === 1 ? " day left" : " days left");
    return { kind: "date", soon: d != null && d <= 7, text: "Closes " + g.close_date + when };
  }

  function closesViewHtml(c) {
    if (!c) return "";
    if (c.kind === "off") return '<span class="gb-chip gb-chip--off">No longer listed</span>';
    if (c.kind === "rolling") return '<span class="gb-chip">Rolling, no fixed deadline</span>';
    return '<span class="gb-chip' + (c.soon ? " gb-chip--soon" : "") + '">' + esc(c.text) + "</span>";
  }

  function closesHtml(g) { return closesViewHtml(closesModel(g)); }

  // One grant card, as plain data (stages: [[value, label], ...])
  function cardModel(g, stages) {
    return {
      label: String(g.label == null ? "" : g.label), name: String(g.name == null ? "" : g.name), funder: g.funder ? String(g.funder) : "",
      award: awardText(g), closes: closesModel(g), notes: String(g.notes == null ? "" : g.notes), remind: !!g.remind,
      remindOff: !["interested", "applying"].includes(g.stage), stage: g.stage,
      options: stages.map(([v, l]) => ({ value: String(v), label: String(l) })),
    };
  }

  function cardViewHtml(c) {
    const options = c.options.map((o) => '<option value="' + esc(o.value) + '"' + (c.stage === o.value ? " selected" : "") + ">" + esc(o.label) + "</option>").join("");
    return (
      '<div class="dash-card gb-card" data-label="' + esc(c.label) + '">' +
      '<div class="dash-card__top" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">' + closesViewHtml(c.closes) +
      '<button class="dash-card__remove dash-card__remove--top" data-gb-remove="' + esc(c.label) + '" aria-label="Stop tracking ' + esc(c.name) + '" title="Stop tracking this grant">×</button></div>' +
      '<div class="dash-card__title">' + esc(c.name) + "</div>" +
      (c.funder ? '<div class="dash-card__auth">' + esc(c.funder) + "</div>" : "") +
      (c.award ? '<div class="dash-card__auth">' + esc(c.award) + "</div>" : "") +
      '<textarea class="gb-notes" data-gb-notes="' + esc(c.label) + '" rows="2" maxlength="2000" placeholder="Notes: who you spoke to, what is left to do" aria-label="Notes for ' + esc(c.name) + '">' + esc(c.notes) + "</textarea>" +
      '<label class="gb-remind"><input type="checkbox" data-gb-remind="' + esc(c.label) + '"' + (c.remind ? " checked" : "") + (c.remindOff ? " disabled" : "") + "> Email me before it closes</label>" +
      '<div class="dash-card__actions"><select class="dash-card__stage-select" data-gb-stage="' + esc(c.label) + '" aria-label="Stage">' + options + "</select>" +
      '<button class="btn btn--xs" data-gb-open="' + esc(c.label) + '" title="Open this grant on the Funding page">View</button></div></div>'
    );
  }

  function cardHtml(g, stages) { return cardViewHtml(cardModel(g, stages)); }

  function visible() {
    const q = (byId("pipelineSearchInput")?.value || "").toLowerCase().trim();
    return (state.items || []).filter((g) => !q || (g.name + " " + (g.funder || "")).toLowerCase().includes(q));
  }

  function statsModel(items) {
    const soon = items.filter((g) => g.listed && !g.ongoing && g.days_left != null && g.days_left >= 0 && g.days_left <= 14 && ["interested", "applying"].includes(g.stage)).length;
    return { tracked: items.length, soon, applying: items.filter((g) => g.stage === "applying").length, awarded: items.filter((g) => g.stage === "awarded").length };
  }

  function statsViewHtml(s) {
    const stat = (n, label, cls) => '<div class="dash-stat' + (cls || "") + '"><span class="dash-stat__num">' + n + '</span><span class="dash-stat__label">' + label + "</span></div>";
    return '<div class="dash-stats">' + stat(s.tracked, "Grants tracked") + stat(s.soon, "Closing ≤14 days", " dash-stat--urgent") +
      stat(s.applying, "Applying") + stat(s.awarded, "Awarded") + "</div>";
  }

  // The whole board as plain data: loading, failed, empty, or the stats and one column per stage
  function boardModel() {
    if (state.items === null) return { kind: "loading" };
    if (state.failed) return { kind: "failed" };
    if (!state.items.length) return { kind: "empty" };
    const stages = state.stages.length ? state.stages : DEFAULT_STAGES;
    const items = visible();
    return {
      kind: "board", stats: statsModel(items),
      cols: stages.map(([v, l]) => ({ value: String(v), label: String(l), cls: STAGE_CLASS[v] || "", cards: items.filter((g) => g.stage === v).map((g) => cardModel(g, stages)) })),
    };
  }

  function boardViewHtml(m) {
    if (m.kind === "loading") return '<div class="dash-col__empty">Loading your grants…</div>';
    if (m.kind === "failed") return '<div class="dash-col__empty">Could not load your grants. Close and reopen Pipeline to try again.</div>';
    if (m.kind === "empty") {
      return '<div class="dash-section"><div class="dash-col__empty">No grants yet. On the Funding page, press <strong>Save</strong> on a grant to track it here with a stage, notes and a deadline reminder.</div>' +
        '<p><button type="button" class="btn" data-gb-funding="1">Find grants</button></p></div>';
    }
    const cols = m.cols.map((c) =>
      '<div class="dash-col" data-stage="' + esc(c.value) + '"><div class="dash-col__head ' + c.cls + '"><span>' + esc(c.label) + '</span><span class="dash-col__count">' + c.cards.length + "</span></div>" +
      '<div class="dash-col__body">' + (c.cards.map(cardViewHtml).join("") || '<div class="dash-col__empty">No grants</div>') + "</div></div>").join("");
    return statsViewHtml(m.stats) + '<div class="dash-section"><div class="dash-section__title">Grants board</div></div><div class="dash-kanban">' + cols + "</div>";
  }

  function boardHtml() {
    const m = boardModel();
    return boardViewHtml(m.kind === "loading" ? { kind: "empty" } : m);
  }

  async function load() {
    if (state.loading) return;
    state.loading = true;
    try {
      const resp = await fetch("/api/funding/tracked", { credentials: "same-origin" });
      if (!resp.ok) throw new Error("status " + resp.status);
      const data = await resp.json();
      state.items = data.items || [];
      state.stages = data.stages || [];
      state.failed = false;
    } catch (err) {
      state.failed = true;
      state.items = state.items || [];
    } finally {
      state.loading = false;
    }
    if (typeof window.renderPipelineBoard === "function") window.renderPipelineBoard();
  }

  async function patch(label, change) {
    const resp = await fetch("/api/funding/tracked/" + encodeURIComponent(label), {
      method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
    });
    if (!resp.ok) throw new Error("status " + resp.status);
  }

  const find = (label) => (state.items || []).find((x) => x.label === label);
  let shown = null;  // the element the board was last drawn into
  function redraw() { if (shown && shown.isConnected !== false) render(shown); }

  // One set of page-wide listeners: the cards are drawn again (by React or as HTML) without adding listeners to them.
  function inBoard(el) { return shown && el && typeof shown.contains === "function" && shown.contains(el); }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("change", async (e) => {
      const el = e.target;
      if (!el || !el.dataset || !inBoard(el)) return;
      if (el.dataset.gbStage != null) {
        const g = find(el.dataset.gbStage);
        if (!g) return;
        const before = g.stage;
        g.stage = el.value;
        try { await patch(g.label, { stage: g.stage }); } catch (err) { g.stage = before; }
        redraw();
      } else if (el.dataset.gbRemind != null) {
        const g = find(el.dataset.gbRemind);
        if (!g) return;
        g.remind = el.checked;
        try { await patch(g.label, { remind: g.remind }); } catch (err) { g.remind = !el.checked; el.checked = g.remind; }
      }
    });
    document.addEventListener("focusout", async (e) => {
      const el = e.target;
      if (!el || !el.dataset || el.dataset.gbNotes == null || !inBoard(el)) return;
      const g = find(el.dataset.gbNotes);
      if (!g || g.notes === el.value) return;
      const before = g.notes;
      g.notes = el.value;
      try { await patch(g.label, { notes: g.notes }); } catch (err) { g.notes = before; }
    });
    document.addEventListener("click", async (e) => {
      const el = e.target && e.target.closest ? e.target.closest("[data-gb-remove],[data-gb-open],[data-gb-funding]") : null;
      if (!el || !inBoard(el)) return;
      if (el.dataset.gbOpen != null) return openGrant(el.dataset.gbOpen);
      if (el.dataset.gbFunding != null) return openGrant("");
      const label = el.dataset.gbRemove;
      // the ✕ deleted the saved grant (its stage and notes) on one click, with no Undo (PR #155 retest)
      if (!(await confirmRemove(find(label)))) return;
      try {
        const resp = await fetch("/api/funding/save", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label, saved: false }) });
        if (!resp.ok) throw new Error("status " + resp.status);
        state.items = (state.items || []).filter((g) => g.label !== label);
        if (typeof window.renderPipelineBoard === "function") window.renderPipelineBoard();
      } catch (err) { /* the card stays */ }
    });
  }

  function removeMessage(g) {
    let name = g && g.name ? String(g.name).trim() : "";
    if (name.length > 90) name = name.slice(0, 87).trimEnd() + "…";
    return "Stop tracking " + (name ? "“" + name + "”" : "this grant") +
      "? Its stage and notes here are removed. You can save it again from Funding.";
  }
  async function confirmRemove(g) {
    const msg = removeMessage(g);
    if (typeof window.showConfirm === "function") {
      return window.showConfirm(msg, "Stop tracking grant", { okText: "Stop tracking", cancelText: "Keep it", danger: true });
    }
    return window.confirm(msg);
  }

  // Opens the Funding page on the grant (its address is /funding/<grant>); the Funding page reads the address when it opens.
  function openGrant(label) {
    try { history.replaceState(null, "", "/funding" + (label ? "/" + encodeURIComponent(label) : "")); } catch (err) { /* no history */ }
    // The menu button does the page switch and then opens Funding, which reads the address for the grant.
    const nav = byId("btnFunding");
    if (nav) nav.click();
    else if (window.TFFunding && window.TFFunding.openGrant) window.TFFunding.openGrant(label);
  }

  // Called by the Pipeline page when the Grants kind is chosen. Drawn by React (GrantsBoard.tsx) or as HTML.
  function render(body) {
    shown = body;
    const m = boardModel();
    if (!(typeof window !== "undefined" && window.TFDraw && window.TFDraw("grantsBoard", body, m))) body.innerHTML = boardViewHtml(m);
    if (m.kind === "loading") load();
  }

  const api = { cardHtml, removeMessage, closesHtml, awardText, boardHtml, boardModel, boardViewHtml, cardModel, cardViewHtml, render, load, count: () => (state.items ? state.items.length : 0), ensure: () => { if (state.items === null && !state.loading) load(); }, reset: () => { state.items = null; } };
  state.api = api;
  api._state = state;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.TFGrantsBoard = api;
})();
