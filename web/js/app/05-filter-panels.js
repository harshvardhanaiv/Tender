function updateFilterSidebarSummary() {
  const el = $("filterExplanation");
  if (!el) return;
  const parts = [];

  // Keywords
  const q = (state.q || $("q")?.value || "").trim();
  if (q) {
    parts.push(`"${q}"`);
  }

  // Portal Scope
  const scope = (typeof buildPickerLabel === "function" ? buildPickerLabel() : null)
    || $("scope")?.selectedOptions?.[0]?.text || state.scope || "All";
  if (scope && scope !== "All portals" && scope !== "All") {
    parts.push(scope);
  }

  // Filters
  if (state.statusFilter && state.statusFilter !== "all") {
    parts.push(t("pill_" + state.statusFilter) || state.statusFilter);
  }
  if (state.dateFilterActive && state.dateFilterPreset !== "all") {
    parts.push(state.dateFilterPreset === "custom" ? t("custom_dates") : `${state.dateFilterPreset}d`);
  }
  if (state.sourceFilter && state.sourceFilter !== "all") parts.push(state.sourceFilter);
  if (state.valueMin != null || state.valueMax != null) parts.push(t("value_range") || "Value");
  if (state.fitMin != null) parts.push(`fit ≥${state.fitMin}`);
  if (state.activeProfileId) {
    const activeProfile = typeof getActiveProfile === "function" ? getActiveProfile() : null;
    parts.push(activeProfile ? activeProfile.name : (t("profile_fit") || "Profile"));
  }

  el.textContent = parts.length ? parts.join(" · ") : (t("filter_exp_all") || "Showing all tenders");
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

function updateSearchPanelSummary() {
  updateFilterSidebarSummary();
}

function updateFiltersPanelSummary() {
  updateFilterSidebarSummary();
}

let _activePopoverId = null;

function restoreSidebarSections() {
  const sidebarBody = document.querySelector(".filter-sidebar__body");
  if (!sidebarBody) return;

  // Use the sentinel anchor as the insertion reference point.
  // Each section is inserted immediately after the previous, maintaining
  // the exact original order: Keywords → Countries → Portals → County → Fit → Date → Source → Value → SaveSearch
  // This ensures the Search footer button (in .filter-sidebar__footer, a sibling of this body div)
  // always remains at the bottom and is never affected.
  const anchor = document.getElementById("sidebarSectionsAnchor") || sidebarBody.firstChild;

  const sectionsInOrder = [
    "fitBar",
    "keywordsSection",
    "fitControls",
    "countriesSection",
    "portalsSection",
    "ukCountyFilterSection",
    "dateFilterRow",
    "valueSection",
    "saveSearchSection"
  ];

  // Insert each section in order right after the anchor (or after the previously inserted section).
  let insertAfter = anchor;
  sectionsInOrder.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      // insertAfter.nextSibling is the node we insert before, placing el after insertAfter
      const nextNode = insertAfter ? insertAfter.nextSibling : null;
      sidebarBody.insertBefore(el, nextNode);
      insertAfter = el;
    }
  });

  if (typeof updateUkCountyFilterVisibility === "function") {
    updateUkCountyFilterVisibility();
  }
}

function closeFocusPopovers() {
  const popovers = document.querySelectorAll(".focus-popover");
  popovers.forEach(popover => popover.classList.add("hidden"));

  const btns = document.querySelectorAll(".focus-pill-btn");
  btns.forEach(btn => {
    btn.classList.remove("active");
    btn.setAttribute("aria-expanded", "false");
  });

  if (_activePopoverId) {
    restoreSidebarSections();
    _activePopoverId = null;
  }
}

function toggleFocusPopover(popoverId, sectionIds, pillBtnId) {
  const targetPopover = $(popoverId);
  const targetBtn = $(pillBtnId);
  if (!targetPopover || !targetBtn) return;

  const isAlreadyOpen = !targetPopover.classList.contains("hidden");

  closeFocusPopovers();

  if (isAlreadyOpen) {
    return;
  }

  const sectionIdList = Array.isArray(sectionIds) ? sectionIds : [sectionIds];
  sectionIdList.forEach(id => {
    const sec = $(id);
    if (sec) {
      sec.classList.remove("hidden");
      targetPopover.appendChild(sec);
    }
  });

  targetPopover.classList.remove("hidden");
  targetBtn.classList.add("active");
  targetBtn.setAttribute("aria-expanded", "true");
  _activePopoverId = popoverId;
}

