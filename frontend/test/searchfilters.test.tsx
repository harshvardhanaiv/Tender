// The Tender search filters (src/screens/SearchFilters.tsx) draw exactly what the old views draw from the same models:
// SearchStatus.portalSummaryHtml() (web/search-status.js), searchChipsHtml() (web/js/app/11-search-chips.js),
// rmCountryPillsHtml() / rmPortalPillsHtml() (05-filter-panels.js), rmCountyChipsHtml() / rmRegionTabsHtml() /
// rmCountyOptionsHtml() (09-county-filter.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { PortalSummary, RmCountryPills, RmCountyChips, RmCountyOptions, RmCountyTabs, RmPortalPills, SearchChips } from "../src/screens/SearchFilters";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const SS: any = require(path.join(here, "..", "..", "web", "search-status.js"));
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const flagStyle = joined.match(/\nconst FLAG_IMG_STYLE = .*\n/);
if (!flagStyle) throw new Error("no FLAG_IMG_STYLE in app.js");
const V = fromAppJs(["flagViewHtml", "searchChipHtml", "searchChipsHtml", "rmCountryPillsHtml", "rmPortalPillsHtml", "rmCountyChipsHtml",
  "rmRegionTabsHtml", "rmCountyOptionsHtml"], flagStyle[0]);

const evil = `<img src=x onerror="alert(1)">'&"`;
// React's server renderer puts <link rel="preload"> hints for images first; drawing in the page (createRoot) adds none.
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>).replace(/<link rel="preload"[^>]*\/>/g, "");
const wrap = (html: string) => `<div>${html}</div>`;

// ── the portal line ──────────────────────────────────────────────────────────────────────────────────────────────
const portal = (o: any) => Object.assign({ id: "find_tender", label: "Find a Tender", status: "ok", count: 12, stored: 0, message: null, partial: false }, o);
const LISTS: any[][] = [
  [],
  [portal({})],
  [portal({ status: "running", count: 0 }), portal({ id: "pcs", label: "Public Contracts Scotland", status: "pending", count: 0 })],
  [portal({ status: "ok", partial: true, message: "Find a Tender results are from a saved copy", savedAt: 1765800000 }),
    portal({ id: "yortender", label: "YORtender", status: "error", message: "YORtender blocked the search (captcha)", durationMs: 4100 }),
    portal({ id: "nepo_open", label: "NEPO (Open)", status: "timeout", count: 3, message: "did not respond in time", durationMs: 30000 }),
    portal({ id: "sell2wales", label: "Sell2Wales", status: "stopped" }),
    portal({ id: "etenders_ni", label: "eTendersNI", status: "empty", count: 0, durationMs: 50, updated: true })],
  [portal({ id: "x", label: evil, status: "error", message: evil, durationMs: 1200, stored: 4, storedAt: 1765800000, available: 90 }),
    portal({ id: evil, label: "Contracts Finder", status: "ok", inTable: 3, hiddenByFilters: 2, durationMs: 800, available: 40, count: 20 })],
  [portal({ status: "error", message: "429 rate limit. Try again in a minute.", stored: 7, count: 2 })],
];

test("the portal line is drawn exactly as SearchStatus.portalSummaryHtml() draws it, live and after the search", () => {
  let n = 0;
  for (const list of LISTS) {
    for (const live of [true, false]) {
      for (const open of [true, false]) {
        const m = SS.portalSummaryModel(list, { live, open });
        sameHtml(draw(<PortalSummary {...m} />), wrap(SS.portalSummaryHtml(m)), `line ${n++}`);
        // the model's empty is what hid the line before (no HTML at all)
        assert.equal(m.empty, SS.portalSummaryHtml(m) === "");
      }
    }
  }
  // the same chips as the old liveHtml() / summaryHtml() + timesHtml()
  const list = LISTS[3];
  assert.equal(SS.portalSummaryHtml(SS.portalSummaryModel(list, { live: true })), SS.liveHtml(list));
  assert.equal(SS.portalSummaryHtml(SS.portalSummaryModel(list, { live: false, open: true })), SS.summaryHtml(list, undefined, { open: true }) + SS.timesHtml(list));
  assert.match(SS.summaryHtml(list), /<b>YORtender<\/b> blocked the search/);
  assert.match(SS.summaryHtml(list), /Open site/);
});

// ── the search chips ─────────────────────────────────────────────────────────────────────────────────────────────
const chip = (o: any) => Object.assign({ kind: "recent", key: "recent:roads", id: 4, hasId: true, q: "roads", scope: "all", scopeLabel: "",
  label: "roads", selected: false, alertOn: false, active: false }, o);
