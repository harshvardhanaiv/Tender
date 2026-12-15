// Pricing page cards (src/screens/PricingPage.tsx) draw exactly what plansViewHtml() / packsViewHtml() in web/pricing.js
// draw from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { PricingPacks, PricingPlans } from "../src/screens/PricingPage";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "pricing.js"), "utf8");
const win: any = {};
vm.runInNewContext(src, {
  window: win, location: { search: "" }, URLSearchParams,
  sessionStorage: { getItem: () => null }, document: { getElementById: () => null },
});
const P = win.TFPricing;

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const catalog = {
  subscriptions: [
    { id: "advance", plan: "advance", mode: "subscription", label: "Teams", credits: 1500, amount_gbp: 99, available: true },
    { id: "standard", plan: "standard", mode: "subscription", label: "Solo", credits: 500, amount_gbp: 39, available: true },
  ],
  packs: [
    { id: "pack_100", label: "100 Credits Top-up", credits: 100, amount_gbp: 15, available: true },
    { id: "pack_300", label: "300 Credits Top-up", credits: 300, amount_gbp: 40, available: false },
  ],
};
const odd = {
  subscriptions: [
    { id: evil, plan: "standard", mode: "subscription", label: evil, credits: evil, amount_gbp: null, available: false },
    { id: "x", plan: "other", mode: "subscription", label: "X", credits: 1, amount_gbp: "abc", available: true },
  ],
  packs: [{ id: evil, label: evil, credits: evil, amount_gbp: evil, available: true }],
};
const accounts = [
  { plan: "free", legacy: false }, { plan: "standard", legacy: false }, { plan: "teams", legacy: false },
  { plan: "advance", legacy: true }, { plan: "solo", legacy: false },
];

const json = (x: any) => JSON.parse(JSON.stringify(x));

test("plan cards for every kind of account draw the same HTML", () => {
  for (const cat of [catalog, odd]) {
    for (const acct of accounts) {
      const m = json(P.plansModel(cat, acct));
      sameHtml(renderToStaticMarkup(<PricingPlans m={m} />), P.plansViewHtml(m), `plans ${acct.plan}/${acct.legacy}`, { space: true });
    }
  }
});

test("pack cards draw the same HTML", () => {
  for (const cat of [catalog, odd]) {
    const m = json(P.packsModel(cat));
    sameHtml(renderToStaticMarkup(<PricingPacks m={m} />), P.packsViewHtml(m), "packs", { space: true });
  }
});

test("the plan models", () => {
  const free = json(P.plansModel(catalog, accounts[0]));
  assert.deepEqual(free.cards.map((c: any) => c.label), ["Solo", "Teams"]);
  assert.equal(free.cards[0].button, "Subscribe — £39/mo + taxes");
  assert.equal(free.cards[1].badge, "popular");
  assert.equal(free.cards[1].cls, "plan-card plan-card--featured plan-card--clickable");
  const solo = json(P.plansModel(catalog, accounts[1]));
  assert.equal(solo.cards[0].button, "Current plan");
  assert.equal(solo.cards[0].badge, "current");
  assert.equal(solo.cards[0].clickable, false);
  assert.equal(solo.cards[1].button, "Switch to Teams");
  const legacy = json(P.plansModel(catalog, accounts[3]));
  assert.ok(legacy.cards.every((c: any) => c.button === "Cancel old plan first" && c.disabled && !c.clickable));
  const oddM = json(P.plansModel(odd, accounts[0]));
  assert.equal(oddM.cards[0].price, "—");
  assert.equal(oddM.cards[0].button, "Coming soon");
  assert.equal(P.plansModel(null, accounts[0]), null);
  assert.equal(P.packsModel(null), null);
});

test("no markup from the catalog gets through", () => {
  const html = renderToStaticMarkup(<><PricingPlans m={json(P.plansModel(odd, accounts[0]))} /><PricingPacks m={json(P.packsModel(odd))} /></>);
  const html2 = P.plansViewHtml(P.plansModel(odd, accounts[0])) + P.packsViewHtml(P.packsModel(odd));
  for (const h of [html, html2]) assert.ok(!/<img/i.test(h));
});
