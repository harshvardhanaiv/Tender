// The supplier profile panel and the buyer drawer lists (src/screens/IntelProfiles.tsx) draw exactly what the *Html()
// functions in 41-profile-page.js draw. Server answers go through the real model functions of 41-profile-page.js first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BuyerHistory, BuyerOpps, BuyerRenewals, BuyerSectors, BuyerTopSuppliers, ContactItemView, GrantsSlot, SupplierPanel } from "../src/screens/IntelProfiles";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const require = createRequire(import.meta.url);
(globalThis as any).__tfwatch = require(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "watchlist.js"));
const D = fromAppJs([
  "watchModel", "watchBtnHtml", "formatCurrencyVal", "fmtBuyerMoney", "moneyOrNotPublished", "safeHttpUrl", "ukDay", "ukDates", "dayWords",
  "buyerDeepLinkUrl", "supplierDeepLinkUrl", "supplierNoticeModel", "supplierNoticeHtml", "supplierContactModel", "contactItemHtml",
  "supplierContactDisplays", "charityModel", "charityHtml", "grantsModel", "grantsHtml", "supplierPanelModel", "supplierPanelHtml",
  "buyerOppsModel", "buyerOppsHtml", "buyerDrawerModels", "buyerTopSuppliersHtml", "buyerSectorsHtml", "buyerRenewalsHtml", "buyerHistoryHtml",
], `const window = { TFWatch: globalThis.__tfwatch };
const location = { origin: "https://tender.example", pathname: "/" };
const displayName = (n) => String(n ?? "");
const SOURCES_LABEL = { cf: "Contracts Finder" };
const formatValue = (v) => "£" + v;
const tenderPermalink = (o) => "/tender/" + encodeURIComponent(o.title || "x");
const BD_EMPTY = "font-size:11px; color:var(--muted);";
const BD_CARD = "background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:6px; padding:8px 10px; font-size:11px; display:flex; justify-content:space-between;";`);
const evil = `<img src=x onerror=alert(1)> & "q" 'a'`;
const SP = { space: true };

const supplier = (over: any = {}) => ({
  id: 501, name: "O'NEILL BUILDERS LTD", sme_status: "SME", vcse_status: "VCSE", company_number: "01234567", region: "London",
  email: "info@oneill.example", phone: "", website: "", found_contacts: { status: "found", emails: [], phones: ["020 7946 0000", "020 7946 0001"], website: "https://oneill.example/", social: { linkedin: "https://linkedin.com/company/oneill" } },
  address: "1 High St, London", charity: { charity_number: "123456", url: "https://register.example/123456", income: 120000, year_end: "2025-03-31", website: "https://charity.example", email: "c@charity.example", phone: "01234", activities: "x".repeat(300) },
  ...over,
});
const metrics = (over: any = {}) => ({
  direct_awards: 9, valued_direct_awards: 7, total_value: 1500000, avg_value: 214285, framework_appointments: 2, framework_places: 2, framework_largest_ceiling: 5e7,
  non_competitive_awards: 2, known_route_awards: 8, non_competitive_ratio: 25, unknown_route_awards: 1,
  top_authorities: [{ authority_name: "ST JOHN'S COLLEGE", count: 3, total_value: 300000 }, { authority_name: "Essex County Council", count: 0, total_value: 0 }],
  cpv_sectors: [{ cpv_code: "45000000", cpv_description: "Construction work", count: 1 }, { cpv_code: "90910000", cpv_description: "Cleaning", count: 4 }],
  ...over,
});
const awards = [
  { id: 1, tender_title: "Children's centre refit", authority_name: "ST JOHN'S COLLEGE", source_portal: "Contracts Finder", notice_type: "Award", is_competitive: true, procurement_type: "",
    cpv_code: "45000000", cpv_description: "Construction", contract_duration: "12 months", contract_value: 250000, currency: "GBP", date_signed: "2025-06-01", notice_url: "https://www.find-tender.service.gov.uk/Notice/1" },
  { id: 2, tender_title: "Framework call-off", authority_name: "Essex", source_portal: "FTS", is_competitive: false, procurement_type: "Direct award", ceiling_copy: true, over_ceiling: true, is_framework: true, value_note: "Shared ceiling" },
  { id: 3, tender_title: "Old job", authority_name: "X", source_portal: "CF", is_competitive: null, contract_value: 0 },
];
const grants = { count: 3, total_value: 90000, recipients: 2, items: [
  { funder: "Innovate UK", supplier_name: "O'Neill", url: "https://gtr.example/1", title: "Green build", value_gbp: 50000, programme: "Smart", start_date: "2024-01-01", end_date: "2025-01-01", status: "Closed" },
  { funder: evil, supplier_name: evil, url: "javascript:alert(1)", title: evil, value_gbp: null, programme: evil, start_date: evil, status: "" }],
  top_recipients: [{ supplier_name: "O'Neill", total_value: 50000 }, { supplier_name: evil, total_value: 1 }] };

