"use strict";
// Run: node tests/clarify_incomplete_test.js   29 Dec 2026: a run whose AI replies were unreadable says so on the page
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "..", "web/js/app/24-clarifications.js"), "utf8").replace(/\r\n/g, "\n");
const fn = (name) => { const i = src.indexOf(`function ${name}(`); return src.slice(i, src.indexOf("\n}\n", i) + 2); };
const c = vm.createContext({ clarWindowModel: () => null, clarWindowViewHtml: () => "", esc: (s) => String(s) });
vm.runInContext(fn("clarOverviewModel") + fn("clarOverviewViewHtml"), c);
const base = { questions_table: [{ priority: "High" }], form_clashes: ["The dates differ."] };

const ok = c.clarOverviewModel(base);
assert.deepEqual([...ok.clashes], ["The dates differ."]);
assert.ok(!ok.stats.some((s) => /Incomplete/.test(s.text)));

const bad = c.clarOverviewModel({ ...base, incomplete: { parts: 2, of: 7, refunded: true } });
assert.ok(bad.stats.some((s) => s.cls === "ws-stat--warn" && s.text === "Incomplete: run it again"));
assert.match(bad.clashes[0], /2 of 7 parts gave no complete answer.*Your credits were returned\. Run it again/);
assert.equal(bad.clashes.length, 2);
assert.match(c.clarOverviewViewHtml(bad), /could not finish this analysis/);
assert.ok(!/credits/.test(c.clarOverviewModel({ ...base, incomplete: { parts: 1, of: 7, refunded: false } }).clashes[0]), "no refund, no claim");
console.log("ok: an incomplete run is marked and explained");
