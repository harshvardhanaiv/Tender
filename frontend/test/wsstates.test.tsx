// The tender workspace's states (src/screens/WsStates.tsx) draw exactly what the old views draw from the same models:
// wsLoadingHtml() / wsErrorHtml() / wsPlaceholderHtml() / docStatusHtml() in web/js/app/23-analysis-summary.js and
// analyseFailureHtml() in 31-bid-checks.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { AnalyseFailure, DocStatus, WsError, WsLoading, WsPlaceholder } from "../src/screens/WsStates";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["wsStepsHtml", "wsLoadingHtml", "wsErrorHtml", "wsPlaceholderHtml", "docStatusHtml", "customDocsModel",
  "tenderPackViewHtml", "analyseErrorModel", "analyseErrorHtml", "analyseFailureHtml"]);
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

const load = (o: any) => Object.assign({ lines: 4, layout: "column", textId: "summaryLoadingText", text: "⏳ Reading tender details...",
  steps: null, timerId: "summaryLoadingTimer", timer: "0.0", background: false }, o);
const LOADS = [
  load({}),
  load({ textId: "analysisProgressMsg", timerId: "analysisProgressTimer", text: evil, timer: "12.3", background: true }),
  load({ lines: 3, layout: "center", textId: "deepLoadingText", timerId: "deepLoadingTimer", text: "🔬 Reading the notice, linked pages and documents..." }),
  load({ lines: 3, layout: "center", steps: [{ text: "Notice read", done: true }, { text: evil, done: true }, { text: "Reading documents", done: false }], timer: "48.0" }),
];

test("the loading views are drawn exactly as wsLoadingHtml() draws them", () => {
  for (const [i, v] of LOADS.entries()) sameHtml(draw(<WsLoading {...v} />), wrap(V.wsLoadingHtml(v)), `loading ${i}`);
});

test("the error line and the placeholder are drawn as before", () => {
  for (const message of ["Error: Failed to fetch", evil]) sameHtml(draw(<WsError message={message} />), wrap(V.wsErrorHtml({ message })), "error");
  for (const text of ["Click Run Clarification Analysis — documents will be fetched automatically from the portal.", evil]) {
    sameHtml(draw(<WsPlaceholder text={text} />), wrap(V.wsPlaceholderHtml({ text })), "placeholder");
  }
});

test("the documents line is drawn exactly as docStatusHtml() draws it", () => {
  const pack = { label: "Tender pack", message: evil, cutNote: "", links: [{ url: "https://x.test/a?b=1&c=2", text: "Portal" }, { url: "#", text: evil }],
    docs: [{ name: "ITT.docx", short: "ITT", details: "12 pages", unread: false }, { name: evil, short: evil, details: "", unread: true }] };
  const own = { pasted: ["Pasted text"], files: ["Spec.pdf", evil] };
  const MODELS: any[] = [
    { kind: "loading", text: "⏳ Reading the tender documents…" },
    { kind: "none", text: "📭 No tender documents found on portal — analysis will use description only" },
    { kind: "found", text: "📋 2 tender documents found — will be read automatically:", names: ["ITT.pdf", evil] },
    { kind: "found", text: "x", names: [] },
    { kind: "pack", pack },
    { kind: "pack", pack: { label: "", message: "", cutNote: "", links: [], docs: [] } },
    V.customDocsModel(null, []),
    V.customDocsModel(own, []),
    V.customDocsModel(own, ["Spec.pdf"]),
    V.customDocsModel({ pasted: [], files: ["Spec.pdf"] }, ["Spec.pdf"]),
  ];
  for (const [i, m] of MODELS.entries()) sameHtml(draw(<DocStatus {...m} />), wrap(V.docStatusHtml(m)), `docs ${i}`);
});

test("a failed analysis's red box is drawn exactly as analyseFailureHtml() draws it", () => {
  const tasks = [{ error: "Your role can view analyses but not run them.", errorHint: "Ask an admin.", errorKind: "role" },
    { error: "TypeError: Failed to fetch" }, { error: evil, errorHint: evil, errorKind: "failed" }, { error: "x", errorHint: "", errorKind: "failed" }];
  for (const [i, t] of tasks.entries()) {
    for (const retry of [false, true]) for (const kept of [false, true]) {
      const v = Object.assign(V.analyseErrorModel(t), { retry, kept });
      sameHtml(draw(<AnalyseFailure {...v} />), wrap(V.analyseFailureHtml(v)), `failure ${i}`);
    }
  }
  // the message and hint are the ones analyseErrorHtml() has always shown
  const v = V.analyseErrorModel(tasks[1]);
  assert.ok(V.analyseErrorHtml(tasks[1]).includes(v.hint.replace(/'/g, "&#39;")) || V.analyseErrorHtml(tasks[1]).includes(v.hint));
});
