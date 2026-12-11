// Message center (src/screens/MessageCenter.tsx) draws exactly what panelHtml() in web/message-center.js draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageCenter, type Message } from "../src/screens/MessageCenter";
import { sameHtml } from "./htmlsame";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MC: any = require(path.join(here, "..", "..", "web", "message-center.js"));

const now = Date.parse("2026-12-10T12:00:00Z");
const evil = `<img src=x onerror=alert(1)> & "q"`;
const all: Message[] = [
  { key: "deadline:a:1", kind: "deadline", title: "Roads closes in 2 days", body: "Bid by 12 Dec\nsecond line", severity: "red", when: "2026-12-10", read: false, action: { label: "Open tender", type: "tender" } },
  { key: "credits:low", kind: "credits", title: "Credits low", severity: "warn", when: "2026-12-10T11:59:30Z", read: true, action: { label: "Top up", type: "credits" } },
  { key: "m:3", kind: "matches", title: "2 new tenders", body: "Library, Pool", severity: "info", when: "2026-12-10T09:00:00Z" },
  { key: "t:4", kind: "task", title: "Write Q3", severity: "red", when: "2026-12-10T11:30:00Z", action: null },
  { key: "p:5", kind: "plan", title: "Plan", severity: "info", when: "2026-12-08T11:30:00Z", read: true },
  { key: "x:6", kind: "weird_kind", title: "Odd", severity: "", when: "2026-11-01T11:30:00Z" },
  { key: evil, kind: "system", title: evil, body: evil, severity: evil, when: "bad-dateT", action: { label: evil } },
];
const lists: Message[][] = [[], all, all.slice(0, 1), all.map((m) => ({ ...m, read: true })), [all[2], all[3]]];
const filters = ["all", "unread", "deadline", "matches", "credits", "weird_kind", "nothing"];

test("every list, filter and loading state is drawn exactly as message-center.js draws it", () => {
  let n = 0;
  for (const messages of lists) for (const filter of filters) for (const loading of [false, true]) {
    const st = { messages, filter, loading, now };
    sameHtml(renderToStaticMarkup(<MessageCenter {...st} />), MC.panelHtml(st), `${messages.length} msgs, ${filter}, ${loading}`, { space: true });
    n++;
  }
  assert.equal(n, lists.length * filters.length * 2);
  // no messages list at all (before the first answer)
  sameHtml(renderToStaticMarkup(<MessageCenter filter="all" now={now} />), MC.panelHtml({ filter: "all", now }), "undefined", { space: true });
});

test("times read the same", () => {
  for (const w of ["2026-12-10T11:59:30Z", "2026-12-10T11:00:00Z", "2026-12-09T01:00:00Z", "2026-12-01T01:00:00Z"]) {
    assert.ok(renderToStaticMarkup(<MessageCenter filter="all" now={now} messages={[{ key: "k", kind: "plan", when: w }]} />).includes(MC.ago(w, now)));
  }
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<MessageCenter filter="all" now={now} messages={all} />);
  assert.ok(!html.includes("<img"));
});
