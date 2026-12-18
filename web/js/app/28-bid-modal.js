// ── Bid Application Response Assistant ─────────────────────────────────────

let _bidRow = null;
let _lastProposal = null;
let _bidFitDecision = null; // the fit check shown in the pre-generation box: the draft reuses it so there is one score

function openBidModal(row) {
  const rkey = rowKey(row);
  const existing = state.tasks.find(t => t.id === "proposal-" + rkey);
  if (existing) {
    viewTask(existing.id);
    return;
  }
  _bidRow = row;
  _lastProposal = null;
  loadTenderWork(row);
  // (the company chosen for this tender before is restored below)
  // Opening another tender must not show the last tender's Answer plan, learned style or Bid plan questions.
  _lastStyleData = null;
  _willUseData = null;
  _lastBidPlanQuestions = [];
  _methodologyData = null;
  _methError = null;
  _activeMethodologyStyle = null;
  _activeVisualStyle = 'corporate';
  _ganttPhases = [];
  _ganttUnit = 'weeks';
  _ganttSvgStr = '';
  state.bidUploadedFiles = [];
  state.bidCompanyFiles = [];
  state.resolvedPlaceholders = {};

  $("bidModalTitle").textContent = "Bid Application Response Assistant";
  const subheader = $("bidModalSubheader");
  if (subheader) subheader.textContent = "All checked points below will be included to generate your bid response";
  const hint = $("bidModalHint");
  if (hint) hint.textContent = "Tender documents will be fetched automatically from the portal.";

  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = "📝 Generate Bid Response";
    btnRun.classList.remove("hidden");
  }
  $("btnReRunBidAssistant")?.classList.add("hidden");
  // bidCompanyName removed — company name comes from selected profile
  const filesInput = $("bidTenderFiles");
  if (filesInput) filesInput.value = "";
  const bidTenderText = $("bidTenderText");
  if (bidTenderText) bidTenderText.value = "";
  const fileList = $("bidFileList");
  if (fileList) fileList.innerHTML = "";

  const companyFilesInput = $("bidCompanyFiles");
  if (companyFilesInput) companyFilesInput.value = "";
  if (typeof renderBidCompanyFiles === "function") renderBidCompanyFiles();
  // The buyer documents kept for this tender (8 Dec: opened from Pipeline after logging in again, Bid response showed none)
  if (typeof window.loadBidSupportingDocs === "function") window.loadBidSupportingDocs();

  // the tender's saved choice, else its Pipeline card's company (7.4: the page said TVD, the step 1 list said AIVHUB)
  const ownCo = tenderOwnCompanyId(row);
  setBidProfile(ownCo || state.activeProfileId);
  showBidClarificationAnswers(row);
  loadCompanyProfiles();

  // Ensure all steps start collapsed (no persisted expand state)
  collapseAllBidSteps();
  
  // Reload server preferences before loading document checklist and step check states
  loadPrefsFromServer().then(() => {
    loadBidStepCheckStates();
    applyPastBidPrefs();
    restoreBidPanels();
    refreshWillUse();
    loadBidUserDocsChecklist();
    loadBidWinningBids();
  });

  showBidState(bidPlaceholderModel());
  $("bidModal").classList.remove("hidden");
  try { loadBrandKit(); } catch (e) { /* optional */ }

  // Restore saved proposal from DB if available
  fetch(`/api/proposals/latest?tender_key=${encodeURIComponent(rkey)}`)
    .then(r => r.json())
    .then(data => {
      if (!(data && data.ok && data.proposal) && _bidRow && rowKey(_bidRow) === rkey) askBiddingCompany(row);
      if (data && data.ok && data.proposal && _bidRow && rowKey(_bidRow) === rkey) {
        _lastProposal = data.proposal;
        rememberDeadlineZone(_bidRow, _lastProposal);
        if (data.proposal.methodology) _methodologyData = data.proposal.methodology;
        if (data.proposal.gantt) {
          _ganttPhases = data.proposal.gantt.phases || [];
          _ganttUnit = data.proposal.gantt.unit || 'weeks';
        }
        window._bidDraftShownAt = Date.now();
        showProposalResultInModal({ id: "proposal-" + rkey, row: row, proposal: data.proposal });
        // The draft exists and is paid for: offer "Re-run", not "Generate", and bring it into view.
        $("btnRunBidAssistant")?.classList.add("hidden");
        $("btnReRunBidAssistant")?.classList.remove("hidden");
        // N4 (live 17 Dec): no scrolling here. The draft arrives a moment after the page shows; scrolling to it moved
        // "Change" off the screen and put "Download draft · 3 credits" under a pointer already on its way to "Change".
        _showToast("Your saved draft is shown below.", "success");
      }
    })
    .catch(err => { console.warn("Could not load saved proposal:", err); if (_bidRow && rowKey(_bidRow) === rkey) askBiddingCompany(row); });
}

// N4: a click in the first moments after a saved draft appears is almost always aimed at what was on screen a moment
// before, so it must not reach a paid button (Download draft · 3 credits).
document.addEventListener("click", (e) => {
  if (!window._bidDraftShownAt || Date.now() - window._bidDraftShownAt > 900) return;
  const b = e.target && e.target.closest ? e.target.closest("#bidModal button, #bidModal a") : null;
  if (b && /\bcredits?\b/i.test(b.textContent || "")) { e.preventDefault(); e.stopPropagation(); }
}, true);

// D1 (client re-test 4 Dec): the client's original problem was a bid made as the default company without noticing. With
// more than one company, the first time a tender is opened for a bid the page asks which company is bidding; the answer is
// remembered for that tender, so it is asked once.
// TF-R4: two profiles with the same name in different capitals ("Positive Contractors Ltd" / "POSITIVE CONTRACTORS LTD")
// are one company in the lists: the one in use (keepIds), else the default, else the one with the most answers and
// documents. Company profiles marks the other so it can be renamed or deleted.
function companyNameKey(name) {
  return String(name || "").toLowerCase().replace(/\blimited\b/g, "ltd").replace(/[^a-z0-9]+/g, " ").trim();
}
function uniqueCompanyProfiles(profiles, keepIds) {
  const keep = new Set((keepIds || []).filter(Boolean).map(String));
  const weight = (p) => (keep.has(String(p.id)) ? 1e9 : 0) + (p.is_default ? 1e8 : 0) + (Number(p.answer_count) || 0) + (Number(p.document_count) || 0);
  const best = new Map();
  for (const p of profiles || []) {
    const k = companyNameKey(p.name) || "#" + p.id;
    const had = best.get(k);
    if (!had || weight(p) > weight(had)) best.set(k, p);
  }
  const chosen = new Set([...best.values()]);
  return (profiles || []).filter((p) => chosen.has(p));
}

// The "Which company is bidding?" question (Phase 3 step 9): a plain model; frontend BidExtras.tsx draws the same from it,
// and bidCompanyAskHtml is what shows when React is off. The listeners below are on the box itself.
function bidCompanyAskModel(row, profiles, current) {
  return {
    title: String((row && row.title) || "This tender"),
    profiles: (profiles || []).map((p) => ({ id: String(p.id), name: String(p.name ?? ""), isDefault: Boolean(p.is_default), checked: String(p.id) === String(current) })),
  };
}
function bidCompanyAskHtml(m) {
  return `
    <div class="bid-company-ask__card">
      <h3 id="bidCompanyAskTitle">Which company is bidding for this tender?</h3>
      <p class="bid-company-ask__tender">${esc(m.title)}</p>
      <div class="bid-company-ask__list" role="radiogroup">
        ${m.profiles.map((p) => `<label class="bid-company-ask__option"><input type="radio" name="bidCompanyAsk" value="${esc(p.id)}"${p.checked ? " checked" : ""}>
          <span>${esc(p.name)}${p.isDefault ? ' <em>(default)</em>' : ""}</span></label>`).join("")}
      </div>
      <p class="bid-company-ask__note">The bid uses this company's profile, answers and documents. You can change it later under step 1, "Bidding as".</p>
      <div class="bid-company-ask__actions"><button type="button" class="btn" data-ask-close>Not now</button> <button type="button" class="btn btn--primary" data-ask-ok>Bid as this company</button></div>
    </div>`;
}
// The buyer's answers box over the bid page: { items: [{ question, answer, source }] }
function bidClarAnswersModel(items) {
  return { items: (items || []).map((x) => ({ question: String(x.question ?? ""), answer: String(x.answer ?? ""), source: x.source ? String(x.source) : "" })) };
}
function bidClarAnswersHtml(m) {
  return `<summary>Buyer's answers this bid will use (${m.items.length})</summary><ul>${m.items.map((x) =>
      `<li><strong>${esc(x.question)}</strong><br>${esc(x.answer)}${x.source ? ` <span class="muted">(${esc(x.source)})</span>` : ""}</li>`).join("")}</ul>`;
}

function askBiddingCompany(row) {
  const key = rowKey(row);
  // preselect the company the tender is under on Pipeline, as the "Bidding as" header shows (live retest 7.4)
  const pipeCo = typeof pipelineCompanyId === "function" ? pipelineCompanyId(key) : "";
  const sel = $("bidCompanyProfileSelect")?.value;
  const current = pipeCo || (sel && sel !== "__add_new__" ? sel : "") || state.activeProfileId || "";
  const profiles = uniqueCompanyProfiles(state.companyProfiles || [], [current]);
  if (profiles.length < 2 || rememberedBidProfile(key) || document.getElementById("bidCompanyAsk")) return;
  const box = document.createElement("div");
  box.id = "bidCompanyAsk";
  box.className = "bid-company-ask";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "bidCompanyAskTitle");
  const m = bidCompanyAskModel(row, profiles, current);
  if (!(typeof window.TFDraw === "function" && window.TFDraw("bidCompanyAsk", box, m))) box.innerHTML = bidCompanyAskHtml(m);
  document.body.appendChild(box);
  const ok = box.querySelector("[data-ask-ok]");
  const choose = () => {
    const picked = box.querySelector('input[name="bidCompanyAsk"]:checked');
    if (!picked) return;
    box.remove();
    if (!_bidRow || rowKey(_bidRow) !== key) return; // another tender was opened meanwhile
    setBidProfile(picked.value);
    rememberBidProfile(key, picked.value);
    const analyse = $("analyseCompanyProfileSelect");
    if (analyse) { analyse.value = picked.value; if (typeof syncAnalyseCompanyNameInput === "function") syncAnalyseCompanyNameInput(); }
    const name = profiles.find((p) => String(p.id) === picked.value)?.name || "";
    if (name) _showToast(`Bidding as ${name}.`, "success");
  };
  ok.disabled = !box.querySelector('input[name="bidCompanyAsk"]:checked');
  box.addEventListener("change", () => { ok.disabled = false; });
  ok.addEventListener("click", choose);
  box.querySelector("[data-ask-close]").addEventListener("click", () => box.remove());
  // Esc closes the question only, not the bid page behind it
  const onEsc = (e) => {
    if (!box.isConnected) return document.removeEventListener("keydown", onEsc, true);
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    box.remove();
    document.removeEventListener("keydown", onEsc, true);
  };
  document.addEventListener("keydown", onEsc, true);
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !ok.disabled && !e.target.closest("[data-ask-close]")) { e.preventDefault(); choose(); } });
  (box.querySelector('input[name="bidCompanyAsk"]:checked') || box.querySelector('input[name="bidCompanyAsk"]'))?.focus();
}

