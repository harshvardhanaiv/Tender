// How soon a document expires, as a plain badge ({cls, title, text}) or null; getExpiryBadgeHtml() draws it as HTML
function expiryBadgeModel(expiryDateStr) {
  if (!expiryDateStr) return null;
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const exp = new Date(expiryDateStr + (expiryDateStr.includes("T") ? "" : "T00:00:00"));
    if (isNaN(exp.getTime())) return null;
    const d = formatDocDate(expiryDateStr);
    const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
    const b = (kind, title, text) => ({ cls: "doc-expiry-badge doc-expiry-badge--" + kind, title, text });
    if (diffDays < 0) {
      const ago = Math.abs(diffDays);
      return b("expired", `Expired ${ago} day(s) ago (${d})`, `🔴 Expired (${ago}d ago)`);
    }
    if (diffDays === 0) return b("critical", `Expires TODAY (${d})`, "🚨 Expires TODAY!");
    if (diffDays === 1) return b("critical", `Expires tomorrow (${d})`, "🚨 Expires Tomorrow (1d)");
    if (diffDays === 2) return b("critical", `Expires in 2 days (${d})`, "🚨 Expires in 2 days");
    if (diffDays === 3) return b("critical", `Expires in 3 days (${d})`, "🚨 Expires in 3 days");
    if (diffDays <= 7) return b("urgent", `Expires in ${diffDays} days (${d})`, `⚠️ Expires in ${diffDays}d`);
    if (diffDays <= 15) return b("warning", `Expires in ${diffDays} days (${d})`, `⚠️ Expires in ${diffDays}d`);
    if (diffDays <= 30) return b("notice", `Expires in ${diffDays} days (${d})`, `🟡 Expires in ${diffDays}d`);
    return b("valid", `Document is valid (${d})`, "🟢 Valid");
  } catch {
    return null;
  }
}
function expiryBadgeHtml(m) { return m ? `<span class="${m.cls}" title="${m.title}">${m.text}</span>` : ""; }
function getExpiryBadgeHtml(expiryDateStr) { return expiryBadgeHtml(expiryBadgeModel(expiryDateStr)); }

// One rule for every document (v5 D1): a document with no expiry date gets the "has no expiry date" alert, whatever its
// name or company. Guessing from the file name warned about "…certificate.pdf" but not about a policy or a KML file with
// no date, so the same kind of document was treated two ways. A document that never expires can be given a far date.
function docNeedsExpiryDate(doc) {
  return !!doc && !doc.expiry_date;
}

// The name a stored document is listed under: the server keeps the file name with spaces and odd characters replaced.
function docNameKey(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9.]+/g, "_").replace(/^_+|_+$/g, "");
}

// The ids of documents that repeat an earlier one (same name and size): listed with a "Duplicate" flag, and warned about once
// (Re-test 4 DC1: two ISO files listed twice doubled the expiry alerts).
function duplicateDocIds(documents) {
  const seen = new Set();
  const dups = new Set();
  (documents || []).forEach((d) => {
    const key = `${docNameKey(d.filename)}|${Number(d.file_size) || 0}`;
    if (seen.has(key)) dups.add(String(d.id)); else seen.add(key);
  });
  return dups;
}

