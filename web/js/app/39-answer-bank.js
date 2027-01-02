// ═══════════════════════════════════════════════════════════════════════════
// ANSWER BANK
// ═══════════════════════════════════════════════════════════════════════════

const abState = {
  items: [],       // [{id, category, question, answer, file_name, file_content}]
  editId: null,    // editing item id, or null for new
  filter: "",      // current category filter
  currentFile: null, // { file_name, file_content }
  viewProfile: null, // the company this screen is showing ("" = all); null follows the company in use
};

// Whose answers the Answer Bank is showing. Opened from a bid, that is the company bidding, which may not be the
// company chosen in the search bar: it used to show (and file new answers under) the search bar's company.
function abViewProfileId() {
  return abState.viewProfile != null ? String(abState.viewProfile) : String(state.activeProfileId || "");
}

const AB_DEFAULT_CATS = [
  "Company Overview", "Experience", "Methodology", "Quality",
  "Health & Safety", "Social Value", "Team", "Pricing", "General",
  "Insurance & Certificates", "Policies & Compliance", "Cyber & Data Security", "Environmental & Sustainability", "Financial Standing",
];

const AB_CATEGORY_QUESTIONS = {
  "Company Overview": [
    { title: "Company background & core capabilities", text: "Provide an executive summary of your organization, including core service capabilities, ownership structure, and corporate history delivering similar requirements." },
    { title: "Mission, values & unique differentiators", text: "What is your corporate mission, values, and key competitive differentiators that provide unique value-add for this contract?" },
    { title: "Financial standing & solvency assurance", text: "Provide details of your organization's financial stability, turnover, insurances (Employers & Public Liability, Professional Indemnity), and solvency assurance." }
  ],
  "Experience": [
    { title: "3-year contract delivery track record", text: "Demonstrate your experience over the past 3 years delivering contracts of similar scale, complexity, and scope with quantifiable outcomes." },
    { title: "Client case studies & references", text: "Provide two relevant client case studies detailing the challenge, your solution, performance against KPIs, and verifiable contact references." },
    { title: "Managing high-value SLA agreements", text: "Describe your track record in managing high-value service level agreements (SLAs), including response times, uptime benchmarks, and client satisfaction scores." }
  ],
  "Methodology": [
    { title: "Proposed technical delivery methodology", text: "Detail your end-to-end technical approach, operational methodology, and project management framework for delivering the specification." },
    { title: "Risk management & contingency planning", text: "Explain your proactive risk identification, mitigation strategies, and business contingency protocols to ensure uninterrupted service delivery." },
    { title: "Implementation & transition roadmap", text: "Provide a detailed implementation and transition plan, outlining key milestones, resource allocation, risk mitigation during onboarding, and Go-Live timelines." }
  ],
  "Quality": [
    { title: "Quality management & ISO 9001 compliance", text: "Outline your Quality Management System (QMS), ISO 9001 or equivalent accreditations, and internal audit procedures ensuring service excellence." },
    { title: "KPI monitoring & continuous improvement", text: "How do you monitor key performance indicators (KPIs), capture client feedback, and drive continuous service improvements throughout the contract lifecycle?" },
    { title: "Service level commitments & dispute resolution", text: "Detail your Service Level Agreement (SLA) performance commitments, escalation matrix, root-cause analysis procedures, and dispute resolution mechanisms." }
  ],
  "Health & Safety": [
    { title: "H&S policy & ISO 45001 compliance", text: "Provide details of your Health & Safety policy, compliance records, and management systems aligned with ISO 45001 or industry regulations." },
    { title: "Staff safety vetting & training programs", text: "Detail your mandatory staff safety training, competency assessments, certifications, and compliance vetting procedures." },
    { title: "Incident reporting & risk mitigation", text: "Explain your protocol for workplace hazard identification, accident/incident reporting (e.g. RIDDOR), and preventative corrective actions." }
  ],
  "Social Value": [
    { title: "Local economic growth & job creation", text: "How will this contract generate measurable social value, including local supply chain spend, employment creation, and apprenticeship opportunities?" },
    { title: "Net-zero carbon & environmental strategy", text: "Describe your carbon reduction plan (aligned with PPN 06/21), waste minimization, energy efficiency measures, and roadmap towards Net-Zero greenhouse emissions." },
    { title: "Diversity, inclusion & modern slavery", text: "Outline your commitments to Equality, Diversity & Inclusion (EDI), fair pay, community outreach, and strict adherence to the Modern Slavery Act." }
  ],
  "Team": [
    { title: "Key personnel & organizational governance", text: "Provide profiles and CV summaries for key personnel, outlining their qualifications, relevant contract experience, and governance structure." },
    { title: "Recruitment, vetting & staff retention", text: "How do you handle recruitment, background vetting (e.g. DBS/security checks), staff retention, and continuous professional development?" },
    { title: "Dedicated account management & escalation", text: "Describe your dedicated account management structure, communication channels, regular reporting cadence, and executive escalation hierarchy." }
  ],
  "Pricing": [
    { title: "Commercial model & value for money", text: "Provide a clear breakdown of your commercial pricing model, demonstrating cost transparency, efficiency gains, and overall value for money." },
    { title: "Cost control & budget overrun prevention", text: "What financial governance and cost-control mechanisms do you maintain to prevent budget overruns and manage inflationary pressures?" },
    { title: "Payment terms & volume rebate structure", text: "Outline your standard payment terms, milestone invoicing schedules, and any volume discounts, early payment rebates, or gain-share proposals." }
  ],
  "General": [
    { title: "Cyber Security, GDPR & ISO 27001", text: "Detail your information security posture, GDPR compliance, Cyber Essentials Plus / ISO 27001 certifications, and data breach response protocols." },
    { title: "Business continuity & disaster recovery", text: "Outline your Business Continuity and Disaster Recovery (BCDR) plan, including RPO/RTO targets, crisis management, and off-site backup protocols." },
    { title: "Corporate governance & compliance record", text: "Confirm your compliance with applicable statutory regulations, tax obligations, anti-bribery policies, and whistleblowing procedures." }
  ]
};

