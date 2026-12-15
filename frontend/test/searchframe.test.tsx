// What stands around the Tender search results (src/screens/SearchFrame.tsx) draws exactly what the old views draw from
// the same models: tableHeadHtml() / tableColsHtml() (web/js/app/15-row-fields-table.js), searchWaitHtml() and
// resultsTotalHtml() (12-results-status.js), hiddenHintHtml() (26-date-status-filters.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { HiddenHint, ResultsTotal, SearchLine, SearchWait, TableCols, TableHead } from "../src/screens/SearchFrame";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const columns = joined.match(/\nconst TABLE_COLUMNS = \{[\s\S]*?\n\};\n/);
if (!columns) throw new Error("no TABLE_COLUMNS in app.js");
const V = fromAppJs(["tableHeadHtml", "tableColsHtml", "tableHeaderModel", "sortHeaderBase", "tableColumnKey", "searchWaitHtml", "loadingNoteViewHtml",
  "resultsTotalHtml", "hiddenStatusViewHtml", "looseHintViewHtml", "profileSearchNoteViewHtml", "hiddenHintHtml",
  "searchLineHtml", "searchProgressDetailHtml", "searchProgressDetailModel"], columns[0]);
const F: any = require(path.join(here, "..", "test", "searchframe.fixtures.cjs"));

// What tableHeaderModel() reads, as globals (the old scripts' own globals)
const T: Record<string, string> = { th_ai_fit: "Keyword Score", th_value: "Value", th_title: "Title", th_authority: "Authority", th_published: "Published",
  th_source: "Source", th_ai_score: "AI Deep Score", th_procedure: "Procedure", th_days_left: "Days Left", th_status: "Status", th_pipeline: "Pipeline" };
const G = globalThis as any;
function headerModel(scope: string, o: any = {}): any {
  G.t = (k: string) => (o.T || T)[k] ?? k;
  G.state = { sort: o.sort ?? null };
  G._colLive = o.live || {};
  G._thWidths = o.th || {};
  G._colDragKey = o.drag ?? null;
  G._selectAllTip = o.tip ?? null;
  Object.defineProperty(G, "localStorage", { configurable: true, value: { getItem: () => (o.saved === undefined ? null : o.saved) } });
  return V.tableHeaderModel(scope, o.fitOn, o.labelScope);
}

const SORTS = [null, "fit_deep_desc", "fit_deep_asc", "title_asc", "title_desc", "value_asc", "value_desc", "published_desc", "authority_asc",
  "supplier_desc", "duration_asc", "award_date_desc"];
function headerModels(): any[] {
  const out: any[] = [...F.heads];
  for (const scope of ["all", "supplier", "buyer", "nonsense"]) {
    for (const sort of SORTS) {
      out.push(headerModel(scope, { sort }));
      out.push(headerModel(scope, { sort, fitOn: true }));
      out.push(headerModel(scope, { sort, fitOn: false }));
    }
    out.push(headerModel(scope, { saved: JSON.stringify({ "col-title": 400, "col-source": 0, "col-value": null }) }));
    out.push(headerModel(scope, { live: { "col-title": 410 }, th: { "col-title": 410 }, drag: "col-title", tip: "Untick every tender in this list" }));
    out.push(headerModel(scope, { saved: "{}", labelScope: scope === "all" ? "supplier" : "all", sort: "value_asc" }));
    // translations that carry their own arrow, and odd characters
    out.push(headerModel(scope, { sort: "title_desc", T: { ...T, th_title: "Titel ↕", th_ai_fit: `<b>Fit</b> & "score" ↕`, th_source: F.evil } }));
    out.push(headerModel(scope, { sort: "fit_deep_asc", fitOn: true, T: { ...T, th_ai_fit: `<b>Fit</b> ↕` } }));
  }
  return out;
}

const head = (m: any) => renderToStaticMarkup(<table><colgroup><TableCols {...m} /></colgroup><thead><TableHead {...m} /></thead></table>);
const headOld = (m: any) => `<table><colgroup>${V.tableColsHtml(m)}</colgroup><thead>${V.tableHeadHtml(m)}</thead></table>`;

test("the table header is drawn exactly as tableHeadHtml() / tableColsHtml() draw it, for every scope and sort", () => {
  const models = headerModels();
  for (const [i, m] of models.entries()) sameHtml(head(m), headOld(m), `header ${i}`, { space: true });
  assert.ok(models.length > 150);
  // the model itself follows what updateSortHeader() and updateFitColumnVisibility() wrote in place
  const all = headerModel("all", { sort: "fit_deep_asc" });
  const fit = all.cols.find((c: any) => c.id === "fit");
  assert.equal(fit.text, "Keyword Score ↑");
  assert.equal(fit.sorted, true);
  const off = headerModel("all", { sort: "fit_deep_desc", fitOn: false }).cols.find((c: any) => c.id === "fit");
  assert.equal(off.text, "Keyword Score ↕");
  assert.equal(off.sorted, false);
  const sup = headerModel("supplier", { sort: "authority_desc" }).cols.find((c: any) => c.id === "authority");
  assert.equal(sup.text, "Buyer / Authority ↓");
  assert.equal(headerModel("all", { saved: '{"col-title":400}' }).cols.find((c: any) => c.id === "title").colWidth, "400px");
  assert.equal(headerModel("all").cols.at(-1).resizer, false, "the last column has no handle");
});

