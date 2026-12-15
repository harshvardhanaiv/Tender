// Client report, 5 Dec: the minimum value filter, changing company, and the tabs of a custom tender.
// Run: node tests/client_report_5dec_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");

function fn(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
}

const parseValueNum = new Function(`${fn("parseValueNum")}; return parseValueNum;`)();
const value = (v) => parseValueNum({ estimated_value_eur: v });
assert.equal(value("£1,000"), 1000);
assert.equal(value("250000 GBP"), 250000);
assert.equal(value("£1,000 - £5,000"), 1000, "a range is its first amount, not both run together");
assert.equal(value("£1.5m"), 1500000);
assert.equal(value("1.5e+06 GBP"), 1500000, "a saved notice's value written as a float");
assert.equal(value("200 000.00 GBP"), 200000, "Scotland's spaces between thousands");
assert.equal(value("250000GBP"), 250000, "a currency code straight after the number");
for (const none of ["", "-", "0", "£1", "Not stated"]) assert.equal(value(none), -1, `${none} is no value`);

// the search bar's minimum offers the small amounts (the hidden sidebar's copy of the picker went on 15 Dec 2026)
const rmMin = html.slice(html.indexOf('id="rmValueMin"'), html.indexOf("</select>", html.indexOf('id="rmValueMin"')));
assert.ok(rmMin.includes('<option value="1000">'), "£1,000 is a minimum");
assert.ok(!html.includes('id="valueMin"') && !html.includes('id="valueMax"'), "only one value picker");
assert.ok(html.includes('id="rmValueError"') && !html.includes("5,000,000+"), "the maximum is a maximum");

assert.ok(app.includes('addEventListener("change", (e) => changeSearchCompany(e.target.value))'), "the search bar asks before clearing");
assert.ok(!/function resetAllFilters\(\) \{[\s\S]{0,4000}state\.activeProfileId = "";\n  if \(\$\("fitProfileSelect"\)\)/.test(app), "Clear all keeps the company");
for (const opener of ["openSummaryModal(row)", "openAnalyseModal(row)", "openBidModal(row)", "openDeepModal(row)"]) {
  assert.ok(app.includes(`${opener};`), `a tender page tab opens its own tender: ${opener}`);
}
assert.ok(app.includes("Press Stop Generation before changing the company"));

console.log("client_report_5dec_test: passed");