function updateFocusPillSummaries() {
  // 1. Countries pill
  const countriesText = $("pillCountriesText");
  if (countriesText) {
    const managed = state.managedCountries || [];
    if (!managed || managed.length === 0) {
      countriesText.textContent = "Countries: All";
    } else {
      const countryNames = managed.map(c => typeof getCountryName === "function" ? getCountryName(c) : c);
      if (countryNames.length <= 2) {
        countriesText.textContent = `Countries: ${countryNames.join(", ")}`;
      } else {
        countriesText.textContent = `Countries: ${countryNames.slice(0, 2).join(", ")} +${countryNames.length - 2}`;
      }
    }
  }

  // 2. County pill
  const countyWrap = $("pillCountyWrap");
  const countyText = $("pillCountyText");
  if (countyWrap) {
    countyWrap.classList.remove("hidden");
  }
  if (countyText) {
    const counties = state.selectedUkCounties || [];
    if (counties.length === 0) {
      countyText.textContent = "+ County";
    } else if (counties.length === 1) {
      countyText.textContent = `County: ${counties[0]}`;
    } else {
      countyText.textContent = `County: ${counties[0]} +${counties.length - 1}`;
    }
  }

  // 3. Profile & Fit pill
  const profileText = $("pillProfileText");
  if (profileText) {
    if (state.activeProfileId) {
      const activeProf = typeof getActiveProfile === "function" ? getActiveProfile() : null;
      profileText.textContent = `Profile: ${activeProf ? activeProf.name : "Selected"}`;
    } else if (state.fitMin != null) {
      profileText.textContent = `Fit: ${state.fitMin === 0 ? "All" : state.fitMin + "+"}`;
    } else {
      profileText.textContent = "Fit: All";
    }
  }

  // 4. Portals pill
  const portalsText = $("pillPortalsText");
  if (portalsText) {
    const portalsListEl = $("portalsList");
    if (portalsListEl) {
      const checkboxes = portalsListEl.querySelectorAll("input[type='checkbox']");
      const checked = portalsListEl.querySelectorAll("input[type='checkbox']:checked");
      if (checkboxes.length > 0) {
        portalsText.textContent = `Portals: ${checked.length}/${checkboxes.length}`;
      } else {
        portalsText.textContent = "Portals: All";
      }
    } else {
      portalsText.textContent = "Portals: All";
    }
  }

  // 5. More filters pill
  const moreText = $("pillMoreText");
  if (moreText) {
    let extraCount = 0;
    const q = (state.q || $("q")?.value || "").trim();
    if (q) extraCount++;
    if (state.statusFilter && state.statusFilter !== "all" && state.statusFilter !== "opportunities") extraCount++;
    if (state.dateFilterActive && state.dateFilterPreset !== "all") extraCount++;
    if (state.sourceFilter && state.sourceFilter !== "all") extraCount++;
    if (state.valueMin != null || state.valueMax != null) extraCount++;

    moreText.textContent = extraCount > 0 ? `+ More filters (${extraCount})` : "+ More filters";
  }
}

function toggleFocusMode(forceState) {
  const nextState = forceState !== undefined ? !!forceState : !state.focusMode;
  state.focusMode = nextState;

  const btnSidebar = $("btnFocusMode");
  const btnTopbar = $("btnFocusModeTopbar");
  const pillBar = $("focusPillBar");
  const sidebar = $("filterSidebar");

  const iconMaximize = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>`;
  const iconMinimize = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="10" y1="14" x2="3" y2="21"></line></svg>`;

  if (btnSidebar) {
    btnSidebar.classList.toggle("active", nextState);
    btnSidebar.setAttribute("aria-pressed", nextState ? "true" : "false");
    btnSidebar.setAttribute("title", nextState ? "Close Filter" : "Maximize Filter");
    const svgEl = btnSidebar.querySelector("svg");
    if (svgEl) svgEl.outerHTML = nextState ? iconMinimize : iconMaximize;
  }
  if (btnTopbar) {
    btnTopbar.classList.toggle("active", nextState);
    btnTopbar.setAttribute("aria-pressed", nextState ? "true" : "false");
    btnTopbar.setAttribute("title", nextState ? "Close Filter" : "Maximize Filter");
    const svgEl = btnTopbar.querySelector("svg");
    if (svgEl) svgEl.outerHTML = nextState ? iconMinimize : iconMaximize;
  }

  if (nextState) {
    if (sidebar) sidebar.classList.add("focus-mode-hidden");
    if (pillBar) pillBar.classList.remove("hidden");
    document.body.classList.add("focus-mode-active");
    const rmDrawer = $("rmFilterDrawer");
    const isDrawerExpanded = rmDrawer && !rmDrawer.classList.contains("hidden");
    document.body.classList.toggle("rm-drawer-expanded", isDrawerExpanded);
    if (typeof renderRightmoveFocusFilters === "function") {
      renderRightmoveFocusFilters();
    }
  } else {
    if (sidebar) sidebar.classList.remove("focus-mode-hidden");
    if (pillBar) pillBar.classList.add("hidden");
    document.body.classList.remove("focus-mode-active");
    document.body.classList.remove("rm-drawer-expanded");
  }

  const val = nextState ? "1" : "0";
  if (localStorage.getItem(storageKey(LS_FOCUS_MODE)) !== val) {
    localStorage.setItem(storageKey(LS_FOCUS_MODE), val);
    if (typeof savePrefsToServer === "function") {
      savePrefsToServer({ focus_mode: val });
    }
  }
}

