// ── Tender Analysis ──────────────────────────────────────────────────────

// ── The workspace's waiting, error and placeholder states (Phase 3 step 12) ──
// Each is drawn from a plain model by React (src/screens/WsStates.tsx) in the built app, or by the HTML view here.
// A loading view: { lines, layout: "column" | "center", textId, text, steps: null | [{ text, done }], timerId, timer,
// background }. Its timer and message are drawn again on each tick (tickWsLoading), so nothing React drew is patched
// in place; without React only the two text lines change, as before.
function wsStepsHtml(steps) {
  return steps.map(s => s.done ? `<div style="color:#166534">✓ ${esc(s.text)}</div>` : `<div class="blink-cursor">⏳ ${esc(s.text)}…</div>`).join("");
}
function wsLoadingHtml(v) {
  const lines = '<div class="shimmer-line"></div>'.repeat(v.lines);
  if (v.layout === "center") {
    const text = v.steps ? `<span id="${esc(v.textId)}">${wsStepsHtml(v.steps)}</span>` : `<span id="${esc(v.textId)}" class="blink-cursor">${esc(v.text)}</span>`;
    return `<div class="analysis-loading"><div class="shimmer-container">${lines}</div>`
      + `<div style="margin-top:15px;text-align:center">${text}`
      + `<div id="${esc(v.timerId)}" style="font-size:12px;font-weight:600;color:var(--primary);margin-top:6px">Time elapsed: ${esc(v.timer)}s</div></div></div>`;
  }
  return `<div class="analysis-loading"><div class="shimmer-container">${lines}</div>`
    + `<div style="margin-top: 15px; display: flex; flex-direction: column; align-items: center; gap: 6px;">`
    + `<span id="${esc(v.textId)}" class="blink-cursor">${esc(v.text)}</span>`
    + `<span id="${esc(v.timerId)}" style="font-size: 12px; font-weight: 600; color: var(--primary);">Time elapsed: ${esc(v.timer)}s</span>`
    + (v.background ? `<button type="button" class="btn btn--small" data-ws-background="1" style="margin-top: 10px;">Run in Background</button>` : "")
    + `</div></div>`;
}
function drawWsLoading(el, v) {
  if (!el) return;
  if (window.TFDraw && window.TFDraw("wsLoading", el, v)) return;
  const txt = document.getElementById(v.textId), tim = document.getElementById(v.timerId);
  if (txt && tim && el.contains(txt) && el.contains(tim)) {
    if (v.steps) { txt.classList.remove("blink-cursor"); txt.innerHTML = wsStepsHtml(v.steps); } else txt.textContent = v.text;
    tim.textContent = `Time elapsed: ${v.timer}s`;
    return;
  }
  el.innerHTML = wsLoadingHtml(v);
}
// A tick of a loading view's timer or message: drawn only while that view is still on screen (the reader may have
// opened another tab of the workspace meanwhile)
function tickWsLoading(el, v) {
  const tim = document.getElementById(v.timerId);
  if (el && tim && el.contains(tim)) drawWsLoading(el, v);
}
function wsSeconds(startTime) {
  return ((Date.now() - startTime) / 1000).toFixed(1);
}
// "Run in Background" under a running analysis
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("[data-ws-background]")) closeAnalyseModal();
  });
}

function wsErrorHtml(v) {
  return `<p style="color:#b91c1c;padding:10px 0">Error: ${esc(v.message)}</p>`;
}
function drawWsError(el, message) {
  if (!el) return;
  const v = { message: String(message) };
  if (!window.TFDraw || !window.TFDraw("wsError", el, v)) el.innerHTML = wsErrorHtml(v);
}
function wsPlaceholderHtml(v) {
  return `<p class="modal-placeholder">${esc(v.text)}</p>`;
}
function drawWsPlaceholder(el, text) {
  if (!el) return;
  const v = { text: String(text) };
  if (!window.TFDraw || !window.TFDraw("wsPlaceholder", el, v)) el.innerHTML = wsPlaceholderHtml(v);
}

let _analyseRow = null;