// The expiry alerts above a documents list, as a plain model: null, or { level: "critical" | "urgent" | "warning",
// items: [{ level, icon, parts: [{ text, strong }], company, id, type, profile }] }. docAlertsHtml() draws it, or React
// (DocAlerts in frontend/src/screens/DocDates.tsx) in the built app.
function docAlertsModel(documents, today) {
  const dups = duplicateDocIds(documents);
  const docs = (documents || []).filter((d) => !dups.has(String(d.id)));
  const T = (t) => ({ text: String(t), strong: false });
  const B = (t) => ({ text: String(t), strong: true });
  const alerts = [];
  docs.forEach(doc => {
    const add = (level, icon, parts) => alerts.push({ level, icon, parts, company: doc.type === "profile" && doc.company_name ? String(doc.company_name) : "",
      id: String(doc.id ?? ""), type: String(doc.type ?? ""), profile: String(doc.profile_id || "") });
    const name = `"${doc.filename}"`;
    if (!doc.expiry_date) {
      // a certificate or policy with no expiry date cannot be warned about: say so (Re-test 3 DC2)
      if (docNeedsExpiryDate(doc)) add("notice", "📅", [B(name), T(" has no expiry date. Click 📅 on its row to add one, so you are warned 60 days before it runs out.")]);
      return;
    }
    try {
      const exp = new Date(doc.expiry_date + (doc.expiry_date.includes("T") ? "" : "T00:00:00"));
      if (isNaN(exp.getTime())) return;
      const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
      const when = ` (${formatDocDate(doc.expiry_date)})`;
      if (diffDays < 0) add("critical", "🔴", [T("Document "), B(name), T(` expired ${Math.abs(diffDays)} day(s) ago${when}. Please update!`)]);
      else if (diffDays === 0) add("critical", "🚨", [T("Urgent Alert: "), B(name), T(" expires "), B("TODAY"), T(`${when}!`)]);
      else if (diffDays === 1) add("critical", "🚨", [T("Urgent Alert: "), B(name), T(" expires "), B("tomorrow (1 day left)"), T(`${when}!`)]);
      else if (diffDays === 2 || diffDays === 3) add("critical", "🚨", [T("Critical Warning: "), B(name), T(" expires in "), B(`${diffDays} days`), T(`${when}!`)]);
      else if (diffDays <= 7) add("urgent", "⚠️", [T("High Priority: "), B(name), T(" expires in "), B(`${diffDays} days`), T(`${when}.`)]);
      else if (diffDays <= 15) add("warning", "⚠️", [T("Warning: "), B(name), T(" expires in "), B(`${diffDays} days`), T(`${when}.`)]);
      // two months' notice: renewing an ISO certificate or an insurance policy takes weeks
      else if (diffDays <= 60) add("notice", "🟡", [T("Notice: "), B(name), T(" expires in "), B(`${diffDays} days`), T(`${when}.`)]);
    } catch (e) {}
  });
  if (!alerts.length) return null;
  const levelOrder = { critical: 1, urgent: 2, warning: 3, notice: 4 };
  alerts.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
  const level = alerts.some(a => a.level === "critical") ? "critical" : alerts.some(a => a.level === "urgent") ? "urgent" : "warning";
  return { level, items: alerts };
}

function docAlertsHtml(m) {
  const parts = (ps) => ps.map(p => p.strong ? `<strong>${esc(p.text)}</strong>` : esc(p.text)).join("");
  return `
    <div class="doc-alert-header">
      <span class="doc-alert-title">🔔 Document Expiry Alerts (${m.items.length})</span>
      <button type="button" class="doc-alert-dismiss">×</button>
    </div>
    <div class="doc-alert-list">
      ${m.items.map(a => `
        <div class="doc-alert-item doc-alert-item--${esc(a.level)}">
          <span class="doc-alert-icon">${esc(a.icon)}</span>
          <span class="doc-alert-text">${parts(a.parts)}${a.company ? ` <span class="doc-alert-company">· ${esc(a.company)}</span>` : ""}</span>
          <button type="button" class="btn-alert-edit-dates" data-id="${esc(a.id)}" data-type="${esc(a.type)}" data-profile="${esc(a.profile)}">📅 Update Dates</button>
        </div>
      `).join("")}
    </div>
  `;
}