// B6 (9 Dec): the buyer's answers to clarification questions, listed on the bid page before generating; the draft uses them.
async function showBidClarificationAnswers(row) {
  const body = $("bidModalBody");
  if (!body || !row) return;
  let box = $("bidClarAnswers");
  if (!box) {
    box = document.createElement("details");
    box.id = "bidClarAnswers";
    box.className = "bid-clar-answers";
    body.parentNode.insertBefore(box, body);
  }
  box.classList.add("hidden");
  const key = rowKey(row);
  try {
    const q = new URLSearchParams({ source: row.source || "", resource_id: String(row.resource_id || "") });
    const d = await fetch(`/api/clarification-answers?${q}`).then((r) => r.json());
    if (!_bidRow || rowKey(_bidRow) !== key) return;
    const items = (d && d.answers) || [];
    if (!items.length) return;
    const m = bidClarAnswersModel(items);
    if (!(typeof window.TFDraw === "function" && window.TFDraw("bidClarAnswers", box, m))) box.innerHTML = bidClarAnswersHtml(m);
    box.classList.remove("hidden");
  } catch (_) { /* the draft still reads them */ }
}

async function saveProposalToServer(proposalData, tenderKey) {
  if (!proposalData || !tenderKey) return;
  try {
    const res = await fetch('/api/proposals/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tender_key: tenderKey, proposal: proposalData })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) {
    console.warn("Failed to save proposal to server:", e);
    _showToast("This draft could not be saved. Download it before you leave the page.", "error");
  }
}

// ── The panel under the setup steps (Phase 3 step 9): the card shown before a run, the progress stages while the
// draft is written and the error line. A plain model; frontend BidState.tsx draws the same from it, and the HTML below
// is what shows when React is off. Its buttons carry data-bid-task, read by one page-wide listener.
const BID_STAGES = [
  "Analysing tender documents...",
  "Building submission checklist...",
  "Drafting bid response... (usually 1 to 3 minutes)",
  "Generating clarification questions...",
  "Extracting Gantt project timeline..."
];
const BID_STAGE_LOOK = {
  done: { item: "progress-stage-item stage--completed", icon: "progress-stage-icon icon--completed", mark: "✓" },
  active: { item: "progress-stage-item stage--active", icon: "progress-stage-icon icon--active", mark: "" },
  paused: { item: "progress-stage-item stage--paused", icon: "progress-stage-icon icon--paused", mark: "⏸" },
  todo: { item: "progress-stage-item", icon: "progress-stage-icon icon--pending", mark: "⬜" },
};
// Live test 18 Dec, L2: after "Generate" was confirmed the button said "Generating..." with no seconds, for 1.5 to 2.5
// minutes. It counts on from the click, as "Starting… N s" did.
function bidGeneratingLabel(task) {
  const from = (typeof _bidClickAt !== "undefined" && _bidClickAt && task && task.startTime && _bidClickAt <= task.startTime)
    ? _bidClickAt : (task && task.startTime) || Date.now();
  return `⏳ Generating… ${Math.max(0, Math.floor((Date.now() - from) / 1000))} s`;
}
function bidPlaceholderModel() { return { kind: "placeholder" }; }
function bidProgressModel(task) {
  const paused = Boolean(task.isPaused), stage = Number(task.stage) || 0;
  return {
    kind: "progress", taskId: String(task.id ?? ""), paused,
    stages: BID_STAGES.map((label, i) => ({ label, look: BID_STAGE_LOOK[i + 1 < stage ? "done" : i + 1 === stage ? (paused ? "paused" : "active") : "todo"] })),
    timer: `Time elapsed: ${(Number(task.elapsedSeconds) || 0).toFixed(1)}s${paused ? " (Paused)" : ""}`,
    message: paused ? "Generation paused. Click Resume to continue." : String(task.message ?? ""),
  };
}
function bidErrorModel(errorMsg) {
  const rate = /rate.?limit|too many requests/i.test(errorMsg || "");
  return { kind: "error", rate, title: rate ? "Rate limited by DeepSeek" : "Error", icon: rate ? "⏱️" : "❌", message: String(errorMsg ?? "") };
}
const BID_ERROR_LOOK = {
  rate: { bg: "#fffbeb", border: "#fde68a", title: "#92400e", text: "#78350f" },
  error: { bg: "#fef2f2", border: "#fecaca", title: "#b91c1c", text: "#b91c1c" },
};
const BID_PAUSE_HTML = (paused) => `<span class="pause-icon">${paused ? "▶" : "⏸"}</span> ${paused ? "Resume" : "Pause"}`;
// The label inside the bid footer's Pause/Resume and Stop buttons: kind "pause", "resume" or "stop". React draws it in
// the built app (BidLabel in frontend/src/screens/Labels.tsx).
function bidLabelHtml(kind) {
  return kind === "stop" ? `<span class="stop-sq">⏹</span> Stop Generation` : BID_PAUSE_HTML(kind === "resume");
}
function drawBidLabel(btn, kind) {
  if (!window.TFDraw || !window.TFDraw("bidLabel", btn, { kind })) btn.innerHTML = bidLabelHtml(kind);
}
function bidStateViewHtml(m) {
  if (m.kind === "progress") {
    const stages = m.stages.map(s => `<div class="${s.look.item}"><span class="${s.look.icon}">${s.look.mark}</span><span>${esc(s.label)}</span></div>`).join("");
    return `<div class="progress-stages-list"><h3 style="margin: 0 0 15px; font-size: 14px; font-weight: 700; color: #1e3a8a; display: flex; align-items: center; gap: 8px;">⚙️ Generating Bid Proposal</h3>${stages}`
      + `<div id="bidLoadingTimer" style="font-size: 13px; font-weight: 600; color: var(--primary); text-align: center; margin-top: 15px; border-top: 1px dashed var(--border); padding-top: 12px; display: flex; flex-direction: column; align-items: center; gap: 8px;">`
      + `<span id="bidLoadingTimerText">${esc(m.timer)}</span><div style="display: flex; gap: 8px; margin-top: 5px;">`
      + `<button type="button" class="btn btn--small" data-bid-task="background">Run in Background</button>`
      + `<button type="button" class="${m.paused ? "bid-btn-pause is-paused" : "bid-btn-pause"}" data-bid-task="pause" data-task-id="${esc(m.taskId)}">${BID_PAUSE_HTML(m.paused)}</button>`
      + `<button type="button" class="bid-btn-stop" data-bid-task="stop" data-task-id="${esc(m.taskId)}"><span class="stop-sq">⏹</span> Stop Generation</button>`
      + `</div></div></div><div class="shimmer-container" style="max-width: 480px;"><div class="shimmer-line"></div><div class="shimmer-line"></div><div class="shimmer-line"></div></div>`
      + `<p id="bidLoadingMsg" class="muted blink-cursor" style="text-align: center; font-size: 12px; margin-top: 10px;">${esc(m.message)}</p>`;
  }
  if (m.kind === "error") {
    const c = BID_ERROR_LOOK[m.rate ? "rate" : "error"];
    return `<div style="margin:16px 0;padding:12px 16px;background:${c.bg};border:1px solid ${c.border};border-radius:10px;display:flex;align-items:flex-start;gap:10px;">`
      + `<span style="font-size:20px;flex-shrink:0;">${m.icon}</span><div>`
      + `<div style="font-weight:700;color:${c.title};font-size:13px;margin-bottom:2px;">${esc(m.title)}</div>`
      + `<div style="color:${c.text};font-size:12px;">${esc(m.message)}</div></div></div>`;
  }
  return `<div class="bid-modal-placeholder-card" style="padding: 24px; text-align: center; background: var(--surface-2, #f8fafc); border: 1px dashed var(--border, #cbd5e1); border-radius: 12px; margin-top: 12px;">`
    + `<div style="font-size: 32px; margin-bottom: 8px;">📝</div>`
    + `<div style="font-size: 12.5px; color: var(--muted, #64748b); max-width: 480px; margin: 0 auto; line-height: 1.5;">Click <strong>Generate Bid Response</strong> to compile the checklist and draft proposal covering letter.</div></div>`;
}
// The old name, kept for anything still asking for the card's HTML
function renderBidModalPlaceholder() { return bidStateViewHtml(bidPlaceholderModel()); }
// Puts a state in #bidModalBody. A progress tick reuses the box: React draws it again; the plain HTML is changed in
// place, so a button pressed between two ticks (every 100 ms) is not swapped out under the pointer.
function showBidState(m) {
  const body = $("bidModalBody");
  if (!body) return;
  let el = body.children.length === 1 ? body.querySelector(":scope > .bid-state-view") : null;
  if (!el) {
    body.innerHTML = "";
    el = document.createElement("div");
    el.className = "bid-state-view";
    body.appendChild(el);
  }
  if (typeof window.TFDraw === "function" && window.TFDraw("bidState", el, m)) return;
  if (m.kind === "progress" && el._bidKind === "progress" && bidPatchProgress(el, m)) return;
  el.innerHTML = bidStateViewHtml(m);
  el._bidKind = m.kind;
}
function bidPatchProgress(el, m) {
  const timer = el.querySelector("#bidLoadingTimerText"), msg = el.querySelector("#bidLoadingMsg");
  const items = el.querySelectorAll(".progress-stage-item"), pause = el.querySelector('[data-bid-task="pause"]');
  if (!timer || !msg || !pause || items.length !== m.stages.length) return false;
  timer.textContent = m.timer;
  msg.textContent = m.message;
  items.forEach((item, i) => {
    const look = m.stages[i].look, icon = item.firstElementChild;
    if (item.className !== look.item) item.className = look.item;
    if (icon && icon.className !== look.icon) icon.className = look.icon;
    if (icon && icon.textContent !== look.mark) icon.textContent = look.mark;
  });
  const cls = m.paused ? "bid-btn-pause is-paused" : "bid-btn-pause";
  if (pause.className !== cls) { pause.className = cls; pause.innerHTML = BID_PAUSE_HTML(m.paused); }
  pause.dataset.taskId = m.taskId;
  return true;
}
document.addEventListener("click", (e) => {
  const b = e.target && e.target.closest ? e.target.closest(".bid-state-view [data-bid-task]") : null;
  if (!b) return;
  const what = b.dataset.bidTask;
  if (what === "background") closeBidModal();
  else if (what === "pause") togglePauseTask(b.dataset.taskId);
  else if (what === "stop") stopTask(b.dataset.taskId);
});

function openCustomBidModal() {
  _bidRow = null;
  _lastProposal = null;
  _methodologyData = null;
  _methError = null;
  _ganttPhases = [];
  _ganttUnit = 'weeks';
  _ganttSvgStr = '';
  _ganttTotalUnits = null;
  _ganttDurationStr = '';
  _ganttSubmissionDeadline = '';
  state.bidUploadedFiles = [];
  state.bidCompanyFiles = [];
  state.resolvedPlaceholders = {};

  $("bidModalTitle").textContent = "Bid on Custom Tender Opportunity";
  const hint = $("bidModalHint");
  if (hint) hint.textContent = "Please upload tender document.";

  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = "📝 Generate Bid Response";
    btnRun.classList.remove("hidden");
  }
  $("btnReRunBidAssistant")?.classList.add("hidden");

  // bidCompanyName removed — company name comes from selected profile

  const filesInput = $("bidTenderFiles");
  if (filesInput) filesInput.value = "";
  
  loadBidSupportingDocs();

  const companyFilesInput = $("bidCompanyFiles");
  if (companyFilesInput) companyFilesInput.value = "";

  if (typeof renderBidCompanyFiles === "function") renderBidCompanyFiles();

  // Release 5: a new custom tender opens with the account's default company, not the one the last bid used.
  setBidProfile(state.defaultProfileId || state.activeProfileId);

  // Ensure all steps start collapsed (no persisted expand state)
  collapseAllBidSteps();
  
  // Load profiles first, then load prefs, then load document checklist
  loadCompanyProfiles();
  
  // Reload server preferences before loading document checklist and step check states
  loadPrefsFromServer().then(() => {
    loadBidStepCheckStates();
    setTimeout(() => {
      loadBidUserDocsChecklist();
      loadBidWinningBids();
    }, 50);
  });

  showBidState(bidPlaceholderModel());
  $("bidModal").classList.remove("hidden");
}

