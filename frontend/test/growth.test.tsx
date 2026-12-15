// Growth Studio (src/screens/Growth.tsx) draws exactly what the views in web/growth-view.js draw from the same models.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { CampaignsPane, ConnChips, GrowthToast, PerformancePane, SignalsPane } from "../src/screens/Growth";
import { BuilderPane, PreviewBody } from "../src/screens/GrowthBuilder";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const V: any = require(path.join(here, "..", "..", "web", "growth-view.js"));
// the same hostile and odd models as the check that the HTML did not change when the views were split into models
const F: any = require(path.join(here, "..", "..", "frontend", "test", "growth.fixtures.cjs"));

test("the Signals pane is drawn exactly as growth-view.js draws it", () => {
  for (const [i, m] of F.signalsModels.entries()) {
    const v = V.signalsView(m);
    sameHtml(renderToStaticMarkup(<SignalsPane {...v} />), V.signalsPaneHtml(v), `signals ${i}`, { space: true });
  }
  for (const v of [{ kind: "loading", text: "Opening Growth Studio…" }, { kind: "error", message: F.EVIL, retry: "retry-start" }]) {
    sameHtml(renderToStaticMarkup(<SignalsPane {...(v as any)} />), V.signalsPaneHtml(v), v.kind, { space: true });
  }
});

test("the Campaigns pane is drawn exactly as growth-view.js draws it", () => {
  for (const [i, m] of F.campaignModels.entries()) {
    const v = V.campaignsView(m);
    sameHtml(renderToStaticMarkup(<CampaignsPane {...v} />), V.campaignsPaneHtml(v), `campaigns ${i}`, { space: true });
  }
});

test("the Performance pane is drawn exactly as growth-view.js draws it", () => {
  for (const [i, m] of F.perfModels.entries()) {
    const v = V.performanceView(m);
    sameHtml(renderToStaticMarkup(<PerformancePane {...v} />), V.performancePaneHtml(v), `performance ${i}`, { space: true });
  }
});

test("the connection chips are drawn exactly as growth-view.js draws them", () => {
  for (const [i, m] of F.conns.entries()) {
    const v = V.connView(m);
    sameHtml(renderToStaticMarkup(<ConnChips {...v} />), V.connHtml(v), `chips ${i}`, { space: true });
  }
});

test("the models carry what the old views drew", () => {
  const v = V.signalsView(F.signalsModels[6]);
  assert.equal(v.kind, "list");
  assert.equal(v.summary, "5 signals: 3 renewals · 25 of 400 new developments · 1 market engagement · 2 recently funded companies · 4 signals hidden below 60% fit");
  assert.equal(v.selbar.n, 2);
  assert.deepEqual(v.selbar.open.map((c: any) => c.id), ["1", "2"], "a completed campaign cannot be added to");
  const c1 = v.cards[1];
  assert.equal(c1.campaign.text.startsWith("Buyer already in: Spring"), true);
  assert.equal(c1.campaign.text.endsWith(" +1"), true, "the same campaign twice counts once");
  assert.equal(c1.contracts.label, "Hide all 5 contracts");
  assert.equal(c1.contracts.more, "3 more contracts not shown: narrow the filters to see them.");
  assert.equal(c1.contracts.lines[0].meta, "ends 31 Mar 2027 (tomorrow) · Incumbent: A, B, C +2 · £120,000 (about £40,000 a year)");
  assert.equal(v.cards[0].links.length, 1, "a javascript: link is dropped");
  assert.equal(v.cards[4].why, "No contact " + F.EVIL);
  assert.equal(v.cards[4].cta, "", "nobody to add to a campaign: no button");
  const p = V.performanceView(F.perfModels[4]);
  assert.equal(p.stats[2].value, "29%");
  assert.equal(p.stats[3].value, "£1.25m");
  assert.deepEqual(p.funnel.map((f: any) => f.pct), [100, 3, 0]);
});

test("nothing from the data becomes markup, a handler or a script link", () => {
  const html = [
    ...F.signalsModels.map((m: any) => renderToStaticMarkup(<SignalsPane {...V.signalsView(m)} />)),
    ...F.campaignModels.map((m: any) => renderToStaticMarkup(<CampaignsPane {...V.campaignsView(m)} />)),
    ...F.perfModels.map((m: any) => renderToStaticMarkup(<PerformancePane {...V.performanceView(m)} />)),
    ...F.conns.map((m: any) => renderToStaticMarkup(<ConnChips {...V.connView(m)} />)),
  ].join("\n");
  assert.ok(!html.includes("<img") && !html.includes("<script"));
  assert.ok(!/\son[a-z]+="/.test(html));
  assert.ok(!html.includes("javascript:"));
});

// ── the campaign builder ────────────────────────────────────────────────────────────────────────
const B: any = require(path.join(here, "..", "..", "frontend", "test", "growth-builder.fixtures.cjs"));
// growth-view.js writes the apostrophes of its own fixed text as &#39;; React writes them as '. Browsers read both the same.
const apos = (h: string) => h.split("&#39;").join("'");

test("the campaign builder is drawn exactly as growth-view.js draws it", () => {
  for (const [i, m] of B.M.entries()) {
    const v = V.builderView(m);
    sameHtml(apos(renderToStaticMarkup(<BuilderPane {...v} />)), apos(V.builderPaneHtml(v)), `builder ${i}`, { space: true });
  }
});

test("the builder preview is drawn exactly as growth-view.js draws it", () => {
  for (const [label, p, ts, sel, err] of [["none", null, [], 0, null], ["loading", null, B.targets, 2, null], ["mail", B.preview, B.targets, 5, null],
    ["plain", { ...B.preview, html: "", to: "" }, B.targets.slice(0, 1), 0, null], ["error", null, B.targets, 0, "Could not " + B.EVIL]] as any[]) {
    const v = V.previewModel(p, ts, sel, err);
    sameHtml(apos(renderToStaticMarkup(<PreviewBody v={v} nonce={0} />)), apos(V.previewViewHtml(v)), `preview ${label}`, { space: true });
  }
});

test("nothing a buyer, a campaign or Outreach sends becomes markup in the builder", () => {
  for (const m of B.M) {
    const html = renderToStaticMarkup(<BuilderPane {...V.builderView(m)} />);
    assert.ok(!/<img|<script/i.test(html), "no markup from the data");
  }
});

test("the notice at the foot of Growth Studio, plain, with an action and with Undo", () => {
  const bad = `<b>"x"</b> & 'y'`;
  for (const v of [{ message: bad, button: null }, { message: "Saved", button: { kind: "link", label: bad } }, { message: "Deleted " + bad, button: { kind: "undo" } }])
    sameHtml(renderToStaticMarkup(<GrowthToast {...v} />), V.toastHtml(v), "toast " + (v.button ? v.button.kind : "plain"));
});
