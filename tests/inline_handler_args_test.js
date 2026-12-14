"use strict";
/* Run: node tests/inline_handler_args_test.js
   Buyer, supplier and tender names with an apostrophe ("St John's College", "Children's services") broke the inline
   click handlers in Tender search: '${esc(name)}' turns ' into &#39;, which the browser turns back into ' before the
   handler runs, so the script string ended early and nothing opened. jsArg() passes the value as a quoted script string. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { partFiles, readJoined } = require("../frontend/joined-files.cjs");
const app = readJoined("app.js").replace(/\r\n/g, "\n");

const fn = (name) => {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return app.slice(start, app.indexOf("\n}\n", start) + 2);
};
const { esc, jsArg } = new Function(`${fn("esc")}\n${fn("jsArg")}\nreturn { esc, jsArg };`)();

// What the browser does with an attribute value before it runs it as a handler
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeAttr = (v) => v.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));

const names = ["St John's College", "Children's services", 'The "Big" Trust', "Côte d'Ivoire", "a\\b", "</button><img src=x onerror=alert(1)>",
  "line\nbreak", "", "Plain Council"];
for (const name of names) {
  const html = `<button onclick="window.open1(${jsArg(name)}, ${jsArg("t'" + name)})">x</button>`;
  // the attribute is one double-quoted value: nothing in it ends it early
  const m = /^<button onclick="([^"]*)">x<\/button>$/.exec(html);
  assert.ok(m, `attribute stays whole for ${JSON.stringify(name)}`);
  assert.ok(!/[<>]/.test(m[1]), "no raw angle brackets in the attribute");
  let got = null;
  new Function("window", decodeAttr(m[1]))({ open1: (a, b) => { got = [a, b]; } });
  assert.deepEqual(got, [name, "t'" + name], `handler receives ${JSON.stringify(name)} unchanged`);
}
assert.equal(jsArg(null), esc('""'));

// The old form is gone from every inline handler in the app's parts
for (const f of partFiles("app.js")) {
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    assert.ok(!/on[a-z]+="[^"]*'\$\{(esc|escapeHtml)\(/.test(line), `${path.basename(f)}:${i + 1} passes a name as '\${esc(...)}' in an inline handler; use \${jsArg(...)}`);
  });
}
// ...including the Tender search buttons that open a buyer, a supplier or "find suppliers"
const rows = fs.readFileSync(path.join(__dirname, "..", "web", "js", "app", "17-result-rows.js"), "utf8");
assert.match(rows, /openBuyerProfileDrawer\(\$\{jsArg\(authVal\)\}\)/);
assert.match(rows, /openSupplierIntelligenceForTender\(\$\{jsArg\(auth\)\}, \$\{jsArg\(row\.title \|\| ''\)\}, true\)/);

console.log("inline_handler_args_test: ok");
