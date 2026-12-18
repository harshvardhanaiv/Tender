// Step 3 counts the answers of the profile chosen for THIS bid, not of whichever profile the Answer Bank screen
// last showed (pilot: "16 answers linked" for a profile that has 1).
// Set the company a bid is written as and reload everything that hangs off it. Setting .value does not fire a
// change event, which is how a new bid showed "AIVHUB LTD (Default)" next to another company's Answer Bank.
// The company a tender is being bid as, kept per tender: reopening it used to fall back to the default company.
const BID_PROFILE_PREF = "tf_bid_profiles";
const BID_PROFILE_KEEP = 200;

function bidProfileMap() {
  try {
    const saved = (state.userPrefs && state.userPrefs[BID_PROFILE_PREF]) || lsGet(BID_PROFILE_PREF, "");
    const map = typeof saved === "string" ? JSON.parse(saved || "{}") : saved;
    return map && typeof map === "object" ? map : {};
  } catch (e) { return {}; }
}

function rememberedBidProfile(tenderKey) {
  const id = tenderKey ? bidProfileMap()[tenderKey] : "";
  return id && (state.companyProfiles || []).some((p) => String(p.id) === String(id)) ? String(id) : "";
}

// The company chosen on a tender's Pipeline card, as a profile id ("" if none or no such company)
function pipelineCompanyId(tenderKey) {
  const pipeCo = String((tenderKey && state.pipeline && state.pipeline[tenderKey] && state.pipeline[tenderKey].company) || "").trim().toLowerCase();
  const byName = pipeCo ? (state.companyProfiles || []).find((p) => String(p.name || "").trim().toLowerCase() === pipeCo) : null;
  return byName ? String(byName.id) : "";
}

// The company a tender already has of its own: its saved choice, else the one on its Pipeline card. Never the dropdown or
// the account default. Pickers must not be overwritten while this is set (live 17 Dec S13: a custom tender made as KML had
// only a Pipeline company, so the search bar's company reset step 1 to Solitaire while the header still said KML).
function tenderOwnCompanyId(row) {
  if (!row) return "";
  const key = rowKey(row);
  return rememberedBidProfile(key) || pipelineCompanyId(key) || "";
}

// The one company a tender is bid as (M3/M4, 9 Dec): its saved choice, else the company shown on its open page, else the
// company in use. Every generation call for a tender sends this, never the search bar's or a page filter's company.
function tenderCompanyId(row) {
  if (!row) return String(state.activeProfileId || "");
  const key = rowKey(row);
  // 10 Dec live: a draft reopened from History is worked on as the company it was written for, on every label and run
  const draftCo = _bidRow && rowKey(_bidRow) === key && !$("bidModal")?.classList.contains("hidden") ? proposalOnScreenCompanyId() : "";
  if (draftCo) return draftCo;
  const saved = rememberedBidProfile(key);
  if (saved) return saved;
  // the company kept on its Pipeline card: a new custom tender for TVD opened from Pipeline said "Bidding as" the default
  // company until Bid response was opened (live re-test 14)
  const pipeId = pipelineCompanyId(key);
  if (pipeId) return pipeId;
  const okVal = (v) => (v && v !== "__add_new__" ? String(v) : "");
  if (_bidRow && rowKey(_bidRow) === key && okVal($("bidCompanyProfileSelect")?.value)) return okVal($("bidCompanyProfileSelect").value);
  if (_analyseRow && rowKey(_analyseRow) === key && okVal($("analyseCompanyProfileSelect")?.value)) return okVal($("analyseCompanyProfileSelect").value);
  return String(state.activeProfileId || "");
}

function rememberBidProfile(tenderKey, id) {
  if (!tenderKey || !id || id === "__add_new__") return;
  if (typeof setWorkCompany === "function") setWorkCompany(id);   // v5 T4: Answer Bank and Documents follow it
  const map = bidProfileMap();
  delete map[tenderKey]; // re-inserted last, so the oldest choices are the ones dropped
  map[tenderKey] = String(id);
  const keys = Object.keys(map);
  keys.slice(0, Math.max(0, keys.length - BID_PROFILE_KEEP)).forEach((k) => delete map[k]);
  const text = JSON.stringify(map);
  lsSet(BID_PROFILE_PREF, text);
  // bidProfileMap() reads the prefs loaded at sign-in first: without this the choice just made read back as the old one
  // (N2: Thanet set to Priority Plumbing showed Solitaire again on the next page)
  if (state.userPrefs && typeof state.userPrefs === "object") state.userPrefs[BID_PROFILE_PREF] = text;
  savePrefsToServer({ [BID_PROFILE_PREF]: text });
}

