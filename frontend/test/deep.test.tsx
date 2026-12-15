// The Deep analysis screens (src/screens/Deep.tsx) draw exactly what deepPromptViewHtml() and deepViewHtml() at the end of
// web/js/app/25-deep-analysis.js draw from the same models, for every kind of crawl result, and with the AI briefing in
// each of its states, drafted form answers, the questions logged to the buyer, another tab and the Ready bar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { Deep, DeepPrompt } from "../src/screens/Deep";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const F: any = require(path.join(here, "..", "test", "deep.fixtures.cjs"));
const fn = (n: string) => {
  const m = joined.match(new RegExp(`\\n((?:async )?function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\})\\n`));
  if (!m) throw new Error(`no function ${n} in app.js`);
  return m[1];
};
const part = readFileSync(path.join(here, "..", "..", "web", "js", "app", "25-deep-analysis.js"), "utf8");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`
  const window = {}; const document = { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
  const $ = () => null; const isClosedTender = (r) => Boolean(r && r.closed); const isAwardNotice = () => false;
  ${fn("esc")}
  ${part}
  return {
    deepPromptModel, deepPromptViewHtml, deepViewModel, deepViewHtml,
    set(k, v) { if (k === "data") _deepData = v; if (k === "done") _deepDone = v; if (k === "answers") _deepFormAnswers = v; if (k === "clar") _deepClar = v; },
  };`)();

const ui = (extra: any = {}) => ({ el: null, savedAt: null, tab: "overview", ai: null, progress: false, forms: {}, acts: {}, clarLoaded: false, ...extra });
const check = (u: any, label: string) => {
  const m = V.deepViewModel(u);
  sameHtml(renderToStaticMarkup(<Deep {...m} />), V.deepViewHtml(m), label, { space: true });
  return m;
};
const reset = (d: any) => { V.set("data", d); V.set("done", new Set()); V.set("answers", {}); V.set("clar", []); };

test("the prompt before a crawl, open and closed", () => {
  for (const closed of [false, true]) {
    const m = V.deepPromptModel({ closed });
    assert.equal(m.closed, closed);
    sameHtml(renderToStaticMarkup(<DeepPrompt {...m} />), V.deepPromptViewHtml(m), `prompt closed=${closed}`, { space: true });
  }
});

test("every crawl result, as first drawn and on each tab", () => {
  F.RUNS.forEach((d: any, n: number) => {
    reset(d);
    for (const tab of ["overview", "dates", "docs", "text", "clar"]) check(ui({ tab }), `run ${n} tab ${tab}`);
    V.set("done", new Set(["submit form: https://forms.example.org/f/1"]));
    check(ui({ savedAt: "2026-12-01 10:30:00" }), `run ${n} saved, ticked`);
  });
});

test("the AI briefing box in each state, with the counts and the Ready bar", () => {
  reset(F.RUNS[1]);
  check(ui({ ai: { state: "run" } }), "ai run");
  check(ui({ ai: { state: "loading" } }), "ai loading");
  check(ui({ ai: { state: "error", error: F.evil } }), "ai error");
  F.BRIEFINGS.forEach(([a, cov]: any, n: number) => {
    for (const done of [[], ["register on the portal", "form of tender", "submit form: https://forms.example.org/f/1"]]) {
      V.set("done", new Set(done));
      check(ui({ ai: { state: "done", analysis: a, coverage: cov } }), `briefing ${n} first drawn`);
      const m = check(ui({ ai: { state: "done", analysis: a, coverage: cov }, progress: true }), `briefing ${n} counted`);
      assert.equal(m.ready.total, 3 + (n === 1 ? 5 : 0));
      assert.equal(m.ready.done, done.length && n === 1 ? 3 : done.length ? 1 : 0);
    }
  });
  // with every step ticked, the bar is full and green
  reset(F.RUNS[2]);
  V.set("done", new Set(["submit form: https://forms.example.org/only"]));
  const m = check(ui({ progress: true }), "all ticked");
  assert.deepEqual(m.ready, { done: 1, total: 1, pct: 100, color: "#16a34a" });
  // nothing to tick: the bar stays hidden
  reset(F.RUNS[0]);
  assert.match(renderToStaticMarkup(<Deep {...V.deepViewModel(ui({ progress: true }))} />), /id="deepReadyBar" hidden=""/);
});

test("a form's drafted answers, the line while drafting, an error and the links' new words", () => {
  reset(F.RUNS[1]);
  V.set("answers", { 0: F.ANSWERS, 2: F.ANSWERS.slice(0, 1) });
  check(ui({ forms: { 0: { answers: true }, 2: { answers: true } } }), "answers");
  check(ui({ forms: { 0: { answers: true } }, acts: { "0:copy:0": "Copied", "0:bank:1": "Saved to Answer Bank", "0:redraft:3": "Re-drafting…", "0:copyall:0": "Copied all" } }), "acts");
  const m = check(ui({ forms: { 1: { msg: "✍️ Checking your Answer Bank, then drafting the rest…", busy: true } } }), "busy");
  assert.equal(m.result.forms[1].busy, true);
  assert.match(renderToStaticMarkup(<Deep {...m} />), /data-deep-draft="1" disabled=""/);
  check(ui({ forms: { 1: { msg: "Paste the form's questions (or upload the questionnaire) above first." }, 2: { msg: F.evil } } }), "errors");
});

test("the questions logged to the buyer", () => {
  reset(F.RUNS[3]);
  check(ui({ tab: "clar", clarLoaded: true }), "no questions");
  V.set("clar", F.CLAR);
  const m = check(ui({ tab: "clar", clarLoaded: true }), "questions");
  assert.deepEqual(m.clar.map((c: any) => [c.answered, c.flag]), [[false, false], [true, true], [true, false]]);
});

test("nothing typed is ever put into the page as markup", () => {
  reset(F.RUNS[1]);
  V.set("answers", { 0: F.ANSWERS });
  V.set("clar", F.CLAR);
  const [a, cov] = F.BRIEFINGS[1];
  const html = renderToStaticMarkup(<Deep {...V.deepViewModel(ui({ ai: { state: "done", analysis: a, coverage: cov }, forms: { 0: { answers: true } }, clarLoaded: true }))} />);
  assert.ok(!html.includes("<img"), "no tag from the data");
  // a "javascript:" address found in a crawled page is not made a link
  assert.ok(!V.deepViewHtml(V.deepViewModel(ui({ tab: "dates" }))).includes("javascript:"), "no script link");
});
