// Documents (src/screens/Documents.tsx) draws exactly what docChipsHtml() / userDocsListHtml() in 43-user-documents.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { AddDocButton, DocChips, DocPreview, DocsState, UploadZone, UserDocs, WinningBids } from "../src/screens/Documents";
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

test("past bids, the Add Document button, the preview, the list's loading / error line and the upload zone", () => {
  const W = fromAppJs(["formatDocDateTime", "winningBidsModel", "winningBidsHtml", "addDocButtonHtml", "docPreviewHtml", "docsStateHtml", "uploadZoneHtml"]);
  const items = [{ id: 1, title: "Roads bid", buyer: "Leeds", contract_year: 2025, uploaded_at: "2026-01-02 10:11:12.123", outcome: "won", file_name: "roads.docx" },
    { id: 2, title: evil, buyer: evil, uploaded_at: null, outcome: "lost" }, { id: 3, title: "", outcome: null, file_name: "" }];
  for (const checked of [new Set<string>(), new Set(["1", "3"])]) {
    const rows = W.winningBidsModel(items, checked).map((r: any) => ({ ...r }));
    sameHtml(renderToStaticMarkup(<WinningBids rows={rows} />), W.winningBidsHtml(rows), "past bids", { space: true });
  }
  assert.equal(W.winningBidsHtml([]), "");
  for (const busy of [false, true]) sameHtml(renderToStaticMarkup(<AddDocButton busy={busy} />), W.addDocButtonHtml({ busy }), "add " + busy);
  for (const v of [{ kind: "loading" }, { kind: "empty" }, { kind: "pdf", url: "/api/user-documents/4/download?inline=true&x=" + evil }, { kind: "error", text: evil }, { kind: "text", text: "Line 1\n" + evil }]) {
    sameHtml(renderToStaticMarkup(<DocPreview {...v} />), W.docPreviewHtml(v), "preview " + v.kind);
  }
  for (const v of [{ kind: "loading" }, { kind: "error", text: evil }]) sameHtml(renderToStaticMarkup(<DocsState {...v} />), W.docsStateHtml(v), "state " + v.kind);
  for (const uploading of [null, evil]) sameHtml(renderToStaticMarkup(<UploadZone uploading={uploading} />), W.uploadZoneHtml({ uploading }), "zone");
});
