// ── Previous winning bids (Bid Assistant step 5; DOM ids use "5") ────────────────
const BID_WINNING_BIDS_MAX = 5;
let _bidWinningBidsReqId = 0;

function saveSelectedWinningBidIds() {
  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId;
  if (!profileId) return;
  const checkboxes = document.querySelectorAll(".bid-winning-bid-checkbox");
  if (checkboxes.length === 0) return; // Do not overwrite saved selection while the list is empty/not rendered

  const selected = [];
  checkboxes.forEach(cb => {
    if (cb.checked) selected.push(String(cb.dataset.id));
  });
  const key = `bid_wb_ids_${profileId}`;
  lsSet(key, selected);
  savePrefsToServer({ [key]: JSON.stringify(selected) }, true);
}

function getSelectedWinningBidIds() {
  // The step checkbox is the master switch for this step
  const stepCheck = $("bidStepCheck5");
  if (stepCheck && !stepCheck.checked) return [];
  const ids = [];
  document.querySelectorAll(".bid-winning-bid-checkbox:checked").forEach(cb => {
    ids.push(parseInt(cb.dataset.id, 10));
  });
  return ids.slice(0, BID_WINNING_BIDS_MAX);
}

async function loadBidWinningBids(checkIds = null) {
  const reqId = ++_bidWinningBidsReqId;
  const container = $("bidWinningBidsContainer");
  const checklist = $("bidWinningBidsChecklist");
  if (!container || !checklist) return;

  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId || (state.companyProfiles && state.companyProfiles[0] ? state.companyProfiles[0].id : null);
  // M5: the "Let TenderFlow choose" line names whose past bids it picks from
  try {
    const co = (state.companyProfiles || []).find((p) => String(p.id) === String(profileId));
    document.querySelectorAll("[data-bid-co]").forEach((el) => { el.textContent = co ? co.name : "this company"; });
  } catch (e) { /* wording only */ }
  if (!profileId) {
    container.classList.add("hidden");
    state.bidWinningBidsLoaded = false;
    return;
  }

  const savedKey = `bid_wb_ids_${profileId}`;
  let savedIds = null;
  const serverPref = state.userPrefs && state.userPrefs[savedKey];
  if (serverPref) {
    try {
      savedIds = typeof serverPref === "string" ? JSON.parse(serverPref) : serverPref;
    } catch (e) {
      console.warn("Failed to parse saved winning bid selection:", e);
    }
  }
  const localSaved = lsGet(savedKey, null);
  if (!Array.isArray(savedIds) && Array.isArray(localSaved)) savedIds = localSaved;

  const hasSavedState = Array.isArray(savedIds);
  // Newly uploaded bids take priority over the previously saved selection
  const orderedIds = [...new Set([...(checkIds || []), ...(hasSavedState ? savedIds : [])].map(String))];

  try {
    const res = await fetch(`/api/winning-bids?profile_id=${encodeURIComponent(profileId)}`);
    if (reqId !== _bidWinningBidsReqId) return; // Superseded by a newer request
    if (!res.ok) throw new Error("Failed to load winning bids");
    const data = await res.json();
    if (reqId !== _bidWinningBidsReqId) return;

    const items = (data && data.items) || [];
    bindWinningBidsChecklist(checklist);

    if ($("bidPastLibEmpty")) $("bidPastLibEmpty").hidden = items.length > 0;
    if (!items.length) {
      drawWinningBids(checklist, []);
      container.classList.add("hidden");
      return;
    }
    container.classList.remove("hidden");

    // Drop ids of deleted bids and respect the cap. Nothing is pre-selected: a past bid shapes the draft, so the
    // user ticks it on purpose (fix plan R5), and the pre-generation box lists the ticked ones.
    const existingIds = new Set(items.map(it => String(it.id)));
    const selectedIds = orderedIds.filter(id => existingIds.has(id)).slice(0, BID_WINNING_BIDS_MAX);
    const checkedIds = new Set(selectedIds);

    drawWinningBids(checklist, winningBidsModel(items, checkedIds));
  } catch (err) {
    console.error("Error loading winning bids:", err);
  } finally {
    if (reqId === _bidWinningBidsReqId) {
      state.bidWinningBidsLoaded = true;
      saveSelectedWinningBidIds();
      updateBidStepSummary(5);
    }
  }
}

