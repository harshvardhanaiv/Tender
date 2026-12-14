// ── Fit Score controls (Phase 2) ──────────────────────────────────────────
function populateFitProfileSelect() {
  const sel = $("fitProfileSelect");
  const rmSel = $("rmCompanyProfileSelect");
  const selects = [sel, rmSel].filter(Boolean);
  if (selects.length === 0) return;
  const defaultProf = (state.companyProfiles || []).find(p => p.is_default) || (state.companyProfiles || [])[0];
  const defaultId = defaultProf ? String(defaultProf.id) : "";
  // The saved default decides what a visit starts with (the remembered "active" profile can be stale);
  // once the user picks a profile during the visit, that pick stands.
  // a shared link's company, when this account has it (re-test C3); then it is the pick of this visit
  const fromLink = state._linkCompany && (state.companyProfiles || []).some((p) => String(p.id) === String(state._linkCompany)) ? String(state._linkCompany) : "";
  if (fromLink) { state.profileChosenThisVisit = true; state.activeProfileId = fromLink; }
  if (state._linkCompany && (state.companyProfiles || []).length) state._linkCompany = null;
  const prev = (state.profileChosenThisVisit ? state.activeProfileId : "") || defaultId || state.activeProfileId || "";
  const hasProfiles = state.companyProfiles && state.companyProfiles.length > 0;
  selects.forEach(s => {
    s.innerHTML = hasProfiles
      ? '<option value="">Select Company Profile</option>'
      : '<option value="">None — select to score</option>';
    for (const p of uniqueCompanyProfiles(state.companyProfiles || [], [prev])) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.is_default ? `${p.name} (Default)` : p.name;
      s.appendChild(opt);
    }
    const addOpt = document.createElement("option");
    addOpt.value = "__add_new__";
    addOpt.textContent = "＋ Add new profile...";
    s.appendChild(addOpt);
  });

  if ((state.companyProfiles || []).some((p) => String(p.id) === String(prev))) {
    state.activeProfileId = String(prev);
    selects.forEach(s => s.value = String(prev));
  } else if (defaultId) {
    state.activeProfileId = defaultId;
    selects.forEach(s => s.value = defaultId);
  } else {
    // before the company list has arrived there is nothing to check the choice against: keep it (14 Dec, a reload lost
    // the company picked in this visit when the account loaded before the list)
    if (state.profilesLoaded) state.activeProfileId = "";
    selects.forEach(s => s.value = "");
  }
  updateFitControlsVisibility();
  updateProfileSelectHighlight();
}

// Auto-select a profile in fitProfileSelect and flash a highlight ring
function autoSelectFitProfile(profileId) {
  if (!profileId) return;
  const idStr = String(profileId);
  handleCompanyProfileSelectionChange(idStr, { setAccountDefault: true });
  const sel = $("fitProfileSelect");
  const rmSel = $("rmCompanyProfileSelect");
  [sel, rmSel].forEach(s => {
    if (!s) return;
    s.classList.remove("profile-select--highlight");
    void s.offsetWidth;
    s.classList.add("profile-select--highlight");
    setTimeout(() => s.classList.remove("profile-select--highlight"), 1500);
  });
}

function updateProfileSelectHighlight() {
  const sel = $("fitProfileSelect");
  const rmSel = $("rmCompanyProfileSelect");
  const hasProfiles = state.companyProfiles && state.companyProfiles.length > 0;
  const isSelected = Boolean(state.activeProfileId);
  [sel, rmSel].forEach(s => {
    if (!s) return;
    if (hasProfiles && !isSelected) {
      s.classList.add("profile-select--attention");
    } else {
      s.classList.remove("profile-select--attention");
    }
  });
}

