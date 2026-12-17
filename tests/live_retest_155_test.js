"use strict";
/* Run: node tests/live_retest_155_test.js
   Live re-test of PR #155 (17 Dec): the "Which company is bidding?" box and step 1 start on the tender's Pipeline company,
   a Summary that times out at the proxy (524) waits for the saved one instead of showing "SyntaxError", and Escape closes
   the tender details panel only when it is the top layer. */
const assert = require("node:assert/strict");
global.window = {};
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");

const tests = [];
const test = (n, f) => tests.push([n, f]);
const cut = (name) => {
  const m = app.match(new RegExp("(async )?function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n"));
  assert.ok(m, name + " exists");
  return m[0];
};

test("7.4: pipelineCompanyId finds the Pipeline card's company by name", () => {
  const state = {
    pipeline: { "fts:1": { company: "TVD Driveways Ltd " }, "fts:2": { company: "Gone Ltd" } },
    companyProfiles: [{ id: 34, name: "AIVHUB LTD", is_default: true }, { id: 20, name: "TVD Driveways Ltd" }],
  };
  const f = new Function("state", cut("pipelineCompanyId") + "return pipelineCompanyId;")(state);
  assert.equal(f("fts:1"), "20");
  assert.equal(f("fts:2"), "");
  assert.equal(f("fts:3"), "");
  assert.equal(f(""), "");
});

test("7.4: the company question and step 1 start on the Pipeline company before the list's value", () => {
  const ask = cut("askBiddingCompany");
  assert.match(ask, /const current = pipeCo \|\| \(sel && sel !== "__add_new__" \? sel : ""\) \|\| state\.activeProfileId/);
  assert.ok(ask.indexOf("pipelineCompanyId(key)") < ask.indexOf("const current"));
  assert.match(app, /setBidProfile\(rememberedBidProfile\(rkey\) \|\| \(typeof pipelineCompanyId === "function" \? pipelineCompanyId\(rkey\) : ""\) \|\| state\.activeProfileId\)/);
  assert.match(cut("tenderCompanyId"), /const pipeId = pipelineCompanyId\(key\);/);
});

test("Summary 524: the reply is read as text, and a non-JSON reply waits for a new saved Summary", () => {
  const s = cut("openSummaryModal");
  assert.doesNotMatch(s, /data = await res\.json\(\)/);
  assert.match(s, /const text = await res\.text\(\);/);
  assert.match(s, /try \{ parsed = JSON\.parse\(text\); \} catch \(_\) \{ parsed = null; \}/);
  // the saved one is read before the run, so the old Summary is not taken for the new one
  assert.ok(s.indexOf("const before = canWait ? await savedNow()") < s.indexOf("fetch(`/api/summary${langParam}`"));
  assert.match(s, /JSON\.stringify\(now\.summary\) !== beforeText\) data = now;/);
  assert.match(s, /if \(_analyseRow !== row && _analyseRow !== activeRow\) return; \/\/ another tender/);
  assert.match(s, /charged only once it is saved/);
});

test("Summary: the Re-run button is shown after a re-run too (activeRow replaces row)", () => {
  assert.match(cut("openSummaryModal"), /if \(reSum && \(_analyseRow === row \|\| _analyseRow === activeRow\)\)/);
});

test("7.5: Escape closes the details panel only when nothing covers it", () => {
  const inner = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }) };
  const panel = { classList: { contains: () => false }, querySelector: () => inner, contains: (el) => el === panel || el === inner };
  const bidPage = {};
  let hit = inner;
  const document = { elementFromPoint: () => hit };
  const $ = (id) => (id === "expandModal" ? panel : null);
  const f = new Function("$", "document", cut("expandModalOnTop") + "return expandModalOnTop;")($, document);
  assert.equal(f(), true);
  hit = bidPage;                       // Bid response open over it
  assert.equal(f(), false);
  panel.classList.contains = () => true;   // closed
  hit = inner;
  assert.equal(f(), false);
  assert.match(app, /if \(e\.key === "Escape" && expandModalOnTop\(\)\) closeExpandModal\(\);/);
});

test("7.5 Back: the top layer closes first, then the details panel", () => {
  const f = new Function(cut("tfLayersToClose") + "return tfLayersToClose;")();
  assert.deepEqual(f({ details: true, ws: ["bidModal"] }, 1), ["bidModal"]);
  assert.deepEqual(f({ details: true, ws: ["bidModal"] }, 0), ["bidModal", "expandModal"]);
  assert.deepEqual(f({ details: true, ws: [] }, 0), ["expandModal"]);
  assert.deepEqual(f({ details: false, ws: ["analyseModal"] }, 0), ["analyseModal"]);
  assert.deepEqual(f({ details: true, ws: ["bidModal"] }, 2), []);   // a forward or stale entry closes nothing
  assert.deepEqual(f({ details: false, ws: [] }, 0), []);
});

test("7.5 Back: each layer has a history entry, handled before the page's own routing", () => {
  const s = cut("startLayerHistory");
  assert.match(s, /history\.pushState\(\{ tfLayers: n \}, ""\)/);
  assert.match(s, /silent\+\+;\s*history\.back\(\);/);
  assert.match(s, /_tfLayerPop = \(e\) => \{[\s\S]*e\.stopImmediatePropagation\(\);/);
  // a page address the panel came with is kept, not stepped back over, when the panel closes another way
  assert.match(s, /if \(st\.tfAddr\) \{/);
  assert.match(app, /startLayerHistory\(\);\n\s*sync\(\);/);
  // added while app.js loads, so before shell.js adds its routing (listeners on window run in the order added)
  assert.match(app, /\nwindow\.addEventListener\("popstate", \(e\) => \{ if \(_tfLayerPop\) _tfLayerPop\(e\); \}\);/);
  const fs = require("node:fs"), path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
  assert.ok(html.indexOf('src="/app.js') < html.indexOf('src="/shell.js'), "app.js loads before shell.js");
});

let failed = 0;
for (const [n, f] of tests) {
  try { f(); console.log("ok   " + n); } catch (e) { failed++; console.log("FAIL " + n + "\n     " + e.message); }
}
console.log(`${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
