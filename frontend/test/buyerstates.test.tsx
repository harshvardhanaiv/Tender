// The buyer workspace's small states (Phase 3 step 12) draw exactly what the old views draw: the category suggestions
// (suggestViewHtml(suggestModel())), Market Radar's loading and error box (radarStateViewHtml()) in buyer-workspace.js,
// and the New engagement dialog's error line (badNoteViewHtml()) in buyer-engagement.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { RadarState, Suggestions, VerifyNote } from "../src/screens/BuyerRadar";
import { BadNote } from "../src/screens/BuyerEngagement";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
(globalThis as any).location ??= { href: "", hash: "" };
const BW: any = require(path.join(here, "..", "..", "web", "buyer-workspace.js"));
const doc = (globalThis as any).document;
(globalThis as any).document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null };
require(path.join(here, "..", "..", "web", "buyer-engagement.js"));
if (!doc) delete (globalThis as any).document;
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("the category suggestions are drawn exactly as suggestViewHtml() draws them", () => {
  const items = [
    { group: "Categories", label: "Housing repairs", meta: "Responsive repairs" },
    { group: "Categories", label: evil, meta: evil },
    { group: "CPV codes", label: "Repair and maintenance services", meta: "50000000 · 12 awards" },
    { group: "Search", label: "Search award titles for “gas”", meta: "" },
  ];
  for (const active of [-1, 0, 3]) {
    const m = BW.suggestModel(items, active, "radarPick");
    sameHtml(draw(<Suggestions m={m} />), wrap(BW.suggestViewHtml(m)), `suggest ${active}`);
  }
  for (const m of [BW.suggestModel([], -1, "x"), { empty: evil, rows: [] }]) sameHtml(draw(<Suggestions m={m} />), wrap(BW.suggestViewHtml(m)), "empty");
  assert.equal(BW.suggestModel(items, 3, "p").rows.filter((r: any) => r.head != null).length, 3, "one heading per group");
});

test("Market Radar's loading and error box and the engagement notes are drawn as before", () => {
  for (const m of [{ kind: "loading" }, { kind: "error", message: "Network error" }, { kind: "error", message: evil }]) {
    sameHtml(draw(<RadarState m={m as any} />), wrap(BW.radarStateViewHtml(m)), `radar ${m.kind}`);
  }
  for (const text of ["", "Enter a CPV code or some words to describe the category.", evil]) {
    sameHtml(draw(<BadNote m={{ text }} />), wrap(BW.engagement.badNoteViewHtml({ text })), "bad note");
  }
  const msg = evil;
  sameHtml(draw(<VerifyNote m={{ message: msg }} />), wrap(`<strong>Planning an engagement needs a verified public-body account.</strong> ${BW.esc(msg)}`), "verify note");
});