// Clarification spec N1/N3/N4: a custom tender's details and pasted text live on the server with the tender.
function isCustomTender(row) { return Boolean(row && row.source === "custom" && String(row.resource_id || "").startsWith("custom-")); }
function saveCustomTender(row, text) {
  if (!isCustomTender(row)) return Promise.resolve();
  const keep = {};
  ["title", "contracting_authority", "submission_deadline", "estimated_value_eur", "estimated_value", "url"].forEach(k => { keep[k] = row[k]; });
  return fetch(`/api/custom-tender/${encodeURIComponent(row.resource_id)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ row: keep, text: text || "" }),
  }).catch(() => { /* the run still sends what is on screen */ });
}
// Fills the blank details of a custom tender row (a reopen from History has only its title and id) and says what the run
// will read. Resolves to {pasted: [names], files: [names]} or null.
async function hydrateCustomTender(row) {
  if (!isCustomTender(row)) return null;
  try {
    const res = await fetch(`/api/custom-tender/${encodeURIComponent(row.resource_id)}`);
    const data = await res.json();
    if (!res.ok || !data.ok) return null;
    const blank = v => v == null || /^\s*(—|-|n\/a|unknown)?\s*$/i.test(String(v));
    Object.entries(data.row || {}).forEach(([k, v]) => { if (blank(row[k]) && !blank(v)) row[k] = v; });
    const r = data.row || {};
    // the date kept with the tender wins over the copy on a Pipeline card or a History row (8 Dec re-test T6)
    if (r.submission_deadline) applyKeptDeadline(row, r.deadline_source === "documents"
      ? { value: r.submission_deadline, source: "documents", form: r.form_deadline }
      : { value: r.submission_deadline, source: r.deadline_source === "user" ? "user" : "form" });
    return { pasted: data.pasted || [], files: data.files || [] };
  } catch (e) { return null; }
}
// 8 Dec re-test T6: a custom tender's deadline can be corrected after it was created; the date is kept with the tender
// and on its Pipeline card, and used by every view and run from then on.
function parseTypedDeadline(text) {
  const t = String(text || "").trim();
  let m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})(?:[ ,T]+(?:at\s+)?(\d{1,2})[:.](\d{2}))?$/i);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` + (m[4] ? ` ${m[4].padStart(2, "0")}:${m[5]}` : "");
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}` + (m[4] ? ` ${m[4]}:${m[5]}` : "");
  return "";
}
async function changeCustomDeadline(row) {
  if (!isCustomTender(row)) return;
  const cur = String(row.submission_deadline || "");
  const typed = await window.showPrompt("New deadline, as DD/MM/YYYY with an optional time (for example 20/12/2026 12:00).",
    cur ? cur.replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3/$2/$1") : "", "Change the tender deadline");
  if (typed == null) return;
  const value = parseTypedDeadline(typed);
  if (!value) { if (typeof showToast === "function") showToast("Please enter the date as DD/MM/YYYY, e.g. 20/12/2026 12:00", "error"); return; }
  try {
    const res = await fetch(`/api/custom-tender/${encodeURIComponent(row.resource_id)}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ row: { submission_deadline: value }, text: "", correction: true }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "not saved");
    applyKeptDeadline(row, { value: (data.row || {}).submission_deadline || value, source: "user" });
    if (typeof showToast === "function") showToast("Deadline changed: it is used everywhere from now on.", "success");
  } catch (e) {
    if (typeof showToast === "function") showToast("The deadline could not be saved: " + e.message, "error");
  }
}
// v5 D3: keep the deadline that was entered when the documents gave another one. It becomes the tender's own date
// (as Change deadline does), so later readings of the documents do not replace it again.
async function useEnteredDeadline(row) {
  if (!isCustomTender(row) || !row.form_deadline) return;
  const value = parseTypedDeadline(row.form_deadline) || String(row.form_deadline);
  try {
    const res = await fetch(`/api/custom-tender/${encodeURIComponent(row.resource_id)}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ row: { submission_deadline: value }, text: "", correction: true }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "not saved");
    applyKeptDeadline(row, { value: (data.row || {}).submission_deadline || value, source: "user" });
    if (typeof showToast === "function") showToast("The date you entered is used for this tender from now on.", "success");
  } catch (e) {
    if (typeof showToast === "function") showToast("The deadline could not be saved: " + e.message, "error");
  }
}
document.addEventListener("click", e => {
  const b = e.target && e.target.closest && e.target.closest("[data-edit-deadline]");
  if (!b) return;
  e.preventDefault();
  const row = window._detailRow || (typeof _analyseRow !== "undefined" ? _analyseRow : null);
  if (row) changeCustomDeadline(row);
});
// 10 Dec: the files in the upload box above were listed a second time here. They are counted, not listed again;
// only pasted text and files not shown above get a chip.
function customDocsModel(own, shownAbove = []) {
  const pasted = own ? own.pasted : [], files = own ? own.files : [];
  const above = new Set(shownAbove);
  const names = [...pasted, ...files, ...shownAbove.filter(n => !files.includes(n))];
  if (!names.length) return { kind: "none", text: "📝 No tender text yet: paste the tender text on the Bid response tab or upload the documents here." };
  const extra = [...pasted, ...files.filter(n => !above.has(n))];
  const label = `📝 Using your pasted text / uploads (${names.length} document${names.length > 1 ? "s" : ""})`;
  if (!extra.length) return { kind: "found", text: `${label}: the files listed above.`, names: [] };
  return { kind: "found", text: `${label}${above.size ? ": the files above and" : ":"}`, names: extra.map(n => String(n ?? "")) };
}

// The documents line above a clarification run (#docStatusRow): { kind: "loading" | "none", text },
// { kind: "found", text, names }, or { kind: "pack", pack: tenderPackModel() }. React draws it in the built app
// (DocStatus in src/screens/WsStates.tsx).
function docStatusHtml(v) {
  if (v.kind === "pack") return tenderPackViewHtml(v.pack);
  if (v.kind === "loading") return `<span class="doc-status-loading">${esc(v.text)}</span>`;
  if (v.kind === "none") return `<span class="doc-status-none">${esc(v.text)}</span>`;
  return `<span class="doc-status-found">${esc(v.text)}</span>`
    + (v.names.length ? `<div class="file-list" style="margin-top:6px">${v.names.map(n => `<span class="file-chip">📄 ${esc(n)}</span>`).join("")}</div>` : "");
}
function drawDocStatus(row, v) {
  if (!row) return;
  if (!window.TFDraw || !window.TFDraw("docStatus", row, v)) row.innerHTML = docStatusHtml(v);
}
// The files in the upload box, when they are this tender's: until its kept files have loaded the box can still hold the
// tender opened before, so a 1-file tender read "11 documents" after a 10-file one (live retest 16 Dec)
function uploadBoxFilesFor(row) {
  return state._analyseFilesLoadedFor && state._analyseFilesLoadedFor === rowKey(row)
    ? (state.uploadedFiles || []).map(f => f.filename) : [];
}
// The documents row follows the upload box when a file is added, loaded or removed
function refreshCustomDocsRow() {
  const docRow = $("docStatusRow");
  if (!docRow || !_analyseRow || !isCustomTender(_analyseRow) || !state._customOwn || state._customOwn.key !== rowKey(_analyseRow)) return;
  drawDocStatus(docRow, customDocsModel(state._customOwn.own, uploadBoxFilesFor(_analyseRow)));
}

// N1: the files and the pasted clarification log kept with this tender, shown in the Clarifications window so every run
// reads them again (and a file removed here is removed for good). Until both have loaded, a run neither replaces the
// kept files nor the kept log: the server then adds to them / reads them itself.
function loadAnalyseKept(row) {
  const key = rowKey(row);
  state._analyseFilesLoadedFor = null;
  state._analyseQaLoadedFor = null;
  const box = $("analyseQaText");
  if (box) box.value = "";
  if (!key) return;
  fetch(`/api/bid-uploads?tender_key=${encodeURIComponent(key)}`).then(r => r.json()).then(data => {
    if (!_analyseRow || rowKey(_analyseRow) !== key || !data || !data.ok) return;
    const have = new Set((state.uploadedFiles || []).map(f => f.filename));
    // marked as already kept on the server, so the free documents check does not send them back (v5 N6)
    (data.files || []).forEach(f => { if (f && f.filename && f.content && !have.has(f.filename)) state.uploadedFiles.push(Object.assign(f, { _kept: true })); });
    state._analyseFilesLoadedFor = key;
    renderUploadedFiles();
  }).catch(() => {});
  fetch(`/api/tender-qa-log?tender_key=${encodeURIComponent(key)}`).then(r => r.json()).then(data => {
    if (!_analyseRow || rowKey(_analyseRow) !== key || !data || !data.ok) return;
    const b = $("analyseQaText");
    if (b && !b.value.trim()) b.value = data.text || "";
    if (b && b.value.trim() && $("analyseQaBox")) $("analyseQaBox").open = true;
    state._analyseQaLoadedFor = key;
  }).catch(() => {});
}
// Live retest 17 Dec, 4.2/4.3: a file removed with × here stayed on the server until the next run, so it came back after
// a reload. Once the kept files have loaded, the removal is sent straight away: the server keeps only the files still
// listed. Before they load the run decides (it then only adds files, see analyseKeptPayload).
function forgetKeptFile(filename) {
  if (!_analyseRow) return;
  // the tender's own file list counted it too, so "(10 documents)" stayed until a redraw (live retest of #152)
  const own = state._customOwn && state._customOwn.key === rowKey(_analyseRow) ? state._customOwn.own : null;
  if (own && Array.isArray(own.files)) own.files = own.files.filter(n => n !== filename);
  const key = rowKey(_analyseRow);
  // remembered, so the Bid response tab's own copy of the list does not put it back (local re-test 12.3)
  if (key && typeof setRemovedBidFile === "function") setRemovedBidFile(key, filename, true);
  if (!key || state._analyseFilesLoadedFor !== key) return;
  if (state._bidUploadsStored && state._bidUploadsStored.key === key) state._bidUploadsStored.map.delete(filename);
  if (state._bidUploadsLoadedFor === key && Array.isArray(state.bidUploadedFiles)) {
    state.bidUploadedFiles = state.bidUploadedFiles.filter(f => !f || f.filename !== filename);
    if (typeof renderBidUploadedFiles === "function") renderBidUploadedFiles();
  }
  const keep = (state.uploadedFiles || []).map(f => f && f.filename).filter(Boolean);
  fetch("/api/bid-uploads", { method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tender_key: key, keep }) })
    .then(r => r.json().catch(() => ({})).then(d => { if (!r.ok || !d.ok) throw new Error(d.error || r.status); }))
    .catch(() => showToastError(`${filename} was removed here but is still kept for this tender. Try removing it again.`));
}

// Live re-test 13.5: a file added here was only put in this window's list, so it was gone once Bid response had been
// opened. It is kept for the tender straight away, like a file added in Bid response, once the kept files have loaded
// (before that the run keeps it). The Bid response list gets it too.
function keepAnalyseFile(f) {
  const key = _analyseRow ? rowKey(_analyseRow) : "";
  if (!key || state._analyseFilesLoadedFor !== key || typeof queueBidUploads !== "function") return;
  if (state._bidUploadsLoadedFor === key && Array.isArray(state.bidUploadedFiles) && !state.bidUploadedFiles.some(x => x && x.filename === f.filename)) {
    state.bidUploadedFiles.push({ filename: f.filename, content: f.content });
    if (typeof renderBidUploadedFiles === "function") renderBidUploadedFiles();
  }
  // what the server already has: the files that came from it, so they are not sent again
  if (!state._bidUploadsStored || state._bidUploadsStored.key !== key)
    state._bidUploadsStored = { key, map: _bidUploadsStoredMap((state.uploadedFiles || []).filter(x => x && x._kept)) };
  const files = (state.uploadedFiles || []).filter(x => x && x.filename && x.content).map(x => ({ filename: x.filename, content: x.content }));
  queueBidUploads(key, files)
    .then(out => { if (out.ok) f._kept = true; else throw new Error(out.error); })
    .catch(() => showToastError(`${f.filename} is attached here but could not be kept for next time. Run the analysis to keep it.`));
}

// What a run sends about the kept files and log, for the tender on screen
function analyseKeptPayload(row) {
  const key = rowKey(row);
  const out = {};
  if (key && state._analyseFilesLoadedFor === key) out.files_shown = true;
  if (key && state._analyseQaLoadedFor === key && $("analyseQaText")) out.qa_text = $("analyseQaText").value;
  return out;
}

// The documents row above a clarification run: the portal's documents, or a custom tender's own text and files.
// Shown the same way however the window was opened (10 Dec: a run opened from History showed no documents until
// the user went to Summary and back).
function showAnalyseDocStatus(row) {
  const docRow = $("docStatusRow");
  const source = row.source || "";
  const rid = row.resource_id || "";
  const readsPack = source === "find_tender" || source === "contracts_finder";
  if (source && rid && (source.startsWith("etenders") || readsPack)) {
    docRow.className = "modal__doc-status";
    drawDocStatus(docRow, { kind: "loading", text: `⏳ ${readsPack ? "Reading the tender documents…" : "Checking for tender documents on portal…"}` });
    docRow.classList.remove("hidden");
    _checkPortalDocs(source, rid, docRow, row.detail_url || "");
  } else if (isCustomTender(row)) {
    // N4: a custom tender reads the user's own text and files; nothing is fetched from a portal
    docRow.className = "modal__doc-status";
    drawDocStatus(docRow, { kind: "loading", text: "⏳ Checking your tender text…" });
    docRow.classList.remove("hidden");
    hydrateCustomTender(row).then(own => {
      if (_analyseRow !== row) return;
      state._customOwn = { key: rowKey(row), own };
      drawDocStatus(docRow, customDocsModel(own, uploadBoxFilesFor(row)));
      if ($("modalTitle")) $("modalTitle").textContent = $("modalTitle").textContent; // redraws the header (deadline)
    });
  } else {
    docRow.classList.add("hidden");
  }
}

function openAnalyseModal(row) {
  const rkey = rowKey(row);
  const existing = state.tasks.find(t => t.id === "analysis-" + rkey);
  if (existing) {
    viewTask(existing.id);
    return;
  }
  _analyseRow = row;
  _activeModalTaskId = null;
  $("modalTitle").textContent = "Tender Clarification Analysis";
  
  const btnRun = $("btnRunAnalysis");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = analyseRunLabel();
    btnRun.classList.remove("hidden");
  }
  $("btnReRunSummary")?.classList.add("hidden");
  $("btnReRunAnalysis")?.classList.add("hidden");
  drawWsPlaceholder($("modalBody"), isCustomTender(row)
    ? "Click Run Clarification Analysis — your pasted text and uploaded documents will be read."
    : "Click Run Clarification Analysis — documents will be fetched automatically from the portal.");

  // Reset inputs and uploaded files state
  state.uploadedFiles = [];
  loadAnalyseKept(row);
  const fileList = $("fileList");
  if (fileList) fileList.innerHTML = "";
  loadCompanyProfiles();
  const filesInput = $("tenderFiles");
  if (filesInput) filesInput.value = "";

  showAnalyseDocStatus(row);
  $("analyseModal").classList.remove("hidden");
  // A clarification analysis this tender already has (History) is shown, not an empty page asking for a new run
  // (9 Dec: a Summary reopened from History, then the Clarifications tab, showed only "Run Clarification Analysis").
  const placeholder = $("modalBody").firstElementChild;
  const company = ((state.companyProfiles || []).find(p => String(p.id) === String(rememberedBidProfile(rkey))) || {}).name || "";
  savedRecordFor(row, "analysis", company).then((d) => {
    if (!d || _analyseRow !== row || !placeholder || !placeholder.isConnected) return;
    if (state.tasks.some(t => t.id === "analysis-" + rkey)) return;
    adoptTenderCompany(row, d.company);
    showSavedAnalysis(d, false);
  });
}

/* A document's name as a bidder says it (8 Dec: the Clarifications page repeated
   "0509-PA - Replacement Windows & Doors of Housing Stock - ITT & Bidder Guidance - SVP - PA23 v2 - Issued Nov 2026.docx"
   everywhere): "ITT", "Bidder Response", "PSQ". The full name stays in the tooltip. Same rules as clarify_packs.short_doc. */
function shortDocName(name) {
  let n = String(name || "").replace(/\.(pdf|docx?|xlsx?|xlsm|txt|csv|rtf|odt)\b/ig, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (/^(itt|invitation to tender)\b/i.test(n)) return "ITT";
  const kind = n.match(/\b(Bidder Response|Form of Tender|Pricing (?:Document|Schedule)|Specification|Preliminaries|Prelims|Compliance Matrix|Pre-?Construction Information|Design Risk Assessment)\b/i);
  for (const t of ["ITT", "PSQ", "SQ"]) if (new RegExp(`(^|[^A-Za-z])${t}([^A-Za-z]|$)`).test(n)) return t === "ITT" && kind && /Bidder Response/i.test(kind[1]) ? kind[1] : t;
  if (kind) return kind[1];
  return n.length > 70 ? n.slice(0, 67).replace(/\s+\S*$/, "") + "…" : n;
}
// "<long file name>.docx, section 5.4 Bidder Clarification Question" -> "ITT, section 5.4 Bidder Clarification Question"
function shortSource(src) {
  return String(src || "").replace(/[^;|]*?\.(?:pdf|docx?|xlsx?|xlsm|odt|rtf)\b/ig, m => shortDocName(m.trim()));
}


async function _checkPortalDocs(source, rid, docRow, detailUrl = "") {
  try {
    const query = detailUrl ? `?detail_url=${encodeURIComponent(detailUrl)}` : "";
    // Re-test 9 Dec: a run reopened from History kept "Checking for tender documents on portal…" for good. The id
    // there can be a number on one row and text on the other (the answer was thrown away as "another tender"),
    // and a portal that never answers left the line up: it now gives up after 40 s.
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 40000) : null;
    let res;
    try {
      res = await fetch(`/api/tender-docs/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${query}`, ctl ? { signal: ctl.signal } : {});
    } finally { if (timer) clearTimeout(timer); }
    const data = await res.json();
    // The user may have opened another tender while this one was being read
    if (!_analyseRow || String(_analyseRow.resource_id || "") !== String(rid) || !docRow.querySelector(".doc-status-loading")) return;
    if (data.pack) {
      drawDocStatus(docRow, { kind: "pack", pack: tenderPackModel(data.pack) });
      return;
    }
    if (!data.supported) {
      docRow.classList.add("hidden");
      return;
    }
    if (data.count === 0) {
      drawDocStatus(docRow, { kind: "none", text: "📭 No tender documents found on portal — analysis will use description only" });
    } else {
      drawDocStatus(docRow, { kind: "found", text: `📋 ${data.count} tender document${data.count > 1 ? "s" : ""} found — will be read automatically:`,
        names: (data.docs || []).map(d => String(d.filename || d.title || "")) });
    }
  } catch {
    if (docRow.querySelector(".doc-status-loading")) docRow.classList.add("hidden");
  }
}

function closeAnalyseModal() {
  const taskId = _analyseRow ? "analysis-" + rowKey(_analyseRow) : null;
  const runningTask = taskId ? state.tasks.find(t => t.id === taskId && t.status === "running") : null;

  $("analyseModal").classList.add("hidden");
  const btnRun = $("btnRunAnalysis");
  if (btnRun) {
    btnRun.disabled = false;
    btnRun.textContent = analyseRunLabel();
    btnRun.classList.remove("hidden");
  }
  _analyseRow = null;
  _activeModalTaskId = null;

  if (runningTask) {
    cpShowToast("Analysis is running in the background. Monitor it in the Active Tasks panel.", "info");
  }
  // Opened with "View" from History: closing it goes back to History, not to Tender search
  if (state._returnToHistory) {
    state._returnToHistory = false;
    try { openHistoryModal(); } catch (e) { /* non-critical */ }
  }
}

// B7 (9 Dec): opening the Summary tab never starts a paid Summary. A saved one opens free; otherwise the tab shows
// "Run Summary (N credits)" and only that button (opts.run) makes one.
async function openSummaryModal(row, isRefresh = false, opts = {}) {
  _analyseRow = row;
  $("modalTitle").textContent = "Tender Summary & Overview";
  $("docStatusRow").classList.add("hidden");
  $("btnRunAnalysis").classList.add("hidden");
  $("btnReRunSummary")?.classList.add("hidden");
  $("btnReRunAnalysis")?.classList.add("hidden");
  $("analyseModal").classList.remove("hidden");
  // Live retest 17 Dec, 5.x: the upload box on this page still listed the tender opened before (10 files on a new
  // one-file tender) until the Clarifications tab redrew it. It now shows this tender's own kept files.
  const sumKey = rowKey(row);
  if (!sumKey || state._analyseFilesLoadedFor !== sumKey) {
    state.uploadedFiles = [];
    if (sumKey) loadAnalyseKept(row);
  }
  renderUploadedFiles();
  // Unlike openAnalyseModal/openBidModal, this modal previously never
  // resynced the shared "Bidding Company Profile" dropdown, so it kept
  // showing whichever company was last rendered into it instead of the
  // currently active one.
  loadCompanyProfiles();

  const loadBody = $("modalBody");
  const loadView = { lines: 4, layout: "column", textId: "summaryLoadingText", text: "⏳ Reading tender details...",
    steps: null, timerId: "summaryLoadingTimer", timer: "0.0", background: false };
  drawWsLoading(loadBody, loadView);

  const messages = [
    "⏳ Reading tender details and metadata...",
    "🧠 Analyzing scope of work and key deliverables...",
    "🔍 Checking suitability and eligibility criteria...",
    "📝 Structuring the summary dashboard...",
    "✨ Polishing output format..."
  ];
  let msgIdx = 0;
  const textInterval = setInterval(() => {
    msgIdx = (msgIdx + 1) % messages.length;
    loadView.text = messages[msgIdx];
    tickWsLoading(loadBody, loadView);
  }, 3000);

  const startTime = Date.now();
  const timerInterval = setInterval(() => {
    loadView.timer = wsSeconds(startTime);
    tickWsLoading(loadBody, loadView);
  }, 100);

  try {
    let activeRow = { ...row };
    if (isRefresh) {
      try {
        const source = row.source;
        const rid = row.resource_id;
        if (source && rid && source !== "custom") {   // a custom tender has no portal notice (404)
          const langParam = state.lang ? `?lang=${state.lang}` : "";
          const refreshUrl = `/api/tender/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${langParam}${langParam ? '&' : '?'}refresh=1`;
          const detailsRes = await fetch(refreshUrl);
          if (detailsRes.ok) {
            const freshData = await detailsRes.json();
            activeRow = mergeFreshTenderDetails(row, freshData);
            _analyseRow = activeRow;
          }
        }
      } catch (e) {
        console.warn("Failed to fetch fresh tender details for summary:", e);
      }
    }

    const langParam = state.lang ? `?lang=${state.lang}` : "";
    let data = null;
    if (!isRefresh && !opts.run && activeRow.source && activeRow.resource_id) {
      const q = new URLSearchParams({ source: activeRow.source, resource_id: String(activeRow.resource_id), lang: state.lang || "en" });
      const saved = await fetch(`/api/summary/saved?${q}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (_analyseRow !== row && _analyseRow !== activeRow) return; // another tender was opened meanwhile
      if (saved && saved.saved) data = saved;
      else {
        const cost = (saved && saved.cost) || 3;
        showSummaryPrompt($("modalBody"), cost, () => openSummaryModal(row, false, { run: true }));
        return;
      }
    }
    if (!data) {
      // Live retest 17 Dec: a long Summary hit the proxy's 524 after ~125 s and the page showed "SyntaxError: Unexpected
      // token '<'", while the server went on, saved it and charged 3 credits. The saved one is read first so a timed-out
      // run can be told apart from it; a timeout then waits for the new one instead of showing an error.
      const savedNow = () => {
        const q = new URLSearchParams({ source: activeRow.source || "", resource_id: String(activeRow.resource_id || ""), lang: state.lang || "en" });
        return fetch(`/api/summary/saved?${q}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
      };
      const canWait = Boolean(activeRow.source && activeRow.resource_id);
      const before = canWait ? await savedNow() : null;
      const beforeText = before && before.saved ? JSON.stringify(before.summary) : "";
      refreshCreditsSoon();
      let parsed = null;
      try {
        const res = await fetch(`/api/summary${langParam}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tender: activeRow, refresh: isRefresh, company: summaryRunCompany(activeRow) }),
        });
        const text = await res.text();
        try { parsed = JSON.parse(text); } catch (_) { parsed = null; } // a proxy's HTML timeout page
      } catch (_) { parsed = null; } // connection dropped
      if (parsed) {
        data = parsed;
        if (data && data.ok) data.company = summaryRunCompany(activeRow);
        if (!data.ok) throw new Error(data.error || "Failed to generate summary");
      } else {
        if (!canWait) throw new Error("The connection timed out before the Summary came back. Please try again.");
        clearInterval(textInterval);
        loadView.text = "⏳ This tender is taking longer than usual. The Summary is still being written…";
        tickWsLoading(loadBody, loadView);
        const until = Date.now() + 5 * 60 * 1000;
        while (!data && Date.now() < until) {
          await new Promise(r => setTimeout(r, 10000));
          if (_analyseRow !== row && _analyseRow !== activeRow) return; // another tender was opened meanwhile
          const now = await savedNow();
          if (now && now.saved && JSON.stringify(now.summary) !== beforeText) data = now;
        }
        refreshCredits();
        if (!data) throw new Error("The Summary is taking longer than usual. It is still being written and is charged only once it is saved: open the Summary tab again in a few minutes to see it.");
      }
      refreshCredits();
    }
    if (data.summary && data.summary.tender_deadline) applyKeptDeadline(activeRow, data.summary.tender_deadline);

    showSummary($("modalBody"), (window._lastSummaryData = data.summary), activeRow, data.note);
    window._lastSummaryCompany = String(data.company || "").trim();
    markSummaryCompany();
    // 8 Dec re-test T3: after a live run the Re-run button (with its cost) is offered, as on a Summary reopened from History.
    // A Summary with empty sections is re-run free.
    const reSum = $("btnReRunSummary");
    if (reSum && (_analyseRow === row || _analyseRow === activeRow)) { // a re-run swaps in activeRow (it hid the button)
      const free = Boolean(data.summary && data.summary.incomplete && data.summary.incomplete.length);
      reSum.disabled = false;
      reSum.textContent = free ? "🔄 Re-run Summary (free)" : "🔄 Re-run Summary";
      reSum.title = free ? "Some sections came back empty, so a Re-run is free."
        : "Makes a new Summary from the documents (charged). Opening the Summary again shows the saved one free. Free if this one had empty sections.";
      reSum.onclick = () => openSummaryModal(_analyseRow, true);
      reSum.classList.remove("hidden");
      try { watchCostedButtons(); } catch (_) { /* label only */ }
    }
  } catch (err) {
    drawWsError($("modalBody"), String(err));
  } finally {
    clearInterval(textInterval);
    clearInterval(timerInterval);
  }
}

