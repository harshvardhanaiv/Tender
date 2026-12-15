// Market Radar (src/screens/BuyerRadar.tsx) draws exactly what the views in web/buyer-workspace.js draw from the same
// model: the page head, the results (filters, figures, tabs) and each tab's panel, including open Contracts rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { RadarHeader, RadarPanel, RadarResults } from "../src/screens/BuyerRadar";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
(globalThis as any).location ??= { href: "", hash: "" };
const BW = require(path.join(here, "..", "..", "web", "buyer-workspace.js"));
const F = require(path.join(here, "..", "test", "buyerradar.fixtures.cjs"));
const json = (x: any) => JSON.parse(JSON.stringify(x));
const R = BW._radar;

function panels(data: any) {
  for (const tab of ["peers", "suppliers", "cost"]) {
    for (const basis of ["annual", "total"]) {
      R.tab = tab; R.basis = basis;
      const m = json(BW.radarPanelModel(data));
      sameHtml(renderToStaticMarkup(<RadarPanel m={m} />), BW.radarPanelViewHtml(m), `panel ${tab}/${basis}`, { space: true });
    }
  }
}

test("every tab draws the same, with and without Insights, open and closed rows", () => {
  R.peers = { search: `a "b" <c>`, sort: "recent", page: 1 };
  for (const ins of [false, true]) {
    BW.state.insights = ins;
    for (const peers of F.peersPages) for (const sup of F.suppliers) for (const cost of F.costs) {
      R.open = {}; R.detail = {}; R.awards = {}; R.peersBusy = false;
      panels(F.data({ peers, suppliers: sup, cost }));
    }
  }
  // open rows: loading, failed, listed; the table dimmed while a page loads
  R.open = { k1: true, k3: true, k4: true, [F.EVIL]: false }; R.detail = { k3: { kind: "loading" }, k4: { kind: "error", message: F.EVIL } };
  R.awards = { k1: F.peerAwards[0] }; R.peersBusy = true;
  panels(F.data());
  R.tab = "peers";
  const m = json(BW.radarPanelModel(F.data()));
  assert.equal(m.peers.body.rows[0].open, true);
  assert.equal(m.peers.body.rows[0].detail.kind, "list");
  assert.equal(m.peers.body.rows[2].detail.kind, "loading");
  R.open = {}; R.detail = {}; R.awards = {}; R.peersBusy = false;
});

test("the page head and the results draw the same", () => {
  for (const watch of [[], F.watch]) {
    BW.state.watchlist = watch;
    for (const has of [false, true]) {
      const m = json(BW.radarHeaderModel(F.opts, has));
      sameHtml(renderToStaticMarkup(<RadarHeader m={m} />), BW.radarHeaderViewHtml(m), "head", { space: true });
    }
  }
  const orgs = [null, { name: "Camden " + F.EVIL, type: "london-borough", type_label: "London borough" }];
  for (const org of orgs) for (const authority of ["all", "london-borough"]) for (const scope of ["all", "direct"]) for (const tab of ["peers", "cost"]) {
    BW.state.org = org;
    R.filters = { authority, window: "3y", scope }; R.tab = tab;
    for (const d of [F.data(), F.data({ truncated: true, summary: F.summaries[1] })]) {
      const m = json(BW.radarResultsModel(d, F.opts));
      sameHtml(renderToStaticMarkup(<RadarResults m={m} />), BW.radarResultsViewHtml(m), "results", { space: true });
    }
  }
  BW.state.org = null; BW.state.watchlist = [];
});

test("nothing from the server becomes markup or a script link", () => {
  BW.state.insights = true;
  R.tab = "peers"; R.open = { k1: true }; R.awards = { k1: F.peerAwards[0] };
  const html = renderToStaticMarkup(<RadarPanel m={json(BW.radarPanelModel(F.data()))} />);
  assert.ok(!/<img/i.test(html));
  assert.ok(!/href="javascript/i.test(html));
  R.open = {}; R.awards = {};
});
