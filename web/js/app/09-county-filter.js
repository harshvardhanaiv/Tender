// ── UK County Filter State and Management ──────────────────────────────
if (!state.selectedUkCounties) {
  const _savedCountiesEarly = lsGet(LS_UK_COUNTIES, null);
  // null = never saved → default all. [] = user explicitly cleared → respect it.
  state.selectedUkCounties = _savedCountiesEarly === null
    ? []
    : (Array.isArray(_savedCountiesEarly) ? _savedCountiesEarly : []);
}

function isCountyFilterActive() {
  if (Array.isArray(state.managedCountries) && state.managedCountries.length > 0) {
    return state.managedCountries.includes("United Kingdom") || state.managedCountries.includes("Ireland");
  }
  return true;
}

function isUkCountryActive() {
  return isCountyFilterActive();
}

function updateUkCountyFilterVisibility() {
  const section = $("ukCountyFilterSection");
  if (!section) return;

  const isActive = isCountyFilterActive();
  if (isActive) {
    section.classList.remove("hidden");
    renderCountyFilterList($("countyFilterSearchInput")?.value || "");
    updateCountyFilterSummary();
  } else {
    section.classList.add("hidden");
  }

  // Sync Filter Mode multi-select if visible
  const hasUk = !Array.isArray(state.managedCountries) || state.managedCountries.length === 0 || state.managedCountries.includes("United Kingdom");
  const hasIreland = !Array.isArray(state.managedCountries) || state.managedCountries.length === 0 || state.managedCountries.includes("Ireland");
  if ((hasUk || hasIreland) && typeof renderRmCountyMultiSelect === "function") {
    renderRmCountyMultiSelect(hasUk, hasIreland);
  }
}

function updateCountyFilterSummary() {
  const countEl = $("countyFilterCount");
  const clearBtn = $("btnClearCountyFilter");
  const sepEl = $("countyFilterActionSep");
  const count = state.selectedUkCounties ? state.selectedUkCounties.length : 0;

  if (countEl) {
    countEl.textContent = count > 0 ? `${count} Counties Selected` : "0 selected";
  }
  if (clearBtn) {
    if (count > 0) {
      clearBtn.classList.remove("hidden");
      if (sepEl) sepEl.classList.remove("hidden");
    } else {
      clearBtn.classList.add("hidden");
      if (sepEl) sepEl.classList.add("hidden");
    }
  }
  if (typeof updateCountyAccordionState === "function") updateCountyAccordionState();
}

const REGION_BADGES = {
  "Ireland": "IE",
  "England": "EN",
  "Scotland": "SCT",
  "Wales": "WAL",
  "Northern Ireland": "NI"
};

const REGIONS_ORDER = ["England", "Scotland", "Wales", "Northern Ireland", "Ireland"];
const LS_COUNTY_REGIONS_EXPANDED = "etenders_county_regions_expanded";

