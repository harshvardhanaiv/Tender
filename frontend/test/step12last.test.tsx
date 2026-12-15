// The last Phase 3 step 12 pieces draw exactly what their old views draw: the Get started card (web/getting-started.js),
// a tour step's text, a pipeline pill, the Summary made-for-another-company note, the upload box's file chips and the
// bid's "Your prices" card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidPrices, FileChips, GettingStarted, NoticeBanner, PillCount, SummaryStale, TourText, WsAsk, WsFacts, WsKpis } from "../src/screens/Labels";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const GS: any = require(path.join(here, "..", "..", "web", "getting-started.js"));
const V = fromAppJs(["tourTextParts", "tourTextHtml", "pillCountHtml", "summaryStaleHtml", "fileChipsHtml", "bidPricesModel", "bidPricesHtml"],
  "const _PRICE_COL_RE = /unit\\s*price|price|rate|total|amount/i;\nconst _QTY_COL_RE = /\\b(qty|quantity|units?)\\b/i;");
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("the Get started card is drawn exactly as viewHtml() draws it", () => {
  for (const done of [{}, { profile: true }, { profile: true, search: true }]) {
    const m = GS.model(done);
    sameHtml(draw(<GettingStarted {...m} />), wrap(GS.viewHtml(m)), JSON.stringify(done));
  }
  assert.equal(GS.model({ search: true }).pct, 33);
});

test("tour text, pills, the Summary note and file chips are drawn as before", () => {
  for (const d of ["Plain text only.", "Type here — e.g. <em>software, roads</em>. Press Enter.", "Searches <strong>21+ portals</strong> and <em>more</em>", evil]) {
    const parts = V.tourTextParts(d);
    sameHtml(draw(<TourText parts={parts} />), wrap(V.tourTextHtml(parts)), d);
  }
  assert.deepEqual(V.tourTextParts("a <em>b</em> c"), [{ text: "a ", tag: "" }, { text: "b", tag: "em" }, { text: " c", tag: "" }]);
  for (const m of [{ label: "Tenders", count: "3" }, { label: evil, count: "0" }]) sameHtml(draw(<PillCount {...m} />), wrap(V.pillCountHtml(m)), "pill");
  for (const m of [{ other: "Acme Ltd", now: "AIV Test Co", cost: "2 credits" }, { other: evil, now: evil, cost: "" }]) {
    sameHtml(draw(<SummaryStale {...m} />), wrap(V.summaryStaleHtml(m)), "stale");
  }
  for (const names of [[], ["spec.pdf"], ["a.docx", evil]]) sameHtml(draw(<FileChips names={names} />), wrap(V.fileChipsHtml({ names })), "chips");
});

test("the Your prices card is drawn exactly as bidPricesHtml() draws it", () => {
  const sch = [
    { sheet: "Lot 1", header: ["Item", "Description", "Qty", "Unit price"], rows: [["Laptop", "14in", "10", ""], ["", "", "", ""], [evil, "Dock", "2", ""]] },
    { header: ["Service", "Rate"], rows: [["Support", ""]] },
  ];
  for (const saved of [{}, { prices: { "0:0": 650, "1:0": "12.5" }, text: "Dock: 80\n" + evil }]) {
    const m = V.bidPricesModel(sch, saved);
    sameHtml(draw(<BidPrices {...m} />), wrap(V.bidPricesHtml(m)), "prices", { space: true });
  }
  const m = V.bidPricesModel(sch, {});
  assert.equal(m.blocks[0].rows.length, 2, "empty lines are left out");
  assert.equal(m.blocks[0].rows[0].label, "Laptop - 14in");
  assert.equal(m.blocks[1].sheet, "Price schedule");
});

test("the workspace's extra blocks are drawn exactly as their old views draw them", () => {
  const W = fromAppJs(["preMarketBannerModel", "noticeBannerInnerHtml", "wsFactsInnerHtml", "wsAskInnerHtml", "wsKpisInnerHtml"]);
  const rows = [{ description: "Speculative notice. Register by emailing a@example.test and b@example.test", title: "Services" }, { title: "Plain" }, { description: evil }];
  for (const row of rows) for (const compact of [true, false]) {
    const m = W.preMarketBannerModel(row, compact);
    sameHtml(draw(<NoticeBanner {...m} />), wrap(W.noticeBannerInnerHtml(m)), "banner", { space: true });
  }
  assert.deepEqual(W.preMarketBannerModel(rows[0], false).emails, ["a@example.test", "b@example.test"]);
  for (const r of [[{ label: "Buyer", value: "Kent County Council" }], [{ label: "Value", value: evil }, { label: "Portal", value: "Find a Tender" }]]) {
    sameHtml(draw(<WsFacts rows={r} />), wrap(W.wsFactsInnerHtml({ rows: r })), "facts");
  }
  for (const m of [{ fold: false, draft: "" }, { fold: true, draft: "Regarding the tender…\n" + evil }]) {
    sameHtml(draw(<WsAsk {...m} />), wrap(W.wsAskInnerHtml(m)), "ask", { space: true });
  }
  for (const m of [{ total: 7, done: 0 }, { total: 3, done: 3 }]) sameHtml(draw(<WsKpis {...m} />), wrap(W.wsKpisInnerHtml(m)), "kpis", { space: true });
});
