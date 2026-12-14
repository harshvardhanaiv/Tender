"use strict";
/* Run: node tests/search_url_test.js
   Re-test 3 T4 + T6: Tender Search opens on Opportunities, and the query, mode, portals and keyword scope live in the address. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const SearchUrl = require(path.join(__dirname, "..", "web", "search-url.js"));
const app = require("../frontend/joined-files.cjs").readJoined("app.js");

let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("ok   " + name); } catch (e) { failed++; console.log("FAIL " + name + "\n  " + e.message); } }
const PORTALS = ["find_tender", "contracts_finder", "pcs"];

test("the default search writes only the query", () => {
  assert.equal(SearchUrl.toParams({ q: "roofing", statusFilter: "opportunities", keywordScope: "all" }, null).toString(), "q=roofing");
});
test("mode, portals and scope are written when they are not the default", () => {
  const s = SearchUrl.toParams({ q: "roofing", statusFilter: "awards", keywordScope: "title" }, ["pcs", "find_tender"]).toString();
  assert.equal(s, "q=roofing&mode=awards&portals=pcs%2Cfind_tender&scope=title");
});
test("they are read back, and unknown values fall back to the defaults", () => {
  assert.deepEqual(SearchUrl.fromSearch("?q=x&mode=awards&portals=pcs,nope&scope=buyer", PORTALS), { mode: "awards", portals: ["pcs"], scope: "buyer" });
  assert.deepEqual(SearchUrl.fromSearch("?q=x&mode=bogus&portals=nope&scope=zzz", PORTALS), { mode: "opportunities", portals: null, scope: null });
  assert.equal(SearchUrl.fromSearch("?mode=awarded", PORTALS).mode, "awards");
  assert.equal(SearchUrl.fromSearch("", PORTALS).mode, "opportunities");
});
test("the page opens on the tab the reader last used, and a link with a search says its own mode", () => {
  assert.ok(app.includes('const savedStatus = lsGet(LS_STATUS_FILTER, "opportunities");'), "the last tab is restored on load");
  assert.ok(app.includes('["opportunities", "awards", "all"].includes(savedStatus)'), "only a known tab is restored");
  assert.ok(!/state\.statusFilter = p\.status_filter/.test(app), "the account's saved notice type must not be applied on load");
  assert.ok(app.includes("state.statusFilter = want.mode;"), "a link's own mode wins over the saved tab");
  assert.equal(SearchUrl.fromSearch("?q=x", PORTALS).mode, "opportunities", "a link with no mode means Opportunities");
});
test("search() and initAll use SearchUrl and the page loads it before app.js", () => {
  assert.ok(app.includes("function syncSearchUrl()") && app.includes("SearchUrl.fromSearch("));
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
  assert.ok(html.indexOf("/search-url.js") > 0 && html.indexOf("/search-url.js") < html.indexOf("/app.js"));
});
test("a shared link says which portals it means, and they win over the reader's saved portals (Re-test 5 TN5)", () => {
  const all = SearchUrl.toParams({ q: "bi", statusFilter: "opportunities", keywordScope: "all" }, null, true).toString();
  assert.equal(all, "q=bi&portals=all");
  assert.equal(SearchUrl.fromSearch("?q=bi&portals=all", PORTALS).all, true);
  assert.equal(SearchUrl.fromSearch("?q=bi&portals=all", PORTALS).portals, null);
  const fn = app.slice(app.indexOf("function loadPortalPrefs()"), app.indexOf("function reconcilePortalCatalogue()"));
  assert.ok(fn.indexOf("SearchUrl.fromSearch(location.search") > 0 && fn.indexOf("SearchUrl.fromSearch(location.search") < fn.indexOf("lsGet(LS_PORTAL"), "the address must be read before the saved portals");
  assert.ok(app.includes('!(typeof location !== "undefined" && /[?&]portals=/.test(location.search))'),"the catalogue reconcile must not rewrite a portals= link");
});
test("the link carries counties, date, value, distance and company, and they come back from it (re-test 4 Dec, C3)", () => {
  const f = { counties: ["Kent", "Essex"], days: "60", valueMin: 10000, valueMax: 250000, valueUnstated: false, miles: 50, from: "N3 2JX",
    distanceUnknown: true, distancePartly: false, company: "67" };
  const p = SearchUrl.filtersToParams(f);
  assert.equal(p.toString(), "counties=Kent%7CEssex&days=60&vmin=10000&vmax=250000&vnone=0&within=50&from=N3+2JX&dunknown=1&company=67");
  assert.deepEqual(SearchUrl.filtersFromSearch("?" + p.toString()), f);
  assert.deepEqual(SearchUrl.filtersFromSearch("?days=all&vmin=abc&within=50&company=1;drop"), {}, "nothing broken or partial is read");
  assert.equal(SearchUrl.filtersToParams({ days: "all", valueUnstated: true }).toString(), "", "defaults are not written");
  // the saved tab and counties are read after the link once the account is known: the link must still win
  const prefs = app.slice(app.indexOf("function loadPrefs("), app.indexOf("function loadPrefs(") + 6000);
  assert.ok(prefs.includes("state.statusFilter = SearchUrl.fromSearch(location.search).mode"), "a shared tab wins over the saved one");
  assert.ok(/if \(!state\.profileChosenThisVisit\) \{\s*const kept = visitCompanyGet\(\);[\s\S]{0,200}else state\.activeProfileId = lsGet\(LS_PROFILE/.test(prefs), "a linked company is not replaced by the saved one");
});
console.log(`\n${passed} of ${passed + failed} passed`);
process.exit(failed ? 1 : 0);
