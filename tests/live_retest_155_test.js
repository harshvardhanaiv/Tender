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
  assert.match(app, /const ownCo = tenderOwnCompanyId\(row\);\s*setBidProfile\(ownCo \|\| state\.activeProfileId\)/);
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

test("6.4: a pressed Retry / Pause shows at once and gives way to the server's answer", () => {
  const S = require("../web/search-status.js");
  const at = 1000;
  const err = { id: "fts", label: "Find a Tender", status: "error", message: "429", durationMs: 4000 };
  const run = { id: "cf", label: "Contracts Finder", status: "running", durationMs: 2000 };
  const ov = { fts: { status: "running", message: "Searching again…", from: "error", fromMs: 4000, at },
    cf: { status: "stopped", message: "Paused", from: "running", fromMs: 2000, at } };
  let r = S.withPortalOverrides([err, run], ov, at + 100);
  assert.deepEqual(r.list.map((p) => p.status), ["running", "stopped"]);
  assert.equal(r.list[0].message, "Searching again…");
  assert.deepEqual(r.done, []);
  // still running on the server with a longer time: the Pause stays shown
  r = S.withPortalOverrides([err, { ...run, durationMs: 9000 }], ov, at + 5000);
  assert.equal(r.list[1].status, "stopped");
  // the server caught up
  r = S.withPortalOverrides([{ ...err, status: "running" }, { ...run, status: "stopped" }], ov, at + 5000);
  assert.deepEqual(r.done.sort(), ["cf", "fts"]);
  // the retry failed again at once: same status, new duration, so the server's answer shows
  r = S.withPortalOverrides([{ ...err, durationMs: 300 }], { fts: ov.fts }, at + 2000);
  assert.equal(r.list[0].status, "error");
  assert.deepEqual(r.done, ["fts"]);
  // after 30 s the server's status shows whatever it is
  r = S.withPortalOverrides([err], { fts: ov.fts }, at + 30001);
  assert.equal(r.list[0].status, "error");
  // no overrides: the same list
  const list = [err];
  assert.equal(S.withPortalOverrides(list, {}, at).list, list);
  // the chip draws its new button: Pause while searching again, Resume when paused
  const m = S.portalSummaryModel(S.withPortalOverrides([err, run], ov, at).list, { live: true });
  assert.deepEqual(m.chips.map ? m.chips.map((c) => c.action).sort() : [], ["pause", "resume"]);
});

test("6.4: the three buttons mark the chip before the request and undo it when it fails", () => {
  for (const name of ["pausePortalSearch", "resumePortalSearch", "retryPortalSearch"]) {
    const f = cut(name);
    assert.ok(f.indexOf("markPortalChip(") < f.indexOf("await fetch("), name + " marks first");
    assert.match(f, /undo\(\);/, name + " undoes");
  }
  assert.match(cut("currentPortalList"), /SearchStatus\.withPortalOverrides\(list, state\._portalOverrides, Date\.now\(\)\)/);
  assert.match(cut("markPortalChip"), /job: state\.jobId/);
});

test("Bid stuck on 5/5: the finished draft is never drawn over by the progress view", () => {
  // the progress view refuses a finished task
  const drawn = [];
  const upd = new Function("$", "drawBidLabel", "showBidState", "bidProgressModel",
    cut("updateActiveModalProgress") + "return updateActiveModalProgress;")(() => null, () => {}, (m) => drawn.push(m), (t) => t.stage);
  upd({ status: "completed", stage: 5 });
  upd({ status: "failed", stage: 5 });
  assert.deepEqual(drawn, []);
  upd({ status: "running", stage: 3 });
  assert.deepEqual(drawn, [3]);
  // the timer stops itself, and is cleared as the draft arrives, not when the connection closes
  const run = cut("executeProposalTask");
  assert.match(run, /if \(task\.status !== "running"\) \{ clearInterval\(timerInterval\); return; \}/);
  const done = run.slice(run.indexOf('event.status === "complete"'));
  assert.ok(done.indexOf("clearInterval(timerInterval)") < done.indexOf("showProposalResultInModal(task)"));
});

