"use strict";
/* Run: node tests/tf_r1_test.js
   TF-R1 on the page: a notice the county filter placed by its buyer (Kent County Council) is not hidden as "no location
   stated"; a live copy with no place keeps the place already known; a Find a Tender notice saved under its OCDS id and
   received live under its notice number is one row with one portal name. Real code is cut out of web/*.js. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const WEB = path.join(__dirname, "..", "web");
const read = (n) => fs.readFileSync(path.join(WEB, n), "utf8").replace(/\r\n/g, "\n");
const lines = require("../frontend/joined-files.cjs").readJoined("app.js").split("\n");
function cutFunction(name) {
  const start = lines.findIndex((l) => new RegExp(`^function ${name}\\(`).test(l));
  assert.ok(start >= 0, `app.js has no function ${name}()`);
  let end = start;
  while (!/^\}\s*;?\s*$/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const tests = [];
const test = (n, f) => tests.push([n, f]);

const win = {};
const ctx = { window: win, console };
vm.createContext(ctx);
vm.runInContext(read("uk_counties.js"), ctx);
vm.runInContext(read("search-cache.js"), ctx);
const SearchCache = win.SearchCache || ctx.SearchCache;
const SELECTED = ["Essex", "Kent", "Suffolk"];
const greenParkLive = {
  source: "find_tender", resource_id: "115110-2026", title: "Green Park Community Primary School Boiler Replacement",
  contracting_authority: "Kent County Council", location: "Location not specified", source_label: "Find a Tender (UK)",
  detail_url: "https://www.find-tender.service.gov.uk/Notice/115110-2026",
  place: { at: [], wide: true, own: ["Kent"], public: true, buyer: [] },
};
const greenParkSaved = {
  source: "find_tender", resource_id: "ocds-h6vhtk-0612ab", title: greenParkLive.title, contracting_authority: "Kent County Council",
  location: "County Hall, Maidstone, UK-J4", source_label: "Find a Tender",
  detail_url: "https://www.find-tender.service.gov.uk/Notice/115110-2026",
  place: { at: ["Kent"], wide: false, own: ["Kent"], public: true, buyer: [] },
};

test("'Location not specified' and 'UK - United Kingdom' name no place, as on the server", () => {
  for (const loc of ["", "Location not specified", "UK - United Kingdom", "United Kingdom", "n/a", "Location not specified; UK"]) {
    assert.equal(win.isLocationUnstated({ location: loc }), true, loc);
  }
  for (const loc of ["County Hall, Maidstone, UK-J4", "UKJ4 - Kent", "Location not specified; UKJ4 - Kent"]) {
    assert.equal(win.isLocationUnstated({ location: loc }), false, loc);
  }
});

test("a notice placed by its buyer is not hidden as 'no location stated'; a Norfolk council is not placed", () => {
  assert.equal(win.placedByBuyer(greenParkLive, SELECTED), true);
  assert.equal(win.matchRowToCounties({ ...greenParkLive }, SELECTED), true);
  const norfolk = { ...greenParkLive, place: { at: [], wide: true, own: ["Norfolk"], public: true, buyer: [] } };
  assert.equal(win.placedByBuyer(norfolk, SELECTED), false);
  const nobody = { ...greenParkLive, contracting_authority: "A Trust", place: { at: [], wide: true, own: [], public: false, buyer: [] } };
  assert.equal(win.placedByBuyer(nobody, SELECTED), false);
  assert.equal(win.placedByBuyer({ ...nobody, place: { ...nobody.place, buyer: ["Kent"] } }, SELECTED), true, "buyer's address");
  // a buyer named for the county that is not a council ("Kent Procurement Partnership") places the notice too
  assert.equal(win.placedByBuyer({ ...nobody, place: { ...nobody.place, own: ["Kent"] } }, SELECTED), true, "buyer named for Kent");
  // the page's filter: the hide rule keeps the buyer-placed row and still hides a row placed by nothing
  const src = lines.join("\n");
  assert.match(src, /placedByBuyer\(row, counties\)\)\n\s*\|\| \(!row\.location_not_stated/);
});

test("a notice from a Scottish portal or buyer is out of a Kent search, not 'no location'", () => {
  const pcs = { source: "pcs", title: "Boiler works", contracting_authority: "Highland Council", location: "" };
  assert.equal(win.matchRowToCounties({ ...pcs }, SELECTED), false);
  assert.equal(win.matchRowToCounties({ ...pcs }, ["Highland", "Kent"]), true, "a Scottish county selected keeps it");
  const museum = { source: "find_tender", title: "Heating", contracting_authority: "National Museums Scotland", location: "" };
  assert.equal(win.matchRowToCounties({ ...museum }, SELECTED), false);
  const nhsps = { source: "contracts_finder", title: "Boilers", contracting_authority: "NHS Property Services Limited", location: "" };
  const kept = { ...nhsps };
  assert.equal(win.matchRowToCounties(kept, SELECTED), true);
  assert.equal(kept.location_not_stated, true, "a national buyer with no place is still 'no location stated'");
});

test("the saved OCDS copy and the live notice-number copy are one row", () => {
  assert.equal(SearchCache.rowIdentity(greenParkLive), "find_tender:115110-2026");
  assert.equal(SearchCache.rowIdentity(greenParkSaved), "find_tender:115110-2026");
  assert.equal(SearchCache.rowIdentity({ source: "pcs", resource_id: "MAY123" }), "MAY123");
});

test("a live copy with no place keeps the place already on screen", () => {
  const c = { SearchCache, isLocationUnstated: win.isLocationUnstated };
  vm.createContext(c);
  vm.runInContext(cutFunction("keepKnownPlaces"), c);
  const [kept] = c.keepKnownPlaces([{ ...greenParkLive, location_not_stated: true }], [greenParkSaved]);
  assert.equal(kept.location, "County Hall, Maidstone, UK-J4");
  assert.deepEqual(kept.place.at, ["Kent"]);
  assert.equal(kept.location_not_stated, false);
  const stated = { ...greenParkLive, location: "UKJ44 - East Kent" };
  assert.equal(c.keepKnownPlaces([stated], [greenParkSaved])[0], stated, "a stated live place is left alone");
  const other = { ...greenParkLive, resource_id: "999999-2026", detail_url: "" };
  assert.equal(c.keepKnownPlaces([other], [greenParkSaved])[0], other, "another notice is left alone");
});

test("one portal name per portal, however old the row", () => {
  const c = { SOURCES_LABEL: { find_tender: "Find a Tender (UK)" }, SOURCE_FROM_URL: [], state: {} };
  vm.createContext(c);
  vm.runInContext(cutFunction("normalizeRow"), c);
  assert.equal(c.normalizeRow(greenParkSaved).source_label, "Find a Tender (UK)");
  assert.equal(c.normalizeRow({ source: "somewhere_new", source_label: "Somewhere" }).source_label, "Somewhere");
  assert.match(lines.join("\n"), /state\.rows = hit\.rows\.map\(normalizeRow\);/, "saved results shown at once are named the same way");
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log("ok   ", name); } catch (e) { failed += 1; console.error("FAIL ", name, "\n", e); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  if (failed) process.exit(1);
})();
