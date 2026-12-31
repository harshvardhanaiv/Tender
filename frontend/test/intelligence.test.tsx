// Buyer and Supplier intelligence (src/screens/Intelligence.tsx) draw exactly what supplierListHtml() / buyerFeedHtml() /
// buyerRadarHtml() in 41-profile-page.js draw, and the watch button is exactly TFWatch.modelHtml() from web/watchlist.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BuyerFeed, BuyerRadar, SupplierList, WatchButton } from "../src/screens/Intelligence";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const require = createRequire(import.meta.url);
const TFWatch = require(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "watchlist.js"));
(globalThis as any).__tfwatch = TFWatch;
const D = fromAppJs(["escapeHtml", "watchBtnHtml", "supplierListHtml", "buyerFitPopoverHtml", "buyerFitSummaryHtml", "buyerFeedHtml", "buyerRadarHtml"],
  "const window = { TFWatch: globalThis.__tfwatch };");
const evil = `<img src=x onerror=alert(1)> & "q" 'a'`;
const SP = { space: true };

const watchOff = { kind: "supplier", key: "12", name: "Acme Ltd", from: "supplier_intelligence", on: false };
const watchOn = { kind: "buyer", key: "ESSEX COUNTY COUNCIL", name: "Essex County Council", from: "buyer_intelligence", on: true };
const watchEvil = { kind: "buyer", key: evil, name: evil, from: "buyer_intelligence", on: true };

test("the watch button is drawn exactly as watchlist.js draws it", () => {
  for (const w of [watchOff, watchOn, watchEvil]) sameHtml(renderToStaticMarkup(<WatchButton w={w} />), TFWatch.modelHtml(w, { label: true }), w.key);
  // buttonHtml() is the same button
  TFWatch._setItems([{ kind: "buyer", entity_key: "ESSEX COUNTY COUNCIL" }]);
  assert.equal(TFWatch.buttonHtml("buyer", "Essex County Council", "Essex County Council", "buyer_intelligence", { label: true }), TFWatch.modelHtml(watchOn, { label: true }));
  assert.deepEqual(TFWatch.buttonModel("buyer", " Essex County Council ", "Essex County Council", "buyer_intelligence"), { ...watchOn, name: "Essex County Council" });
});

const suppliers: any[] = [
  { id: "12", active: true, name: "ACME LTD", display: "Acme Ltd", reg: "#01234567", region: "South East", size: "sme", vcse: true, won: 40, pct: 100, value: "£1.20M", fw: "3", watch: watchOff },
  { id: "13", active: false, name: "Big Corp plc", display: "Big Corp plc", reg: "Reg: not available", region: "UK", size: "large", vcse: false, won: 1, pct: 3, value: "£0 (Unstated)", fw: "–", watch: watchOn },
  { id: "14", active: false, name: "Other", display: "Other", reg: "#X", region: "Wales", size: "", vcse: false, won: 0, pct: 3, value: "£5k", fw: "–", watch: null },
  { id: evil, active: false, name: evil, display: evil, reg: evil, region: evil, size: "", vcse: true, won: 2, pct: 5, value: evil, fw: evil, watch: watchEvil },
];

test("the supplier list is drawn exactly as 41-profile-page.js draws it", () => {
  const views: any[] = [{ empty: true, q: "" }, { empty: true, q: "serco" }, { empty: true, q: evil }, { rows: suppliers }, { rows: suppliers.slice(0, 1) }];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<SupplierList {...v} />), D.supplierListHtml(v), `suppliers ${i}`, SP);
});

