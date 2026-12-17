async function handleBidFileSelect(e) {
  const files = e.target.files;
  if (!files || !files.length) return;

  const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > MAX_FILE_SIZE) {
      await showAlert(`File ${file.name} is too large. Max size is 5MB.`);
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
      if (!state.bidUploadedFiles.some(f => f.filename === file.name)) {
        setRemovedBidFile(_bidUploadsKey(), file.name, false);
        state.bidUploadedFiles.push({
          filename: file.name,
          content: base64
        });
        renderBidUploadedFiles();
      }
    };
    reader.readAsArrayBuffer(file);
  }
  e.target.value = "";
}

// Local re-test 12.3: a file taken off with × on the Clarifications or Summary tab came back when the Bid response tab
// opened, as that tab merged its own older copy of the list (this browser's, or the one the tender was made with) into the
// server's and kept the result. The names taken off are remembered per tender and left out of that merge, until the same
// name is uploaded again.
function _bidSfxFor(key) { return key ? "_" + String(key).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120) : "_none"; }
function removedBidFiles(key) {
  try { const v = JSON.parse(lsGet("tf_bid_removed_files" + _bidSfxFor(key), "[]") || "[]"); return new Set(Array.isArray(v) ? v : []); }
  catch { return new Set(); }
}
function setRemovedBidFile(key, filename, removed) {
  if (!key || !filename) return;
  const set = removedBidFiles(key);
  if (removed) set.add(filename); else if (!set.delete(filename)) return;
  try { lsSet("tf_bid_removed_files" + _bidSfxFor(key), JSON.stringify([...set].slice(-200))); } catch {}
  if (!removed) return;
  // this browser's copy of the Bid response list loses it too
  try {
    const saved = JSON.parse(lsGet("tf_bid_uploaded_files" + _bidSfxFor(key), "null") || "null");
    if (Array.isArray(saved)) lsSet("tf_bid_uploaded_files" + _bidSfxFor(key), JSON.stringify(saved.filter(f => !f || f.filename !== filename)));
  } catch {}
}

// Uploaded buyer documents belong to one tender. They used to be kept under one key for every tender,
// so a document uploaded for tender A reappeared (and was sent) when bidding on tender B (fix plan H6/H9).
function bidDocsStorageSuffix() {
  try { return _bidRow ? "_" + String(rowKey(_bidRow)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120) : "_none"; }
  catch { return "_none"; }
}

window.saveBidSupportingDocs = function() {
  try {
    const sfx = bidDocsStorageSuffix();
    lsSet("tf_bid_uploaded_files" + sfx, JSON.stringify(state.bidUploadedFiles || []));
    const textVal = $("bidTenderText")?.value || "";
    lsSet("tf_bid_tender_text" + sfx, textVal);
    syncBidUploadsToServer();
  } catch (err) {
    console.error("Error saving supporting docs:", err);
  }
};

// Release 11: the buyer documents are kept on the server per tender (browser storage fills up: Cornwall College reopened with
// 2 of its 5 files). Nothing is written until the server's list for this tender has been read, so a partial local copy can
// never replace a fuller stored set.
function _bidUploadsKey() { try { return _bidRow ? String(rowKey(_bidRow)) : ""; } catch (e) { return ""; } }
function _bidUploadsSig(files) { return (files || []).map(f => `${f.filename}:${String(f.content || "").length}`).join("|"); }
let _bidUploadsTimer = null;
// Live retest 16 Dec: every change sent the whole set in one request (10 files, 23 MB) and it came back 502. Now each new
// or changed file goes on its own (POST /api/bid-uploads/file), then only the names to keep (PUT with keep), so no
// request is bigger than one file. `stored` is what the server already has for this tender, filename -> content length.
async function pushBidUploads(key, files, stored) {
  const have = stored && typeof stored.get === "function" ? stored : new Map();
  for (const f of files) {
    if (have.get(f.filename) === String(f.content).length) continue;
    const res = await fetch("/api/bid-uploads/file", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender_key: key, filename: f.filename, content: f.content }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) return { ok: false, error: (data && data.error) || `${f.filename} could not be kept (server error ${res.status})` };
    have.set(f.filename, String(f.content).length);
  }
  const names = new Set(files.map(f => f.filename));
  if ([...have.keys()].some(n => !names.has(n))) {
    const res = await fetch("/api/bid-uploads", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender_key: key, keep: [...names] }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) return { ok: false, error: (data && data.error) || `server error ${res.status}` };
    [...have.keys()].forEach(n => { if (!names.has(n)) have.delete(n); });
  }
  return { ok: true, stored: have };
}
// Live retest 17 Dec, 4.1: a new custom tender sent each file twice (20 uploads for 10 files): startCustomBid's push and
// the sync that saveBidSupportingDocs starts both ran against an empty stored list. Every push now waits for the one
// before it and works from the same stored list, which each upload updates as it lands, so a file is sent once.
let _bidUploadsChain = Promise.resolve();
function queueBidUploads(key, files) {
  const run = _bidUploadsChain.then(() => {
    if (!state._bidUploadsStored || state._bidUploadsStored.key !== key) state._bidUploadsStored = { key, map: new Map() };
    return pushBidUploads(key, files, state._bidUploadsStored.map);
  });
  _bidUploadsChain = run.catch(() => {});
  return run;
}
function _bidUploadsStoredMap(files) { return new Map((files || []).filter(f => f && f.filename).map(f => [f.filename, String(f.content || "").length])); }
function syncBidUploadsToServer() {
  const key = _bidUploadsKey();
  if (!key || state._bidUploadsLoadedFor !== key) return;
  const sig = _bidUploadsSig(state.bidUploadedFiles);
  if (state._bidUploadsSyncedSig === sig) return;
  clearTimeout(_bidUploadsTimer);
  _bidUploadsTimer = setTimeout(async () => {
    if (_bidUploadsKey() !== key) return;
    const files = (state.bidUploadedFiles || []).filter(f => f && f.filename && f.content).map(f => ({ filename: f.filename, content: f.content }));
    try {
      const out = await queueBidUploads(key, files);
      if (out.ok) state._bidUploadsSyncedSig = sig;
      else showToastError("Your files are attached but could not be kept for next time: " + out.error);
    } catch (e) { /* kept in this browser; tried again on the next change */ }
  }, 800);
}
async function loadBidUploadsFromServer() {
  const key = _bidUploadsKey();
  if (!key) return;
  try {
    const res = await fetch(`/api/bid-uploads?tender_key=${encodeURIComponent(key)}`);
    const data = await res.json().catch(() => ({}));
    if (_bidUploadsKey() !== key) return;
    const stored = (res.ok && data.ok && Array.isArray(data.files)) ? data.files : null;
    if (stored) {
      // Merge: the stored set plus anything attached here that the server does not have yet.
      const byName = new Map(stored.map(f => [f.filename, f]));
      const removed = removedBidFiles(key);
      (state.bidUploadedFiles || []).forEach(f => { if (f && f.filename && !byName.has(f.filename) && !removed.has(f.filename)) byName.set(f.filename, f); });
      state.bidUploadedFiles = [...byName.values()];
      state._bidUploadsSyncedSig = _bidUploadsSig(stored);
      state._bidUploadsStored = { key, map: _bidUploadsStoredMap(stored) };
    }
    state._bidUploadsLoadedFor = key;
    renderBidUploadedFiles();
    // The merged set is fuller than the stored one (files added back from the History record): keep it.
    if (stored && state.bidUploadedFiles.length > stored.length) syncBidUploadsToServer();
    if (typeof updateBidStepSummary === "function") updateBidStepSummary(4);
  } catch (e) { /* stays with the browser copy */ }
}

