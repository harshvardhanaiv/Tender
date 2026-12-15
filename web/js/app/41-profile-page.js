function initProfile() {
  $("btnPauseSearch")?.addEventListener("click", pauseSearchUI);
  $("btnResumeSearch")?.addEventListener("click", () => (state.searchPhase === "stopped" ? resumeSearch() : resumeSearchUI()));
  $("btnStopSearchBanner")?.addEventListener("click", stopSearch);
  $("btnProfile")?.addEventListener("click", openProfile);
  $("profileClose")?.addEventListener("click", closeProfile);
  $("btnDropdownCompanyProfiles")?.addEventListener("click", openCpModal);
  $("profileModal")?.addEventListener("click", e => { if (e.target === $("profileModal")) closeProfile(); });
  initProfileColorSection();
  loadSavedProfileColor();

  $("btnUserDocuments")?.addEventListener("click", () => openUserDocuments());
  $("userDocumentsClose")?.addEventListener("click", closeUserDocuments);
  // This box only chooses which company's documents are listed (and which company new uploads go to).
  // It must not switch the company the rest of the app is working as.
  $("userDocsCompanyFilter")?.addEventListener("change", filterAndRenderUserDocuments);

  $("adminUserSearch")?.addEventListener("input", e => {
    profileState.search = e.target.value;
    renderAdminUsers();
  });

  // Set up AI settings form events
  const providerSelect = $("aiProviderSelect");
  const keyGroup = $("aiKeyGroup");
  const modelGroup = $("aiModelGroup");
  const keyInput = $("aiApiKeyInput");
  const modelInput = $("aiModelInput");
  const defaultText = $("aiModelDefaultText");
  const saveBtn = $("btnSaveAiSettings");
  const toggleKeyBtn = $("btnToggleAiKey");

  const modelDefaults = {
    system: "",
    deepseek: "deepseek-chat",
    openai: "gpt-4o",
    gemini: "gemini-1.5-flash",
    claude: "claude-3-5-sonnet-20241022"
  };

  if (providerSelect) {
    providerSelect.addEventListener("change", () => {
      const val = providerSelect.value;
      if (val === "system") {
        keyGroup?.classList.add("hidden");
        modelGroup?.classList.add("hidden");
      } else {
        keyGroup?.classList.remove("hidden");
        modelGroup?.classList.remove("hidden");
        if (defaultText) defaultText.textContent = modelDefaults[val] || "";
        // If the model input is empty, fill it with default
        if (modelInput && (!modelInput.value.trim() || Object.values(modelDefaults).includes(modelInput.value.trim()))) {
          modelInput.value = modelDefaults[val] || "";
        }
      }
    });
  }

  if (toggleKeyBtn && keyInput) {
    toggleKeyBtn.addEventListener("click", () => {
      const isShowingLastFour = keyInput.dataset.showingUnmasked === "true";
      if (isShowingLastFour) {
        // Switch to all stars
        keyInput.dataset.showingUnmasked = "false";
        toggleKeyBtn.textContent = "👁️";
        if (keyInput.value && !keyInput.value.includes("*")) {
          keyInput.dataset.original = keyInput.value;
        }
        keyInput.value = keyInput.dataset.original ? maskAllStars(keyInput.dataset.original) : "";
      } else {
        // Switch to last 4 values and all preceding stars
        keyInput.dataset.showingUnmasked = "true";
        toggleKeyBtn.textContent = "🙈";
        if (keyInput.value && !keyInput.value.includes("*")) {
          keyInput.dataset.original = keyInput.value;
        }
        keyInput.value = keyInput.dataset.original ? maskApiKey(keyInput.dataset.original) : "";
      }
    });
  }

  function saveAiSettings() {
    const provider = providerSelect ? providerSelect.value : "system";
    let key = keyInput ? keyInput.value.trim() : "";
    const model = modelInput ? modelInput.value.trim() : "";

    if (key.includes("*")) {
      key = keyInput.dataset.original || "";
    }

    localStorage.setItem("ai_provider", provider);
    localStorage.setItem("ai_api_key", key);
    localStorage.setItem("ai_model", model);

    if (keyInput) {
      keyInput.value = key ? maskAllStars(key) : "";
      keyInput.dataset.original = key;
      keyInput.dataset.showingUnmasked = "false";
    }
    if (toggleKeyBtn) toggleKeyBtn.textContent = "👁️";
  }

  if (saveBtn) {
    saveBtn.addEventListener("click", saveAiSettings);
  }

  // ── Email Automation Settings ──
  const emailToggle = $("emailAlertsToggle");
  const newMatchToggle = $("newMatchAlertsToggle");
  const newMatchFreq = $("newMatchFrequency");
  const deadlineRemindersToggle = $("deadlineRemindersToggle");
  const deadlineThreshold = $("deadlineRemindersThreshold");
  const lowCreditToggle = $("lowCreditWarningToggle");
  const lowCreditThreshold = $("lowCreditThreshold");
  const fitScoreThreshold = $("fitScoreThreshold");
  const btnSaveEmailSettings = $("btnSaveEmailSettings");
  const btnTestEmail = $("btnTestEmailAlert");
  const emailStatus = $("emailAlertStatus");

  // Email settings are loaded lazily when the profile modal is opened (see setupProfileEmailSettings → btnProfile click)

  async function saveEmailSettings() {
    const emailAlertsToggle = $("emailAlertsToggle");
    const newMatchToggle = $("newMatchAlertsToggle");
    const newMatchFreq = $("newMatchFrequency");
    const deadlineRemindersToggle = $("deadlineRemindersToggle");
    const deadlineThreshold = $("deadlineRemindersThreshold");
    const lowCreditToggle = $("lowCreditWarningToggle");
    const lowCreditThreshold = $("lowCreditThreshold");
    const fitScoreThreshold = $("fitScoreThreshold");
    const txtEmail = $("txtProfileNotificationEmail");
    const selCompany = $("selProfileEmailCompany");

    const rawFit = fitScoreThreshold ? fitScoreThreshold.value : "70%";
    const fitScoreVal = parseInt(rawFit.replace("%", "").replace("+", "").trim(), 10) || 70;

    const payload = {
      automated_emails_enabled: emailAlertsToggle ? emailAlertsToggle.checked : true,
      email_alerts_enabled: emailAlertsToggle ? emailAlertsToggle.checked : true,
      best_fit_emails_enabled: newMatchToggle ? newMatchToggle.checked : true,
      new_match_alerts_enabled: newMatchToggle ? newMatchToggle.checked : true,
      email_frequency: newMatchFreq ? newMatchFreq.value : "Immediately",
      new_match_frequency: newMatchFreq ? newMatchFreq.value : "Immediately",
      deadline_reminders_enabled: deadlineRemindersToggle ? deadlineRemindersToggle.checked : true,
      deadline_reminders_threshold: deadlineThreshold ? deadlineThreshold.value : "7 days before",
      low_credit_warning_enabled: lowCreditToggle ? lowCreditToggle.checked : false,
      low_credit_threshold: lowCreditThreshold ? lowCreditThreshold.value : "Below 50 credits",
      min_fit_score: fitScoreVal,
      fit_score_threshold: `${fitScoreVal}%`,
      notification_email: txtEmail ? (txtEmail.value || "").trim() : "",
      selected_profile_id: selCompany ? selCompany.value : ""
    };

    const res = await fetch("/api/email-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || "Failed to save email settings");
    }
    return data;
  }

  if (btnSaveEmailSettings) {
    btnSaveEmailSettings.addEventListener("click", () => {
      saveEmailSettings()
        .then(() => cpShowToast("Email settings saved successfully!", "success"))
        .catch(err => cpShowToast("Error saving email settings: " + err.message, "error"));
    });
  }

  const btnSaveGlobal = $("btnSaveProfileGlobal");
  if (btnSaveGlobal) {
    btnSaveGlobal.addEventListener("click", async () => {
      btnSaveGlobal.disabled = true;
      btnSaveGlobal.classList.remove("profile-btn-save--lit", "profile-btn-saved");
      btnSaveGlobal.innerHTML = `
        <svg class="spin-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25" stroke="currentColor" stroke-width="3"></circle>
          <path d="M12 2 a10 10 0 0 1 10 10" stroke="currentColor" stroke-width="3"></path>
        </svg>
        Saving...`;
      try {
        saveProfileColor({ quiet: true });
        saveAiSettings();
        await saveEmailSettings();
        saveProfileCountries();

        // If user typed an email in the Add Email box, auto-submit it
        const recipientInput = document.getElementById("txtAddRecipientEmail");
        const pendingEmail = (recipientInput?.value || "").trim().toLowerCase();
        if (pendingEmail && pendingEmail.includes("@") && pendingEmail.includes(".")) {
          await addNotificationRecipient();
        }

        cpShowToast("Profile settings saved successfully!", "success");

        captureInitialProfileState();

        btnSaveGlobal.disabled = true;
        btnSaveGlobal.classList.remove("profile-btn-save--lit");
        btnSaveGlobal.classList.add("profile-btn-saved");
        btnSaveGlobal.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
          Profile Saved`;
      } catch (err) {
        cpShowToast("Error saving profile: " + err.message, "error");
        btnSaveGlobal.disabled = false;
        btnSaveGlobal.classList.add("profile-btn-save--lit");
        btnSaveGlobal.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
            <polyline points="17 21 17 13 7 13 7 21"></polyline>
            <polyline points="7 3 7 8 15 8"></polyline>
          </svg>
          Save changes`;
      }
    });
  }

  if (emailToggle) {
    emailToggle.addEventListener("change", saveEmailSettings);
  }

  if (btnTestEmail && emailStatus) {
    btnTestEmail.addEventListener("click", () => {
      btnTestEmail.disabled = true;
      btnTestEmail.textContent = "Sending...";
      emailStatus.style.display = "none";
      fetch("/api/email-notifications/test", { method: "POST" })
        .then(r => r.json())
        .then(data => {
          if (data.ok) {
            emailStatus.textContent = "✅ Check complete! Any qualifying tenders have been emailed.";
            emailStatus.style.color = "var(--success-text, #16a34a)";
          } else {
            emailStatus.textContent = `❌ Error: ${data.error || "Unknown error"}`;
            emailStatus.style.color = "var(--critical-text, #dc2626)";
          }
          emailStatus.style.display = "block";
        })
        .catch(() => {
          emailStatus.textContent = "❌ Network error sending test email.";
          emailStatus.style.color = "var(--critical-text, #dc2626)";
          emailStatus.style.display = "block";
        })
        .finally(() => {
          btnTestEmail.disabled = false;
          btnTestEmail.textContent = "🧪 Send Test Email Now";
        });
    });
  }

  // Init Supplier Intelligence & Buyer Intelligence events
  initSupplierIntelligenceEvents();
  initBuyerIntelligenceEvents();

  // Handle escape key. Escape closes an open filter box (distance, dates) and nothing else: whether one was open is read before
  // the filter code closes it, otherwise the same keypress would also close the whole page.
  let _escapeHadPopover = false;
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") _escapeHadPopover = !!document.querySelector(".tf-popover:not(.hidden)");
  }, true);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && _escapeHadPopover) { _escapeHadPopover = false; return; }
    if (e.key === "Escape") {
      if (!$("supplierIntelligenceModal")?.classList.contains("hidden")) {
        closeSupplierIntelligenceModal();
      }
      if (!$("buyerIntelligenceModal")?.classList.contains("hidden")) {
        closeBuyerIntelligenceModal();
      }
      if (!$("buyerProfileDrawerModal")?.classList.contains("hidden")) {
        closeBuyerProfileDrawer();
      }
      if (!$("pricingModal")?.classList.contains("hidden")) {
        closePricingModal();
      }
      if (!$("profileModal")?.classList.contains("hidden")) {
        closeProfile();
      }
      if (!$("userDocumentsModal")?.classList.contains("hidden")) {
        closeUserDocuments();
      }
      if (!$("docPreviewModal")?.classList.contains("hidden")) {
        closeDocPreviewModal();
      }
    }
  });

// ── SUPPLIER INTELLIGENCE ENGINE ───────────────────────────────────────
let _supplierSearchTimeout = null;
let _currentSupplierFilterSme = false;
let _currentSupplierFilterVcse = false;
let _currentSupplierDateRange = "all";
let _selectedSupplierId = null;
const _supplierListNeverAutoOpens = false;
let _supplierDetailInflight = "";   // the profile request in flight: the same one is not sent twice (re-test 2 SN3)
let _supplierDetailMergedKey = "";  // which records the open profile combines, so a list that arrives merged reloads it (SN2)
let _currentLoadedSuppliers = [];
let _supplierIntelIsExpanded = false;
window._supplierIntelIsExpanded = _supplierIntelIsExpanded;

// Pagination state
let _supplierPage = 1;
let _supplierPerPage = 25;
let _supplierTotalResults = 0;
let _supplierTotalPages = 0;

// Distance filters show miles in the UI, but every geo query param/column on the backend
// (radius_km, distance_km, geo_radius_clause, etc.) stays in km — converting only at the
// display/input edges avoids touching any server-side geo logic.
const KM_PER_MILE = 1.609344;
function milesToKm(mi) { return Math.round(mi * KM_PER_MILE * 10) / 10; }
function kmToMiles(km) { return Math.round(km / KM_PER_MILE); }
window.milesToKm = milesToKm;
window.kmToMiles = kmToMiles;

// The status line under the Buyer, Supplier and Planning distance filters: { text, strong, after, tone } (or plain text).
// `strong` is the place name in bold, `after` what follows it; tone "warn" (amber) and "busy" (blue) colour the whole line.
// Drawn by frontend/src/screens/LocationNote.tsx with React, by locationNoteHtml() otherwise.
function locationNoteHtml(m) {
  const tone = { warn: "#d97706", busy: "var(--primary,#2563eb)" }[m.tone];
  const body = escapeHtml(m.text || "") + (m.strong ? `<strong>${escapeHtml(m.strong)}</strong>${escapeHtml(m.after || "")}` : "");
  return tone ? `<span style="color:${tone};">${body}</span>` : body;
}
function tfLocationNote(el, m) {
  if (!el) return;
  const model = typeof m === "string" ? { text: m } : m;
  if (!window.TFDraw || !window.TFDraw("locationNote", el, model)) el.innerHTML = locationNoteHtml(model);
}
window.tfLocationNote = tfLocationNote;

// Shared "use my location" handler for the Buyer/Supplier/Planning distance filters
// (planning.js calls this too — it loads after app.js, so this top-level function is
// already on window by the time it runs).
//
// Once a site's geolocation permission is set to "denied" in the browser, calling
// getCurrentPosition() again never re-shows the native prompt — it just fails immediately
// with code 1, which reads to users as "it never even asked me". We check
// navigator.permissions first so we can say plainly that the browser has this site blocked
// and how to unblock it, instead of implying the prompt just appeared and got declined.
// The button stays enabled either way, so clicking it again after fixing the browser
// setting re-checks permission state fresh and retries.
function tfRequestGpsLocation(btn, statusEl, onSuccess) {
  if (!navigator.geolocation) {
    window.showToast?.("Geolocation is not supported by your browser", "warning");
    return;
  }

  // code 1 (PERMISSION_DENIED) means two different things and needs two different messages:
  // the SITE's own permission is blocked in the browser (permissions.query says "denied" —
  // fixed via the browser's site settings), or the site permission is fine but the OS itself
  // is blocking location for the browser (Windows: Settings > Privacy & security > Location) —
  // telling someone to check browser site settings that are already "Allowed" (as Chrome's own
  // panel can show) just sends them looking in the wrong place.
  const siteBlockedMsg = "Location is blocked for this site in your browser. Click the location or lock icon in the address bar, allow access, then click this button again — or pick a preset below.";
  const osBlockedMsg = "This site is allowed to use your location, but the request still failed — that usually means location is off at the operating system level. On Windows: Settings → Privacy & security → Location, turn it on, and make sure your browser is allowed there. Then click this button again — or pick a preset below.";
  const originalHtml = btn.innerHTML;
  const restore = () => { btn.disabled = false; btn.innerHTML = originalHtml; };
  const showMessage = (msg) => {
    tfLocationNote(statusEl, { text: `⚠️ ${msg}`, tone: "warn" });
    window.showToast?.(msg, "warning");
  };

  const runRequest = (siteLevelDenied) => {
    btn.disabled = true;
    // This button is a fixed 32x32 icon button (.btn--icon) with no room for a text label —
    // "Locating..." text here doesn't make it grow, it just overflows past the button's own
    // edge and gets clipped at the popover boundary. The status line below already says
    // "Requesting GPS permission..." in words, so the button only needs the spinner itself.
    btn.innerHTML = `<span style="display:inline-block; animation:spin 1s linear infinite;">⏳</span>`;
    tfLocationNote(statusEl, { text: "📡 Requesting GPS permission...", tone: "busy" });

    // On some Windows/Chrome setups, enableHighAccuracy's GPS-chip code path never calls back
    // at all — not even after the given timeout — leaving the button stuck on "Locating..."
    // indefinitely. Wi-Fi/IP positioning (enableHighAccuracy: false) doesn't hit that path and
    // is the right choice for a desktop distance filter anyway (city-level accuracy is plenty).
    // The watchdog below is a second layer of protection in case the browser ignores its own
    // timeout option too.
    let settled = false;
    const watchdog = setTimeout(() => {
      if (settled) return;
      settled = true;
      restore();
      showMessage("GPS request timed out. Please select a city preset.");
    }, 12000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        restore();
        onSuccess(pos);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        restore();
        console.warn("Geolocation error:", err);
        if (err.code === 1) { showMessage(siteLevelDenied ? siteBlockedMsg : osBlockedMsg); return; }
        let msg = "Could not get GPS location.";
        if (err.code === 2) msg = "Position unavailable. Please select a city preset.";
        else if (err.code === 3) msg = "GPS request timed out. Using selected city preset.";
        showMessage(msg);
      },
      { timeout: 10000, enableHighAccuracy: false, maximumAge: 60000 }
    );
  };

  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: "geolocation" }).then((status) => {
      if (status.state === "denied") { showMessage(siteBlockedMsg); return; }
      runRequest(false);
    }).catch(() => runRequest(false));
  } else {
    runRequest(false);
  }
}

// Map / proximity state (mirrors the buyer equivalents at _buyerFilterState etc.)
let _activeSupplierTab = "list"; // "list" | "map"
let _supplierFilterState = { radius: 0, userLat: 51.5074, userLon: -0.1278, locationLabel: "London" };
window._supplierFilterState = _supplierFilterState; // seedOriginFromProfile() sits outside this closure
let _supplierLeafletMap = null;
let _supplierMapMarkersLayer = null;
let _supplierMapRadiusCircle = null;
let _lastSupplierListCards = [];

let _lastToggleTime = 0;
function toggleSupplierIntelExpand(forceState) {
  const now = Date.now();
  if (typeof forceState !== "boolean" && now - _lastToggleTime < 250) {
    return;
  }
  _lastToggleTime = now;

  const card = document.getElementById("supplierIntelModalCard");
  const icon = document.getElementById("supplierIntelExpandIcon");
  const btn = document.getElementById("btnSupplierIntelExpand");
  const sidebar = document.getElementById("supplierSidebar");
  if (!card) return;

  if (typeof forceState === "boolean") {
    _supplierIntelIsExpanded = forceState;
  } else {
    _supplierIntelIsExpanded = !_supplierIntelIsExpanded;
  }
  window._supplierIntelIsExpanded = _supplierIntelIsExpanded;

  card.classList.toggle("supplier-intel-expanded", _supplierIntelIsExpanded);

  if (_supplierIntelIsExpanded) {
    card.style.setProperty("max-width", "98vw", "important");
    card.style.setProperty("width", "98vw", "important");
    card.style.setProperty("height", "96vh", "important");
    card.style.setProperty("max-height", "96vh", "important");
    card.style.setProperty("border-radius", "14px", "important");
    if (sidebar) sidebar.style.setProperty("width", "420px", "important");

    if (btn) {
      btn.setAttribute("title", "Collapse view (restore normal size)");
      btn.style.background = "var(--primary-bg, #eff6ff)";
      btn.style.borderColor = "var(--primary, #2563eb)";
      btn.style.color = "var(--primary, #2563eb)";
    }
    if (icon) {
      icon.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 14h6v6"></path>
          <path d="M20 10h-6V4"></path>
          <path d="M14 10l7-7"></path>
          <path d="M10 14l-7 7"></path>
        </svg>
      `;
    }
    try { localStorage.setItem("supplierIntelExpanded", "1"); } catch (_) {}
  } else {
    card.style.removeProperty("max-width");
    card.style.removeProperty("width");
    card.style.removeProperty("height");
    card.style.removeProperty("max-height");
    card.style.removeProperty("border-radius");
    card.style.maxWidth = "1040px";
    card.style.width = "95vw";
    card.style.height = "90vh";
    card.style.borderRadius = "14px";
    if (sidebar) {
      sidebar.style.removeProperty("width");
      sidebar.style.width = "350px";
    }

    if (btn) {
      btn.setAttribute("title", "Expand to fullscreen for better view");
      btn.style.background = "var(--surface, #ffffff)";
      btn.style.borderColor = "var(--border, #cbd5e1)";
      btn.style.color = "var(--text, #334155)";
    }
    if (icon) {
      icon.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M15 3h6v6"></path>
          <path d="M9 21H3v-6"></path>
          <path d="M21 3l-7 7"></path>
          <path d="M3 21l7-7"></path>
        </svg>
      `;
    }
    try { localStorage.setItem("supplierIntelExpanded", "0"); } catch (_) {}
  }
}

async function openNoticeUrl(e, noticeUrl, tenderTitle) {
  if (e && e.preventDefault) e.preventDefault();
  if (!noticeUrl && !tenderTitle) return;

  const isLegacyFtOcdsId = /find-tender\.service\.gov\.uk\/Notice\/(ocds-[a-z0-9]+-[a-f0-9]+)/i.exec(noticeUrl || '');
  if (isLegacyFtOcdsId && isLegacyFtOcdsId[1]) {
    const ocid = isLegacyFtOcdsId[1];
    const win = window.open('about:blank', '_blank');
    try {
      const resp = await fetch(`https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/${ocid}`);
      if (resp.ok) {
        const data = await resp.json();
        const releases = data.releases || [];
        if (releases.length > 0 && releases[0].id) {
          win.location.href = `https://www.find-tender.service.gov.uk/Notice/${releases[0].id}`;
          return;
        }
      }
    } catch (err) {
      console.warn('OCDS resolution error:', err);
    }
    const cleanTitle = (tenderTitle || '').replace(/[_\/\\-]/g, ' ').replace(/\s+/g, ' ').trim();
    win.location.href = `https://www.find-tender.service.gov.uk/Search/Results?keywords="${encodeURIComponent(cleanTitle)}"`;
    return;
  }

  window.open(noticeUrl, '_blank');
}
window.openNoticeUrl = openNoticeUrl;

function openSupplierIntelligenceModal(initialQuery = "", options = {}) {
  // Both are page-level sections sharing the same z-index (theme.css's shell layout rule),
  // stacked by DOM order -- so if this is reached from a supplier link inside the buyer
  // profile drawer (z-index 10000, floating above that layer entirely), leaving either open
  // behind us would either bury this page under the drawer or under Buyer Intelligence itself,
  // making the click look like it did nothing.
  // If we came from a buyer profile drawer, leave a history entry so the browser Back button
  // returns to Buyer Intelligence with that drawer reopened.
  try {
    const drawerOpen = !$("buyerProfileDrawerModal")?.classList.contains("hidden");
    const buyerName = drawerOpen ? ($("drawerBuyerName")?.textContent || "").trim() : "";
    _returnToBuyerAuthority = buyerName; // also covers the sidebar-nav return path; see openBuyerIntelligenceModal
    if (buyerName) {
      history.replaceState({ ...(history.state || {}), returnToBuyer: buyerName }, "");
      history.pushState({ supplierFromBuyer: true }, "");
    }
  } catch (_) {}
  closeBuyerProfileDrawer();
  closeBuyerIntelligenceModal();
  $("supplierIntelligenceModal")?.classList.remove("hidden");
  try {
    const saved = localStorage.getItem("supplierIntelExpanded");
    if (saved === "1" && !_supplierIntelIsExpanded) {
      toggleSupplierIntelExpand(true);
    }
  } catch (_) {}
  const txtSearch = $("txtSupplierSearch");
  const queryStr = (typeof initialQuery === "string") ? initialQuery.trim() : "";
  // Coming back to the page without a new search keeps the text that was typed, as it keeps the filters.
  if (txtSearch && (queryStr || options.reset)) {
    txtSearch.value = queryStr;
  }
  updateSupplierScraperStatus();
  fetchAndRenderSuppliersList(queryStr || (txtSearch ? txtSearch.value.trim() : ""), options);
}

function openSupplierIntelligenceForTender(supplierOrAuthName, tenderTitle, isAuthoritySearch = false) {
  const query = (supplierOrAuthName || tenderTitle || "").trim();
  if (isAuthoritySearch && query) {
    // Search by the buyer's name matched suppliers whose NAME contains it (0-2 hits for "Government Commercial Agency"); the
    // "Won from (buyer)" filter finds everyone awarded by it (Re-test 8 T3).
    try {
      if ($("txtSupplierSearch")) $("txtSupplierSearch").value = "";
      if ($("txtSupplierBuyer")) $("txtSupplierBuyer").value = query;
      _supplierRefine.buyer = query;
    } catch (_) { /* fall through to a name search */ }
    if (_supplierRefine.buyer === query) { openSupplierIntelligenceModal("", { skipFastPreview: true }); return; }
  }
  // "Find suppliers who win with X" passes the awarding authority's name, not a supplier's --
  // the backend deliberately widens an authority-name search to every supplier it has ever
  // awarded to (a real, separate feature from plain supplier-name search), which can go from a
  // couple of coincidental name matches to hundreds of real results. Skipping the fast/
  // approximate preview for this entry point avoids flashing that misleading couple of results
  // first, which otherwise looks exactly like the search reverting to something else.
  openSupplierIntelligenceModal(query, { skipFastPreview: isAuthoritySearch });
}
window.openSupplierIntelligenceForTender = openSupplierIntelligenceForTender;
window.openSupplierIntelligenceModal = openSupplierIntelligenceModal;

window.addEventListener("popstate", (e) => {
  const buyerName = e.state && e.state.returnToBuyer;
  if (!buyerName) return;
  _returnToBuyerAuthority = ""; // already handling the restore explicitly below; don't double it
  closeSupplierIntelligenceModal();
  openBuyerIntelligenceModal();
  openBuyerProfileDrawer(buyerName);
});

function closeSupplierIntelligenceModal() {
  const modal = $("supplierIntelligenceModal");
  const wasOpen = modal && !modal.classList.contains("hidden");
  modal?.classList.add("hidden");
  modal?.classList.remove("sd-open");
  if (wasOpen) setSupplierAddress(null);
}

// The page's state lives in the address (/suppliers?q=serco, /suppliers/<id>) so a reload, a bookmark or a shared link returns to it.
const SUPPLIERS_TITLE_EN = "Suppliers · TenderFlow";
let _supplierPrevTitle = "";
let _supplierAddressQuery = null;
function setSupplierAddress(query, supplierId) {
  try {
    if (query === null) {  // leaving the page: back to the address and title it was opened from
      if (/^\/suppliers(\/|$)/.test(location.pathname)) history.replaceState(null, "", "/");
      if (document.title === localTitle(SUPPLIERS_TITLE_EN, "nav_supplier_intelligence")) document.title = _supplierPrevTitle || searchPageTitle();
      return;
    }
    if (document.title !== localTitle(SUPPLIERS_TITLE_EN, "nav_supplier_intelligence")) _supplierPrevTitle = document.title;
    document.title = localTitle(SUPPLIERS_TITLE_EN, "nav_supplier_intelligence");
    _supplierAddressQuery = query;
    // the selected supplier is in the address too (?id=), so one profile can be bookmarked or shared (Re-test 3 SN8)
    const parts = [];
    if (query) parts.push("q=" + encodeURIComponent(query));
    if (supplierId) parts.push("id=" + encodeURIComponent(supplierId));
    history.replaceState(null, "", "/suppliers" + (parts.length ? "?" + parts.join("&") : ""));
  } catch (_) { /* no history */ }
}

// A link such as /suppliers?q=serco or /suppliers/123 opens the page where it was left.
// app.js loads after sign-in, so the page's load events may already have fired: check readyState instead.
(function restoreSupplierPageFromAddress() {
  const m = /^\/suppliers(?:\/(\d+))?\/?$/.exec(location.pathname || "");
  if (!m) return;
  const params = new URLSearchParams(location.search || "");
  const q = params.get("q") || "";
  if (!m[1] && /^\d+$/.test(params.get("id") || "")) m[1] = params.get("id");
  const open = () => setTimeout(() => {
    openSupplierIntelligenceModal(q, { reset: true });
    if (m[1]) setTimeout(() => { try { loadSupplierDetail(Number(m[1])); } catch (_) {} }, 600);
  }, 400);
  if (document.readyState === "complete") open(); else window.addEventListener("load", open);
})();

// Growth Studio, Answer Bank, Documents, History and Pipeline have their own address and title too (Re-test 3 G0). Each is a
// panel over the page: while it is open the address is /growth, /answers, /documents, /history or /pipeline, and a link to
// that address opens it. An address the app does not know says so inside the app instead of showing a bare server page.
const SECTION_ROUTES = [
  { path: "/growth", title: "Growth Studio · TenderFlow", modal: "growthStudioModal", button: "btnGrowthStudio" },
  { path: "/answers", title: "Answer Bank · TenderFlow", modal: "abModal", button: "btnAnswerBank" },
  { path: "/documents", title: "Documents · TenderFlow", modal: "userDocumentsModal", button: "btnUserDocuments" },
  { path: "/history", title: "History · TenderFlow", modal: "historyModal", button: "btnHistory" },
  { path: "/pipeline", title: "Pipeline · TenderFlow", modal: "dashboardModal", button: "btnDashboard" },
  // Company profiles, My Profile, Billing, Connected apps and the AIV dashboard kept the previous page's address and title (Re-test 8 G2)
  { path: "/profiles", title: "Company profiles · TenderFlow", modal: "cpModal", button: "btnDropdownCompanyProfiles" },
  { path: "/account", title: "My Profile · TenderFlow", modal: "profileModal", button: "btnProfile" },
  { path: "/billing", title: "Billing & credits · TenderFlow", modal: "pricingModal", button: "navBilling" },
  { path: "/connections", title: "Connected apps · TenderFlow", modal: "connectionsModal", button: "btnConnectionsNav" },
  { path: "/aiv", title: "AIV Dashboard · TenderFlow", modal: "aivDashboardModal", button: "btnAivDashboard" },
  { path: "/saved-searches", title: "Saved searches · TenderFlow", modal: "savedSearchesModal", button: "btnManageSavedSearches" },
  // Live test 14 Dec: Team had no address, so a reload reopened the page behind it (Pipeline). team.js builds these on first open.
  { path: "/team", title: "Team · TenderFlow", modal: "teamModal", button: "btnTeam" },
  { path: "/integrations", title: "Integrations · TenderFlow", modal: "integrationsModal", button: "btnIntegrations" },
];
// Section tab titles in the page's language (re-test 9 Dec: "Pipeline · TenderFlow", "History · TenderFlow" stayed English
// on the French page). English keeps the titles exactly as they were.
const SECTION_TITLE_KEYS = {
  "/growth": "nav_growth_studio", "/answers": "nav_answer_bank", "/documents": "nav_documents", "/history": "menu_history",
  "/pipeline": "nav_pipeline", "/profiles": "nav_company_profiles", "/account": "menu_profile", "/billing": "nav_billing",
  "/connections": "nav_connected_apps", "/aiv": "nav_aiv_dashboard", "/saved-searches": "saved_searches",
  "/team": "nav_team", "/integrations": "nav_integrations",
};
function localTitle(enTitle, key) {
  if (!key || !state || !state.lang || state.lang === "en" || typeof t !== "function") return enTitle;
  const v = t(key);
  return v && v !== key ? v + " · TenderFlow" : enTitle;
}
window.localTitle = localTitle; // team.js titles its panels the same way
SECTION_ROUTES.forEach((r) => {
  const en = r.title;
  Object.defineProperty(r, "title", { get: () => localTitle(en, SECTION_TITLE_KEYS[r.path]), enumerable: true });
});
const KNOWN_APP_PATHS = /^\/(funding|planning|buyers|suppliers|growth|answers|documents|history|pipeline|profiles|account|billing|connections|aiv|saved-searches|buyer-workspace|team|integrations)(\/|$)/;
(function wireSectionRoutes() {
  let prevTitle = "";
  // Live test 14 Dec: closing Saved searches set the address to a bare "/", so a reload lost the search on screen. The
  // search's address ("/?q=…&country=…") is kept when a section opens over it and put back when nothing is open any more.
  let searchAddress = "";
  const keepSearchAddress = () => {
    if (location.pathname === "/") searchAddress = location.search || location.hash ? location.pathname + location.search + location.hash : "";
  };
  const homeAddress = () => searchAddress || "/";
  const start = () => {
    // A panel built on first open (Connected apps) is not in the page yet: it is wired when it appears (UI test 9 Dec:
    // Connected apps kept the "Tender search" title).
    const late = SECTION_ROUTES.filter((r) => !document.getElementById(r.modal));
    if (late.length) {
      const watch = new MutationObserver(() => {
        for (let i = late.length - 1; i >= 0; i--) {
          const modal = document.getElementById(late[i].modal);
          if (!modal) continue;
          wire(late.splice(i, 1)[0], modal);
          new MutationObserver(() => setTimeout(settle, 120)).observe(modal, { attributes: true, attributeFilter: ["class"] });
        }
        if (!late.length) watch.disconnect();
      });
      watch.observe(document.body, { childList: true });
    }
    for (const r of SECTION_ROUTES) {
      const modal = document.getElementById(r.modal);
      if (modal) wire(r, modal);
    }
    function wire(r, modal) {
      const sync = () => {
        const open = !modal.classList.contains("hidden");
        try {
          if (open) {
            if (document.title !== r.title) prevTitle = document.title;
            document.title = r.title;
            if (location.pathname !== r.path) { keepSearchAddress(); history.replaceState(null, "", r.path); }
          } else if (location.pathname === r.path) {
            // "View" on a saved item closes this panel and opens the result on top: stay on /history until nothing is open
            // (Re-test 4). The address is released by the settle() check below.
            setTimeout(settle, 120);
          }
        } catch (_) { /* no history */ }
      };
      new MutationObserver(sync).observe(modal, { attributes: true, attributeFilter: ["class"] });
      sync();
    }
    // Connected apps is a "cx-overlay", not a "modal-overlay": it counts as open too
    function anyOpen() {
      // Team and Integrations (team.js) are ".tm-ov" overlays with their own title (re-test 9 Dec: closing the page
      // left behind reset their title to "Tender search")
      return Boolean(document.querySelector(".modal-overlay:not(.hidden), .tm-ov:not(.hidden)"))
        || SECTION_ROUTES.some((x) => { const m = document.getElementById(x.modal); return m && !m.classList.contains("hidden"); });
    }
    function settle() {
      // Nothing open any more: whichever section title is still on the tab (switching fast between sections can leave an old
      // one) goes back to the search page's, and a section address is released.
      if (!anyOpen()) {
        try {
          if (/ · TenderFlow$/.test(document.title) && document.title !== searchPageTitle()) document.title = searchPageTitle();
          if (SECTION_ROUTES.some((x) => x.path === location.pathname)) history.replaceState(null, "", homeAddress());
        } catch (_) { /* no history */ }
      }
      const r = SECTION_ROUTES.find((x) => location.pathname === x.path);
      if (!r) return;
      const modal = document.getElementById(r.modal);
      if (modal && !modal.classList.contains("hidden")) return;
      if (anyOpen()) return;
      try {
        history.replaceState(null, "", homeAddress());
        if (document.title === r.title) document.title = prevTitle || searchPageTitle();
      } catch (_) { /* no history */ }
    }
    document.querySelectorAll(".modal-overlay").forEach((el) => {
      new MutationObserver(() => setTimeout(settle, 120)).observe(el, { attributes: true, attributeFilter: ["class"] });
    });
    const here = SECTION_ROUTES.find((r) => location.pathname === r.path || location.pathname === r.path + "/");
    if (here) {
      setTimeout(() => {
        const btn = document.getElementById(here.button);
        if (btn && !btn.classList.contains("hidden")) btn.click();
        else if (typeof window.showToast === "function") window.showToast("That section is not available for your account.");
      }, 700);
    } else if (location.pathname !== "/" && !KNOWN_APP_PATHS.test(location.pathname)) {
      setTimeout(() => {
        if (typeof window.showToast === "function") window.showToast("Page not found: " + location.pathname + ". Showing Tender search.");
        try { history.replaceState(null, "", "/"); } catch (_) { /* no history */ }
      }, 700);
    }
  };
  if (document.readyState === "complete") start(); else window.addEventListener("load", start);
})();

