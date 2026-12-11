// ════════════════════════════════════════════════════════════════════════════
//  MULTI-STEP "MANAGE COMPANY PROFILE" MODAL  (4 steps)
// ════════════════════════════════════════════════════════════════════════════

// ── Step-by-step configuration ────────────────────────────────────────────
const CP_STEPS = [
  { label: "Organisation", btn: "Next: Company details →" },
  { label: "Company Details", btn: "Next: Location →" },
  { label: "Location", btn: "Next: AI context →" },
  { label: "AI Context", btn: "✓ Save & Finish" },
];

// Required fields per step  [id, errorId, description]
const CP_REQUIRED = {
  1: [
    ["cpProfileName", "cpProfileNameErr", "Profile Name"],
    ["cpOrgName", "cpOrgNameErr", "Organisation Name"],
    ["cpCompanyType", "cpCompanyTypeErr", "Company type"],
    ["cpEnterpriseType", "cpEnterpriseTypeErr", "Enterprise type"],
    ["cpBusinessType", "cpBusinessTypeErr", "Type of Business"],
  ],
  2: [
    ["cpEmail", "cpEmailErr", "Email"],
    ["cpPhone", "cpPhoneErr", "Phone"],
  ],
  3: [
    ["cpAddr1", "cpAddr1Err", "Address line 1"],
    ["cpPostcode", "cpPostcodeErr", "Postal / Eircode"],
    ["cpCity", "cpCityErr", "City"],
    ["cpCountry", "cpCountryErr", "Country"],
  ],
  4: [
    ["cpAiContext", "cpAiContextErr", "AI context"],
  ],
};

// Chip templates
const CP_CHIP_TEMPLATES = {
  team: "\n\nKey Personnel: [Name], [Role] — [brief CV highlight].",
  projects: "\n\nPast Projects: [Project name] for [Client], delivered [outcome].",
  tech: "\n\nCore Technologies: [list your key tools, platforms, languages].",
  pricing: "\n\nTypical Pricing: [day rates / fixed price / outcome-based].",
  certs: "\n\nCertifications & Accreditations: [ISO, Cyber Essentials, etc.].",
};

// State for the cp modal
const cpState = {
  step: 1,       // current step 1-4
  editId: null,    // null = new, number = editing
  dirty: false,   // unsaved changes flag
  maxStepReached: 1,   // highest completed step (for click-back navigation)
};

// ── Helper: get/set field values ──────────────────────────────────────────
function cpFieldValue(id) {
  const el = document.getElementById(id);
  if (!el) return "";
  return el.value.trim();
}

// ── Open / close ──────────────────────────────────────────────────────────
function openCpModal() {
  const overlay = $("cpModal");
  if (!overlay) return;
  // Can be triggered from inside bidModal/analyseModal (same z-index tier
  // as this overlay) via "+ Add new profile..." — re-parenting to the end
  // of <body> guarantees it paints on top of them.
  document.body.appendChild(overlay);
  // Always open on the list view first
  cpShowListView();
  overlay.classList.remove("hidden");
}

function openCpModalForOnboarding() {
  const overlay = $("cpModal");
  if (!overlay) return;
  cpResetForm();
  cpShowFormView(false);
  overlay.classList.remove("hidden");
}

function cpShowListView() {
  $("cpListView")?.classList.remove("hidden");
  $("cpFormView")?.classList.add("hidden");
  const title = $("cpModalTitle");
  if (title) title.textContent = "Company Profiles";
  loadCompanyProfiles().then(() => renderCpProfilesList());
}

function cpSwitchTab(tabType) {
  const tabAi = $("cpTabAi");
  const tabManual = $("cpTabManual");
  const banner = document.querySelector(".cp-ai-banner");
  const generatorCard = document.querySelector(".cp-generator-card");
  const reviewPanel = $("cpGeneratedReview");

  if (tabType === "ai") {
    tabAi?.classList.add("cp-tab--active");
    tabManual?.classList.remove("cp-tab--active");
    banner?.classList.remove("hidden");
    generatorCard?.classList.remove("hidden");
    reviewPanel?.classList.add("hidden");
  } else {
    tabAi?.classList.remove("cp-tab--active");
    tabManual?.classList.add("cp-tab--active");
    banner?.classList.add("hidden");
    generatorCard?.classList.add("hidden");
    reviewPanel?.classList.remove("hidden");
    setTimeout(() => {
      $("cpProfileName")?.focus();
    }, 50);
  }
}

function cpShowFormView(editMode) {
  $("cpListView")?.classList.add("hidden");
  $("cpFormView")?.classList.remove("hidden");
  const title = $("cpModalTitle");
  if (title) title.textContent = editMode ? "Edit Profile" : "Create New Profile";
  cpState.maxStepReached = 1;
  cpGoToStep(1);
  setTimeout(() => {
    const f = document.getElementById("cpGenCompanyName") || document.getElementById("cpProfileName");
    if (f) f.focus();
  }, 80);

  const tabsContainer = $("cpTabsContainer");
  tabsContainer?.classList.remove("hidden");

  if (editMode) {
    cpSwitchTab("manual");
  } else {
    cpSwitchTab("ai");
  }
}

async function closeCpModal(force) {
  const inForm = !$("cpFormView")?.classList.contains("hidden");
  if (!force && inForm && cpState.dirty) {
    if (!await showConfirm("Discard unsaved changes?")) return;
  }
  $("cpModal")?.classList.add("hidden");
  cpState.dirty = false;
  await loadCompanyProfiles(); // refresh dropdown
  if (_bidModalHiddenForCpEdit) {
    _bidModalHiddenForCpEdit = false;
    $("bidModal")?.classList.remove("hidden");
    if (typeof updateBidStepSummary === "function") {
      updateBidStepSummary(1);
    }
  }
}

// ── Reset form fields ─────────────────────────────────────────────────────
function cpResetForm() {
  const ids = [
    "cpProfileName", "cpOrgName", "cpCompanyType", "cpEnterpriseType", "cpBusinessType",
    "cpRegNumber", "cpVatNumber", "cpDunsNumber", "cpTurnover",
    "cpWebsite", "cpContactName", "cpEmail", "cpPhone", "cpFax",
    "cpAddr1", "cpPostcode", "cpCity", "cpCountry", "cpCounty", "cpNuts",
    "cpCovCountry", "cpCovRegion", "cpCovCity", "cpAiContext",
    "cpGenCompanyName", "cpGenLinkedin", "cpGenWebsite",
  ];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  // Defaults
  const country = document.getElementById("cpCountry");
  if (country) country.value = "GB";
  const isDefEl = document.getElementById("cpIsDefault");
  if (isDefEl) {
    isDefEl.checked = (!state.companyProfiles || state.companyProfiles.length === 0);
  }
  // Radios
  const seeNo = document.getElementById("cpSeeNo");
  if (seeNo) seeNo.checked = true;
  const vocNo = document.getElementById("cpVocNo");
  if (vocNo) vocNo.checked = true;
  // Clear errors
  document.querySelectorAll(".cp-field-error").forEach(el => {
    el.textContent = "";
    el.classList.remove("visible");
  });
  document.querySelectorAll(".cp-input, .cp-select, .cp-textarea").forEach(el => {
    el.classList.remove("cp-error");
  });
  const valBanner = $("cpValBanner");
  if (valBanner) valBanner.classList.remove("visible");
  cpUpdateCharCounter();
}

