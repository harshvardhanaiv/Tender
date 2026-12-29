"use strict";
// Run: node tests/live_fixes_dec29_test.js   Faults seen on live on 29 Dec 2026 (scratch/LIVE_UX_TEST_2026-12-29.md, N2, N6, N8)
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const cut = (first) => { const a = app.indexOf("\n" + first); assert.ok(a >= 0, first); return app.slice(a, app.indexOf("\n}\n", a) + 3); };

// N2: a score saved before the correction is worked out again; a newer one, a checked one and the AI's are kept
const page = (cache, meta) => {
  const c = vm.createContext({ state: { fitCache: cache }, getActiveProfileMeta: () => meta, computeQuickFit: (r) => ({ score: r.description ? 45 : 32, band: "weak" }) });
  vm.runInContext(cut("function fitBandFor(") + cut("function pipelineItemFit(") + "\nthis.fit = pipelineItemFit;", c);
  return (i) => ({ ...c.fit({ tender_key: "k", fit_score: 100, fit_band: "strong", ...i }) });
};
assert.equal(page({}, {})({ old_fit: true, description: "cleaning" }).score, 45);
assert.equal(page({}, {})({}).score, 100, "scored with today's rules: kept");
assert.equal(page({}, null)({ old_fit: true }).score, 100, "no company profile to score against: the saved one stays");
assert.equal(page({ k: { quick: { score: 64, band: "possible" } } }, {})({ old_fit: true }).score, 64);
assert.equal(page({ k: { deep: { score: 25, band: "weak" } } }, {})({ old_fit: true }).score, 25);

// N8: the filters in French and Dutch
const { phrase } = require("../web/team-i18n.js"), pages = require("../web/page-i18n-words.js"), html = read("web/index.html");
assert.equal(phrase("All buyer types", "fr"), "Tous les types d'acheteurs");
assert.equal(phrase("Any dwellings", "nl"), "Elk aantal woningen");
assert.equal(phrase("Within 25 mi of London", "fr"), "À moins de 25 mi de Londres");
assert.equal(phrase("306 closed or awarded tenders not shown", "nl"), "306 gesloten of gegunde aanbestedingen niet getoond");
assert.equal(phrase("Leeds City Council", "fr"), "Leeds City Council", "a name is never changed");
for (const w of pages.words) assert.ok(w.length === 3 && w.every(Boolean), w[0]);
assert.ok(html.indexOf("/page-i18n-words.js") > 0 && html.indexOf("/page-i18n-words.js") < html.indexOf("/team-i18n.js"));
for (const id of ["selBuyerTypeFilter", "selPlanningSize", "selPlanningState", "selPlanningType", "selPlanningSort"]) {
  const sel = html.slice(html.indexOf(`id="${id}"`)), opts = [...sel.slice(0, sel.indexOf("</select>")).matchAll(/<option[^>]*>([^<]+)</g)].map((m) => m[1].replace(/&amp;/g, "&"));
  assert.ok(opts.length > 2 && opts.every((o) => phrase(o, "fr") !== o), `${id}: ${opts.filter((o) => phrase(o, "fr") === o)}`);
}
// N6: the faint colours are gone from these places
assert.ok(!/#d97706[^"]*">\$\{esc\(r\.ends\)/.test(app) && !/\.cx-flag--need \{ color: var\(--gold/.test(read("web/connections.css")));
console.log("live_fixes_dec29_test: all passed");