test("a contact is drawn exactly as contactItemHtml() draws it", () => {
  const items: any[] = [{ t: "pending", id: "5" }, { t: "muted", text: "Not found", title: evil }, { t: "search", href: "https://www.google.com/search?q=a%20b" },
    { t: "a", href: "mailto:a@b", text: "a@b", more: [], site: false, blank: false }, { t: "a", href: "tel:1", text: evil, more: ["2", evil], site: true, blank: false },
    { t: "a", href: "https://x", text: "x ↗", more: [], site: true, blank: true }];
  for (const [i, it] of items.entries()) for (const u of [false, true]) sameHtml(renderToStaticMarkup(<ContactItemView it={it} underline={u} />), D.contactItemHtml(it, u), `contact ${i} ${u}`);
  // the AI Summary and BD Playbook windows still get HTML
  assert.match(D.supplierContactDisplays(supplier(), { underline: true }).phone, /tel:02079460000.*text-decoration:underline.*\+1.*from website/s);
});

test("the supplier profile panel is drawn exactly as supplierPanelHtml() draws it", () => {
  const cases: any[] = [
    [{ supplier: supplier(), metrics: metrics(), awards, grants, start_date: "2024-12-14" }, 501, "12m", ["O'NEILL LTD", "O NEILL BUILDERS"]],
    [{ supplier: supplier({ sme_status: "", vcse_status: "", company_number: "Not available", charity: null, address: "", found_contacts: null, email: "", website: "" }),
      metrics: metrics({ framework_appointments: 0, non_competitive_awards: 0, known_route_awards: 0, unknown_route_awards: 0, top_authorities: [], cpv_sectors: [] }), awards: [] }, 502, "all", []],
    [{ supplier: supplier({ sme_status: "Non-SME", company_number: "CF123", found_contacts: { status: "none" }, charity: { charity_number: "9" } }), metrics: metrics(), awards: awards.slice(1) }, 503, "", []],
    [{ supplier: supplier({ id: evil, name: evil, company_number: evil, region: evil, address: evil, email: evil, ch_profile_url: evil, charity: { charity_number: evil, url: evil, income: 1, website: evil } }),
      metrics: metrics({ top_authorities: [{ authority_name: evil, count: 1, total_value: 2 }], cpv_sectors: [{ cpv_code: evil, cpv_description: evil, count: 1 }] }),
      awards: [{ ...awards[0], id: evil, tender_title: evil, authority_name: evil, source_portal: evil, notice_type: evil, procurement_type: evil, cpv_code: evil, cpv_description: evil, contract_duration: evil, date_signed: evil, notice_url: evil, value_note: evil, ceiling_copy: true }],
      grants, start_date: evil }, evil, evil, [evil]],
  ];
  for (const [i, [data, sid, range, also]] of cases.entries()) {
    const m = D.supplierPanelModel(data, sid, range, also);
    sameHtml(renderToStaticMarkup(<SupplierPanel {...m} />), D.supplierPanelHtml(m), `panel ${i}`, SP);
  }
});

