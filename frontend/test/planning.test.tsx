// Planning leads (src/screens/Planning.tsx) draws exactly what listHtml() and detailHtml() in web/planning.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanningDetail, PlanningList } from "../src/screens/Planning";
import { PlanningCount, PlanningEmpty, PlanningMessage, PlanningStats } from "../src/screens/PlanningFrame";
import { LocationNote } from "../src/screens/LocationNote";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "planning.js"), "utf8");

// planning.js is one closure that sets window.TFPlanningView; with no page (no #planningLeadsModal) it binds nothing
const win: any = { addEventListener() {} };
vm.runInNewContext(src, {
  window: win, URL, AbortController,
  document: { readyState: "complete", getElementById: () => null, addEventListener() {} },
});
const P = win.TFPlanningView;

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const rows: any[] = [
  { id: "Leeds/26/01234/FU", lead_score: 82, app_size: "Large", app_state: "Permitted", app_type: "Full", authority: "Leeds",
    start_date: "2026-11-03", n_dwellings: 1200, description: "Full planning application for the erection of 40 homes", address: "1 High St, Leeds",
    agent_company: "Smith Planning" },
  { id: "B/2", lead_score: 50, app_size: "Medium", app_state: "Rejected", app_type: "Outline", low_value_reason: "minor_works", address: "Only an address" },
  { id: "C/3", lead_score: null, app_state: "Odd", app_type: "Weird", low_value_reason: "paperwork", applicant_name: "Jo" },
  { id: evil, lead_score: evil, app_size: evil, app_state: evil, app_type: evil, authority: evil, description: evil, address: evil,
    applicant_company: evil, start_date: "bad" },
];

const apps: any[] = [
  { ...rows[0], docs_url: "https://example.org/docs?a=1&b=2", detail_url: "https://example.org/x", planit_url: "javascript:alert(1)",
    postcode: "LS1 1AA", ward_name: "City", country: "England", uid: "26/01234/FU", decision: "Grant", consultation_end_date: "2026-12-01",
    lead_score_breakdown: { size: 35, state: 22, type: 13, dwellings: 7, recency: 5 }, agent_name: "A Person", case_officer: "C O",
    nearby: [{ id: "N/1", distance_km: 1.2, description: "Car park" }, { id: "N/2", distance_km: 0.4 }] },
  { id: "Long/1", lead_score: 20, description: "x ".repeat(150), low_value_reason: "consultation", lead_score_breakdown: { size: 10, cap: 25 } },
  { id: "Cap/1", lead_score: 30, low_value_reason: "paperwork", lead_score_breakdown: { cap: 30 }, applicant_company: "Builder Ltd",
    applicant_source: "description", agent_company: "Agent Co" },
  { id: evil, lead_score: evil, description: evil, address: evil, postcode: evil, authority: evil, agent_company: evil, agent_address: evil,
    detail_url: `https://e.org/"><script>x</script>`, lead_score_breakdown: { size: evil, cap: evil, recency: "9" }, nearby: [{ id: evil, distance_km: 3, description: evil }] },
  { id: "Bare/1" },
];
const uis: any[] = [undefined, {}, { tracked: true }, { tracked: true, trackBusy: true }, { findBusy: true, findNote: "Asking the council's page…" },
  { findBusy: true, findNote: evil }, { findNote: "" }];

test("the list is drawn exactly as planning.js draws it", () => {
  for (const sel of [null, rows[0].id, evil, "none"]) {
    const m = P.listModel(rows, sel);
    sameHtml(renderToStaticMarkup(<PlanningList {...m} />), P.listHtml(m), `list, open ${sel}`, { space: true });
  }
  const empty = P.listModel([], null);
  assert.equal(renderToStaticMarkup(<PlanningList {...empty} />), "");
});

test("each lead is drawn exactly as planning.js draws it, in every button state", () => {
  for (const [i, app] of apps.entries()) {
    for (const [j, ui] of uis.entries()) {
      const m = P.detailModel(app, ui);
      sameHtml(renderToStaticMarkup(<PlanningDetail {...m} />), P.detailHtml(m), `lead ${i}, state ${j}`, { space: true });
    }
  }
});