async function updateSupplierScraperStatus() {
  try {
    const res = await fetch('/api/suppliers/status');
    if (!res.ok) return;
    const data = await res.json();

    // Update supplier count. Formatted with separators like the list's "1-25 of N" line below it,
    // and no longer falls back to a hardcoded 274 when the stat is missing or 0.
    const countEl = $("lblSupplierCount");
    if (countEl) {
      // Nothing is shown until the number arrives: "histories for — suppliers" flashed on first load (re-test 3 SN5).
      const totalSuppliers = Number(data.total_suppliers);
      const known = data.total_suppliers != null && Number.isFinite(totalSuppliers);
      countEl.textContent = known ? totalSuppliers.toLocaleString() : "";
      if ($("lblSupplierCountWrap")) $("lblSupplierCountWrap").hidden = !known;
    }

    // Coverage, from what is stored: Scotland, Wales and Ireland hold far fewer awards than England, and the page says so.
    const covEl = $("lblSupplierCoverage");
    const by = data.awards_by_portal || {};
    if (covEl && Object.keys(by).length) {
      const order = ["Contracts Finder", "Find a Tender", "Public Contracts Scotland", "Sell2Wales", "eTenders NI", "eTenders Ireland"];
      const shown = order.filter((p) => by[p] != null).map((p) => `${p} ${Number(by[p]).toLocaleString()}`);
      const thin = order.slice(2).filter((p) => by[p] != null && by[p] < 1000);
      const names = thin.length > 1 ? `${thin.slice(0, -1).join(", ")} and ${thin[thin.length - 1]}` : thin[0];
      covEl.textContent = `Awards held: ${shown.join(" · ")}.` + (thin.length ? ` ${names} ${thin.length > 1 ? "are" : "is"} only partly covered.` : "");
    }

    // Update last sync timestamp
    const syncEl = $("lblSupplierLastSync");
    if (syncEl) {
      const sched = data.scheduler || {};
      const lastRun = sched.last_run_at;
      if (lastRun) {
        const syncDate = new Date(lastRun);
        const now = new Date();
        const diffMs = now - syncDate;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);
        
        let timeAgo;
        if (diffMins < 2) {
          timeAgo = "just now";
        } else if (diffMins < 60) {
          timeAgo = `${diffMins}m ago`;
        } else if (diffHours < 24) {
          timeAgo = `${diffHours}h ago`;
        } else if (diffDays === 1) {
          timeAgo = "yesterday";
        } else if (diffDays < 7) {
          timeAgo = `${diffDays}d ago`;
        } else {
          timeAgo = syncDate.toLocaleDateString();
        }
        
        syncEl.textContent = `(last sync: ${timeAgo})`;
      } else {
        syncEl.textContent = "";
      }
    }
  } catch (err) {
    console.warn("Could not update supplier status:", err);
  }
}

async function syncContractsFinderAwards() {
  const btn = $("btnSyncContractsFinder");
  const icon = $("syncContractsFinderIcon");
  if (btn) {
    btn.disabled = true;
    btn.style.opacity = "0.7";
  }
  if (icon) icon.innerHTML = `<span style="display:inline-block; animation:spin 1s linear infinite;">⏳</span>`;

  try {
    const res = await fetch("/api/suppliers/sync-contracts-finder?limit=50", { method: "POST" });
    const data = await res.json();
    if (data.status === "ok") {
      updateSupplierScraperStatus();
      fetchAndRenderSuppliersList();
      window.showAlert(`✅ Successfully synced ${data.new_awards_count || 0} award notices from ${data.source || 'Contracts Finder & Find a Tender'}! Database now tracks ${data.total_suppliers} suppliers across ${data.total_awards} contract awards.`);
    } else {
      window.showAlert("Award sync notice: " + (data.error || "Completed with no new notices"));
    }
  } catch (err) {
    console.error("Award sync error:", err);
    window.showAlert("Could not sync awards: " + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.style.opacity = "1";
    }
    if (icon) icon.textContent = "↻";
  }
}
window.syncContractsFinderAwards = syncContractsFinderAwards;

function formatCurrencyVal(amount, currency = "GBP") {
  const symbol = currency === "EUR" ? "€" : "£";
  const num = parseFloat(amount) || 0;
  if (!num || num === 0) {
    return `${symbol}0 (Unstated)`;
  }
  if (num >= 1000000000) {
    return `${symbol}${(num / 1000000000).toFixed(2)}B`;
  }
  if (num >= 1000000) {
    return `${symbol}${(num / 1000000).toFixed(2)}M`;
  }
  if (num >= 1000) {
    return `${symbol}${(num / 1000).toFixed(0)}k`;
  }
  return `${symbol}${num.toLocaleString()}`;
}

// Shared by loadSupplierDetail's awards table and showSupplierSummaryModal's AI summary —
// must stay at module scope so both can call it (previously nested inside one map() callback,
// which left it undefined and crashed the other caller with a ReferenceError).

// Newest request wins: a slow response to an earlier query must never overwrite a later one.
let _supplierListToken = 0;
// ...and it is also cancelled: a superseded search used to keep running on the server (the slow pass takes seconds), so a
// few quick filter changes stacked up several heavy requests.
let _supplierListAbort = null;

// Sort and the extra filters (region, value won, buyer, CPV code): sent with every search and kept in the controls.
const _supplierRefine = { sort: "value", region: "", band: "", buyer: "", cpv: "" };
function supplierRefineParams() {
  let q = "";
  if (_supplierRefine.sort && _supplierRefine.sort !== "value") q += `&sort=${encodeURIComponent(_supplierRefine.sort)}`;
  if (_supplierRefine.region) q += `&region=${encodeURIComponent(_supplierRefine.region)}`;
  if (_supplierRefine.band) {
    const [lo, hi] = _supplierRefine.band.split("-");
    if (lo) q += `&min_value=${lo}`;
    if (hi) q += `&max_value=${hi}`;
  }
  if (_supplierRefine.buyer) q += `&buyer=${encodeURIComponent(_supplierRefine.buyer)}`;
  if (_supplierRefine.cpv) q += `&cpv=${encodeURIComponent(_supplierRefine.cpv)}`;
  return q;
}

// Under the list: "Did you mean ...?" when nothing matched, and buyers that match the text (a buyer is not a supplier).
// A plain model, drawn by supplierHintsHtml() or by React (frontend/src/screens/IntelStates.tsx, SupplierHints).
function supplierHintsModel(data, query) {
  return {
    query: String(query == null ? "" : query),
    suggest: data && data.did_you_mean && data.did_you_mean.name ? String(data.did_you_mean.name) : "",
    buyers: ((data && data.buyers) || []).map((b) => ({ name: String(b.name == null ? "" : b.name), contracts: Number(b.contracts || 0).toLocaleString() })),
  };
}

function supplierHintsHtml(m) {
  const parts = [];
  if (m.suggest) {
    parts.push(`<div class="supplier-hint">No supplier is called "${esc(m.query)}". Did you mean <button type="button" class="fai-link" data-supplier-suggest="${esc(m.suggest)}">${esc(m.suggest)}</button>?</div>`);
  }
  if (m.buyers.length) {
    parts.push(`<div class="supplier-hint">Also a buyer: ${m.buyers.map((b) => `<button type="button" class="fai-link" data-supplier-buyer="${esc(b.name)}">${esc(b.name)}</button> <span class="supplier-hint__n">${esc(b.contracts)} contracts</span> <button type="button" class="fai-link" data-supplier-wonfrom="${esc(b.name)}">suppliers that won from it</button>`).join(" · ")}. Open it in Buyer intelligence to see what it buys.</div>`);
  }
  return parts.join("");
}

function renderSupplierSearchHints(data, query) {
  const box = $("supplierSearchHints");
  if (!box) return;
  const m = supplierHintsModel(data, query);
  if (!window.TFDraw || !window.TFDraw("supplierHints", box, m)) box.innerHTML = supplierHintsHtml(m);
  box.classList.toggle("hidden", !m.suggest && !m.buyers.length);
}

// The supplier list and the profile panel while they load or after an error: { kind, text }, drawn by supplierStateHtml()
// or by React (IntelStates.tsx, SupplierState). kind: listLoading, listError, detailLoading, detailError, noMatch (text = the query).
function supplierStateHtml(m) {
  const spin = (size) => `<svg class="spin-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2 a10 10 0 0 1 10 10"></path></svg>`;
  if (m.kind === "listLoading") return `<div style="padding: 24px; text-align: center; color: var(--muted, #64748b);">${spin(20)}<div style="font-size: 12px; margin-top: 8px;">Loading suppliers...</div></div>`;
  if (m.kind === "detailLoading") return `<div style="padding: 40px; text-align: center; color: var(--muted, #64748b);">${spin(24)}<div style="font-size: 13px; margin-top: 10px;">Retrieving competitive intelligence profile...</div></div>`;
  if (m.kind === "listError") return `<div style="padding:16px; color:var(--critical-text, #ef4444); font-size:12px;">Error: ${esc(m.text)}</div>`;
  if (m.kind === "detailError") return `<div style="padding:20px; color:var(--critical-text, #ef4444);">Error loading supplier profile: ${esc(m.text)}</div>`;
  if (m.kind !== "noMatch") return "";
  return `<div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--muted, #64748b); text-align: center; padding: 24px;">` +
    `<div style="font-size: 44px; opacity: 0.6; margin-bottom: 12px;">🔍</div>` +
    `<h3 style="margin: 0 0 8px; font-size: 17px; color: var(--text, #0f172a); font-weight: 700;">No Matching Supplier Found</h3>` +
    `<p style="font-size: 13px; max-width: 420px; line-height: 1.6; margin: 0;">${m.text ? `"<strong>${esc(m.text)}</strong>" does not match any supplier in our tracked database.` : "Your current filters have no matching results."}</p>` +
    `<div style="font-size: 12px; margin-top: 16px; color: var(--muted, #64748b); background: var(--surface-2, #f1f5f9); padding: 14px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); text-align: left; max-width: 460px;">` +
    `<div style="font-weight: 700; margin-bottom: 6px;">💡 Growing Tracked Database</div>` +
    `<div style="line-height: 1.5;">This is a <strong>curated database</strong> of suppliers with verified public sector awards sourced from <strong>Contracts Finder &amp; Find a Tender</strong>. Our pipeline continuously ingests awarded notices directly from official UK OCDS public feeds.</div>` +
    `<div style="margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border, #e2e8f0);"><strong>Not finding who you're looking for?</strong><br>• Try a shorter or alternate company name<br>• Use the <strong>Sync More Awards</strong> button to expand coverage<br>• The supplier may not have won UK public sector awarded contracts yet</div>` +
    `</div></div>`;
}

function drawSupplierState(el, m) {
  if (el && (!window.TFDraw || !window.TFDraw("supplierState", el, m))) el.innerHTML = supplierStateHtml(m);
}

async function fetchAndRenderSuppliersList(query = "", options = {}) {
  const container = $("supplierListContainer");
  if (!container) return;
  const token = ++_supplierListToken;
  // a selection belongs to the search it was made in: a new search starts with none
  setSupplierAddress(query || "", (query || "") === _supplierAddressQuery ? (_selectedSupplierId || 0) : 0);
  if (_supplierListAbort) _supplierListAbort.abort();
  _supplierListAbort = new AbortController();
  const signal = _supplierListAbort.signal;

  let url = `/api/suppliers/search?q=${encodeURIComponent(query)}&page=${_supplierPage}&per_page=${_supplierPerPage}`;
  // Only the "Find suppliers who win with X" authority-driven entry points ask to widen the
  // match beyond supplier identity (see widen_match in suppliers_bp.py's _supplier_page_exact) --
  // a plain typed search never sends this, so it can never unexpectedly balloon in size.
  if (options.skipFastPreview) url += "&widen=1";
  if (_currentSupplierFilterSme) url += "&sme=1";
  if (_currentSupplierFilterVcse) url += "&vcse=1";
  if (_currentSupplierDateRange && _currentSupplierDateRange !== "all") {
    url += `&date_range=${encodeURIComponent(_currentSupplierDateRange)}`;
  }
  if (_supplierFilterState.radius > 0) {
    url += `&lat=${_supplierFilterState.userLat}&lng=${_supplierFilterState.userLon}&radius_km=${_supplierFilterState.radius}`;
  }
  url += supplierRefineParams();

  // 1. Something on screen straight away: the last result for this exact query, else a spinner.
  const cached = swrRead(`suppliers:${url}`);
  if (cached) {
    renderSupplierListData(cached, query);
  } else {
    drawSupplierState(container, { kind: "listLoading" });
  }
  setRefreshing(container, true);

  const getJson = async (u) => {
    const res = await fetch(u, { signal });
    if (!res.ok) throw new Error("Failed to fetch suppliers");
    return res.json();
  };

  try {
    // 2. Fast answer from precomputed stats (tens of milliseconds) -- skipped when the caller
    // already knows this query is an authority name (see openSupplierIntelligenceForTender):
    // the fast pass only matches supplier names, so for an authority-driven search it can show
    // a couple of coincidental name matches that then get replaced by the real, much larger
    // "suppliers who've won from this authority" result -- looking exactly like a revert to a
    // different search. Going straight to the exact pass avoids that misleading flash.
    const dated = !!(_currentSupplierDateRange && _currentSupplierDateRange !== "all");
    if (!options.skipFastPreview && !dated) {
      const fast = await getJson(`${url}&fast=1`);
      if (token !== _supplierListToken) return;
      renderSupplierListData(fast, query);
      if (!fast.approximate) {  // exact already: nothing more to wait for
        swrWrite(`suppliers:${url}`, fast);
        return;
      }
    }
    // 3. The fast answer only searched supplier names / all-time totals. Refine in the background.
    const exact = await getJson(url);
    if (token !== _supplierListToken) return;
    renderSupplierListData(exact, query);
    swrWrite(`suppliers:${url}`, exact);
  } catch (err) {
    if (token !== _supplierListToken || (err && err.name === "AbortError")) return;
    if (!cached) {  // with something already showing, keep it rather than replacing it with an error
      drawSupplierState(container, { kind: "listError", text: err.message });
      updateSupplierResultsCount(0, 0, 0);
    }
  } finally {
    if (token === _supplierListToken) {
      setRefreshing(container, false);
      // Whatever happened above (exact result landed, or the follow-up fetch itself failed),
      // the refinement window for this call is over -- never leave rows permanently
      // unclickable because a network error skipped the exact render that would clear this.
      container.classList.remove("supplier-list--refining");
    }
  }
}

// A watchlist button as a plain model (null when watchlist.js is not on the page), and its HTML.
function watchModel(kind, key, name, from) { return window.TFWatch && window.TFWatch.buttonModel ? window.TFWatch.buttonModel(kind, key, name, from) : null; }
function watchBtnHtml(w) { return w ? window.TFWatch.modelHtml(w, { label: true }) : ""; }

// The supplier list as a plain model: one row per supplier (a table), or the empty state. React (src/screens/Intelligence.tsx)
// and supplierListHtml() draw it the same way.
function supplierListModel(suppliers, query, selectedId) {
  if (!suppliers.length) return { empty: true, q: String(query || "") };
  const wonOf = (s) => Number(s.direct_awards !== undefined ? s.direct_awards : s.total_awards) || 0;
  // The bar shows the supplier's contracts won against the busiest supplier on this page (Re-test 8 redesign).
  const maxWon = Math.max(1, ...suppliers.map(wonOf));
  return { rows: suppliers.map((s) => {
    const won = wonOf(s);
    const hasReg = s.company_number && s.company_number !== "Not available" && !String(s.company_number).startsWith("NO_REG_");
    return {
      id: String(s.id ?? ""), active: s.id === selectedId, name: String(s.name ?? ""), display: displayName(s.name),
      reg: hasReg ? "#" + s.company_number : "Reg: not available", region: String(s.region || "UK"),
      size: s.sme_status === "SME" ? "sme" : (s.sme_status === "Non-SME Enterprise" || s.sme_status === "Non-SME") ? "large" : "",
      vcse: s.vcse_status === "VCSE", won, pct: Math.max(3, Math.round(won / maxWon * 100)), value: formatCurrencyVal(s.total_value),
      fw: s.framework_appointments_count > 0 ? String(s.framework_appointments_count) : "–",
      watch: watchModel("supplier", s.id, s.name, "supplier_intelligence"),
    };
  }) };
}

function supplierListHtml(m) {
  if (m.empty) {
    const qEsc = esc(m.q);
    return `
      <div style="padding: 24px 16px; text-align: center; color: var(--muted, #64748b); font-size: 12px; line-height: 1.5;">
        <div style="font-size: 28px; margin-bottom: 8px;">🔍</div>
        <div style="font-weight: 700; font-size: 13px; color: var(--text, #0f172a); margin-bottom: 4px;">No matching suppliers found</div>
        <div>${qEsc ? `Nothing matches "${qEsc}"` : "No suppliers match the filters you set"} in the tracked database.</div>
        <div style="font-size: 11px; margin-top: 10px; color: var(--muted, #64748b); background: var(--surface-2, #f1f5f9); padding: 10px; border-radius: 6px; border: 1px solid var(--border, #cbd5e1); text-align: left;">
          💡 <strong>Growing Database:</strong> This is a <strong>tracked subset</strong> of suppliers with public awards. Try broader search terms or click <strong>Sync More Awards</strong> to expand coverage.
        </div>
      </div>`;
  }
  const head = `<div class="sp-head" role="row"><span>Supplier</span><span>Region</span><span>Size</span><span>Contracts won</span><span class="sp-val">Total value</span><span class="sp-fw">Frameworks</span><span class="sp-track">Watch</span></div>`;
  return head + m.rows.map((r) => {
    const sizeBadge = r.size === "sme" ? '<span class="sp-badge sp-badge--sme" title="Small or medium enterprise">SME</span>'
      : r.size === "large" ? '<span class="sp-badge" title="Large corporation">Large corp</span>' : '<span class="sp-faint">–</span>';
    const vcseBadge = r.vcse ? '<span class="sp-badge sp-badge--vcse" title="Voluntary, community or social enterprise">VCSE</span>' : "";
    return `
      <div class="supplier-item-card sp-row ${r.active ? "active" : ""}" role="row" data-supplier-id="${esc(r.id)}">
        <div class="sp-name"><b title="${esc(r.name)}">${esc(r.display)}</b><small>${esc(r.reg)}</small></div>
        <div class="sp-region">${esc(r.region)}</div>
        <div class="sp-size">${sizeBadge}${vcseBadge}</div>
        <div class="sp-won" title="Wins of direct contracts. A notice shared by several suppliers is counted once."><b>${r.won}</b><i class="sp-bar"><i style="width:${r.pct}%"></i></i></div>
        <div class="sp-val" title="Published value of direct contracts; framework ceilings are shown separately.">${esc(r.value)}</div>
        <div class="sp-fw" title="Frameworks the supplier is appointed to">${esc(r.fw)}</div>
        <div class="sp-track">${watchBtnHtml(r.watch)}</div>
      </div>
    `;
  }).join("");
}

let _supplierListModel = null;
function drawSupplierList(container, m) {
  _supplierListModel = m;
  if (!window.TFDraw || !window.TFDraw("supplierList", container, m)) container.innerHTML = supplierListHtml(m);
}

function renderSupplierListData(data, query) {
  const container = $("supplierListContainer");
  if (!container) return;
  // The "fast" answer only matched supplier name/number/region; the placeholder promises
  // matching by buyer and tender title too, which needs the slower exact pass below to widen
  // the results. Rows can change entirely between the two (e.g. "Kcc Door Hardware" -> "Capita
  // Business Services Ltd", matched via a tender title instead of its own name) -- silently
  // swapping the list while it's clickable let a click resolve against whatever row ended up
  // at that position, not the one the user actually saw. Dim + disable clicks until the exact
  // pass lands, and say so, rather than let it happen with no visible cue.
  container.classList.toggle("supplier-list--refining", !!data.approximate);
  renderSupplierSearchHints(data, query);
  const suppliers = data.suppliers || [];
  _currentLoadedSuppliers = suppliers;
  _supplierTotalResults = data.total_count || 0;
  _supplierTotalPages = data.total_pages || 0;
  _lastSupplierListCards = suppliers;
  if (_activeSupplierTab === "map") renderSupplierMap(suppliers);

  if (suppliers.length === 0) {
    updateSupplierResultsCount(0, 0, 0);  // the "1-25 of N" line of the previous search must not stay over an empty list
    // CRITICAL FIX: Clear the detail panel to prevent showing stale/wrong company
    _selectedSupplierId = null;
    const panel = $("supplierDetailPanel");
    drawSupplierState(panel, { kind: "noMatch", text: String(query || "") });
    
    drawSupplierList(container, supplierListModel([], query, null));

    // Hide pagination when no results
    renderSupplierPagination();
    return;
  }

  drawSupplierList(container, supplierListModel(suppliers, query, _selectedSupplierId));

  // Render pagination controls
  renderSupplierPagination();

  // Update the results-count line ("Showing 1-25 of N suppliers", below the list). This is
  // deliberately the only place the current search/filter's total gets shown -- lblSupplierCount
  // in the page header is a platform-wide "how many suppliers do we track" stat set once by
  // updateSupplierScraperStatus(); it used to get overwritten here with _supplierTotalResults too,
  // so the header silently dropped to e.g. "97 suppliers" after any narrow search or filter,
  // alongside a real list total that could legitimately differ from it by design (the header's
  // count comes from the database-wide /api/suppliers/status call, not from this request).
  const startIdx = (_supplierPage - 1) * _supplierPerPage + 1;
  // Records of one company are shown as one card, so a page can hold fewer cards than the page size: say what is shown.
  const endIdx = Math.min(startIdx + suppliers.length - 1, _supplierTotalResults);
  updateSupplierResultsCount(startIdx, endIdx, _supplierTotalResults, !!data.approximate);

  if (suppliers.length > 0) {
    const currentStillVisible = _selectedSupplierId && suppliers.some(s => s.id === _selectedSupplierId);
    const drawerOpen = $("supplierIntelligenceModal")?.classList.contains("sd-open");
    if (currentStillVisible && drawerOpen) {
      // The first (fast) list can arrive before records are merged; when the merged list arrives the open profile must follow it,
      // or it shows one record's totals under a card that shows the company's (re-test 2 SN2).
      const shown = suppliers.find(s => s.id === _selectedSupplierId);
      const key = shown && Array.isArray(shown.merged_ids) ? shown.merged_ids.filter((i) => i != null).join(",") : "";
      if (key !== _supplierDetailMergedKey) loadSupplierDetail(_selectedSupplierId);
    }
    if (!currentStillVisible && !_supplierListNeverAutoOpens) {
      // Prefer an exact name match over whatever the backend ranked first (by award value) --
      // defense-in-depth alongside the backend's own exact-match ORDER BY boost, so a deep link
      // like ?open=supplier&q=GRAHAM resolves to "GRAHAM" rather than a bigger, merely
      // similarly-named supplier such as "John Graham Construction Ltd, t/a GRAHAM".
      const trimmedQuery = (query || "").trim().toLowerCase();
      const exactMatch = trimmedQuery && suppliers.find(s => (s.name || "").trim().toLowerCase() === trimmedQuery);
      // The list is a table now: a profile opens by itself only for an exact name match, otherwise the reader picks a row
      if (exactMatch) loadSupplierDetail(exactMatch.id);
    }
  }
}

function updateSupplierResultsCount(startIdx, endIdx, totalCount, approximate = false) {
  const el = $("lblSupplierResultsCount");
  if (!el) return;

  if (totalCount === 0) {
    el.textContent = "";
  } else {
    el.textContent = `${startIdx}-${endIdx} of ${totalCount.toLocaleString()}`
      + (approximate ? " — refining for buyer & tender matches…" : "");
  }
}

function activateSupplierTab(which, btn) {
  _activeSupplierTab = which;
  $("tabBtnSupplierList")?.classList.toggle("active", which === "list");
  $("tabBtnSupplierMap")?.classList.toggle("active", which === "map");
  $("tabViewSupplierList")?.classList.toggle("hidden", which !== "list");
  $("tabViewSupplierMap")?.classList.toggle("hidden", which !== "map");
  if (which === "map") {
    fetchAndRenderSupplierMap();
  }
}

// The map used to just re-plot whichever page of the (value-sorted) list happened to be loaded
// -- usually 25 rows -- so it plotted nothing whenever none of that specific page's suppliers
// had a geocoded address, even with thousands of geocoded matches elsewhere in the full result
// set. It now queries independently for every geocoded match (capped server-side), same idea as
// the Buyer/Planning Leads maps.
let _supplierMapToken = 0;
async function fetchAndRenderSupplierMap() {
  const token = ++_supplierMapToken;
  showSupplierMapLoading(true);
  const query = ($("txtSupplierSearch")?.value || "").trim();
  let url = `/api/suppliers/map?q=${encodeURIComponent(query)}`;
  if (_currentSupplierFilterSme) url += "&sme=1";
  if (_currentSupplierFilterVcse) url += "&vcse=1";
  if (_supplierFilterState.radius > 0) {
    url += `&lat=${_supplierFilterState.userLat}&lng=${_supplierFilterState.userLon}&radius_km=${_supplierFilterState.radius}`;
  }
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (token !== _supplierMapToken) return;
    if (!data.ok) throw new Error(data.error || "Failed to load the map");
    renderSupplierMap(data.suppliers);
    const badge = $("supplierMapCountBadge");
    if (badge && data.capped) badge.textContent = `Top ${data.shown.toLocaleString()} of ${data.total_with_location.toLocaleString()} matches by value won. Filter or zoom to see others`;
  } catch (err) {
    if (token !== _supplierMapToken) return;
    showSupplierMapLoading(false);
    const mapWrap = $("supplierMapEl");
    if (mapWrap) mapWrap.innerHTML = `<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--critical-text,#ef4444); font-size:12px; padding:20px; text-align:center;">Could not load the map: ${esc(err.message)}</div>`;
  }
}

function showSupplierMapLoading(show) {
  const el = $("supplierMapLoading");
  if (el) el.classList.toggle("hidden", !show);
  const badge = $("supplierMapCountBadge");
  if (badge && show) badge.textContent = "Loading…";
}

function renderSupplierMap(cards) {
  const mapWrap = $("supplierMapEl");
  const emptyEl = $("supplierMapEmpty");
  const badge = $("supplierMapCountBadge");
  if (!mapWrap) return;
  showSupplierMapLoading(false);

  if (typeof L === "undefined" && window.tfWhenLeaflet && window.tfWhenLeaflet(() => renderSupplierMap(cards))) return;
  if (typeof L === "undefined") {
    mapWrap.innerHTML = `<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--muted,#64748b); font-size:12px; padding:20px; text-align:center;">Map library failed to load. Check your connection and reload the page.</div>`;
    return;
  }

  const points = (cards || []).filter(s =>
    s.latitude !== null && s.latitude !== undefined &&
    s.longitude !== null && s.longitude !== undefined &&
    !(s.latitude === 0 && s.longitude === 0)
  );

  if (badge) badge.textContent = `${points.length} supplier${points.length === 1 ? "" : "s"} plotted`;
  if (emptyEl) emptyEl.classList.toggle("hidden", points.length > 0);

  if (!_supplierLeafletMap) {
    // UK+IE-fitted bounds, not a fixed low zoom -- kept consistent with the Planning Leads and
    // Buyer Intelligence maps (masked here by the synchronous fitBounds() below, but the initial
    // instantiation should still read as "UK", not "Europe", if that ever becomes visible).
    _supplierLeafletMap = L.map(mapWrap, { scrollWheelZoom: true }).fitBounds([[49.8, -8.6], [60.9, 1.8]]);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(_supplierLeafletMap);
    _supplierMapMarkersLayer = typeof L.markerClusterGroup === "function"
      ? L.markerClusterGroup({ maxClusterRadius: 45, spiderfyOnMaxZoom: true, showCoverageOnHover: false })
      : L.layerGroup();
    _supplierMapMarkersLayer.addTo(_supplierLeafletMap);
  } else {
    _supplierMapMarkersLayer.clearLayers();
  }

  if (_supplierMapRadiusCircle) {
    _supplierLeafletMap.removeLayer(_supplierMapRadiusCircle);
    _supplierMapRadiusCircle = null;
  }
  if (_supplierFilterState.radius > 0 && _supplierFilterState.userLat != null && _supplierFilterState.userLon != null) {
    _supplierMapRadiusCircle = L.circle([_supplierFilterState.userLat, _supplierFilterState.userLon], {
      radius: _supplierFilterState.radius * 1000, // km -> metres
      color: "#2563eb",
      weight: 1.5,
      fillColor: "#2563eb",
      fillOpacity: 0.06
    }).addTo(_supplierLeafletMap);
  }

  // Always resize after the tab/modal becomes visible, or Leaflet renders into a 0×0 box.
  setTimeout(() => _supplierLeafletMap.invalidateSize(), 0);

  if (points.length === 0) return;

  const fmtBubble = (val) => val >= 1e6 ? `£${(val / 1e6).toFixed(1)}m` : (val >= 1e3 ? `£${Math.round(val / 1e3)}k` : `£${Math.round(val || 0)}`);

  const bounds = [];
  points.forEach(s => {
    const lat = s.latitude, lon = s.longitude;
    bounds.push([lat, lon]);
    const bubbleColor = s.sme_status === "SME" ? "#10b981" : (s.total_awards > 0 ? "#2563eb" : "#d97706");
    const icon = L.divIcon({
      className: "buyer-map-pin",
      html: `
        <div class="buyer-map-pin__bubble" style="background:${bubbleColor};" title="${escapeHtml(s.name)}">
          ${fmtBubble(s.total_value || 0)}
        </div>
        <div class="buyer-map-pin__tip" style="border-top-color:${bubbleColor};"></div>
      `,
      iconAnchor: [28, 34]
    });
    const marker = L.marker([lat, lon], { icon });
    marker.on("click", () => {
      activateSupplierTab("list");
      window.loadSupplierDetail && window.loadSupplierDetail(s.id);
    });
    marker.bindTooltip(
      `<strong>${escapeHtml(s.name)}</strong><br>${(s.direct_awards !== undefined ? s.direct_awards : s.total_awards) || 0} award(s) won${s.geo_accuracy === "region_centroid" ? "<br><em>Approximate location</em>" : ""}`,
      { direction: "top", offset: [0, -30] }
    );
    marker.addTo(_supplierMapMarkersLayer);
  });

  const fitBounds = _supplierMapRadiusCircle ? L.latLngBounds(bounds).extend(_supplierMapRadiusCircle.getBounds()) : L.latLngBounds(bounds);
  if (bounds.length === 1 && !_supplierMapRadiusCircle) {
    _supplierLeafletMap.setView(bounds[0], 11);
  } else {
    _supplierLeafletMap.fitBounds(fitBounds, { padding: [40, 40], maxZoom: 12 });
    // One far-away supplier (an overseas address) would zoom out to Europe: open on the UK and Ireland instead.
    if (_supplierLeafletMap.getZoom() < 5) _supplierLeafletMap.fitBounds([[49.8, -8.6], [60.9, 1.8]]);
  }
}

function renderSupplierPagination() {
  // Find or create pagination container
  let paginationContainer = $("supplierPaginationContainer");
  
  if (!paginationContainer) {
    // Create container if it doesn't exist - insert after supplier list
    const sidebar = $("supplierSidebar");
    if (!sidebar) return;
    
    paginationContainer = document.createElement("div");
    paginationContainer.id = "supplierPaginationContainer";
    paginationContainer.style.cssText = "padding: 10px 12px; border-top: 1px solid var(--border, #e2e8f0); background: var(--surface-2, #f8fafc); font-size: 11px;";
    sidebar.appendChild(paginationContainer);
  }
  
  if (!paginationContainer.dataset.bound) {
    paginationContainer.dataset.bound = "1";
    paginationContainer.addEventListener("click", (e) => {
      const b = e.target.closest("[data-supplier-page]");
      if (b && !b.disabled) goToSupplierPage(parseInt(b.getAttribute("data-supplier-page"), 10));
    });
    paginationContainer.addEventListener("change", (e) => {
      if (e.target.matches("[data-supplier-per-page]")) changeSupplierPerPage(parseInt(e.target.value, 10));
    });
  }
  const m = supplierPagerModel(_supplierPage, _supplierPerPage, _supplierTotalResults, _supplierTotalPages);
  if (!window.TFDraw || !window.TFDraw("supplierPager", paginationContainer, m)) paginationContainer.innerHTML = supplierPagerHtml(m);
}

// The pager under the supplier list as a plain model (null with no results), drawn by supplierPagerHtml() or by React
// (IntelStates.tsx, SupplierPager). Up to five page numbers around the current page.
function supplierPagerModel(page, perPage, total, pages) {
  if (!total) return null;
  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);
  const maxButtons = 5;
  let first = Math.max(1, page - 2);
  const last = Math.min(pages, first + maxButtons - 1);
  if (last - first < maxButtons - 1) first = Math.max(1, last - maxButtons + 1);
  const nums = [];
  for (let i = first; i <= last; i++) nums.push(i);
  return { line: `Showing ${start}-${end} of ${total.toLocaleString()} suppliers`, page, pages, perPage, nums };
}

