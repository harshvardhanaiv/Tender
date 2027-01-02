"use strict";
/* Run: node tests/help_steps_jan2_test.js
   The faults found by following the product tour on 2 Jan 2027 (scratch/LOCAL_TEST_HELP_STEPS_2027-01-02.md). */
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const lines = app.split("\n");
function cut(first, last = /^}/) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!last.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}

// 1: the Export and Columns menus open above the card, inside the window
{
  const open = (btnBox, win) => {
    const menu = { shown: false, style: {}, offsetWidth: 210, offsetHeight: 120, classList: { toggle() {} }, matches: () => menu.shown, setAttribute() {},
      showPopover() { menu.shown = true; }, hidePopover() { menu.shown = false; } };
    const btn = { setAttribute() {}, getBoundingClientRect: () => btnBox };
    const c = vm.createContext({ window: win });
    vm.runInContext(cut("function showBarMenu(") + "\nthis.show = showBarMenu;", c);
    c.show(btn, menu, true); c.show(btn, menu, true);
    const at = [parseInt(menu.style.left), parseInt(menu.style.top)];
    c.show(btn, menu, false);
    assert.equal(menu.shown, false);
    return at;
  };
  assert.deepEqual(open({ right: 800, bottom: 200, top: 170 }, { innerWidth: 1366, innerHeight: 768 }), [590, 204]);
  assert.deepEqual(open({ right: 120, bottom: 200, top: 170 }, { innerWidth: 390, innerHeight: 800 }), [8, 204], "never off the left edge");
  assert.deepEqual(open({ right: 800, bottom: 740, top: 710 }, { innerWidth: 1366, innerHeight: 768 }), [590, 586], "above the button at the bottom");
}

// 2: a dragged width is stronger than the stylesheet's
{
  const rules = new Function(cut("function columnWidthRules(") + "; return columnWidthRules;")();
  const cols = [{ key: "col-fit", px: 88 }, { key: "col-title", px: 300 }, { key: "col-status", px: 0 }, { key: "col-value", px: 100 }, { key: "col-track", px: 78 }];
  assert.equal(rules(cols, {}), "", "nothing dragged: the stylesheet's widths");
  assert.equal(rules(cols, { "col-status": 90 }), "", "a hidden column changes nothing");
  let css = rules(cols, { "col-value": 180 });
  assert.match(css, /\.col-value \{ width: 180px !important/);
  assert.match(css, /\.col-title \{ width: auto !important/);
  assert.match(css, /min-width: 506px/); // 88 + 160 + 180 + 78
  css = rules(cols, { "col-title": 500 });
  assert.match(css, /\.col-title \{ width: 500px !important/);
  assert.match(css, /\.col-track \{ width: auto !important/, "the last column takes the rest");
}

// 3: the second click of a double click shows the tender full screen, wherever it lands, and does not fetch it again
{
  const calls = [];
  const c = vm.createContext({ state: { activeKey: null }, rowKey: (r) => r.id, openExpandModal: () => calls.push("full"),
    loadDetails: (r) => { calls.push("load " + r.id); c.state.activeKey = r.id; } });
  vm.runInContext("let _rowClick = null;\n" + cut("function openListedRow(") + "\n" + cut("function secondClickOfRow(") + "\nthis.open = openListedRow; this.second = secondClickOfRow;", c);
  let stopped = 0;
  const at = (x, y, detail = 1) => ({ clientX: x, clientY: y, detail, preventDefault() {}, stopPropagation() { stopped += 1; } });
  c.open({ id: "a" }, at(100, 100)); c.second(at(101, 100)); // detail is 1 again when the second click lands on something else
  assert.deepEqual(calls.splice(0), ["load a", "full"]); assert.equal(stopped, 1, "it presses nothing in the panel");
  c.second(at(101, 100)); assert.deepEqual(calls.splice(0), [], "a third click does nothing more");
  c.open({ id: "b" }, at(100, 100)); c.second(at(100, 180));
  assert.deepEqual(calls.splice(0), ["load b"], "another place is another click");
  c.open({ id: "b" }, at(0, 0, 0)); c.second(at(0, 0, 0));
  assert.deepEqual(calls.splice(0), ["load b"], "Enter pressed twice is not a double click");
}

// 4: the tour says what the search does
assert.ok(!/multiple terms to narrow/.test(app) && /match <strong>any<\/strong> of them/.test(app));

// 5: "build" is a trade for a builder only
{
  const ctx = vm.createContext({ state: {}, parseValueNum: (r) => r.value || -1, searchInTitle: () => null });
  vm.runInContext([cut("const NACE_KEYWORDS", /^};/), cut("const SOURCE_COUNTRY", /^};/), cut("const ENTERPRISE_TURNOVER_GUIDE", /^};/), cut("const STOPWORDS", /^\);/),
    cut("const NOT_SOLD_WORDS", /;$/), cut("const PHRASE_JUNK", /;$/), cut("const FIT_GENERIC", /;$/), cut("const FIT_VAGUE_SECTOR", /;$/),
    cut("function fitStem("), cut("function fitWords("), cut("function fitHaystack("), "let _profileWords = { of: '', words: new Map() };",
    cut("function profileKeywords("), cut("function fitBandFor("), cut("function computeQuickFit("), "this.fit = computeQuickFit;"].join("\n"), ctx);
  const score = (title, name, text, more) => ctx.fit({ source: "find_tender", title, description: "x", days_until_deadline: 25 }, { _name: name, country: "GB", _text: text, ...more }).score;
  const software = (title, text) => score(title, "Test Ltd", text, { business_type: "J" });
  for (const text of ["We build AI applications", "We are building AI applications", "We specialise in building custom web apps"]) {
    assert.equal(software("Building Cleaning Services", text), software("School Cleaning Services", text), text);
  }
  assert.ok(software("Planning software", "We build AI applications") >= 50);
  for (const text of ["Design and build contractor", "Building maintenance", "Construction. We build schools"]) {
    assert.ok(score("Building repairs", "S Ltd", text) >= 50, text);
  }
}

// 6: an Answer Bank search with no match names what was searched
{
  const html = new Function("esc", cut("function abListHtml(") + "; return abListHtml;")((s) => String(s).replace(/</g, "&lt;"));
  const title = (v) => html({ mode: "empty", isEmpty: false, filter: "", search: "", ...v }).match(/ab-empty__title">([^]*?)<\/div>/)[1];
  assert.equal(title({ search: "<zebra" }), 'No answers match "&lt;zebra"');
  assert.equal(title({ search: "iso", filter: "Quality" }), 'No answers match "iso" in "Quality"');
  assert.equal(title({ filter: "Quality" }), 'No answers in "Quality"');
  assert.equal(title({}), "No answers to show");
}

// 8: the public pages ask for the support script only for someone signed in
for (const f of ["web/pricing.html", "web/plan.html"]) {
  assert.ok(!/<script[^>]+support-widget|prefetch" href="\/app\.js/.test(read(f)), f);
  assert.match(read(f), /loadSupportWidget = function/, f);
}
assert.match(read("web/pricing.js"), /loadSupportWidget/);
assert.match(read("web/plan.html"), /d\.signed_in\) window\.loadSupportWidget/);
console.log("help_steps_jan2_test: all passed");
