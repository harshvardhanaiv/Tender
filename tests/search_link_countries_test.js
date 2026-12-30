// 30 Dec 2026: a search link names its portals. Opened by a reader who had not ticked their country, those portals were dropped
// and the reader's own were searched instead, without a word. The same went for saved searches. The countries a search
// brings are on for that search only: they are never saved as the reader's choice.
// Run: node tests/search_link_countries_test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const U = require("../web/search-url.js");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fn = (name) => {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
};
const PORTALS = [["find_tender", "United Kingdom"], ["pcs", "United Kingdom"], ["etenders_ie", "Ireland"], ["eu_ted", "European Union"], ["gebiz", "Singapore"], ["bund", "Germany"]]
  .map(([id, country]) => ({ id, country }));

function page(own, link = "") {
  const saved = {}, server = [], opened = [];
  const toggle = app.slice(app.indexOf("window.toggleManagedCountry = "), app.indexOf("\n};\n", app.indexOf("window.toggleManagedCountry = ")) + 4);
  const body = `let _selectedPortals = null; let _profileSelectedCountries = null; const DEFAULT_MANAGED_COUNTRIES = ["United Kingdom"];
    const LS_MANAGED_COUNTRIES = "countries", LS_PORTAL = "portals";
    const isPortalEnabled = () => true, countyAllowedPortals = () => null, _showToast = () => {}, updateSearchPanelSummary = () => {}, renderManageCountriesList = () => {};
    const applyLinkFilters = () => {}, _pageFilters = () => ({ counties: [], days: "all", miles: 0, valueUnstated: true });
    const _isSearchLink = () => SearchUrl.isLink(location.search);
    const getAvailableCountries = () => [...new Set(PORTALS.map((p) => p.country))].map((name) => ({ name }));
    ${["sanitizeManagedCountries", "ownCountries", "setOwnCountries", "useSearchPortals", "ownScope", "getScopeValue", "syncNativeScope", "savePortalSelection", "saveProfileCountries",
      "loadPortalPrefs", "savedSearchFilters", "applySavedSearchFilters", "openRecentSearch", "_sameAsOpenedLink", "syncSearchUrl"].map(fn).join("\n")}
    ${toggle}
    return { useSearchPortals, ownScope, setOwnCountries, ownCountries, getScopeValue, loadPortalPrefs, applySavedSearchFilters, openRecentSearch, saveProfileCountries, syncSearchUrl, toggle: window.toggleManagedCountry,
      pickProfile: (l) => { _profileSelectedCountries = new Set(l); }, pick: (l) => { _selectedPortals = l && new Set(l); }, picked: () => _selectedPortals && [..._selectedPortals] };`;
  const state = { managedCountries: [...own], statusFilter: "opportunities", keywordScope: "all" };
  const location = { pathname: "/", search: link, hash: "", get href() { return `http://x/${this.search}`; } };
  const history = { replaceState: (_a, _b, u) => { location.search = new URL(u, "http://x").search; } };
  const p = new Function("SearchUrl", "PORTALS", "BACKEND_PORTAL_IDS", "state", "location", "history", "window", "lsSet", "lsGet", "savePrefsToServer", "_openCachedSearch", body)(
    U, PORTALS, PORTALS.map((x) => x.id), state, location, history, {}, (k, v) => { saved[k] = v; }, (k, d) => (k in saved ? saved[k] : d), (v) => server.push(v), (...a) => opened.push(a));
  return { ...p, state, saved, server, location };
}

test("a link's portals are searched though their countries are not ticked", () => {
  const p = page(["United Kingdom"], "?q=cleaning&portals=eu_ted,gebiz");
  p.loadPortalPrefs();
  assert.equal(p.getScopeValue(), "eu_ted,gebiz");
  assert.deepEqual(p.state.managedCountries, ["United Kingdom", "European Union", "Singapore"], "the chips and the list show them");
  assert.deepEqual([p.saved, p.server], [{}, []], "nothing is saved to the account");
  p.setOwnCountries(["United Kingdom", "Ireland"]); // the account's own countries arrive from the server a moment later
  p.loadPortalPrefs();
  assert.equal(p.getScopeValue(), "eu_ted,gebiz");
  assert.deepEqual(p.ownCountries(), ["United Kingdom", "Ireland"]);
});

test("a UK link works the same for a reader with only Ireland ticked", () => {
  const p = page(["Ireland"], "?q=cleaning&portals=find_tender");
  p.loadPortalPrefs();
  assert.equal(p.getScopeValue(), "find_tender");
});

test("links that name no portals, all of them, or ones that do not exist use the reader's countries", () => {
  for (const link of ["?q=cleaning", "?q=cleaning&portals=all", "?q=cleaning&portals=gone"]) {
    const p = page(["United Kingdom"], link);
    p.loadPortalPrefs();
    assert.equal(p.getScopeValue(), "find_tender,pcs", link);
    assert.deepEqual(p.state.managedCountries, ["United Kingdom"]);
  }
});