function abPopulateQuestionDropdown(categoryName, currentQuestion = "") {
  const sel = $("abQuestionSelect");
  const input = $("abFldQ");
  const toggleBtn = $("abToggleQModeBtn");
  if (!sel || !input) return;

  const activeCat = categoryName || $("abFldCat")?.value || "Company Overview";
  const normCat = activeCat.toLowerCase().replace(/and/g, "&").replace(/[^a-z0-9&]/g, "");
  const matchedKey = Object.keys(AB_CATEGORY_QUESTIONS).find(k => {
    const normK = k.toLowerCase().replace(/and/g, "&").replace(/[^a-z0-9&]/g, "");
    return normK === normCat;
  });

  const questions = (matchedKey && AB_CATEGORY_QUESTIONS[matchedKey])
    ? AB_CATEGORY_QUESTIONS[matchedKey]
    : (AB_CATEGORY_QUESTIONS[activeCat] || AB_CATEGORY_QUESTIONS["General"] || AB_CATEGORY_QUESTIONS["Company Overview"]);

  let html = `<option value="">— Select a question template —</option>`;
  questions.forEach((item, idx) => {
    const qText = item.text || item;
    const qTitle = item.title ? `Question ${idx + 1}: ${item.title}` : `Question ${idx + 1}: ${qText}`;
    const isSelected = currentQuestion === qText;
    html += `<option value="${esc(qText)}"${isSelected ? " selected" : ""}>${esc(qTitle)}</option>`;
  });

  const allTexts = questions.map(q => q.text || q);
  const isCustom = currentQuestion && !allTexts.includes(currentQuestion);
  html += `<option value="__custom__"${isCustom ? " selected" : ""}>✍️ Write your own question...</option>`;

  sel.innerHTML = html;

  if (isCustom) {
    sel.style.display = "none";
    input.style.display = "block";
    if (toggleBtn) toggleBtn.style.display = "inline-block";
    input.value = currentQuestion;
  } else {
    sel.style.display = "block";
    input.style.display = "none";
    if (toggleBtn) toggleBtn.style.display = "none";
    if (currentQuestion && allTexts.includes(currentQuestion)) {
      sel.value = currentQuestion;
      input.value = currentQuestion;
    } else {
      sel.value = "";
      input.value = "";
    }
  }
}

function abOnQuestionSelectChange() {
  const sel = $("abQuestionSelect");
  const input = $("abFldQ");
  const toggleBtn = $("abToggleQModeBtn");
  if (!sel || !input) return;

  const val = sel.value;
  if (val === "__custom__") {
    sel.style.display = "none";
    input.style.display = "block";
    if (toggleBtn) toggleBtn.style.display = "inline-block";
    input.value = "";
    input.placeholder = "Type your own question…";
    input.focus();
  } else if (val) {
    input.value = val;
  } else {
    input.value = "";
  }
}

function abSwitchToTemplateMode() {
  const sel = $("abQuestionSelect");
  const input = $("abFldQ");
  const toggleBtn = $("abToggleQModeBtn");
  if (!sel || !input) return;

  sel.style.display = "block";
  input.style.display = "none";
  if (toggleBtn) toggleBtn.style.display = "none";
  sel.value = "";
  input.value = "";
  sel.focus();
}

// The attached documents under the upload zone. v = {files: [{name}]}. A plain function of its model, so the React
// version (src/screens/AnswerBank.tsx) can be checked against it; abRenderFileBadges() wires the ✕ buttons by index.
function abFileBadgesHtml(v) {
  return (v.files || []).map(f => `
    <div class="ab-file-badge-item" style="display: flex; align-items: center; justify-content: space-between; background: #eff6ff; border: 1px solid #bfdbfe; padding: 6px 10px; border-radius: 8px;">
      <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: #1d4ed8; min-width: 0; overflow: hidden;">
        <span style="font-size: 14px;">📄</span>
        <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${esc(f.name)}">${esc(f.name)}</span>
      </div>
      <button type="button" class="ab-file-badge-item__remove" style="background: none; border: none; color: #ef4444; cursor: pointer; font-size: 14px; font-weight: bold; padding: 0 4px; margin-left: 8px;" title="Remove file attachment">✕</button>
    </div>
  `).join("");
}

function abRenderFileBadges() {
  const badgeWrap = $("abFileBadgeWrap");
  if (!badgeWrap) return;
  if (!abState.currentFiles || abState.currentFiles.length === 0) {
    badgeWrap.style.display = "none";
    if (!window.TFDraw || !window.TFDraw("abFileBadges", badgeWrap, { files: [] })) badgeWrap.innerHTML = "";
    return;
  }
  badgeWrap.style.display = "flex";
  const v = { files: abState.currentFiles.map(f => ({ name: String(f.file_name || "") })) };
  if (!window.TFDraw || !window.TFDraw("abFileBadges", badgeWrap, v)) badgeWrap.innerHTML = abFileBadgesHtml(v);
  badgeWrap.querySelectorAll(".ab-file-badge-item__remove").forEach((btn, idx) => {
    btn.addEventListener("click", () => window.abRemoveFile(idx));
  });
}

window.abRemoveFile = function(index) {
  if (!abState.currentFiles) return;
  abState.currentFiles.splice(index, 1);
  abRenderFileBadges();
  const statusEl = $("abFileUploadStatus");
  if (statusEl) {
    statusEl.textContent = abState.currentFiles.length > 0
      ? `${abState.currentFiles.length} file(s) attached.`
      : "Upload document(s) to automatically populate text or attach reference content for AI bid responses.";
  }
};

function abGetAllCategories() {
  const fromItems = abState.items.map(i => i.category).filter(Boolean);
  const merged = [...AB_DEFAULT_CATS];
  fromItems.forEach(c => { if (!merged.includes(c)) merged.push(c); });
  return merged.sort((a, b) => a.localeCompare(b));
}

// The category as it is stored and as the editor shows it ("Insurance & Certificates"). Tabs and cards used to rewrite it to
// "Insurance and certificates", so one category had two spellings on one screen.
function formatCatLabel(c) {
  return c ? String(c).trim() : "";
}