function setSidebarCollapsed(collapsed) {
  const sidebar = $("filterSidebar");
  if (!sidebar) return;
  
  
  sidebar.classList.toggle("sidebar--collapsed", collapsed);
  const btn = $("btnToggleSidebar");
  if (btn) {
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    btn.setAttribute("title", collapsed ? "Expand filters" : "Collapse filters");
  }
  if (!collapsed) {
    if (typeof updateFilterSidebarSummary === "function") {
      updateFilterSidebarSummary();
    }
  }
}

function setPanelCollapsed(panelId, collapsed) {
  setSidebarCollapsed(collapsed);
}

function loadPanelPrefs() {
  // Search filters always use the horizontal filter bar; the vertical sidebar stays hidden.
  toggleFocusMode(true);
  updateFilterSidebarSummary();
}

function initRightmoveFocusFilters() {
  // 1. Drawer expand/collapse toggle button
  const btnToggleDrawer = $("btnToggleRmDrawer");
  const rmDrawer = $("rmFilterDrawer");
  if (btnToggleDrawer && rmDrawer) {
    btnToggleDrawer.addEventListener("click", () => {
      const isHidden = rmDrawer.classList.contains("hidden");
      rmDrawer.classList.toggle("hidden", !isHidden);
      btnToggleDrawer.classList.toggle("active", isHidden);
      btnToggleDrawer.setAttribute("aria-expanded", isHidden ? "true" : "false");
      document.body.classList.toggle("rm-drawer-expanded", isHidden && state.focusMode);
    });
  }

  // 2. Clear button
  $("btnRmClear")?.addEventListener("click", () => {
    resetAllFilters();
  });

  // 3. Done button (collapses expanded drawer panel and displays tender table)
  $("btnRmDone")?.addEventListener("click", () => {
    if (rmDrawer) rmDrawer.classList.add("hidden");
    if (btnToggleDrawer) {
      btnToggleDrawer.classList.remove("active");
      btnToggleDrawer.setAttribute("aria-expanded", "false");
    }
    document.body.classList.remove("rm-drawer-expanded");
  });

  // 4. Search input, Search button & clear icon in quick bar and drawer
  const rmInput = $("rmSearchInput");
  const rmKeywordInput = $("rmSearchKeywordInput");
  const rmClearBtn = $("rmSearchClear");
  const rmSearchBtn = $("btnRmSearchSubmit");

  const handleKeywordChange = (val) => {
    state.q = val;
    if (typeof syncKeywordScopeFromInput === "function") syncKeywordScopeFromInput(val);
    const sidebarQ = $("q");
    if (sidebarQ && sidebarQ.value !== val) sidebarQ.value = val;
    if (rmInput && rmInput.value !== val) rmInput.value = val;
    if (rmKeywordInput && rmKeywordInput.value !== val) rmKeywordInput.value = val;
    updateTermCount();
    if (typeof renderRows === "function") renderRows();
    updateRightmoveResultsCount();
  };

  const triggerSearch = () => {
    if (typeof search === "function") {
      search();
    } else if (typeof loadPage === "function") {
      loadPage(true);
    }
  };

  [rmInput, rmKeywordInput].forEach((box) => box?.addEventListener("beforeinput", () => {
    box._tfBefore = { value: box.value, start: box.selectionStart, end: box.selectionEnd };
  }));
  rmInput?.addEventListener("input", (e) => { holdTermLimit(e.target, e.inputType); handleKeywordChange(e.target.value); });
  rmInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") triggerSearch();
  });
  rmKeywordInput?.addEventListener("input", (e) => { holdTermLimit(e.target, e.inputType); handleKeywordChange(e.target.value); });
  rmKeywordInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") triggerSearch();
  });
  rmSearchBtn?.addEventListener("click", triggerSearch);
  // A pasted bullet list would lose its line breaks in a one-line box and become one phrase that matches nothing
  rmKeywordInput?.addEventListener("paste", (e) => {
    const list = typeof SearchCache !== "undefined" && SearchCache.pastedList(e.clipboardData?.getData("text"));
    if (!list) return;
    e.preventDefault();
    rmKeywordInput._tfBefore = null;
    rmKeywordInput.setRangeText(list, rmKeywordInput.selectionStart, rmKeywordInput.selectionEnd, "end");
    holdTermLimit(rmKeywordInput, "insertFromPaste");
    handleKeywordChange(rmKeywordInput.value);
  });

  if (rmClearBtn) {
    rmClearBtn.addEventListener("click", () => handleKeywordChange(""));
  }

  // 5. Section headers toggle (collapsible caret ^ / v)
  document.querySelectorAll(".rm-section-header").forEach(header => {
    header.addEventListener("click", () => {
      const targetId = header.dataset.toggle;
      const targetSec = $(targetId);
      if (targetSec) {
        const isHidden = targetSec.classList.contains("hidden");
        targetSec.classList.toggle("hidden", !isHidden);
        header.classList.toggle("collapsed", !isHidden);
      }
    });
  });

  // 5. County Multi-Select Events
  initRmCountyMultiSelectEvents();
  initDistanceFilter();

  // 6. Value Min/Max selects
  const rmMinVal = $("rmValueMin");
  const rmMaxVal = $("rmValueMax");
  const handleValueChange = () => {
    const minVal = rmMinVal ? (rmMinVal.value ? parseFloat(rmMinVal.value) : null) : null;
    const maxVal = rmMaxVal ? (rmMaxVal.value ? parseFloat(rmMaxVal.value) : null) : null;
    const ok = checkValueRange(minVal, maxVal);
    state.valueMin = ok ? minVal : null;
    state.valueMax = ok ? maxVal : null;
    state.valueIncludeUnstated = $("rmValueUnstated")?.checked !== false;
    if ($("valueMin")) $("valueMin").value = minVal !== null ? minVal : "";
    if ($("valueMax")) $("valueMax").value = maxVal !== null ? maxVal : "";
    if (typeof renderRows === "function") renderRows();
    updateRightmoveResultsCount();
  };
  rmMinVal?.addEventListener("change", handleValueChange);
  rmMaxVal?.addEventListener("change", handleValueChange);
  $("rmValueUnstated")?.addEventListener("change", handleValueChange);

  // 7. Date selects
  const rmDateSelect = $("rmDateAddedSelect");
  const rmQuickDate = $("rmQuickDate");
  const handleDateChange = (val) => {
    state.dateFilterPreset = val;
    state.dateFilterActive = val !== "all";
    if (rmDateSelect) rmDateSelect.value = val;
    if (rmQuickDate) rmQuickDate.value = val;
    if (typeof renderRows === "function") renderRows();
    updateRightmoveResultsCount();
  };
  rmDateSelect?.addEventListener("change", (e) => handleDateChange(e.target.value));
  rmQuickDate?.addEventListener("change", (e) => handleDateChange(e.target.value));

  // 8. Modern AI Match Score Slider
  initRmFitSlider();

  // 9. Status pills
  const statusContainer = $("rmStatusPills");
  if (statusContainer) {
    statusContainer.querySelectorAll(".rm-pill").forEach(pill => {
      pill.addEventListener("click", () => {
        statusContainer.querySelectorAll(".rm-pill").forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        const st = pill.dataset.status || "opportunities";
        state.statusFilter = st === "awarded" ? "awards" : st; // the filters below know the Awarded tab as "awards"
        const chkOpp = $("chkOpportunities");
        const chkAwarded = $("chkAwarded");
        if (chkOpp && chkAwarded) {
          if (st === "opportunities") { chkOpp.checked = true; chkAwarded.checked = false; }
          else if (st === "awarded" || st === "awards") { chkOpp.checked = false; chkAwarded.checked = true; }
          else { chkOpp.checked = true; chkAwarded.checked = true; }
        }
        lsSet(LS_STATUS_FILTER, state.statusFilter);
        savePrefsToServer({ status_filter: state.statusFilter });
        if (typeof renderRows === "function") renderRows();
        updateRightmoveResultsCount();
      });
    });
  }
}