// The server's rule (server.py _summary_incomplete): a Summary with empty sections is re-run free
function summaryIncomplete(s) {
  if (!s || typeof s !== "object") return false;
  if (Array.isArray(s.incomplete) && s.incomplete.length) return true;
  return ["scope_of_work", "eligibility"].some(k => Array.isArray(s[k]) && s[k].length === 1 && /^refer to tender documentation/i.test(String(s[k][0])));
}
// 10 Dec live test: a deadline from the notice showed raw ("2027-01-22T12:00:00+00:00"). An ISO date reads as
// "22 Jan 2027, 12:00" (UK time); any other text is shown as the documents give it.
function readableDeadline(v) {
  const t = String(v == null ? "" : v).trim();
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!m) return t;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (!m[4]) return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
  const d = new Date(m[6] ? t.replace(" ", "T") : `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`);
  if (isNaN(d)) return t;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short",
      year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((p) => [p.type, p.value]));
    return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
  } catch (e) {
    return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}, ${m[4]}:${m[5]}`;
  }
}
// Gives a row with no deadline the submission date of its Summary. True when the row changed. Used when the Summary is
// shown and when a workspace opens on a tender whose saved Summary has a date (the header then shows it at once).
function summaryDateBlank(v) { return /^[-–—.\s]*$|^(unknown|not stated|not specified|n\/a|none)/i.test(String(v == null ? "" : v).trim()); }
function applySummaryDeadline(row, s) {
  const when = s && s.key_deadlines ? s.key_deadlines.submission : "";
  if (!row || summaryDateBlank(when) || !summaryDateBlank(row.submission_deadline)) return false;
  row.submission_deadline = String(when).trim();
  row.deadline_source = "summary";
  delete row.form_deadline;
  return true;
}
function renderSummary(s, row) {
  if (applySummaryDeadline(row, s)) summaryDateToHeader();
  return summaryViewHtml(summaryViewModel(s, row), summaryScoringInner(s, row));
}
// Live test 14 Dec: a tender reopened from History has no deadline on its row, so the page header said "No deadline
// stated" under a Summary showing 15 January 2027. The Summary's date fills a row that has none, and the header redraws.
function summaryDateToHeader() {
  setTimeout(() => { const t = $("modalTitle"); if (t) t.textContent = t.textContent; }, 0);  // the header listens to the title
}
// Shows a Summary in body (the workspace's #modalBody). React draws it in the built app (src/screens/Summary.tsx), into a
// box of its own: the old code adds its notes and banners to body around it. The scoring card is left to the old code.
function showSummary(body, s, row, note) {
  if (!body) return;
  if (applySummaryDeadline(row, s)) summaryDateToHeader();
  const m = summaryViewModel(s, row, note);
  body.innerHTML = `<div class="ws-summary-view"></div>`;
  const el = body.firstElementChild;
  if (window.TFDraw && window.TFDraw("summary", el, m)) {
    drawSummaryScoring(el.querySelector("#svSummaryScoring"), s, row);
  } else {
    el.innerHTML = summaryViewHtml(m, summaryScoringInner(s, row));
  }
}
// "No Summary has been made yet": the Run button, nothing charged until it is pressed
function showSummaryPrompt(body, cost, onRun) {
  if (!body) return;
  body.innerHTML = `<div class="ws-summary-view"></div>`;
  const el = body.firstElementChild;
  const m = { cost: String(cost) };
  if (!window.TFDraw || !window.TFDraw("summaryPrompt", el, m)) el.innerHTML = summaryPromptViewHtml(m);
  el.querySelector("#btnRunSummaryNow")?.addEventListener("click", onRun);
}
function summaryPromptViewHtml(m) {
  return `<div class="ws-run-prompt" style="text-align:center;padding:28px 12px">
          <p style="margin:0 0 12px;color:#475569">No Summary has been made for this tender yet. Nothing is charged until you press Run.</p>
          <button type="button" class="btn btn--summary" id="btnRunSummaryNow">📋 Run Summary (${esc(m.cost)} credits)</button></div>`;
}
// Drawn by summaryViewHtml() and by React (src/screens/Summary.tsx). 8 Dec UI refresh: the same layout as
// Clarifications. The key facts and the overview first, then the scoring card (old code), then the detail.
function summaryViewModel(s, row, note) {
  s = s || {};
  const kd = s.key_deadlines || {};
  const text = (v) => String(v || "—");
  const list = (title, items) => ({ title, items: Array.isArray(items) ? items.map(x => String(x ?? "")) : [] });
  return {
    note: note ? String(note) : "",
    deadline: deadlineBannerModel(row),
    facts: [
      { k: "Tender deadline", v: text(readableDeadline(kd.submission || (row && row.submission_deadline) || "")) },
      { k: "Clarification deadline", v: text(readableDeadline(kd.clarification || "")) },
      { k: "Contract duration", v: text(kd.duration || "") },
      { k: "Estimated value", v: text(s.estimated_value || "") },
    ],
    overview: String(s.overview || "No overview available."),
    scoring: Boolean(typeof window !== "undefined" && window.ScoringView),
    lists: [list("Scope of work", s.scope_of_work), list("Requirements", s.requirements), list("Eligibility and criteria", s.eligibility)]
      .filter(l => l.items.length),
  };
}
function summaryViewHtml(m, scoringInner) {
  let html = m.note ? `<div class="notice notice--info" style="margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px">${esc(m.note)}</div>` : "";
  if (m.deadline) html += deadlineBannerViewHtml(m.deadline);
  const kv = (f) => `<div class="ws-kv"><div class="ws-kv__k">${esc(f.k)}</div><div class="ws-kv__v">${esc(f.v)}</div></div>`;
  html += `<div class="ws-overview">
    <div class="ws-overview__grid">
      ${m.facts.map(kv).join("\n      ")}
    </div>
    <p class="ws-overview__summary">${esc(m.overview)}</p>
  </div>`;
  if (m.scoring) html += `<div id="svSummaryScoring">${scoringInner || ""}</div>`;
  html += m.lists.map(l => `<div class="analysis-section ws-section">
      <h3>${esc(l.title)} <span class="ws-count">${l.items.length}</span></h3>
      <ul class="analysis-list">${l.items.map(item => `<li>${esc(item)}</li>`).join("")}</ul>
    </div>`).join("");
  return html;
}

// Issue 1.5: the Summary's "How bids are scored" section. The weights come from the Summary; the free fit check adds
// where the company is strongest and weakest and the pass/fail position (shown at once when it has run before).
let _svRow = null;
function summaryScoringHtml(s, row, decision) {
  const inner = summaryScoringInner(s, row, decision);
  return inner == null ? "" : `<div id="svSummaryScoring">${inner}</div>`;
}
// The scoring card's model (ScoringView.sectionModel): undefined without ScoringView, null when there is nothing to show
function summaryScoringModel(s, row, decision) {
  const SV = typeof window !== "undefined" ? window.ScoringView : null;
  if (!SV) return undefined;
  _svRow = row || null;
  const pid = row && typeof tenderCompanyId === "function" ? tenderCompanyId(row) : "";
  const dec = decision || (row && pid ? cachedBidCheck(row, pid) : null);
  const company = pid ? ((state.companyProfiles || []).find(p => String(p.id) === String(pid)) || {}).name : "";
  const action = !dec && row && pid ? { kind: "fit", company: company || "" }
    : (!pid ? { kind: "note", text: "Choose a company profile to see where you are strongest and weakest." } : null);
  const crit = Array.isArray(s && s.scoring_criteria) ? s.scoring_criteria : [];
  return SV.sectionModel({
    decision: dec, criteria: crit, split: (s && s.scoring_split) || "",
    title: "How bids are scored" + (dec && company ? ` · ${company}` : ""),
    unratedNote: "Weights as the buyer's documents give them.",
    emptyNote: summaryScoringEmptyNote(s),
    action,
  });
}
// Summaries made since 10 Dec always carry scoring_criteria (an empty list when the documents give no weights); only older
// ones lack the key, so only they are told to Re-run (local re-test 17 Dec: a Summary made that day was told it was old)
function summaryScoringEmptyNote(s) {
  return s && Array.isArray(s.scoring_criteria)
    ? "The documents read give no scoring weights. Run the free check below, which reads them from the notice."
    : "No scoring weights were found in this Summary. Summaries made before 10 Dec do not list them: Re-run to add them, or run the free check below, which reads them from the notice.";
}
// The scoring card's insides, or null without ScoringView
function summaryScoringInner(s, row, decision) {
  const m = summaryScoringModel(s, row, decision);
  return m === undefined ? null : window.ScoringView.sectionViewHtml(m);
}
// Draws the card's insides into its box (#svSummaryScoring): React's ScoringCard in the built app
function drawSummaryScoring(box, s, row, decision) {
  if (!box) return;
  const m = summaryScoringModel(s, row, decision);
  if (m === undefined) { box.innerHTML = ""; return; }
  if (!window.TFDraw || !window.TFDraw("scoringCard", box, { m })) box.innerHTML = window.ScoringView.sectionViewHtml(m);
}

// The Summary as plain text for the fit check: overview, scope, requirements, eligibility and the scoring weights.
function summaryCheckText(s) {
  if (!s || typeof s !== "object") return "";
  const parts = [];
  const add = (label, v) => {
    const items = (Array.isArray(v) ? v : [v]).map(x => typeof x === "string" ? x
      : (x && typeof x === "object" ? Object.values(x).filter(y => typeof y === "string" || typeof y === "number").join(" – ") : ""))
      .filter(Boolean);
    if (items.length) parts.push(label + ":\n" + items.map(x => "- " + x).join("\n"));
  };
  if (s.overview) parts.push("Overview: " + s.overview);
  add("Scope of work", s.scope_of_work);
  add("Requirements", s.requirements);
  add("Eligibility and criteria", s.eligibility);
  if (s.scoring_split) parts.push("Scoring split: " + s.scoring_split);
  add("Scoring criteria", (s.scoring_criteria || []).map(c => c && (c.criterion + (c.weight != null ? ` (${c.weight}%)` : ""))));
  const out = parts.join("\n\n");
  return out.length >= 200 ? out.slice(0, 12000) : "";
}

function bidCheckKey(row, profileId, text) {
  const body = String(text || "").slice(0, 12000);
  return "tf_bid_check_" + String(rowKey(row)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 100) + "_" + profileId
    + (body ? "_t" + body.length : "");
}
function cachedBidCheck(row, profileId) {
  const saved = lsGet(bidCheckKey(row, profileId, ""), null);
  return saved && saved.at && Date.now() - saved.at < 24 * 3600 * 1000 && saved.decision ? saved.decision : null;
}
if (typeof document !== "undefined") {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-sv-fit]");
    if (!b) return;
    const row = _svRow || _analyseRow;
    const pid = row ? tenderCompanyId(row) : "";
    if (!row || !pid) return;
    b.disabled = true;
    b.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span> Checking your fit…`;
    const s = window._lastSummaryData || {};
    // The Summary was read from the tender documents, so the check judges on it rather than on the (often short) notice.
    const text = summaryCheckText(s);
    const dec = await fetchBidCheck(row, pid, text, { timeoutMs: 90000 });
    const box = $("svSummaryScoring");
    if (!box) return;
    if (!dec) {
      b.disabled = false;
      b.textContent = "Try the check again";
      const why = b.parentNode && b.parentNode.querySelector(".sv-fit-err");
      const p = why || document.createElement("p");
      p.className = "sv-note sv-fit-err";
      p.style.color = "#b91c1c";
      p.textContent = "The check could not run: " + (fetchBidCheck.lastError || "unknown error.");
      if (!why && b.parentNode) b.parentNode.appendChild(p);
      return;
    }
    // shown at once next time the Summary opens
    if (text) lsSet(bidCheckKey(row, pid, ""), { at: Date.now(), decision: dec });
    drawSummaryScoring(box, s, row, dec);   // the box stays: React draws the Summary around it in the built app
  });
}

