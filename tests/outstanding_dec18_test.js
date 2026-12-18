"use strict";
/* Run: node tests/outstanding_dec18_test.js
   Outstanding issues 18 Dec, N10: the Summary of a pre-market notice froze the tab at "Reading tender details… 0.0s".
   The page's extra blocks (notice banner, key facts) are redrawn by a MutationObserver on the page body. The notice
   banner carried no key, so it never matched the "already drawn" check: it was removed and added again, which woke the
   observer again, without end. */
const assert = require("node:assert/strict");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");

// the banner is drawn with the page's key, like every other extra block
assert.match(app, /"ws-extra ws-extra--notice", \{ notice: "pre_market", view, key \}, "noticeBanner"/);
// "already drawn" means every extra block on the page is for this view and this tender
assert.match(app, /extras\.every\(e => e\.dataset\.view === view && e\.dataset\.key === key\)\) return;/);
// a safety net: the observer gives up after 20 redraws in a row
assert.match(app, /if \(burst\+\+ > 20\) return;/);

// The check itself, on the blocks a notice's Summary draws (banner first, then key facts): the old test looked at the first
// block only, which had no key, so it always redrew; the new one is satisfied once both are drawn.
const blocks = [{ dataset: { notice: "pre_market", view: "summary", key: "k" } }, { dataset: { view: "summary", key: "k" } }];
const oldDrawn = (b) => b[0].dataset.view === "summary" && b[0].dataset.key === "k";
const newDrawn = (b) => b.length > 0 && b.every(e => e.dataset.view === "summary" && e.dataset.key === "k");
assert.equal(oldDrawn([{ dataset: { notice: "pre_market", view: "summary" } }]), false);
assert.equal(newDrawn(blocks), true);
assert.equal(newDrawn([blocks[0], { dataset: { view: "clarifications", key: "k" } }]), false);
console.log("outstanding_dec18_test: ok");