test("the loading rows and cards are drawn exactly as searchWaitHtml() draws them", () => {
  for (const [i, m] of F.waits.entries()) {
    const react = renderToStaticMarkup(m.card ? <div><SearchWait {...m} /></div> : <table><tbody><SearchWait {...m} /></tbody></table>);
    const old = m.card ? `<div>${V.searchWaitHtml(m)}</div>` : `<table><tbody>${V.searchWaitHtml(m)}</tbody></table>`;
    sameHtml(react, old, `wait ${i}`, { space: true });
  }
  assert.equal(F.waits.length, 16);
});

test("the line above the results is drawn exactly as resultsTotalHtml() draws it", () => {
  // white space counts here: the old markup has no line breaks of its own, and the spaces between the parts show
  for (const [i, m] of F.totals.entries()) sameHtml(renderToStaticMarkup(<ResultsTotal {...m} />), V.resultsTotalHtml(m), `total ${i}`);
  assert.equal(renderToStaticMarkup(<ResultsTotal {...({ none: true } as any)} />), "");
});

test("the bars that say what a filter hides are drawn exactly as hiddenHintHtml() draws them", () => {
  for (const [i, h] of F.hints.entries()) sameHtml(renderToStaticMarkup(<HiddenHint {...h} />), V.hiddenHintHtml(h.kind, h.m), `hint ${i}`);
});

test("no markup from the data reaches the page, and the clicks the old code listens for are there", () => {
  const all = [
    ...headerModels().map(head), ...F.waits.map((m: any) => renderToStaticMarkup(<SearchWait {...m} />)),
    ...F.totals.map((m: any) => renderToStaticMarkup(<ResultsTotal {...m} />)), ...F.hints.map((h: any) => renderToStaticMarkup(<HiddenHint {...h} />)),
  ].join("");
  const old = [
    ...headerModels().map(headOld), ...F.waits.map((m: any) => V.searchWaitHtml(m)), ...F.totals.map((m: any) => V.resultsTotalHtml(m)),
    ...F.hints.map((h: any) => V.hiddenHintHtml(h.kind, h.m)),
  ].join("");
  for (const html of [all, old]) {
    assert.equal(html.includes("<img src=x"), false);
    assert.equal(html.includes("<b>Fit</b>"), false);
    assert.equal(/\son[a-z]+="/.test(html), false, "no inline handlers");
  }
  for (const a of ['id="chkSelectAllResults"', 'class="col-resizer"', "col-resizer is-resizing", 'id="thFit"', 'id="thValue"', 'id="th_title"', "th--sortable",
    "data-term=", "data-show-new=", "data-show-all-status=", "data-toggle-loose=", 'data-relax-filter="valuemax"', 'data-relax-filter="distance-unknown"',
    'data-relax-filter="distance-partly"', "skel-row", "skel-card", "search-wait-row"]) {
    assert.ok(all.includes(a), a);
  }
});

test("the search progress line is drawn as searchLineHtml() draws it", () => {
  const bad = `<b>"x"</b> & 'y'`;
  const list: any[] = [{ label: "Find a Tender", status: "ok", count: 1200 }, { label: bad, status: "running" }, { label: "Sell2Wales", status: "timeout" },
    { label: "Empty one", status: "empty", count: 0 }, { label: "Waiting", status: "pending" }];
  const details = [V.searchProgressDetailModel(list), V.searchProgressDetailModel(list.slice(0, 1)), V.searchProgressDetailModel(list.slice(1, 2)), null];
  const lines: any[] = [
    { kind: "finished", shown: "12 tenders", failed: ["Find a Tender", bad], late: true }, { kind: "finished", shown: "1 tender", failed: ["X"], late: false },
    { kind: "complete", text: "Search complete: " + bad }, { kind: "stopped", label: "Stopped", detail: bad }, { kind: "paused", label: "Paused", detail: "3 of 5 portals finished" },
    { kind: "background", stillOut: bad, slow: true, left: 1, saved: "" }, { kind: "background", stillOut: "A, B", slow: false, left: 2, saved: bad },
    { kind: "background", stillOut: "", slow: false, left: 1, saved: "" },
    ...details.map((detail, i) => ({ kind: "searching", done: i, all: 5, wait: i ? " — waiting on " + bad : "", detail })),
  ];
  for (const [i, v] of lines.entries()) sameHtml(renderToStaticMarkup(<SearchLine {...v} />), V.searchLineHtml(v), "line " + i + " " + v.kind);
  assert.equal(V.searchProgressDetailModel([]), null);
});
