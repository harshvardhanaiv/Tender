// The AIV embed address holds an access token, so it comes from the server (signed-in users only)
// and is never written into this file.
async function openAivDashboard() {
  const iframe = document.getElementById("aivDashboardFrame");
  const loader = document.getElementById("aivLoader");
  const label = loader?.querySelector("span");
  const spinner = loader?.querySelector(".aiv-spinner");
  const show = (text, busy) => {
    if (!loader) return;
    loader.style.display = "";
    if (label) label.textContent = text;
    if (spinner) spinner.style.display = busy ? "" : "none";
  };
  document.getElementById("aivDashboardModal")?.classList.remove("hidden");
  if (!iframe || iframe.getAttribute("src")) return;
  show("Loading dashboard…", true);
  try {
    const res = await fetch("/api/aiv/embed-url");
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error("embed-url " + res.status);
    if (!data.url) return show("The AIV dashboard is not set up on this server.", false);
    iframe.setAttribute("src", data.url);
    // 23 Dec: some browsers block the dashboard inside a frame and show a blank page, which the page cannot detect
    // (the frame still reports "loaded"), so a link opens it on its own in a new tab
    const body = iframe.parentElement;
    if (body && !body.querySelector(".aiv-newtab")) {
      const a = document.createElement("a");
      a.className = "aiv-newtab";
      a.href = data.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Blank? Open in a new tab ↗";
      body.appendChild(a);
    }
  } catch {
    show("The dashboard could not be loaded. Close it and try again.", false);
  }
}

function closeAivDashboard() {
  document.getElementById("aivDashboardModal")?.classList.add("hidden");
}
window.closeAivDashboard = closeAivDashboard;

document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("btnAivDashboard");
  btn?.addEventListener("click", openAivDashboard);
  document.getElementById("aivDashboardClose")?.addEventListener("click", closeAivDashboard);
});

