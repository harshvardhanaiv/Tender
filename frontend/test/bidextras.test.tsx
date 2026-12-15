// The rest of the Bid response page (src/screens/BidExtras.tsx) draws exactly what the HTML views in web/js/app draw
// from the same models: the company question, the buyer's answers, the company file chips, the final export banner, the
// preview page and its notes, the tasks list, the category picker, the enrich files, the timeline panel and the
// methodology studio. Text must not become markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import {
  AbCatPicker, BidClarAnswers, BidCompanyAsk, BidCompanyFiles, BidPreviewCallouts, BidPreviewPage, EnrichFiles,
  FinalExportBanner, GanttPanel, MethStudio, TasksList,
} from "../src/screens/BidExtras";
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
const block = (n: string, end: string) => grab(new RegExp(`\\n(const ${n} = [\\s\\S]*?\\n${end})\\n`), n);
const names = ["esc", "bidCompanyAskModel", "bidCompanyAskHtml", "bidClarAnswersModel", "bidClarAnswersHtml", "bidCompanyFilesHtml",
  "finalExportBannerModel", "finalExportBannerHtml", "bidPreviewPageHtml", "bidPreviewCalloutsHtml", "tasksListModel", "taskActionsHtml",
  "taskItemHtml", "abCatPickerHtml", "enrichFilesHtml", "_ganttOwnerStyle", "ganttTableModel", "ganttPanelHtml", "_fmtShortDate",
  "methOutputHtml", "methStudioHtml"];
const src = ["let _ganttSave = 'idle';", line("_GANTT_SAVE_LABEL"), line("TASKS_EMPTY_HTML"), block("_GANTT_OWNER_PALETTE", "};"), block("_GANTT_HEAD_HTML", "      </div>`;")]
  .concat(names.map(fn)).join("\n");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`${src}\nreturn { ${names.join(", ")}, TASKS_EMPTY_HTML };`)();
const EVIL = `<img src=x onerror="alert(1)"> & "quotes"`;
const same = (el: ReactElement, old: string, label: string) => {
  const html = renderToStaticMarkup(el);
  sameHtml(html, old, label, { space: true });
  assert.ok(!html.includes("<img src=x"), `${label}: text became markup`);
};

test("the company question and the buyer's answers", () => {
  const profiles = [{ id: 1, name: "Acme Ltd", is_default: true }, { id: 2, name: EVIL }, { id: 3, name: "Third" }];
  for (const current of ["", "2", "1"]) {
    const m = V.bidCompanyAskModel({ title: EVIL }, profiles, current);
    same(<BidCompanyAsk {...m} />, V.bidCompanyAskHtml(m), "ask");
  }
  const m0 = V.bidCompanyAskModel({}, profiles.slice(0, 2), "");
  same(<BidCompanyAsk {...m0} />, V.bidCompanyAskHtml(m0), "ask untitled");
  for (const items of [[{ question: "Q1", answer: "A1" }], [{ question: EVIL, answer: EVIL, source: EVIL }, { question: "Q", answer: "A", source: "Portal" }]]) {
    const m = V.bidClarAnswersModel(items);
    same(<BidClarAnswers {...m} />, V.bidClarAnswersHtml(m), "answers");
  }
});

test("company file chips and the uploading line", () => {
  for (const m of [{ uploading: "", files: [] }, { uploading: EVIL, files: [] }, { uploading: "", files: [{ index: 0, name: "a.pdf" }, { index: 1, name: EVIL }] }]) {
    same(<BidCompanyFiles {...m} />, V.bidCompanyFilesHtml(m), "company files");
  }
});

test("the final export banner", () => {
  const items = Array.from({ length: 15 }, (_, i) => ({ section: i < 13 ? "Cover letter" : EVIL, kind: ["input", "confirm", "failed", "other", "x"][i % 5], tag: `[tag ${i}] ${i === 2 ? EVIL : ""}` }));
  const infos = [
    { counts: { total: 15, input: 3, confirm: 3, other: 6, failed: 1 }, items, blockers: ["5 things still need your input", EVIL, "b2", "b3", "b4", "b5", "b6", "b7"] },
    { counts: {}, items: [], blockers: [] },
    { counts: { failed: 2 }, items: items.slice(0, 2) },
  ];
  for (const info of infos) {
    const m = V.finalExportBannerModel(info);
    same(<FinalExportBanner {...m} />, V.finalExportBannerHtml(m), "banner");
  }
  const m = V.finalExportBannerModel(infos[0]);
  assert.equal(m.others.length, 6);
  assert.equal(m.groups[0].more, 1);
});