function supplierPagerHtml(m) {
  if (!m) return "";
  const edge = (to, off, title, label) => `<button type="button" data-supplier-page="${to}"${off ? " disabled" : ""} style="padding: 4px 8px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); color: var(--text, #334155); border-radius: 4px; font-size: 11px; font-weight: 600; ${off ? "opacity: 0.5; cursor: not-allowed;" : "cursor: pointer;"}" title="${title}">${label}</button>`;
  const num = (i) => {
    const on = i === m.page;
    return `<button type="button" class="supplier-pager__num" data-supplier-page="${i}"${on ? " disabled" : ""} style="min-width: 28px; height: 28px; padding: 0 6px; border: 1px solid ${on ? "var(--primary, #2563eb)" : "var(--border, #cbd5e1)"}; background: ${on ? "var(--primary, #2563eb)" : "var(--surface, #fff)"}; color: ${on ? "#fff" : "var(--text, #334155)"}; border-radius: 4px; font-size: 11px; font-weight: ${on ? "700" : "600"}; cursor: pointer; transition: all 0.15s ease;">${i}</button>`;
  };
  return `<div style="display: flex; flex-direction: column; gap: 8px;">` +
    `<div style="display: flex; justify-content: space-between; align-items: center;">` +
    `<span style="font-weight: 600; color: var(--text, #334155);">${esc(m.line)}</span>` +
    `<select id="selSupplierPerPage" data-supplier-per-page="1" aria-label="Suppliers per page" style="height: 26px; font-size: 11px; padding: 2px 6px; border: 1px solid var(--border, #cbd5e1); border-radius: 4px; background: var(--surface, #fff); cursor: pointer;">` +
    [25, 50, 100].map((n) => `<option value="${n}"${m.perPage === n ? " selected" : ""}>${n} per page</option>`).join("") + `</select></div>` +
    `<div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">` +
    `<div style="display: flex; gap: 4px;">${edge(1, m.page === 1, "First page", "First")}${edge(m.page - 1, m.page === 1, "Previous page", "Prev")}</div>` +
    `<div style="display: flex; gap: 3px;">${m.nums.map(num).join("")}</div>` +
    `<div style="display: flex; gap: 4px;">${edge(m.page + 1, m.page === m.pages, "Next page", "Next")}${edge(m.pages, m.page === m.pages, "Last page", "Last")}</div>` +
    `</div></div>`;
}

function goToSupplierPage(page) {
  if (page < 1 || page > _supplierTotalPages || page === _supplierPage) return;
  _supplierPage = page;
  const query = $("txtSupplierSearch")?.value || "";
  fetchAndRenderSuppliersList(query);
}

function changeSupplierPerPage(perPage) {
  _supplierPerPage = perPage;
  _supplierPage = 1; // Reset to first page when changing per-page
  const query = $("txtSupplierSearch")?.value || "";
  fetchAndRenderSuppliersList(query);
}

// The "Records sharing the name" box as a plain model, drawn by supplierGroupHtml() or by React (IntelStates.tsx, SupplierGroup)
function supplierGroupModel(data) {
  const t = data.totals || {};
  const fmt = typeof formatCurrencyVal === "function" ? formatCurrencyVal : (v) => "£" + Math.round(v).toLocaleString();
  return {
    brand: String(data.brand == null ? "" : data.brand), note: String(data.note || ""),
    summary: `${t.records} · ${Number(t.awards || 0).toLocaleString()} awards · ${fmt(t.value)}`,
    members: (data.members || []).map((m) => ({ id: String(m.id), name: String(m.name == null ? "" : m.name),
      line: `${m.awards} award${m.awards === 1 ? "" : "s"} · ${fmt(m.value)}` })),
  };
}

function supplierGroupHtml(m) {
  return `<details style="margin-top:12px; border:1px solid var(--border,#e2e8f0); border-radius:8px; padding:8px 12px; font-size:12px;">` +
    `<summary style="cursor:pointer; font-weight:700;">Records sharing the name "${esc(m.brand)}": ${esc(m.summary)}</summary>` +
    `<div style="color:var(--muted,#64748b); margin:6px 0;">${esc(m.note)}</div>` +
    m.members.map((r) => `<div style="display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-top:1px solid var(--border,#e2e8f0);">` +
      `<a href="#" data-group-open="${esc(r.id)}" style="font-weight:600;">${esc(r.name)}</a>` +
      `<span style="color:var(--muted,#64748b); white-space:nowrap;">${esc(r.line)}</span></div>`).join("") +
    `</details>`;
}

// Records that share the supplier's leading name ("Serco Limited", "Serco Leisure Operating Limited", "Serco Group plc"), with
// their totals. Related by name only, and labelled that way.
async function loadSupplierGroup(supplierId) {
  try {
    const res = await fetch(`/api/suppliers/${supplierId}/group`);
    const data = res.ok ? await res.json() : null;
    const box = $("supplierGroupBox");
    if (!data || !box || String(box.dataset.supplierId) !== String(supplierId) || !data.members || data.members.length < 2) return;
    const m = supplierGroupModel(data);
    if (!window.TFDraw || !window.TFDraw("supplierGroup", box, m)) box.innerHTML = supplierGroupHtml(m);
    box.querySelectorAll("[data-group-open]").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); loadSupplierDetail(parseInt(a.dataset.groupOpen, 10)); }));
  } catch (err) { /* the group view is optional */ }
}

// Looks up a supplier's Companies House record in the background. If one is found, and the user is still
// looking at that supplier, the panel is reloaded to show it (the server now has it cached).
const _chLookupsAsked = new Set();
function queueCompaniesHouseLookup(supplierId) {
  if (_chLookupsAsked.has(supplierId)) return;  // once per supplier per session; the server caches the answer
  _chLookupsAsked.add(supplierId);
  fetch(`/api/suppliers/${supplierId}/companies-house`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.found && _selectedSupplierId === supplierId) loadSupplierDetail(supplierId);
    })
    .catch(() => { /* enrichment is optional */ });
}

// Contact details for the supplier panel: the notice's own value when it has one, otherwise what the server found on
// the company's own website (found_contacts). Never opens a search page unless nothing was found.
const _contactLookupsAsked = new Set();
function queueContactLookup(supplierId) {
  if (_contactLookupsAsked.has(supplierId)) return;  // once per supplier per session; the server remembers the answer
  _contactLookupsAsked.add(supplierId);
  fetch(`/api/suppliers/${supplierId}/contacts/enrich`, { method: "POST" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const fc = data && data.found_contacts;
      if (fc && (fc.status === "found" || fc.status === "partial") && _selectedSupplierId === supplierId) loadSupplierDetail(supplierId);
    })
    .catch(() => { /* optional */ });
}


// The supplier profile slides in over the table from the right; the table itself is never replaced.
function openSupplierDrawer() {
  const modal = $("supplierIntelligenceModal");
  if (!modal) return;
  modal.classList.add("sd-open");
  const panel = $("supplierDetailPanel");
  if (panel && !$("supplierDetailClose")) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = "supplierDetailClose";
    b.className = "sd-close";
    b.setAttribute("aria-label", "Close supplier profile");
    b.textContent = "×";
    b.addEventListener("click", closeSupplierDrawer);
    panel.parentElement.appendChild(b);
  }
}
function closeSupplierDrawer() {
  $("supplierIntelligenceModal")?.classList.remove("sd-open");
  document.querySelectorAll(".supplier-item-card.active").forEach((el) => el.classList.remove("active"));
}

async function loadSupplierDetail(supplierId) {
  const _cardNow = (_currentLoadedSuppliers || []).find((s) => String(s.id) === String(supplierId));
  const _mergedNow = _cardNow && Array.isArray(_cardNow.merged_ids) ? _cardNow.merged_ids.filter((i) => i != null).join(",") : "";
  const _requestKey = `${supplierId}|${_mergedNow}|${_currentSupplierDateRange || ""}`;
  if (_supplierDetailInflight === _requestKey) return;
  _supplierDetailInflight = _requestKey;
  _supplierDetailMergedKey = _mergedNow;
  _selectedSupplierId = supplierId;
  if (_supplierAddressQuery !== null && /^\/suppliers(\/|$)/.test(location.pathname)) setSupplierAddress(_supplierAddressQuery, supplierId);
  openSupplierDrawer();

  document.querySelectorAll(".supplier-item-card").forEach(el => {
    if (el.getAttribute("data-supplier-id") == supplierId) {
      el.classList.add("active");
    } else {
      el.classList.remove("active");
    }
  });

  const panel = $("supplierDetailPanel");
  if (!panel) return;

  drawSupplierState(panel, { kind: "detailLoading" });

  try {
    // enrich=0: answer from the database at once. The Companies House lookup (seconds, and only for
    // suppliers without a verified number) is requested separately below and never holds the panel back.
    let url = `/api/suppliers/${supplierId}?enrich=0`;
    // A card that stands for several records of one company opens a profile of all of them, so its numbers match the card.
    const card = (_currentLoadedSuppliers || []).find((s) => String(s.id) === String(supplierId));
    if (card && Array.isArray(card.merged_ids) && card.merged_ids.length > 1) url += `&merged=${card.merged_ids.filter((i) => i != null).join(",")}`;
    if (_currentSupplierDateRange && _currentSupplierDateRange !== "all") {
      url += `&date_range=${encodeURIComponent(_currentSupplierDateRange)}`;
    }
    const res = await fetch(url);
    _supplierDetailInflight = "";
    if (!res.ok) throw new Error("Failed to load supplier details");
    const data = await res.json();
    // The Companies House and website contact lookups cost seconds of outside calls, so they run when the user asks (the
    // "Find contact details" button), not on every profile that is opened. The server remembers what it found.

    const s = data.supplier;
    if (window.RecentViews && s && s.name) window.RecentViews.record("supplier", String(supplierId), s.name, s.location || s.company_number || "");

    // A card that combines several records says which names it combines, so a changed total can be explained (SN4).
    const alsoAs = card && Array.isArray(card.merged_names) ? card.merged_names.filter((n) => n && n !== s.name) : [];
    drawSupplierPanel(panel, supplierPanelModel(data, supplierId, _currentSupplierDateRange, alsoAs));
    loadSupplierGroup(supplierId);
    if (!panel.dataset.contactsWired) {  // one listener for "Find contact details", however many profiles are opened
      panel.dataset.contactsWired = "1";
      panel.addEventListener("click", (ev) => {
        const find = ev.target.closest("[data-find-contacts]");
        if (!find) return;
        const id = parseInt(find.dataset.findContacts, 10);
        find.textContent = "Looking up…";
        find.disabled = true;
        _contactLookupsAsked.delete(id);
        _chLookupsAsked.delete(id);
        queueCompaniesHouseLookup(id);
        queueContactLookup(id);
      });
    }
  } catch (err) {
    _supplierDetailInflight = "";
    drawSupplierState(panel, { kind: "detailError", text: err.message });
  }
}

// ── Invite subcontractors (Supplier Intelligence) ───────────────────────────────────────────────
// Lists suppliers that have won similar work (same CPV divisions) to the one open, split into those with a Companies House
// number ("registered") and those without. Nothing is sent from TenderFlow: each draft opens in the user's own email app.
// The same window serves a supplier's profile (similar suppliers, to invite as subcontractors) and a buyer's profile (suppliers
// that have won from that buyer, to invite to take part); `buyer` is set in the second case.
const _subInvite = { key: null, buyer: null, data: null, tab: "registered", picked: new Set(), dirty: false, opener: null, nonce: 0 };

function subInviteTemplate(company, opportunity, sector) {
  const who = company || "[your company]";
  if (_subInvite.buyer) {
    const what = opportunity ? `We are putting together a bid for ${opportunity}` : `We are putting together a bid for work with ${_subInvite.buyer}`;
    return `Hello {name},\n\n${what}, and we are looking for suppliers to take part. You have delivered work for ${_subInvite.buyer} before, so we would like to hear whether you would be open to joining us.\n\n` +
      `Would you be free for a short call to talk it through? If this is not relevant to you, just reply and we will not contact you again.\n\nKind regards,\n${who}`;
  }
  const what = opportunity ? `We are bidding for ${opportunity} and are looking for subcontractors to take part.` : "We are preparing a bid and are looking for subcontractors to take part.";
  return `Hello {name},\n\n${what} Your track record in ${sector || "this kind of work"} stands out, so we would like to hear whether you would be open to taking part.\n\n` +
    `Would you be free for a short call to talk it through? If this is not relevant to you, just reply and we will not contact you again.\n\nKind regards,\n${who}`;
}

function subInviteMessage(name) {
  const body = ($("subInviteBody") || {}).value || "";
  return name ? body.replace(/\{name\}/g, name) : body.replace(/ ?\{name\}/g, "");
}

function subInviteRows() {
  const d = _subInvite.data;
  return d ? (_subInvite.tab === "registered" ? d.registered : d.unregistered) : [];
}

function subInviteMailto(emails, name, bcc) {
  const subject = encodeURIComponent((($("subInviteSubject") || {}).value || "").trim());
  const body = encodeURIComponent(subInviteMessage(name));
  return bcc ? `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}&subject=${subject}&body=${body}`
    : `mailto:${encodeURIComponent(emails[0])}?subject=${subject}&body=${body}`;
}

function subInviteSay(text, bad) {
  const el = $("subInviteStatus");
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("sub-invite__status--bad", !!bad);
}

// A draft with the company placeholder still in it would go out looking unfinished, so it is held back until the company is filled in.
function subInviteReady() {
  if (!/\[your company\]/i.test(($("subInviteBody") || {}).value || "")) return true;
  const box = document.querySelector(".sub-invite__compose");
  if (box) box.open = true;
  subInviteSay("Fill in your company name first: the message still says [your company].", true);
  return false;
}