function closeBidModal() {
  const taskId = _bidRow ? "proposal-" + rowKey(_bidRow) : null;
  const runningTask = taskId ? state.tasks.find(t => t.id === taskId && t.status === "running") : null;

  $("bidModal").classList.add("hidden");
  _bidRow = null;
  _lastProposal = null;
  _methodologyData = null;
  _methError = null;
  _ganttPhases = [];
  _ganttUnit = 'weeks';
  _ganttSvgStr = '';
  _ganttTotalUnits = null;
  _ganttDurationStr = '';
  _ganttSubmissionDeadline = '';
  state.bidUploadedFiles = [];
  state.bidCompanyFiles = [];
  state.resolvedPlaceholders = {};
  _activeModalTaskId = null;

  const profileSelect = $("bidCompanyProfileSelect");
  if (profileSelect) profileSelect.value = "";

  if (runningTask) {
    cpShowToast("Proposal generation is running in the background. Monitor it in the Active Tasks panel.", "info");
  }
}

let _activeModalTaskId = null;

function updateActiveModalProgress(task) {
  // a finished run's progress view must never be drawn over its draft (stuck on stage 5/5, live retest 17 Dec)
  if (!task || task.status === "completed" || task.status === "failed") return;
  // Sync footer action buttons state
  const footerPauseBtn = $("btnPauseBidAssistant");
  if (footerPauseBtn) {
    footerPauseBtn.disabled = false;
    if (task.isPaused) {
      footerPauseBtn.classList.add("is-paused");
      drawBidLabel(footerPauseBtn, "resume");
    } else {
      footerPauseBtn.classList.remove("is-paused");
      drawBidLabel(footerPauseBtn, "pause");
    }
  }

  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = true;
    btnRun.textContent = task.isPaused ? "Paused" : bidGeneratingLabel(task);
  }
  const btnReRun = $("btnReRunBidAssistant");
  if (btnReRun) {
    btnReRun.disabled = true;
    btnReRun.textContent = task.isPaused ? "Paused" : bidGeneratingLabel(task);
  }

  showBidState(bidProgressModel(task));
}

function togglePauseTask(taskId) {
  let task = taskId ? state.tasks.find(t => t.id === taskId) : null;
  if (!task && _activeModalTaskId) {
    task = state.tasks.find(t => t.id === _activeModalTaskId);
  }
  if (!task) {
    task = state.tasks.find(t => t.type === "proposal" && (t.status === "running" || t.isPaused));
  }
  if (!task || task.status === "failed" || task.status === "completed") return;

  if (task.isPaused) {
    task.isPaused = false;
    task.startTime = Date.now() - (task.elapsedSeconds * 1000);
    cpShowToast("Proposal generation resumed.", "info");
  } else {
    task.isPaused = true;
    cpShowToast("Proposal generation paused.", "info");
  }
  updateTasksUI();
  if (_activeModalTaskId === task.id) {
    updateActiveModalProgress(task);
  }
}
window.togglePauseTask = togglePauseTask;

function stopTask(taskId) {
  let task = taskId ? state.tasks.find(t => t.id === taskId) : null;
  if (!task && _activeModalTaskId) {
    task = state.tasks.find(t => t.id === _activeModalTaskId);
  }
  if (!task) {
    task = state.tasks.find(t => t.type === "proposal" && (t.status === "running" || t.isPaused));
  }
  if (!task) return;

  if (task.controller) {
    try { task.controller.abort(); } catch (e) {}
  }
  task.status = "failed";
  task.isPaused = false;
  task.error = "Generation stopped by user.";
  task.elapsedSeconds = (Date.now() - (task.startTime || Date.now())) / 1000;

  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = "📝 Generate Bid Response";
  }
  const btnReRun = $("btnReRunBidAssistant");
  if (btnReRun) {
    btnReRun.disabled = false;
    btnReRun.textContent = "🔄 Re-run Bid Response";
  }
  const btnPause = $("btnPauseBidAssistant");
  if (btnPause) {
    btnPause.disabled = true;
    btnPause.classList.remove("is-paused");
    drawBidLabel(btnPause, "pause");
  }
  const btnStop = $("btnStopBidAssistant");
  if (btnStop) {
    btnStop.disabled = true;
    drawBidLabel(btnStop, "stop");
  }

  if (_activeModalTaskId === task.id) {
    showModalError("Generation stopped by user.");
  }
  updateTasksUI();
}
window.stopTask = stopTask;

function showProposalResultInModal(task) {
  _lastProposal = task.proposal;
  setTimeout(() => { try { renderBidPreview(); } catch (e) { /* preview is optional */ } }, 0);
  try { applyBrandingRules(_lastProposal); if ($("bidReadinessCard")?.open) loadReadiness(false); } catch (e) { console.warn("branding rules:", e); }
  rememberDeadlineZone(_bidRow, _lastProposal);
  state.resolvedPlaceholders = {};
  if (task.proposal?.bid_response?.all_placeholders) {
    task.proposal.bid_response.all_placeholders.forEach(ph => {
      state.resolvedPlaceholders[ph.placeholder_text] = "";
    });
  }
  showBidResult(task.proposal, task.row);

  // a draft is now on screen: Re-run, as when a saved draft is opened (local re-test 17 Dec: "Generate" until a reload)
  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = "📝 Generate Bid Response";
    if (task.proposal) btnRun.classList.add("hidden");
  }
  const btnReRun = $("btnReRunBidAssistant");
  if (btnReRun) {
    btnReRun.disabled = false;
    btnReRun.textContent = "🔄 Re-run Bid Response";
    if (task.proposal) {
      btnReRun.classList.remove("hidden");
      btnReRun.onclick = () => runBidAssistant(true);
    }
  }
  const btnPause = $("btnPauseBidAssistant");
  if (btnPause) {
    btnPause.disabled = true;
    btnPause.classList.remove("is-paused");
    drawBidLabel(btnPause, "pause");
  }
  const btnStop = $("btnStopBidAssistant");
  if (btnStop) {
    btnStop.disabled = true;
    drawBidLabel(btnStop, "stop");
  }
}

function showModalError(errorMsg) {
  showBidState(bidErrorModel(errorMsg));
  const btnRun = $("btnRunBidAssistant");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = "📝 Generate Bid Response";
  }
  const btnReRun = $("btnReRunBidAssistant");
  if (btnReRun) {
    btnReRun.disabled = false;
    btnReRun.textContent = "🔄 Re-run Bid Response";
  }
  const btnPause = $("btnPauseBidAssistant");
  if (btnPause) {
    btnPause.disabled = true;
    btnPause.classList.remove("is-paused");
    drawBidLabel(btnPause, "pause");
  }
  const btnStop = $("btnStopBidAssistant");
  if (btnStop) {
    btnStop.disabled = true;
    drawBidLabel(btnStop, "stop");
  }
}