// N10: the fit check before a run takes a few seconds; the Run buttons say so at once instead of looking dead.
// v5 N6: the documents check after it read a 10-file pack for about a minute with the button back to "Run" and nothing on
// screen. Both checks now keep the buttons disabled with what is being done and the seconds since the click.
let _analyseBusy = null;   // { btns, before, started, timer, label }
function analyseBusyLabel(label) {
  const b = _analyseBusy;
  if (!b) return;
  if (label) b.label = label;
  const secs = Math.floor((Date.now() - b.started) / 1000);
  const html = `<span class="btn-spinner" aria-hidden="true"></span> ${esc(b.label)} ${secs} s`;
  b.btns.forEach(x => { x.disabled = true; if (x.innerHTML !== html) x.innerHTML = html; });
  const line = $("analyseBusyLine");
  if (line) { line.textContent = `${b.label} (${secs} s)`; line.classList.remove("hidden"); }
}
function analyseBusyStart(label) {
  if (_analyseBusy) { analyseBusyLabel(label); return; }
  const btns = ["btnRunAnalysis", "btnReRunAnalysis"].map(id => $(id)).filter(b => b && !b.classList.contains("hidden"));
  // the label is kept as markup (the credit cost and its tooltip), not as plain text
  _analyseBusy = { btns, before: btns.map(b => [b.innerHTML, b.disabled]), started: Date.now(), label };
  let line = $("analyseBusyLine");
  const anchor = btns[0];
  if (!line && anchor && anchor.parentNode) {
    line = document.createElement("div");
    line.id = "analyseBusyLine";
    line.className = "analyse-busy-line";
    line.setAttribute("role", "status");
    anchor.parentNode.insertBefore(line, anchor.nextSibling);
  }
  analyseBusyLabel(label);
  _analyseBusy.timer = setInterval(() => analyseBusyLabel(), 1000);
}
function analyseBusyEnd() {
  const b = _analyseBusy;
  _analyseBusy = null;
  if (!b) return;
  clearInterval(b.timer);
  b.btns.forEach((x, i) => { x.innerHTML = b.before[i][0]; x.disabled = b.before[i][1]; });
  const line = $("analyseBusyLine");
  if (line) { line.textContent = ""; line.classList.add("hidden"); }
  if (typeof refreshAnalyseButtons === "function") { try { refreshAnalyseButtons(); } catch (_) { /* labels stay as they were */ } }
}
async function analyseFitCheckBusy(check, label = "Checking fit…") {
  const mine = !_analyseBusy;
  analyseBusyStart(label);
  try { return await check(); }
  finally { if (mine) analyseBusyEnd(); }
}