function setBidProfile(id) {
  const sel = $("bidCompanyProfileSelect");
  if (!sel || !id) return;
  sel.value = String(id);
  state.bidAnswerCount = undefined;
  try { loadBrandKit(); } catch (e) { /* the kit reloads on the next change */ }
  try { refreshBidAnswerCount(); loadBidUserDocsChecklist(null, false); loadBidWinningBids(); } catch (e) { /* the steps reload on the next change */ }
  if (typeof updateBidStepSummary === "function") { updateBidStepSummary(1); updateBidStepSummary(2); }
}

async function refreshBidAnswerCount() {
  const pid = document.getElementById("bidCompanyProfileSelect")?.value || "";
  if (!pid || pid === "__add_new__") { state.bidAnswerCount = undefined; return; }
  try {
    const res = await fetch(`/api/answer-bank?profile_id=${encodeURIComponent(pid)}`);
    if (!res.ok) return;
    const data = await res.json();
    if (String(document.getElementById("bidCompanyProfileSelect")?.value || "") !== String(pid)) return;
    state.bidAnswerCount = Array.isArray(data.items) ? data.items.length : undefined;
    state.bidAnswerItems = Array.isArray(data.items) ? data.items : [];
    state.bidAnswerCountFor = String(pid);
    if (typeof updateBidStepSummary === "function") updateBidStepSummary(3);
  } catch (e) { /* the summary keeps the Answer Bank screen's count */ }
}
document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "bidCompanyProfileSelect") refreshBidAnswerCount();
});

window.loadBidStepCheckStates = function() {
  refreshBidAnswerCount();
  for (let i = 1; i <= 5; i++) {
    const chk = document.getElementById(`bidStepCheck${i}`);
    if (chk) {
      delete chk.dataset.userSet;
      const pref = bidStepSavedPref(i);   // N1: an "off" the user never clicked is not a choice
      if (pref !== undefined) {
        chk.checked = pref;
      } else if (i === 5 || i <= 3 || !bidStepSavedObj()) {
        // Default to checked if no saved preference exists (step 5 is newer than most saved states; steps 1-3
        // are on unless the user switched them off)
        chk.checked = true;
      }
    }
  }
  // Enforce Step 2 document check constraint and update summaries
  // Do NOT auto-expand steps - user must manually expand
  if (typeof updateBidStepSummary === "function") {
    updateBidStepSummary(2);
    updateBidStepSummary(4);
    updateBidStepSummary(5);
  }
};

// Toggle logic for Bid Assistant steps
window.toggleBidStep = function(stepNumber, fromCheckbox = false) {
  const card = document.getElementById(`bidStepCard${stepNumber}`);
  const summary = document.getElementById(`bidStepSummary${stepNumber}`);
  const check = document.getElementById(`bidStepCheck${stepNumber}`);
  if (!card) return;

  if (fromCheckbox) {
    // Checkbox clicked: save state but do NOT auto-expand/collapse
    // User must click header/chevron to manually expand/collapse
    saveBidStepCheckStates();
    // Update summary in case checkbox state affects it
    if (typeof updateBidStepSummary === "function") {
      updateBidStepSummary(stepNumber, summary);
    }
  } else {
    // Header / chevron clicked — toggle accordion collapse without resetting check state
    const isCollapsed = card.classList.contains('is-collapsed');
    if (isCollapsed) {
      card.classList.remove('is-collapsed');
    } else {
      card.classList.add('is-collapsed');
      updateBidStepSummary(stepNumber, summary);
    }
  }
};