// The first click used to show nothing for ~20 s (fresh tender details, document checks), and a second click then
// said a generation was already running. Show the busy state at once and ignore a second click while starting.
let _bidStarting = false;
// Internal bid plan: how to bid, which files to prepare and what each one must meet. Free, one read of the documents.
function renderBidPlan(plan) {
  const li = (arr) => arr.map(x => `<li>${esc(x)}</li>`).join("");
  const kindIcon = { technical: "📄", commercial: "💷", form: "✍️", certificate: "🏅", insurance: "🛡️",
                     financial: "📊", references: "👥", social_value: "🌱", registration: "🔑" };
  const files = (plan.files || []).map(f => `
    <div style="padding:10px 12px;border:1px solid var(--border,#e2e8f0);border-radius:10px;background:var(--surface,#fff);">
      <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;">
        <strong>${kindIcon[f.kind] || "📎"} ${esc(f.name)}</strong>
        <span style="font-size:11px;padding:1px 8px;border-radius:99px;background:${f.mandatory ? "#fee2e2" : "#e2e8f0"};color:${f.mandatory ? "#991b1b" : "#475569"};">${f.mandatory ? "Required" : "Scored or optional"}</span>
        <span style="font-size:11.5px;color:var(--muted,#64748b);">${esc(f.who)}</span>
      </div>
      ${(f.rules || []).length ? `<ul style="margin:6px 0 0 18px;padding:0;font-size:12.5px;line-height:1.5;">${li(f.rules)}</ul>` : ""}
    </div>`).join("");
  const dates = (plan.dates || []).map(d => `
    <tr style="${d.passed ? "opacity:.55;" : ""}"><td style="padding:3px 10px 3px 0;white-space:nowrap;"><strong>${esc(d.date)}</strong></td>
    <td style="padding:3px 0;">${esc(d.event)}${d.action && !d.passed ? " ⚑" : ""}${d.note ? ` <span style="color:var(--muted,#64748b);">(${esc(d.note)})</span>` : ""}${d.passed ? " <em>(passed)</em>" : ""}</td></tr>`).join("");
  const rq = plan.requirements || {};
  const mand = (rq.mandatory || []).map(m =>
    `<li>${esc(m.requirement)}${m.evidence ? ` <span style="color:var(--muted,#64748b);">Proof: ${esc(m.evidence)}.</span>` : ""}${m.if_missed ? ` <strong>If missed: ${esc(m.if_missed)}.</strong>` : ""}</li>`).join("");
  const scoring = (rq.scoring || []).map(c =>
    `<li>${esc(c.criterion)}${c.weight != null ? ` — ${esc(c.weight)}%` : ""}${c.type ? ` (${esc(c.type)})` : ""}</li>`).join("");
  const rulings = (rq.buyer_rulings || []).map(r => `<li>${r.topic ? `<strong>${esc(r.topic)}:</strong> ` : ""}${esc(r.ruling)}</li>`).join("");
  const sect = (title, inner) => inner ? `<h4 style="margin:16px 0 6px;font-size:13.5px;">${title}</h4>${inner}` : "";
  const head = [plan.title, plan.buyer, plan.reference].filter(Boolean).map(esc).join(" · ");
  return `
    <div class="bid-plan" style="padding:14px 4px;font-size:13px;line-height:1.5;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:15px;">🗺 Bid plan</h3>
        <span style="font-size:11.5px;color:var(--muted,#64748b);">Internal. Not part of the submission.${plan._saved ? ` <button type="button" class="bpt-btn" id="btnBidPlanRebuild" title="Read the tender documents again and rebuild the plan. Ticks and notes stay with items that are unchanged.">↻ Rebuild from documents</button>` : ""}</span>
      </div>
      ${head ? `<div style="color:var(--muted,#64748b);margin-top:2px;">${head}</div>` : ""}
      ${(plan.warnings || []).length ? `<div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:#fef3c7;color:#78350f;"><ul style="margin:0 0 0 16px;padding:0;">${li(plan.warnings)}</ul></div>` : ""}
      ${plan.notice_kind === "pre_market" ? `<div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:#e0f2fe;color:#075985;"><strong>Notice, not open for bids.</strong> Nothing can be submitted yet, so there are no files to prepare.</div>` : ""}
      ${(typeof window !== "undefined" && window.BidPlanTracker) ? `<div id="bidPlanTrackTop"></div><div id="bidPlanTrack"></div>` : `
      ${sect(plan.notice_kind === "pre_market" ? "What to do" : "How to bid", `<ol style="margin:0 0 0 20px;padding:0;">${li(plan.steps || [])}</ol>`)}
      ${plan.notice_kind === "pre_market" ? "" : sect(`Files to prepare (${(plan.files || []).length})`, `<div style="display:grid;gap:8px;">${files}</div>`)}
      ${sect("Timetable", dates ? `<table style="border-collapse:collapse;font-size:12.5px;">${dates}</table><div style="font-size:11.5px;color:var(--muted,#64748b);margin-top:4px;">⚑ = you have to do something by this date.</div>` : "")}
      ${sect("Mandatory requirements", mand ? `<ul style="margin:0 0 0 18px;padding:0;">${mand}</ul>` : "")}
      ${sect("Buyer's published rulings (these override the tender text)", rulings ? `<ul style="margin:0 0 0 18px;padding:0;">${rulings}</ul>` : "")}
      ${sect("How it is scored", scoring ? `<ul style="margin:0 0 0 18px;padding:0;">${scoring}</ul>` : "")}
      ${(rq.excluded || []).length ? sect("Must not be offered", `<p style="margin:0;">${esc(rq.excluded.join(", "))}</p>`) : ""}`}
      ${(typeof window !== "undefined" && window.BidPlanTracker) && (plan.dates || []).some(d => d.action && !d.passed) ? `<div style="font-size:11.5px;color:var(--muted,#64748b);margin-top:4px;">⚑ = you have to do something by this date.</div>` : ""}
      ${plan.empty ? `<p>The documents did not state what to submit. Upload the buyer's invitation to tender or instructions and run the plan again.</p>` : ""}
      ${(plan.documents_read || []).length ? `<div style="margin-top:14px;font-size:11.5px;color:var(--muted,#64748b);">Read: ${esc(plan.documents_read.join("; "))}</div>` : ""}
    </div>`;
}

// What #bidModalBody shows for the plan, as data: the frame round the tracker (kind "plan"), the reading line, the error
// line, or the ask for tender documents. bidPlanViewHtml draws it; React draws the same (frontend/src/screens/BidPlan.tsx).
// renderBidPlan above stays for a page without the tracker script: it lists the plan without tick boxes.
function bidPlanModel(plan, saved) {
  plan = plan || {};
  return {
    kind: "plan", saved: Boolean(saved),
    head: [plan.title, plan.buyer, plan.reference].filter(Boolean).map(String).join(" · "),
    warnings: (plan.warnings || []).map(String),
    preMarket: plan.notice_kind === "pre_market",
    flagNote: (plan.dates || []).some(d => d.action && !d.passed),
    empty: Boolean(plan.empty),
    read: (plan.documents_read || []).length ? plan.documents_read.join("; ") : "",
  };
}
function bidPlanViewHtml(m) {
  if (m.kind === "loading") return `<div style="padding:24px;text-align:center;color:var(--muted,#64748b);">Reading the tender documents to build your plan. This takes up to a minute.</div>`;
  if (m.kind === "needsDocs") return `<div style="padding:18px 20px;border:1px solid #f1d9a8;background:#fdf6e6;border-radius:12px;">
           <div style="font-weight:700;margin-bottom:4px;">Add the tender documents to build the plan</div>
           <div style="color:#5b6785;margin-bottom:12px;">The portal notice for this tender is too short to plan from, and no documents could be fetched automatically. Upload the ITT or instructions (PDF, Word, Excel, TXT), or paste the text, then click Bid plan again.</div>
           <button type="button" id="btnPlanAddDocs" class="btn btn--small" style="background:#c58a1b;color:#1b1303;border:0;font-weight:700;">Add tender documents</button>
         </div>`;
  if (m.kind === "error") return `<div style="padding:16px;color:#991b1b;">${esc(m.message)} You can still generate the bid.</div>`;
  return `
    <div class="bid-plan" style="padding:14px 4px;font-size:13px;line-height:1.5;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:15px;">🗺 Bid plan</h3>
        <span style="font-size:11.5px;color:var(--muted,#64748b);">Internal. Not part of the submission.${m.saved ? ` <button type="button" class="bpt-btn" id="btnBidPlanRebuild" title="Read the tender documents again and rebuild the plan. Ticks and notes stay with items that are unchanged.">↻ Rebuild from documents</button>` : ""}</span>
      </div>
      ${m.head ? `<div style="color:var(--muted,#64748b);margin-top:2px;">${esc(m.head)}</div>` : ""}
      ${m.warnings.length ? `<div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:#fef3c7;color:#78350f;"><ul style="margin:0 0 0 16px;padding:0;">${m.warnings.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${m.preMarket ? `<div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:#e0f2fe;color:#075985;"><strong>Notice, not open for bids.</strong> Nothing can be submitted yet, so there are no files to prepare.</div>` : ""}
      <div id="bidPlanTrackTop"></div><div id="bidPlanTrack"></div>
      ${m.flagNote ? `<div style="font-size:11.5px;color:var(--muted,#64748b);margin-top:4px;">⚑ = you have to do something by this date.</div>` : ""}
      ${m.empty ? `<p>The documents did not state what to submit. Upload the buyer's invitation to tender or instructions and run the plan again.</p>` : ""}
      ${m.read ? `<div style="margin-top:14px;font-size:11.5px;color:var(--muted,#64748b);">Read: ${esc(m.read)}</div>` : ""}
    </div>`;
}
// Put a plan (or its reading / error line) in #bidModalBody. plan: the plan itself, for kind "plan".
function showBidPlan(m, plan) {
  const body = $("bidModalBody");
  if (!body) return;
  if (m.kind === "plan" && !window.BidPlanTracker) { body.innerHTML = renderBidPlan(Object.assign({}, plan, { _saved: m.saved })); return; }
  if (typeof window.TFDraw === "function" && window.TFDraw("bidPlan", body, m)) return;
  body.innerHTML = bidPlanViewHtml(m);
}
// The plan's two buttons, for every draw of it
document.addEventListener("click", (e) => {
  const t = e.target && e.target.closest ? e.target.closest("#btnBidPlanRebuild, #btnPlanAddDocs") : null;
  if (!t) return;
  if (t.id === "btnBidPlanRebuild") { runBidPlan(null, true); return; }
  const card = $("bidStepCard4");
  if (card) {
    if (card.classList.contains("is-collapsed") && typeof window.toggleBidStep === "function") window.toggleBidStep(4);
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => $("bidTenderText")?.focus(), 350);
  }
});

// Bid plan tracker (owner side): tick boxes and notes on every item, Edit on every section, and delegating items or
// sections to a team member or anyone by email. The delegate gets a private link (plan.html) and the owner can be
// emailed when they tick or add notes. Saved per tender on the server, so it is there when the bid is reopened.
let _bpt = null;
let _bptTeam = null;
function _bptHeaders() { return { "Content-Type": "application/json" }; }
async function _bptCall(method, url, body) {
  const r = await fetch(url, { method, headers: _bptHeaders(), body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(d.error || "That did not save. Try again.");
  return d;
}
function _bptLabel(id) {
  const T = window.BidPlanTracker;
  if (!_bpt || !T) return "";
  const secs = T.sections(_bpt.plan, _bpt.state);
  if (String(id).startsWith("section:")) {
    const s = secs.find(x => "section:" + x.key === id);
    return s ? `${s.title} (whole section)` : "";
  }
  for (const s of secs) { const it = s.items.find(i => i.id === id); if (it) return it.text; }
  return "";
}
async function initBidPlanTracker(plan, loaded, save) {
  const T = window.BidPlanTracker;
  if (!T || !$("bidPlanTrack")) return;
  T.injectCss();
  const key = _bidRow ? rowKey(_bidRow) : "";
  _bpt = { key, plan, state: (loaded && loaded.state) || { items: {}, sections: {} }, delegates: (loaded && loaded.delegates) || [] };
  drawBidPlanTracker();
  if (key && save) {
    try {
      const d = await _bptCall("PUT", "/api/bid-plan/tracker", { tender_key: key, title: plan.title || (_bidRow && _bidRow.title) || "", plan });
      if (_bpt && _bpt.key === key) { _bpt.state = d.state || _bpt.state; _bpt.delegates = d.delegates || []; drawBidPlanTracker(); }
    } catch (e) { console.warn("bid plan not kept:", e); }
  }
}
// The bidding company's documents on file, for the note under "Gather the forms, certificates…" (11 Dec). Read once per
// company; the plan is drawn again when they arrive. null = not known yet (no note).
let _bptDocs = { pid: "", docs: null, busy: false };
function bptCompanyDocsNote() {
  const T = window.BidPlanTracker;
  const pid = String($("bidCompanyProfileSelect")?.value || (typeof tenderCompanyId === "function" && _bidRow ? tenderCompanyId(_bidRow) : "") || state.activeProfileId || "");
  if (!T || !T.docsOnFileHtml || !pid) return null;
  if (_bptDocs.pid !== pid) _bptDocs = { pid, docs: null, busy: false };
  if (_bptDocs.docs === null) {
    if (!_bptDocs.busy) {
      _bptDocs.busy = true;
      fetch(`/api/company-profiles/${encodeURIComponent(pid)}/documents`).then(r => (r.ok ? r.json() : null)).then((d) => {
        if (_bptDocs.pid !== pid) return;
        _bptDocs.docs = d && d.ok && Array.isArray(d.documents) ? d.documents : [];
        drawBidPlanTracker();
      }).catch(() => { if (_bptDocs.pid === pid) _bptDocs.busy = false; });
    }
    return null;
  }
  const prof = (state.companyProfiles || []).find(p => String(p.id) === pid);
  const dl = _bidRow && (_bidRow.newer_deadline_elsewhere?.date || _bidRow.submission_deadline);
  const m = String(dl || "").match(/(\d{4})-(\d{2})-(\d{2})/);
  const args = [_bptDocs.docs, prof ? prof.name : "", m ? new Date(+m[1], +m[2] - 1, +m[3]) : null, new Date()];
  return T.docsOnFileText ? { ondocs: T.docsOnFileText(...args) } : T.docsOnFileHtml(...args);
}
// A document added, re-dated or deleted in the bid page is read again for the note.
function bptForgetCompanyDocs() { _bptDocs = { pid: "", docs: null, busy: false }; }
// The bar above the list: how much is done, the Delegate button and who has a link. bptTopHtml draws it; React too.
function bptTopModel() {
  const p = window.BidPlanTracker.progress(_bpt.plan, _bpt.state);
  return {
    done: p.done, total: p.total, pct: p.total ? Math.round(100 * p.done / p.total) : 0, can: Boolean(_bpt.key),
    delegates: (_bpt.delegates || []).map(d => ({
      token: String(d.token || ""), name: String(d.name || ""), email: String(d.email || ""), edit: d.role === "edit",
      parts: (d.items || []).length, seen: d.last_seen ? window.BidPlanTracker.when(d.last_seen) : "",
      notify: Boolean(d.notify_owner), link: String(d.link || ""),
    })),
  };
}
function bptTopHtml(m) {
  return `<div class="bpt-top">
        <span><strong>${m.done} of ${m.total}</strong> done</span>
        <span class="bpt-bar" aria-hidden="true"><i style="width:${m.pct}%"></i></span>
        ${m.can ? `<button type="button" class="bpt-btn bpt-btn--primary" id="btnBptDelegate">👤 Delegate…</button>` : `<span class="bpt-hint">Ticks and notes are kept once the plan belongs to a tender.</span>`}
      </div>
      ${m.delegates.length ? `<div class="bpt-dels" aria-label="Delegates">${m.delegates.map(d => `
        <div class="bpt-del" data-token="${esc(d.token)}">
          <span><strong>${esc(d.name || d.email)}</strong>${d.name ? ` <span class="bpt-hint">${esc(d.email)}</span>` : ""}
            · ${d.edit ? "can edit" : "can tick and add notes"} · ${d.parts} part${d.parts === 1 ? "" : "s"}
            · <span class="bpt-hint">${d.seen ? "opened " + esc(d.seen) : "not opened yet"}</span></span>
          <span class="bpt-sec__tools">
            <label class="bpt-hint" title="Email me when they tick an item or add a note"><input type="checkbox" data-bpt-notify ${d.notify ? "checked" : ""} /> Email me updates</label>
            <button type="button" class="bpt-btn" data-bpt-copy="${esc(d.link)}">Copy link</button>
            <button type="button" class="bpt-btn" data-bpt-remind="1">Email reminder</button>
            <button type="button" class="bpt-btn" data-bpt-remove="1">Remove</button>
          </span>
        </div>`).join("")}</div>` : ""}`;
}
// The bar's buttons: one listener each for the bar, whichever way it was drawn
function bindBptTop(top) {
  if (top._bptWired) return;
  top._bptWired = true;
  top.addEventListener("change", (e) => {
    const box = e.target.closest && e.target.closest("[data-bpt-notify]");
    const row = box && box.closest(".bpt-del");
    if (!row || !_bpt) return;
    const token = row.dataset.token;
    _bptCall("PATCH", `/api/bid-plan/tracker/delegates/${encodeURIComponent(token)}`, { notify_owner: box.checked })
      .then(() => { const d = (_bpt.delegates || []).find(x => x.token === token); if (d) d.notify_owner = box.checked; })
      .catch(err => showToast(err.message, "error"));
  });
  top.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("button");
    if (!b || !top.contains(b) || !_bpt) return;
    if (b.id === "btnBptDelegate") { openBptDelegate(null); return; }
    const row = b.closest(".bpt-del");
    if (!row) return;
    const token = row.dataset.token;
    if (b.hasAttribute("data-bpt-copy")) {
      const link = b.getAttribute("data-bpt-copy");
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => showToast("Link copied"))
        .catch(() => window.prompt("Copy the link:", link));
    } else if (b.hasAttribute("data-bpt-remind")) {
      try {
        const d = await _bptCall("POST", `/api/bid-plan/tracker/delegates/${encodeURIComponent(token)}/remind`);
        showToast(d.emailed ? "Reminder emailed" : "The email could not be sent. Copy the link and send it yourself.", d.emailed ? "success" : "error");
      } catch (err) { showToast(err.message, "error"); }
    } else if (b.hasAttribute("data-bpt-remove")) {
      const d = (_bpt.delegates || []).find(x => x.token === token) || {};
      const ok = window.showConfirm ? await window.showConfirm(`${d.name || d.email}'s link will stop working. Their ticks and notes stay on the plan.`, "Remove this delegate?", { okText: "Remove", cancelText: "Keep" }) : confirm("Remove this delegate?");
      if (!ok) return;
      try {
        await _bptCall("DELETE", `/api/bid-plan/tracker/delegates/${encodeURIComponent(token)}`);
        _bpt.delegates = (_bpt.delegates || []).filter(x => x.token !== token);
        drawBidPlanTracker();
      } catch (err) { showToast(err.message, "error"); }
    }
  });
}
// The list of sections and items (BidPlanTracker.listModel); React draws it in the built app, BidPlanTracker.render
// otherwise. Either way BidPlanTracker.wire handles its ticks and buttons and calls back here to draw again.
function drawBptList(host, opts) {
  const T = window.BidPlanTracker;
  host._bptOpts = opts;
  host._bptRedraw = () => drawBptList(host, host._bptOpts);
  if (typeof window.TFDraw === "function" && T.listModel && T.wire) {
    host._bptSecs = T.sections(opts.plan, opts.state || {});
    if (window.TFDraw("bidPlanItems", host, T.listModel(opts, { editing: host._bptEditing || null, note: host._bptNote || null }))) {
      T.wire(host);
      return;
    }
  }
  T.render(host, opts);
}
function drawBidPlanTracker() {
  const T = window.BidPlanTracker;
  const host = $("bidPlanTrack"), top = $("bidPlanTrackTop");
  if (!T || !host || !_bpt) return;
  const can = Boolean(_bpt.key);
  if (top) {
    const m = bptTopModel();
    if (!(typeof window.TFDraw === "function" && window.TFDraw("bidPlanTop", top, m))) top.innerHTML = bptTopHtml(m);
    bindBptTop(top);
  }
  const _docsNote = bptCompanyDocsNote();
  drawBptList(host, {
    plan: _bpt.plan, state: _bpt.state, delegates: _bpt.delegates || [], canEdit: can, canTick: can, owner: can,
    extra: (item, sec) => (sec === "steps" && _docsNote !== null && T.GATHER_STEP && T.GATHER_STEP.test(String(item.text || "")) ? _docsNote : null),
    onItem: async (id, patch) => {
      try {
        const d = await _bptCall("POST", "/api/bid-plan/tracker/item", Object.assign({ tender_key: _bpt.key, id }, patch));
        _bpt.state = d.state;
      } catch (err) { showToast(err.message, "error"); }
      drawBidPlanTracker();
    },
    onSection: async (key, lines) => {
      try {
        const d = await _bptCall("POST", "/api/bid-plan/tracker/section", { tender_key: _bpt.key, key, lines });
        _bpt.state = d.state;
      } catch (err) { showToast(err.message, "error"); }
      drawBidPlanTracker();
    },
    onDelegate: (what) => openBptDelegate(what),
  });
}
async function _bptTeamMembers() {
  if (_bptTeam) return _bptTeam;
  try {
    const r = await fetch("/api/team");
    const d = await r.json().catch(() => ({}));
    _bptTeam = (d && d.team && Array.isArray(d.members)) ? d.members.filter(m => m.username && m.username !== d.me) : [];
  } catch (e) { _bptTeam = []; }
  return _bptTeam;
}
// The Delegate window as data: one item or section (what), or a pick of sections (the top button)
function bptDelegateModel(what, members, secs) {
  const pickSections = !what;
  return {
    pickSections,
    kind: pickSections ? "" : (what.items[0].startsWith("section:") ? "section" : "item"),
    label: pickSections ? "" : String(what.title || _bptLabel(what.items[0]) || ""),
    sections: pickSections ? secs.map(s => ({ key: String(s.key), title: String(s.title), count: s.items.length })) : [],
    members: (members || []).map(x => String(x.username)),
  };
}
function bptDelegateHtml(m) {
  return `<div class="bpt-dlg__box" role="dialog" aria-modal="true" aria-labelledby="bptDlgTitle">
      <h3 id="bptDlgTitle">Delegate ${m.pickSections ? "part of the bid plan" : "this " + m.kind}</h3>
      ${m.pickSections ? `<div class="bpt-hint">Pick the sections they should work on.</div>
        ${m.sections.map(s => `<label class="bpt-opt"><input type="checkbox" data-sec="${esc(s.key)}" /> ${esc(s.title)} <span class="bpt-hint">(${s.count})</span></label>`).join("")}`
        : `<div style="padding:6px 8px;background:var(--surface-2,#f8fafc);border-radius:8px;">${esc(m.label)}</div>`}
      ${m.members.length ? `<label>Team member
        <select id="bptWho"><option value="">Someone else (enter their email)</option>${m.members.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("")}</select></label>` : ""}
      <label>Email<input type="email" id="bptEmail" placeholder="name@company.co.uk" autocomplete="off" /></label>
      <label>Name <span class="bpt-hint">(optional)</span><input type="text" id="bptName" maxlength="80" autocomplete="off" /></label>
      <label>What they can do</label>
      <label class="bpt-opt"><input type="radio" name="bptRole" value="contribute" checked /> Contribute: tick items and add notes</label>
      <label class="bpt-opt"><input type="radio" name="bptRole" value="edit" /> Edit: also change the text of any section</label>
      <label>Message <span class="bpt-hint">(optional, goes in the email)</span><textarea id="bptMsg" rows="3" maxlength="1500" placeholder="e.g. Please get the insurance certificates by Friday."></textarea></label>
      <label class="bpt-opt"><input type="checkbox" id="bptSend" checked /> Email them the invitation now</label>
      <label class="bpt-opt"><input type="checkbox" id="bptNotify" checked /> Email me when they tick an item or add a note</label>
      <div class="bpt-hint">They get a private link to this plan. No account is needed; you can remove the link at any time.</div>
      <div id="bptDlgErr" class="bpt-hint" style="color:#b91c1c;" role="alert"></div>
      <div class="bpt-row" style="justify-content:flex-end;margin-top:12px;">
        <button type="button" class="bpt-btn" data-x="1">Cancel</button>
        <button type="button" class="bpt-btn bpt-btn--primary" id="bptDlgGo">Delegate</button>
      </div></div>`;
}
// what: {items: [ids], title} from an item's or section's Delegate button, or null (the top button: pick sections)
async function openBptDelegate(what) {
  const T = window.BidPlanTracker;
  if (!T || !_bpt || !_bpt.key) return;
  const members = await _bptTeamMembers();
  const secs = T.sections(_bpt.plan, _bpt.state);
  const pickSections = !what;
  const m = bptDelegateModel(what, members, secs);
  const box = document.createElement("div");
  box.className = "bpt-dlg";
  if (!(typeof window.TFDraw === "function" && window.TFDraw("bptDelegate", box, m))) box.innerHTML = bptDelegateHtml(m);
  document.body.appendChild(box);
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  box.addEventListener("click", e => { if (e.target === box || e.target.hasAttribute("data-x")) close(); });
  box.querySelector("#bptWho")?.addEventListener("change", e => { const v = e.target.value; const em = box.querySelector("#bptEmail"); em.value = v; em.disabled = Boolean(v); });
  (box.querySelector("#bptWho") || box.querySelector("#bptEmail")).focus();
  box.querySelector("#bptDlgGo").addEventListener("click", async (ev) => {
    const err = box.querySelector("#bptDlgErr");
    const items = pickSections ? [...box.querySelectorAll("[data-sec]:checked")].map(c => "section:" + c.dataset.sec) : what.items;
    const email = (box.querySelector("#bptEmail").value || "").trim();
    if (!items.length) { err.textContent = "Pick at least one section."; return; }
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { err.textContent = "Enter a valid email address."; return; }
    ev.target.disabled = true;
    try {
      const d = await _bptCall("POST", "/api/bid-plan/tracker/delegates", {
        tender_key: _bpt.key, email, name: box.querySelector("#bptName").value, items, labels: items.map(_bptLabel),
        role: (box.querySelector('input[name="bptRole"]:checked') || {}).value || "contribute",
        message: box.querySelector("#bptMsg").value, send_email: box.querySelector("#bptSend").checked,
        notify_owner: box.querySelector("#bptNotify").checked });
      _bpt.delegates = d.delegates || _bpt.delegates;
      close();
      drawBidPlanTracker();
      if (box.querySelector("#bptSend").checked && !d.emailed) {
        if (window.showAlert) await window.showAlert(`The email could not be sent. Send them this link yourself:\n\n${d.link}`, "Email not sent");
      } else {
        showToast(d.emailed ? `Invitation emailed to ${email}` : "Delegated. Copy their link from the list to send it.", "success");
      }
    } catch (e2) { err.textContent = e2.message; ev.target.disabled = false; }
  });
}