function subInviteOpenMail(url) {
  const a = document.createElement("a");
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function subInviteSelectedWithEmail() {
  const d = _subInvite.data;
  return [...d.registered, ...d.unregistered].filter(r => _subInvite.picked.has(r.supplier_id) && r.email);
}

// The window's body as a plain model, drawn by subInviteShellHtml() / subInviteListHtml() or by React (IntelWindows.tsx, SubInvite)
function subInviteModel() {
  const d = _subInvite.data;
  const buyer = !!_subInvite.buyer;
  const tab = _subInvite.tab;
  const profiles = (typeof state !== "undefined" && state.companyProfiles) || [];
  const mine = profiles.find(p => p.is_default) || profiles[0];
  const rows = subInviteRows().map(r => ({
    id: String(r.supplier_id),
    checked: _subInvite.picked.has(r.supplier_id),
    name: displayName(r.name),
    sme: r.sme_status === "SME",
    vcse: r.vcse_status === "VCSE",
    meta: `${r.company_number ? `#${r.company_number} · ` : ""}${r.region || "UK"} · ${!buyer && r.why ? r.why : `${r.similar_awards} ${buyer ? "award" : "similar award"}${r.similar_awards === 1 ? "" : "s"}${buyer ? " from this buyer" : ""}`}${r.latest_award ? ` · latest ${r.latest_award}` : ""}`,
    email: r.email ? String(r.email) : "",
    site: r.website && /^https?:\/\//i.test(r.website) ? String(r.website) : "",
  }));
  const total = d.totals[tab];
  const n = _subInvite.picked.size;
  return {
    buyer, name: displayName(d.supplier.name), tab,
    chips: buyer ? [] : (d.divisions || []).map(x => ({ code: String(x.code == null ? "" : x.code), description: x.description ? String(x.description) : "" })),
    company: mine && mine.name ? String(mine.name) : "",
    subject: buyer ? "Invitation to take part in a bid" : "Invitation to take part as a subcontractor",
    totals: { registered: d.totals.registered, unregistered: d.totals.unregistered },
    rows,
    empty: `No ${tab === "registered" ? "registered" : "unregistered"} suppliers found for these sectors.`,
    more: total > rows.length ? `Showing the ${rows.length} with the most similar awards, of ${total}.` : (total ? `${total} supplier${total === 1 ? "" : "s"}.` : ""),
    count: n ? `${n} selected` : "None selected",
  };
}

function subInviteListHtml(m) {
  return m.rows.map(r => {
    const contact = r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : `<span class="sub-invite__none">No email on record</span>`;
    const site = r.site ? ` · <a href="${esc(r.site)}" target="_blank" rel="noopener noreferrer">website ↗</a>` : "";
    return `<li class="sub-invite__row">` +
      `<input type="checkbox" class="sub-invite__pick" data-id="${esc(r.id)}"${r.checked ? " checked" : ""} aria-label="Select ${esc(r.name)}" />` +
      `<div class="sub-invite__who">` +
      `<div class="sub-invite__name">${esc(r.name)} ${r.sme ? `<span class="sub-invite__pill">SME</span>` : ""}${r.vcse ? `<span class="sub-invite__pill">VCSE</span>` : ""}</div>` +
      `<div class="sub-invite__meta">${esc(r.meta)}</div>` +
      `<div class="sub-invite__meta">${contact}${site}</div></div>` +
      `<button type="button" class="btn btn--secondary btn--small" data-draft="${esc(r.id)}"${r.email ? "" : " disabled"} title="${r.email ? "Open an email draft to this supplier in your email app" : "No email address on record for this supplier"}">Draft email</button>` +
      `</li>`;
  }).join("") || `<li class="sub-invite__empty">${esc(m.empty)}</li>`;
}

function subInviteTabHtml(m, key, label) {
  const on = m.tab === key;
  return `<button type="button" role="tab" class="buyer-tab-btn${on ? " active" : ""}" data-tab="${key}" aria-selected="${on ? "true" : "false"}" tabindex="${on ? "0" : "-1"}">${label} (${esc(m.totals[key])})</button>`;
}

function subInviteShellHtml(m) {
  const chips = m.chips.map(x => `<span class="sub-invite__chip" title="CPV division ${esc(x.code)}">${esc(x.code)}${x.description ? ` · ${esc(x.description)}` : ""}</span>`).join("");
  return `<div class="sub-invite__intro">${m.buyer ? "Suppliers that have won contracts from" : "Suppliers that have won work in the same sectors as"} <strong>${esc(m.name)}</strong>:</div>` +
    `<div class="sub-invite__chips">${chips}</div>` +
    `<details class="sub-invite__compose"${m.company ? "" : " open"}>` +
    `<summary>Your invitation: company, subject and message (tap to edit)</summary>` +
    `<div class="sub-invite__grid">` +
    `<label>Your company<input type="text" id="subInviteCompany" class="input" maxlength="120" value="${esc(m.company)}" autocomplete="organization" /></label>` +
    `<label>What you are inviting them to <input type="text" id="subInviteOpp" class="input" maxlength="160" placeholder="e.g. the Ministry of Defence hull maintenance contract" /></label>` +
    `<label class="sub-invite__wide">Subject<input type="text" id="subInviteSubject" class="input" maxlength="160" value="${esc(m.subject)}" /></label>` +
    `<label class="sub-invite__wide">Message <span class="sub-invite__hint">{name} is replaced with each supplier's name</span>` +
    `<textarea id="subInviteBody" class="input" rows="9" maxlength="3000"></textarea></label>` +
    `</div></details>` +
    `<div id="subInviteTabs" class="tf-tabs buyer-tabs" role="tablist" aria-label="Registered or not registered">` +
    subInviteTabHtml(m, "registered", "Registered") + subInviteTabHtml(m, "unregistered", "Not registered") + `</div>` +
    `<p class="sub-invite__note">Registered means a Companies House number is on record. Not registered covers sole traders, charities, overseas firms and suppliers whose number we could not confirm.</p>` +
    `<div class="sub-invite__bar">` +
    `<label class="sub-invite__all"><input type="checkbox" id="subInviteAll" /> Select all with an email</label>` +
    `<span id="subInviteCount" aria-live="polite">${esc(m.count)}</span>` +
    `<span id="subInviteMore" class="sub-invite__more">${esc(m.more)}</span></div>` +
    `<ul id="subInviteList" class="sub-invite__list">${subInviteListHtml(m)}</ul>`;
}

// While it loads, or when there is nothing to list: { kind: "loading" | "message" | "error", text }
function subInviteNoteHtml(m) {
  return `<div class="sub-invite__loading${m.kind === "error" ? " sub-invite__status--bad" : ""}"${m.kind === "error" ? ' role="alert"' : ""}>${esc(m.text)}</div>`;
}

function subInviteNote(m) {
  const wrap = $("subInviteBody-wrap");
  if (wrap && (!window.TFDraw || !window.TFDraw("subInviteNote", wrap, m))) wrap.innerHTML = subInviteNoteHtml(m);
}

// React draws the body again from the model (the same nonce keeps the boxes and what was typed in them); false without React
function subInviteDraw() {
  const wrap = $("subInviteBody-wrap");
  return !!(wrap && _subInvite.data && window.TFDraw && window.TFDraw("subInvite", wrap, { m: subInviteModel(), nonce: _subInvite.nonce }));
}

function subInviteRenderList() {
  const d = _subInvite.data;
  const list = $("subInviteList");
  if (!d || !list || subInviteDraw()) return;
  // without React the rows, the two counts and the tabs are changed in place
  const m = subInviteModel();
  list.innerHTML = subInviteListHtml(m);
  const more = $("subInviteMore");
  if (more) more.textContent = m.more;
  const count = $("subInviteCount");
  if (count) count.textContent = m.count;
  document.querySelectorAll("#subInviteTabs [role=tab]").forEach(t => {
    const on = t.dataset.tab === _subInvite.tab;
    t.setAttribute("aria-selected", on ? "true" : "false");
    t.classList.toggle("active", on);
    t.tabIndex = on ? 0 : -1;
  });
}

function subInviteRenderShell(d) {
  const sector = ((d.divisions || []).map((x) => String(x.description || "").trim()).find((x) => x && !/^(not available|n\/a|none|public sector contract)$/i.test(x))) || "";   // never "Not available" in the invitation (Re-test 8 S3)
  _subInvite.nonce += 1;
  if (!subInviteDraw()) $("subInviteBody-wrap").innerHTML = subInviteShellHtml(subInviteModel());
  const body = $("subInviteBody");
  const regenerate = () => {
    if (_subInvite.dirty) return;
    body.value = subInviteTemplate(($("subInviteCompany").value || "").trim(), ($("subInviteOpp").value || "").trim(), sector);
  };
  body.addEventListener("input", () => { _subInvite.dirty = true; });
  $("subInviteCompany").addEventListener("input", regenerate);
  $("subInviteOpp").addEventListener("input", regenerate);
  regenerate();
}

function closeSubcontractorInvite() {
  const m = $("subInviteModal");
  if (m) m.classList.add("hidden");
  document.removeEventListener("keydown", subInviteKeydown, true);
  _subInvite.key = null;
  const opener = _subInvite.opener;
  _subInvite.opener = null;
  if (opener && document.contains(opener)) opener.focus();
}

function subInviteKeydown(e) {
  const m = $("subInviteModal");
  if (!m || m.classList.contains("hidden")) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSubcontractorInvite(); return; }
  if (e.key !== "Tab") return;
  const f = [...m.querySelectorAll("button, a[href], input, textarea, summary, [tabindex]:not([tabindex='-1'])")].filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function subInviteEnsureModal() {
  let m = $("subInviteModal");
  if (m) return m;
  m = document.createElement("div");
  m.id = "subInviteModal";
  m.className = "modal-overlay sub-invite hidden";
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.setAttribute("aria-labelledby", "subInviteTitle");
  m.innerHTML = `<div class="profile-modal sub-invite__card">
    <div class="profile-header">
      <div class="profile-header__left"><h2 class="profile-header__title" id="subInviteTitle">Invite subcontractors</h2>
        <span class="profile-header__sub">Similar suppliers, registered and not registered</span></div>
      <button type="button" class="profile-header__close" id="subInviteClose" aria-label="Close">×</button>
    </div>
    <div class="sub-invite__scroll" id="subInviteBody-wrap"></div>
    <div class="sub-invite__foot">
      <div id="subInviteStatus" class="sub-invite__status" role="status" aria-live="polite"></div>
      <div class="sub-invite__actions">
        <button type="button" class="btn btn--secondary btn--small" id="subInviteCopy">Copy emails</button>
        <button type="button" class="btn btn--secondary btn--small" id="subInviteCsv">Download CSV</button>
        <button type="button" class="btn btn--primary btn--small" id="subInviteBcc">Draft one email to selected</button>
      </div>
      <p class="sub-invite__legal">Nothing is sent from TenderFlow: drafts open in your own email app for you to check. Contact details come from public award notices and supplier websites. Email businesses only about relevant work and make it easy to opt out; sole traders and partnerships are treated like individuals under UK email marketing rules.</p>
    </div>
  </div>`;
  document.body.appendChild(m);
  $("subInviteClose").addEventListener("click", closeSubcontractorInvite);
  m.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab && m.contains(tab)) { _subInvite.tab = tab.dataset.tab; subInviteRenderList(); return; }
    const draft = e.target.closest("[data-draft]");
    if (draft) {
      const id = Number(draft.dataset.draft);
      const r = [..._subInvite.data.registered, ..._subInvite.data.unregistered].find(x => x.supplier_id === id);
      if (r && r.email && subInviteReady()) { subInviteOpenMail(subInviteMailto([r.email], displayName(r.name), false)); subInviteSay(`Draft to ${displayName(r.name)} opened in your email app.`); }
    }
  });
  m.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "subInviteAll") {
      subInviteRows().forEach(r => { if (r.email) { if (t.checked) _subInvite.picked.add(r.supplier_id); else _subInvite.picked.delete(r.supplier_id); } });
      subInviteRenderList();
    } else if (t.classList.contains("sub-invite__pick")) {
      const id = Number(t.dataset.id);
      if (t.checked) _subInvite.picked.add(id); else _subInvite.picked.delete(id);
      if (subInviteDraw()) return;   // React draws the tick (it is controlled) and the count
      const c = $("subInviteCount");
      if (c) c.textContent = _subInvite.picked.size ? `${_subInvite.picked.size} selected` : "None selected";
    }
  });
  $("subInviteCopy").addEventListener("click", async () => {
    const emails = [...new Set(subInviteSelectedWithEmail().map(r => r.email))];
    if (!emails.length) return subInviteSay("Select at least one supplier that has an email address.", true);
    const text = emails.join(", ");
    try { await navigator.clipboard.writeText(text); }
    catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (__) { /* shown below */ }
      ta.remove();
    }
    subInviteSay(`Copied ${emails.length} email address${emails.length === 1 ? "" : "es"}.`);
  });
  $("subInviteBcc").addEventListener("click", () => {
    const emails = [...new Set(subInviteSelectedWithEmail().map(r => r.email))];
    if (!emails.length) return subInviteSay("Select at least one supplier that has an email address.", true);
    if (!subInviteReady()) return;
    const url = subInviteMailto(emails, "", true);
    if (url.length > 1900) return subInviteSay(`${emails.length} addresses are too many for one draft. Select fewer, or use Copy emails and paste them into the Bcc line.`, true);
    subInviteOpenMail(url);
    subInviteSay(`One draft with ${emails.length} recipient${emails.length === 1 ? "" : "s"} in Bcc opened in your email app.`);
  });
  $("subInviteCsv").addEventListener("click", () => {
    const d = _subInvite.data;
    const chosen = [...d.registered, ...d.unregistered].filter(r => _subInvite.picked.has(r.supplier_id));
    const rows = chosen.length ? chosen : subInviteRows();
    const cell = (v) => {
      let s = String(v == null ? "" : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // a spreadsheet must not read a name as a formula
      return `"${s.replace(/"/g, '""')}"`;
    };
    const head = ["Name", "Companies House number", "Registered", "Region", "SME", "VCSE", "Email", "Website", "Similar awards", "Latest award"];
    const lines = [head.map(cell).join(",")].concat(rows.map(r => [
      r.name, r.company_number, r.company_number ? "Yes" : "No", r.region, r.sme_status, r.vcse_status, r.email, r.website, r.similar_awards, r.latest_award,
    ].map(cell).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = _subInvite.buyer ? `buyer_suppliers_${d.supplier.name.replace(/[^A-Za-z0-9]+/g, "_").slice(0, 40)}.csv` : `subcontractor_candidates_${d.supplier.id}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    subInviteSay(`Downloaded ${rows.length} supplier${rows.length === 1 ? "" : "s"}${chosen.length ? " (your selection)" : " (this tab)"}.`);
  });
  return m;
}

async function openSubcontractorInvite(supplierId) {
  const m = subInviteEnsureModal();
  Object.assign(_subInvite, { key: `s:${supplierId}`, buyer: null, data: null, tab: "registered", picked: new Set(), dirty: false, opener: document.activeElement });
  return subInviteLoad(m, `/api/suppliers/${encodeURIComponent(supplierId)}/subcontractor-candidates`, "Invite subcontractors", "Similar suppliers, registered and not registered");
}

async function openBuyerSupplierInvite(authorityName) {
  const name = String(authorityName || "").trim();
  if (!name) return;
  const m = subInviteEnsureModal();
  Object.assign(_subInvite, { key: `b:${name}`, buyer: name, data: null, tab: "registered", picked: new Set(), dirty: false, opener: document.activeElement });
  return subInviteLoad(m, `/api/suppliers/buyer-candidates?authority=${encodeURIComponent(name)}`, "Invite suppliers", "Suppliers that have won from this buyer, registered and not registered");
}
window.openBuyerSupplierInvite = openBuyerSupplierInvite;

async function subInviteLoad(m, url, title, sub) {
  const key = _subInvite.key;
  $("subInviteTitle").textContent = title;
  m.querySelector(".profile-header__sub").textContent = sub;
  subInviteSay("");
  subInviteNote({ kind: "loading", text: "Finding suppliers that have won similar work…" });
  m.classList.remove("hidden");
  document.addEventListener("keydown", subInviteKeydown, true);
  $("subInviteClose").focus();
  try {
    const res = await fetch(url);
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.ok) throw new Error(d.error || "Could not load suppliers");
    if (_subInvite.key !== key) return;   // closed or switched while loading
    _subInvite.data = d;
    if (!d.divisions.length) {
      subInviteNote({ kind: "message", text: d.message || "No similar suppliers could be found." });
      return;
    }
    subInviteRenderShell(d);
  } catch (err) {
    subInviteNote({ kind: "error", text: err.message });
  }
}
window.openSubcontractorInvite = openSubcontractorInvite;

async function downloadSupplierReportDocx(supplierId, btnElem = null) {
  const btn = btnElem instanceof HTMLElement ? btnElem : $("btnDownloadSupplierDocx");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = "⏳ Generating DOCX...";
  }
  // A server-side hang here shouldn't leave the button silently stuck on "Generating…"
  // forever with no way to know it failed — same visible-feedback gap as the Full Proposal
  // download freeze, just capped instead of indefinite.
  const abortCtrl = new AbortController();
  const timeoutId = setTimeout(() => abortCtrl.abort(), 45000);
  try {
    const url = `/api/suppliers/${supplierId}/download${_currentSupplierDateRange && _currentSupplierDateRange !== 'all' ? '?date_range=' + encodeURIComponent(_currentSupplierDateRange) : ''}`;
    const res = await fetch(url, { signal: abortCtrl.signal });
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const msg = (errJson && errJson.error) ? errJson.error : `Server returned status ${res.status}`;
      throw new Error(msg);
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `supplier_report_${supplierId}.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (err) {
    const msg = err.name === "AbortError" ? "Report generation timed out after 45s — please try again." : err.message;
    showToastError("Failed to download supplier report: " + msg);
  } finally {
    clearTimeout(timeoutId);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}
window.downloadSupplierReportDocx = downloadSupplierReportDocx;

// The AI Summary window's content as a plain model, drawn by supplierSummaryHtml() or by React (IntelWindows.tsx,
// SupplierSummary). { loading } / { error } / the summary itself.
function supplierSummaryModel(data) {
  const s = data.supplier || {};
  const m = data.metrics || {};
  const awards = data.awards || [];
  const money = (v) => {
    const n = Number(v) || 0;
    if (n >= 1e9) return `£${(n / 1e9).toFixed(2).replace(/\.?0+$/, "")}bn`;
    if (n >= 1e6) return `£${(n / 1e6).toFixed(1).replace(/\.0$/, "")}m`;
    if (n >= 1e3) return `£${Math.round(n / 1e3)}k`;
    return `£${Math.round(n)}`;
  };
  // "**bold**" in a takeaway is shown in bold: [{ t, b }] runs
  const runs = (text) => {
    const out = [];
    let at = 0;
    String(text == null ? "" : text).replace(/\*\*(.*?)\*\*/g, (whole, inner, i, all) => {
      if (i > at) out.push({ t: all.slice(at, i), b: false });
      out.push({ t: inner, b: true });
      at = i + whole.length;
      return whole;
    });
    const rest = String(text == null ? "" : text).slice(at);
    if (rest || !out.length) out.push({ t: rest, b: false });
    return out;
  };
  const contacts = supplierContactModel(s);
  return {
    name: displayName(s.name),
    chips: [
      s.company_number ? `Reg #${s.company_number}` : "",
      String(s.region || "UK"),
      String(s.sme_status || "Non-SME") + (/sme/i.test(s.sme_status || "") ? "" : " enterprise"),
      String(s.vcse_status || "Non-VCSE"),
    ].filter(Boolean),
    stats: [
      [String(Number(m.total_awards) || 0), "Public sector awards"], [money(m.total_value), "Total stated value"],
      [money(m.avg_value), "Average award"], [`${Number(m.non_competitive_ratio || 0).toFixed(1)}%`, "Direct awards"],
    ],
    raw: (data.company_summary || "") + "\n\n" + (data.contract_win_analysis || ""),
    overview: String(data.company_summary || ""),
    analysis: String(data.contract_win_analysis || ""),
    registration: String(s.company_number || "—"),
    email: contacts.email, phone: contacts.phone, website: contacts.website,
    address: String(s.address || "N/A"),
    bullets: (data.summary_bullets || []).map(runs),
    authorities: (m.top_authorities || []).map((x) => ({ name: `🏛️ ${x.authority_name == null ? "" : x.authority_name}`, line: `${x.count} won (${formatCurrencyVal(x.total_value)})` })),
    awards: awards.map((a) => ({
      title: String(a.tender_title == null ? "" : a.tender_title),
      line: `${a.authority_name == null ? "" : a.authority_name} · ${formatCurrencyVal(a.contract_value, a.currency)} · ${a.date_signed || "—"}${a.contract_duration ? " · " + a.contract_duration : ""}`,
      notice: supplierNoticeModel(a, true),
    })),
  };
}

function supplierSummaryHtml(m) {
  if (m.loading) {
    return `<div style="padding: 40px; text-align: center; color: var(--muted, #64748b);">` +
      `<svg class="spin-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2 a10 10 0 0 1 10 10"></path></svg>` +
      `<div style="font-size: 13px; margin-top: 10px; font-weight: 600;">Extracting executive intelligence &amp; contract details...</div></div>`;
  }
  if (m.error != null) return `<div style="padding: 24px; text-align: center; color: #ef4444; font-size: 13px;">Failed to load executive summary: ${esc(m.error)}</div>`;
  const section = (title, bodyHtml, tint = false) =>
    `<section class="bdx-card bdx-sec${tint ? " bdx-card--tint" : ""}"><div class="bdx-sec-head"><h3>${esc(title)}</h3><button type="button" class="bdx-toggle" data-bdx-toggle>Hide</button></div>` +
    `<div class="bdx-sec-body">${bodyHtml}</div></section>`;
  const row = (label, valHtml) => `<div class="bdx-row"><span>${esc(label)}</span><strong>${valHtml}</strong></div>`;
  const authRows = m.authorities.map((x) => row(x.name, esc(x.line))).join("") || '<p class="bdx-text">No specific authority history</p>';
  const awardRows = m.awards.map((a) => `<div class="bdx-award"><strong>${esc(a.title)}</strong><small>${esc(a.line)}</small>` +
    (a.notice ? `<div style="margin-top:6px;">${supplierNoticeHtml(a.notice)}</div>` : "") + `</div>`).join("") || '<p class="bdx-text">No contract awards recorded</p>';
  return `<div class="bdx-card">` +
    `<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">` +
    `<h3 class="bdx-title" style="margin:0 0 14px;">${esc(m.name)}</h3>` +
    `<button type="button" class="bdx-btn bdx-btn--dark" data-copy-summary>Copy summary text</button></div>` +
    `<div class="bdx-chips">${m.chips.map((c) => `<span class="bdx-chip">${esc(c)}</span>`).join("")}</div>` +
    `<div class="bdx-stats">${m.stats.map(([v, l]) => `<div class="bdx-stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("")}</div>` +
    `<div id="rawSummaryText" style="display:none;">${esc(m.raw)}</div></div>` +
    (m.overview ? section("Company executive overview", `<p class="bdx-text">${esc(m.overview)}</p>`) : "") +
    (m.analysis ? section("Contract win analysis and procurement strategy", `<p class="bdx-text">${esc(m.analysis)}</p>`, true) : "") +
    section("Essential supplier information", row("Registration", esc(m.registration)) + row("Email", contactItemHtml(m.email, false)) +
      row("Phone", contactItemHtml(m.phone, false)) + row("Website", contactItemHtml(m.website, false)) + row("Registered address", esc(m.address))) +
    (m.bullets.length ? section("Key executive takeaways", m.bullets.map((b) => `<p class="bdx-text" style="margin-bottom:10px;">${b.map((r) => (r.b ? `<strong>${esc(r.t)}</strong>` : esc(r.t))).join("")}</p>`).join("")) : "") +
    section("Primary contracting clients", authRows) +
    section(`Extracted contract award highlights (${m.awards.length})`, awardRows);
}

function drawSupplierSummary(content, m) {
  if (!window.TFDraw || !window.TFDraw("supplierSummary", content, m)) content.innerHTML = supplierSummaryHtml(m);
}

async function showSupplierSummaryModal(supplierId) {
  const modal = $("supplierSummaryModal");
  const content = $("supplierSummaryContent");
  if (!modal || !content) return;
  if (!content.dataset.bound) {   // Copy and the section toggles, for every summary drawn here
    content.dataset.bound = "1";
    content.addEventListener("click", (e) => {
      if (e.target.closest("[data-copy-summary]")) {
        const raw = document.getElementById("rawSummaryText");
        navigator.clipboard.writeText(raw ? raw.innerText : "").then(() => window.showToast && window.showToast("Summary copied", "success"));
        return;
      }
      const btn = e.target.closest("[data-bdx-toggle]");
      if (!btn) return;
      const sec = btn.closest(".bdx-sec");
      const collapsed = sec.classList.toggle("is-collapsed");
      btn.textContent = collapsed ? "Show" : "Hide";
    });
  }

  modal.classList.remove("hidden");
  drawSupplierSummary(content, { loading: true });

  try {
    const res = await fetch(`/api/suppliers/${supplierId}/summary`);
    if (res.status === 402) { modal.classList.add("hidden"); return; }   // the credits dialog is already showing
    if (!res.ok) throw new Error("Failed to fetch supplier summary");
    drawSupplierSummary(content, supplierSummaryModel(await res.json()));
  } catch (err) {
    drawSupplierSummary(content, { error: err.message });
  }
}

function closeSupplierSummaryModal() {
  const modal = document.getElementById("supplierSummaryModal");
  if (modal) modal.classList.add("hidden");
}

async function showBDPlaybookModal(supplierId, awardId) {
  const modal = document.getElementById("bdPlaybookModal");
  const content = document.getElementById("bdPlaybookContent");
  if (!modal || !content) return;

  modal.classList.remove("hidden");
  content.innerHTML = `
    <div style="padding: 50px 20px; text-align: center; color: #64748b;">
      <svg class="spin-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" stroke-width="2.5">
        <circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle>
        <path d="M12 2 a10 10 0 0 1 10 10"></path>
      </svg>
      <div style="font-size: 15px; margin-top: 14px; font-weight: 700; color: #4c1d95;">Generating BD Playbook...</div>
      <div style="font-size: 12px; color: #64748b; margin-top: 6px;">Analyzing won contract scope, decision makers, pain points, cold emails, scripts &amp; objection handling...</div>
    </div>`;

  try {
    const query = awardId ? `?award_id=${awardId}` : '';
    const res = await fetch(`/api/suppliers/${supplierId}/bd-playbook${query}`);
    if (res.status === 402) { modal.classList.add("hidden"); return; }   // the credits dialog is already showing
    if (!res.ok) throw new Error("Failed to generate Business Development Playbook");
    const data = await res.json();
    const s = data.supplier || {};
    const a = data.target_award || {};
    const pb = data.playbook || {};
    const regData = data.registry_data || {};
    const sellerServices = data.seller_services || [];

    const cleanText = (val, fallback = '') => {
      if (val === null || val === undefined) return fallback;
      const str = String(val).trim();
      if (!str || /^(n\/?a|unknown|none|null|undefined|not available|not found in registry|role-based: n\/a)$/i.test(str) || str.toLowerCase().startsWith('not found')) {
        return fallback;
      }
      return str;
    };

    const renderList = (items, fallback = 'No additional notes provided.') => {
      if (!items) return `<div style="font-size:12.5px; color:#64748b; font-style:italic;">${fallback}</div>`;
      if (typeof items === 'string') return `<div style="font-size:12.5px; color:#334155; line-height:1.5;">${esc(items)}</div>`;
      if (Array.isArray(items)) {
        if (!items.length) return `<div style="font-size:12.5px; color:#64748b; font-style:italic;">${fallback}</div>`;
        return `<ul style="margin:0 0 0 18px; padding:0; font-size:12.5px; color:#334155; line-height:1.55;">
          ${items.map(item => `<li>${esc(typeof item === 'object' ? (item.title || item.action || item.objection || item.point || JSON.stringify(item)) : String(item))}</li>`).join('')}
        </ul>`;
      }
      return `<div style="font-size:12.5px; color:#334155;">${esc(String(items))}</div>`;
    };

    const score = parseInt(pb.sales_priority_score) || 85;
    const scoreColor = score >= 80 ? '#15803d' : (score >= 60 ? '#b45309' : '#b91c1c');
    const scoreBg = score >= 80 ? '#dcfce7' : (score >= 60 ? '#fef3c7' : '#fee2e2');

    // Build Markdown export text for 1-click export to Notion / Docs / CRM
    const mdLines = [];
    mdLines.push(`# B2B Business Development Playbook: ${s.name || 'Target Company'}`);
    mdLines.push(`**Target Contract:** ${a.tender_title || 'Public Contract'} | **Value:** ${formatCurrencyVal(a.contract_value)} | **Authority:** ${a.authority_name || 'Public Authority'}`);
    mdLines.push(`**Companies House Reg #:** ${cleanText(s.company_number || regData.company_number, 'UK Registered Entity')} | **Sales Priority Score:** ${score}/100\n`);

    mdLines.push(`## 1. Executive Summary\n${cleanText(pb.executive_summary, `${s.name || 'Target company'} recently secured ${a.tender_title || 'a major public sector contract'} (${formatCurrencyVal(a.contract_value)}), creating immediate requirements for delivery surge capacity and specialist subcontracting support.`)}\n`);

    const who = pb.who_is_company || {};
    mdLines.push(`## 2. Who Is ${s.name || 'Target Company'}\n${cleanText(who.narrative || pb.recent_contract_overview, `${s.name || 'The supplier'} is an established UK public sector enterprise delivering commercial and technical services under public framework agreements.`)}\n`);
    if (who.signals && Array.isArray(who.signals) && who.signals.length) {
      mdLines.push(`### Unforced Operational Signals:\n` + who.signals.map(sig => `- ${cleanText(sig, 'Operational scale requirement')}`).join('\n') + '\n');
    }

    const battlecard = pb.contract_battlecard || [
      {
        contract_title: a.tender_title || 'Public Contract Award',
        contracting_authority: a.authority_name || 'Public Authority',
        contract_value: formatCurrencyVal(a.contract_value),
        dates: `${a.date_signed || 'Recent'} (${a.contract_duration || '24-36 months'})`,
        procurement_route: a.procurement_type || 'Open competition',
        competition_level: 'Open tender; competitive bidding',
        scope: pb.recent_contract_overview || 'Delivery of awarded public sector services.'
      }
    ];

    mdLines.push(`## 3. Contract Battlecard\n`);
    mdLines.push(`| Field | Details |`);
    mdLines.push(`|---|---|`);
    const primaryCard = Array.isArray(battlecard) ? battlecard[0] : battlecard;
    if (primaryCard) {
      mdLines.push(`| **Contract Title** | ${cleanText(primaryCard.contract_title || primaryCard.tender_title, a.tender_title || 'Public Sector Contract Award')} |`);
      mdLines.push(`| **Authority** | ${cleanText(primaryCard.contracting_authority || primaryCard.authority, a.authority_name || 'UK Contracting Authority')} |`);
      mdLines.push(`| **Contract Value** | ${cleanText(primaryCard.contract_value, formatCurrencyVal(a.contract_value))} |`);
      mdLines.push(`| **Award Dates & Duration** | ${cleanText(primaryCard.dates, (a.date_signed ? `${a.date_signed} (${a.contract_duration || '24-36m'})` : 'Active Framework Period'))} |`);
      mdLines.push(`| **Procurement Route** | ${cleanText(primaryCard.procurement_route || primaryCard.route, a.procurement_type || 'Open competition')} |`);
      mdLines.push(`| **Competition Level** | ${cleanText(primaryCard.competition_level, 'Open competition (estimated 3-6 bidders under CPV category; Inferred)')} |`);
      mdLines.push(`| **Scope of Work** | ${cleanText(primaryCard.scope, a.tender_title ? `Delivery of deliverables under ${a.tender_title}` : 'Full scope contract execution and delivery')} |`);
    }
    mdLines.push('');

    const whyNow = pb.why_now || {};
    mdLines.push(`## 4. Why Now: Context & Delivery Risk\n${cleanText(whyNow.narrative || pb.why_opportunity, 'Contract mobilisation creates an immediate operational requirement for subcontracting, delivery surge capacity, and SLA compliance assurance.')}\n`);
    if (whyNow.delivery_risks && Array.isArray(whyNow.delivery_risks) && whyNow.delivery_risks.length) {
      mdLines.push(`### Critical Delivery Risks:\n` + whyNow.delivery_risks.map(r => `- ${cleanText(r, 'Early milestone ramp-up risk')}`).join('\n') + '\n');
    }

    const targetContacts = pb.target_contacts || {};
    const contactsList = targetContacts.contacts || pb.target_decision_makers || [];
    mdLines.push(`## 5. Target Contacts\n`);
    if (Array.isArray(contactsList) && contactsList.length) {
      mdLines.push(`| Role / Persona | Name | Confidence | Responsibility | LinkedIn Action |`);
      mdLines.push(`|---|---|---|---|---|`);
      contactsList.forEach((c, idx) => {
        if (typeof c === 'object') {
          const r = cleanText(c.role, idx === 0 ? 'Commercial Director' : (idx === 1 ? 'Head of Operations' : 'Framework Lead'));
          const n = cleanText(c.name, `${r} (Bid Owner)`);
          const conf = cleanText(c.confidence, 'Role-Based Inference — Confirm on LinkedIn before outreach');
          const resp = cleanText(c.responsibility, 'Accountable for delivery milestones, resource mobilization, and supplier margin.');
          const query = conf.toLowerCase().includes('verified') && n && !n.includes('(') ? `${n} ${s.name}` : `${r} ${s.name}`;
          const lnUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`;
          mdLines.push(`| ${r} | ${n} | ${conf} | ${resp} | [Find on LinkedIn](${lnUrl}) |`);
        } else {
          const lnUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(String(c) + ' ' + s.name)}`;
          mdLines.push(`| ${c} | Commercial Lead | Role-Based Inference | Delivery Oversight | [Find on LinkedIn](${lnUrl}) |`);
        }
      });
      mdLines.push('');
    }
    if (targetContacts.finding_tip) {
      mdLines.push(`**Finding Tip:** ${cleanText(targetContacts.finding_tip, 'Search LinkedIn for Commercial Director or Framework Lead at this company.')}\n`);
    }

    const waysIn = pb.ways_in || [];
    mdLines.push(`## 6. Ways In (Matched to Our Actual Services)\n*Directive: Select ONE or TWO angles below; do not pitch all angles at once.*\n`);
    if (Array.isArray(waysIn) && waysIn.length) {
      waysIn.forEach((w, idx) => {
        mdLines.push(`### Angle ${w.angle_number || (idx + 1)}: ${cleanText(w.angle_title, 'Opportunity Angle')} (${cleanText(w.recommendation_badge, idx === 0 ? 'Recommended Primary Angle' : 'Alternative Angle')})`);
        mdLines.push(`- **Matched Genuine Service:** ${cleanText(w.matched_service, sellerServices[idx % sellerServices.length] || 'Public Sector Subcontracting & Surge Support')}`);
        mdLines.push(`- **Pitch Rationale:** ${cleanText(w.pitch_rationale || w.pitch, 'Offer immediate, vetted capacity to guarantee zero penalty slippage on early contract mobilization milestones.')}\n`);
      });
    }

    const scripts = pb.sales_scripts || {};
    mdLines.push(`## 7. Sales Scripts\n`);
    if (scripts.cold_email_v1) {
      mdLines.push(`### Cold Email (Delivery Risk Focus)\n**Subject:** ${cleanText(scripts.cold_email_v1.subject, `Delivery Assurance & Surge Support: ${a.tender_title || 'Public Contract'}`)}\n\n${cleanText(scripts.cold_email_v1.body, 'I am reaching out regarding your recent contract award to offer specialized delivery and surge capacity.')}\n`);
    } else if (pb.personalized_cold_email) {
      mdLines.push(`### Cold Email Template\n${pb.personalized_cold_email}\n`);
    }
    if (scripts.cold_email_v2) {
      mdLines.push(`### Cold Email (Capacity & Surge Focus)\n**Subject:** ${cleanText(scripts.cold_email_v2.subject, `Capacity & Surge Resourcing: ${a.tender_title || 'Contract Mobilization'}`)}\n\n${cleanText(scripts.cold_email_v2.body, 'Congratulations on the contract win. We provide pre-cleared specialist delivery support.')}\n`);
    }
    if (scripts.linkedin_note) {
      mdLines.push(`### LinkedIn Connection Note (<300 chars)\n${cleanText(scripts.linkedin_note, `Noticed your contract win with ${a.authority_name || 'the public sector'}. Would be great to connect on delivery surge capacity.`)}\n`);
    }
    if (scripts.linkedin_followup) {
      mdLines.push(`### LinkedIn Follow-up Note\n${cleanText(scripts.linkedin_followup, 'Thanks for connecting. Wanted to briefly check if you need subcontractor staffing for upcoming framework milestones.')}\n`);
    }
    if (scripts.cold_call) {
      mdLines.push(`### Cold Call Phone Opener\n${cleanText(scripts.cold_call.opening, `Hello, I'm reaching out regarding your recent contract win with ${a.authority_name || 'the public sector'} to discuss delivery surge resourcing.`)}\n`);
      if (scripts.cold_call.discovery_questions && Array.isArray(scripts.cold_call.discovery_questions)) {
        mdLines.push(`### Discovery Questions:\n` + scripts.cold_call.discovery_questions.map(q => `- ${cleanText(q, 'How are you approaching initial delivery ramp-up?')}`).join('\n') + '\n');
      }
      if (scripts.cold_call.voicemail) {
        mdLines.push(`### Voicemail Script (25s):\n${cleanText(scripts.cold_call.voicemail, `Hi, reaching out regarding your ${a.tender_title || 'recent contract award'}. We provide pre-cleared surge delivery support.`)}\n`);
      }
    }
    if (scripts.meeting_agenda && Array.isArray(scripts.meeting_agenda)) {
      mdLines.push(`### 20-Minute Discovery Call Agenda:\n` + scripts.meeting_agenda.map((item, i) => `${i + 1}. ${cleanText(item, 'Operational Alignment')}`).join('\n') + '\n');
    }

    const objections = pb.objection_handling || [];
    mdLines.push(`## 8. Objection Handling Guide\n`);
    if (Array.isArray(objections) && objections.length) {
      mdLines.push(`| Plausible Objection | Likely Internal Context | Winning Conversational Pivot |`);
      mdLines.push(`|---|---|---|`);
      objections.forEach(obj => {
        if (typeof obj === 'object') {
          const o = cleanText(obj.objection, 'We already have internal delivery capacity');
          const ctx = cleanText(obj.likely_context || obj.likely_meaning, 'Internal resource contention during initial mobilization');
          const win = cleanText(obj.winning_response, 'Completely understand. We act strictly as an on-demand surge partner for peak milestone crunches.');
          mdLines.push(`| **"${o}"** | ${ctx} | ${win} |`);
        } else {
          mdLines.push(`| ${obj} | Context | Response |`);
        }
      });
      mdLines.push('');
    }

    const cadence = pb.outreach_cadence || pb.outreach_followup_plan || [];
    mdLines.push(`## 9. Outreach Cadence\n`);
    if (Array.isArray(cadence) && cadence.length) {
      cadence.forEach(c => {
        if (typeof c === 'object') {
          mdLines.push(`- **${cleanText(c.day, 'Day 1')}:** [${cleanText(c.channel, 'Email')}] ${cleanText(c.action, 'Execute outreach step')}`);
        } else {
          mdLines.push(`- ${c}`);
        }
      });
      mdLines.push('');
    }

    const sources = pb.sources || pb.sources_and_evidence || {};
    mdLines.push(`## 10. Traceable Sources & Verification Ledger\n`);
    if (sources.verified_facts && Array.isArray(sources.verified_facts)) {
      mdLines.push(`### Verified Facts:\n` + sources.verified_facts.map(f => `- [VERIFIED] ${cleanText(f, 'Official notice record verified')}`).join('\n') + '\n');
    }
    if (sources.inferences && Array.isArray(sources.inferences)) {
      mdLines.push(`### Inferences & Strategic Hypotheses:\n` + sources.inferences.map(i => `- [INFERENCE] ${cleanText(i, 'Operational delivery pressure inferred from contract scope')}`).join('\n') + '\n');
    }
    if (sources.data_inconsistencies && Array.isArray(sources.data_inconsistencies)) {
      mdLines.push(`### Internal Data Inconsistencies:\n` + sources.data_inconsistencies.map(d => `- [INTERNAL NOTE] ${cleanText(d, 'Source data reconciled')}`).join('\n') + '\n');
    }

    const fullMarkdownText = mdLines.join('\n');
    window._currentBDPlaybook = {
      companyName: s.name || 'Target_Company',
      contractTitle: a.tender_title || '',
      authority: a.authority_name || '',
      markdown: fullMarkdownText,
      json: pb,
      score: score
    };

    // UI Render Helpers
    const renderBattlecardHtml = () => {
      const cards = Array.isArray(battlecard) ? battlecard : [battlecard];
      return `
        <div style="overflow-x:auto; border-radius:10px; border:1px solid #e2e8f0; background:#ffffff;">
          <table style="width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;">
            <thead>
              <tr style="background:#f1f5f9; border-bottom:2px solid #cbd5e1; color:#334155; font-weight:800; font-size:11px; text-transform:uppercase; letter-spacing:0.04em;">
                <th style="padding:10px 14px;">Contract Scope &amp; Title</th>
                <th style="padding:10px 14px;">Authority</th>
                <th style="padding:10px 14px;">Value</th>
                <th style="padding:10px 14px;">Timeline &amp; Dates</th>
                <th style="padding:10px 14px;">Procurement Route</th>
                <th style="padding:10px 14px;">Competition Level</th>
              </tr>
            </thead>
            <tbody>
              ${cards.map((c, i) => `
                <tr style="border-bottom:1px solid #f1f5f9; background:${i % 2 === 0 ? '#ffffff' : '#fafafa'};">
                  <td style="padding:12px 14px; font-weight:700; color:#0f172a; max-width:260px;">
                    <div>${esc(cleanText(c.contract_title || c.tender_title || a.tender_title, 'Public Sector Award'))}</div>
                    ${c.scope ? `<div style="font-size:11.5px; font-weight:normal; color:#64748b; margin-top:4px; line-height:1.4;">${esc(cleanText(c.scope, 'Full lifecycle implementation and managed delivery.'))}</div>` : ''}
                  </td>
                  <td style="padding:12px 14px; color:#334155; font-weight:600;">${esc(cleanText(c.contracting_authority || c.authority || a.authority_name, 'UK Authority'))}</td>
                  <td style="padding:12px 14px; font-weight:800; color:#059669; font-family:monospace; font-size:13px;">${esc(cleanText(c.contract_value, formatCurrencyVal(a.contract_value)))}</td>
                  <td style="padding:12px 14px; color:#475569; font-size:12px;">${esc(cleanText(c.dates, (a.date_signed ? `${a.date_signed} (${a.contract_duration || '24-36m'})` : 'Active Framework Period')))}</td>
                  <td style="padding:12px 14px; color:#475569;"><span style="background:#e0f2fe; color:#0369a1; padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700;">${esc(cleanText(c.procurement_route || a.procurement_type, 'Open competition'))}</span></td>
                  <td style="padding:12px 14px; color:#64748b; font-size:11.5px; line-height:1.4;">${esc(cleanText(c.competition_level, 'Open tender competition (estimated 3-6 bidders)'))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    };

    const renderContactsHtml = () => {
      const contacts = targetContacts.contacts || pb.target_decision_makers || [];
      const tip = cleanText(targetContacts.finding_tip, "Search LinkedIn for current Commercial, Bid, or Delivery Directors at this company. Check public procurement transparency portals for named contract officers.");
      return `
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 14px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>👤 Target Decision Makers &amp; Buyer Personas</span>
          </h4>
          <div style="overflow-x:auto; margin-bottom:16px;">
            <table style="width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;">
              <thead>
                <tr style="background:#f8fafc; border-bottom:1px solid #e2e8f0; color:#475569; font-weight:800; font-size:11px; text-transform:uppercase;">
                  <th style="padding:8px 12px;">Target Role</th>
                  <th style="padding:8px 12px;">Name / Designation</th>
                  <th style="padding:8px 12px;">Confidence Rating</th>
                  <th style="padding:8px 12px;">Why They Own Delivery / Budget</th>
                  <th style="padding:8px 12px; text-align:center;">LinkedIn Action</th>
                </tr>
              </thead>
              <tbody>
                ${Array.isArray(contacts) && contacts.length ? contacts.map((c, idx) => {
                  const isObj = typeof c === 'object';
                  const defaultRoles = ['Commercial Director', 'Head of Programme Delivery', 'Procurement & Subcontracting Lead'];
                  const role = cleanText(isObj ? c.role : String(c), defaultRoles[idx % defaultRoles.length]);
                  const name = cleanText(isObj ? c.name : '', `${role} (Bid Lead)`);
                  const conf = cleanText(isObj ? c.confidence : '', 'Role-Based Inference — Confirm on LinkedIn before outreach');
                  const resp = cleanText(isObj ? c.responsibility : '', 'Accountable for delivery milestones, resource mobilization, and supplier margin.');
                  const isVerified = conf.toLowerCase().includes('verified');
                  const isHigh = conf.toLowerCase().includes('high');
                  const badgeColor = isVerified ? '#15803d' : (isHigh ? '#2563eb' : '#d97706');
                  const badgeBg = isVerified ? '#dcfce7' : (isHigh ? '#dbeafe' : '#fef3c7');
                  const searchKeyword = isVerified && name && !name.includes('(') ? `${name} ${s.name}` : `${role} ${s.name}`;
                  const linkedinUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(searchKeyword)}`;
                  return `
                    <tr style="border-bottom:1px solid #f1f5f9;">
                      <td style="padding:10px 12px; font-weight:700; color:#0f172a;">${esc(role)}</td>
                      <td style="padding:10px 12px; color:#334155;">${esc(name)}</td>
                      <td style="padding:10px 12px;"><span style="background:${badgeBg}; color:${badgeColor}; padding:3px 8px; border-radius:12px; font-size:10.5px; font-weight:800;">${esc(conf)}</span></td>
                      <td style="padding:10px 12px; color:#475569; line-height:1.4;">${esc(resp)}</td>
                      <td style="padding:10px 12px; text-align:center; white-space:nowrap;">
                        <a href="${esc(linkedinUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:5px; padding:4px 9px; background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; border-radius:6px; font-size:11px; font-weight:700; text-decoration:none;" title="Find ${esc(role)} at ${esc(s.name)} on LinkedIn">
                          <span>💼</span> Find on LinkedIn ↗
                        </a>
                      </td>
                    </tr>
                  `;
                }).join('') : '<tr><td colspan="5" style="padding:12px; color:#64748b;">No contacts structured.</td></tr>'}
              </tbody>
            </table>
          </div>
          <div style="background:#eff6ff; border-left:4px solid #3b82f6; border-radius:0 8px 8px 0; padding:12px 16px; font-size:12.5px; color:#1e40af; line-height:1.5;">
            <strong>💡 Tip to Pinpoint the Actual Bid/Delivery Owner:</strong> ${esc(tip)}
          </div>
        </div>
      `;
    };

    const renderWaysInHtml = () => {
      const items = pb.ways_in || [];
      if (!Array.isArray(items) || !items.length) {
        return `
          <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:18px;">
            <h4 style="margin:0 0 8px; font-size:14px; font-weight:800; color:#4c1d95;">🚀 Recommended Sales Opportunity</h4>
            <div style="font-size:13px; line-height:1.6; color:#334155;">${esc(cleanText(pb.recommended_sales_opportunity, 'Position our pre-cleared specialists to fulfill surge capacity requirements.'))}</div>
          </div>
        `;
      }
      return `
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
            <h4 style="margin:0; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
              <span>🎯 Ways In: Honest Differentiated Angles</span>
            </h4>
            <span style="background:#fef3c7; color:#92400e; border:1px solid #fde68a; padding:4px 10px; border-radius:12px; font-size:11px; font-weight:800;">
              👉 Sales Directive: Select ONE or TWO angles below; do NOT pitch all at once
            </span>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:14px;">
            ${items.map((w, idx) => {
              const isRec = (w.recommendation_badge || '').toLowerCase().includes('primary') || idx === 0;
              const badgeBg = isRec ? '#ede9fe' : '#f1f5f9';
              const badgeColor = isRec ? '#6d28d9' : '#475569';
              const title = cleanText(w.angle_title, `Delivery Angle ${idx + 1}`);
              const svc = cleanText(w.matched_service, sellerServices[idx % sellerServices.length] || 'Public Sector Subcontracting Support');
              const rationale = cleanText(w.pitch_rationale || w.pitch, 'Position our certified team to alleviate surge delivery hurdles.');
              return `
                <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:space-between; position:relative;">
                  <div>
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:8px;">
                      <div style="font-size:13.5px; font-weight:800; color:#0f172a;">${idx + 1}. ${esc(title)}</div>
                      <span style="background:${badgeBg}; color:${badgeColor}; font-size:10px; font-weight:800; padding:2px 8px; border-radius:10px; white-space:nowrap;">${esc(w.recommendation_badge || (isRec ? 'Primary Angle' : 'Alternative Angle'))}</span>
                    </div>
                    <div style="display:inline-block; background:#e0e7ff; color:#3730a3; font-size:11px; font-weight:700; padding:2px 8px; border-radius:6px; margin-bottom:10px;">
                      💼 Genuine Service: ${esc(svc)}
                    </div>
                    <p style="margin:0; font-size:12.5px; line-height:1.55; color:#334155;">${esc(rationale)}</p>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    };

    const renderSalesScriptsHtml = () => {
      const email1 = scripts.cold_email_v1 || (pb.personalized_cold_email ? { subject: `Delivery Assurance & Surge Support: ${a.tender_title || 'Public Contract'}`, body: pb.personalized_cold_email } : null);
      const email2 = scripts.cold_email_v2;
      const ln = scripts.linkedin_note || pb.linkedin_message;
      const lnFollow = scripts.linkedin_followup;
      const cc = scripts.cold_call || (pb.cold_call_script ? { opening: pb.cold_call_script, discovery_questions: pb.discovery_questions } : null);
      const agenda = scripts.meeting_agenda;

      return `
        <div style="background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:20px; box-shadow:0 2px 6px rgba(0,0,0,0.03);">
          <h4 style="margin:0 0 16px; font-size:15px; font-weight:800; color:#1e3a8a; display:flex; align-items:center; gap:8px;">
            <span>💬 Complete Sales Scripts &amp; Conversation Suite</span>
          </h4>

          <div style="display:grid; grid-template-columns:1fr; gap:18px;">
            <!-- Cold Email V1 -->
            ${email1 ? `
              <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                  <div style="font-size:13px; font-weight:800; color:#1e3a8a; display:flex; align-items:center; gap:6px;">
                    <span>✉️ Cold Email Option 1 (Delivery Risk Focus)</span>
                  </div>
                  <button type="button" class="btn" style="background:#2563eb; color:#fff; font-size:11px; padding:5px 12px; font-weight:700; border-radius:6px; border:none; cursor:pointer;" onclick="navigator.clipboard.writeText(document.getElementById('emailV1ContentText').innerText).then(() => window.showToast &amp;&amp; window.showToast('Cold Email v1 copied!'))">Copy Email 1</button>
                </div>
                <div id="emailV1ContentText" style="font-size:12.5px; line-height:1.6; color:#1e293b; white-space:pre-wrap; background:#ffffff; padding:14px; border-radius:8px; border:1px solid #e2e8f0; font-family:sans-serif;"><strong>Subject: ${esc(cleanText(email1.subject, `Delivery Assurance & Surge Support: ${a.tender_title || 'Public Contract'}`))}</strong>\n\n${esc(cleanText(email1.body || email1, 'I am reaching out regarding your recent contract award to offer specialized delivery and surge capacity.'))}</div>
              </div>
            ` : ''}

            <!-- Cold Email V2 -->
            ${email2 ? `
              <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                  <div style="font-size:13px; font-weight:800; color:#0369a1; display:flex; align-items:center; gap:6px;">
                    <span>✉️ Cold Email Option 2 (Capacity &amp; Acceleration Focus)</span>
                  </div>
                  <button type="button" class="btn" style="background:#0284c7; color:#fff; font-size:11px; padding:5px 12px; font-weight:700; border-radius:6px; border:none; cursor:pointer;" onclick="navigator.clipboard.writeText(document.getElementById('emailV2ContentText').innerText).then(() => window.showToast &amp;&amp; window.showToast('Cold Email v2 copied!'))">Copy Email 2</button>
                </div>
                <div id="emailV2ContentText" style="font-size:12.5px; line-height:1.6; color:#1e293b; white-space:pre-wrap; background:#ffffff; padding:14px; border-radius:8px; border:1px solid #e2e8f0; font-family:sans-serif;"><strong>Subject: ${esc(cleanText(email2.subject, `Capacity Support: ${a.tender_title || 'Contract Delivery'}`))}</strong>\n\n${esc(cleanText(email2.body || email2, 'Congratulations on the contract win. We provide pre-cleared specialist delivery support.'))}</div>
              </div>
            ` : ''}

            <!-- LinkedIn Suite -->
            ${ln ? `
              <div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:10px; padding:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                  <div style="font-size:13px; font-weight:800; color:#0369a1; display:flex; align-items:center; gap:6px;">
                    <span>💼 LinkedIn Connection Note (&lt;300 chars) &amp; Follow-up</span>
                  </div>
                  <button type="button" class="btn" style="background:#0284c7; color:#fff; font-size:11px; padding:5px 12px; font-weight:700; border-radius:6px; border:none; cursor:pointer;" onclick="navigator.clipboard.writeText(document.getElementById('lnNoteText').innerText).then(() => window.showToast &amp;&amp; window.showToast('LinkedIn Note copied!'))">Copy LinkedIn Note</button>
                </div>
                <div id="lnNoteText" style="font-size:12.5px; line-height:1.6; color:#0c4a6e; white-space:pre-wrap; background:#ffffff; padding:12px; border-radius:8px; border:1px solid #bae6fd; margin-bottom:10px;">${esc(cleanText(ln, `Saw your contract win with ${a.authority_name || 'the public sector'}. Would be great to connect on delivery surge capacity.`))}</div>
                ${lnFollow ? `
                  <div style="font-size:12px; font-weight:700; color:#0369a1; margin-bottom:6px;">Follow-up Message (After Connection Accepted):</div>
                  <div style="font-size:12.5px; line-height:1.6; color:#0c4a6e; white-space:pre-wrap; background:#ffffff; padding:12px; border-radius:8px; border:1px solid #bae6fd;">${esc(cleanText(lnFollow, 'Thanks for connecting. Wanted to briefly check if you need subcontractor staffing for upcoming framework milestones.'))}</div>
                ` : ''}
              </div>
            ` : ''}

            <!-- Cold Call Phone Script & Voicemail -->
            ${cc ? `
              <div style="background:#faf5ff; border:1px solid #e9d5ff; border-radius:10px; padding:16px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                  <div style="font-size:13px; font-weight:800; color:#6b21a8; display:flex; align-items:center; gap:6px;">
                    <span>📞 Cold Call Opener &amp; Voicemail Script</span>
                  </div>
                  <button type="button" class="btn" style="background:#7c3aed; color:#fff; font-size:11px; padding:5px 12px; font-weight:700; border-radius:6px; border:none; cursor:pointer;" onclick="navigator.clipboard.writeText(document.getElementById('coldCallText').innerText).then(() => window.showToast &amp;&amp; window.showToast('Phone script copied!'))">Copy Phone Script</button>
                </div>
                <div id="coldCallText" style="font-size:12.5px; line-height:1.6; color:#3b0764; background:#ffffff; padding:14px; border-radius:8px; border:1px solid #e9d5ff;">
                  <strong>Direct Opener:</strong>
                  <div style="margin:4px 0 12px; white-space:pre-wrap;">${esc(cleanText(cc.opening || pb.cold_call_script, `Hello, I'm reaching out regarding your recent contract win with ${a.authority_name || 'the public sector'} to discuss delivery surge resourcing.`))}</div>
                  ${cc.discovery_questions && Array.isArray(cc.discovery_questions) ? `
                    <strong>Key Discovery Questions (Open-Ended):</strong>
                    <ul style="margin:6px 0 12px 18px; padding:0;">
                      ${cc.discovery_questions.map(q => `<li style="margin-bottom:4px;">${esc(cleanText(q, 'How are you approaching initial delivery ramp-up?'))}</li>`).join('')}
                    </ul>
                  ` : ''}
                  ${cc.voicemail ? `
                    <strong>Crisp 25-Second Voicemail Script:</strong>
                    <div style="margin-top:4px; font-style:italic; background:#f5f3ff; padding:10px; border-radius:6px; border-left:3px solid #7c3aed;">${esc(cleanText(cc.voicemail, `Hi, reaching out regarding your ${a.tender_title || 'recent contract award'}. We provide pre-cleared surge delivery support.`))}</div>
                  ` : ''}
                </div>
              </div>
            ` : ''}

            <!-- Meeting Agenda -->
            ${agenda && Array.isArray(agenda) ? `
              <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:10px; padding:16px;">
                <div style="font-size:13px; font-weight:800; color:#166534; margin-bottom:8px;">🗓️ Proposed 20-Minute Introductory Discovery Agenda</div>
                <ol style="margin:0 0 0 20px; padding:0; font-size:12.5px; color:#14532d; line-height:1.6;">
                  ${agenda.map(pt => `<li style="margin-bottom:4px;">${esc(cleanText(pt, 'Operational Alignment & Scope Overview'))}</li>`).join('')}
                </ol>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    };

    const renderObjectionsHtml = () => {
      const list = pb.objection_handling || [];
      if (!Array.isArray(list) || !list.length) {
        return `
          <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:18px;">
            <h4 style="margin:0 0 8px; font-size:14px; font-weight:800; color:#4c1d95;">🛡️ Objection Handling Guide</h4>
            <div>${renderList(list)}</div>
          </div>
        `;
      }
      return `
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 14px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>🛡️ Objection Handling Table (Prospect-Specific Context)</span>
          </h4>
          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;">
              <thead>
                <tr style="background:#f8fafc; border-bottom:1px solid #cbd5e1; color:#475569; font-weight:800; font-size:11px; text-transform:uppercase;">
                  <th style="padding:10px 14px; width:28%;">Plausible Objection</th>
                  <th style="padding:10px 14px; width:32%;">Likely Internal Context</th>
                  <th style="padding:10px 14px; width:40%;">Winning Conversational Pivot</th>
                </tr>
              </thead>
              <tbody>
                ${list.map(obj => {
                  const isObj = typeof obj === 'object';
                  const title = cleanText(isObj ? obj.objection : String(obj), 'We already have internal capacity for this contract');
                  const ctx = cleanText(isObj ? (obj.likely_context || obj.likely_meaning) : '', 'Internal resource contention during initial mobilization');
                  const win = cleanText(isObj ? obj.winning_response : '', 'Completely understand. We act strictly as an on-demand surge partner for peak milestone crunches.');
                  return `
                    <tr style="border-bottom:1px solid #f1f5f9; vertical-align:top;">
                      <td style="padding:12px 14px; font-weight:800; color:#991b1b; line-height:1.4;">"${esc(title)}"</td>
                      <td style="padding:12px 14px; color:#475569; line-height:1.5;">${esc(ctx)}</td>
                      <td style="padding:12px 14px; color:#065f46; background:#f0fdf4; font-weight:600; line-height:1.5; border-radius:6px;">${esc(win)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    };

    const renderCadenceHtml = () => {
      const list = pb.outreach_cadence || pb.outreach_followup_plan || [];
      return `
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 14px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>📅 Multi-Channel Day-by-Day Cadence Plan</span>
          </h4>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:12px;">
            ${Array.isArray(list) ? list.map((c, i) => {
              const isObj = typeof c === 'object';
              const day = cleanText(isObj ? c.day : '', `Day ${i === 0 ? '1' : i * 3}`);
              const chan = cleanText(isObj ? c.channel : '', 'Email');
              const act = cleanText(isObj ? c.action : String(c), 'Execute outreach touchpoint.');
              return `
                <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <strong style="color:#7c3aed; font-size:12px;">${esc(day)}</strong>
                    <span style="background:#ede9fe; color:#6d28d9; padding:2px 6px; border-radius:10px; font-size:10px; font-weight:800;">${esc(chan)}</span>
                  </div>
                  <div style="font-size:12px; color:#334155; line-height:1.4;">${esc(act)}</div>
                </div>
              `;
            }).join('') : renderList(list)}
          </div>
        </div>
      `;
    };

    const renderSourcesHtml = () => {
      const src = pb.sources || pb.sources_and_evidence || {};
      const verified = src.verified_facts || [];
      const inferences = src.inferences || [];
      const inconsistencies = src.data_inconsistencies || [];
      const links = src.links || [];

      return `
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 14px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>📌 Traceable Sources &amp; Verification Ledger</span>
          </h4>

          ${inconsistencies && inconsistencies.length ? `
            <div style="background:#fff1f2; border:1px solid #fecdd3; border-radius:8px; padding:14px; margin-bottom:16px;">
              <div style="font-size:12px; font-weight:800; color:#be123c; margin-bottom:6px;">⚠️ Internal Source Data Discrepancy Note:</div>
              <ul style="margin:0 0 0 18px; padding:0; font-size:12px; color:#9f1239; line-height:1.5;">
                ${inconsistencies.map(inc => `<li>${esc(cleanText(inc, 'Registry details reconciled against public transparency records.'))}</li>`).join('')}
              </ul>
            </div>
          ` : ''}

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px;">
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:14px;">
              <div style="font-size:12px; font-weight:800; color:#166534; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;">✅ Verified Facts (Named Sources)</div>
              <ul style="margin:0 0 0 18px; padding:0; font-size:12px; color:#14532d; line-height:1.55;">
                ${Array.isArray(verified) && verified.length ? verified.map(f => `<li style="margin-bottom:4px;">${esc(cleanText(f, 'Award notice and supplier registration verified on public procurement registers.'))}</li>`).join('') : '<li>Company registration & award dates verified against public registers.</li>'}
              </ul>
            </div>
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:14px;">
              <div style="font-size:12px; font-weight:800; color:#475569; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;">🔍 Strategic Inferences (Hypotheses)</div>
              <ul style="margin:0 0 0 18px; padding:0; font-size:12px; color:#334155; line-height:1.55;">
                ${Array.isArray(inferences) && inferences.length ? inferences.map(inf => `<li style="margin-bottom:4px;">${esc(cleanText(inf, 'Capacity constraints inferred from contract value and milestone duration.'))}</li>`).join('') : '<li>Capacity constraints inferred from win volume.</li>'}
              </ul>
            </div>
          </div>

          ${links && links.length ? `
            <div style="margin-top:14px; padding-top:12px; border-top:1px dashed #e2e8f0; display:flex; gap:12px; flex-wrap:wrap; align-items:center;">
              <span style="font-size:11px; font-weight:700; color:#64748b;">🔗 Linked Verification Sources:</span>
              ${links.map(l => `<a href="${esc(l.url || '#')}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px; color:#2563eb; text-decoration:underline; font-weight:600;">${esc(cleanText(l.title, 'Official Notice Link'))} ↗</a>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
    };

    const hasRegNumber = (s.company_number || regData.company_number) && !String(s.company_number || regData.company_number).toLowerCase().includes('not available') && !String(s.company_number || regData.company_number).toLowerCase().includes('n/a');
    const chNum = hasRegNumber ? (s.company_number || regData.company_number) : '';
    const chUrl = regData.profile_url || s.ch_profile_url || (chNum && !chNum.startsWith('CF') ? `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(chNum)}` : null);

    const _bc = supplierContactDisplays(s, { underline: true });
    const bannerEmailDisplay = _bc.email;
    const bannerPhoneDisplay = _bc.phone;
    const bannerWebsiteDisplay = _bc.website;
    const bannerLinkedinCompanyUrl = _bc.linkedinUrl;
    const bannerLinkedinPeopleUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(s.name)}`;

    const ringColor = score >= 80 ? "var(--bdx-green)" : (score >= 60 ? "#b45309" : "#b91c1c");
    const tile = (label, html) => `<div class="bdx-contact"><span>${label}</span>${html}</div>`;
    const tabs = [["1. Executive summary", "exec"], ["2. Why now", "why"], ["3. Who to contact", "who"], ["4. Outreach angle", "angle"]];
    const stack = (inner) => `<div style="display:flex; flex-direction:column; gap:20px;">${inner}</div>`;

    content.innerHTML = `
      <div class="bdx-card">
        <div class="bdx-hero">
          <div style="min-width:0;">
            <div class="bdx-eyebrow">Target prospect account</div>
            <h2 class="bdx-title">${esc(s.name)}</h2>
            <div class="bdx-chips">
              ${chNum ? `<span class="bdx-chip">${chUrl ? `<a href="${esc(chUrl)}" target="_blank" rel="noopener noreferrer">Reg #${esc(chNum)}</a>` : `Reg #${esc(chNum)}`}</span>` : ""}
              <span class="bdx-chip">${esc(cleanText(s.region, "UK"))}</span>
            </div>
            <div class="bdx-contacts">
              ${tile("Email", bannerEmailDisplay)}
              ${tile("Phone", bannerPhoneDisplay)}
              ${tile("Website", bannerWebsiteDisplay)}
              ${tile("LinkedIn", `<a href="${esc(bannerLinkedinCompanyUrl)}" target="_blank" rel="noopener noreferrer">Company</a> / <a href="${esc(bannerLinkedinPeopleUrl)}" target="_blank" rel="noopener noreferrer">Find people</a>`)}
            </div>
            <div class="bdx-facts">
              <div>Won contract: <strong>${esc(cleanText(a.tender_title, "Public Sector Contract"))}</strong> (${formatCurrencyVal(a.contract_value)})</div>
              <div>Authority: <strong>${esc(cleanText(a.authority_name, "UK Authority"))}</strong></div>
            </div>
          </div>
          <div class="bdx-side">
            <div class="bdx-ring" style="--p:${Math.max(0, Math.min(100, score))}; --c:${ringColor};"><div class="bdx-ring__in"><b>${score}</b><small>out of 100</small></div></div>
            <div class="bdx-side__label">Sales priority</div>
            <button type="button" class="bdx-btn bdx-btn--primary" data-bdx-draft>Draft outreach email</button>
            <button type="button" class="bdx-btn" onclick="window.downloadBDPlaybook('markdown')" title="Download full playbook as Markdown file (.md)">Download playbook (.md)</button>
          </div>
        </div>
        <div id="rawFullPlaybookText" style="display:none;">${esc(JSON.stringify(pb, null, 2))}</div>
        <div id="rawMarkdownPlaybookText" style="display:none;">${esc(fullMarkdownText)}</div>
      </div>

      <div class="bdx-tabs" role="tablist">
        ${tabs.map(([label, key], i) => `<button type="button" role="tab" class="bdx-tab" data-bdx-tab="${key}" aria-selected="${i === 0}">${label}</button>`).join("")}
      </div>

      <div class="bdx-panel is-active" data-bdx-panel="exec">
        ${stack(`
        <!-- 1. Executive Summary -->
        <div style="background:linear-gradient(135deg, #ffffff, #faf5ff); border:1px solid #e9d5ff; border-left:5px solid #7c3aed; border-radius:12px; padding:20px; box-shadow:0 2px 5px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 10px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>🎯 1. Executive Summary: Live Opportunity Driver</span>
          </h4>
          <p style="margin:0; font-size:13.5px; line-height:1.65; color:#1e1b4b; font-weight:500;">${esc(cleanText(pb.executive_summary, `${s.name || 'Target company'} recently secured ${a.tender_title || 'a major public sector contract'} (${formatCurrencyVal(a.contract_value)}), creating immediate requirements for delivery surge capacity and specialist subcontracting support.`))}</p>
        </div>

        <!-- 2. Who Is [Company] -->
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 12px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>🏢 2. Who Is ${esc(s.name)}</span>
          </h4>
          <p style="margin:0 0 14px; font-size:13px; line-height:1.6; color:#334155;">${esc(cleanText(who.narrative || pb.recent_contract_overview, `${s.name || 'The supplier'} is an established UK public sector enterprise delivering commercial and technical services under public framework agreements.`))}</p>
          
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px; margin-bottom:14px; display:flex; gap:16px; flex-wrap:wrap; font-size:12px;">
            <div><strong>Status:</strong> ${esc(cleanText(who.filings_summary && who.filings_summary.status, regData.status || 'Active'))}</div>
            <div><strong>Incorporated:</strong> ${esc(cleanText(who.filings_summary && who.filings_summary.incorporation_date, regData.incorporation_date || 'Established UK Entity'))}</div>
            <div><strong>SIC Code:</strong> ${esc(cleanText(who.filings_summary && who.filings_summary.sic_code, (regData.sic_codes && regData.sic_codes[0]) || '62020 - Information technology consultancy activities / Business Services'))}</div>
            <div><strong>Entity Size:</strong> ${esc(cleanText(who.filings_summary && who.filings_summary.entity_size, s.sme_status || 'Non-SME'))}</div>
          </div>

          ${who.signals && Array.isArray(who.signals) && who.signals.length ? `
            <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:14px;">
              <div style="font-size:12px; font-weight:800; color:#92400e; margin-bottom:6px;">⚡ Real Unforced Operational Signals (Genuine Need):</div>
              <ul style="margin:0 0 0 18px; padding:0; font-size:12.5px; color:#78350f; line-height:1.55;">
                ${who.signals.map(sig => `<li>${esc(cleanText(sig, 'Immediate delivery mobilization pressure under recent contract award.'))}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
        </div>

        <!-- 3. Contract Battlecard -->
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 14px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>📜 3. Won Contract Battlecard</span>
          </h4>
          ${renderBattlecardHtml()}
        </div>

        `)}
      </div>
      <div class="bdx-panel" data-bdx-panel="why">
        ${stack(`
        <!-- 4. Why Now: Context & Delivery Risks -->
        <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);">
          <h4 style="margin:0 0 12px; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;">
            <span>⏳ 4. Why Now: Macro Context &amp; Delivery Risks</span>
          </h4>
          <p style="margin:0 0 14px; font-size:13px; line-height:1.6; color:#334155;">${esc(cleanText(whyNow.narrative || pb.why_opportunity, 'Contract mobilisation creates an immediate operational requirement for subcontracting, delivery surge capacity, and SLA compliance assurance.'))}</p>
          
          ${whyNow.delivery_risks && Array.isArray(whyNow.delivery_risks) && whyNow.delivery_risks.length ? `
            <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:14px;">
              <div style="font-size:12px; font-weight:800; color:#991b1b; margin-bottom:6px;">⚠️ Primary Operational Delivery Risks:</div>
              <ul style="margin:0 0 0 18px; padding:0; font-size:12.5px; color:#7f1d1d; line-height:1.55;">
                ${whyNow.delivery_risks.map(r => `<li>${esc(cleanText(r, 'Early milestone ramp-up risk'))}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
        </div>

        `)}
      </div>
      <div class="bdx-panel" data-bdx-panel="who">
        ${stack(`
          ${renderContactsHtml()}
          ${renderWaysInHtml()}
        `)}
      </div>
      <div class="bdx-panel" data-bdx-panel="angle">
        ${stack(`
          ${renderSalesScriptsHtml()}
          ${renderObjectionsHtml()}
          ${renderCadenceHtml()}
          ${renderSourcesHtml()}
        `)}
      </div>
    `;

    const showTab = (key) => {
      content.querySelectorAll("[data-bdx-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.bdxTab === key)));
      content.querySelectorAll("[data-bdx-panel]").forEach((p) => p.classList.toggle("is-active", p.dataset.bdxPanel === key));
    };
    content.querySelectorAll("[data-bdx-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.bdxTab)));
    const draftBtn = content.querySelector("[data-bdx-draft]");
    if (draftBtn) draftBtn.addEventListener("click", () => {
      showTab("angle");
      const target = content.querySelector("#emailV1ContentText");
      (target ? target.parentElement : content.querySelector('[data-bdx-panel="angle"]')).scrollIntoView({ behavior: "smooth", block: "start" });
    });
  } catch (err) {
    content.innerHTML = `<div style="padding: 24px; text-align: center; color: #ef4444; font-size: 13px;">Failed to generate BD Playbook: ${esc(err.message)}</div>`;
  }
}

function closeBDPlaybookModal() {
  const modal = document.getElementById("bdPlaybookModal");
  if (modal) modal.classList.add("hidden");
}

function downloadBDPlaybook(format = 'markdown') {
  try {
    const data = window._currentBDPlaybook || {};
    const companyClean = (data.companyName || 'Target_Company').replace(/[^a-zA-Z0-9_-]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10);
    let content = '';
    let filename = '';
    let mimeType = '';

    if (format === 'markdown' || format === 'md') {
      content = data.markdown || (document.getElementById('rawMarkdownPlaybookText') ? document.getElementById('rawMarkdownPlaybookText').innerText : '');
      filename = `BD_Playbook_${companyClean}_${dateStr}.md`;
      mimeType = 'text/markdown;charset=utf-8';
    } else if (format === 'json') {
      content = data.json ? JSON.stringify(data.json, null, 2) : (document.getElementById('rawFullPlaybookText') ? document.getElementById('rawFullPlaybookText').innerText : '{}');
      filename = `BD_Playbook_${companyClean}_${dateStr}.json`;
      mimeType = 'application/json;charset=utf-8';
    } else if (format === 'html') {
      const modalBody = document.getElementById('bdPlaybookContent');
      let exportHtml = '';
      if (modalBody) {
        const clone = modalBody.cloneNode(true);
        const btns = clone.querySelectorAll('button');
        btns.forEach(b => b.remove());
        exportHtml = clone.innerHTML;
      }
      content = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>BD Playbook - ${data.companyName || 'Prospect Account'}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      margin: 0;
      padding: 32px;
      background: #f8fafc;
      color: #0f172a;
      line-height: 1.5;
    }
    .container {
      max-width: 1040px;
      margin: 0 auto;
      background: #ffffff;
      padding: 32px;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 12px rgba(0,0,0,0.05);
    }
    h1, h2, h3, h4 { color: #0f172a; margin-top: 0; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
    th, td { border: 1px solid #e2e8f0; padding: 10px 12px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; color: #334155; }
    tr:nth-child(even) td { background: #fafafa; }
    @media print {
      body { padding: 0; background: #fff; }
      .container { border: none; box-shadow: none; padding: 0; width: 100%; max-width: 100%; }
      button { display: none !important; }
      @page { margin: 1.5cm; }
    }
  </style>
</head>
<body>
  <div class="container">
    ${exportHtml}
  </div>
</body>
</html>`;
      filename = `BD_Playbook_${companyClean}_${dateStr}.html`;
      mimeType = 'text/html;charset=utf-8';
    }

    if (!content) {
      if (window.showToast) window.showToast('No playbook content available to download.', 'error');
      return;
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (window.showToast) {
      window.showToast(`Downloaded ${filename} successfully!`);
    }
  } catch (err) {
    console.error('Error in downloadBDPlaybook:', err);
    if (window.showToast) window.showToast('Download error: ' + err.message, 'error');
  }
}

function printBDPlaybook() {
  try {
    const modalBody = document.getElementById('bdPlaybookContent');
    if (!modalBody) return;
    const data = window._currentBDPlaybook || {};
    const printWin = window.open('', '_blank');
    if (!printWin) {
      if (window.showToast) window.showToast('Popup blocked. Please allow popups to print/export PDF.', 'warning');
      return;
    }
    const clone = modalBody.cloneNode(true);
    const btns = clone.querySelectorAll('button');
    btns.forEach(b => b.remove());

    printWin.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>BD Playbook - ${data.companyName || 'Prospect Account'}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      margin: 0;
      padding: 24px;
      color: #0f172a;
      line-height: 1.5;
    }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; }
    button { display: none !important; }
    @media print {
      body { padding: 0; }
      @page { margin: 1.2cm; }
    }
  </style>
</head>
<body>
  ${clone.innerHTML}
</body>
</html>`);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 400);
  } catch (err) {
    console.error('Error in printBDPlaybook:', err);
    if (window.showToast) window.showToast('Print error: ' + err.message, 'error');
  }
}

window.showBDPlaybookModal = showBDPlaybookModal;
window.closeBDPlaybookModal = closeBDPlaybookModal;
window.downloadBDPlaybook = downloadBDPlaybook;
window.printBDPlaybook = printBDPlaybook;
window.showSupplierSummaryModal = showSupplierSummaryModal;
window.closeSupplierSummaryModal = closeSupplierSummaryModal;

function initSupplierIntelligenceEvents() {
  window.loadSupplierDetail = loadSupplierDetail;
  window.openSupplierIntelligenceModal = openSupplierIntelligenceModal;
  window.closeSupplierIntelligenceModal = closeSupplierIntelligenceModal;
  window.showSupplierSummaryModal = showSupplierSummaryModal;
  window.closeSupplierSummaryModal = closeSupplierSummaryModal;
  window.showBDPlaybookModal = showBDPlaybookModal;
  window.closeBDPlaybookModal = closeBDPlaybookModal;
  window.downloadBDPlaybook = downloadBDPlaybook;
  window.printBDPlaybook = printBDPlaybook;
  window.toggleSupplierIntelExpand = toggleSupplierIntelExpand;
  window.syncContractsFinderAwards = syncContractsFinderAwards;
  window.goToSupplierPage = goToSupplierPage;
  window.changeSupplierPerPage = changeSupplierPerPage;

  $("btnSupplierIntelligence")?.addEventListener("click", () => openSupplierIntelligenceModal(""));
  $("supplierIntelClose")?.addEventListener("click", closeSupplierIntelligenceModal);
  const btnExpand = $("btnSupplierIntelExpand");
  if (btnExpand) {
    btnExpand.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleSupplierIntelExpand();
    };
  }

  const selDate = $("selSupplierDateRange");
  const sliderDate = $("rngSupplierDateSlider");
  const labelDate = $("lblDateSliderVal");
  const presetMap = {
    0: { preset: "all", text: "All Time" },
    1: { preset: "1y", text: "Last 1 Year" },
    2: { preset: "2y", text: "Last 2 Years" },
    3: { preset: "3y", text: "Last 3 Years" },
    4: { preset: "4y", text: "Last 4 Years" },
    5: { preset: "5y", text: "Last 5 Years" },
  };

  const updateSupplierFilterVisuals = () => {
    const btnSme = $("btnFilterSmeOnly");
    if (btnSme) {
      btnSme.classList.toggle("pill--active", _currentSupplierFilterSme);
      btnSme.classList.toggle("active", _currentSupplierFilterSme);
    }
    const btnVcse = $("btnFilterVcseOnly");
    if (btnVcse) {
      btnVcse.classList.toggle("pill--active", _currentSupplierFilterVcse);
      btnVcse.classList.toggle("active", _currentSupplierFilterVcse);
    }
    if (labelDate) {
      const isDateActive = _currentSupplierDateRange !== "all";
      labelDate.classList.toggle("lbl-date-slider-active", isDateActive);
    }
  };

  if (sliderDate) {
    sliderDate.addEventListener("input", (e) => {
      const val = parseInt(e.target.value, 10) || 0;
      const info = presetMap[val] || presetMap[0];

      if (labelDate) labelDate.textContent = info.text;
      _currentSupplierDateRange = info.preset;
      if (selDate) selDate.value = info.preset;
      updateSupplierFilterVisuals();
      _supplierPage = 1;
      fetchAndRenderSuppliersList($("txtSupplierSearch")?.value || "");
      if (_selectedSupplierId) {
        loadSupplierDetail(_selectedSupplierId);
      }
    });
  }

  if (selDate) {
    selDate.addEventListener("change", (e) => {
      _currentSupplierDateRange = e.target.value;
      updateSupplierFilterVisuals();
      _supplierPage = 1;
      fetchAndRenderSuppliersList($("txtSupplierSearch")?.value || "");
      if (_selectedSupplierId) {
        loadSupplierDetail(_selectedSupplierId);
      }
    });
  }

  const container = $("supplierListContainer");
  if (container) {
    container.addEventListener("click", (e) => {
      const card = e.target.closest(".supplier-item-card");
      if (card) {
        const id = card.getAttribute("data-supplier-id");
        if (id) {
          loadSupplierDetail(parseInt(id, 10));
        }
      }
    });
  }

  const txtSearch = $("txtSupplierSearch");
  if (txtSearch) {
    txtSearch.addEventListener("input", (e) => {
      updateSupplierFilterVisuals();
      clearTimeout(_supplierSearchTimeout);
      _supplierSearchTimeout = setTimeout(() => {
        _supplierPage = 1;
        fetchAndRenderSuppliersList(e.target.value);
      }, 300);
    });
  }

  // If the search box names a specific company and turning on SME/VCSE-only would hide it
  // (it's currently on screen but fails that classification), ask before silently swapping the
  // results for something the user didn't search for. Only fires when *turning on* a filter
  // that conflicts with a name the user is clearly looking at — never on the common case.
  async function confirmSupplierFilterConflict(query, filterKey, filterLabel) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return true;
    const mismatches = (_currentLoadedSuppliers || []).filter((s) => {
      const name = (s.name || "").toLowerCase();
      return name && (name.includes(q) || q.includes(name)) && s[filterKey] !== filterLabel;
    });
    if (mismatches.length === 0) return true;
    const names = mismatches.slice(0, 3).map((s) => s.name).join(", ") + (mismatches.length > 3 ? `, +${mismatches.length - 3} more` : "");
    const plural = mismatches.length > 1;
    const proceed = await window.showConfirm(
      `${names} ${plural ? "aren't" : "isn't"} classified as ${filterLabel}. Turning this filter on will hide ${plural ? "them" : "it"} from your search for "${query}".`,
      "Filter conflict",
      { okText: `Reset filters, show ${plural ? "them" : "it"}`, cancelText: `Keep ${filterLabel} filter`, danger: false }
    );
    return !proceed; // "Reset filters" = don't apply the toggle; "Keep filter" = proceed with it
  }

  const btnSme = $("btnFilterSmeOnly");
  if (btnSme) {
    btnSme.addEventListener("click", async () => {
      const query = $("txtSupplierSearch")?.value || "";
      if (!_currentSupplierFilterSme && !(await confirmSupplierFilterConflict(query, "sme_status", "SME"))) return;
      _currentSupplierFilterSme = !_currentSupplierFilterSme;
      updateSupplierFilterVisuals();
      _supplierPage = 1;
      fetchAndRenderSuppliersList(query);
    });
  }

  const btnVcse = $("btnFilterVcseOnly");
  if (btnVcse) {
    btnVcse.addEventListener("click", async () => {
      const query = $("txtSupplierSearch")?.value || "";
      if (!_currentSupplierFilterVcse && !(await confirmSupplierFilterConflict(query, "vcse_status", "VCSE"))) return;
      _currentSupplierFilterVcse = !_currentSupplierFilterVcse;
      updateSupplierFilterVisuals();
      _supplierPage = 1;
      fetchAndRenderSuppliersList(query);
    });
  }

  const applyRefine = () => {
    _supplierRefine.sort = $("selSupplierSort")?.value || "value";
    _supplierRefine.region = $("selSupplierRegion")?.value || "";
    _supplierRefine.band = $("selSupplierValue")?.value || "";
    _supplierRefine.buyer = ($("txtSupplierBuyer")?.value || "").trim();
    _supplierRefine.cpv = ($("txtSupplierCpv")?.value || "").trim();
    _supplierPage = 1;
    fetchAndRenderSuppliersList($("txtSupplierSearch")?.value || "");
  };
  ["selSupplierSort", "selSupplierRegion", "selSupplierValue"].forEach((id) => $(id)?.addEventListener("change", applyRefine));
  let _refineTimer = null;
  ["txtSupplierBuyer", "txtSupplierCpv"].forEach((id) => $(id)?.addEventListener("input", () => { clearTimeout(_refineTimer); _refineTimer = setTimeout(applyRefine, 400); }));
  $("supplierSearchHints")?.addEventListener("click", (e) => {
    const suggest = e.target.closest("[data-supplier-suggest]");
    if (suggest) {
      if (txtSearch) txtSearch.value = suggest.getAttribute("data-supplier-suggest");
      _supplierPage = 1;
      fetchAndRenderSuppliersList(suggest.getAttribute("data-supplier-suggest"));
      return;
    }
    const wonFrom = e.target.closest("[data-supplier-wonfrom]");
    if (wonFrom) {  // the buyer's name widens the search to everyone who has won from it
      const name = wonFrom.getAttribute("data-supplier-wonfrom");
      if (txtSearch) txtSearch.value = name;
      _supplierPage = 1;
      fetchAndRenderSuppliersList(name, { skipFastPreview: true });
      return;
    }
    const buyer = e.target.closest("[data-supplier-buyer]");
    if (buyer && typeof openBuyerProfileDrawer === "function") {
      closeSupplierIntelligenceModal();
      openBuyerIntelligenceModal();
      openBuyerProfileDrawer(buyer.getAttribute("data-supplier-buyer"));
    }
  });

  $("btnResetSupplierFilter")?.addEventListener("click", () => {
    _currentSupplierFilterSme = false;
    _currentSupplierFilterVcse = false;
    Object.assign(_supplierRefine, { sort: "value", region: "", band: "", buyer: "", cpv: "" });
    ["selSupplierSort", "selSupplierRegion", "selSupplierValue", "txtSupplierBuyer", "txtSupplierCpv"].forEach((id) => { const el = $(id); if (el) el.value = id === "selSupplierSort" ? "value" : ""; });
    _currentSupplierDateRange = "all";
    _supplierPage = 1;
    if (txtSearch) txtSearch.value = "";
    if (sliderDate) sliderDate.value = 0;
    if (labelDate) labelDate.textContent = "All Time";
    if (selDate) selDate.value = "all";
    _supplierFilterState.radius = 0;
    const rngRad = $("rngSupplierRadiusFilter");
    if (rngRad) rngRad.value = 0;
    const lblRad = $("lblSupplierRadiusVal");
    if (lblRad) lblRad.textContent = "Any distance";
    updateSupplierFilterVisuals();
    fetchAndRenderSuppliersList("");
    if (_selectedSupplierId) {
      loadSupplierDetail(_selectedSupplierId);
    }
  });

  // ── LIST / MAP TABS ────────────────────────────────────────────────────
  $("tabBtnSupplierList")?.addEventListener("click", () => activateSupplierTab("list"));
  $("tabBtnSupplierMap")?.addEventListener("click", () => activateSupplierTab("map"));

  // ── DISTANCE FILTER (mirrors the buyer distance controls) ──────────────
  const rngSupplierRadius = $("rngSupplierRadiusFilter");
  const lblSupplierRadius = $("lblSupplierRadiusVal");
  const refreshSuppliersNow = () => {
    _supplierPage = 1;
    fetchAndRenderSuppliersList($("txtSupplierSearch")?.value || "");
  };

  if (rngSupplierRadius) {
    rngSupplierRadius.addEventListener("input", () => {
      const val = parseFloat(rngSupplierRadius.value || "0"); // slider is in miles
      _supplierFilterState.radius = milesToKm(val); // API's radius_km stays in km
      if (lblSupplierRadius) lblSupplierRadius.textContent = val > 0 ? `${val} mi` : "Any distance";
    });
    rngSupplierRadius.addEventListener("change", refreshSuppliersNow);
  }

  const btnSupplierGps = $("btnSupplierUseBrowserLocation");
  const selSupplierCity = $("selSupplierLocationCity");
  const txtSupplierCustom = $("txtSupplierLocationCustom");
  const lblSupplierStatus = $("lblSupplierLocationStatus");

  if (btnSupplierGps) {
    btnSupplierGps.addEventListener("click", () => {
      tfRequestGpsLocation(btnSupplierGps, lblSupplierStatus, (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        _supplierFilterState.userLat = lat;
        _supplierFilterState.userLon = lon;
        _supplierFilterState.locationLabel = "Your GPS Location";

        if (lblSupplierStatus) {
          tfLocationNote(lblSupplierStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${lat.toFixed(2)}, ${lon.toFixed(2)})` });
        }

        let gpsOpt = selSupplierCity?.querySelector("option[value='gps']");
        if (!gpsOpt && selSupplierCity) {
          gpsOpt = document.createElement("option");
          gpsOpt.value = "gps";
          gpsOpt.textContent = "📍 Current GPS Location";
          selSupplierCity.insertBefore(gpsOpt, selSupplierCity.firstChild);
        }
        if (selSupplierCity) selSupplierCity.value = "gps";
        if (txtSupplierCustom) txtSupplierCustom.classList.add("hidden");

        if (rngSupplierRadius && parseFloat(rngSupplierRadius.value) === 0) {
          rngSupplierRadius.value = "25";
          _supplierFilterState.radius = milesToKm(25);
          if (lblSupplierRadius) lblSupplierRadius.textContent = "25 mi";
        }

        if (window.showToast) window.showToast("Location updated from your GPS!", "success");
        refreshSuppliersNow();
      });
    });
  }

  if (selSupplierCity) {
    selSupplierCity.addEventListener("change", () => {
      const val = selSupplierCity.value;
      if (val === "custom") {
        if (txtSupplierCustom) {
          txtSupplierCustom.classList.remove("hidden");
          txtSupplierCustom.focus();
        }
        if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, "Enter a UK postcode or city name below");
      } else if (val === "profile" && window._profileOrigin) {
        if (txtSupplierCustom) txtSupplierCustom.classList.add("hidden");
        _supplierFilterState.userLat = window._profileOrigin.lat;
        _supplierFilterState.userLon = window._profileOrigin.lon;
        _supplierFilterState.locationLabel = window._profileOrigin.pc;
        if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, `Measuring distance from ${window._profileOrigin.pc} (your company profile)`);
        refreshSuppliersNow();
      } else if (val === "gps") {
        if (txtSupplierCustom) txtSupplierCustom.classList.add("hidden");
        if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${_supplierFilterState.userLat.toFixed(2)}, ${_supplierFilterState.userLon.toFixed(2)})` });
        refreshSuppliersNow();
      } else {
        if (txtSupplierCustom) txtSupplierCustom.classList.add("hidden");
        const preset = UK_BUYER_CITY_COORDS[val.toLowerCase()] || UK_BUYER_CITY_COORDS["london"];
        _supplierFilterState.userLat = preset.lat;
        _supplierFilterState.userLon = preset.lon;
        _supplierFilterState.locationLabel = preset.name;
        if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, { text: "Measuring distance from ", strong: preset.name });
        refreshSuppliersNow();
      }
    });
  }

  if (txtSupplierCustom) {
    const handleCustomSupplierLocation = async () => {
      const txt = txtSupplierCustom.value.trim();
      if (!txt) return;
      if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, "Looking up location…");
      const found = await resolveLocationAsync(txt);
      if (found) {
        _supplierFilterState.userLat = found.lat;
        _supplierFilterState.userLon = found.lon;
        _supplierFilterState.locationLabel = found.name === txt ? txt : `${txt} (~${found.name})`;
        if (lblSupplierStatus) tfLocationNote(lblSupplierStatus, { text: "📍 Centered on ", strong: found.name, after: found.name === txt ? "" : ` (${txt})` });
        refreshSuppliersNow();
      } else if (lblSupplierStatus) {
        tfLocationNote(lblSupplierStatus, `⚠️ Couldn’t find “${txt}”. Enter a UK postcode (e.g. CM9 5ED) or a city name.`);
      }
    };
    txtSupplierCustom.addEventListener("change", handleCustomSupplierLocation);
    txtSupplierCustom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleCustomSupplierLocation();
      }
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// BUYER INTELLIGENCE MODULE
// ═══════════════════════════════════════════════════════════════════════════

const UK_BUYER_CITY_COORDS = {
  "london": { lat: 51.5074, lon: -0.1278, name: "London" },
  "manchester": { lat: 53.4808, lon: -2.2426, name: "Manchester" },
  "birmingham": { lat: 52.4862, lon: -1.8904, name: "Birmingham" },
  "leeds": { lat: 53.8008, lon: -1.5491, name: "Leeds" },
  "glasgow": { lat: 55.8642, lon: -4.2518, name: "Glasgow" },
  "edinburgh": { lat: 55.9533, lon: -3.1883, name: "Edinburgh" },
  "belfast": { lat: 54.5973, lon: -5.9301, name: "Belfast" },
  "dublin": { lat: 53.3498, lon: -6.2603, name: "Dublin" },
  "cardiff": { lat: 51.4816, lon: -3.1791, name: "Cardiff" },
  "bristol": { lat: 51.4545, lon: -2.5879, name: "Bristol" },
  "newcastle": { lat: 54.9783, lon: -1.6178, name: "Newcastle" },
  "sheffield": { lat: 53.3811, lon: -1.4701, name: "Sheffield" },
  "liverpool": { lat: 53.4084, lon: -2.9916, name: "Liverpool" },
  "nottingham": { lat: 52.9548, lon: -1.1581, name: "Nottingham" },
  "southampton": { lat: 50.9097, lon: -1.4044, name: "Southampton" },
  "chelmsford": { lat: 51.7356, lon: 0.4685, name: "Chelmsford" },
  "colchester": { lat: 51.8959, lon: 0.8919, name: "Colchester" },
  "maldon": { lat: 51.7312, lon: 0.6773, name: "Maldon" },
  "cork": { lat: 51.8985, lon: -8.4756, name: "Cork" },
  "limerick": { lat: 52.6638, lon: -8.6267, name: "Limerick" },
  "galway": { lat: 53.2707, lon: -9.0568, name: "Galway" },
  "luton": { lat: 51.8787, lon: -0.42, name: "Luton" },
  "milton keynes": { lat: 52.0406, lon: -0.7594, name: "Milton Keynes" },
  "oxford": { lat: 51.752, lon: -1.2577, name: "Oxford" },
  "cambridge": { lat: 52.2053, lon: 0.1218, name: "Cambridge" },
  "norwich": { lat: 52.6309, lon: 1.2974, name: "Norwich" },
  "ipswich": { lat: 52.0567, lon: 1.1482, name: "Ipswich" },
  "leicester": { lat: 52.6369, lon: -1.1398, name: "Leicester" },
  "coventry": { lat: 52.4068, lon: -1.5197, name: "Coventry" },
  "reading": { lat: 51.4543, lon: -0.9781, name: "Reading" },
  "brighton": { lat: 50.8225, lon: -0.1372, name: "Brighton" },
  "plymouth": { lat: 50.3755, lon: -4.1427, name: "Plymouth" },
  "exeter": { lat: 50.7184, lon: -3.5339, name: "Exeter" },
  "aberdeen": { lat: 57.1497, lon: -2.0943, name: "Aberdeen" },
  "swindon": { lat: 51.5558, lon: -1.7797, name: "Swindon" },
  "winchester": { lat: 51.0632, lon: -1.308, name: "Winchester" }
};

function resolveCustomBuyerLocation(text) {
  if (!text) return null;
  const clean = text.trim().toLowerCase();
  for (const [key, preset] of Object.entries(UK_BUYER_CITY_COORDS)) {
    if (clean.includes(key) || key.includes(clean)) {
      return preset;
    }
  }
  const postcodeMap = {
    "m": UK_BUYER_CITY_COORDS["manchester"],
    "b": UK_BUYER_CITY_COORDS["birmingham"],
    "ls": UK_BUYER_CITY_COORDS["leeds"],
    "g": UK_BUYER_CITY_COORDS["glasgow"],
    "eh": UK_BUYER_CITY_COORDS["edinburgh"],
    "bt": UK_BUYER_CITY_COORDS["belfast"],
    "cf": UK_BUYER_CITY_COORDS["cardiff"],
    "bs": UK_BUYER_CITY_COORDS["bristol"],
    "ne": UK_BUYER_CITY_COORDS["newcastle"],
    "s": UK_BUYER_CITY_COORDS["sheffield"],
    "l": UK_BUYER_CITY_COORDS["liverpool"],
    "ng": UK_BUYER_CITY_COORDS["nottingham"],
    "so": UK_BUYER_CITY_COORDS["southampton"],
    "sw": UK_BUYER_CITY_COORDS["london"],
    "se": UK_BUYER_CITY_COORDS["london"],
    "nw": UK_BUYER_CITY_COORDS["london"],
    "w": UK_BUYER_CITY_COORDS["london"],
    "ec": UK_BUYER_CITY_COORDS["london"],
    "wc": UK_BUYER_CITY_COORDS["london"],
    "e": UK_BUYER_CITY_COORDS["london"],
    "n": UK_BUYER_CITY_COORDS["london"]
  };
  const prefix = clean.replace(/[^a-z]/g, "").slice(0, 2);
  if (postcodeMap[prefix]) return postcodeMap[prefix];
  const single = prefix.slice(0, 1);
  if (postcodeMap[single]) return postcodeMap[single];
  return null;
}
// Resolves what the reader typed: a city name from the preset list, otherwise a UK postcode (full or
// outward) looked up on the server. Resolves to null when neither matches, so callers say so instead of
// quietly measuring from London.
async function resolveLocationAsync(text) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const offered = window.PlaceSuggest && window.PlaceSuggest.known(clean);
  if (offered) return offered;
  for (const [key, preset] of Object.entries(UK_BUYER_CITY_COORDS)) {
    if (lower === key || (lower.length >= 4 && key.startsWith(lower))) return preset;
  }
  try {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(clean)}`, { credentials: "same-origin" });
    if (res.ok) {
      const d = await res.json();
      if (d && d.found) return { lat: d.lat, lon: d.lon, name: d.name };
    }
  } catch (_) { /* fall through */ }
  return null;
}
window.resolveLocationAsync = resolveLocationAsync;
// Both are declared inside initProfile()'s closure (not this script's top level), so
// planning.js -- a separate <script>, which has no access to that closure -- needs them
// on window to reuse the same city list for its own "measure from" distance filter.
window.UK_BUYER_CITY_COORDS = UK_BUYER_CITY_COORDS;
window.resolveCustomBuyerLocation = resolveCustomBuyerLocation;

let _buyerFilterState = {
  search: "",
  buyerType: "all",
  minSpend: 0,
  radius: 0,
  userLat: 51.5074,
  userLon: -0.1278,
  locationLabel: "London",
  renewalsSoon: false,
  openToNew: false,
  frameworksOnly: false,
  category: "all",
  feedSort: "best_match",
  minMatch: "0",
  showAll: true // buyers with no spend in the sector are listed too (they rank last); a link hides them
};
window._buyerFilterState = _buyerFilterState; // seedOriginFromProfile() sits outside this closure

let _activeBuyerTab = "feed";
let _buyerDebounceTimer = null;
let _lastBuyerFeedCards = [];
let _lastBuyerFeedTotal = 0;
let _buyerLeafletMap = null;
let _buyerMapMarkersLayer = null;
let _buyerMapRadiusCircle = null;
// Cancels the in-flight request when a newer one is fired (rapid filter changes), so a slow
// stale response can never land after — and overwrite — a faster, more current one.
let _buyerFeedController = null;
let _buyerRadarController = null;
let _buyerFeedPending = false; // true while a feed request is in flight — lets the Map tab
                                // know to show its own spinner instead of a premature "0 buyers"

// "today", "tomorrow", "in 5 days": the same words in the feed, the radar and the profile, never "-1d" or "0d left".
// A date as a UK reader writes it (29 Oct 2026); anything that is not a date is returned as it came.
function ukDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  if (!m) return value || "";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d) ? value : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function dayWords(n) {
  if (n === null || n === undefined || isNaN(n)) return "date not stated";
  if (n < 0) return Math.abs(n) === 1 ? "ended yesterday" : `ended ${Math.abs(n)} days ago`;
  return n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
}

// A value of 0 or none is "not published", never £0.
function moneyOrNotPublished(val, fmt) {
  const v = Number(val);
  return v > 0 ? fmt(v) : "value not published";
}

// One money format for buyer figures: £820, £45k, £3.8M, £3.77bn (a bare "£3767.8M" is hard to read next to "£11k").
function fmtBuyerMoney(val) {
  val = Number(val) || 0;
  if (val >= 1e9) return `£${(val / 1e9).toFixed(2)}bn`;
  if (val >= 1e6) return `£${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `£${(val / 1e3).toFixed(0)}k`;
  return `£${val.toFixed(0)}`;
}

// Set when a buyer drawer is open and the user follows an incumbent-supplier link out to
// Supplier Intelligence (see openSupplierIntelligenceModal). Consumed the next time Buyer
// Intelligence is opened — via the sidebar nav, not just the browser Back button — so that
// hand-off doesn't discard the buyer the user was actually looking at.
let _returnToBuyerAuthority = "";

function openBuyerIntelligenceModal() {
  const modal = $("buyerIntelligenceModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  refreshBuyerIntelligenceView();
  if (_returnToBuyerAuthority) {
    const buyerName = _returnToBuyerAuthority;
    _returnToBuyerAuthority = "";
    openBuyerProfileDrawer(buyerName);
  }
}

function closeBuyerIntelligenceModal() {
  const modal = $("buyerIntelligenceModal");
  const wasOpen = modal && !modal.classList.contains("hidden");
  if (modal) modal.classList.add("hidden");
  if (wasOpen) setBuyerAddress(null);
}

// The page's state lives in the address (/buyers?q=leeds) so a reload, a bookmark or a shared link returns to it.
const BUYERS_TITLE_EN = "Buyer intelligence · TenderFlow";
let _buyerPrevTitle = "";
function setBuyerAddress(query) {
  try {
    if (query === null) {
      if (/^\/buyers\/?$/.test(location.pathname)) history.replaceState(null, "", "/");
      if (document.title === localTitle(BUYERS_TITLE_EN, "nav_buyer_intelligence")) document.title = _buyerPrevTitle || searchPageTitle();
      return;
    }
    if (document.title !== localTitle(BUYERS_TITLE_EN, "nav_buyer_intelligence")) _buyerPrevTitle = document.title;
    document.title = localTitle(BUYERS_TITLE_EN, "nav_buyer_intelligence");
    history.replaceState(null, "", "/buyers" + (query ? "?q=" + encodeURIComponent(query) : ""));
  } catch (_) { /* no history */ }
}
// app.js can be added after the page has already loaded (behind the sign-in check), so do not wait for events that have passed.
(function restoreBuyerPageFromAddress() {
  if (!/^\/buyers\/?$/.test(location.pathname || "")) return;
  const q = new URLSearchParams(location.search || "").get("q") || "";
  const open = () => setTimeout(() => {
    const box = $("txtBuyerSearchSidebar");
    if (box && q) box.value = q;
    openBuyerIntelligenceModal();
  }, 400);
  if (document.readyState === "complete") open(); else window.addEventListener("load", open);
})();

function openBuyerProfileDrawer(authorityName) {
  if (!authorityName) return;
  const drawerModal = $("buyerProfileDrawerModal");
  if (!drawerModal) return;

  $("drawerBuyerName").textContent = authorityName;
  $("drawerBuyerTypePill").textContent = "";   // the previous buyer's type must not show while this one loads (re-test 2 BN3)
  if (window.RecentViews) window.RecentViews.record("buyer", String(authorityName).toUpperCase(), authorityName, "");
  const watchSlot = $("drawerBuyerWatch");
  if (watchSlot && window.TFWatch) {
    const w = window.TFWatch.buttonModel("buyer", authorityName, authorityName, "buyer_intelligence");
    if (!window.TFDraw || !window.TFDraw("watchButton", watchSlot, { w, label: true })) watchSlot.innerHTML = window.TFWatch.modelHtml(w, { label: true });
  }
  const inviteBtn = $("drawerInviteSuppliers");
  if (inviteBtn) inviteBtn.onclick = () => openBuyerSupplierInvite(authorityName);
  drawerModal.classList.remove("hidden");
  // Cover the stats/tables while the real numbers load — without this the drawer briefly
  // shows whichever buyer was viewed last (or the static "£0" placeholders on first open),
  // which reads as wrong data rather than "still loading."
  $("buyerDrawerLoading")?.classList.remove("hidden");

  fetch(`/api/buyers/${encodeURIComponent(authorityName)}`)
    .then(res => res.json())
    .then(data => {
      if (!data.ok) {
        $("buyerDrawerLoading")?.classList.add("hidden");
        if (window.showToast) window.showToast(data.error || "Failed to load buyer profile", "error");
        return;
      }
      populateBuyerProfileDrawer(data);
    })
    .catch(err => {
      $("buyerDrawerLoading")?.classList.add("hidden");
      console.error("Error loading buyer profile:", err);
      if (window.showToast) window.showToast("Error loading buyer profile", "error");
    });
}

function closeBuyerProfileDrawer() {
  const drawerModal = $("buyerProfileDrawerModal");
  if (drawerModal) drawerModal.classList.add("hidden");
}

// Only ever put http(s) URLs into an href — notice URLs come from scraped third-party data.
function safeHttpUrl(u) {
  const s = String(u || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

// Rows behind the drawer's "Open Opportunities" list, indexed by data-opp-idx.
let _drawerOpenOpps = [];

function renderBuyerOpenOpportunities(opps) {
  _drawerOpenOpps = Array.isArray(opps) ? opps : [];
  const list = $("drawerOpenOppsList");
  if (!list) return;
  const count = $("drawerOpenOppsCount");
  if (count) count.textContent = _drawerOpenOpps.length ? `(${_drawerOpenOpps.length})` : "";

  intelDraw("buyerOpps", list, buyerOppsModel(_drawerOpenOpps), buyerOppsHtml);

  list.onclick = (e) => {
    const a = e.target.closest("a[data-opp-idx]");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // let modified clicks open the permalink in a new tab
    e.preventDefault();
    openBuyerOpportunity(_drawerOpenOpps[Number(a.dataset.oppIdx)]);
  };
}

// Same hand-off the pipeline board uses: dismiss the overlays, then open the tender in the
// main details panel where it can be analysed, tracked and bid on.
function openBuyerOpportunity(row) {
  if (!row) return;
  closeBuyerProfileDrawer();
  closeBuyerIntelligenceModal();
  state.autoExpandDetails = true;
  loadDetails(normalizeRow(row));
}

function populateBuyerProfileDrawer(data) {
  _lastBuyerDrawerData = data;
  $("buyerDrawerLoading")?.classList.add("hidden");
  const grantsSlot = $("drawerGrantsPanel");
  if (grantsSlot) intelDraw("grants", grantsSlot, grantsModel(data.grants, "funder"), grantsHtml);
  $("drawerBuyerName").textContent = displayName(data.authority_name) || "Buyer Profile";
  $("drawerBuyerTypePill").textContent = data.buyer_type || "Public Sector";
  $("drawerBuyerRegion").textContent = data.stats?.region || "UK Public Sector Authority";

  const stats = data.stats || {};
  const fmtMoney = fmtBuyerMoney;

  $("drawerTotalSpend").textContent = fmtMoney(stats.total_spend || 0);
  $("drawerTotalContracts").textContent = (stats.total_contracts || 0).toLocaleString();
  $("drawerAvgValue").textContent = fmtMoney(stats.avg_contract_value || 0);

  // 5+ sample size floor output
  $("drawerRepeatRate").textContent = stats.repeat_supplier_display || "Not enough data yet";
  $("drawerSmeRate").textContent = stats.sme_pct_display || "Not enough data yet";
  $("drawerCompetitionRatio").textContent = `${stats.direct_awards || 0} / ${stats.competitive_awards || 0}`;

  renderBuyerOpenOpportunities(data.open_opportunities);

  // Top suppliers, sectors, renewals coming up and the latest contracts: each list is a plain model (buyerDrawerModels)
  const lists = buyerDrawerModels(data);
  const histCount = $("drawerHistoryCount");
  if (histCount) histCount.textContent = lists.history.rows.length ? `(latest ${lists.history.rows.length})` : "";
  [["buyerTopSuppliers", "drawerTopSuppliersBody", lists.suppliers, buyerTopSuppliersHtml],
    ["buyerSectors", "drawerSectorBreakdown", lists.sectors, buyerSectorsHtml],
    ["buyerRenewals", "drawerUpcomingRenewalsList", lists.renewals, buyerRenewalsHtml],
    ["buyerHistory", "drawerContractHistoryList", lists.history, buyerHistoryHtml]].forEach(([name, id, m, html]) => {
    const el = $(id);
    if (el) intelDraw(name, el, m, html);
  });

  // Contact info
  const cInfo = data.contact_info || {};
  $("drawerContactEmail").textContent = cInfo.email || "Not available";
  $("drawerContactPhone").textContent = cInfo.phone || "Not available";
  $("drawerContactWebsite").textContent = cInfo.website || "Not available";
  $("drawerContactAddress").textContent = cInfo.address || "Not available";
}

function refreshBuyerIntelligenceView() {
  _buyerFilterState.search = ($("txtBuyerSearchSidebar")?.value || "").trim();
  setBuyerAddress(_buyerFilterState.search);
  _buyerFilterState.buyerType = $("selBuyerTypeFilter")?.value || "all";
  _buyerFilterState.minSpend = parseFloat($("rngMinSpendFilter")?.value || "0");
  _buyerFilterState.radius = milesToKm(parseFloat($("rngRadiusFilter")?.value || "0")); // slider is in miles; API's radius stays in km
  _buyerFilterState.renewalsSoon = $("chkRenewalsSoon")?.checked || false;
  _buyerFilterState.radarAllCategories = $("chkRadarAllCategories")?.checked || false;
  _buyerFilterState.radarEndingSoon = $("chkRadarEndingSoon")?.checked || false;
  _buyerFilterState.openToNew = $("chkOpenToNew")?.checked || false;
  _buyerFilterState.frameworksOnly = $("chkFrameworksOnly")?.checked || false;
  _buyerFilterState.feedSort = $("selFeedSort")?.value || "best_match";
  _buyerFilterState.minMatch = $("selFeedMinMatch")?.value || "0";

  const lblMin = $("lblMinSpendVal");
  if (lblMin) {
    const val = _buyerFilterState.minSpend;
    lblMin.textContent = val >= 1e6 ? `£${(val/1e6).toFixed(1)}M+` : (val >= 1e3 ? `£${(val/1e3).toFixed(0)}k+` : `£0`);
  }
  const lblRad = $("lblRadiusVal");
  if (lblRad) {
    const radiusMiles = parseFloat($("rngRadiusFilter")?.value || "0");
    lblRad.textContent = radiusMiles > 0 ? `${radiusMiles} mi` : "Any distance";
  }

  const queryParams = new URLSearchParams({
    q: _buyerFilterState.search,
    buyer_type: _buyerFilterState.buyerType,
    min_spend: _buyerFilterState.minSpend,
    radius: _buyerFilterState.radius,
    user_lat: _buyerFilterState.userLat,
    user_lon: _buyerFilterState.userLon,
    renewals_soon: _buyerFilterState.renewalsSoon ? "1" : "0",
    open_to_new: _buyerFilterState.openToNew ? "1" : "0",
    frameworks_only: _buyerFilterState.frameworksOnly ? "1" : "0",
    category: _buyerFilterState.category,
    sort: _buyerFilterState.feedSort,
    min_match: _buyerFilterState.minMatch || "0",
    profile_id: state.activeProfileId || ""
  });
  if (_buyerFilterState.showAll) queryParams.set("show_all", "1");
  // The radar opens on the profile's own services and renewals 60 to 365 days out; these two widen it (re-test 3 B9).
  if (_buyerFilterState.radarAllCategories) queryParams.set("all_categories", "1");
  if (_buyerFilterState.radarEndingSoon) queryParams.set("ending_soon", "1");

  // Cancel whatever's still in flight before firing the next request — otherwise a slow
  // response to an earlier filter state can arrive after a newer one and silently overwrite
  // it with stale results (this is also what made "Top Vendors" look non-deterministic).
  _buyerFeedController?.abort();
  _buyerRadarController?.abort();
  const feedController = new AbortController();
  const radarController = new AbortController();
  _buyerFeedController = feedController;
  _buyerRadarController = radarController;
  _buyerFeedPending = true;

  const qs = queryParams.toString();
  const feedEl = $("feedCardsList");
  const radarTable = $("radarTableBody")?.closest("table");

  // 1. Something on screen straight away: the last result for these filters, else skeletons.
  const feedKey = `buyer_feed:${qs}`;
  const radarKey = `buyer_radar:${qs}`;
  const cachedFeed = swrRead(feedKey);
  const cachedRadar = swrRead(radarKey);
  // With nothing stored for these filters, cards already on screen stay (dimmed while the answer loads) instead of being
  // swapped for blank skeletons, which read as an empty feed for a second after every filter change.
  if (cachedFeed) renderOpportunityFeed(cachedFeed); else if (!feedEl?.querySelector(".feed-card")) renderBuyerFeedSkeleton();
  if (cachedRadar) renderOpportunityRadar(cachedRadar); else if (!radarTable?.querySelector("tbody tr td:nth-child(2)")) renderBuyerRadarSkeleton();
  if (!cachedFeed && _activeBuyerTab === "map") showBuyerMapLoading(true);
  setRefreshing(feedEl, true);
  setRefreshing(radarTable, true);

  const getJson = (url, signal) => fetch(url, { signal }).then((res) => res.json());

  // 2. Fast answers first (precomputed stats), then, only when a fast answer is a subset or an
  //    approximation, the complete one in the background.
  (async () => {
    try {
      const fast = await getJson(`/api/buyers/opportunity-feed?${qs}&fast=1`, feedController.signal);
      if (feedController !== _buyerFeedController) return; // superseded — ignore
      _buyerFeedPending = false;
      if (!fast.ok) { if (!cachedFeed) renderBuyerFeedError(); return; }
      renderOpportunityFeed(fast);
      swrWrite(feedKey, fast);
      if (fast.approximate) {
        const full = await getJson(`/api/buyers/opportunity-feed?${qs}`, feedController.signal);
        if (feedController !== _buyerFeedController) return;
        if (full.ok) { keepFirstPaintOrder(full, fast); renderOpportunityFeed(full); swrWrite(feedKey, full); }
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      _buyerFeedPending = false;
      console.error("Error loading Opportunity Feed:", err);
      if (!cachedFeed) renderBuyerFeedError();
    } finally {
      if (feedController === _buyerFeedController) setRefreshing(feedEl, false);
    }
  })();

  (async () => {
    try {
      const fast = await getJson(`/api/buyers/opportunity-radar?${qs}&fast=1`, radarController.signal);
      if (radarController !== _buyerRadarController) return;
      if (fast.ok) {
        renderOpportunityRadar(fast);
        // Keep the cache small: the first screenful is all a repeat visit needs to paint.
        swrWrite(radarKey, { ...fast, renewals: (fast.renewals || []).slice(0, 60) });
        if (fast.fast && (fast.total || 0) > (fast.renewals || []).length) {
          const full = await getJson(`/api/buyers/opportunity-radar?${qs}`, radarController.signal);
          if (radarController !== _buyerRadarController) return;
          if (full.ok) renderOpportunityRadar(full);
        }
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      console.error("Error loading Opportunity Radar:", err);
    } finally {
      if (radarController === _buyerRadarController) setRefreshing(radarTable, false);
    }
  })();
}

// Placeholder "still loading" cards — shown the instant a search/filter fires, replaced by
// real cards (or a real empty-state) once the response lands, instead of a blank pane in
// between that reads as the feature being broken or slow to respond.
function renderBuyerFeedSkeleton() {
  const cardsList = $("feedCardsList");
  if (!cardsList) return;
  cardsList.setAttribute("aria-busy", "true");
  drawBuyerState(cardsList, { kind: "feedLoading" });
}

function renderBuyerFeedError() {
  const cardsList = $("feedCardsList");
  if (!cardsList) return;
  cardsList.removeAttribute("aria-busy");
  drawBuyerState(cardsList, { kind: "feedError" });
  cardsList.querySelector("[data-buyer-retry]")?.addEventListener("click", () => window.refreshBuyerIntelligenceView && window.refreshBuyerIntelligenceView());
}

function renderBuyerRadarSkeleton() {
  const tbody = $("radarTableBody");
  const table = tbody?.closest("table");
  if (!tbody) return;
  table?.setAttribute("aria-busy", "true");
  drawBuyerState(tbody, { kind: "radarLoading" });
}

// The buyer feed and the renewals table while they load or after an error: { kind }, drawn by buyerStateHtml() or by React
// (IntelStates.tsx, BuyerState). kind: feedLoading (four placeholder cards), feedError (with Retry), radarLoading (one row).
function buyerStateHtml(m) {
  if (m.kind === "feedLoading") {
    return Array.from({ length: 4 }).map(() => `<div class="tf-skeleton-card"><span class="tf-skeleton-block"></span><span class="tf-skeleton-block"></span><span class="tf-skeleton-block"></span></div>`).join("");
  }
  if (m.kind === "feedError") {
    return `<div style="padding:32px 20px; text-align:center; background:var(--surface-2,#f8fafc); border-radius:8px; border:1px solid var(--border,#e2e8f0);">` +
      `<div style="font-weight:700; color:var(--text,#0f172a); margin-bottom:6px; font-size:14px;">Could not load buyers</div>` +
      `<div style="font-size:12px; color:var(--muted,#64748b); margin-bottom:10px;">Check your connection and try again.</div>` +
      `<button type="button" class="btn btn--small" data-buyer-retry="1">Retry</button></div>`;
  }
  if (m.kind === "radarLoading") {
    return `<tr><td colspan="6" style="padding:28px 16px; text-align:center; color:var(--muted,#64748b); font-size:12.5px;">` +
      `<svg class="spin-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" style="vertical-align:-3px; margin-right:6px;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2 a10 10 0 0 1 10 10"></path></svg>` +
      ` Loading renewals…</td></tr>`;
  }
  return "";
}

function drawBuyerState(el, m) {
  if (!window.TFDraw || !window.TFDraw("buyerState", el, m)) el.innerHTML = buyerStateHtml(m);
}

// The note under the buyer count: buyers hidden for having no spend in the sector or no known location, as a plain model
// drawn by buyerHiddenNoteHtml() or by React (IntelStates.tsx, BuyerHiddenNote)
function buyerHiddenNoteModel(data, showAll) {
  const n = Number((data && data.hidden_no_sector) || 0);
  const noLoc = Number((data && data.hidden_no_location) || 0);
  return { noSector: n && !showAll ? n.toLocaleString() : "", showAll: !!showAll, noLocation: noLoc ? noLoc.toLocaleString() : "" };
}

function buyerHiddenNoteHtml(m) {
  const head = m.noSector
    ? `${esc(m.noSector)} buyers with no spend in your sector are hidden. <button type="button" class="btn btn--small btn--secondary buyer-note-btn" id="buyerShowAll">Show them</button>`
    : (m.showAll ? `Showing every buyer. <button type="button" class="btn btn--small btn--secondary buyer-note-btn" id="buyerHideNoSector">Hide buyers with no spend in your sector</button>` : "");
  const loc = m.noLocation ? `${esc(m.noLocation)} buyers are not shown because their location is not known, so the distance filter cannot place them. Set the distance to "Any" to see them.` : "";
  return head + (head && loc ? "<br>" : "") + loc;
}

function showBuyerMapLoading(show) {
  const el = $("buyerMapLoading");
  if (el) el.classList.toggle("hidden", !show);
  const badge = $("mapCountBadge");
  if (badge && show) badge.textContent = "Loading…";
}

// The complete answer replaces the fast one without moving the cards already on screen: those keep their place and the rest follow
// (re-test BN2: Wandsworth first, then Westminster Foundation first a second later).
function keepFirstPaintOrder(full, first) {
  const place = new Map((first.cards || []).map((c, i) => [c.authority_name, i]));
  if (!place.size) return;
  const kept = [], rest = [];
  for (const c of full.cards || []) (place.has(c.authority_name) ? kept : rest).push(c);
  kept.sort((a, b) => place.get(a.authority_name) - place.get(b.authority_name));
  full.cards = kept.concat(rest);
}

// Buyer intelligence follows the selected company profile; with more than one profile it can be switched here (re-test B3).
function ensureBuyerProfileSwitch(anchor) {
  const profiles = state.companyProfiles || [];
  if (!anchor || profiles.length < 2) return;
  let sel = $("buyerProfileSwitch");
  if (!sel) {
    sel = document.createElement("select");
    sel.id = "buyerProfileSwitch";
    sel.setAttribute("aria-label", "Company profile for these recommendations");
    sel.style.cssText = "margin-left:8px;font-size:12px;max-width:200px;";
    sel.addEventListener("change", () => {
      handleCompanyProfileSelectionChange(sel.value, { makeDefault: false });
      setTimeout(() => refreshBuyerIntelligenceView(), 500);   // the profile's postcode is looked up first
    });
    anchor.insertAdjacentElement("afterend", sel);
  }
  sel.innerHTML = profiles.map((p) => `<option value="${esc(p.id)}" ${String(p.id) === String(state.activeProfileId) ? "selected" : ""}>${esc(p.name || "Profile")}</option>`).join("");
}

function renderOpportunityFeed(data) {
  const bannerText = $("personalizationBannerText");
  if (bannerText) bannerText.textContent = data.banner_text || "Personalised for your profile";
  ensureBuyerProfileSwitch(bannerText);

  const tierBadge = $("tierBadge");
  if (tierBadge) {
    tierBadge.textContent = data.tier === 1 ? "Tier 1 Win History Match" : "Tier 2 Profile Match";
  }

  const matchBadge = $("feedMatchBadge");
  if (matchBadge) matchBadge.textContent = `${data.total_matches || 0} matching buyers`;
  // Buyers that buy nothing in the company's sector are left out of a personalised list; say so and let the reader see them.
  const hiddenNote = $("buyerHiddenNote") || (matchBadge && matchBadge.parentElement ? (() => {
    const el = document.createElement("div");
    el.id = "buyerHiddenNote";
    el.style.cssText = "font-size:11px;color:var(--muted);margin:2px 0 6px;";
    matchBadge.parentElement.appendChild(el);
    return el;
  })() : null);
  if (hiddenNote) {
    const note = buyerHiddenNoteModel(data, _buyerFilterState.showAll);
    if (!window.TFDraw || !window.TFDraw("buyerHiddenNote", hiddenNote, note)) hiddenNote.innerHTML = buyerHiddenNoteHtml(note);
    hiddenNote.querySelectorAll("button").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      _buyerFilterState.showAll = a.id === "buyerShowAll";
      refreshBuyerIntelligenceView();
    }));
  }

  const cardsList = $("feedCardsList");
  cardsList?.removeAttribute("aria-busy");

  const cards = data.cards || [];
  _lastBuyerFeedCards = cards;
  _lastBuyerFeedTotal = Number(data.total_matches || 0);
  if (_activeBuyerTab === "map") renderBuyerMap(cards);

  if (!cardsList) return;
  _lastBuyerFeedData = data;
  const m = buyerFeedModel(data, _buyerFilterState.search);
  if (!window.TFDraw || !window.TFDraw("buyerFeed", cardsList, m)) cardsList.innerHTML = buyerFeedHtml(m);
}

let _lastBuyerFeedData = null, _lastBuyerRadarData = null;

// The React screens arrive after the first draw: draw the Buyer and Supplier intelligence lists again with them if open.
window.addEventListener("tf:react-screens", () => {
  const sup = $("supplierListContainer");
  if (_supplierListModel && sup?.offsetParent) drawSupplierList(sup, _supplierListModel);
  if (_lastBuyerFeedData && $("feedCardsList")?.offsetParent) renderOpportunityFeed(_lastBuyerFeedData);
  if (_lastBuyerRadarData && $("radarTableBody")?.offsetParent) renderOpportunityRadar(_lastBuyerRadarData);
});

// What a buyer's tag means and its colours.
function buyerTagModel(t) {
  t = String(t ?? "");
  if (t.includes("Renewal")) return { text: t, bg: "rgba(217,119,6,0.1)", color: "#d97706", title: "Contract expiring within 180 days — prime target for proactive early engagement before recompete tenders are published" };
  if (t.includes("Open")) return { text: t, bg: "rgba(16,185,129,0.1)", color: "#10b981", title: "Low repeat-supplier rate (<35%) across awards — buyer actively awards contracts to new and challenger suppliers" };
  if (t.includes("Near")) return { text: t, bg: "rgba(13,148,136,0.1)", color: "#0d9488", title: "Located close to your company operational territory" };
  return { text: t, bg: "rgba(37,99,235,0.08)", color: "var(--primary,#2563eb)", title: t.includes("Similar") ? "Procures in CPV sectors and trade codes matching your company profile and pipeline wins" : "" };
}

// The opportunity feed as a plain model: the buyer cards, or the empty state. React (src/screens/Intelligence.tsx) and
// buyerFeedHtml() draw it the same way.
function buyerFeedModel(data, search) {
  const cards = data.cards || [];
  if (!cards.length) {
    return { empty: true, search: String(search || "").trim(), suggest: data.did_you_mean && data.did_you_mean.name ? String(data.did_you_mean.name) : "" };
  }
  return { cards: cards.map((c) => ({
    name: String(c.authority_name ?? ""), display: displayName(c.authority_name), type: String(c.buyer_type ?? ""),
    watch: watchModel("buyer", c.authority_name, c.authority_name, "buyer_intelligence"),
    tags: (c.category_tags || []).map(buyerTagModel),
    dist: c.distance_km != null && c.distance_km < 9999 ? { approx: !!c.distance_approximate, miles: kmToMiles(c.distance_km) } : null,
    matchColor: c.match_score >= 80 ? "#10b981" : (c.match_score >= 65 ? "#2563eb" : "#d97706"),
    fit: { match_score: c.match_score, fit_factors: c.fit_factors || [], engagement: c.engagement || null, why_seeing_this: c.why_seeing_this || "" },
    spend: fmtBuyerMoney(c.total_spend || 0), contracts: c.total_contracts || 0, repeat: String(c.repeat_supplier_display ?? ""),
    renewal: c.next_renewal_date !== "None scheduled" ? String(ukDay(c.next_renewal_date)) : "None scheduled",
    vendors: (c.top_suppliers || []).map((v) => String(v)),
  })) };
}

function buyerFeedHtml(m) {
  if (m.empty) {
    const emptySubtext = m.search
      ? `No buyers found matching '<strong>${escapeHtml(m.search)}</strong>' — try a different buyer name, CPV code, or clear your search.`
      : `No matching buyers found. Try widening the filters above or choose All Recommendations.`;
    const suggestion = m.suggest
      ? `<div style="margin-top:10px;font-size:12px;">Did you mean <a href="#" data-buyer-suggest="${escapeHtml(m.suggest)}">${escapeHtml(m.suggest)}</a>?</div>` : "";
    return `
      <div style="padding:32px 20px; text-align:center; background:var(--surface-2,#f8fafc); border-radius:8px; border:1px solid var(--border,#e2e8f0);">
        <i class="ti ti-search-off" style="font-size:32px; color:var(--muted,#94a3b8); margin-bottom:8px; display:inline-block;"></i>
        <div style="font-weight:700; color:var(--text,#0f172a); margin-bottom:6px; font-size:14px;">No matching buyers</div>
        <div style="font-size:12px; color:var(--muted,#64748b); max-width:460px; margin:0 auto; line-height:1.5;">${emptySubtext}</div>${suggestion}
      </div>
    `;
  }
  return m.cards.map((c) => {
    const tagsHtml = c.tags.map((t) => `<span title="${escapeHtml(t.title)}" style="background:${t.bg}; color:${t.color}; font-size:10px; font-weight:700; padding:2px 7px; border-radius:10px; cursor:help;">${escapeHtml(t.text)}</span>`).join(" ");
    const distPillHtml = c.dist
      ? `<span style="background:rgba(37,99,235,0.08); color:var(--primary,#2563eb); font-size:10px; font-weight:700; padding:2px 7px; border-radius:10px; display:inline-flex; align-items:center; gap:2px; cursor:help;" title="${c.dist.approx ? "Estimated travel distance from your location to this authority" : "Calculated from the authority recorded address"}"><i class="ti ti-map-pin" style="font-size:10px;"></i>${c.dist.approx ? "~" : ""}${c.dist.miles} mi away${c.dist.approx ? " (approx.)" : ""}</span>`
      : "";
    return `
      <div class="feed-card" style="background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0); border-radius:8px; padding:14px; transition:all 0.15s ease; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
              <h4 style="margin:0; font-size:14px; font-weight:700; color:var(--text,#0f172a); cursor:pointer;" data-buyer-open="${escapeHtml(c.name)}" title="Click to view comprehensive buyer spending profile and supplier analytics">${escapeHtml(c.display)}</h4>
              ${watchBtnHtml(c.watch)}
              <span style="background:var(--surface-2,#f1f5f9); color:var(--muted,#64748b); font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px;" title="Public sector classification">${escapeHtml(c.type)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${tagsHtml}
              ${distPillHtml}
            </div>
          </div>
          <div style="text-align:right;">
            ${buyerFitPopoverHtml(c.fit, c.matchColor)}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:8px; background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:6px; padding:8px; margin-bottom:10px; font-size:11px;">
          <div title="Published value of direct (non-framework) contracts. A notice shared by several suppliers is counted once. Framework and call-off ceilings are not included." style="cursor:help;">
            <span style="color:var(--muted); font-weight:600;">Direct contract value</span>
            <div style="font-weight:800; color:var(--text); font-size:12px; margin-top:2px;">${escapeHtml(c.spend)}</div>
          </div>
          <div title="Total number of published public contract awards tracked for this buyer" style="cursor:help;">
            <span style="color:var(--muted); font-weight:600;">Tracked Awards</span>
            <div style="font-weight:800; color:var(--text); font-size:12px; margin-top:2px;">${escapeHtml(c.contracts)}</div>
          </div>
          <div title="Proportion of contracts re-awarded to previous incumbent vendors. A lower percentage (&lt;35%) indicates strong openness to new/challenger vendors." style="cursor:help;">
            <span style="color:var(--muted); font-weight:600;">Repeat Supplier Rate</span>
            <div style="font-weight:800; color:var(--primary); font-size:12px; margin-top:2px;">${escapeHtml(c.repeat)}</div>
          </div>
          <div title="Expected contract expiration date for this buyer's upcoming recompete opportunity" style="cursor:help;">
            <span style="color:var(--muted); font-weight:600;">Next Renewal</span>
            <div style="font-weight:800; color:#d97706; font-size:12px; margin-top:2px;">${escapeHtml(c.renewal)}</div>
          </div>
        </div>

        ${buyerFitSummaryHtml(c.fit)}

        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:10px; color:var(--muted);">Top Vendors: <strong>${c.vendors.length > 0 ? c.vendors.map((v) => escapeHtml(v)).join(", ") : "Not available"}</strong></span>
          <button type="button" class="btn btn--secondary" style="font-size:10px; padding:3px 8px;" data-buyer-open="${escapeHtml(c.name)}">
            View Full Profile →
          </button>
        </div>
      </div>
    `;
  }).join("");
}

// Match score as a hover/focus card: the four factors with their weights and a sentence each, and the estimated chance of
// engagement. Nothing needs a click; the card opens on hover and on keyboard focus.
function buyerFitPopoverHtml(c, matchColor) {
  const factors = c.fit_factors || [];
  const eng = c.engagement || null;
  const bars = factors.map((f) => `
    <div class="fit-pop__row">
      <div class="fit-pop__line"><span>${escapeHtml(f.label)} <em>${f.weight}%</em></span><b class="fit-pop__band fit-pop__band--${escapeHtml(f.band)}">${f.score}</b></div>
      <div class="fit-pop__bar"><i class="fit-pop__fill fit-pop__fill--${escapeHtml(f.band)}" style="width:${Math.max(3, Math.min(100, f.score))}%"></i></div>
      <div class="fit-pop__note">${escapeHtml(f.note)}</div>
    </div>`).join("");
  const engHtml = eng ? `<div class="fit-pop__eng"><b>Estimated chance of engagement: ${eng.percent}% (${escapeHtml(eng.level)})</b><div class="fit-pop__note">${escapeHtml(eng.note)}</div></div>` : "";
  return `<span class="fit-pop" tabindex="0" role="button" aria-label="${c.match_score}% match. Show why">
    <span class="fit-pop__badge" style="background:${matchColor}">${c.match_score}% match</span>
    <span class="fit-pop__card" role="tooltip"><b class="fit-pop__title">Why ${c.match_score}% match</b>${bars}${engHtml}</span></span>`;
}

// The strongest reasons in one line each under the card, plus the engagement chip, so the fit is readable at a glance.
function buyerFitSummaryHtml(c) {
  const factors = (c.fit_factors || []).filter((f) => f.band === "strong");
  const eng = c.engagement;
  const reasons = factors.length
    ? factors.map((f) => `<li><b>${escapeHtml(f.label)}:</b> ${escapeHtml(f.note)}</li>`).join("")
    : `<li>${escapeHtml(c.why_seeing_this || "Matched on your profile and location.")}</li>`;
  const chip = eng ? `<span class="fit-eng fit-eng--${escapeHtml(eng.level)}" title="${escapeHtml(eng.note)}">${eng.percent}% engagement likelihood (est.)</span><span class="fit-eng__why" style="display:block;font-size:11px;color:var(--muted,#64748b);margin-top:2px">An estimate from sector fit, openness to new suppliers, renewal timing and distance. It does not predict who wins.</span>` : "";
  return `<div class="fit-why"><div class="fit-why__head"><span>Why it fits</span>${chip}</div><ul class="fit-why__list">${reasons}</ul></div>`;
}

// What the radar is showing, in words: "Renewals in IT services and software packages, 2 to 12 months out".
function radarScopeText(scope) {
  if (!scope) return "Upcoming contract renewals across all public buyers";
  const when = scope.min_days >= 60 ? "2 to 12 months out" : "up to 12 months out, including those ending soon";
  const what = scope.all_categories || !(scope.service_labels || []).length
    ? "in all categories"
    : "in " + scope.service_labels.slice(0, 3).join(", ");
  return `Renewals ${what}, ${when}`;
}

function renderOpportunityRadar(data) {
  const radarBadge = $("radarCountBadge");
  if (radarBadge) radarBadge.textContent = `${data.total || 0} renewals`;
  const radarScope = $("radarScopeText");
  if (radarScope) radarScope.textContent = radarScopeText(data.scope);

  const tbody = $("radarTableBody");
  if (!tbody) return;
  tbody.closest("table")?.removeAttribute("aria-busy");

  _lastBuyerRadarData = data;
  const renewals = data.renewals || [];
  const m = buyerRadarModel(renewals, _buyerFilterState.search);
  if (!window.TFDraw || !window.TFDraw("buyerRadar", tbody, m)) tbody.innerHTML = buyerRadarHtml(m);
  tbody.querySelectorAll("[data-radar-track]").forEach((btn) => {
    const r = renewals.find((x) => String(x.id ?? "") === btn.dataset.radarTrack);
    if (!r) return;
    if (state.pipeline[`renewal:${r.id}`]) { btn.textContent = "In Pipeline"; btn.disabled = true; return; }
    btn.addEventListener("click", () => trackRadarRenewal(r, btn));
  });
}

// The renewals table as a plain model: one row per contract ending, or the empty row. React (src/screens/Intelligence.tsx)
// and buyerRadarHtml() draw it the same way.
function buyerRadarModel(renewals, search) {
  if (!renewals.length) return { empty: true, search: String(search || "").trim() };
  return { rows: renewals.map((r) => ({
    id: String(r.id ?? ""), name: String(r.authority_name ?? ""), type: String(r.buyer_type ?? ""),
    dist: r.distance_km != null ? { approx: !!r.distance_approximate, miles: kmToMiles(r.distance_km) } : null,
    title: String(r.tender_title ?? ""), cpv: String(r.cpv_description || r.cpv_code || ""), supplier: String(r.current_supplier ?? ""),
    value: r.value_published === false ? null : fmtBuyerMoney(r.contract_value),
    end: String(ukDay(r.contract_end_date)), days: dayWords(r.days_left),
    daysColor: r.days_left <= 180 ? "#dc2626" : (r.days_left <= 365 ? "#d97706" : "var(--text)"),
  })) };
}

function buyerRadarHtml(m) {
  if (m.empty) {
    const emptySubtext = m.search
      ? `No contract renewals found matching '<strong>${escapeHtml(m.search)}</strong>' — try a different search term or clear filters.`
      : `No upcoming contract renewals matching current filter parameters.`;
    return `<tr><td colspan="6" style="padding:28px 16px; text-align:center; color:var(--muted,#64748b); font-size:13px;">${emptySubtext}</td></tr>`;
  }
  return m.rows.map((r) => `
      <tr class="radar-row" style="border-bottom:1px solid var(--border,#e2e8f0); transition:background 0.15s ease;">
        <td style="padding:8px 10px; font-weight:700; color:var(--text); cursor:pointer;" data-buyer-open="${escapeHtml(r.name)}">
          <div>${escapeHtml(r.name)}</div>
          <span style="font-size:10px; color:var(--muted); font-weight:600;">${escapeHtml(r.type)}</span>
          ${r.dist ? `<span style="font-size:10px; color:var(--primary,#2563eb); font-weight:600; margin-left:4px;" title="${r.dist.approx ? "Estimated from the buyer name, not a geocoded address" : "Based on the buyer recorded location"}">• ${r.dist.approx ? "~" : ""}${r.dist.miles} mi${r.dist.approx ? " approx." : ""}</span>` : ""}
        </td>
        <td style="padding:8px 10px; color:var(--text); max-width:240px;">
          <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</div>
          <span style="font-size:10px; color:var(--muted);">${escapeHtml(r.cpv)}</span>
        </td>
        <td style="padding:8px 10px; font-weight:600; color:var(--muted);">${escapeHtml(r.supplier)}</td>
        <td style="padding:8px 10px; font-weight:700; color:var(--primary);">${r.value === null ? '<span style="color:var(--muted);font-weight:600" title="The notice states no value of its own for this contract">not published</span>' : escapeHtml(r.value)}</td>
        <td style="padding:8px 10px; font-weight:700; color:${r.daysColor};">
          <div>${escapeHtml(r.end)}</div>
          <span style="font-size:10px; font-weight:600;">(${escapeHtml(r.days)})</span>
        </td>
        <td style="padding:8px 10px; text-align:center;">
          <button type="button" class="btn btn--secondary" style="font-size:10px; padding:3px 7px;" data-buyer-open="${escapeHtml(r.name)}">
            Profile
          </button>
          <button type="button" class="btn btn--secondary" style="font-size:10px; padding:3px 7px; margin-top:3px;" data-radar-track="${escapeHtml(r.id)}" title="Add this renewal to your Pipeline as a watched opportunity">
            Add to Pipeline
          </button>
        </td>
      </tr>
    `).join("");
}

// A contract that ends soon is an opportunity to watch: it goes to the Pipeline as "watching", with the end date as its deadline.
async function trackRadarRenewal(r, btn) {
  const key = `renewal:${r.id}`;
  const body = {
    tender_key: key, title: r.tender_title, source: "contract_renewal", contracting_authority: r.authority_name,
    submission_deadline: r.contract_end_date || "", estimated_value: r.value_published === false ? "" : String(r.contract_value || ""),
    stage: "watching", notes: `Current supplier: ${r.current_supplier || "not disclosed"}. Contract ends ${r.contract_end_date || "unknown"}.`,
    fit_score: null, fit_band: "", added_from: "market_radar",
  };
  btn.disabled = true;
  try {
    const res = await fetch("/api/pipeline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error("save failed");
    state.pipeline[key] = { ...body };
    btn.textContent = "In Pipeline";
    if (typeof renderPipelineBoard === "function") renderPipelineBoard();
    if (window.showToast) window.showToast("Added to your Pipeline as a watched opportunity.");
  } catch {
    btn.disabled = false;
    if (window.showToast) window.showToast("Could not add to the Pipeline. Try again.");
  }
}

// Renders buyers as price-bubble style pins on a Leaflet map, similar to a property
// portal's map view: one pin per buyer, labelled with its total tracked spend, plotted
// at its resolved authority coordinates. Click a pin to open that buyer's profile.
function renderBuyerMap(cards) {
  const mapWrap = $("buyerMapEl");
  const emptyEl = $("buyerMapEmpty");
  const badge = $("mapCountBadge");
  if (!mapWrap) return;
  showBuyerMapLoading(false);

  if (typeof L === "undefined" && window.tfWhenLeaflet && window.tfWhenLeaflet(() => renderBuyerMap(cards))) return;
  if (typeof L === "undefined") {
    mapWrap.innerHTML = `<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--muted,#64748b); font-size:12px; padding:20px; text-align:center;">Map library failed to load. Check your connection and reload the page.</div>`;
    return;
  }

  const points = (cards || []).filter(c =>
    c.latitude !== null && c.latitude !== undefined &&
    c.longitude !== null && c.longitude !== undefined &&
    !(c.latitude === 0 && c.longitude === 0)
  );

  // The feed is one page of the matching buyers, so say how many the map leaves out (Re-test 8 B6)
  if (badge) badge.textContent = _lastBuyerFeedTotal > points.length
    ? `${points.length} of ${_lastBuyerFeedTotal.toLocaleString()} matching buyers plotted (first page of the list order)`
    : `${points.length} buyer${points.length === 1 ? "" : "s"} plotted`;
  if (emptyEl) emptyEl.classList.toggle("hidden", points.length > 0);

  if (!_buyerLeafletMap) {
    // UK+IE-fitted bounds, not a fixed low zoom -- kept consistent with the Planning Leads and
    // Supplier Intelligence maps (masked here by the synchronous fitBounds() below, but the
    // initial instantiation should still read as "UK", not "Europe", if that ever becomes visible).
    _buyerLeafletMap = L.map(mapWrap, { scrollWheelZoom: true }).fitBounds([[49.8, -8.6], [60.9, 1.8]]);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(_buyerLeafletMap);
    // Many buyers only resolve to a city-level fallback coordinate rather than a real
    // address (see resolve_authority_coords server-side), so dozens of pins can land on
    // the exact same point and fully hide each other. Cluster them into a count bubble
    // that expands on click/zoom instead. Falls back to a plain layer if the clustering
    // plugin didn't load, so the map still works, just without grouping.
    _buyerMapMarkersLayer = typeof L.markerClusterGroup === "function"
      ? L.markerClusterGroup({ maxClusterRadius: 45, spiderfyOnMaxZoom: true, showCoverageOnHover: false })
      : L.layerGroup();
    _buyerMapMarkersLayer.addTo(_buyerLeafletMap);
  } else {
    _buyerMapMarkersLayer.clearLayers();
  }

  // Draw the "measure from" radius as a circle, same idea as a property portal's search-area
  // overlay, so it's visible which buyers are actually inside vs. just near the filter.
  if (_buyerMapRadiusCircle) {
    _buyerLeafletMap.removeLayer(_buyerMapRadiusCircle);
    _buyerMapRadiusCircle = null;
  }
  if (_buyerFilterState.radius > 0 && _buyerFilterState.userLat != null && _buyerFilterState.userLon != null) {
    _buyerMapRadiusCircle = L.circle([_buyerFilterState.userLat, _buyerFilterState.userLon], {
      radius: _buyerFilterState.radius * 1000, // km -> metres
      color: "#2563eb",
      weight: 1.5,
      fillColor: "#2563eb",
      fillOpacity: 0.06
    }).addTo(_buyerLeafletMap);
  }

  // Always resize after the tab/modal becomes visible, or Leaflet renders into a 0×0 box.
  setTimeout(() => _buyerLeafletMap.invalidateSize(), 0);

  if (points.length === 0) return;

  const fmtBubble = (val) => val >= 1e6 ? `£${(val / 1e6).toFixed(1)}m` : (val >= 1e3 ? `£${Math.round(val / 1e3)}k` : `£${Math.round(val || 0)}`);

  const bounds = [];
  points.forEach(c => {
    const lat = c.latitude, lon = c.longitude;
    bounds.push([lat, lon]);
    const bubbleColor = c.match_score >= 80 ? "#10b981" : (c.match_score >= 65 ? "#2563eb" : "#d97706");
    const icon = L.divIcon({
      className: "buyer-map-pin",
      html: `
        <div class="buyer-map-pin__bubble" style="background:${bubbleColor};" title="${escapeHtml(c.authority_name)}">
          ${fmtBubble(c.total_spend || 0)}
        </div>
        <div class="buyer-map-pin__tip" style="border-top-color:${bubbleColor};"></div>
      `,
      iconAnchor: [28, 34]
    });
    const marker = L.marker([lat, lon], { icon });
    marker.on("click", () => openBuyerProfileDrawer(c.authority_name));
    marker.bindTooltip(
      `<strong>${escapeHtml(displayName(c.authority_name))}</strong><br>${escapeHtml(c.buyer_type || "")}${c.coords_approximate ? "<br><em>Approximate location</em>" : ""}`,
      { direction: "top", offset: [0, -30] }
    );
    marker.addTo(_buyerMapMarkersLayer);
  });

  // Fit to the markers, extended to cover the full radius circle if one's drawn — otherwise
  // a tight cluster of matches near one edge of the circle would fit tight around just them
  // and crop the circle that's supposed to show the whole searched area.
  const fitBounds = _buyerMapRadiusCircle ? L.latLngBounds(bounds).extend(_buyerMapRadiusCircle.getBounds()) : L.latLngBounds(bounds);
  if (bounds.length === 1 && !_buyerMapRadiusCircle) {
    _buyerLeafletMap.setView(bounds[0], 11);
  } else {
    _buyerLeafletMap.fitBounds(fitBounds, { padding: [40, 40], maxZoom: 12 });
  }
}

function initBuyerIntelligenceEvents() {
  window.openBuyerIntelligenceModal = openBuyerIntelligenceModal;
  window.closeBuyerIntelligenceModal = closeBuyerIntelligenceModal;
  window.openBuyerProfileDrawer = openBuyerProfileDrawer;
  window.closeBuyerProfileDrawer = closeBuyerProfileDrawer;
  window.refreshBuyerIntelligenceView = refreshBuyerIntelligenceView;

  $("btnBuyerIntelligence")?.addEventListener("click", openBuyerIntelligenceModal);
  $("buyerIntelClose")?.addEventListener("click", closeBuyerIntelligenceModal);
  $("buyerDrawerClose")?.addEventListener("click", closeBuyerProfileDrawer);

  const tabFeedBtn = $("tabBtnOpportunityFeed");
  const tabRadarBtn = $("tabBtnOpportunityRadar");
  const tabMapBtn = $("tabBtnBuyerMap");
  const tabFeedView = $("tabViewOpportunityFeed");
  const tabRadarView = $("tabViewOpportunityRadar");
  const tabMapView = $("tabViewBuyerMap");

  const buyerTabButtons = [tabFeedBtn, tabRadarBtn, tabMapBtn].filter(Boolean);
  const buyerTabViews = { feed: tabFeedView, radar: tabRadarView, map: tabMapView };

  const activateBuyerTab = (which, btn) => {
    _activeBuyerTab = which;
    buyerTabButtons.forEach(b => {
      const isActive = b === btn;
      b.classList.toggle("active", isActive);
      b.style.background = isActive ? "var(--surface, #fff)" : "transparent";
      b.style.color = isActive ? "var(--primary, #2563eb)" : "var(--muted, #64748b)";
    });
    Object.entries(buyerTabViews).forEach(([key, view]) => {
      if (view) view.classList.toggle("hidden", key !== which);
    });
    if (which === "map") {
      if (_buyerFeedPending) {
        // A search/filter change is still in flight — show the spinner rather than a
        // misleading "0 buyers plotted" that renderOpportunityFeed will correct moments later.
        showBuyerMapLoading(true);
      } else {
        // Leaflet needs a visible, sized container — (re)draw once the tab is shown.
        requestAnimationFrame(() => renderBuyerMap(_lastBuyerFeedCards));
      }
    }
  };

  tabFeedBtn?.addEventListener("click", () => activateBuyerTab("feed", tabFeedBtn));
  tabRadarBtn?.addEventListener("click", () => activateBuyerTab("radar", tabRadarBtn));
  tabMapBtn?.addEventListener("click", () => activateBuyerTab("map", tabMapBtn));

  const triggerDebouncedRefresh = () => {
    if (_buyerDebounceTimer) clearTimeout(_buyerDebounceTimer);
    _buyerDebounceTimer = setTimeout(refreshBuyerIntelligenceView, 250);
  };

  const updateSliderLabels = () => {
    const minVal = parseFloat($("rngMinSpendFilter")?.value || "0");
    const radVal = parseFloat($("rngRadiusFilter")?.value || "0");
    const lblMin = $("lblMinSpendVal");
    if (lblMin) {
      lblMin.textContent = minVal >= 1e6 ? `£${(minVal/1e6).toFixed(1)}M+` : (minVal >= 1e3 ? `£${(minVal/1e3).toFixed(0)}k+` : `£0`);
    }
    const lblRad = $("lblRadiusVal");
    if (lblRad) {
      lblRad.textContent = radVal > 0 ? `${radVal} mi` : "Any distance";
    }
  };

  $("txtBuyerSearchSidebar")?.addEventListener("input", triggerDebouncedRefresh);
  $("txtBuyerSearchSidebar")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("feedCardsList")?.addEventListener("click", (e) => {
    const sug = e.target.closest("[data-buyer-suggest]");
    if (!sug) return;
    e.preventDefault();
    const box = $("txtBuyerSearchSidebar");
    if (box) box.value = sug.getAttribute("data-buyer-suggest");
    refreshBuyerIntelligenceView();
  });
  // A buyer's name or Profile button in the feed cards and the renewals table opens its profile. The name travels in a
  // data attribute, so names with an apostrophe ("St John's") open too.
  const openBuyerFrom = (e) => {
    const el = e.target.closest("[data-buyer-open]");
    if (el) openBuyerProfileDrawer(el.getAttribute("data-buyer-open"));
  };
  $("feedCardsList")?.addEventListener("click", openBuyerFrom);
  $("radarTableBody")?.addEventListener("click", openBuyerFrom);
  $("selBuyerTypeFilter")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("rngMinSpendFilter")?.addEventListener("input", () => {
    updateSliderLabels();
    triggerDebouncedRefresh();
  });
  $("rngMinSpendFilter")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("rngRadiusFilter")?.addEventListener("input", () => {
    updateSliderLabels();
    triggerDebouncedRefresh();
  });
  $("rngRadiusFilter")?.addEventListener("change", refreshBuyerIntelligenceView);

  // ── BASE LOCATION CONTROLS (GPS & CITY SELECTOR) ──────────────────────────
  const btnGps = $("btnUseBrowserLocation");
  const selCity = $("selBuyerLocationCity");
  const txtCustom = $("txtBuyerLocationCustom");
  const lblStatus = $("lblLocationStatus");

  if (btnGps) {
    btnGps.addEventListener("click", () => {
      tfRequestGpsLocation(btnGps, lblStatus, (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        _buyerFilterState.userLat = lat;
        _buyerFilterState.userLon = lon;
        _buyerFilterState.locationLabel = "Your GPS Location";

        if (lblStatus) {
          tfLocationNote(lblStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${lat.toFixed(2)}, ${lon.toFixed(2)})` });
        }

        let gpsOpt = selCity?.querySelector("option[value='gps']");
        if (!gpsOpt && selCity) {
          gpsOpt = document.createElement("option");
          gpsOpt.value = "gps";
          gpsOpt.textContent = "📍 Current GPS Location";
          selCity.insertBefore(gpsOpt, selCity.firstChild);
        }
        if (selCity) selCity.value = "gps";
        if (txtCustom) txtCustom.classList.add("hidden");

        // Auto-set radius to 25 mi if currently 0 (Any distance)
        const rngRadius = $("rngRadiusFilter");
        if (rngRadius && parseFloat(rngRadius.value) === 0) {
          rngRadius.value = "25";
          _buyerFilterState.radius = milesToKm(25);
          const lblRad = $("lblRadiusVal");
          if (lblRad) lblRad.textContent = "25 mi";
        }

        if (window.showToast) window.showToast("Location updated from your GPS!", "success");
        refreshBuyerIntelligenceView();
      });
    });
  }

  if (selCity) {
    selCity.addEventListener("change", () => {
      const val = selCity.value;
      if (val === "custom") {
        if (txtCustom) {
          txtCustom.classList.remove("hidden");
          txtCustom.focus();
        }
        if (lblStatus) tfLocationNote(lblStatus, "Enter a UK postcode or city name below");
      } else if (val === "profile" && window._profileOrigin) {
        if (txtCustom) txtCustom.classList.add("hidden");
        _buyerFilterState.userLat = window._profileOrigin.lat;
        _buyerFilterState.userLon = window._profileOrigin.lon;
        _buyerFilterState.locationLabel = window._profileOrigin.pc;
        if (lblStatus) tfLocationNote(lblStatus, `Measuring distance from ${window._profileOrigin.pc} (your company profile)`);
        refreshBuyerIntelligenceView();
      } else if (val === "gps") {
        if (txtCustom) txtCustom.classList.add("hidden");
        if (lblStatus) tfLocationNote(lblStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${_buyerFilterState.userLat.toFixed(2)}, ${_buyerFilterState.userLon.toFixed(2)})` });
        refreshBuyerIntelligenceView();
      } else {
        if (txtCustom) txtCustom.classList.add("hidden");
        const preset = UK_BUYER_CITY_COORDS[val.toLowerCase()] || UK_BUYER_CITY_COORDS["london"];
        _buyerFilterState.userLat = preset.lat;
        _buyerFilterState.userLon = preset.lon;
        _buyerFilterState.locationLabel = preset.name;
        if (lblStatus) tfLocationNote(lblStatus, { text: "Measuring distance from ", strong: preset.name });
        refreshBuyerIntelligenceView();
      }
    });
  }

  if (txtCustom) {
    const handleCustomLocation = async () => {
      const txt = txtCustom.value.trim();
      if (!txt) return;
      if (lblStatus) tfLocationNote(lblStatus, "Looking up location…");
      const found = await resolveLocationAsync(txt);
      if (found) {
        _buyerFilterState.userLat = found.lat;
        _buyerFilterState.userLon = found.lon;
        _buyerFilterState.locationLabel = found.name === txt ? txt : `${txt} (~${found.name})`;
        if (lblStatus) tfLocationNote(lblStatus, { text: "📍 Centered on ", strong: found.name, after: found.name === txt ? "" : ` (${txt})` });
        refreshBuyerIntelligenceView();
      } else if (lblStatus) {
        tfLocationNote(lblStatus, `⚠️ Couldn’t find “${txt}”. Enter a UK postcode (e.g. CM9 5ED) or a city name.`);
      }
    };
    txtCustom.addEventListener("change", handleCustomLocation);
    txtCustom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleCustomLocation();
      }
    });
  }

  $("chkRenewalsSoon")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("chkRadarAllCategories")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("chkRadarEndingSoon")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("chkOpenToNew")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("chkFrameworksOnly")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("selFeedSort")?.addEventListener("change", refreshBuyerIntelligenceView);
  $("selFeedMinMatch")?.addEventListener("change", refreshBuyerIntelligenceView);

  const chipsContainer = $("feedCategoryChips");
  if (chipsContainer) {
    chipsContainer.addEventListener("click", (e) => {
      const btn = e.target.closest(".buyer-chip");
      if (!btn) return;
      chipsContainer.querySelectorAll(".buyer-chip").forEach(c => {
        c.classList.remove("active");
        c.style.background = "var(--surface,#fff)";
        c.style.color = "var(--text,#334155)";
        c.style.borderColor = "var(--border,#cbd5e1)";
      });
      btn.classList.add("active");
      btn.style.background = "var(--primary,#2563eb)";
      btn.style.color = "#fff";
      btn.style.borderColor = "var(--primary,#2563eb)";
      const chipKey = btn.getAttribute("data-chip") || "all";
      _buyerFilterState.category = chipKey;

      if (chipKey === "near_you") {
        const rng = $("rngRadiusFilter");
        if (rng && parseFloat(rng.value) === 0) {
          rng.value = "25";
          _buyerFilterState.radius = milesToKm(25);
          const lblRad = $("lblRadiusVal");
          if (lblRad) lblRad.textContent = "25 mi";
        }
      }

      refreshBuyerIntelligenceView();
    });
  }

}

  // User documents drag & drop setup
  const zone = $("profileUploadZone");
  if (zone) {
    ["dragenter", "dragover"].forEach(eventName => {
      zone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add("profile-upload-zone--active");
      }, false);
    });

    ["dragleave", "drop"].forEach(eventName => {
      zone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.remove("profile-upload-zone--active");
      }, false);
    });

    zone.addEventListener("drop", async (e) => {
      const dt = e.dataTransfer;
      const files = dt && dt.files ? Array.from(dt.files) : [];
      if (files.length > 0) {
        for (const f of files) {
          await uploadUserDocument(f);
        }
      }
    }, false);
  }
  profileBindUploadTriggers();


// ── Buyer and Supplier profiles as plain models (Phase 3 step 14) ─────────────────────────────────────────────────
// Each part of the supplier profile panel and of the buyer drawer is worked out into a plain model here; React
// (frontend/src/screens/IntelProfiles.tsx) draws it, or, when React is not loaded, the *Html() function next to it draws
// exactly the same markup. Links and buttons carry what they open in data attributes, handled by one listener below
// (no inline handlers, so names with an apostrophe or a quote work).

function intelDraw(name, el, m, html) {
  if (!window.TFDraw || !window.TFDraw(name, el, m)) el.innerHTML = html(m);
}

document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest("a[data-open-notice], a[data-authority-name], a[data-supplier-name], [data-sd-action]");
  if (!t) return;
  if (t.hasAttribute("data-open-notice")) { openNoticeUrl(e, t.getAttribute("href"), t.getAttribute("data-open-notice")); return; }
  if (t.hasAttribute("data-authority-name")) { e.preventDefault(); openBuyerProfileDrawer(t.getAttribute("data-authority-name")); return; }
  if (t.hasAttribute("data-supplier-name")) { e.preventDefault(); openSupplierIntelligenceForTender(t.getAttribute("data-supplier-name")); return; }
  const id = Number(t.getAttribute("data-supplier-id"));
  const act = t.getAttribute("data-sd-action");
  if (act === "playbook") { const award = t.getAttribute("data-award-id"); if (window.showBDPlaybookModal) window.showBDPlaybookModal(id, award ? Number(award) : undefined); }
  else if (act === "summary") { if (window.showSupplierSummaryModal) window.showSupplierSummaryModal(id); }
  else if (act === "invite") { if (window.openSubcontractorInvite) window.openSubcontractorInvite(id); }
  else if (act === "download") {
    if (typeof window.downloadSupplierReportDocx === "function") window.downloadSupplierReportDocx(id, t);
    else (window.showToastError || alert)("Download failed to start — please reload the page and try again.");
  }
});

// The link to an award's own notice (opened through openNoticeUrl, which finds old Find a Tender notices by title)
function supplierNoticeModel(a, isSummary) {
  return a && a.notice_url ? { url: String(a.notice_url), title: String(a.tender_title || ""), summary: !!isSummary } : null;
}
function supplierNoticeHtml(n) {
  if (!n) return "";
  const style = n.summary
    ? "color: #2563eb; font-weight: 700; font-size: 11px; text-decoration: underline; cursor: pointer;"
    : "font-size: 11px; color: var(--primary, #2563eb); font-weight: 700; text-decoration: underline; cursor: pointer;";
  return `<a href="${esc(n.url)}" data-open-notice="${esc(n.title)}" target="_blank" rel="noopener noreferrer" style="${style}">${n.summary ? "View Official Award Notice ↗" : "View Notice ↗"}</a>`;
}
function buildSupplierNoticeHtml(a, isSummary) { return supplierNoticeHtml(supplierNoticeModel(a, isSummary)); }

// A supplier's email, phone and website: from the notice, else what the contact lookup found on its own website, else a
// "Find contact details" button (the lookup runs only when asked). Each is one item: a link, the button, "Not found" or
// (website only) a search link.
function supplierContactModel(s) {
  const usable = (v) => (v && !/not available|n\/a/i.test(String(v)) ? String(v) : "");
  const fc = s.found_contacts || null;
  const found = fc && (fc.status === "found" || fc.status === "partial") ? fc : null;
  const lookingUp = !fc;
  const pending = s.id ? { t: "pending", id: String(s.id) } : { t: "muted", text: "Not found", title: "Not on the tender notice" };
  const missing = { t: "muted", text: "Not found", title: "Not on the tender notice or on the company's website" };
  const fromList = (values, href) => ({ t: "a", href: href(values[0]), text: String(values[0]), more: values.slice(1).map(String), site: true, blank: false });

  const noticeEmail = usable(s.email);
  const emails = found ? (found.emails || []) : [];
  const email = noticeEmail ? { t: "a", href: "mailto:" + noticeEmail, text: noticeEmail, more: [], site: false, blank: false }
    : emails.length ? fromList(emails, (e) => "mailto:" + e) : (lookingUp ? pending : missing);

  const noticePhone = usable(s.phone);
  const phones = found ? (found.phones || []) : [];
  const phone = noticePhone ? { t: "a", href: "tel:" + noticePhone, text: noticePhone, more: [], site: false, blank: false }
    : phones.length ? fromList(phones, (p) => "tel:" + String(p).replace(/\s+/g, "")) : (lookingUp ? pending : missing);

  const noticeSite = usable(s.website);
  const siteUrl = noticeSite ? (noticeSite.startsWith("http") ? noticeSite : "https://" + noticeSite) : (found && found.website) || "";
  let website;
  if (siteUrl) {
    const shown = (noticeSite || found.website).replace(/^https?:\/\//, "").replace(/\/$/, "");
    website = { t: "a", href: siteUrl, text: shown + " ↗", more: [], site: !noticeSite, blank: true };
  } else if (lookingUp) {
    website = pending;
  } else {
    website = { t: "search", href: `https://www.google.com/search?q=${encodeURIComponent((s.name || "") + " UK website")}` };
  }
  const exactLinkedin = found && found.social && found.social.linkedin;
  const linkedinUrl = exactLinkedin || `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(s.name || "")}`;
  return { email, phone, website, linkedinUrl: String(linkedinUrl), linkedinExact: !!exactLinkedin, lookingUp };
}
function contactItemHtml(it, underline) {
  if (it.t === "pending") return `<button type="button" class="fai-link" data-find-contacts="${esc(it.id)}" title="Looks the company up on Companies House and its own website. Runs only when you ask.">Find contact details</button>`;
  if (it.t === "muted") return `<span style="color:var(--muted,#94a3b8); font-weight:normal;" title="${esc(it.title)}">${esc(it.text)}</span>`;
  if (it.t === "search") return `<a href="${esc(it.href)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary, #2563eb); font-size:11px; text-decoration:underline;" title="Not found automatically: search for it">🔍 Find Website ↗</a>`;
  const style = `color:var(--primary, #2563eb); font-weight:700;${underline ? " text-decoration:underline;" : ""}`;
  return `<a href="${esc(it.href)}"${it.blank ? ' target="_blank" rel="noopener noreferrer"' : ""} style="${style}">${esc(it.text)}</a>`
    + (it.more.length ? ` <span style="color:var(--muted,#94a3b8); font-size:10px;" title="${esc(it.more.join(", "))}">+${it.more.length}</span>` : "")
    + (it.site ? ' <span style="color:var(--muted,#94a3b8); font-size:10px; font-weight:600;" title="Found on the company\'s own website">· from website</span>' : "");
}
// The same as HTML, for the AI Summary and BD Playbook windows
function supplierContactDisplays(s, opts = {}) {
  const m = supplierContactModel(s);
  const u = !!opts.underline;
  return { email: contactItemHtml(m.email, u), phone: contactItemHtml(m.phone, u), website: contactItemHtml(m.website, u),
    linkedinUrl: m.linkedinUrl, linkedinExact: m.linkedinExact, lookingUp: m.lookingUp };
}

// A supplier that is on the Charity Commission register: its charity number, latest income and the charity's own
// contact details. Everything here comes from the public register, so it says so.
function charityModel(c) {
  if (!c || !c.charity_number) return null;
  const site = safeHttpUrl(c.website);
  const about = c.activities ? String(c.activities) : "";
  return { number: String(c.charity_number), url: safeHttpUrl(c.url), income: c.income != null ? formatCurrencyVal(c.income) : null,
    yearEnd: c.year_end ? String(c.year_end) : "", site: site ? { href: site, text: String(c.website).replace(/^https?:\/\//i, "") } : null,
    email: c.email ? String(c.email) : "", phone: c.phone ? String(c.phone) : "", about: about ? about.slice(0, 260) + (about.length > 260 ? "…" : "") : "" };
}
function charityHtml(m) {
  if (!m) return "";
  const link = m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary,#2563eb); font-weight:700; text-decoration:underline;">#${esc(m.number)} ↗</a>` : `#${esc(m.number)}`;
  const income = m.income != null ? ` · latest income <strong>${esc(m.income)}</strong>${m.yearEnd ? ` (year to ${esc(m.yearEnd)})` : ""}` : "";
  const site = m.site ? `<a href="${esc(m.site.href)}" target="_blank" rel="noopener noreferrer">${esc(m.site.text)}</a>` : "";
  const contact = [site, esc(m.email), esc(m.phone)].filter(Boolean).join(" · ");
  const about = m.about ? `<div style="margin-top:4px;">${esc(m.about)}</div>` : "";
  return `<div class="charity-line" style="font-size:11.5px; color:var(--muted,#475569); margin-top:6px;">🎗️ <strong>Registered charity</strong> ${link}${income}${contact ? `<div>Contact on the register: ${contact}</div>` : ""}${about}</div>`;
}
function charityLineHtml(c) { return charityHtml(charityModel(c)); }

// Grants (UKRI Gateway to Research) are shown beside a supplier's contracts and on the funder's profile, but they
// are never part of the contract figures: the server keeps them in their own table.
function grantsModel(g, mode) {
  if (!g || !g.count) return null;
  const items = g.items || [];
  return {
    mode,
    headline: mode === "supplier"
      ? `${g.count} grant${g.count === 1 ? "" : "s"} · ${formatCurrencyVal(g.total_value)} awarded`
      : `${g.count} grants to ${g.recipients} organisations · ${formatCurrencyVal(g.total_value)} awarded`,
    top: mode === "funder" && (g.top_recipients || []).length
      ? g.top_recipients.slice(0, 5).map((r) => `${r.supplier_name} (${formatCurrencyVal(r.total_value)})`).join(" · ") : "",
    rows: items.map((x) => ({
      funder: String(x.funder ?? ""), supplier: String(x.supplier_name ?? ""), url: safeHttpUrl(x.url), title: String(x.title ?? ""),
      value: x.value_gbp == null ? "Value not stated" : formatCurrencyVal(x.value_gbp), programme: String(x.programme || ""),
      when: String(x.start_date || "") + (x.end_date ? " to " + x.end_date : ""), status: x.status ? String(x.status) : "",
    })),
    more: g.count > items.length ? `Showing the newest ${items.length} of ${g.count} grants.` : "",
  };
}
function grantsHtml(m) {
  if (!m) return "";
  const rows = m.rows.map((x) => {
    const funder = m.mode === "supplier"
      ? `<a href="#" data-authority-name="${esc(x.funder)}" title="Open the buyer profile for ${esc(x.funder)}">${esc(x.funder)}</a>`
      : `<strong>${esc(x.supplier)}</strong>`;
    const link = x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)} ↗</a>` : esc(x.title);
    return `<div style="padding:10px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;">
      <div style="display:flex; justify-content:space-between; gap:12px; align-items:flex-start;">
        <div style="font-weight:700; line-height:1.3;">${link}</div>
        <div style="font-weight:800; color:#059669; white-space:nowrap;">${esc(x.value)}</div>
      </div>
      <div style="color:var(--muted,#64748b); margin-top:3px; display:flex; gap:10px; flex-wrap:wrap;">
        <span>${funder}</span><span>${esc(x.programme)}</span><span>${esc(x.when)}</span>${x.status ? `<span>${esc(x.status)}</span>` : ""}
      </div></div>`;
  }).join("");
  const more = m.more ? `<div style="font-size:11px; color:var(--muted,#64748b); margin-top:8px;">${esc(m.more)}</div>` : "";
  const top = m.top ? `<div style="font-size:11.5px; margin:8px 0 4px;"><strong>Largest recipients:</strong> ${esc(m.top)}</div>` : "";
  return `<div class="grants-panel" style="background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px; margin-top:20px;">
    <h4 style="margin:0 0 4px; font-size:14px; font-weight:700;">🔬 Grant funding <span style="font-weight:600; color:var(--muted,#64748b);">${esc(m.headline)}</span></h4>
    <div style="font-size:11px; color:var(--muted,#64748b);">Innovate UK grants from UKRI Gateway to Research. Grants are not contracts and are not counted in the contract totals${m.mode === "supplier" ? " or the date filter" : ""}.</div>
    ${top}${rows}${more}</div>`;
}
function grantsPanelHtml(g, mode) { return grantsHtml(grantsModel(g, mode)); }

// The supplier profile panel: header (badges, contacts, charity, action buttons), KPI cards, the buyers it has won from,
// its CPV sectors, every award notice and its grants.
function supplierPanelModel(data, supplierId, dateRange, alsoAs) {
  const s = data.supplier || {};
  const m = data.metrics || {};
  const sid = String(s.id ?? "");
  const hasCh = s.company_number && !s.company_number.toLowerCase().includes("not available") && !s.company_number.toLowerCase().includes("n/a");
  const chUrl = s.ch_profile_url || (hasCh && !s.company_number.startsWith("CF") ? `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(s.company_number)}` : "");
  const known = m.known_route_awards ?? 0;
  return {
    id: sid,
    alsoAs: (alsoAs || []).map(String),
    name: displayName(s.name),
    watch: watchModel("supplier", s.id != null ? s.id : supplierId, s.name, "supplier_intelligence"),
    sme: s.sme_status === "SME" ? "sme" : (s.sme_status === "Unclassified" || !s.sme_status) ? "unclassified" : "large",
    vcse: s.vcse_status === "VCSE",
    dateRange: dateRange && dateRange !== "all" ? { label: String(dateRange).toUpperCase(), since: String(data.start_date || "") } : null,
    ch: hasCh ? { number: String(s.company_number), url: chUrl ? String(chUrl) : "" } : null,
    region: String(s.region || "UK"),
    contacts: supplierContactModel(s),
    address: s.address ? String(s.address) : "",
    charity: charityModel(s.charity),
    nonComp: m.non_competitive_awards > 0
      ? { count: String(m.non_competitive_awards), known: String(known), ratio: String(m.non_competitive_ratio), unknown: m.unknown_route_awards ? String(m.unknown_route_awards) : "" } : null,
    kpi: {
      won: String(m.direct_awards !== undefined ? m.direct_awards : m.total_awards), valued: String(m.valued_direct_awards ?? 0),
      value: formatCurrencyVal(m.total_value), avg: formatCurrencyVal(m.avg_value),
      fw: m.framework_appointments > 0 ? { places: String(m.framework_places ?? m.framework_appointments), ceiling: formatCurrencyVal(m.framework_largest_ceiling || 0) } : null,
      nonComp: m.non_competitive_awards > 0, ratio: known > 0 ? m.non_competitive_ratio + "%" : "n/a",
      routes: `${m.non_competitive_awards} of ${known} with a stated route${m.unknown_route_awards ? " · " + m.unknown_route_awards + " not stated" : ""}`,
    },
    authorities: (m.top_authorities || []).map((a) => ({ name: String(a.authority_name ?? ""), href: buyerDeepLinkUrl(a.authority_name), count: String(a.count),
      value: formatCurrencyVal(a.total_value), avg: formatCurrencyVal(a.count > 0 ? a.total_value / a.count : 0) })),
    cpv: (m.cpv_sectors || []).map((c) => ({ code: String(c.cpv_code ?? ""), desc: String(c.cpv_description ?? ""), awards: `${c.count} award${c.count === 1 ? "" : "s"}` })),
    awards: (data.awards || []).map((a) => ({
      id: String(a.id ?? ""), title: String(a.tender_title ?? ""), authority: String(a.authority_name ?? ""), source: String(a.source_portal ?? ""),
      noticeType: a.notice_type ? String(a.notice_type) : "",
      route: a.is_competitive == null ? { kind: "unknown", label: String(a.procurement_type || "Route not stated") }
        : a.is_competitive ? { kind: "open", label: String(a.procurement_type || "Open Competition") } : { kind: "direct", label: String(a.procurement_type || "Without Competition") },
      cpv: a.cpv_code ? { code: String(a.cpv_code), desc: a.cpv_description ? "– " + a.cpv_description : "" } : null,
      duration: a.contract_duration ? String(a.contract_duration) : "",
      ceilingCopy: !!a.ceiling_copy, value: formatCurrencyVal(a.contract_value, a.currency), overCeiling: !!a.over_ceiling, framework: !!a.is_framework,
      note: String(a.value_note || ""), date: String(a.date_signed || "—"), notice: supplierNoticeModel(a, false),
    })),
    grants: grantsModel(data.grants, "supplier"),
  };
}

function drawSupplierPanel(panel, m) { _lastSupplierPanelModel = m; intelDraw("supplierPanel", panel, m, supplierPanelHtml); }

function supplierPanelHtml(m) {
  const k = m.kpi;
  const c = m.contacts;
  const badge = (title, style, text) => `<div title="${esc(title)}" style="font-size:10px; color:${style}; padding:1px 5px; border-radius:4px; font-weight:700; margin-top:3px; display:inline-block;">${text}</div>`;
  const smeBadge = m.sme === "sme"
    ? '<span class="badge-sme" title="🌱 Small &amp; Medium Enterprise (SME): Business verified with &lt;250 employees and turnover ≤ €50M.">🌱 SME Verified</span>'
    : m.sme === "unclassified"
      ? '<span class="badge-unclassified" style="background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;" title="❓ Unclassified: Size criteria pending verification against Companies House">❓ Size Unclassified</span>'
      : '<span class="badge-non-sme" title="🏢 Non-SME Enterprise: Large corporation with ≥250 employees or turnover &gt; €50M.">🏢 Non-SME Enterprise</span>';
  const vcseBadge = m.vcse ? '<span class="badge-vcse" title="🤝 Voluntary, Community &amp; Social Enterprise (VCSE): Non-profit organisation, registered charity, or social enterprise.">🤝 VCSE Sector</span>' : "";
  const dateRange = m.dateRange
    ? `<span style="background:#eff6ff; color:#1e40af; border:1px solid #bfdbfe; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:700;">📅 Date Filter: ${esc(m.dateRange.label)} (showing awards signed since ${esc(m.dateRange.since)})</span>`
    : `<span style="background:var(--surface-2,#f1f5f9); color:var(--muted,#64748b); border:1px solid var(--border,#cbd5e1); padding:2px 8px; border-radius:6px; font-size:11px; font-weight:600;">📅 Date Filter: All Time</span>`;
  const ch = m.ch
    ? (m.ch.url ? `<a href="${esc(m.ch.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary, #2563eb); font-weight:700; text-decoration:underline;">#${esc(m.ch.number)} ↗</a>` : `#${esc(m.ch.number)}`)
    : '<span style="color:var(--muted,#94a3b8);">Not available</span>';
  const nonComp = m.nonComp
    ? `<div style="margin-top:12px; padding:10px 14px; background:#fffbe8; border:1px solid #fde68a; border-radius:8px; font-size:12px; color:#92400e; display:flex; align-items:center; gap:8px;">
          <span style="font-size:16px;">⚠️</span>
          <div><strong>Non-Competitive Win Intelligence:</strong> This supplier has won <strong>${esc(m.nonComp.count)}</strong> of <strong>${esc(m.nonComp.known)}</strong> contracts with a stated route without open competition (${esc(m.nonComp.ratio)}%).${m.nonComp.unknown ? ` ${esc(m.nonComp.unknown)} more do not state a route.` : ""}</div>
         </div>`
    : "";
  const authorities = m.authorities.map((a) => `
      <div style="padding:10px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
          <div style="font-weight:700; font-size:12.5px;">🏛️ <a class="sd-auth-link" href="${esc(a.href)}" data-authority-name="${esc(a.name)}" title="Open Buyer Profile for ${esc(a.name)}" style="color:var(--text, #0f172a); text-decoration:none;">${esc(a.name)} <span style="font-size:10px; opacity:.7;">↗</span></a></div>
          <div style="text-align:right; flex-shrink:0;">
            <span style="font-weight:800; color:var(--primary, #2563eb);">${esc(a.count)} won</span>
            <span style="color:#059669; font-weight:700; font-size:11.5px; margin-left:6px;">(${esc(a.value)})</span>
          </div>
        </div>
        <div style="font-size:11px; color:var(--muted, #64748b); margin-top:3px; display:flex; gap:10px; flex-wrap:wrap;">
          <span>Avg contract size: <strong>${esc(a.avg)}</strong></span>
        </div>
      </div>
    `).join("") || '<div style="font-size:12px; color:var(--muted, #64748b);">No authority stats available</div>';
  const cpv = m.cpv.map((x) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;">
        <div>
          <span style="font-weight:700; color:var(--text, #0f172a); font-family:monospace;">[${esc(x.code)}]</span>
          <span style="color:var(--muted, #64748b); margin-left:4px;">${esc(x.desc)}</span>
        </div>
        <span style="font-weight:700; color:var(--text, #0f172a);">${esc(x.awards)}</span>
      </div>
    `).join("") || '<div style="font-size:12px; color:var(--muted, #64748b);">No CPV stats available</div>';
  const awards = m.awards.map((a) => {
    const route = a.route.kind === "unknown" ? `<span class="badge-proc-open" style="opacity:.75">${esc(a.route.label)}</span>`
      : a.route.kind === "open" ? `<span class="badge-proc-open">${esc(a.route.label)}</span>` : `<span class="badge-proc-direct">⚠️ ${esc(a.route.label)}</span>`;
    const notice = supplierNoticeHtml(a.notice);
    return `
        <tr style="border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;">
          <td style="padding:12px;">
            <div style="font-weight:700; color:var(--text, #0f172a); font-size:13px; line-height:1.3;">${esc(a.title)}</div>
            <div style="font-size:11px; color:var(--muted, #64748b); margin-top:4px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>🏛️ <strong>${esc(a.authority)}</strong></span>
              <span>·</span>
              <span>📍 Source: <strong>${esc(a.source)}</strong></span>
              ${a.noticeType ? `<span style="margin-left:8px; background:var(--surface-2,#f1f5f9); padding:1px 5px; border-radius:4px; border:1px solid var(--border,#cbd5e1); font-size:10px;">📋 ${esc(a.noticeType)}</span>` : ""}
            </div>
            <div style="font-size:11px; color:var(--muted, #475569); margin-top:4px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${a.cpv ? `<span style="margin-right:8px;">🏷️ <strong>CPV ${esc(a.cpv.code)}</strong> ${esc(a.cpv.desc)}</span>` : ""}
              ${a.duration ? `<span>⏱️ <strong>Duration:</strong> ${esc(a.duration)}</span>` : ""}
            </div>
          </td>
          <td style="padding:12px; font-weight:800; color:#059669; font-size:13px; white-space:nowrap; vertical-align:top;">
            ${a.ceilingCopy ? `<span style="color:var(--muted, #64748b); font-weight:700;">Not published</span>${badge(a.note, "#92400e; background:#fffbeb; border:1px solid #fde68a", "Shared value, not counted")}` : esc(a.value)}
            ${a.overCeiling ? badge(a.note, "#92400e; background:#fffbeb; border:1px solid #fde68a", "Not counted: too large to trust") : ""}
            ${a.framework ? badge(a.note, "#1e40af; background:#eff6ff; border:1px solid #bfdbfe", "🏛️ Framework Ceiling (Shared)") : ""}
          </td>
          <td style="padding:12px; white-space:nowrap; color:var(--muted, #64748b); vertical-align:top; font-weight:600;">
            ${esc(a.date)}
          </td>
          <td style="padding:12px; vertical-align:top;">
            ${route}
            ${notice ? `<div style="margin-top:6px;">${notice}</div>` : ""}
            <button type="button" class="sd-action" data-sd-action="playbook" data-supplier-id="${esc(m.id)}" data-award-id="${esc(a.id)}"
                    title="Generate BD Playbook for this specific contract win"
                    style="margin-top:6px; display:inline-flex; align-items:center; gap:5px; padding:4px 10px; background:linear-gradient(135deg,#7c3aed,#9333ea); color:#fff; border:none; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">
              ✨ BD Playbook
            </button>
          </td>
        </tr>
      `;
  }).join("");
  const kpi = (label, value, note, opts = {}) => `
        <div class="supplier-kpi-card${opts.cls ? " " + opts.cls : ""}"${opts.style ? ` style="${opts.style}"` : ""}>
          <div style="font-size:11px; font-weight:700; text-transform:uppercase; color:${opts.labelColor || "var(--muted, #64748b)"}; letter-spacing:0.05em;">${label}</div>
          <div style="font-size:24px; font-weight:800; color:${opts.color || "var(--text, #0f172a)"}; margin-top:4px;">${esc(value)}</div>
          <div style="font-size:11px; color:${opts.noteColor || "var(--muted, #64748b)"}; margin-top:2px;${opts.noteBold ? " font-weight:600;" : ""}">${esc(note)}</div>
        </div>`;
  const action = (act, cls, title, style, body) => `
            <button type="button" id="${cls[1]}" class="sd-action sd-action--${cls[0]}" data-sd-action="${act}" data-supplier-id="${esc(m.id)}"
                    title="${title}"
                    style="${style}">
              ${body}
            </button>`;
  const BTN = "display:inline-flex; align-items:center; gap:7px; padding:9px 18px; color:#fff; border:none; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer; transition:all 0.18s ease; white-space:nowrap;";
  return `${m.alsoAs.length ? `<div class="supplier-also-as" style="font-size:12px; color:var(--muted,#64748b); padding:8px 12px 0;">Also published as: ${esc(m.alsoAs.join(" · "))}</div>` : ""}
      <div style="background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:12px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.04); margin-bottom:20px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <h2 style="margin:0; font-size:1.35rem; font-weight:800; color:var(--text, #0f172a);">${esc(m.name)}${m.watch ? " " + watchBtnHtml(m.watch) : ""}</h2>
              ${smeBadge}
              ${vcseBadge}
              ${dateRange}
            </div>
            <div style="font-size:12px; color:var(--muted, #64748b); margin-top:8px; display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
              <span>🏢 <strong>Companies House:</strong> ${ch}</span>
              <span>📍 <strong>Region:</strong> ${esc(m.region)}</span>
              <span>📧 <strong>Email:</strong> ${contactItemHtml(c.email, false)}</span>
              <span>📞 <strong>Phone:</strong> ${contactItemHtml(c.phone, false)}</span>
              <span>🌐 <strong>Website:</strong> ${contactItemHtml(c.website, false)}</span>
              <span>💼 <strong>LinkedIn:</strong> <a href="${esc(c.linkedinUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0a66c2; font-weight:700; text-decoration:underline;">${c.linkedinExact ? "Company page" : "Search Company"} ↗</a></span>
            </div>
            ${m.address ? `<div style="font-size:11.5px; color:var(--muted, #475569); margin-top:6px;">🏠 <strong>Registered Address:</strong> ${esc(m.address)}</div>` : ""}
            ${charityHtml(m.charity)}
          </div>
          <div class="supplier-detail-actions" style="display:flex; gap:8px; align-items:flex-start; flex-wrap:wrap; min-width:0; max-width:100%;">${
            action("playbook", ["playbook", "btnGenerateBDPlaybook"], "Generate strategic Business Development Playbook (uses 3 credits)",
              BTN + " background:linear-gradient(135deg,#7c3aed,#9333ea); box-shadow:0 2px 8px rgba(147,51,234,0.35);",
              '✨ Generate BD Playbook <small style="opacity:.75;font-weight:500">· 3 credits</small>')}${
            action("summary", ["summary", "btnSupplierSummary"], "Extract structured executive summary and key contract insights (uses 1 credit)",
              BTN + " background:linear-gradient(135deg,#4f46e5,#6366f1); box-shadow:0 2px 8px rgba(99,102,241,0.35);",
              '⚡ AI Summary <small style="opacity:.75;font-weight:500">· 1 credit</small>')}${
            action("download", ["download", "btnDownloadSupplierDocx"], "Download complete supplier intelligence report as Word document",
              BTN + " background:linear-gradient(135deg,#1e3a8a,#2563eb); box-shadow:0 2px 8px rgba(37,99,235,0.3);",
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Download Report (.docx) <small style="opacity:.75;font-weight:500">· no credits</small>')}${
            action("invite", ["invite", "btnInviteSubcontractors"], "Show suppliers that have won similar work, registered and not registered, and draft an invitation to take part as a subcontractor",
              BTN + " background:linear-gradient(135deg,#047857,#059669); box-shadow:0 2px 8px rgba(5,150,105,0.35);",
              "🤝 Invite subcontractors")}
          </div>
        </div>
        ${nonComp}
        <div id="supplierGroupBox" data-supplier-id="${esc(m.id)}"></div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:14px; margin-bottom:24px;">${
        kpi("Contracts won", k.won, `Not counting framework places · ${k.valued} have a value of their own`)}${
        kpi("Value won", k.value, `Sum of those ${k.valued} contracts. A call-off that carries its framework's value is left out`, { cls: "supplier-kpi-card--accent", color: "#059669" })}${
        kpi("Average contract value", k.avg, `Average of the ${k.valued} contracts with a value`)}${
        k.fw ? kpi("Framework places", k.fw.places, `Largest ceiling ${k.fw.ceiling}, shared with the other suppliers on it. Not added to value won`,
          { style: "background:#f8fafc; border:1px solid #bfdbfe;", labelColor: "#1e40af", color: "#1d4ed8", noteColor: "#3b82f6", noteBold: true }) : ""}${
        kpi("Won without open competition", k.ratio, k.routes, { cls: k.nonComp ? "supplier-kpi-card--warning" : "", color: k.nonComp ? "#b45309" : "" })}
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:20px; margin-bottom:24px;">
        <div style="background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px;">
          <h4 style="margin:0 0 12px; font-size:14px; font-weight:700; color:var(--text, #0f172a);">🏛️ Incumbent Authorities Won From</h4>
          ${authorities}
        </div>

        <div style="background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px;">
          <h4 style="margin:0 0 12px; font-size:14px; font-weight:700; color:var(--text, #0f172a);">🏷️ Primary Sectors &amp; CPV Codes</h4>
          ${cpv}
        </div>
      </div>

      <div style="background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px; overflow:hidden;">
        <h4 style="margin:0 0 14px; font-size:14px; font-weight:700; color:var(--text, #0f172a);">📜 Individual Contract Award Notices History (${m.awards.length})</h4>
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; text-align:left;">
            <thead>
              <tr style="border-bottom:2px solid var(--border,#e2e8f0); font-size:11px; text-transform:uppercase; color:var(--muted, #64748b); letter-spacing:0.05em;">
                <th style="padding:10px 12px;">Tender Title &amp; Details</th>
                <th style="padding:10px 12px;">Value</th>
                <th style="padding:10px 12px;">Date Signed</th>
                <th style="padding:10px 12px;">Procurement Route</th>
              </tr>
            </thead>
            <tbody>
              ${awards || '<tr><td colspan="4" style="padding:16px; text-align:center; color:var(--muted);">No contract award notices recorded for this date filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
      ${grantsHtml(m.grants)}
    `;
}

// ── Buyer drawer lists ──
const BD_EMPTY = "font-size:11px; color:var(--muted);";
const BD_CARD = "background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:6px; padding:8px 10px; font-size:11px; display:flex; justify-content:space-between;";

// Open tenders from this buyer that TenderFlow has seen
function buyerOppsModel(opps) {
  return { rows: (opps || []).map((o, i) => {
    const days = o.days_until_deadline;
    const rawValue = o.estimated_value_eur || o.estimated_value || o.value || "";
    return {
      idx: i, href: String(tenderPermalink(o)), title: String(o.title || "Untitled tender"),
      source: String(o.source_label || SOURCES_LABEL[o.source] || o.source || ""), value: rawValue ? String(formatValue(rawValue, o.source)) : "",
      color: o.deadline_urgency === "critical" ? "#dc2626" : (o.deadline_urgency === "soon" ? "#d97706" : "var(--muted)"),
      deadline: days == null ? "Deadline not listed" : (days === 0 ? "Closes today" : `Closes ${o.deadline_date} (${days}d left)`),
      notice: safeHttpUrl(o.detail_url || o.tender_url || o.url || o.link),
    };
  }) };
}
function buyerOppsHtml(m) {
  if (!m.rows.length) return `<div style="${BD_EMPTY}">No open tenders from this buyer found in TenderFlow right now. Run a tender search to surface more.</div>`;
  return m.rows.map((o) => `
      <div style="${BD_CARD} align-items:center; gap:10px;">
        <div style="min-width:0;">
          <a href="${esc(o.href)}" data-opp-idx="${o.idx}" title="Open this tender in TenderFlow" style="font-weight:700; color:var(--primary,#2563eb); text-decoration:none;">${esc(o.title)}</a>
          <div style="font-size:10px; color:var(--muted);">${esc(o.source)}${o.value ? ` · ${esc(o.value)}` : ""}</div>
        </div>
        <div style="text-align:right; flex-shrink:0;">
          <div style="font-size:10px; font-weight:700; color:${o.color};">${esc(o.deadline)}</div>
          ${o.notice ? `<a href="${esc(o.notice)}" target="_blank" rel="noopener noreferrer" style="font-size:10px; color:var(--muted);">Source notice ↗</a>` : ""}
        </div>
      </div>`).join("");
}

function buyerDrawerModels(data) {
  const num = (v) => parseFloat(v || 0);
  const money = (v) => moneyOrNotPublished(num(v), fmtBuyerMoney);
  const sectors = data.cpv_breakdown || [];
  const maxCount = Math.max(1, ...sectors.map((c) => c.count || 1));
  return {
    // A supplier can win no direct-value contracts and only hold framework places: the framework's ceiling is shared by
    // every supplier on it, so it is never this supplier's own spend. Say so instead of a bare "£0".
    suppliers: { rows: (data.top_suppliers || []).map((s) => {
      const direct = num(s.total_value);
      const fw = parseInt(s.framework_appointments || 0, 10);
      return { name: String(s.supplier_name ?? ""), href: supplierDeepLinkUrl(s.supplier_name), won: String(s.contracts_won || 1),
        spend: direct > 0 ? { text: fmtBuyerMoney(direct) } : fw > 0 ? { text: `Framework ceiling ${fmtBuyerMoney(num(s.framework_total_ceiling))}`, ceiling: true } : { text: fmtBuyerMoney(0) } };
    }) },
    sectors: { rows: sectors.map((c) => ({ label: String(c.cpv_description || c.cpv_code || ""), count: `${c.count} award${c.count === 1 ? "" : "s"} (${money(c.total_value)})`,
      pct: Math.round(((c.count || 1) / maxCount) * 100) })) },
    renewals: { rows: (data.upcoming_renewals || []).map((r) => ({ title: String(r.tender_title ?? ""), url: safeHttpUrl(r.notice_url),
      supplier: String(r.supplier_name || "Not listed"), value: money(r.contract_value), ends: `Ends ${ukDay(r.contract_end_date)} (${dayWords(r.days_left)})` })) },
    history: { rows: (data.contract_history || []).slice(0, 15).map((h) => {
      const signed = h.date_signed ? new Date(`${String(h.date_signed).slice(0, 10)}T12:00:00`) : null;
      const when = signed && !isNaN(signed) ? signed.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "date not recorded";
      return { title: String(h.tender_title || "Public Sector Contract"), url: safeHttpUrl(h.notice_url),
        line: `${h.supplier_name || "Supplier not listed"} · ${when}${h.is_framework ? " · framework" : ""}`, value: money(h.contract_value) };
    }) },
  };
}
function buyerTopSuppliersHtml(m) {
  if (!m.rows.length) return `<tr><td colspan="3" style="padding:10px; text-align:center; color:var(--muted);">No supplier details recorded yet.</td></tr>`;
  return m.rows.map((s) => `
        <tr style="border-bottom:1px solid var(--border,#e2e8f0);">
          <td style="padding:6px 10px; font-weight:600;">
            <a class="bd-sup-link" href="${esc(s.href)}" data-supplier-name="${esc(s.name)}" title="Open Supplier Profile for ${esc(s.name)}" style="color:var(--text); text-decoration:none;">${esc(s.name)} <span style="font-size:10px; opacity:.7;">↗</span></a>
          </td>
          <td style="padding:6px 10px; text-align:center; color:var(--muted);">${esc(s.won)}</td>
          <td style="padding:6px 10px; text-align:right; font-weight:700; color:var(--primary);">${s.spend.ceiling
            ? `<span style="font-weight:400; color:var(--muted); font-size:11px;" title="Shared framework ceiling — not this supplier's own spend">${esc(s.spend.text)}</span>` : esc(s.spend.text)}</td>
        </tr>
      `).join("");
}
function buyerSectorsHtml(m) {
  if (!m.rows.length) return `<div style="${BD_EMPTY}">No CPV sector data available.</div>`;
  return m.rows.map((c) => `
          <div style="display:flex; flex-direction:column; gap:2px; font-size:11px;">
            <div style="display:flex; justify-content:space-between; font-weight:600;">
              <span>${esc(c.label)}</span>
              <span style="color:var(--muted);">${esc(c.count)}</span>
            </div>
            <div style="background:var(--surface-2,#f1f5f9); height:5px; border-radius:3px; overflow:hidden;">
              <div style="background:var(--primary,#2563eb); width:${c.pct}%; height:100%; border-radius:3px;"></div>
            </div>
          </div>
        `).join("");
}
function buyerRenewalsHtml(m) {
  if (!m.rows.length) return `<div style="${BD_EMPTY}">No upcoming contract expirations tracked.</div>`;
  return m.rows.map((r) => `
        <div style="${BD_CARD} align-items:center;">
          <div>
            <div style="font-weight:700; color:var(--text);">${r.url
              ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="View the original contract notice" style="color:var(--primary,#2563eb); text-decoration:none;">${esc(r.title)} ↗</a>` : esc(r.title)}</div>
            <div style="font-size:10px; color:var(--muted);">Incumbent: <strong>${esc(r.supplier)}</strong></div>
          </div>
          <div style="text-align:right;">
            <div style="font-weight:700; color:var(--primary);">${esc(r.value)}</div>
            <div style="font-size:10px; color:#d97706; font-weight:700;">${esc(r.ends)}</div>
          </div>
        </div>
      `).join("");
}
function buyerHistoryHtml(m) {
  if (!m.rows.length) return `<div style="${BD_EMPTY}">No past contracts recorded for this buyer yet.</div>`;
  return m.rows.map((h) => `<div style="${BD_CARD} gap:10px;">
        <div><div style="font-weight:700; color:var(--text);">${h.url
          ? `<a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary,#2563eb); text-decoration:none;">${esc(h.title)} ↗</a>` : esc(h.title)}</div>
        <div style="font-size:10px; color:var(--muted);">${esc(h.line)}</div></div>
        <div style="font-weight:700; color:var(--primary); white-space:nowrap;">${esc(h.value)}</div></div>`).join("");
}

// React's file arrives after the first draw: draw an open profile again with it.
let _lastSupplierPanelModel = null, _lastBuyerDrawerData = null;
window.addEventListener("tf:react-screens", () => {
  const panel = $("supplierDetailPanel");
  if (_lastSupplierPanelModel && panel?.offsetParent && panel.dataset.react !== "supplierPanel") drawSupplierPanel(panel, _lastSupplierPanelModel);
  if (_lastBuyerDrawerData && !$("buyerProfileDrawerModal")?.classList.contains("hidden")) populateBuyerProfileDrawer(_lastBuyerDrawerData);
});
}
