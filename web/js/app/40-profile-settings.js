// ── Profile & Role Management ──────────────────────────────────────────────────
let profileState = {
  users: [],
  search: ""
};

function maskAllStars(key) {
  if (!key) return "";
  return "*".repeat(key.length);
}

function maskApiKey(key) {
  if (!key) return "";
  if (key.length <= 4) return "*".repeat(key.length);
  return "*".repeat(key.length - 4) + key.slice(-4);
}

let selectedProfileColor = "#8E7CC3";
let savedProfileColor = "#8E7CC3";

function hexToRgb(hex) {
  let c = String(hex || "").trim().replace("#", "");
  if (c.length === 3) c = c.split("").map(x => x + x).join("");
  const num = parseInt(c, 16);
  if (isNaN(num) || c.length !== 6) return null;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, parseInt(n) || 0)).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function adjustColorBrightness(hex, percent) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const adjust = (val) => Math.max(0, Math.min(255, Math.round(val + (val * (percent / 100)))));
  return rgbToHex(adjust(rgb.r), adjust(rgb.g), adjust(rgb.b));
}

function applyColorPreview(color) {
  if (!color || !hexToRgb(color)) return;
  const cleanHex = color.toUpperCase();
  selectedProfileColor = cleanHex;
  
  const rgb = hexToRgb(cleanHex);
  // readable shades of the picked colour: a fill for buttons with its text colour, and one for links and titles (index.html)
  const own = window.tfAccentColours(rgbToHex(rgb.r, rgb.g, rgb.b), document.documentElement.getAttribute("data-theme") === "dark");
  const hoverHex = adjustColorBrightness(own.text, -12);
  const gradient = `linear-gradient(135deg, ${own.fill} 0%, ${own.fillHover} 100%)`;

  const root = document.documentElement;
  root.style.setProperty("--user-accent", own.text);
  root.style.setProperty("--profile-accent", own.text);
  root.style.setProperty("--primary", own.text);
  root.style.setProperty("--accent-fill", own.fill);
  root.style.setProperty("--accent-ink", own.ink);
  root.style.setProperty("--user-accent-hover", hoverHex);
  root.style.setProperty("--primary-hover", hoverHex);
  root.style.setProperty("--primary-2", hoverHex);

  if (rgb) {
    const softRgba = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.12)`;
    const glowRgba = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`;
    root.style.setProperty("--user-accent-soft", softRgba);
    root.style.setProperty("--user-accent-glow", glowRgba);
    root.style.setProperty("--primary-light", softRgba);
    root.style.setProperty("--primary-bg", softRgba);
    root.style.setProperty("--row-hover", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.05)`);
    root.style.setProperty("--accent-grad", gradient);
  }

  // ── Update SVG logo gradient stops directly (CSS vars don't work in SVG stop-color in all browsers) ──
  const stop1 = document.getElementById("brandLogoStop1");
  const stop2 = document.getElementById("brandLogoStop2");
  if (stop1) stop1.setAttribute("stop-color", cleanHex);
  if (stop2) stop2.setAttribute("stop-color", hoverHex);

  // ── Plan badge: the Solo badge takes the accent colour (styles.css reads these); Teams and Free keep their own ──
  if (rgb) {
    root.style.setProperty("--plan-badge-bg", gradient);
    root.style.setProperty("--plan-badge-shadow", `0 2px 6px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.3)`);
  }

  // ── New shell (pages.css) reads --pg-gold, not --primary: the selected colour drives it, the default lavender included ──
  if (rgb) {
    root.style.setProperty("--pg-gold", own.fill);
    root.style.setProperty("--pg-gold-soft", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)`);
    root.style.setProperty("--pg-gold-ink", own.ink);
    root.style.setProperty("--pg-glow", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
  } else {
    ["--pg-gold", "--pg-gold-soft", "--pg-gold-ink", "--pg-glow"].forEach(p => root.style.removeProperty(p));
  }

  // ── Active nav/filter highlight ──
  document.querySelectorAll(".pill.active, .topbar-btn--active, .filter-chip--active").forEach(el => {
    el.style.background = own.fill;
    el.style.borderColor = own.fill;
    el.style.color = own.ink;
  });

  // ── Tender Titles (Table & Cards): dynamic text color ──
  document.querySelectorAll(".td--title .link, .td--title a, .col-title .link, .result-card__title").forEach(el => {
    el.style.setProperty("color", own.text, "important");
  });

  // ── Profile section title border (left bar) ──
  document.querySelectorAll(".profile-section__title, [class*='section__title']").forEach(el => {
    el.style.borderLeftColor = cleanHex;
  });

  // Update selected hex text display
  const hexDisplay = $("selectedHexDisplay");
  if (hexDisplay) hexDisplay.textContent = cleanHex;

  // Update native color picker and preview box
  const nativePicker = $("nativeColorPicker");
  if (nativePicker) nativePicker.value = color;
  const previewBox = $("colorPreviewBox");
  if (previewBox) previewBox.style.backgroundColor = color;

  // Sync RGB & Hex input fields
  if (rgb) {
    if ($("rgbRInput")) $("rgbRInput").value = rgb.r;
    if ($("rgbGInput")) $("rgbGInput").value = rgb.g;
    if ($("rgbBInput")) $("rgbBInput").value = rgb.b;
  }
  if ($("hexInput") && $("hexInput") !== document.activeElement) {
    $("hexInput").value = cleanHex;
  }

  // Update active swatch ring
  const swatches = document.querySelectorAll("#profileColorSwatches .color-swatch");
  let matched = false;
  swatches.forEach(swatch => {
    const swColor = (swatch.dataset.color || "").toUpperCase();
    if (swColor === cleanHex) {
      swatch.classList.add("color-swatch--active");
      matched = true;
    } else {
      swatch.classList.remove("color-swatch--active");
    }
  });
  if (!matched && $("btnCustomColorSwatch")) {
    $("btnCustomColorSwatch").classList.add("color-swatch--active");
  }

  if (typeof checkProfileDirty === "function") {
    checkProfileDirty();
  }
}