const fit = (over: any = {}) => ({
  match_score: 84,
  fit_factors: [
    { label: "Sector match", weight: 40, band: "strong", score: 92, note: "Buys IT services like yours" },
    { label: "Openness", weight: 25, band: "medium", score: 55, note: "Some repeat suppliers" },
    { label: "Distance", weight: 15, band: "weak", score: 0, note: "Far away" },
  ],
  engagement: { percent: 62, level: "high", note: "Good chance" },
  why_seeing_this: "",
  ...over,
});
const card = (over: any = {}) => ({
  name: "ESSEX COUNTY COUNCIL", display: "Essex County Council", type: "Local Authority", watch: watchOn,
  tags: [{ text: "Renewal Soon", bg: "rgba(217,119,6,0.1)", color: "#d97706", title: "Contract expiring" },
    { text: "Similar Buyer", bg: "rgba(37,99,235,0.08)", color: "var(--primary,#2563eb)", title: "" }],
  dist: { approx: false, miles: 12 }, matchColor: "#10b981", fit: fit(),
  spend: "£12.4M", contracts: 120, repeat: "28%", renewal: "1 Mar 2027", vendors: ["Capita", "Serco"], ...over,
});

test("the buyer feed is drawn exactly as 41-profile-page.js draws it", () => {
  const views: any[] = [
    { empty: true, search: "", suggest: "" },
    { empty: true, search: "essex", suggest: "Essex County Council" },
    { empty: true, search: evil, suggest: evil },
    { cards: [card(), card({ dist: { approx: true, miles: 3 }, watch: null, tags: [], vendors: [], fit: fit({ engagement: null, fit_factors: [] }) }),
      card({ dist: null, fit: fit({ fit_factors: [{ label: "Sector", weight: 40, band: "medium", score: 140, note: "n" }], why_seeing_this: "Near you" }) })] },
    { cards: [card({ name: evil, display: evil, type: evil, watch: watchEvil, tags: [{ text: evil, bg: "red", color: "blue", title: evil }], spend: evil,
      contracts: evil, repeat: evil, renewal: evil, vendors: [evil, "x"],
      fit: fit({ fit_factors: [{ label: evil, weight: 1, band: evil, score: 50, note: evil }], engagement: { percent: 1, level: evil, note: evil }, why_seeing_this: evil }) })] },
  ];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<BuyerFeed {...v} />), D.buyerFeedHtml(v), `feed ${i}`, SP);
});

const row = (over: any = {}) => ({
  id: "77", name: "Essex County Council", type: "Local Authority", dist: { approx: false, miles: 8 }, title: "Highways maintenance",
  cpv: "Repair and maintenance services", supplier: "Ringway", value: "£2.5M", end: "31 Mar 2027", days: "in 107 days", daysColor: "#dc2626", ...over,
});

test("the renewals table is drawn exactly as 41-profile-page.js draws it", () => {
  const views: any[] = [
    { empty: true, search: "" }, { empty: true, search: evil },
    { rows: [row(), row({ dist: { approx: true, miles: 40 }, value: null, daysColor: "var(--text)" }), row({ dist: null })] },
    { rows: [row({ id: evil, name: evil, type: evil, title: evil, cpv: evil, supplier: evil, value: evil, end: evil, days: evil })] },
  ];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<table><tbody><BuyerRadar {...v} /></tbody></table>), `<table><tbody>${D.buyerRadarHtml(v)}</tbody></table>`, `radar ${i}`, SP);
});

test("nothing from the server is drawn as markup, and no buyer name is put into a script", () => {
  const html = renderToStaticMarkup(<><SupplierList rows={suppliers} /><BuyerFeed cards={[card({ name: evil, display: evil })] as any} /></>);
  assert.ok(!html.includes("<img"));
  const old = D.supplierListHtml({ rows: suppliers }) + D.buyerFeedHtml({ cards: [card({ name: evil, display: evil })] }) + D.buyerRadarHtml({ rows: [row({ name: evil })] });
  assert.ok(!old.includes("<img"));
  assert.ok(!/onclick|onmouseover/.test(old), "names reach the click handlers through data attributes");
});

// ── the states around the lists and profiles (IntelStates.tsx) ──
import { BuyerHiddenNote, BuyerState, SupplierGroup, SupplierHints, SupplierPager, SupplierState } from "../src/screens/IntelStates";