function getCountyRegionExpandedMap() {
  try {
    const raw = localStorage.getItem(LS_COUNTY_REGIONS_EXPANDED);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return null;
}

function setCountyRegionExpandedMap(map) {
  try {
    localStorage.setItem(LS_COUNTY_REGIONS_EXPANDED, JSON.stringify(map));
  } catch (_) {}
}

const LS_ACTIVE_COUNTIES_COLLAPSED = "etenders_active_counties_collapsed";

function getActiveCountiesCollapsed() {
  try {
    return localStorage.getItem(LS_ACTIVE_COUNTIES_COLLAPSED) === "1";
  } catch (_) {
    return false;
  }
}

function setActiveCountiesCollapsed(collapsed) {
  try {
    localStorage.setItem(LS_ACTIVE_COUNTIES_COLLAPSED, collapsed ? "1" : "0");
  } catch (_) {}
}

window.toggleActiveCountiesCollapse = function () {
  const isCurrentlyCollapsed = typeof state._activeCountiesCollapsed === "boolean"
    ? state._activeCountiesCollapsed
    : getActiveCountiesCollapsed();
  
  state._activeCountiesCollapsed = !isCurrentlyCollapsed;
  setActiveCountiesCollapsed(state._activeCountiesCollapsed);

  const container = $("activeCountiesChipsContainer");
  const chevron = $("activeCountiesChevron");
  const toggleText = $("activeCountiesToggleText");

  if (container) {
    container.style.display = state._activeCountiesCollapsed ? "none" : "flex";
  }
  if (chevron) {
    chevron.textContent = state._activeCountiesCollapsed ? "▶" : "▼";
  }
  if (toggleText) {
    toggleText.textContent = state._activeCountiesCollapsed ? "Show" : "Hide";
  }
};

function renderCountyFilterList(filterText = "") {
  const listEl = $("countyFilterList");
  if (!listEl) return;

  // Scroll positions are only worth keeping when the list is on screen: reading them makes the browser lay
  // out the page there and then, which at start-up (sidebar hidden) was pure cost.
  const listShown = !listEl.closest(".filter-sidebar.focus-mode-hidden, .hidden");
  const scrollPositions = {};
  if (listShown) listEl.querySelectorAll('.county-region-body').forEach(el => {
    if (el.id) scrollPositions[el.id] = el.scrollTop;
  });
  const sidebarBody = listShown ? document.querySelector('.filter-sidebar__body') : null;
  const sidebarScroll = sidebarBody ? sidebarBody.scrollTop : null;

  const counties = window.UK_COUNTIES || [];
  const query = (filterText || "").toLowerCase().trim();

  const grouped = {
    "England": [],
    "Scotland": [],
    "Wales": [],
    "Northern Ireland": [],
    "Ireland": []
  };

  for (const c of counties) {
    if (grouped[c.region]) {
      grouped[c.region].push(c);
    }
  }

  const hasManaged = Array.isArray(state.managedCountries) && state.managedCountries.length > 0;
  const isIrelandActive = !hasManaged || state.managedCountries.includes("Ireland");
  const isUkActive = !hasManaged || state.managedCountries.includes("United Kingdom");

  let html = "";

  const savedExpandedMap = state._countyRegionExpanded || getCountyRegionExpandedMap();

  for (const regionName of REGIONS_ORDER) {
    if (regionName === "Ireland" && !isIrelandActive) continue;
    if (regionName !== "Ireland" && !isUkActive) continue;

    const regionCounties = grouped[regionName] || [];
    const matchingCounties = regionCounties.filter(c => 
      !query || c.name.toLowerCase().includes(query)
    );

    if (query && matchingCounties.length === 0) {
      continue;
    }

    const selectedInRegion = regionCounties.filter(c => 
      Array.isArray(state.selectedUkCounties) && state.selectedUkCounties.includes(c.name)
    ).length;

    const badgeCode = REGION_BADGES[regionName] || "UK";
    const isSearching = Boolean(query);
    const regionKey = regionName.replace(/\s+/g, "_");

    let isExpanded = isSearching;
    if (!isExpanded) {
      if (savedExpandedMap && typeof savedExpandedMap[regionKey] === "boolean") {
        isExpanded = savedExpandedMap[regionKey];
      } else if (selectedInRegion > 0) {
        isExpanded = true;
      } else {
        isExpanded = false;
      }
    }

    const matchingSelectedCount = matchingCounties.filter(c => 
      Array.isArray(state.selectedUkCounties) && state.selectedUkCounties.includes(c.name)
    ).length;
    const isAllRegionSelected = matchingCounties.length > 0 && matchingSelectedCount === matchingCounties.length;
    const isRegionIndeterminate = matchingSelectedCount > 0 && !isAllRegionSelected;
    const countLabel = isSearching
      ? (matchingSelectedCount > 0 ? `${matchingSelectedCount} of ${matchingCounties.length} selected` : `${matchingCounties.length} ${matchingCounties.length === 1 ? 'county' : 'counties'}`)
      : (selectedInRegion > 0 ? `${selectedInRegion} of ${regionCounties.length} selected` : `${regionCounties.length} counties`);

    html += `
      <div class="county-region-group" style="border:1px solid var(--border); border-radius:6px; overflow:hidden; background:var(--card); margin-bottom:4px;">
        <button type="button" class="county-region-header" onclick="toggleCountyRegionAccordion('${regionKey}')"
          style="width:100%; display:flex; justify-content:space-between; align-items:center; padding:7px 10px; font-size:12px; font-weight:600; background:var(--surface-2); border:none; cursor:pointer; text-align:left; gap:8px;">
          <div style="display:flex; align-items:center; gap:6px; min-width:0; flex:1;">
            <span style="font-size:9.5px; font-weight:700; background:var(--surface-1); color:var(--text); padding:1px 5px; border-radius:3px; border:1px solid var(--border); flex-shrink:0;">${badgeCode}</span>
            <span style="font-weight:700; font-size:12px; color:var(--text); white-space:nowrap;">${esc(regionName)}</span>
            <span style="font-size:11px; color:var(--muted); font-weight:500;">(${matchingCounties.length})</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            ${selectedInRegion > 0 ? `
              <span style="font-size:10px; color:var(--primary); font-weight:700; background:var(--primary-bg, #eff6ff); border:1px solid rgba(37,99,235,0.25); padding:1px 6px; border-radius:10px; white-space:nowrap;">
                ${selectedInRegion} sel
              </span>
            ` : ''}
            <span id="chevron_${regionKey}" style="font-size:9.5px; color:var(--muted);">${isExpanded ? "▲" : "▼"}</span>
          </div>
        </button>
        <div id="regionBody_${regionKey}" class="county-region-body ${isExpanded ? "" : "hidden"}" style="max-height:175px; overflow-y:auto; padding:6px 8px; display:flex; flex-direction:column; gap:2px; background:var(--card);">
          <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 6px 6px 6px; margin-bottom:4px; border-bottom:1px solid var(--border); font-size:11px;">
            <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:11px; font-weight:600; color:var(--primary); margin:0; user-select:none;">
              <input type="checkbox" class="county-region-select-all" data-indeterminate="${isRegionIndeterminate ? 'true' : 'false'}" ${isAllRegionSelected ? "checked" : ""}
                onchange="event.stopPropagation(); toggleSelectAllRegionCounties(${jsArg(regionName)}, this.checked)"
                style="cursor:pointer; margin:0; accent-color:var(--primary);" />
              <span>Select all</span>
            </label>
            <span style="color:var(--muted); font-weight:600; font-size:11px;">${countLabel}</span>
          </div>
          ${matchingCounties.map(c => {
            const isChecked = Array.isArray(state.selectedUkCounties) && state.selectedUkCounties.includes(c.name);
            return `
              <label class="manage-country-item" style="display:flex; align-items:center; gap:8px; padding:4px 6px; border-radius:4px; cursor:pointer; font-size:12px; transition:background 0.15s;">
                <input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleCountySelection(${jsArg(c.name)}, this.checked)">
                <span style="flex:1; font-weight:500; font-size:12px; color:var(--text);">${esc(c.name)}</span>
              </label>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  if (!html) {
    html = `<div style="font-size:11px; color:var(--muted); padding:8px; text-align:center;">No matching counties found</div>`;
  }

  listEl.innerHTML = html;
  listEl.querySelectorAll('.county-region-select-all').forEach(cb => {
    if (cb.dataset.indeterminate === 'true') {
      cb.indeterminate = true;
    }
  });

  listEl.querySelectorAll('.county-region-body').forEach(el => {
    if (el.id && scrollPositions[el.id] !== undefined) {
      el.scrollTop = scrollPositions[el.id];
    }
  });

  if (sidebarBody && sidebarScroll !== null) {
    sidebarBody.scrollTop = sidebarScroll;
    requestAnimationFrame(() => {
      sidebarBody.scrollTop = sidebarScroll;
    });
  }
}

window.toggleCountyRegionAccordion = function (regionKey) {
  if (!state._countyRegionExpanded) {
    state._countyRegionExpanded = getCountyRegionExpandedMap() || {};
  }
  const current = typeof state._countyRegionExpanded[regionKey] === "boolean" 
    ? state._countyRegionExpanded[regionKey] 
    : false;
  state._countyRegionExpanded[regionKey] = !current;
  setCountyRegionExpandedMap(state._countyRegionExpanded);

  const body = $("regionBody_" + regionKey);
  const chevron = $("chevron_" + regionKey);
  if (body) {
    const isHidden = !state._countyRegionExpanded[regionKey];
    body.classList.toggle("hidden", isHidden);
    if (chevron) chevron.textContent = isHidden ? "▼" : "▲";
  }
};

function onCountySelectionChanged() {
  if (!Array.isArray(state.selectedUkCounties) || !state.selectedUkCounties.length) state.selectedUkCounties = allCountyNames();
  const sidebarBody = document.querySelector(".filter-sidebar__body");
  const sidebarScroll = sidebarBody ? sidebarBody.scrollTop : null;

  // a link's or a saved search's counties are for this search: the counties the reader picked stay remembered
  if (!state._applyingFilters) lsSet(LS_UK_COUNTIES, state.selectedUkCounties);
  if (typeof applyCountyRegionPortalScoping === "function") applyCountyRegionPortalScoping();
  renderCountyFilterList($("countyFilterSearchInput")?.value || "");
  updateCountyFilterSummary();

  // Instant client-side re-render
  if (typeof renderRows === "function") {
    renderRows();
  }
  if (typeof updateResultsTotal === "function") {
    updateResultsTotal();
  }
  if (typeof renderPortalsInCountries === "function") {
    renderPortalsInCountries();
  }
  if (typeof updateFocusPillSummaries === "function") {
    updateFocusPillSummaries();
  }
  if (typeof savePrefsToServer === "function" && !state._applyingFilters) {
    savePrefsToServer({ selected_uk_counties: JSON.stringify(state.selectedUkCounties) });
  }
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();

  if (sidebarBody && sidebarScroll !== null) {
    sidebarBody.scrollTop = sidebarScroll;
    requestAnimationFrame(() => {
      sidebarBody.scrollTop = sidebarScroll;
    });
  }
}

window.selectAllCounties = function () {
  const hasManaged = Array.isArray(state.managedCountries) && state.managedCountries.length > 0;
  const isIrelandActive = !hasManaged || state.managedCountries.includes("Ireland");
  const isUkActive = !hasManaged || state.managedCountries.includes("United Kingdom");

  const activeCounties = (window.UK_COUNTIES || []).filter(c => {
    if (c.region === "Ireland") return isIrelandActive;
    return isUkActive;
  }).map(c => c.name);

  state.selectedUkCounties = Array.from(new Set([...(state.selectedUkCounties || []), ...activeCounties]));
  onCountySelectionChanged();
};

window.toggleSelectAllRegionCounties = function (regionName, forceCheck) {
  if (!Array.isArray(state.selectedUkCounties)) {
    state.selectedUkCounties = [];
  }
  const query = ($("countyFilterSearchInput")?.value || "").trim().toLowerCase();
  const allRegionCounties = (window.UK_COUNTIES || []).filter(c => c.region === regionName);
  const targetCounties = (query
    ? allRegionCounties.filter(c => c.name.toLowerCase().includes(query))
    : allRegionCounties
  ).map(c => c.name);

  const allSelected = targetCounties.length > 0 && targetCounties.every(name => state.selectedUkCounties.includes(name));
  const shouldSelect = typeof forceCheck === "boolean" ? forceCheck : !allSelected;

  if (!shouldSelect) {
    state.selectedUkCounties = state.selectedUkCounties.filter(name => !targetCounties.includes(name));
  } else {
    for (const name of targetCounties) {
      if (!state.selectedUkCounties.includes(name)) {
        state.selectedUkCounties.push(name);
      }
    }
  }

  onCountySelectionChanged();
};

window.toggleCountySelection = function (countyName, isChecked) {
  if (!Array.isArray(state.selectedUkCounties)) {
    state.selectedUkCounties = [];
  }
  if (isChecked) {
    if (!state.selectedUkCounties.includes(countyName)) {
      state.selectedUkCounties.push(countyName);
    }
  } else {
    state.selectedUkCounties = state.selectedUkCounties.filter(c => c !== countyName);
  }

  onCountySelectionChanged();
};

window.clearCountyFilter = function () {
  state.selectedUkCounties = allCountyNames();
  if ($("countyFilterSearchInput")) $("countyFilterSearchInput").value = "";
  onCountySelectionChanged();
};

function setupCountyFilterUI() {
  const hideUnstated = $("chkHideUnstatedLocation");
  if (hideUnstated) {
    hideUnstated.checked = !!state.hideLocationNotStated;
    hideUnstated.addEventListener("change", () => {
      state.hideLocationNotStated = hideUnstated.checked;
      lsSet(LS_HIDE_UNSTATED_LOCATION, state.hideLocationNotStated);
      if (typeof renderRows === "function") renderRows();
      if (typeof updateResultsTotal === "function") updateResultsTotal();
      if (typeof renderPortalSummary === "function") renderPortalSummary();
    });
  }
  const searchInput = $("countyFilterSearchInput");
  const selectAllBtn = $("btnSelectAllCountyFilter");
  const clearBtn = $("btnClearCountyFilter");

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      renderCountyFilterList(e.target.value);
    });
  }

  if (selectAllBtn) {
    selectAllBtn.addEventListener("click", () => {
      window.selectAllCounties();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      window.clearCountyFilter();
    });
  }

  updateUkCountyFilterVisibility();
}