// The past bids in the bid window's step 5 as plain rows; drawn by winningBidsHtml() or by React (Documents.tsx, WinningBids)
function winningBidsModel(items, checkedIds) {
  return items.map((it) => ({
    id: String(it.id), checked: checkedIds.has(String(it.id)), title: String(it.title ?? ""), tip: String(it.file_name || it.title || ""),
    line: [it.buyer, it.contract_year].filter(Boolean).map(String).join(" · "), uploaded: String(formatDocDateTime(it.uploaded_at) ?? ""),
    lost: String(it.outcome || "") === "lost", outcome: it.outcome === "won" ? "won" : it.outcome === "lost" ? "lost" : "pend",
  }));
}
function winningBidsHtml(rows) {
  return rows.map((r) => `<label class="bid-libitem" title="${esc(r.tip)}">` +
    `<input type="checkbox" id="winning-bid-${esc(r.id)}" class="bid-winning-bid-checkbox" data-id="${esc(r.id)}"${r.checked ? " checked" : ""} />` +
    `<div class="t">${esc(r.title)}<span>${esc((r.line ? r.line + " · " : "") + "uploaded " + r.uploaded + (r.lost ? " · tone and layout only, no reusable text" : ""))}</span></div>` +
    `<span class="bid-badge ${r.outcome}">${r.outcome === "won" ? "Won" : r.outcome === "lost" ? "Lost" : "Outcome pending"}</span>` +
    `<button type="button" class="bid-lib-del btn-winning-bid-delete" data-del="${esc(r.id)}" title="Delete from my library" aria-label="Delete ${esc(r.title)} from my library">🗑️</button></label>`).join("");
}
let _winningBidRows = [];   // the rows last drawn (Delete asks about the bid by its title)
function drawWinningBids(el, rows) {
  _winningBidRows = rows;
  if (!window.TFDraw || !window.TFDraw("winningBids", el, { rows })) el.innerHTML = winningBidsHtml(rows);
}
// One listener for every row ever drawn here: the tick (with the cap) and Delete
function bindWinningBidsChecklist(checklist) {
  if (checklist.dataset.bound) return;
  checklist.dataset.bound = "1";
  checklist.addEventListener("change", (e) => {
    const box = e.target.closest && e.target.closest(".bid-winning-bid-checkbox");
    if (!box) return;
    if (box.checked && document.querySelectorAll(".bid-winning-bid-checkbox:checked").length > BID_WINNING_BIDS_MAX) {
      box.checked = false;
      showAlert(`You can reference up to ${BID_WINNING_BIDS_MAX} winning bids at a time. Untick one first.`);
      return;
    }
    const stepCheck = $("bidStepCheck5");
    if (stepCheck && stepCheck.disabled && box.checked) stepCheck.checked = true;
    saveSelectedWinningBidIds();
    updateBidStepSummary(5);
    saveBidStepCheckStates();
  });
  checklist.addEventListener("click", (e) => {
    const del = e.target.closest && e.target.closest(".btn-winning-bid-delete");
    if (!del) return;
    e.preventDefault();
    e.stopPropagation();
    const row = _winningBidRows.find((r) => r.id === del.dataset.del);
    deleteBidWinningBid(del.dataset.del, row ? row.title : "");
  });
}

