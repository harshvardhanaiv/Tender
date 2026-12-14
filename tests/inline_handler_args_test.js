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
// The Tender search buttons that open a buyer, a supplier or "find suppliers" have no inline handler at all now (Phase 3
// step 8: React cannot draw one): the name is an escaped data attribute, which the browser gives back unchanged, and one
// page-wide listener opens it
const rows = fs.readFileSync(path.join(__dirname, "..", "web", "js", "app", "17-result-rows.js"), "utf8");
assert.ok(!/onclick=/.test(rows), "17-result-rows.js still has an inline handler");
assert.match(rows, /data-open-buyer="\$\{esc\(b\.name\)\}"/);
assert.match(rows, /data-open-supplier="\$\{esc\(s\.name\)\}"/);
assert.match(rows, /data-find-suppliers="\$\{esc\(auth\)\}" data-tender-title="\$\{esc\(title\)\}"/);
const render = fs.readFileSync(path.join(__dirname, "..", "web", "js", "app", "18-results-render.js"), "utf8");
assert.match(render, /window\.openBuyerProfileDrawer\(t\.getAttribute\("data-open-buyer"\)\)/);
for (const name of names) {
  const html = `<button data-open-buyer="${esc(name)}">x</button>`;
  const m = /^<button data-open-buyer="([^"]*)">x<\/button>$/.exec(html);
  assert.ok(m && !/[<>]/.test(m[1]), `attribute stays whole for ${JSON.stringify(name)}`);
  assert.equal(decodeAttr(m[1]), name, `the attribute gives back ${JSON.stringify(name)} unchanged`);
}

console.log("inline_handler_args_test: ok");
