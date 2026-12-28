/* TenderFlow shell: sidebar highlighting and one section open at a time.
   Sections still open through their existing open…() functions in app.js
   (Planning leads: planning.js); this file only coordinates them. */
(function () {
  "use strict";

  // [sidebar button id, section element id, close function in app.js]
  const SECTIONS = [
    ["btnConnectionsNav", "connectionsModal", "closeConnections"],
    ["btnDashboard", "dashboardModal", "closeDashboard"],
    ["btnFunding", "fundingModal", "closeFunding"],
    ["btnAivDashboard", "aivDashboardModal", "closeAivDashboard"],
    ["btnPlanningLeads", "planningLeadsModal", "closePlanningLeads"],
    ["btnGrowthStudio", "growthStudioModal", "closeGrowthStudio"],
    ["btnBuyerIntelligence", "buyerIntelligenceModal", "closeBuyerIntelligenceModal"],
    ["btnSupplierIntelligence", "supplierIntelligenceModal", "closeSupplierIntelligenceModal"],
    ["btnAnswerBank", "abModal", "closeAnswerBank"],
    ["btnDropdownCompanyProfiles", "cpModal", "closeCpModal"],
    ["btnUserDocuments", "userDocumentsModal", "closeUserDocuments"],
    ["btnHistory", "historyModal", "closeHistoryModal"],
    ["btnProfile", "profileModal", "closeProfile"],
    ["navBilling", "pricingModal", "closePricingModal"],
    // team.js makes these the first time they open (see tf:section-created below)
    ["btnTeam", "teamModal", "closeTeamPage"],
    ["btnIntegrations", "integrationsModal", "closeIntegrationsPage"],
  ];

  const byId = (id) => document.getElementById(id);
  const isOpen = (el) => Boolean(el) && !el.classList.contains("hidden");

  function closeSection(sectionId) {
    const el = byId(sectionId);
    if (!isOpen(el)) return;
    const entry = SECTIONS.find((s) => s[1] === sectionId);
    const close = entry && window[entry[2]];
    if (typeof close === "function") close();
    else el.classList.add("hidden");
  }

  // The buyer profile drawer floats above every section, so a sidebar click must dismiss it too.
  function closeBuyerDrawer() {
    byId("buyerProfileDrawerModal")?.classList.add("hidden");
  }

  // The tender details panel (opened from Pipeline or a result) sits above every page: it stayed over Team after a sidebar
  // click, and its buttons acted on the tender left behind (live re-test 14a)
  function closeTenderDetails() {
    const el = byId("expandModal");
    if (!isOpen(el)) return;
    if (typeof window.closeExpandModal === "function") window.closeExpandModal();
    else el.classList.add("hidden");
  }

  function closeAllExcept(keepId) {
    closeBuyerDrawer();
    closeTenderDetails();
    SECTIONS.forEach(([, sectionId]) => {
      if (sectionId !== keepId) closeSection(sectionId);
    });
  }

  // The page the address names is the one highlighted, even if another section is also open (re-test 3 BN4: /buyers lit "Pipeline").
  const ROUTE_NAV = {
    buyers: "btnBuyerIntelligence", suppliers: "btnSupplierIntelligence", funding: "btnFunding", planning: "btnPlanningLeads",
    growth: "btnGrowthStudio", answers: "btnAnswerBank", documents: "btnUserDocuments", history: "btnHistory", pipeline: "btnDashboard",
  };
  function pickActive(path, isSectionOpen) {
    const open = SECTIONS.filter(([, sectionId]) => isSectionOpen(sectionId));
    const routeNav = ROUTE_NAV[(String(path || "").split("/")[1] || "").toLowerCase()];
    return open.find(([navId]) => navId === routeNav) || open[0] || null;
  }

  // Full test 22 Dec: with a page open, Tab went on through the hidden search page behind it ("Recent searches" took focus
  // out of sight). The search page is made inert while a page covers it, and a page that has just opened takes focus on its
  // heading, so the next Tab is inside it. The menu and top bar stay reachable: pages sit beside them, not over them.
  let focusedSection = null;
  function focusSection(sectionId) {
    const el = byId(sectionId);
    if (!el) return;
    setTimeout(() => {   // after the page's own opener, which may focus its search box
      if (!isOpen(el) || el.contains(document.activeElement)) return;
      const target = Array.from(el.querySelectorAll("h1, h2, [id$='Title']")).find((h) => h.getClientRects().length) || el;
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      try { target.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    }, 60);
  }

  function syncActive() {
    const open = pickActive(location.pathname, (sectionId) => isOpen(byId(sectionId)));
    const openNav = open ? open[0] : "navSearch";
    const activeId = openNav === "btnIntegrations" ? "btnConnectionsNav" : openNav;   // one menu entry for both (S5)
    document.body.classList.toggle("tf-section-open", Boolean(open));
    const behind = document.querySelector(".tf-main > .app-layout");
    if (behind) behind.inert = Boolean(open);
    const openId = open ? open[1] : null;
    if (openId && openId !== focusedSection) focusSection(openId);
    focusedSection = openId;
    if (open) document.documentElement.classList.remove("tf-routing");   // the section the address named has opened
    document.querySelectorAll(".tf-nav").forEach((el) => {
      const active = el.id === activeId;
      el.classList.toggle("is-active", active);
      if (active) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
    document.querySelectorAll("#tfTabbar [data-tab-nav]").forEach((el) => {
      if (el.dataset.tabNav === openNav) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
  }

  // ── landing page: any sidebar page can be the one the app opens on ──────────────────────────────
  // Kept in the user's server preferences ("landing_page" = a sidebar button id). Hover a menu item and press its star
  // (or right-click the item) to make it the landing page; press it again to go back to Tender search.
  const LANDING_KEY = "landing_page";
  const LANDING_NAVS = ["navSearch"].concat(SECTIONS.map((s) => s[0]));
  let landingId = "navSearch";

  function savePref(value) {
    fetch("/api/user-prefs", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefs: { [LANDING_KEY]: value } }),
    }).catch(() => { /* the star still shows the choice for this visit */ });
  }

  function paintLanding() {
    LANDING_NAVS.forEach((id) => {
      const star = byId(id)?.querySelector(".tf-nav__pin");
      if (!star) return;
      const on = id === landingId;
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("is-on", on);
      star.setAttribute("aria-pressed", on ? "true" : "false");
      star.title = on ? "This is your landing page. Press to go back to Tender search." : "Open the app on this page";
    });
  }

  function setLanding(id) {
    landingId = landingId === id ? "navSearch" : id;
    paintLanding();
    savePref(landingId);
  }

  function addLandingStars() {
    LANDING_NAVS.forEach((id) => {
      const nav = byId(id);
      if (!nav || !nav.classList.contains("tf-nav") || nav.querySelector(".tf-nav__pin")) return;   // not in the account menu
      const star = document.createElement("span");
      star.className = "tf-nav__pin";
      star.setAttribute("role", "button");
      star.setAttribute("aria-label", "Make this my landing page");
      star.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); setLanding(id); });
      nav.appendChild(star);
      nav.addEventListener("contextmenu", (e) => { e.preventDefault(); setLanding(id); });
    });
    paintLanding();
  }

  // Opens the chosen page once, unless the address already points somewhere or something is already open.
  async function openLanding() {
    let saved = null;
    try {
      const res = await fetch("/api/user-prefs", { credentials: "same-origin" });
      if (!res.ok) return;
      const data = await res.json();
      saved = data && data.prefs ? data.prefs[LANDING_KEY] : null;
    } catch (e) { return; }
    if (!saved || !LANDING_NAVS.includes(saved)) return;
    landingId = saved;
    paintLanding();
    if (saved === "navSearch" || location.search || location.hash) return;
    for (let i = 0; i < 20; i++) { // Growth Studio's button appears once the server config has loaded
      if (SECTIONS.some(([, sectionId]) => isOpen(byId(sectionId)))) return;
      const btn = byId(saved);
      if (btn && !btn.classList.contains("hidden")) { btn.click(); return; }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  // ── Escape on a page (v5 D6) ───────────────────────────────────────────────────────────────────────
  // Sidebar pages are built as full-screen panels, and each page's own Escape handler used to close it, which dropped the
  // user on Tender search. Escape now closes only something open on top of a page: a dialog, a form, a filter box or a
  // list. With nothing open it is stopped here, before any page handler sees it. A page opened from the bid assistant
  // (Answer Bank, a company's details) is acting as a dialog over the bid, so Escape still takes the user back to the bid.
  const DIALOG_SELECTOR = [
    ".modal-overlay", ".ab-editor-overlay", ".tm-ov", ".cx-overlay", "[role='dialog']", "[aria-modal='true']",
    ".tf-popover", "[role='listbox']", "[role='menu']", ".bid-company-ask",
  ].join(", ");
  function shown(el) {
    if (!el || el.classList.contains("hidden") || el.hidden) return false;
    const st = window.getComputedStyle ? window.getComputedStyle(el) : null;
    return !st || (st.display !== "none" && st.visibility !== "hidden");
  }
  // Something left open on the search page sits behind a full-screen page and must not count as open over it (re-test:
  // Team closed on Escape because a dropdown under it was still marked open). Hit-test its middle: on top, or not.
  function onTop(doc, el) {
    if (typeof doc.elementFromPoint !== "function" || typeof el.getBoundingClientRect !== "function") return true;
    const r = el.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return false;
    const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 40));
    return !hit || el.contains(hit) || (hit.contains && hit.contains(el));
  }
  function escapeKeepsPage(doc) {
    const sectionIds = new Set(SECTIONS.map((s) => s[1]));
    const openPages = SECTIONS.filter(([, id]) => shown(doc.getElementById(id)));
    if (!openPages.length) return false;
    if (typeof window.tfSectionOverBid === "function" && window.tfSectionOverBid()) return false;
    // A company's details form on the Company profiles page closes on Escape, back to the list (35-company-profile-modal.js)
    if (openPages.some(([, id]) => id === "cpModal") && shown(doc.getElementById("cpFormView"))) return false;
    const active = doc.activeElement;
    if (active && active.getAttribute && active.getAttribute("aria-expanded") === "true") return false;
    const others = Array.from(doc.querySelectorAll(DIALOG_SELECTOR)).filter((el) => {
      if (sectionIds.has(el.id)) return false;
      return shown(el) && !(el.closest && el.closest(".hidden")) && onTop(doc, el);
    });
    return others.length === 0;
  }
  function guardEscape(e) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (!escapeKeepsPage(document)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }

  function init() {
    if (!document.body.classList.contains("tf-shell")) return;
    window.addEventListener("keydown", guardEscape, true);
    wireBackButton();
    addLandingStars();
    openLanding();

    // Capture phase: close the current section before the button's own handler opens the next one.
    SECTIONS.forEach(([navId, sectionId]) => {
      byId(navId)?.addEventListener("click", () => closeAllExcept(sectionId), true);
    });
    byId("navSearch")?.addEventListener("click", () => closeAllExcept(null));
    byId("navBilling")?.addEventListener("click", () => {
      if (typeof window.openPricingModal === "function") window.openPricingModal();
    });

    // The phone's bottom bar presses the menu's own buttons; More opens the whole menu
    document.addEventListener("click", (e) => {
      const go = e.target.closest && e.target.closest("[data-tab-nav], [data-goto-nav]");
      if (go) { byId(go.dataset.tabNav || go.dataset.gotoNav)?.click(); return; }
      if (e.target.closest && e.target.closest("#btnTabMore")) setTimeout(() => byId("btnRailMenu")?.click(), 0);
    });
    new MutationObserver(() => byId("btnTabMore")?.setAttribute("aria-expanded", String(document.body.classList.contains("tf-rail-open"))))
      .observe(document.body, { attributes: true, attributeFilter: ["class"] });

    const observer = new MutationObserver(syncActive);
    const watch = (el) => el && observer.observe(el, { attributes: true, attributeFilter: ["class"] });
    SECTIONS.forEach(([, sectionId]) => watch(byId(sectionId)));
    // Connections builds its page the first time it is opened
    document.addEventListener("connections:created", () => { watch(byId("connectionsModal")); syncActive(); });
    // Team and Integrations (team.js) are made the first time they open
    document.addEventListener("tf:section-created", (e) => { watch(byId(e.detail && e.detail.id)); syncActive(); });
    syncActive();
  }

  // ── Back and Forward between pages (live test 14 Dec: Back from Funding jumped straight to Tender search) ──────────
  // Every page sets its address with replaceState, so the browser kept a single entry for the whole app. Here a change to
  // another page's address becomes a new entry, and Back / Forward open the page the address names.
  const PATH_NAV = {
    "": "navSearch", pipeline: "btnDashboard", team: "btnTeam", buyers: "btnBuyerIntelligence", suppliers: "btnSupplierIntelligence",
    planning: "btnPlanningLeads", funding: "btnFunding", aiv: "btnAivDashboard", growth: "btnGrowthStudio", answers: "btnAnswerBank",
    profiles: "btnDropdownCompanyProfiles", documents: "btnUserDocuments", history: "btnHistory", account: "btnProfile",
    connections: "btnConnectionsNav", integrations: "btnIntegrations", billing: "navBilling",
    "saved-searches": "btnManageSavedSearches",   // a dialog over Tender search, not a sidebar page
  };
  const pageOf = (url) => {
    try { return (new URL(url, location.href).pathname.split("/")[1] || "").toLowerCase(); } catch (e) { return null; }
  };
  // How the app's own address change is kept: "same" (this page's own state, e.g. a search's filters), "push" (another
  // page: a new entry) or "replace". Closing a page sends the address to "/" a moment before the next page sets its own,
  // so a "/" entry followed within `settleMs` by another page is replaced by it, not left as a page of its own.
  function historyMove(fromPage, toPage, now, last, opts) {
    if (toPage === null || toPage === fromPage) return "same";
    if (!(toPage in PATH_NAV) || !(fromPage in PATH_NAV)) return "replace";
    if (opts.restoring || !opts.ready) return "replace";
    if (last && last.page === "" && now - last.at < opts.settleMs) return "replace";
    return "push";
  }

  function wireBackButton() {
    if (document.documentElement.classList.contains("role-buyer")) return;   // the buyer workspace keeps its own addresses
    let ready = false, restoringUntil = 0, last = null;
    const settleMs = 600;
    // Start-up routing has settled 1.5 s after the page has loaded, or at the first click or key press, whichever comes first
    const arm = () => setTimeout(() => { ready = true; }, 1500);
    if (document.readyState === "complete") arm(); else window.addEventListener("load", arm);
    ["pointerdown", "keydown"].forEach((t) => window.addEventListener(t, () => { ready = true; }, { capture: true, once: true }));
    const replace = history.replaceState.bind(history), push = history.pushState.bind(history);
    history.replaceState = function (state, title, url) {
      if (url == null) return replace(state, title, url);
      const now = Date.now();
      const move = historyMove(pageOf(location.href), pageOf(url), now, last, { restoring: now < restoringUntil, ready, settleMs });
      if (move !== "push") {
        if (move === "replace" && last && last.page === "" && now - last.at < settleMs) last = null;
        return replace(state, title, url);
      }
      last = { page: pageOf(url), at: now };
      return push(state, title, url);
    };
    window.addEventListener("popstate", (e) => {
      if (e.state && e.state.returnToBuyer) return;   // app.js reopens the buyer drawer itself
      restoringUntil = Date.now() + 1500;   // the pages opened now set their address in place
      last = null;
      const page = pageOf(location.href);
      const navId = PATH_NAV[page];
      if (navId === undefined) return;
      const saved = byId("savedSearchesModal");
      if (navId !== "btnManageSavedSearches" && isOpen(saved) && typeof window.closeSavedSearchesModal === "function") window.closeSavedSearchesModal();
      if (navId === "navSearch") { closeAllExcept(null); return; }
      if (navId === "btnManageSavedSearches") {
        closeAllExcept(null);
        if (!isOpen(saved)) byId(navId)?.click();
        return;
      }
      const entry = SECTIONS.find(([n]) => n === navId);
      if (entry && isOpen(byId(entry[1]))) { closeAllExcept(entry[1]); return; }
      const btn = byId(navId);
      if (btn && !btn.classList.contains("hidden")) btn.click();
    });
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { pickActive, ROUTE_NAV, SECTIONS, historyMove, PATH_NAV, escapeKeepsPage };
  if (typeof document === "undefined") return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
