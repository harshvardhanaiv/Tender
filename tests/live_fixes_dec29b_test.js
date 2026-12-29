"use strict";
// Run: node tests/live_fixes_dec29b_test.js   Faults P2 to P6 of 29 Dec 2026 (scratch/LIVE_UX_TEST_2026-12-29.md, second round)
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");

// P2: every error on the supplier's page redraws with what was typed; only a sent price or a decline starts afresh
const quote = read("web/quote.html");
for (const m of quote.matchAll(/note = \{ kind: "err"[^\n]*/g)) assert.ok(/redraw\(\);/.test(m[0]), m[0]);
assert.ok(/"#qTotal,#qCur,#qVat,#qLead,#qValid,#qName,#qNotes,#qWhy,\[data-line\]"/.test(quote));
for (const id of quote.match(/id="q[A-Z]\w*"/g).map((x) => x.slice(4, -1)))
  if (!["qSum", "qSend", "qNo", "qNoGo", "qNoCancel", "qFile"].includes(id)) assert.ok(quote.includes(`#${id},`), `${id} is not kept`);
// P3
assert.ok(/@media \(max-width: 560px\) \{[\s\S]*?\.lines tr \{ display: flex/.test(quote) && quote.includes('<table class="lines">'));

// P4: the banner goes when the balance is no longer low, and stays while it is
(async () => {
  const at = app.indexOf("\nasync function refreshCredits("), src = app.slice(at, app.indexOf("\n}\n", at) + 3);
  for (const low of [false, true]) {
    let hidden = false;
    const c = vm.createContext({ state: {}, updateCreditDisplay() {}, $: () => ({ classList: { add: () => { hidden = true; } } }),
      fetch: async () => ({ ok: true, json: async () => ({ balance: 102, low_credit: low }) }) });
    vm.runInContext(src + "\nthis.f = refreshCredits;", c);
    await c.f();
    assert.equal(hidden, !low);
  }
  // P5, P6
  assert.ok(/setAttribute\("autocomplete", isSignUp \? "new-password" : "current-password"\)/.test(read("web/login.html")));
  assert.ok(/\^not \(stated\|specified\)\$/.test(app.slice(app.indexOf('["Duration", d.contract_duration'), app.indexOf('["Duration", d.contract_duration') + 400)));
  console.log("live_fixes_dec29b_test: all passed");
})();
