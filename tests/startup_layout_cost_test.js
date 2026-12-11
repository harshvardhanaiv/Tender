// Start-up speed guards (Phase 2, 11 Dec 2026). Each of these cost 100-400 ms of start-up on a mid-range laptop
// (Chrome at 4x CPU slow-down) before it was fixed; see docs/FRONTEND_BUILD.md, "Start-up hot spots".
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { readJoined } = require("../frontend/joined-files.cjs");

const fixes = fs.readFileSync(path.join(__dirname, "..", "web", "responsive-fixes.js"), "utf8");
const app = readJoined("app.js");
const fnBody = (src, name) => {
  const i = src.indexOf(`function ${name}(`);
  assert.ok(i >= 0, name + " exists");
  return src.slice(i, src.indexOf("\n}\n", i));
};

test("control labelling looks labels up in one set, not one querySelector per control", () => {
  assert.ok(!/querySelector\(`label\[for=/.test(fixes), "no per-control label lookup");
  assert.match(fixes, /function labelledIds\(\)/);
});

test("control labelling waits for a quiet moment and later only looks at added content", () => {
  assert.match(fixes, /idle\(\(\) => labelControls\(\)\)/);
  assert.match(fixes, /r\.addedNodes/);
  assert.ok(!/setTimeout\(\(\) => labelControls\(\), 400\)/.test(fixes), "no whole-page rescan after every change");
});

test("renderRows reads the list's scroll position only when it was scrolled", () => {
  const body = fnBody(app, "renderRows");
  assert.match(body, /wrap && wrap\._tfScrolled \? wrap\.scrollTop : 0/);
  assert.ok(!/const scrollTop = wrap \? wrap\.scrollTop : 0/.test(body));
});

test("the county list keeps scroll positions only while it is on screen", () => {
  const body = fnBody(app, "renderCountyFilterList");
  assert.match(body, /const listShown = !listEl\.closest\(/);
  assert.match(body, /if \(listShown\) listEl\.querySelectorAll\('\.county-region-body'\)/);
});
