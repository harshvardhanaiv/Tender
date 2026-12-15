// ── Tender Analysis ──────────────────────────────────────────────────────

function startLoadingTextRotation(elementId, messages) {
  let idx = 0;
  const interval = setInterval(() => {
    idx = (idx + 1) % messages.length;
    const el = document.getElementById(elementId);
    if (el) {
      el.innerHTML = messages[idx];
    } else {
      clearInterval(interval);
    }
  }, 3000);
  return interval;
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
document.addEventListener("click", e => {
  const b = e.target && e.target.closest && e.target.closest("[data-edit-deadline]");
  if (!b) return;
  e.preventDefault();
  const row = window._detailRow || (typeof _analyseRow !== "undefined" ? _analyseRow : null);
  if (row) changeCustomDeadline(row);
});
// 10 Dec: the files in the upload box above were listed a second time here. They are counted, not listed again;
// only pasted text and files not shown above get a chip.
function customDocsHtml(own, shownAbove = []) {
  const pasted = own ? own.pasted : [], files = own ? own.files : [];
  const above = new Set(shownAbove);
  const names = [...pasted, ...files, ...shownAbove.filter(n => !files.includes(n))];
  if (!names.length) return `<span class="doc-status-none">📝 No tender text yet: paste the tender text on the Bid response tab or upload the documents here.</span>`;
  const extra = [...pasted, ...files.filter(n => !above.has(n))];
  const label = `📝 Using your pasted text / uploads (${names.length} document${names.length > 1 ? "s" : ""})`;
  if (!extra.length) return `<span class="doc-status-found">${label}: the files listed above.</span>`;
  return `<span class="doc-status-found">${label}${above.size ? ": the files above and" : ":"}</span>`
    + `<div class="file-list" style="margin-top:6px">${extra.map(n => `<span class="file-chip">📄 ${esc(n)}</span>`).join("")}</div>`;
}
// The documents row follows the upload box when a file is added, loaded or removed
function refreshCustomDocsRow() {
  const docRow = $("docStatusRow");
  if (!docRow || !_analyseRow || !isCustomTender(_analyseRow) || !state._customOwn || state._customOwn.key !== rowKey(_analyseRow)) return;
  docRow.innerHTML = customDocsHtml(state._customOwn.own, (state.uploadedFiles || []).map(f => f.filename));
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
    (data.files || []).forEach(f => { if (f && f.filename && f.content && !have.has(f.filename)) state.uploadedFiles.push(f); });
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
    docRow.innerHTML = `<span class="doc-status-loading">⏳ ${readsPack ? "Reading the tender documents…" : "Checking for tender documents on portal…"}</span>`;
    docRow.classList.remove("hidden");
    _checkPortalDocs(source, rid, docRow, row.detail_url || "");
  } else if (isCustomTender(row)) {
    // N4: a custom tender reads the user's own text and files; nothing is fetched from a portal
    docRow.className = "modal__doc-status";
    docRow.innerHTML = `<span class="doc-status-loading">⏳ Checking your tender text…</span>`;
    docRow.classList.remove("hidden");
    hydrateCustomTender(row).then(own => {
      if (_analyseRow !== row) return;
      state._customOwn = { key: rowKey(row), own };
      docRow.innerHTML = customDocsHtml(own, (state.uploadedFiles || []).map(f => f.filename));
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
  $("modalBody").innerHTML = isCustomTender(row)
    ? '<p class="modal-placeholder">Click Run Clarification Analysis — your pasted text and uploaded documents will be read.</p>'
    : '<p class="modal-placeholder">Click Run Clarification Analysis — documents will be fetched automatically from the portal.</p>';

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

/* The "Documents read" list: what was read with its page count, what was not and why, and where the pack is when it
   is not published with the notice. */
function tenderPackHtml(pack) {
  const link = (url, text) => /^https?:\/\//i.test(url || "")
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : "";
  const items = (pack.documents || []).map(d => {
    const details = [];
    if (d.pages) details.push(`${d.pages} ${d.pages === 1 ? d.unit.replace(/s$/, "") : d.unit}`);
    if (d.status === "not_read") details.push(`not read: ${d.note || "no text found"}`);
    else if (d.note) details.push(d.note);
    if (d.read_percent) details.push(`too long: first ${d.read_percent}% included`);
    return `<li class="pack-doc${d.status === "not_read" ? " pack-doc--unread" : ""}" title="${esc(d.name)}">${esc(shortDocName(d.name))}${details.length ? ` <span>— ${esc(details.join(" · "))}</span>` : ""}</li>`;
  }).join("");
  let html = pack.label ? `<div class="pack-label">${esc(pack.label)}</div>` : "";
  if (pack.message) html += `<div class="pack-message">${esc(pack.message)}</div>`;
  if (pack.cut_note) html += `<div class="pack-message">${esc(pack.cut_note)}</div>`;
  const links = [
    pack.portal ? link(pack.portal.url, `Open the ${pack.portal.name}`) : "",
    link(pack.notice_url, "View on Find a Tender"),
  ].filter(Boolean).join(" · ");
  if (links) html += `<div class="pack-links">${links}</div>`;
  if (items) html += `<div class="pack-heading">📋 Documents read</div><ul class="pack-docs">${items}</ul>`;
  return html;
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
      docRow.innerHTML = tenderPackHtml(data.pack);
      return;
    }
    if (!data.supported) {
      docRow.classList.add("hidden");
      return;
    }
    if (data.count === 0) {
      docRow.innerHTML = `<span class="doc-status-none">📭 No tender documents found on portal — analysis will use description only</span>`;
    } else {
      const names = (data.docs || []).map(d => `<span class="file-chip">📄 ${esc(d.filename || d.title)}</span>`).join("");
      docRow.innerHTML = `<span class="doc-status-found">📋 ${data.count} tender document${data.count > 1 ? "s" : ""} found — will be read automatically:</span><div class="file-list" style="margin-top:6px">${names}</div>`;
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
  // Unlike openAnalyseModal/openBidModal, this modal previously never
  // resynced the shared "Bidding Company Profile" dropdown, so it kept
  // showing whichever company was last rendered into it instead of the
  // currently active one.
  loadCompanyProfiles();

  $("modalBody").innerHTML = `
    <div class="analysis-loading">
      <div class="shimmer-container">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div>
      <div style="margin-top: 15px; display: flex; flex-direction: column; align-items: center; gap: 6px;">
        <span id="summaryLoadingText" class="blink-cursor">⏳ Reading tender details...</span>
        <span id="summaryLoadingTimer" style="font-size: 12px; font-weight: 600; color: var(--primary);">Time elapsed: 0.0s</span>
      </div>
    </div>`;

  const messages = [
    "⏳ Reading tender details and metadata...",
    "🧠 Analyzing scope of work and key deliverables...",
    "🔍 Checking suitability and eligibility criteria...",
    "📝 Structuring the summary dashboard...",
    "✨ Polishing output format..."
  ];
  const textInterval = startLoadingTextRotation("summaryLoadingText", messages);

  const startTime = Date.now();
  const timerInterval = setInterval(() => {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const timerEl = $("summaryLoadingTimer");
    if (timerEl) {
      timerEl.textContent = `Time elapsed: ${elapsed}s`;
    }
  }, 100);

  try {
    let activeRow = { ...row };
    if (isRefresh) {
      try {
        const source = row.source;
        const rid = row.resource_id;
        if (source && rid) {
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
      refreshCreditsSoon();
      const res = await fetch(`/api/summary${langParam}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tender: activeRow, refresh: isRefresh, company: summaryRunCompany(activeRow) }),
      });
      data = await res.json();
      if (data && data.ok) data.company = summaryRunCompany(activeRow);
      if (!data.ok) throw new Error(data.error || "Failed to generate summary");
      refreshCredits();
    }
    if (data.summary && data.summary.tender_deadline) applyKeptDeadline(activeRow, data.summary.tender_deadline);

    showSummary($("modalBody"), (window._lastSummaryData = data.summary), activeRow, data.note);
    window._lastSummaryCompany = String(data.company || "").trim();
    markSummaryCompany();
    // 8 Dec re-test T3: after a live run the Re-run button (with its cost) is offered, as on a Summary reopened from History.
    // A Summary with empty sections is re-run free.
    const reSum = $("btnReRunSummary");
    if (reSum && _analyseRow === row) {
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
    $("modalBody").innerHTML = `<p style="color:#b91c1c;padding:10px 0">Error: ${esc(String(err))}</p>`;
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
  const scoring = summaryScoringInner(s, row);
  body.innerHTML = `<div class="ws-summary-view"></div>`;
  const el = body.firstElementChild;
  if (window.TFDraw && window.TFDraw("summary", el, m)) {
    const box = el.querySelector("#svSummaryScoring");
    if (box) box.innerHTML = scoring || "";
  } else {
    el.innerHTML = summaryViewHtml(m, scoring);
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
// The scoring card's insides, or null without ScoringView
function summaryScoringInner(s, row, decision) {
  const SV = typeof window !== "undefined" ? window.ScoringView : null;
  if (!SV) return null;
  _svRow = row || null;
  const pid = row && typeof tenderCompanyId === "function" ? tenderCompanyId(row) : "";
  const dec = decision || (row && pid ? cachedBidCheck(row, pid) : null);
  const company = pid ? ((state.companyProfiles || []).find(p => String(p.id) === String(pid)) || {}).name : "";
  const btn = !dec && row && pid
    ? `<div style="margin-top:10px"><button type="button" class="btn btn--small" data-sv-fit="1">Check where ${company ? esc(company) + " is" : "you are"} strongest and weakest (free)</button></div>`
    : (!pid ? `<p class="sv-note">Choose a company profile to see where you are strongest and weakest.</p>` : "");
  const crit = Array.isArray(s && s.scoring_criteria) ? s.scoring_criteria : [];
  return SV.section({
    decision: dec, criteria: crit, split: (s && s.scoring_split) || "",
    title: "How bids are scored" + (dec && company ? ` · ${company}` : ""),
    unratedNote: "Weights as the buyer's documents give them.",
    emptyNote: "No scoring weights were found in this Summary. Summaries made before 10 Dec do not list them: Re-run to add them, or run the free check below, which reads them from the notice.",
    actionHtml: btn,
  });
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
    box.innerHTML = summaryScoringInner(s, row, dec) || "";   // the box stays: React draws it in the built app
  });
}

// N10: the fit check before a run takes a few seconds; the Run buttons say so at once instead of looking dead.
async function analyseFitCheckBusy(check) {
  const btns = ["btnRunAnalysis", "btnReRunAnalysis"].map(id => $(id)).filter(b => b && !b.classList.contains("hidden"));
  // the label is kept as markup (the credit cost and its tooltip), not as plain text
  const before = btns.map(b => [b.innerHTML, b.disabled]);
  btns.forEach(b => { b.disabled = true; b.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span> Checking fit…`; });
  try { return await check(); }
  finally {
    btns.forEach((b, i) => { b.innerHTML = before[i][0]; b.disabled = before[i][1]; });
    if (typeof refreshAnalyseButtons === "function") { try { refreshAnalyseButtons(); } catch (_) { /* labels stay as they were */ } }
  }
}

// Colchester review 6.2: before credits are spent, say which documents the uploaded pack refers to but were not
// uploaded, and let the user upload them first. Free; a failed check never blocks the run.
async function confirmMissingDocuments(row, files) {
  let missing = [];
  try {
    const res = await fetch("/api/clarify-precheck", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender: { source: row.source, resource_id: row.resource_id }, files: (files || []).filter(f => f && f.filename && f.content) }) });
    const data = await res.json().catch(() => ({}));
    missing = (res.ok && data && Array.isArray(data.missing)) ? data.missing : [];
  } catch (e) { return true; }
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
  if (!(await analyseFitCheckBusy(() => confirmFitBeforeSpend(_analyseRow, "The clarification analysis", $("analyseCompanyProfileSelect")?.value || "")))) return;
  if (!(await confirmMissingDocuments(_analyseRow, state.uploadedFiles))) return;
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
    if (_activeModalTaskId === task.id) {
      // Only update the timer text — avoid full innerHTML replace to prevent flickering
      const timerEl = document.getElementById("analysisProgressTimer");
      if (timerEl) {
        timerEl.textContent = `Time elapsed: ${task.elapsedSeconds.toFixed(1)}s`;
      } else {
        // Structure not yet built, do a full render
        updateActiveModalAnalysisProgress(task);
      }
    }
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
      if (_activeModalTaskId === task.id) {
        // Update just the message text node to avoid flickering
        const msgEl = document.getElementById("analysisProgressMsg");
        if (msgEl) {
          msgEl.textContent = task.message;
        } else {
          updateActiveModalAnalysisProgress(task);
        }
      }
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
      $("modalBody").innerHTML = renderAnalysis(task.analysis, task.row, task.docs_found, task.docs_used);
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
      showAnalyseFailure(task, `
        <div style="background:#fef2f2;border:1px solid #fca5a5;padding:16px;border-radius:8px;margin-top:10px;">
          ${analyseErrorHtml(task)}
          <button id="btnRetryAnalysis" class="btn btn--primary" style="display:inline-flex;align-items:center;gap:6px;font-size:13px;padding:6px 14px;">🔄 Retry Analysis</button>
        </div>`);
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

function updateActiveModalAnalysisProgress(task) {
  // If the progress structure already exists, only update text nodes (avoids flicker)
  const existingMsg = document.getElementById("analysisProgressMsg");
  if (existingMsg) {
    existingMsg.textContent = task.message;
    const timerEl = document.getElementById("analysisProgressTimer");
    if (timerEl) timerEl.textContent = `Time elapsed: ${task.elapsedSeconds.toFixed(1)}s`;
    return;
  }
  // First render: build the full structure
  $("modalBody").innerHTML = `
    <div class="analysis-loading">
      <div class="shimmer-container">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div>
      <div style="margin-top: 15px; display: flex; flex-direction: column; align-items: center; gap: 6px;">
        <span id="analysisProgressMsg" class="blink-cursor">${esc(task.message)}</span>
        <span id="analysisProgressTimer" style="font-size: 12px; font-weight: 600; color: var(--primary);">Time elapsed: ${task.elapsedSeconds.toFixed(1)}s</span>
        <button type="button" class="btn btn--small" onclick="closeAnalyseModal()" style="margin-top: 10px;">Run in Background</button>
      </div>
    </div>`;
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
        state.uploadedFiles.push({
          filename: file.name,
          content: base64
        });
        renderUploadedFiles();
      }
    };
    reader.readAsArrayBuffer(file);
  }
  e.target.value = "";
}

function renderUploadedFiles() {
  const container = $("fileList");
  if (!container) return;
  container.innerHTML = "";
  state.uploadedFiles.forEach((file, index) => {
    const chip = document.createElement("div");
    chip.className = "file-chip";
    chip.innerHTML = `${esc(file.filename)} <span class="remove-file" data-index="${index}" style="margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;">×</span>`;
    container.appendChild(chip);
  });
  container.querySelectorAll(".remove-file").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const index = parseInt(e.target.dataset.index);
      state.uploadedFiles.splice(index, 1);
      renderUploadedFiles();
    });
  });
  refreshCustomDocsRow();
}

