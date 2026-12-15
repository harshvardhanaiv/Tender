// Global fetch interceptor — CSRF, 401 redirect, 402 credits modal
let _csrfToken = sessionStorage.getItem("tf_csrf") || "";
// The token kept in this tab can be from an earlier sign-in (a new sign-in renews it), and a new tab has none, so the first
// saves of a page (preferences, recent searches) failed with 403 before /api/me was read (UI test 9 Dec, bug 13). The first
// write of a page waits for this page's own token.
let _csrfFresh = false;
let _csrfLoading = null;
function _loadCsrf() {
  if (!_csrfLoading) {
    _csrfLoading = originalFetch("/api/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => {
        if (d && d.csrf_token) {
          _csrfToken = d.csrf_token;
          _csrfFresh = true;
          try { sessionStorage.setItem("tf_csrf", d.csrf_token); } catch { /* storage blocked */ }
        }
      })
      .catch(() => {})
      .finally(() => { _csrfLoading = null; });
  }
  return _csrfLoading;
}

const originalFetch = window.fetch;
// Opening a section used to ask for the same user, preferences and profiles 4 to 7 times. Identical GETs of these three, made within a
// few seconds of each other, share one request; any write clears them so the next read is fresh.
const _SHARED_GET_PATHS = ["/api/user-prefs", "/api/me", "/api/company-profiles", "/api/answer-bank", "/api/recent-searches", "/api/user-documents"];
const _SHARED_GET_TTL_MS = 10000;   // the pages still asked 2 to 3 times each while a slow start took longer than 3 s (re-test N8)
const _sharedGets = new Map();
function _fetchShared(url, opts) {
  if (typeof url !== "string" || !url.startsWith("/api/")) return originalFetch(url, opts);
  const method = String((opts && opts.method) || "GET").toUpperCase();
  if (method !== "GET") { _sharedGets.clear(); return originalFetch(url, opts); }
  // cache: "no-store" asks for a fresh answer (the credit badge after a refund, 14 Dec)
  if (!_SHARED_GET_PATHS.includes(url.split("?")[0]) || (opts && (opts.signal || opts.cache === "no-store"))) return originalFetch(url, opts);
  const hit = _sharedGets.get(url);
  if (hit && Date.now() - hit.at < _SHARED_GET_TTL_MS) return hit.promise.then((r) => r.clone());
  const promise = originalFetch(url, opts);
  _sharedGets.set(url, { at: Date.now(), promise });
  promise.catch(() => _sharedGets.delete(url));
  return promise.then((r) => r.clone());
}

