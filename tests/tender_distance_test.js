// "Within N miles" in Tender search (3 Dec 2026): measuring, labels, asking the server, and the screen wiring.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const D = require("../web/tender-distance.js");
const S = require("../web/search-cache.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js");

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
  assert.match(app, /row\._distance = TenderDistance\.evaluate[^]{0,200}state === "out"\) return false/);
  assert.match(app, /filters\.push\(\{ key: "distance", off: \{ distanceMiles: 0 \} \}\)/);
  assert.match(app, /keys\.includes\("distance"\)\) resetDistanceFilter\(\)/);
  assert.strictEqual((app.match(/resetDistanceFilter\(\);/g) || []).length >= 2, true, "clear all resets it");
  // the row model carries the badge and the title cell draws it (Phase 3 step 8)
  assert.match(app, /distance: row\._distance \? distanceBadgeModel\(row\) : null/);
  assert.match(app, /\+ distanceBadgeViewHtml\(m\.distance\)/);
  const html = read("index.html");
  for (const id of ["chipDistance", "popDistance", "rmDistanceFrom", "rmDistanceMiles", "rmDistanceStatus"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.indexOf("/tender-distance.js") < html.indexOf("/app.js?"), "loaded before app.js");
});

test("a distance limit hides unknown places and partly-in-range areas by default, and offers them back (R2.4)", () => {
  const html = read("index.html");
  assert.match(html, /<input type="checkbox" id="rmDistanceIncludeUnknown">/, "unknown places are not ticked in");
  assert.match(html, /<input type="checkbox" id="rmDistanceStrict" checked>/, "rough area matches are left out");
  assert.match(app, /distanceIncludeUnknown: false,\n  distanceStrict: true,/, "the page starts strict");
  assert.match(app, /state\.distanceIncludeUnknown = false;\n  state\.distanceStrict = true;/, "clearing the filter returns to strict");
  assert.match(app, /hidden\.unknown \+= 1/);
  assert.match(app, /hidden\.partly \+= 1/);
  assert.match(app, /data-relax-filter="distance-unknown"/);
  assert.match(app, /data-relax-filter="distance-partly"/);
  assert.match(app, /renderDistanceHiddenHint\(\);/, "the bar is drawn with the results");

  // the filter itself, run on three rows: one inside, one partly inside, one that nothing places
  const maldon = { lat: 51.7312, lon: 0.6773 };
  const where = { a: { points: [[51.7356, 0.4685, 0]] }, b: { points: [[51.23, 0.72, 45]], approx: true }, c: null };
  const keep = (strict, unknownIn) => Object.keys(where).filter((k) => {
    const ev = D.evaluate(where[k], maldon, 10);
    if (ev.state === "out") return false;
    if (!unknownIn && ev.state === "unknown") return false;
    return !(strict && ev.partly);
  });
  assert.deepStrictEqual(keep(true, false), ["a"], "the default keeps only what is known to be inside");
  assert.deepStrictEqual(keep(false, true), ["a", "b", "c"], "both boxes ticked back in gives the old list");
});

test("a notice naming only a whole region is partly in range, and its region names replace codes (re-test C1, E2)", () => {
  const origin = { lat: 51.60, lon: -0.19 }; // N3 2JX
  const southEast = { points: [[51.2, -0.7, 130, [50.57, -1.96, 52.2, 1.45]]], basis: "the notice names only South East England", approx: true, region: true };
  const ev = D.evaluate(southEast, origin, 50);
  assert.equal(ev.partly, true, "never 'about 35 mi'");
  assert.equal(D.label(ev), "Partly in range: the notice names only South East England");
  const eastKent = D.evaluate({ points: [[51.22, 1.2, 22]], basis: "region in the notice: East Kent", approx: true }, origin, 50);
  assert.equal(eastKent.state, "out", "Thanet is about 65 miles from N3");
  const london = D.evaluate({ points: [[51.51, -0.12, 25, [51.28, -0.51, 51.70, 0.34]]], basis: "the notice names only London", approx: true, region: true }, origin, 50);
  assert.equal(london.partly, false, "a region wholly inside the limit is simply in");
  const { itlName } = require("../web/itl-regions.js");
  assert.deepEqual(["UKJ4", "UKJ44", "UKH", "UKI53", "UKJ4 - Kent", "Essex"].map(itlName),
    ["Kent", "East Kent", "East of England", "Redbridge and Waltham Forest", "Kent", "Essex"]);
});