// Colchester review 6.2: before credits are spent, say which documents the uploaded pack refers to but were not
// uploaded, and let the user upload them first. Free; a failed check never blocks the run.
async function confirmMissingDocuments(row, files) {
  let missing = [];
  // Live test 18 Dec, N1: the check never answered and the page waited 7.5 minutes. After 45 s the run goes ahead
  // without it (the check is advice; the run itself reports missing documents).
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const stop = ctl ? setTimeout(() => ctl.abort(), 45000) : null;
  try {
    const res = await fetch("/api/clarify-precheck", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl ? ctl.signal : undefined,
      // v5 N6: files the server already keeps for this tender are read there; only new ones are sent (a 10-file pack was
      // sent in full, about 23 MB, which took most of the minute before anything showed)
      body: JSON.stringify({ tender: { source: row.source, resource_id: row.resource_id },
        files: (files || []).filter(f => f && f.filename && f.content && !f._kept) }) });
    const data = await res.json().catch(() => ({}));
    missing = (res.ok && data && Array.isArray(data.missing)) ? data.missing : [];
  } catch (e) { return true; } finally { if (stop) clearTimeout(stop); }
  if (!missing.length) return true;
  const cost = creditCostText("analyse");
  const list = missing.slice(0, 25).map(d => `• ${d.name}`).join("\n") + (missing.length > 25 ? `\n• … and ${missing.length - 25} more` : "");
  const msg = `${missing.length} referenced document${missing.length === 1 ? " is" : "s are"} missing. The documents you uploaded refer to:\n${list}\n\n`
    + `Download ${missing.length === 1 ? "it" : "them"} from the buyer's portal and upload ${missing.length === 1 ? "it" : "them"} for a complete analysis, `
    + `or run now on what you have (the result is marked Partial${cost ? `; it uses ${cost}` : ""}).`;
  const go = typeof window.showConfirm === "function"
    ? await window.showConfirm(msg, `${missing.length} referenced document${missing.length === 1 ? "" : "s"} missing: run anyway?`,
        { okText: "Run anyway", cancelText: "Upload them first", danger: false })
    : window.confirm(msg);
  if (!go) { const input = $("tenderFiles"); if (input) input.scrollIntoView({ block: "center" }); }
  // N6: the dialog closes on "Run anyway" (it stayed up for the whole run), and the run starts from the same list
  closeConfirmDialog();
  if (go) state._precheckMissing = { key: rowKey(row), list: missing.map((d) => ({ name: d.name, cited_in: d.cited_in || "" })) };
  return !!go;
}
function closeConfirmDialog() {
  const m = document.getElementById("customConfirmModal");
  if (m) m.classList.add("hidden");
}