function updateRightmoveResultsCount() {
  const countEl = $("rmResultsCount");
  if (!countEl) return;
  const rows = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []);
  countEl.textContent = `${rows.length.toLocaleString()} results`;
}

function toggleShowAllRmCountries(show) {
  state.showAllRmCountries = !!show;
  renderRightmoveFocusFilters();
}

// The country pills under Countries (#rmCountryPills): every country, the ticked ones first, five unless "show all".
function rmCountryPillsModel() {
  const activeCountries = Array.isArray(state.managedCountries) && state.managedCountries.length > 0
    ? state.managedCountries
    : DEFAULT_MANAGED_COUNTRIES;
  // Every country is offered, the ticked ones first: listing only the ticked ones meant a country unticked here could not be
  // ticked again without going to My profile (10 Dec live test D.2).
  const all = getAvailableCountries();
  const available = all.filter(c => activeCountries.includes(c.name)).concat(all.filter(c => !activeCountries.includes(c.name)));
  const countriesToRender = state.showAllRmCountries ? available : available.slice(0, 5);
  return { pills: countriesToRender.map(c => ({ name: c.name, flag: flagModel(c.code, c.name), active: state.managedCountries.includes(c.name) })) };
}
// Phase 3 step 8 (filters): the pills carry what they do in data attributes (data-rm-country, data-rm-manage-countries,
// data-rm-portal, data-rm-all-portals), read by one listener on each list, so React can draw them (no inline onclick).
function rmCountryPillsHtml(m) {
  return m.pills.map(c => `<button type="button" class="rm-pill${c.active ? " active" : ""}" data-rm-country="${esc(c.name)}">${flagViewHtml(c.flag)} ${esc(c.name)}</button>`).join("")
    + `<button type="button" class="rm-pill" data-rm-manage-countries="1" title="Manage all international countries in My Profile">⚙️ Manage in Profile</button>`;
}