test("what the reader changes on such a page is saved without the link's countries", () => {
  const p = page(["United Kingdom"], "?q=cleaning&portals=gebiz");
  p.loadPortalPrefs();
  p.toggle("Germany");
  assert.deepEqual(p.saved.countries, ["United Kingdom", "Germany"]);
  assert.equal(p.getScopeValue(), "gebiz,bund", "the link's portal is still searched");
  assert.ok(!("portals" in p.saved) && !p.server.some((s) => "selected_portals" in s), "nor its portals: the next plain search would leave the UK out");
  p.toggle("Singapore"); // unticked by hand, then ticked by hand: now the reader's own
  assert.deepEqual(p.state.managedCountries, ["United Kingdom", "Germany"]);
  p.toggle("Singapore");
  assert.deepEqual(p.saved.countries, ["United Kingdom", "Germany", "Singapore"]);
});

test("saving the settings page does not save the link's countries, nor end the link's search", () => {
  const p = page(["United Kingdom"], "?q=cleaning&portals=gebiz");
  p.loadPortalPrefs();
  p.pickProfile(["United Kingdom", "Ireland"]);
  p.saveProfileCountries();
  assert.deepEqual(p.saved.countries, ["United Kingdom", "Ireland"]);
  assert.equal(p.getScopeValue(), "gebiz");
  assert.ok(!("portals" in p.saved));
});

test("the address keeps naming the portals after a new search, and Clear all drops the link's countries", () => {
  const p = page(["United Kingdom"], "?q=cleaning&portals=find_tender,pcs,gebiz");
  p.loadPortalPrefs();
  p.state._openedLink = p.location.search;
  p.state.q = p.state.searchedQ = "cleaning";
  p.syncSearchUrl();
  assert.equal(p.location.search, "?q=cleaning&portals=find_tender,pcs,gebiz", "left as it was opened");
  p.state.q = p.state.searchedQ = "roofing";
  p.syncSearchUrl();
  assert.equal(new URLSearchParams(p.location.search).get("portals"), "find_tender,pcs,gebiz", "not 'all', which would lose GeBIZ on a reload");
  p.useSearchPortals(null);
  assert.deepEqual(p.state.managedCountries, ["United Kingdom"]);
  assert.match(fn("resetAllFilters"), /useSearchPortals\(null\);/);
});

test("a saved search opens with the portals it searched, and only those bring a country", () => {
  const p = page(["United Kingdom"]);
  p.applySavedSearchFilters({ scope: "gebiz", filters: { counties: [], portals: ["gebiz"] } });
  assert.equal(p.getScopeValue(), "gebiz");
  p.applySavedSearchFilters({ scope: "find_tender,etenders_ie", filters: { counties: [], portals: null } });
  assert.deepEqual(p.state.managedCountries, ["United Kingdom", "Ireland"], "all portals of the countries it had then");
  // ticked while its country was off, so it was never searched: it brings nothing
  p.applySavedSearchFilters({ scope: "find_tender", filters: { counties: [], portals: ["find_tender", "gebiz", "bund"] } });
  assert.deepEqual(p.state.managedCountries, ["United Kingdom"]);
  assert.equal(p.getScopeValue(), "find_tender");
  p.applySavedSearchFilters({ scope: "all", filters: { counties: [], portals: null } });
  assert.equal(p.getScopeValue(), "find_tender,pcs");
});

test("on a plain visit the reader's portals are saved as before", () => {
  const p = page(["United Kingdom"]);
  p.saved.portals = ["pcs"];
  p.loadPortalPrefs();
  p.toggle("Germany");
  assert.deepEqual(p.saved.portals, ["pcs", "bund"]);
  assert.match(fn("selectAllRightmovePortals"), /state\._portalsOfSearch = false;[^]*savePortalSelection\(\);/, "'All portals' clicked on a link's page is a choice");
});

test("Recent searches keep the reader's own portals, so a link cannot move an e-mail alert to another country", () => {
  const p = page(["United Kingdom"], "?q=cleaning&portals=gebiz");
  p.loadPortalPrefs();
  assert.equal(p.ownScope(), "", "nothing to keep");
  p.useSearchPortals(["find_tender", "gebiz"]);
  assert.equal(p.ownScope(), "find_tender");
  p.useSearchPortals(["find_tender"]);
  assert.equal(p.ownScope(), "find_tender");
  assert.ok(app.includes("if (ownScope()) pushRecentSearch(q, ownScope());") && app.split("pushRecentSearch(q,").length === 3, "no other way in");
});

test("a recent search opens with its own portals only when none of them is chosen now", () => {
  const p = page(["United Kingdom"]);
  p.openRecentSearch(1, "cleaning", "gebiz");
  assert.equal(p.getScopeValue(), "gebiz");
  p.openRecentSearch(2, "roofing", "find_tender,pcs");
  assert.equal(p.getScopeValue(), "find_tender,pcs", "back in the UK, not left on GeBIZ");
  p.pick(["pcs"]);
  p.openRecentSearch(3, "windows", "find_tender,pcs");
  assert.equal(p.getScopeValue(), "pcs", "the portals chosen now are kept, as before");
});