async function loadCurrentUser() {
  try {
    const res = await fetch("/api/me");
    if (!res.ok) return;
    const data = await res.json();
    // the token first: saves made while preferences load were sent with the last session's token and refused once
    if (data.csrf_token) {
      _csrfToken = data.csrf_token;
      _csrfFresh = true;
      sessionStorage.setItem("tf_csrf", _csrfToken);
    }
    state.username = data.username || "";
    if (typeof loadSavedFits === "function") loadSavedFits();   // the companies can load before the name is known, or after
    if (window.TFLocation) { window.TFLocation.configure({ storageKey: () => storageKey("last_location") }); window.TFLocation.init(); }
    if (window.RecentViews) window.RecentViews.configure({ storageKey: () => storageKey("recent_views") });
    state.email = data.email || "";
    // S5: without its address the AIV Dashboard only opened an empty page
    if (data.aiv_configured === false) $("btnAivDashboard")?.classList.add("hidden");

    // Now that username is known, reload all preferences from user-scoped keys.
    // 1) Pull from server first — writes authoritative values into localStorage
    //    so portals/theme/lang/view/panels sync across browsers.
    await loadPrefsFromServer();

    // 2) Read lang (may have been updated by server) and load local prefs
    state.lang = localStorage.getItem(storageKey("tf_lang")) || "en";
    loadPrefs();
    loadPanelPrefs();
    if (typeof loadBidStepCheckStates === "function") {
      loadBidStepCheckStates();
    }

    // Re-render portal picker now that we have the correct user-scoped prefs
    loadPortalPrefs();
    reconcilePortalCatalogue();
    renderManageCountriesList("");
    if (typeof updateUkCountyFilterVisibility === "function") updateUkCountyFilterVisibility();
    syncNativeScope();
    _accountPrefsDone();
    // a search that did not wait for the account (typed at once, or a slow answer) is asked again of the portals it missed
    if (typeof rerunIfSearchWidened === "function") rerunIfSearchWidened();

    // Sync scope dropdown label and hint with restored/default scope
    if (typeof updateScopeLabelAndHint === "function") {
      updateScopeLabelAndHint(state.keywordScope || "all");
      const s2 = $("rmKeywordScopeSelect");
      if (s2) s2.value = state.keywordScope || "all";
    }

    // Re-apply restored activeProfileId to the dropdown in case loadCompanyProfiles()
    // already ran and populated it before we knew the user (race condition fix)
    if (typeof populateFitProfileSelect === "function") populateFitProfileSelect();

    // Fetch saved + recent searches from server (authoritative across browsers)
    // Must run AFTER state.username is set so lsSet writes to correct scoped key
    await Promise.all([loadServerSavedSearches(), loadServerRecentSearches()]);

    // Theme & Language (applied after server prefs are loaded)
    initTheme();
    loadSavedProfileColor();
    setLanguage(state.lang);

    // UI components
    renderSearchChips();
    updateViewToggle();


    state.creditBalance = data.balance ?? state.creditBalance;
    state.plan = data.plan || state.plan || "free";
    if (data.costs && typeof data.costs === "object") { state.creditCosts = data.costs; refreshAnalyseButtons(); }
    if (state.creditBalance != null) {
      lsSet("tf_credit_balance", state.creditBalance);
    }
    if (state.plan) {
      lsSet("tf_user_plan", state.plan);
    }
    state.lowCredit = !!data.low_credit;
    updatePlanBadge(); // updateCreditDisplay() returns before this while the balance is unknown
    state.role = data.role || "member";
    state.isAdmin = !!data.is_admin;
    $("navAdmin")?.classList.toggle("hidden", !state.isAdmin);
    if (data.csrf_token) {
      _csrfToken = data.csrf_token;
      _csrfFresh = true;
      sessionStorage.setItem("tf_csrf", _csrfToken);
    }

    // Update initials in topbar avatar button
    const initialsSpan = $("navProfileInitials");
    if (initialsSpan) {
      const nameToUse = state.username || state.email;
      drawTopbarValue(initialsSpan, { kind: "avatar", text: nameToUse ? nameToUse.trim().charAt(0).toUpperCase() : null });
    }

    // Update detailed profile dropdown header
    const dropdownName = $("dropdownProfileName");
    const dropdownEmail = $("dropdownProfileEmail");
    const dropdownPlan = $("dropdownProfilePlan");
    if (dropdownName) {
      dropdownName.textContent = state.username || state.email || "User";
    }
    if (dropdownEmail) {
      dropdownEmail.textContent = state.email || "";
    }
    if (dropdownPlan) {
      const plan = (state.plan || "free").toLowerCase();
      dropdownPlan.className = "topbar-dropdown__profile-badge";
      dropdownPlan.onclick = null;
      if (plan === "advance" || plan === "teams" || plan === "business" || plan === "premium" || plan === "enterprise") {
        dropdownPlan.textContent = "★ Teams";
        dropdownPlan.classList.add("topbar-dropdown__profile-badge--business");
      } else if (plan === "standard" || plan === "solo") {
        dropdownPlan.textContent = "★ Solo";
        dropdownPlan.classList.add("topbar-dropdown__profile-badge--pro");
      } else {
        // Free plan: this used to fall into the Solo branch above and mislabel free users as
        // paying subscribers. Show an upgrade CTA instead of a (wrong) plan name.
        dropdownPlan.textContent = "⚡ Upgrade to paid plan";
        dropdownPlan.classList.add("topbar-dropdown__profile-badge--upgrade");
        dropdownPlan.onclick = () => {
          $("profileDropdownWrap")?.classList.remove("topbar-dropdown--open");
          $("btnProfileDropdown")?.setAttribute("aria-expanded", "false");
          openPricingModal();
        };
      }
    }

    updateCreditDisplay();
    if (state.lowCredit && state.creditBalance != null) {
      const dismissed = sessionStorage.getItem("tf_low_credit_dismissed");
      if (!dismissed) $("lowCreditBanner")?.classList.remove("hidden");
    }

    if (typeof window.maybeTriggerWalkthroughForUser === "function") {
      window.maybeTriggerWalkthroughForUser(state.username || state.email);
    }
  } catch {/* ignore */ }
}

