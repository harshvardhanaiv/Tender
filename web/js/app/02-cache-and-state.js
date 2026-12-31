// ── Stale-while-revalidate ──────────────────────────────────────────────────────────────────────
// Supplier / Buyer Intelligence show the last result they had for the same query immediately, then
// replace it when fresh data arrives. Cached per user in localStorage; every access is guarded
// because storage can be full, blocked, or disabled (private windows).
const SWR_MAX_AGE_MS = 24 * 3600 * 1000;

function swrRead(key) {
  try {
    const raw = localStorage.getItem(storageKey(`swr_${key}`));
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || !entry.data || Date.now() - entry.at > SWR_MAX_AGE_MS) return null;
    return entry.data;
  } catch { return null; }
}

function swrWrite(key, data) {
  try {
    localStorage.setItem(storageKey(`swr_${key}`), JSON.stringify({ at: Date.now(), data }));
  } catch { /* full or blocked: the cache is an optimisation, never required */ }
}

function swrClearPrefix(prefix) {
  try {
    const fullPrefix = storageKey(`swr_${prefix}`);
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) toRemove.push(k);
    }
    toRemove.forEach(k => localStorage.removeItem(k));
  } catch { /* ignore */ }
}

// A thin animated bar on a list while newer data is on its way (see .tf-refreshing in theme.css).
function setRefreshing(el, on) {
  if (!el) return;
  el.classList.toggle("tf-refreshing", Boolean(on));
  if (on) el.setAttribute("aria-busy", "true"); else el.removeAttribute("aria-busy");
}

const state = {
  // names this tab to the server, so a new search here stops the last one it was following (and nobody else's)
  tabId: Math.random().toString(36).slice(2, 12),
  q: "",
  keywordScope: "all",
  scope: "all",
  total: null,
  totalExact: true,
  hasMore: false,
  rows: [],
  meta: null,
  _cacheOpenToken: 0,
  activeKey: null,
  jobId: null,
  searchPhase: "complete",
  pollTimer: null,
  sort: null,   // null | "value_asc" | "value_desc"
  dateFilterType: "published", // "deadline" | "published" -- the top-bar control is labelled Published
  dateFilterActive: false,
  dateFilterValueMin: null,
  dateFilterValueMax: null,
  dateFilterPreset: "all", // "all" | "7" | "14" | "30" | "60" | "custom"
  statusFilter: "opportunities", // "all" | "opportunities" | "awards"
  sourceFilter: "all", // "all" | one of the portal ids
  valueMin: null, // number | null — min estimated value filter
  valueMax: null, // number | null — max estimated value filter
  valueIncludeUnstated: true, // a value range keeps notices that state no value, and labels them
  // R2.4: a distance limit keeps only notices known to be inside it; the bar above the results offers the rest back
  distanceIncludeUnknown: false,
  distanceStrict: true,
  distanceFromManual: false,
  view: "table", // "table" | "card"
  currentPage: 1,
  pageSize: 25,
  recentSearches: [],
  savedSearches: [],
  activeProfileId: "", // company profile used for Fit Score (""= none)
  fitMin: null, // number | null — minimum fit score filter
  fitCache: {}, // tender_key -> { quick: {...}, deep: {...} }
  tasks: [],
  tasksPanelUserClosed: false,
  questionnaireAnswers: {},
  lastAnalysis: null,
  uploadedFiles: [],
  bidUploadedFiles: [],
  bidCompanyFiles: [],
  companyProfiles: [],
  historyFilterType: "all",
  historyItems: [],
  pipeline: {},         // tender_key -> { stage, notes, title, ... }
  pipelineView: false,  // true = dashboard/pipeline panel is open
  username: "",
  creditBalance: null,
  creditCosts: { proposal: 10, download: 3 },
  plan: "free",
  selectedKeys: new Set(), // rowKey()s ticked in the results list, for Export
  pendingChange: null,  // { plan, date } for a downgrade that has not started yet
  periodEnd: "",        // yyyy-mm-dd the current billing period ends
  nextExpiry: null,     // {amount, expires_at} of the credits that run out first
  monthlyAllowance: undefined,  // {received, left, added_on, current} of the plan's credits added last; null: never added
  lowCredit: false,
  lang: "en", // loaded from user-scoped storage after identity resolves
  managedCountries: ["United Kingdom"],
};

// Day 2 (10 Dec 2026): the React parts of the page read the search company from one shared store
// (frontend/src/store/company.ts). Every change of state.activeProfileId or state.companyProfiles, wherever in this
// file it happens, is published as a "tf:company" event and kept in window.tfCompany for a reader that starts later.
(function publishCompanyChoice() {
  let active = state.activeProfileId;
  let profiles = state.companyProfiles;
  const send = () => {
    const snap = {
      activeId: String(active || ""),
      profiles: (Array.isArray(profiles) ? profiles : []).map((p) => ({ id: String(p && p.id), name: String((p && p.name) || "") })),
    };
    window.tfCompany = snap;
    try { window.dispatchEvent(new CustomEvent("tf:company", { detail: snap })); } catch (e) { /* no listener can break the app */ }
  };
  Object.defineProperty(state, "activeProfileId", {
    enumerable: true, configurable: true,
    get() { return active; },
    set(v) { if (v === active) return; active = v; send(); },
  });
  Object.defineProperty(state, "companyProfiles", {
    enumerable: true, configurable: true,
    get() { return profiles; },
    set(v) { profiles = v; send(); },
  });
  send();
})();
window.state = state;

const $ = (id) => document.getElementById(id);

