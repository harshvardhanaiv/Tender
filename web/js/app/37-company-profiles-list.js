// ── Legacy profile modal shims (backward compat for bidModal dropdown) ────
// Profile dropdown change — no separate company name field; name is derived at submission time

async function loadCompanyProfiles() {
  try {
    const res = await fetch("/api/company-profiles");
    if (!res.ok) throw new Error("Failed to load company profiles");
    const data = await res.json();
    if (data.ok) {
      state.companyProfiles = data.profiles || [];
      const defaultProf = state.companyProfiles.find(p => p.is_default) || state.companyProfiles[0];
      state.defaultProfileId = defaultProf ? String(defaultProf.id) : "";
      setTimeout(() => { seedOriginFromProfile(); }, 0);

      // Prioritize the designated default profile from database across the whole app, unless the reader has picked
      // another company during this visit: opening a bid reloads the profiles and used to put the default back.
      const chosen = state.profileChosenThisVisit
        && state.companyProfiles.some(p => String(p.id) === String(state.activeProfileId));
      if (chosen) {
        // the pick stands
      } else if (defaultProf && defaultProf.is_default) {
        state.activeProfileId = String(defaultProf.id);
        lsSet(LS_PROFILE, state.activeProfileId);
      } else {
        const hasActive = state.companyProfiles.some(p => String(p.id) === String(state.activeProfileId));
        if (!hasActive && defaultProf) {
          state.activeProfileId = String(defaultProf.id);
          lsSet(LS_PROFILE, state.activeProfileId);
        }
      }

      populateCompanyProfileDropdown();
      if (typeof populateFitProfileSelect === "function") populateFitProfileSelect();
      if (typeof populateHistoryCompanyFilter === "function") populateHistoryCompanyFilter();
      updateFiltersPanelSummary();
    }
  } catch (err) {
    console.error(err);
  } finally {
    // The first answer (or failure) ends the "Loading your companies…" state; redraw the start screen if it is showing.
    if (!state.profilesLoaded) {
      state.profilesLoaded = true;
      if (typeof loadSavedFits === "function") loadSavedFits();
      try {
        if (typeof updateFiltersPanelSummary === "function") updateFiltersPanelSummary();
        if (!String(state.q || "").trim() && !(state.rows || []).length && typeof renderRows === "function") renderRows();
      } catch (e) { console.warn(e); }
    }
  }
}

function populateCompanyProfileDropdown() {
  const selects = [
    $("bidCompanyProfileSelect"),
    $("analyseCompanyProfileSelect")
  ].filter(Boolean);

  if (selects.length === 0) return;

  const defaultProf = (state.companyProfiles || []).find(p => p.is_default) || (state.companyProfiles || [])[0];
  const defaultId = defaultProf ? String(defaultProf.id) : "";
  const savedProfile = state.activeProfileId || lsGet("tf_active_profile", "") || defaultId;

  selects.forEach(select => {
    // state.activeProfileId (savedProfile) is the single source of truth for
    // which company is active. A select's own leftover DOM value must never
    // win over it — otherwise this dropdown can silently disagree with (and,
    // for bidCompanyProfileSelect below, even overwrite) the company chosen
    // via the main "Target/Filter" dropdown.
    // The bid picker keeps its own choice across a rebuild; the other pickers follow the active company.
    // N2/F4: one bidding company per tender. The tender's own choice comes first on every page; the bid picker's
    // leftover value (the last tender's company) used to win, so Thanet went back to Solitaire.
    const tenderPick = select.id === "analyseCompanyProfileSelect" && _analyseRow ? rememberedBidProfile(rowKey(_analyseRow))
      : (select.id === "bidCompanyProfileSelect" && _bidRow ? (proposalOnScreenCompanyId() || rememberedBidProfile(rowKey(_bidRow))) : "");
    const currentVal = tenderPick || ((select.id === "bidCompanyProfileSelect" && select.value && select.value !== "__add_new__")
      ? select.value : savedProfile);
    select.innerHTML = "";

    if (!state.companyProfiles || state.companyProfiles.length === 0) {
      select.innerHTML = '<option value="">-- No Profile Created --</option>';
    } else {
      uniqueCompanyProfiles(state.companyProfiles, [currentVal, tenderPick]).forEach(p => {
        const opt = document.createElement("option");
        opt.value = String(p.id);
        opt.textContent = p.is_default ? `${p.name} (Default)` : p.name;
        select.appendChild(opt);
      });
    }

    // a line keeps "Add new profile" apart from the companies, as on the search picker (live test 23 Dec)
    if (state.companyProfiles && state.companyProfiles.length) {
      const sep = document.createElement("option");
      sep.disabled = true; sep.textContent = "──────────";
      select.appendChild(sep);
    }
    // Add "+ Add new profile..." option
    const addOpt = document.createElement("option");
    addOpt.value = "__add_new__";
    addOpt.textContent = "＋ Add new profile...";
    select.appendChild(addOpt);

    if (state.companyProfiles && state.companyProfiles.some(p => String(p.id) === String(currentVal))) {
      select.value = String(currentVal);
    } else if (defaultId) {
      select.value = String(defaultId);
    } else {
      select.value = "__add_new__";
    }
  });

  syncAnalyseCompanyNameInput();
  // the bid picker may now show another company (or the options arrived after the kit was read): read its kit again
  if (!$("bidModal")?.classList.contains("hidden")) { try { loadBrandKit(); } catch (e) { /* optional */ } }

  if (typeof updateBidStepSummary === "function") {
    updateBidStepSummary(1);
    updateBidStepSummary(2);
  }

  // Update fitbar button label based on whether profiles exist
  const fitBarBtn = $("btnFitBarProfile");
  if (fitBarBtn) {
    if (state.companyProfiles.length > 0) {
      fitBarBtn.textContent = "＋ Add New Profile";
      fitBarBtn.title = "Add another company profile";
    } else {
      fitBarBtn.textContent = "＋ Add Profile";
      fitBarBtn.title = "Add or edit company profile";
    }
  }
}

function syncAnalyseCompanyNameInput() {
  const select = $("analyseCompanyProfileSelect");
  const input = $("companyName");
  if (!select || !input) return;
  const selectedProfile = state.companyProfiles?.find(p => String(p.id) === String(select.value));
  if (selectedProfile) {
    input.value = selectedProfile.name;
  } else {
    input.value = "";
  }
}

// Stubs so any old code referencing these won't throw
function openProfileModal() { openCpModal(); }
function closeProfileModal() { closeCpModal(true); }
function resetProfileForm() { }
async function saveCompanyProfile() { }
async function deleteCompanyProfile(id) {
  if (!await showConfirm("Delete this profile?")) return;
  try {
    await fetch(`/api/company-profiles/${id}`, { method: "DELETE" });
    await loadCompanyProfiles();
    renderCpProfilesList();
  } catch { }
}
function renderProfilesList() { renderCpProfilesList(); }

// Initial load of profiles
loadCompanyProfiles();

