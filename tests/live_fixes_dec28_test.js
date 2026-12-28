"use strict";
/* Run: node tests/live_fixes_dec28_test.js
   The bugs of the live test of 28 Dec (scratch/LIVE_UX_TEST_2026-12-28.md). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const lines = app.split("\n");
function cut(first, last = /^}/) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!last.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}

// L1: the keyword fit
const ctx = vm.createContext({ state: {}, parseValueNum: (r) => r.value || -1, searchInTitle: (r) => r.inTitle ?? null });
vm.runInContext([cut("const NACE_KEYWORDS", /^};/), cut("const SOURCE_COUNTRY", /^};/), cut("const ENTERPRISE_TURNOVER_GUIDE", /^};/), cut("const STOPWORDS", /^\);/),
  cut("const NOT_SOLD_WORDS", /;$/), cut("const PHRASE_JUNK", /;$/), cut("const FIT_GENERIC", /;$/), cut("const FIT_VAGUE_SECTOR", /;$/),
  cut("function fitStem("), cut("function fitWords("), cut("function fitHaystack("), "let _profileWords = { of: '', words: new Map() };",
  cut("function profileKeywords("), cut("function fitBandFor("), cut("function computeQuickFit("), "this.fit = computeQuickFit;"].join("\n"), ctx);
const AIV = { _name: "AIVHUB LTD", business_type: "J", country: "GB", cov_country: "GB", enterprise_type: "micro", city: "Reading",
  _text: "AIVHUB LTD is a software company specialising in business intelligence and data analytics. The platform gives users of every organisation "
    + "ease of use through active dashboards across existing systems. Data analytics for business applications, integration included. Founded January 2016. "
    + "An enterprise platform for data. Dual licences. Green Park, Reading." };
const ROOFER = { _name: "Solitaire Group Limited", country: "GB", _text: "Solitaire Group Limited is a building and maintenance contractor delivering kitchens, bathrooms, roofing and window replacement for councils. Roofing is our main trade. Contact: Peter Lane." };
const row = (title, description, more) => ({ source: "find_tender", title, description, days_until_deadline: 25, inTitle: true, ...more });
const school = row("Scraptoft Valley School Roofing Works", "Please note the user organisation will lease a platform. Works start in January and run through the programme, across the existing building, with integration of drainage.", { value: 250000 });
let f = ctx.fit(school, AIV);
assert.ok(f.score <= 45 && f.band === "weak", `roofing for a data company: ${f.score}`);
assert.ok(!/ease|january|through|user|organisation/.test(f.reasons.join(" ")), f.reasons.join(" | "));
f = ctx.fit(school, ROOFER);
assert.ok(f.score >= 80, `roofing for a roofer: ${f.score} ${f.reasons}`);
f = ctx.fit(row("Data analytics platform", "A business intelligence tool"), AIV);
assert.ok(f.score >= 80, `analytics for a data company: ${f.score}`);
assert.match(f.reasons.join(" "), /data/);
f = ctx.fit(row("Scaffolding hire", "Scaffold to schools"), { _name: "KML Scaffolding Ltd", country: "GB", _text: "KML Scaffolding Ltd is a scaffolding contractor based in Essex." });
assert.ok(f.score >= 80, `a trade in the company's name: ${f.score}`);
f = ctx.fit(row("General Building Construction and Maintenance", "x"), { _name: "S Ltd", country: "GB", _text: "Building, construction and maintenance." });
assert.ok(f.score >= 80, `a short profile names each trade once: ${f.score}`);
const oak = { _name: "Oak Tables", country: "GB", _text: "We make tables." };
assert.ok(ctx.fit(row("Portable and adjustables", "x", { inTitle: null }), oak).score <= 25, "a word is only found whole");
assert.ok(ctx.fit(row("Table supply", "x", { inTitle: null }), oak).score > 45, "and in its other forms");

// L9: a tracked tender opened during another search keeps the score its details show
const state = { rows: [], searchedQ: "roofing", fitCache: {}, pipeline: { p: {} } };
const quickFit = new Function("state", "rowKey", "getActiveProfileMeta", "computeQuickFit", cut("function isSearchResult(") + cut("function getQuickFit(") + "; return getQuickFit;")(
  state, (r) => r.k, () => ({}), () => ({ score: 79 }));
assert.equal(quickFit({ k: "p" }).score, 79);
assert.equal(state.fitCache.p.quick.score, 79);
quickFit({ k: "other" });
assert.equal(state.fitCache.other, undefined);

// L2: a link waits for the account's countries, and every way out of the account's loading lets it go on
const init = cut("function initAll(");
const waits = init.indexOf("await Promise.race([accountPrefsReady");
assert.ok(waits > 0 && waits < init.indexOf('if (typeof search === "function") search();'));
const user = cut("async function loadCurrentUser(");
assert.ok(user.indexOf("_accountPrefsDone();") > user.indexOf("loadPortalPrefs();"));
assert.match(app, /loadCurrentUser\(\)\.finally\(\(\) => _accountPrefsDone\(\)\)/);

// Deadline sorting: nearest first, then closed ones, then those without a date
const sortTime = new Function("parseDate", cut("function deadlineSortTime(") + "; return deadlineSortTime;")((v) => (/^\d{4}-/.test(String(v)) ? new Date(v.length === 10 ? v + "T00:00" : v) : null));
assert.equal(sortTime({}), null);
assert.ok(sortTime({ submission_deadline: "2027-01-22" }) > sortTime({ submission_deadline: "2027-01-22T12:00" }), "a date without a time is open all day");
assert.match(app, /id: "days", label: "Deadline"[^}]*sortable: true/);
assert.match(cut("function handleTableColumnSort("), /"days_asc" \? "days_desc"/);

// The "Fit" box at the top of the details changes with the AI check, not only the panel under it
assert.match(cut("async function loadDeepFit("), /refreshFitPanel\(row\);\s+refreshDetailsHero\(row\);/);

// L3, L7
assert.match(app, /PHONE_VIEW = "\(max-width: 820px\)"/);
assert.match(read("web/pages.js"), /e\.key !== "Escape" \|\| isHidden\(modal\) \|\| !isOnTop\(\)/);

assert.match(read("web/pages.css"), /#customTenderModal\.modal-overlay \{[^}]*z-index: 155/, "the form opens over the Team page, not behind it");

// L5, L6: the Team page
global.window = global.window || { addEventListener() {} };
global.document = global.document || { readyState: "loading", addEventListener() {} };
const roles = require("../web/team-roles.js"), team = require("../web/team.js"), { phrase } = require("../web/team-i18n.js");
const log = roles.activityHtml({ members: [], activity: [{ at: "2026-12-23T12:20:05Z", actor: "ann", action: "rfq.open", target: "Roof" }, { at: "2026-12-23T12:21:05Z", actor: "ann", action: "rfq.closed", target: "Roof" }] });
assert.ok(log.includes("23 Dec 2026, 12:20") && log.includes("reopened the quote request") && log.includes("closed the quote request"), log);
const item = (d) => team.pipelineHtml({ items: [{ tender_key: "k", title: "T", submission_deadline: d }], members: [], open: {} });
assert.ok(item("2020-08-28").includes("28 Aug 2020") && item("2020-08-28").includes("Deadline passed"));
assert.ok(item("2099-01-02T12:00").includes("2 Jan 2099, 12:00") && !item("2099-01-02").includes("Deadline passed"));
assert.equal(phrase("23 Dec 2026, 12:20", "fr"), "23 déc. 2026, 12:20");
assert.equal(phrase("Deadline passed", "nl"), "Deadline verstreken");
console.log("live_fixes_dec28_test: all passed");

// Real AI run on live, 28 Dec: a notice without weights was told "25% of the marks"
const { spawnSync } = require("node:child_process");
const say = (weight) => {
  const run = spawnSync(process.execPath, ["-e", `global.window = {}; const m = require(process.argv[1]); const v = Object.keys(m).length ? m : window.ScoringView;
    const d = { verdict: "No-bid", fit_score: 0, mandatory: [], capability_gaps: [], criteria: [{ criterion: "POS", rating: "none", weight: ${weight} }, { criterion: "Reports", rating: "none", weight: ${weight} }] };
    console.log(JSON.stringify(v.reasons(d)) + v.section({ decision: d, criteria: d.criteria }));`, path.join(__dirname, "../web/scoring-view.js")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
};
assert.ok(!/of the marks\)/.test(say("null")) && /one of 2 things asked for/.test(say("null")), say("null").slice(0, 600));
assert.match(say(50), /50% of the marks/);
console.log("live_fixes_dec28_test: marks wording passed");

// Real AI run on live, 28 Dec: 72 became 25 without a word; internal words in the bid's tables
{
  const box = vm.createContext({ state: { fitCache: {}, activeProfileId: "7", username: "u" }, lsGet: () => null, lsSet: () => {}, Date });
  const at = app.indexOf('const AI_FIT_KEY'), to = app.indexOf("let _savedFitsFor");
  vm.runInContext(app.slice(at, to) + cut("function fitReplacedText(") + cut("function aiFitOf(") + cut("function contractValueText(") + cut("function checklistFlagText(")
    + "\nObject.assign(this, { saveAiFit, aiFitOf, mergeSavedFits, fitReplacedText, contractValueText, checklistFlagText });", box);
  box.saveAiFit("s:1", "7", { score: 72, reasons: ["a"] });
  assert.equal(box.aiFitOf("s:1").basis, undefined);
  for (const score of [25, 30]) {
    box.saveAiFit("s:1", "7", { basis: "bid", score, reasons: [] });
    assert.equal(box.aiFitOf("s:1").was, 72);
  }
  assert.match(box.fitReplacedText(30, 72), /AI fit check gave 72 before.*so 30 is now the score/);
  assert.equal(box.fitReplacedText(72, 72) + box.fitReplacedText(25, null), "");
  box.saveAiFit("s:2", "7", { basis: "bid", score: 40 });
  assert.equal(box.aiFitOf("s:2").was, null, "nothing said before");
  box.saveAiFit("s:3", "7", { score: 20, reasons: [], suggestions: [] });   // a bid check kept before "basis" was
  box.saveAiFit("s:3", "7", { basis: "bid", score: 25 });
  assert.equal(box.aiFitOf("s:3").was, null);
  const map = {};
  box.mergeSavedFits(map, [{ profile_id: "7", key: "s:9", score: 25, basis: "bid", was: 72, at: 5 }]);
  assert.deepEqual([map["7|s:9"].basis, map["7|s:9"].was], ["bid", 72]);
  assert.equal(box.contractValueText({ estimated: "NOT STATED", currency: "NOT STATED" }), "Not stated");
  assert.equal(box.contractValueText({ estimated: "£50,000", currency: "GBP" }), "£50,000 (GBP)");
  assert.equal(box.contractValueText(null), "Not stated");
  assert.equal(box.checklistFlagText("PLACEHOLDER_NEEDED"), "You supply this");
  console.log("live_fixes_dec28_test: score change and plain words passed");
}