function updateFitControlsVisibility() {
  const on = fitActive();
  const controls = $("fitControls");
  const hint = $("fitHint");
  if (controls) controls.classList.toggle("hidden", !on);
  if (hint) {
    if (!state.companyProfiles || state.companyProfiles.length === 0) {
      hint.innerHTML = `<span style="color: #ea580c; font-weight: 500;">⚠️ You haven't created a company profile yet. Select <strong>＋ Add new profile...</strong> in the dropdown above to get started!</span>`;
    } else {
      hint.textContent = on
        ? "Quick fit shown on each tender · open a tender for an AI deep score (★)."
        : "Pick a company profile to see how well each tender fits.";
    }
  }
}

// `makeDefault` (the default) saves the choice as the account's default company profile, remembered
// across sessions: that is what picking a company in the filter bar means. The pickers inside other
// screens (bids, analysis, history, documents, answer bank) are views onto one profile, not a request to
// change the account default, so they pass { makeDefault: false }: the choice then lasts for this page
// view only. They used to rewrite the default every time, which is how "Civenta (Default)" kept
// coming back after a session (Round 27).
function handleCompanyProfileSelectionChange(val, { makeDefault = true, setAccountDefault = false, serverDone = false, quiet = false } = {}) {
  if (val === "__add_new__") {
    const activeVal = state.activeProfileId || "";
    if ($("fitProfileSelect")) $("fitProfileSelect").value = activeVal;
    if ($("rmCompanyProfileSelect")) $("rmCompanyProfileSelect").value = activeVal;
    openCpModal();
    return;
  }
  const idStr = String(val || "");
  state.activeProfileId = idStr;
  state.profileChosenThisVisit = true; // from now on the page keeps this pick rather than the saved default
  // distances and the buyer feed follow the chosen profile's postcode and sector
  setTimeout(async () => {
    try {
      if (!state.distanceFromManual) {
        const meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null;
        const pc = String((meta && meta.postcode) || "").trim();
        const box = $("rmDistanceFrom");
        if (box) box.value = pc;
        state.distanceOrigin = null;
        if (state.distanceMiles > 0 && typeof applyDistanceControls === "function") {
          await applyDistanceControls();
        }
      }
      await seedOriginFromProfile();
      if ($("buyerIntelligenceModal") && !$("buyerIntelligenceModal").classList.contains("hidden")) refreshBuyerIntelligenceView();
    } catch (_) { /* the old place stays */ }
  }, 0);
  if (makeDefault) {
    lsSet(LS_PROFILE, idStr);
    visitCompanySet(idStr);
    // a company= left in the address by an opened link would win over this pick on the next reload
    try {
      const u = new URL(location.href);
      if (u.searchParams.has("company") && u.searchParams.get("company") !== idStr) {
        if (idStr) u.searchParams.set("company", idStr); else u.searchParams.delete("company");
        history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      }
    } catch (_) { /* no history */ }
    savePrefsToServer({ active_profile: idStr });
  }

  if (idStr && makeDefault) {
    // Pilot (13 Nov): picking a company in the search bar changes the profile tenders are scored against, and
    // is remembered as the profile in use. It no longer rewrites the account's default: "(Default)" moved to
    // whatever was picked and had to be switched back by hand. "Set as default" on the Company profiles page
    // (setDefaultCompanyProfile), or saving a profile as the default (setAccountDefault), changes the default.
    if (setAccountDefault) {
      state.defaultProfileId = idStr;
      (state.companyProfiles || []).forEach(p => {
        p.is_default = (String(p.id) === idStr);
      });
      if (!serverDone) try {
        fetch(`/api/company-profiles/${idStr}/set-default`, { method: "POST" })
          .catch(err => console.error("Error setting default profile:", err));
      } catch (e) {
        console.error(e);
      }
    }

    const prof = (state.companyProfiles || []).find(p => String(p.id) === idStr);
    const compName = (prof && prof.name) || "Company";

    // 3. Immediately update dropdown option labels and values across all selects synchronously
    // M4 (9 Dec): a tender that has its bidding company keeps it; the search bar's company only fills pickers of a
    // tender with no company yet.
    const tenderOwns = (sel) => (sel && sel.id === "bidCompanyProfileSelect" && _bidRow && rememberedBidProfile(rowKey(_bidRow)))
      || (sel && sel.id === "analyseCompanyProfileSelect" && _analyseRow && rememberedBidProfile(rowKey(_analyseRow)));
    const selects = [
      $("fitProfileSelect"),
      $("rmCompanyProfileSelect"),
      $("bidCompanyProfileSelect"),
      $("analyseCompanyProfileSelect")
    ].filter(Boolean);

    selects.forEach(s => {
      Array.from(s.options).forEach(opt => {
        if (!opt.value || opt.value === "__add_new__") return;
        const p = (state.companyProfiles || []).find(p => String(p.id) === String(opt.value));
        if (p) {
          opt.textContent = p.is_default ? `${p.name} (Default)` : p.name;
        }
      });
      if (!tenderOwns(s)) s.value = idStr;
    });

    if (typeof syncAnalyseCompanyNameInput === "function") syncAnalyseCompanyNameInput();

    // 4. Update Documents filter selector in DOM immediately
    const docsFilter = $("userDocsCompanyFilter");
    if (docsFilter) {
      Array.from(docsFilter.options).forEach(opt => {
        if (!opt.value || opt.value === "all" || opt.value === "global") return;
        const p = (state.companyProfiles || []).find(p => String(p.id) === String(opt.value));
        if (p) {
          opt.textContent = p.is_default ? `${p.name} (Default)` : p.name;
        }
      });
      docsFilter.value = idStr;
      const isDocsOpen = $("userDocumentsModal") && !$("userDocumentsModal").classList.contains("hidden");
      if (isDocsOpen && typeof filterAndRenderUserDocuments === "function") {
        filterAndRenderUserDocuments();
      }
    }

    // 5. Update History filter selector in DOM immediately
    state.historyCompanyFilter = compName;
    const historyFilter = $("historyCompanyFilter");
    if (historyFilter) {
      Array.from(historyFilter.options).forEach(opt => {
        if (!opt.value || opt.value === "all" || opt.value === "__none__") return;
        const p = (state.companyProfiles || []).find(p => p.name === opt.value);
        if (p) {
          opt.textContent = p.is_default ? `${p.name} (Default)` : p.name;
        }
      });
      historyFilter.value = compName;
      const isHistoryOpen = $("historyModal") && !$("historyModal").classList.contains("hidden");
      if (isHistoryOpen && typeof renderHistoryList === "function") {
        renderHistoryList();
      }
    }

    // 6. Update Answer Bank filter immediately
    const abFilter = $("abProfileFilter");
    if (abFilter) abFilter.value = idStr;
    const abFld = $("abFldProfile");
    if (abFld) abFld.value = idStr;

    // 7. If Buyer or Supplier Intelligence modal is currently open on screen, refresh it
    const isBuyerOpen = $("buyerIntelligenceModal") && !$("buyerIntelligenceModal").classList.contains("hidden");
    if (isBuyerOpen && typeof refreshBuyerIntelligenceView === "function") {
      refreshBuyerIntelligenceView();
    }
    const isSupplierOpen = $("supplierIntelligenceModal") && !$("supplierIntelligenceModal").classList.contains("hidden");
    if (isSupplierOpen && typeof refreshSupplierIntelligenceView === "function") {
      refreshSupplierIntelligenceView();
    }

    // 8. Re-render Company Profiles cards list ONLY if company profiles modal is currently open
    const isCpOpen = $("cpModal") && !$("cpModal").classList.contains("hidden");
    if (isCpOpen && typeof renderCpProfilesList === "function") {
      renderCpProfilesList();
    }

    // 9. Show toast confirmation
    if (!quiet && typeof cpShowToast === "function") {
      cpShowToast(setAccountDefault
        ? `"${compName}" set as default company profile — applied everywhere`
        : `Scoring tenders against "${compName}". Your default profile is unchanged.`, "info");
    }
  } else {
    if ($("fitProfileSelect")) $("fitProfileSelect").value = idStr;
    if ($("rmCompanyProfileSelect")) $("rmCompanyProfileSelect").value = idStr;
    // TF-R4 F4: a tender's own bidding company is kept; the search bar's company only fills a picker for a tender with none
    const pickFor = (row) => (row && typeof rememberedBidProfile === "function" ? rememberedBidProfile(rowKey(row)) : "");
    const bidPick = pickFor(typeof _bidRow !== "undefined" ? _bidRow : null);
    const analysePick = pickFor(typeof _analyseRow !== "undefined" ? _analyseRow : null);
    if ($("bidCompanyProfileSelect")) {
      const before = $("bidCompanyProfileSelect").value;
      $("bidCompanyProfileSelect").value = bidPick || idStr;
      if (before !== $("bidCompanyProfileSelect").value && !$("bidModal")?.classList.contains("hidden")) { try { loadBrandKit(); } catch (e) { /* optional */ } }
    }
    if ($("analyseCompanyProfileSelect")) $("analyseCompanyProfileSelect").value = analysePick || idStr;
    if (typeof syncAnalyseCompanyNameInput === "function") syncAnalyseCompanyNameInput();
  }

  // Reset fit-derived view state when profile changes
  state.fitCache = {};
  if (!fitActive()) {
    state.fitMin = null;
    if (state.sort === "fit_deep_desc") state.sort = null;
  }
  updateFitControlsVisibility();
  updateProfileSelectHighlight();
  renderRows();
  updateResultsTotal();
  updateFiltersPanelSummary();

  // A tender's details panel may already be open — refresh its fit score for
  // the newly selected profile instead of leaving the old score on screen.
  if (state.activeKey && window._detailRow) {
    refreshFitPanel(window._detailRow);
  }
}

