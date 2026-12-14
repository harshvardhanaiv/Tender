// Funding (src/screens/Funding.tsx) draws exactly what the views in web/funding.js draw from the same models.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { FundingChips, FundingDetail, FundingEmpty, FundingList, FundingPager } from "../src/screens/Funding";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "funding.js"), "utf8");

// funding.js is one closure that sets window.TFFunding; with no page (no #fundingModal) it binds nothing
const win: any = { addEventListener() {} };
vm.runInNewContext(src, {
  window: win, URL, URLSearchParams, AbortController, location: { pathname: "/", search: "", hash: "" },
  document: { readyState: "complete", getElementById: () => null, addEventListener() {} },
});
const F = win.TFFunding;

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const base = {
  label: "net-zero-1", name: "Net Zero Fund", funder: "Defra", min_award: 1000, max_award: 50000, locations: ["National"],
  applicants: ["Private Sector"], close_date: "2026-12-20", days_left: 6, ongoing: false, saved: false,
};
const grants: any[] = [
  base,
  { ...base, label: "b", saved: true, fit: { verdict: "likely", why: "UK wide" }, close_date: "2027-01-31", close_at: "2027-01-31T23:59", days_left: 48, locations: ["England", "Wales"] },
  { ...base, label: "c", fit: { verdict: "check", check: "Read the criteria", checks: ["One", "Two"], reasons: ["Size fits"] }, ongoing: true },
  { ...base, label: "d", fit: { verdict: "unlikely", blocker: "Scotland only", blockers: ["Scotland only"] }, close_date: null, days_left: null, locations: [] },
  { ...base, label: "e", fit: { verdict: "odd" }, days_left: 0, funder: null, min_award: null, max_award: null, total_award: 2e6, open_date: "2026-01-02" },
  { label: evil, name: evil, funder: evil, locations: [evil], applicants: [evil], close_date: "bad", fit: { verdict: "check", check: evil, checks: [evil] },
    summary: `Para one\n\n  ${evil}  \nthree`, eligibility: evil, apply_url: "javascript:alert(1)", url: `https://gov.example/"><script>x</script>`, saved: true },
  { ...base, label: "f", summary: "About", eligibility: "Who\nElse", apply_url: "https://apply.example/x?a=1&b=2", url: "https://gov.example/x" },
  { ...base, label: "g", apply_url: "", url: "" },
  { name: "No label" },
];

test("the grant cards are drawn exactly as funding.js draws them", () => {
  const m = F.listModel(grants);
  sameHtml(renderToStaticMarkup(<FundingList {...m} />), F.listHtml(m), "cards", { space: true });
  for (const [i, g] of grants.entries()) sameHtml(renderToStaticMarkup(<FundingList {...F.listModel([g])} />), F.cardHtml(g), `card ${i}`, { space: true });
  assert.equal(renderToStaticMarkup(<FundingList {...F.listModel([])} />), "");
});

test("the drawer is drawn exactly as funding.js draws it", () => {
  for (const [i, g] of grants.entries()) {
    const m = F.detailModel(g);
    sameHtml(renderToStaticMarkup(<FundingDetail {...m} />), F.detailViewHtml(m), `grant ${i}`, { space: true });
  }
});

test("the pager, the filter chips and the empty box are drawn exactly as funding.js draws them", () => {
  for (const d of [null, { page: 1, pages: 1 }, { page: 1, pages: 3 }, { page: 2, pages: 3 }, { page: 3, pages: 3 }]) {
    const m = F.pagerModel(d);
    sameHtml(renderToStaticMarkup(<FundingPager {...m} />), F.pagerViewHtml(m), `pager ${JSON.stringify(d)}`);
  }
  for (const chips of [[], ['"net zero"', "Scotland"], [evil]]) {
    sameHtml(renderToStaticMarkup(<FundingChips chips={chips} />), F.chipsHtml({ chips }), `chips ${chips.length}`);
    for (const data of [{ imported: true, total: 0 }, { imported: true, total: 3 }, { imported: false }]) {
      const m = F.emptyModel(data, chips);
      sameHtml(renderToStaticMarkup(<FundingEmpty {...m} />), F.emptyHtml(m), `empty ${JSON.stringify(data)} ${chips.length}`);
    }
  }
});

test("the models carry what the old code drew", () => {
  const c = F.listModel(grants).cards;
  assert.equal(c[0].closing.text, "Closes 20 Dec 2026 · 6 days left");
  assert.equal(c[0].closing.soon, true);
  assert.equal(c[1].closing.text, "Closes 31 Jan 2027, 11:59pm · 48 days left");
  assert.equal(c[2].closing.text, "Rolling, no fixed deadline");
  assert.equal(c[3].closing.text, "No closing date");
  assert.equal(c[0].where, "UK-wide");
  assert.equal(c[4].pill, null, "an unknown verdict shows no pill");
  assert.equal(c[4].funder, "Funder not stated");
  const d = F.detailModel(grants[2]);
  assert.deepEqual([...d.fitRows.map((r: any) => r.head)], ["Check", "Check", "Fits"]);
  assert.equal(F.detailModel(grants[1]).line.text, "UK wide", "with no list, the one line shows");
  assert.deepEqual([...F.detailModel(grants[5]).summary], ["Para one", evil, "three"]);
  assert.equal(F.detailModel(grants[6]).apply, "https://apply.example/x?a=1&b=2");
  assert.equal(F.detailModel(grants[6]).page, "https://gov.example/x");
  assert.equal(F.detailModel(grants[7]).apply, "", "no link, no Apply button");
  const e = F.emptyModel({ imported: true, total: 0 }, ["A"]);
  assert.deepEqual({ text: e.text, chips: [...e.chips] }, { text: "No open grants match these filters.", chips: ["A"] });
});

test("nothing from the data becomes markup, a handler or a script link", () => {
  const html = [renderToStaticMarkup(<FundingList {...F.listModel(grants)} />), ...grants.map((g) => renderToStaticMarkup(<FundingDetail {...F.detailModel(g)} />)),
    renderToStaticMarkup(<FundingChips chips={[evil]} />), renderToStaticMarkup(<FundingEmpty {...F.emptyModel({ imported: true, total: 0 }, [evil])} />)].join("\n");
  assert.ok(!html.includes("<img") && !html.includes("<script"));
  assert.ok(!/\son[a-z]+="/.test(html));
  assert.ok(!html.includes("javascript:"));
  assert.ok(F.detailModel(grants[5]).apply.startsWith("https://gov.example/"), "a javascript: apply link falls back to the GOV.UK page");
});
