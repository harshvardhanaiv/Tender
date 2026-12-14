// Growth Studio models for frontend/test/growth.test.tsx: hostile text, odd values and every state of each pane.
const EVIL = `<img src=x onerror=alert(1)>"'><script>alert(2)</script> & O'Neill`;
const sig = (i, extra) => ({
  key: "k" + i, type: ["renewal", "development", "engagement", "funding", "weird"][i % 5], buyer: i === 3 ? EVIL : "Leeds City Council", authority: i % 2 ? "Metropolitan district" : "",
  fit: 40 + i * 9, band: i === 2 ? "" : undefined, headline: "Contract ends " + i, detail: i % 3 ? "Detail " + EVIL : "",
  fit_parts: [{ label: "Trade", points: 20, max: 30, note: "Matches" }, { label: "Size", points: 0, max: 0, note: EVIL }],
  contracts: i % 2 ? [{ title: "Cleaning " + EVIL, ends: "2027-03-31", days_left: i, suppliers: ["A", "B", "C", "D"], supplier_count: 6, value: 120000, annual_value: 40000, framework: i === 3 },
    { title: "Other", ends: null, days_left: null, suppliers: [], value: null }] : [],
  more_contracts: i === 1 ? 3 : 0,
  target: { targetable: i !== 4, reason: i === 4 ? "No contact " + EVIL : "" },
  state: { dismissed: i === 2, opted_out: i === 1, campaigns: i === 1 ? [{ id: 5, name: "Spring " + EVIL }, { id: 6, name: "B" }, { id: 5, name: "dup" }] : i === 2 ? [{ id: 9, name: "One" }] : [] },
  services: i === 0 ? ["Cleaning", EVIL] : [],
  links: [{ label: "Notice", url: "https://example.org/n?a=1&b=2" }, { label: "Bad", url: "javascript:alert(1)" }],
  ...extra,
});
const data = (n, extra) => ({ total: n, shown: Math.min(n, 4), counts: { renewal: 3, development: 400, engagement: 1, funding: 2, dismissed: 2 }, shown_by_type: { development: 25 },
  below_min_fit: 4, filters: { min_fit: 60 }, signals: Array.from({ length: Math.min(n, 5) }, (_, i) => sig(i)),
  notes: { development: "Dev note", funding: "Fund " + EVIL, truncated: "Cut", fit: "Fit note", where: EVIL }, ...extra });
const campaigns = [{ id: 1, name: "Spring", status: "active" }, { id: 2, name: EVIL, status: "draft" }, { id: 3, name: "Done", status: "completed" }];
const signalsModels = [
  { filters: {}, suggestions: [] },
  { filters: {}, suggestions: [{ preset: "clean", label: "Cleaning", matches: ["a", EVIL] }] },
  { filters: { preset: "x" }, status: "loading" },
  { filters: { preset: "x" }, status: "error", error: EVIL },
  { filters: { preset: "x" }, status: "error" },
  { filters: { preset: "x" }, status: "ok" },
  { filters: { preset: "x", types: ["development", "funding"] }, status: "ok", data: data(5), selected: ["k1", "k3"], expanded: ["fit:k0", "more:k1", "more:k3"], showDismissed: true, campaigns, maxPerType: 25 },
  { filters: { q: "x", types: ["renewal"] }, status: "loading", data: data(3), selected: [], expanded: [], campaigns: [] },
  { filters: { cpv: "1" }, status: "ok", data: data(0, { counts: {}, signals: [], notes: null }), selected: [], expanded: [], suggestions: [{ preset: "p", label: "L" }] },
  { filters: { cpv: "1" }, status: "ok", data: data(2, { counts: { renewal: 1 }, notes: {} }), selected: ["k0"], expanded: ["fit:k1"], campaigns: [campaigns[2]] },
];
const camp = (i, extra) => ({ id: i, name: i === 2 ? EVIL : "Camp " + i, status: ["draft", "active", "paused", "completed", "odd"][i % 5], category_label: i % 2 ? "Cleaning" : "", profile_name: i === 1 ? "Acme " + EVIL : "",
  channel: "email", channel_label: i % 2 ? "Email" : "", counts: i === 3 ? undefined : { targets: i * 3, sent: i, replied: 1, meetings: i === 1 ? 1 : 2 }, last_activity_at: i === 0 ? null : "2026-12-10T10:00:00", created_at: "2026-11-01T10:00:00", ...extra });
const campaignModels = [
  { status: "loading" }, { status: "error", error: EVIL }, { status: "ok", list: [] },
  { status: "ok", list: [], suppressions: [{ key: "a", name: EVIL, created_at: "2026-01-02" }, { key: "b" }], suppressionsOpen: true },
  { status: "ok", list: [0, 1, 2, 3, 4].map((i) => camp(i)), duplicateDrafts: 2, suppressions: [{ key: "x", name: "X" }] },
  { status: "loading", list: [camp(1)], duplicateDrafts: 1, suppressionsOpen: false },
];
const perfData = (n, extra) => ({ window: "90", tiles: { campaigns_run: n, buyers_reached: 12, sent: 7, replied: 2, reply_rate: 0.2857, pipeline_value: 1250000, tenders_tracked: 3, tenders_with_value: 1 },
  funnel: [{ label: "Sent", value: 100 }, { label: "Replied " + EVIL, value: 1 }, { label: "Met", value: 0 }],
  campaigns: Array.from({ length: n }, (_, i) => ({ id: i, name: i === 1 ? EVIL : "C" + i, sent: i, replied: 0, meetings: 1, tenders: i === 2 ? 2 : 0 })), notes: { a: "Note " + EVIL, b: "B" }, ...extra });
const perfModels = [
  { status: "loading" }, { status: "error", error: "x" }, { status: "ok" }, { status: "ok", data: perfData(0) },
  { status: "ok", data: perfData(3) }, { status: "ok", data: perfData(2, { window: "all", notes: null, tiles: { sent: 0, reply_rate: null, pipeline_value: null, tenders_tracked: 0 } }) },
  { status: "ok", data: perfData(1, { window: "weird", notes: {} }) },
];
const conns = [null, { status: "loading" }, { status: "ok" },
  { status: "ok", info: { ready: true, wallet: { mailboxes: [{ email: "a@b.c" }], phone_status: { active: 2 }, social_channels: ["linkedin", EVIL] } } },
  { status: "ok", info: { ready: false, wallet: { phone_numbers: 1 } } },
  { status: "ok", info: { ready: true, wallet: { phone_numbers: 1, social_channels: [] }, own: [] } }];
module.exports = { signalsModels, campaignModels, perfModels, conns, EVIL };
