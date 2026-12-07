// Client feedback, 7 Dec: export the results list with the actual link to each tender.
// Run: node tests/results_export_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
function fn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
}
const location = { origin: "https://tender.civenta.co.uk" };
const csv = new Function("location", `${fn("noticeLinkOf")}\n${fn("exportCell")}\n${fn("resultsExportCsv")}; return resultsExportCsv;`)(location);

const out = csv([
  { title: 'Boiler "A"', contracting_authority: "Kent CC", source_label: "Find a Tender (UK)", detail_url: "https://www.find-tender.service.gov.uk/Notice/071856-2026" },
  { title: "=SUM(1)", contracting_authority: "-Buyer", source: "custom", url: "" },
  { title: "Ours", detail_url: "https://tender.civenta.co.uk/?tender=1" },
]);
const lines = out.replace(/^﻿/, "").split("\r\n");
assert.equal(lines.length, 4);
assert.ok(lines[0].endsWith('"Link to the notice"'));
assert.ok(lines[1].startsWith('"=HYPERLINK(""https://www.find-tender.service.gov.uk/Notice/071856-2026"",""Boiler \'\'A\'\'"")"'), lines[1]);
assert.ok(lines[1].endsWith('"https://www.find-tender.service.gov.uk/Notice/071856-2026"'), "the link is written out in full");
assert.ok(lines[2].startsWith(`"'=SUM(1)","'-Buyer"`), "a title or buyer is never read as a formula");
assert.ok(lines[3].endsWith(',""'), "a link back into the app is not a link to the notice");
assert.ok(html.includes('id="btnExportResults"') && html.includes('data-export="starred"'));
console.log("results_export_test: passed");
