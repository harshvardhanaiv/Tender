function formatDocDateTime(dtStr) {
  if (!dtStr || dtStr === "None" || dtStr === "Just now") return dtStr || "";
  try {
    const parts = dtStr.split(".");
    const main = parts[0]; // "YYYY-MM-DD HH:MM:SS"
    const timeParts = main.split(":");
    if (timeParts.length >= 2) {
      return timeParts[0] + ":" + timeParts[1]; // "YYYY-MM-DD HH:MM"
    }
    return main;
  } catch (e) {
    return dtStr;
  }
}

async function deleteBidUserDocument(docId, filename, profileId = null) {
  if (!await showConfirm(`Are you sure you want to permanently delete the document "${filename}"?`)) return;
  try {
    const url = profileId
      ? `/api/company-profiles/${profileId}/documents/${docId}`
      : `/api/user-documents/${docId}`;

    const res = await fetch(url, {
      method: "DELETE"
    });
    if (!res.ok) throw new Error("Delete failed");
    const data = await res.json();
    if (data.ok) {
      await loadBidUserDocsChecklist();
    } else {
      await showAlert("Delete failed: " + data.error);
    }
  } catch (err) {
    await showAlert("Error deleting document: " + err.message);
  }
}

async function uploadCompanyDocToMyDocs(file, refreshChecklist = true) {
  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId;
  if (!profileId) {
    await showAlert("Please select a Bidding Company Profile first.");
    return null;
  }

  if (file.size > 500 * 1024 * 1024) {
    await showAlert("File exceeds the 500MB size limit.");
    return null;
  }

  renderBidCompanyFiles(file.name);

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
      if (refreshChecklist) {
        await loadBidUserDocsChecklist(data.document.id);
      }
      return data.document;
    } else {
      await showAlert("Upload failed: " + data.error);
      return null;
    }
  } catch (err) {
    await showAlert("Upload error: " + err.message);
    return null;
  } finally {
    renderBidCompanyFiles();
  }
}

async function handleBidCompanyDocUpload(e) {
  if (e.target._isUploading) return;
  const files = e.target.files;
  if (!files || !files.length) return;

  e.target._isUploading = true;
  const uploadedIds = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const doc = await uploadCompanyDocToMyDocs(files[i], false);
      if (doc && doc.id) {
        uploadedIds.push(doc.id);
      }
    }
    await loadBidUserDocsChecklist(uploadedIds);
  } finally {
    e.target.value = "";
    e.target._isUploading = false;
  }
}

function saveSelectedBidDocIds() {
  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId;
  if (!profileId) return;
  const checkboxes = document.querySelectorAll(".bid-user-doc-checkbox");
  if (checkboxes.length === 0) return; // Do not overwrite with empty list if checkboxes are not rendered

  const selected = [];
  checkboxes.forEach(cb => {
    if (cb.checked) selected.push(String(cb.dataset.id));
  });
  const key = `bid_doc_ids_${profileId}`;
  lsSet(key, selected);
  savePrefsToServer({ [key]: JSON.stringify(selected) }, true);
}

let _bidDocsChecklistReqId = 0;

// The line under "Drop files or browse your documents" says how many documents the company has on file. It was fixed
// text, "No documents on file for this profile yet.", even with the company's policies and certificates listed below it
// (11 Dec).
function bidCompanyDocsNoteText(n) {
  return n > 0
    ? `${n} document${n === 1 ? "" : "s"} on file for this company. Tick the ones to use below; they also count as evidence in the fit check.`
    : "No documents on file for this company yet.";
}
function setBidCompanyDocsNote(n) {
  const el = document.querySelector(".bid-dropzone--company .bid-dropzone__subtext");
  if (el) el.textContent = bidCompanyDocsNoteText(n);
}

// The document ids to tick in the Bid Response Assistant: the remembered ones that still exist, else every document that is not past its
// expiry date.
function bidDocsToTick(docs, rememberedIds, today) {
  const exists = new Set(docs.map(d => String(d.id)));
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const current = (d) => {
    if (!d.expiry_date) return true;
    const exp = new Date(String(d.expiry_date).slice(0, 10) + "T00:00:00");
    return isNaN(exp) || exp >= day;
  };
  const kept = new Set([...rememberedIds].map(String).filter(id => exists.has(id)));
  // the last bid's ticks, less any document that has expired since: it is left out and says why (local re-test 7.2)
  if (kept.size > 0) return new Set(docs.filter(d => kept.has(String(d.id)) && current(d)).map(d => String(d.id)));
  return new Set(docs.filter(current).map(d => String(d.id)));
}