async function runAnalysis() {
  if (!_analyseRow) return;
  if (_analyseBusy) return;   // a second click while the checks run
  // one busy state from the click until the run starts: the fit check, then the documents check (v5 N6)
  analyseBusyStart("Checking fit…");
  try {
    if (!(await analyseFitCheckBusy(() => confirmFitBeforeSpend(_analyseRow, "The clarification analysis", $("analyseCompanyProfileSelect")?.value || ""), "Checking fit…"))) return;
    const n = (state.uploadedFiles || []).length;
    analyseBusyLabel(n ? `Checking the ${n} document${n === 1 ? "" : "s"}…` : "Checking documents…");
    if (!(await confirmMissingDocuments(_analyseRow, state.uploadedFiles))) return;
  } finally {
    analyseBusyEnd();
  }
  const company = ($("companyName")?.value || "").trim();
  const files = state.uploadedFiles || [];

  const taskId = "analysis-" + rowKey(_analyseRow);
  if (state.tasks.find(t => t.id === taskId && t.status === "running")) {
    await showAlert("An analysis is already running for this tender.");
    return;
  }

  state.tasks = state.tasks.filter(t => t.id !== taskId);

  const task = {
    id: taskId,
    type: "analysis",
    title: _analyseRow.title || "Custom Tender",
    row: { ..._analyseRow },
    company,
    files,
    ...analyseKeptPayload(_analyseRow),
    status: "running",
    stage: 1,
    message: "Downloading and parsing tender documents...",
    elapsedSeconds: 0,
    startTime: Date.now(),
    analysis: null,
    docs_found: 0,
    docs_used: [],
    error: null
  };

  state.tasks.push(task);

  const panel = $("tasksPanel");
  if (panel) {
    state.tasksPanelUserClosed = false;
    panel.classList.remove("hidden");
    panel.classList.remove("tasks-panel--collapsed");
    const chevron = $("tasksPanelChevron");
    if (chevron) chevron.textContent = "▼";
  }
  updateTasksUI();

  const btn = $("btnRunAnalysis");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Analysing…";
  }

  _activeModalTaskId = task.id;
  updateActiveModalAnalysisProgress(task);
  executeAnalysisTask(task);
}