// The portal pills under Portals (#rmPortalPills): "All portals", then the portals of the ticked countries, the chosen ones
// first. The order is kept while the picker is open, so a pill does not jump away from under the pointer.
function rmPortalPillsModel() {
  let activePortals = PORTALS;
  if (state.managedCountries && state.managedCountries.length > 0) {
    activePortals = PORTALS.filter(p => state.managedCountries.includes(p.country));
    if (activePortals.length === 0) activePortals = PORTALS;
  }
  const pickerOpen = !!$("popPortals") && !$("popPortals").classList.contains("hidden");
  const isOn = (p) => !_selectedPortals || _selectedPortals.has(p.id);
  if (!pickerOpen || !_portalPickerOrder) {
    // chosen first; within each group the five main portals (DEFAULT_PORTAL_IDS) lead, in that order, then the rest
    const main = (p) => { const i = DEFAULT_PORTAL_IDS.indexOf(p.id); return i < 0 ? DEFAULT_PORTAL_IDS.length : i; };
    const group = (list) => list.map((p, i) => [p, i]).sort((a, b) => main(a[0]) - main(b[0]) || a[1] - b[1]).map(([p]) => p);
    _portalPickerOrder = [...group(activePortals.filter(isOn)), ...group(activePortals.filter((p) => !isOn(p)))].map((p) => p.id);
  }
  const rank = new Map(_portalPickerOrder.map((id, i) => [id, i]));
  activePortals = activePortals.slice().sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e3) - (rank.has(b.id) ? rank.get(b.id) : 1e3));
  // "All portals" in one click (re-test T4): the picker used to open on a single portal with no way back but ticking each one.
  return {
    allSelected: !_selectedPortals || activePortals.every((p) => _selectedPortals.has(p.id)),
    pills: activePortals.map(p => ({ id: p.id, label: p.label || p.id, flag: portalFlagModel(p), active: isOn(p) })),
  };
}
function rmPortalPillsHtml(m) {
  return `<button type="button" class="rm-pill${m.allSelected ? " active" : ""}" data-rm-all-portals="1"><span>All portals</span></button>`
    + m.pills.map(p => `<button type="button" class="rm-pill${p.active ? " active" : ""}" data-rm-portal="${esc(p.id)}">${flagViewHtml(p.flag)}<span>${esc(p.label)}</span></button>`).join("");
}

