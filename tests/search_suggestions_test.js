// Run: node tests/search_suggestions_test.js
// 23 Dec: the empty search page offered AIVHUB LTD "intelligence, analytics, organisations, platforms": single words were
// counted and "business" was a stopword. Suggestions are now the two-word phrases a buyer writes in a tender title, taken
// from the profile, without staff names, places, the company's own brand or bracketed product names.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");

const lines = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n").split("\n");
function cut(first, lastPattern) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!lastPattern.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const ctx = vm.createContext({});
vm.runInContext([
  cut("const NACE_KEYWORDS", /^};/), cut("const STOPWORDS", /^\);/), cut("const NOT_SOLD_WORDS", /;$/),
  cut("const PHRASE_JUNK", /;$/), ...["ORG_WORDS", "CUSTOMER_WORDS", "TRADE_WORDS", "SIDE_TRADES", "SERVICE_ENDS", "COUNTRY_RX"].map((n) => cut(`const ${n} `, /;$/)),
  cut("function _serviceWording(", /^}/), cut("function profileSearchTerms(", /^}/), cut("function suggestedSearchTerms(", /^}/),
  "this.suggest = suggestedSearchTerms; this.top = profileSearchTerms;",
].join("\n"), ctx);
const suggest = (name, text, meta = {}) => [...ctx.suggest({ ...meta, _name: name, _text: text })];

const AIV = "AIVHUB LTD is a UK-based software company specialising in business intelligence (BI) and data analytics solutions. "
  + "Founded in 2016 and headquartered in Reading, Berkshire, the company has developed AIV (Active Intelligence Visualization), "
  + "an enterprise-grade BI platform. AIVHUB's core mission is to democratise data analytics. The flagship product is a "
  + "comprehensive business intelligence suite with interactive dashboards and real-time reporting. The platform supports "
  + "self-service analytics. AIVHUB leverages machine learning for predictive analytics. It continues to innovate in the "
  + "business intelligence space with embedded analytics offerings and the growing demand for data analytics solutions.";

test("a software profile gets the phrases buyers search for, most used first", () => {
  const got = suggest("AIVHUB LTD", AIV, { addr1: "Green Park, 200 Brook Drive", city: "Reading", county: "Berkshire", business_type: "J" });
  assert.deepEqual(got.slice(0, 2).sort(), ["business intelligence", "data analytics"], got);
  assert.ok(got.includes("predictive analytics") && got.includes("embedded analytics"), got);
  for (const bad of ["aivhub", "reading", "berkshire", "active intelligence", "service analytics", "real time", "platform supports"]) {
    assert.ok(!got.some((g) => g.includes(bad)), `${bad} was suggested: ${got}`);
  }
  assert.ok(got.length <= 5);
});

test("staff names, contacts, references and demo labels are never suggested", () => {
  const got = suggest("Solitaire Group Limited", "Solitaire Group Limited is a building and maintenance contractor delivering kitchens, "
    + "bathrooms, roofing and window replacement for councils. Key Personnel: Caroline Corrigan, Bid Manager; Peter Lane, "
    + "Contracts Manager. Turnover approx £14m. Contact: Diana Solworth. Reference SOL-7X1. DEMO DATA.");
  assert.ok(got.includes("window replacement"), got);
  for (const bad of ["caroline", "corrigan", "peter", "diana", "solworth", "manager", "delivering", "solitaire", "demo", "turnover"]) {
    assert.ok(!got.some((g) => g.includes(bad)), `${bad} was suggested: ${got}`);
  }
});

test("filler words, 'group', country names and talk of owners are not suggested (28 Dec, Solitaire)", () => {
  const text = "The group has grown across the United Kingdom. The Group traces its roots to 1987. The group brand is known for window "
    + "replacement, door installation and fire doors. Backed by capital markets investors, the group has offices in the United Kingdom. "
    + "The group has delivered window replacement for councils. Capital markets funding supports the group brand.";
  const got = suggest("Solitaire Group Limited", text);
  assert.equal(got[0], "window replacement", got);
  assert.ok(got.includes("door installation") && got.includes("fire doors"), got);
  for (const bad of ["group", "has", "united", "kingdom", "capital", "traces", "brand"]) assert.ok(!got.some((g) => g.split(" ").includes(bad)), `${bad}: ${got}`);
  assert.ok(suggest("Acme Ltd", "Acme Ltd advises on capital markets.", { business_type: "K" }).includes("capital markets"), "a finance firm keeps its trade");
});