const DEFAULT_ACCENT_COLOR = "#8E7CC3";

// The colour last applied for the signed-in user, read by the small script in index.html's <head> so a reload
// paints in that colour straight away instead of the stylesheet's gold until the account loads. "" = default.
function rememberBootAccent(hex) {
  try {
    if (hex) localStorage.setItem("tf_boot_accent", hex);
    else localStorage.removeItem("tf_boot_accent");
  } catch (e) { /* storage blocked: the page just paints the default first */ }
}

// Links in a picked colour are darker on the light theme than on the dark one; with the default colour nothing changes.
function refreshAccentForTheme() {
  if (document.documentElement.style.getPropertyValue("--primary")) applyColorPreview(selectedProfileColor);
}

function resetDefaultThemeColor() {
  savedProfileColor = DEFAULT_ACCENT_COLOR;
  selectedProfileColor = DEFAULT_ACCENT_COLOR;
  const root = document.documentElement;
  root.style.removeProperty("--user-accent");
  root.style.removeProperty("--profile-accent");
  root.style.removeProperty("--primary");
  root.style.removeProperty("--user-accent-hover");
  root.style.removeProperty("--primary-hover");
  root.style.removeProperty("--primary-2");
  root.style.removeProperty("--user-accent-soft");
  root.style.removeProperty("--user-accent-glow");
  root.style.removeProperty("--primary-light");
  root.style.removeProperty("--primary-bg");
  root.style.removeProperty("--row-hover");
  // The new shell (pages.css) defaults to gold; the default colour is lavender, so set it here too
  // (its readable shade: white on the lavender itself was 3.6:1)
  const own = window.tfAccentColours(DEFAULT_ACCENT_COLOR, false);
  root.style.setProperty("--pg-gold", own.fill);
  root.style.setProperty("--accent-fill", own.fill);
  root.style.setProperty("--accent-ink", own.ink);
  root.style.setProperty("--accent-grad", `linear-gradient(135deg, ${own.fill} 0%, ${own.fillHover} 100%)`);
  root.style.setProperty("--pg-gold-soft", "rgba(142, 124, 195, 0.16)");
  root.style.setProperty("--pg-gold-ink", own.ink);
  root.style.setProperty("--pg-glow", "rgba(142, 124, 195, 0.28)");
  rememberBootAccent("");

  const stop1 = document.getElementById("brandLogoStop1");
  const stop2 = document.getElementById("brandLogoStop2");
  if (stop1) stop1.setAttribute("stop-color", DEFAULT_ACCENT_COLOR);
  if (stop2) stop2.setAttribute("stop-color", "#6D5FA3");

  root.style.removeProperty("--plan-badge-bg");
  root.style.removeProperty("--plan-badge-shadow");

  const hexDisplay = $("selectedHexDisplay");
  if (hexDisplay) hexDisplay.textContent = DEFAULT_ACCENT_COLOR;
  const nativePicker = $("nativeColorPicker");
  if (nativePicker) nativePicker.value = DEFAULT_ACCENT_COLOR;
  const previewBox = $("colorPreviewBox");
  if (previewBox) previewBox.style.backgroundColor = DEFAULT_ACCENT_COLOR;
  if ($("hexInput")) $("hexInput").value = DEFAULT_ACCENT_COLOR;
}

