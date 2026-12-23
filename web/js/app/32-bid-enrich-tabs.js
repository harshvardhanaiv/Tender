function openSaveToAnswerBankDialog(sectionKey, defaultCategory) {
  const box = document.querySelector(`.draft-box[data-section-key="${sectionKey}"]`);
  if (!box) return;
  const text = (box.textContent || box.innerText || "").trim();
  if (!text) {
    showAlert("No text content found in this section to save.");
    return;
  }

  const title = _bidRow ? (_bidRow.title || "Tender") : "Tender";
  let sectionLabel = sectionKey.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  if (sectionKey.startsWith("itt_question_")) {
    const idx = parseInt(sectionKey.replace("itt_question_", ""), 10);
    const ittQs = _lastProposal?.bid_response?.itt_question_responses || [];
    const q = ittQs[idx];
    sectionLabel = q ? `ITT Q${idx + 1}: ${(q.question_text || "").slice(0, 40)}...` : `ITT Question ${idx + 1}`;
  }
  const prefillQ = `Tender: ${title} | Section: ${sectionLabel}`;

  // Show category picker before opening the full form
  abShowCategoryPicker(defaultCategory, (chosenCategory) => {
    abShowForm(null, chosenCategory, prefillQ, text);
  });
}

// The Answer Bank category picker (Phase 3 step 9): { categories, preselect }; frontend BidExtras.tsx draws the same.
// It is drawn once per opening; the listeners below are on its buttons.
function abCatPickerHtml(m) {
  const optionsHtml = m.categories.map(c => `
    <button type="button" class="ab-cat-picker__opt${c === m.preselect ? " ab-cat-picker__opt--active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>
  `).join("");
  return `
    <div class="ab-cat-picker__backdrop"></div>
    <div class="ab-cat-picker__box" role="dialog" aria-modal="true" aria-label="Choose category">
      <div class="ab-cat-picker__header">
        <span class="ab-cat-picker__icon">🗂</span>
        <div>
          <div class="ab-cat-picker__title">Save to Answer Bank</div>
          <div class="ab-cat-picker__sub">Choose a category for this answer</div>
        </div>
      </div>
      <div class="ab-cat-picker__grid" id="abCatPickerGrid">
        ${optionsHtml}
        <button type="button" class="ab-cat-picker__opt ab-cat-picker__opt--new" data-cat="__new__">＋ New category</button>
      </div>
      <div class="ab-cat-picker__new-row hidden" id="abCatPickerNewRow">
        <input type="text" class="ab-cat-picker__new-input" id="abCatPickerNewInput"
          placeholder="Category name…" maxlength="80" autocomplete="off" />
      </div>
      <div class="ab-cat-picker__footer">
        <button type="button" class="ab-cat-picker__cancel" id="abCatPickerCancel">Cancel</button>
        <button type="button" class="ab-cat-picker__confirm" id="abCatPickerConfirm">Continue →</button>
      </div>
    </div>
  `;
}

// ── Category Picker Modal ──────────────────────────────────────────────────
function abShowCategoryPicker(defaultCategory, onConfirm) {
  // Remove any existing picker
  document.getElementById("abCatPickerModal")?.remove();

  const categories = abGetAllCategories();
  const preselect = defaultCategory && categories.includes(defaultCategory)
    ? defaultCategory
    : (categories[0] || "General");

  const modal = document.createElement("div");
  modal.id = "abCatPickerModal";
  const m = { categories: categories.map(String), preselect: String(preselect) };
  if (!(typeof window.TFDraw === "function" && window.TFDraw("abCatPicker", modal, m))) modal.innerHTML = abCatPickerHtml(m);
  document.body.appendChild(modal);

  let selected = preselect;

  // Category button clicks
  modal.querySelectorAll(".ab-cat-picker__opt").forEach(btn => {
    btn.addEventListener("click", () => {
      modal.querySelectorAll(".ab-cat-picker__opt").forEach(b => b.classList.remove("ab-cat-picker__opt--active"));
      btn.classList.add("ab-cat-picker__opt--active");
      selected = btn.dataset.cat;
      const newRow = document.getElementById("abCatPickerNewRow");
      if (selected === "__new__") {
        newRow?.classList.remove("hidden");
        document.getElementById("abCatPickerNewInput")?.focus();
      } else {
        newRow?.classList.add("hidden");
      }
    });
  });

  // Cancel
  document.getElementById("abCatPickerCancel").addEventListener("click", () => {
    modal.remove();
  });
  modal.querySelector(".ab-cat-picker__backdrop").addEventListener("click", () => {
    modal.remove();
  });

  // Confirm
  document.getElementById("abCatPickerConfirm").addEventListener("click", async () => {
    let finalCat = selected;
    if (selected === "__new__") {
      const val = (document.getElementById("abCatPickerNewInput")?.value || "").trim();
      if (!val) {
        document.getElementById("abCatPickerNewInput")?.focus();
        return;
      }
      finalCat = val.slice(0, 100);
    }
    modal.remove();
    onConfirm(finalCat);
  });

  // Enter key on new input
  document.getElementById("abCatPickerNewInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("abCatPickerConfirm")?.click();
  });

  // Escape key
  const onKey = (e) => {
    if (e.key === "Escape") { modal.remove(); document.removeEventListener("keydown", onKey); }
  };
  document.addEventListener("keydown", onKey);
}