let _activeCountyRegionFilter = "all";

// Which portals are actually relevant to each nation. Find a Tender / Contracts Finder are
// UK-wide so stay in for every UK nation; the nation-specific portals are added only when that
// nation is actually in scope.
const REGION_PORTAL_IDS = {
  "Ireland": ["etenders_ie"],
  "England": ["find_tender", "contracts_finder", "gca_agreements", "procontract", "yortender", "nepo_open"],
  "Scotland": ["find_tender", "contracts_finder", "gca_agreements", "pcs"],
  "Wales": ["find_tender", "contracts_finder", "gca_agreements", "sell2wales"],
  "Northern Ireland": ["find_tender", "contracts_finder", "gca_agreements", "etenders_ni"]
};

// Keeps the portal filter in sync with whichever nations the selected counties belong to, e.g.
// picking only Scottish counties drops Ireland/Wales/NI's portals from the search. An empty
// selection, or one that still touches every nation, means no real narrowing -- portals reset
// to "all" in that case rather than being left at whatever they were narrowed to before.
// Explains an active narrowing inside the "Portals and sources" popover, e.g. "Narrowed to
// Ireland, England based on your county selection" -- so "4 of 6 portals" isn't an unexplained
// number. Hidden entirely when nothing is narrowed. Recomputed on every call (not just when the
// narrowing changes) so a fresh page load restoring an already-narrowed state still shows it.
function updatePortalScopeHint(regionsPresent) {
  const hint = $("portalScopeHint");
  if (!hint) return;
  if (!regionsPresent || regionsPresent.size === 0) {
    hint.classList.add("hidden");
    hint.textContent = "";
    return;
  }
  const names = REGIONS_ORDER.filter(r => regionsPresent.has(r));
  hint.textContent = `Narrowed to portals for: ${names.join(", ")} (based on your county selection)`;
  hint.classList.remove("hidden");
}