// Pure view of the category tabs (frontend/src/screens/AnswerBank.tsx draws the same markup).
// v = { filter, total, cats: [{ cat, count }] }
function abCatTabsHtml(v) {
  let html = `
    <button type="button" class="ab-tab${v.filter === "" ? " ab-tab--active" : " ab-tab--has-answers"}" data-cat="">
      <span class="ab-tab__name">All</span>
      <span class="ab-tab__badge">${v.total}</span>
    </button>
  `;
  v.cats.forEach(({ cat, count }) => {
    const isActive = v.filter === cat;
    const idle = count > 0 ? " ab-tab--has-answers" : " ab-tab--empty";
    html += `
        <button type="button" class="ab-tab${isActive ? " ab-tab--active" : idle}" data-cat="${esc(cat)}">
          <span class="ab-tab__name">${esc(formatCatLabel(cat))}</span>
          <span class="ab-tab__badge">${count > 0 ? count : "＋"}</span>
        </button>
      `;
  });
  return html;
}

function abRenderCategoryFilters() {
  const wrap = $("abCatFilter");
  if (!wrap) return;
  const v = {
    filter: abState.filter,
    total: abState.items.length,
    cats: abGetAllCategories().map(cat => ({ cat, count: abState.items.filter(i => i.category === cat).length })),
  };
  if (!window.TFDraw || !window.TFDraw("abTabs", wrap, v)) wrap.innerHTML = abCatTabsHtml(v);
}

function abPopulateCategorySelect(selectedCat) {
  const sel = $("abFldCat");
  if (!sel) return;
  const cats = abGetAllCategories();
  const isCustom = selectedCat && !cats.includes(selectedCat);
  sel.innerHTML = cats.map(c =>
    `<option value="${esc(c)}"${c === selectedCat ? " selected" : ""}>${esc(c)}</option>`
  ).join("") +
    `<option value="__new__"${isCustom ? " selected" : ""}>＋ Add new category…</option>`;

  const newWrap = $("abFldCatNewWrap");
  const newInp = $("abFldCatNew");
  if (isCustom) {
    newWrap?.classList.remove("hidden");
    if (newInp) newInp.value = selectedCat;
  } else {
    newWrap?.classList.add("hidden");
    if (newInp) newInp.value = "";
  }
}

function abPopulateProfileSelect(selectedProfileId) {
  const sel = $("abFldProfile");
  if (!sel) return;
  const profiles = state.companyProfiles || [];
  const defProfile = profiles.find(p => p.is_default) || profiles[0];
  // null keeps an existing shared answer shared: editing one used to move it to the company in use
  const targetId = selectedProfileId === null ? "" : selectedProfileId || abViewProfileId() || (defProfile ? defProfile.id : "");
  // M5 (9 Dec evening): a new answer belongs to the company being viewed; sharing it with every company is a choice
  // made on purpose, listed last, never the first option.
  sel.innerHTML = profiles.map(p => `<option value="${p.id}"${String(p.id) === String(targetId) ? " selected" : ""}>${esc(p.name)}${p.is_default ? " (Default)" : ""}</option>`).join("") +
    `<option value=""${targetId === "" || !profiles.length ? " selected" : ""}>Shared by all companies (used in every company's bids)</option>`;
}

function abPopulateProfileFilterSelect() {
  const sel = $("abProfileFilter");
  if (!sel) return;
  const profiles = state.companyProfiles || [];
  const defProfile = profiles.find(p => p.is_default) || profiles[0];
  const targetId = abState.viewProfile === "" ? "" : abViewProfileId() || (defProfile ? defProfile.id : "");
  let html = `<option value="">All companies</option>`;
  profiles.forEach(p => {
    html += `<option value="${p.id}"${String(p.id) === String(targetId) ? " selected" : ""}>${esc(p.name)}${p.is_default ? " (Default)" : ""}</option>`;
  });
  sel.innerHTML = html;
  abUpdateCompanyNote();
}

// Says in words whose answers are listed, and where a new answer goes (client feedback R3.1).
function abUpdateCompanyNote() {
  const note = $("abCompanyNote");
  const sel = $("abProfileFilter");
  if (!note || !sel) return;
  const p = (state.companyProfiles || []).find((x) => String(x.id) === String(sel.value));
  note.textContent = p
    ? `Showing ${p.name}'s answers and the answers shared by all companies. New answers are saved for ${p.name}.`
    : (() => {
      const def = (state.companyProfiles || []).find((x) => x.is_default);
      return def ? `Showing every company's answers. New answers are saved for ${def.name} (the default) unless you choose another.`
        : "Showing every company's answers.";
    })();
}

function abOnCategoryChange() {
  const sel = $("abFldCat");
  const newWrap = $("abFldCatNewWrap");
  const newInp = $("abFldCatNew");
  if (!sel) return;
  if (sel.value === "__new__") {
    newWrap?.classList.remove("hidden");
    newInp?.focus();
    abPopulateQuestionDropdown("General", "");
  } else {
    newWrap?.classList.add("hidden");
    if (newInp) newInp.value = "";
    abPopulateQuestionDropdown(sel.value, "");
  }
}

async function abGetFormCategory() {
  const sel = $("abFldCat");
  if (!sel) return "General";
  if (sel.value === "__new__") {
    const custom = ($("abFldCatNew")?.value || "").trim();
    if (!custom) { await showAlert("Please enter a name for the new category."); return null; }
    return custom.slice(0, 100);
  }
  return sel.value.trim() || "General";
}

let _bidModalHiddenForAnswerBank = false;

