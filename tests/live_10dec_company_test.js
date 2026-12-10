"use strict";
/* Run: node tests/live_10dec_company_test.js
   10 Dec live test of switching company on a tender. The REAL functions are cut out of web/app.js. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const lines = src.split("\n");
function cut(name) {
  const start = lines.findIndex((l) => new RegExp(`^(async )?function ${name}\\(`).test(l));
  assert.ok(start >= 0, `app.js has no top-level function ${name}()`);
  let end = start;
  while (end < lines.length && !/^\}\s*;?\s*$/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}

// B.4 / H.2: the tender's company never goes through the search bar's handler
const analyseHandler = src.slice(src.indexOf('$("analyseCompanyProfileSelect")?.addEventListener("change"'));
const handlerBody = analyseHandler.slice(0, analyseHandler.indexOf("\n});") + 4);
assert.ok(!handlerBody.includes("handleCompanyProfileSelectionChange"), "the tender's company does not change the search company");
assert.ok(handlerBody.includes("markSummaryCompany()"), "a Summary for another company is marked after the change");

// G.3: opening a saved run does not change a tender that has a company
const ctx = { state: { companyProfiles: [{ id: 34, name: "AIVHUB LTD" }, { id: 20, name: "TVD Driveways Ltd" }] }, saved: {}, console };
vm.createContext(ctx);
vm.runInContext(`
  function rowKey(r) { return r.source + ":" + r.resource_id; }
  function rememberedBidProfile(k) { return saved[k] || ""; }
  function rememberBidProfile(k, id) { saved[k] = String(id); }
  function companyNameKey(n) { return String(n || "").trim().toLowerCase(); }
  ${cut("adoptTenderCompany")}
  ${cut("tenderWorkMap")}
  ${cut("noteTenderWork")}
  ${cut("tenderWorkForOther")}
  ${cut("readableDeadline")}`, ctx);
const row = { source: "fts", resource_id: "1" };
ctx.adoptTenderCompany(row, "TVD Driveways Ltd");
assert.equal(ctx.saved["fts:1"], "20", "a tender with no company takes the run's company");
ctx.saved["fts:1"] = "34";
ctx.adoptTenderCompany(row, "TVD Driveways Ltd");
assert.equal(ctx.saved["fts:1"], "34", "a tender with a company keeps it");

// D.4: the Bid response tab knows the tender's Summary and Clarifications companies
assert.equal(ctx.tenderWorkForOther("fts:1", "TVD Driveways Ltd"), null, "no work, no question");
ctx.noteTenderWork(row, "analysis", "AIVHUB LTD");
assert.deepEqual(JSON.parse(JSON.stringify(ctx.tenderWorkForOther("fts:1", "TVD Driveways Ltd"))), { company: "AIVHUB LTD", what: "Clarifications" });
assert.equal(ctx.tenderWorkForOther("fts:1", "aivhub ltd"), null, "the same company asks nothing");
ctx.noteTenderWork(row, "summary", "AIVHUB LTD");
assert.equal(ctx.tenderWorkForOther("fts:1", "TVD Driveways Ltd").what, "Summary and Clarifications");
assert.ok(cut("confirmedBidCompanyChange").includes("confirmedTenderWorkChange(select, val, key)"), "asked with no draft on screen");
assert.ok(cut("openBidModal").includes("loadTenderWork(row)"), "the tender's saved work is read when the tab opens");

// Small text: the Summary's deadline
assert.equal(ctx.readableDeadline("2027-01-22T12:00:00+00:00"), "22 Jan 2027, 12:00");
assert.equal(ctx.readableDeadline("2027-07-01T12:00:00+00:00"), "1 Jul 2027, 13:00", "UK summer time");
assert.equal(ctx.readableDeadline("2027-01-22"), "22 Jan 2027");
assert.equal(ctx.readableDeadline("22/01/2027 noon"), "22/01/2027 noon", "other text is kept");
assert.equal(ctx.readableDeadline(""), "");

console.log("live_10dec_company_test: passed");