let _lastBidPlanQuestions = [];
let _bidPlanBusy = false;
// On the full-page Bid response view the results sit below the setup steps; bring them into view when they appear.
function revealBidResults() {
  const el = $("bidModalBody");
  if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Release 8 (F1): readiness score, to-do list and sign-off list. Free; runs on the draft already on screen.
function _brandPrefKey() { return "tf_brand_" + (_bidRow ? rowKey(_bidRow) : ""); }
function applyBrandingRules(proposal) {
  // Buyer rules win: anonymised answers, a buyer template or set fonts switch branding off, with the reason shown.
  const rules = proposal?.branding_rules || {};
  const on = $("bidBrandingOn"), anon = $("bidAnonymiseAnswers"), sum = $("bidBrandSummary");
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(_brandPrefKey()) || "null"); } catch (e) { saved = null; }
  if (anon) anon.checked = saved ? Boolean(saved.anon) : Boolean(rules.anonymise);
  if (on && rules.auto_off && !saved) { on.checked = false; }
  else if (on && saved) { on.checked = Boolean(saved.on); }
  if (sum && rules.auto_off) sum.textContent = rules.reason || "";
  if (typeof syncBrandStep === "function") syncBrandStep();
}
// The per-bid branding choices, sent with every export so the Word file, the PDF and the submission pack agree.
// 14 Dec: a reopened draft for Clare House downloaded with the selector's AIVHUB id, and its own name came out as a
// [NEEDS INPUT] tag. An export is for the company the draft on screen was written as.
function bidExportProfileId() {
  const own = typeof proposalOnScreenCompanyId === "function" ? proposalOnScreenCompanyId() : "";
  return own || $("bidCompanyProfileSelect")?.value || "";
}
function brandExportFields() {
  return { profile_id: bidExportProfileId(), branding_enabled: $("bidBrandingOn") ? $("bidBrandingOn").checked : true,
           anonymise_answers: Boolean($("bidAnonymiseAnswers")?.checked) };
}
function rememberBrandPrefs() {
  try { localStorage.setItem(_brandPrefKey(), JSON.stringify({ on: Boolean($("bidBrandingOn")?.checked), anon: Boolean($("bidAnonymiseAnswers")?.checked) })); } catch (e) { /* private window */ }
}
$("bidBrandingOn")?.addEventListener("change", rememberBrandPrefs);
$("bidAnonymiseAnswers")?.addEventListener("change", rememberBrandPrefs);