// Step 2's "Select from My Documents" list as a plain model: each document with its tick, number, size, dates, expiry
// badge and buttons; or a line when no company is chosen or it has no documents. React (BidSetup.tsx) or the HTML below
// draws it. A new load is a new list (load), so a cleared selection is not kept from the boxes drawn before.
// v5 N2: why a document is not ticked, shown on its row while it stays unticked. `remembered`: the ticks came from this
// company's last bid (so a document added since, or unticked then, is out for that reason).
function bidDocWhyOut(doc, remembered, today) {
  if (doc.expiry_date) {
    const day = today ? new Date(today.getFullYear(), today.getMonth(), today.getDate()) : null;
    const exp = new Date(String(doc.expiry_date).slice(0, 10) + "T00:00:00");
    if (day && !isNaN(exp) && exp < day) return `Left out: expired on ${formatDocDate(doc.expiry_date)}. Tick it to include it anyway.`;
  }
  return remembered
    ? "Left out: not ticked for this company's last bid. Tick it to include it."
    : "Left out: you unticked it. Tick it to include it.";
}
function bidUserDocsModel(docs, checkedIds, profileId, load, remembered = false, today = null, touched = null) {
  return {
    kind: "list", profileId: String(profileId), load: Number(load) || 0,
    docs: docs.map((doc, idx) => ({
      id: String(doc.id), filename: String(doc.filename ?? ""), num: idx + 1, size: String(cpFormatBytes(doc.file_size)),
      checked: checkedIds.has(String(doc.id)),
      meta: [doc.uploaded_at ? `Uploaded: ${formatDocDateTime(doc.uploaded_at)}` : "", doc.issue_date ? `📅 Issued: ${formatDocDate(doc.issue_date)}` : "",
        doc.expiry_date ? `⏳ Expires: ${formatDocDate(doc.expiry_date)}` : ""].filter(Boolean),
      badge: expiryBadgeModel(doc.expiry_date),
      // a box unticked here says "you unticked it", not the last bid's reason (local re-test 7.1)
      why: checkedIds.has(String(doc.id)) ? "" : bidDocWhyOut(doc, remembered && !(touched && touched.has(String(doc.id))), today || new Date()),
    })),
  };
}
function bidUserDocsHtml(m) {
  if (m.kind === "noProfile") {
    return `<div style="color:var(--muted); font-size:12.5px; padding:12px; text-align:center; border: 1px dashed var(--border); border-radius: 8px; background: var(--surface-2);">⚠️ Please select a Bidding Company Profile above to view, preview, or upload company-specific documents.</div>`;
  }
  if (m.kind === "empty") {
    return `<div style="color:var(--muted); font-size:12px; padding:12px; text-align:center; border: 1px dashed var(--border); border-radius: 8px;">No documents found for this profile. Click "＋ Add Document" to upload files.</div>`;
  }
  return m.docs.map(d => `<div class="bid-user-doc-item"><div class="bid-user-doc-main"><div class="bid-user-doc-header">`
    + `<input type="checkbox" id="user-doc-${esc(d.id)}" class="bid-user-doc-checkbox" data-id="${esc(d.id)}" data-filename="${esc(d.filename)}" ${d.checked ? "checked" : ""} />`
    + `<label for="user-doc-${esc(d.id)}" class="bid-user-doc-title-group" title="${esc(d.filename)}"><span class="bid-user-doc-icon">📄</span>`
    + `<span class="bid-user-doc-number">${d.num}.</span><span class="bid-user-doc-filename">${esc(d.filename)}</span><span class="bid-user-doc-size">(${esc(d.size)})</span></label>`
    + `<div class="bid-user-doc-actions">`
    + `<button type="button" class="btn-doc-action btn-doc-icon-btn btn-doc-dates" data-id="${esc(d.id)}" title="Set Issue &amp; Expiry Dates">📅</button>`
    + `<button type="button" class="btn-doc-action btn-doc-icon-btn btn-doc-preview" data-id="${esc(d.id)}" title="Preview Document">👁️</button>`
    + `<a href="/api/company-profiles/${esc(m.profileId)}/documents/${esc(d.id)}/download" target="_blank" class="btn-doc-action btn-doc-icon-btn btn-doc-download" title="Download Document">⬇️</a>`
    + `<button type="button" class="btn-doc-action btn-doc-icon-btn btn-doc-delete" data-id="${esc(d.id)}" data-filename="${esc(d.filename)}" title="Delete Document">🗑️</button>`
    + `</div></div><div class="bid-user-doc-subrow">`
    + (d.meta.length ? `<span class="bid-user-doc-meta-text">${d.meta.map(esc).join('<span class="meta-dot"> • </span>')}</span>` : "")
    + (d.badge ? `<span class="bid-user-doc-badge-wrap">${expiryBadgeHtml(d.badge)}</span>` : "")
    + (d.why ? `<span class="bid-user-doc-why">${esc(d.why)}</span>` : "")
    + `</div></div></div>`).join("");
}
// the documents last drawn, for the Dates / Preview / Delete buttons, and to draw the list again when a box is ticked
let _bidUserDocs = { profileId: "", byId: {}, docs: [], load: 0, remembered: false, touched: new Set() };
function drawBidUserDocs(checklist, m, docs = [], remembered = false) {
  bindBidUserDocs(checklist);
  _bidUserDocs = { profileId: m.profileId || "", byId: Object.fromEntries(docs.map(d => [String(d.id), d])), docs, load: m.load || 0,
    remembered, touched: new Set() };
  bidDraw("bidUserDocs", checklist, m, bidUserDocsHtml);
}
// A tick changed: the list is drawn again from the boxes, so an unticked row says why at once
function redrawBidUserDocs(checklist, changedId) {
  const d = _bidUserDocs;
  if (!d.docs.length) return;
  if (changedId) d.touched.add(String(changedId));
  const checked = new Set([...checklist.querySelectorAll(".bid-user-doc-checkbox")].filter(cb => cb.checked).map(cb => String(cb.dataset.id)));
  bidDraw("bidUserDocs", checklist, bidUserDocsModel(d.docs, checked, d.profileId, d.load, d.remembered, null, d.touched), bidUserDocsHtml);
}
// One listener for every row ever drawn here: the tick, and the Dates, Preview and Delete buttons
function bindBidUserDocs(checklist) {
  if (checklist.dataset.bound) return;
  checklist.dataset.bound = "1";
  checklist.addEventListener("change", (e) => {
    const box = e.target && e.target.closest ? e.target.closest(".bid-user-doc-checkbox") : null;
    if (!box) return;
    saveSelectedBidDocIds();
    redrawBidUserDocs(checklist, box.dataset.id);
    updateBidStepSummary(2);
    saveBidStepCheckStates();
  });
  checklist.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest(".btn-doc-dates, .btn-doc-preview, .btn-doc-delete") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const doc = _bidUserDocs.byId[btn.dataset.id];
    const profileId = _bidUserDocs.profileId;
    if (!doc) return;
    if (btn.classList.contains("btn-doc-dates")) openDocDatesModal(doc, "profile", profileId);
    else if (btn.classList.contains("btn-doc-preview")) previewUserDocument(doc.id, profileId, doc.filename);
    else deleteBidUserDocument(doc.id, doc.filename, profileId);
  });
}