window.fetch = async function (...args) {
  let [url, opts = {}] = args;
  if (typeof url === "string" && url.startsWith("/api/")) {
    const headers = { ...(opts.headers || {}) };

    // Inject CSRF if not GET
    if (opts.method && opts.method !== "GET") {
      if (!_csrfFresh) await _loadCsrf();
      headers["X-CSRF-Token"] = _csrfToken;
    }

    // Inject custom AI headers if stored in localStorage
    const provider = localStorage.getItem("ai_provider");
    const apiKey = localStorage.getItem("ai_api_key");
    const model = localStorage.getItem("ai_model");

    if (provider) {
      headers["X-AI-Provider"] = provider;
      if (apiKey) headers["X-AI-Key"] = apiKey;
      if (model) headers["X-AI-Model"] = model;
    }

    opts = { ...opts, headers };
  }
  let response = await _fetchShared(url, opts);
  if (response.status === 401) {
    // The server answers an idle session with {"reason": "session_expired"}; either way the reader is sent to the
    // sign-in page with a line saying why, instead of landing there unexplained with the search gone (D06).
    let reason = "";
    try { reason = String((await response.clone().json()).reason || ""); } catch { /* not JSON */ }
    _sessionEnded(reason);
    return response;
  }
  // A stale CSRF token (the session was renewed in another tab) used to make every save fail without a word:
  // fetch a fresh token once and send the same request again.
  if (response.status === 403 && opts && opts.method && opts.method !== "GET" && typeof url === "string" && url.startsWith("/api/") && !opts._csrfRetried) {
    let csrfFailure = false;
    try { csrfFailure = (await response.clone().json()).error === "Invalid CSRF token"; } catch { /* not JSON */ }
    if (csrfFailure) {
      try {
        const me = await originalFetch("/api/me", { credentials: "same-origin" });
        const fresh = me.ok ? (await me.json()).csrf_token : "";
        if (fresh) {
          _csrfToken = fresh;
          try { sessionStorage.setItem("tf_csrf", fresh); } catch { /* storage blocked */ }
          response = await originalFetch(url, { ...opts, headers: { ...(opts.headers || {}), "X-CSRF-Token": fresh }, _csrfRetried: true });
          if (response.status === 401) { _sessionEnded(""); return response; }
        }
      } catch { /* the original 403 is returned below */ }
    }
  }
  if (response.status === 402) {
    try {
      const data = await response.clone().json();
      showCreditsModal(data);
    } catch { /* ignore */ }
  }
  // Team roles: an action the person's team role doesn't allow is refused by the server with a plain reason. Say it,
  // whichever screen made the request (once per permission every few seconds, not once per retry).
  if (response.status === 403 && typeof url === "string" && url.startsWith("/api/")) {
    try {
      const data = await response.clone().json();
      if (data && data.permission && data.error) {
        const now = Date.now(), seen = (window._tfRefused = window._tfRefused || {});
        if (!seen[data.permission] || now - seen[data.permission] > 4000) {
          seen[data.permission] = now;
          if (typeof window.showToast === "function") window.showToast(data.error, "error");
        }
      }
    } catch { /* not JSON */ }
  }
  return response;
};
// Re-test 9 Dec: 1-3 × 403 on /api/user-prefs per fresh session. A page closed (or left) before its first write had
// no token yet, and the save sent on the way out went with none. The token is now read as the page starts, and a save
// on the way out without one is kept for the next page (below, flushPendingPrefs).
const _UNSENT_PREFS = "tf_unsent_prefs";
if (typeof location !== "undefined" && !/\/login(\.html)?$/.test(location.pathname)) {
  _loadCsrf().then(() => {
    if (!_csrfFresh) return;
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(_UNSENT_PREFS) || "null"); localStorage.removeItem(_UNSENT_PREFS); } catch { kept = null; }
    if (kept && typeof kept === "object" && Object.keys(kept).length) {
      window.fetch("/api/user-prefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefs: kept }) }).catch(() => {});
    }
  });
}

let _sessionRedirecting = false;
// Send the reader to sign in, once, and leave a note the sign-in page shows ("Your session expired...").
function _sessionEnded(reason) {
  if (_sessionRedirecting) return;
  _sessionRedirecting = true;
  try { sessionStorage.setItem("tf_login_notice", reason === "session_expired" ? "expired" : "signin"); } catch { /* storage blocked */ }
  window.location.href = "/login.html?expired=1";
}

async function showCreditsModal(data) {
  const el = $("creditsModal");
  const reqEl = $("creditsReqValue");
  const balEl = $("creditsBalValue");
  if (!el) {
    if (await showConfirm((data?.error || "Insufficient credits") + "\n\nGo to pricing page?")) {
      window.location.href = "/pricing.html";
    }
    return;
  }
  const req = data?.required ?? 1;
  const bal = data?.balance ?? 0;
  if (reqEl) {
    reqEl.textContent = req === 1 ? "1 credit" : `${req} credits`;
  }
  if (balEl) {
    balEl.textContent = bal === 1 ? "1 credit" : `${bal} credits`;
  }
  el.classList.remove("hidden");
}

function closeCreditsModal() {
  $("creditsModal")?.classList.add("hidden");
}

