"use strict";
/* Run: node tests/company_docs_evidence_test.js
   11 Dec: the company's documents on file are shown as such in the bid page and the bid plan, and the fit check is
   asked again rather than reusing a browser copy from before a document was uploaded ("always 38/100"). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require(path.join(__dirname, "..", "web", "bid-plan-tracker.js"));
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");

// The bid plan's "Gather the forms, certificates…" step says what is already on file
assert.ok(T.GATHER_STEP.test("Gather the forms, certificates, insurance and references listed and check each is in date."));
const today = new Date(2026, 11, 11);
const docs = [
  { filename: "Social_Value_Policy.pdf", expiry_date: null },
  { filename: "Sustainability Policy.docx", expiry_date: "2027-06-01" },
  { filename: "NSI Gold certificate.pdf", expiry_date: "2026-12-14" },
  { filename: "Public liability.pdf", expiry_date: "2026-10-01" },
];
const note = T.docsOnFileHtml(docs, "M A Security <Ltd>", new Date(2026, 11, 16), today);
assert.match(note, /Already on file for M A Security &lt;Ltd&gt;: 4 documents/);
assert.match(note, /Social Value Policy, Sustainability Policy, NSI Gold certificate, Public liability/);
assert.match(note, /Out of date: Public liability \(expired 2026-10-01\)/);
assert.match(note, /Expires before the deadline: NSI Gold certificate \(2026-12-14\)/);
const fine = T.docsOnFileHtml(docs.slice(0, 2), "", null, today);
assert.match(fine, /None is out of date/);
assert.match(T.docsOnFileHtml([], "Acme", null, today), /No documents on file for Acme yet/);

// The tracker shows the note without changing the step's text (its tick is keyed by the text)
const plan = { steps: ["Gather the forms, certificates, insurance and references listed and check each is in date."] };
const host = { innerHTML: "", addEventListener() {}, querySelector() { return null; } };
T.render(host, { plan, state: { items: {} }, canTick: true, extra: (i, sec) => (sec === "steps" && T.GATHER_STEP.test(i.text) ? "<div class=\"bpt-ondocs\">X</div>" : "") });
assert.match(host.innerHTML, /bpt-ondocs">X</);
assert.equal(T.sections(plan, {})[0].items[0].text, plan.steps[0]);

// The bid page's line under the drop zone gives the real count, not fixed text
assert.ok(!/No documents on file for this profile yet/.test(html), "the fixed 'no documents' text is gone");
const start = app.indexOf("function bidCompanyDocsNoteText(");
const noteText = eval("(" + app.slice(start, app.indexOf("\n}\n", start) + 2) + ")");
assert.match(noteText(5), /^5 documents on file for this company/);
assert.match(noteText(1), /^1 document on file/);
assert.equal(noteText(0), "No documents on file for this company yet.");

// The fit check asks the server every time; the browser copy is only the fallback
const fb = app.slice(app.indexOf("async function fetchBidCheck("), app.indexOf("async function fetchBidCheck(") + 2500);
assert.ok(!/if \(saved && saved\.at[^\n]*return saved\.decision/.test(fb), "no early return from the browser copy");
assert.match(fb, /return fallback;/);

// A reload says "Loading your companies…" until they are read, never the first-run Welcome form
assert.match(app, /!hasQuery && !state\.profilesLoaded/);
assert.match(app, /showCreateBtn = !loading && !hasQuery && state\.profilesLoaded/);
console.log("company_docs_evidence_test: ok");
