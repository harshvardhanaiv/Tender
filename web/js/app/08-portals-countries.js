// Portals taken out of the list for now. YORtender sits behind an AWS bot check that only a browser can pass (2026-11), so every
// search of it failed. Delete its id here to put it back: its entry below, the server's source and the county lists are untouched.
const PORTALS_PAUSED = new Set(["yortender"]);
const PORTALS = [
  // Ireland
  { id: "etenders_ie", label: "Ireland eTenders", country: "Ireland", flag: `<img src="/flags/ireland.svg" width="20" height="12" alt="Ireland" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "IE", region: "EUROPE", url: "https://www.etenders.gov.ie/epps/home.do" },

  // United Kingdom
  { id: "find_tender", label: "Find a Tender (UK)", country: "United Kingdom", flag: `<img src="/flags/uk.svg" width="20" height="12" alt="United Kingdom" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.find-tender.service.gov.uk/" },
  { id: "contracts_finder", label: "Contracts Finder (UK)", country: "United Kingdom", flag: `<img src="/flags/uk.svg" width="20" height="12" alt="United Kingdom" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.contractsfinder.service.gov.uk/" },
  { id: "etenders_ni", label: "eTenders NI", country: "United Kingdom", flag: `<img src="/flags/uk.svg" width="20" height="12" alt="Northern Ireland" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://etendersni.gov.uk/epps/home.do" },
  { id: "pcs", label: "Public Contracts Scotland", country: "United Kingdom", flag: `<img src="/flags/scotland.svg" width="20" height="12" alt="Scotland" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.publiccontractsscotland.gov.uk/" },
  { id: "sell2wales", label: "Sell2Wales", country: "United Kingdom", flag: `<img src="/flags/wales.svg" width="20" height="12" alt="Wales" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.sell2wales.gov.wales/" },
  { id: "procontract", label: "ProContract (UK Councils)", country: "United Kingdom", flag: `<img src="/flags/england.svg" width="20" height="12" alt="England" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://procontract.due-north.com/" },
  { id: "yortender", label: "YORtender (Yorkshire)", country: "United Kingdom", flag: `<img src="/flags/england.svg" width="20" height="12" alt="England" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://yortender.eu-supply.com/" },
  { id: "nepo_open", label: "NEPO Open (North East)", country: "United Kingdom", flag: `<img src="/flags/england.svg" width="20" height="12" alt="England" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.open-uk.org/" },
  { id: "gca_agreements", label: "GCA Frameworks (UK)", country: "United Kingdom", flag: `<img src="/flags/uk.svg" width="20" height="12" alt="United Kingdom" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "GB", region: "EUROPE", url: "https://www.gca.gov.uk/agreements", isNew: true },

  // France
  { id: "boamp", label: "France (BOAMP)", country: "France", flag: `<img src="/flags/france.svg" width="20" height="12" alt="France" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "FR", region: "EUROPE", url: "https://www.boamp.fr/" },

  // Germany
  { id: "bund", label: "Germany (Bund.de)", country: "Germany", flag: `<img src="/flags/germany.svg" width="20" height="12" alt="Germany" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "DE", region: "EUROPE", url: "https://www.bund.de/" },

  // USA / Canada (North America region)
  { id: "sam_gov", label: "USA (SAM.gov)", country: "USA", flag: `<img src="/flags/usa.svg" width="20" height="12" alt="USA" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "US", region: "NORTH AMERICA", url: "https://sam.gov/" },
  { id: "canadabuys", label: "CanadaBuys", country: "Canada", flag: `<img src="/flags/canada.svg" width="20" height="12" alt="Canada" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "CA", region: "NORTH AMERICA", url: "https://canadabuys.canada.ca/" },

  // Europe
  { id: "eu_ted", label: "EU Tenders (TED)", country: "European Union", flag: `<img src="/flags/france.svg" width="20" height="12" alt="European Union" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "EU", region: "EUROPE", url: "https://ted.europa.eu/" },

  // Asia-Pacific region
  { id: "austender", label: "Australia AusTender", country: "Australia", flag: `<img src="/flags/australia.svg" width="20" height="12" alt="Australia" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "AU", region: "ASIA-PACIFIC", url: "https://www.tenders.gov.au/" },
  { id: "gebiz", label: "Singapore (GeBIZ)", country: "Singapore", flag: `<img src="/flags/singapore.svg" width="20" height="12" alt="Singapore" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "SG", region: "ASIA-PACIFIC", url: "https://www.gebiz.gov.sg/" },
  { id: "gets_nz", label: "New Zealand (GETS)", country: "New Zealand", flag: `<img src="/flags/nz.svg" width="20" height="12" alt="New Zealand" style="vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;">`, code: "NZ", region: "ASIA-PACIFIC", url: "https://www.gets.govt.nz/" }
].filter((p) => !PORTALS_PAUSED.has(p.id));

const SOURCES_LABEL = Object.fromEntries(PORTALS.map((p) => [p.id, p.label]));

// Portals marked `isNew` above were added recently. They start switched OFF for a user who already had
// a portal selection (see PortalPrefs.reconcileCatalogue in portal-prefs.js) and county scoping never
// switches them on; the user turns one on from the Portals chip, which then keeps it.
const NEW_PORTAL_IDS = PORTALS.filter((p) => p.isNew).map((p) => p.id);

// What a new account searches until it chooses for itself: the UK-wide portals plus ProContract and NEPO.
const DEFAULT_PORTAL_IDS = ["find_tender", "contracts_finder", "procontract", "nepo_open", "gca_agreements"];

// The portal picker lists the chosen portals first. The order is fixed while the picker is open, so a pill does
// not jump away from under the pointer when it is switched on or off; it is worked out again on the next opening.
let _portalPickerOrder = null;
document.addEventListener("click", (e) => {
  if (!e.target.closest || !e.target.closest("#chipPortals")) return;
  if (!$("popPortals")?.classList.contains("hidden")) return; // closing
  _portalPickerOrder = null;
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
}, true);

// ── Portal selection state ──────────────────────────────────────────────
let _selectedPortals = null; // null means ALL

const BACKEND_PORTAL_IDS = [
  "etenders_ie", "find_tender", "contracts_finder", "etenders_ni", "pcs", "sell2wales", "procontract", "yortender", "nepo_open", "gca_agreements",
  "sam_gov", "canadabuys", "eu_ted", "austender", "gebiz", "gets_nz", "boamp", "bund"
];

function getActiveSelectedPortalsCount() {
  if (countyAllowedPortals()) {
    return PORTALS.filter(p => state.managedCountries.includes(p.country) && isPortalChosen(p.id)).length || 1;
  }
  if (_selectedPortals && _selectedPortals.size > 0) {
    if (state.managedCountries && state.managedCountries.length > 0) {
      const validCountryPortals = new Set(
        PORTALS.filter(p => state.managedCountries.includes(p.country)).map(p => p.id)
      );
      const filtered = [..._selectedPortals].filter(id => validCountryPortals.has(id));
      return filtered.length || validCountryPortals.size || 1;
    }
    return _selectedPortals.size;
  }
  if (state.managedCountries && state.managedCountries.length > 0) {
    const validCountryPortals = PORTALS.filter(p => state.managedCountries.includes(p.country));
    return validCountryPortals.length || 1;
  }
  return PORTALS.length;
}

function getScopeValue() {
  // Portals the county selection rules out are never searched.
  const activePortals = PORTALS.filter(p => state.managedCountries.includes(p.country) && isPortalEnabled(p.id));
  if (!_selectedPortals || _selectedPortals.size === 0) {
    const activeIds = activePortals.map(p => p.id).filter(id => BACKEND_PORTAL_IDS.includes(id));
    return activeIds.length > 0 ? activeIds.join(",") : "all";
  }
  const validSelected = [..._selectedPortals].filter(id => 
    BACKEND_PORTAL_IDS.includes(id) && 
    activePortals.some(ap => ap.id === id)
  );
  if (validSelected.length === 0) {
    const activeIds = activePortals.map(p => p.id).filter(id => BACKEND_PORTAL_IDS.includes(id));
    return activeIds.length > 0 ? activeIds.join(",") : "find_tender";
  }
  return validSelected.join(",");
}

function syncNativeScope() {
  const sel = $("scope");
  if (!sel) return;
  const v = getScopeValue();
  let opt = Array.from(sel.options).find(o => o.value === v);
  if (!opt) {
    opt = document.createElement("option");
    opt.value = v;
    sel.appendChild(opt);
  }
  sel.value = v;
  state.scope = v;
}

function buildPickerLabel() {
  const activePortals = PORTALS.filter(p => state.managedCountries.includes(p.country) && isPortalEnabled(p.id));
  if (!_selectedPortals || _selectedPortals.size === 0) {
    return "All portals";
  }
  const count = activePortals.filter(p => _selectedPortals.has(p.id)).length;
  if (count === activePortals.length) {
    return "All portals";
  }
  return `${count} of ${activePortals.length} portals selected`;
}

function updatePickerLabel() {
  // Kept for backward compatibility
}

// ── Country and Region management state and rendering ───────────────────────

// Initialize managed countries list
if (!state.managedCountries || state.managedCountries.length === 0) {
  const saved = lsGet(LS_MANAGED_COUNTRIES, null);
  state.managedCountries = sanitizeManagedCountries(saved);
}

function getAvailableCountries() {
  const map = new Map();
  for (const p of PORTALS) {
    if (!map.has(p.country)) {
      map.set(p.country, {
        name: p.country,
        flag: p.flag || "🌐",
        code: p.code || "",
        region: p.region || "OTHER",
        portalCount: 0
      });
    }
    map.get(p.country).portalCount++;
  }
  return [...map.values()];
}

// The flag picture for a country: a file under /flags, or flagcdn for the rest; "" when there is no country code.
function flagSrc(code, countryName) {
  if (!code) return "";
  const flagCode = String(code).toLowerCase();
  if (countryName === "England") return "/flags/england.svg";
  if (countryName === "Scotland") return "/flags/scotland.svg";
  if (countryName === "Wales") return "/flags/wales.svg";
  if (countryName === "Northern Ireland") return "/flags/uk.svg";
  const files = { ie: "ireland", gb: "uk", fr: "france", de: "germany", us: "usa", ca: "canada", in: "india", au: "australia",
    sg: "singapore", nz: "nz" };
  return files[flagCode] ? `/flags/${files[flagCode]}.svg` : `https://flagcdn.com/w20/${flagCode}.png`;
}

const FLAG_IMG_STYLE = "vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;";

// A flag as a plain model ({src, alt}, or null for the globe), so React draws the same picture (frontend SearchFilters.tsx)
function flagModel(code, countryName) {
  return code ? { src: flagSrc(code, countryName), alt: countryName } : null;
}
function flagViewHtml(f) {
  if (!f) return "🌐";
  return `<img src="${esc(f.src)}" width="20" height="12" alt="${esc(f.alt)}" style="${FLAG_IMG_STYLE}">`;
}
function getFlagImgHtml(code, countryName) { return flagViewHtml(flagModel(code, countryName)); }

function portalFlagModel(p) {
  if (!p) return null;
  let countryName = p.country;
  if (p.id === "pcs") countryName = "Scotland";
  else if (p.id === "sell2wales") countryName = "Wales";
  else if (p.id === "etenders_ni") countryName = "Northern Ireland";
  else if (p.id === "procontract" || p.id === "yortender" || p.id === "nepo_open") countryName = "England";
  return flagModel(p.code, countryName);
}
function getPortalFlagImgHtml(p) { return flagViewHtml(portalFlagModel(p)); }

let _profileSelectedCountries = null;

function renderCountryBadges() {
  const container = $("managedCountryBadges");
  if (!container) return;

  const available = getAvailableCountries();
  let html = "";
  for (const countryName of state.managedCountries) {
    const c = available.find(x => x.name === countryName);
    if (!c) continue;
    const flagHtml = getFlagImgHtml(c.code, c.name);
    html += `
      <span class="country-badge">
        <span>${flagHtml} ${c.name}</span>
        <button type="button" class="country-badge__close" onclick="removeManagedCountry(${jsArg(c.name)})" title="Remove ${esc(c.name)}">×</button>
      </span>
    `;
  }

  // If UK or Ireland is not currently active in sidebar, show a subtle quick restore button
  if (!state.managedCountries.includes("United Kingdom")) {
    const flagUk = getFlagImgHtml("GB", "United Kingdom");
    html += `
      <button type="button" class="country-badge country-badge--unselected" onclick="toggleManagedCountry('United Kingdom')" title="Click to re-activate United Kingdom">
        <span>＋ ${flagUk} United Kingdom</span>
      </button>
    `;
  }
  if (!state.managedCountries.includes("Ireland")) {
    const flagIe = getFlagImgHtml("IE", "Ireland");
    html += `
      <button type="button" class="country-badge country-badge--unselected" onclick="toggleManagedCountry('Ireland')" title="Click to re-activate Ireland">
        <span>＋ ${flagIe} Ireland</span>
      </button>
    `;
  }

  container.innerHTML = html;

  const countEl = $("countriesCount");
  if (countEl) {
    countEl.textContent = `${state.managedCountries.length} active`;
  }

  if (typeof updateUkCountyFilterVisibility === "function") {
    updateUkCountyFilterVisibility();
  }
}

// My Profile → Countries & portals: one grid of country cards. v = {cards: [{name, isDefault, on, portals, flag: {src, alt} | null}]}.
// Drawn by React (ProfileCountries in frontend/src/screens/Profile.tsx) when it has loaded; this is the same markup.
function profileCountryCardsHtml(v) {
  return (v.cards || []).map(c => `
      <div class="profile-country-card ${c.on ? "active" : ""}" data-country="${esc(c.name)}">
        <div class="profile-country-card__left">
          <div class="profile-country-card__flag">${c.flag ? `<img src="${esc(c.flag.src)}" width="20" height="12" alt="${esc(c.flag.alt)}" style="${FLAG_IMG_STYLE}">` : "🌐"}</div>
          <div class="profile-country-card__info">
            <div class="profile-country-card__name-row">
              <span class="profile-country-card__name">${esc(c.name)}</span>
              ${c.isDefault ? `<span class="profile-country-card__tag">Default</span>` : `<span class="profile-country-card__tag profile-country-card__tag--beta">Beta</span>`}
            </div>
            <span class="profile-country-card__portals" title="${esc(c.portals)}">${esc(c.portals)}</span>
          </div>
        </div>
        <div class="profile-country-card__toggle">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        </div>
      </div>
    `).join("");
}

function renderProfileCountries() {
  const defaultContainer = $("profileDefaultCountriesList");
  const intlContainer = $("profileInternationalCountriesList");
  const countBadge = $("profileCountriesActiveCount");
  if (!defaultContainer || !intlContainer) return;

  if (!_profileSelectedCountries) {
    _profileSelectedCountries = new Set(
      Array.isArray(state.managedCountries) && state.managedCountries.length > 0
        ? state.managedCountries
        : DEFAULT_MANAGED_COUNTRIES
    );
  }

  const available = getAvailableCountries();
  const defaultNames = DEFAULT_MANAGED_COUNTRIES;

  const card = (c, isDefault) => {
    let portals;
    if (c.name === "United Kingdom") {
      portals = "5 portals available · Find a Tender, Contracts Finder, PCS, Sell2Wales, eTenders NI";
    } else if (c.name === "Ireland") {
      portals = "1 portal available · Ireland eTenders (Gov.ie)";
    } else {
      const pLabels = PORTALS.filter(p => p.country === c.name).map(p => p.label.split("(")[0].trim()).join(", ");
      portals = `${c.portalCount} portal${c.portalCount > 1 ? "s" : ""} · ${pLabels}`;
    }
    return { name: c.name, isDefault, on: _profileSelectedCountries.has(c.name), portals,
      flag: c.code ? { src: flagSrc(c.code, c.name), alt: c.name } : null };
  };
  const draw = (el, v) => {
    if (!window.TFDraw || !window.TFDraw("profileCountries", el, v)) el.innerHTML = profileCountryCardsHtml(v);
    el.querySelectorAll(".profile-country-card").forEach((node, i) => {
      const name = v.cards[i] && v.cards[i].name;
      if (name) node.addEventListener("click", () => window.toggleProfileCountry(name));
    });
  };
  draw(defaultContainer, { cards: available.filter(c => defaultNames.includes(c.name)).map(c => card(c, true)) });
  draw(intlContainer, { cards: available.filter(c => !defaultNames.includes(c.name)).map(c => card(c, false)) });

  if (countBadge) {
    countBadge.textContent = `${_profileSelectedCountries.size} active`;
  }
}

window.toggleProfileCountry = function (countryName) {
  if (!_profileSelectedCountries) {
    _profileSelectedCountries = new Set(
      Array.isArray(state.managedCountries) && state.managedCountries.length > 0
        ? state.managedCountries
        : DEFAULT_MANAGED_COUNTRIES
    );
  }
  if (_profileSelectedCountries.has(countryName)) {
    _profileSelectedCountries.delete(countryName);
  } else {
    _profileSelectedCountries.add(countryName);
  }
  renderProfileCountries();
  if (typeof checkProfileDirty === "function") {
    checkProfileDirty();
  }
};

function saveProfileCountries() {
  if (_profileSelectedCountries) {
    state.managedCountries = Array.from(_profileSelectedCountries);
    lsSet(LS_MANAGED_COUNTRIES, state.managedCountries);
    savePrefsToServer({ managed_countries: JSON.stringify(state.managedCountries) });
    savePortalSelection();
    renderCountryBadges();
    renderPortalsInCountries();
    if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
    if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
    if (typeof updateFocusPillSummaries === "function") updateFocusPillSummaries();
  }
}

function renderManageCountriesList(filterText = "") {
  renderProfileCountries();
}

window.togglePortalsAccordion = function () {
  state._portalsSectionExpanded = !state._portalsSectionExpanded;
  updatePortalsAccordionState();
};

function updatePortalsAccordionState() {
  const listEl = $("portalsList");
  const chevronEl = $("portalsChevron");
  const isExpanded = !!state._portalsSectionExpanded;
  if (listEl) {
    listEl.classList.toggle("hidden", !isExpanded);
  }
  if (chevronEl) {
    chevronEl.textContent = isExpanded ? "▲" : "▼";
  }
}

window.toggleCountyAccordion = function () {
  state._countySectionExpanded = !state._countySectionExpanded;
  updateCountyAccordionState();
};

function updateCountyAccordionState() {
  const bodyEl = $("countyFilterBody");
  const chevronEl = $("countyChevron");
  const isExpanded = !!state._countySectionExpanded;
  if (bodyEl) {
    bodyEl.classList.toggle("hidden", !isExpanded);
  }
  if (chevronEl) {
    chevronEl.textContent = isExpanded ? "▲" : "▼";
  }
}

function renderPortalsInCountries() {
  const container = $("portalsList");
  if (!container) return;

  if (state.managedCountries.length === 0) {
    container.innerHTML = `<div class="ppick-empty" style="font-size:12px; color:var(--muted); padding:10px 0;">No countries selected. Add countries above to choose portals.</div>`;
    const countEl = $("portalsCount");
    if (countEl) countEl.textContent = "0/0";
    updatePortalsAccordionState();
    return;
  }

  const filteredRows = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []);
  const portalCounts = {};
  for (const r of filteredRows) {
    if (r.source) {
      portalCounts[r.source] = (portalCounts[r.source] || 0) + 1;
    }
  }

  let checkedCount = 0;
  let totalActivePortals = 0;
  let html = "";

  for (const countryName of state.managedCountries) {
    const countryPortals = PORTALS.filter(p => p.country === countryName);
    if (countryPortals.length === 0) continue;

    const activePortals = countryPortals.map(p => p.id);
    const checkedPortalsInGrp = activePortals.filter(id => isPortalChosen(id));
    totalActivePortals += countryPortals.filter(p => isPortalEnabled(p.id)).length;
    checkedCount += checkedPortalsInGrp.length;

    const hasChecked = checkedPortalsInGrp.length > 0;
    const groupEnabled = countryPortals.some(p => isPortalEnabled(p.id));
    const toggleLabel = hasChecked ? "Deselect" : "Select All";
    const toggleAction = hasChecked ? "none" : "all";

    const flagHtml = getFlagImgHtml(countryPortals[0].code, countryName);
    html += `
      <div class="portal-country-group" data-country="${esc(countryName)}">
        <div class="portal-country-header">
          <div class="portal-country-title">
            <span>${flagHtml}</span>
            <span>${esc(countryName)}</span>
            <span class="portal-result-count">(${countryPortals.length})</span>
          </div>
          <button type="button" class="portal-country-toggle-btn" ${groupEnabled ? "" : "disabled"}
            onclick="toggleCountryPortalsSelection(${jsArg(countryName)}, '${toggleAction}')">${toggleLabel}</button>
        </div>
        <div class="portal-country-rows" style="display:flex; flex-direction:column; gap:2px;">
    `;

    const progress = state.meta?.source_progress || {};
    const errors = state.meta?.errors || {};

    for (const p of countryPortals) {
      const enabled = isPortalEnabled(p.id);
      const isChecked = isPortalChosen(p.id);

      let progressIcon = "";
      let pauseResumeBtn = "";
      let displayCount = "";

      // Determine portal search state ONLY for selected/checked portals
      if (isChecked) {
        displayCount = portalCounts[p.id] || 0;


        const isSearching = state.searchPhase === "loading" && !!state.jobId && !state.searchPaused;
        let st = progress[p.id] || "pending";
        if (!isSearching && (st === "loading" || st === "pending" || st === "first_page" || st === "fetching_all")) {
          st = "complete";
        }

        const hasError = !!errors[p.id];
        const isActive = isSearching && (st === "loading" || st === "pending" || st === "first_page" || st === "fetching_all");
        const isStopped = st === "stopped" || (!isSearching && state.searchPhase === "stopped");
        const isDone = !hasError && !isActive && !isStopped;

        // Progress icon & status surface
        if (hasError) {
          progressIcon = `<span class="portal-progress-icon portal-progress-icon--error" title="${esc(errors[p.id])}">⚠</span>`;
          const isCaptcha = /captcha/i.test(errors[p.id] || "");
          const isRateLimited = /429|rate-limit|rate_limit|rate limit/i.test(errors[p.id] || "");
          const isMetaUnavailable = /500|INKApi|meta|unavailable|indexer/i.test(errors[p.id] || "");
          const errTagText = isCaptcha ? "CAPTCHA Blocked" : isRateLimited ? "Rate Limited" : isMetaUnavailable ? "Temporarily Unavailable" : "Search Error";
          displayCount = `<span class="badge-portal-error" style="font-size:10px; color:#b91c1c; background:#fee2e2; padding:2px 6px; border-radius:4px; border:1px solid #fca5a5; font-weight:600; cursor:help;" title="${esc(errors[p.id])}">⚠️ ${errTagText}</span>`;
        } else if (isActive) {
          progressIcon = `<span class="portal-progress-icon portal-progress-icon--loading"><span class="portal-spin-ring"></span></span>`;
        } else if (isStopped) {
          progressIcon = `<span class="portal-progress-icon portal-progress-icon--stopped">⏹</span>`;
        } else if (st === "pending" && isSearching) {
          progressIcon = `<span class="portal-progress-icon portal-progress-icon--pending">○</span>`;
        } else if (isDone) {
          progressIcon = `<span class="portal-progress-icon portal-progress-icon--done">✓</span>`;
        }

        // Pause/Resume button
        if (isActive) {
          pauseResumeBtn = `<button type="button" class="portal-pause-btn" title="Pause this portal" onclick="event.stopPropagation(); cancelPortalSearch('${p.id}')">⏸</button>`;
        } else if (isStopped && state.jobId) {
          pauseResumeBtn = `<button type="button" class="portal-resume-btn" title="Resume this portal" onclick="event.stopPropagation(); resumePortalSearch('${p.id}')">▶</button>`;
        }
      }

      html += `
        <div class="portal-row${enabled ? "" : " portal-row--disabled"}"${enabled ? "" : ' title="Not available for the counties you selected"'}>
          <label class="portal-row-left" onclick="togglePortalSelection('${p.id}')">
            <input type="checkbox" class="portal-checkbox-input" ${isChecked ? "checked" : ""} ${enabled ? "" : "disabled"} onclick="event.stopPropagation(); togglePortalSelection('${p.id}')" />
            <span class="portal-label-text">${esc(p.label)}</span>
          </label>
          <div class="portal-row-right">
            ${progressIcon}
            ${pauseResumeBtn}
            ${displayCount !== "" ? (typeof displayCount === "string" && displayCount.startsWith("<span") ? displayCount : `<span class="portal-result-count" style="font-size:12px; font-weight:600; color:#475569; margin-left:4px;">(${displayCount})</span>`) : `<span class="portal-result-count portal-result-count--empty"></span>`}
          </div>
        </div>
      `;
    }

    html += `</div></div>`;
  }

  container.innerHTML = html;

  const countEl = $("portalsCount");
  if (countEl) {
    countEl.textContent = `${checkedCount}/${totalActivePortals}`;
  }
  updatePortalsAccordionState();
}

// Global actions exposed on window for inline event handlers
window.removeManagedCountry = function (countryName) {
  toggleManagedCountry(countryName);
};

window.toggleManagedCountry = function (countryName) {
  const idx = state.managedCountries.indexOf(countryName);
  if (idx !== -1 && state.managedCountries.length === 1) {
    _showToast(`${countryName} is the only country on. Tick another country first, then untick this one.`, "info");
    return;
  }
  if (idx !== -1) {
    state.managedCountries.splice(idx, 1);
    // Uncheck portals of this country
    if (_selectedPortals) {
      const countryPortals = PORTALS.filter(p => p.country === countryName);
      countryPortals.forEach(p => _selectedPortals.delete(p.id));
    }
  } else {
    state.managedCountries.push(countryName);
    // Auto check portals of this country
    if (_selectedPortals) {
      const countryPortals = PORTALS.filter(p => p.country === countryName);
      countryPortals.forEach(p => _selectedPortals.add(p.id));
    }
  }
  lsSet(LS_MANAGED_COUNTRIES, state.managedCountries);
  savePrefsToServer({ managed_countries: JSON.stringify(state.managedCountries) });
  savePortalSelection();

  renderCountryBadges();
  renderManageCountriesList($("countrySearchInput")?.value || "");
  renderPortalsInCountries();
  if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();

  // the search on screen did not ask the portals of a country just added: it runs again over the new list (10 Dec live test D.2)
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
};

window.toggleCountryPortalsSelection = function (countryName, action) {
  const countryPortals = PORTALS.filter(p => p.country === countryName && isPortalEnabled(p.id));
  if (!_selectedPortals) {
    _selectedPortals = new Set(PORTALS.map(p => p.id));
  }

  if (action === "none") {
    countryPortals.forEach(p => _selectedPortals.delete(p.id));
  } else {
    countryPortals.forEach(p => _selectedPortals.add(p.id));
  }

  savePortalSelection();
  renderPortalsInCountries();
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();

  // a portal the search on screen never asked runs it again; a narrower choice only filters (10 Dec live test D.4)
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
};

window.togglePortalSelection = function (portalId) {
  if (!isPortalEnabled(portalId)) return; // greyed out by the county selection
  if (!_selectedPortals) {
    _selectedPortals = new Set(PORTALS.map(p => p.id));
  }

  if (_selectedPortals.has(portalId)) {
    _selectedPortals.delete(portalId);
  } else {
    _selectedPortals.add(portalId);
  }

  savePortalSelection();
  renderPortalsInCountries();
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();

  // a portal the search on screen never asked runs it again; a narrower choice only filters (10 Dec live test D.4)
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
};

function savePortalSelection() {
  if (_selectedPortals && _selectedPortals.size === PORTALS.length) {
    _selectedPortals = null;
  }
  lsSet(LS_PORTAL, _selectedPortals ? [..._selectedPortals] : null);
  savePrefsToServer({ selected_portals: _selectedPortals ? JSON.stringify([..._selectedPortals]) : "null" });
  syncNativeScope();
  updateSearchPanelSummary();
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
}

function loadPortalPrefs() {
  // A shared link names its portals (or portals=all): they win over what this account saved (Re-test 5 TN5). A link that
  // names none searches every portal, not the reader's own choice (TF-R3).
  if (_isSearchLink()) {
    const want = SearchUrl.fromSearch(location.search, PORTALS.map((p) => p.id));
    _selectedPortals = want.portals && want.portals.length < PORTALS.length ? new Set(want.portals) : null;
    syncNativeScope();
    return;
  }
  const savedPortals = lsGet(LS_PORTAL, null);
  if (Array.isArray(savedPortals) && savedPortals.length > 0) {
    const validIds = new Set(PORTALS.map(p => p.id));
    const restored = savedPortals.filter(id => validIds.has(id));
    _selectedPortals = restored.length > 0 && restored.length < PORTALS.length
      ? new Set(restored)
      : null;
  } else {
    _selectedPortals = null;
  }
  syncNativeScope();
}

// Runs once the saved preferences are in. A portal the user has not been shown before starts OFF for an
// account that already chose its portals (a new account gets everything), and what the user has been
// shown is remembered in `known_portals`, so a portal added to the catalogue never switches itself on.
function reconcilePortalCatalogue() {
  if (typeof PortalPrefs === "undefined" || !state.userPrefs) return;
  let known = null;
  try {
    const raw = state.userPrefs.known_portals;
    known = raw ? JSON.parse(raw) : null;
  } catch { known = null; }
  if (!Array.isArray(known)) known = null;
  const current = _selectedPortals ? [..._selectedPortals] : null;
  const out = PortalPrefs.reconcileCatalogue({
    allIds: PORTALS.map((p) => p.id),
    newIds: NEW_PORTAL_IDS,
    known,
    selected: current,
    hasSavedPrefs: "selected_portals" in state.userPrefs || "managed_countries" in state.userPrefs,
    defaultIds: typeof DEFAULT_PORTAL_IDS !== "undefined" ? DEFAULT_PORTAL_IDS : [],
  });
  if (!out.changed) return;
  if (JSON.stringify(out.selected) !== JSON.stringify(current) && !(typeof location !== "undefined" && /[?&]portals=/.test(location.search))) {
    _selectedPortals = out.selected ? new Set(out.selected) : null;
    savePortalSelection();
  }
  savePrefsToServer({ known_portals: JSON.stringify(out.known) });
}

function initPortalPicker() {
  // Populate native select for compatibility
  const sel = $("scope");
  if (sel) {
    sel.innerHTML = '<option value="all">All portals</option>';
    for (const p of PORTALS) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.label;
      sel.appendChild(opt);
    }
  }

  loadPortalPrefs();

  // Initial rendering
  renderCountryBadges();
  renderManageCountriesList("");
  renderPortalsInCountries();
  setupCountyFilterUI();

  // Open profile countries section listener
  $("btnOpenCountriesProfile")?.addEventListener("click", () => {
    openProfile("countries");
  });

  $("btnToggleManageCountries")?.addEventListener("click", () => {
    openProfile("countries");
  });
}


// The React screens arrive after the first draw: draw the country cards again with them if My Profile is open.
window.addEventListener("tf:react-screens", () => {
  if ($("profileModal") && !$("profileModal").classList.contains("hidden")) renderProfileCountries();
});