function countyRegionPortals() {
  return PortalPrefs.regionPortals({
    selectedCounties: state.selectedUkCounties,
    counties: UK_COUNTIES,
    regionPortalIds: REGION_PORTAL_IDS,
    currentSelected: _selectedPortals ? [..._selectedPortals] : null,
    optInIds: NEW_PORTAL_IDS,
  });
}

// The portals the county selection allows, as a Set, or null when it narrows nothing (no county picked, or
// counties from every nation). Picking an Ireland county allows only the Ireland portal; a Scottish county
// allows the UK-wide portals plus Public Contracts Scotland, and so on. Everything else is disabled in the
// list. The reader's own ticks are never rewritten: unticking is remembered, and widening the counties again
// gives back exactly the choice they had.
function countyAllowedPortals() {
  if (typeof UK_COUNTIES === "undefined" || typeof PortalPrefs === "undefined") return null;
  const { portalIds } = PortalPrefs.regionPortals({
    selectedCounties: state.selectedUkCounties,
    counties: UK_COUNTIES,
    regionPortalIds: REGION_PORTAL_IDS,
    currentSelected: null,
    optInIds: [],
  });
  return portalIds;
}

function isPortalEnabled(id) {
  const allowed = countyAllowedPortals();
  return !allowed || allowed.has(id);
}

