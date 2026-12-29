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
  cut("const PHRASE_JUNK", /;$/), cut("function suggestedSearchTerms(", /^}/), "this.suggest = suggestedSearchTerms;",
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
