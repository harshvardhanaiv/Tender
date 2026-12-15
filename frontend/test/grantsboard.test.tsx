// Grants board (src/screens/GrantsBoard.tsx) draws exactly what boardViewHtml() in web/grants-board.js draws from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { GrantsBoard } from "../src/screens/GrantsBoard";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "grants-board.js"), "utf8");
const win: any = {};
vm.runInNewContext(src, { window: win, document: { getElementById: () => null } });
const G = win.TFGrantsBoard;

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const items = [
  { label: "a", name: "Frontier <AI>", funder: "Innovate UK", stage: "applying", notes: 'Call "Sam"\nback', remind: true, listed: true, ongoing: false, close_date: "2026-11-02", days_left: 5, min_award: 150000, max_award: 350000 },
  { label: "b", name: "Old", funder: null, stage: "interested", notes: "", remind: false, listed: false },
  { label: "c", name: "Rolling", funder: "F", stage: "submitted", remind: true, listed: true, ongoing: true, total_award: 3800000 },
  { label: evil, name: evil, funder: evil, stage: "awarded", notes: evil, listed: true, close_date: evil, days_left: 0, max_award: 9000 },
  { label: "e", name: "x", stage: "applying", listed: true, close_date: "2027-01-01", days_left: -3, min_award: 20000 },
  { label: "f", name: "y", stage: "not_funded", listed: true, close_date: "2027-01-01", days_left: 1, min_award: 5, max_award: 5 },
  { label: "g", name: "z", stage: "interested", listed: true, close_date: "2027-01-01", days_left: 40 },
];

function check(its: any, stages: any[], failed: boolean, label = "board") {
  const st = G._state;
  st.items = its; st.stages = stages; st.failed = failed;
  const m = JSON.parse(JSON.stringify(G.boardModel()));
  sameHtml(renderToStaticMarkup(<GrantsBoard m={m} />), G.boardViewHtml(m), label, { space: true });
  return m;
}

test("the board with every kind of card", () => {
  const m = check(items, [], false);
  assert.equal(m.kind, "board");
  assert.equal(m.stats.soon, 1);
  const html = renderToStaticMarkup(<GrantsBoard m={m} />);
  assert.ok(!html.includes("<img"), "grant text is escaped");
});

test("stages from the server, including odd ones", () => {
  check(items, [["interested", "Interested"], ["x<", "X & Y"]], false);
});

test("loading, failed and empty", () => {
  assert.equal(check(null, [], false).kind, "loading");
  assert.equal(check([], [], false).kind, "empty");
  assert.equal(check([], [], true).kind, "failed");
  assert.equal(check(items, [], true).kind, "failed");
});

test("the HTML is what boardHtml() gave before", () => {
  G._state.items = items; G._state.stages = []; G._state.failed = false;
  assert.equal(G.boardHtml(), G.boardViewHtml(G.boardModel()));
  assert.equal(G.cardHtml(items[0], [["applying", "Applying"]]), G.cardViewHtml(G.cardModel(items[0], [["applying", "Applying"]])));
});
