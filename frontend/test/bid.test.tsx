// The Bid response result (src/screens/BidResult.tsx) draws exactly what bidResultViewHtml() in
// web/js/app/30-bid-proposal.js draws from the same model (bidResultModel), with the boxes the old code fills left empty
// (slots = false): for every kind of draft, on each tab, with ticked checklist rows, typed placeholders, download costs
// and with or without a brand kit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidResult } from "../src/screens/BidResult";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const F: any = require(path.join(here, "..", "test", "bid.fixtures.cjs"));
const SV: any = require(path.join(here, "..", "..", "web", "scoring-view.js"));
const FNS = ["esc", "applyPlaceholders", "renderFormattedMarkdownHtml", "_inlineMarkdown", "_previewMarkdown", "bidAnswerWords",
  "bidBrandChipHtml", "_todoPillText", "collectBidTodos", "isStandardDeclaration", "_todoSections", "hasFinancialQuestion", "bidDecisionCardHtml",
  "keyPeopleCardHtml", "deadlineBannerModel", "deadlineBannerViewHtml", "isDeadlinePassed", "parseDate", "_calendarDate",
  "submissionDeadlineText", "contractValueText", "checklistFlagText", "creditCostText", "renderProposal", "wordCountModel", "wordCountViewHtml", "bidResultModel",
  "bidResultViewHtml", "bidDlBtnHtml", "bidStageHeadHtml", "bidDraftBoxHtml", "bidSectionHtml"];
const CONSTS = ["_TODO_RE", "_FIN_Q_RE", "BID_TABS", "BID_SECTIONS", "BID_HEAD_BTN", "BID_SAVE_BTN", "BID_ENRICH_BTN", "BID_DRAFT_STYLE"];
const grab = (re: RegExp, n: string) => {
  const m = joined.match(re);
  if (!m) throw new Error(`no ${n} in app.js`);
  return m[1];
};
const src = FNS.map((n) => grab(new RegExp(`\\n((?:async )?function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\})\\n`), n))
  .concat(CONSTS.map((n) => grab(new RegExp(`\\n(const ${n} = [\\s\\S]*?;)\\n`), n))).join("\n");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const make = (opts: any = {}): any => new Function("SV", "opts", `
  const window = { ScoringView: opts.noScoring ? undefined : SV };
  const state = { resolvedPlaceholders: opts.typed || {}, creditCosts: opts.costs || {} };
  const brand = opts.brand || { disabled: false, checked: true };
  const $ = (id) => id === "bidBrandingOn" ? brand : null;
  ${src}
  return { bidResultModel, bidResultViewHtml, renderProposal };`)(SV, opts);

const SETTINGS = [{}, { noScoring: true }, { costs: { download: 2 } }, { brand: { disabled: true } },
  { typed: { "[PLACEHOLDER: years trading]": "12", "[NEEDS INPUT: director name]": F.evil } }];
const TABS = ["tab-dissection", "tab-checklist", "tab-response", "tab-clarifications"];

test("every draft, on each tab, as the HTML view draws it", () => {
  SETTINGS.forEach((opts, o) => {
    const V = make(opts);
    F.PROPOSALS.forEach((p: any, i: number) => F.ROWS.forEach((row: any, j: number) => TABS.forEach((tab) => {
      const m = V.bidResultModel(p, row, { tab, done: {} });
      sameHtml(renderToStaticMarkup(<BidResult {...m} />), V.bidResultViewHtml(m, false), `settings ${o} draft ${i} row ${j} ${tab}`, { space: true });
    })));
  });
});

test("ticked checklist rows", () => {
  const V = make();
  const m = V.bidResultModel(F.FULL, F.ROWS[0], { tab: "tab-checklist", done: { 1: true, 3: true } });
  assert.deepEqual(m.items.map((x: any) => x.done), [true, false, true]);
  const html = renderToStaticMarkup(<BidResult {...m} />);
  sameHtml(html, V.bidResultViewHtml(m, false), "ticked", { space: true });
  assert.match(html, /id="checklist-row-1" class="checklist-row--completed"/);
});

test("the costs are on the download buttons, and the old name draws the same HTML", () => {
  const V = make({ costs: { download: 2 } });
  const m = V.bidResultModel(F.FULL, F.ROWS[0]);
  assert.equal(m.dl.final.label, "Final export · 2 credits");
  assert.equal(m.dl.final.title, "Each download uses 2 credits.");
  const tip = (h: string) => h.replace(/svTip[a-z0-9]+/g, "svTip"); // ScoringView's tooltip ids are new on each draw
  assert.equal(tip(V.renderProposal(F.FULL, F.ROWS[0])), tip(V.bidResultViewHtml(m)));
});

test("the boxes the old code fills are drawn empty; the HTML view fills them", () => {
  const V = make();
  const m = V.bidResultModel(F.FULL, F.ROWS[0], { tab: "tab-response", done: {} });
  const react = renderToStaticMarkup(<BidResult {...m} />);
  assert.equal((react.match(/class="draft-box text-block-draft"[^>]*><\/div>/g) || []).length, 10); // letter, 2 sections, 4 questions, methodology, social value, pricing
  assert.match(react, /<div class="bid-advice-slot"><\/div>/);
  assert.match(react, /<span class="bid-brand-chip" id="bidBrandChip"><\/span>/);
  const html = V.bidResultViewHtml(m);
  assert.match(html, /<strong>pleased<\/strong>/);
  assert.match(html, /Advice: No-bid/);
  assert.match(html, /id="bidBrandChipOn"/);
});

test("nothing from the draft is read as markup", () => {
  const V = make({ typed: { [F.evil]: F.evil } });
  F.ROWS.forEach((row: any) => TABS.forEach((tab) => {
    const m = V.bidResultModel(F.EVIL, row, { tab, done: {} });
    const react = renderToStaticMarkup(<BidResult {...m} />);
    assert.doesNotMatch(react, /<img/);
    assert.doesNotMatch(V.bidResultViewHtml(m), /<img/);
  }));
});
