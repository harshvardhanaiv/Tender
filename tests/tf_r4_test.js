// TF-R4 (Client Feedback Fix Plan, release plan 7 Dec 2026):
//  F3 a portal's stand-in ("Find a Tender Notice #ocds-...") never replaces a tender's real title.
//  R4.3 a company is listed once in the company prompt and pickers, whatever the capitals.
//  E2 location lines show place names, not UK region codes ("Basildon, UKH37" -> "Basildon, Essex").
//  F4 a run reopened from History shows the tender's own bidding company.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { itlName } = require("../web/itl-regions.js");
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const cut = (name) => {
  const m = app.match(new RegExp("\\n(?:async )?function " + name + "\\([^]*?\\n}\\n"));
  assert.ok(m, `${name} not found`);
  return m[0];
};

test("E2: codes in a location line become place names", () => {
  assert.equal(itlName("Basildon, UKH37"), "Basildon, Essex");
  assert.equal(itlName("County Hall, Maidstone, UK-J4"), "County Hall, Maidstone, Kent");
  assert.equal(itlName("UKI31"), "Camden and City of London");
  assert.equal(itlName("UKJ44"), "East Kent");
  assert.equal(itlName("UKJ44 - East Kent"), "East Kent");
  assert.equal(itlName("Kent, UKJ4"), "Kent", "no 'Kent, Kent'");
  assert.equal(itlName("UK-wide"), "UK-wide");
  assert.equal(itlName("uk-led works in Leeds"), "uk-led works in Leeds");
});

test("F3: a stand-in leaves the row's real title, description and link alone", () => {
  const f = new Function(app.slice(app.indexOf("const STAND_IN_TITLE = "), app.indexOf("function mergeFreshTenderDetails("))
    + "return { isStandInTitle, detailsOverRow };")();
  assert.ok(f.isStandInTitle("Find a Tender Notice #ocds-h6vhtk-07cbb8"));
  assert.ok(f.isStandInTitle("Contracts Finder Notice #abc") && f.isStandInTitle(""));
  assert.ok(!f.isStandInTitle("Domestic Heating Service"));
  const row = { title: "Domestic Heating Service", description: "Servicing of domestic boilers", detail_url: "https://x" };
  const stub = { title: "Find a Tender Notice #ocds-h6vhtk-07cbb8", description: "UK public procurement notice #ocds.", _stub: true, procedure: "Open Procedure", source_label: "Find a Tender" };
  assert.deepEqual(f.detailsOverRow(row, stub), { _stub: true, procedure: "Open Procedure", source_label: "Find a Tender" });
  assert.equal(f.detailsOverRow({ title: "" }, stub).title, stub.title, "nothing better known: the stand-in is shown");
  assert.equal(f.detailsOverRow(row, { title: "Domestic Heating Service (amended)" }).title, "Domestic Heating Service (amended)");
  assert.ok(!/Object\.assign\(state\.rows\[idx\], data\)/.test(app), "the panel no longer copies details over the row unchecked");
});

test("R4.3: one entry per company name; the one in use, the default or the fuller one", () => {
  const u = new Function(cut("companyNameKey") + cut("uniqueCompanyProfiles") + "return uniqueCompanyProfiles;")();
  const list = [{ id: 1, name: "Acme Ltd", is_default: true }, { id: 2, name: "POSITIVE CONTRACTORS LTD", answer_count: 0 },
    { id: 3, name: "Positive Contractors Limited", answer_count: 12, document_count: 3 }];
  assert.deepEqual(u(list).map((p) => p.id), [1, 3]);
  assert.deepEqual(u(list, ["2"]).map((p) => p.id), [1, 2], "the one a tender is bid as stays listed");
  assert.ok(/uniqueCompanyProfiles\(state\.companyProfiles \|\| \[\], \[current\]\)/.test(cut("askBiddingCompany")));
});

test("F4 + 8 Dec T9: History reopens a run with its own company; the search bar's company does not overwrite it", () => {
  assert.equal((app.match(/adoptTenderCompany\(_analyseRow, d\.company\);/g) || []).length, 2);
  assert.ok(app.includes('$("bidCompanyProfileSelect").value = bidPick || idStr;'));
  const remembered = {};
  const run = new Function("rowKey", "rememberedBidProfile", "rememberBidProfile", "state", "populateCompanyProfileDropdown", "syncAnalyseCompanyNameInput",
    cut("adoptTenderCompany") + "return adoptTenderCompany;")((r) => r.k, (k) => remembered[k] || "", (k, id) => { remembered[k] = String(id); },
    { companyProfiles: [{ id: 229, name: "Windows Etc Ltd" }, { id: 230, name: "Solitaire Group Limited" }] }, () => {}, () => {});
  run({ k: "a" }, "windows etc ltd");
  assert.equal(remembered.a, "229", "a tender with no choice takes the run's company");
  // 10 Dec live test (G.3) replaces 8 Dec T9: opening a saved run changed the tender's company with no question. The tender
  // keeps its company; the run is marked as made for its own company and a Re-run says which company it runs for.
  remembered.b = "230";
  run({ k: "b" }, "Windows Etc Ltd");
  assert.equal(remembered.b, "230", "the tender keeps its company");
  run({ k: "c" }, "");
  assert.equal(remembered.c, undefined, "a run with no company leaves the tender's choice alone");
});
