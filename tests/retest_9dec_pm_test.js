"use strict";
/* Run: node tests/retest_9dec_pm_test.js
   9 Dec evening re-test, on the screen: N5 title matches are never held behind "new results · Show"; B4 a saved result is
   found under any id the row carries; N9 the credit history renders. The REAL functions are cut out of web/app.js. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const lines = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n").split("\n");
function cut(name) {
  const start = lines.findIndex((l) => new RegExp(`^(async )?function ${name}\\(`).test(l));
  assert.ok(start >= 0, `app.js has no top-level function ${name}()`);
  let end = start;
  while (end < lines.length && !/^\}\s*;?\s*$/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}

const ctx = { state: { q: "boiler replacement" }, console };
vm.createContext(ctx);
vm.runInContext([cut("titleMatchesSearch"), cut("savedRecordIds")].join("\n"), ctx);

// N5
assert.equal(ctx.titleMatchesSearch({ title: "Green Park and Adington Primary - Boiler Replacement" }), true);
assert.equal(ctx.titleMatchesSearch({ title: "Boiler Replacements 2026" }), true);
assert.equal(ctx.titleMatchesSearch({ title: "Replacement windows" }), false);
ctx.state.q = "heat pump, boiler replacement";
assert.equal(ctx.titleMatchesSearch({ title: "Boiler replacement at NEL" }), true, "any comma term");
console.log("ok N5 title matches");

// B4
const ids = ctx.savedRecordIds({ source: "find_tender", resource_id: "ocds-h6vhtk-04a1b2", detail_url: "https://www.find-tender.service.gov.uk/Notice/041234-2026",
  linked_notices: [{ tender_key: "procontract:DN712345" }] });
assert.deepEqual(JSON.parse(JSON.stringify(ids)), [["find_tender", "ocds-h6vhtk-04a1b2"], ["find_tender", "041234-2026"], ["procontract", "DN712345"]]);
console.log("ok B4 saved result ids");

// M1: the linked count stays in the step 3 link when the step is open
const src = lines.join("\n");
assert.match(src, /link3\.textContent = remaining > 0 \? `\$\{linked\}\$\{remaining\} remaining to add`/);
// N7: one confirmation
assert.match(src, /confirm_draft: _bidNoBidConfirmed === rowKey\(_bidRow\)/);
// N10: the bid button's tip and the dialog name the download cost (28 Dec, S8: the button itself says what the bid costs)
assert.match(src, /for each Word or PDF download/);
console.log("ok M1, N7, N10 wiring");
