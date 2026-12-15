// The Clarifications result (src/screens/Clarifications.tsx) draws exactly what clarViewHtml() at the end of
// web/js/app/24-clarifications.js draws from the same model (clarViewModel), for every kind of run, and with the email
// and portal text filled in, another output tab chosen and an import message, which React draws from the model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { Clarifications } from "../src/screens/Clarifications";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const RUNS: any[] = require(path.join(here, "..", "test", "clarifications.fixtures.cjs"));
const fn = (n: string) => {
  const m = joined.match(new RegExp(`\\n((?:async )?function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\})\\n`));
  if (!m) throw new Error(`no function ${n} in app.js`);
  return m[1];
};
// the view is the end of 24-clarifications.js
const part = readFileSync(path.join(here, "..", "..", "web", "js", "app", "24-clarifications.js"), "utf8");
const start = part.indexOf("// ── The Clarifications result");
if (start < 0) throw new Error("no Clarifications view in 24-clarifications.js");
const view = part.slice(start);
const status = joined.match(/\nconst CLAR_STATUS = .*\n/);
if (!status) throw new Error("no CLAR_STATUS");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`
  const state = { uploadedFiles: [{ filename: "ITT.pdf" }] }; const window = {}; const $ = () => null; let _clarOut = null;
  function deadlineBannerModel(r) { return r && r.title === "T" ? { date: "1 Jan 2020" } : null; }
  ${status[0]}
  ${["esc", "deadlineBannerViewHtml", "shortDocName", "shortSource", "isCustomTender", "isClarCardRun", "fmtClarDate"].map(fn).join("\n")}
  ${view}
  return { clarViewModel, clarViewHtml, setOut: (o) => { _clarOut = o; } };`)();

const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (m: any) => renderToStaticMarkup(<div><Clarifications {...m} /></div>);
// a browser reading the old HTML puts the fact sheet's rows in a <tbody>, as React draws them
const wrap = (html: string) => `<div>${html.replace(/(<table class="fact-sheet__table">)([\s\S]*?)(<\/table>)/g, "$1<tbody>$2</tbody>$3")}</div>`;
const copy = (x: any) => JSON.parse(JSON.stringify(x));

for (const [label, a, row, n, names, saved] of RUNS) {
  test(`Clarifications: ${label}`, () => {
    V.setOut(null);
    const m = V.clarViewModel(copy(a), row, n, names, saved);
    sameHtml(draw(m), wrap(V.clarViewHtml(m)), label, { space: true });
  });
}

const OUTS: [string, any, string][] = [
  ["email ready", { email: { count: 2, to: "buyer@example.com", subject: "Questions: ref 12", body: "Dear buyer\n1. " + evil }, counts: { ticked: 2, sent: 1, answered: 1 }, portal: ["Msg one " + evil, "Msg two"] }, "email"],
  ["portal only", { email: { count: 2, portal_only: true, channel: "In-Tend" }, counts: { ticked: 2 }, portal: ["one"] }, "portal"],
  ["nothing to send", { email: { count: 0 }, counts: {}, portal: [] }, "log"],
  ["no address", { email: { count: 1, subject: evil, body: "b" }, counts: { ticked: 1 } }, "email"],
];
for (const [label, out, tab] of OUTS) {
  test(`Clarifications outputs: ${label} (${tab} tab)`, () => {
    V.setOut(out);
    const ui = { tab, importMsg: label === "email ready" ? "2 answers found; 1 matched " + evil : "", uploaded: [] };
    const [, a, row, n, names, saved] = RUNS[0];
    const m = V.clarViewModel(copy(a), row, n, names, saved, ui);
    assert.equal(m.outputs.tab, tab);
    sameHtml(draw(m), wrap(V.clarViewHtml(m)), label, { space: true });
    V.setOut(null);
  });
}

test("Clarifications model: edits show in the cards and the counts", () => {
  const a = copy(RUNS[0][1]);
  a.questions_table[0].status = "sent"; a.questions_table[0].sent_on = "2026-12-10"; a.questions_table[0].include = false; a.questions_table[0].answer = "Yes";
  const m = V.clarViewModel(a, {}, 0, [], false);
  const c = m.cards.groups[0].cards[0];
  assert.equal(c.status, "sent"); assert.equal(c.off, true); assert.equal(c.answer, "Yes"); assert.match(c.sent, /^Sent 10 Dec/);
  assert.equal(m.overview.stats[0].strong, "3");
  const html = draw(m);
  assert.ok(!/<img src=x/.test(draw(V.clarViewModel(copy(RUNS[4][1]), {}, 1, [evil], false))), "nothing from the run is drawn as markup");
  assert.match(html, /data-ref="P1"/);
});