async function deleteBidWinningBid(bidId, title) {
  if (!await showConfirm(`Delete the winning bid "${title}"? It will no longer be used as reference for any proposal.`)) return;
  try {
    const res = await fetch(`/api/winning-bids/${bidId}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "Delete failed");
    await loadBidWinningBids();
  } catch (err) {
    await showAlert("Error deleting winning bid: " + err.message);
  }
}

async function handleBidWinningBidUpload(e) {
  if (e.target._isUploading) return;
  const files = e.target.files;
  if (!files || !files.length) return;

  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId;
  if (!profileId) {
    await showAlert("Please select a Bidding Company Profile first.");
    if (e.target.value !== undefined) e.target.value = "";
    return;
  }

  e.target._isUploading = true;
  const status = $("bidWinningBidStatus");
  // Release 12: progress shows in the drop box itself, as in the prototype
  const drop = $("bidPastDrop"), dropText = $("bidPastDropText"), bar = $("bidPastBar");
  const progress = (text, pct) => {
    if (dropText) dropText.textContent = text;
    if (bar) { bar.hidden = pct == null; const i = bar.querySelector("i"); if (i) i.style.width = (pct || 0) + "%"; }
  };
  const uploadedIds = [];
  const doneNames = [];
  const errors = [];
  try {
    for (const file of Array.from(files)) {
      if (drop) drop.classList.add("has");
      progress(`Reading ${file.name}…`, 30);
      if (file.size > 50 * 1024 * 1024) {
        errors.push(`${file.name}: exceeds the 50MB limit`);
        continue;
      }
      const formData = new FormData();
      formData.append("file", file);
      formData.append("profile_id", profileId);
      formData.append("outcome", $("bidPastBidOutcome")?.value || "unknown");
      try {
        const res = await fetch("/api/winning-bids", { method: "POST", body: formData });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || "Upload failed");
        uploadedIds.push(data.item.id);
        doneNames.push(file.name);
      } catch (err) {
        errors.push(`${file.name}: ${err.message}`);
      }
    }
    if (uploadedIds.length) {
      const stepCheck = $("bidStepCheck5");
      if (stepCheck) {
        stepCheck.disabled = false;
        stepCheck.checked = true;
      }
      // Release 11: say what happens next, then show the bid in the list, selected for this bid, with what was learned.
      progress("Learning style…", 70);
      await loadBidWinningBids(uploadedIds);
      saveBidStepCheckStates();
      if (typeof rememberPastBidPrefs === "function") rememberPastBidPrefs();
      if (typeof refreshWillUse === "function") await refreshWillUse();
      _lastStyleData = null;
      if (typeof renderBidPreview === "function") renderBidPreview();
      progress(`${doneNames.join(", ")} · style learned. It is ticked under "Choose from my uploaded bids".`, 100);
      setTimeout(() => { if (bar) bar.hidden = true; }, 1500);
    } else {
      if (drop) drop.classList.remove("has");
      progress("Drop a past bid here, or click to choose", null);
    }
  } finally {
    if (status) status.innerHTML = "";
    if (e.target.value !== undefined) e.target.value = "";
    e.target._isUploading = false;
  }
  if (errors.length) await showAlert("Some files could not be added:\n" + errors.join("\n"));
}

// Upload guard flag to prevent double-click uploads
let _isUploadingUserDoc = false;

async function uploadBidUserDoc(file) {
  // Guard: prevent duplicate uploads if one is already in progress
  if (_isUploadingUserDoc) {
    console.log("Upload already in progress, ignoring duplicate request");
    return;
  }
  
  const profileId = $("bidCompanyProfileSelect")?.value;
  if (!profileId) {
    await showAlert("Please select a Bidding Company Profile first.");
    return;
  }

  if (file.size > 500 * 1024 * 1024) {
    await showAlert("File exceeds the 500MB size limit.");
    return;
  }

  const btn = $("btnBidAddUserDoc");
  const fileInput = $("bidUserDocUploadInput");
  if (!btn) return;
  
  // Set guard and disable UI
  _isUploadingUserDoc = true;
  btn.disabled = true;
  if (fileInput) fileInput.disabled = true;
  drawAddDocButton(btn, true);

  const formData = new FormData();
  formData.append("file", file);

  try {
    const res = await fetch(`/api/company-profiles/${profileId}/documents`, {
      method: "POST",
      body: formData
    });
    if (!res.ok) {
      const d = await res.json();
      throw new Error(d.error || "Upload failed");
    }
    const data = await res.json();
    if (data.ok && data.document) {
      await loadBidUserDocsChecklist(data.document.id);
    } else {
      await showAlert("Upload failed: " + data.error);
    }
  } catch (err) {
    await showAlert("Upload error: " + err.message);
  } finally {
    // Release guard and re-enable UI
    _isUploadingUserDoc = false;
    btn.disabled = false;
    if (fileInput) {
      fileInput.disabled = false;
      fileInput.value = "";
    }
    drawAddDocButton(btn, false);
  }
}

// The bid window's "Add Document" button: its label, or a spinner while a file uploads
function addDocButtonHtml(v) {
  return v.busy ? `<span class="fit-card__spinner" style="width:10px; height:10px; border-width:1.5px; margin-right:4px; display:inline-block; vertical-align:middle;"></span>Uploading…` : "＋ Add Document";
}
function drawAddDocButton(btn, busy) {
  if (!window.TFDraw || !window.TFDraw("addDocButton", btn, { busy })) btn.innerHTML = addDocButtonHtml({ busy });
}

function openDocPreviewModal(filename, text) {
  const title = $("docPreviewModalTitle");
  if (title) title.textContent = filename || "Document Preview";
  const sub = $("docPreviewModalSubtitle");
  if (sub) sub.textContent = "Extracted Text Content";

  const contentDiv = $("docPreviewContent");
  if (contentDiv) {
    drawDocPreview(contentDiv, text && text.trim() ? { kind: "text", text } : { kind: "empty" });
  }
  const previewModal = $("docPreviewModal");
  // Can be triggered from inside abModal/userDocumentsModal/bidModal —
  // re-parenting to the end of <body> guarantees it paints on top of them.
  if (previewModal) document.body.appendChild(previewModal);
  previewModal?.classList.remove("hidden");
}

function closeDocPreviewModal() {
  $("docPreviewModal")?.classList.add("hidden");
}

async function previewUserDocument(docId, profileId = null, filename = "") {
  const modal = $("docPreviewModal");
  if (!modal) return;

  const contentDiv = $("docPreviewContent");
  if (contentDiv) {
    drawDocPreview(contentDiv, { kind: "loading" });
  }
  const title = $("docPreviewModalTitle");
  if (title) title.textContent = filename || "Document Preview";
  const sub = $("docPreviewModalSubtitle");
  if (sub) sub.textContent = "Loading...";
  modal.classList.remove("hidden");

  // Check if document is PDF to render natively in iframe
  if (filename.toLowerCase().endsWith(".pdf")) {
    const downloadUrl = profileId
      ? `/api/company-profiles/${profileId}/documents/${docId}/download?inline=true`
      : `/api/user-documents/${docId}/download?inline=true`;

    if (sub) sub.textContent = "PDF Viewer";
    if (contentDiv) {
      drawDocPreview(contentDiv, { kind: "pdf", url: downloadUrl });
    }
    return;
  }

  try {
    const url = profileId
      ? `/api/company-profiles/${profileId}/documents/${docId}/preview`
      : `/api/user-documents/${docId}/preview`;

    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load document preview");
    const data = await res.json();
    if (data.ok) {
      openDocPreviewModal(data.filename, data.preview_text);
    } else {
      if (contentDiv) drawDocPreview(contentDiv, { kind: "error", text: data.error });
    }
  } catch (err) {
    if (contentDiv) drawDocPreview(contentDiv, { kind: "error", text: err.message });
  }
}

// What the document preview window shows: { kind: "loading" | "text" | "empty" | "pdf" | "error", text, url }
function docPreviewHtml(v) {
  if (v.kind === "loading") return `<div style="display:flex; justify-content:center; align-items:center; height:100px;"><span class="fit-card__spinner" style="width:24px; height:24px; border-width:2.5px;"></span><span style="margin-left:8px; font-size:13px; color:var(--muted);">Extracting content…</span></div>`;
  if (v.kind === "empty") return `<em style="color: var(--muted);">No readable text could be extracted from this file. It may be empty or in an unsupported format.</em>`;
  if (v.kind === "pdf") return `<iframe src="${esc(v.url)}" style="width:100%; height:550px; border:none; border-radius:6px; background:#fff;"></iframe>`;
  if (v.kind === "error") return `<div style="color: #b91c1c; font-weight:600;">Error: ${esc(v.text)}</div>`;
  return esc(v.text);
}
function drawDocPreview(el, v) {
  if (!window.TFDraw || !window.TFDraw("docPreview", el, v)) el.innerHTML = docPreviewHtml(v);
}

// Fills the Documents company box from `profiles` in one go (client feedback R3.4: it was cleared, then filled after a network
// wait, so two loads close together listed every company twice). One option per company id, whatever is passed in.
function populateUserDocsCompanyFilter(profiles) {
  const filter = $("userDocsCompanyFilter");
  if (!filter) return;
  const currentVal = filter.value || "";
  const seen = new Set();
  const list = (profiles || []).filter((p) => p && p.id != null && !seen.has(String(p.id)) && seen.add(String(p.id)));
  const opts = [new Option("📁 All Documents", "all"), new Option("Global", "global")];
  list.forEach((p) => opts.push(new Option(p.is_default ? `${p.name} (Default)` : p.name, String(p.id))));
  filter.replaceChildren(...opts);

  const wanted = state.docsProfileWanted;
  state.docsProfileWanted = "";
  const has = (v) => list.some((p) => String(p.id) === String(v));
  if (wanted && has(wanted)) filter.value = String(wanted);
  else if (currentVal === "global" || (currentVal && currentVal !== "all" && has(currentVal))) filter.value = currentVal;
  else filter.value = "all"; // a company filter would hide documents that belong to no company (the list looked empty)
}

function filterAndRenderUserDocuments() {
  const filter = $("userDocsCompanyFilter");
  const filterVal = filter ? filter.value : "all";
  let docs = state.userDocuments || [];

  if (filterVal === "global") {
    docs = docs.filter(d => d.type !== "profile");
  } else if (filterVal !== "all") {
    const profileId = parseInt(filterVal);
    docs = docs.filter(d => d.type === "profile" && d.profile_id === profileId);
  }

  renderUserDocuments(docs);
  renderDocFilterChips();
}

// Chips with counts beside the Documents list; the (hidden) select stays the source of truth for the filter.
// v = {chips:[{value, label, count, on}]}
function docChipsHtml(v) {
  return v.chips.map((c) => `<button type="button" class="pg-chip${c.on ? " is-on" : ""}" data-value="${esc(c.value)}">${esc(c.label)} <span>${c.count}</span></button>`).join("");
}

function renderDocFilterChips() {
  const box = $("userDocsChips");
  const sel = $("userDocsCompanyFilter");
  if (!box || !sel) return;
  const all = state.userDocuments || [];
  const countFor = (v) => v === "all" ? all.length
    : v === "global" ? all.filter(d => d.type !== "profile").length
    : all.filter(d => d.type === "profile" && String(d.profile_id) === v).length;
  const v = { chips: [...sel.options].map((o) => ({
    value: o.value,
    label: o.value === "all" ? "All" : o.textContent.replace(/^[^\w]+/, "").replace(/\s*\(Default\)$/, ""),
    count: countFor(o.value),
    on: sel.value === o.value,
  })) };
  if (!window.TFDraw || !window.TFDraw("docChips", box, v)) box.innerHTML = docChipsHtml(v);
  box.querySelectorAll("button.pg-chip").forEach((b, i) => {
    b.addEventListener("click", () => { sel.value = v.chips[i].value; sel.dispatchEvent(new Event("change", { bubbles: true })); });
  });
}

let _userDocsLoadSeq = 0;
// Read the documents list as the app opens (e.g. straight after signing in), so the Documents page has it at once
// instead of starting the read only when it is opened.
function prefetchUserDocuments() {
  fetch("/api/user-documents").then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (d && d.ok && !state.userDocuments) state.userDocuments = d.documents || [];
  }).catch(() => { /* the page reads them again when opened */ });
}
async function loadUserDocuments() {
  const list = $("profileDocsList");
  if (!list) return;
  const seq = ++_userDocsLoadSeq; // only the newest load draws: an older one finishing late must not add to it (R3.4)

  // Companies already known are listed at once; the list and the documents are then fetched together, not one after the other.
  if (Array.isArray(state.companyProfiles) && state.companyProfiles.length) populateUserDocsCompanyFilter(state.companyProfiles);
  if (!(state.userDocuments || []).length) {
    drawDocsState(list, { kind: "loading" });
  } else {
    filterAndRenderUserDocuments();
  }
  try {
    // The documents are drawn as soon as they arrive; the company list only adds the filter chips, so it is not waited for.
    // (Signing in again starts the documents read at once, see prefetchUserDocuments, so this is usually already answered.)
    const profP = fetch("/api/company-profiles").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((profRes) => {
      if (seq !== _userDocsLoadSeq || !profRes || !profRes.ok || !Array.isArray(profRes.profiles)) return;
      state.companyProfiles = profRes.profiles;
      const defProfile = profRes.profiles.find((p) => p.is_default) || profRes.profiles[0];
      if (defProfile && !state.defaultProfileId) state.defaultProfileId = String(defProfile.id);
      const before = $("userDocsCompanyFilter")?.value;
      populateUserDocsCompanyFilter(state.companyProfiles);
      if (state.userDocuments && $("userDocsCompanyFilter")?.value !== before) filterAndRenderUserDocuments();
      else renderDocFilterChips();
    });
    const docsRes = await fetch("/api/user-documents");
    if (seq !== _userDocsLoadSeq) return;
    if (!docsRes.ok) throw new Error("Failed to load documents");
    const data = await docsRes.json();
    if (seq !== _userDocsLoadSeq) return;
    if (data.ok) {
      state.userDocuments = data.documents || [];
      filterAndRenderUserDocuments();
    } else {
      drawDocsState(list, { kind: "error", text: data.error });
    }
    await profP;
  } catch (err) {
    if (seq === _userDocsLoadSeq) drawDocsState(list, { kind: "error", text: err.message });
  }
}
// The documents list while it loads, or why it could not
function docsStateHtml(v) {
  return v.kind === "loading"
    ? `<div class="profile-doc-loading"><span class="fit-card__spinner" style="margin-right:8px; vertical-align: middle;"></span>Loading documents…</div>`
    : `<div class="profile-doc-error">Error: ${esc(v.text)}</div>`;
}
function drawDocsState(el, v) {
  if (!window.TFDraw || !window.TFDraw("docsState", el, v)) el.innerHTML = docsStateHtml(v);
}

// Status, bar length and wording for a document's expiry date (Documents page)
function docExpiryInfo(doc) {
  if (!doc.expiry_date) return { cls: "none", label: "No expiry", note: "No expiry", pct: 100, title: "No expiry date set. Use Dates to add one." };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const exp = new Date(doc.expiry_date + (String(doc.expiry_date).includes("T") ? "" : "T00:00:00"));
  if (isNaN(exp.getTime())) return { cls: "none", label: "No expiry", note: "No expiry", pct: 100, title: "" };
  const days = Math.ceil((exp - today) / 86400000);
  const when = formatDocDate(doc.expiry_date);
  if (days < 0) return { cls: "expired", label: "Expired", note: `Expired ${when}`, pct: 100, title: `Expired ${Math.abs(days)} day(s) ago` };
  if (days <= 30) return { cls: "soon", label: "Expiring", note: days <= 1 ? "Expires today or tomorrow" : `Expires in ${days} days`, pct: Math.max(8, Math.round(days / 365 * 100)), title: `Expires ${when}` };
  const mon = exp.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  return { cls: "valid", label: "Valid", note: `Valid to ${mon}`, pct: Math.min(100, Math.max(12, Math.round(days / 365 * 100))), title: `Valid until ${when}` };
}

const DOC_FILE_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`;

// The Documents list as HTML from a plain model (React draws the same, see frontend/src/screens/Documents.tsx).
// v = {others} when there is nothing to list, else {rows:[{id, filename, url, desc, dup, badge, exp:{cls,pct,note,title,label}}]}
function userDocsListHtml(v) {
  if (!v.rows) {
    const n = v.others;
    return n
      ? `<div class="profile-doc-empty">No documents for this company. ${n} other document${n === 1 ? "" : "s"} ${n === 1 ? "is" : "are"} under <strong>All Documents</strong>.</div>`
      : `<div class="profile-doc-empty">No documents uploaded yet. Add files to help tailor bid proposals. Files attached to Answer Bank answers stay with those answers and are not listed here.</div>`;
  }
  return v.rows.map((r) => `<div class="profile-doc-row dc-row">
      <input type="checkbox" class="dc-pick" data-id="${esc(r.id)}" aria-label="Select ${esc(r.filename)}" />
      <div class="dc-icon" aria-hidden="true">${DOC_FILE_SVG}</div>
      <div class="dc-main">
        <a class="profile-doc-row__name" href="${esc(r.url)}" target="_blank" title="Click to download">${esc(r.filename)}</a>
        <div class="dc-desc">${esc(r.desc)} ${r.dup ? '<span class="dc-dup" title="This file is already listed above. Delete one copy.">Duplicate</span>' : ""}</div>
      </div>
      <span class="dc-badge">${esc(r.badge)}</span>
      <div class="dc-expiry doc-dates-prompt" title="${esc(r.exp.title)}">
        <div class="dc-bar"><i class="dc-bar--${esc(r.exp.cls)}" style="width:${Number(r.exp.pct) || 0}%"></i></div>
        <span>${esc(r.exp.note)}</span>
      </div>
      <span class="dc-status dc-status--${esc(r.exp.cls)}">${esc(r.exp.label)}</span>
      <div class="dc-actions">
        <button type="button" class="btn-doc-edit-dates" title="Set issue and expiry dates">Dates</button>
        <button type="button" class="profile-doc-row__preview" title="Preview document">View</button>
        <a href="${esc(r.url)}" target="_blank" title="Download document">Download</a>
        <button type="button" class="dc-move" title="Move to another company">Move to company</button>
        <button type="button" class="profile-doc-row__delete dc-del" data-id="${esc(r.id)}" title="Delete document">Delete</button>
      </div>
    </div>`).join("");
}

function renderUserDocuments(docs) {
  const list = $("profileDocsList");
  if (!list) return;
  // Client test 14 Dec: with SPECTRUM picked, the banner listed M A SECURITY's certificates. It warns about the documents
  // shown, i.e. the company picked (All Documents: every one, each named with its company).
  renderDocExpiryAlertsBanner(docs, "userDocsAlertBanner");
  let v;
  if (docs.length === 0) {
    v = { others: (state.userDocuments || []).length };
  } else {
    const dupIds = duplicateDocIds(docs);
    v = { rows: docs.map((doc) => {
      const isGlobal = !(doc.type === "profile" && doc.company_name);
      return {
        id: String(doc.id),
        filename: doc.filename || "",
        url: doc.type === "profile"
          ? `/api/company-profiles/${doc.profile_id}/documents/${doc.id}/download`
          : `/api/user-documents/${doc.id}/download`,
        // Validity: how long is left on the document, shown as a bar plus a status pill
        exp: docExpiryInfo(doc),
        dup: dupIds.has(String(doc.id)),
        desc: (isGlobal ? "Applies to all profiles" : "") + (doc.file_size ? `${isGlobal ? " · " : ""}${cpFormatBytes(doc.file_size)}` : ""),
        badge: isGlobal ? "Global" : (doc.company_name || ""),
      };
    }) };
  }
  if (!window.TFDraw || !window.TFDraw("userDocs", list, v)) list.innerHTML = userDocsListHtml(v);
  if (!v.rows) return;

  list.querySelectorAll(".dc-row").forEach((row, i) => {
    const doc = docs[i];
    if (!doc) return;
    const dates = (e) => { e.preventDefault(); e.stopPropagation(); openDocDatesModal(doc, doc.type, doc.profile_id); };
    row.querySelector(".btn-doc-edit-dates")?.addEventListener("click", dates);
    row.querySelector(".doc-dates-prompt")?.addEventListener("click", dates);
    row.querySelector(".profile-doc-row__preview")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      previewUserDocument(doc.id, doc.profile_id, doc.filename);
    });
    row.querySelector(".profile-doc-row__delete")?.addEventListener("click", () => {
      deleteUserDocument(doc.id, doc.filename, doc.type, doc.profile_id);
    });
    row.querySelector(".dc-move")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      moveUserDocuments([doc]);
    });
    const pick = row.querySelector(".dc-pick");
    if (pick) {
      pick.checked = _docsPicked.has(docPickKey(doc));
      pick.addEventListener("change", () => {
        if (pick.checked) _docsPicked.add(docPickKey(doc)); else _docsPicked.delete(docPickKey(doc));
        drawDocsBulkBar();
      });
    }
  });
  drawDocsBulkBar();
}

