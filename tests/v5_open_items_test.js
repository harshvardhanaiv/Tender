"use strict";
/* Run: node tests/v5_open_items_test.js
   Client list v5 (16 Dec): D4 filler words and county names typed as keywords, D6 Escape with nothing open on a page,
   D1 one rule for the no-expiry alert, T2 Summary charged only when complete, T1 Move to company. */
const assert = require("node:assert/strict");
const C = require("../web/search-cache.js");
global.window = {};
const shell = require("../web/shell.js");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const tests = [];
const test = (n, f) => tests.push([n, f]);
const COUNTIES = ["Essex", "Kent", "Suffolk", "Cork", "Tyne and Wear", "West Midlands"];

test("D4: a filler term is not searched and county names become a County filter tip", () => {
  const t = C.tidyQuery("construction, include, essex kent suffolk", COUNTIES);
  assert.equal(t.text, "construction");
  assert.deepEqual(t.fillers, ["include"]);
  assert.deepEqual(t.counties, ["Essex", "Kent", "Suffolk"]);
});

test("D4: multi-word counties, ambiguous names and kept terms", () => {
  assert.deepEqual(C.tidyQuery("roofing, tyne and wear", COUNTIES).counties, ["Tyne and Wear"]);
  assert.equal(C.tidyQuery("flooring, cork", COUNTIES).text, "flooring, cork", "cork on its own stays a keyword");
  assert.equal(C.tidyQuery("roofing, kent", COUNTIES, ["kent"]).text, "roofing, kent", "Search it as words keeps it");
  assert.equal(C.tidyQuery("include", COUNTIES).text, "include", "nothing left: the query is unchanged");
  assert.equal(C.tidyQuery("kent cleaning services", COUNTIES).text, "kent cleaning services", "a place inside a term stays");
});

function fakeDoc({ open = [], dialogs = [], active = null }) {
  const el = (id, cls = []) => ({ id, hidden: false, classList: { contains: (c) => cls.includes(c) }, closest: () => null,
    getAttribute: () => null });
  return {
    activeElement: active,
    getElementById: (id) => (open.includes(id) ? el(id) : null),
    querySelectorAll: () => [...open.map((id) => el(id)), ...dialogs.map((id) => el(id))],
  };
}

test("D6: Escape on an open page with nothing over it is kept from closing the page", () => {
  assert.equal(shell.escapeKeepsPage(fakeDoc({ open: ["abModal"] })), true);
  assert.equal(shell.escapeKeepsPage(fakeDoc({ open: [] })), false, "no page open: Escape works as before");
  assert.equal(shell.escapeKeepsPage(fakeDoc({ open: ["abModal"], dialogs: ["confirmModal"] })), false, "a dialog closes");
  assert.equal(shell.escapeKeepsPage(fakeDoc({ open: ["abModal"], active: { getAttribute: () => "true" } })), false, "an open list closes");
  window.tfSectionOverBid = () => true;
  assert.equal(shell.escapeKeepsPage(fakeDoc({ open: ["abModal"] })), false, "a page opened over the bid returns to the bid");
  delete window.tfSectionOverBid;
});

test("D1: every document without an expiry date gets the same alert", () => {
  assert.doesNotMatch(app, /EXPIRING_DOC_RE/);
  assert.match(app, /function docNeedsExpiryDate\(doc\) \{[\s\S]{0,200}return !!doc && !doc\.expiry_date;/);
});

test("T2: the Summary is charged only once it is complete", () => {
  const server = read("server.py");
  assert.match(server, /charge_on_success=True/);
  assert.match(read("tender_app/metering.py"), /def waive_charge\(/);
});

test("T1: uploading with All or Global asks which company; rows can be moved", () => {
  assert.match(app, /function uploadUserDocuments\(files\)/);
  assert.match(app, /Which company is this for\?/);
  assert.match(app, /\/api\/user-documents\/move/);
  assert.match(read("tender_app/blueprints/profiles_bp.py"), /\/api\/user-documents\/move/);
});

test("#152: a stored notice that only mentions the word is listed with the weaker matches, not dropped", () => {
  assert.match(app, /row\.passing_mention\) \{\s*if \(!state\.showLooseMatches\) return false;\s*row\._loose = true;/);
  assert.match(read("server.py"), /_r\["passing_mention"\] = True/);
  assert.doesNotMatch(read("tender_app/tender_index.py"), /if r in out if is_about/);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
  }
  console.log(`${tests.length - failed} of ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
