// The tender workspace's Summary (src/screens/Summary.tsx) draws exactly what summaryViewHtml() and
// summaryPromptViewHtml() in web/js/app/23-analysis-summary.js draw from the same model (summaryViewModel()).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Summary, SummaryPrompt } from "../src/screens/Summary";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
// the deadline banner is passed or not by the test; readableDeadline is the real one
const V = fromAppJs(["summaryViewModel", "summaryViewHtml", "summaryPromptViewHtml", "deadlineBannerViewHtml", "readableDeadline"],
  "const window = new Proxy({}, { get: (_, k) => (globalThis.__svWin || {})[k] }); let __passed = null; function deadlineBannerModel(row) { return __passed ? { date: String(row && row.submission_deadline || \"Closed\") } : null; }"
  + "\nglobalThis.__setPassed = (v) => { __passed = v; };");
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;
const evil = `<img src=x onerror="alert(1)">'&"`;

const FULL = {
  overview: "Supply and install replacement windows across 40 council homes.",
  key_deadlines: { submission: "2027-01-22T12:00:00+00:00", clarification: "15 January 2027", duration: "24 months" },
  estimated_value: "£1.2m",
  scope_of_work: ["Survey each home", "Remove old frames", evil],
  requirements: ["PAS 24 windows"],
  eligibility: [],
};
const CASES: [string, any, any, string, boolean][] = [
  ["full Summary", FULL, { submission_deadline: "" }, "", false],
  ["with a note and a passed deadline", FULL, { submission_deadline: "1 Jan 2020" }, "Read from 3 uploaded documents " + evil, true],
  ["empty Summary", {}, null, "", false],
  ["hostile text everywhere", { overview: evil, key_deadlines: { submission: evil, clarification: evil, duration: evil }, estimated_value: evil,
    scope_of_work: [evil, null, 5], requirements: [evil], eligibility: [evil] }, { submission_deadline: evil }, evil, true],
  ["the row's deadline when the Summary has none", { overview: "x", key_deadlines: {} }, { submission_deadline: "2027-03-01" }, "", false],
];

for (const withScoring of [false, true]) {
  for (const [label, s, row, note, passed] of CASES) {
    test(`Summary: ${label}${withScoring ? " (with the scoring card)" : ""}`, () => {
      (globalThis as any).__setPassed(passed);
      (globalThis as any).__svWin = withScoring ? { ScoringView: {} } : {};
      const m = V.summaryViewModel(s, row, note);
      assert.equal(m.scoring, withScoring);
      // the old code fills the scoring card after React draws its box, so the old view is compared with an empty card
      sameHtml(draw(<Summary {...m} />), wrap(V.summaryViewHtml(m, "")), label, { space: true });
    });
  }
}

test("Summary model: facts read as before, empty lists are left out", () => {
  (globalThis as any).__setPassed(false);
  const m = V.summaryViewModel(FULL, {}, "");
  assert.deepEqual(m.facts.map((f: any) => f.v), ["22 Jan 2027, 12:00", "15 January 2027", "24 months", "£1.2m"]);
  assert.deepEqual(m.lists.map((l: any) => l.title), ["Scope of work", "Requirements"]);
  assert.equal(V.summaryViewModel({}, null, "").facts[0].v, "—");
});

test("Summary: Run prompt", () => {
  for (const cost of ["3", "0", evil]) sameHtml(draw(<SummaryPrompt cost={cost} />), wrap(V.summaryPromptViewHtml({ cost })), "prompt " + cost, { space: true });
});
