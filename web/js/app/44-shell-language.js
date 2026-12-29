function initProfileDropdown() {
  const wrap = $("profileDropdownWrap");
  const triggerBtn = $("btnProfileDropdown");
  const menu = $("profileDropdownMenu");
  if (!wrap || !triggerBtn || !menu) return;

  // Helper: close the dropdown
  function closeDropdown() {
    wrap.classList.remove("topbar-dropdown--open");
    triggerBtn.setAttribute("aria-expanded", "false");
  }

  // Toggle open/close on Profile button click
  triggerBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = wrap.classList.toggle("topbar-dropdown--open");
    triggerBtn.setAttribute("aria-expanded", String(isOpen));
  });

  // Close when clicking anywhere outside the dropdown
  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) closeDropdown();
  });

  // Close on Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDropdown();
  });

  // Dark mode toggle — NO stopPropagation so the document handler can close the dropdown
  $("btnThemeToggle")?.addEventListener("click", () => {
    toggleTheme();
    closeDropdown();
  });

  // Logout
  $("btnLogout")?.addEventListener("click", async () => {
    closeDropdown();
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch {/* ignore */ }
    clearUserBrowserData();
    window.location.href = "/login.html";
  });

  // Dashboard button (Pipeline)
  $("btnDashboard")?.addEventListener("click", () => {
    openDashboard?.();
  });

  // Close dropdown when any menu item is clicked (delegated)
  menu.addEventListener("click", () => {
    closeDropdown();
  });
}

function t(key) {
  const translations = window.I18N_TRANSLATIONS || {};
  const lang = state.lang || "en";
  const dict = translations[lang] || translations["en"] || {};
  return dict[key] || key;
}

// A translated line with {name} slots filled in; English when the key is missing
function tl(key, vars) {
  let out = t(key);
  for (const [k, v] of Object.entries(vars || {})) out = out.split("{" + k + "}").join(String(v));
  return out;
}
// The search page's tab title, in the page's language (re-test 9 Dec: the French page kept "Tender search")
function searchPageTitle() {
  return t("brand_title") || "Tender search";
}
function translatePage() {
  const all = Object.values(window.I18N_TRANSLATIONS || {}).map((d) => d && d.brand_title).filter(Boolean);
  if (all.includes(document.title) || document.title === "Tender search") document.title = searchPageTitle();
  const elements = document.querySelectorAll("[data-i18n]");
  elements.forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const val = t(key);
    if (val !== key) {
      const svg = el.querySelector("svg");
      if (svg) {
        el.replaceChildren(svg, document.createTextNode(val));
      } else {
        el.textContent = val;
      }
    }
  });

  const placeholders = document.querySelectorAll("[data-i18n-placeholder]");
  placeholders.forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    const val = t(key);
    if (val !== key) {
      el.setAttribute("placeholder", val);
    }
  });

  const titles = document.querySelectorAll("[data-i18n-title]");
  titles.forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    const val = t(key);
    if (val !== key) {
      el.setAttribute("title", val);
    }
  });
  labelRailButtons();
}

