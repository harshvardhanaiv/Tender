// TF-R2 (Client Feedback Fix Plan, release plan 7 Dec 2026):
//  F7 one count: a portal's chip says how many of its tenders the table shows and how many the filters hide, not the size of
//     its raw answer ("20 shown · refreshing…" beside "1 result found so far, all hidden by your filters").
//  F5 "No tenders found" only once a search for the words in the box has run.
//  F6 big result sets: the filtered list is worked out once per task for the same rows and settings, and a reused answer
//     leaves the rows' labels exactly as working it out again would.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("../web/search-status.js");
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const cut = (name) => {
  const m = app.match(new RegExp("\\n(?:async )?function " + name + "\\([^]*?\\n}\\n"));
  assert.ok(m, `${name} not found`);
  return m[0];
};

test("F7: a portal's chip uses the table's figures when the page has counted them", () => {
  const p = { id: "find_tender", label: "Find a Tender (UK)", count: 20, stored: 0 };
  assert.equal(S.chipText({ ...p, status: "running", inTable: 0, hiddenByFilters: 1 }), "0 shown · 1 hidden by filters · searching…");
  assert.equal(S.chipText({ ...p, status: "running", inTable: 0, hiddenByFilters: 0 }), "searching…", "nothing yet: no number");
  assert.equal(S.chipText({ ...p, status: "ok", inTable: 8, hiddenByFilters: 0, available: 80377, count: 120 }), "8 shown · read 120 of 80,377");
  assert.equal(S.chipText({ ...p, status: "timeout", inTable: 3, hiddenByFilters: 2 }), "3 shown · 2 hidden by filters · timed out");
  // without the page's figures (the server's own view, older callers) the chip is as before
  assert.equal(S.chipText({ ...p, status: "running" }), "20 shown · refreshing…");
});

test("F7: the page counts each portal's rows in the table and with the filters off", () => {
  const rows = [{ source: "find_tender", v: 1 }, { source: "find_tender", v: 9 }, { source: "contracts_finder", v: 9 }];
  const state = { q: "doors", rows, meta: {}, valueMax: 5 };
  const list = [{ id: "find_tender" }, { id: "contracts_finder" }, { id: "nepo_open" }];
  const run = new Function("state", "SearchStatus", "SOURCES_LABEL", "filteredAndSortedRows", "rowsWithoutFilters",
    cut("currentPortalList") + "return currentPortalList();");
  const got = run(state, { portalList: () => list.map((p) => ({ ...p })) }, {},
    () => rows.filter((r) => state.valueMax == null || r.v <= state.valueMax), () => rows);
  assert.deepEqual(got.map((p) => [p.id, p.inTable, p.hiddenByFilters]),
    [["find_tender", 1, 1], ["contracts_finder", 0, 1], ["nepo_open", 0, 0]]);
});

test("F5: the empty state needs a search for the words in the box", () => {
  const run = (st) => new Function("state", cut("_searchedThisText") + "return _searchedThisText();")(st);
  assert.equal(run({ q: "boiler replacement", searchedQ: "" }), false, "typed, not searched");
  assert.equal(run({ q: "boiler replacement", searchedQ: "repairs" }), false, "typed over an earlier search");
  assert.equal(run({ q: " Boiler  replacement ", searchedQ: "boiler replacement" }), true);
  assert.ok(app.includes('title = "Press Search to look for these words";'));
  assert.ok(app.includes("} else if (hasQuery && state.rows.length === 0 && !_searchedThisText()) {"));
});

test("F6: one filter pass per task for the same rows and settings; a reused answer puts its row labels back", async () => {
  const rows = [{ id: 1, w: "doors" }, { id: 2, w: "windows" }];
  const state = { rows, q: "doors", valueMax: null, counties: ["Essex"] };
  let passes = 0;
  const _filteredAndSortedRows = () => {
    passes++;
    const q = state.q;
    for (const r of rows) r._match_reason = r.w === q ? "title" : null;
    return rows.filter((r) => r.w === q);
  };
  const make = new Function("state", "_filteredAndSortedRows",
    "var _filteredMemo = null; var _selectedPortals = null;\n" + cut("_filterStateKey")
    + app.slice(app.indexOf("const _ROW_FLAGS = "), app.indexOf("\nfunction filteredAndSortedRows() {"))
    + cut("filteredAndSortedRows") + "return filteredAndSortedRows;");
  const f = make(state, _filteredAndSortedRows);
  assert.deepEqual(f().map((r) => r.id), [1]);
  assert.deepEqual(f().map((r) => r.id), [1]);
  assert.equal(passes, 1, "the total, the table and the chips share one pass");
  state.q = "windows";
  assert.deepEqual(f().map((r) => r.id), [2], "a changed setting is worked out again");
  assert.equal(rows[0]._match_reason, null);
  state.q = "doors";
  assert.deepEqual(f().map((r) => r.id), [1]);
  assert.equal(passes, 2, "the earlier answer is reused");
  assert.deepEqual(rows.map((r) => r._match_reason), ["title", null], "and its labels are back on the rows");
  state.counties.push("Kent");
  f();
  assert.equal(passes, 3, "a county added to the list is a different setting");
  await new Promise((r) => setTimeout(r, 5));
  f();
  assert.equal(passes, 4, "the next task works the list out again");
});

test("F6: a row's search text is remembered across polls; '&' abbreviations still join", () => {
  const make = new Function(app.slice(app.indexOf("function joinAbbrev("), app.indexOf("function queryAlternatives("))
    + app.slice(app.indexOf("var _MATCH_MEMO = "), app.indexOf("function queryAlternatives("))
    + cut("rowSearchText") + cut("_rowSearchText")
    + "return { joinAbbrev, rowSearchText };");
  const extractTextFromField = (v) => (v == null ? "" : String(v));
  const { joinAbbrev, rowSearchText } = new Function("extractTextFromField", "return (" + make.toString() + ")();")(extractTextFromField);
  assert.equal(joinAbbrev("m&e works and r & d"), "mx26xe works and rx26xd");
  assert.equal(joinAbbrev("plain text"), "plain text");
  const a = { source: "find_tender", resource_id: "1", title: "M&E works", description: "x" };
  const b = { ...a }; // the next poll's copy of the same notice
  const flat = (t) => t.replace(/\s+/g, " ").trim();
  assert.equal(flat(rowSearchText(a)), "mx26xe works x");
  b.description = "y"; // its text changed: read again
  assert.equal(flat(rowSearchText(b)), "mx26xe works y");
});
