"use strict";
/* Run: node tests/live_retest_16dec_test.js
   Live retest 16 Dec:
   2.3  the Pricing page's Download Invoice button read the invoice from /api/me, which no longer asks Stripe for it (PR #140);
   3.4  "cleaning" was kept twice in Recent searches because the page listed the same portals in another order;
   (6)  after a 10-file custom tender, a 1-file one read "11 documents": the upload box still held the first one's files. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("the Pricing page reads the invoice from the billing status, after the page has drawn", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "web", "pricing.js"), "utf8");
  assert.ok(src.includes('api("/api/billing/status", { anonymousOk: true })'));
  assert.ok(src.includes("status?.invoice_pdf"));
  assert.ok(!src.includes("me?.invoice_pdf"), "/api/me has no invoice any more");
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "pricing.html"), "utf8");
  assert.ok(html.includes("/pricing.js?v=13"), "a new version so browsers fetch the new file");
});

test("the same portals in any order are one recent search", () => {
  const ctx = vm.createContext({});
  vm.runInContext(cut("function canonicalScope(", /^}/) + "\nthis.c = canonicalScope;", ctx);
  assert.equal(ctx.c("pcs,find_tender,contracts_finder"), ctx.c("contracts_finder,pcs,find_tender"));
  assert.equal(ctx.c("contracts_finder,pcs,find_tender"), "contracts_finder,find_tender,pcs");
  assert.equal(ctx.c("Find_Tender, PCS ,pcs"), "find_tender,pcs");
  assert.equal(ctx.c(""), "all");
  assert.equal(ctx.c("all"), "all");
  assert.equal(ctx.c("find_tender"), "find_tender");
  const run = appSrc.slice(appSrc.indexOf("function syncActiveSearchCache("), appSrc.indexOf("function syncActiveSearchCache(") + 800);
  assert.ok(run.includes("canonicalScope(s.scope) === canonicalScope(scope)"));
});

test("the documents row counts the upload box only once it holds this tender's files", () => {
  const ctx = vm.createContext({ state: {} });
  vm.runInContext([
    "function rowKey(r) { return r.key; }",
    cut("function uploadBoxFilesFor(", /^}/),
    cut("function customDocsModel(", /^}/),
    "this.f = uploadBoxFilesFor; this.m = customDocsModel;",
  ].join("\n"), ctx);
  const ten = Array.from({ length: 10 }, (_, i) => ({ filename: `DEMO_T3_${i + 1}.pdf` }));
  ctx.state.uploadedFiles = ten;               // the 10-file tender opened before
  ctx.state._analyseFilesLoadedFor = "custom|A";
  const b = { key: "custom|B" };
  assert.deepEqual([...ctx.f(b)], [], "the box is not this tender's yet");
  const m = ctx.m({ pasted: [], files: ["053840-2026.pdf"] }, ctx.f(b));
  assert.ok(m.text.includes("(1 document)"), m.text);
  ctx.state.uploadedFiles = [{ filename: "053840-2026.pdf" }, { filename: "extra.pdf" }];
  ctx.state._analyseFilesLoadedFor = "custom|B";
  assert.deepEqual([...ctx.f(b)], ["053840-2026.pdf", "extra.pdf"]);
  assert.ok(ctx.m({ pasted: [], files: ["053840-2026.pdf"] }, ctx.f(b)).text.includes("(2 documents)"));
  assert.equal((appSrc.match(/customDocsModel\([^)]*uploadedFiles/g) || []).length, 0, "no caller counts the box unchecked");
});

(() => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); console.log(`ok    ${name}`); } catch (err) { failed += 1; console.log(`FAIL  ${name}`); console.log(err && err.stack ? err.stack : err); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
