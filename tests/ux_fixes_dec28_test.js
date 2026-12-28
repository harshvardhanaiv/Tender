// UX test 28 Dec: the custom tender form's value and files, a score that stays the same when a tender is opened, and the
// tablet search box. Run: node tests/ux_fixes_dec28_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const pages = read("web/pages.js");
const html = read("web/index.html");
const fn = (src, name, pad = "") => {
  const start = src.indexOf(`${pad}function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return src.slice(start, src.indexOf(`\n${pad}}\n`, start) + pad.length + 3);
};

// Value: "£85k" was saved as £85
const parse = new Function(fn(pages, "parsePounds", "  ") + "; return parsePounds;")();
for (const [text, want] of [["£85k", 85000], ["85000", 85000], ["85,000", 85000], ["£ 1,250,000.50", 1250000.5], ["1.5m", 1500000], ["1.1 million", 1100000],
  ["85 000", 85000], ["GBP 2bn", 2e9], ["0", 0], ["", ""], ["  ", ""]]) assert.equal(parse(text), want, text);
for (const text of ["abc", "-5", "85kk", "8,50", "85.000", "10-20k", "1e5"]) assert.equal(parse(text), null, text);
assert.match(html, /<input type="text" id="ctInValue"/, "a number box drops the letters before the page can read them");

// Files: dropped files skip the picker's type list
const types = pages.match(/const CT_FILE_TYPES = \[[^\]]+\];/)[0];
const problem = new Function(`const MAX_FILE = 5 * 1024 * 1024; ${types} ${fn(pages, "tenderFileProblem", "  ")}; return tenderFileProblem;`)();
assert.match(problem("setup.exe", 200), /use PDF, Word, Excel or text/);
assert.match(problem("README", 200), /use PDF, Word, Excel or text/);
assert.match(problem("itt.pdf", 0), /empty/);
assert.match(problem("itt.pdf", 6 * 1024 * 1024), /larger than 5 MB/);
assert.equal(problem("ITT.PDF", 2000), "");
assert.deepEqual(html.match(/id="ctFiles" multiple accept="([^"]+)"/)[1].split(",").sort(), eval(types.replace(/^.*= |;$/g, "")).map((t) => "." + t).sort(), "picker and check allow the same types");
const step2 = html.slice(html.indexOf('data-ct-panel="2"'), html.indexOf('data-ct-panel="3"'));
assert.ok(step2.includes('id="ctFileError"'), "file messages show on the documents step, not on step 1");
assert.ok(html.includes('id="ctDeadlineHint"'));

// Score: the details page scores a copy of the row, and the list row is not one of the results until the search has put it there
const state = { rows: [{ k: "a", title: "Roofing works" }], searchedQ: "roofing", fitCache: {} };
let judged = 0;
const getQuickFit = new Function("state", "rowKey", "getActiveProfileMeta", "computeQuickFit",
  fn(app, "isSearchResult") + fn(app, "getQuickFit") + "; return getQuickFit;")(state, (r) => r.k, () => ({}), (r) => ({ score: ++judged, title: r.title }));
assert.equal(getQuickFit({ k: "b", title: "x" }).score, 1);
assert.equal(state.fitCache.b, undefined, "not kept before the row is a result");
const first = getQuickFit(state.rows[0]);
assert.equal(getQuickFit({ k: "a", title: "Roofing works", description: "more" }), first, "a copy of the row gets the same score");
assert.ok(!/fitCache\[key\] = \{ deep:/.test(fn(app, "retryDetails") + app.slice(app.indexOf("async function loadDetails("), app.indexOf("window._detailData = data;"))), "opening a tender does not drop its score");

// Tablet search box
assert.match(read("web/pages.css"), /@media \(min-width: 641px\) and \(max-width: 1100px\) \{\n[^}]*\.tf-keyword[^}]*flex-basis: 100% !important/);
console.log("ux_fixes_dec28_test: all passed");