$("fitProfileSelect")?.addEventListener("change", (e) => handleCompanyProfileSelectionChange(e.target.value));
$("rmCompanyProfileSelect")?.addEventListener("change", (e) => changeSearchCompany(e.target.value));

function searchHasSomethingToClear() {
  return !!((state.q || "").trim() || ($("rmSearchKeywordInput")?.value || "").trim() || state.jobId || (state.rows || []).length
    || state.valueMin != null || state.valueMax != null || state.distanceMiles > 0 || state.dateFilterActive);
}

// The keywords, results and filters on screen belong to the company that was chosen: another company starts clean, after
// saying so (client report, 5 Dec).
async function changeSearchCompany(val) {
  const prev = String(state.activeProfileId || "");
  const next = String(val || "");
  if (val === "__add_new__" || !prev || next === prev || !searchHasSomethingToClear()) {
    handleCompanyProfileSelectionChange(val);
    return;
  }
  const sel = $("rmCompanyProfileSelect");
  const prof = (state.companyProfiles || []).find((p) => String(p.id) === next);
  const ok = await window.showConfirm(
    `Switch to ${prof ? prof.name : "no company profile"}? The current search, its results and all filters will be cleared.`,
    "Change company", { okText: "Switch and clear", cancelText: "Keep current company" });
  if (!ok) {
    if (sel) sel.value = prev;
    updateFilterSidebarSummary();
    renderRightmoveFocusFilters();
    return;
  }
  resetAllFilters();
  if (sel) sel.value = next;
  handleCompanyProfileSelectionChange(next);
  renderRightmoveFocusFilters();
}

