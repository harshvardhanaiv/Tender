// Connected apps (src/screens/Connections.tsx): React must draw exactly what connectionsHtml() in web/connections.js draws,
// because web/connections.js still handles every click and keystroke by the marks in that markup.
// The models are the ones tests/connections_test.js draws (collected by running it), each in every channel tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { Connections, Hub } from "../src/screens/Connections";
import { canonicalHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..");
const require = createRequire(import.meta.url);
const C: any = require(path.join(repo, "web", "connections.js"));

// Run the old tests once, quietly, and keep every model they draw.
function collectModels(): any[] {
  const seen: any[] = [];
  const keep = (m: any) => { if (m && typeof m === "object") seen.push(structuredClone(m)); };
  const orig = { connectionsHtml: C.connectionsHtml, hubHtml: C.hubHtml, outreachCard: C.outreachCard, mailCard: C.mailCard };
  C.connectionsHtml = (m: any, v: any) => (keep(m), orig.connectionsHtml(m, v));
  C.hubHtml = (m: any, v: any) => (keep(m), orig.hubHtml(m, v));
  C.outreachCard = (m: any, h: any) => (keep(m), orig.outreachCard(m, h));
  C.mailCard = (mm: any) => (keep({ status: "ok", info: null, mail: mm }), orig.mailCard(mm));
  const exit = process.exit, log = console.log;
  (process as any).exit = () => undefined;
  console.log = () => undefined;
  try {
    require(path.join(repo, "tests", "connections_test.js"));
  } finally {
    process.exit = exit;
    console.log = log;
    Object.assign(C, orig);
  }
  return seen;
}

const models = collectModels();
const VIEWS = [null, "email", "calls", "social", "outreach"];

function same(react: string, old: string, label: string) {
  const a = canonicalHtml(react), b = canonicalHtml(old);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) assert.fail(`${label}: differs at #${i}\n react: ${a[i]}\n   old: ${b[i]}\n context: ${b.slice(Math.max(0, i - 3), i).join(" | ")}`);
  }
}

test("the old tests draw enough states to compare", () => {
  assert.ok(models.length >= 60, `only ${models.length} models`);
});

test("every state, in every tab, is drawn exactly as connections.js draws it", () => {
  let n = 0;
  for (const [i, m] of models.entries()) {
    for (const v of VIEWS) {
      same(renderToStaticMarkup(<Connections m={m} view={v} />), C.connectionsHtml(m, v), `model ${i}, view ${v}`);
      n++;
    }
  }
  assert.ok(n > 300);
});

test("the same holds with Outreach's own screens switched on, and with no model at all", () => {
  for (const m of models) {
    const on = { ...m, embed: { config: { enabled: true, mode: "test", host: "https://x" }, busy: null, error: "e<b>" } };
    for (const v of ["email", "calls", "social"]) same(renderToStaticMarkup(<Hub m={on} view={v} />), C.hubHtml(on, v), `embed ${v}`);
  }
  same(renderToStaticMarkup(<Connections m={undefined} />), C.connectionsHtml(undefined), "no model");
});

test("nothing from the server is drawn as markup", () => {
  const evil = `<img src=x onerror=alert(1)>`;
  const m = { status: "ok", info: { ready: true, source: "own", key_hint: evil, mode: "live", wallet: { credits: evil, mailboxes: [{ email: evil, status: evil }], social_channels: [evil], phone_numbers: 1 } } };
  const html = renderToStaticMarkup(<Connections m={m} view="email" />);
  assert.ok(!html.includes("<img"));
});