function openAnswerBank(profileId) {
  const modal = $("abModal");
  // Can be triggered from inside bidModal. Rather than stacking a second
  // overlay on top of it (fragile z-index/stacking-context territory —
  // see openCpEditForCurrentBidProfile), hide bidModal while the Answer
  // Bank is open and restore it on close, same as the "Bidding as" ->
  // edit profile flow.
  const bidModalEl = $("bidModal");
  if (bidModalEl && !bidModalEl.classList.contains("hidden")) {
    bidModalEl.classList.add("hidden");
    _bidModalHiddenForAnswerBank = true;
  }
  const asked = typeof profileId === "string" || typeof profileId === "number" ? String(profileId) : "";
  const bidding = _bidModalHiddenForAnswerBank ? String($("bidCompanyProfileSelect")?.value || "") : "";
  // opened from the menu: the company of the tender last worked on (v5 T4), else the search's company
  const worked = !bidding && typeof workCompanyId === "function" ? workCompanyId() : "";
  const view = asked || (bidding === "__add_new__" ? "" : bidding) || worked;
  abState.viewProfile = view || null;
  // Company profiles shares this panel's z-index and can sit later in the page, which left the Answer Bank opening
  // behind it: move to the end of <body>, as openUserDocuments does.
  if (modal) document.body.appendChild(modal);
  modal?.classList.remove("hidden");
  abPopulateProfileFilterSelect();
  loadAnswerBank();
}
function closeAnswerBank() {
  abHideForm();
  $("abModal").classList.add("hidden");
  abState.viewProfile = null;
  if (_bidModalHiddenForAnswerBank) {
    _bidModalHiddenForAnswerBank = false;
    $("bidModal")?.classList.remove("hidden");
    if (typeof refreshBidAnswerCount === "function") refreshBidAnswerCount();
    if (typeof updateBidStepSummary === "function") {
      updateBidStepSummary(3);
    }
  }
}

function abShowForm(editId = null, prefillCat = null, prefillQ = null, prefillA = null) {
  abState.editId = editId;
  abState.currentFiles = [];
  const editor = $("abEditorModal");
  editor?.classList.remove("hidden");

  // Reset file upload UI
  const fileStatus = $("abFileUploadStatus");
  const fileInp = $("abFileInput");
  if (fileInp) fileInp.value = "";
  if (fileStatus) { delete fileStatus.dataset.suggestion; fileStatus.textContent = "Upload document(s) to automatically populate text or attach reference content for AI bid responses."; }
  abRenderFileBadges();

  const titleEl = $("abFormTitle");
  const subEl = $("abFormSub");
  let catForQ = "General";
  let qForForm = "";
  if (editId !== null) {
    const item = abState.items.find(i => i.id === editId);
    catForQ = item?.category || "General";
    qForForm = item ? item.question : "";
    abPopulateCategorySelect(catForQ);
    abPopulateProfileSelect(item?.profile_id || null);
    if (item) {
      $("abFldQ").value = item.question;
      $("abFldA").value = item.answer;
      if (item.file_name) {
        const names = (item.file_name || "").split(",").map(s => s.trim()).filter(Boolean);
        const content = item.file_content || "";
        names.forEach(fn => {
          abState.currentFiles.push({ file_name: fn, file_content: content });
        });
        abRenderFileBadges();
      }
    }
    if (titleEl) titleEl.textContent = "Edit Answer";
    if (subEl) {
      subEl.textContent = item
        ? `Editing: ${item.question.slice(0, 80)}${item.question.length > 80 ? "…" : ""}`
        : "Update this pre-written response";
    }
    $("abFormSave").textContent = "Update Answer";
  } else {
    catForQ = prefillCat || (abState.filter && abState.filter !== "" ? abState.filter : "Company Overview");
    qForForm = prefillQ || "";
    abPopulateCategorySelect(catForQ);
    abPopulateProfileSelect(abViewProfileId());
    $("abFldQ").value = prefillQ || "";
    $("abFldA").value = prefillA || "";
    if (titleEl) titleEl.textContent = "Add New Answer";
    if (subEl) subEl.textContent = "This answer will be used in bid responses";
    $("abFormSave").textContent = "Save Answer";
  }
  const activeCategory = $("abFldCat")?.value || catForQ || "Company Overview";
  abPopulateQuestionDropdown(activeCategory, qForForm);
  abUpdateCharCounter();
  // Show AI Generate if no answer, Enrich if answer exists
  const hasAnswer = ($("abFldA")?.value || "").trim().length > 0;
  const aiBtn = $("abFormAi");
  const enrichBtn = $("abFormEnrich");
  if (aiBtn) aiBtn.style.display = hasAnswer ? "none" : "";
  if (enrichBtn) enrichBtn.style.display = hasAnswer ? "" : "none";
}

function abHideForm() {
  $("abEditorModal")?.classList.add("hidden");
  $("abFldCatNewWrap")?.classList.add("hidden");
  if ($("abFldCatNew")) $("abFldCatNew").value = "";
  abState.editId = null;
  abState.currentFiles = [];
  abRenderFileBadges();
}

function abUpdateCharCounter() {
  const len = ($("abFldA")?.value || "").length;
  const el = $("abCharCounter");
  if (!el) return;
  el.textContent = `${len} / 2000`;
  el.classList.toggle("warn", len > 1800);
  // Dynamically toggle AI / Enrich button visibility as user types
  const hasAnswer = len > 0;
  const aiBtn = $("abFormAi");
  const enrichBtn = $("abFormEnrich");
  if (aiBtn) aiBtn.style.display = hasAnswer ? "none" : "";
  if (enrichBtn) enrichBtn.style.display = hasAnswer ? "" : "none";
}

async function loadAnswerBank() {
  try {
    const pid = abViewProfileId();
    const res = await fetch(`/api/answer-bank${pid ? "?profile_id=" + pid : ""}`);
    if (!res.ok) {
      abState.items = [];
      renderAnswerBank();
      return;
    }
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      abState.items = [];
      renderAnswerBank();
      return;
    }
    const data = await res.json();
    abState.items = data.items || [];
    renderAnswerBank();
    // the checklist also counts the uploaded documents: read them once if the Documents panel has not (Re-test 3 AB1)
    if (!state.userDocuments) {
      try {
        const dres = await fetch("/api/user-documents");
        const d = dres.ok ? await dres.json() : null;
        if (d && d.ok) { state.userDocuments = d.documents || []; if (abState.view === "checklist") renderAnswerBank(); }
      } catch (_) { /* the checklist then counts the answers only */ }
    }
  } catch (e) {
    console.warn("loadAnswerBank error:", e);
    abState.items = [];
    renderAnswerBank();
  }
}