// ── Step navigation ───────────────────────────────────────────────────────
function cpGoToStep(n) {
  cpState.step = n;

  // Show/hide panels
  for (let i = 1; i <= 4; i++) {
    const panel = document.getElementById("cpStep" + i);
    if (panel) panel.style.display = (i === n) ? "" : "none";
  }

  const _bk = $("cpBrandKitCard");
  // 10 Dec: the brand kit and key people sit under the profile form (they were in a hidden block and could not be reached)
  if (_bk) { _bk.style.display = ""; loadBrandKitFields(); }
  try { window.TFKeyPeople && window.TFKeyPeople.load(cpState.editId); } catch (e) { /* optional */ }

  // Update progress bar fill
  const fill = $("cpProgressFill");
  if (fill) fill.style.width = (n / 4 * 100) + "%";

  // Update header step label (Removed for AI-only single step creator)
  const stepLabel = $("cpStepLabel");
  if (stepLabel) stepLabel.textContent = "";

  // Update progress dots
  for (let i = 1; i <= 4; i++) {
    const dot = document.getElementById("cpStepBtn" + i);
    if (!dot) continue;
    dot.classList.remove("cp-dot--active", "cp-dot--done");
    dot.removeAttribute("aria-current");
    if (i < n) {
      dot.classList.add("cp-dot--done");
    } else if (i === n) {
      dot.classList.add("cp-dot--active");
      dot.setAttribute("aria-current", "step");
    }
  }

  // Footer buttons
  const backBtn = $("cpBackBtn");
  const nextBtn = $("cpNextBtn");
  if (backBtn) backBtn.style.display = n > 1 ? "" : "none";
  if (nextBtn) {
    const btnText = nextBtn.querySelector(".cp-btn-text");
    if (btnText) {
      btnText.textContent = "✓ Save & Finish";
    } else {
      nextBtn.textContent = "✓ Save & Finish";
    }
  }

  // Scroll body to top on step change
  const body = document.querySelector(".cp-body");
  if (body) body.scrollTop = 0;
}

// ── Validation per step ───────────────────────────────────────────────────
function cpValidateStep(stepNum) {
  const required = CP_REQUIRED[stepNum] || [];
  let ok = true;

  // Clear existing errors for this step
  required.forEach(([id, errId]) => {
    const el = document.getElementById(id);
    const errEl = document.getElementById(errId);
    if (el) el.classList.remove("cp-error");
    if (errEl) { errEl.textContent = ""; errEl.classList.remove("visible"); }
  });

  required.forEach(([id, errId, label]) => {
    const el = document.getElementById(id);
    const errEl = document.getElementById(errId);
    if (!el) return;
    const val = el.value.trim();
    if (!val) {
      if (el) el.classList.add("cp-error");
      if (errEl) {
        errEl.textContent = `${label} is required`;
        errEl.classList.add("visible");
      }
      ok = false;
    } else if (id === "cpEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
      el.classList.add("cp-error");
      if (errEl) { errEl.textContent = "Enter a valid email address"; errEl.classList.add("visible"); }
      ok = false;
    }
  });
  return ok;
}

// ── Validate ALL steps (for final save) ──────────────────────────────────
function cpValidateAll() {
  let missing = [];
  for (let s = 1; s <= 4; s++) {
    const req = CP_REQUIRED[s] || [];
    req.forEach(([id, errId, label]) => {
      const el = document.getElementById(id);
      if (el && !el.value.trim()) missing.push(label);
    });
  }
  return missing;
}

// ── Collect form data into a profile object ───────────────────────────────
function cpCollectData() {
  const seeVal = document.querySelector('input[name="cpSee"]:checked')?.value || "no";
  const vocVal = document.querySelector('input[name="cpVoc"]:checked')?.value || "no";
  return {
    name: cpFieldValue("cpProfileName"),
    profile_text: cpFieldValue("cpAiContext"),
    meta_json: JSON.stringify({
      org_name: cpFieldValue("cpOrgName"),
      company_type: cpFieldValue("cpCompanyType"),
      enterprise_type: cpFieldValue("cpEnterpriseType"),
      business_type: cpFieldValue("cpBusinessType"),
      reg_number: cpFieldValue("cpRegNumber"),
      vat_number: cpFieldValue("cpVatNumber"),
      duns_number: cpFieldValue("cpDunsNumber"),
      turnover: cleanTurnoverValue(cpFieldValue("cpTurnover")),
      is_see: seeVal,
      is_voc: vocVal,
      website: cpFieldValue("cpWebsite"),
      linkedin: cpFieldValue("cpGenLinkedin"),
      contact_name: cpFieldValue("cpContactName"),
      email: cpFieldValue("cpEmail"),
      phone: cpFieldValue("cpPhone"),
      fax: cpFieldValue("cpFax"),
      contact_name_2: cpFieldValue("cpContactName2"),
      email_2: cpFieldValue("cpEmail2"),
      phone_2: cpFieldValue("cpPhone2"),
      addr1: cpFieldValue("cpAddr1"),
      postcode: cpFieldValue("cpPostcode"),
      city: cpFieldValue("cpCity"),
      country: cpFieldValue("cpCountry"),
      county: cpFieldValue("cpCounty"),
      nuts: cpFieldValue("cpNuts"),
      cov_country: cpFieldValue("cpCovCountry"),
      cov_region: cpFieldValue("cpCovRegion"),
      cov_city: cpFieldValue("cpCovCity"),
    }),
  };
}

// ── Populate form from a saved profile ───────────────────────────────────
function cpPopulateForm(profile) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };
  setVal("cpProfileName", profile.name);
  setVal("cpAiContext", profile.profile_text);

  let meta = {};
  try { meta = JSON.parse(profile.meta_json || "{}"); } catch { }

  setVal("cpGenCompanyName", profile.name || "");
  setVal("cpGenLinkedin", meta.linkedin || "");
  setVal("cpGenWebsite", meta.website || "");

  setVal("cpOrgName", meta.org_name);
  setVal("cpCompanyType", meta.company_type);
  setVal("cpEnterpriseType", meta.enterprise_type);
  setVal("cpBusinessType", meta.business_type);
  setVal("cpRegNumber", meta.reg_number);
  setVal("cpVatNumber", meta.vat_number);
  setVal("cpDunsNumber", meta.duns_number);
  setVal("cpTurnover", cleanTurnoverValue(meta.turnover));
  setVal("cpWebsite", meta.website);
  setVal("cpContactName", meta.contact_name);
  setVal("cpEmail", meta.email);
  setVal("cpPhone", meta.phone);
  setVal("cpFax", meta.fax);
  setVal("cpContactName2", meta.contact_name_2);
  setVal("cpEmail2", meta.email_2);
  setVal("cpPhone2", meta.phone_2);
  setVal("cpAddr1", meta.addr1);
  setVal("cpPostcode", meta.postcode);
  setVal("cpCity", meta.city);
  setVal("cpCountry", meta.country || "GB");
  setVal("cpCounty", meta.county);
  setVal("cpNuts", meta.nuts);
  setVal("cpCovCountry", meta.cov_country);
  setVal("cpCovRegion", meta.cov_region);
  setVal("cpCovCity", meta.cov_city);

  // Radios
  const seeYes = document.getElementById("cpSeeYes");
  const seeNo = document.getElementById("cpSeeNo");
  if (seeYes && seeNo) { (meta.is_see === "yes" ? seeYes : seeNo).checked = true; }
  const vocYes = document.getElementById("cpVocYes");
  const vocNo = document.getElementById("cpVocNo");
  if (vocYes && vocNo) { (meta.is_voc === "yes" ? vocYes : vocNo).checked = true; }

  const isDefEl = document.getElementById("cpIsDefault");
  if (isDefEl) {
    isDefEl.checked = !!profile.is_default;
  }

  cpUpdateCharCounter();
}

