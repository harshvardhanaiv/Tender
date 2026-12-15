// History (src/screens/History.tsx) draws exactly what historyListHtml() / recentViewsHtml() in 38-history.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { HistoryEmpty, HistoryList, HistoryState, RecentViews } from "../src/screens/History";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const H = fromAppJs(["serverDate", "historyListHtml", "recentViewsHtml", "groupHistoryRuns", "historyStateHtml", "historyEmptyHtml"]);
const now = Date.parse("2026-12-10T15:00:00Z");
const evil = `<img src=x onerror=alert(1)> & "q"`;
const runs: any[] = [
  { id: 1, type: "proposal", company: "Acme Ltd", tender_title: "Roads maintenance", created_at: "2026-12-10T14:00:00Z", source: "fts", resource_id: "a1", doc_count: 3 },
  { id: 2, type: "proposal", company: "Acme Ltd", tender_title: "Roads maintenance", created_at: "2026-12-10T10:00:00Z", source: "fts", resource_id: "a1", doc_count: 1 },
  { id: 3, type: "summary", company: "Beta", tender_title: "Roads maintenance", created_at: "2026-12-10T09:00:00Z", source: "fts", resource_id: "a1" },
  { id: 4, type: "analysis", company: "", tender_title: "Library refurbishment works", created_at: "2026-12-09T09:00:00Z" },
  { id: 5, type: "deep", tender_title: "Library refurbishment works", created_at: "2026-12-09T08:00:00Z" },
  { id: 6, type: "weird", company: evil, tender_title: evil, created_at: "2026-11-01T08:00:00Z", source: "x", resource_id: evil },
  { id: 7, type: "", tender_title: "", created_at: "2025-11-01T08:00:00Z" },
  { id: 8, type: "summary", tender_title: "Short", created_at: "2026-12-04T08:00:00Z" },
  { id: 9, type: "summary", tender_title: "Short", created_at: "2026-12-04T07:00:00Z" },
];

test("the History list is drawn exactly as 38-history.js draws it", () => {
  const sets = [runs, runs.slice(0, 1), runs.slice(2), [], runs.slice().reverse()];
  for (const [i, items] of sets.entries()) {
    const groups = H.groupHistoryRuns(items);
    sameHtml(renderToStaticMarkup(<HistoryList groups={groups} now={now} />), H.historyListHtml({ groups, now }), `set ${i}`, { space: true });
  }
});

test("Recently viewed is drawn exactly as 38-history.js draws it", () => {
  const items: any[] = [
    { kind: "tender", title: "Boiler servicing", sub: "Leeds City Council", views: 3 },
    { kind: "buyer", title: "Leeds", sub: "", views: 1 },
    { kind: "supplier", title: evil, sub: evil },
  ];
  const ago = ["just now", "5 min ago", evil];
  for (const rv of [{ items, ago }, { items: [], ago: [] }]) {
    sameHtml(renderToStaticMarkup(<RecentViews {...rv} />), H.recentViewsHtml(rv), "recent", { space: true });
  }
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<HistoryList groups={H.groupHistoryRuns(runs)} now={now} />);
  assert.ok(!html.includes("<img") && html.includes("&lt;img"));
});

test("a saved time with no zone is UTC, in both History views (live test 14 Dec: History showed UTC)", async () => {
  const { serverDate } = await import("../src/format");
  for (const f of [serverDate, H.serverDate]) {
    assert.equal(f("2026-12-14T10:30:00").toISOString(), "2026-12-14T10:30:00.000Z");
    assert.equal(f("2026-12-14 10:30:00.123456").toISOString(), "2026-12-14T10:30:00.123Z");
    assert.equal(f("2026-12-14T10:30:00+01:00").toISOString(), "2026-12-14T09:30:00.000Z");
    assert.equal(f("2026-12-14T10:30:00Z").toISOString(), "2026-12-14T10:30:00.000Z");
  }
  const draw = (r: any) => renderToStaticMarkup(<HistoryList groups={[{ latest: r, runs: [r] }]} now={Date.parse("2026-12-14T12:00:00Z")} />);
  const local = new Date(Date.UTC(2026, 11, 14, 10, 30)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  assert.ok(draw({ id: 1, type: "summary", tender_title: "T", created_at: "2026-12-14T10:30:00" }).includes(local));
});

test("the History loading, error and empty lines are drawn as 38-history.js draws them", () => {
  for (const v of [{ kind: "loading" }, { kind: "error", text: "Error: " + evil }, { kind: "error", text: "" }])
    sameHtml(renderToStaticMarkup(<HistoryState {...v} />), H.historyStateHtml(v), "state " + v.kind);
  for (const v of [{ icon: "🕘", text: "Nothing viewed matches that." }, { icon: "🔍", text: evil }])
    sameHtml(renderToStaticMarkup(<HistoryEmpty {...v} />), H.historyEmptyHtml(v), "empty " + v.icon);
});