// What the user does and tenders for, as one block of words, so the checklist can add documents typical of their sector.
function abContextText() {
  const parts = [];
  const meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null;
  if (meta) parts.push(Object.values(meta).filter(v => typeof v === "string").join(" "));
  const prof = typeof getActiveProfile === "function" ? getActiveProfile() : null;
  if (prof && prof.profile_text) parts.push(String(prof.profile_text).slice(0, 4000));
  Object.values(state.pipeline || {}).slice(0, 60).forEach(t => parts.push(t.title || ""));
  return parts.join(" ");
}

// The checklist as data: what abListHtml() draws and what its buttons need
function abChecklistModel() {
  const A = window.AnswerBankAssist;
  if (!A) return null;
  const status = A.checklistStatus(abState.items, { context: abContextText(), now: Date.now(), documents: state.userDocuments || [] });
  const sum = A.summary(status);
  return {
    status,
    sum: { covered: sum.covered, total: sum.total, attention: sum.attention, essentialMissing: sum.essentialMissing },
    rows: status.map(e => {
      const flag = e.flags.filter(f => f.code !== "thin" && f.code !== "stale")[0];
      const fromDoc = String(e.matches[0] || "").startsWith("doc:");
      return {
        id: e.id, status: e.status, label: e.label, essential: e.level === "essential", sector: e.sector || "",
        why: flag ? flag.detail : e.why,
        action: e.status === "missing" ? "add" : fromDoc ? "docs" : "edit",
        match: String(e.matches[0] ?? ""),
      };
    }),
  };
}

function abChecklistHtml(c) {
  if (!c) return "";
  const sum = c.sum;
  const pct = Math.round((sum.covered / Math.max(1, sum.total)) * 100);
  const label = { covered: "In your bank", attention: "Needs attention", missing: "Missing" };
  const rows = c.rows.map(e => {
    const action = e.action === "add"
      ? `<button type="button" class="ab-attention__btn" data-ab-add="${esc(e.id)}">＋ Add</button>`
      : e.action === "docs"
        ? `<button type="button" class="ab-attention__btn" data-ab-docs="1">In Documents</button>`
        : `<button type="button" class="ab-attention__btn" data-ab-edit="${esc(e.match)}">Open</button>`;
    return `<div class="ab-check ab-check--${esc(e.status)}">
      <span class="ab-check__dot" aria-hidden="true">${e.status === "covered" ? "✓" : e.status === "attention" ? "!" : "○"}</span>
      <div class="ab-check__main">
        <div class="ab-check__label">${esc(e.label)} ${e.essential ? '<em class="ab-check__tag">asked in most tenders</em>' : ""}${e.sector ? `<em class="ab-check__tag">${esc(e.sector)}</em>` : ""}</div>
        <div class="ab-check__why">${esc(e.why)}</div>
      </div>
      <span class="ab-check__state">${esc(label[e.status] || "")}</span>${action}
    </div>`;
  }).join("");
  return `<div class="ab-checklist">
    <div class="ab-checklist__head"><b>${sum.covered} of ${sum.total}</b> usual tender documents are in your bank${sum.attention ? `, ${sum.attention} need attention` : ""}${sum.essentialMissing ? `. ${sum.essentialMissing} that most tenders ask for are missing` : ""}.
      <div class="ab-checklist__bar"><i style="width:${pct}%"></i></div></div>${rows}
    <p class="ab-checklist__note">Suggestions come from rules, not AI, and use only your own bank, profile and tracked tenders.</p></div>`;
}

function abWireChecklist(list, c) {
  if (!c) return;
  list.querySelectorAll("[data-ab-add]").forEach(btn => btn.addEventListener("click", () => {
    const e = c.status.find(x => x.id === btn.dataset.abAdd);
    if (!e) return;
    abState.view = "list";
    abShowForm(null, e.category, e.label, "");
  }));
  list.querySelectorAll("[data-ab-docs]").forEach(btn => btn.addEventListener("click", () => {
    if (typeof openUserDocuments === "function") openUserDocuments();
  }));
  list.querySelectorAll("[data-ab-edit]").forEach(btn => btn.addEventListener("click", () => {
    abState.view = "list";
    abShowForm(Number(btn.dataset.abEdit));
  }));
}

const AB_FILE_NOTE = "Only the text of this file was read, to write this answer. The file is not kept and is not attached to bids: upload certificates and policies in Documents.";

