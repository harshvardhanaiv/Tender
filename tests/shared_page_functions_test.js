"use strict";
/* Run: node tests/shared_page_functions_test.js
   The "Detect current GPS location" button on Planning leads raised "tfRequestGpsLocation is not defined" (31 Dec 2026):
   app.js's parts share one closed scope, so a function another script calls has to be put on window. Also: a search names its tab,
   so the server can stop the tab's last one. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const web = path.join(__dirname, "..", "web");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const planning = fs.readFileSync(path.join(web, "planning.js"), "utf8");
for (const name of ["tfRequestGpsLocation", "tfLocationNote", "resolveCustomBuyerLocation"]) {
  assert.ok(new RegExp(`(^|[^.\\w])${name}\\(`).test(planning), `planning.js no longer calls ${name}: drop it here`);
  assert.ok(app.includes(`window.${name} = `), `planning.js calls ${name}, so app.js must put it on window`);
}
assert.match(app, /tabId: Math\.random\(\)/);
assert.match(app, /&progressive=1\$\{jobParam\}\$\{tabParam\}/);
console.log("ok: shared functions are on window, and a search names its tab");
