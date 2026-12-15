// Funding's AI tools window (src/screens/FundingAi.tsx) draws exactly what modalHtml() / paneHtml() / calcHtml() in
// web/funding-ai.js draw, in every state of every tool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { FundingAi, FundingAiCalc, FundingAiPane } from "../src/screens/FundingAi";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
// funding-ai.js exports its pure views with module.exports and stops before the controller when there is no document
const F: any = createRequire(import.meta.url)(path.join(here, "..", "..", "web", "funding-ai.js"));

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const grants: any[] = [
  { label: "g1", name: "Net Zero Fund", funder: "Defra", min_award: 5000, max_award: 50000 },
  { label: "g2", name: evil, funder: evil, fit: { verdict: "unlikely", blocker: "Scotland only." } },
  { label: "g3", name: "No funder", fit: { verdict: "unlikely" } },
  { label: "g4", name: "Likely", funder: null, fit: { verdict: "likely" } },
];

const results: Record<string, any[]> = {
  eligibility: [
    { verdict: "probably", headline: "Mostly fits", criteria: [{ criterion: "SME", status: "met", evidence: "12 staff" }, { criterion: evil, status: "odd" }], missing: ["Accounts"], next_steps: [] },
    { verdict: "weird", headline: evil },
    {},
  ],
  summary: [
    { overview: "Short", funds: ["Kit", evil], who_can_apply: ["SMEs"], award: "Up to £50k", key_dates: [], deal_breakers: ["Scotland"], how_to_apply: ["Online"] },
    {},
  ],
  draft: [
    { sections: [{ heading: "Need", text: "a\nb\n\nc", gaps: ["staff", evil] }, { heading: evil, text: evil }, { heading: "Empty" }], gaps: ["Budget"] },
    { sections: [] },
  ],
  analysis: [
    { recommendation: "no_go", reason: "Too small.", funder_priorities: ["Jobs"], strengths: ["x"], weaknesses: [], competition: "High", assessment_hints: ["y"], risks: ["r"], next_steps: ["n"] },
    { recommendation: "?", reason: evil },
  ],
  questions: [
    { questions: [{ question: "Is VAT eligible? <b>", topic: "eligible costs", why: "Not stated" }, { question: "Second?", topic: "other", why: "" }, { question: evil, topic: evil, why: evil }] },
    { questions: [] },
  ],
  budget: [
    { funding_rate_percent: 50, rate_note: "Standard rate.", match_required: "Half", eligible_costs: ["Staff"], ineligible_costs: ["VAT"], state_aid: "De minimis", other_conditions: ["UK only"] },
    { rate_note: "" },
    { rate_note: evil },
  ],
  evidence: [
    { items: [
      { item: "Accounts", stage: "application", required: true, why: "Shows turnover", documents: [{ filename: "accounts.pdf" }, { filename: evil, expired: true, expiry_date: "2025-01-01" }] },
      { item: evil, stage: "claim", required: false },
      { item: "Bank letter", stage: "odd", required: true, documents: [] },
    ] },
    { items: [] },
  ],
};

const kept: Record<string, any[]> = {
  questions: [{}, { q: { "Is VAT eligible? <b>": { status: "answered", note: "Yes, it is" }, "Second?": { status: "asked", note: evil } } }],
  budget: [{}, { cost: "80000" }, { cost: "200000" }, { cost: "-5" }, { cost: "abc" }, { cost: "1000" }],
  evidence: [{}, { have: { "Accounts": true, [evil.slice(0, 80)]: true } }],
};

function paneStates(kind: string): any[] {
  const out: any[] = [null, { status: "loading" }, { status: "loading", running: true }, { status: "idle" }, { status: "error", error: evil }];
  for (const result of results[kind]) {
    for (const state of kept[kind] || [{}]) {
      out.push({ status: "done", result, state, cached: true, savedAt: "2026-10-28T10:00:00" });
      out.push({ status: "done", result, state, cached: false, profile: { name: evil } });
    }
    out.push({ status: "done", result, state: { edited: "## Mine\n- one\n\nplain " + evil }, cached: true });
    out.push({ status: "done", result, state: { edited: "## Mine" }, showAi: true });
    out.push({ status: "done", result, state: { edited: "   " } });
    out.push({ status: "done", result, state: {}, editing: true });
    out.push({ status: "done", result, state: { edited: "## Mine\n" + evil }, editing: true });
  }
  return out;
}

// toText() is what funding-ai.js hands the editor; the old view works it out itself
const editTextOf = (kind: string, st: any, grant: any) =>
  st && st.status === "done" && st.editing ? ((st.state || {}).edited && String(st.state.edited).trim() ? st.state.edited : F.toText(kind, st.result, grant)) : "";

test("each tool's pane is drawn exactly as funding-ai.js draws it", () => {
  let n = 0;
  for (const [kind] of F.TOOLS) {
    for (const st of paneStates(kind)) {
      for (const grant of grants) {
        for (const costs of [undefined, { [kind]: 0 }, { [kind]: 1 }, { [kind]: 7 }]) {
          const react = renderToStaticMarkup(<FundingAiPane kind={kind} st={st} costs={costs} grant={grant} editText={editTextOf(kind, st, grant)} />);
          sameHtml(react, F.paneHtml(kind, st, costs, grant), `${kind} #${n++} ${JSON.stringify(st && st.status)}`);
        }
      }
    }
  }
  assert.ok(n > 1000);
});

test("the whole window is drawn exactly as modalHtml() draws it", () => {
  for (const grant of grants) {
    for (const [active] of F.TOOLS) {
      for (const states of [{}, { [active]: { status: "idle" } }, { [active]: { status: "done", result: results[active][0], state: {}, cached: true } }]) {
        const react = renderToStaticMarkup(<FundingAi grant={grant} active={active} states={states} costs={{ eligibility: 1, summary: 2, draft: 6, analysis: 5, questions: 2, budget: 2, evidence: 2 }} />);
        sameHtml(react, F.modalHtml(grant, active, states, { eligibility: 1, summary: 2, draft: 6, analysis: 5, questions: 2, budget: 2, evidence: 2 }), `${active} ${grant.label}`);
      }
    }
  }
});

test("the budget sums are drawn exactly as calcHtml() draws them", () => {
  for (const grant of [grants[0], {}, { max_award: 1000 }, { min_award: 100000 }]) {
    for (const r of results.budget) {
      for (const cost of ["", "0", "80000", "200000", "1234.5", "x", null]) {
        sameHtml(renderToStaticMarkup(<FundingAiCalc grant={grant} r={r} cost={cost} />), F.calcHtml(grant, r, cost), `calc ${cost}`);
      }
    }
  }
});

test("the note after Copy / Download is drawn into #faiActNote", () => {
  const st = { status: "done", result: results.summary[0], state: {}, cached: true };
  const html = renderToStaticMarkup(<FundingAiPane kind="summary" st={st} costs={undefined} grant={grants[0]} note={"Copied. " + evil} />);
  assert.match(html, /<span class="fai-hint" id="faiActNote" role="status">Copied\. &lt;img/);
});
