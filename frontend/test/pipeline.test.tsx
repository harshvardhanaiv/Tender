// Pipeline board (src/screens/PipelineBoard.tsx) draws exactly what pipelineBoardHtml() draws from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { PipelineBoard } from "../src/screens/PipelineBoard";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const P = fromAppJs(["pipelineBoardHtml", "deepProgressView", "deepAlertStripView", "pipelineCompanySelectView", "pipelineCompanyOptionsView",
  "deepAlertsBannerView", "pipelineNeedsView", "pipelineNoCompanyView", "pipelineEntityCardHtml"],
  `const PIPELINE_STAGES = ["watching", "bidding", "submitted", "won", "lost"];
   const STAGE_LABEL = { watching: "Watching", bidding: "Bidding", submitted: "Submitted", won: "Won", lost: "Lost" };`);
const evil = `<img src=x onerror=alert(1)> & "q"`;
const card = (o: any) => ({ key: "fts:1", stage: "watching", title: "Roads", auth: "", notes: "", nocompany: false, source: "", company: "", addedFrom: "",
  fit: null, days: null, prog: null, alerts: null, companySelect: null, ...o });
const cards = [
  card({}),
  card({ key: "a:2", stage: "bidding", title: "Library", auth: "Leeds", notes: "Call\nback", nocompany: true, source: "Find a Tender", company: "Acme",
    addedFrom: "Buyer intelligence", fit: { score: 82, band: "strong", ai: true, label: "Good fit" }, days: { left: 3, closed: "" },
    prog: { done: 2, total: 5 }, companySelect: { cur: "Acme", names: ["Acme", "Beta"] },
    alerts: [{ latest: { message: "Deadline moved" }, all: [{ message: "a" }, { message: "b" }, { message: "Deadline moved" }] }, { latest: { message: "New form" }, all: [{ message: "New form" }] }] }),
  card({ key: evil, stage: "lost", title: evil, auth: evil, notes: evil, source: evil, company: evil, addedFrom: evil, fit: { score: 40, band: "weak", ai: false, label: "Poor fit" },
    days: { left: -4, closed: "1 Dec 2026" }, prog: { done: 5, total: 5 }, companySelect: { cur: "", names: ["Acme"] },
    alerts: [{ latest: { message: evil }, all: [{ message: evil }] }] }),
  card({ stage: "won", days: { left: 20, closed: "" }, fit: { score: 30, band: "weak", ai: false, label: "Poor fit" }, companySelect: { cur: "Gone Ltd", names: ["Acme", "Gone Ltd"] } }),
];
const ents = [{ kind: "buyer", key: "LEEDS", name: "LEEDS CITY", display: "Leeds City", from: "Search" }, { kind: "supplier", key: "9", name: evil, display: evil, from: evil }];
const cols = (withEnt: boolean, lapsed: boolean) => ["watching", "bidding", "submitted", "won", "lost"].map((stage) => ({
  stage, label: stage[0].toUpperCase() + stage.slice(1), color: "stage--" + stage, count: stage === "watching" && withEnt ? "1 + 2" : 1, countTitle: stage === "watching" && withEnt ? "1 tenders + 2 watched buyers or suppliers" : "",
  cards: cards.filter((c) => c.stage === stage), entities: stage === "watching" && withEnt ? ents : [], lapsed: lapsed && stage === "watching" ? [cards[2]] : [] }));
const banner = { open: true, count: 2, rows: [{ key: "fts:1", title: "Roads", message: "Moved", history: ["a", evil], ids: "1,2" }, { key: evil, title: evil, message: evil, history: null, ids: "" }] };
const noCompany = (n: number, many: boolean) => ({ items: [{ key: "a:2", title: "Library", buyer: "Leeds" }, { key: evil, title: evil, buyer: "" }].slice(0, n), many, names: ["Acme", evil] });
const parts = [
  { id: "deadlines", title: "⏰ Upcoming deadlines", count: 2, urgent: [{ key: "a:2", title: "Library", days: 3, meta: "Bidding · 14/12/2026" }, { key: evil, title: evil, days: 10, meta: evil }] },
  { id: "highfit", title: "🎯 High-fit tracked tenders", count: 7, total: 7, showAll: false, highFit: [{ key: "a:2", title: "Library", score: 82, band: "strong", meta: "Bidding" }] },
];
const stats = { tracked: 4, watched: 2, urgent7: 1, bidding: 1, highFit: 7 };

const needRow = (days: number, tone: string, o: any = {}) => ({ days, tone, when: days < 0 ? "2 days overdue" : "In 3 days", open: "tender", key: "a:2", what: "Deadline", title: "Library", ...o });
const needs = { total: 7, showAll: false, rows: [needRow(-2, "late", { open: "task", key: "9", what: "Task" }), needRow(3, "week", { key: evil, title: evil })] };

const models: any[] = [
  { empty: { kind: "all", search: false, profilePrompt: true } }, { empty: { kind: "all", search: false, profilePrompt: false } },
  { empty: { kind: "buyer", search: false } }, { empty: { kind: "supplier", search: true } }, { empty: { kind: "all", search: true } },
  { kind: "all", needs, entityOnly: false, banner, noCompany: noCompany(2, true), stats, profilePrompt: true, acc: { open: true, parts }, watched: 2, cols: cols(true, true) },
  { kind: "tender", needs: { ...needs, total: 2 }, entityOnly: false, banner: null, noCompany: noCompany(1, false), stats: { ...stats, watched: null }, profilePrompt: false,
    acc: { open: false, parts: [parts[1], { ...parts[1], id: "x", total: 3, showAll: true }] }, watched: 0, cols: cols(false, false) },
  { kind: "all", entityOnly: false, banner: { ...banner, open: false, count: 1 }, noCompany: null, stats, profilePrompt: false, acc: { open: false, parts: [] }, watched: 0, cols: cols(false, true) },
  { kind: "buyer", entityOnly: true, banner: null, noCompany: null, stats: { entity: { n: 2, week: 1, sources: 2, notes: 0 } }, profilePrompt: true,
    acc: { open: true, parts: [{ id: "recent", title: "🕒 Recently watched", count: 2, recent: ents }] }, watched: 2,
    cols: [{ stage: "watching", label: "Watching", color: "stage--watching", count: 2, cards: [], entities: ents, lapsed: [] }] },
  { kind: "supplier", entityOnly: true, banner: null, noCompany: null, stats: { entity: { n: 0, week: 0, sources: 0, notes: 0 } }, profilePrompt: false,
    acc: { open: false, parts: [] }, watched: 0, cols: [{ stage: "watching", label: "Watching", color: "stage--watching", count: 0, cards: [], entities: [], lapsed: [] }] },
];

test("every board state is drawn exactly as 19-pipeline-dashboard.js draws it", () => {
  for (const [i, m] of models.entries()) sameHtml(renderToStaticMarkup(<PipelineBoard {...m} />), P.pipelineBoardHtml(m), `model ${i}`, { space: true });
});

test("nothing from the server is drawn as markup", () => {
  assert.ok(!renderToStaticMarkup(<PipelineBoard {...models[5]} />).includes("<img"));
});
