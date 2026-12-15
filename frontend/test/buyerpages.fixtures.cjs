// Test data for buyerpages.test.tsx: drawer replies, dashboards and followed categories, some carrying markup.
const { EVIL, awards } = require("./buyerradar.fixtures.cjs");
const insight = (o = {}) => ({ buyer: "Camden", type_label: "London borough", category: { label: "Gas " + EVIL },
  in_category: { awards: 12, frameworks: 2, suppliers: 4, total_value: 3e6, recent_awards: awards, shown: 5 },
  profile: { buyer_type: "LB", stats: { total_contracts: 400, earliest_award: "2015-01-01", latest_award: "2026-01-01", total_spend: 5e8, unique_suppliers: 90, competitive_awards: 30, direct_awards: 4 },
    top_suppliers: [{ supplier: EVIL, contracts: 3, value: 1e6, framework_appointments: 1 }, { supplier: "B", contracts: 1 }], sectors: [{ label: EVIL, awards: 4 }, { cpv: "4500", awards: 1 }],
    recent_awards: [{ ...awards[0], competitive: 1 }, { ...awards[1], competitive: 0 }, { title: "x", competitive: null }] }, ...o });
const insights = [insight(), insight({ profile: null, type_label: null, in_category: { awards: 1, suppliers: 1, recent_awards: [], shown: 1 } }),
  insight({ profile: { stats: { total_contracts: 1, unique_suppliers: 1 }, top_suppliers: [], sectors: [], recent_awards: [] } })];
const narratives = [null, { available: true, narrative: EVIL, provider: EVIL, based_on: [EVIL, "b"] }, { available: true, narrative: "n" }, { available: false, reason: "thin", message: EVIL }, { available: false, reason: "x" }, { available: false, reason: "x", message: EVIL }];
const ch = (o = {}) => ({ status: "ok", name: "ACME " + EVIL, company_number: "0123", url: "https://find-and-update/x", company_status: "active-proposal", incorporated: "2001-02-03", last_accounts: null, accounts_next_due: "2027-01-01", last_confirmation_statement: "2026-01-01", matched_by: "name",
  filings: [{ description: "confirmation-statement-" + EVIL, date: "2026-01-01", category: "confirmation-statement" }, { date: null }], owners: [{ name: EVIL, control: ["ownership-of-shares-75-to-100-percent", "x"], since: "2010-01-01" }, { name: null, control: [], ceased: false }, { name: "old", control: [], ceased: true }], ...o });
const profiles = [
  { supplier: { name: "ACME" }, google: { status: "ok", rating: 4.25, count: 1234, url: "https://g/x" }, companies_house: ch() },
  { supplier: { name: "ACME" }, google: { status: "error", detail: EVIL }, companies_house: ch({ url: "javascript:x", matched_by: "number", filings: [], owners: [{ name: "c", control: [], ceased: true }] }) },
  { supplier: { name: "ACME" }, google: { status: "ok", rating: "3", count: 0, url: "ftp://x" }, companies_house: ch({ filings_error: true, owners_error: true }) },
  { supplier: { name: EVIL }, google: null, companies_house: { status: "uncertain", name: EVIL, company_number: "9", url: "https://x", company_status: "dissolved-x" } },
  { supplier: { name: "S" }, google: { status: "not_found" }, companies_house: { status: "uncertain", company_number: EVIL } },
  { supplier: { name: "S" }, google: { status: "no_reviews" }, companies_house: { status: "not_connected" } },
  { supplier: { name: "S" }, google: { status: "weird" }, companies_house: {} },
];
const simRow = (o = {}) => ({ supplier: "ACME LTD", shared_cpv: ["5072", "5073"], supplier_id: 7, shared_awards: 3, awards: 9, shared_value: 4e5, buyers: 2, ...o });
const similar = [
  { supplier: "ACME:", basis: "cpv", category: { label: "Gas " + EVIL }, cpv: ["5072", EVIL, "1", "2", "3", "4"], cpv_labels: { 5072: "Repair " + EVIL }, widened: "all public bodies " + EVIL, rows: [simRow(), simRow({ supplier: EVIL, shared_cpv: [], supplier_id: null, awards: 3, shared_value: 0 })], total: 40 },
  { supplier: EVIL, basis: "none", category: { label: "X" }, cpv: [], rows: [simRow()], total: 1 },
  { supplier: "Y", basis: "cpv", category: { label: "X" }, cpv: [], widened: "w", rows: [], total: 0 },
];
const na = (o = {}) => ({ category: { label: "Gas " + EVIL }, limit: 25,
  elsewhere: { groups: [{ cpv: "5072", label: EVIL }, { cpv: "4500" }], rows: [{ supplier: EVIL, region: "London", sme: true, notices: 3, latest: "2025-01-01", supplier_id: 4 }, { supplier: "b", notices: 1 }], total: 60 },
  registered: { terms: ["gas", EVIL], rows: [{ supplier: "c", region: EVIL }, { supplier: "d", sme: true, supplier_id: 2 }], total: 2 }, ...o });
const notAwarded = [na(), na({ limit: 100 }), na({ elsewhere: { groups: [], rows: [], total: 0 }, registered: { terms: [], rows: [], total: 0 } }), na({ elsewhere: { groups: [{ cpv: "1" }], rows: [], total: 0 }, registered: { terms: ["x"], rows: [], total: 0 } })];
const renewals = [{ title: EVIL, url: "https://x/1", supplier: EVIL, value: 120000.4, value_is_ceiling: false, ends: "2027-03-01", days_left: 30, route: EVIL, cpv: "5072", started: "2024-03-01" },
  { title: null, url: "javascript:1", supplier: null, value: 5e6, value_is_ceiling: true, ends: null, days_left: null, route: null, started: "bad" }, { days_left: 1 }];
const activity = [{ buyer: EVIL, title: EVIL, category: EVIL, category_key: "cpv:5072|q:" + EVIL, supplier: EVIL, value: 1e5, signed: "2026-01-01" }, { buyer: "b", category: null }];
const D = (o = {}) => ({ renewals: { count: 12, items: renewals }, unavailable: [], engagements: { active: 2, total: 3, recent: [{ id: 5, title: EVIL, status: "draft", updated_at: "2026-11-01" }] },
  watchlist: { count: 2 }, peer_activity: activity, ...o });
const dashboards = [D(), D({ renewals: null, unavailable: ["renewals", "peer_activity"], engagements: { active: 0, total: 0, recent: [] }, watchlist: { count: 0 }, peer_activity: [] }),
  D({ renewals: { count: 0, items: [] }, peer_activity: Array.from({ length: 8 }, () => activity[1]) }), D({ peer_activity: [], unavailable: ["peer_activity"] })];
const watch = [{ key: "preset:gas", preset: "gas", label: "Gas" }, { key: "cpv:5072|q:" + EVIL, cpv: "5072", q: EVIL, label: EVIL }];
module.exports = { EVIL, insights, narratives, profiles, similar, notAwarded, renewals, activity, dashboards, watch };
