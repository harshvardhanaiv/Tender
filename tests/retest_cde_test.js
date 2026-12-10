// Client re-test 4 Dec, batches D and E: which company is bidding, company on pipeline cards, History counts, VAT on
// values, hidden counts on keyword chips, "heating" vs "heat", and folded date-change alerts.
// Run: node tests/retest_cde_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const fn = (name) => {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
};

// E5: a word typed with -ing keeps an ending in the title
const words = new Function("QUERY_STOPWORDS", ["queryWordStem", "splitQueryOperators", "joinAbbrev", "stemInText", "titleHasSearchWord"].map(fn).join("\n")
  + "; return titleHasSearchWord;")(new Set());
assert.equal(words("satellite-enabled heat and humidity risk management", "heat", "heating"), false);
assert.equal(words("heating upgrades for social housing", "heat", "heating"), true);
assert.equal(words("water heater replacement", "heat", "heating"), true);
assert.equal(words("roof repair works", "repair", "repairs"), true, "a plural still matches its singular");

// E1: the VAT note
const vat = new Function(`${fn("valueVatNoteHtml")}; return valueVatNoteHtml;`)();
assert.match(vat("excl"), /excl\. VAT/);
assert.match(vat("incl"), /incl\. VAT/);
assert.equal(vat(""), "");

// D3: History counts follow the company
const state = { historyCompanyFilter: "Windows Etc Ltd" };
const match = new Function("state", `${fn("historyCompanyMatches")}; return historyCompanyMatches;`)(state);
const items = [{ company: "Windows Etc Ltd" }, { company: "Solitaire Group Limited" }, { company: "" }];
// 10 Dec live test G.2: runs with no company are listed under "General / No Company" only, so the counts add up
assert.equal(items.filter(match).length, 1, "only the company's own items");
state.historyCompanyFilter = "__none__";
assert.equal(items.filter(match).length, 1);
assert.ok(fn("updateHistoryPillCounts").includes(".filter(historyCompanyMatches)"));

// D1 / D2 / E3 / E6: the wiring
assert.ok(app.includes("askBiddingCompany(row)") && fn("askBiddingCompany").includes("rememberedBidProfile(key)"), "asked once per tender");
assert.ok(fn("setPipelineCompany").includes('fetch("/api/pipeline/company"'));
assert.ok(app.includes("hidden by your filters") && app.includes("term-chip__hidden"));
assert.ok(fn("deepAlertStripHtml").includes("groupDeepAlerts(list)") && fn("deepAlertStripHtml").includes("changed ${g.all.length} times"));
console.log("retest_cde_test: passed");
