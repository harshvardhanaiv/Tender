"use strict";
// Run: node tests/live_retest_dec29_test.js   Live retest of 29 Dec 2026: F3 header, F5 layout, F6 dates and colours, F7 one age
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const fn = (src, name) => { const i = src.indexOf(`function ${name}(`); return src.slice(i, src.indexOf("\n}\n", i) + 2); };

// F3: the header names the portal, never its code
const ws = read("web/js/app/49-tender-workspace.js");
const c = vm.createContext({ SOURCES_LABEL: { find_tender: "Find a Tender (UK)" } });
vm.runInContext(fn(ws, "wsSourceName"), c);
assert.equal(c.wsSourceName({ source: "find_tender" }), "Find a Tender (UK)");
assert.equal(c.wsSourceName({ source: "x", source_label: "Portal X" }), "Portal X");
assert.equal(c.wsSourceName({ source: "custom" }), "Added by you");
assert.equal(c.wsSourceName({ source: "old_portal" }), "old portal");
assert.equal(c.wsSourceName({}), "");
const history = read("web/js/app/38-history.js");
assert.equal(history.split("contracting_authority: d.contracting_authority").length - 1, 4, "all four kinds of saved item carry the buyer");

// F6: a date inside a text is written the UK way
const prof = read("web/js/app/41-profile-page.js");
vm.runInContext(fn(prof, "ukDay") + fn(prof, "ukDates"), c);
assert.equal(c.ukDates("2026-12-10 to 2028-12-09"), "10 Dec 2026 to 9 Dec 2028");
assert.equal(c.ukDates("24 months"), "24 months");
assert.equal(c.ukDates("—"), "—");
assert.ok(prof.includes("ukDates(a.contract_duration)") && prof.includes("ukDates(a.date_signed"));

// F5: each badge has its own row, and the country filter keeps the width of its English words
const css = read("web/pages.css"), words = read("web/page-i18n-words.js");
assert.ok(/\.dash-card__top \{ display: grid !important;/.test(css) && css.includes("content: attr(data-en)"));
assert.ok(read("web/search-filters.js").includes("dataset.en"));
const [, fr, nl] = words.match(/\["Bidding", "([^"]+)", "([^"]+)"\]/);
assert.ok(fr.length <= 9 && nl.length <= 9, "a stage name fits one line of its column");
for (const cls of [".funding-attribution a", ".ab-company__note", ".search-scope-dropdown-item.active", ".ab-card__file-pill", ".pg-cal-link"])
  assert.ok(css.slice(css.indexOf("F6: text that was too faint")).includes(cls), cls);

// F7: one age for a portal's stored list
assert.ok(read("web/js/app/21-search-run.js").includes("!(storedList[p.id] && storedList[p.id].stored_rows)"));
// 28 Dec report 3: a long placeholder counts too, on the page as in the Word file
const long = `[CONFIRM: ${"the bidder agrees to the terms ".repeat(12)}]`;
const c2 = vm.createContext({});
vm.runInContext(fn(read("web/js/app/29-bid-run.js"), "countUnresolvedPlaceholdersInText"), c2);
assert.equal(c2.countUnresolvedPlaceholdersInText(`a ${long} b [NEEDS INPUT: name] c [1] [x] [link](http://x)`), 2);
for (const f of ["29-bid-run.js", "30-bid-proposal.js", "31-bid-checks.js"]) assert.ok(!/\]\)\[\^\\\[\\\]\\n\]\{2,240\}/.test(read("web/js/app/" + f)), f);
console.log("live_retest_dec29_test: all passed");