// ── Character counter ─────────────────────────────────────────────────────
function cpUpdateCharCounter() {
  const ta = document.getElementById("cpAiContext");
  const counter = document.getElementById("cpCharCount");
  if (!ta || !counter) return;
  const len = ta.value.length;
  counter.textContent = `${len} / 5000 characters`;
  counter.classList.toggle("warn", len >= 4500);
}

// ── Save / update profile to server ──────────────────────────────────────
async function cpSaveProfile() {

  const data = cpCollectData();
  if (!data.name) { await showAlert("Profile Name is required."); return; }
  if (!data.profile_text) { await showAlert("AI Context is required."); return; }

  const isDefaultChecked = document.getElementById("cpIsDefault") ? document.getElementById("cpIsDefault").checked : false;
  const wasDefaultId = String(state.defaultProfileId || ""); // saving the company that already was the default changes nothing (R3.8)

  try {
    const body = {
      id: cpState.editId ? parseInt(cpState.editId) : null,
      name: data.name,
      profile_text: data.profile_text,
      meta_json: data.meta_json,
      is_default: isDefaultChecked,
    };
    const res = await fetch("/api/company-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    if (!res.ok) {
      throw new Error(result.error || "Save failed");
    }
    if (result.ok && result.id) {
      cpState.editId = result.id;
      try { window.TFKeyPeople && window.TFKeyPeople.load(result.id); loadBrandKitFields(); } catch (e) { /* optional */ }
    }
    cpState.dirty = false;
    await loadCompanyProfiles();
    
    // Auto-select the saved profile in the fit bar dropdown and highlight it
    if (result.ok && result.id) {
      // Only a company becoming the default (or the first one) is switched to: saving the default again while working as
      // another company used to switch the whole app back to the default (client feedback R3.8)
      if ((result.is_default && String(result.id) !== wasDefaultId) || !state.activeProfileId) {
        state.defaultProfileId = String(result.id);
        state.activeProfileId = String(result.id);
        lsSet(LS_PROFILE, String(result.id));
        state.historyCompanyFilter = data.name;
        if (typeof populateHistoryCompanyFilter === "function") populateHistoryCompanyFilter();
        const docsFilter = $("userDocsCompanyFilter");
        if (docsFilter) {
          docsFilter.value = String(result.id);
          if (typeof filterAndRenderUserDocuments === "function") filterAndRenderUserDocuments();
        }
        if (typeof populateFitProfileSelect === "function") populateFitProfileSelect();
        if (typeof populateCompanyProfileDropdown === "function") populateCompanyProfileDropdown();
        if (typeof abPopulateProfileFilterSelect === "function") abPopulateProfileFilterSelect();
        if (typeof abPopulateProfileSelect === "function") abPopulateProfileSelect(String(result.id));
        // Only a profile that is becoming the default is selected for the user. This call used to run after
        // EVERY save, so editing any profile quietly made it the account default (Round 27: "Civenta
        // (Default)" kept coming back).
        autoSelectFitProfile(result.id);
      }
    }
    cpShowToast(isDefaultChecked ? "Profile saved and set as default — applied everywhere" : "Profile saved — ready to use in bids", "success");
    cpShowListView();  // return to list view so user can see the saved profile
  } catch (err) {
    await showAlert("Error saving profile: " + err.message);
  }
}

// ── Toast ─────────────────────────────────────────────────────────────────
function cpShowToast(msg, type) {
  const toast = $("cpToast");
  const msgEl = $("cpToastMsg");
  if (!toast) {
    window.showAlert(msg);
    return;
  }
  toast.className = "cp-toast" + (type === "success" ? " cp-toast--success" : type === "error" ? " cp-toast--error" : "");
  const icon = toast.querySelector(".cp-toast__icon");
  if (icon) icon.textContent = type === "success" ? "✅" : type === "error" ? "❌" : "ℹ️";
  if (msgEl) msgEl.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 4500);
}

function showToastError(msg) {
  cpShowToast(msg, "error");
}

// ── Render saved profiles in step 4 ──────────────────────────────────────
const _CP_AVATAR_GRADIENTS = [
  "linear-gradient(135deg,#534AB7 0%,#7c72d8 100%)",
  "linear-gradient(135deg,#0ea5e9 0%,#38bdf8 100%)",
  "linear-gradient(135deg,#16a34a 0%,#4ade80 100%)",
  "linear-gradient(135deg,#d97706 0%,#fbbf24 100%)",
  "linear-gradient(135deg,#dc2626 0%,#f87171 100%)",
  "linear-gradient(135deg,#7c3aed 0%,#a78bfa 100%)",
  "linear-gradient(135deg,#0891b2 0%,#22d3ee 100%)",
];

function _cpInitials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function _cpAvatarGradient(name) {
  if (!name) return _CP_AVATAR_GRADIENTS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return _CP_AVATAR_GRADIENTS[Math.abs(hash) % _CP_AVATAR_GRADIENTS.length];
}