const FIT_STEPS = [null, 40, 60, 80];
const FIT_LABELS = ["All", "40+", "60+", "80+"];

const RM_FIT_VALS = [0, 50, 60, 70, 80, 90];
const RM_FIT_BADGES = ["All Scores", "50%+ Match", "60%+ Match", "70%+ Match", "80%+ Match", "90%+ Match"];

function updateRmFitSliderUI(valIdx) {
  const idx = Math.max(0, Math.min(5, parseInt(valIdx || 0, 10)));
  const slider = $("rmFitSlider");
  const badge = $("rmFitSliderValBadge");
  const ticks = document.querySelectorAll(".rm-tick");

  if (slider) {
    slider.value = idx;
    const pct = (idx / 5) * 100;
    slider.style.setProperty("--slider-pct", `${pct}%`);
  }
  if (badge) {
    badge.textContent = RM_FIT_BADGES[idx];
  }
  ticks.forEach(tick => {
    const step = parseInt(tick.dataset.step || "0", 10);
    tick.classList.toggle("active", step === idx);
  });

  const fitVal = RM_FIT_VALS[idx];
  state.fitMin = fitVal > 0 ? fitVal : null;
}

function initRmFitSlider() {
  const slider = $("rmFitSlider");
  if (!slider) return;

  updateRmFitSliderUI(slider.value || 0);

  slider.addEventListener("input", (e) => {
    updateRmFitSliderUI(e.target.value);
    if (typeof renderRows === "function") renderRows();
    if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
    if (typeof updateFiltersPanelSummary === "function") updateFiltersPanelSummary();
  });

  document.querySelectorAll(".rm-tick").forEach(tick => {
    tick.addEventListener("click", () => {
      const step = parseInt(tick.dataset.step || "0", 10);
      updateRmFitSliderUI(step);
      if (typeof renderRows === "function") renderRows();
      if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
      if (typeof updateFiltersPanelSummary === "function") updateFiltersPanelSummary();
    });
  });
}

