"use strict";
/* Run: node tests/upload_sync_test.js
   Live retest 17 Dec of PRs #147-#151:
   4.1  a new custom tender sent each of its 10 files twice (20 uploads): two pushes ran at once against an empty list.
   4.2  a file removed with x in the Clarifications file list was not removed on the server, so it came back on reload.
   5.x  the Summary page of a new one-file tender listed the 10 files of the tender opened before. */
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
function context() {
  const calls = [];
  const ctx = vm.createContext({
    state: { uploadedFiles: [], bidUploadedFiles: [] }, calls, toasts: [],
    fetch: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
      await new Promise((r) => setTimeout(r, 2));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
    rowKey: (r) => r.key, showToastError: (m) => ctx.toasts.push(m), renderBidUploadedFiles: () => {},
  });
  vm.runInContext([
    cut("async function pushBidUploads(", /^}/),
    "let _bidUploadsChain = Promise.resolve();",
    cut("function queueBidUploads(", /^}/),
    "var _analyseRow = null;",
    cut("function forgetKeptFile(", /^}/),
    "this.queueBidUploads = queueBidUploads; this.forgetKeptFile = forgetKeptFile; this.setRow = (r) => { _analyseRow = r; };",
  ].join("\n"), ctx);
  return ctx;
}
const tests = [];
const test = (n, f) => tests.push([n, f]);

test("two pushes of the same files at once send each file once (4.1)", async () => {
  const ctx = context();
  const files = Array.from({ length: 10 }, (_, i) => ({ filename: `F${i}.pdf`, content: "x".repeat(i + 5) }));
  ctx.state._bidUploadsStored = { key: "custom:1", map: new Map() };
  const [a, b] = await Promise.all([ctx.queueBidUploads("custom:1", files), ctx.queueBidUploads("custom:1", files.slice())]);
  assert.ok(a.ok && b.ok);
  assert.equal(ctx.calls.filter((c) => c.url === "/api/bid-uploads/file").length, 10);
  assert.equal(ctx.state._bidUploadsStored.map.size, 10);
  // a changed file is sent again; a removed one goes by name only
  files[0] = { filename: "F0.pdf", content: "changed content" };
  await ctx.queueBidUploads("custom:1", files.slice(0, 9));
  const after = ctx.calls.slice(10);
  assert.deepEqual(after.map((c) => c.method + " " + c.url), ["POST /api/bid-uploads/file", "PUT /api/bid-uploads"]);
  assert.equal(after[1].body.keep.length, 9);
});

test("x in the Clarifications file list removes the file on the server (4.2)", async () => {
  const ctx = context();
  ctx.setRow({ key: "custom:2" });
  ctx.state._analyseFilesLoadedFor = "custom:2";
  ctx.state.uploadedFiles = [{ filename: "A.pdf" }, { filename: "B.pdf" }];   // "C.pdf" was just removed
  ctx.state._bidUploadsStored = { key: "custom:2", map: new Map([["A.pdf", 1], ["B.pdf", 1], ["C.pdf", 1]]) };
  ctx.state._bidUploadsLoadedFor = "custom:2";
  ctx.state.bidUploadedFiles = [{ filename: "A.pdf" }, { filename: "C.pdf" }];
  ctx.forgetKeptFile("C.pdf");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ctx.calls.length, 1);
  assert.deepEqual([ctx.calls[0].method, ctx.calls[0].url, ctx.calls[0].body], ["PUT", "/api/bid-uploads", { tender_key: "custom:2", keep: ["A.pdf", "B.pdf"] }]);
  assert.ok(!ctx.state._bidUploadsStored.map.has("C.pdf"));
  assert.deepEqual(ctx.state.bidUploadedFiles.map((f) => f.filename), ["A.pdf"], "the Bid response tab drops it too");
  assert.equal(ctx.toasts.length, 0);
});

test("before the kept files have loaded, x changes nothing on the server", async () => {
  const ctx = context();
  ctx.setRow({ key: "custom:3" });
  ctx.state._analyseFilesLoadedFor = null;
  ctx.forgetKeptFile("A.pdf");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ctx.calls.length, 0);
});

test("the page wires these in (4.1, 4.2, 5.x)", () => {
  const start = appSrc.indexOf("window.startCustomBid = function");
  const body = appSrc.slice(start, appSrc.indexOf("\n};", start));
  assert.ok(body.includes("queueBidUploads(key, files)") && !body.includes("pushBidUploads("), "startCustomBid queues its upload");
  assert.ok(body.indexOf("state._bidUploadsSyncedSig = _bidUploadsSig(") < body.indexOf("saveBidSupportingDocs()"),
    "marked as sent before saveBidSupportingDocs starts a sync");
  assert.ok(body.includes("renderUploadedFiles()"), "the emptied upload box is redrawn");
  const sync = appSrc.slice(appSrc.indexOf("function syncBidUploadsToServer("), appSrc.indexOf("async function loadBidUploadsFromServer("));
  assert.ok(sync.includes("queueBidUploads(key, files)"));
  assert.ok(/const gone = state\.uploadedFiles\.splice\(index, 1\)\[0\];[\s\S]{0,80}forgetKeptFile\(gone\.filename\)/.test(appSrc));
  const sum = appSrc.slice(appSrc.indexOf("async function openSummaryModal("), appSrc.indexOf("loadCompanyProfiles();", appSrc.indexOf("async function openSummaryModal(")));
  assert.ok(sum.includes("loadAnalyseKept(row)") && sum.includes("renderUploadedFiles()"), "the Summary page shows its own tender's files");
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log("ok   ", n); } catch (e) { failed += 1; console.log("FAIL ", n, "\n", e.message); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