window.loadBidSupportingDocs = function() {
  try {
    const sfx = bidDocsStorageSuffix();
    const savedFiles = lsGet("tf_bid_uploaded_files" + sfx, null);
    if (savedFiles) {
      try {
        state.bidUploadedFiles = JSON.parse(savedFiles) || [];
      } catch {}
    }
    const removed = removedBidFiles(_bidUploadsKey());
    if (removed.size) state.bidUploadedFiles = (state.bidUploadedFiles || []).filter(f => !f || !removed.has(f.filename));
    const savedText = lsGet("tf_bid_tender_text" + sfx, null);
    const textarea = $("bidTenderText");
    if (textarea) textarea.value = (savedText !== null && savedText !== undefined) ? savedText : "";
    // The old shared keys could hold another tender's files: drop them.
    try {
      localStorage.removeItem(storageKey("tf_bid_uploaded_files"));
      localStorage.removeItem(storageKey("tf_bid_tender_text"));
    } catch {}
    state._bidUploadsLoadedFor = null;
    renderBidUploadedFiles();
    loadBidUploadsFromServer();
  } catch (err) {
    console.error("Error loading supporting docs:", err);
  }
};

// ── The lists inside the setup steps (Phase 3 step 9). Each is a plain model drawn by React (frontend BidSetup.tsx)
// or by the HTML view beside it; clicks inside them are read by page-wide listeners, as the boxes may be drawn again.
function bidDraw(name, el, m, html) {
  if (!el) return;
  if (!(typeof window.TFDraw === "function" && window.TFDraw(name, el, m))) el.innerHTML = html(m);
}
// Step 6: the buyer documents attached to this bid, each with a × to take it off
function bidFileChipsModel(files) {
  return { files: (files || []).map((f, index) => ({ index, name: String((f && f.filename) ?? "") })) };
}
function bidFileChipsHtml(m) {
  return m.files.map(f => `<div class="file-chip">${esc(f.name)} <span class="remove-bid-file" data-index="${f.index}" style="margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;">×</span></div>`).join("");
}
document.addEventListener("click", (e) => {
  const x = e.target && e.target.closest ? e.target.closest("#bidFileList .remove-bid-file") : null;
  if (!x) return;
  const index = parseInt(x.dataset.index, 10);
  if (!(index >= 0) || !state.bidUploadedFiles || index >= state.bidUploadedFiles.length) return;
  const gone = state.bidUploadedFiles.splice(index, 1)[0];
  if (gone && gone.filename) setRemovedBidFile(_bidUploadsKey(), gone.filename, true);
  saveBidSupportingDocs();
  renderBidUploadedFiles();
});
function renderBidUploadedFiles() {
  bidDraw("bidFiles", $("bidFileList"), bidFileChipsModel(state.bidUploadedFiles), bidFileChipsHtml);
  saveBidSupportingDocs();
  const text = $("bidTenderText")?.value.trim();
  const hasFiles = state.bidUploadedFiles && state.bidUploadedFiles.length > 0;
  const chk4 = $("bidStepCheck4");
  if (chk4) {
    if (hasFiles || text) {
      chk4.disabled = false;
      // Attached buyer documents tick their step, as the winning-bids step already does (fix plan A7).
      if (hasFiles) chk4.checked = true;
    } else {
      chk4.checked = false;
      chk4.disabled = true;
    }
  }
  if (typeof updateBidStepSummary === "function") updateBidStepSummary(4);
  if (typeof saveBidStepCheckStates === "function") saveBidStepCheckStates();
}

async function handleBidCompanyFileSelect(e) {
  const files = e.target.files;
  if (!files || !files.length) return;

  const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > MAX_FILE_SIZE) {
      await showAlert(`File ${file.name} is too large. Max size is 5MB.`);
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
      if (!state.bidCompanyFiles.some(f => f.filename === file.name)) {
        state.bidCompanyFiles.push({
          filename: file.name,
          content: base64
        });
        renderBidCompanyFiles();
      }
    };
    reader.readAsArrayBuffer(file);
  }
  e.target.value = "";
}