const S = fromAppJs(["escapeHtml", "supplierStateHtml", "supplierHintsModel", "supplierHintsHtml", "supplierGroupModel", "supplierGroupHtml",
  "supplierPagerModel", "supplierPagerHtml", "buyerStateHtml", "buyerHiddenNoteModel", "buyerHiddenNoteHtml"]);
const bad = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;

test("the supplier list's and profile's loading, error and no-match boxes are drawn exactly as 41-profile-page.js draws them", () => {
  for (const m of [{ kind: "listLoading" }, { kind: "detailLoading" }, { kind: "listError", text: bad }, { kind: "detailError", text: "Failed" },
    { kind: "noMatch", text: bad }, { kind: "noMatch", text: "" }, { kind: "odd" }]) {
    sameHtml(renderToStaticMarkup(<SupplierState {...m} />), S.supplierStateHtml(m), `state ${JSON.stringify(m)}`);
  }
});

test("the search hints, the name group and the pager are drawn exactly as 41-profile-page.js draws them", () => {
  for (const [data, q] of [[{}, "x"], [{ did_you_mean: { name: bad } }, bad], [{ place: { trade: bad, name: "Kent", unknown: 2 } }, "x"], [{ place: { trade: "roofing", name: "Kent", unknown: 0 } }, "x"], [{ buyers: [{ name: "Kent CC", contracts: 1234 }, { name: bad, contracts: 0 }] }, "kent"],
    [{ did_you_mean: { name: "Serco" }, buyers: [{ name: "Serco", contracts: 2 }] }, "serc"]] as [any, string][]) {
    const m = S.supplierHintsModel(data, q);
    sameHtml(renderToStaticMarkup(<SupplierHints {...m} />), S.supplierHintsHtml(m), `hints ${JSON.stringify(data)}`);
  }
  const group = { brand: bad, note: "Related by name only", totals: { records: 3, awards: 12345, value: 2500000 },
    members: [{ id: 1, name: "Serco Limited", awards: 1, value: 10 }, { id: 2, name: bad, awards: 5, value: 999999 }] };
  for (const d of [group, { ...group, note: null, members: [] }]) {
    const m = S.supplierGroupModel(d);
    sameHtml(renderToStaticMarkup(<SupplierGroup {...m} />), S.supplierGroupHtml(m), "group");
  }
  for (const [page, per, total, pages] of [[1, 25, 0, 0], [1, 25, 10, 1], [1, 25, 1000, 40], [3, 50, 1000, 20], [20, 50, 1000, 20], [2, 100, 150, 2], [7, 25, 175, 7]]) {
    const m = S.supplierPagerModel(page, per, total, pages);
    sameHtml(renderToStaticMarkup(<SupplierPager m={m} />), S.supplierPagerHtml(m), `pager ${page}/${pages}`);
  }
  assert.deepEqual([...S.supplierPagerModel(20, 50, 1000, 20).nums], [16, 17, 18, 19, 20]);
  assert.equal(S.supplierPagerModel(1, 25, 1000, 40).line, "Showing 1-25 of 1,000 suppliers");
});

test("the buyer feed's placeholders and error, the renewals loading row and the hidden-buyers note are drawn exactly as 41-profile-page.js draws them", () => {
  for (const kind of ["feedLoading", "feedError", "radarLoading", "odd"]) {
    const react = kind === "radarLoading"
      ? renderToStaticMarkup(<table><tbody><BuyerState kind={kind} /></tbody></table>) : renderToStaticMarkup(<BuyerState kind={kind} />);
    const old = kind === "radarLoading" ? `<table><tbody>${S.buyerStateHtml({ kind })}</tbody></table>` : S.buyerStateHtml({ kind });
    sameHtml(react, old, kind);
  }
  for (const [d, all] of [[{}, false], [{ hidden_no_sector: 12 }, false], [{ hidden_no_sector: 12 }, true], [{}, true], [{ hidden_no_location: 3400 }, false],
    [{ hidden_no_sector: 5, hidden_no_location: 2 }, false], [{ hidden_no_location: 2 }, true]] as [any, boolean][]) {
    const m = S.buyerHiddenNoteModel(d, all);
    sameHtml(renderToStaticMarkup(<BuyerHiddenNote {...m} />), S.buyerHiddenNoteHtml(m), `note ${JSON.stringify(d)} ${all}`);
  }
});