// ── Move to company (v5 T1) ──────────────────────────────────────────────────────────────────────────────────────
// Each row can move to another company or to Global; ticked rows move together from the bar above the list.
const _docsPicked = new Set();
const docPickKey = (doc) => `${doc.type === "profile" ? "p" : "u"}:${doc.id}`;
function drawDocsBulkBar() {
  const list = $("profileDocsList");
  if (!list) return;
  let bar = $("userDocsBulk");
  const known = new Set((state.userDocuments || []).map(docPickKey));
  [..._docsPicked].forEach((k) => { if (!known.has(k)) _docsPicked.delete(k); });
  const n = _docsPicked.size;
  // Outstanding issues 18 Dec, T1: moving several documents at once was there (tick the rows) but nothing said so, so the
  // testers moved them one by one. With two or more documents shown the bar is always there: it says how, and "Select all".
  const shown = Array.from(list.querySelectorAll(".dc-pick"));
  if (!n && shown.length < 2) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "userDocsBulk";
    bar.className = "dc-bulk";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Selected documents");
    list.parentNode.insertBefore(bar, list);
  }
  const allShown = shown.length > 0 && shown.every((cb) => cb.checked);
  bar.classList.toggle("dc-bulk--hint", !n);
  bar.innerHTML = (n ? `<span>${n} document${n === 1 ? "" : "s"} selected</span>`
      + ` <button type="button" class="pg-btn" data-bulk="move">Move ${n === 1 ? "it" : `all ${n}`} to company</button>`
    : `<span>Tick documents to move several to another company at once.</span>`)
    + (!allShown && shown.length > 1 ? ` <button type="button" class="pg-btn" data-bulk="all">Select all ${shown.length}</button>` : "")
    + (n ? ` <button type="button" class="pg-btn" data-bulk="clear">Clear selection</button>` : "");
  bar.querySelector('[data-bulk="move"]')?.addEventListener("click", () => {
    const docs = (state.userDocuments || []).filter((d) => _docsPicked.has(docPickKey(d)));
    moveUserDocuments(docs);
  });
  bar.querySelector('[data-bulk="all"]')?.addEventListener("click", () => {
    shown.forEach((cb) => { if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); } });
  });
  bar.querySelector('[data-bulk="clear"]')?.addEventListener("click", () => { _docsPicked.clear(); filterAndRenderUserDocuments(); });
}