async function executeAnalysisTask(task) {
  const timerInterval = setInterval(() => {
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    updateTasksUI();
    if (_activeModalTaskId === task.id) updateActiveModalAnalysisProgress(task);
  }, 100);

  const messages = [
    "⏳ Downloading and parsing tender documents...",
    "🧠 Dissecting evaluation criteria and weightings...",
    "🔍 Scanning for mandatory vs. desirable requirements...",
    "📝 Compiling checklist items and signable forms...",
    "💡 Formulating strategic bidder advice...",
    "✨ Preparing full analysis report..."
  ];
  let msgIdx = 0;
  const rotateInterval = setInterval(() => {
    if (task.status === "running") {
      msgIdx = (msgIdx + 1) % messages.length;
      task.message = messages[msgIdx];
      updateTasksUI();
      if (_activeModalTaskId === task.id) updateActiveModalAnalysisProgress(task);
    }
  }, 3500);

  try {
    const langParam = state.lang ? `?lang=${state.lang}` : "";
    refreshCreditsSoon();
    const pre = state._precheckMissing && state._precheckMissing.key === rowKey(task.row) ? state._precheckMissing.list : undefined;
    const { res, data } = await runAnalyseJob(langParam, { tender: task.row, company: task.company, profile_id: tenderCompanyId(task.row) || "", files: task.files,
        files_shown: task.files_shown || undefined, qa_text: task.qa_text, precheck_missing: pre });
    try { refreshCredits(); } catch (_) { /* badge only */ }  // round 2: the badge showed 59 with 53 left after a re-run
    if (!data.ok) throw analyseError(data, res.status);

    task.analysis = data.analysis;
    if (data.analysis && data.analysis.tender_deadline) applyKeptDeadline(task.row, data.analysis.tender_deadline);
    if (data.analysis_id) task.analysis._id = data.analysis_id;  // batch C4: the cards save to this run
    task.docs_found = data.docs_found || 0;
    task.docs_used = data.docs_used || [];
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    task.status = "completed";
    updateTasksUI();

    if (_activeModalTaskId === task.id) {
      if (task.analysis) task.analysis._company = task.company || "";
      state.lastAnalysis = task.analysis;
      state.questionnaireAnswers = {};
      showAnalysis($("modalBody"), task.analysis, task.row, task.docs_found, task.docs_used);
      wireQuestionnaireButtons();
      $("btnRunAnalysis")?.classList.add("hidden");
      const btnReRun = $("btnReRunAnalysis");
      if (btnReRun) {
        btnReRun.classList.remove("hidden");
        btnReRun.disabled = false;
        btnReRun.textContent = analyseRunLabel(true);
        btnReRun.onclick = () => {
          reRunAnalysis(task.row, task.company, task.files);
        };
      }
    }
    refreshCredits();
  } catch (err) {
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    task.status = "failed";
    task.error = String(err.message || err);
    task.errorHint = err.hint || "";
    task.errorKind = err.kind || "";
    updateTasksUI();
    if (_activeModalTaskId === task.id) {
      showAnalyseFailure(task, { retry: true });
      $("btnRetryAnalysis")?.addEventListener("click", () => {
        runAnalysis();
      });
      const btn = $("btnRunAnalysis");
      if (btn) {
        btn.disabled = false;
        btn.textContent = analyseRunLabel();
      }
    }
  } finally {
    clearInterval(timerInterval);
    clearInterval(rotateInterval);
    updateTasksUI();
  }
}