// ── the invite window and the AI Summary (IntelWindows.tsx) ──
import { BdPlaybook, SubInvite, SubInviteNote, SupplierSummary } from "../src/screens/IntelWindows";

test("the invite window's body is drawn exactly as 41-profile-page.js draws it", () => {
  const W = fromAppJs(["escapeHtml", "subInviteListHtml", "subInviteTabHtml", "subInviteShellHtml", "subInviteNoteHtml"]);
  const row = { id: "1", checked: false, name: "Acme Ltd", sme: true, vcse: false, meta: "#0123 · London · 3 similar awards", email: "a@acme.example", site: "https://acme.example" };
  const base = { buyer: false, name: bad, tab: "registered", chips: [{ code: "45", description: "Construction" }, { code: bad, description: "" }], company: "AIVHUB LTD",
    subject: "Invitation to take part as a subcontractor", totals: { registered: 12, unregistered: 0 }, rows: [row], empty: "No registered suppliers found for these sectors.",
    more: "Showing the 1 with the most similar awards, of 12.", count: "None selected" };
  for (const m of [base, { ...base, buyer: true, chips: [], company: "", tab: "unregistered", rows: [] },
    { ...base, rows: [{ ...row, checked: true, vcse: true, sme: false, email: "", site: "" }, { ...row, id: "2", name: bad, meta: bad, email: bad, site: bad }], count: "1 selected" }]) {
    sameHtml(renderToStaticMarkup(<SubInvite m={m} />), W.subInviteShellHtml(m), `invite ${m.tab} ${m.rows.length}`);
  }
  for (const m of [{ kind: "loading", text: "Finding suppliers that have won similar work…" }, { kind: "message", text: bad }, { kind: "error", text: bad }]) {
    sameHtml(renderToStaticMarkup(<SubInviteNote {...m} />), W.subInviteNoteHtml(m), `note ${m.kind}`);
  }
});

test("the AI Summary window is drawn exactly as 41-profile-page.js draws it", () => {
  const W = fromAppJs(["escapeHtml", "displayName", "formatCurrencyVal", "safeHttpUrl", "supplierNoticeModel", "supplierNoticeHtml", "supplierContactModel",
    "contactItemHtml", "supplierSummaryModel", "supplierSummaryHtml"]);
  const data = {
    supplier: { id: 7, name: bad, company_number: "0123", region: "London", sme_status: "SME", vcse_status: null, email: "info@acme.example", phone: "n/a", website: "acme.example", address: bad,
      found_contacts: { status: "found", emails: [], phones: ["020 1234"], website: "" } },
    metrics: { total_awards: 14, total_value: 2.5e9, avg_value: 1234, non_competitive_ratio: 12.345, top_authorities: [{ authority_name: bad, count: 3, total_value: 50000 }] },
    summary_bullets: ["Plain", "Has **bold part** and **more**", bad, "**all bold**", ""],
    awards: [{ tender_title: bad, authority_name: "Kent", contract_value: 1e6, currency: "GBP", date_signed: "2026-01-02", contract_duration: "24 months", notice_url: "https://n.example/1" },
      { tender_title: "B", authority_name: null, contract_value: null, date_signed: null }],
    company_summary: "Overview " + bad, contract_win_analysis: "",
  };
  for (const d of [data, { supplier: {}, metrics: {} }, { ...data, supplier: { name: "X", found_contacts: null }, contract_win_analysis: "Wins", company_summary: "" }]) {
    const m = W.supplierSummaryModel(d);
    sameHtml(renderToStaticMarkup(<SupplierSummary {...m} />), W.supplierSummaryHtml(m), "summary");
  }
  for (const m of [{ loading: true }, { error: bad }]) sameHtml(renderToStaticMarkup(<SupplierSummary {...(m as any)} />), W.supplierSummaryHtml(m), JSON.stringify(m));
  const runs = W.supplierSummaryModel(data).bullets[1].map((r: any) => (r.b ? `[${r.t}]` : r.t)).join("");
  assert.equal(runs, "Has [bold part] and [more]");
});