$("rmCountryPills")?.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-rm-country], [data-rm-manage-countries]");
  if (!pill) return;
  if (pill.dataset.rmCountry != null) toggleRightmoveCountry(pill.dataset.rmCountry);
  else openProfile("countries");
});
$("rmPortalPills")?.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-rm-portal], [data-rm-all-portals]");
  if (!pill) return;
  if (pill.dataset.rmPortal != null) toggleRightmovePortal(pill.dataset.rmPortal);
  else selectAllRightmovePortals();
});

function drawRmCountryPills() {
  const el = $("rmCountryPills");
  if (!el) return;
  const m = rmCountryPillsModel();
  if (!window.TFDraw || !window.TFDraw("rmCountryPills", el, m)) el.innerHTML = rmCountryPillsHtml(m);
}
function drawRmPortalPills() {
  const el = $("rmPortalPills");
  if (!el) return;
  const m = rmPortalPillsModel();
  if (!window.TFDraw || !window.TFDraw("rmPortalPills", el, m)) el.innerHTML = rmPortalPillsHtml(m);
}

// The React screens arrive after the first draw: the filters are drawn again with them (Phase 3 step 8, filters).
window.addEventListener("tf:react-screens", () => {
  drawRmCountryPills();
  drawRmPortalPills();
  const ukGrp = $("rmUkCountyGroup");
  if (ukGrp && !ukGrp.classList.contains("hidden") && typeof renderRmCountyMultiSelect === "function") {
    renderRmCountyMultiSelect(state.managedCountries.includes("United Kingdom"), state.managedCountries.includes("Ireland"));
  }
  if (typeof renderSearchChips === "function") renderSearchChips();
  const line = $("portalSummaryChips");
  if (line && typeof renderPortalSummary === "function") { line._html = ""; renderPortalSummary(); }
});

function renderRightmoveFocusFilters() {
  // A. Country Pills
  drawRmCountryPills();

  // B. Render County Selector (Multi-Select)
  const ukGrp = $("rmUkCountyGroup");
  const countyLabel = $("rmCountyLabel");
  if (ukGrp) {
    const hasUk = state.managedCountries.includes("United Kingdom");
    const hasIreland = state.managedCountries.includes("Ireland");

    if ((hasUk || hasIreland) && typeof UK_COUNTIES !== "undefined") {
      ukGrp.classList.remove("hidden");
      if (countyLabel) countyLabel.textContent = "County";
      renderRmCountyMultiSelect(hasUk, hasIreland);
    } else {
      ukGrp.classList.add("hidden");
    }
  }

  // C. Portal Pills
  drawRmPortalPills();

  // D. Sync Values
  if ($("rmSearchInput")) $("rmSearchInput").value = state.q || "";
  if ($("rmSearchKeywordInput")) $("rmSearchKeywordInput").value = state.q || "";
  if ($("rmValueMin")) $("rmValueMin").value = state.valueMin !== null ? String(state.valueMin) : "";
  if ($("rmValueMax")) $("rmValueMax").value = state.valueMax !== null ? String(state.valueMax) : "";
  if (typeof syncAllDatePills === "function") syncAllDatePills(state.dateFilterPreset || "all");
  if ($("rmQuickDate")) $("rmQuickDate").value = state.dateFilterPreset || "all";
  if (typeof renderSearchChips === "function") renderSearchChips();

  // E. Update Count
  updateRightmoveResultsCount();
}

function toggleRightmoveCountry(countryName) {
  toggleManagedCountry(countryName);
  renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
}