// The running analysis in the workspace: its message and timer, and "Run in Background"
function analysisProgressView(task) {
  return { lines: 4, layout: "column", textId: "analysisProgressMsg", text: String(task.message || ""), steps: null,
    timerId: "analysisProgressTimer", timer: task.elapsedSeconds.toFixed(1), background: true };
}
function updateActiveModalAnalysisProgress(task) {
  drawWsLoading($("modalBody"), analysisProgressView(task));
}

async function handleFileSelect(e) {
  const files = e.target.files;
  if (!files || !files.length) return;

  const MAX_FILE_SIZE = 15 * 1024 * 1024; // a tender pack ZIP is often over 5MB

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > MAX_FILE_SIZE) {
      await showAlert(`File ${file.name} is too large. Max size is 15MB.`);
      continue;
    }

    const reader = new FileReader();
    reader.onload = function (evt) {
      const arrayBuffer = evt.target.result;
      let binary = "";
      const bytes = new Uint8Array(arrayBuffer);
      const len = bytes.byteLength;
      for (let j = 0; j < len; j++) {
        binary += String.fromCharCode(bytes[j]);
      }
      const base64 = btoa(binary);
      if (!state.uploadedFiles.some(f => f.filename === file.name)) {
        if (_analyseRow && typeof setRemovedBidFile === "function") setRemovedBidFile(rowKey(_analyseRow), file.name, false);
        const added = { filename: file.name, content: base64 };
        state.uploadedFiles.push(added);
        renderUploadedFiles();
        keepAnalyseFile(added);
      }
    };
    reader.readAsArrayBuffer(file);
  }
  e.target.value = "";
}

// The files added to the workspace's upload box: { names }. React draws it in the built app (FileChips in Labels.tsx);
// renderUploadedFiles() wires the × after each draw.
function fileChipsHtml(m) {
  return m.names.map((name, index) => `<div class="file-chip">${esc(name)} <span class="remove-file" data-index="${index}" style="margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;">×</span></div>`).join("");
}

function renderUploadedFiles() {
  const container = $("fileList");
  if (!container) return;
  const m = { names: state.uploadedFiles.map((f) => String(f.filename ?? "")) };
  if (!window.TFDraw || !window.TFDraw("fileChips", container, m)) container.innerHTML = fileChipsHtml(m);
  container.querySelectorAll(".remove-file").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const index = parseInt(e.target.dataset.index);
      const gone = state.uploadedFiles.splice(index, 1)[0];
      if (gone && gone.filename) forgetKeptFile(gone.filename);
      renderUploadedFiles();
    });
  });
  refreshCustomDocsRow();
}

// The pasted clarification log is sent as a file named this (tender_files.QA_FILENAME); it is not a tender document
const QA_LOG_FILENAME = "Clarification log pasted from the portal.txt";
// savedRun: the documents come from a saved record, where every file is one the user uploaded
// The Clarifications result as HTML (the end of 24-clarifications.js); showAnalysis() puts it on screen, drawn by React in the
// built app
function renderAnalysis(a, row, docCount = 0, docNames = [], savedRun = false) {
  clarAnalysisShown(a, row, docCount, docNames);
  const m = clarViewModel(a, row, docCount, docNames, savedRun);
  if (m.outputs) setTimeout(() => loadClarOutputs(a), 0);
  return clarViewHtml(m);
}

