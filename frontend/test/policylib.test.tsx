// The policy templates window (src/screens/PolicyLib.tsx) draws exactly what windowHtml() in web/policy-lib.js draws
// from the same model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import { PolicyLib } from "../src/screens/PolicyLib";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "..", "web", "policy-lib.js"), "utf8");
const mod: any = { exports: {} };
vm.runInNewContext(src, { module: mod });  // no document: only the views are made
const P = mod.exports;

const evil = `<img src=x onerror=alert(1)> & "q" 'O'Neill'`;
const tpl = { key: "health_safety", title: "Health and safety " + evil, summary: evil,
  facts: [{ key: "responsible", label: "Who is responsible", hint: "Name" }, { key: evil, label: evil, hint: evil }, { key: "n", label: "No hint" }] };
const formOpts = { company: "Acme " + evil, cost: 3, reviewMonths: [6, 12, 24], defaultReview: 12 };
const result = {
  document: { filename: "Acme_" + evil + ".docx", company_name: evil, expiry_date: "2027-10-28", download_url: "/api/x?a=1&b=2" },
  content: { sections: [{ heading: evil, paragraphs: ["One", evil], bullets: [evil, "Two"] }, { heading: "No bullets", paragraphs: [] }], gaps: [evil, "name"] },
};
const guide = { key: "iso9001", title: "ISO 9001 " + evil, short: evil, level: evil, have: ["ACME.pdf", evil], what: evil, why: evil, issuer: evil, time: "3 months",
  cost: "£", renewal: "3 years", steps: [{ title: evil, detail: evil }, { title: "Two" }], needs: [evil], pitfalls: [], policies: ["complaints", "missing", "h"],
  links: [{ label: evil, url: "https://www.iso.org/x?a=1&b=2" }, { label: "Two", url: "https://b.example" }] };
const packs = [
  { key: "general", title: "General " + evil, summary: evil, count: 14, questions: [{ category: "Insurance", question: evil }, { category: "Insurance", question: "Renewal?" }, { category: evil, question: "Q" }] },
  { key: "housing", title: "Housing", summary: "s", count: 2 },
];
const views: [string, any][] = [
  ["loading", { kind: "loading" }],
  ["error", { kind: "error", message: evil }],
  ["list", { kind: "list", templates: [tpl, { key: "b", title: "B", summary: "" }] }],
  ["list empty", { kind: "list", templates: [] }],
  ["certs", { kind: "certs", guides: [guide, { ...guide, key: "g2", have: [] }] }],
  ["form", { kind: "form", template: tpl, opts: formOpts }],
  ["form free, no company, odd default", { kind: "form", template: { key: "k", title: "T", summary: "S" }, opts: { company: "", cost: 0, reviewMonths: [6, 24], defaultReview: 12 } }],
  ["form one credit, busy", { kind: "form", template: tpl, opts: { ...formOpts, cost: 1, busy: true } }],
  ["form error", { kind: "form", template: tpl, opts: { ...formOpts, error: evil } }],
  ["result", { kind: "result", result }],
  ["result bare", { kind: "result", result: { document: {}, content: {} } }],
  ["guide", { kind: "guide", guide, note: evil, titles: { complaints: "Complaints " + evil, h: "H&S" } }],
  ["guide plain", { kind: "guide", guide: { ...guide, have: [], policies: [], links: [], needs: [] }, note: "", titles: {} }],
  ["starters", { kind: "starters", company: [{ value: "", label: "Shared by all companies", selected: false }, { value: "7", label: evil + " (Default)", selected: true }], packs, busyKey: "general", note: evil }],
  ["starters no profiles", { kind: "starters", company: null, packs, busyKey: null, note: "" }],
];

for (const [label, view] of views) {
  test(label, () => {
    const m = { nonce: 1, title: "Title " + evil, view };
    const html = renderToStaticMarkup(<PolicyLib m={m} />);
    sameHtml(html, P.windowHtml(m), label, { space: true });
    assert.ok(!html.includes("<img"), "text is escaped");
  });
}

test("the old views give the same HTML as before", () => {
  // formHtml without busy or error, and packsHtml without a busy pack, are unchanged (tests/policy_lib_view_test.js)
  assert.ok(P.formHtml(tpl, formOpts).endsWith("Write policy: 3 credits</button></div>"));
  assert.ok(!P.packsHtml(packs).includes("disabled"));
});
