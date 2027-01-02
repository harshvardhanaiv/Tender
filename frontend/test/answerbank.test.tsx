// Answer Bank (src/screens/AnswerBank.tsx) draws exactly what abCatTabsHtml() / abListHtml() in 39-answer-bank.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerBankFileBadges, AnswerBankList, AnswerBankTabs } from "../src/screens/AnswerBank";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const AB = fromAppJs(["abCatTabsHtml", "abListHtml", "abChecklistHtml", "formatCatLabel", "abFileBadgesHtml"],
  `const AB_FILE_NOTE = "Only the text of this file was read, to write this answer. The file is not kept and is not attached to bids: upload certificates and policies in Documents.";`);
const evil = `<img src=x onerror=alert(1)> & "q"`;

test("the category tabs are drawn exactly as 39-answer-bank.js draws them", () => {
  const cats = [{ cat: "Company Overview", count: 3 }, { cat: "Quality", count: 0 }, { cat: evil, count: 1 }, { cat: " Insurance & Certificates ", count: 2 }];
  for (const filter of ["", "Quality", evil, "Company Overview"]) {
    const v = { filter, total: 6, cats };
    sameHtml(renderToStaticMarkup(<AnswerBankTabs {...v} />), AB.abCatTabsHtml(v), `filter ${filter}`, { space: true });
  }
  const none = { filter: "", total: 0, cats: [] };
  sameHtml(renderToStaticMarkup(<AnswerBankTabs {...none} />), AB.abCatTabsHtml(none), "no categories", { space: true });
});

const cards: any[] = [
  { id: 1, category: "Quality", profileName: null, fileName: "", question: "Do you hold ISO 9001?", answer: "Yes, since 2019.", flags: [] },
  { id: 2, category: " Insurance & Certificates ", profileName: "Acme Ltd", fileName: "policy.pdf", question: "Insurance?", answer: "£10m PL",
    flags: [{ code: "expired", label: "Expired", detail: "Ran out on 1 Dec" }, { code: "thin", label: "Very short", detail: "Under 20 words" }] },
  { id: 3, category: evil, profileName: evil, fileName: evil, question: evil, answer: evil, flags: [{ code: evil, label: evil, detail: evil }] },
  { id: 4, category: "", profileName: "", fileName: "", question: "", answer: "", flags: [] },
];
const checklist: any = {
  sum: { covered: 2, total: 5, attention: 1, essentialMissing: 2 },
  rows: [
    { id: "iso9001", status: "covered", label: "ISO 9001", essential: true, sector: "", why: "Quality", action: "edit", match: "12" },
    { id: "pl", status: "attention", label: "Public liability", essential: false, sector: "Construction", why: "Expired", action: "docs", match: "doc:4" },
    { id: "h&s", status: "missing", label: evil, essential: true, sector: evil, why: evil, action: "add", match: "" },
  ],
};

test("the list is drawn exactly as 39-answer-bank.js draws it", () => {
  const views: any[] = [
    { mode: "cards", flagged: 0, attentionOnly: false, cards },
    { mode: "cards", flagged: 1, attentionOnly: false, cards: cards.slice(1, 2) },
    { mode: "cards", flagged: 3, attentionOnly: true, cards },
    { mode: "empty", isEmpty: true, filter: "" },
    { mode: "empty", isEmpty: false, filter: evil },
    { mode: "empty", isEmpty: false, filter: "", search: evil },
    { mode: "empty", isEmpty: false, filter: "Social value", search: "iso 9001" },
    { mode: "empty", isEmpty: false, filter: "", search: "" },
    { mode: "checklist", checklist },
    { mode: "checklist", checklist: { sum: { covered: 0, total: 0, attention: 0, essentialMissing: 0 }, rows: [] } },
    { mode: "checklist", checklist: null },
  ];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<AnswerBankList {...v} />), AB.abListHtml(v), `view ${i} (${v.mode})`, { space: true });
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<AnswerBankList mode="cards" flagged={0} attentionOnly={false} cards={cards} />)
    + renderToStaticMarkup(<AnswerBankList mode="checklist" checklist={checklist} />);
  assert.ok(!html.includes("<img"));
  assert.ok(!AB.abListHtml({ mode: "empty", isEmpty: false, filter: evil }).includes("<img"));
});

test("the attached documents in the add/edit form are drawn exactly as 39-answer-bank.js draws them", () => {
  const views: any[] = [{ files: [] }, { files: [{ name: "Quality policy 2026.pdf" }] },
    { files: [{ name: "a.docx" }, { name: evil }, { name: "" }] }];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<AnswerBankFileBadges {...v} />), AB.abFileBadgesHtml(v), `files ${i}`, { space: true });
  assert.ok(!renderToStaticMarkup(<AnswerBankFileBadges files={[{ name: evil }]} />).includes("<img src=x"));
  assert.ok(!AB.abFileBadgesHtml({ files: [{ name: evil }] }).includes("<img src=x"));
});