test("Custom tender: no GET /api/tender/custom/... (a 404 in the Console on every re-run)", () => {
  // every request for a portal notice built from a row skips custom tenders
  const urls = app.match(/`\/api\/tender\/\$\{encodeURIComponent\(source\)\}[^`]*refresh=1`/g) || [];
  assert.equal(urls.length, 3, "the three re-reads of a notice");
  assert.equal((app.match(/if \(source && rid && source !== "custom"\)/g) || []).length, 3, "bid re-run, Summary re-run, analysis");
  assert.match(app, /GET \/api\/tender\/custom\/\.\.\. was a 404 on every re-run\n\s*if \(source && rid && source !== "custom"\)/);
  assert.match(cut("openSummaryModal"), /if \(source && rid && source !== "custom"\)/);
  assert.match(app, /if \(sourceVal !== "custom"\) fetch\(fetchUrl\)/);
});

test("Pipeline ✕ asks before removing a tender, and says what stays", async () => {
  const msgOf = new Function(cut("pipelineRemoveMessage") + "return pipelineRemoveMessage;")();
  assert.equal(msgOf({ title: "Fire Alarm Servicing" }),
    "Remove “Fire Alarm Servicing” from your pipeline? Its stage, notes and company here are removed. Its Summaries and bid drafts stay in History.");
  assert.match(msgOf({ title: "x".repeat(200) }), /^Remove “x{87}…” from/);
  assert.match(msgOf(null), /^Remove this tender from your pipeline\?/);
  // the answer decides
  const asked = [];
  const window = { showConfirm: async (m, t, o) => { asked.push([t, o.okText, o.cancelText]); return false; } };
  const confirmRemove = new Function("window", "state", cut("pipelineRemoveMessage") + cut("confirmPipelineRemove") + "return confirmPipelineRemove;")(
    window, { pipeline: { k: { title: "T" } } });
  assert.equal(await confirmRemove("k"), false);
  assert.deepEqual(asked, [["Remove from pipeline", "Remove", "Keep it"]]);
  // wired on tender cards only, and the removal waits for the answer
  assert.match(app, /querySelectorAll\("\.dash-card__remove:not\(\[data-unwatch\]\)"\)[\s\S]{0,200}if \(!\(await confirmPipelineRemove\(key\)\)\) return;\s*untrackTender\(key\);/);
  assert.doesNotMatch(app, /btn\.addEventListener\("click", \(\) => untrackTender\(btn\.dataset\.key\)\)/);
});

test("Grants ✕ asks before it stops tracking a grant", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const src = fs.readFileSync(path.join(__dirname, "..", "web", "grants-board.js"), "utf8");
  delete global.window.TFGrantsBoard;
  new Function("window", src)(global.window);
  const gb = global.window.TFGrantsBoard;
  assert.equal(gb.removeMessage({ name: "Innovate Pilot Fund" }),
    "Stop tracking “Innovate Pilot Fund”? Its stage and notes here are removed. You can save it again from Funding.");
  assert.match(gb.removeMessage(null), /^Stop tracking this grant\?/);
  assert.match(src, /if \(!\(await confirmRemove\(find\(label\)\)\)\) return;\s*try \{\s*const resp = await fetch\("\/api\/funding\/save"/);
  assert.match(src, /"Stop tracking grant", \{ okText: "Stop tracking", cancelText: "Keep it", danger: true \}/);
});

test("Find a Tender 6.1–6.3/6.5: still-reading and 429 messages, and Retry tooltips that agree with them", () => {
  const S = require("../web/search-status.js");
  const L = "Find a Tender";
  const reading = " It is still reading and adds what it finds here in the next 3 minutes; press Retry only if nothing arrives";
  const tip = (r) => {
    const html = S.portalSummaryHtml(S.portalSummaryModel(S.portalList({ portal_results: { find_tender: { label: L, ...r } } }), { open: true }));
    const b = (html.match(/<button[^>]*data-portal-action="retry"[^>]*>/) || [""])[0];
    return { tip: (b.match(/title="([^"]*)"/) || [])[1], html };
  };
  const READ = `${L} is still reading and adds what it finds here by itself. Press Retry only if nothing arrives in a few minutes.`;
  const WAIT = `${L} is limiting requests (HTTP 429). Wait a minute before you press Retry, or it refuses again.`;
  let r = tip({ status: "timeout", message: `${L} did not respond in time (waited 30 s).${reading}` });
  assert.equal(r.tip, READ);
  assert.match(r.html, /still reading and adds what it finds here in the next 3 minutes; press Retry only if nothing arrives/);
  r = tip({ status: "ok", count: 40, partial: true, message: `${L} results are from 14:05 (${L} did not respond in time just now).${reading}` });
  assert.equal(r.tip, READ);
  assert.doesNotMatch(r.html, /Retry this portal to refresh them/);
  assert.equal(tip({ status: "error", message: `${L} is rate-limiting requests (HTTP 429). Try again in a minute.` }).tip, WAIT);
  // a 429 that ran out the time says "press Retry only if nothing arrives": the tooltip no longer tells them to press it
  assert.equal(tip({ status: "timeout", message: `${L} is limiting requests from this server (HTTP 429), so it could not answer in time (waited 30 s).${reading}` }).tip, READ);
});

test("Bid busy counter: back to Starting… with the seconds now, not the ones from when the fit check began", () => {
  assert.match(app, /b\.textContent = _busyText\[i\]\.startsWith\("⏳ Starting…"\)\s*\? `⏳ Starting… \$\{Math\.floor\(\(Date\.now\(\) - _busyStart\) \/ 1000\)\} s` : _busyText\[i\];/);
  assert.doesNotMatch(app, /b\.disabled = _busyDisabled\[i\]; b\.textContent = _busyText\[i\]; \}\);/);
});

test("7.5 phone width: Escape closes the full-screen details when the side details panel lies over it", () => {
  const src = cut("expandModalOnTop");
  const mk = (kids = []) => ({ kids, contains(x) { return x === this || this.kids.some((k) => k === x || (k.contains && k.contains(x))); } });
  const hitIn = (hit, extra) => {
    const inner = mk(); const modal = mk([inner]);
    Object.assign(modal, { classList: { contains: () => false }, querySelector: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) }) });
    const side = mk([extra || {}]);
    const $ = (id) => (id === "expandModal" ? modal : id === "detailsPanel" ? side : null);
    const document = { elementFromPoint: () => (hit === "inner" ? inner : hit === "side" ? side.kids[0] : hit) };
    return new Function("$", "document", src + "return expandModalOnTop();")($, document);
  };
  assert.equal(hitIn("inner"), true);
  assert.equal(hitIn("side"), true);          // 390 px: the side panel (z-index 1200) over it
  assert.equal(hitIn({ id: "bidModal" }), false);   // Bid response on top: Escape leaves both
});

test("7.5 Back: a page address that lands after the 0.4 s wait takes over the layer entry", () => {
  assert.match(app, /const prevPush = history\.pushState;\s*history\.pushState = function \(st, title, url\) \{/);
  assert.match(app, /if \(other && ours\(cur\) && !ours\(st\) && \(st == null \|\| typeof st === "object"\) && depthOf\(openNow\(\)\) >= cur\.tfLayers\) \{\s*prevReplace\.call\(history, plain\(cur\), ""\);\s*st = \{ \.\.\.\(st \|\| \{\}\), tfLayers: cur\.tfLayers, tfAddr: true \};/);
  // installed in start(), before shell.js binds history.pushState at its own start
  const s = app.indexOf("function startLayerHistory()");
  assert.ok(app.indexOf("const prevPush = history.pushState;", s) > s);
});

test("Scoring note: only a Summary without scoring_criteria (made before 10 Dec) is told it is old", () => {
  const f = new Function(cut("summaryScoringEmptyNote") + "return summaryScoringEmptyNote;")();
  assert.match(f({ scoring_criteria: [] }), /^The documents read give no scoring weights\./);
  assert.doesNotMatch(f({ scoring_criteria: [] }), /before 10 Dec/);
  assert.match(f({ overview: "old" }), /Summaries made before 10 Dec/);
  assert.match(f(null), /Summaries made before 10 Dec/);
  assert.match(cut("summaryScoringModel"), /emptyNote: summaryScoringEmptyNote\(s\),/);
});

test("Bid finished: Re-run replaces Generate without a reload", () => {
  const f = cut("showProposalResultInModal");
  assert.match(f, /if \(task\.proposal\) btnRun\.classList\.add\("hidden"\);/);
  assert.match(f, /btnReRun\.classList\.remove\("hidden"\);\s*btnReRun\.onclick = \(\) => runBidAssistant\(true\);/);
});

test("Address: a kept tender link is put back only while that tender is open", () => {
  const m = app.match(/\n  function tenderFreeAddress\(addr\) \{[\s\S]*?\n  \}\n/);
  assert.ok(m, "tenderFreeAddress exists");
  const run = (addr, row, shown, activeKey) => {
    const window = { _detailRow: row };
    const panel = { classList: { contains: (c) => c === "hidden" && !shown }, getBoundingClientRect: () => ({ width: shown ? 400 : 0 }) };
    const document = { getElementById: (id) => (id === "detailsPanel" ? panel : null) };
    const location = { origin: "http://x" };
    const state = { activeKey: activeKey === undefined && row ? `${row.source}:${row.resource_id}` : activeKey || null };
    return new Function("window", "document", "location", "state", m[0] + "return tenderFreeAddress(" + JSON.stringify(addr) + ");")(window, document, location, state);
  };
  const link = "/?source=procontract&id=DN238524";
  // Pipeline closes while the old tender is still drawn and the new one is loading
  assert.equal(run(link, { source: "procontract", resource_id: "DN238524" }, true, "etenders_ie:9585449"), "/");
  // opened from Pipeline: another tender is open
  assert.equal(run(link, { source: "etenders_ie", resource_id: "9585449" }, true), "/");
  // nothing open
  assert.equal(run(link, { source: "procontract", resource_id: "DN238524" }, false), "/");
  // the same tender still open: kept
  assert.equal(run(link, { source: "procontract", resource_id: "DN238524" }, true), link);
  // the search part stays
  assert.equal(run("/?q=cleaning&source=procontract&id=DN238524&title=Window#x", null, false), "/?q=cleaning#x");
  assert.equal(run("/?q=cleaning", null, false), "/?q=cleaning");
  assert.match(app, /const homeAddress = \(\) => tenderFreeAddress\(searchAddress \|\| "\/"\);/);
});

test("Address: opening another tender on the search page drops the old tender link", () => {
  const f = cut("dropOtherTenderAddress");
  const run = (path, search, source, rid) => {
    let wrote = null;
    const location = { pathname: path, search, hash: "" };
    const history = { state: { tfLayers: 1 }, replaceState: (st, t, u) => { wrote = [st, u]; } };
    new Function("location", "history", f + "dropOtherTenderAddress(" + JSON.stringify(source) + "," + JSON.stringify(rid) + ");")(location, history);
    return wrote;
  };
  assert.deepEqual(run("/", "?q=clean&source=procontract&id=DN238524", "etenders_ie", "9585449"), [{ tfLayers: 1 }, "/?q=clean"]);
  assert.equal(run("/", "?source=procontract&id=DN238524", "procontract", "DN238524"), null);
  assert.equal(run("/pipeline", "", "etenders_ie", "9585449"), null);
  assert.equal(run("/", "?q=clean", "etenders_ie", "9585449"), null);
  assert.match(cut("loadDetails"), /state\.activeKey = key;\s*dropOtherTenderAddress\(source, rid\);/);
});

test("v6 S13/T4: a tender's own company (saved, else Pipeline card) is never overwritten by the search bar's company", () => {
  const profiles = [{ id: 1, name: "Solitaire" }, { id: 2, name: "KML" }];
  const mk = (saved, pipeCo) => {
    const state = { companyProfiles: profiles, userPrefs: { tf_bid_profiles: JSON.stringify(saved) }, pipeline: { "custom:1": { company: pipeCo } } };
    const lsGet = () => "";
    const rowKey = (r) => r.key;
    return new Function("state", "lsGet", "rowKey", 'const BID_PROFILE_PREF = "tf_bid_profiles";' + cut("bidProfileMap") + cut("rememberedBidProfile") + cut("pipelineCompanyId") + cut("tenderOwnCompanyId") + "return tenderOwnCompanyId;")(state, lsGet, rowKey);
  };
  const row = { key: "custom:1" };
  assert.equal(mk({}, "KML")(row), "2", "Pipeline-only company counts as the tender's own");
  assert.equal(mk({ "custom:1": "1" }, "KML")(row), "1", "saved choice wins");
  assert.equal(mk({}, "")(row), "", "no company of its own");
  assert.match(app, /const tenderOwns = \(sel\) => \(sel && sel\.id === "bidCompanyProfileSelect" && _bidRow && tenderOwnCompanyId\(_bidRow\)\)/);
  assert.match(app, /setBidProfile\(ownCo \|\| state\.activeProfileId\)/);
});

test("v6 S13: Generate stops and resets step 1 when it disagrees with the tender header's company", () => {
  assert.match(app, /want && have && want !== have[\s\S]{0,200}setBidProfile\(want\);[\s\S]{0,300}return;/);
});

test("v6 N1: an off the user never clicked is not a saved choice for steps 2 and 3", () => {
  const mk = (saved) => {
    const state = { userPrefs: { tf_bid_step_checks: JSON.stringify(saved) } };
    return new Function("state", "lsGet", cut("bidStepSavedObj") + cut("bidStepUserChose") + cut("bidStepSavedPref") + "return bidStepSavedPref;")(state, () => null);
  };
  assert.equal(mk({ 2: false, 3: false })(2), undefined, "legacy off, never clicked");
  assert.equal(mk({ 2: false, 3: false })(3), undefined);
  assert.equal(mk({ 2: false, 3: true, u: [2] })(2), false, "user switched it off");
  assert.equal(mk({ 2: false, 3: true, u: [2] })(3), true);
  assert.equal(mk({ 4: false })(4), false, "other steps unchanged");
  assert.match(app, /states\.u = \[\.\.\.chose\]/);
  assert.match(app, /const pref = bidStepSavedPref\(i\);/);
});

test("v6 N4: the saved draft no longer scrolls the page, and paid buttons ignore clicks just after it appears", () => {
  const m = app.match(/proposals\/latest[\s\S]{0,1800}?\n    \}\)/);
  assert.ok(m && !/scrollIntoView/.test(m[0]), "no scrollIntoView in the draft restore");
  assert.match(app, /window\._bidDraftShownAt = Date\.now\(\);\s*showProposalResultInModal/);
  assert.match(app, /Date\.now\(\) - window\._bidDraftShownAt > 900/);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log("ok   " + n); } catch (e) { failed++; console.log("FAIL " + n + "\n     " + e.message); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
