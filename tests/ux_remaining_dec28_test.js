"use strict";
/* Run: node tests/ux_remaining_dec28_test.js
   28 Dec 2026, what was left after the UX test: readable accent colours, AI fit scores from the account, the Team forms in French and Dutch. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const { phrase } = require("../web/team-i18n.js");
const forms = require("../web/team-i18n-forms.js");
const plain = (x) => JSON.parse(JSON.stringify(x));

// accent colours: the function in index.html
const html = read("index.html"), from = html.indexOf("window.tfAccentColours = function");
const ctx = vm.createContext({ window: {} });
vm.runInContext(html.slice(from, html.indexOf("var hex = localStorage", from)), ctx);
const colours = ctx.window.tfAccentColours;
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const hex of ["#8E7CC3", "#F2B52E", "#EF4444", "#10B981", "#FFFFFF", "#000000", "#0F6B66", "#3B82F6", "#EC4899", "#FF8800"]) {
  const c = colours(hex, false);
  assert.ok(contrast(c.fill, c.ink) >= 4.5, `${hex}: button text ${contrast(c.fill, c.ink).toFixed(2)}`);
  assert.ok(contrast(c.text, "#FFFFFF") >= 4.5, `${hex}: link on white`);
  assert.equal(colours(hex, true).text, hex, "the picked colour itself on the dark theme");
}
assert.equal(colours("#0F6B66", false).fill, "#0F6B66", "a colour that is readable already is not touched");
assert.equal(colours("#F2B52E", false).fill, "#F2B52E", "a light colour keeps its shade and gets dark text");

// AI fit scores of the account into this browser's copy
const app = read("js/app/14-fit-score.js"), a = app.indexOf("function mergeSavedFits("), merge = vm.runInContext(`(${app.slice(a, app.indexOf("\n}", a) + 2)})`, vm.createContext({}));
const map = { "1|x:1": { score: 40, at: 100 }, "1|x:2": { score: 50, at: 900 }, "1|x:3": { score: 60, at: 100 } };
assert.equal(merge(map, [{ key: "x:1", profile_id: "1", at: 200, score: 82, band: "strong", summary: "s" }, { key: "x:2", profile_id: "1", at: 200, score: 10 }, { key: "x:3", profile_id: "1", at: 200, stale: true }, { key: "x:4", profile_id: "2", at: 5, score: 0, band: "weak" }, { key: "x:5", profile_id: "2", at: 5, stale: true }]), true);
assert.deepEqual(plain(Object.entries(map).map(([k, v]) => [k, v.score])), [["1|x:1", 82], ["1|x:2", 50], ["2|x:4", 0]], "newer wins, an outdated score goes, a score of 0 counts");
assert.equal(merge(map, [{ key: "x:1", profile_id: "1", at: 200, score: 82 }]), false, "nothing new: the page is not redrawn");

// Team forms
for (const w of forms.words) assert.ok(w.length === 3 && w.every((x) => typeof x === "string" && x.trim()), JSON.stringify(w));
for (const l of forms.lines) assert.ok(l.length === 3 && l[0] instanceof RegExp && l[1] && l[2], String(l[0]));
const seen = new Map();
for (const w of forms.words) { assert.ok(!seen.has(w[0]), "listed twice: " + w[0]); seen.set(w[0], 1); }
for (const [en, fr, nl] of [["Save quote", "Enregistrer le devis", "Offerte opslaan"], ["Replies due 5 Jan (8 days)", "Réponses attendues le 5 janv. (8 jours)", "Antwoorden verwacht op 5 jan (8 dagen)"],
  ["Expires 5 Mar 2027", "Expire le 5 mars 2027", "Verloopt op 5 mrt 2027"], ["No. 01234567 · Essex", "N° 01234567 · Essex", "Nr. 01234567 · Essex"], ["Fill in the tender, or take it out of the email.", "Complétez le marché, ou retirez-le du message.", "Vul de aanbesteding in, of haal het uit het bericht."],
  ["Friday 15 January 2027", "vendredi 15 janv. 2027", "vrijdag 15 jan 2027"], ["Expires soon", "Expire bientôt", "Verloopt binnenkort"], ["· Answered", "· A répondu", "· Opgenomen"],
  ["Line 2 unit", "Ligne 2, unité", "Regel 2, eenheid"], ["item", "item", "item"],
  ["Riverside Scaffolding Ltd", "Riverside Scaffolding Ltd", "Riverside Scaffolding Ltd"]]) assert.deepEqual([phrase(en, "fr"), phrase(en, "nl"), phrase(en, "en")], [fr, nl, en]);
assert.ok(html.indexOf("/team-i18n-forms.js") > 0 && html.indexOf("/team-i18n-forms.js") < html.indexOf("/team-i18n.js"), "the wording loads before the code that uses it");
console.log("ux_remaining_dec28_test: all passed");