// Ticked by the reader (or by default) AND allowed by the county selection.
function isPortalChosen(id) {
  return isPortalEnabled(id) && (!_selectedPortals || _selectedPortals.has(id));
}

var _lastPortalAllowKey = "\u0000";
function applyCountyRegionPortalScoping() {
  if (typeof UK_COUNTIES === "undefined") return;

  const { portalIds: relevantPortalIds, regions: regionsPresent } = countyRegionPortals();

  updatePortalScopeHint(regionsPresent);

  // Redraw the portal list (and the scope sent with the search) only when the allowed set actually changed.
  const key = String(PortalPrefs.regionKey(countyAllowedPortals()));
  if (key !== _lastPortalAllowKey) {
    _lastPortalAllowKey = key;
    if (typeof renderPortalsInCountries === "function") renderPortalsInCountries();
    if (typeof syncNativeScope === "function") syncNativeScope();
    if (typeof updateSearchPanelSummary === "function") updateSearchPanelSummary();
  }
}

// What the county picker in the Countries popover shows, as one plain model (Phase 3 step 8, filters: frontend
// SearchFilters.tsx draws the same from it): the chips in its box, the region tabs and the counties grouped by region.
const RM_REGION_ORDER = ["Ireland", "England", "Scotland", "Wales", "Northern Ireland"];
const RM_REGION_FLAG = { "Ireland": ["IE", "Ireland"], "England": ["GB", "England"], "Scotland": ["GB", "Scotland"], "Wales": ["GB", "Wales"],
  "Northern Ireland": ["GB", "Northern Ireland"] };
