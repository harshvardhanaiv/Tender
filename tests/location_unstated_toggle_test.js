"use strict";
/* Run: node tests/location_unstated_toggle_test.js
   The "Hide notices with location not stated" checkbox must really hide those rows and remember its state.
   Before the fix nothing ever set state.hideLocationNotStated, so ticking the box did nothing, and
   isLocationUnstated was private to uk_counties.js so rows were never recognised when every county was selected.
   Real code is cut out of web/app.js and web/uk_counties.js; nothing is copied. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const WEB = path.join(__dirname, "..", "web");
const read = (n) => fs.readFileSync(path.join(WEB, n), "utf8").replace(/\r\n/g, "\n");
const lines = require("../frontend/joined-files.cjs").readJoined("app.js").split("\n");
function cutFunction(name) {
  const start = lines.findIndex((l) => new RegExp(`^function ${name}\\(`).test(l));
  assert.ok(start >= 0, `app.js has no function ${name}()`);
  let end = start;
  while (!/^\}\s*;?\s*$/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const tests = [];
const test = (n, f) => tests.push([n, f]);

const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(read("uk_counties.js"), ctx);
const rowsOf = () => [
  { source: "find_tender", title: "A", location: "Kent" },
  { source: "find_tender", title: "B", location: "" },
  { source: "find_tender", title: "C", location: "UK" },
];

test("uk_counties.js exposes isLocationUnstated", () => {
  assert.equal(typeof ctx.window.isLocationUnstated, "function");
  assert.equal(ctx.window.isLocationUnstated({ location: "UK" }), true);
  assert.equal(ctx.window.isLocationUnstated({ location: "Kent" }), false);
});

test("the hidden sidebar's tick is gone; the 'show them' note turns the setting off and saves it", () => {
  const app = require("../frontend/joined-files.cjs").readJoined("app.js");
  assert.ok(!/chkHideUnstatedLocation/.test(app));
  assert.ok(!/id="chkHideUnstatedLocation"/.test(read("index.html")));
  assert.match(app, /state\.hideLocationNotStated = false;\n      lsSet\(LS_HIDE_UNSTATED_LOCATION, false\);/);
});

test("filteredAndSortedRows drops unstated rows only while the toggle is on and a county filter is active", () => {
  const src = cutFunction("_filteredAndSortedRows"); // filteredAndSortedRows remembers its answer and calls this (TF-R2, F6)
  const m = src.match(/  \/\/ Filter out location not stated[\s\S]*?\n  \}\n/);
  assert.ok(m, "the hide-unstated block is missing from filteredAndSortedRows");
  const run = (on) => {
    const sb = { state: { hideLocationNotStated: on }, isLocationUnstated: ctx.window.isLocationUnstated, activeCountySelection: () => ["Essex"], rows: rowsOf() };
    vm.createContext(sb);
    vm.runInContext("let rows = rows0;".replace("rows0", "this.rows") + m[0] + "; this.out = rows.map(r => r.title);", sb);
    return sb.out;
  };
  assert.deepEqual(run(true), ["A"]);
  assert.deepEqual(run(false), ["A", "B", "C"]);
});

test("the saved value is read on load", () => {
  assert.match(require("../frontend/joined-files.cjs").readJoined("app.js"), /state\.hideLocationNotStated = lsGet\(LS_HIDE_UNSTATED_LOCATION, true\) !== false;/);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