function editCompanyProfileById(id) {
  const overlay = $("cpModal");
  if (!overlay) return;
  const profile = state.companyProfiles?.find(p => String(p.id) === String(id));
  if (!profile) {
    openCpModal();
    return;
  }
  cpState.editId = id;
  cpState.dirty = false;
  cpResetForm();
  cpPopulateForm(profile);
  cpState.maxStepReached = 5;
  const valBanner = $("cpValBanner");
  if (valBanner) valBanner.classList.remove("visible");
  cpShowFormView(true);
  overlay.classList.remove("hidden");
}
window.editCompanyProfileById = editCompanyProfileById;

let _bidModalHiddenForCpEdit = false;
// A page opened from the bid assistant stands in for a dialog over the bid: Escape takes the user back to the bid (shell.js)
window.tfSectionOverBid = () => Boolean(_bidModalHiddenForCpEdit || (typeof _bidModalHiddenForAnswerBank !== "undefined" && _bidModalHiddenForAnswerBank));

function hideBidModalForCpEdit() {
  const bidModalEl = $("bidModal");
  if (bidModalEl && !bidModalEl.classList.contains("hidden")) {
    bidModalEl.classList.add("hidden");
    _bidModalHiddenForCpEdit = true;
  }
}

function openCpEditForCurrentBidProfile() {
  const selectedId = $("bidCompanyProfileSelect")?.value || state.activeProfileId;
  hideBidModalForCpEdit();
  if (selectedId && selectedId !== "__add_new__") {
    editCompanyProfileById(selectedId);
  } else {
    openCpModal();
  }
}
window.openCpEditForCurrentBidProfile = openCpEditForCurrentBidProfile;

function openCpModalFromBid() {
  hideBidModalForCpEdit();
  openCpModal();
}
window.openCpModalFromBid = openCpModalFromBid;

function changeBidProfileTrigger() {
  const card1 = $("bidStepCard1");
  if (card1) {
    if (card1.classList.contains("is-collapsed")) {
      toggleBidStep(1);
    }
    const select = $("bidCompanyProfileSelect");
    if (select) {
      setTimeout(() => {
        select.focus();
        try { select.showPicker(); } catch (e) {}
      }, 100);
    }
  }
}
window.changeBidProfileTrigger = changeBidProfileTrigger;

