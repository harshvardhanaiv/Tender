"use strict";
/* Run: node tests/search_term_limit_test.js
   Up to five comma searches at once, and a chip per portal from the moment Search is pressed. */
const assert = require("node:assert/strict");
const path = require("node:path");
const C = require(path.join(__dirname, "..", "web", "search-cache.js"));
const S = require(path.join(__dirname, "..", "web", "search-status.js"));

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("five terms fit and are left as typed", () => {
  const q = "roofing, scaffolding,  cladding , gutters, fascias, ";
  assert.deepEqual(C.capQuery(q), { text: q, dropped: [] });
  assert.equal(C.countTerms(q), 5);
});

test("a sixth term is removed and named", () => {
  const out = C.capQuery("a1, b2; c3, d4, e5, f6, g7");
  assert.equal(out.text, "a1, b2, c3, d4, e5");
  assert.deepEqual(out.dropped, ["f6", "g7"]);
});

test("repeats and empty entries do not use up the five", () => {
  assert.deepEqual(C.capQuery("roof, Roof,, b2, c3, d4, e5").dropped, []);
});

test("a field prefix stays and does not count as part of the first term", () => {
  const out = C.capQuery("buyer: Essex, b2, c3, d4, e5, f6");
  assert.equal(out.text, "buyer: Essex, b2, c3, d4, e5");
});

test("a starting search lists every portal as searching, each as a chip", () => {
  const list = S.startingList(["find_tender", "pcs"], (id) => id.toUpperCase());
  assert.equal(S.progress(list).waiting.length, 2);
  const html = S.liveHtml(list);
  assert.equal((html.match(/portal-summary__chip--running/g) || []).length, 2);
  assert.ok(html.includes("FIND_TENDER") && html.includes("searching…") && !html.includes("Retry"), html);
});

test("while the search runs a portal that answered shows its count and a failed one offers Retry", () => {
  const html = S.liveHtml(S.portalList({ portal_results: { contracts_finder: { status: "ok", count: 8 }, pcs: { status: "timeout", count: 0 } } }));
  assert.ok(html.includes("portal-summary__chip--ok") && html.includes('data-portal-action="retry" data-portal="pcs"'), html);
  assert.equal(S.liveHtml([]), "");
});

let failed = 0;
for (const [n, f] of tests) {
  try { f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
}
console.log(`\n${tests.length - failed} of ${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