test("a trade in the company's name is still suggested; a brand is not", () => {
  assert.deepEqual(suggest("KML Scaffolding Ltd", "KML Scaffolding Ltd is a fictional scaffolding contractor based in Essex. Contact: Kevin Scafton.", { county: "Essex" }), ["scaffolding"]);
  assert.ok(suggest("Priority Plumbing Services Limited", "Priority Plumbing Services Limited is a plumbing and heating contractor.").includes("plumbing"));
});

test("a profile with almost no description falls back to its sector's words", () => {
  const got = suggest("Acme Ltd", "Acme Ltd.", { business_type: "N" });
  assert.ok(got.includes("cleaning") && got.includes("security"), got);
  assert.deepEqual(suggest("Acme Ltd", "", {}), []);
});

// ── Client report of 29 Dec (v3): Solitaire was offered "estate developer, estate division, estate development, construction
// activities, commercial complexes" and searched with the first three. The client's own text was not seen: this one is made of
// the phrases the report quotes, and gave exactly those five before the fix.
const SOLITAIRE = "Solitaire Group Limited is a real estate developer with offices in the United Kingdom, India and the United Arab Emirates. "
  + "The Solitaire Group traces its roots to 1987. The group's real estate division is responsible for real estate development and for the "
  + "construction of residential and commercial complexes. The group brand is well known in the capital markets. Its construction activities "
  + "cover residential and commercial complexes, and the group has more than 200 staff. As a real estate developer the company manages each "
  + "project from planning to handover. The real estate division works with private investors on real estate development.";

test("whole service phrases, no words about how the company is organised, no countries (29 Dec, Solitaire)", () => {
  const got = suggest("Solitaire Group Limited", SOLITAIRE);
  assert.deepEqual([...got].sort(), ["commercial property", "construction", "real estate development", "residential development"], got);
  assert.ok([...ctx.top(got)].includes("construction"), "the search uses the strongest trade word");
  assert.equal(ctx.top(got).length, 4, "not only the first three");
});

test("the same holds however the profile puts it", () => {
  for (const text of [
    "The Group is a Real Estate Developer. Its Real Estate Division builds commercial and residential towers. Construction activities are led from Dubai. Construction is carried out by the group's own brand.",
    "Real-estate development and construction. The division also manages commercial properties and residential buildings in India and Thailand.",
  ]) {
    const got = suggest("Solitaire Group Limited", text), all = got.join(" ").split(" ");
    assert.ok(got.includes("real estate development") && got.includes("construction"), got);
    for (const bad of ["division", "group", "brand", "activities", "developer", "complexes", "towers", "india", "thailand", "dubai"]) assert.ok(!all.includes(bad), `${bad}: ${got}`);
    assert.ok(!got.some((g) => /(^| )estate/.test(g) && !g.includes("real estate")), `"real" was cut off "real estate": ${got}`);
  }
});

test("a phrase is a service, not two words that stood side by side", () => {
  const clean = suggest("BrightClean Facilities Ltd", "BrightClean Facilities Ltd provides commercial cleaning, window cleaning and grounds maintenance to schools "
    + "and councils. Our cleaning division employs 300 people. The group's security arm supplies manned guarding and reception staff.");
  assert.equal(clean[0], "cleaning", clean);
  assert.ok(clean.includes("grounds maintenance") && !clean.some((g) => /division|employs|arm|supplies/.test(g)), clean);
  assert.deepEqual([...ctx.top(clean)].slice(0, 2), ["cleaning", "grounds maintenance"], "a phrase that holds a word already searched is left out");
  const care = suggest("CareFirst Homecare Ltd", "CareFirst Homecare Ltd delivers domiciliary care, supported living and respite care to adults with learning disabilities.");
  assert.deepEqual([...care].sort(), ["domiciliary care", "respite care", "supported living"], care);
  const plumb = suggest("Priority Plumbing Services Limited", "We provide plumbing, heating and boiler replacement across Essex. Recent project: Harlow boiler programme (ref PPS-9Q3). 25 staff, £5m public liability.");
  assert.deepEqual([...plumb].sort(), ["boiler replacement", "heating", "plumbing"], plumb);
  const win = suggest("Windows Etc Ltd", "Windows Etc Ltd is an installer of composite doors for social housing landlords. Around 45 staff including "
    + "directly employed fitting teams. Typical contracts: planned window and door replacement programmes, with same-day make-safe and waste segregated for recycling.");
  assert.ok(win.includes("window replacement") && win.includes("door replacement"), win);
  assert.ok(!win.includes("recycling") && !win.includes("social housing"), `the customer, or a word said in passing: ${win}`);
});