// Pure view of the saved profiles (frontend/src/screens/CompanyProfiles.tsx draws the same markup)
function cpProfilesListHtml(v) {
  const profiles = v.profiles;
  if (profiles.length === 0) return `
      <div class="cp-empty-state">
        <div class="cp-empty-state__icon">🏢</div>
        <div class="cp-empty-state__title">No company profiles yet</div>
        <div class="cp-empty-state__sub">Create your first profile so the AI can tailor summaries, analysis, and bid responses to your business.</div>
        <button type="button" class="cp-btn cp-btn--primary" id="cpEmptyNewBtn">＋ Create your first profile</button>
      </div>`;
  return `<div class="cp-saved-label"><span>${profiles.length} saved profile${profiles.length !== 1 ? "s" : ""}</span></div>` + profiles.map(p => {
    const initials = _cpInitials(p.name);
    const orgName = p.org_name || p.organization_name || "";
    const bizType = p.business_type || p.company_type || "";
    const metaTags = [orgName, bizType].filter(Boolean).map(t =>
      `<span class="cp-profile-card__tag">${esc(t)}</span>`).join("");

    const avatarGrad = _cpAvatarGradient(p.name);
    const isDefault = Boolean(p.is_default);

    const defaultBadge = isDefault
      ? `<span class="cp-default-badge" title="This is your default company profile"><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> Default</span>`
      : "";

    const defaultAction = isDefault
      ? `<span class="cp-default-active-pill" title="Default company profile (auto-applied everywhere)">
           <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
           Default
         </span>`
      : `<button type="button" class="cp-profile-card__btn cp-profile-card__btn--set-default" title="Set ${esc(p.name)} as default profile" data-id="${p.id}">
           <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
           <span>Set as default</span>
         </button>`;

    return `<div class="cp-profile-card${isDefault ? " cp-profile-card--default" : ""}">
      <div class="cp-profile-card__avatar" style="background:${avatarGrad}">${esc(initials)}</div>
      <div class="cp-profile-card__info">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 3px;">
          <span class="cp-profile-card__name" style="margin: 0;">${esc(p.name)}</span>
          ${defaultBadge}
        </div>
        <div class="cp-profile-card__meta">
          ${metaTags || `<span class="cp-profile-card__preview">${esc((p.profile_text || "").slice(0, 80))}</span>`}
        </div>
      </div>
      ${Number.isFinite(p.document_count) ? `<div class="cp-profile-card__stats"><button type="button" data-cp-docs="${p.id}" title="Open the documents of ${esc(p.name)}"><b>${p.document_count}</b><span>Documents ›</span></button><button type="button" data-cp-answers="${p.id}" title="Open the Answer Bank of ${esc(p.name)}"><b>${p.answer_count || 0}</b><span>Answers ›</span></button></div>
      ${p.document_count === 0 ? `<div class="cp-profile-card__warn">No documents yet. Bids will lack certificates.</div>` : ""}` : ""}
      ${profiles.some((o) => o !== p && companyNameKey(o.name) && companyNameKey(o.name) === companyNameKey(p.name)) ? `<div class="cp-profile-card__warn">Another profile has the same name. Rename or delete one: the company lists show it once.</div>` : ""}
      <div class="cp-profile-card__actions">
        ${defaultAction}
        <button class="cp-profile-card__btn cp-profile-card__btn--edit" title="Edit profile" data-id="${p.id}">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.333 2a1.886 1.886 0 0 1 2.667 2.667L4.833 13.833 1 15l1.167-3.833z"/></svg>
        </button>
        <button class="cp-profile-card__btn cp-profile-card__btn--delete" title="Delete profile" data-id="${p.id}">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="2 4 14 4"/><path d="M12 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4"/><path d="M6 4V2h4v2"/></svg>
        </button>
      </div>
    </div>`;
  }).join("") + `<button type="button" class="cp-newtile"><i>+</i><span>New profile</span></button>`;

}

function renderCpProfilesList() {
  const container = $("cpProfilesList");
  if (!container) return;

  const countEl = $("cpProfileCount");
  const profiles = state.companyProfiles || [];

  if (countEl) {
    countEl.textContent = profiles.length
      ? `${profiles.length} profile${profiles.length !== 1 ? "s" : ""}`
      : "";
  }

  const v = { profiles };
  if (!window.TFDraw || !window.TFDraw("cpProfiles", container, v)) container.innerHTML = cpProfilesListHtml(v);
  if (profiles.length === 0) {
    $("cpEmptyNewBtn")?.addEventListener("click", () => {
      cpState.editId = null; cpState.dirty = false;
      cpResetForm();
      cpShowFormView(false);
    });
    return;
  }
  container.querySelector(".cp-newtile")?.addEventListener("click", () => $("cpNewProfileBtn")?.click());

  container.querySelectorAll("[data-cp-answers]").forEach(btn => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openAnswerBank(btn.dataset.cpAnswers);
  }));
  container.querySelectorAll("[data-cp-docs]").forEach(btn => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openUserDocuments(btn.dataset.cpDocs);
  }));

  container.querySelectorAll(".cp-profile-card__btn--set-default").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      await setDefaultCompanyProfile(id);
    });
  });

  container.querySelectorAll(".cp-profile-card__btn--edit").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const profile = state.companyProfiles.find(p => String(p.id) === String(id));
      if (!profile) return;
      cpState.editId = id;
      cpState.dirty = false;
      cpResetForm();
      cpPopulateForm(profile);
      cpState.maxStepReached = 5; // Allow editing documents directly
      const valBanner = $("cpValBanner");
      if (valBanner) valBanner.classList.remove("visible");
      cpShowFormView(true);
    });
  });

  container.querySelectorAll(".cp-profile-card__btn--delete").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!await showConfirm("Delete this profile?")) return;
      try {
        const res = await fetch(`/api/company-profiles/${btn.dataset.id}`, { method: "DELETE" });
        if (!res.ok) throw new Error("Delete failed");
        await loadCompanyProfiles();
        renderCpProfilesList();
        cpShowToast("Profile deleted", "info");
      } catch (err) { await showAlert("Error: " + err.message); }
    });
  });
}

// ── Set default company profile (applies everywhere) ──────────────────────
async function setDefaultCompanyProfile(id) {
  if (!id) return;
  try {
    const res = await fetch(`/api/company-profiles/${id}/set-default`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Failed to set default profile");
    }

    // 1. Update state.companyProfiles
    (state.companyProfiles || []).forEach(p => {
      p.is_default = (String(p.id) === String(id));
    });

    // Re-sort: default profile first, then alphabetical
    state.companyProfiles.sort((a, b) => {
      if (a.is_default && !b.is_default) return -1;
      if (!a.is_default && b.is_default) return 1;
      return (a.name || "").localeCompare(b.name || "");
    });

    state.defaultProfileId = String(id);
    // 10 Dec live: "Set as default" changed some pickers only, overwrote the company of a tender on screen, and did not
    // save the company in use to the account (after the next sign-in "Searching as" showed the old company). It now
    // goes through the same path as the search bar: search, scores, filters and saved preference follow; an open
    // tender keeps its own company.
    handleCompanyProfileSelectionChange(String(id), { makeDefault: true, setAccountDefault: true, serverDone: true, quiet: true });
    if (typeof populateCompanyProfileDropdown === "function") populateCompanyProfileDropdown();
    if (typeof updateCompanyPill === "function") updateCompanyPill();
    renderCpProfilesList();
    const compName = companyNameById(id) || data.name || "Company";
    cpShowToast(`"${compName}" is now the default: search, Documents, Answer Bank and new tenders use it. A tender already worked on as another company keeps that company.`, "success");
  } catch (err) {
    showToastError(err.message || "Failed to set default profile");
  }
}