const CHIPS: any[] = [
  { saved: [], recent: [chip({})], savedLabel: "Saved", recentLabel: "Recent", multi: null },
  { saved: [chip({ kind: "saved", key: "saved:roofing", q: "roofing", label: "Roof jobs", scope: "find_tender", scopeLabel: "Find a Tender", alertOn: true, active: true }),
    chip({ kind: "saved", key: "saved:x", id: "", hasId: false, q: evil, label: evil, scopeLabel: "All", selected: true })],
  recent: [chip({ selected: true, alertOn: true }), chip({ key: "recent:" + evil, id: "", hasId: false, q: evil, label: evil, scope: evil, active: true })],
  savedLabel: "Gespeichert", recentLabel: "Zuletzt", multi: { picked: 1, over: false, tip: "" } },
  { saved: [chip({ kind: "saved", key: "saved:a", q: "a", label: "a", scopeLabel: "All" })], recent: [], savedLabel: "Saved", recentLabel: "Recent",
    multi: { picked: 3, over: true, tip: `7 search terms are ticked. ${evil}` } },
  { saved: [], recent: [chip({}), chip({ key: "recent:b", q: "b", label: "b", id: 0 })], savedLabel: "Saved", recentLabel: "Recent", multi: { picked: 2, over: false, tip: "" } },
];

test("the recent and saved search chips are drawn exactly as searchChipsHtml() draws them", () => {
  for (const [i, m] of CHIPS.entries()) sameHtml(draw(<SearchChips {...m} />), wrap(V.searchChipsHtml(m)), `chips ${i}`);
});

// ── the pills ────────────────────────────────────────────────────────────────────────────────────────────────────
const flag = (src: string, alt: string) => ({ src, alt });
test("the country and portal pills are drawn exactly as rmCountryPillsHtml() / rmPortalPillsHtml() draw them", () => {
  const countries = [
    { pills: [] },
    { pills: [{ name: "United Kingdom", flag: flag("/flags/uk.svg", "United Kingdom"), active: true }, { name: "Ireland", flag: flag("/flags/ireland.svg", "Ireland"), active: false },
      { name: evil, flag: null, active: true }, { name: "Poland", flag: flag("https://flagcdn.com/w20/pl.png", evil), active: false }] },
  ];
  for (const [i, m] of countries.entries()) sameHtml(draw(<RmCountryPills {...m} />), wrap(V.rmCountryPillsHtml(m)), `countries ${i}`);
  const portals = [
    { allSelected: true, pills: [] },
    { allSelected: false, pills: [{ id: "find_tender", label: "Find a Tender", flag: flag("/flags/uk.svg", "United Kingdom"), active: true },
      { id: "pcs", label: "Public Contracts Scotland", flag: flag("/flags/scotland.svg", "Scotland"), active: false },
      { id: evil, label: evil, flag: null, active: true }] },
  ];
  for (const [i, m] of portals.entries()) sameHtml(draw(<RmPortalPills {...m} />), wrap(V.rmPortalPillsHtml(m)), `portals ${i}`);
});

// ── the county picker ────────────────────────────────────────────────────────────────────────────────────────────
test("the county picker's box, region tabs and counties are drawn exactly as the old views draw them", () => {
  const boxes = [{ kind: "placeholder", text: "All UK Counties" }, { kind: "names", names: ["Kent"] }, { kind: "names", names: ["Kent", evil] }, { kind: "count", n: 14 }];
  for (const [i, c] of boxes.entries()) sameHtml(draw(<RmCountyChips {...(c as any)} />), wrap(V.rmCountyChipsHtml(c)), `box ${i}`);

  const eng = flag("/flags/england.svg", "England");
  const tabs = [
    { region: "all", active: true, known: false, flag: null, text: "All", count: 0 },
    { region: "England", active: false, known: true, flag: eng, text: "England", count: 3 },
    { region: "Northern Ireland", active: true, known: true, flag: flag("/flags/uk.svg", "Northern Ireland"), text: "N. Ireland", count: 0 },
    { region: evil, active: false, known: false, flag: null, text: evil, count: 1 },
  ];
  sameHtml(draw(<RmCountyTabs tabs={tabs} chips={boxes[0] as any} groups={[]} />), wrap(V.rmRegionTabsHtml(tabs)), "tabs");

  const groups = [
    { region: "England", known: true, flag: eng, total: 48, allSelected: false, options: [{ name: "Kent", checked: true }, { name: "Essex", checked: false }] },
    { region: evil, known: false, flag: null, total: 1, allSelected: true, options: [{ name: evil, checked: true }] },
  ];
  sameHtml(draw(<RmCountyOptions groups={groups} tabs={[]} chips={boxes[0] as any} />), wrap(V.rmCountyOptionsHtml(groups)), "counties");
  sameHtml(draw(<RmCountyOptions groups={[]} tabs={[]} chips={boxes[0] as any} />), wrap(V.rmCountyOptionsHtml([])), "no county");
  // a flag with no code is the globe in both
  assert.equal(V.flagViewHtml(null), "🌐");
});
