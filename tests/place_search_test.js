"use strict";
/* Run: node tests/place_search_test.js
   31 Dec 2026: "cleaner in berkshire" listed laundry and catering firms from anywhere, as the place was searched as a word. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const C = require("../web/search-cache.js");
const box = { window: {}, document: { addEventListener() {} } };
vm.runInNewContext(read("web/uk_counties.js"), box);
const { UK_COUNTIES, COUNTY_ALIASES } = box.window;
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const cut = (name) => { const m = app.match(new RegExp("function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n")); assert.ok(m, name); return m[0]; };
const tidy = (q, keep) => { const t = C.tidyQuery(q, UK_COUNTIES, keep, COUNTY_ALIASES); return { ...t, counties: Array.from(t.counties) }; };
let n = 0;
const t = (name, f) => { f(); n++; console.log("ok -", name); };

t("a place after in or near is read as its county", () => {
  for (const [q, text, counties] of [["cleaning in berkshire", "cleaning", ["Berkshire"]], ["cleaning in reading", "cleaning", ["Berkshire"]],
    ["roofing near slough", "roofing", ["Berkshire"]], ["roofing in West Berkshire", "roofing", ["Berkshire"]], ["flooring in cork", "flooring", ["Cork"]],
    ["roofing in kent and essex", "roofing", ["Kent", "Essex"]], ["window cleaning in leeds", "window cleaning", ["West Yorkshire"]]]) {
    const r = tidy(q);
    assert.equal(r.text, text, q);
    assert.deepEqual(r.counties, counties, q);
    assert.equal(r.after, true, q);
  }
  const w = tidy("drainage in wales");
  assert.ok(w.counties.length > 10 && w.counties.includes("Powys") && w.after);
});

t("someone who does the work also finds the work", () => {
  assert.equal(tidy("cleaner in berkshire").text, "cleaner, cleaning");
  assert.equal(tidy("electrician in kent").text, "electrician, electrical");
  assert.equal(tidy("cleaner").text, "cleaner", "without a place nothing is added");
});

t("words that are not places stay as typed", () => {
  for (const q of ["software in education", "reading books", "meter reading", "work in progress", "flooring cork", "print in house", "reading"]) {
    const r = tidy(q);
    assert.equal(r.text, q, q);
    assert.equal(r.after, undefined, q);
  }
  assert.equal(tidy("cleaning berkshire").after, undefined, "no 'in': the note offers the move, as before");
});

t("Search it as words keeps the whole of what was typed", () => {
  for (const [q, keep] of [["cleaning in reading", "reading"], ["roofing in west berkshire", "west berkshire"], ["cleaning in berkshire", "berkshire"]]) assert.equal(tidy(q, [keep]).text, q);
});

t("the towns and the work words are the server's own", () => {
  const py = read("tender_app/place_query.py"), towns = read("tender_app/place_suggest.py");
  for (const [k, v] of Object.entries(C.WORK_OF)) assert.ok(py.includes(`"${k}": "${v}"`), k);
  for (const c of ["berkshire", "kent"]) assert.ok(towns.includes(C.COUNTY_TOWNS[c]) || C.COUNTY_TOWNS[c].split(", ").every((x) => towns.includes(x)), c);
});

t("the counties are set for that search only, and the reader's own come back", () => {
  const state = { selectedUkCounties: ["Kent", "Essex"], managedCountries: ["United Kingdom"] };
  let savedWhileApplying = true;
  const f = new Function("state", "UK_COUNTIES", "updateUkCountyFilterVisibility", "onCountySelectionChanged",
    cut("useCountiesForThisSearch") + cut("startPlaceFilter") + cut("endPlaceFilter") + "return { startPlaceFilter, endPlaceFilter };")(
    state, UK_COUNTIES, () => {}, () => { savedWhileApplying = savedWhileApplying && state._applyingFilters === true; });
  f.startPlaceFilter({ counties: ["Berkshire"] });
  assert.deepEqual(state.selectedUkCounties, ["Berkshire"]);
  f.endPlaceFilter();
  assert.deepEqual(state.selectedUkCounties, ["Kent", "Essex"]);
  f.startPlaceFilter({ counties: ["Berkshire"] });
  state.selectedUkCounties = ["Surrey"];
  f.endPlaceFilter();
  assert.deepEqual(state.selectedUkCounties, ["Surrey"], "a change the reader made since is kept");
  f.startPlaceFilter({ counties: ["Cork"] });
  assert.deepEqual(state.selectedUkCounties, ["Surrey"], "Ireland is switched off: nothing is changed");
  assert.ok(savedWhileApplying && !state._applyingFilters);
});

t("the note says so, with a way back", () => {
  const view = new Function("esc", cut("tidyNoteViewHtml") + "; return tidyNoteViewHtml;")((x) => String(x));
  const h = view({ fillers: "", places: "“reading”", inFilter: true, only: "Berkshire" });
  assert.match(h, /was read as a place: showing Berkshire only, for this search\./);
  assert.match(h, /data-tidy="all"/);
  assert.match(h, /data-tidy="keep"/);
});

t("Team: the place is passed on, and companies with no known location get their own heading", () => {
  global.window = global.window || {};
  const m = require("../web/team-suppliers.js").mergeIntelResults({ ok: true, suppliers: [] },
    { ok: true, place: "Berkshire", trade: "cleaner", suppliers: [{ id: 1, name: "A Ltd", located: true, based: true, here: 2 }, { id: 2, name: "B Ltd", located: false }] });
  assert.equal(m.place, "Berkshire");
  assert.equal(m.trade, "cleaner");
  assert.deepEqual(m.results.map((r) => [r.based, r.here, r.located]), [[true, 2, true], [undefined, undefined, false]]);
  assert.match(read("web/team-suppliers.js"), /Location not on record/);
});
t("2 Jan live test: Show all areas searches the other areas, nothing is cut off", () => {
  const all = app.slice(app.indexOf('dataset.tidy === "all"'), app.indexOf('dataset.tidy === "county"'));
  assert.ok(all.indexOf("endPlaceFilter()") > 0 && all.indexOf("rerunIfSearchWidened()") > all.indexOf("endPlaceFilter()"));
  const css = read("web/pages.css");
  assert.match(css, /#detailsPanel \.details-panel__btn-row \.btn \{ white-space: normal/);
  assert.match(css, /#detailsPanel \.fit-cards-row \{ flex-wrap: wrap/);
  assert.match(read("web/team-suppliers.js"), /max-width:560px\)\{\.ts-intel thead\{display:none\}/);
});
console.log(n + " passed");
