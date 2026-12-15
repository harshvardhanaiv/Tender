"use strict";
/* Run: node tests/search_controls_test.js
   Round 28 item 3.4: when a search finished, the banner said "Search complete ... 100%" but still offered Pause and Stop.
   This cuts the REAL updateSearchProgressUI() and its helper out of web/app.js, runs them against a small fake page and
   checks which controls are visible while a search runs, is paused, and after it completes. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "web");
const appLines = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n").split("\n");
function cutFunction(name) {
  const start = appLines.findIndex((l) => new RegExp(`^(async )?function ${name}\\(`).test(l));
  assert.ok(start >= 0, `app.js has no top-level function ${name}()`);
  let end = start;
  while (end < appLines.length && !/^\}\s*;?\s*$/.test(appLines[end])) end += 1;
  return appLines.slice(start, end + 1).join("\n");
}
const CODE = ["t", "tl", "setSearchControlsHidden", "searchProgressDetailModel", "searchProgressDetailHtml", "searchLineHtml", "drawSearchLine", "updateSearchProgressUI"].map(cutFunction).join("\n\n");
new vm.Script(CODE);

const SearchStatus = require(path.join(WEB, "search-status.js"));
// The banner's words come from translations.js (English here)
const I18N = (() => { const box = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(WEB, "translations.js"), "utf8"), box); return box.window.I18N_TRANSLATIONS; })();

function fakePage(phase, extra = {}) {
  const make = () => {
    const el = { disabled: false, style: {}, textContent: "", innerHTML: "", attrs: {}, _classes: new Set(["hidden"]) };
    el.classList = {
      add: (c) => el._classes.add(c), remove: (c) => el._classes.delete(c),
      toggle: (c, on) => { if (on === undefined ? !el._classes.has(c) : on) el._classes.add(c); else el._classes.delete(c); },
      contains: (c) => el._classes.has(c),
    };
    el.setAttribute = (k, v) => { el.attrs[k] = v; };
    el.getAttribute = (k) => el.attrs[k];
    el.removeAttribute = (k) => { delete el.attrs[k]; };
    return el;
  };
  const ids = ["searchProgressTrack", "searchProgressBar", "searchProgressText", "searchProgressPct", "btnPauseSearch", "btnResumeSearch", "btnStopSearchBanner"];
  const els = Object.fromEntries(ids.map((id) => [id, make()]));
  els.searchProgressTrack.attrs["data-active"] = "true";
  const { __portals, __startedAt, ...stateExtra } = extra;
  const state = { searchPhase: phase, jobId: "j1", q: "plumbing", rows: [], meta: {}, searchPaused: false, ...stateExtra };
  const ctx = vm.createContext({
    $: (id) => els[id] || null, state, SearchStatus, esc: (s) => String(s), SOURCES_LABEL: {}, setTimeout: () => 0,
    currentPortalList: () => extra.__portals || [], filteredAndSortedRows: () => [], getActiveSelectedPortalsCount: () => 3,
    updateActiveSearchKeywordBadge: () => {}, window: { I18N_TRANSLATIONS: I18N },
  });
  vm.runInContext("var SEARCH_BACKGROUND_MS = 60000, _searchStartedAt = " + (extra.__startedAt || 0) + ";\n" + CODE, ctx);
  return { els, state, run: () => vm.runInContext("updateSearchProgressUI()", ctx) };
}

const visible = (els) => ["btnPauseSearch", "btnResumeSearch", "btnStopSearchBanner"].filter((id) => !els[id].classList.contains("hidden"));

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("while a search runs, Pause and Stop are offered", () => {
  const p = fakePage("loading");
  p.run();
  assert.deepEqual(visible(p.els).sort(), ["btnPauseSearch", "btnResumeSearch", "btnStopSearchBanner"].sort());
  assert.equal(p.els.btnPauseSearch.disabled, false);
});

test("once the search has completed, Pause, Resume and Stop are gone", () => {
  const p = fakePage("complete");
  // they were showing during the search
  ["btnPauseSearch", "btnResumeSearch", "btnStopSearchBanner"].forEach((id) => p.els[id].classList.remove("hidden"));
  p.run();
  assert.deepEqual(visible(p.els), [], "the completed banner must not offer Pause, Resume or Stop");
  assert.ok(p.els.searchProgressText.innerHTML.includes("Search complete"), p.els.searchProgressText.innerHTML);
  assert.equal(p.els.searchProgressPct.textContent, "100%");
});

test("starting a new search brings the controls back", () => {
  const p = fakePage("complete");
  p.run();
  assert.deepEqual(visible(p.els), []);
  p.state.searchPhase = "loading";
  p.run();
  assert.ok(visible(p.els).includes("btnPauseSearch") && visible(p.els).includes("btnStopSearchBanner"));
});

test("a running search says which portals answered and which are still working", () => {
  const portals = [{ id: "a", label: "Find a Tender", status: "ok", count: 120 }, { id: "b", label: "Contracts Finder", status: "running", count: 0 },
    { id: "c", label: "Sell2Wales", status: "timeout", count: 0 }];
  const p = fakePage("loading", { __portals: portals });
  p.run();
  const html = p.els.searchProgressText.innerHTML;
  assert.ok(html.includes("✓ Find a Tender (120)") && html.includes("⏳ Contracts Finder") && html.includes("No answer: Sell2Wales") && !html.includes("⚠"), html);
  assert.ok(!html.includes("taking longer"), "no slow note in the first seconds");
});

test("after a minute with portals still out, the results are offered as ready and the rest as background work", () => {
  const portals = [{ id: "a", label: "Find a Tender", status: "ok", count: 20 }, { id: "b", label: "Public Contracts Scotland", status: "running", count: 0 }];
  const early = fakePage("loading", { __portals: portals, __startedAt: Date.now() - 5000 });
  early.run();
  assert.ok(early.els.searchProgressText.innerHTML.includes("Searching portals"), early.els.searchProgressText.innerHTML);
  const late = fakePage("loading", { __portals: portals, __startedAt: Date.now() - 61000 });
  late.run();
  const html = late.els.searchProgressText.innerHTML;
  assert.ok(html.includes("Results ready to use") && html.includes("still checking 1 portal") && !html.includes("search-progress-spinner"), html);
  assert.ok(late.els.searchProgressTrack.classList.contains("search-progress-track--background"));
  assert.ok(!html.includes("found so far"), "the header carries the only tender count");
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