// Step 2's list under the company documents drop zone: the line shown while a file uploads to My Documents, else the
// files picked for this bid, each with a × (Phase 3 step 9; frontend BidExtras.tsx draws the same model). The × is read
// by a page-wide listener.
function bidCompanyFilesModel(uploading) {
  if (uploading) return { uploading: String(uploading), files: [] };
  return { uploading: "", files: (state.bidCompanyFiles || []).map((f, index) => ({ index, name: String((f && f.filename) ?? "") })) };
}
function bidCompanyFilesHtml(m) {
  if (m.uploading) return `<div class="file-chip" style="background:#f1f5f9; color:#475569;"><span class="fit-card__spinner" style="width:10px; height:10px; border-width:1.5px; margin-right:6px; display:inline-block; vertical-align:middle;"></span>Uploading ${esc(m.uploading)}…</div>`;
  return m.files.map(f => `<div class="file-chip">${esc(f.name)} <span class="remove-company-file" data-index="${f.index}" style="margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;">×</span></div>`).join("");
}
function renderBidCompanyFiles(uploading) {
  bidDraw("bidCompanyFiles", $("bidCompanyFileList"), bidCompanyFilesModel(uploading), bidCompanyFilesHtml);
}
document.addEventListener("click", (e) => {
  const x = e.target && e.target.closest ? e.target.closest("#bidCompanyFileList .remove-company-file") : null;
  if (!x) return;
  const index = parseInt(x.dataset.index, 10);
  if (!(index >= 0) || !state.bidCompanyFiles || index >= state.bidCompanyFiles.length) return;
  state.bidCompanyFiles.splice(index, 1);
  renderBidCompanyFiles();
});

// Wire modal close and run events
$("btnCloseBidModal")?.addEventListener("click", closeBidModal);
$("btnCancelBidModal")?.addEventListener("click", closeBidModal);
$("bidModal")?.addEventListener("click", (e) => {
  if (e.target === $("bidModal")) closeBidModal();
});
$("btnRunBidAssistant")?.addEventListener("click", runBidAssistant);
$("btnBidPlan")?.addEventListener("click", (e) => runBidPlan(e, false));
$("btnReRunBidAssistant")?.addEventListener("click", () => runBidAssistant(true));
$("btnPauseBidAssistant")?.addEventListener("click", (e) => {
  e.preventDefault();
  togglePauseTask();
});
$("btnStopBidAssistant")?.addEventListener("click", (e) => {
  e.preventDefault();
  stopTask();
});
// 10 Dec live test (D.4): the Bid response tab asked only when a bid draft was on screen, so a tender with a Summary or
// Clarifications for one company switched to another with no question. The tender's latest Summary and Clarifications are
// known here (from this visit, or read from History when the tab opens), and the same question as on the other tabs is asked.
function tenderWorkMap() { return (state._tenderWork = state._tenderWork || {}); }
function noteTenderWork(row, type, company) {
  const key = row && rowKey(row);
  const c = String(company || "").trim();
  if (!key || !c) return;
  (tenderWorkMap()[key] = tenderWorkMap()[key] || {})[type] = c;
}
async function loadTenderWork(row) {
  if (!row || !row.source || !row.resource_id || typeof savedRecordIds !== "function") return;
  const key = rowKey(row);
  try {
    let items = [];
    for (const [src, id] of savedRecordIds(row)) {
      const q = `source=${encodeURIComponent(src)}&resource_id=${encodeURIComponent(id)}`;
      const list = await (await fetch(`/api/analyses/history?${q}`)).json();
      items = items.concat((list && list.ok && list.history) || []);
    }
    items.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
    const have = tenderWorkMap()[key] || {};
    ["summary", "analysis"].forEach((type) => {
      const hit = items.find((h) => h.type === type && String(h.company || "").trim());
      if (hit && !have[type]) have[type] = String(hit.company).trim();
    });
    tenderWorkMap()[key] = have;
  } catch (e) { /* no question is asked; the tabs still mark work made for another company */ }
}
function tenderWorkForOther(key, newName) {
  const w = tenderWorkMap()[key] || {};
  const other = [["summary", "Summary"], ["analysis", "Clarifications"]]
    .filter(([t]) => w[t] && companyNameKey(w[t]) !== companyNameKey(newName));
  if (!other.length) return null;
  return { company: w[other[0][0]], what: other.map(([, label]) => label).join(" and ") };
}
function confirmedTenderWorkChange(select, val, key) {
  const nameOf = (id) => (state.companyProfiles || []).find((p) => String(p.id) === String(id))?.name || "the other company";
  const other = tenderWorkForOther(key, nameOf(val));
  if (!other) return true;
  if (select.dataset.confirmed === String(val)) { delete select.dataset.confirmed; return true; }
  const prev = rememberedBidProfile(key);
  if (prev) select.value = prev;
  window.showConfirm(`This tender's ${other.what} ${other.what.includes(" and ") ? "were" : "was"} made for ${other.company}. `
    + `Change this tender to ${nameOf(val)}? What was made for ${other.company} stays in History; run it again to get it for ${nameOf(val)}.`,
  "Change company", { okText: "Change company", cancelText: "Keep current company" }).then((ok) => {
    if (!ok || !_bidRow || rowKey(_bidRow) !== key) return;
    select.value = String(val);
    select.dataset.confirmed = String(val);
    select.dispatchEvent(new Event("change"));
  });
  return false;
}
// True when the company of this bid may change now. Otherwise the picker goes back, and the change is made (or not) after
// the reader has answered.
function confirmedBidCompanyChange(select, val) {
  const key = rowKey(_bidRow);
  // the company of the draft on screen first (a draft reopened from History can be for another company than the tender's)
  const prev = proposalOnScreenCompanyId() || rememberedBidProfile(key);
  if (!prev || prev === String(val)) return true;
  const running = state.tasks.some((t) => t.id === "proposal-" + key && t.status === "running");
  if (!running && !_lastProposal) return confirmedTenderWorkChange(select, val, key);
  if (select.dataset.confirmed === String(val)) { delete select.dataset.confirmed; return true; }
  select.value = prev;
  const nameOf = (id) => (state.companyProfiles || []).find((p) => String(p.id) === String(id))?.name || "the other company";
  if (running) {
    showAlert(`A bid response is being written for ${nameOf(prev)}. Press Stop Generation before changing the company.`, "Change company");
    return false;
  }
  window.showConfirm(`The draft on screen was written for ${nameOf(prev)}. Change this bid to ${nameOf(val)}? `
    + `The ${nameOf(prev)} draft stays in History and comes back here when you switch back to ${nameOf(prev)}. `
    + `${nameOf(val)}'s own latest draft for this tender is shown if it has one.`,
    "Change company", { okText: "Change company", cancelText: "Keep current company" }).then((ok) => {
    if (!ok || !_bidRow || rowKey(_bidRow) !== key) return;
    _lastProposal = null;
    _activeModalTaskId = null;
    state.tasks = state.tasks.filter((t) => t.id !== "proposal-" + key);
    updateTasksUI();
    state.resolvedPlaceholders = {};
    state.bidCompanyFiles = [];
    renderBidCompanyFiles();
    showBidState(bidPlaceholderModel());
    $("btnReRunBidAssistant")?.classList.add("hidden");
    const run = $("btnRunBidAssistant");
    if (run) { run.disabled = false; run.textContent = "📝 Generate Bid Response"; run.classList.remove("hidden"); }
    select.value = String(val);
    select.dataset.confirmed = String(val);
    select.dispatchEvent(new Event("change"));
  });
  return false;
}

