"use strict";
/* Run: node tests/live_dec18_report_test.js
   Live test after PR #156 and #157 (18 Dec 2026): the page side of the fixes.
   E2  unticking step 2 or 3 counts as the user's own choice (marked on the click, before the step's onclick saves).
   F5  History stays open with "Opening…" until the record is here; a bid's files and a Re-run's files are read after.
   N1  the free pre-check gives up after 45 s and the run goes ahead.
   G7  "Open bid plan" from Messages bids as the company of the tender's saved bid.
   L2  the Generate button counts seconds while the bid is written; the stage says 1 to 3 minutes.
   F4  My Profile shows the team role. */
const assert = require("node:assert/strict");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");

// E2
assert.match(app, /document\.addEventListener\("click", markBidStepUserSet, true\);/);
assert.match(app, /document\.addEventListener\("change", markBidStepUserSet, true\);/);
assert.doesNotMatch(app, /document\.addEventListener\("change", \(e\) => \{\n  const t = e\.target;\n  if \(e\.isTrusted && t && \/\^bidStepCheck/);

// F5
const load = app.slice(app.indexOf("async function loadHistoryItem(id, btn)"));
assert.ok(load.indexOf('btn.textContent = "Opening…"') < load.indexOf("closeHistoryModal();"), "History closes only once the record is here");
assert.ok(load.indexOf("await res.json()") < load.indexOf("closeHistoryModal();"));
assert.match(app, /loadHistoryItem\(btn\.dataset\.id, btn\);/);
assert.match(app, /fetch\(`\/api\/analyses\/\$\{d\.id\}\?files=1`\)/);
assert.match(app, /files\.some\(f => f && f\.content_omitted\) && d\.id/);

// N1
assert.match(app, /setTimeout\(\(\) => ctl\.abort\(\), 45000\)/);
assert.ok(app.includes(`fetch("/api/clarify-precheck", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl ? ctl.signal : undefined,`));

// G7
const plan = app.slice(app.indexOf("bidplan: async (a, m) => {"), app.indexOf("bidplan: async (a, m) => {") + 1400);
assert.ok(plan.indexOf('savedRecordFor(row, "proposal", "")') < plan.indexOf("openBidModal(row)"));
assert.match(plan, /if \(hit\) rememberBidProfile\(key, hit\.id\);/);

// L2
assert.match(app, /return `⏳ Generating… \$\{Math\.max\(0, Math\.floor\(\(Date\.now\(\) - from\) \/ 1000\)\)\} s`;/);
assert.doesNotMatch(app, /takes 30-60 seconds/);
const ctx = {};
new Function("ctx", "let _bidClickAt = 1000; const Date = { now: () => 11500 };" +
  app.slice(app.indexOf("function bidGeneratingLabel"), app.indexOf("function bidPlaceholderModel")) + "ctx.f = bidGeneratingLabel;")(ctx);
assert.equal(ctx.f({ startTime: 3000 }), "⏳ Generating… 10 s");   // from the click
assert.equal(ctx.f({ startTime: 500 }), "⏳ Generating… 11 s");    // an older click: from the run's start

// F4
assert.match(app, /fetch\("\/api\/team"\)\.then\(r => \(r\.ok \? r\.json\(\) : null\)\)\.then\(d => \{\n    const t = d && d\.team;/);
console.log("live_dec18_report_test: ok");
