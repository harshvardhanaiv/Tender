// TF-R3 (Client Feedback Fix Plan, release plan 7 Dec 2026):
//  F2/C.3 opening a search link uses exactly the link's filters (no counties = all of the UK, not the reader's last
//     counties), a link with only filters counts, and the address is left as it was opened.
//  B.2 a saved search puts back its date and value as well as its words, portals and counties.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const U = require("../web/search-url.js");
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const cut = (name) => {
  const m = app.match(new RegExp("\\n(?:async )?function " + name + "\\([^]*?\\n}\\n"));
  assert.ok(m, `${name} not found`);
  return m[0];
};

test("R3.1: a link with no counties means all of the UK; a plain visit keeps the reader's own", () => {
  assert.deepEqual(U.linkCounties("?q=boiler"), [], "no portals in it, still a link");
  assert.deepEqual(U.linkCounties("?q=boiler&portals=all"), []);
  assert.deepEqual(U.linkCounties("?q=boiler&counties=Kent|Essex"), ["Kent", "Essex"]);
  assert.equal(U.linkCounties(""), null);
  assert.equal(U.linkCounties("?open=buyer&name=Kent"), null, "not a search link");
  assert.equal(U.isLink("?days=60&counties=Kent"), true, "filters without words are a link too");
  assert.equal(U.isLink("?source=find_tender&id=1"), false);
});

const PORTALS = ["find_tender", "contracts_finder", "pcs", "etenders_ie"].map((id) => ({ id }));
const same = (st, link, asked, ticked, offered, f) =>
  new Function("state", "SearchUrl", "PORTALS", cut("_sameAsOpenedLink") + "return _sameAsOpenedLink;")(st, U, PORTALS)(link, asked, ticked, offered, f);

test("R3.1/R3.2: the address stays as opened while the page shows that search", () => {
  const st = { statusFilter: "opportunities", keywordScope: "all" };
  const offered = ["find_tender", "contracts_finder", "pcs"];
  const f = { counties: [], days: "all", valueMin: null, valueMax: null, valueUnstated: true, miles: 0, company: "67" };
  assert.ok(same(st, "?q=boiler&portals=all", "boiler", offered, offered, f), "'all' is not rewritten as a list, nor the company added");
  assert.ok(same(st, "?q=boiler", " Boiler ", offered, offered, f));
  assert.ok(!same(st, "?q=boiler", "boiler", ["find_tender"], offered, f), "a portal unticked: write it");
  assert.ok(!same(st, "?q=boiler", "boiler", offered, offered, { ...f, counties: ["Kent"] }), "a county picked: write it");
  const kent = { ...f, counties: ["Kent"], days: "60", valueMin: 10000, valueMax: 250000 };
  const link = "?q=boiler&portals=find_tender,contracts_finder,pcs&counties=Kent&days=60&vmin=10000&vmax=250000&company=67";
  assert.ok(same(st, link, "boiler", offered, offered, kent));
  assert.ok(!same(st, link, "boiler", offered, offered, { ...kent, days: "30" }));
  assert.ok(!same(st, link, "boiler", offered, offered, { ...kent, company: "12" }), "a link's own company counts");
  assert.ok(!same({ ...st, statusFilter: "awards" }, link, "boiler", offered, offered, kent));
  assert.ok(!same(st, link, "roofing", offered, offered, kent), "another search: write it");
});

test("R3.3: a saved search's snapshot comes back as the link filters, date and value included", () => {
  const f = new Function(cut("savedSearchFilters") + "return savedSearchFilters;")();
  assert.deepEqual(f({ statusFilter: "opportunities", dateFilterPreset: "60", valueMin: 10000, valueMax: 250000, valueIncludeUnstated: true,
    counties: ["Kent"], portals: null, distance: null }),
  { filters: { counties: ["Kent"], days: "60", valueMin: 10000, valueMax: 250000 }, exact: true });
  assert.deepEqual(f({ dateFilterPreset: "all", counties: [], distance: { miles: 25, from: "ME14", unknown: true, partly: false } }),
    { filters: { miles: 25, from: "ME14", distanceUnknown: true, distancePartly: false }, exact: true }, "no counties: all of the UK");
  assert.deepEqual(f({ dateFilterPreset: "30", valueMax: 5000 }), { filters: { days: "30", valueMax: 5000 }, exact: false },
    "saved before TF-R3 (no counties kept): date and value still come back");
});

test("R3.3/R3.4: running a saved search applies its filters; a new one is saved with alerts off", () => {
  assert.ok(/function openSavedSearch\([^]*?applySavedSearchFilters\(entry\)[^]*?_openCachedSearch\("saved"/.test(app));
  assert.ok(app.includes("emailAlertsEnabled: false };"));
  assert.ok(app.includes("body: JSON.stringify({ name, query: q, scope, filters, alerts_enabled: false }),"));
  assert.ok(/counties: f\.counties,\n\s+portals: _selectedPortals/.test(cut("currentFilterSnapshot")));
  // a link's or saved search's counties are not remembered as the reader's own
  const on = cut("onCountySelectionChanged");
  assert.ok(on.includes("if (!state._applyingFilters) lsSet(LS_UK_COUNTIES") && on.includes("!state._applyingFilters) {"));
});