const RM_REGION_TAB_TEXT = { "Northern Ireland": "N. Ireland" };
function rmRegionFlag(r) { return RM_REGION_FLAG[r] ? flagModel(RM_REGION_FLAG[r][0], RM_REGION_FLAG[r][1]) : null; }

function rmCountyModel(hasUk, hasIreland) {
  let filteredCounties = typeof UK_COUNTIES !== "undefined" ? UK_COUNTIES : [];
  if (hasUk && !hasIreland) {
    filteredCounties = filteredCounties.filter(c => typeof c === "object" && c.region !== "Ireland");
  } else if (hasIreland && !hasUk) {
    filteredCounties = filteredCounties.filter(c => typeof c === "object" && c.region === "Ireland");
  }
  // every county ticked is no county filter: shown as "All Counties" with none ticked, so ticking Kent gives Kent alone
  const selected = activeCountySelection();

  // 1. The chips in the box
  const chips = selected.length === 0
    ? { kind: "placeholder", text: hasUk && hasIreland ? "All Counties" : hasIreland ? "All Ireland Counties" : "All UK Counties" }
    : selected.length <= 2 ? { kind: "names", names: selected.slice() } : { kind: "count", n: selected.length };

  // 2. The region tabs
  const availableRegions = Array.from(new Set(filteredCounties.map(c => typeof c === "object" ? c.region : "Other").filter(Boolean)));
  const tabs = [{ region: "all", active: _activeCountyRegionFilter === "all", known: false, flag: null, text: "All", count: 0 }]
    .concat(availableRegions.map(r => ({
      region: r, active: _activeCountyRegionFilter === r, known: !!RM_REGION_FLAG[r], flag: rmRegionFlag(r), text: RM_REGION_TAB_TEXT[r] || r,
      count: filteredCounties.filter(c => c.region === r && selected.includes(c.name)).length,
    })));

  // 3. The counties grouped by region
  const searchText = ($("rmCountySearchInput")?.value || "").toLowerCase().trim();
  let listCounties = filteredCounties;
  // typing looks through every region, not only the open tab ("Kent" found nothing with the Wales tab open: 10 Dec D.3)
  if (_activeCountyRegionFilter && _activeCountyRegionFilter !== "all" && !searchText) {
    listCounties = listCounties.filter(c => (typeof c === "object" ? c.region : "") === _activeCountyRegionFilter);
  }
  const grouped = {};
  for (const c of listCounties) {
    const r = typeof c === "object" ? c.region : "Other";
    if (!grouped[r]) grouped[r] = [];
    grouped[r].push(c);
  }
  const regions = Object.keys(grouped);
  regions.sort((x, y) => {
    const ia = RM_REGION_ORDER.indexOf(x);
    const ib = RM_REGION_ORDER.indexOf(y);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return x.localeCompare(y);
  });
  const groups = [];
  for (const regionName of regions) {
    const regionCounties = grouped[regionName];
    const matching = regionCounties.filter(c => {
      const name = typeof c === "object" ? c.name : c;
      return !searchText || name.toLowerCase().includes(searchText) || regionName.toLowerCase().includes(searchText);
    });
    if (matching.length === 0) continue;
    const allRegionNames = regionCounties.map(c => typeof c === "object" ? c.name : c);
    groups.push({
      region: regionName, known: !!RM_REGION_FLAG[regionName], flag: rmRegionFlag(regionName), total: allRegionNames.length,
      allSelected: allRegionNames.filter(n => selected.includes(n)).length === allRegionNames.length,
      options: matching.map(c => { const name = typeof c === "object" ? c.name : c; return { name, checked: selected.includes(name) }; }),
    });
  }
  return { chips, tabs, groups };
}