// ─────────────────────────────────────────────────────────────────────────────
//  ✨  AI SECTION ENRICHMENT  –  Modal + API logic
// ─────────────────────────────────────────────────────────────────────────────
let _enrichSection = null;
let _enrichFiles = [];

const ENRICH_SECTION_LABELS = {
  cover_letter: "Draft Bid Covering Letter",
  executive_summary: "Executive Summary",
  understanding_of_requirements: "Understanding of Scope & Requirements",
  technical_methodology: "Technical Methodology",
  social_value: "Social Value Commitments",
  relevant_experience: "Relevant Experience",
  pricing_notes: "Pricing Schedule & Commercial Commentary",
};

function _ensureEnrichModal() {
  if (document.getElementById("enrichSectionModal")) return;
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `
    <div id="enrichSectionModal" style="
      display:none; position:fixed; inset:0; z-index:99999;
      background:rgba(0,0,0,0.55); backdrop-filter:blur(4px);
      align-items:center; justify-content:center;
    ">
      <div style="
        background:#fff; border-radius:16px;
        box-shadow:0 24px 80px rgba(0,0,0,0.3);
        width:min(560px,96vw); max-height:90vh; overflow-y:auto;
        padding:28px 30px; font-family:'Inter',sans-serif; position:relative;
      ">
        <button id="enrichModalClose" style="
          position:absolute; top:16px; right:18px; background:none; border:none;
          font-size:22px; cursor:pointer; color:#64748b; line-height:1;
        ">&times;</button>
        <div style="margin-bottom:18px;">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-size:24px;">✨</span>
            <div>
              <h3 style="margin:0; font-size:16px; font-weight:800; color:#1e3a8a;">Enrich Section with AI</h3>
              <p id="enrichModalSubtitle" style="margin:4px 0 0; font-size:12px; color:#64748b;"></p>
            </div>
          </div>
        </div>
        <div style="
          background:linear-gradient(135deg,#ede9fe,#f5f3ff); border-radius:8px;
          padding:10px 14px; margin-bottom:16px; font-size:12px; color:#6d28d9;
          border:1px solid #ddd6fe;
        "><strong>${typeof creditCostText === "function" && creditCostText("enrich") ? creditCostText("enrich") : "3 credits"}</strong> will be deducted for this enrichment.</div>
        <label style="display:block; font-size:12px; font-weight:700; color:#374151; margin-bottom:6px;">
          Enrichment Instructions <span style="color:#6b7280; font-weight:400;">(optional)</span>
        </label>
        <textarea id="enrichInstructions" rows="4" placeholder="e.g. Make the tone more formal, highlight our ISO 27001 certification, add a paragraph on our data security approach..." style="
          width:100%; box-sizing:border-box; border:1px solid #d1d5db; border-radius:8px;
          padding:10px 12px; font-size:13px; font-family:inherit; resize:vertical; outline:none;
        "></textarea>
        <label style="display:block; font-size:12px; font-weight:700; color:#374151; margin:14px 0 6px;">
          Upload Context Documents <span style="color:#6b7280; font-weight:400;">(optional – PDF, DOCX, TXT)</span>
        </label>
        <div id="enrichDropZone" style="
          border:2px dashed #a5b4fc; border-radius:10px; padding:16px; text-align:center;
          cursor:pointer; color:#6366f1; font-size:12px; font-weight:600;
          background:#f5f3ff;
        ">
          📎 Click or drag files here
          <input id="enrichFileInput" type="file" multiple accept=".pdf,.docx,.doc,.txt,.rtf" style="display:none;">
        </div>
        <ul id="enrichFileList" style="margin:8px 0 0; padding:0; list-style:none; font-size:11px; color:#374151;"></ul>
        <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:22px;">
          <button id="enrichModalCancel" style="
            padding:9px 18px; border:1px solid #d1d5db; border-radius:8px;
            background:#fff; color:#374151; font-size:13px; font-weight:600; cursor:pointer;
          ">Cancel</button>
          <button id="enrichModalSubmit" style="
            padding:9px 20px; border:none; border-radius:8px;
            background:linear-gradient(135deg,#6366f1,#8b5cf6); color:#fff;
            font-size:13px; font-weight:700; cursor:pointer;
          ">
            <span id="enrichSubmitSpinner" style="display:none;">⏳ </span>✨ Enrich Section
          </button>
        </div>
        <div id="enrichErrorMsg" style="display:none; margin-top:12px; padding:10px 12px; background:#fef2f2; border-radius:8px; color:#b91c1c; font-size:12px;"></div>
      </div>
    </div>
  `;
  document.body.appendChild(wrapper.firstElementChild);

  document.getElementById("enrichModalClose").addEventListener("click", closeEnrichModal);
  document.getElementById("enrichModalCancel").addEventListener("click", closeEnrichModal);
  document.getElementById("enrichSectionModal").addEventListener("click", e => {
    if (e.target.id === "enrichSectionModal") closeEnrichModal();
  });

  const dropZone = document.getElementById("enrichDropZone");
  const fileInput = document.getElementById("enrichFileInput");
  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("dragover", e => { e.preventDefault(); dropZone.style.background = "#ede9fe"; });
  dropZone.addEventListener("dragleave", () => { dropZone.style.background = "#f5f3ff"; });
  dropZone.addEventListener("drop", e => {
    e.preventDefault();
    dropZone.style.background = "#f5f3ff";
    _handleEnrichFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener("change", () => _handleEnrichFiles(fileInput.files));
  document.getElementById("enrichModalSubmit").addEventListener("click", submitEnrichSection);
}

function openEnrichModal(section) {
  _ensureEnrichModal();
  _enrichSection = section;
  _enrichFiles = [];
  let label = ENRICH_SECTION_LABELS[section] || section;
  if (section.startsWith("itt_question_")) {
    const idx = parseInt(section.replace("itt_question_", ""), 10);
    const ittQs = _lastProposal?.bid_response?.itt_question_responses || [];
    const q = ittQs[idx];
    label = q ? `ITT Q${idx + 1}: ${(q.question_text || "").slice(0, 60)}…` : `ITT Question ${idx + 1}`;
  }
  document.getElementById("enrichModalSubtitle").textContent = `Improving: ${label}`;
  document.getElementById("enrichInstructions").value = "";
  drawEnrichFiles();
  document.getElementById("enrichFileInput").value = "";
  document.getElementById("enrichErrorMsg").style.display = "none";
  document.getElementById("enrichModalSubmit").disabled = false;
  document.getElementById("enrichSubmitSpinner").style.display = "none";
  const modal = document.getElementById("enrichSectionModal");
  modal.style.display = "flex";
  setTimeout(() => document.getElementById("enrichInstructions").focus(), 80);
}

function closeEnrichModal() {
  const modal = document.getElementById("enrichSectionModal");
  if (modal) modal.style.display = "none";
}

// The files added to the enrich dialog: { files: [name] }; frontend BidExtras.tsx draws the same
function enrichFilesHtml(m) {
  return m.files.map(n => `<li style="padding:3px 0; display:flex; align-items:center; gap:6px;"><span style="color:#6366f1;">📎</span> <span>${esc(n)}</span></li>`).join("");
}
function drawEnrichFiles() {
  const list = document.getElementById("enrichFileList");
  if (!list) return;
  const m = { files: _enrichFiles.map(f => String(f.filename ?? "")) };
  if (!(typeof window.TFDraw === "function" && window.TFDraw("enrichFiles", list, m))) list.innerHTML = enrichFilesHtml(m);
}
function _handleEnrichFiles(fileList) {
  Array.from(fileList).forEach(file => {
    const reader = new FileReader();
    reader.onload = e => {
      const b64 = (e.target.result || "").split(",")[1] || "";
      _enrichFiles.push({ filename: file.name, content: b64 });
      drawEnrichFiles();
    };
    reader.readAsDataURL(file);
  });
}

async function submitEnrichSection() {
  if (!_enrichSection) return;
  const instructions = (document.getElementById("enrichInstructions")?.value || "").trim();
  const submitBtn = document.getElementById("enrichModalSubmit");
  const spinner = document.getElementById("enrichSubmitSpinner");
  const errorDiv = document.getElementById("enrichErrorMsg");

  submitBtn.disabled = true;
  spinner.style.display = "inline";
  errorDiv.style.display = "none";

  const tender = _bidRow ? {
    source: _bidRow.source || "",
    resource_id: _bidRow.resource_id || "",
    title: _bidRow.title || "",
  } : {};

  const user_document_ids = [];
  document.querySelectorAll(".bid-user-doc-checkbox:checked").forEach(cb => {
    user_document_ids.push(parseInt(cb.dataset.id, 10));
  });

  try {
    const res = await fetch("/api/enrich-proposal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        section: _enrichSection,
        instructions: instructions,
        tender: tender,
        company: _lastProposal?.company || state?.company || "",
        files: state?.uploadedFiles || [],
        company_files: state?.bidCompanyFiles || [],
        user_document_ids: user_document_ids,
        profile_id: $("bidCompanyProfileSelect")?.value || "",
        enrich_files: _enrichFiles,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `Server error ${res.status}`);

    // Update in-memory proposal
    if (data.proposal) { _lastProposal = data.proposal; rememberDeadlineZone(_bidRow, _lastProposal); }

    // React draws the result again from the proposal; the HTML is patched in place
    const enrichedText = data.enriched_content || "";
    if (data.proposal && _bidUi) _bidUi.p = _lastProposal;
    if (!(data.proposal && bidRedraw())) document.querySelectorAll(`.draft-box[data-section-key="${_enrichSection}"]`).forEach(box => {
      box.dataset.originalText = enrichedText;
      box.textContent = applyPlaceholders(enrichedText);
    });

    closeEnrichModal();
    _showToast("✨ Section enriched successfully!", "success");
  } catch (err) {
    errorDiv.textContent = err.message || "Enrichment failed. Please try again.";
    errorDiv.style.display = "block";
    submitBtn.disabled = false;
    spinner.style.display = "none";
  }
}

function _showToast(message, type = "info") {
  const existing = document.getElementById("appEnrichToast");
  if (existing) existing.remove();
  const toast = document.createElement("div");
  toast.id = "appEnrichToast";
  const bg = type === "success" ? "linear-gradient(135deg,#059669,#10b981)"
    : type === "error" ? "linear-gradient(135deg,#dc2626,#ef4444)"
      : type === "warning" ? "linear-gradient(135deg,#d97706,#f59e0b)"
        : "linear-gradient(135deg,#2563eb,#3b82f6)";
  toast.style.cssText = `
    position:fixed; top:20px; right:20px; z-index:999999;
    background:${bg}; color:#fff; padding:12px 20px;
    border-radius:10px; font-size:13px; font-weight:700;
    box-shadow:0 8px 24px rgba(0,0,0,0.25); max-width:320px;
  `;
  toast.textContent = message;
  toast.setAttribute("role", "status");
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}
// The watchlist, the location pin and the geolocation button call window.showToast(message, type); it was never defined, so
// none of their messages ever appeared.
window.showToast = _showToast;


// The tabs are switched by the page-wide listener in 30-bid-proposal.js (bidTabTo); kept for callers
function wireTabNavigation() {}

async function copyCoveringLetterToClipboard() {
  if (!_bidRow || !_lastProposal?.bid_response?.cover_letter?.content) return;
  const text = applyPlaceholders(_lastProposal.bid_response.cover_letter.content);

  checkAndWarnUnresolvedPlaceholders(text, async () => {
    const showSuccess = () => {
      const btn = $("btnCopyCoveringLetter");
      if (btn) {
        const old = btn.textContent;
        btn.textContent = "✓ Copied!";
        setTimeout(() => { btn.textContent = old; }, 2000);
      }
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(showSuccess).catch(() => fallbackCopy(text));
    } else {
      await fallbackCopy(text);
    }

    async function fallbackCopy(str) {
      const textArea = document.createElement("textarea");
      textArea.value = str;
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      try {
        document.execCommand('copy');
        showSuccess();
      } catch (err) {
        await showAlert("Failed to copy text.");
      }
      document.body.removeChild(textArea);
    }
  });
}

async function downloadCoveringLetterDoc() {
  if (!_bidRow || !_lastProposal?.bid_response?.cover_letter?.content) return;
  const title = _bidRow.title || "Unknown Tender";
  const authority = _bidRow.contracting_authority || "Unknown Authority";
  const letterText = applyPlaceholders(_lastProposal.bid_response.cover_letter.content);

  checkAndWarnUnresolvedPlaceholders(letterText, async () => {
    const checklistItems = (_lastProposal.checklist?.checklist_items || []).map((item, idx) => ({
      no: item.id || (idx + 1),
      name: item.item_name || "Unnamed Document",
      reference: item.tender_reference || "—",
      type: item.status_flag || "MANDATORY",
      status: item.action_required || "To obtain",
      notes: item.notes || "—"
    }));

    try {
      const res = await fetch("/api/download-covering-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title,
          authority: authority,
          covering_letter: letterText,
          checklist: checklistItems
        })
      });
      if (!res.ok) throw new Error("Docx creation failed");
      refreshCredits();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const sanitizedTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
      a.download = `${sanitizedTitle}_bid_covering_letter.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      await showAlert("Failed to download DOCX: " + err.message);
    }
  });
}

