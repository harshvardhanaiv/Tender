"use strict";
/* Run: node tests/search_about_test.js
   Live retest 16 Dec, 8.1: a "cleaning" search listed "Energy System Readiness for Targeted Electric Mobility Pilots in
   Cambodia" for its "clean energy", and rows such as "Installation of New Footpath" whose descriptions never say cleaning.
   The page now lists a row that only mentions the word in passing, or in another sense, with the loose matches. */
const assert = require("node:assert/strict");
const vm = require("node:vm");

const appSrc = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const lines = appSrc.split("\n");
function cut(first, lastPattern) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!lastPattern.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const ctx = vm.createContext({});
vm.runInContext([
  cut("const QUERY_STOPWORDS", /\);$/),
  cut("function queryWordStem(", /^}/),
  cut("function splitQueryOperators(", /^}/),
  cut("function joinAbbrev(", /^}/),
  cut("var _MATCH_MEMO", /;$/),
  cut("function _memo(", /^}/),
  cut("function queryAlternatives(", /^}/),
  cut("function _queryAlternatives(", /^}/),
  cut("function extractTextFromField(", /^}/),
  cut("const OTHER_SENSE = {", /^};/),
  cut("const ABOUT_LEAD_CHARS", /;/),
  cut("const ABOUT_LOT_RX", /;$/),
  cut("function _wordRx(", /^}/),
  cut("function _phraseIn(", /^}/),
  cut("function aboutSearch(", /^}/),
  "this.aboutSearch = aboutSearch;",
].join("\n"), ctx);

const tests = [];
const test = (n, f) => tests.push([n, f]);
const filler = "The supplier will provide the services described in the specification to the required standard. ".repeat(20);

test("a word used in another sense does not count", () => {
  const row = { title: "Energy System Readiness for Targeted Electric Mobility Pilots in Cambodia",
                description: "Support to expand access to clean energy and electric mobility. " + filler };
  assert.equal(ctx.aboutSearch(row, "cleaning"), false);
  assert.equal(ctx.aboutSearch(row, "clean energy"), true, "searched together, the phrase is what was asked for");
  assert.equal(ctx.aboutSearch({ title: "IT support", description: "Must integrate cleanly with NHS systems. " + filler }, "cleaning"), false);
  assert.equal(ctx.aboutSearch({ title: "Street cleansing", description: filler }, "cleaning"), true);
});

test("clean energy: every word on the notice and one in the title, or the phrase, keeps it in the main list (#152 retest)", () => {
  const ppa = { title: "Power Purchase Agreement for renewable energy", description: filler + " The authority seeks clean energy from new generation. " };
  assert.equal(ctx.aboutSearch(ppa, "clean energy"), true);
  const step = { title: "STEP Fusion supply chain", description: filler + " Part of the UK clean energy programme. " };
  assert.equal(ctx.aboutSearch(step, "clean energy"), true, "the phrase itself, even deep in the text");
  const half = { title: "Energy audit of council buildings", description: filler };
  assert.equal(ctx.aboutSearch(half, "clean energy"), true, "clean never shown: not judged");
  const passing = { title: "Office refurbishment", description: filler + " clean the site. " + filler + " energy use reduced. " };
  assert.equal(ctx.aboutSearch(passing, "clean energy"), false, "both words only in passing, apart");
});

test("a notice about the work is kept", () => {
  assert.equal(ctx.aboutSearch({ title: "Office cleaning services", description: filler }, "cleaning"), true);
  assert.equal(ctx.aboutSearch({ title: "Facilities support", description: "Daily cleaning of the offices. " + filler }, "cleaning"), true);
  assert.equal(ctx.aboutSearch({ title: "Housing repairs", description: filler + " Lot 4: window cleaning. " + filler + " cleaners on site." }, "cleaning"), true, "twice in the text");
  assert.equal(ctx.aboutSearch({ title: "Housing repairs framework", description: "Lot 1 plumbing, lot 2 electrical, lot 4 roofing works. " + filler }, "roofing"), true);
});

test("one passing mention deep in a long description is not what the notice is about", () => {
  const row = { title: "Site Clearance and Demolition", description: filler + " Leave the site clean and tidy on completion. " };
  assert.equal(ctx.aboutSearch(row, "cleaning"), false);
});

test("one mention in a short description is not what it is about (live retest 17 Dec, 7.2)", () => {
  const tennis = { title: "Bristol Tennis Court Operator", description: "To tender for a new concessions contract to be the operator for the Bristol Parks Tennis Contract. The operator will be responsible for the day to day running of the courts, including managing memberships, bookings and carrying out routine day to day cleaning. This contract will cover Canford Park, Dingle Close, Eastville Park, Redcatch Park and St George Park tennis courts." };
  const footpath = { title: "Installation of New Footpath at George Street Recreation Ground, Sleaford", description: "Sleaford Town Council is seeking suitably experienced and qualified contractors to undertake the installation of a new footpath at George Street Recreation Ground, Sleaford.\nThe works will provide a connection between the existing footpath and the Stamford Close entrance.\nReinstatement of areas disturbed by the works.\nRemoval of surplus materials and waste and leaving the site clean, tidy and safe for public use." };
  assert.equal(ctx.aboutSearch(tennis, "cleaning"), false);
  assert.equal(ctx.aboutSearch(footpath, "cleaning"), false);
  assert.equal(ctx.aboutSearch(tennis, "tennis"), true);
  assert.equal(ctx.aboutSearch({ title: "Housing services", description: filler.slice(0, 400) + " Lot 4: window cleaning of the blocks." }, "cleaning"), true, "a listed lot still counts");
});

test("a row that shows no form of the word is not judged here", () => {
  assert.equal(ctx.aboutSearch({ title: "Installation of New Footpath", description: filler }, "cleaning"), true);
});

test("the page lists passing mentions and description rows without the word with the loose matches", () => {
  const block = appSrc.slice(appSrc.indexOf("if (matchRowToKeyword(row, parsedKeyword.query, parsedKeyword.scope)) {"), appSrc.indexOf("} else {\n    for (const r of rows) {"));
  assert.ok(block.includes('row._match_reason === "scope text" && !aboutSearch(row, parsedKeyword.query)'));
  assert.ok(block.includes("its own description lacks the word"));
  assert.equal((block.match(/row\._loose = true;/g) || []).length, 4);   // the fourth is the rule for the words of a company profile (29 Dec, v3)
});

test("the page and the server know the same other senses", () => {
  const py = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "tender_app", "tender_index.py"), "utf8");
  const pyList = py.slice(py.indexOf('"clean": ('), py.indexOf("),", py.indexOf('"clean": ('))).match(/"([a-z]+)"/g).slice(1).map((s) => s.slice(1, -1));
  const jsList = vm.runInContext("OTHER_SENSE.clean", ctx);
  assert.deepEqual([...jsList], pyList);
});

(() => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); console.log(`ok    ${name}`); } catch (err) { failed += 1; console.log(`FAIL  ${name}`); console.log(err && err.stack ? err.stack : err); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