function renderDocExpiryAlertsBanner(documents, containerId = "userDocsAlertBanner") {
  const container = document.getElementById(containerId);
  if (!container) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const m = docAlertsModel(documents, today);
  if (!m) {
    if (!window.TFDraw || !window.TFDraw("docAlerts", container, null)) container.innerHTML = "";
    container.classList.add("hidden");
    return;
  }
  container.className = `doc-alert-banner doc-alert-banner--${m.level}`;
  if (!window.TFDraw || !window.TFDraw("docAlerts", container, m)) container.innerHTML = docAlertsHtml(m);
  container.classList.remove("hidden");

  // Attach button listeners (the list is drawn afresh each time)
  container.querySelector(".doc-alert-dismiss")?.addEventListener("click", () => container.classList.add("hidden"));
  container.querySelectorAll(".btn-alert-edit-dates").forEach(btn => {
    btn.addEventListener("click", () => {
      const docId = btn.getAttribute("data-id");
      const docType = btn.getAttribute("data-type");
      const pId = btn.getAttribute("data-profile");
      const targetDoc = (documents || []).find(d => String(d.id) === String(docId));
      if (targetDoc) {
        openDocDatesModal(targetDoc, docType, pId);
      }
    });
  });
}

// The "Document Dates & Metadata" window's card: { filename, issue, expiry }. React draws it in the built app (DocDates in
// frontend/src/screens/DocDates.tsx); openDocDatesModal() reads and fills the two date boxes and handles the buttons.
function docDatesHtml(v) {
  return `
    <div class="modal-card" style="max-width: 420px; padding: 22px; border-radius: 12px; background: var(--surface, #fff); border: 1px solid var(--border, #cbd5e1); box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
        <h3 style="margin:0; font-size:15px; font-weight:700; color:var(--text, #0f172a); display:flex; align-items:center; gap:6px;">
          <span>📅</span> Document Dates & Metadata
        </h3>
        <button type="button" class="btn-close-modal" style="background:none; border:none; cursor:pointer; font-size:20px; color:var(--muted, #64748b); padding:0 4px;">×</button>
      </div>
      <div style="font-size:12px; color:var(--muted, #64748b); margin-bottom:16px; padding:8px 12px; background:var(--surface-2, #f8fafc); border-radius:6px; word-break:break-all; border:1px solid var(--border, #e2e8f0);">
        📄 <strong>${esc(v.filename)}</strong>
      </div>
      <form id="docDatesForm">
        <div style="margin-bottom: 14px;">
          <label style="display:block; font-size:12px; font-weight:600; color:var(--text, #334155); margin-bottom:5px;">Issue Date</label>
          <input type="date" id="docIssueDateInput" value="${esc(v.issue)}" style="width:100%; padding:8px 10px; border:1px solid var(--border, #cbd5e1); border-radius:6px; font-size:13px; box-sizing:border-box; background:var(--surface, #fff); color:var(--text, #0f172a);" />
        </div>
        <div style="margin-bottom: 18px;">
          <label style="display:block; font-size:12px; font-weight:600; color:var(--text, #334155); margin-bottom:5px;">Expiry Date</label>
          <input type="date" id="docExpiryDateInput" value="${esc(v.expiry)}" style="width:100%; padding:8px 10px; border:1px solid var(--border, #cbd5e1); border-radius:6px; font-size:13px; box-sizing:border-box; background:var(--surface, #fff); color:var(--text, #0f172a);" />
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <button type="button" class="btn-auto-detect" style="padding:6px 12px; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; font-size:11.5px; font-weight:600; color:var(--primary, #2563eb); cursor:pointer;" title="Scan document text for issue & expiry dates">✨ Auto-Detect from File</button>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn-cancel" style="padding:7px 14px; border-radius:6px; border:1px solid var(--border, #cbd5e1); background:var(--surface-2, #f1f5f9); font-size:12.5px; font-weight:500; cursor:pointer;">Cancel</button>
            <button type="submit" class="btn-save" style="padding:7px 16px; border-radius:6px; border:none; background:linear-gradient(135deg, #2563eb, #1d4ed8); color:#fff; font-size:12.5px; font-weight:600; cursor:pointer; box-shadow:0 2px 4px rgba(37,99,235,0.2);">Save Dates</button>
          </div>
        </div>
      </form>
    </div>
  `;
}

