"use strict";
/* Run: node tests/live_retest_154_test.js
   Live re-test of PRs #153 and #154 (17 Dec): the company's last-bid ticks kept, a file added in Clarifications kept,
   Find a Tender's "still reading" note with saved rows, the seconds on Generate from the click, the tender details panel
   closed by a sidebar page, an upload listed at once, the credits read as a bid starts and the company from Pipeline. */
const assert = require("node:assert/strict");
global.window = {};
const S = require("../web/search-status.js");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const tests = [];
const test = (n, f) => tests.push([n, f]);
const cut = (name) => {
  const m = app.match(new RegExp("(async )?function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n"));
  assert.ok(m, name + " exists");
  return m[0];
};

test("8.4: loading the bid documents never saves the ticks; generating a bid does", () => {
  const load = cut("loadBidUserDocsChecklist");
  const fin = load.slice(load.lastIndexOf("finally"));
  assert.doesNotMatch(fin, /saveSelectedBidDocIds\(\)/);
  assert.match(cut("_runBidAssistantInner"), /saveSelectedBidDocIds\(\);[^\n]*\n\s*document\.querySelectorAll\("\.bid-user-doc-checkbox:checked"\)/);
});

test("8.4: an expired remembered document is left out but the memory stays, so a new one is not ticked", () => {
  const ctx = {};
  new Function("ctx", cut("bidDocsToTick") + "ctx.f = bidDocsToTick;")(ctx);
  const docs = [{ id: 107, expiry_date: "2026-06-30" }, { id: 110 }];
  assert.deepEqual([...ctx.f(docs, new Set(["107"]), new Date(2026, 11, 17))], []);
});

test("13.5: a file added in Clarifications is kept for the tender at once", () => {
  assert.match(cut("handleFileSelect"), /keepAnalyseFile\(added\)/);
  const keep = cut("keepAnalyseFile");
  assert.match(keep, /state\._analyseFilesLoadedFor !== key/);
  assert.match(keep, /queueBidUploads\(key, files\)/);
  assert.match(keep, /_bidUploadsStoredMap\(\(state\.uploadedFiles \|\| \[\]\)\.filter\(x => x && x\._kept\)\)/, "kept files are not sent again");
});

test("12.1: Find a Tender with saved rows says it is still reading", () => {
  const src = read("etenders_scraper/sources/progressive_search.py");
  const giveUp = src.slice(src.indexOf("def _give_up_on_portal"), src.indexOf("def _check_time_limits"));
  const staleBranch = giveUp.slice(0, giveUp.indexOf("return\n"));
  assert.match(staleBranch, /source_id == "find_tender" and FIND_TENDER_LATE_SEC > 0/);
  assert.match(staleBranch, /press Retry only if nothing arrives/);
  const html = S.liveHtml([{ id: "find_tender", label: "Find a Tender", status: "timeout",
    message: "Find a Tender results are from 13:14 (timed out just now). It is still reading and adds what it finds here in the next 3 minutes; press Retry only if nothing arrives" }], (x) => String(x));
  assert.match(html, /data-portal-action="retry"[^>]*title="Find a Tender is still reading and adds what it finds here by itself/);
  assert.doesNotMatch(html, /title="Pause/);
});

test("11.3: Generate shows seconds from the click while it starts", () => {
  const run = cut("runBidAssistant");
  assert.match(run, /const starting = \(\) => `\$\{MARK\} \$\{Math\.floor\(\(Date\.now\(\) - _bidClickAt\) \/ 1000\)\} s`/);
  assert.match(run, /setInterval/);
  assert.match(run, /clearInterval\(tick\)/);
  assert.match(run, /if \(busy\(b\)\) \{ b\.disabled = false/);  // busy(): "Starting…" or "Waiting for your answer…" (18 Dec)
});

test("14a: a sidebar page closes the tender details panel", () => {
  const shell = read("web/shell.js");
  assert.match(shell, /function closeAllExcept\(keepId\) \{\n\s*closeBuyerDrawer\(\);\n\s*closeTenderDetails\(\);/);
});

test("5.1: an upload is listed at once under its company", () => {
  const up = cut("uploadUserDocument");
  assert.match(up, /state\.userDocuments = \[doc\]\.concat/);
  assert.match(up, /filterAndRenderUserDocuments\(\);/);
});

test("5.5: the bulk Move dialog says they", () => {
  assert.match(cut("moveUserDocuments"), /Choose the company they belong to/);
});

test("11: the header credits are read again as a bid starts", () => {
  assert.match(cut("executeProposalTask"), /refreshCreditsSoon\(\);\n\n\s*const reader = res\.body\.getReader\(\);/);
});

test("14: a tender opened from Pipeline is bid as its card's company", () => {
  const ctx = {};
  const src = cut("rememberedBidProfile") + cut("pipelineCompanyId") + cut("tenderCompanyId");
  new Function("ctx", "state", "_bidRow", "_analyseRow", "$", "rowKey", "bidProfileMap", "proposalOnScreenCompanyId",
    src + "ctx.f = tenderCompanyId;")(ctx,
    { activeProfileId: "34", companyProfiles: [{ id: 34, name: "AIVHUB LTD" }, { id: 20, name: "TVD Driveways Ltd" }],
      pipeline: { "custom:1": { company: "TVD Driveways Ltd" } } },
    null, null, () => null, (r) => r.key, () => ({}), () => "");
  assert.equal(ctx.f({ key: "custom:1" }), "20");
  assert.equal(ctx.f({ key: "custom:2" }), "34");
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log("ok -", n); } catch (e) { failed++; console.log("FAIL -", n, "\n ", e.message); }
  }
  if (failed) process.exit(1);
})();