function rmCountyChipsHtml(c) {
  if (c.kind === "placeholder") return `<span class="rm-multiselect-placeholder">${esc(c.text)}</span>`;
  if (c.kind === "names") {
    return c.names.map(name => `<span class="rm-multiselect-chip">${esc(name)}<span class="rm-multiselect-chip-remove" data-county="${esc(name)}">✕</span></span>`).join("");
  }
  return `<span class="rm-multiselect-chip">${c.n} Counties Selected<span class="rm-multiselect-chip-remove" data-county="__all__">✕</span></span>`;
}
function rmRegionTabsHtml(tabs) {
  return tabs.map(t => `<button type="button" class="rm-region-tab${t.active ? " active" : ""}" data-region="${esc(t.region)}">`
    + (t.known ? `${flagViewHtml(t.flag)} ` : "") + esc(t.text)
    + (t.count > 0 ? ` <span class="rm-region-tab-count">${t.count}</span>` : "") + `</button>`).join("");
}
function rmCountyOptionsHtml(groups) {
  if (!groups.length) return `<div style="padding: 8px 12px; font-size: 12px; color: var(--muted);">No county found</div>`;
  return groups.map(g => `<div class="rm-multiselect-group"><div class="rm-multiselect-group-header">`
    + `<span>${g.known ? `${flagViewHtml(g.flag)} ` : ""}${esc(g.region)} <span class="rm-group-count">(${g.total})</span></span>`
    + `<button type="button" class="rm-group-select-btn" data-region-toggle="${esc(g.region)}">${g.allSelected ? "Deselect all" : "Select all"} (${g.total})</button></div>`
    + g.options.map(o => `<label class="rm-multiselect-option${o.checked ? " selected" : ""}"><input type="checkbox" value="${esc(o.name)}"${o.checked ? " checked" : ""} /><span>${esc(o.name)}</span></label>`).join("")
    + `</div>`).join("");
}

// What the picker was last drawn for: its listeners (one on each list, wired once) act on that.
let _rmCountyDrawn = { hasUk: true, hasIreland: true, selected: [] };
// one way to change the counties from here: saved, the sidebar redrawn, the search run again when it widens (10 Dec D.3)
function setRmCounties(list) {
  state.selectedUkCounties = list.length ? list : allCountyNames();
  renderRmCountyMultiSelect(_rmCountyDrawn.hasUk, _rmCountyDrawn.hasIreland);
  onCountySelectionChanged();
  updateRightmoveResultsCount();
}