const buyer = {
  open_opportunities: [
    { title: "Cleaning", source: "cf", estimated_value: 1000, deadline_urgency: "critical", days_until_deadline: 3, deadline_date: "17 Dec 2026", detail_url: "https://cf.example/1" },
    { title: "", source_label: "Find a Tender", days_until_deadline: 0 }, { title: evil, source: evil, days_until_deadline: null, url: "javascript:x" }],
  top_suppliers: [{ supplier_name: "O'NEILL LTD", contracts_won: 4, total_value: 200000 }, { supplier_name: "Big", framework_appointments: 2, framework_total_ceiling: 5e7 },
    { supplier_name: evil, total_value: 0 }],
  cpv_breakdown: [{ cpv_code: "1", cpv_description: "Works", count: 4, total_value: 1e6 }, { cpv_code: evil, count: 1, total_value: 0 }],
  upcoming_renewals: [{ tender_title: "Roads", supplier_name: "Ringway", contract_value: 2e6, contract_end_date: "2027-03-31", days_left: 107, notice_url: "https://n.example" },
    { tender_title: evil, supplier_name: "", contract_value: 0, contract_end_date: evil, days_left: -1 }],
  contract_history: Array.from({ length: 17 }, (_, i) => ({ tender_title: i ? `Job ${i}` : evil, supplier_name: i % 2 ? "" : "Acme", date_signed: i % 3 ? "2025-01-0" + (i % 9 + 1) : "", is_framework: i % 4 === 0, contract_value: i * 1000, notice_url: i % 2 ? "https://h.example/" + i : "" })),
};

test("the buyer drawer lists are drawn exactly as 41-profile-page.js draws them", () => {
  for (const data of [buyer, {}]) {
    const L = D.buyerDrawerModels(data);
    assert.ok(L.history.rows.length <= 15);
    sameHtml(renderToStaticMarkup(<table><tbody><BuyerTopSuppliers {...L.suppliers} /></tbody></table>), `<table><tbody>${D.buyerTopSuppliersHtml(L.suppliers)}</tbody></table>`, "suppliers", SP);
    sameHtml(renderToStaticMarkup(<BuyerSectors {...L.sectors} />), D.buyerSectorsHtml(L.sectors), "sectors", SP);
    sameHtml(renderToStaticMarkup(<BuyerRenewals {...L.renewals} />), D.buyerRenewalsHtml(L.renewals), "renewals", SP);
    sameHtml(renderToStaticMarkup(<BuyerHistory {...L.history} />), D.buyerHistoryHtml(L.history), "history", SP);
    const O = D.buyerOppsModel((data as any).open_opportunities);
    sameHtml(renderToStaticMarkup(<BuyerOpps {...O} />), D.buyerOppsHtml(O), "opportunities", SP);
  }
  for (const mode of ["funder", "supplier"]) {
    const G = D.grantsModel(grants, mode);
    sameHtml(renderToStaticMarkup(<GrantsSlot {...G} />), D.grantsHtml(G), `grants ${mode}`, SP);
  }
  assert.equal(renderToStaticMarkup(<GrantsSlot {...(D.grantsModel({ count: 0 }, "funder") as any)} />), "");
  assert.equal(D.grantsHtml(D.grantsModel(null, "funder")), "");
});

test("nothing from the server becomes markup, a script link or an inline handler", () => {
  const m = D.supplierPanelModel({ supplier: supplier({ name: evil, website: "javascript:alert(1)" }), metrics: metrics({ top_authorities: [{ authority_name: evil, count: 1, total_value: 1 }] }), awards, grants }, 1, "all", [evil]);
  const L = D.buyerDrawerModels(buyer);
  const old = D.supplierPanelHtml(m) + D.buyerTopSuppliersHtml(L.suppliers) + D.buyerRenewalsHtml(L.renewals) + D.grantsHtml(D.grantsModel(grants, "supplier"))
    + D.buyerOppsHtml(D.buyerOppsModel(buyer.open_opportunities));
  const react = renderToStaticMarkup(<><SupplierPanel {...m} /><BuyerRenewals {...L.renewals} /></>);
  for (const html of [old, react]) {
    assert.ok(!html.includes("<img"), "no markup from data");
    assert.ok(!/\son[a-z]+="/i.test(html), "no inline handlers");
    assert.ok(!/href="javascript:/i.test(html), "no script links");
  }
  assert.match(old, /data-authority-name="&lt;img/);
});

test("41-profile-page.js stays one initProfile() body, so the new models can call its inner helpers", async () => {
  // All of 41-profile-page.js is the body of initProfile(): code put after its closing brace cannot see formatCurrencyVal,
  // watchModel and the other inner functions, and fails only in the browser (these tests cut functions out one by one).
  const ts = await import("typescript");
  const fs = await import("node:fs");
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "js", "app", "41-profile-page.js");
  const sf = ts.createSourceFile("41.js", fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.deepEqual(sf.statements.map((st: any) => st.name?.text ?? ts.SyntaxKind[st.kind]), ["initProfile"]);
});