$("bidCompanyProfileSelect")?.addEventListener("change", (e) => {
  const val = e.target.value;
  if (val === "__add_new__") {
    if (state.activeProfileId) {
      e.target.value = String(state.activeProfileId);
    }
    openCpModal();
    return;
  }
  if (val !== undefined && val !== "") {
    // Route through the shared handler so the AI fit score (cached per-tender
    // only, not per-profile) gets cleared and recomputed for the newly
    // selected company instead of silently showing the old profile's score.
    // Release 5: the company bid as is a choice for THIS bid. It must not change the search bar's company, so the
    // shared handler (which rewrites state.activeProfileId) is not called here.
    if (_bidRow && !confirmedBidCompanyChange(e.target, val)) return;
    const analyseSelect = $("analyseCompanyProfileSelect");
    if (analyseSelect) analyseSelect.value = String(val);
    syncAnalyseCompanyNameInput();
    if (_bidRow) rememberBidProfile(rowKey(_bidRow), val);
    if (_bidRow) showProposalForCompany(val);
  }
  loadBidUserDocsChecklist(null, false);
  loadBidWinningBids();
  if (typeof updateBidStepSummary === "function") {
    updateBidStepSummary(1);
    updateBidStepSummary(2);
  }
});
let _bidNoBidConfirmed = "";
// 10 Dec live: a draft opened from History and the company switched cleared the page, and switching back did not bring
// the draft back. The draft on screen is always the one of the chosen company: its latest saved draft for this
// tender, or the empty page when it has none.
function proposalOnScreenCompanyId() {
  if (!_lastProposal) return "";
  const name = String(_lastProposal.bid_company || _lastProposal.company || (_bidRow && _bidRow.company) || "").trim();
  if (!name) return "";
  const p = (state.companyProfiles || []).find((x) => companyNameKey(x.name) === companyNameKey(name));
  return p ? String(p.id) : "";
}
function clearBidDraftOnScreen() {
  _lastProposal = null;
  _activeModalTaskId = null;
  state.resolvedPlaceholders = {};
  showBidState(bidPlaceholderModel());
  $("btnReRunBidAssistant")?.classList.add("hidden");
  const run = $("btnRunBidAssistant");
  if (run) { run.disabled = false; run.textContent = "📝 Generate Bid Response"; run.classList.remove("hidden"); }
}
async function showProposalForCompany(val) {
  const row = _bidRow;
  const key = row && rowKey(row);
  if (!key || state.tasks.some((t) => t.id === "proposal-" + key && (t.status === "running" || t.isPaused))) return;
  if (_lastProposal && proposalOnScreenCompanyId() === String(val)) return;
  const name = companyNameById(val);
  const rec = name ? await savedRecordFor(row, "proposal", name, { exact: true }) : null;
  // the reader may have moved on while History answered
  if (_bidRow !== row || String($("bidCompanyProfileSelect")?.value || "") !== String(val)) return;
  if (!rec || !rec.analysis_json) {
    if (_lastProposal) clearBidDraftOnScreen();
    return;
  }
  const p = rec.analysis_json;
  if (!p.bid_company) p.bid_company = rec.company || name;
  row.company = rec.company || name;
  _lastProposal = p;
  _activeModalTaskId = null;
  state.resolvedPlaceholders = {};
  ((p.bid_response || {}).all_placeholders || []).forEach((ph) => { state.resolvedPlaceholders[ph.placeholder_text] = ""; });
  $("btnRunBidAssistant")?.classList.add("hidden");
  const re = $("btnReRunBidAssistant");
  if (re) { re.classList.remove("hidden"); re.disabled = false; re.textContent = "🔄 Re-run Bid Response"; re.onclick = () => runBidAssistant(true); }
  showBidResult(p, row);
  try { loadBrandKit(); renderBidPreview(); } catch (e) { /* preview is optional */ }
  if (typeof showToast === "function") showToast(`Showing ${name}'s saved draft for this tender.`, "info");
}
// Re-test 9 Dec (new bug 1): on Summary / Clarifications the company changed at once, with the work on screen made for
// the other one, and the tender's saved company changed with it. Now the same one question as on Bid response.
function analyseWorkOnScreen() {
  const body = $("modalBody");
  if (!body) return false;
  const summary = ($("btnReRunSummary") && !$("btnReRunSummary").classList.contains("hidden")) || body.querySelector(".ws-overview");
  return Boolean(summary || body.querySelector(_CLAR_EXPORT_SEL));
}
// N3 (9 Dec evening): the company the output ON SCREEN was made for, from the output itself. The dialog used to name the
// tender's last choice: after Solitaire -> Priority Plumbing -> back, it said the work "was made for Priority Plumbing".
function outputOnScreenCompany() {
  const body = $("modalBody");
  if (!body) return "";
  if (body.querySelector(_CLAR_EXPORT_SEL) && state.lastAnalysis && state.lastAnalysis._company) return String(state.lastAnalysis._company).trim();
  if (body.querySelector(".ws-overview") && window._lastSummaryCompany) return String(window._lastSummaryCompany).trim();
  return "";
}
function summaryRunCompany(row) {
  // N2/F4: the company this tender is bid as, the same on Summary, Clarifications and Bid response
  return (((state.companyProfiles || []).find(p => String(p.id) === String(rememberedBidProfile(rowKey(row)))) || {}).name
    || ($("companyName")?.value || "") || getActiveProfile()?.name || "").trim();
}
function confirmedAnalyseCompanyChange(select, val) {
  if (!_analyseRow || !val || val === "__add_new__") return true;
  const key = rowKey(_analyseRow);
  const nameOf = (id) => (state.companyProfiles || []).find((p) => String(p.id) === String(id))?.name || "the other company";
  const shown = outputOnScreenCompany();
  const shownId = shown ? String(((state.companyProfiles || []).find((p) => companyNameKey(p.name) === companyNameKey(shown)) || {}).id || "") : "";
  const prev = rememberedBidProfile(key) || shownId;
  // N4: the same question from every tab, whenever the output on screen is for another company than the one chosen
  const differs = shown ? companyNameKey(shown) !== companyNameKey(nameOf(val)) : Boolean(prev && prev !== String(val));
  if (!differs || !analyseWorkOnScreen()) return true;
  if (select.dataset.confirmed === String(val)) { delete select.dataset.confirmed; return true; }
  if (prev) select.value = prev;
  const madeFor = shown || nameOf(prev);
  window.showConfirm(`The work on screen was made for ${madeFor}. Change this tender to ${nameOf(val)}? `
    + `What was made for ${madeFor} stays in History; run it again to get it for ${nameOf(val)}.`,
  "Change company", { okText: "Change company", cancelText: "Keep current company" }).then((ok) => {
    if (!ok || !_analyseRow || rowKey(_analyseRow) !== key) return;
    select.value = String(val);
    select.dataset.confirmed = String(val);
    select.dispatchEvent(new Event("change"));
  });
  return false;
}
$("analyseCompanyProfileSelect")?.addEventListener("change", (e) => {
  const val = e.target.value;
  if (!confirmedAnalyseCompanyChange(e.target, val)) return;
  if (_analyseRow && val && val !== "__add_new__") rememberBidProfile(rowKey(_analyseRow), val);
  if (val === "__add_new__") {
    if (state.activeProfileId) {
      e.target.value = String(state.activeProfileId);
    }
    openCpModal();
    return;
  }
  if (val !== undefined && val !== "") {
    // 10 Dec live test: the tender's company is a choice for this tender only. It went through the search bar's handler,
    // so after closing the tender the search said "Searching as" the tender's company and re-ranked the results.
    syncAnalyseCompanyNameInput();
    const bidSelect = $("bidCompanyProfileSelect");
    if (bidSelect && bidSelect.value !== String(val)) { if (typeof setBidProfile === "function") setBidProfile(val); else bidSelect.value = String(val); }
    markAnalysisCompany();
    markSummaryCompany();
  }
});
$("bidTenderFiles")?.addEventListener("change", handleBidFileSelect);
$("bidStepCheck4")?.addEventListener("change", e => {
  // Only a person's click counts as "off"; a script's untick must not stop the files ticking the step later.
  if (e.isTrusted) e.target.dataset.userOff = e.target.checked ? "" : "1";
});
$("bidTenderText")?.addEventListener("input", () => {
  const text = $("bidTenderText")?.value.trim();
  const hasFiles = (state.bidUploadedFiles && state.bidUploadedFiles.length > 0);
  const chk4 = $("bidStepCheck4");
  if (chk4) {
    if (text || hasFiles) {
      chk4.disabled = false;
    } else {
      chk4.checked = false;
      chk4.disabled = true;
    }
  }
  if (typeof saveBidSupportingDocs === "function") saveBidSupportingDocs();
  if (typeof updateBidStepSummary === "function") updateBidStepSummary(4);
  if (typeof saveBidStepCheckStates === "function") saveBidStepCheckStates();
});
$("bidCompanyFiles")?.addEventListener("change", handleBidCompanyDocUpload);
$("bidWinningBidFiles")?.addEventListener("change", handleBidWinningBidUpload);