window.updateBidStepSummary = function(stepNumber, summaryEl) {
  if (!summaryEl) {
    summaryEl = document.getElementById(`bidStepSummary${stepNumber}`);
  }

  if (stepNumber === 1) {
    const select = document.getElementById('bidCompanyProfileSelect');
    if (summaryEl) {
      if (select && select.value && select.selectedIndex >= 0 && select.value !== "__add_new__") {
        summaryEl.textContent = select.options[select.selectedIndex].text;
      } else {
        summaryEl.textContent = "No profile selected";
      }
    }
  } else if (stepNumber === 2) {
    const list = document.getElementById('bidCompanyFileList');
    const checkedBoxes = document.querySelectorAll('#bidUserDocsChecklist input[type="checkbox"]:checked');
    let fileCount = (list ? list.children.length : 0) + (checkedBoxes ? checkedBoxes.length : 0);

    const chk2 = document.getElementById('bidStepCheck2');
    if (chk2) {
      // Only disable/uncheck Step 2 if document checklist has actually finished loading
      if (state.bidUserDocsLoaded) {
        if (fileCount === 0) {
          chk2.checked = false;
          chk2.disabled = true;
          chk2.dataset.autoOff = "1";
          chk2.title = "No documents selected. Add or select a document to enable this step.";
        } else {
          chk2.disabled = false;
          chk2.title = "";
          if (chk2.dataset.autoOff === "1") {
            // switched off only because nothing was attached: back to the user's choice (on unless they said off)
            delete chk2.dataset.autoOff;
            chk2.checked = bidStepSavedPref(2) !== false;
          }
        }
      }
    }

    if (summaryEl) {
      summaryEl.textContent = fileCount > 0 ? `${fileCount} documents attached` : "0 documents attached";
    }

    const link2 = document.getElementById('bidStepLink2');
    if (link2) {
      link2.textContent = "Add/edit document";
    }
  } else if (stepNumber === 3) {
    // M1 (9 Dec): only the bidding company's answers count here. The Answer Bank page's own list (whichever company its
    // picker shows) used to fill this step, so after looking at Solitaire's answers an AIVHUB bid showed Solitaire's.
    const bidPid = String(document.getElementById('bidCompanyProfileSelect')?.value || "");
    const bidItemsReady = Number.isFinite(state.bidAnswerCount) && state.bidAnswerCountFor === bidPid;
    const count = bidItemsReady ? state.bidAnswerCount : 0;
    if (!bidItemsReady && bidPid && bidPid !== "__add_new__" && typeof refreshBidAnswerCount === "function") refreshBidAnswerCount();
    if (summaryEl) {
      summaryEl.textContent = bidItemsReady ? `${count} answers linked` : "Reading answers…";
    }

    const link3 = document.getElementById('bidStepLink3');
    if (link3) {
      const totalCategories = (typeof AB_DEFAULT_CATS !== "undefined" && Array.isArray(AB_DEFAULT_CATS)) ? AB_DEFAULT_CATS.length : 9;
      let filledCategories = 0;
      if (bidItemsReady && Array.isArray(state.bidAnswerItems)) {
        filledCategories = new Set(state.bidAnswerItems.map(i => i.category).filter(Boolean)).size;
      } else if (count > 0) {
        filledCategories = Math.min(count, totalCategories);
      }
      const remaining = Math.max(0, totalCategories - filledCategories);

      // M1 (9 Dec evening): an open step hides its summary line, so after coming back from the Answer Bank only
      // "3 remaining to add" showed and the linked count looked lost. The count is part of the link too.
      const linked = bidItemsReady ? `${count} answer${count === 1 ? "" : "s"} linked · ` : "";
      link3.textContent = remaining > 0 ? `${linked}${remaining} remaining to add` : `${linked}Review`;
    }
  } else if (stepNumber === 4) {
    const text = document.getElementById('bidTenderText');
    const list = document.getElementById('bidFileList');
    let hasFiles = list && list.children.length > 0;
    let hasText = text && text.value.trim().length > 0;

    const chk4 = document.getElementById('bidStepCheck4');
    if (chk4) {
      if (!hasFiles && !hasText) {
        chk4.checked = false;
        chk4.disabled = true;
        chk4.title = "No additional supporting documents or text provided. Add text or files to enable this step.";
      } else {
        chk4.disabled = false;
        chk4.title = "";
        // Release 7: attached files tick the step as soon as they appear, not seconds later, unless the user
        // switched it off themselves (custom tenders opened it unticked and the notice was ignored).
        if (hasFiles && !chk4.checked && chk4.dataset.userOff !== "1") {
          chk4.checked = true;
          if (typeof saveBidStepCheckStates === "function") saveBidStepCheckStates();
        }
      }
    }

    if (summaryEl) {
      if (hasFiles && hasText) {
        summaryEl.textContent = "Text + Files provided";
      } else if (hasFiles) {
        summaryEl.textContent = `${list.children.length} files attached`;
      } else if (hasText) {
        summaryEl.textContent = "Text provided";
      } else {
        summaryEl.textContent = "No details provided";
      }
    }
  } else if (stepNumber === 5) {
    const selectedCount = document.querySelectorAll('#bidWinningBidsChecklist input[type="checkbox"]:checked').length;
    const totalCount = document.querySelectorAll('#bidWinningBidsChecklist input[type="checkbox"]').length;

    // Release 12: the step is a switch with three choices. It stays usable with an empty library, because
    // "Upload a new winning bid" is one of the choices; "Let TenderFlow choose" needs no ticks.
    const chk5 = document.getElementById('bidStepCheck5');
    if (chk5) { chk5.disabled = false; chk5.title = ""; }
    if (summaryEl) {
      const c = typeof _pastChoice === "function" ? _pastChoice() : "auto";
      summaryEl.textContent = !(chk5 && chk5.checked) ? "off for this bid"
        : c === "auto" ? (totalCount || !state.bidWinningBidsLoaded ? "TenderFlow chooses" : "library empty")
        : selectedCount > 0 ? `${selectedCount} bid${selectedCount === 1 ? "" : "s"} ticked`
        : c === "upload" ? "upload a bid" : "none ticked yet";
    }
  }
};