test("the BD Playbook window is drawn exactly as 41-profile-page.js draws it", () => {
  const W = fromAppJs(["escapeHtml", "displayName", "formatCurrencyVal", "safeHttpUrl", "supplierContactModel", "contactItemHtml", "bdPlaybookModel", "bdPlaybookHtml"]);
  const full = {
    supplier: { id: 7, name: bad, company_number: "0123", region: "London", email: "a@b.example", phone: "n/a", website: "x.example", sme_status: "SME" },
    target_award: { tender_title: bad, authority_name: "Kent", contract_value: 1e6, date_signed: "2026-01-02", contract_duration: "24 months", procurement_type: "Open" },
    registry_data: { status: "Active", sic_codes: ["62020"], profile_url: "https://ch.example/1" },
    seller_services: ["Cleaning", bad],
    playbook: {
      sales_priority_score: "72", executive_summary: bad,
      who_is_company: { narrative: "N", signals: ["a", bad, "n/a"], filings_summary: { status: "Dissolved", sic_code: null } },
      contract_battlecard: [{ contract_title: "T", scope: bad }, { tender_title: "U", contract_value: "£5" }],
      why_now: { narrative: "", delivery_risks: [bad] },
      target_contacts: { contacts: [{ role: "CD", name: "Ann", confidence: "Verified", responsibility: "R" }, "Ops", { confidence: "High" }], finding_tip: bad },
      ways_in: [{ angle_title: "A", recommendation_badge: "Primary", pitch: bad }, { matched_service: "" }],
      sales_scripts: { cold_email_v1: { subject: bad, body: "B\nline" }, cold_email_v2: { body: "x" }, linkedin_note: bad, linkedin_followup: "f",
        cold_call: { opening: "o", discovery_questions: ["q", bad], voicemail: "v" }, meeting_agenda: ["1", bad] },
      objection_handling: [{ objection: bad, likely_context: "c", winning_response: "w" }, "plain"],
      outreach_cadence: [{ day: "D1", channel: "Phone", action: bad }, "two"],
      sources: { verified_facts: [bad], inferences: [], data_inconsistencies: ["i"], links: [{ url: "https://n.example", title: bad }, {}] },
    },
  };
  const cases = [full, {},
    { supplier: { name: "S", company_number: "not available" }, target_award: {}, playbook: { personalized_cold_email: "E", linkedin_message: "L", cold_call_script: "C",
      discovery_questions: ["d"], objection_handling: "a string", outreach_followup_plan: "text", ways_in: [], recommended_sales_opportunity: bad, sources_and_evidence: { verified_facts: "x" } } },
    { supplier: { name: "S", company_number: "CF123" }, playbook: { objection_handling: { a: 1 }, outreach_cadence: { b: 2 }, sales_priority_score: "95" } },
    { supplier: { name: "S" }, playbook: { objection_handling: [], outreach_cadence: [], sales_priority_score: "40" } }];
  for (const d of cases) {
    const m = JSON.parse(JSON.stringify(W.bdPlaybookModel(d)));
    sameHtml(renderToStaticMarkup(<BdPlaybook {...m} />), W.bdPlaybookHtml(m), "playbook " + m.name);
  }
  for (const m of [{ loading: true }, { error: bad }]) sameHtml(renderToStaticMarkup(<BdPlaybook {...(m as any)} />), W.bdPlaybookHtml(m), JSON.stringify(m));
  const m = W.bdPlaybookModel(full);
  assert.equal(m.keep.markdown, m.md);
  assert.ok(m.md.startsWith("# B2B Business Development Playbook: " + bad));
});
