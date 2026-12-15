// 10 Dec live search test: rows show as soon as any portal answers, Stop works before the server has the search, a gateway
// time-out says so, recent searches move to the top without duplicates, county Clear means every county, and the filters
// that widen a search run it again.
// Run: node tests/live_10dec_search_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
const fn = (name, prefix = "function ") => {
  const start = app.indexOf(`${prefix}${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
};
let passed = 0;
const check = (label, f) => { f(); passed++; console.log(`# ok   ${label}`); };

check("rows go on screen when the first portal answers (no wait for half the portals)", () => {
  const loadPage = fn("loadPage", "async function ");
  assert.ok(!/majorityStillPending|MAJORITY_GUARD_TIMEOUT_MS/.test(app), "the majority hold is gone");
  assert.match(loadPage, /const _wouldShrink = incomingPhase === "loading" && \(/);
  assert.match(loadPage, /if \(!holdForTerms && !_wouldShrink\) \{\s*state\.rows = displayRows;/);
});

check("a poll that brings no new tender does not redraw the list", () => {
  const loadPage = fn("loadPage", "async function ");
  assert.match(loadPage, /if \(!_pollSig \|\| _pollSig !== state\._lastPollSig\) renderRows\(\);/);
});

check("the header is cleared when a new search starts", () => {
  const loadPage = fn("loadPage", "async function ");
  const reset = loadPage.slice(loadPage.indexOf("if (isNewSearch) {"), loadPage.indexOf("if (!isPoll) {"));
  assert.match(reset, /updateResultsTotal\(\)/);
});

check("the start request has a time limit and a gateway error page is not printed", () => {
  const loadPage = fn("loadPage", "async function ");
  assert.match(app, /const START_TIMEOUT_MS = 60000;/);
  assert.match(loadPage, /ctrl\.abort\("timeout"\), START_TIMEOUT_MS/);
  assert.match(loadPage, /res\.status === 524/);
  assert.match(loadPage, /The server is busy and did not answer \(HTTP \$\{res\.status\}\)/);
});

check("Stop works before the server has named the search", () => {
  const stop = fn("stopSearch", "async function ");
  assert.match(stop, /if \(!state\.jobId\) \{[\s\S]*_searchGeneration\+\+;[\s\S]*_startCtrl\?\.abort\("stopped"\)/);
  assert.match(fn("updateStopButton"), /state\.searchPhase === "loading" && \(state\.jobId \|\| /);
  assert.match(fn("updateSearchProgressUI"), /setSearchControlsHidden\(false\);/);
});

check("a slow cached-search answer cannot take over a newer search", () => {
  const open = fn("_openCachedSearch", "async function ");
  assert.match(open, /const superseded = \(\) => myToken !== state\._cacheOpenToken;/);
  assert.equal((open.match(/if \(superseded\(\)\) return;/g) || []).length, 3);
});

check("recent searches: one per word, newest first, a repeat moves to the top, alerts off", () => {
  const dedupe = new Function(fn("dedupeRecentSearches") + "; return dedupeRecentSearches;")();
  const list = dedupe([{ q: "software" }, { q: "Software" }, { q: "cleaning" }, { q: "software" }, { q: "" }]);
  assert.deepEqual(list.map((r) => r.q), ["software", "cleaning"]);
  const push = fn("pushRecentSearch");
  assert.match(push, /emailAlertsEnabled: false/);
  assert.match(push, /\.\.\.state\.recentSearches\.filter\(\(r\) => r !== existing\)/);
  assert.match(push, /body: JSON\.stringify\(\{ searches: \[\{ q: entry\.q, scope: entry\.scope \}\] \}\)/);
  assert.match(fn("removeRecentSearch"), /scope=\*`/);
});

check("the Awarded hint names open tenders and closed ones with no award apart", () => {
  // the hint is a model and its view (Phase 3 step 8c); the old name still gives the HTML
  const f = new Function(["esc", "hiddenStatusModel", "hiddenStatusViewHtml", "hiddenStatusHtml"].map((n) => fn(n)).join("\n") + "; return hiddenStatusHtml;")();
  assert.match(f(280, "awards", 105), /280 tenders \(105 still open, 175 closed with no award notice\) not shown/);
  assert.match(f(105, "awards", 105), /105 still open tenders not shown/);
  assert.match(f(40, "opportunities"), /40 closed or awarded tenders not shown/);
});

check("Clear all leaves the account's countries alone; the Countries chip offers every country", () => {
  const reset = fn("resetAllFilters");
  assert.ok(!/state\.managedCountries = \[\.\.\.DEFAULT_MANAGED_COUNTRIES\]/.test(reset));
  assert.ok(!/managed_countries/.test(reset));
  assert.match(fn("rmCountryPillsModel"), /all\.filter\(c => !activeCountries\.includes\(c\.name\)\)/);
  assert.match(app, /is the only country on\. Tick another country first/);
});

check("county Clear means every county, and an empty saved list too", () => {
  const all = [{ name: "Kent" }, { name: "Essex" }];
  const names = new Function("UK_COUNTIES", fn("allCountyNames") + "; return allCountyNames;")(all);
  assert.deepEqual(names(), ["Kent", "Essex"]);
  assert.match(fn("initRmCountyMultiSelectEvents"), /clearBtn\.addEventListener\("click", \(\) => \{\n      state\.selectedUkCounties = allCountyNames\(\);/);
  assert.match(fn("onCountySelectionChanged"), /if \(!Array\.isArray\(state\.selectedUkCounties\) \|\| !state\.selectedUkCounties\.length\) state\.selectedUkCounties = allCountyNames\(\);/);
  assert.match(fn("loadPrefs"), /Array\.isArray\(savedCounties\) && savedCounties\.length/);
  const picker = fn("rmCountyModel");
  assert.match(picker, /const selected = activeCountySelection\(\);/);
  assert.match(picker, /_activeCountyRegionFilter !== "all" && !searchText/);
});

check("a filter that widens the search runs it again; one that narrows only filters", () => {
  let searched = 0;
  const timers = [];
  const make = (scopeNow, countiesNow) => new Function("state", "getScopeValue", "activeCountySelection", "search", "setTimeout", "clearTimeout",
    "var _widenTimer = null;\n" + fn("rerunIfSearchWidened") + "; return rerunIfSearchWidened;")(
    { q: "software", _searchedWith: { scope: "find_tender", counties: ["Kent"] } },
    () => scopeNow, () => countiesNow, () => { searched++; }, (f) => { timers.push(f); return 1; }, () => {});
  make("find_tender,contracts_finder", ["Kent"])(); timers.pop()();
  assert.equal(searched, 1, "a portal added");
  make("find_tender", ["Kent", "Essex"])(); timers.pop()();
  assert.equal(searched, 2, "a county added");
  make("find_tender", [])(); timers.pop()();
  assert.equal(searched, 3, "every county again");
  make("find_tender", ["Kent"])(); timers.pop()();
  assert.equal(searched, 3, "the same choice does not search again");
});

check("Keyword Score sorts both ways; 25 miles is offered; Published stops at today", () => {
  assert.match(fn("handleTableColumnSort"), /"fit_deep_desc" \? "fit_deep_asc" : state\.sort === "fit_deep_asc" \? null : "fit_deep_desc"/);
  assert.match(html, /<option value="25">25 miles<\/option>/);
  assert.match(fn("updateDateSliderBounds"), /if \(dateType === "published"\) \{/);
  assert.match(app, /Areas that only partly reach the limit are hidden\./);
});

console.log(`live_10dec_search_test: ${passed} checks passed`);
