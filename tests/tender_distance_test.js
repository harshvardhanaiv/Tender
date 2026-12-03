// "Within N miles" in Tender search (3 Dec 2026): measuring, labels, asking the server, and the screen wiring.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const D = require("../web/tender-distance.js");
const S = require("../web/search-cache.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const app = read("app.js");

const maldon = { lat: 51.7312, lon: 0.6773 };

test("a near point is in, a far one out, and an area reaches beyond its centre", () => {
  const chelmsford = { points: [[51.7356, 0.4685, 0]], basis: "postcode CM1 1AA", approx: false };
  const leeds = { points: [[53.8, -1.55, 0]], basis: "buyer's area", approx: true };
  assert.strictEqual(D.evaluate(chelmsford, maldon, 30).state, "in");
  assert.strictEqual(D.evaluate(chelmsford, maldon, 30).miles, 9);
  assert.strictEqual(D.evaluate(leeds, maldon, 30).state, "out");
  const kent = { points: [[51.23, 0.72, 45]], approx: true };
  assert.strictEqual(D.evaluate(kent, maldon, 10).state, "in", "Kent's centre is 35 miles off but the county reaches nearer");
  assert.strictEqual(D.label(D.evaluate(kent, maldon, 10)), "Partly in range: centre 35 mi");
  assert.strictEqual(D.evaluate({ points: [[53.8, -1.55, 0], [51.7356, 0.4685, 0]] }, maldon, 30).state, "in", "any named place will do");
});

test("a notice nothing places is unknown, never out", () => {
  for (const where of [null, undefined, {}, { points: [] }]) assert.strictEqual(D.evaluate(where, maldon, 10).state, "unknown");
  assert.strictEqual(D.label({ state: "unknown" }), "Distance unknown");
  assert.strictEqual(D.label({ state: "in", miles: 12, approx: true, basis: "buyer's area" }), "about 12 mi (buyer's area)");
  assert.strictEqual(D.label({ state: "in", miles: 0, approx: false, basis: "" }), "under 1 mi");
});

test("each row is asked about once, in batches, and a failed request is not recorded as unknown", async () => {
  const asked = [];
  let fail = false;
  let drawn = 0;
  const locator = D.createLocator(async (rows) => {
    if (fail) throw new Error("offline");
    asked.push(rows.length);
    return Object.fromEntries(rows.map((r) => [r.key, { points: [[51, 0, 0]] }]));
  }, () => { drawn += 1; }, 0);
  const rows = Array.from({ length: 450 }, (_, i) => ({ source: "find_tender", resource_id: String(i) }));
  const tick = () => new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(locator.want(rows), true);
  assert.strictEqual(locator.want(rows), false, "one request at a time");
  await tick();
  locator.want(rows);
  await tick();
  assert.deepStrictEqual(asked, [400, 50]);
  assert.strictEqual(locator.want(rows), false, "nothing left to ask");
  assert.strictEqual(drawn, 2);
  fail = true;
  const more = [{ source: "pcs", resource_id: "x" }];
  locator.want(more);
  await tick();
  assert.strictEqual(locator.asked(more[0]), false);
  assert.strictEqual(drawn, 2, "a failure does not redraw, which would ask again in a loop");
});

test("the hidden-by-filters message names the distance limit and offers to remove it", () => {
  const said = S.hiddenMessage({ total: 6, noValue: 0, filters: [{ key: "distance", count: 6 }] }, false);
  assert.match(said.msg, /distance limit/);
  assert.deepStrictEqual(said.actions, [{ key: "distance", label: "Remove the distance limit (6)" }]);
});

test("the search screen filters, labels, relaxes and clears by distance", () => {
  assert.match(app, /row\._distance = TenderDistance\.evaluate[^]{0,200}state !== "out"/);
  assert.match(app, /filters\.push\(\{ key: "distance", off: \{ distanceMiles: 0 \} \}\)/);
  assert.match(app, /keys\.includes\("distance"\)\) resetDistanceFilter\(\)/);
  assert.strictEqual((app.match(/resetDistanceFilter\(\);/g) || []).length >= 2, true, "clear all resets it");
  assert.match(app, /querySelector\("\.col-title"\)\?\.insertAdjacentHTML\("beforeend", distanceBadgeHtml\(row\)\)/);
  const html = read("index.html");
  for (const id of ["chipDistance", "popDistance", "rmDistanceFrom", "rmDistanceMiles", "rmDistanceStatus"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.indexOf("/tender-distance.js") < html.indexOf("/app.js?"), "loaded before app.js");
});
