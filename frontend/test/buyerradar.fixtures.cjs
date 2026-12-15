// Test data for buyerradar.test.tsx: buyers, suppliers, value ranges and awards, some of them carrying markup.
const EVIL = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const award = (o = {}) => ({ title: "Gas servicing", url: "https://x.gov/n/1", supplier: "ACME LTD", value: 250000, value_is_ceiling: false, route: "Open", started: "2024-01-02", ends: "2027-01-01", matched_by: "CPV 5072", ...o });
const awards = [award(), award({ url: "javascript:alert(1)", title: EVIL, supplier: EVIL, route: EVIL, matched_by: EVIL }), award({ value: null, route: "Not stated", started: null, signed: "2023-05-05", ends: null, matched_by: null, supplier: null, title: null }),
  award({ value: 5e6, value_is_ceiling: true, shared_with: 3, notice_value: 1.5e7 }), {}];
const peer = (o = {}) => ({ key: "k1", buyer: "London Borough Of Camden", is_me: false, type_label: "London borough", awards: 12, frameworks: 1, main_supplier: "ACME LTD:", main_supplier_key: "acme", main_supplier_id: 9,
  latest: { title: "Boilers", value: 120000, value_is_ceiling: false, route: "Open", started: "2024-03-01" }, latest_signed: "2024-02-01", ...o });
const peersRows = [peer(), peer({ key: EVIL, buyer: EVIL, is_me: true, type_label: EVIL, frameworks: 2, main_supplier: EVIL, main_supplier_key: EVIL, main_supplier_id: EVIL, latest: { title: EVIL, route: EVIL, value: 9e6, value_is_ceiling: true }, latest_signed: null }),
  peer({ key: "k3", frameworks: 0, main_supplier: null, latest: null, latest_signed: null }), peer({ key: "k4", main_supplier_key: null, main_supplier_id: null, latest: { started: "2022-01-01" }, latest_signed: null })];
const peersPages = [{ rows: peersRows, total: 4, page: 1, pages: 1, sort: "recent" }, { rows: peersRows.slice(0, 2), total: 51, page: 1, pages: 3, sort: "awards" },
  { rows: peersRows, total: 51, page: 3, pages: 3, sort: "name" }, { rows: [], total: 0, page: 1, pages: 0, sort: "value" }, { rows: [peer()], total: 1, page: 2, pages: 3, sort: EVIL }];
const sup = (o = {}) => ({ supplier: "ACME LTD", buyers: 5, contracts: 9, framework_appointments: 2, total_value: 3.2e6, avg_contract: 400000, valued_contracts: 8, avg_term_months: 30, latest_signed: "2024-01-01", repeat_rate: 0.4, price_band: "Mid", ...o });
const suppliers = [{ rows: [], total: 0 }, { rows: [sup(), sup({ supplier: EVIL, price_band: EVIL, repeat_rate: null, total_value: null, avg_contract: null, valued_contracts: 0, avg_term_months: null, latest_signed: null, buyers: 1 })], total: 2 },
  { rows: Array.from({ length: 15 }, (_, i) => sup({ supplier: "S" + i, buyers: i, repeat_rate: null, price_band: null })), total: 40 }];
const band = (p10, med, p90, min, max) => ({ p10, median: med, p90, min, max });
const costs = [
  { overall: { label: "All", contracts: 120, annualised: 80, total: band(5e4, 2e5, 9e5, 1e3, 5e7), annual: band(2e4, 8e4, 3e5, 500, 2e6) }, by_type: [{ label: "Council " + EVIL, contracts: 10, annualised: 5, total: band(1e5, 3e5, 7e5, 4e4, 1e6), annual: band(1e4, 5e4, 2e5, 1e3, 3e5) }, { label: "NHS", contracts: 50, annualised: 0, total: band(1e4, 2e4, 9e4, 9e3, 2e5) }], excluded_frameworks: 12, excluded_no_value: 30, excluded_outliers: 2 },
  { overall: { label: "All", contracts: 30, annualised: 0, total: band(5e4, 2e5, 9e5, 1e3, 5e7) }, by_type: [{ label: "Only", contracts: 30, total: band(5e4, 2e5, 9e5, 1e3, 5e7) }], excluded_frameworks: 0, excluded_no_value: 1, excluded_outliers: 0 },
  { overall: { label: "All", contracts: 2 }, by_type: [], excluded_frameworks: 0, excluded_no_value: 0 },
];
const summaries = [{ awards: 1234, frameworks: 12, buyers: 30, suppliers: 50, total_value: 9.5e7, coverage: { with_value: 0.63 } }, { awards: 0, frameworks: 0, buyers: 0, suppliers: 0, total_value: null, coverage: {} }];
const opts = { presets: [{ preset: "gas", label: "Gas servicing" }, { preset: "evil", label: EVIL }], authority_types: [{ id: "all", label: "All public bodies" }, { id: "london-borough", label: "London boroughs" }, { id: EVIL, label: EVIL }], windows: [{ id: "1y", label: "Last year" }, { id: "3y", label: "Last 3 years" }] };
const watch = [{ key: "preset:gas", preset: "gas", label: "Gas servicing" }, { key: "q:" + EVIL, q: EVIL, label: EVIL }];
const data = (o = {}) => ({ category: { key: "preset:gas", preset: "gas", label: "Gas " + EVIL }, truncated: false, summary: summaries[0], notes: { values: "Values " + EVIL, size: "Size." }, filters: { window_label: "In the Last 3 Years" }, computed_at: "2026-12-01", peers: peersPages[0], suppliers: suppliers[1], cost: costs[0], ...o });
module.exports = { EVIL, awards, peersRows, peersPages, suppliers, costs, summaries, opts, watch, data, peerAwards: [{ awards, total_awards: 40, shown: 5 }, { awards: [], total_awards: 0, shown: 0 }] };
