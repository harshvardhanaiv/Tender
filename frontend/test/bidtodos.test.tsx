// The "Things to confirm" card (src/screens/BidTodos.tsx) draws exactly what bidTodosHtml() in web/js/app/31-bid-checks.js
// draws from the same model: every kind of gap, typed values, the fold after 20 rows, Confirm all from past bids, and the
// card with nothing left. Text must not become markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidTodos } from "../src/screens/BidTodos";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const grab = (re: RegExp, n: string) => {
  const m = joined.match(re);
  if (!m) throw new Error(`no ${n} in app.js`);
  return m[1];
};
const fn = (n: string) => {
  const long = new RegExp(`\\n(function ${n}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\})\\n`);
  return grab(long.test(joined) ? long : new RegExp(`\\n(function ${n}\\([^)]*\\) \\{.*\\})\\n`), n);
};
const line = (n: string) => grab(new RegExp(`\\n(const ${n} = .*)\\n`), n);
const src = ["_TODO_RE", "_TODO_KIND", "BID_TODOS_SHOWN"].map(line).concat(["esc", "_todoSections", "isStandardDeclaration", "collectBidTodos", "bidTodosModel", "bidTodosHtml"].map(fn)).join("\n");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`${src}\nreturn { collectBidTodos, bidTodosModel, bidTodosHtml };`)();
const EVIL = `<img src=x onerror="alert(1)"> & "quotes"`;
const same = (m: any, label: string) => sameHtml(renderToStaticMarkup(<BidTodos {...m} />), V.bidTodosHtml(m), label, { space: true });

const many = Array.from({ length: 25 }, (_, i) => `[NEEDS INPUT: fact ${i}]`).join(" ");
const PROPOSALS = [
  { bid_response: { cover_letter: { content: "Dear [NEEDS INPUT: name] at [CONFIRM: Acme Ltd] [CONFIRM: 50 staff - from a past bid] [CONFIRM: ISO 9001 - from a past bid] [Check the logo] [CONFIRM: no conflicts of interest exist] [CONFIRM: we have not colluded with any other bidder]" },
    executive_summary: { content: "Again [NEEDS INPUT: name] [NEEDS INPUT: " + EVIL + "]" }, itt_question_responses: [{ question_number: 4, response: "[CONFIRM: 50 staff - from a past bid]" }] } },
  { bid_response: { cover_letter: { content: "No gaps." } } },
  { bid_response: { cover_letter: { content: many }, itt_question_responses: [{ question_number: 1, response: many + " [CONFIRM: one - from a past bid]" }] } },
];

test("every card: kinds, typed values, the fold, Confirm all, nothing left", () => {
  for (const p of PROPOSALS) for (const drafts of [{}, { "[NEEDS INPUT: name]": EVIL, "[CONFIRM: Acme Ltd]": "Acme & Co" }]) {
    same(V.bidTodosModel(V.collectBidTodos(p), drafts), "todos");
  }
});

test("the fold and the counts", () => {
  const m = V.bidTodosModel(V.collectBidTodos(PROPOSALS[2]), {});
  const html = renderToStaticMarkup(<BidTodos {...m} />);
  assert.equal(m.count, 26);
  assert.match(html, /25 need your input[\s\S]*Show 5 more[\s\S]*1 to check/);
  assert.ok(!html.includes("btnTodoConfirmPast"), "one value from a past bid has no Confirm all");
  const first = renderToStaticMarkup(<BidTodos {...V.bidTodosModel(V.collectBidTodos(PROPOSALS[0]), { "[NEEDS INPUT: name]": EVIL })} />);
  assert.match(first, /Confirm all 2 from past bids/);
  assert.ok(!first.includes("<img"));
  assert.match(first, /2 standard declarations<\/summary>[\s\S]*Confirm all 2 declarations/);
});
