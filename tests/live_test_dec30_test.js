"use strict";
// Run: node tests/live_test_dec30_test.js   Live test of 30 Dec 2026: badges in dark mode, the Watching count, supplier dates
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const { phrase } = require("../web/team-i18n.js");

// a badge that stays pale in dark mode has ink that stays dark
const css = read("web/pages.css");
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
for (const cls of [".sp-badge", ".hs-badge"]) {
  const rule = css.slice(css.indexOf(`\n${cls} {`)).split("}")[0];
  const bg = /background: (#\w{6})/.exec(rule), ink = /[^-]color: (#\w{6})/.exec(rule);
  assert.ok(bg && ink, `${cls} sets both of its colours: ${rule}`);
  const [a, b] = [lum(bg[1]), lum(ink[1])].sort((x, y) => y - x);
  assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${cls} can be read`);
}

// the Watching column's number has no words that wrap or stay English
const pipe = read("web/js/app/19-pipeline-dashboard.js");
assert.ok(!/entities\.length\} watched` : ""\}`,\n/.test(pipe) && pipe.includes("` + ${entities.length}` : \"\"}`"), "the count is a number only");
assert.ok(pipe.includes("countTitle") && read("frontend/src/screens/PipelineBoard.tsx").includes("title={col.countTitle || undefined}"));
assert.equal(phrase("1 watched", "nl"), "1 gevolgd");
assert.equal(phrase("3 watched", "fr"), "3 suivi(s)");

// a supplier's latest award is dated the UK way, in every language
const src = read("web/team-suppliers.js"), at = src.indexOf("  function shortDate(");
const c = vm.createContext({});
vm.runInContext(src.slice(at, src.indexOf("\n  }\n", at) + 4), c);
assert.equal(c.shortDate("2026-10-15"), "15 Oct 2026");
assert.ok(src.includes("esc(shortDate(r.latest) || r.latest)"));
assert.equal(phrase("For example: Roof repairs (15 Oct 2026)", "nl"), "Bijvoorbeeld: Roof repairs (15 okt 2026)");
assert.equal(phrase("For example: Roof repairs (15 Oct 2026)", "fr"), "Par exemple : Roof repairs (15 oct. 2026)");
assert.equal(phrase("For example: Roof repairs (phase 2)", "fr"), "Par exemple : Roof repairs (phase 2)");
console.log("live_test_dec30_test: all passed");
