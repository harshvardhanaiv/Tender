// The lists inside the Bid response setup steps (src/screens/BidSetup.tsx) draw exactly what their HTML views in the old
// code draw from the same models: the attached buyer documents, "Will use:", the brand kit card, My Documents (with
// every expiry badge), the readiness card and the past-bid panels (what was learned and the answer plan), with text
// that must not become markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidFiles, BidUserDocs, BrandKitCard, PastPanel, Readiness, WillUse } from "../src/screens/BidSetup";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const FNS = ["esc", "bidFileChipsModel", "bidFileChipsHtml", "outcomeBadgeModel", "outcomeBadgeHtml", "willUseModel", "willUseHtml",
  "_initials", "brandKitCardModel", "brandKitCardHtml", "formatDocDate", "formatDocDateTime", "cpFormatBytes", "expiryBadgeModel",
  "expiryBadgeHtml", "getExpiryBadgeHtml", "bidDocWhyOut", "bidUserDocsModel", "bidUserDocsHtml", "readinessModel", "readinessHtml", "renderReadiness",
  "learnedModel", "learnedHtml", "planModel", "planHtml", "pastPanelModel", "pastPanelHtml", "renderLearnedHtml", "renderPlanHtml",
  "renderStylePreview"];
const CONSTS = ["READINESS_SEV"];
const grab = (re: RegExp, n: string) => {
  const m = joined.match(re);
  if (!m) throw new Error(`no ${n} in app.js`);
  return m[1];
};
// a function over several lines, or one on a single line
const fn = (n: string) => {
  const long = new RegExp(`\\n(function ${n}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\})\\n`);
  return grab(long.test(joined) ? long : new RegExp(`\\n(function ${n}\\([^)]*\\) \\{.*\\})\\n`), n);
};
const src = FNS.map(fn).concat(CONSTS.map((n) => grab(new RegExp(`\\n(const ${n} = [\\s\\S]*?;)\\n`), n))).join("\n");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`${src}\nreturn { ${FNS.join(", ")} };`)();
const EVIL = `<img src=x onerror="alert(1)"> & "quotes" 'single'`;
const same = (C: any, m: any, html: string, label: string) => sameHtml(renderToStaticMarkup(<C {...m} />), html, label, { space: true });
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

test("step 6: the attached buyer documents", () => {
  for (const files of [[], [{ filename: "ITT.pdf" }, { filename: EVIL }, {}]]) {
    const m = V.bidFileChipsModel(files);
    same(BidFiles, m, V.bidFileChipsHtml(m), `files ${files.length}`);
  }
});

test("step 5: Will use, every outcome, with and without a topic match", () => {
  const bids = [
    { title: "Windows 2023", buyer: "Example Council", sector: "Housing", year: 2023, match: 72, outcome: "won" },
    { title: EVIL, outcome: "lost", match: 0 },
    { title: "Plain", sector: EVIL, outcome: "unknown" },
    { title: "No line" },
  ];
  for (const m of [V.willUseModel(bids), V.willUseModel([]), { off: true }]) same(WillUse, m, V.willUseHtml(m), "will use");
  assert.equal(V.willUseModel(bids).bids[0].line, "Example Council · Housing · 2023 · topic match 72%");
  assert.equal(V.willUseModel(bids).bids[1].line, "topic match 0% · tone and layout only, no reusable text");
});

test("step 4: the brand kit card", () => {
  const kits = [null, { color: "1f4e79", font: "Arial", has_logo: true, logo: "data:image/png;base64,AAA", footer_text: EVIL },
    { color: "zz12<>34ab", font: EVIL }];
  for (const kit of kits) for (const company of ["Example Builders Ltd", "", EVIL]) {
    const m = V.brandKitCardModel(kit, company);
    same(BrandKitCard, m, V.brandKitCardHtml(m), `kit ${JSON.stringify(kit)} ${company}`);
  }
  assert.equal(V.brandKitCardModel(kits[2], "x").color, "#1234ab");
});

