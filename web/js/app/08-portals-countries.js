// Portals taken out of the list. YORtender: removed at the owner's request, 28 Dec 2026 (its bot check stops some networks; the live
// server was still answered that day). To put one back, delete its id here and in PAUSED_SOURCES (etenders_scraper/sources/registry.py).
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

// state.scope is the portals the search asks for (the hidden sidebar's <select id="scope"> used to hold a copy).
function syncNativeScope() {
  state.scope = getScopeValue();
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
    _profileSelectedCountries = new Set(ownCountries());
  }

  const available = getAvailableCountries();
  const defaultNames = DEFAULT_MANAGED_COUNTRIES;

  const card = (c, isDefault) => {
    let portals;
    if (c.name === "United Kingdom") {
      const uk = PORTALS.filter(p => p.country === c.name).map(p => p.label.split("(")[0].trim());
      portals = `${uk.length} portals available · ${uk.join(", ")}`;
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
    _profileSelectedCountries = new Set(ownCountries());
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
    setOwnCountries(Array.from(_profileSelectedCountries));
    lsSet(LS_MANAGED_COUNTRIES, ownCountries());
    savePrefsToServer({ managed_countries: JSON.stringify(ownCountries()) });
    savePortalSelection();
    if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
    if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  }
}

function renderManageCountriesList(filterText = "") {
  renderProfileCountries();
}

// Global actions exposed on window for inline event handlers
window.toggleManagedCountry = function (countryName) {
  const idx = state.managedCountries.indexOf(countryName);
  if (idx !== -1 && state.managedCountries.length === 1) {
    _showToast(`${countryName} is the only country on. Tick another country first, then untick this one.`, "info");
    return;
  }
  // ticked or unticked by hand, it is the reader's own choice from here on
  state._broughtCountries = (state._broughtCountries || []).filter((c) => c !== countryName);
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
  lsSet(LS_MANAGED_COUNTRIES, ownCountries());
  savePrefsToServer({ managed_countries: JSON.stringify(ownCountries()) });
  savePortalSelection();

  renderManageCountriesList("");
  if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();

  // the search on screen did not ask the portals of a country just added: it runs again over the new list (10 Dec live test D.2)
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
};

function savePortalSelection() {
  if (_selectedPortals && _selectedPortals.size === PORTALS.length) {
    _selectedPortals = null;
  }
  // Portals that came with a link or a saved search are for that search. Ticking a country or saving the settings on such
  // a page used to keep them as the reader's own, and the next plain search left the reader's portals out.
  if (!state._portalsOfSearch) {
    lsSet(LS_PORTAL, _selectedPortals ? [..._selectedPortals] : null);
    savePrefsToServer({ selected_portals: _selectedPortals ? JSON.stringify([..._selectedPortals]) : "null" });
  }
  syncNativeScope();
  updateSearchPanelSummary();
  if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();
}

function loadPortalPrefs() {
  // A shared link names its portals (or portals=all): they win over what this account saved (Re-test 5 TN5). A link that
  // names none searches every portal, not the reader's own choice (TF-R3).
  if (_isSearchLink()) {
    useSearchPortals(SearchUrl.fromSearch(location.search, PORTALS.map((p) => p.id)).portals);
    return;
  }
  state._portalsOfSearch = false;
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
  loadPortalPrefs();

  renderManageCountriesList("");
  updateUkCountyFilterVisibility();
}


// The React screens arrive after the first draw: draw the country cards again with them if My Profile is open.
window.addEventListener("tf:react-screens", () => {
  if ($("profileModal") && !$("profileModal").classList.contains("hidden")) renderProfileCountries();
});
