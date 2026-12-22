// Run: node tests/team_supplier_docs_test.js
// Team › Suppliers: insurance and accreditations with expiry dates (web/team-supplier-docs.js) and how the card,
// the list, the quote comparison and the page bring them in.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const sd = require(path.join(ROOT, "web", "team-supplier-docs.js"));
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

t("expiry wording counts days from today", () => {
  const now = new Date(2027, 0, 10, 15, 0);
  assert.strictEqual(sd.daysUntil("2027-01-12", now), 2);
  assert.strictEqual(sd.expiryText({ expires_on: "2027-01-08", state: "expired" }, now), "Expired 8 Jan 2027");
  assert.strictEqual(sd.expiryText({ expires_on: "2027-01-10", state: "soon" }, now), "Expires today");
  assert.strictEqual(sd.expiryText({ expires_on: "2027-01-11", state: "soon" }, now), "Expires tomorrow");
  assert.strictEqual(sd.expiryText({ expires_on: "2027-01-22", state: "soon" }, now), "Expires 22 Jan 2027 (in 12 days)");
  assert.strictEqual(sd.expiryText({ expires_on: "2027-06-30", state: "current" }, now), "Valid until 30 Jun 2027");
  assert.strictEqual(sd.expiryText({ expires_on: null }, now), "No expiry date");
});

t("the chip says the worst state, and is empty with no documents in the list", () => {
  assert.strictEqual(sd.docChip(null), "");
  assert.ok(sd.docChip(null, true).includes("No insurance or accreditations on file"));
  const exp = sd.docChip({ total: 3, expired: 2, soon: 1, current: 0, no_date: 0, worst: "expired", next_expiry: "2027-01-20", next_name: "CHAS" });
  assert.ok(exp.includes("sd-expired") && exp.includes("2 documents expired"), exp);
  const soon = { total: 2, expired: 0, soon: 1, current: 1, no_date: 0, worst: "soon", next_expiry: "2027-01-20", next_name: "Public liability insurance" };
  assert.ok(sd.docChip(soon).includes(">Expires 20 Jan<"));
  assert.ok(sd.docChip(soon, true).includes(">Public liability insurance expires 20 Jan<"));
  const ok = sd.docChip({ total: 2, expired: 0, soon: 0, current: 1, no_date: 1, worst: "current" }, true);
  assert.ok(ok.includes("sd-current") && ok.includes("Documents current (1 with no expiry date)"), ok);
  assert.ok(!sd.docChip({ total: 1, worst: "expired", expired: 1, next_name: "<b>" }).includes("<b>"), "escaped");
});

t("the form is checked before it is sent", () => {
  const f = sd.formFields({ kind: "chas", label: "  CHAS  ", issued_on: "2027-01-01", expires_on: "2028-01-01" });
  assert.deepStrictEqual(f, { kind: "chas", label: "CHAS", reference: "", cover: "", issued_on: "2027-01-01", expires_on: "2028-01-01", notes: "" });
  assert.strictEqual(sd.formProblem(f), "");
  assert.strictEqual(sd.formProblem(sd.formFields({})), "Choose what kind of document this is.");
  assert.strictEqual(sd.formProblem(sd.formFields({ kind: "other" })), "Give the document a name.");
  assert.strictEqual(sd.formProblem(sd.formFields({ kind: "chas", issued_on: "2027-02-01", expires_on: "2027-01-01" })), "The expiry date is before the issue date.");
});

t("the card, list, comparison and page bring the documents in", () => {
  const sup = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  assert.ok(sup.includes("root.TFTeamSupDocs.cardHtml(ctx(), s)") && sup.includes("root.TFTeamSupDocs.wire(ctx(), s)"));
  assert.ok(sup.includes("root.TFTeamSupDocs.docChip(s.docs)") && sup.includes("replaceSup: replaceSup"));
  const rfq = fs.readFileSync(path.join(ROOT, "web", "team-rfq.js"), "utf8");
  assert.ok(rfq.includes("root.TFTeamSupDocs.docChip(x.docs, true)"));
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const a = html.indexOf('src="/team-supplier-docs.js'), b = html.indexOf('src="/team-suppliers.js');
  assert.ok(a > 0 && a < b, "loaded before the Suppliers tab");
  const src = fs.readFileSync(path.join(ROOT, "web", "team-supplier-docs.js"), "utf8");
  assert.ok(src.includes('"/docs"') && src.includes('id="sdExpires"') && src.includes("remove_file"));
});

console.log(n + " passed");