async function saveProfileColor({ quiet = false } = {}) {
  if (!selectedProfileColor) return;
  savedProfileColor = selectedProfileColor;
  // Clear legacy unscoped global key to prevent color leaking across accounts
  try { localStorage.removeItem("tf_profile_color"); } catch (e) {}
  // Save per-user scoped key
  const scopedKey = storageKey("profile_color");
  localStorage.setItem(scopedKey, savedProfileColor);
  rememberBootAccent(savedProfileColor);
  try {
    await fetch("/api/user-prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefs: { profile_color: savedProfileColor } }),
    });
  } catch (e) {
    console.error("Failed to save profile color to server", e);
  }
  // the page's main Save also saves the colour and says "Profile settings saved" itself
  if (!quiet) _showToast("Profile colour saved successfully!", "success");
}

async function loadSavedProfileColor() {
  // Clear legacy unscoped key to prevent color leaking across accounts in same browser
  try { localStorage.removeItem("tf_profile_color"); } catch (e) {}

  const scopedKey = storageKey("profile_color");
  const localColor = localStorage.getItem(scopedKey);
  let applied = false;

  if (localColor && hexToRgb(localColor)) {
    savedProfileColor = localColor;
    rememberBootAccent(savedProfileColor);
    applyColorPreview(savedProfileColor);
    applied = true;
  }

  try {
    const res = await fetch("/api/user-prefs");
    if (res.ok) {
      const data = await res.json();
      if (data?.prefs?.profile_color && hexToRgb(data.prefs.profile_color)) {
        savedProfileColor = data.prefs.profile_color;
        localStorage.setItem(scopedKey, savedProfileColor);
        rememberBootAccent(savedProfileColor);
        applyColorPreview(savedProfileColor);
        applied = true;
      } else if (!data?.prefs?.profile_color && !localColor) {
        resetDefaultThemeColor();
        applied = true;
      }
    }
  } catch (e) { /* ignore */ }

  if (!applied && !localColor) {
    resetDefaultThemeColor();
  }
}