// Pure view of the Answer Bank list (frontend/src/screens/AnswerBank.tsx draws the same markup). v is one of
//   { mode: "checklist", checklist }                 the usual-documents checklist (abChecklistModel())
//   { mode: "empty", isEmpty, filter, search }        no answers at all, or none in this category / search
//   { mode: "cards", flagged, attentionOnly, cards }  cards: [{ id, category, profileName (null = shared), flags, fileName, question, answer }]
function abListHtml(v) {
  if (v.mode === "checklist") return abChecklistHtml(v.checklist);
  if (v.mode === "empty") {
    const isEmpty = v.isEmpty;
    const where = v.filter ? ` in "${esc(v.filter)}"` : "";
    const none = v.search ? `No answers match "${esc(v.search)}"${where}` : where ? `No answers${where}` : "No answers to show";
    return `
      <div class="ab-empty">
        <div class="ab-empty__icon">🗂</div>
        <div class="ab-empty__title">${isEmpty ? "Your Answer Bank is empty" : none}</div>
        <div class="ab-empty__sub">${isEmpty
        ? "Add pre-written answers to common tender questions. The AI will use them verbatim when drafting bid responses."
        : v.search ? "Try other words, or add an answer." : "Try a different category or add an answer."}</div>
        ${isEmpty ? `<button type="button" class="ab-btn ab-btn--primary" id="abEmptyNewBtn" style="background:var(--pg-gold);color:var(--pg-gold-ink);border:none;border-radius:6px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;">＋ Add your first answer</button>` : ""}
      </div>`;
  }
  const attentionStrip = v.flagged
    ? `<div class="ab-attention"><span>⚠ ${v.flagged} ${v.flagged === 1 ? "answer needs" : "answers need"} attention (expired, unfinished, very short or out of date).</span> <button type="button" class="ab-attention__btn" id="abAttentionToggle">${v.attentionOnly ? "Show all" : "Show only these"}</button></div>`
    : "";
  return attentionStrip + v.cards.map(item => {
    const id = esc(item.id);
    const flagPills = item.flags.map(f => `<span class="ab-card__flag ab-card__flag--${esc(f.code)}" title="${esc(f.detail)}">⚠ ${esc(f.label)}</span>`).join("");
    const scopeBadgeHtml = item.profileName != null
      ? `<span class="ab-card__profile-pill">${esc(item.profileName)}</span>`
      : `<span class="ab-card__shared-pill">Shared</span>`;
    const fileBadgeHtml = item.fileName
      ? `<span class="ab-card__file-pill" title="${AB_FILE_NOTE}">📄 Text from: ${esc(item.fileName)} · file not attached to bids</span>`
      : "";
    return `
      <div class="ab-card" data-id="${id}">
        <div class="ab-card__header-row" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <div class="ab-card__tags" style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            <span class="ab-card__cat-pill">${esc(formatCatLabel(item.category))}</span>
            ${scopeBadgeHtml}
            ${flagPills}
            ${fileBadgeHtml}
          </div>
          <div class="ab-card__actions" style="display: flex; gap: 8px; align-items: center;">
            <button class="ab-card__action-btn ab-card__btn--edit" title="Edit" data-id="${id}">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.333 2a1.886 1.886 0 0 1 2.667 2.667L4.833 13.833 1 15l1.167-3.833z"/></svg>
            </button>
            <button class="ab-card__action-btn ab-card__btn--del" title="Delete" data-id="${id}">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 4 14 4"/><path d="M12 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4"/><path d="M6 4V2h4v2"/></svg>
            </button>
          </div>
        </div>
        <div class="ab-card__title">${esc(item.question)}</div>
        <div class="ab-card__answer-text" id="abAns_${id}">${esc(item.answer)}</div>
        <button class="ab-card__expand-link" data-ansid="${id}">Show more</button>
      </div>
    `;
  }).join("");
}

function abDrawList(list, v) {
  if (!window.TFDraw || !window.TFDraw("abList", list, v)) list.innerHTML = abListHtml(v);
}

function renderAnswerBank() {
  abUpdateCountBadge();
  abRenderCategoryFilters();

  const list = $("abList");
  if (!list) return;
  const filter = abState.filter;
  const searchVal = ($("abSearchInput")?.value || "").trim().toLowerCase();

  let items = filter ? abState.items.filter(i => i.category === filter) : abState.items;

  if (abState.view === "checklist") {
    const checklist = abChecklistModel();
    abDrawList(list, { mode: "checklist", checklist });
    abWireChecklist(list, checklist);
    const footerCount0 = $("abFooterCount");
    if (footerCount0) footerCount0.textContent = `${abState.items.length} ${abState.items.length === 1 ? "entry" : "entries"}`;
    $("abChecklistBtn")?.classList.add("ab-add-btn--on");
    return;
  }
  $("abChecklistBtn")?.classList.remove("ab-add-btn--on");
  const A = window.AnswerBankAssist;
  const now = Date.now();
  const flagsOf = new Map(abState.items.map(i => [i, A ? A.attentionFlags(i, now) : []]));
  const flagged = abState.items.filter(i => flagsOf.get(i).length);
  if (abState.attentionOnly) items = items.filter(i => flagged.includes(i));

  if (searchVal) {
    items = items.filter(i =>
      (i.question || "").toLowerCase().includes(searchVal) ||
      (i.answer || "").toLowerCase().includes(searchVal) ||
      (i.category || "").toLowerCase().includes(searchVal)
    );
  }

  // Update entry count in footer
  const footerCount = $("abFooterCount");
  if (footerCount) {
    footerCount.textContent = `${items.length} ${items.length === 1 ? "entry" : "entries"}`;
  }

  if (items.length === 0) {
    abDrawList(list, { mode: "empty", isEmpty: abState.items.length === 0, filter, search: ($("abSearchInput")?.value || "").trim() });
    $("abEmptyNewBtn")?.addEventListener("click", () => abShowForm());
    return;
  }

  const profiles = state.companyProfiles || [];
  const cards = items.map(item => {
    let profileName = null;
    if (item.profile_id) {
      const p = profiles.find(prof => String(prof.id) === String(item.profile_id));
      profileName = p ? String(p.name || "") : `Profile #${item.profile_id}`;
    }
    return {
      id: item.id, category: item.category, profileName, fileName: item.file_name || "",
      question: item.question, answer: item.answer,
      flags: (flagsOf.get(item) || []).map(f => ({ code: f.code, label: f.label, detail: f.detail })),
    };
  });
  abDrawList(list, { mode: "cards", flagged: flagged.length, attentionOnly: Boolean(abState.attentionOnly), cards });

  $("abAttentionToggle")?.addEventListener("click", () => { abState.attentionOnly = !abState.attentionOnly; renderAnswerBank(); });
  // Edit buttons
  list.querySelectorAll(".ab-card__btn--edit").forEach(btn => {
    btn.addEventListener("click", () => abShowForm(Number(btn.dataset.id)));
  });
  // Delete buttons
  list.querySelectorAll(".ab-card__btn--del").forEach(btn => {
    btn.addEventListener("click", () => abDeleteItem(Number(btn.dataset.id)));
  });
  // Expand/collapse answer text
  list.querySelectorAll(".ab-card__expand-link").forEach(btn => {
    const ansEl = document.getElementById("abAns_" + btn.dataset.ansid);
    if (!ansEl) return;
    if (ansEl.scrollHeight <= 62) { btn.style.display = "none"; return; }
    btn.addEventListener("click", () => {
      const expanded = ansEl.classList.toggle("expanded");
      btn.textContent = expanded ? "Show less" : "Show more";
    });
  });
}

// Says which category an uploaded document was sorted into and why, so the user can change it.
// `kept` is the category the user had already chosen and the upload left alone: the note then says so instead of claiming the
// document was sorted somewhere it was not.
function abNoteSuggestedCategory(sugg, kept) {
  const el = $("abFileUploadStatus");
  if (!el || !sugg || sugg.confidence === "none") return;
  el.dataset.suggestion = kept
    ? `This looks like "${sugg.category}" (${sugg.reason}), but your choice of "${kept}" was kept.`
    : `Sorted into "${sugg.category}" (${sugg.reason}). Change it above if that is wrong.`;
}

