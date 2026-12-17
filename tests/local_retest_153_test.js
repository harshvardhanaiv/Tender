"use strict";
/* Run: node tests/local_retest_153_test.js
   Local re-test of PR #153 (17 Dec): keywords typed without commas, Escape on Team and the dates dialog, the reasons on
   unticked bid documents, the deadline note on the same day, a removed upload kept out of the Bid response list,
   and the Retry tip when Find a Tender limits requests. */
const assert = require("node:assert/strict");
const C = require("../web/search-cache.js");
global.window = {};
const shell = require("../web/shell.js");
const S = require("../web/search-status.js");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

const tests = [];
const test = (n, f) => tests.push([n, f]);
const COUNTIES = ["Essex", "Kent", "Suffolk", "Clare", "Tyne and Wear", "North Yorkshire", "Yorkshire"];
const cut = (name) => {
  const m = app.match(new RegExp("function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n"));
  assert.ok(m, name + " exists");
  return m[0];
};

test("2.1, 2.2, 2.5: filler words and county names are found without commas", () => {
  assert.deepEqual(C.tidyQuery("cleaning include schools", COUNTIES), { text: "cleaning schools", fillers: ["include"], places: [], counties: [] });
  const p = C.tidyQuery("cleaning essex kent suffolk", COUNTIES);
  assert.equal(p.text, "cleaning");
  assert.deepEqual(p.counties, ["Essex", "Kent", "Suffolk"]);
  assert.deepEqual(C.tidyQuery("cleaning tyne and wear", COUNTIES).counties, ["Tyne and Wear"]);
  assert.equal(C.tidyQuery("cleaning in north yorkshire", COUNTIES).text, "cleaning");
  assert.deepEqual(C.tidyQuery("cleaning in north yorkshire", COUNTIES).counties, ["North Yorkshire"], "the longest name wins");
});

test("2.x: phrases stay whole, ambiguous names stay keywords, and Search it as words is kept", () => {
  for (const q of ["window cleaning", "health and safety", "supply of energy", "clare house school", "cleaning clare", "kent cleaning services"]) {
    assert.equal(C.tidyQuery(q, COUNTIES).text, q, q);
  }
  assert.equal(C.tidyQuery("cleaning essex kent suffolk", COUNTIES, ["essex kent suffolk"]).text, "cleaning essex kent suffolk");
  assert.equal(C.tidyQuery("cleaning include schools", COUNTIES, ["include"]).text, "cleaning include schools");
  assert.equal(C.tidyQuery("essex", COUNTIES).text, "essex", "nothing left: unchanged");
});

test("2.2: the note says 'look like places' for several", () => {
  const view = new Function("esc", cut("tidyNoteViewHtml") + "; return tidyNoteViewHtml;")((x) => String(x));
  const many = view({ fillers: "", places: "“essex kent suffolk”", inFilter: false, manyPlaces: true });
  assert.match(many, /look like places, so they were not searched as keywords/);
  assert.match(view({ fillers: "", places: "“kent”", inFilter: true }), /is already in your County filter, so it was not searched as a keyword/);
  assert.match(view({ fillers: "“include”, “etc”", places: "", manyFillers: true }), /filler words rather than keywords/);
});

test("1.2: something left open under a full-screen page does not count as open over it", () => {
  const el = (id, cls = []) => {
    const o = { id, hidden: false, classList: { contains: (c) => cls.includes(c) }, closest: () => null,
      getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 }) };
    o.contains = (x) => x === o;
    return o;
  };
  const page = el("teamModal");
  const behind = el("scopeDropdownPanel");
  const doc = (hit) => ({ activeElement: null, getElementById: (id) => (id === "teamModal" ? page : null),
    querySelectorAll: () => [page, behind], elementFromPoint: () => hit });
  assert.equal(shell.escapeKeepsPage(doc(page)), true, "the list behind the page is hidden by it: Escape keeps the page");
  assert.equal(shell.escapeKeepsPage(doc(behind)), false, "a list on top closes");
  assert.match(read("web/team.js"), /function onKey\(e\) \{ if \(e\.key === "Escape" && !\(ov && ov\.classList\.contains\("tm-page"\)\)\) close\(\); \}/);
});

test("1.4: the dates dialog closes on Escape", () => {
  assert.match(cut("openDocDatesModal"), /e\.key === "Escape"[\s\S]{0,80}closeModal\(\)/);
});

test("7.1, 7.2: an unticked box says why at once; an expired document from the last bid is left out", () => {
  const ctx = {};
  new Function("ctx", cut("bidDocsToTick") + "; ctx.f = bidDocsToTick;")(ctx);
  const today = new Date(2026, 11, 17);
  const docs = [{ id: 1 }, { id: 2, expiry_date: "2026-06-30" }, { id: 3, expiry_date: "2028-01-01" }];
  assert.deepEqual([...ctx.f(docs, new Set(["1", "2"]), today)], ["1"]);
  const why = new Function("formatDocDate", cut("bidDocWhyOut") + "; return bidDocWhyOut;")((d) => d);
  assert.match(why(docs[1], true, today), /^Left out: expired on 2026-06-30/);
  assert.match(why(docs[2], false, today), /you unticked it/);
  assert.match(cut("redrawBidUserDocs"), /touched\.add/);
  assert.match(app, /saveSelectedBidDocIds\(\);\n\s*redrawBidUserDocs\(checklist, box\.dataset\.id\);/);
});

test("8.4: the same day at another time is not a different deadline", () => {
  const f = new Function("parseDate", cut("deadlineOtherDay") + "; return deadlineOtherDay;")(() => null);
  assert.equal(f("2027-02-26 23:59", "2027-02-26 12:00"), false);
  assert.equal(f("2027-01-30", "2027-01-16 12:00"), true);
});

test("8.3: a date the user chose is not replaced by an older saved reading", () => {
  assert.match(cut("applyKeptDeadline"), /dl\.source !== "user" && \(row\.deadline_source === "user"/);
  assert.match(read("server.py"), /current_for_saved\(get_db_connection, username, source, resource_id, _saved\)/);
});

test("12.3: a file removed on one tab is kept out of the Bid response list", () => {
  assert.match(cut("forgetKeptFile"), /setRemovedBidFile\(key, filename, true\)/);
  assert.match(cut("loadBidUploadsFromServer"), /!removed\.has\(f\.filename\)/);
});

test("11: Retry on a rate-limited portal says to wait", () => {
  const html = S.liveHtml([{ id: "find_tender", label: "Find a Tender", status: "ok", partial: true, count: 20,
    message: "results page 2 failed: Find a Tender is rate-limiting requests (HTTP 429)." }], (x) => String(x));
  assert.match(html, /data-portal-action="retry"[^>]*title="Find a Tender is limiting requests \(HTTP 429\)\. Wait a minute before you press Retry/);
  assert.doesNotMatch(S.liveHtml([{ id: "x", label: "X", status: "error", message: "timed out" }], (x) => String(x)), /Wait a minute/);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log("ok -", n); } catch (e) { failed++; console.log("FAIL -", n, "\n ", e.message); }
  }
  if (failed) process.exit(1);
})();