async function openDocDatesModal(doc, type = 'profile', profileId = null) {
  const existingModal = document.getElementById("docDatesModal");
  if (existingModal) existingModal.remove();

  const modal = document.createElement("div");
  modal.id = "docDatesModal";
  modal.className = "modal-overlay";
  modal.style.zIndex = "10000";

  const targetProfileId = profileId || doc.profile_id || (typeof cpState !== "undefined" ? cpState.editId : null);

  const v = { filename: String(doc.filename ?? ""), issue: String(doc.issue_date || ""), expiry: String(doc.expiry_date || "") };
  if (!window.TFDraw || !window.TFDraw("docDates", modal, v)) modal.innerHTML = docDatesHtml(v);

  document.body.appendChild(modal);

  // Escape closes this dialog only, not the page under it (re-test of v5 D6)
  const onEsc = (e) => { if (e.key === "Escape" && document.body.contains(modal)) { e.stopPropagation(); closeModal(); } };
  const closeModal = () => { modal.remove(); document.removeEventListener("keydown", onEsc, true); };
  document.addEventListener("keydown", onEsc, true);
  modal.querySelector(".btn-close-modal").addEventListener("click", closeModal);
  modal.querySelector(".btn-cancel").addEventListener("click", closeModal);

  modal.querySelector(".btn-auto-detect")?.addEventListener("click", async () => {
    const isProfileDoc = (type === 'profile' || doc.type === 'profile' || !!targetProfileId);
    const autoUrl = isProfileDoc
      ? `/api/company-profiles/${targetProfileId}/documents/${doc.id}/auto-dates`
      : `/api/user-documents/${doc.id}/auto-dates`;

    const autoBtn = modal.querySelector(".btn-auto-detect");
    if (autoBtn) autoBtn.disabled = true;
    try {
      const res = await fetch(autoUrl, { method: "POST" });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        throw new Error("Server returned non-JSON response (" + res.status + "). Please ensure live server is running latest code.");
      }
      if (data.ok) {
        if (data.issue_date) modal.querySelector("#docIssueDateInput").value = data.issue_date;
        if (data.expiry_date) modal.querySelector("#docExpiryDateInput").value = data.expiry_date;
        if (!data.issue_date && !data.expiry_date) {
          await showAlert("No explicit issue or expiry dates found in document text.");
        } else {
          cpShowToast("Dates auto-extracted successfully!", "success");
        }
      } else {
        await showAlert("Auto-detect failed: " + data.error);
      }
    } catch (err) {
      await showAlert("Error auto-detecting dates: " + err.message);
    } finally {
      if (autoBtn) autoBtn.disabled = false;
    }
  });

  modal.querySelector("#docDatesForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const issue_date = modal.querySelector("#docIssueDateInput").value;
    const expiry_date = modal.querySelector("#docExpiryDateInput").value;

    const isProfileDoc = (type === 'profile' || doc.type === 'profile' || !!targetProfileId);
    const url = isProfileDoc
      ? `/api/company-profiles/${targetProfileId}/documents/${doc.id}/dates`
      : `/api/user-documents/${doc.id}/dates`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issue_date, expiry_date })
      });
      const data = await res.json();
      if (data.ok) {
        doc.issue_date = issue_date;
        doc.expiry_date = expiry_date;
        closeModal();
        if (typeof loadUserDocuments === "function") loadUserDocuments();
        if (typeof loadBidUserDocsChecklist === "function") loadBidUserDocsChecklist();
      } else {
        await showAlert("Failed to update dates: " + data.error);
      }
    } catch (err) {
      await showAlert("Error updating dates: " + err.message);
    }
  });
}

function cpFormatBytes(bytes) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