test("the preview page: branded, plain, anonymised, draft and empty", () => {
  const base = { company: EVIL, tenderLabel: `${EVIL} · REF-1`, initials: "EV", footer: "", font: "Calibri", brandColor: "#1B1F24", notes: [] };
  const cases = [
    { ...base, branded: true, anon: false, hasKit: true, logo: "data:image/png;base64,AAA", showMark: true, footer: EVIL, font: "Arial", brandColor: "#ff0000", draft: { number: "1", title: "1. Q", html: "<p>x</p>" }, ghost: null },
    { ...base, branded: true, anon: false, hasKit: true, logo: "", showMark: true, draft: null, ghost: { title: `1. ${EVIL}` } },
    { ...base, branded: true, anon: false, hasKit: true, logo: "", showMark: false, draft: null, ghost: { title: "2. Two" } },
    { ...base, branded: false, anon: true, hasKit: true, logo: "", showMark: false, draft: null, ghost: { title: "1. Your first answer" } },
    { ...base, branded: false, anon: false, hasKit: false, logo: "", showMark: false, draft: { number: "", title: "Covering letter", html: "" }, ghost: null },
  ];
  for (const m of cases) same(<BidPreviewPage {...m} />, V.bidPreviewPageHtml(m), "page");
  const notes = ["Branding on.", `Answers follow ${EVIL}`, "One page → of the draft."];
  same(<BidPreviewCallouts notes={notes} />, V.bidPreviewCalloutsHtml(notes), "callouts");
  // with a draft, the body is drawn empty for the old code to fill
  assert.match(renderToStaticMarkup(<BidPreviewPage {...cases[0]} />), /<div class="bid-paper__body"><\/div>/);
});

test("the tasks list", () => {
  const tasks = [
    { id: "proposal-a", type: "proposal", status: "running", message: EVIL, elapsedSeconds: 12.4, title: EVIL, startTime: Date.UTC(2026, 0, 1, 9, 5) },
    { id: "analysis-b", type: "analysis", status: "completed", elapsedSeconds: 40, title: "Two" },
    { id: "x\"y", type: "analysis", status: "failed", error: EVIL, title: "Three" },
    { id: "d", type: "proposal", status: "failed", title: "Four" },
  ];
  const m = V.tasksListModel(tasks);
  const old = m.tasks.map((t: any) => `<div class="task-item" data-task-id="${V.esc(t.id)}" id="task-item-${V.esc(t.id)}" style="position: relative;">${V.taskItemHtml(t)}</div>`).join("");
  same(<TasksList {...m} />, old, "tasks");
  same(<TasksList tasks={[]} />, V.TASKS_EMPTY_HTML, "no tasks");
  assert.equal(m.tasks[0].status, `⚙️ ${EVIL} (12s)`, "the message is text, not escaped twice");
});

test("the category picker and the enrich files", () => {
  for (const [cats, pre] of [[["General", EVIL, "Quality"], "Quality"], [["Only"], "Only"], [[], "General"]] as const) {
    const m = { categories: cats, preselect: pre };
    same(<AbCatPicker {...m} />, V.abCatPickerHtml(m), "picker");
  }
  for (const files of [[], ["a.pdf", EVIL]]) same(<EnrichFiles files={files} />, V.enrichFilesHtml({ files }), "enrich files");
});

test("the timeline panel: loading, errors and the table", () => {
  for (const m of [{ kind: "loading" }, { kind: "error", rateLimit: true, message: EVIL }, { kind: "error", rateLimit: false, message: "Failed" }]) {
    same(<GanttPanel {...m} />, V.ganttPanelHtml(m), "gantt state");
  }
  const start = new Date(2026, 0, 5);
  const phDates = (ph: any) => ({ start: new Date(start.getTime() + (ph.start - 1) * 7 * 864e5), end: new Date(start.getTime() + (ph.start - 1 + ph.duration) * 7 * 864e5) });
  const toInput = (d: Date) => d.toISOString().slice(0, 10);
  const phases = [
    { label: "Mobilise", start: 1, duration: 2, assignee: "Project Manager", colour: "#2563eb" },
    { label: EVIL, start: 3, duration: 4, assignee: EVIL },
    { start: 7, duration: 1, assignee: "" },
    { label: "QA", start: 8, duration: 3, assignee: "QA lead", colour: "red;background:url(x)" },
  ];
  for (const unit of ["weeks", "months"]) for (const save of ["idle", "saving", "saved"]) {
    const m = { ...V.ganttTableModel(unit, phases, 12, phDates, toInput), save };
    same(<GanttPanel {...m} />, V.ganttPanelHtml(m), "gantt table");
  }
  const none = V.ganttTableModel("weeks", [], 8, phDates, toInput);
  same(<GanttPanel {...none} />, V.ganttPanelHtml(none), "gantt empty");
});

test("the methodology studio", () => {
  const frameworks = [
    { id: "linear", label: "Linear", sub: "Step-by-step", svg: '<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><path d="M8 16h16" stroke="#6366f1"></path></svg>', selected: true, aiPick: true },
    { id: "agile", label: "Agile / Sprint", sub: "Iterative cycles", svg: '<svg width="32" height="32"><circle cx="16" cy="16" r="2.5" fill="#7c3aed"></circle></svg>', selected: false, aiPick: false },
  ];
  const styles = [{ id: "corporate", label: "Corporate (navy + white)", active: true }, { id: "dark", label: "Dark / presentation", active: false }];
  const outputs = [null, { kind: "loading" }, { kind: "error", rateLimit: true, message: EVIL }, { kind: "error", rateLimit: false, message: "Failed" },
    { kind: "diagram", title: EVIL, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 200" width="800" height="200"><rect width="800" height="200" fill="#fff" rx="12"></rect><text x="400" y="28">&lt;img&gt; &amp; title</text></svg>' }];
  for (const output of outputs) for (const busy of [false, true]) {
    const m = { busy, frameworks, styles, output };
    same(<MethStudio {...m} />, V.methStudioHtml(m), "studio");
  }
});