// Live test 30 Dec: "Find tenders for AIVHUB LTD" searched "software, training, embedded analytics, data analytics", and training
// courses filled the list. Both words are in the profile four times; neither is what the company sells.
const BI_LONG = "Datavista Ltd is a UK private limited company specialising in business intelligence (BI), data analytics, and AI-powered "
  + "decision-support software. Incorporated in 2016, the company turns raw data into insight through intuitive dashboards, embedded analytics, "
  + "and reporting. It sits at the intersection of BI software and artificial intelligence. Services cover business intelligence consulting, "
  + "implementation, and training. The company provides product training programmes and embedded analytics. Clients include business and domestic "
  + "software development firms. It upskills internal teams through structured training. A partner model lets software vendors embed it. "
  + "Buyers can procure data analytics, dashboard development, and BI training services.";

test("a side trade does not lead the search of a company with services of its own (30 Dec)", () => {
  const top = [...ctx.top(suggest("Datavista Ltd", BI_LONG))];
  assert.ok(!top.includes("training"), String(top));
  // it does say it sells software, so the word may be searched, but behind its services
  assert.deepEqual(top.slice(0, 3).sort(), ["business intelligence", "data analytics", "embedded analytics"]);
});

test("a side trade still leads when it is the business", () => {
  const first = (name, text) => suggest(name, text)[0];
  assert.equal(first("ABC Skills Ltd", "ABC Skills Ltd delivers training to councils. Our training covers first aid and fire safety. We provide "
    + "apprenticeship training, management training and online learning. Course design and quality management are done in house."), "training");
  assert.equal(first("Codeworks Ltd", "Codeworks Ltd is a software company. We build software for landlords: asset management and document "
    + "management. Our software is hosted in the UK. We also offer data migration and systems integration."), "software");
  assert.ok(suggest("Peoplebank Recruitment Ltd", "Founded in 1998 in Leeds, the firm supplies temporary and permanent staff to the public sector. We "
    + "offer payroll management, workforce planning and candidate screening. Recruitment of nurses is our core work.").includes("recruitment"));
});

test("a trade outside the lists still gets the profile's own words", () => {
  assert.ok(suggest("Hat Co Ltd", "Hat Co Ltd makes bespoke millinery and theatre costumes.").some((g) => /millinery|costumes/.test(g)));
});

// ── The results of that search: "OpenText Support (Development, Integration and Management)" was listed for "estate development"
const match = vm.createContext({});
vm.runInContext([
  cut("const QUERY_STOPWORDS", /;$/), cut("function queryWordStem(", /^}/), cut("function splitQueryOperators(", /^}/), cut("function joinAbbrev(", /^}/),
  cut("var _MATCH_MEMO", /;$/), cut("function _memo(", /^}/), cut("function queryAlternatives(", /^}/), cut("function _queryAlternatives(", /^}/),
  cut("function stemInText(", /^}/), cut("function rowSearchText(", /^}/), cut("function _rowSearchText(", /^}/),
  "function extractTextFromField(f) { return String(f || ''); }",
  cut("function wordsTogether(", /^}/), cut("function fitsProfileSearch(", /^}/), "this.fits = fitsProfileSearch;",
].join("\n"), match);
const TERMS = ["real estate development", "construction", "commercial property", "residential development"];
const row = (title, description = "", matched_terms = undefined) => ({ title, description, matched_terms, source: "find_tender", resource_id: title });

test("a profile search lists tenders about one of its phrases, not ones that hold a word of it", () => {
  const long = " The estate of the council covers many sites and the real cost is not known at this stage.";
  for (const off of [
    row("OpenText Support (Development, Integration and Management)", "Support for the document system used by the estate team." + long),
    row("Real Time Passenger Information Installation and System", "Displays at bus stops, with software development by the supplier." + long),
    row("Security for the Observatory and EDC Owned sites", "Guarding of sites across the estate. Staff development is expected." + long),
    row("Repairs and Maintenance DPS", "", ["residential development"]),
  ]) assert.equal(match.fits(off, TERMS), false, off.title);
  for (const on of [
    row("New Residential Development at Cefn Y Maes"), row("Frodsham Leisure Centre - Construction"),
    row("New homes", "The development of 40 residential units on council land, with roads and drainage."),
    row("Works at Church Road car park", "", ["construction"]),   // title only: the portal found the trade in the full notice
  ]) assert.equal(match.fits(on, TERMS), true, on.title);
});

test("the rule is for the words the app picked: a search someone typed is judged as before", () => {
  const src = cut("function _filteredAndSortedRows(", /^}/);
  assert.match(src, /const profileTerms = parsedKeyword\.scope === "all" && typeof profileSearchFor === "function" && profileSearchFor\(qStr\)/);
  assert.match(src, /if \(profileTerms && !row\._loose && !fitsProfileSearch\(row, profileTerms\)\) \{\s*if \(!state\.showLooseMatches\) return false;\s*row\._loose = true;/);
});