function initProfileColorSection() {
  const swatchesContainer = $("profileColorSwatches");
  if (swatchesContainer) {
    swatchesContainer.addEventListener("click", (e) => {
      const btn = e.target.closest(".color-swatch");
      if (!btn) return;
      if (btn.id === "btnCustomColorSwatch") {
        $("customColorPickerPanel")?.classList.toggle("hidden");
        return;
      }
      const color = btn.dataset.color;
      if (color) applyColorPreview(color);
    });
  }

  $("btnCloseColorPicker")?.addEventListener("click", () => {
    $("customColorPickerPanel")?.classList.add("hidden");
  });

  $("nativeColorPicker")?.addEventListener("input", (e) => {
    applyColorPreview(e.target.value);
  });

  const onRgbChange = () => {
    const r = parseInt($("rgbRInput")?.value || 0);
    const g = parseInt($("rgbGInput")?.value || 0);
    const b = parseInt($("rgbBInput")?.value || 0);
    const hex = rgbToHex(r, g, b);
    applyColorPreview(hex);
  };

  $("rgbRInput")?.addEventListener("input", onRgbChange);
  $("rgbGInput")?.addEventListener("input", onRgbChange);
  $("rgbBInput")?.addEventListener("input", onRgbChange);

  $("hexInput")?.addEventListener("input", (e) => {
    let val = e.target.value.trim();
    if (!val.startsWith("#")) val = "#" + val;
    if (hexToRgb(val)) {
      applyColorPreview(val);
    }
  });

  $("btnSaveProfileColor")?.addEventListener("click", () => saveProfileColor());
}

let _initialProfileState = {};

function captureInitialProfileState() {
  const getVal = (id) => {
    const el = document.getElementById(id);
    if (!el) return "";
    if (el.type === "checkbox") return el.checked;
    return (el.value || "").trim();
  };

  _initialProfileState = {
    aiProviderSelect: getVal("aiProviderSelect"),
    aiApiKeyInput: getVal("aiApiKeyInput"),
    aiModelInput: getVal("aiModelInput"),
    emailAlertsToggle: getVal("emailAlertsToggle"),
    selProfileEmailCompany: getVal("selProfileEmailCompany"),
    newMatchAlertsToggle: getVal("newMatchAlertsToggle"),
    newMatchFrequency: getVal("newMatchFrequency"),
    deadlineRemindersToggle: getVal("deadlineRemindersToggle"),
    deadlineRemindersThreshold: getVal("deadlineRemindersThreshold"),
    lowCreditWarningToggle: getVal("lowCreditWarningToggle"),
    lowCreditThreshold: getVal("lowCreditThreshold"),
    fitScoreThreshold: getVal("fitScoreThreshold"),
    txtAddRecipientEmail: "",
    profileColor: (selectedProfileColor || savedProfileColor || "#8E7CC3").toUpperCase(),
    managedCountries: JSON.stringify([...(_profileSelectedCountries || state.managedCountries || DEFAULT_MANAGED_COUNTRIES)].sort())
  };

  updateProfileSaveButtonState(false);
}

function checkProfileDirty() {
  const getVal = (id) => {
    const el = document.getElementById(id);
    if (!el) return "";
    if (el.type === "checkbox") return el.checked;
    return (el.value || "").trim();
  };

  const currentState = {
    aiProviderSelect: getVal("aiProviderSelect"),
    aiApiKeyInput: getVal("aiApiKeyInput"),
    aiModelInput: getVal("aiModelInput"),
    emailAlertsToggle: getVal("emailAlertsToggle"),
    selProfileEmailCompany: getVal("selProfileEmailCompany"),
    newMatchAlertsToggle: getVal("newMatchAlertsToggle"),
    newMatchFrequency: getVal("newMatchFrequency"),
    deadlineRemindersToggle: getVal("deadlineRemindersToggle"),
    deadlineRemindersThreshold: getVal("deadlineRemindersThreshold"),
    lowCreditWarningToggle: getVal("lowCreditWarningToggle"),
    lowCreditThreshold: getVal("lowCreditThreshold"),
    fitScoreThreshold: getVal("fitScoreThreshold"),
    txtAddRecipientEmail: getVal("txtAddRecipientEmail"),
    profileColor: (selectedProfileColor || savedProfileColor || "#8E7CC3").toUpperCase(),
    managedCountries: JSON.stringify([...(_profileSelectedCountries || state.managedCountries || DEFAULT_MANAGED_COUNTRIES)].sort())
  };

  let dirty = false;
  for (const k in _initialProfileState) {
    if (_initialProfileState[k] !== currentState[k]) {
      dirty = true;
      break;
    }
  }

  updateProfileSaveButtonState(dirty);
}