function initFitThresholdSlider() {
  const slider = $("fitThresholdSlider");
  const valLabel = $("fitThresholdVal");
  if (!slider) return;

  slider.addEventListener("input", (e) => {
    const idx = parseInt(e.target.value, 10);
    state.fitMin = FIT_STEPS[idx];
    if (valLabel) {
      valLabel.textContent = FIT_LABELS[idx];
    }
    // Sync with Filter mode slider if active
    const fitVal = state.fitMin || 0;
    let rmIdx = 0;
    if (fitVal >= 90) rmIdx = 5;
    else if (fitVal >= 80) rmIdx = 4;
    else if (fitVal >= 70) rmIdx = 3;
    else if (fitVal >= 60) rmIdx = 2;
    else if (fitVal >= 50) rmIdx = 1;
    updateRmFitSliderUI(rmIdx);

    renderRows();
    updateResultsTotal();
    updateFiltersPanelSummary();
  });
}
initFitThresholdSlider();

$("btnSortFit")?.addEventListener("click", () => {
  if (!fitActive()) return;
  state.sort = state.sort === "fit_deep_desc" ? null : "fit_deep_desc";
  renderRows();
});

$("thFit")?.addEventListener("click", () => {
  if (!fitActive() || !state.rows.length) return;
  state.sort = state.sort === "fit_deep_desc" ? null : "fit_deep_desc";
  renderRows();
});

// initCollapsiblePanels sets up button listeners only — preferences are loaded
// inside loadCurrentUser() after the user identity is resolved, so that data
// from a previous account never bleeds into the current session.
initCollapsiblePanels();
// Load company profiles and pipeline in parallel with user identity resolution.
// loadCurrentUser() also fetches saved + recent searches from server after username is set.
Promise.all([loadCompanyProfiles(), loadPipeline(), loadCurrentUser()]).then(() => {
  // A company picked earlier in this visit (before a reload) is applied everywhere once the account and the company
  // list are both in, as picking it does (History, Documents and Answer Bank filters, distances), without the toast.
  // Not when a link named another company.
  const kept = typeof visitCompanyGet === "function" ? visitCompanyGet() : "";
  if (kept && String(state.activeProfileId) === kept && (state.companyProfiles || []).some((p) => String(p.id) === kept)) {
    handleCompanyProfileSelectionChange(kept, { quiet: true });
  }
  renderRows();
  if (typeof maybeShowWelcomeDashboard === "function") {
    maybeShowWelcomeDashboard();
  }
  if (typeof maybeOpenBillingFromReturn === "function") {
    maybeOpenBillingFromReturn();
  }
});

// Load answer bank count for the badge silently on startup
fetch("/api/answer-bank").then(r => r.json()).then(d => {
  abState.items = d.items || [];
  abUpdateCountBadge();
}).catch(() => { });
renderRows();

