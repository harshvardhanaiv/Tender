"use strict";
/* Run: node tests/clarify_c5_test.js
   Clarification spec, batch C5, on the screen: the run button shows the credit cost (C5.1), a failed run says in plain
   English that no credits were used (C5.2), the fit check before spending uses the company on the screen (C5.3), and
   names are not shouted. The REAL functions are cut out of web/app.js by name and run in a small sandbox. */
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
function cutConst(prefix) {
  const start = lines.findIndex((l) => l.startsWith(prefix));
  assert.ok(start >= 0, prefix);
  let end = start;
  while (!/;\s*$/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function sandbox(extra = {}) {
  const ctx = { state: { creditCosts: { analyse: 6, analyse_notice: 3 }, companyProfiles: [] }, esc, console, ...extra };
  vm.createContext(ctx);
  vm.runInContext([cutConst("const _KEEP_UPPER"), cut("tidyName"), cut("creditCostText"), cut("analyseRunLabel"),
    cut("analyseCostTitle"), cut("analyseError"), cut("analyseErrorModel"), cut("analyseErrorHtml"), cut("confirmFitBeforeSpend")].join("\n"), ctx);
  return ctx;
}

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("C5.1 the run button says what it costs, and the cheaper notice-only price", () => {
  const c = sandbox();
  assert.equal(c.analyseRunLabel(), "🔍 Run Clarification Analysis (6 credits; 3 if notice only)");
  assert.equal(c.analyseRunLabel(true), "🔄 Re-run Clarification Analysis (6 credits)");
  // N8 (9 Dec evening): Thanet's result was read from the notice alone, so its Re-run says what it is charged: 3
  c.state.lastAnalysis = { notice_only: true };
  assert.equal(c.analyseRunLabel(true), "🔄 Re-run Clarification Analysis (3 credits)");
  c.state.uploadedFiles = [{ filename: "ITT.pdf" }];
  assert.equal(c.analyseRunLabel(true), "🔄 Re-run Clarification Analysis (6 credits)", "new files are read: full price");
  c.state.lastAnalysis = null; c.state.uploadedFiles = [];
  assert.match(c.analyseCostTitle(), /^6 credits; 3 credits if only the notice can be read\. Not charged if the run fails/);
  c.state.creditCosts = {};
  assert.equal(c.analyseRunLabel(), "🔍 Run Clarification Analysis", "no number is made up before the costs arrive");
});

test("C5.2 a failed run reads as plain English, never as a raw error", () => {
  const c = sandbox();
  const e = c.analyseError({ ok: false, error: "The analysis couldn't finish. No credits were used.", hint: "The AI service is busy. Please try again in a minute." }, 502);
  const html = c.analyseErrorHtml({ error: e.message, errorHint: e.hint, errorKind: e.kind });
  assert.match(html, /The analysis couldn&#39;t finish\. No credits were used\.|The analysis couldn't finish\. No credits were used\./);
  assert.match(html, /The AI service is busy/);
  assert.doesNotMatch(html, /Error:/);
  const credits = c.analyseError({ code: "INSUFFICIENT_CREDITS", required: 6, balance: 2 }, 402);
  assert.equal(credits.message, "This analysis needs 6 credits and you have 2.");
  assert.match(credits.hint, /No credits were used/);
  const raw = c.analyseErrorHtml({ error: "TypeError: Failed to fetch" });
  assert.match(raw, /The analysis couldn't finish\./);
  assert.doesNotMatch(raw, /TypeError/);
  assert.doesNotMatch(raw, /No credits were used/, "after a lost connection we cannot promise that");
  const old = c.analyseErrorHtml({ error: "DeepSeek API error 401: Authentication Fails" });
  assert.doesNotMatch(old, /DeepSeek|401/);
});

test("C5.3 the fit check before a run assesses the company on the screen, not the search profile", async () => {
  const asked = [];
  const c = sandbox({
    getActiveProfile: () => ({ id: 7, name: "Priority Plumbing" }),
    $: () => null,
    fetchBidCheck: async (row, pid) => { asked.push(pid); return { verdict: "No-bid", fit_score: 20, summary: "Not a match." }; },
    window: { showConfirm: async (msg) => { asked.push(msg); return false; } },
  });
  c.state.companyProfiles = [{ id: 7, name: "Priority Plumbing" }, { id: 9, name: "AIVHUB LTD" }];
  const go = await c.confirmFitBeforeSpend({ title: "x" }, "The clarification analysis", "9");
  assert.equal(go, false);
  assert.equal(asked[0], "9");
  assert.match(asked[1], /^The fit check for AIVHUB LTD advises NOT to bid \(fit 20\/100\)/);
  asked.length = 0;
  await c.confirmFitBeforeSpend({ title: "x" }, "The AI briefing");
  assert.equal(asked[0], "7", "other screens keep their own choice");
  const src = lines.join("\n");
  assert.match(src, /confirmFitBeforeSpend\(_analyseRow, "The clarification analysis", \$\("analyseCompanyProfileSelect"\)/);
  assert.match(src, /confirmFitBeforeSpend\(row, "The clarification analysis", \$\("analyseCompanyProfileSelect"\)/, "re-run too");
});

test("C5.4 the Ask the buyer box is built for the Clarifications tender and rebuilt when it changes", () => {
  const src = lines.join("\n");
  assert.match(src, /const row = \(typeof _analyseRow !== "undefined" && _analyseRow\) \|\| currentRow\(\) \|\| \{\};/);
  assert.match(src, /extras\.every\(e => e\.dataset\.view === view && e\.dataset\.key === key\)\) return;/);
  const c = sandbox();
  assert.equal(c.tidyName("SIR ROGER MANWOOD'S SCHOOL"), "Sir Roger Manwood's School");
  assert.equal(c.tidyName("THANET DISTRICT COUNCIL"), "Thanet District Council");
  assert.equal(c.tidyName("NHS SOUTH EAST ICB"), "NHS South East ICB");
  assert.equal(c.tidyName("Thanet District Council"), "Thanet District Council");
});

test("R5.4 Thanet after Manwood: the box names Thanet, is filled, and holds nothing of Manwood", () => {
  const start = lines.findIndex((l) => /^  function askBuyerDraft\(/.test(l));
  assert.ok(start >= 0, "askBuyerDraft is in app.js");
  let end = start;
  while (!/^  \}\s*$/.test(lines[end])) end += 1;
  const c = sandbox();
  vm.runInContext(lines.slice(start, end + 1).join("\n").replace(/^  /gm, ""), c);
  const el = (sel) => ({ querySelector: (q) => (q === sel ? {} : null) });
  const noAnalysis = { querySelector: () => null };
  const manwood = { title: "SIR ROGER MANWOOD'S SCHOOL - SIXTH FORM HEAT PUMP PROJECT", contracting_authority: "SIR ROGER MANWOOD'S SCHOOL" };
  c.state.lastAnalysis = {
    clarification_window: { addressee: "Clare Slightam, Project Manager", deadline: "2 Dec 2026, 17:00", status: "closed" },
    fact_sheet: { buyer_reference: { values: [{ value: "25/1250 ITT-01" }] } },
    questions_table: [{ question: "Please confirm the completion date.", send_first: true, status: "draft" }],
  };
  const m = c.askBuyerDraft(manwood, el(".analysis-section"), null);
  assert.match(m, /^Dear Clare Slightam,/);
  assert.match(m, /Regarding "Sir Roger Manwood's School - Sixth Form Heat Pump Project" \(Ref 25\/1250 ITT-01\)/);
  assert.match(m, /1\. Please confirm the completion date\./);
  // Thanet opened next: Manwood's analysis is still in memory but not on this page
  const thanet = { title: "Thanet DC - Electrical Services Framework", contracting_authority: "THANET DISTRICT COUNCIL", reference: "TDC/2026/41" };
  const t = c.askBuyerDraft(thanet, noAnalysis, null);
  assert.match(t, /^Dear Thanet District Council,/);
  assert.match(t, /Regarding "Thanet DC - Electrical Services Framework" \(Ref TDC\/2026\/41\)/);
  assert.match(t, /1\. \[Write your question here\]/);
  assert.doesNotMatch(t, /Manwood|Slightam|25\/1250|the tender"/i);
  // A row without a title: the page header's title is used
  const header = { querySelector: (q) => (q === ".ws-bar__title" ? { textContent: "Thanet DC - Electrical Services Framework" } : null) };
  assert.match(c.askBuyerDraft({}, noAnalysis, header), /Regarding "Thanet DC - Electrical Services Framework"/);
  assert.match(c.askBuyerDraft({}, noAnalysis, null), /Regarding this tender, could you/);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log("ok -", name); } catch (e) { failed += 1; console.error("FAIL -", name, "\n", e); }
  }
  if (failed) process.exit(1);
  console.log("ALL PASSED");
})();
