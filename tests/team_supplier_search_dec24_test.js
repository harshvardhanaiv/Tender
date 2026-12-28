// Run: node tests/team_supplier_search_dec24_test.js
// Live test 23 Dec, Team › Suppliers, the four fixes left open:
//   1. "Add from Supplier intelligence" says it searches by trade, but matched company names only ("data analytics": 1).
//      It now also asks /api/team/suppliers/by-trade and merges the two lists.
//   2. Suggestions showed "SME" on large firms (plausible_sme, tested in tests/test_team_suppliers.py).
//   3. Suggestions took 8.6 s (a day's cache in the database, tested in tests/test_team_suppliers.py).
//   4. The footer said "Changes are saved as you make them" under forms that need a Save button; picking a tender for a
//      quote request left its title empty.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

global.window = global.window || {};
const api = require(path.join(ROOT, "web", "team-suppliers.js"));
const merge = api.mergeIntelResults;
const sup = read("web", "team-suppliers.js");
const rfq = read("web", "team-rfq.js");

t("name matches first, then trade matches, each company once", () => {
  const byName = { ok: true, suppliers: [{ id: 1, name: "Data Analytics Ltd", company_number: "01234567" }] };
  const byTrade = { ok: true, suppliers: [
    { id: 1, name: "Data Analytics Ltd", company_number: "01234567", example: "Analytics platform" },
    { id: 2, name: "Mobysoft Limited", company_number: "05555555", example: "Data analytics for housing", matching_awards: 9 },
    { id: 3, name: "Mobysoft Ltd", company_number: "05555555", example: "Same company, other record" },
    { id: 4, name: "No Number Co", company_number: "Not available" }] };
  const r = merge(byName, byTrade);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.results.map((x) => x.id), [1, 2, 4], "same id or same company number shown once");
  assert.deepStrictEqual(r.results.map((x) => x.why), ["name", "trade", "trade"]);
});

t("one search failing still shows the other; both failing shows the error", () => {
  const trade = { ok: true, suppliers: [{ id: 2, name: "Mobysoft Limited" }] };
  assert.deepStrictEqual(merge({ ok: false, error: "x" }, trade).results.map((x) => x.id), [2]);
  assert.deepStrictEqual(merge({ ok: true, suppliers: [{ id: 5, name: "A" }] }, null).results.map((x) => x.id), [5]);
  const bad = merge({ ok: false, error: "Too many requests" }, { ok: false });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error, "Too many requests");
  assert.strictEqual(merge(null, null).error, "The search did not work just now.");
});

t("results are capped at 40", () => {
  const many = { ok: true, suppliers: Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: "S" + i })) };
  assert.strictEqual(merge(many, { ok: true, suppliers: [] }).results.length, 40);
});

t("the search box asks both and ignores an answer to an older search", () => {
  assert.ok(sup.includes('"/api/team/suppliers/by-trade?q=" + encodeURIComponent(asked)'));
  assert.ok(sup.includes('"/api/suppliers/search?fast=1&per_page=25&q=" + encodeURIComponent(asked)'));
  assert.ok(/if \(asked !== I\.q\) return;/.test(sup));
  assert.ok(sup.includes('r.why === "trade" && r.example'), "a trade match says which contract it won");
});

t("no footer note about saving: a change says Saved beside the title (28 Dec, S19)", () => {
  for (const f of [read("web", "team.js"), read("frontend", "src", "screens", "Team.tsx")]) {
    assert.ok(!f.includes("Changes are saved as you make them"));
    assert.ok(!f.includes("Changes in lists save straight away"));
    assert.ok(f.includes("tm-saved"));
  }
});

t("picking a tender fills an empty quote-request title, and keeps a typed one", () => {
  const m = rfq.match(/if \(E\.tender_key && !String\(E\.title \|\| ""\)\.trim\(\)\) E\.title = String\(E\.tender_ref \|\| ""\)\.slice\(0, 200\);/);
  assert.ok(m, "the change handler fills the title");
  const fill = new Function("E", m[0]);
  const empty = { tender_key: "pcs:1", tender_ref: "School roof repairs", title: "  " };
  fill(empty);
  assert.strictEqual(empty.title, "School roof repairs");
  const typed = { tender_key: "pcs:1", tender_ref: "School roof repairs", title: "Scaffolding" };
  fill(typed);
  assert.strictEqual(typed.title, "Scaffolding");
  const none = { tender_key: "", tender_ref: "", title: "" };
  fill(none);
  assert.strictEqual(none.title, "");
});

console.log(`${n} passed`);