// These sit at the top level (not inside initProfile, where the GPS and Supplier intelligence code is) so both files reach them.
// The My Profile Save button's label: "save" (Save changes), "saving" (a turning ring), "saved" (Profile Saved). The old
// code keeps the button's disabled state and classes.
function profileSaveLabelHtml(v) {
  const svg = (inner, cls) => `<svg${cls ? ` class="${cls}"` : ""} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  if (v.kind === "saving") return svg(`<circle cx="12" cy="12" r="10" stroke-opacity="0.25" stroke="currentColor" stroke-width="3"></circle><path d="M12 2 a10 10 0 0 1 10 10" stroke="currentColor" stroke-width="3"></path>`, "spin-icon") + " Saving...";
  if (v.kind === "saved") return svg(`<polyline points="20 6 9 17 4 12"></polyline>`) + " Profile Saved";
  return svg(`<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline>`) + " Save changes";
}
function drawProfileSaveLabel(btn, kind) {
  const v = { kind };
  if (!window.TFDraw || !window.TFDraw("profileSaveLabel", btn, v)) btn.innerHTML = profileSaveLabelHtml(v);
}

// A small icon that turns while something runs (the GPS buttons, Sync more awards): { busy, rest } (rest: the text shown
// when not busy). A GPS button puts its own icon back itself.
function busyIconHtml(v) {
  return v.busy ? `<span style="display:inline-block; animation:spin 1s linear infinite;">⏳</span>` : esc(v.rest);
}
function drawBusyIcon(el, v) {
  if (!window.TFDraw || !window.TFDraw("busyIcon", el, v)) el.innerHTML = busyIconHtml(v);
}

// The Supplier intelligence window's expand / collapse icon: { expanded }
function expandIconHtml(v) {
  const paths = v.expanded ? ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M10 14l-7 7"] : ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"];
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths.map((d) => `<path d="${d}"></path>`).join("")}</svg>`;
}
function drawExpandIcon(el, v) {
  if (!window.TFDraw || !window.TFDraw("expandIcon", el, v)) el.innerHTML = expandIconHtml(v);
}

function updateProfileSaveButtonState(isDirty) {
  const btn = document.getElementById("btnSaveProfileGlobal");
  if (!btn) return;
  btn.disabled = !isDirty;
  if (isDirty) {
    btn.classList.remove("profile-btn-saved");
    btn.classList.add("profile-btn-save--lit");
    drawProfileSaveLabel(btn, "save");
  } else {
    btn.classList.remove("profile-btn-save--lit");
    if (!btn.classList.contains("profile-btn-saved")) {
      drawProfileSaveLabel(btn, "save");
    }
  }
}