function renderRmCountyMultiSelect(hasUk, hasIreland) {
  const chipsEl = $("rmCountyMultiChips");
  const optionsListEl = $("rmCountyOptionsList");
  const tabsEl = $("rmCountyRegionTabs");
  if (!chipsEl || !optionsListEl) return;

  applyCountyRegionPortalScoping();
  const m = rmCountyModel(hasUk, hasIreland);
  _rmCountyDrawn = { hasUk, hasIreland, selected: activeCountySelection() };

  if (!window.TFDraw || !window.TFDraw("rmCountyChips", chipsEl, m.chips)) chipsEl.innerHTML = rmCountyChipsHtml(m.chips);
  if (tabsEl && (!window.TFDraw || !window.TFDraw("rmCountyTabs", tabsEl, m))) tabsEl.innerHTML = rmRegionTabsHtml(m.tabs);
  if (!window.TFDraw || !window.TFDraw("rmCountyOptions", optionsListEl, m)) optionsListEl.innerHTML = rmCountyOptionsHtml(m.groups);
}

$("rmCountyRegionTabs")?.addEventListener("click", (e) => {
  const tab = e.target.closest(".rm-region-tab");
  if (!tab) return;
  e.stopPropagation();
  _activeCountyRegionFilter = tab.dataset.region;
  renderRmCountyMultiSelect(_rmCountyDrawn.hasUk, _rmCountyDrawn.hasIreland);
});
$("rmCountyMultiChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".rm-multiselect-chip-remove");
  if (!btn) return;
  e.stopPropagation();
  const countyToRemove = btn.dataset.county;
  setRmCounties(countyToRemove === "__all__" ? [] : _rmCountyDrawn.selected.filter(c => c !== countyToRemove));
});
$("rmCountyOptionsList")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".rm-group-select-btn");
  if (!btn) return;
  e.stopPropagation();
  const regionNames = (UK_COUNTIES || []).filter(c => typeof c === "object" && c.region === btn.dataset.regionToggle).map(c => c.name);
  const currentSelected = _rmCountyDrawn.selected;
  const allSelected = regionNames.every(n => currentSelected.includes(n));
  setRmCounties(allSelected
    ? currentSelected.filter(n => !regionNames.includes(n))
    : Array.from(new Set([...currentSelected, ...regionNames])));
});
$("rmCountyOptionsList")?.addEventListener("change", (e) => {
  const chk = e.target.closest('input[type="checkbox"]');
  if (!chk) return;
  // what the box meant comes from what was drawn (React puts a controlled box back to its drawn state while it handles the click)
  const countyName = chk.value;
  setRmCounties(!_rmCountyDrawn.selected.includes(countyName)
    ? Array.from(new Set([..._rmCountyDrawn.selected, countyName]))
    : _rmCountyDrawn.selected.filter(c => c !== countyName));
});

function initRmCountyMultiSelectEvents() {
  const trigger = $("rmCountyMultiTrigger");
  const dropdown = $("rmCountyMultiDropdown");
  const searchInput = $("rmCountySearchInput");
  const clearBtn = $("rmCountyClearBtn");

  if (trigger && dropdown) {
    trigger.addEventListener("click", (e) => {
      if (e.target.closest(".rm-multiselect-chip-remove")) return;
      const isHidden = dropdown.classList.contains("hidden");
      dropdown.classList.toggle("hidden", !isHidden);
      trigger.setAttribute("aria-expanded", isHidden ? "true" : "false");
      if (isHidden && searchInput) {
        setTimeout(() => searchInput.focus(), 50);
      }
    });

    document.addEventListener("click", (e) => {
      const wrap = $("rmCountyMultiWrap");
      if (wrap && !wrap.contains(e.target)) {
        dropdown.classList.add("hidden");
        trigger.setAttribute("aria-expanded", "false");
      }
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const hasUk = state.managedCountries.includes("United Kingdom");
      const hasIreland = state.managedCountries.includes("Ireland");
      renderRmCountyMultiSelect(hasUk, hasIreland);
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      state.selectedUkCounties = allCountyNames();
      const hasUk = state.managedCountries.includes("United Kingdom");
      const hasIreland = state.managedCountries.includes("Ireland");
      renderRmCountyMultiSelect(hasUk, hasIreland);
      onCountySelectionChanged();
      if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
      if (typeof renderRows === "function") renderRows();
      updateRightmoveResultsCount();
    });
  }
}