// Full test 22 Dec: when the menu shows icons only (narrow windows, phones, collapsed) its labels are display:none, so
// screen readers announced 17 buttons called just "button". Each menu button is named after its own label.
function labelRailButtons() {
  document.querySelectorAll(".tf-rail .tf-nav").forEach((btn) => {
    const label = btn.querySelector(":scope > span[data-i18n]");
    const name = label ? label.textContent.trim() : "";
    // a number shown on the button (Pipeline: tenders closing within 7 days) is part of its name
    if (name) btn.setAttribute("aria-label", btn.dataset.ariaExtra ? `${name}, ${btn.dataset.ariaExtra}` : name);
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", labelRailButtons);
else labelRailButtons();

function translateKeyword(keyword, targetLang) {
  if (!keyword) return "";
  const clean = keyword.trim().toLowerCase();

  const toEnglish = {
    "software": "software",
    "logiciel": "software",

    "dashboard": "dashboard",
    "tableau de bord": "dashboard",

    "services": "services",
    "dienstleistungen": "services",
    "diensten": "services",

    "cyber security": "cyber security",
    "cybersecurity": "cyber security",
    "cybersécurité": "cyber security",
    "cyber sécurité": "cyber security",
    "cybersicherheit": "cyber security",
    "cyber-sicherheit": "cyber security",
    "cyberbeveiliging": "cyber security"
  };

  const translations = {
    en: {
      "software": "software",
      "dashboard": "dashboard",
      "services": "services",
      "cyber security": "cyber security"
    },
    fr: {
      "software": "logiciel",
      "dashboard": "tableau de bord",
      "services": "services",
      "cyber security": "cybersécurité"
    },
    nl: {
      "software": "software",
      "dashboard": "dashboard",
      "services": "diensten",
      "cyber security": "cyberbeveiliging"
    }
  };

  const engKey = toEnglish[clean];
  if (engKey && translations[targetLang]) {
    return translations[targetLang][engKey] || keyword;
  }
  return keyword;
}

// The flag beside the language picker. React draws it in the built app (LangFlag in frontend/src/screens/Labels.tsx).
function langFlagHtml(lang) {
  // Inline SVGs, not emoji — Windows/Chrome renders flag emoji as plain "GB"/"FR"/"NL"
  // text (no flag glyphs shipped), so emoji can't be used here for an actual flag.
  const flags = {
    en: '<svg viewBox="0 0 60 30" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="60" height="30" fill="#00247D"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" stroke-width="6"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#CF142B" stroke-width="2"/><path d="M30,0 V30 M0,15 H60" stroke="#FFFFFF" stroke-width="10"/><path d="M30,0 V30 M0,15 H60" stroke="#CF142B" stroke-width="6"/></svg>',
    fr: '<svg viewBox="0 0 3 2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="1" height="2" fill="#0055A4"/><rect width="1" height="2" x="1" fill="#FFFFFF"/><rect width="1" height="2" x="2" fill="#EF4135"/></svg>',
    nl: '<svg viewBox="0 0 3 2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="3" height="2" fill="#21468B"/><rect width="3" height="1.333" fill="#FFFFFF"/><rect width="3" height="0.667" fill="#AE1C28"/></svg>',
  };
  return flags[lang] || flags.en;
}

function setLanguage(lang) {
  state.lang = lang;
  document.documentElement.lang = lang; // screen readers read the page in its language; pages.css keeps the English layout by it
  localStorage.setItem(storageKey("tf_lang"), lang);
  savePrefsToServer({ lang });

  const labels = { en: "EN", fr: "FR", nl: "NL" };
  const labelEl = $("currentLangLabel");
  if (labelEl) {
    labelEl.textContent = labels[lang] || "EN";
  }
  const names = { en: "English", fr: "Français", nl: "Nederlands" };
  $("btnLangDropdown")?.setAttribute("aria-label", `Language: ${names[lang] || "English"}`);
  const flagEl = $("currentLangFlag");
  if (flagEl) {
    if (!window.TFDraw || !window.TFDraw("langFlag", flagEl, { lang })) flagEl.innerHTML = langFlagHtml(lang);
  }

  if (state.q) {
    state.q = translateKeyword(state.q, lang);
    const qEl = $("rmSearchKeywordInput");
    if (qEl) qEl.value = state.q;
  }

  translatePage();

  // Re-run dynamic translations
  try { if (state.jobId || state.searchPhase) updateSearchProgressUI(); } catch (_) { /* banner not on screen */ }
  try { if (typeof updateResultSelectionUI === "function") updateResultSelectionUI(); } catch (_) { /* no results yet */ }
  try { window.dispatchEvent(new Event("tf:lang")); } catch (_) { /* chips refresh on the next click */ }
  updateSearchPanelSummary();
  updateFiltersPanelSummary();
  if (typeof updateActiveSearchKeywordBadge === "function") updateActiveSearchKeywordBadge();
  if (typeof updateScopeLabelAndHint === "function") updateScopeLabelAndHint(state.keywordScope || "all");
  _lastRenderedTableScope = null; // force table header labels to re-render in the new language
  if (typeof renderRows === "function") renderRows();


  if (state.activeKey) {
    const activeRow = window._detailRow || state.rows.find((r) => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (activeRow) {
      loadDetails(activeRow);
    }
  }
}

function initLangDropdown() {
  const wrap = $("langDropdownWrap");
  const triggerBtn = $("btnLangDropdown");
  const menu = $("langDropdownMenu");
  if (!wrap || !triggerBtn || !menu) return;

  function closeDropdown() {
    wrap.classList.remove("topbar-dropdown--open");
    triggerBtn.setAttribute("aria-expanded", "false");
  }

  triggerBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = wrap.classList.toggle("topbar-dropdown--open");
    triggerBtn.setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) closeDropdown();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDropdown();
  });

  menu.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setLanguage(btn.getAttribute("data-lang"));
      closeDropdown();
    });
  });

  // Apply default/saved language
  setLanguage(state.lang);
}

