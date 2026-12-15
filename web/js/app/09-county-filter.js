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

// Keeps the filter bar's county picker in step with the countries that are on.
function updateUkCountyFilterVisibility() {
  const hasUk = !Array.isArray(state.managedCountries) || state.managedCountries.length === 0 || state.managedCountries.includes("United Kingdom");
  const hasIreland = !Array.isArray(state.managedCountries) || state.managedCountries.length === 0 || state.managedCountries.includes("Ireland");
  if ((hasUk || hasIreland) && typeof renderRmCountyMultiSelect === "function") {
    renderRmCountyMultiSelect(hasUk, hasIreland);
  }
}

const REGIONS_ORDER = ["England", "Scotland", "Wales", "Northern Ireland", "Ireland"];
function onCountySelectionChanged() {
  if (!Array.isArray(state.selectedUkCounties) || !state.selectedUkCounties.length) state.selectedUkCounties = allCountyNames();

  // a link's or a saved search's counties are for this search: the counties the reader picked stay remembered
  if (!state._applyingFilters) lsSet(LS_UK_COUNTIES, state.selectedUkCounties);
  if (typeof applyCountyRegionPortalScoping === "function") applyCountyRegionPortalScoping();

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

