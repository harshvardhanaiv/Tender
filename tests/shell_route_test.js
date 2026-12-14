"use strict";
/* Run: node tests/shell_route_test.js
   Re-test 3 BN4: /buyers highlighted "Pipeline" and rendered the Pipeline board behind the page. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const shell = require(path.join(__dirname, "..", "web", "shell.js"));
const app = require("../frontend/joined-files.cjs").readJoined("app.js");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("ok   " + name); } catch (e) { failed++; console.log("FAIL " + name + "\n  " + e.message); } }

test("the section the address names is highlighted even when Pipeline is also open", () => {
  const open = new Set(["dashboardModal", "buyerIntelligenceModal"]);
  assert.equal(shell.pickActive("/buyers", (id) => open.has(id))[0], "btnBuyerIntelligence");
  assert.equal(shell.pickActive("/pipeline", (id) => open.has(id))[0], "btnDashboard");
});
test("with no matching route the first open section is used, and nothing open means no section", () => {
  assert.equal(shell.pickActive("/", (id) => id === "historyModal")[0], "btnHistory");
  assert.equal(shell.pickActive("/", () => false), null);
});
test("every route maps to a real sidebar button", () => {
  const navs = new Set(shell.SECTIONS.map((s) => s[0]));
  Object.values(shell.ROUTE_NAV).forEach((id) => assert.ok(navs.has(id), id));
});
test("the Pipeline board is only built while it is open", () => {
  const fn = app.slice(app.indexOf("function renderPipelineBoard()"));
  assert.ok(/classList\.contains\("hidden"\)\) \{ updatePipelineKindCounts\(\); return; \}/.test(fn.slice(0, 600)));
  const open = app.slice(app.indexOf("function openDashboard()"), app.indexOf("function closeDashboard()"));
  assert.ok(open.indexOf('classList.remove("hidden")') < open.indexOf("renderPipelineBoard()"), "unhide first, then render");
});
test("FN5: a direct link to a section shows a neutral loading state, not Tender search, and clears when it opens", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  assert.ok(/classList\.add\("tf-routing"\)/.test(head) && /funding\|planning\|buyers/.test(head));
  const css = fs.readFileSync(path.join(__dirname, "..", "web", "theme.css"), "utf8");
  assert.ok(/html\.tf-routing body\.tf-shell #mainContent > \*\s*\{\s*visibility: hidden/.test(css));
  assert.ok(fs.readFileSync(path.join(__dirname, "..", "web", "shell.js"), "utf8").includes('classList.remove("tf-routing")'));
});
test("live test 14 Dec: moving to another page is a new history entry, so Back returns to it", () => {
  const o = { restoring: false, ready: true, settleMs: 600 };
  assert.equal(shell.historyMove("funding", "pipeline", 1000, null, o), "push");
  assert.equal(shell.historyMove("", "funding", 1000, null, o), "push");
  assert.equal(shell.historyMove("pipeline", "", 1000, null, o), "push", "closing a page: Back reopens it");
  assert.equal(shell.historyMove("", "", 1000, null, o), "same", "a search's own filters stay one entry");
  assert.equal(shell.historyMove("funding", "funding", 1000, null, o), "same", "/funding/<grant> is the same page");
  // switching: the old page sends the address to "/" a moment before the new one sets its own
  assert.equal(shell.historyMove("", "team", 1300, { page: "", at: 1000 }, o), "replace");
  assert.equal(shell.historyMove("", "team", 2000, { page: "", at: 1000 }, o), "push");
  assert.equal(shell.historyMove("pipeline", "team", 1000, null, { ...o, restoring: true }), "replace", "Back itself adds nothing");
  assert.equal(shell.historyMove("", "pipeline", 1000, null, { ...o, ready: false }), "replace", "start-up routing adds nothing");
  assert.equal(shell.historyMove("", "nowhere", 1000, null, o), "replace");
  const navs = new Set(shell.SECTIONS.map((s) => s[0]).concat("navSearch", "btnManageSavedSearches"));
  Object.values(shell.PATH_NAV).forEach((id) => assert.ok(navs.has(id), id));
});
console.log(`\n${passed} of ${passed + failed} passed`);
process.exit(failed ? 1 : 0);
