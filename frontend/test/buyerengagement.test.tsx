// The buyer workspace's Market engagement pages (src/screens/BuyerEngagement.tsx) draw exactly what the views in
// web/buyer-engagement.js draw from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { DeleteEngagement, EngagementDetail, EngagementList, NewEngagement } from "../src/screens/BuyerEngagement";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
(globalThis as any).location ??= { href: "", hash: "" };
const BW = require(path.join(here, "..", "..", "web", "buyer-workspace.js"));
const doc = (globalThis as any).document;
(globalThis as any).document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null };
require(path.join(here, "..", "..", "web", "buyer-engagement.js"));
if (!doc) delete (globalThis as any).document;
const ENG = BW.engagement;
const F = require(path.join(here, "..", "test", "buyerengagement.fixtures.cjs"));
BW.state.options = { presets: F.PRESETS };
const json = (x: any) => JSON.parse(JSON.stringify(x));
const same = (el: any, html: string, label: string) => sameHtml(renderToStaticMarkup(el), html, label, { space: true });

test("the list: loading, empty and every kind of plan", () => {
  for (const plans of [null, [], F.plans]) {
    const m = json(ENG.listModel(plans));
    same(<EngagementList m={m} />, ENG.listViewHtml(m), `list ${plans ? plans.length : "loading"}`);
  }
});

test("a plan's page at every step, with drafts, missing fields, locked and published plans", () => {
  let n = 0;
  same(<EngagementDetail m={json(ENG.detailModel(null))} />, ENG.detailViewHtml(ENG.detailModel(null)), "detail loading");
  for (const p of F.plans) {
    for (const [open, scopeDraft, noticeDraft, missing] of F.states) {
      Object.assign(ENG.detail, { plan: p, open: new Set(open ? [open] : []), scopeDraft, noticeDraft, missing });
      const m = json(ENG.detailModel(p));
      same(<EngagementDetail m={m} />, ENG.detailHtml(p), `detail ${p.status} step ${open}`);
      n++;
    }
  }
  assert.ok(n > 90);
});

test("the New engagement and Delete dialogs", () => {
  for (const pf of F.prefills) {
    const m = json(ENG.newModel(pf));
    same(<NewEngagement m={m} />, ENG.newViewHtml(m), `new ${JSON.stringify(pf)}`);
  }
  same(<DeleteEngagement />, ENG.deleteViewHtml(), "delete");
});

test("nothing from the server becomes markup or a script link", () => {
  const p = F.plans[3];
  Object.assign(ENG.detail, { plan: p, open: new Set([3]), scopeDraft: null, noticeDraft: null, missing: [F.EVIL] });
  const html = renderToStaticMarkup(<EngagementDetail m={json(ENG.detailModel(p))} />);
  assert.ok(!html.includes("<img"));
  const bad = F.plans[4];
  Object.assign(ENG.detail, { plan: bad, open: new Set([3]) });
  assert.ok(!renderToStaticMarkup(<EngagementDetail m={json(ENG.detailModel(bad))} />).includes(`href="javascript:`));
});
