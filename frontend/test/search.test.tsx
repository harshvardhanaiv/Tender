// Tender search (src/screens/Search.tsx) draws exactly what resultsListHtml(), paginationHtml() and
// possibleDuplicatesHtml() in web/js/app/17-result-rows.js and 18-results-render.js draw from the same models.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchCards, SearchDups, SearchPager, SearchRows } from "../src/screens/Search";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
// the one-line constants the views use, taken from app.js as they are
const consts = ["PORTAL_ISSUE_HTML", "NOT_AVAILABLE_HTML", "_naCell", "VALUE_FROM_DESC_HTML", "PLACE_BADGE_STYLE"].map((n) => {
  const m = joined.match(new RegExp(`\\nconst ${n} = .*;\\n`));
  if (!m) throw new Error(`no const ${n} in app.js`);
  return m[0];
}).join("");
const V = fromAppJs(["resultsListHtml", "matchGroupHeaderHtml", "resultRowHtml", "resultCardHtml", "resultCardMetaHtml", "resultTitleCellHtml",
  "resultSelectHtml", "supplierScopeBuyerHtml", "allScopeBuyerHtml", "findSuppliersAttrs", "correctsLinkViewHtml", "sourceBadgeHtml", "emptyStateHtml",
  "paginationHtml", "possibleDuplicatesHtml", "daysLeftHtml", "watchlistBtnViewHtml", "trackBtnViewHtml", "deepAlertChipHtml", "distanceBadgeViewHtml",
  "fitBarViewHtml", "fitBadgeViewHtml", "valueCellClass", "valueVatNoteHtml", "valueUnstatedBadgeHtml", "editedAfterDeadlineBadgeHtml"], consts);
const F: any = require(path.join(here, "..", "test", "search.fixtures.cjs"));

const draw = (m: any) => renderToStaticMarkup(m.view === "card" ? <SearchCards {...m} /> : <SearchRows {...m} />);
// the table body is a <tbody>: the comparison reads both as the inside of one
const asOld = (m: any) => V.resultsListHtml(m);

test("the results table and cards are drawn exactly as resultsListHtml() draws them", () => {
  let n = 0;
  for (const [i, m] of F.lists.entries()) {
    sameHtml(draw(m), asOld(m), `list ${i} (${m.view})`, { space: true });
    n++;
  }
  assert.ok(n >= 14);
});

test("every row and every card on its own", () => {
  for (const [i, r] of F.rows.entries()) {
    const m = { view: "table", cols: 12, items: [{ row: r }], empty: null };
    sameHtml(draw(m), asOld(m), `row ${i} (${r.scope})`, { space: true });
  }
  for (const [i, c] of F.cards.entries()) {
    const m = { view: "card", cols: 12, items: [{ row: c }], empty: null };
    sameHtml(draw(m), asOld(m), `card ${i}`, { space: true });
  }
});

test("a value of £10bn or more gets the smaller figures that keep it on one line, in both drawings", () => {
  for (const [text, long] of [["£60,000,000,000", true], ["£9,999,999,999", false], ["£30,000,000", false], ["Not available", false], ["750 000 000.00 NOK a year", false], ["", false]] as const) {
    const m = { view: "table", cols: 12, items: [{ row: { ...F.rows[0], value: { text, fromDesc: false, vat: "" } } }], empty: null };
    sameHtml(draw(m), asOld(m), text, { space: true });
    assert.equal(draw(m).includes("td--value-long"), long, text);
  }
});

test("the pager is drawn exactly as paginationHtml() draws it", () => {
  for (const [i, p] of F.pagers.entries()) sameHtml(renderToStaticMarkup(<SearchPager {...p} />), V.paginationHtml(p), `pager ${i}`, { space: true });
});

test("the possible duplicates are drawn exactly as possibleDuplicatesHtml() draws them", () => {
  for (const [i, d] of F.dups.entries()) sameHtml(renderToStaticMarkup(<SearchDups {...d} />), V.possibleDuplicatesHtml(d), `dups ${i}`, { space: true });
});

test("no markup from the data reaches the page", () => {
  const all = F.lists.map(draw).join("") + F.dups.map((d: any) => renderToStaticMarkup(<SearchDups {...d} />)).join("");
  assert.equal(all.includes("<img src=x"), false);
  assert.equal(all.includes('onerror="'), false);
  assert.equal(all.includes("onclick"), false, "no inline handlers: buyer and supplier links are data attributes");
  const old = F.lists.map(asOld).join("");
  assert.equal(old.includes("<img src=x"), false);
  assert.equal(old.includes("onclick"), false);
});

test("a ticked row stays ticked: the box follows the state, and rows keep their keys", () => {
  const ticked = draw({ view: "table", cols: 12, items: [{ row: F.rows[1] }], empty: null });
  assert.match(ticked, /<input[^>]*class="result-select"[^>]*checked=""/);
  assert.match(ticked, /class="tr--critical tr--active tr--watchlist tr--selected"/);
});