const ALERT_DAYS = 10;
const EXPECTED_API_VERSION = 6;

// The name a plan is shown under everywhere ("standard" / "advance" are internal keys)
function planDisplayName(plan) {
  const p = String(plan || "free").toLowerCase();
  if (p === "advance" || p === "teams" || p === "pro") return "Teams";
  if (p === "standard" || p === "solo") return "Solo";
  return "Free";
}

// Turnover is a number of millions: "Unknown", "n/a" and other words are blank, "1,250.5" becomes "1250.5"
function cleanTurnoverValue(v) {
  const n = parseFloat(String(v == null ? "" : v).replace(/,/g, "").replace(/[^\d.]/g, ""));
  return isNaN(n) ? "" : String(n);
}

// "Measure from" starts at the active company profile's postcode instead of London, unless the reader has already
// chosen a place for that screen (its label is no longer the London default).
let _originSeededFor = "";
async function seedOriginFromProfile() {
  try {
    const meta = getActiveProfileMeta();
    const pc = String((meta && meta.postcode) || "").trim();
    if (!pc || _originSeededFor === pc || typeof resolveLocationAsync !== "function") return;
    if (window.TFLocation && window.TFLocation.recall()) return; // the reader's last chosen place wins over the profile postcode
    _originSeededFor = pc;
    const found = await resolveLocationAsync(pc);
    if (!found) return;
    window._profileOrigin = { lat: found.lat, lon: found.lon, pc };
    const targets = [
      [window._buyerFilterState || null, "lblLocationStatus", "selBuyerLocationCity"],
      [window._supplierFilterState || null, "lblSupplierLocationStatus", "selSupplierLocationCity"],
    ];
    targets.forEach(([st, lblId, selId]) => {
      // the reader already picked a place, unless the place on screen is still the one an earlier profile put there
      if (!st || (st.locationLabel !== "London" && st.locationLabel !== st._seededLabel)) return;
      st.userLat = found.lat;
      st.userLon = found.lon;
      st.locationLabel = pc;
      st._seededLabel = pc;
      const lbl = $(lblId);
      if (lbl) tfLocationNote(lbl, `Measuring distance from ${pc} (your company profile)`);
      // the dropdown said "London (Default)" while the distance was measured from the profile postcode (N5)
      const sel = $(selId);
      if (sel) {
        const london = sel.querySelector("option[value='London']");
        if (london) london.textContent = "London";
        let opt = sel.querySelector("option[value='profile']");
        if (!opt) {
          opt = document.createElement("option");
          opt.value = "profile";
          sel.insertBefore(opt, sel.firstChild);
        }
        opt.textContent = `${pc} (your company profile)`;
        sel.value = "profile";
      }
    });
  } catch (e) { /* the default stays London */ }
}

function storageKey(key) {
  const uid = (typeof state !== "undefined" && state && state.username) ? state.username : 'guest';
  const cleanKey = key.startsWith("tf_") ? key.substring(3) : key;
  return `tf_${uid}_${cleanKey}`;
}

// Logout: nothing of this user's stays in the browser for the next person to sign in (their searches and cached
// lists, the browser's results cache, and any AI key typed into the settings).
function clearUserBrowserData() {
  try {
    ["ai_provider", "ai_api_key", "ai_model", "tf_boot_accent"].forEach((k) => localStorage.removeItem(k));
    const prefix = storageKey("x").slice(0, -1); // tf_<user>_
    const doomed = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix) && /swr_|recent|saved|credit|plan|profile|location/i.test(k)) doomed.push(k);
    }
    doomed.forEach((k) => localStorage.removeItem(k));
  } catch (e) { /* storage blocked: nothing to clear */ }
  try { if (typeof SearchCache !== "undefined") SearchCache.clear(); } catch (e) { /* best effort */ }
  try { sessionStorage.removeItem(storageKey("visit_company")); } catch (e) { /* storage blocked */ }
}