// The readiness card's insides as a plain model: the score (or a short label when the draft cannot be scored), the to-do
// list with its Go to / Regenerate buttons, and the sign-off ticks. React (BidSetup.tsx) or the HTML below draws it.
const READINESS_SEV = { P0: "#b91c1c", P1: "#b45309", P2: "#64748b" };
function readinessModel(d) {
  return {
    limited: Boolean(d.limited), label: String(d.label ?? ""), score: String(d.score ?? ""), ready: Boolean(d.ready),
    items: (d.items || []).map(i => ({ sev: String(i.severity ?? ""), color: READINESS_SEV[i.severity] || "#64748b", text: String(i.text ?? ""),
      goto: i.goto ? String(i.goto) : "", fix: i.fix ? JSON.stringify(i.fix) : "" })),
    signoff: (d.signoff || []).map(x => ({ key: String(x.key ?? ""), text: String(x.text ?? ""), ticked: Boolean(x.ticked), by: String(x.by ?? ""), at: String(x.at ?? "") })),
  };
}
function readinessHtml(m) {
  if (m.note != null) return esc(m.note);
  const items = m.items.map(i => `<li style="margin:3px 0;"><b style="color:${i.color};">${esc(i.sev)}</b> ${esc(i.text)}`
    + (i.goto ? ` <a href="#" class="rd-goto" data-goto="${esc(i.goto)}" style="font-size:12px;">Go to ${esc(i.goto)}</a>` : "")
    + (i.fix ? ` <button type="button" class="btn btn--small rd-fix" data-fix="${esc(i.fix)}">Regenerate this</button>` : "")
    + `</li>`).join("");
  const sign = m.signoff.map(s => `<label style="display:block;margin:4px 0;"><input type="checkbox" data-signoff="${esc(s.key)}" ${s.ticked ? "checked" : ""}/> ${esc(s.text)}${s.ticked ? ` <span style="color:var(--text-muted);">(${esc(s.by)}, ${esc(s.at)})</span>` : ""}</label>`).join("");
  const head = m.limited
    ? `<div style="font-weight:600;">${esc(m.label)}</div>`
    : `<div style="font-size:22px;font-weight:700;">${esc(m.score)}<span style="font-size:13px;font-weight:400;"> / 100 readiness</span></div>
       <div style="color:var(--text-muted);margin-bottom:6px;">A readiness check, not a prediction of the evaluators' marks.</div>`;
  return `${head}
    <h4 style="margin:10px 0 4px;">To do, most marks first</h4>${items ? `<ul style="margin:0;padding-left:18px;">${items}</ul>` : "<div>Nothing open.</div>"}
    <h4 style="margin:10px 0 4px;">Sign-off before the final export</h4>${sign}
    <div style="margin-top:6px;color:var(--text-muted);">${m.ready ? "Ready for the final export." : "The final export unlocks when nothing is open and every box above is ticked."}</div>`;
}
function renderReadiness(d) { return readinessHtml(readinessModel(d)); }
// Release 10: scroll to the part of the draft a to-do item names ("Question 4", "Social value").
function gotoBidSection(label) {
  const body = $("bidModalBody");
  if (!body || !label) return;
  if (/^things to confirm$/i.test(String(label).trim())) { _scrollToTodoCard(); return; }
  const q = /^question\s+(.+)$/i.exec(label);
  const wants = [label.toLowerCase()].concat(q ? ["q" + q[1].toLowerCase(), "question " + q[1].toLowerCase()] : []);
  const heads = [...body.querySelectorAll("h1,h2,h3,h4,h5,summary,.bid-section-title,.proposal-section-title,strong")];
  const hit = heads.find(h => { const t = (h.textContent || "").trim().toLowerCase(); return t.length < 140 && wants.some(w => t.startsWith(w) || t.includes(w + ":") || t.includes(w + " -")); })
    || heads.find(h => { const t = (h.textContent || "").trim().toLowerCase(); return t.length < 140 && wants.some(w => t.includes(w)); });
  if (!hit) { showToastError("Could not find that part on the page. Look for " + label + " in the draft."); return; }
  hit.scrollIntoView({ behavior: "smooth", block: "center" });
  // React's headings are not marked (it would draw the result again); the draft texts are this code's own
  if (bidIsReact() && !hit.closest(".draft-box, .bid-advice-slot")) return;
  const old = hit.style.background; hit.style.background = "#fef3c7";
  setTimeout(() => { hit.style.background = old; }, 2500);
}
// Release 10: write one failed or cut-off answer or section again, without a full run and without credits.
async function regenerateBidPart(btn, fix, gate) {
  if (!_lastProposal?.bid_response || btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Writing it again...";
  try {
    const res = await fetch("/api/bid-regenerate-section", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fix, dissection: _lastProposal.dissection || {}, tender: _bidRow || {},
                             profile_id: $("bidCompanyProfileSelect")?.value || "" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "It still could not be written. Try again in a minute.");
    const r = _lastProposal.bid_response;
    if (fix.question_number) {
      const q = (r.itt_question_responses || []).find(x => String(x.question_number).toLowerCase() === String(fix.question_number).toLowerCase());
      if (q && data.answer) Object.assign(q, data.answer);
    } else if (fix.section) {
      r[fix.section] = { ...(r[fix.section] || {}), content: data.content };
    }
    showBidResult(_lastProposal, _bidRow);
    await loadReadiness(gate);
  } catch (e) {
    showToastError(e.message || "It could not be written again.");
    btn.disabled = false; btn.textContent = label;
  }
}
async function loadReadiness(gate = false) {
  const out = $("bidReadinessOut");
  if (!out) return;
  if (!_lastProposal?.bid_response) { bidDraw("bidReadiness", out, { note: "Generate the bid first. The score is worked out from the draft." }, readinessHtml); return; }
  try {
    const res = await fetch("/api/bid-readiness", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bid_response: _lastProposal.bid_response, dissection: _lastProposal.dissection || {},
        tender_closed: Boolean(_lastProposal.tender_closed), bid_key: _bidRow ? rowKey(_bidRow) : "", gate })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "Could not work out the score.");
    _readinessGate = gate;
    bidDraw("bidReadiness", out, readinessModel(data.readiness), readinessHtml);
  } catch (e) { bidDraw("bidReadiness", out, { note: e.message || "Could not work out the score." }, readinessHtml); }
}
let _readinessGate = false;
document.addEventListener("click", (e) => {
  const t = e.target && e.target.closest ? e.target : null;
  const go = t && t.closest("#bidReadinessOut a.rd-goto");
  if (go) { e.preventDefault(); gotoBidSection(go.dataset.goto); return; }
  const fix = t && t.closest("#bidReadinessOut button.rd-fix");
  if (fix) regenerateBidPart(fix, JSON.parse(fix.dataset.fix), _readinessGate);
});
document.addEventListener("change", async (e) => {
  const cb = e.target && e.target.closest ? e.target.closest("#bidReadinessOut input[data-signoff]") : null;
  if (!cb) return;
  await fetch("/api/bid-signoff", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bid_key: rowKey(_bidRow), item_key: cb.dataset.signoff, ticked: cb.checked }) });
  loadReadiness(_readinessGate);
});
$("bidReadinessCard")?.addEventListener("toggle", e => { if (e.target.open) loadReadiness(false); });
$("btnRefreshReadiness")?.addEventListener("click", () => loadReadiness(false));

