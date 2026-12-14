// Client report, 3 Dec 2026: filters hid every row while the table said "Searching portals…", long pasted searches
// were cut to five phrases without saying so, and bid screens showed the default company's Answer Bank.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("../web/search-cache.js");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const cut = (name) => {
  const m = app.match(new RegExp("\\n(?:async )?function " + name + "\\([^]*?\\n}\\n"));
  assert.ok(m, `${name} not found`);
  return m[0];
};

test("the hidden message counts the rows, names the filters and offers what would help", () => {
  const said = S.hiddenMessage({ total: 24, noValue: 20, filters: [{ key: "value", count: 0 }, { key: "date", count: 3 }] }, true);
  assert.strictEqual(said.title, "24 results found so far, all hidden by your filters");
  assert.match(said.msg, /value range, date range/);
  assert.match(said.msg, /20 of the notices state no value/);
  assert.match(said.msg, /still running/);
  assert.deepStrictEqual(said.actions, [{ key: "date", label: "Show any date (3)" }]);
});

test("when no single filter is enough, one button lifts them all", () => {
  const said = S.hiddenMessage({ total: 2, noValue: 0, filters: [{ key: "value", count: 0 }, { key: "date", count: 0 }] }, false);
  assert.strictEqual(said.title, "2 results found, all hidden by your filters");
  assert.deepStrictEqual(said.actions.map((a) => a.key), ["all"]);
});

test("hiddenByFilters measures each filter alone and puts the state back", () => {
  const rows = [{ v: -1, old: true }, { v: 50, old: true }, { v: -1, old: false }];
  const state = { rows, valueMin: 10, valueMax: 250, valueIncludeUnstated: false, dateFilterPreset: "60", statusFilter: "all", fitMin: null };
  const filtered = () => rows.filter((r) => (state.valueMin == null || r.v >= state.valueMin) && (state.dateFilterPreset === "all" || !r.old));
  const run = new Function("state", "filteredAndSortedRows", "activeCountySelection", "parseValueNum",
    cut("_activeHidingFilters") + cut("hiddenByFilters") + "return hiddenByFilters();");
  const got = run(state, filtered, () => [], (r) => r.v);
  assert.deepStrictEqual(got, { total: 3, noValue: 2, filters: [{ key: "value", count: 1 }, { key: "date", count: 1 }] });
  assert.deepStrictEqual([state.valueMin, state.valueMax, state.dateFilterPreset], [10, 250, "60"]);
});

test("a new search forgets the previous search's row count", () => {
  const body = cut("loadPage");
  assert.match(body, /_searchStartedAt = Date\.now\(\);[^]{0,300}_lastSettledRowCount = 0;/);
});

test("more than five phrases and a paragraph without commas are both pointed out", () => {
  const client = "construction, include, essex kent suffolk residential refurbishment and retrofit domestic and commercial heating upgrades, including schools, offices, plumbing";
  const advice = S.queryAdvice(client);
  assert.strictEqual(advice.length, 2);
  assert.match(advice[0], /1 more was left out/);
  assert.match(advice[1], /one long phrase/);
  assert.deepStrictEqual(S.queryAdvice("boiler replacement, heat pumps"), []);
});

test("a pasted bullet list becomes phrases; a single line is left alone", () => {
  assert.strictEqual(S.pastedList("• Boiler replacement programmes\r\n• Air conditioning\n\n- EV charging,"), "Boiler replacement programmes, Air conditioning, EV charging");
  assert.strictEqual(S.pastedList("boiler replacement"), null);
});

test("the company picked this visit survives a reload of the profiles", () => {
  assert.match(cut("loadCompanyProfiles"), /state\.profileChosenThisVisit[^]*if \(chosen\) \{[^]*\} else if \(defaultProf && defaultProf\.is_default\)/);
});

test("the company chosen for a tender is remembered for that tender only", () => {
  const prefs = {};
  const state = { userPrefs: prefs, companyProfiles: [{ id: 1 }, { id: 4 }] };
  const make = new Function("state", "lsGet", "lsSet", "savePrefsToServer",
    "const BID_PROFILE_PREF='tf_bid_profiles', BID_PROFILE_KEEP=200;" + cut("bidProfileMap") + cut("rememberedBidProfile") + cut("rememberBidProfile") + "return { rememberBidProfile, rememberedBidProfile };");
  const api = make(state, (k, d) => d, () => {}, (p) => Object.assign(prefs, p));
  api.rememberBidProfile("custom:1", "4");
  assert.strictEqual(api.rememberedBidProfile("custom:1"), "4");
  assert.strictEqual(api.rememberedBidProfile("custom:2"), "");
  api.rememberBidProfile("custom:2", "99");
  assert.strictEqual(api.rememberedBidProfile("custom:2"), "", "a deleted company is not restored");
});

test("the Answer Bank opened from a bid shows the bidding company", () => {
  const state = { activeProfileId: "1" };
  const abState = { viewProfile: null };
  const view = new Function("state", "abState", cut("abViewProfileId") + "return abViewProfileId;")(state, abState);
  assert.strictEqual(view(), "1");
  abState.viewProfile = "4";
  assert.strictEqual(view(), "4");
  abState.viewProfile = "";
  assert.strictEqual(view(), "", "All Profiles stays all");
  assert.match(cut("openAnswerBank"), /bidCompanyProfileSelect/);
  assert.match(cut("loadAnswerBank"), /const pid = abViewProfileId\(\);/);
});

test("a value range keeps notices with no stated value unless the box is unticked, and labels them", () => {
  const app = require("../frontend/joined-files.cjs").readJoined("app.js");
  assert.match(app, /valueIncludeUnstated: true/, "ticked to begin with");
  assert.match(app, /if \(n === -1\) return state\.valueIncludeUnstated !== false;/);
  assert.match(app, /bits\.push\(\{ kind: "valueUnstated" \}\)/);
  assert.match(app, /case "valueUnstated": return valueUnstatedBadgeHtml\(\);/);
  assert.match(app, /state\.valueIncludeUnstated = true;/, "clear all ticks it again");
  const html = require("fs").readFileSync(require("path").join(__dirname, "..", "web", "index.html"), "utf8");
  assert.match(html, /id="rmValueUnstated" checked/);
});
