// The buyer workspace's dashboard, followed categories, My organisation, side drawer and error card
// (src/screens/BuyerPages.tsx) draw exactly what the views in web/buyer-workspace.js draw from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard, Drawer, ErrorCard, OrgResults, Settings, Watchlist } from "../src/screens/BuyerPages";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const store: Record<string, string> = {};
(globalThis as any).localStorage ??= { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = String(v); } };
(globalThis as any).location ??= { href: "", hash: "" };
const BW = require(path.join(here, "..", "..", "web", "buyer-workspace.js"));
const F = require(path.join(here, "..", "test", "buyerpages.fixtures.cjs"));
const json = (x: any) => JSON.parse(JSON.stringify(x));
const same = (el: any, html: string, label: string) => sameHtml(renderToStaticMarkup(el), html, label, { space: true });

test("the drawer: loading, errors, Insights, company profiles, similar and not-awarded suppliers", () => {
  const ms: any[] = [{ kind: "loading" }, { kind: "error", message: F.EVIL }];
  for (const d of F.insights) for (const r of F.narratives) ms.push({ kind: "insights", facts: BW.insightFactsModel(d), narrative: BW.insightNarrativeModel(r) });
  for (const d of F.profiles) ms.push({ kind: "profile", profile: BW.companyProfileModel(d) });
  for (const tab of ["awarded", "notawarded"]) {
    for (const d of F.similar) ms.push({ kind: "similar", tab, inner: { kind: "awarded", list: BW.similarSuppliersModel(d) } });
    for (const d of F.notAwarded) ms.push({ kind: "similar", tab, inner: { kind: "notawarded", list: BW.notAwardedModel(d) } });
    ms.push({ kind: "similar", tab, inner: { kind: "loading" } }, { kind: "similar", tab, inner: { kind: "error", message: F.EVIL } });
  }
  for (const m of ms.map(json)) same(<Drawer m={m} />, BW.drawerViewHtml(m), `drawer ${m.kind}`);
  assert.ok(ms.length > 40);
});

test("the dashboard while loading and loaded, for every kind of account", () => {
  for (const org of [null, { name: "Camden " + F.EVIL, type_label: "LB", contracts: 3 }]) {
    for (const verification of [null, { verified: false }]) {
      for (const d of F.dashboards) {
        for (const k in store) delete store[k];
        BW.state.org = org; BW.state.verification = verification;
        for (const m of [BW.dashboardModel(null), BW.dashboardModel(d)].map(json)) same(<Dashboard m={m} />, BW.dashboardViewHtml(m), "dashboard");
      }
    }
  }
  BW.state.org = null; BW.state.verification = null;
});

test("followed categories, My organisation, its search results and the error card", () => {
  for (const w of [[], F.watch]) {
    BW.state.watchlist = w;
    const m = json(BW.watchlistModel());
    same(<Watchlist m={m} />, BW.watchlistViewHtml(m), "watchlist");
  }
  for (const org of [null, { name: "Camden:", type_label: F.EVIL, contracts: 0 }, { name: F.EVIL, type_label: "LB", contracts: 4 }]) {
    BW.state.org = org;
    const m = json(BW.settingsModel());
    same(<Settings m={m} />, BW.settingsViewHtml(m), "settings");
  }
  for (const m of [BW.orgResultsModel(null), BW.orgResultsModel(null, F.EVIL), BW.orgResultsModel({ results: [] }),
    BW.orgResultsModel({ results: [{ name: F.EVIL, type_label: F.EVIL, contracts: 1 }, { name: "B", type_label: "x", contracts: 9 }] })].map(json)) {
    same(<OrgResults m={m} />, BW.orgResultsViewHtml(m), "org " + m.kind);
  }
  for (const m of [BW.errorModel(new Error(F.EVIL)), BW.errorModel(null), BW.OFF_MODEL].map(json)) same(<ErrorCard m={m} />, BW.errorViewHtml(m), "error");
  BW.state.org = null; BW.state.watchlist = [];
});