// Release 8 (F3): brand kit for the selected company profile. The kit is saved once; the switch on this screen is per bid.
let _brandLogoB64 = null;   // null = keep the saved logo
// Release 11: a bid keeps its own past-bid choice (step 5 on/off and the choice). A new bid starts from the defaults.
function _pastPrefKey() { try { return "tf_pastbids_" + String(rowKey(_bidRow)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120); } catch (e) { return ""; } }
// Release 12: steps 1-3 (company, documents, Answer bank) are remembered per bid, so a bid reopened from History has
// the ticks it was written with (Chemonics came back with the Answer bank unticked).
function _bidStepsKey() { try { return "tf_bidsteps_" + String(rowKey(_bidRow)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120); } catch (e) { return ""; } }
function rememberBidStepsForBid() {
  const k = _bidStepsKey(); if (!k || !_bidRow) return;
  const out = {};
  [2, 3, 4].forEach(i => { const c = $("bidStepCheck" + i); if (c) out[i] = Boolean(c.checked); });
  try { localStorage.setItem(k, JSON.stringify(out)); } catch (e) { /* private window */ }
}
function restoreBidStepsForBid() {
  const k = _bidStepsKey();
  let saved = null;
  if (k && _bidRow) { try { saved = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { saved = null; } }
  [2, 3, 4].forEach(i => {
    const c = $("bidStepCheck" + i);
    if (!c || c.disabled) return;
    // No per-bid record (a bid written before release 12): the Answer bank is on unless the user switched it off.
    const want = saved && typeof saved[i] === "boolean" ? saved[i] : (i === 3 ? bidStepSavedPref(3) !== false : null);
    if (want === null || c.checked === want) return;
    c.checked = want;
    if (typeof updateBidStepSummary === "function") updateBidStepSummary(i);
  });
}
function _pastChoice() {
  const r = typeof document !== "undefined" ? document.querySelector('input[name="bidPastMode"]:checked') : null;
  return r ? r.value : "auto";
}
function rememberPastBidPrefs() {
  const k = _pastPrefKey(); if (!k || !_bidRow) return;
  try { localStorage.setItem(k, JSON.stringify({ on: Boolean($("bidStepCheck5")?.checked), mode: $("bidPastBidsMode")?.value || "", choice: _pastChoice() })); } catch (e) { /* private window */ }
}
// Release 12: three choice cards set the mode the server reads ("upload" ticks the new bid, so it is "library" there).
// With the switch off nothing below it shows.
function syncPastBidChoice(choice) {
  const sel = $("bidPastBidsMode");
  if (choice) {
    const r = document.querySelector(`input[name="bidPastMode"][value="${choice}"]`);
    if (r) r.checked = true;
  }
  const c = _pastChoice();
  if (sel) sel.value = c === "auto" ? "auto" : "library";
  const on = Boolean($("bidStepCheck5")?.checked);
  const show = (id, v) => { const el = $(id); if (el) el.hidden = !v; };
  show("bidPastBody", on);
  show("bidWillUse", c === "auto");
  show("bidPastLibBox", c === "library");
  show("bidPastUpBox", c === "upload");
}
function applyPastBidPrefs() {
  const k = _pastPrefKey();
  let saved = null;
  if (k && _bidRow) { try { saved = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { saved = null; } }
  const chk = $("bidStepCheck5");
  if (saved) {
    // an older save kept "off" as a mode: that is the switch off now
    if (chk) chk.checked = Boolean(saved.on) && saved.mode !== "off";
    syncPastBidChoice(saved.choice || (saved.mode === "library" ? "library" : "auto"));
  } else {
    syncPastBidChoice(document.querySelectorAll(".bid-winning-bid-checkbox:checked").length ? "library" : "auto");
  }
  if (typeof updateBidStepSummary === "function") updateBidStepSummary(5);
}
document.querySelectorAll('input[name="bidPastMode"]').forEach(r => r.addEventListener("change", () => {
  syncPastBidChoice();
  $("bidPastBidsMode")?.dispatchEvent(new Event("change"));
  if (typeof updateBidStepSummary === "function") updateBidStepSummary(5);
}));
// Release 11/12: "Will use:" under "Let TenderFlow choose", one row per bid with its outcome and topic match.
async function refreshWillUse() {
  const box = $("bidWillUse");
  if (!box) return;
  const mode = $("bidPastBidsMode")?.value || "auto";
  if (!$("bidStepCheck5")?.checked || mode === "off") { _willUseData = null; bidDraw("bidWillUse", box, { off: true }, willUseHtml); return; }
  try {
    const ids = typeof getSelectedWinningBidIds === "function" ? getSelectedWinningBidIds() : [];
    const res = await fetch("/api/bid-style-preview", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender: _bidRow || {}, profile_id: $("bidCompanyProfileSelect")?.value || "", past_bids_mode: mode, winning_bid_ids: ids, questions: [] }) });
    const data = await res.json().catch(() => ({}));
    _willUseData = data && data.ok ? data : null;
    const bids = (data && data.bids) || [];
    if (mode === "auto") bidDraw("bidWillUse", box, willUseModel(bids), willUseHtml);
    try { renderBidPreview(); } catch (e) { /* preview is optional */ }
  } catch (e) { bidDraw("bidWillUse", box, { off: true }, willUseHtml); }
}
// "Will use:" as plain rows: each bid's title, its buyer · sector · year · topic match line, and its outcome
function willUseModel(bids) {
  return { bids: (bids || []).map(b => ({
    title: String(b.title ?? ""),
    line: [b.buyer, b.sector, b.year].filter(Boolean).map(String).join(" · ")
      + (b.match != null ? `${b.buyer || b.sector || b.year ? " · " : ""}topic match ${String(b.match)}%` : "")
      + (b.outcome === "lost" ? " · tone and layout only, no reusable text" : ""),
    outcome: outcomeBadgeModel(b.outcome),
  })) };
}
function willUseHtml(m) {
  if (m.off) return "";
  return m.bids.length
    ? `<div class="bid-step-meta">Will use:</div>` + m.bids.map(b => `<div class="bid-libitem"><div class="t">${esc(b.title)}<span>${esc(b.line)}</span></div>${outcomeBadgeHtml(b.outcome)}</div>`).join("")
    : `<div class="bid-step-meta">No past bids for this company yet, so the standard style is used. Choose "Upload a new winning bid".</div>`;
}
// Release 11: the bid page's panels (readiness...) stay open or closed as the user left them.
function restoreBidPanels() {
  let open = {};
  try { open = JSON.parse(localStorage.getItem("tf_bid_panels") || "{}") || {}; } catch (e) { open = {}; }
  document.querySelectorAll("#bidModal details[id]").forEach(d => {
    if (Object.prototype.hasOwnProperty.call(open, d.id) && d.open !== Boolean(open[d.id])) d.open = Boolean(open[d.id]);
  });
}
document.querySelectorAll("#bidModal details[id]").forEach(d => d.addEventListener("toggle", () => {
  let open = {};
  try { open = JSON.parse(localStorage.getItem("tf_bid_panels") || "{}") || {}; } catch (e) { open = {}; }
  open[d.id] = d.open;
  try { localStorage.setItem("tf_bid_panels", JSON.stringify(open)); } catch (e) { /* private window */ }
}));
$("bidPastBidsMode")?.addEventListener("change", refreshWillUse);
$("bidStepCheck5")?.addEventListener("change", () => { syncPastBidChoice(); refreshWillUse(); });
$("bidStepCheck5")?.addEventListener("change", rememberPastBidPrefs);
$("bidPastBidsMode")?.addEventListener("change", rememberPastBidPrefs);