// The pasted clarification log is sent as a file named this (tender_files.QA_FILENAME); it is not a tender document
const QA_LOG_FILENAME = "Clarification log pasted from the portal.txt";
// savedRun: the documents come from a saved record, where every file is one the user uploaded
function renderAnalysis(a, row, docCount = 0, docNames = [], savedRun = false) {
  // N2: remembered with its tender, so a failed re-run can keep this result on screen
  try { if (a && typeof a === "object" && row) { a._rowKey = rowKey(row); a._shown = { docCount, docNames }; } } catch (e) { /* label only */ }
  const modalTitle = $("modalTitle");
  if (modalTitle) {
    modalTitle.textContent = "Tender Clarification Analysis";
  }

  // 8 Dec UI refresh: the result first (overview, missing documents, the questions, what to send), and the working
  // (documents read, fact sheet, coverage, priorities, already answered) folded under "More details".
  const head = getDeadlinePassedBannerHtml(row);
  let html = "";
  let more = "";
  const cut = (from) => { const part = html.slice(from); html = html.slice(0, from); return part; };
  const fold = (title, body, open) => body ? `<details class="ws-fold"${open ? " open" : ""}><summary>${title}</summary><div class="ws-fold__body">${body}</div></details>` : "";

  if (a.pack) {
    html += `<div class="analysis-doc-badge analysis-pack">${tenderPackHtml(a.pack)}</div>`;
  } else if (docCount > 0) {
    // Say which documents the user uploaded: they used to be labelled "fetched from portal" (fix plan H7).
    const uploadedNames = new Set((state.uploadedFiles || []).map(f => f.filename));
    // a custom tender has no portal: every document is the user's, however it was opened (Colchester review F5)
    if (isCustomTender(row) || savedRun) docNames.forEach(n => uploadedNames.add(n));
    const nUploaded = docNames.filter(n => uploadedNames.has(n)).length;
    const nPortal = Math.max(0, docCount - nUploaded);
    const origin = nUploaded && nPortal ? ` (${nPortal} from the portal, ${nUploaded} uploaded by you)`
      : nUploaded ? " uploaded by you" : " fetched from the portal";
    const names = docNames.map(n => `<span class="file-chip" title="${esc(n)}">📄 ${esc(shortDocName(n))}${uploadedNames.has(n) ? " (uploaded)" : ""}</span>`).join("");
    html += `<div class="analysis-doc-badge">📋 Analysis based on <strong>${docCount}</strong> tender document${docCount > 1 ? "s" : ""}${origin}${names ? `:<div class="file-list" style="margin-top:6px">${names}</div>` : ""}</div>`;
  } else if (isCustomTender(row)) {
    html += `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender text was found for this custom tender — paste it or upload the documents and run again</div>`;
  } else {
    html += `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender documents found on portal — analysis based on tender description</div>`;
  }
  const docsRead = cut(0);
  const windowHtml = clarificationWindowHtml(a);
  const _instr0 = html.length;
  if (a.submission_instructions) {
    const where = a.submission_instructions.where_to_submit || "Not specified in the tender documents";
    const how = a.submission_instructions.how_to_submit || "Not specified in the tender documents";
    html += `<div class="clarification-instructions">
      <h3 style="margin-top: 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 10px;">How & Where to Submit Clarification Questions</h3>
      <div class="instructions-grid">
        <div class="instruction-card">
          <div class="instruction-card__title">📬 Where to Submit</div>
          <div class="instruction-card__content">${esc(where)}</div>
        </div>
        <div class="instruction-card">
          <div class="instruction-card__title">🛠️ How to Submit</div>
          <div class="instruction-card__content">${esc(how)}</div>
        </div>
      </div>
    </div>`;
  }
  const instructions = cut(_instr0);

  // Colchester review, Block 1: what was read, and what the pack refers to that was not uploaded (an upload prompt,
  // never a question to the buyer). Shown up front only when documents are missing.
  const docsCheck = documentsCheckHtml(a);
  const partial = (a.missing_documents || []).length > 0;

  // Batch C3: what the sector packs checked, heading by heading (replaces the old checklist)
  const coverage = a.coverage && a.coverage.length ? coverageHtml(a) : "";

  // Validation Checklist Matrix
  if (!a.coverage && a.checklist && Object.keys(a.checklist).length > 0) {
    html += `<div class="analysis-section">
      <h3>📋 Tender Validation Checklist</h3>
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; margin-top: 8px;">`;
    for (const [key, val] of Object.entries(a.checklist)) {
      let badgeStyle = "background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;";
      let statusIcon = "🟡";
      const lower = String(val).toLowerCase();
      if (lower.includes("fully") || lower.includes("clear") || lower.includes("defined") || lower.includes("available") || lower.includes("specified")) {
        badgeStyle = "background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0;";
        statusIcon = "🟢";
      } else if (lower.includes("not") || lower.includes("none") || lower.includes("missing")) {
        badgeStyle = "background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;";
        statusIcon = "🔴";
      }
      html += `
        <div style="padding: 8px 12px; border-radius: 6px; font-size: 11.5px; ${badgeStyle} display: flex; justify-content: space-between; align-items: center;">
          <strong style="font-weight: 700;">${esc(key)}</strong>
          <span style="font-size: 10.5px; font-weight: 600;">${statusIcon} ${esc(val)}</span>
        </div>
      `;
    }
    html += `</div></div>`;
  }

  // Batch C4: a run with refs (P1, E1 ...) gets editable question cards; older runs keep the table
  const cardRun = isClarCardRun(a);
  if (cardRun) html += clarCardsHtml(a);

  // Clarification Questions Table
  if (!cardRun && a.questions_table && a.questions_table.length) {
    html += `<div class="analysis-section">
      <h3>${a.mode === "assumptions" ? "Questions, kept as assumptions" : "Clarification Questions"} (${a.questions_table.length})</h3>
      ${a.answered_check && a.answered_check.dropped ? `<p class="clar-answered-note">${a.answered_check.dropped} question${a.answered_check.dropped === 1 ? " was" : "s were"} dropped because the ${a.answered_check.against_documents ? "tender pack" : "notice"} already answers ${a.answered_check.dropped === 1 ? "it" : "them"}: see "Already answered in the documents" below.</p>` : ""}
      <div style="overflow-x: auto;">
        <table class="clarification-table">
          <thead>
            <tr>
              <th style="width: 40px; text-align: center;">No.</th>
              <th style="width: 85px; text-align: center;">Priority</th>
              <th style="width: 140px;">${a.coverage ? "Heading" : "Category & Agent"}</th>
              <th style="width: 140px;">Reference</th>
              <th>Issue / Gap Identified</th>
              <th>Clarification Question</th>
              <th style="width: 160px;">Business Rationale / Impact</th>
            </tr>
          </thead>
          <tbody>`;
    a.questions_table.forEach(q => {
      let priorityStyle = "background: #fef3c7; color: #92400e; border: 1px solid #fde68a;";
      const p = (q.priority || "Medium").toLowerCase();
      if (p === "critical") {
        priorityStyle = "background: #fef2f2; color: #991b1b; border: 1px solid #fca5a5;";
      } else if (p === "high") {
        priorityStyle = "background: #fff7ed; color: #c2410c; border: 1px solid #ffedd5;";
      } else if (p === "low") {
        priorityStyle = "background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;";
      }

      const agentBadge = q.agent ? `<div style="font-size: 9px; color: #475569; font-weight: 600; margin-top: 2px;">👤 ${esc(q.agent)}</div>` : "";
      const subCat = q.sub_category ? `<div style="font-size: 9.5px; color: #64748b; font-style: italic;">${esc(q.sub_category)}</div>` : "";
      const rationaleText = q.bid_impact || q.priority_reason || "";

      html += `<tr>
        <td style="font-weight: 700; text-align: center;">${esc(q.ref || q.no)}${q.send_first ? `<div class="clar-send-first" title="One of the ten that matter most">Send first</div>` : ""}</td>
        <td style="text-align: center;">
          <span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:800;text-transform:uppercase;${priorityStyle}">${esc(q.priority || "Medium")}</span>
        </td>
        <td>
          <span class="category-badge">${esc(q.category)}</span>
          ${subCat}
          ${agentBadge}
        </td>
        <td style="font-style: italic; color: #475569;">${esc(q.reference)}</td>
        <td>${q.origin === "contradiction" ? `<span class="clar-contra">Contradiction</span> ` : ""}${esc(q.issue)}${q.quote ? `<div class="clar-quote">“${esc(q.quote)}”</div>` : ""}</td>
        <td style="font-weight: 600; color: #1e3a8a;">${esc(q.question)}${q.check ? `<div class="clar-check" title="${esc(q.original_question || "")}">Reworded: the pack partly answers this</div>` : ""}${a.mode === "assumptions" && q.assumption_if_unanswered ? `<div class="clar-assume">Assumption: ${esc(q.assumption_if_unanswered)}</div>` : ""}</td>
        <td style="font-size: 11px; color: #334155;">${esc(rationaleText)}</td>
      </tr>`;
    });
    html += `</tbody>
        </table>
      </div>
      ${a.dropped && a.dropped.length ? `<details class="clar-dropped"><summary>Not sent (${a.dropped.length}): no source in the documents, or outside this tender's sector</summary><ul>${a.dropped.map(d => `<li>${esc(d.question)} <span class="muted">(${esc(d.reason)})</span></li>`).join("")}</ul></details>` : ""}
    </div>`;
  }

  const _prio0 = html.length;
  // Priority Questions
  if (a.priority_questions) {
    const hasCrit = a.priority_questions.critical && a.priority_questions.critical.length;
    const hasHigh = a.priority_questions.high && a.priority_questions.high.length;
    const hasMed = a.priority_questions.medium && a.priority_questions.medium.length;

    if (hasCrit || hasHigh || hasMed) {
      html += `<div class="analysis-section">
        <h3>Priority Questions Overview</h3>
        <div class="priority-list">`;
      if (hasCrit) {
        a.priority_questions.critical.forEach(q => {
          html += `<div class="priority-item priority-item--critical">
            <span class="risk-badge risk-badge--high" style="margin-top: 0;">Critical</span>
            <div style="font-weight: 600; color: #991b1b; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
        });
      }
      if (hasHigh) {
        a.priority_questions.high.forEach(q => {
          html += `<div class="priority-item priority-item--high">
            <span class="risk-badge risk-badge--medium" style="margin-top: 0;">High</span>
            <div style="font-weight: 600; color: #9a3412; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
        });
      }
      if (hasMed) {
        a.priority_questions.medium.forEach(q => {
          html += `<div class="priority-item priority-item--medium">
            <span class="risk-badge risk-badge--low" style="margin-top: 0; background: #e2e8f0; color: #475569;">Medium</span>
            <div style="font-weight: 600; color: #44403c; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
        });
      }
      html += `</div></div>`;
    }
  }

  const priorityOverview = cut(_prio0);
  const _avoid0 = html.length;
  // Questions to Avoid
  if (a.questions_to_avoid && a.questions_to_avoid.length) {
    html += `<div class="analysis-section">
      <h3>Questions to avoid (already answered) (${a.questions_to_avoid.length}): not sent</h3>
      <div class="avoid-box">`;
    a.questions_to_avoid.forEach(q => {
      html += `<div class="avoid-item">
        <div style="font-weight: 600; color: #64748b; text-decoration: line-through; font-size: 12px;">${esc(q.question)}</div>
        <div style="font-size: 11px; margin-top: 6px; color: #0f766e; background: #f0fdfa; border: 1px solid #ccfbf1; padding: 6px 10px; border-radius: 6px; line-height: 1.4;">
          <strong>Answered in:</strong> ${esc(q.answered_in)}<br>
          ${q.published_question ? `<strong>Asked by another bidder:</strong> ${esc(q.published_question)}<br>` : ""}
          <strong>Answer:</strong> ${esc(q.answer)}
        </div>
      </div>`;
    });
    html += `</div></div>`;
  }

  // The buyer's published clarification log: what other bidders have already asked, and the answers
  const pqa = a.published_qa || {};
  if ((pqa.pairs || []).length) {
    html += `<details class="analysis-section published-qa"><summary><h3 style="display:inline">Already asked by other bidders (${pqa.pairs.length})</h3>
      <span class="clar-src">from ${esc((pqa.documents || []).join(", "))}: not asked again; the answers are used</span></summary>
      <div class="avoid-box">${pqa.pairs.map(p => `<div class="avoid-item">
        <div style="font-weight:600;font-size:12px">Q${esc(String(p.n))}. ${esc(p.question)}</div>
        <div style="font-size:12px;margin-top:4px;color:#334155"><strong>Answer:</strong> ${esc(p.answer)}</div></div>`).join("")}</div></details>`;
  } else if (a.pack && !(pqa.documents || []).length) {
    html += `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No published clarification log was found${a.pack.portal ? ` on Find a Tender. Questions other bidders asked are usually in the ${esc(a.pack.portal.name)} message area: download them and add them here` : ". If the buyer has published answers to other bidders' questions, upload or paste the log"} so they are not asked again.</div>`;
  }

  const answeredAlready = cut(_avoid0);
  // The window has closed: the assumptions for the tender come first; the email stays one click away
  if (a.mode === "assumptions") {
    html += `<div class="analysis-section">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <h3 style="margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted);">Tender assumptions</h3>
        <button type="button" id="btnCopyAssumptions" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy assumptions</button>
      </div>
      ${a.assumptions_draft ? `<div class="draft-box" id="assumptionsBox">${esc(a.assumptions_draft)}</div>`
        : `<p class="clar-answered-note">No assumptions could be written for this run. Run the analysis again to get them.</p>`}
      <details class="clar-email-anyway"><summary>Show the clarification email anyway</summary>`;
  }
  if (cardRun) {
    html += clarOutputsHtml(a);
    setTimeout(() => loadClarOutputs(a), 0);
  }
  // Final Recommended Clarification Document (Draft Letter)
  if (a.final_draft && !(cardRun && a._id)) {
    html += `<div class="analysis-section">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <h3 style="margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted);">Final Recommended Clarification Document</h3>
        <div style="display: flex; gap: 8px;">
          <button id="btnCopyQuestionnaire" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy Draft</button>
          <button id="btnDownloadQuestionnaire" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📥 Download (.docx)</button>
        </div>
      </div>
      <div class="draft-box" id="draftBox">${esc(a.final_draft)}</div>
    </div>`;
  }
  if (a.mode === "assumptions") html += `</details></div>`;

  // B3 (9 Dec): one count, the same list as the "Documents read" panel (it said 11 above and "(1)" here)
  const docTotal = (a.pack && Array.isArray(a.pack.documents) ? a.pack.documents.length : 0)
    || (Array.isArray(a.documents_read) ? a.documents_read.length : 0) || docNames.length;
  more += fold(`Documents read${docTotal ? ` (${docTotal})` : ""}`, docsRead + (partial ? "" : docsCheck));
  more += fold("Fact sheet: what the documents state", factSheetHtml(a.fact_sheet));
  more += fold("How and where to send questions", instructions);
  more += fold("Sections checked", coverage);
  more += fold("Priority overview", priorityOverview);
  more += fold("Already answered or asked", answeredAlready);
  return head + clarOverviewHtml(a, windowHtml) + (partial ? docsCheck : "") + html
    + (more ? `<div class="ws-more"><h3 class="ws-more__title">More details</h3>${more}</div>` : "");
}