// Which company a document belongs to: a dialog listing the companies and Global. Resolves a profile id (string),
// "global", or null when cancelled. `opts.title`, `opts.intro`, `opts.ok`, `opts.current` (the value ticked first).
function pickDocsCompany(opts) {
  return new Promise((resolve) => {
    const profiles = (state.companyProfiles || []).filter((p) => p && p.id != null);
    const ov = document.createElement("div");
    ov.className = "modal-overlay dc-pickco";
    ov.style.zIndex = "20000";
    const first = opts.current || "";
    const radio = (value, label, sub) => `<label class="dc-pickco__opt"><input type="radio" name="dcPickCo" value="${esc(value)}"${String(value) === String(first) ? " checked" : ""} />`
      + ` <span><strong>${esc(label)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span></label>`;
    ov.innerHTML = `<div class="modal dc-pickco__box" role="dialog" aria-modal="true" aria-labelledby="dcPickCoTitle">
        <h3 id="dcPickCoTitle">${esc(opts.title)}</h3>
        ${opts.intro ? `<p>${esc(opts.intro)}</p>` : ""}
        <div class="dc-pickco__list">${profiles.map((p) => radio(String(p.id), p.name, p.is_default ? "Default company" : "")).join("")}
        ${radio("global", "Global", "Every company can use it")}</div>
        <div class="dc-pickco__btns"><button type="button" class="pg-btn" data-pick="cancel">Cancel</button>
        <button type="button" class="pg-btn pg-btn--gold" data-pick="ok"${first ? "" : " disabled"}>${esc(opts.ok || "OK")}</button></div>
      </div>`;
    const okBtn = ov.querySelector('[data-pick="ok"]');
    const done = (value) => {
      document.removeEventListener("keydown", onKey, true);
      ov.remove();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); done(null); }
      else if (e.key === "Enter" && !okBtn.disabled) { e.preventDefault(); e.stopImmediatePropagation(); okBtn.click(); }
    };
    document.addEventListener("keydown", onKey, true);
    ov.addEventListener("change", () => { okBtn.disabled = !ov.querySelector('input[name="dcPickCo"]:checked'); });
    ov.querySelector('[data-pick="cancel"]').onclick = () => done(null);
    okBtn.onclick = () => done(ov.querySelector('input[name="dcPickCo"]:checked')?.value || null);
    ov.addEventListener("click", (e) => { if (e.target === ov) done(null); });
    document.body.appendChild(ov);
    (ov.querySelector('input[name="dcPickCo"]:checked') || ov.querySelector('input[name="dcPickCo"]'))?.focus();
  });
}