test("step 2: My Documents, each expiry badge, and the lines without a list", () => {
  const offsets = [-10, 0, 1, 2, 3, 6, 12, 25, 200];
  const docs = offsets.map((n, i) => ({ id: 100 + i, filename: i === 1 ? EVIL : `Cert ${i}.pdf`, file_size: 1500 * (i + 1),
    uploaded_at: "2026-11-02 10:11:12.123", issue_date: i % 2 ? "2026-01-05" : "", expiry_date: day(n) }));
  docs.push({ id: 200, filename: "No dates.docx", file_size: 0 } as any);
  const m = V.bidUserDocsModel(docs, new Set(["101", "105"]), 7, 3);
  same(BidUserDocs, m, V.bidUserDocsHtml(m), "list");
  assert.deepEqual(m.docs.filter((d: any) => d.checked).map((d: any) => d.id), ["101", "105"]);
  assert.deepEqual(m.docs.map((d: any) => d.badge && d.badge.cls.split("--")[1]),
    ["expired", "critical", "critical", "critical", "critical", "urgent", "warning", "notice", "valid", null]);
  for (const kind of ["noProfile", "empty"]) same(BidUserDocs, { kind }, V.bidUserDocsHtml({ kind }), kind);
  assert.equal(V.getExpiryBadgeHtml(day(-3)), V.expiryBadgeHtml(V.expiryBadgeModel(day(-3))));
  assert.equal(V.getExpiryBadgeHtml(""), "");
  assert.equal(V.getExpiryBadgeHtml("not a date"), "");
});

test("the readiness card: scored, limited, ticked sign-off, and its notes", () => {
  const full = { score: 64, ready: false, items: [
    { severity: "P0", text: "Answer Question 4", goto: "Question 4", fix: { kind: "question", number: "4" } },
    { severity: "P1", text: EVIL }, { severity: "P9", text: "odd" }],
    signoff: [{ key: "legal", text: "Legal checked", ticked: true, by: "jo", at: "15 Dec" }, { key: EVIL, text: EVIL, ticked: false }] };
  const limited = { limited: true, label: "Draft too short to score", items: [], signoff: [], ready: true };
  for (const d of [full, limited]) {
    const m = V.readinessModel(d);
    same(Readiness, m, V.readinessHtml(m), "readiness");
    assert.equal(V.renderReadiness(d), V.readinessHtml(m));
  }
  same(Readiness, { note: EVIL }, V.readinessHtml({ note: EVIL }), "note");
});

test("what was learned and the answer plan, in the card and the preview tabs", () => {
  const style = {
    profile: { learned: true, words_per_sentence: 18, figures_per_100: 2.5, tables: 3, answers: 5, subheadings: 4, words_per_answer: 610, opens_direct: true },
    bids: [{ title: "Windows 2023" }, { title: EVIL }], advice: EVIL, style_brief: "Short sentences.",
    plan: [{ number: "1", question: "Method", weight_pct: 20, words: 500, limit: 750, subheadings: "Approach; Risks",
      reusable: { source_bid: EVIL, source_question: "Q2", facts_to_confirm: 3 } }, { number: "2", question: EVIL, weight_pct: null }],
  };
  const datas = [style, { ...style, plan_source: "sections", advice: "", bids: [{ title: "One" }] }, { mode: "off", profile: {}, bids: [], plan: [] },
    { profile: {}, bids: [], plan: [] }, { error: EVIL }];
  for (const d of datas) for (const part of ["both", "learned", "plan"]) {
    const m = V.pastPanelModel(d, part);
    same(PastPanel, m, V.pastPanelHtml(m), `${part} ${JSON.stringify(d).slice(0, 40)}`);
  }
  same(PastPanel, { part: "note", note: "Working it out..." }, V.pastPanelHtml({ part: "note", note: "Working it out..." }), "working");
  assert.equal(V.renderStylePreview(style), V.pastPanelHtml(V.pastPanelModel(style, "both")));
  assert.equal(V.renderLearnedHtml(style), V.learnedHtml(V.learnedModel(style)));
  assert.equal(V.renderPlanHtml(style), V.planHtml(V.planModel(style)));
});

test("text never becomes markup", () => {
  const html = [
    renderToStaticMarkup(<BidFiles {...V.bidFileChipsModel([{ filename: EVIL }])} />),
    renderToStaticMarkup(<WillUse {...V.willUseModel([{ title: EVIL, buyer: EVIL }])} />),
    renderToStaticMarkup(<BrandKitCard {...V.brandKitCardModel({ color: "123456", font: EVIL, footer_text: EVIL }, EVIL)} />),
    renderToStaticMarkup(<BidUserDocs {...V.bidUserDocsModel([{ id: 1, filename: EVIL, file_size: 1 }], new Set(), 1, 1)} />),
    renderToStaticMarkup(<Readiness {...V.readinessModel({ items: [{ severity: EVIL, text: EVIL, goto: EVIL }], signoff: [{ key: "a", text: EVIL }] })} />),
    renderToStaticMarkup(<PastPanel {...V.pastPanelModel({ profile: { learned: true }, bids: [{ title: EVIL }], advice: EVIL, style_brief: EVIL, plan: [{ question: EVIL }] }, "both")} />),
  ].join("");
  assert.doesNotMatch(html, /<img src=x/);
});