// The avatar's initial and the credit balance in the top bar: the text, or a grey loading bar while the account is read.
// v: { kind: "avatar" | "credits", text } (text null while loading)
function topbarValueHtml(v) {
  return v.text == null ? `<span class="topbar-skeleton topbar-skeleton--${v.kind}"></span>` : esc(v.text);
}
function drawTopbarValue(el, v) {
  if (!window.TFDraw || !window.TFDraw("topbarValue", el, v)) el.innerHTML = topbarValueHtml(v);
}

function updatePlanBadge() {
  const badge = $("headerPlanBadge");
  if (!badge) return;
  const plan = (state.plan || "free").toLowerCase();
  badge.className = "plan-badge";
  if (plan === "advance" || plan === "teams" || plan === "business" || plan === "premium" || plan === "enterprise") {
    badge.textContent = "TEAMS";
    badge.classList.add("plan-badge--business");
  } else if (plan === "standard" || plan === "solo") {
    badge.textContent = "SOLO";
    badge.classList.add("plan-badge--pro");
  } else {
    badge.textContent = "FREE";
    badge.classList.add("plan-badge--free");
  }
}

function updateCreditDisplay() {
  const el = $("creditBalance");
  const btn = $("btnCredits");
  if (!el) return;
  if (state.creditBalance == null) {
    drawTopbarValue(el, { kind: "credits", text: null });
    if (btn) btn.classList.add("topbar-btn--loading");
    return;
  }
  drawTopbarValue(el, { kind: "credits", text: state.creditBalance.toLocaleString() });
  el.classList.toggle("credit-balance--low", state.lowCredit);
  if (btn) {
    btn.classList.remove("topbar-btn--loading");
    // Icon-only by default; the balance slides out on hover (see .topbar-btn__credits-label in styles.css).
    btn.title = `${state.creditBalance.toLocaleString()} credits · Plan: ${planDisplayName(state.plan)} — click to buy credits`;
    // live test 22 Dec: on phones the word "credits" is hidden, so a screen reader heard only a number
    btn.setAttribute("aria-label", `${state.creditBalance.toLocaleString()} credits, view plans and buy credits`);
  }
  updatePlanBadge();
}

// A paid run is charged when it starts, but its answer can take one to three minutes: read the balance again a moment
// after the start, so the header does not keep the old figure for the whole run (UI test 9 Dec, bug 9).
function refreshCreditsSoon() {
  setTimeout(refreshCredits, 1500);
  setTimeout(refreshCredits, 5000);
}

async function refreshCredits() {
  try {
    // 14 Dec: never the shared copy. A Summary refunded 1.75 s after its charge kept the header 3 credits short: the
    // check made 1.5 s in was reused for 10 s, so the one after the refund showed the old balance until a reload.
    const res = await fetch("/api/me", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    state.creditBalance = data.balance ?? state.creditBalance;
    state.lowCredit = !!data.low_credit;
    state.plan = data.plan || state.plan;
    state.pendingChange = data.pending_change || null;
    state.periodEnd = String(data.current_period_end || "").slice(0, 10);
    state.nextExpiry = data.next_expiry || null;
    state.monthlyAllowance = data.monthly_allowance;
    updateCreditDisplay();
    if (!state.lowCredit) $("lowCreditBanner")?.classList.add("hidden");   // it stayed after a top-up until a reload (29 Dec)
  } catch {/* ignore */ }
}

function billingDay(isoDay) {
  const d = new Date(`${isoDay}T12:00:00`);
  return isoDay && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    : "";
}


// The low-credit banner is fixed to the bottom of the window. While it shows, --tf-bottom-banner holds its height and the
// pages beside the sidebar end above it (theme.css), so it never covers a Save bar such as My Profile's.
(function watchLowCreditBanner() {
  const el = document.getElementById("lowCreditBanner");
  if (!el) return;
  const sync = () => {
    const h = el.classList.contains("hidden") ? 0 : el.offsetHeight;
    document.documentElement.style.setProperty("--tf-bottom-banner", `calc(${h}px + var(--tf-tabbar, 0px))`);   // and the phone's bottom bar
  };
  new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ["class"] });
  if (window.ResizeObserver) new ResizeObserver(sync).observe(el);
  sync();
})();
