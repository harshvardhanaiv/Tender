"use strict";
/* Run: node tests/doc_alerts_company_test.js
   Client review 14 Dec: with SPECTRUM COMMERCIAL BODYSHOP picked on Documents, the expiry banner listed M A SECURITY's
   certificates. The banner warns only about the documents shown, and names each one's company. */
const assert = require("node:assert/strict");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");

const fn = (name) => {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return app.slice(start, app.indexOf("\n}\n", start) + 2);
};

// renderUserDocuments hands the banner the filtered list, not every document
const rud = fn("renderUserDocuments");
assert.match(rud, /renderDocExpiryAlertsBanner\(docs, "userDocsAlertBanner"\)/);
assert.ok(!/renderDocExpiryAlertsBanner\(state\.userDocuments/.test(rud));

// The banner itself, run on stand-ins for the page
const box = { innerHTML: "", className: "", classList: { add() {}, remove() {} }, querySelector: () => null, querySelectorAll: () => [] };
const document = { getElementById: () => box };
const window = {};   // no React: the old HTML view draws the banner
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const duplicateDocIds = () => new Set();
const docNeedsExpiryDate = () => true;
const formatDocDate = (d) => d;
const docAlertsModel = eval(`(${fn("docAlertsModel")})`);
const docAlertsHtml = eval(`(${fn("docAlertsHtml")})`);
const render = eval(`(${fn("renderDocExpiryAlertsBanner")})`);
void document; void window; void esc; void duplicateDocIds; void docNeedsExpiryDate; void formatDocDate; void docAlertsModel; void docAlertsHtml;
render([{ id: 1, filename: "NSI_Gold.pdf", type: "profile", profile_id: 7, company_name: "M A SECURITY <LTD>", expiry_date: "2020-01-01" }]);
assert.match(box.innerHTML, /NSI_Gold\.pdf/);
assert.match(box.innerHTML, /doc-alert-company">· M A SECURITY &lt;LTD&gt;</);
box.innerHTML = "";
render([]);
assert.equal(box.innerHTML, "", "a company with no documents gets no banner");
console.log("4 passed");