// ── Wire up all event listeners ───────────────────────────────────────────
(function initCpModal() {
  // Open via "Manage Profiles" / "Add Profile" button in bid modal
  $("btnManageProfiles")?.addEventListener("click", openCpModalFromBid);

  // Open via "Profile" button next to Match-to-profile dropdown
  $("btnFitBarProfile")?.addEventListener("click", openCpModal);

  // Close button
  $("cpClose")?.addEventListener("click", () => closeCpModal());

  // Backdrop click
  $("cpModal")?.addEventListener("click", (e) => {
    if (e.target === $("cpModal")) closeCpModal();
  });

  // Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("cpModal")?.classList.contains("hidden")) {
      closeCpModal();
    }
  });

  // Tab listeners
  $("cpTabAi")?.addEventListener("click", () => cpSwitchTab("ai"));
  $("cpTabManual")?.addEventListener("click", () => cpSwitchTab("manual"));
  $("cpEnterDetailsBtn")?.addEventListener("click", () => cpSwitchTab("manual"));
  $("cpBackToAiBtn")?.addEventListener("click", () => cpSwitchTab("ai"));

  // 🏛️ Companies House / CRO Autocomplete Dropdown Search & Lookup
  let _lookupDebounceTimer = null;
  let _cpActiveRegistry = "GB";
  const chResultsBox = $("cpChSearchResults");
  const inputEl = $("cpGenCompanyName");

  const esc = s => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const hideChDropdown = () => {
    if (chResultsBox) chResultsBox.classList.add("hidden");
  };

  const setCpRegistry = (registry) => {
    _cpActiveRegistry = registry;
    $("cpRegistryGb")?.classList.toggle("is-active", registry === "GB");
    $("cpRegistryIe")?.classList.toggle("is-active", registry === "IE");
    const title = $("cpRegistryLookupTitle");
    const desc = $("cpRegistryLookupDesc");
    if (registry === "IE") {
      if (title) title.textContent = "CRO (IRELAND) LOOKUP";
      if (desc) desc.textContent = "Search the Companies Registration Office (CRO) by company name to auto-fill name, address, and company details.";
      if (inputEl) inputEl.placeholder = "Company name e.g. Ryanair DAC";
    } else {
      if (title) title.textContent = "COMPANIES HOUSE LOOKUP";
      if (desc) desc.textContent = "Search by company name or number to auto-fill name, address, and company details. Results load a few seconds after you stop typing.";
      if (inputEl) inputEl.placeholder = "Name or number e.g. Acme Ltd / SC834710";
    }
    hideChDropdown();
  };
  $("cpRegistryGb")?.addEventListener("click", () => setCpRegistry("GB"));
  $("cpRegistryIe")?.addEventListener("click", () => setCpRegistry("IE"));

  const selectChCompany = async (comp) => {
    hideChDropdown();
    if (inputEl) inputEl.value = comp.title;

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined && val !== null && val !== "") el.value = val;
    };

    setVal("cpProfileName", comp.title);
    setVal("cpOrgName", comp.title);
    setVal("cpRegNumber", comp.company_number || "");
    setVal("cpCountry", _cpActiveRegistry);

    // The address/website fetch below can take a couple of seconds, and without any
    // feedback here the UI looks frozen between picking a company and the "Generate with
    // AI" button's own spinner appearing (that spinner only starts once this function
    // calls genBtn.click() at the end) — so show a standby message for this gap too.
    const statusEl = $("cpGenCompanyNameErr");
    const showStatus = (text) => {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.style.color = "var(--muted, #64748b)";
      statusEl.classList.add("visible");
    };
    const clearStatus = () => {
      if (!statusEl) return;
      statusEl.textContent = "";
      statusEl.classList.remove("visible");
      statusEl.style.color = "";
    };

    if (_cpActiveRegistry === "IE") {
      // CRO's search response already carries the full registered address (see
      // api_search_cro in profiles_bp.py) -- unlike Companies House, no second per-company
      // request is needed before filling the form.
      setVal("cpAddr1", comp.address_line1);
      setVal("cpCity", comp.city);
      setVal("cpPostcode", comp.postcode);
    } else {
      showStatus("🔎 Finding your company info...");
      // The Companies House search listing never includes the registered address
      // (only registration status) — fetch the real one from the company's own page,
      // plus a best-effort official website, before generating, so neither is left
      // entirely to the (slower, less reliable) AI web search to find/guess.
      if (comp.company_number) {
        try {
          const res = await fetch(`/api/company-profiles/ch-address?company_number=${encodeURIComponent(comp.company_number)}&company_name=${encodeURIComponent(comp.title || "")}`);
          const addr = await res.json();
          if (addr.ok) {
            setVal("cpAddr1", addr.address_line1);
            setVal("cpCity", addr.city);
            setVal("cpPostcode", addr.postcode);
            setVal("cpWebsite", addr.website);
          }
        } catch (e) {
          console.warn("CH address/website fetch error:", e);
        }
      }
      clearStatus();
    }

    const genBtn = $("cpGenBtn");
    if (genBtn) genBtn.click();
  };

  const chSpinner = $("cpChSearchSpinner");

  const fetchChSearch = async (query) => {
    if (!query || query.length < 2) {
      hideChDropdown();
      return;
    }
    // Typing alone already kicks off this search in the background (after the debounce
    // below) — without this, the box just sits there for the fetch's duration looking
    // like nothing is happening yet.
    if (chSpinner) chSpinner.classList.remove("hidden");
    try {
      const endpoint = _cpActiveRegistry === "IE" ? "cro-search" : "ch-search";
      const res = await fetch(`/api/company-profiles/${endpoint}?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data.ok && data.companies && data.companies.length > 0) {
        if (chResultsBox) {
          chResultsBox.innerHTML = data.companies.map(c => `
            <div class="ch-search-item" data-comp='${esc(JSON.stringify(c))}'>
              <div class="ch-item-header">
                <span class="ch-item-title">🏢 ${esc(c.title)}</span>
                <span class="ch-item-badge">#${esc(c.company_number)}</span>
              </div>
              ${c.status_text ? `<div class="ch-item-address">${esc(c.status_text)}</div>` : ""}
            </div>
          `).join("");

          chResultsBox.classList.remove("hidden");

          chResultsBox.querySelectorAll(".ch-search-item").forEach(item => {
            item.addEventListener("click", () => {
              try {
                const compData = JSON.parse(item.getAttribute("data-comp"));
                selectChCompany(compData);
              } catch (err) {
                console.error("Error parsing comp data:", err);
              }
            });
          });
        }
      } else {
        hideChDropdown();
      }
    } catch (e) {
      console.warn("CH search error:", e);
      hideChDropdown();
    } finally {
      if (chSpinner) chSpinner.classList.add("hidden");
    }
  };

  const triggerLookup = async () => {
    const compName = inputEl?.value.trim() || "";
    if (!compName) return;
    const lookupBtn = $("cpLookupBtn");
    if (lookupBtn) {
      lookupBtn.disabled = true;
      lookupBtn.textContent = "⏳ Looking up...";
    }
    try {
      await fetchChSearch(compName);
      const genBtn = $("cpGenBtn");
      if (genBtn) await genBtn.click();
    } finally {
      if (lookupBtn) {
        lookupBtn.disabled = false;
        lookupBtn.textContent = "Lookup";
      }
    }
  };

  $("cpLookupBtn")?.addEventListener("click", triggerLookup);

  inputEl?.addEventListener("input", (e) => {
    if (_lookupDebounceTimer) clearTimeout(_lookupDebounceTimer);
    const val = e.target.value.trim();
    if (val.length >= 2) {
      _lookupDebounceTimer = setTimeout(() => {
        fetchChSearch(val);
      }, 350);
    } else {
      hideChDropdown();
    }
  });

  inputEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (_lookupDebounceTimer) clearTimeout(_lookupDebounceTimer);
      triggerLookup();
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest("#cpGenCompanyName") && !e.target.closest("#cpChSearchResults")) {
      hideChDropdown();
    }
  });

  // Input changes set dirty and counter
  $("cpAiContext")?.addEventListener("input", cpUpdateCharCounter);
  document.querySelectorAll("#cpGeneratedReview input, #cpGeneratedReview select, #cpGeneratedReview textarea").forEach(el => {
    el.addEventListener("input", () => {
      cpState.dirty = true;
    });
  });

  // "New Profile" button in list view
  $("cpNewProfileBtn")?.addEventListener("click", () => {
    cpState.editId = null;
    cpState.dirty = false;
    cpResetForm();
    cpShowFormView(false);
  });

  // Cancel button — go back to list instead of closing
  $("cpCancelBtn")?.addEventListener("click", async () => {
    if (cpState.dirty) {
      if (!await showConfirm("Discard unsaved changes?")) return;
    }
    cpState.dirty = false;
    cpShowListView();
  });

  // Back button
  $("cpBackBtn")?.addEventListener("click", () => {
    if (cpState.step > 1) cpGoToStep(cpState.step - 1);
  });

  // Save & Finish button click handler
  $("cpNextBtn")?.addEventListener("click", async () => {
    const reviewPanel = $("cpGeneratedReview");
    if (reviewPanel && reviewPanel.classList.contains("hidden")) {
      await showAlert("Please generate details using AI first, or switch to the 'Enter Company Details' tab.");
      return;
    }

    // Kept in sync with CP_REQUIRED (the manual-entry tab's required fields) —
    // Website isn't required there, so it shouldn't block Save here either. AI web
    // search can't always find a company's site, and that alone shouldn't force
    // manual re-entry of an otherwise-complete, AI-generated profile.
    const reqFields = [
      ["cpProfileName", "Profile Name"],
      ["cpOrgName", "Organisation Name"],
      ["cpCompanyType", "Company Type"],
      ["cpEnterpriseType", "Enterprise Type"],
      ["cpBusinessType", "Type of Business"],
      ["cpAddr1", "Address line 1"],
      ["cpPostcode", "Postal / Eircode"],
      ["cpCity", "City"],
      ["cpCountry", "Country"],
      ["cpAiContext", "AI Context"]
    ];

    // Clear previous errors
    reqFields.forEach(([id]) => {
      $(id)?.classList.remove("cp-error");
    });

    let ok = true;
    let firstMissingEl = null;
    let missingName = "";
    for (const [id, name] of reqFields) {
      const el = $(id);
      if (el) {
        if (!el.value.trim()) {
          el.classList.add("cp-error");
          if (!firstMissingEl) {
            firstMissingEl = el;
            missingName = name;
          }
          ok = false;
        }
      }
    }

    if (!ok) {
      if (firstMissingEl) {
        firstMissingEl.focus();
        firstMissingEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToastError(`Please fill in required field: ${missingName}`);
      return;
    }

    const nextBtn = $("cpNextBtn");
    const btnText = nextBtn?.querySelector(".cp-btn-text");
    const btnSpinner = nextBtn?.querySelector(".cp-btn-spinner");

    if (nextBtn) nextBtn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (btnSpinner) btnSpinner.classList.remove("hidden");

    try {
      await cpSaveProfile();
    } catch (err) {
      await showAlert("Error saving profile: " + err.message);
    } finally {
      if (nextBtn) nextBtn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (btnSpinner) btnSpinner.classList.add("hidden");
    }
  });

  // ✨ AI Profile Generator Click Handler with running timer
  $("cpGenBtn")?.addEventListener("click", async () => {
    const compNameInput = $("cpGenCompanyName");
    const compName = compNameInput?.value.trim() || "";
    const linkedin = $("cpGenLinkedin")?.value.trim() || "";
    const websiteInput = $("cpGenWebsite");
    const website = websiteInput?.value.trim() || "";

    // Clear previous errors
    const errEl = $("cpGenCompanyNameErr");
    if (compNameInput) compNameInput.classList.remove("cp-error");
    if (errEl) { errEl.textContent = ""; errEl.classList.remove("visible"); }

    const webErrEl = $("cpGenWebsiteErr");
    if (websiteInput) websiteInput.classList.remove("cp-error");
    if (webErrEl) { webErrEl.textContent = ""; webErrEl.classList.remove("visible"); }

    let hasError = false;
    if (!compName) {
      if (compNameInput) compNameInput.classList.add("cp-error");
      if (errEl) {
        errEl.textContent = "Company Name / Search Keyword is required";
        errEl.classList.add("visible");
      }
      hasError = true;
    }
    if (hasError) return;

    const genBtn = $("cpGenBtn");
    const btnText = genBtn?.querySelector(".cp-gen-btn-text");
    const btnSpinner = genBtn?.querySelector(".cp-gen-btn-spinner");
    const btnSpinnerText = genBtn?.querySelector(".cp-gen-btn-spinner-text");

    // Start timer and loading state
    if (genBtn) genBtn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (btnSpinner) btnSpinner.classList.remove("hidden");

    let elapsed = 0;
    if (btnSpinnerText) btnSpinnerText.textContent = `Generating... (${elapsed}s)`;
    const timerId = setInterval(() => {
      elapsed++;
      if (btnSpinnerText) btnSpinnerText.textContent = `Generating... (${elapsed}s)`;
    }, 1000);

    try {
      // Send whatever's already in the form (e.g. address/reg number just picked from a
      // Companies House result) as existing_data, so the AI fills gaps instead of
      // researching from a blank slate and potentially overwriting known-good facts.
      const currentData = cpCollectData();
      const res = await fetch("/api/company-profiles/generate-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: compName,
          linkedin_url: linkedin,
          website_url: website,
          existing_data: currentData
        })
      });

      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.error || "Generation failed");
      }

      const d = resData.data || {};

      // Auto-fill UI inputs — only overwrite a field when the AI actually found
      // something for it, so a blank/failed lookup never erases existing data
      // (e.g. the address you just picked from a Companies House search result).
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el && val !== undefined && val !== null && val !== "") el.value = val;
      };

      setVal("cpProfileName", d.org_name || compName);
      setVal("cpOrgName", d.org_name || compName);
      if (d.company_type) setVal("cpCompanyType", d.company_type);
      else if (!$("cpCompanyType")?.value) setVal("cpCompanyType", "private");
      if (d.enterprise_type) setVal("cpEnterpriseType", d.enterprise_type);
      else if (!$("cpEnterpriseType")?.value) setVal("cpEnterpriseType", "micro");
      if (d.business_type) setVal("cpBusinessType", d.business_type);
      else if (!$("cpBusinessType")?.value) setVal("cpBusinessType", "J");
      setVal("cpTurnover", cleanTurnoverValue(d.turnover));
      setVal("cpWebsite", d.website || website);
      setVal("cpAddr1", d.addr1);
      setVal("cpCity", d.city);
      if (d.country) setVal("cpCountry", d.country);
      else if (!$("cpCountry")?.value) setVal("cpCountry", "GB");
      setVal("cpPostcode", d.postcode);
      setVal("cpCounty", d.county);
      setVal("cpAiContext", d.profile_text);
      if (d.cov_country) setVal("cpCovCountry", d.cov_country);
      else if (!$("cpCovCountry")?.value) setVal("cpCovCountry", "GB");
      setVal("cpCovRegion", d.cov_region);
      setVal("cpCovCity", d.cov_city);
      setVal("cpRegNumber", d.reg_number);
      setVal("cpVatNumber", d.vat_number);
      setVal("cpDunsNumber", d.duns_number);
      setVal("cpContactName", d.contact_name);
      setVal("cpEmail", d.email);
      setVal("cpPhone", d.phone);
      setVal("cpFax", d.fax);
      setVal("cpContactName2", d.contact_name_2);
      setVal("cpEmail2", d.email_2);
      setVal("cpPhone2", d.phone_2);
      setVal("cpNuts", d.nuts);

      // Trigger character counter
      cpUpdateCharCounter();
      cpState.dirty = true;

      // Show review panel
      $("cpGeneratedReview")?.classList.remove("hidden");

      cpShowToast("Company details generated! Review and Save & Finish.", "success");

    } catch (err) {
      await showAlert("Error generating company profile: " + err.message);
    } finally {
      // Clear timer & reset loading state
      clearInterval(timerId);
      if (genBtn) genBtn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (btnSpinner) btnSpinner.classList.add("hidden");
    }
  });

  // 🪄 AI Profile Enricher Click Handler with running timer
  $("cpEnrichBtn")?.addEventListener("click", async () => {
    let compName = $("cpGenCompanyName")?.value.trim() || $("cpOrgName")?.value.trim() || "";
    let linkedin = $("cpGenLinkedin")?.value.trim() || "";
    let website = $("cpGenWebsite")?.value.trim() || "";

    if (!compName) {
      await showAlert("Please enter a Company Name or ensure Organisation Name is filled to enrich.");
      return;
    }

    const enrichBtn = $("cpEnrichBtn");
    const btnText = enrichBtn?.querySelector(".cp-enrich-btn-text");
    const btnSpinner = enrichBtn?.querySelector(".cp-enrich-btn-spinner");
    const btnSpinnerText = enrichBtn?.querySelector(".cp-enrich-btn-spinner-text");

    // Start timer and loading state
    if (enrichBtn) enrichBtn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (btnSpinner) btnSpinner.classList.remove("hidden");

    let elapsed = 0;
    if (btnSpinnerText) btnSpinnerText.textContent = `Enriching... (${elapsed}s)`;
    const timerId = setInterval(() => {
      elapsed++;
      if (btnSpinnerText) btnSpinnerText.textContent = `Enriching... (${elapsed}s)`;
    }, 1000);

    try {
      const currentData = cpCollectData();
      const res = await fetch("/api/company-profiles/generate-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: compName,
          linkedin_url: linkedin,
          website_url: website,
          existing_data: currentData
        })
      });

      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.error || "Enrichment failed");
      }

      const d = resData.data || {};

      // Auto-fill/update form fields
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el && val !== undefined && val !== null) el.value = val;
      };

      if (d.org_name) setVal("cpProfileName", d.org_name);
      if (d.org_name) setVal("cpOrgName", d.org_name);
      if (d.company_type) setVal("cpCompanyType", d.company_type);
      if (d.enterprise_type) setVal("cpEnterpriseType", d.enterprise_type);
      if (d.business_type) setVal("cpBusinessType", d.business_type);
      if (d.turnover) setVal("cpTurnover", d.turnover);
      if (d.website) setVal("cpWebsite", d.website);
      if (d.addr1) setVal("cpAddr1", d.addr1);
      if (d.city) setVal("cpCity", d.city);
      if (d.country) setVal("cpCountry", d.country);
      if (d.postcode) setVal("cpPostcode", d.postcode);
      if (d.county) setVal("cpCounty", d.county);
      if (d.profile_text) setVal("cpAiContext", d.profile_text);
      if (d.cov_country) setVal("cpCovCountry", d.cov_country);
      if (d.cov_region) setVal("cpCovRegion", d.cov_region);
      if (d.cov_city) setVal("cpCovCity", d.cov_city);
      if (d.reg_number) setVal("cpRegNumber", d.reg_number);
      if (d.vat_number) setVal("cpVatNumber", d.vat_number);
      if (d.duns_number) setVal("cpDunsNumber", d.duns_number);
      if (d.contact_name) setVal("cpContactName", d.contact_name);
      if (d.email) setVal("cpEmail", d.email);
      if (d.phone) setVal("cpPhone", d.phone);
      if (d.fax) setVal("cpFax", d.fax);
      if (d.contact_name_2) setVal("cpContactName2", d.contact_name_2);
      if (d.email_2) setVal("cpEmail2", d.email_2);
      if (d.phone_2) setVal("cpPhone2", d.phone_2);
      if (d.nuts) setVal("cpNuts", d.nuts);

      // Trigger character counter
      cpUpdateCharCounter();
      cpState.dirty = true;

      // Show review panel and switch back to manual tab to inspect
      $("cpGeneratedReview")?.classList.remove("hidden");
      cpSwitchTab("manual");

      cpShowToast("Company details enriched successfully! Review in manual entry form.", "success");

    } catch (err) {
      await showAlert("Error enriching company profile: " + err.message);
    } finally {
      // Clear timer & reset loading state
      clearInterval(timerId);
      if (enrichBtn) enrichBtn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (btnSpinner) btnSpinner.classList.add("hidden");
    }
  });

  // ── Contact Details Enricher ──────────────────────────────────────────────
  $("cpEnrichContactsBtn")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const compName = $("cpOrgName")?.value.trim() || $("cpGenCompanyName")?.value.trim() || "";
    const website = $("cpWebsite")?.value.trim() || $("cpGenWebsite")?.value.trim() || "";

    if (!compName) {
      cpShowToast("Please enter a Company Name first to enrich contacts.", "error");
      return;
    }

    const btn = $("cpEnrichContactsBtn");
    const btnText = btn?.querySelector(".btn-text");
    const spinner = btn?.querySelector(".btn-spinner");

    if (btn) btn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (spinner) spinner.classList.remove("hidden");

    const regNumber = $("cpRegNumber")?.value.trim() || "";

    try {
      const res = await fetch("/api/company-profiles/enrich-contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: compName,
          website_url: website,
          reg_number: regNumber
        })
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Enrichment failed");

      const d = resData.data || {};

      if (d.contact_name) $("cpContactName").value = d.contact_name;
      if (d.email) $("cpEmail").value = d.email;
      if (d.phone) $("cpPhone").value = d.phone;
      if (d.fax) $("cpFax").value = d.fax;

      if (d.contact_name_2) $("cpContactName2").value = d.contact_name_2;
      if (d.email_2) $("cpEmail2").value = d.email_2;
      if (d.phone_2) $("cpPhone2").value = d.phone_2;

      cpState.dirty = true;
      cpShowToast("Contact details enriched successfully!", "success");
    } catch (err) {
      cpShowToast("Error enriching contacts: " + err.message, "error");
    } finally {
      if (btn) btn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (spinner) spinner.classList.add("hidden");
    }
  });

  // ── DUNS Number Enricher ──────────────────────────────────────────────────
  $("cpEnrichDunsBtn")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const compName = $("cpOrgName")?.value.trim() || $("cpGenCompanyName")?.value.trim() || "";
    const website = $("cpWebsite")?.value.trim() || $("cpGenWebsite")?.value.trim() || "";

    if (!compName) {
      cpShowToast("Please enter a Company Name first to enrich DUNS number.", "error");
      return;
    }

    const btn = $("cpEnrichDunsBtn");
    const btnText = btn?.querySelector(".btn-text");
    const spinner = btn?.querySelector(".btn-spinner");

    if (btn) btn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (spinner) spinner.classList.remove("hidden");

    try {
      const res = await fetch("/api/company-profiles/enrich-duns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: compName,
          website_url: website
        })
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Enrichment failed");

      const duns = resData.data?.duns_number;
      if (duns) {
        const input = $("cpDunsNumber");
        if (input) {
          input.value = duns;
          cpState.dirty = true;
        }
        cpShowToast(`DUNS number found & filled: ${duns}`, "success");
      } else {
        cpShowToast("DUNS number not found for this company.", "info");
      }
    } catch (err) {
      cpShowToast("Error enriching DUNS: " + err.message, "error");
    } finally {
      if (btn) btn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (spinner) spinner.classList.add("hidden");
    }
  });

  // ── Company Details & Experience Enricher ──────────────────────────────────
  $("cpEnrichAiContextBtn")?.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const compName = $("cpOrgName")?.value.trim() || $("cpGenCompanyName")?.value.trim() || "";
    const website = $("cpWebsite")?.value.trim() || $("cpGenWebsite")?.value.trim() || "";
    const existingText = $("cpAiContext")?.value.trim() || "";

    if (!compName) {
      cpShowToast("Please enter a Company Name first to enrich experience.", "error");
      return;
    }
    const instructions = "";

    const btn = $("cpEnrichAiContextBtn");
    const btnText = btn?.querySelector(".btn-text");
    const spinner = btn?.querySelector(".btn-spinner");

    if (btn) btn.disabled = true;
    if (btnText) btnText.classList.add("hidden");
    if (spinner) spinner.classList.remove("hidden");

    try {
      const res = await fetch("/api/company-profiles/enrich-experience", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: compName,
          website_url: website,
          existing_profile_text: existingText,
          instructions: instructions
        })
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "Enrichment failed");

      const enrichedText = resData.data?.profile_text;
      if (enrichedText) {
        const textarea = $("cpAiContext");
        if (textarea) {
          textarea.value = enrichedText;
          cpUpdateCharCounter();
          cpState.dirty = true;
        }
        cpShowToast("Company details & experience enriched successfully!", "success");
      } else {
        cpShowToast("Failed to enrich company details & experience.", "error");
      }
    } catch (err) {
      cpShowToast("Error enriching experience: " + err.message, "error");
    } finally {
      if (btn) btn.disabled = false;
      if (btnText) btnText.classList.remove("hidden");
      if (spinner) spinner.classList.add("hidden");
    }
  });

  // File upload drag & drop events setup
  const zone = $("cpUploadZone");
  if (zone) {
    ["dragenter", "dragover"].forEach(eventName => {
      zone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add("cp-upload-zone--active");
      }, false);
    });

    ["dragleave", "drop"].forEach(eventName => {
      zone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.remove("cp-upload-zone--active");
      }, false);
    });

    zone.addEventListener("drop", (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files && files[0]) {
        uploadProfileDocument(files[0]);
      }
    }, false);
  }
  cpBindUploadTriggers();
})();

async function cpSaveProfileAndNext() {
  const missing = cpValidateAll();
  if (missing.length > 0) {
    const banner = $("cpValBanner");
    const bannerText = $("cpValBannerText");
    if (banner) banner.classList.add("visible");
    if (bannerText) bannerText.textContent = "Please fill in: " + missing.join(", ");
    return;
  }

  const data = cpCollectData();
  if (!data.name) { await showAlert("Profile Name is required."); return; }
  if (!data.profile_text) { await showAlert("AI Context is required."); return; }

  const isDefaultChecked = document.getElementById("cpIsDefault") ? document.getElementById("cpIsDefault").checked : false;
  const wasDefaultId = String(state.defaultProfileId || ""); // saving the company that already was the default changes nothing (R3.8)

  try {
    const body = {
      id: cpState.editId ? parseInt(cpState.editId) : null,
      name: data.name,
      profile_text: data.profile_text,
      meta_json: data.meta_json,
      is_default: isDefaultChecked,
    };
    const res = await fetch("/api/company-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    if (!res.ok) {
      throw new Error(result.error || "Save failed");
    }
    if (result.ok && result.id) {
      cpState.editId = result.id;
      try { window.TFKeyPeople && window.TFKeyPeople.load(result.id); loadBrandKitFields(); } catch (e) { /* optional */ }
    }
    cpState.dirty = false;
    await loadCompanyProfiles();
    // Auto-select the saved profile in the fit bar dropdown and highlight it
    if (result.ok && result.id) {
      // Only a company becoming the default (or the first one) is switched to: saving the default again while working as
      // another company used to switch the whole app back to the default (client feedback R3.8)
      if ((result.is_default && String(result.id) !== wasDefaultId) || !state.activeProfileId) {
        state.defaultProfileId = String(result.id);
        state.activeProfileId = String(result.id);
        lsSet(LS_PROFILE, String(result.id));
        state.historyCompanyFilter = data.name;
        if (typeof populateHistoryCompanyFilter === "function") populateHistoryCompanyFilter();
        const docsFilter = $("userDocsCompanyFilter");
        if (docsFilter) {
          docsFilter.value = String(result.id);
          if (typeof filterAndRenderUserDocuments === "function") filterAndRenderUserDocuments();
        }
        if (typeof populateFitProfileSelect === "function") populateFitProfileSelect();
        if (typeof populateCompanyProfileDropdown === "function") populateCompanyProfileDropdown();
        if (typeof abPopulateProfileFilterSelect === "function") abPopulateProfileFilterSelect();
        if (typeof abPopulateProfileSelect === "function") abPopulateProfileSelect(String(result.id));
        if (typeof swrClearPrefix === "function") {
          swrClearPrefix("buyer_feed");
          swrClearPrefix("buyer_radar");
        }
        if (typeof refreshBuyerIntelligenceView === "function") refreshBuyerIntelligenceView();
        if (typeof refreshSupplierIntelligenceView === "function") refreshSupplierIntelligenceView();
        autoSelectFitProfile(result.id); // only when it is becoming the default (see the other save handler)
      }
    }
    cpShowToast(isDefaultChecked ? "Profile saved and set as default — applied everywhere" : "Profile saved successfully", "success");

    // Return to list view
    cpShowListView();
  } catch (err) {
    await showAlert("Error saving profile: " + err.message);
  }
}

/* ── Document Issue & Expiry Date Helpers ── */
function formatDocDate(dStr) {
  if (!dStr) return "";
  try {
    const d = new Date(dStr + (dStr.includes("T") ? "" : "T00:00:00"));
    if (isNaN(d.getTime())) return dStr;
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return dStr;
  }
}


// React's file arrived while the profiles list was open: draw it again with React (it looks the same)
window.addEventListener("tf:react-screens", () => {
  if ($("cpModal") && !$("cpModal").classList.contains("hidden") && !$("cpListView")?.classList.contains("hidden")) renderCpProfilesList();
});