async function abHandleFileUpload(files, isQuickUpload = false) {
  const fileList = files instanceof FileList || Array.isArray(files) ? Array.from(files) : (files ? [files] : []);
  if (fileList.length === 0) return;
  if (!abState.currentFiles) abState.currentFiles = [];

  const statusEl = $("abFileUploadStatus");
  const btn = isQuickUpload ? $("abUploadBtn") : $("abFormUploadBtn");
  const abZoneIcon = $("abUploadZone")?.querySelector(".profile-upload-zone__icon");
  const origText = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Extracting…"; }
  if (abZoneIcon) abZoneIcon.textContent = "⏳";
  if (statusEl) statusEl.textContent = `Extracting content from ${fileList.length} document(s)…`;

  let successCount = 0;
  try {
    for (const file of fileList) {
      if (abState.currentFiles.some(f => f.file_name === file.name)) continue;

      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/answer-bank/upload", {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (!data.ok) {
        console.warn("File upload extraction error:", file.name, data.error);
        continue;
      }

      abState.currentFiles.push({
        file_name: data.file_name,
        file_content: data.extracted_text
      });
      successCount++;

      const sugg = window.AnswerBankAssist ? window.AnswerBankAssist.suggestCategory(data.file_name, data.extracted_text, data.suggested_question) : null;
      if (isQuickUpload && successCount === 1) {
        abShowForm(null, (sugg && sugg.confidence !== "none" ? sugg.category : "Company Overview"), data.suggested_question, "");
        abNoteSuggestedCategory(sugg);
      } else {
        // Sort the document into a category unless the user has already chosen one other than the default
        const catSel = $("abFldCat");
        let kept = null;
        if (sugg && sugg.confidence !== "none" && catSel && (!catSel.value || catSel.value === "General" || catSel.value === "Company Overview") && [...catSel.options].some(o => o.value === sugg.category)) {
          catSel.value = sugg.category;
        } else if (sugg && sugg.confidence !== "none" && catSel && catSel.value && catSel.value !== sugg.category) {
          kept = catSel.value; // the user had chosen another category: it stays
        }
        abNoteSuggestedCategory(sugg, kept);
        if ($("abFldQ") && !$("abFldQ").value.trim() && data.suggested_question) {
          $("abFldQ").value = data.suggested_question;
        }
      }
    }
    abRenderFileBadges();
    const totalChars = abState.currentFiles.reduce((acc, f) => acc + (f.file_content ? f.file_content.length : 0), 0);
    if (statusEl) {
      statusEl.textContent = (statusEl.dataset.suggestion ? statusEl.dataset.suggestion + " " : "") + (abState.currentFiles.length > 0
        ? `Attached ${abState.currentFiles.length} reference document(s) (${totalChars} chars). Click 🤖 AI Generate or ✨ Enrich to draft your answer using these documents.`
        : "Upload document(s) to attach reference content for AI bid responses.");
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `Upload error: ${err.message}`;
    await showAlert("File upload error: " + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = origText; }
    if (abZoneIcon) abZoneIcon.textContent = "📤";
  }
}

async function abGenerateAnswer() {
  const isCustomVisible = $("abFldQ") && $("abFldQ").style.display !== "none";
  let question = isCustomVisible ? ($("abFldQ")?.value || "").trim() : ($("abQuestionSelect")?.value || "").trim();
  if (question === "__custom__") {
    question = ($("abFldQ")?.value || "").trim();
  }
  if (!question) {
    await showAlert("Please select or enter a question or topic first.", "AI Generate");
    return;
  }
  const existingAnswer = ($("abFldA")?.value || "").trim();
  const isEnrich = existingAnswer.length > 0;

  const category = await abGetFormCategory();
  const profileId = $("abFldProfile")?.value || null;

  const btn = isEnrich ? $("abFormEnrich") : $("abFormAi");
  const originalLabel = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = isEnrich ? "✨ Enriching…" : "🤖 Generating…"; }

  const docText = (abState.currentFiles || []).map(f => `--- DOCUMENT: ${f.file_name} ---\n${f.file_content}`).join("\n\n");
  const fileNames = (abState.currentFiles || []).map(f => f.file_name);

  try {
    const res = await fetch("/api/answer-bank/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        existing_answer: existingAnswer,
        category: category || "General",
        profile_id: profileId,
        document_context: docText,
        file_names: fileNames,
      }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Generation failed");
    if ($("abFldA")) $("abFldA").value = data.answer;
    abUpdateCharCounter();
  } catch (e) {
    await showAlert("AI generation failed: " + e.message, "Error");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = originalLabel; }
  }
}

async function abSaveItem() {
  const category = await abGetFormCategory();
  if (!category) return;

  const isCustomVisible = $("abFldQ") && $("abFldQ").style.display !== "none";
  let question = isCustomVisible ? ($("abFldQ")?.value || "").trim() : ($("abQuestionSelect")?.value || "").trim();
  if (question === "__custom__") {
    question = ($("abFldQ")?.value || "").trim();
  }
  const answer = ($("abFldA")?.value || "").trim();
  if (!question || !answer) { await showAlert("Question and answer are required."); return; }

  const isEdit = abState.editId !== null;
  const url = isEdit ? `/api/answer-bank/${abState.editId}` : "/api/answer-bank";
  const method = isEdit ? "PUT" : "POST";

  const profile_id = $("abFldProfile")?.value || null;
  const file_name = (abState.currentFiles || []).map(f => f.file_name).filter(Boolean).join(", ") || null;
  const file_content = (abState.currentFiles || []).map(f => f.file_content).filter(Boolean).join("\n\n--- FILE SPLIT ---\n\n") || null;

  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, question, answer, profile_id, file_name, file_content })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Save failed");
    abHideForm();
    await loadAnswerBank();
  } catch (e) {
    await showAlert("Error saving answer: " + e.message);
  }
}