function openProfile(targetSection = "") {
  $("profileModal")?.classList.remove("hidden");
  const btnSave = document.getElementById("btnSaveProfileGlobal");
  if (btnSave) {
    btnSave.classList.remove("profile-btn-saved", "profile-btn-save--lit");
  }
  applyColorPreview(savedProfileColor);
  selectedProfileColor = (savedProfileColor || "#8E7CC3").toUpperCase();

  _profileSelectedCountries = new Set(
    Array.isArray(state.managedCountries) && state.managedCountries.length > 0
      ? state.managedCountries
      : DEFAULT_MANAGED_COUNTRIES
  );
  renderProfileCountries();

  // Fill user details in "My Account"
  $("profileEmail").textContent = state.username || "—";
  $("profilePlan").textContent = planDisplayName(state.plan);
  $("profileCredits").textContent = state.creditBalance != null ? `${state.creditBalance} cr` : "—";
  $("profileRole").textContent = state.role ? state.role.toUpperCase() : "—";
  // Live test 18 Dec, F4: My Profile said "MEMBER" (the account type) while Team said "Owner". In a team it shows the
  // team role, as the Team page does.
  fetch("/api/team").then(r => (r.ok ? r.json() : null)).then(d => {
    const t = d && d.team;
    if (!t) return;
    const role = t.is_owner || t.role === "owner" ? "Owner" : String(t.role_name || t.role || "").trim();
    if (role && $("profileRole")) $("profileRole").textContent = `${role} (team: ${t.name || "your team"})`;
  }).catch(() => { /* the account type stays */ });

  if (state.isAdmin) {
    $("adminManagementSection")?.classList.remove("hidden");
    loadAdminUsers();
  } else {
    $("adminManagementSection")?.classList.add("hidden");
  }

  // Load AI Settings values
  const storedProvider = localStorage.getItem("ai_provider") || "system";
  const storedKey = localStorage.getItem("ai_api_key") || "";
  const storedModel = localStorage.getItem("ai_model") || "";

  const providerSelect = $("aiProviderSelect");
  const keyInput = $("aiApiKeyInput");
  const modelInput = $("aiModelInput");

  if (providerSelect) providerSelect.value = storedProvider;
  if (keyInput) {
    keyInput.value = storedKey ? maskAllStars(storedKey) : "";
    keyInput.dataset.original = storedKey;
    keyInput.dataset.showingUnmasked = "false";
  }
  if (modelInput) modelInput.value = storedModel;

  if (providerSelect) {
    providerSelect.dispatchEvent(new Event("change"));
  }
  const toggleKeyBtn = $("btnToggleAiKey");
  if (toggleKeyBtn) toggleKeyBtn.textContent = "👁️";

  const profileModal = $("profileModal");
  if (profileModal && !profileModal.dataset.dirtyBound) {
    profileModal.dataset.dirtyBound = "true";
    profileModal.addEventListener("input", checkProfileDirty);
    profileModal.addEventListener("change", checkProfileDirty);
  }
  setupProfileEmailSettings();
  captureInitialProfileState();

  if (targetSection === "countries") {
    setTimeout(() => {
      const sec = $("profileCountriesSection");
      if (sec) {
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
        sec.classList.add("profile-section--highlight");
        setTimeout(() => sec.classList.remove("profile-section--highlight"), 1600);
      }
    }, 100);
  }
}

function closeProfile() {
  applyColorPreview(savedProfileColor);
  _profileSelectedCountries = null;
  $("profileModal")?.classList.add("hidden");
}

async function loadAdminUsers() {
  try {
    const res = await fetch("/api/admin/users");
    if (!res.ok) return;
    const data = await res.json();
    profileState.users = data.users || [];
    renderAdminUsers();
  } catch (e) {
    console.error("Failed to load admin users", e);
  }
}

// The admin user table's rows (#adminUsersTable tbody): { rows: [{ name, email, plan, balance, username, role, self }] }
function adminUsersHtml(v) {
  if (!v.rows.length) return `<tr><td colspan="6" style="text-align: center; color: var(--muted); padding: 20px;">No users found</td></tr>`;
  const opt = (r, value, label) => `<option value="${value}"${r.role === value ? " selected" : ""}>${label}</option>`;
  return v.rows.map(r => `<tr><td><strong>${esc(r.name)}</strong></td><td>${esc(r.email)}</td><td><span class="plan-badge">${esc(r.plan)}</span></td>` +
    `<td>${esc(r.balance)} cr</td>` +
    `<td><select class="admin-role-select" data-username="${esc(r.username)}"${r.self ? ' disabled title="You cannot change your own role"' : ""}>` +
    opt(r, "member", "Member") + opt(r, "viewer", "Viewer") + opt(r, "admin", "Admin") + `</select></td>` +
    `<td><button class="btn-adjust-credits" data-username="${esc(r.username)}">+/- Credits</button></td></tr>`).join("");
}

