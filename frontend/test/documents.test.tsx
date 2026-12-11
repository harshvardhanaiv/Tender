// Documents (src/screens/Documents.tsx) draws exactly what docChipsHtml() / userDocsListHtml() in 43-user-documents.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { DocChips, UserDocs } from "../src/screens/Documents";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const D = fromAppJs(["docChipsHtml", "userDocsListHtml"],
  "const DOC_FILE_SVG = `<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z\"/><path d=\"M14 3v5h5\"/></svg>`;");
const evil = `<img src=x onerror=alert(1)> & "q"`;

test("the filter chips are drawn exactly as 43-user-documents.js draws them", () => {
  const views = [
    { chips: [] },
    { chips: [{ value: "all", label: "All", count: 5, on: true }, { value: "global", label: "Global", count: 2, on: false },
      { value: "7", label: "Acme Ltd", count: 0, on: false }, { value: evil, label: evil, count: 3, on: false }] },
  ];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<DocChips {...v} />), D.docChipsHtml(v), `chips ${i}`, { space: true });
});

const rows: any[] = [
  { id: "1", filename: "ISO 9001.pdf", url: "/api/user-documents/1/download", desc: "Applies to all profiles · 12 KB", dup: false, badge: "Global",
    exp: { cls: "valid", pct: 64, note: "Valid to Aug 2027", title: "Valid until 1 Aug 2027", label: "Valid" } },
  { id: "2", filename: "insurance.docx", url: "/api/company-profiles/3/documents/2/download", desc: "", dup: true, badge: "Acme Ltd",
    exp: { cls: "soon", pct: 8, note: "Expires in 5 days", title: "Expires 16 Dec 2026", label: "Expiring" } },
  { id: evil, filename: evil, url: evil, desc: evil, dup: true, badge: evil, exp: { cls: evil, pct: evil, note: evil, title: evil, label: evil } },
];

test("the list is drawn exactly as 43-user-documents.js draws it", () => {
  const views: any[] = [{ others: 0 }, { others: 1 }, { others: 4 }, { rows }, { rows: rows.slice(0, 1) }];
  for (const [i, v] of views.entries()) sameHtml(renderToStaticMarkup(<UserDocs {...v} />), D.userDocsListHtml(v), `view ${i}`, { space: true });
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<UserDocs rows={rows} />) + renderToStaticMarkup(<DocChips chips={[{ value: evil, label: evil, count: 1, on: true }]} />);
  assert.ok(!html.includes("<img"));
  assert.ok(!D.userDocsListHtml({ rows }).includes("<img") && !D.docChipsHtml({ chips: [{ value: evil, label: evil, count: 1, on: true }] }).includes("<img"));
});