async function abDeleteItem(id) {
  if (!await showConfirm("Delete this answer?")) return;
  try {
    const res = await fetch(`/api/answer-bank/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!data.ok && res.status !== 404) throw new Error(data.error || "Delete failed"); // 404: already gone, the list catches up
    await loadAnswerBank();
  } catch (e) {
    await showAlert("Error: " + e.message);
  }
}

function abUpdateCountBadge() {
  const badge = $("abCountBadge");
  if (!badge) return;
  const n = abState.items.length;
  if (n > 0) {
    badge.textContent = n;
    badge.classList.add("ab-count-badge--visible");
  } else {
    badge.textContent = "";
    badge.classList.remove("ab-count-badge--visible");
  }
}

// Wire up Answer Bank UI events
function initAnswerBank() {
  $("btnAnswerBank")?.addEventListener("click", () => openAnswerBank());
  $("btnOpenAnswerBank")?.addEventListener("click", () => openAnswerBank());
  $("abClose")?.addEventListener("click", closeAnswerBank);
  $("abFormClose")?.addEventListener("click", abHideForm);
  $("abModal")?.addEventListener("click", e => { if (e.target === $("abModal")) closeAnswerBank(); });
  $("abEditorModal")?.addEventListener("click", e => { if (e.target === $("abEditorModal")) abHideForm(); });

  $("abNewBtn")?.addEventListener("click", () => abShowForm());
  $("abChecklistBtn")?.addEventListener("click", () => {
    abState.view = abState.view === "checklist" ? "list" : "checklist";
    abState.attentionOnly = false;
    renderAnswerBank();
  });
  $("abFormCancel")?.addEventListener("click", abHideForm);
  $("abFormSave")?.addEventListener("click", abSaveItem);
  $("abFormAi")?.addEventListener("click", abGenerateAnswer);
  $("abFormEnrich")?.addEventListener("click", abGenerateAnswer);
  $("abFldA")?.addEventListener("input", abUpdateCharCounter);
  $("abFldCat")?.addEventListener("change", abOnCategoryChange);
  $("abQuestionSelect")?.addEventListener("change", abOnQuestionSelectChange);
  $("abToggleQModeBtn")?.addEventListener("click", abSwitchToTemplateMode);

  // File upload event listeners
  $("abUploadBtn")?.addEventListener("click", () => $("abQuickFileInput")?.click());
  $("abQuickFileInput")?.addEventListener("change", e => {
    if (e.target.files && e.target.files.length > 0) {
      abHandleFileUpload(e.target.files, true);
      e.target.value = "";
    }
  });

  const abZone = $("abUploadZone");
  if (abZone) {
    abZone.addEventListener("click", (e) => {
      if (e.target.id !== "abFileInput") $("abFileInput")?.click();
    });
    abZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      abZone.classList.add("profile-upload-zone--active");
    });
    abZone.addEventListener("dragleave", () => {
      abZone.classList.remove("profile-upload-zone--active");
    });
    abZone.addEventListener("drop", (e) => {
      e.preventDefault();
      abZone.classList.remove("profile-upload-zone--active");
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        abHandleFileUpload(e.dataTransfer.files, false);
      }
    });
  }
  $("abFormUploadBtn")?.addEventListener("click", () => $("abFileInput")?.click());
  $("abFileInput")?.addEventListener("change", e => {
    if (e.target.files && e.target.files.length > 0) {
      abHandleFileUpload(e.target.files, false);
      e.target.value = "";
    }
  });

  $("abFileRemoveBtn")?.addEventListener("click", () => {
    abState.currentFile = null;
    const badgeWrap = $("abFileBadgeWrap");
    if (badgeWrap) badgeWrap.style.display = "none";
    const statusEl = $("abFileUploadStatus");
    if (statusEl) statusEl.textContent = "Removed file attachment.";
  });
  $("abFormSave")?.addEventListener("click", abSaveItem);
  $("abFormAi")?.addEventListener("click", abGenerateAnswer);
  $("abFormEnrich")?.addEventListener("click", abGenerateAnswer);
  $("abFldA")?.addEventListener("input", abUpdateCharCounter);
  $("abFldCat")?.addEventListener("change", abOnCategoryChange);
  $("abQuestionSelect")?.addEventListener("change", abOnQuestionSelectChange);
  $("abToggleQModeBtn")?.addEventListener("click", abSwitchToTemplateMode);

  // Category filter buttons delegation
  $("abCatFilter")?.addEventListener("click", e => {
    const btn = e.target.closest(".ab-tab");
    if (!btn) return;
    const cat = btn.dataset.cat || "";
    abState.view = "list";
    abState.attentionOnly = false;
    
    // If it's an empty category, check if click should open form
    const count = cat ? abState.items.filter(i => i.category === cat).length : abState.items.length;
    if (cat && count === 0) {
      abShowForm(null, cat);
      return;
    }

    abState.filter = cat;
    renderAnswerBank();
  });

  // Search input change events
  $("abSearchInput")?.addEventListener("input", () => {
    renderAnswerBank();
  });

  // Profile filter select dropdown change events
  $("abProfileFilter")?.addEventListener("change", async (e) => {
    const val = e.target.value;
    abState.viewProfile = val;
    // Choosing whose answers to look at only changes the Answer Bank (client feedback R3.1, R3.8): it used to switch the
    // company the whole app works as, and "All companies" cleared the saved company, as the History filter once did.
    abUpdateCompanyNote();
    await loadAnswerBank();
  });

  // Escape closes editor first, then main modal
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!$("abEditorModal")?.classList.contains("hidden")) { abHideForm(); return; }
    // the page stays; opened from the bid assistant it closes back to the bid (v5 D6)
    if (!$("abModal")?.classList.contains("hidden") && _bidModalHiddenForAnswerBank) closeAnswerBank();
  });
}


// React's file arrived while the Answer Bank was open: draw it again with React (it looks the same)
window.addEventListener("tf:react-screens", () => {
  if ($("abModal") && !$("abModal").classList.contains("hidden")) renderAnswerBank();
  if ($("abEditorModal") && !$("abEditorModal").classList.contains("hidden")) abRenderFileBadges();
});