function selectAllRightmovePortals() {
  _selectedPortals = null;   // null means ALL
  savePortalSelection();
  renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

function toggleRightmovePortal(portalId) {
  if (!_selectedPortals) {
    _selectedPortals = new Set(PORTALS.map(p => p.id));
  }
  if (_selectedPortals.has(portalId)) {
    _selectedPortals.delete(portalId);
  } else {
    _selectedPortals.add(portalId);
  }
  savePortalSelection();
  renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

function initCollapsiblePanels() {
  const handleToggleSidebar = () => {
    if (state.focusMode) {
      toggleFocusMode(false);
      setSidebarCollapsed(false);
      localStorage.setItem(storageKey(LS_SIDEBAR_COLLAPSED), "0");
      savePrefsToServer({ sidebar_collapsed: "0" });
      return;
    }
    
    const sidebar = $("filterSidebar");
    const next = !sidebar?.classList.contains("sidebar--collapsed");
    setSidebarCollapsed(next);
    const val = next ? "1" : "0";
    localStorage.setItem(storageKey(LS_SIDEBAR_COLLAPSED), val);
    savePrefsToServer({ sidebar_collapsed: val });
  };

  $("btnToggleSidebar")?.addEventListener("click", handleToggleSidebar);
  $("btnExpandSidebarTopbar")?.addEventListener("click", () => {
    if (state.focusMode) {
      toggleFocusMode(false);
      return;
    }
    setSidebarCollapsed(false);
    localStorage.setItem(storageKey(LS_SIDEBAR_COLLAPSED), "0");
    savePrefsToServer({ sidebar_collapsed: "0" });
  });

  $("btnFocusMode")?.addEventListener("click", () => toggleFocusMode());
  $("btnFocusModeTopbar")?.addEventListener("click", () => toggleFocusMode());
  $("btnResetAllFilters")?.addEventListener("click", resetAllFilters);
  $("btnResetAllFiltersFocus")?.addEventListener("click", resetAllFilters);

  initRightmoveFocusFilters();
}

function resetAllFilters() {
  const hadSearch = !!(state.q || "").trim() || !!state.jobId;
  // 1. Search keyword & scope
  state.q = "";
  state.searchedQ = "";
  state.keywordScope = "all";
  lsSet(LS_KEYWORD_SCOPE, "all");
  if ($("keywordScopeSelect")) $("keywordScopeSelect").value = "all";
  if ($("rmKeywordScopeSelect")) $("rmKeywordScopeSelect").value = "all";
  if (typeof updateScopeLabelAndHint === "function") updateScopeLabelAndHint("all");
  _resetCollapsedMatchGroups();
  const qInput = $("q");
  if (qInput) qInput.value = "";
  if ($("rmSearchInput")) $("rmSearchInput").value = "";
  if ($("rmSearchKeywordInput")) $("rmSearchKeywordInput").value = "";
  updateTermCount();
  if (typeof updateActiveSearchKeywordBadge === "function") updateActiveSearchKeywordBadge();

  // 2. Portals/Countries picker selection. The countries are the account's own setting (My profile), not a filter: Clear all
  // set them back to the UK alone and saved that, so Ireland was gone from every later search (10 Dec live test D.9).

  state.selectedUkCounties = typeof UK_COUNTIES !== "undefined" ? UK_COUNTIES.map(c => c.name) : [];
  lsSet(LS_UK_COUNTIES, state.selectedUkCounties);
  state._portalsSectionExpanded = false;
  state._countySectionExpanded = false;
  if (typeof updatePortalsAccordionState === "function") updatePortalsAccordionState();
  if (typeof updateCountyAccordionState === "function") updateCountyAccordionState();
  if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();

  _selectedPortals = null;
  lsSet(LS_PORTAL, null);
  if (state.meta) state.meta.source_counts = {};

  renderCountryBadges();
  renderManageCountriesList("");
  renderPortalsInCountries();

  if (typeof syncNativeScope === "function") syncNativeScope();
  if (typeof updatePickerLabel === "function") updatePickerLabel();

  // 3. Match / Fit. The company stays: clearing filters is not choosing "No profile" (re-test 4 Dec, C2).
  state.fitMin = null;
  updateRmFitSliderUI(0);
  const slider = $("fitThresholdSlider");
  if (slider) slider.value = 0;
  const valLabel = $("fitThresholdVal");
  if (valLabel) valLabel.textContent = "All";
  updateFitControlsVisibility();

  // 4. Status Filter (Show)
  const chkOpp = $("chkOpportunities");
  const chkAwarded = $("chkAwarded");
  if (chkOpp && chkAwarded) {
    chkOpp.checked = true;
    chkAwarded.checked = false;
  }
  state.statusFilter = "opportunities";
  lsSet(LS_STATUS_FILTER, "opportunities");
  savePrefsToServer({ status_filter: "opportunities" });

  // 5. Date filter
  const dateContainer = $("datePillsContainer");
  if (dateContainer) {
    dateContainer.querySelectorAll(".pill").forEach(p => {
      if (p.dataset.days === "all") p.classList.add("active");
      else p.classList.remove("active");
    });
  }
  state.dateFilterPreset = "all";
  state.dateFilterActive = false;
  state.dateFilterValueMin = null;
  state.dateFilterValueMax = null;

  const sliderStart = $("dateSliderStart");
  const sliderEnd = $("dateSliderEnd");
  if (sliderStart && sliderEnd) {
    sliderStart.value = sliderStart.min;
    sliderEnd.value = sliderEnd.max;
  }
  if (typeof updateDateSliderDisplay === "function") updateDateSliderDisplay();

  // 6. Source Filter
  state.sourceFilter = "all";
  if ($("sourceFilter")) $("sourceFilter").value = "all";

  resetDistanceFilter();

  // 7. Value range
  state.valueIncludeUnstated = true;
  if ($("rmValueUnstated")) $("rmValueUnstated").checked = true;
  state.valueMin = null;
  state.valueMax = null;
  ["rmValueMin", "rmValueMax", "valueMin", "valueMax"].forEach((id) => { if ($(id)) $(id).value = ""; });
  checkValueRange(null, null);
  const btnClear = $("btnClearValue");
  if (btnClear) btnClear.disabled = true;

  // 8. A search that is cleared leaves no results and no search in the address: the old rows were scored for a profile that is now "No profile",
  // and q= in the URL would bring the search back on refresh (Re-test 8 T4)
  if (hadSearch) {
    stopSearchPoll();
    _searchGeneration++;
    state.jobId = null;
    state.total = null;
    state.rows = [];
    state.selectedKeys?.clear();
    state.searchPhase = "complete";
    try {
      const u = new URL(location.href);
      for (const k of ["q", "mode", "portals", "scope", ...(SearchUrl.FILTER_KEYS || [])]) u.searchParams.delete(k);
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (_) { /* no history */ }
    try { renderPortalSummary(); updateStopButton(); updateSearchProgressUI(); } catch (_) { /* nothing to summarise */ }
  }

  // 9. Update summaries & trigger rendering
  if (typeof updateExplanationText === "function") updateExplanationText();
  updateFilterSidebarSummary();

  renderRightmoveFocusFilters();

  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
}

function maybeShowWelcomeDashboard() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("welcome") === "1") {
    history.replaceState({}, "", window.location.pathname);
  }
}

// Stripe's billing portal "Return to tender" link lands here (see
// create_portal_session's return_url) — reopen the in-app pricing modal
// instead of leaving the user on a bare page.
function maybeOpenBillingFromReturn() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("openBilling") === "1") {
    history.replaceState({}, "", window.location.pathname);
    if (typeof openPricingModal === "function") openPricingModal();
    return;
  }

  // Checkout's success_url / cancel_url, and the direct-downgrade redirect, all land back
  // here too (see create_checkout_session) — same reasoning: land back in the app the user
  // was using, not the standalone pricing.html page, with a toast confirming what happened.
  if (params.get("billing_success") === "1") {
    const sessionId = params.get("session_id");
    history.replaceState({}, "", window.location.pathname);
    if (sessionId) {
      fetch("/api/billing/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId }),
      })
        .then(res => res.json())
        .then(data => {
          if (data?.ok) {
            cpShowToast(`Payment successful! You now have ${data.balance} credits.`, "success");
            refreshCredits();
          } else {
            showToastError(data?.error || "Payment received, but we couldn't confirm it automatically — check Billing & credits.");
          }
        })
        .catch(() => showToastError("Payment received, but we couldn't confirm it automatically — check Billing & credits."))
        .finally(() => { if (typeof openPricingModal === "function") openPricingModal(); });
    } else if (typeof openPricingModal === "function") {
      openPricingModal();
    }
  } else if (params.get("billing_cancelled") === "1") {
    history.replaceState({}, "", window.location.pathname);
    cpShowToast("Payment cancelled — no changes were made.", "info");
    if (typeof openPricingModal === "function") openPricingModal();
  } else if (params.get("billing_downgraded") === "1") {
    const plan = params.get("plan") || "";
    history.replaceState({}, "", window.location.pathname);
    cpShowToast(`Your plan will switch to ${plan ? planDisplayName(plan) : "the new plan"} at the end of your current billing period.`, "success");
    refreshCredits();
    if (typeof openPricingModal === "function") openPricingModal();
  } else if (params.get("billing_kept") === "1") {
    const plan = params.get("plan") || "";
    history.replaceState({}, "", window.location.pathname);
    cpShowToast(`You are staying on ${planDisplayName(plan)}. The scheduled change is cancelled.`, "success");
    refreshCredits();
    if (typeof openPricingModal === "function") openPricingModal();
  }
}