// The top of a clarification result: how many questions and how urgent, whether the pack was complete, when and where
// to send them, and the one-paragraph summary.
function clarOverviewHtml(a, windowHtml) {
  const qs = (a && a.questions_table) || [];
  const by = p => qs.filter(q => String(q.priority || "Medium").toLowerCase() === p).length;
  const missing = (a.missing_documents || []).length;
  const cov = Array.isArray(a.coverage) && a.coverage.length
    ? `${a.coverage.filter(c => (c.count || c.status === "nothing to ask") && !c.waiting_for).length}/${a.coverage.length} sections covered` : "";
  const packs = (a.packs || []).map(p => p.label).join(", ");
  const chips = [
    `<span class="ws-stat"><strong>${qs.length}</strong> question${qs.length === 1 ? "" : "s"}</span>`,
    by("critical") ? `<span class="ws-stat ws-stat--critical">${by("critical")} Critical</span>` : "",
    by("high") ? `<span class="ws-stat ws-stat--high">${by("high")} High</span>` : "",
    by("medium") ? `<span class="ws-stat">${by("medium")} Medium</span>` : "",
    cov ? `<span class="ws-stat">${esc(cov)}</span>` : "",
    missing ? `<span class="ws-stat ws-stat--warn">Partial: ${missing} document${missing === 1 ? "" : "s"} missing</span>`
      : (a.pack_status === "complete" && !a.notice_only ? `<span class="ws-stat ws-stat--ok">All referenced documents read</span>`
        : (a.notice_only ? `<span class="ws-stat ws-stat--warn">Notice only: the tender documents were not read</span>` : "")),
  ].filter(Boolean).join("");
  return `<div class="ws-overview">
    <div class="ws-overview__stats">${chips}</div>
    ${windowHtml || ""}
    ${(a.form_clashes || []).map(t => `<p class="ws-overview__note">⚠️ ${esc(t)}</p>`).join("")}
    ${a.executive_summary ? `<p class="ws-overview__summary">${esc(a.executive_summary)}</p>` : ""}
    ${packs ? `<p class="ws-overview__meta">Checked with the ${esc(packs)} question pack${(a.packs || []).length > 1 ? "s" : ""}</p>` : ""}
  </div>`;
}