function renderAdminUsers() {
  const tbody = $("adminUsersTable")?.querySelector("tbody");
  if (!tbody) return;
  const searchLower = (profileState.search || "").toLowerCase().trim();
  const filtered = profileState.users.filter(u =>
    (u.username || "").toLowerCase().includes(searchLower) ||
    (u.email || "").toLowerCase().includes(searchLower) ||
    (u.display_name || "").toLowerCase().includes(searchLower)
  );
  const rows = filtered.map(u => ({ name: u.display_name || u.username, email: u.email || "—", plan: String(u.plan || "").toUpperCase(),
    balance: u.balance, username: u.username, role: u.role, self: u.username.toLowerCase() === state.username.toLowerCase() }));
  if (!window.TFDraw || !window.TFDraw("adminUsers", tbody, { rows })) tbody.innerHTML = adminUsersHtml({ rows });

  // Bind change listener for role dropdowns
  tbody.querySelectorAll(".admin-role-select").forEach(select => {
    select.addEventListener("change", async (e) => {
      const username = e.target.dataset.username;
      const newRole = e.target.value;
      await updateUserRole(username, newRole);
    });
  });

  // Bind click listener for credit adjustment buttons
  tbody.querySelectorAll(".btn-adjust-credits").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      const username = e.target.dataset.username;
      await grantAdminCredits(username);
    });
  });
}

async function updateUserRole(username, role) {
  try {
    const res = await fetch("/api/admin/role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, role })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Update failed");
    await loadAdminUsers();
  } catch (e) {
    await showAlert("Error updating user role: " + e.message);
    await loadAdminUsers();
  }
}

async function grantAdminCredits(username) {
  const answer = await window.showPrompt(`Adjust credits for ${username} (positive to add, negative to deduct):`, "50", "Adjust credits");
  const n = parseInt(answer, 10);
  if (answer === null || isNaN(n) || n === 0) return;
  try {
    const res = await fetch("/api/admin/credits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, amount: n, reason: "admin_adjustment" })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Credit adjustment failed");
    await loadAdminUsers();
    if (username.toLowerCase() === state.username.toLowerCase()) {
      await refreshCredits();
    }
  } catch (e) {
    await showAlert("Error adjusting credits: " + e.message);
  }
}

function openUserDocuments(profileId) {
  const modal = $("userDocumentsModal");
  // Can be triggered from inside bidModal (same z-index tier as this
  // overlay) — re-parenting to the end of <body> guarantees it paints on
  // top regardless of any z-index/stacking-context edge case between them.
  if (modal) document.body.appendChild(modal);
  modal?.classList.remove("hidden");

  // Automatically default documents view to the active/default company profile
  const defProfile = (state.companyProfiles || []).find(p => p.is_default) ||
                     (state.companyProfiles || []).find(p => String(p.id) === String(state.defaultProfileId || state.activeProfileId));
  const filter = $("userDocsCompanyFilter");
  if (filter && defProfile) {
    filter.value = String(defProfile.id);
  }
  // opened for one company (its card, or the company bidding): list that company's documents, not the default's
  const asked = typeof profileId === "string" || typeof profileId === "number" ? String(profileId) : "";
  const bidModal = $("bidModal");
  const bidding = bidModal && !bidModal.classList.contains("hidden") ? String($("bidCompanyProfileSelect")?.value || "") : "";
  // opened from the menu: the company of the tender last worked on (v5 T4)
  const worked = typeof workCompanyId === "function" ? workCompanyId() : "";
  state.docsProfileWanted = asked || (bidding === "__add_new__" ? "" : bidding) || worked;
  loadUserDocuments();
}

function closeUserDocuments() {
  $("userDocumentsModal")?.classList.add("hidden");
}