// The bid screen only reads the kit (to show it and enable the switch); the fields are edited in Company profiles.
// Several calls can be in flight when a bid opens (the modal opens, then the bid's own company is set). Only the answer
// for the company the picker shows now is used: an older answer for another company used to arrive last and show
// "No brand kit yet" although the bidding company has one.
let _brandKitSeq = 0;
function _brandKitProfileId() {
  const v = String($("bidCompanyProfileSelect")?.value || "");
  if (v && v !== "__add_new__") return v;
  const remembered = (_bidRow && typeof rememberedBidProfile === "function") ? rememberedBidProfile(rowKey(_bidRow)) : "";
  return String(remembered || state.activeProfileId || "");
}
async function loadBrandKit() {
  const pid = _brandKitProfileId();
  const seq = ++_brandKitSeq;
  const sum = $("bidBrandSummary"), on = $("bidBrandingOn");
  try {
    const res = await fetch(`/api/brand-kit?profile_id=${encodeURIComponent(pid)}&logo=1`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (seq !== _brandKitSeq || pid !== _brandKitProfileId()) return;   // a newer call (or another company) wins
    const kit = data && data.exists ? data.kit : null;
    _brandKitCache = kit;
    // A reopened bid keeps its own switch (saved per bid); a new bid starts on when the company has a kit.
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(_brandPrefKey()) || "null"); } catch (e) { saved = null; }
    if (on) { on.disabled = !kit; on.checked = Boolean(kit) && (saved ? Boolean(saved.on) : true); }
    if (sum) sum.textContent = kit ? "" : "No brand kit yet";
    bidDraw("bidBrandKit", $("bidBrandKitInfo"), brandKitCardModel(kit, _bidCompanyName()), brandKitCardHtml);
    syncBrandStep();
    if (typeof refreshBidBrandChip === "function") refreshBidBrandChip();
    renderBidPreview();
  } catch (e) { if (sum) sum.textContent = ""; }
}
// Step 4's card: the logo (or the company's initials) on the brand colour, what the kit changes, and the colour swatches
function brandKitCardModel(kit, company) {
  if (!kit) return { kit: false };
  return {
    kit: true, company: String(company || ""), initials: _initials(company),
    color: "#" + String(kit.color || "").replace(/[^0-9A-Fa-f]/g, "").slice(0, 6), logo: kit.logo ? String(kit.logo) : "",
    what: [kit.has_logo ? "Logo" : "", "headings in your colour", String(kit.font ?? "") + " body", kit.footer_text ? "footer: " + String(kit.footer_text) : ""].filter(Boolean).join(", "),
  };
}
function brandKitCardHtml(m) {
  if (!m.kit) return "";
  return `<div class="bid-logo" style="--brand:${m.color};">${m.logo ? `<img src="${esc(m.logo)}" alt="" />` : esc(m.initials)}</div>`
    + `<div style="min-width:0;"><div style="font-weight:600;">${esc(m.company || "Your")} brand kit</div><div class="bid-step-meta">${esc(m.what)}</div>`
    + `<div class="bid-swatches" aria-hidden="true"><i style="background:${m.color};"></i><i style="background:${m.color}22;"></i><i style="background:#fff;"></i></div></div>`;
}
// The fields live in Company profiles (step 4) and belong to the profile being edited.
async function loadBrandKitFields() {
  const pid = cpState.editId ? String(cpState.editId) : "";
  const sum = $("cpBrandKitSummary"), st = $("brandKitStatus");
  if (!pid) { if (sum) sum.textContent = "save the profile first"; return; }
  try {
    const res = await fetch(`/api/brand-kit?profile_id=${encodeURIComponent(pid)}`);
    const data = await res.json().catch(() => ({}));
    const kit = data && data.exists ? data.kit : null;
    if (kit) {
      if ($("brandColor")) $("brandColor").value = "#" + kit.color;
      if ($("brandFont")) $("brandFont").value = kit.font;
      if ($("brandFooter")) $("brandFooter").value = kit.footer_text || "";
    }
    if (sum) sum.textContent = kit ? "set" : "not set yet";
    if (st) st.textContent = "";
  } catch (e) { if (sum) sum.textContent = ""; }
}
$("bidCompanyProfileSelect")?.addEventListener("change", () => loadBrandKit());
$("bidBrandKitLink")?.addEventListener("click", ev => { ev.preventDefault(); if (typeof openCpEditForCurrentBidProfile === "function") openCpEditForCurrentBidProfile(); });