async function loadBidUserDocsChecklist(checkDocId = null, clearSelections = false) {
  const reqId = ++_bidDocsChecklistReqId;
  if (typeof bptForgetCompanyDocs === "function" && _bptDocs.docs !== null) { bptForgetCompanyDocs(); if (typeof drawBidPlanTracker === "function") drawBidPlanTracker(); }
  const container = $("bidUserDocsChecklistContainer");
  const checklist = $("bidUserDocsChecklist");
  if (!container || !checklist) return;

  const profileId = $("bidCompanyProfileSelect")?.value || state.activeProfileId || (state.companyProfiles && state.companyProfiles[0] ? state.companyProfiles[0].id : null);
  if (!profileId) {
    container.classList.remove("hidden");
    drawBidUserDocs(checklist, { kind: "noProfile" });
    return;
  }

  container.classList.add("hidden");
  delete container.dataset.profile;   // whose documents the list shows: set once it is drawn (S13 guard in Generate)

  // Track existing checkbox states scoped by profileId
  // Try to load from server-persisted preferences first, then fall back to localStorage
  const savedKey = `bid_doc_ids_${profileId}`;
  let savedDocIds = null;
  const checkedIds = new Set();

  if (!clearSelections) {
    // Check if persisted preferences exist (from server via savePrefsToServer)
    const serverPrefs = state.userPrefs && state.userPrefs[savedKey];
    if (serverPrefs) {
      try {
        savedDocIds = typeof serverPrefs === 'string' ? JSON.parse(serverPrefs) : serverPrefs;
      } catch (e) {
        console.warn("Failed to parse server preferences:", e);
      }
    }
    
    // Fall back to localStorage if no server preferences or if empty/invalid
    const localSaved = lsGet(savedKey, null);
    if ((!savedDocIds || !Array.isArray(savedDocIds)) && localSaved && Array.isArray(localSaved)) {
      savedDocIds = localSaved;
    }
  }

  const hasSavedState = Array.isArray(savedDocIds);
  if (hasSavedState && savedDocIds.length > 0) {
    savedDocIds.forEach(id => checkedIds.add(String(id)));
  }
  if (Array.isArray(checkDocId)) {
    checkDocId.forEach(id => checkedIds.add(String(id)));
  } else if (checkDocId instanceof Set) {
    checkDocId.forEach(id => checkedIds.add(String(id)));
  } else if (checkDocId) {
    checkedIds.add(String(checkDocId));
  }

  try {
    const res = await fetch(`/api/company-profiles/${profileId}/documents`);
    if (reqId !== _bidDocsChecklistReqId) return; // Superceded by a newer request
    if (!res.ok) throw new Error("Failed to load documents");
    const data = await res.json();
    if (reqId !== _bidDocsChecklistReqId) return; // Superceded by a newer request

    if (data.ok && data.documents && data.documents.length > 0) {
      container.classList.remove("hidden");

      // Deduplicate documents by ID first (prevents database duplicates), then by filename + file_size
      const uniqueDocs = [];
      const seenIds = new Set();
      const seenKeys = new Set();

      data.documents.forEach(d => {
        const idKey = String(d.id);
        const nameKey = `${d.filename}_${d.file_size}`;
        if (!seenIds.has(idKey) && !seenKeys.has(nameKey)) {
          seenIds.add(idKey);
          seenKeys.add(nameKey);
          uniqueDocs.push(d);
        }
      });

      // Nothing remembered for this profile (or only documents that have since been deleted): tick its current certificates, so the
      // step does not say "0 documents attached" with four on file (re-test 3 DC3). A cleared selection stays cleared.
      // the ticks are this company's last bid's when any of those documents still exist (bidDocsToTick)
      const exists = new Set(uniqueDocs.map(d => String(d.id)));
      const remembered = !clearSelections && [...checkedIds].some(id => exists.has(id));
      if (!clearSelections) {
        const ticked = bidDocsToTick(uniqueDocs, checkedIds, new Date());
        checkedIds.clear();
        ticked.forEach(id => checkedIds.add(id));
      }

      drawBidUserDocs(checklist, bidUserDocsModel(uniqueDocs, checkedIds, profileId, reqId, remembered), uniqueDocs, remembered);
      container.dataset.profile = String(profileId);
      setBidCompanyDocsNote(uniqueDocs.length);
    } else {
      setBidCompanyDocsNote(0);
      // Show empty state for selected profile
      container.classList.remove("hidden");
      drawBidUserDocs(checklist, { kind: "empty" });
      container.dataset.profile = String(profileId);
    }
  } catch (err) {
    console.error("Error loading user documents checklist:", err);
    if (reqId === _bidDocsChecklistReqId) {
      const note = document.querySelector(".bid-dropzone--company .bid-dropzone__subtext");
      if (note) note.textContent = "The documents on file could not be listed just now.";
    }
  } finally {
    if (reqId === _bidDocsChecklistReqId) {
      state.bidUserDocsLoaded = true;
      // not saved here: a list drawn with an expired document left out saved an empty tick list, so the company's last bid
      // was forgotten and a document added since came ticked (live re-test 8.4). The ticks are saved when they are changed
      // and when the bid is generated.
      updateBidStepSummary(2);
    }
  }
}