// Release 8 (F2): "What TenderFlow learned" and the answer plan. Free; reads the user's own past bids.
// Release 12: shown as two tabs of the preview beside the steps, laid out as in the per-bid branding prototype.
function outcomeBadgeModel(o) {
  const k = o === "won" ? "won" : o === "lost" ? "lost" : "pend";
  return { k, label: k === "won" ? "Won" : k === "lost" ? "Lost" : "Outcome pending" };
}
function outcomeBadgeHtml(b) { return `<span class="bid-badge ${b.k}">${b.label}</span>`; }
function _outcomeBadge(o) { return outcomeBadgeHtml(outcomeBadgeModel(o)); }
// "What TenderFlow learned" and the answer plan as plain models; React (frontend BidSetup.tsx) or the HTML below draws
// them, in the "What TenderFlow learned and the answer plan" card and in two tabs of the preview beside the steps.
function learnedModel(d) {
  const p = (d && d.profile) || {};
  if (!p.learned) return { learned: false, off: Boolean(d && d.mode === "off") };
  const bids = d.bids || [];
  return {
    learned: true, count: bids.length, titles: bids.map(b => String(b.title ?? "")).join("; "), advice: d.advice ? String(d.advice) : "",
    stats: [[p.words_per_sentence, "words per sentence on average"], [p.figures_per_100, "figures per 100 words"],
      [p.tables + " of " + p.answers, "answers use a table"], [p.subheadings, "sub-headings per answer"],
      [p.words_per_answer, "words per answer on average"], [p.opens_direct ? "Yes" : "No", "opens each answer with a direct summary"]]
      .map(([v, l]) => ({ value: String(v), label: l })),
    brief: String(d.style_brief || ""),
  };
}
function learnedHtml(m) {
  if (!m.learned) {
    return `<div class="bid-preview__empty">${m.off ? "Learning from past bids is switched off for this bid."
      : "Choose or upload a past bid in step 5 to see what TenderFlow learns from it. A bid needs some answer text to learn from."}</div>`;
  }
  return `<p class="bid-pv-muted">Learned from ${m.count} bid${m.count === 1 ? "" : "s"}: ${esc(m.titles)}.</p>`
    + (m.advice ? `<p class="bid-pv-warn" role="note" style="margin:6px 0 10px;padding:8px 10px;border-radius:6px;background:#fef3c7;color:#78350f;font-size:12.5px;max-width:70ch;">${esc(m.advice)}</p>` : "")
    + `<div class="bid-stats">${m.stats.map(x => `<div class="bid-stat"><strong>${esc(x.value)}</strong><span>${esc(x.label)}</span></div>`).join("")}</div>`
    + `<h3 class="bid-pv-h">Style brief added to the drafting prompt</h3><p style="margin:0;max-width:70ch;">${esc(m.brief)}</p>`
    + `<h3 class="bid-pv-h">Fact guard</h3>`
    + `<p style="margin:0;max-width:70ch;">Money, percentages, dates, years, accreditations, counts and other organisations' names from old bids come back as <span class="bid-cf">[CONFIRM]</span>. The old buyer's name becomes "[the buyer]".</p>`;
}
function planModel(d) {
  const plan = (d && d.plan) || [];
  if (!plan.length) return { rows: [] };
  return {
    learned: Boolean(d.profile && d.profile.learned), bySections: d.plan_source === "sections",
    rows: plan.map(r => ({
      number: String(r.number ?? ""), question: String(r.question ?? ""), weight: r.weight_pct == null ? "" : String(r.weight_pct) + "%",
      words: String(r.words || ""), limit: r.limit ? String(r.limit) : "", subheadings: String(r.subheadings ?? ""),
      reuse: r.reusable ? `From ${r.reusable.source_bid}, ${r.reusable.source_question}. ${String(r.reusable.facts_to_confirm)} fact(s) to confirm.` : "",
    })),
  };
}
function planHtml(m) {
  if (!m.rows.length) return `<div class="bid-preview__empty">Build the Bid plan first so TenderFlow has the buyer's questions, then open this tab again.</div>`;
  const rows = m.rows.map(r => `<tr><td class="n">${esc(r.number)}</td><td>${esc(r.question)}</td><td class="n">${esc(r.weight)}</td>`
    + `<td class="n">${esc(r.words)}${r.limit ? `<small style="display:block;color:var(--muted,#64748b)">limit ${esc(r.limit)}</small>` : ""}</td><td>${esc(r.subheadings)}</td>`
    + `<td>${r.reuse ? `<span class="bid-badge won">1 paragraph</span><small>${esc(r.reuse)}</small>` : `<span class="bid-pv-muted">-</span>`}</td></tr>`).join("");
  const noQ = m.bySections ? `<div class="bid-pv-warn" role="alert"><b>We found no numbered questions - check the documents.</b> If the buyer's questionnaire is a separate file, upload it in step 6 before you spend credits.</div>` : "";
  return `${noQ}<p class="bid-pv-muted">${m.bySections ? "The buyer's documents list no questions, so this is the plan for the sections TenderFlow will write. Upload the questionnaire in step 6 if there is one." : "The buyer's questions and order stay exactly as issued."} ${m.learned ? "Sub-headings follow the learned style." : "Standard sub-headings, because no past bid is in use."}</p>`
    + `<div class="bid-tblwrap"><table class="bid-plan"><thead><tr><th>${m.bySections ? "#" : "Q"}</th><th>${m.bySections ? "Section" : "Question"}</th><th>Weight</th><th>Words</th><th>Sub-headings</th><th>Reusable text</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
// One box's worth: the card shows both with a heading between; a preview tab shows one; or a line (an error, "Working it out...")
function pastPanelModel(d, part) {
  if (d && d.error) return { part: "note", note: String(d.error), plain: part === "both" };
  return { part, learned: part === "plan" ? null : learnedModel(d), plan: part === "learned" ? null : planModel(d) };
}
function pastPanelHtml(m) {
  if (m.part === "note") return m.plain ? esc(m.note) : `<div class="bid-preview__empty">${esc(m.note)}</div>`;
  if (m.part === "learned") return learnedHtml(m.learned);
  if (m.part === "plan") return planHtml(m.plan);
  return learnedHtml(m.learned) + `<h4 style="margin:12px 0 4px;">Answer plan</h4>` + planHtml(m.plan);
}
function renderLearnedHtml(d) { return learnedHtml(learnedModel(d)); }
function renderPlanHtml(d) { return planHtml(planModel(d)); }
function renderStylePreview(d) { return pastPanelHtml(pastPanelModel(d, "both")); }
// The preview body also holds the draft page (old code), so the tabs draw into a box of their own inside it
function drawPreviewPanel(body, m) {
  let box = body.children.length === 1 ? body.querySelector(":scope > .bid-pv-panel") : null;
  if (!box) { body.innerHTML = ""; box = document.createElement("div"); box.className = "bid-pv-panel"; body.appendChild(box); }
  bidDraw("bidPastPanel", box, m, pastPanelHtml);
}
let _lastStyleData = null;
let _willUseData = null;   // the same endpoint without questions, read for the "Will use" list in step 5
let _styleLoading = false;
async function loadStylePreview() {
  const out = $("bidStyleOut");
  if (!$("bidStepCheck5")?.checked) {
    _lastStyleData = { mode: "off", profile: {}, bids: [], plan: [] };
    bidDraw("bidPastPanel", out, pastPanelModel(_lastStyleData, "both"), pastPanelHtml);
    renderBidPreview();
    return;
  }
  if (_styleLoading) return;
  _styleLoading = true;
  const ids = typeof getSelectedWinningBidIds === "function" ? getSelectedWinningBidIds() : [];
  const fromDraft = (_lastProposal?.bid_response?.itt_question_responses || [])
    .filter(q => q && q.question_number).map(q => ({ number: String(q.question_number), question_text: String(q.question_text || "") }));
  const questions = _lastBidPlanQuestions.length ? _lastBidPlanQuestions
    : ((_lastProposal?.dissection?.itt_questions || []).length ? _lastProposal.dissection.itt_questions : fromDraft);
  try {
    const res = await fetch("/api/bid-style-preview", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender: _bidRow || {}, profile_id: $("bidCompanyProfileSelect")?.value || "",
        past_bids_mode: $("bidPastBidsMode")?.value || "", winning_bid_ids: ids, questions })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "Could not read your past bids.");
    _lastStyleData = data;
  } catch (e) {
    _lastStyleData = { error: e.message || "Could not read your past bids." };
  } finally { _styleLoading = false; }
  bidDraw("bidPastPanel", out, pastPanelModel(_lastStyleData, "both"), pastPanelHtml);
  renderBidPreview();
}
$("bidStyleCard")?.addEventListener("toggle", e => { if (e.target.open) loadStylePreview(); });

// Release 11/12: the preview beside the steps. "Draft preview" renders one page of the draft already made, in Word styling
// with the brand kit as it will be applied, and updates as the branding settings change. Before a draft exists it shows an
// empty page in the same styling, so the branding switch can be judged first. No credits: nothing is generated.
let _previewTab = "draft";
let _brandKitCache = null;
function _previewBrand() {
  const kit = _brandKitCache;
  const anon = Boolean($("bidAnonymiseAnswers")?.checked);
  const on = Boolean($("bidBrandingOn")?.checked) && Boolean(kit);
  return { kit, anon, on, branded: on && !anon };
}
function _initials(name) {
  const w = String(name || "").replace(/\b(?:ltd|limited|plc|llp|inc|cic)\b\.?/gi, "").trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w.slice(0, 3).map(x => x[0]).join("") : (w[0] || "").slice(0, 3)).toUpperCase() || "LOGO";
}
function _bidCompanyName() {
  const fromDraft = _lastProposal && (_lastProposal.bid_company || _lastProposal.company);
  if (fromDraft) return String(fromDraft).trim();
  const sel = $("bidCompanyProfileSelect");
  const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
  return opt ? String(opt.textContent || "").replace(/\s*\((?:default)\)\s*$/i, "").trim() : "";
}
function _sourceForQuestion(num) {
  const rows = (_lastStyleData && _lastStyleData.plan) || [];
  const r = rows.find(x => x && x.reusable && String(x.number) === String(num));
  return r ? `Reused from: ${r.reusable.source_bid}, ${r.reusable.source_question}.` : "";
}
// Paragraphs, headings, lists and tables for the preview page (the draft view shows the text as written; the page should
// look like the Word file). Inline bold, italics and [placeholders] go through renderFormattedMarkdownHtml.
function _previewMarkdown(text) {
  const inline = t => _inlineMarkdown(String(t || "").trim());
  const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
  const out = [];
  String(text || "").replace(/\r\n?/g, "\n").split(/\n\s*\n/).forEach(block => {
    const lines = block.split("\n").filter(l => l.trim());
    if (!lines.length) return;
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      const h = /^\s*(#{1,6})\s+(.*)$/.exec(l);
      if (h) { out.push(h[1].length <= 2 ? `<h3>${inline(h[2])}</h3>` : `<h4>${inline(h[2])}</h4>`); i++; continue; }
      if (/^\s*\|/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        const body = rows.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
        const hasHead = rows.length > 1 && /^\s*\|?\s*:?-{2,}/.test(rows[1]);
        const head = hasHead ? `<thead><tr>${cells(body[0]).map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead>` : "";
        const trs = (hasHead ? body.slice(1) : body).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("");
        out.push(`<table>${head}<tbody>${trs}</tbody></table>`);
        continue;
      }
      const li = /^\s*(?:[-*•]|\d+[.)])\s+/;
      if (li.test(l)) {
        const ordered = /^\s*\d/.test(l);
        const items = [];
        while (i < lines.length && li.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(li, ""))}</li>`);
        out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
        continue;
      }
      const para = [];
      while (i < lines.length && !/^\s*(#{1,6}\s|\||(?:[-*•]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++].trim());
      out.push(`<p>${inline(para.join(" "))}</p>`);
    }
  });
  return out.join("");
}
function renderBidPreview() {
  const body = $("bidPreviewBody");
  if (!body) return;
  document.querySelectorAll(".bid-preview__tab").forEach(b => {
    const on = b.dataset.pv === _previewTab;
    b.classList.toggle("is-active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const pastOn = Boolean($("bidStepCheck5")?.checked);
  if (_previewTab !== "draft") {
    if (!pastOn) { drawPreviewPanel(body, { part: "note", note: "Learning from past bids is switched off for this bid. Switch on step 5 to use them." }); return; }
    if (!_lastStyleData) { drawPreviewPanel(body, { part: "note", note: "Working it out..." }); loadStylePreview(); return; }
    drawPreviewPanel(body, pastPanelModel(_lastStyleData, _previewTab === "learned" ? "learned" : "plan"));
    return;
  }
  const m = bidPreviewPageModel();
  // the draft text is formatted here and changed in place (reused paragraphs are boxed), so React draws the page and
  // leaves its body to this code when a draft exists
  if (!(typeof window.TFDraw === "function" && window.TFDraw("bidPreviewPage", body, m))) body.innerHTML = bidPreviewPageHtml(m);
  const pb = body.querySelector(".bid-paper__body");
  if (m.draft && pb) pb.innerHTML = m.draft.html;
  const reused = m.draft && pb ? markReusedParagraphs(pb, _sourceForQuestion(m.draft.number)) : 0;
  // the source line needs the answer plan; it is free to read and is re-read only when the past-bid choice changes
  if (reused && pastOn && !_lastStyleData) loadStylePreview();
  m.notes = bidPreviewNotes(m, pastOn, reused);
  const cv = $("bidPreviewCallouts");
  if (cv && !(typeof window.TFDraw === "function" && window.TFDraw("bidPreviewCallouts", cv, m.notes))) cv.innerHTML = bidPreviewCalloutsHtml(m.notes);
}
// The draft page in the preview (Phase 3 step 9): a plain model; frontend BidExtras.tsx draws the same from it, and the
// HTML below is what shows when React is off. draft.html is the first answer, formatted by _previewMarkdown.
function bidPreviewPageModel() {
  const r = _lastProposal && _lastProposal.bid_response;
  const first = r && ((r.itt_question_responses || []).find(q => q && String(q.response || "").trim())
    || (r.cover_letter && r.cover_letter.content ? { question_number: "", question_text: "Covering letter", response: r.cover_letter.content } : null));
  const b = _previewBrand();
  const kit = b.kit || {};
  const company = _bidCompanyName();
  const tender = String((_bidRow && (_bidRow.title || _bidRow.name)) || "Tender response").slice(0, 70);
  const ref = String((_bidRow && (_bidRow.reference || _bidRow.notice_id || _bidRow.ref)) || "").slice(0, 30);
  const m = {
    branded: b.branded, anon: b.anon, hasKit: Boolean(b.kit), company,
    tenderLabel: tender + (ref ? " · " + ref : ""),
    logo: kit.logo ? String(kit.logo) : "", initials: _initials(company), showMark: Boolean(kit.has_logo || kit.logo),
    footer: b.branded ? String(kit.footer_text || company) : "",
    font: String(b.branded && kit.font ? kit.font : "Calibri").replace(/['"\;<>]/g, ""),
    brandColor: b.branded && kit.color ? "#" + String(kit.color).replace(/[^0-9A-Fa-f]/g, "").slice(0, 6) : "#1B1F24",
    draft: null, ghost: null, notes: [],
  };
  if (first) {
    const raw = typeof applyPlaceholders === "function" ? applyPlaceholders(String(first.response || "")) : String(first.response || "");
    // about one page: cut at a paragraph break near 420 words
    const paras = raw.split(/\n\s*\n/);
    let text = "", n = 0;
    for (const p of paras) { const w = p.split(/\s+/).length; if (n && n + w > 420) { text += "\n\n..."; break; } text += (text ? "\n\n" : "") + p; n += w; }
    m.draft = {
      number: first.question_number,
      title: (first.question_number ? String(first.question_number) + ". " : "") + String(first.question_text || "").slice(0, 200),
    };
    m.draft.html = `<h3>${esc(m.draft.title)}</h3>${_previewMarkdown(text)}`;
  } else {
    const q = (_lastBidPlanQuestions || [])[0] || {};
    const qn = q.number || q.question_number || "1";
    const qt = q.question || q.question_text || q.text || "Your first answer";
    m.ghost = { title: `${String(qn)}. ${String(qt).slice(0, 160)}` };
  }
  return m;
}
function bidPreviewNotes(m, pastOn, reused) {
  const notes = [];
  if (m.branded) notes.push("Branding on: logo in the header, headings and table headers in your brand colour, company footer.");
  else if (m.anon) notes.push("Anonymised: no name or logo in the answers, because the buyer asked for it. The cover page keeps them.");
  else if (m.hasKit) notes.push("Branding off for this bid: plain styles, no logo. The profile's brand kit is unchanged.");
  else notes.push("No brand kit yet: add your logo, colour and footer once in Company profiles → Brand kit.");
  const prof = (_lastStyleData && _lastStyleData.profile) || (_willUseData && _willUseData.profile);
  if (!pastOn) notes.push("Past bids off: TenderFlow's standard style.");
  else if (prof && prof.learned) notes.push(`Answers follow the style learned from your past bids: about ${String(prof.words_per_sentence)} words per sentence and ${String(prof.subheadings)} sub-headings per answer.`);
  else notes.push("No past bid with answer text chosen yet, so TenderFlow uses its standard style.");
  if (reused) notes.push("Reused text is boxed, shows its source, and every fact from the old bid is a [CONFIRM] tag. Click a tag to confirm it.");
  notes.push(m.draft ? "One page of the draft; the Word file has all of it. The preview uses no credits." : "Nothing is generated here and no credits are used.");
  return notes;
}
function bidPreviewCalloutsHtml(notes) {
  return notes.map((t, i) => `<div class="bid-callout"><b>${i + 1}</b><span>${esc(t)}</span></div>`).join("");
}
function bidPreviewPageHtml(m) {
  const tenderLabel = esc(m.tenderLabel);
  const mark = m.logo ? `<img src="${esc(m.logo)}" alt="" />` : `<i>${esc(m.initials)}</i>`;
  const head = m.branded
    ? `<div class="bid-paper__head"><span class="bid-paper__lg">${m.showMark ? mark : ""}${esc(m.company)}</span><span>${tenderLabel}</span></div>`
    : `<div class="bid-paper__head"><span>${m.anon ? "Bidder reference: [assigned by portal]" : "Tender response"}</span><span>${tenderLabel}</span></div>`;
  const foot = `<div class="bid-paper__foot"><span>${esc(m.footer)}</span><span>Page 1</span></div>`;
  const inner = m.draft ? "" : `<h3>${esc(m.ghost.title)}</h3>
      <p class="bid-paper__ghost">Your answer appears here after you generate. Switch branding on or off to see how the Word file will look.</p>
      <div class="bid-paper__lines"><i></i><i></i><i style="width:72%"></i></div>
      <h4>How we will measure and report</h4>
      <table><thead><tr><th>Check</th><th>When</th><th>Reported to</th></tr></thead><tbody><tr><td><i></i></td><td><i></i></td><td><i></i></td></tr><tr><td><i></i></td><td><i></i></td><td><i></i></td></tr></tbody></table>`;
  return `<div class="bid-paperwrap"><article class="bid-paper${m.branded ? " branded" : ""}" style="--brand:${m.brandColor}; font-family:'${esc(m.font)}', Calibri, Carlito, 'Segoe UI', sans-serif;">${head}<div class="bid-paper__body">${inner}</div>${foot}</article></div><div class="bid-callouts" id="bidPreviewCallouts"></div>`;
}
document.querySelectorAll(".bid-preview__tab").forEach(b => b.addEventListener("click", () => {
  _previewTab = b.dataset.pv || "draft";
  renderBidPreview();
}));
["bidBrandingOn", "bidAnonymiseAnswers"].forEach(id => $(id)?.addEventListener("change", () => { syncBrandStep(); renderBidPreview(); }));
["bidStepCheck5", "bidPastBidsMode"].forEach(id => $(id)?.addEventListener("change", () => { _lastStyleData = null; renderBidPreview(); }));
$("btnRefreshStyle")?.addEventListener("click", loadStylePreview);

// Step 4: the switch shows or hides the kit card; the anonymised notice shows when the buyer asks for it.
function syncBrandStep() {
  const on = $("bidBrandingOn"), anon = $("bidAnonymiseAnswers");
  const card = $("bidBrandKitInfo"), note = $("bidAnonNote");
  if (card) card.hidden = !(on && on.checked);
  if (note) note.hidden = !(anon && anon.checked);
}

async function runBidPlan(ev, rebuild = false) {
  if (_bidPlanBusy) return;
  const btn = $("btnBidPlan");
  // A plan built before (with its ticks, notes and delegates) opens at once; "Rebuild from documents" reads them again.
  if (!rebuild && _bidRow && window.BidPlanTracker) {
    try {
      const r = await fetch(`/api/bid-plan/tracker?tender_key=${encodeURIComponent(rowKey(_bidRow))}`);
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok && d.plan) {
        _lastBidPlanQuestions = Array.isArray(d.plan.questions) ? d.plan.questions : [];
        showBidPlan(bidPlanModel(d.plan, true), d.plan);
        initBidPlanTracker(d.plan, d, false);
        revealBidResults();
        return;
      }
    } catch (e) { /* build it below */ }
  }
  const pastedText = $("bidTenderText")?.value?.trim() || "";
  const files = [...(state.bidUploadedFiles || [])];
  if (!_bidRow && !files.length && !pastedText) {
    await showAlert("Upload the tender documents or paste the tender text first, then build the plan.");
    return;
  }
  _bidPlanBusy = true;
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Reading the tender…"; }
  showBidPlan({ kind: "loading" });
  revealBidResults();
  try {
    const res = await fetch("/api/bid-plan", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender: _bidRow || {}, files, text: pastedText })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "The plan could not be built.");
    _lastBidPlanQuestions = Array.isArray(data.plan?.questions) ? data.plan.questions : [];
    _lastStyleData = null;   // the Answer plan tab reads the new questions next time (release 12)
    showBidPlan(bidPlanModel(data.plan, Boolean(_bidRow)), data.plan);
    try { initBidPlanTracker(data.plan, null, true); } catch (e) { console.warn("bid plan tracker:", e); }
    revealBidResults();
  } catch (e) {
    const needsDocs = /not enough tender text/i.test(e.message || "");
    showBidPlan(needsDocs ? { kind: "needsDocs" } : { kind: "error", message: String(e.message || "The plan could not be built.") });
    revealBidResults();
  } finally {
    _bidPlanBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