$("brandLogo")?.addEventListener("change", e => {
  const f = e.target.files && e.target.files[0];
  if (!f) { _brandLogoB64 = null; return; }
  if (f.size > 400 * 1024) { $("brandKitStatus").textContent = "The logo is over 400 KB; use a smaller image."; e.target.value = ""; return; }
  const fr = new FileReader();
  fr.onload = () => { _brandLogoB64 = String(fr.result || ""); };
  fr.readAsDataURL(f);
});
$("btnSaveBrandKit")?.addEventListener("click", async () => {
  const st = $("brandKitStatus");
  const body = { profile_id: cpState.editId ? String(cpState.editId) : "", color: ($("brandColor")?.value || "").replace("#", ""),
                 font: $("brandFont")?.value || "", footer_text: $("brandFooter")?.value || "" };
  if (_brandLogoB64 !== null) body.logo_b64 = _brandLogoB64;
  if (!body.profile_id) { st.textContent = "Save the company profile first, then add its brand kit."; return; }
  try {
    const res = await fetch("/api/brand-kit", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not save the brand kit");
    st.textContent = "Brand kit saved. It applies to the Word file of every bid made as this company.";
    _brandLogoB64 = null;
    loadBrandKitFields();
    try { loadBrandKit(); } catch (e) { /* the bid page reads it when it opens */ }   // an open bid shows it at once
  } catch (err) { st.textContent = err.message; }
});
$("bidUserDocUploadInput")?.addEventListener("change", (e) => {
  if (e.target.files && e.target.files.length > 0) {
    uploadBidUserDoc(e.target.files[0]);
  }
});
$("btnBidAddUserDoc")?.addEventListener("click", () => {
  $("bidUserDocUploadInput")?.click();
});
$("docPreviewClose")?.addEventListener("click", closeDocPreviewModal);
$("docPreviewModal")?.addEventListener("click", e => { if (e.target === $("docPreviewModal")) closeDocPreviewModal(); });

function _setupDragAndDrop(labelSelector, inputId, processFilesFn) {
  const label = document.querySelector(labelSelector);
  const input = document.getElementById(inputId);
  if (!label || !input) return;

  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    label.addEventListener(eventName, e => {
      e.preventDefault();
      e.stopPropagation();
    }, false);
  });

  ['dragenter', 'dragover'].forEach(eventName => {
    label.addEventListener(eventName, () => {
      label.classList.add('drag-over');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    label.addEventListener(eventName, () => {
      label.classList.remove('drag-over');
    }, false);
  });

  label.addEventListener('drop', e => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files && files.length) {
      processFilesFn({ target: { files: files } });
    }
  }, false);
}