test("the model carries what the old code drew", () => {
  const m = P.detailModel(apps[0], { tracked: true });
  assert.deepEqual([...m.links.map((l: any) => l.label)], ["View on council portal", "Documents"], "a javascript: link is dropped");
  assert.equal(m.scoreRows[0].pct, 100);
  assert.ok(m.scheme.some(([k, v]: string[]) => k === "Location" && v === "1 High St, Leeds, LS1 1AA"));
  assert.ok(m.trackNote.includes("In your Pipeline"));
  assert.equal(m.nearby[0].dist, "0.7");
  assert.equal(P.detailModel(apps[1]).cap.label, "Consultation / screening cap");
  assert.equal(P.detailModel(apps[1]).proposal.length > 220, true);
  assert.equal(P.detailModel(apps[2]).askApplicant, false);
  assert.ok(P.detailModel(apps[2]).people.some(([, v]: string[]) => v === "Builder Ltd (named in the application's description)"));
  assert.ok(P.detailModel(apps[0]).findNote.startsWith("Asks the council's own page"));
});

test("nothing from the data becomes markup, a handler or a script link", () => {
  const html = [renderToStaticMarkup(<PlanningList {...P.listModel(rows, evil)} />),
    ...apps.map((a) => renderToStaticMarkup(<PlanningDetail {...P.detailModel(a, uis[5])} />))].join("\n");
  assert.ok(!html.includes("<img") && !html.includes("<script"));
  assert.ok(!/\son[a-z]+="/.test(html));
  assert.ok(!html.includes("javascript:"));
});

test("the messages, the count line, the figure tiles and the empty panel are drawn exactly as planning.js draws them", () => {
  for (const m of [
    { text: "No applications match these filters." }, { text: evil, error: true }, { text: "Could not reach TenderFlow. ", action: "retry", error: true },
    { text: "Planning leads is part of the Pro plan and above.", action: "upgrade", error: true }, { text: "x", action: null }, { text: "", action: "odd" },
  ]) sameHtml(renderToStaticMarkup(<PlanningMessage {...m} />), P.messageHtml(m), `message ${JSON.stringify(m)}`);
  for (const m of [{ busy: true }, { text: "1,234 applications" }, { text: "" }, {}, { text: evil }]) {
    sameHtml(renderToStaticMarkup(<PlanningCount {...m} />), P.countHtml(m), `count ${JSON.stringify(m)}`);
  }
  for (const d of [{ total: 72698, new_last_7_days: 120, approved_last_7_days: 560, includes_low_value: true }, { total: 0 }, {}, { total: null, new_last_7_days: 3 }]) {
    const m = P.statsModel(d);
    sameHtml(renderToStaticMarkup(<PlanningStats {...m} />), P.statsHtml(m), `stats ${JSON.stringify(d)}`);
  }
  assert.deepEqual({ ...P.statsModel({ total: 72698, includes_low_value: true }) }, { label: "Major and medium applications", total: "72,698", submitted: "–", approved: "–" });
  for (const meta of [null, { _name: "TVD Driveways", _text: "groundworks and paving" }, { _name: evil, _text: "software and cloud" }, { _text: "" }]) {
    const m = { note: P.profileNoteText(meta) };
    sameHtml(renderToStaticMarkup(<PlanningEmpty {...m} />), P.emptyHtml(m), `empty ${JSON.stringify(meta)}`);
  }
  assert.equal(P.profileNoteText(null), null);
  assert.match(P.profileNoteText({ _name: "TVD", _text: "groundworks" }), /^Matched to your profile \(TVD\): your services mention groundworks/);
});

test("the distance status line is drawn exactly as locationNoteHtml() in app.js draws it", () => {
  const A = fromAppJs(["escapeHtml", "locationNoteHtml"]);
  for (const m of [
    { text: "Measuring distance from London" }, { text: "Measuring distance from ", strong: "Leeds" },
    { text: "📍 Active: ", strong: "Your GPS", after: " (51.51, -0.13)" }, { text: "📍 Centered on ", strong: evil, after: ` (${evil})` },
    { text: "⚠️ Location is blocked", tone: "warn" }, { text: "📡 Requesting GPS permission...", tone: "busy" }, { text: evil, tone: "odd" }, {},
  ]) sameHtml(renderToStaticMarkup(<LocationNote {...m} />), A.locationNoteHtml(m), `note ${JSON.stringify(m)}`);
});
