// My Profile › Email (Outreach) (src/screens/EmailOutreach.tsx) draws exactly what the views in web/email-outreach.js
// draw from the same models.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { EoHistory, EoParts, EoStatus } from "../src/screens/EmailOutreach";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "email-outreach.js"), "utf8");
const win: any = {};
vm.runInNewContext(src, { window: win });  // no document: only the views are made
const E = win.EmailOutreach;

const bad = `<img src=x onerror=alert(1)> & "q" 'x'`;
const statuses: any[] = [null, { can_send: false }, { can_send: false, problem: bad },
  { can_send: true, ready: false }, { can_send: true, ready: false, problem: bad, hint: bad, setup_hints: [bad, "two"], configured: true },
  { can_send: true, ready: true, mode: "live", key_hint: bad, configured: true, setup_hints: ["a"], usage: { sent_today: 3, daily_cap: 50 },
    wallet: { credits: 120, connected: { mailboxes: 1 }, mailboxes: [{ email: "a@b.c" }, { email: bad }, null, {}] } },
  { can_send: true, ready: true, mode: "test", wallet: { connected: { mailboxes: 3 }, credits: 0 }, usage: {} },
  { can_send: true, ready: true, wallet: { connected: [1] } }];
const results: any[] = [null, {}, { sent: [1, 2], campaigns: [{ recipients: 1, resumed: true }, { recipients: 5 }], daily_limited: [{ email: bad }],
  failed: [{ email: bad, reason: bad }, { email: "x", step: "draft", reason: "r" }], stopped: bad, hint: bad, deferred: [{ email: bad, reason: "r" }, { reason: "no mail" }],
  skipped: [{ email: "s", reason: bad }] }, { sent: [1] }];
const previews: any[] = [null, {}, { single: [1], campaigns: [{ recipients: [1, 2] }], resume: [{ recipients: [1] }], daily_limited: [1, 2], skipped: [{ email: bad, reason: bad }] }];
const hist: any[] = [null, [], [{ email: bad, mode: "campaign", label: bad, error: bad, sent_at: "2026-12-15T10:11:12Z" }, { email: "a", mode: "single", label: "Sent", created_at: "2026-12-14T09:00" }, { email: "b" }]];
const plain = (x: any) => JSON.parse(JSON.stringify(x));

test("the status line, every state", () => {
  statuses.forEach((info, i) => {
    const m = plain(E.statusModel(info));
    const html = renderToStaticMarkup(<EoStatus m={m} />);
    sameHtml(html, E.statusViewHtml(m), `status ${i}`, { space: true });
    assert.equal(E.statusViewHtml(m), E.statusHtml(info));
    assert.ok(!html.includes("<img"));
  });
});

test("the result box: results, previews, errors and single lines", () => {
  const all = [...results.map(E.resultModel), ...previews.map(E.previewModel), E.errorModel(bad, [{ email: bad, reason: "r" }]), E.errorModel("Too fast", null),
    [{ cls: "eo-hint", text: "Working…" }]];
  all.forEach((parts, i) => {
    const p = plain(parts);
    const html = renderToStaticMarkup(<EoParts parts={p} />);
    sameHtml(html || "", E.partsViewHtml(p), `parts ${i}`, { space: true });
    assert.ok(!html.includes("<img"));
  });
});

test("the history", () => {
  hist.forEach((sends, i) => {
    const m = plain(E.historyModel(sends));
    sameHtml(renderToStaticMarkup(<EoHistory m={m} />), E.historyViewHtml(m), `history ${i}`, { space: true });
  });
});