async function moveUserDocuments(docs) {
  if (!docs || !docs.length) return;
  const one = docs.length === 1;
  const from = new Set(docs.map((d) => (d.type === "profile" ? String(d.profile_id) : "global")));
  const to = await pickDocsCompany({
    title: one ? `Move “${docs[0].filename}”` : `Move ${docs.length} documents`,
    intro: one ? "Choose the company it belongs to. It then shows under that company, in its expiry alerts and in its bids."
      : "Choose the company they belong to. They then show under that company, in its expiry alerts and in its bids.",
    ok: "Move",
  });
  if (!to || (from.size === 1 && from.has(to))) return;
  try {
    const res = await fetch("/api/user-documents/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: docs.map((d) => ({ id: d.id, type: d.type })), to }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "The documents could not be moved.");
    const name = to === "global" ? "Global" : ((state.companyProfiles || []).find((p) => String(p.id) === String(to))?.name || "that company");
    _docsPicked.clear();
    await loadUserDocuments();
    if (typeof _showToast === "function") _showToast(`${data.moved.length} document${data.moved.length === 1 ? "" : "s"} moved to ${name}.`, "success");
  } catch (err) {
    await showAlert(err.message || "The documents could not be moved.");
  }
}

// Uploads from the Documents page: with "All" or "Global" picked above the list, the company is asked first, once for
// every file dropped or chosen together (v5 T1: they went to the default company with no question).
async function uploadUserDocuments(files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  const filterVal = $("userDocsCompanyFilter")?.value || "all";
  let target = filterVal;
  if (filterVal === "all" || filterVal === "global") {
    const def = (state.companyProfiles || []).find((p) => p.is_default);
    target = await pickDocsCompany({
      title: "Which company is this for?",
      intro: list.length === 1 ? `“${list[0].name}”` : `${list.length} files`,
      ok: "Upload",
      current: filterVal === "global" ? "global" : (def ? String(def.id) : ""),
    });
    if (!target) return;
  }
  for (const f of list) await uploadUserDocument(f, target);
}

async function deleteUserDocument(docId, filename, type, profileId) {
  if (!await showConfirm(`Are you sure you want to delete the document "${filename}"?`)) return;
  try {
    const url = type === 'profile'
      ? `/api/company-profiles/${profileId}/documents/${docId}`
      : `/api/user-documents/${docId}`;
    const res = await fetch(url, {
      method: "DELETE"
    });
    if (!res.ok) throw new Error("Delete failed");
    const data = await res.json();
    if (data.ok) {
      await loadUserDocuments();
    } else {
      await showAlert("Delete failed: " + data.error);
    }
  } catch (err) {
    await showAlert("Error deleting document: " + err.message);
  }
}

// The Documents page's upload zone: the drop target (with its file box), or the file being uploaded
function uploadZoneHtml(v) {
  if (v.uploading != null) {
    return `<div class="cp-upload-loading"><div class="fit-card__spinner" style="margin-bottom:12px; width:28px; height:28px; border-width:3px;"></div>` +
      `<div style="font-weight:600; font-size:13px;">Uploading ${esc(v.uploading)}…</div>` +
      `<div style="color:var(--muted); font-size:11px; margin-top:4px;">Please do not close this window</div></div>`;
  }
  return `<span class="profile-upload-zone__icon">📤</span><div class="profile-upload-zone__text">Drag &amp; drop files here or <span class="profile-upload-zone__link">browse</span></div>` +
    `<div class="profile-upload-zone__sub">Supports PDF, Word, TXT, Excel, ZIP up to 500MB</div><input type="file" id="profileFileInput" style="display:none" multiple />`;
}
function drawUploadZone(zone, uploading) {
  const v = { uploading };
  if (!window.TFDraw || !window.TFDraw("uploadZone", zone, v)) zone.innerHTML = uploadZoneHtml(v);
}

async function uploadUserDocument(file, target) {
  if (file.size > 500 * 1024 * 1024) {
    await showAlert("File exceeds the 500MB size limit.");
    return;
  }

  // The same file twice (same name and size) is almost always a double click or a second try (Re-test 3 DC1): ask first.
  const twin = (state.userDocuments || []).find((d) => docNameKey(d.filename) === docNameKey(file.name) && Number(d.file_size) === file.size);
  if (twin) {
    const again = await window.showConfirm(
      `"${file.name}" is already in your documents (same name and size). Upload it again?`,
      "Already uploaded",
      { okText: "Upload again", cancelText: "Cancel", danger: false }
    );
    if (!again) return;
  }

  const zone = $("profileUploadZone");

  // the company chosen for this upload (uploadUserDocuments asks when "All" or "Global" is picked); "global" = every company
  const filterVal = target || $("userDocsCompanyFilter")?.value || "all";
  let targetProfileId = null;
  if (filterVal && filterVal !== "all" && filterVal !== "global") targetProfileId = filterVal;
  else if (filterVal === "all" && !target && state.activeProfileId) targetProfileId = state.activeProfileId;

  if (zone) {
    drawUploadZone(zone, file.name);
  }

  const formData = new FormData();
  formData.append("file", file);
  if (targetProfileId) {
    formData.append("profile_id", targetProfileId);
  }
  const issueInput = $("userDocsIssueDate") || $("cpDocIssueDate");
  const expiryInput = $("userDocsExpiryDate") || $("cpDocExpiryDate");
  if (issueInput && issueInput.value) {
    formData.append("issue_date", issueInput.value);
  }
  if (expiryInput && expiryInput.value) {
    formData.append("expiry_date", expiryInput.value);
  }

  try {
    const url = targetProfileId
      ? `/api/company-profiles/${targetProfileId}/documents`
      : `/api/user-documents`;

    const res = await fetch(url, {
      method: "POST",
      body: formData
    });
    if (!res.ok) {
      const d = await res.json();
      throw new Error(d.error || "Upload failed");
    }
    const data = await res.json();
    if (!data.ok) {
      await showAlert("Upload failed: " + data.error);
    } else if (data.document && data.document.id != null) {
      // listed at once, under its company, before the list is read again (live re-test 5.1: the row and the company's
      // count did not change after an upload until the page was reopened)
      const prof = targetProfileId ? (state.companyProfiles || []).find((p) => String(p.id) === String(targetProfileId)) : null;
      const doc = Object.assign({}, data.document, {
        uploaded_at: new Date().toISOString(), type: targetProfileId ? "profile" : "user",
        profile_id: targetProfileId ? Number(targetProfileId) : null, company_name: prof ? prof.name : null,
      });
      state.userDocuments = [doc].concat((state.userDocuments || []).filter((d) => !(d.type === doc.type && String(d.id) === String(doc.id))));
      filterAndRenderUserDocuments();
    }
  } catch (err) {
    await showAlert("Upload error: " + err.message);
  } finally {
    if (zone) {
      drawUploadZone(zone, null);
    }
    profileBindUploadTriggers();
    await loadUserDocuments();
  }
}

function profileBindUploadTriggers() {
  const zone = $("profileUploadZone");
  const input = $("profileFileInput");
  if (zone && input) {
    zone.onclick = (e) => {
      if (e.target !== input) input.click();
    };
    input.onchange = async () => {
      if (input.files && input.files.length > 0) {
        const files = Array.from(input.files);
        input.value = "";
        await uploadUserDocuments(files);
      }
    };
  }
}

// The React screens arrive after the first draw: draw the Documents list again with them if it is open.
window.addEventListener("tf:react-screens", () => {
  if (state.userDocuments && $("profileDocsList")?.offsetParent) filterAndRenderUserDocuments();
});