// Initialize drag & drop for all upload zones
_setupDragAndDrop('label[for="tenderFiles"]', 'tenderFiles', handleFileSelect);
_setupDragAndDrop('label[for="bidTenderFiles"]', 'bidTenderFiles', handleBidFileSelect);
_setupDragAndDrop('label[for="bidCompanyFiles"]', 'bidCompanyFiles', handleBidCompanyDocUpload);
_setupDragAndDrop('label[for="bidWinningBidFiles"]', 'bidWinningBidFiles', handleBidWinningBidUpload);

$("btnUploadCustomTender")?.addEventListener("click", () => (window.openCustomTenderPage ? window.openCustomTenderPage() : openCustomBidModal()));

// The companies the "Bid on custom tender" page offers, with the account default preselected.
window.bidProfileChoices = function () {
  // the company you are working as, as the bid assistant itself opens with (R3.3); the default only when none is chosen
  const list = state.companyProfiles || [];
  const active = list.some((p) => String(p.id) === String(state.activeProfileId)) ? state.activeProfileId : "";
  return { profiles: list, selected: active || state.defaultProfileId };
};

// Hand-over from the "Bid on custom tender" page (pages.js): opens the bid assistant with those details and files already in place.
window.startCustomBid = function (d) {
  // Live retest 16 Dec, 7.5: a tender opened before (its Clarifications, Summary or Deep analysis window) stayed open next
  // to the new tender's bid page, both with a Summary tab, so the first Summary shown was the earlier tender's ("10
  // documents" for a 1-file tender). The earlier tender's window is closed; a run going on there carries on as a task.
  if (typeof closeAnalyseModal === "function" && $("analyseModal") && !$("analyseModal").classList.contains("hidden")) closeAnalyseModal();
  state.uploadedFiles = [];
  state._analyseFilesLoadedFor = null;
  if (typeof renderUploadedFiles === "function") renderUploadedFiles(); // the box is empty on screen too, not only here
  openCustomBidModal();
  const row = {
    title: d.title,
    contracting_authority: d.buyer || "Custom tender",
    description: d.text || "Custom tender opportunity",
    estimated_value_eur: d.value || "—",
    estimated_value: d.value || "",
    procedure: "—",
    procurement_type: "—",
    submission_deadline: d.deadline || "—",
    contract_duration_in_months_or_years_including_any_options_and_renewals: "—",
    source: "custom",
    resource_id: "custom-" + Date.now(),
    url: d.link || "",
  };
  _bidRow = row;
  // Clarification spec N1/N3: the details and pasted text are kept with the tender on the server, so every later run
  // (and a reopen from History) reads the same text and deadline.
  saveCustomTender(row, d.text || "");
  if (d.profileId) {
    setBidProfile(d.profileId);
    rememberBidProfile(rowKey(row), d.profileId);
  }
  state.bidUploadedFiles = (d.files || []).slice();
  renderBidUploadedFiles();
  const ta = $("bidTenderText");
  if (ta && d.text) ta.value = d.text;
  // 8 Dec: the files of a new custom tender were only kept in this browser (the modal had looked for stored files before
  // the tender existed, so nothing was ever sent), and after logging out and in the tender had no documents. A new tender
  // has nothing stored, so its files are sent to the server straight away.
  const key = rowKey(row);
  state._bidUploadsLoadedFor = key;
  const files = state.bidUploadedFiles.filter(f => f && f.filename && f.content).map(f => ({ filename: f.filename, content: f.content }));
  state._bidUploadsStored = { key, map: new Map() };
  // Marked as sent now, so the sync saveBidSupportingDocs starts below has nothing left to send (4.1)
  state._bidUploadsSyncedSig = _bidUploadsSig(state.bidUploadedFiles);
  if (files.length) {
    queueBidUploads(key, files)
      .then((out) => {
        if (!out.ok) {
          state._bidUploadsSyncedSig = "";
          showToastError("Your files are attached but could not be kept for next time: " + out.error);
        }
      })
      .catch(() => {
        state._bidUploadsSyncedSig = "";
        showToastError("Your files are attached but could not be kept for next time. Check your connection and re-attach them.");
      });
  }
  try { if (typeof window.saveBidSupportingDocs === "function") window.saveBidSupportingDocs(); } catch (e) { /* browser copy only */ }
  // Tracked for the company chosen on the form (the Pipeline company filter otherwise hid it under the search-bar company)
  const chosen = (state.companyProfiles || []).find(p => String(p.id) === String(d.profileId));
  if (d.addToPipeline) Promise.resolve(trackTender(row, "watching", undefined, chosen ? chosen.name : "")).catch(() => { /* the bid assistant still opens */ });
};
$("btnHistory")?.addEventListener("click", openHistoryModal);
$("btnCloseHistoryModal")?.addEventListener("click", closeHistoryModal);
$("historySearchInput")?.addEventListener("input", renderHistoryList);
$("historyCompanyFilter")?.addEventListener("change", (e) => {
  const val = e.target.value || "all";
  state._historyFilterTouched = true;
  state.historyCompanyFilter = val;
  e.target.classList.toggle("is-set", val !== "all");
  // A filter on History only filters History: it no longer switches the company used by search and quick-fit
  // (release 7 re-test).
  renderHistoryList();
});
$("historyModal")?.addEventListener("click", (e) => {
  if (e.target === $("historyModal")) closeHistoryModal();
});
document.querySelectorAll("#historyFilterPills .pill").forEach(pill => {
  pill.addEventListener("click", () => {
    state.historyFilterType = pill.dataset.type;
    updateHistoryFilterPillsActive();
    renderHistoryList();
  });
});

