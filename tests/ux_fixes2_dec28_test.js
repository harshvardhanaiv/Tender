// UX test 28 Dec, B10 to B21. Run: node tests/ux_fixes2_dec28_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fn = (src, name) => { const i = src.indexOf(`function ${name}(`); assert.ok(i >= 0, name); return src.slice(i, src.indexOf("\n}\n", i) + 3); };

// B12: "roofing" is not in "Future-Proofing"
const m = new Function(["queryWordStem", "textHasQuery", "oneEditApart", "fuzzyTitleWords"].map((n) => fn(app, n)).join("") + "; return { textHasQuery, fuzzyTitleWords };")();
const sport = "future-proofing para performance sport in wales";
assert.equal(m.textHasQuery(sport, "roofing"), false);
assert.equal(m.fuzzyTitleWords(sport, ["roofing"]), false);
for (const t of ["roofing works", "re-roofing", "reroofing of school", "asbestos, roofing & scaffolding"]) assert.equal(m.textHasQuery(t, "roofing"), true, t);
assert.equal(m.textHasQuery("telecommunications", "communication"), true, "long words still match inside a word");
assert.equal(m.fuzzyTitleWords("rofing repairs", ["roofing"]), true, "a mistyped title is still found");

// B13: one date and value style
const f = new Function(fn(app, "_calendarDate") + fn(app, "parseDate") + fn(app, "tableDate") + app.slice(app.indexOf("const CURRENCY_BY_SOURCE"), app.indexOf("};", app.indexOf("const CURRENCY_BY_SOURCE")) + 2)
  + fn(app, "formatValue") + "; return { tableDate, formatValue };")();
assert.equal(f.tableDate("26-Jan-27"), "26 Jan 2027");
assert.equal(f.tableDate("11-Jan-2027"), "11 Jan 2027");
assert.equal(f.tableDate("31-Feb-27"), "31-Feb-27", "not a date: left as it came");
assert.equal(f.formatValue("85000", "custom"), "£85,000");

// B11: every logged action has words, the same ones in both drawings of the page
const py = read("tender_app/blueprints/team_bp.py");
const roles = read("web/team-roles.js"), tsx = read("frontend/src/screens/TeamRoles.tsx");
const used = new Set([...py.matchAll(/_sup_audit\([^"]*"([a-z_]+\.[a-z_]+)"/g)].map((x) => x[1]));
assert.ok(used.size >= 18, "actions found: " + used.size);
const words = (src) => Object.fromEntries([...src.matchAll(/"([a-z]+\.[a-z_]+)": ("(?:[^"\\]|\\.)*")/g)].map((x) => [x[1], JSON.parse(x[2])]));
for (const a of used) { assert.ok(words(roles)[a], "no words for " + a); assert.equal(words(roles)[a], words(tsx)[a], a); }

// B18: phrases change, names and unknown text do not
const { phrase, words: list } = require("../web/team-i18n.js");
for (const w of list) assert.ok(w.length === 3 && w.every(Boolean), JSON.stringify(w));
for (const text of Object.values(words(roles))) assert.notEqual(phrase(text, "nl"), text, "no Dutch for: " + text);
assert.equal(phrase("Tasks (2 open)", "fr"), "Tâches (2 en cours)");
assert.equal(phrase("Your role: Owner", "nl"), "Uw rol: Eigenaar");
assert.equal(phrase("Demo Alpha Scaffolding Ltd", "fr"), "Demo Alpha Scaffolding Ltd");
assert.equal(phrase("Tasks", "en"), "Tasks");
const tr = read("web/translations.js");
assert.equal((tr.match(/"pill_searching_as"/g) || []).length, 3);

// B14, B15, B21
assert.ok(!app.includes("5 portals available"));
const html = read("web/index.html");
assert.ok(!/keep searching and generating/.test(html) && !/>0 matching buyers</.test(html));
console.log("ux_fixes2_dec28_test: all passed");