function initAll() {
  initAnswerBank();
  initProfile();
  initProfileDropdown();
  initLangDropdown();
  initTasksPanel();
  prefetchUserDocuments();
  loadAnswerBank();
  if (typeof loadBidSupportingDocs === "function") {
    loadBidSupportingDocs();
  }
  if (typeof loadBidStepCheckStates === "function") {
    loadBidStepCheckStates();
  }
  if (typeof updateActiveSearchKeywordBadge === "function") {
    updateActiveSearchKeywordBadge();
  }

  // Handle direct links from email notifications (e.g. ?source=...&id=... or ?q=...)
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const sourceVal = urlParams.get("source");
    const idVal = urlParams.get("id") || urlParams.get("tender_id");
    const titleVal = urlParams.get("tender_title") || urlParams.get("title");
    // On /suppliers, /buyers and /funding the q belongs to that page: it must not start a tender search or land in recent searches.
    const ownsQuery = /^\/(suppliers|buyers|funding)(\/|$)/.test(location.pathname || "");
    const qVal = ownsQuery ? null : (urlParams.get("q") || urlParams.get("search") || urlParams.get("tender"));

    // Handle deep links opened in a new tab from a buyer/supplier "↗" link elsewhere in the
    // app (see buyerDeepLinkUrl/supplierDeepLinkUrl) — jump straight to that profile instead
    // of the default Table view.
    const openVal = urlParams.get("open");
    if (openVal === "buyer") {
      const buyerName = urlParams.get("name") || urlParams.get("buyer") || "";
      if (buyerName && typeof openBuyerProfileDrawer === "function") {
        openBuyerProfileDrawer(buyerName);
      }
      return;
    }
    if (openVal === "supplier") {
      const supplierQuery = urlParams.get("q") || urlParams.get("name") || "";
      if (supplierQuery && typeof openSupplierIntelligenceForTender === "function") {
        openSupplierIntelligenceForTender(supplierQuery);
      }
      return;
    }

    // Ensure we are in Table view
    setView("table");

    if (sourceVal && idVal) {
      let cleanTitle = (titleVal || "").trim();
      // Strip any URL prefix artifacts like SAM.govhttps://... or CanadaBuyshttps://...
      cleanTitle = cleanTitle.replace(/^[a-zA-Z0-9\s._\-]+https?:\/\/\S+/gi, "").trim();
      cleanTitle = cleanTitle.replace(/https?:\/\/\S+/gi, "").trim();
      cleanTitle = cleanTitle.replace(/^[^a-zA-Z0-9]+/, "").trim();

      const targetRow = {
        source: sourceVal,
        resource_id: idVal,
        title: cleanTitle || "Tender Details",
        tender_key: `${sourceVal}:${idVal}`
      };
      state.rows = [targetRow];
      state.isDirectTenderView = true;
      state.directTenderKey = `${sourceVal}:${idVal}`;
      state.activeKey = null;
      window._detailRow = targetRow;

      // A tender's own link (email alert, shared address) opens its details; the one-row list stays behind them
      state.autoExpandDetails = true;
      loadDetails(targetRow);

      // Enrich table row metadata in the background
      const langParam = state.lang ? `?lang=${state.lang}` : "";
      const fetchUrl = sourceVal === "etenders_ie"
        ? `/api/tender/${encodeURIComponent(idVal)}${langParam}`
        : `/api/tender/${encodeURIComponent(sourceVal)}/${encodeURIComponent(idVal)}${langParam}`;

      // a custom tender has no portal notice (the server answers 404); loadDetails shows its kept details
      if (sourceVal !== "custom") fetch(fetchUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && state.rows.length > 0 && rowKey(state.rows[0]) === `${sourceVal}:${idVal}`) {
            Object.assign(state.rows[0], detailsOverRow(state.rows[0], data));
            renderRows();
          }
        })
        .catch(() => {});

      return;
    }

    if (!ownsQuery && _isSearchLink()) {
      // Mode, portals and keyword scope come back from the address with the query (re-test 3 T6), and the filters, exactly
      // as the link has them (TF-R3): a link with no counties searches all of the UK. The address stays as it was opened
      // until the reader changes the search (see syncSearchUrl).
      state._openedLink = location.search;
      const want = SearchUrl.fromSearch(location.search, PORTALS.map((p) => p.id));
      state.statusFilter = want.mode;
      syncStatusFilterUI();
      _selectedPortals = want.portals && want.portals.length < PORTALS.length ? new Set(want.portals) : null;
      syncNativeScope();
      if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
      if (typeof applyLinkFilters === "function") applyLinkFilters(SearchUrl.filtersFromSearch(location.search), true);
      if (want.scope) {
        state.keywordScope = want.scope;
        if ($("rmKeywordScopeSelect")) $("rmKeywordScopeSelect").value = want.scope;
        if (typeof updateScopeLabelAndHint === "function") updateScopeLabelAndHint(want.scope);
      }
    }

    if (qVal) {
      const qInput = document.getElementById("rmSearchKeywordInput");
      state.q = qVal;
      if (qInput) qInput.value = qVal;
      setTimeout(async () => {
        state._resumeOnLoad = true;
        // the results saved in this browser are read from storage first, so they show at once
        if (typeof SearchCache !== "undefined" && SearchCache.ready) await Promise.race([SearchCache.ready, new Promise((r) => setTimeout(r, 1500))]);
        // the account's own countries and portals first, or a link searched only the default ones
        await Promise.race([accountPrefsReady, new Promise((r) => setTimeout(r, 6000))]);
        if (String(state.q || "").trim() !== String(qVal).trim()) return;   // the reader has typed another search meanwhile
        if (typeof search === "function") search();
        // The tab buttons and ticks are redrawn by later start-up code; show the link's own tab (a mode=all link opened on Opportunities).
        syncStatusFilterUI();
        setTimeout(syncStatusFilterUI, 1500);
      }, 300);
    }
  } catch (err) {
    console.error("Error parsing URL search params:", err);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAll);
} else {
  initAll();
}



