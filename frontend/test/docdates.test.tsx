// Company documents (src/screens/DocDates.tsx): the expiry alerts and the dates window draw exactly what
// docAlertsHtml(docAlertsModel()) and docDatesHtml() in web/js/app/36-profile-documents.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { DocAlerts, DocDates } from "../src/screens/DocDates";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["formatDocDate", "docNameKey", "duplicateDocIds", "docNeedsExpiryDate", "docAlertsModel", "docAlertsHtml", "docDatesHtml"],
  "const EXPIRING_DOC_RE = /iso[\\s_-]?\\d{4,5}|certificat|insurance|liability|indemnity|cyber[\\s_-]?essentials|accredit|chas|safecontractor|constructionline|licen[cs]e/i;");
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;
const today = new Date(2026, 11, 15);
const day = (n: number) => { const d = new Date(2026, 11, 15 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

test("the expiry alerts are drawn exactly as docAlertsHtml() draws them", () => {
  const docs = [-5, 0, 1, 2, 3, 6, 12, 40, 200].map((n, i) => ({ id: i + 1, filename: `Doc ${n}.pdf`, expiry_date: day(n), type: i % 2 ? "profile" : "user",
    company_name: i % 2 ? "AIVHUB LTD" : "", profile_id: i % 2 ? 34 : null, file_size: 100 + i }));
  docs.push({ id: 20, filename: "ISO 9001 certificate.pdf", expiry_date: "", type: "user", file_size: 5 } as any);
  docs.push({ id: 21, filename: evil, expiry_date: day(4), type: "profile", company_name: evil, profile_id: evil, file_size: 6 } as any);
  docs.push({ id: 22, filename: "Doc 0.pdf", expiry_date: day(0), type: "user", file_size: 101 } as any);   // a duplicate: not warned twice
  const SETS = [docs, docs.slice(5, 8), [docs[7]], [docs[9]]];
  for (const [i, set] of SETS.entries()) {
    const m = V.docAlertsModel(set, today);
    sameHtml(draw(<DocAlerts {...m} />), wrap(V.docAlertsHtml(m)), `alerts ${i}`, { space: true });
  }
  const m = V.docAlertsModel(docs, today);
  assert.equal(m.level, "critical");
  assert.equal(m.items.filter((a: any) => a.parts.some((p: any) => p.text === `"Doc 0.pdf"`)).length, 1);
  assert.equal(V.docAlertsModel([docs[8]], today), null, "200 days away is not warned about");
});

test("the dates window is drawn exactly as docDatesHtml() draws it", () => {
  for (const v of [{ filename: "Insurance.pdf", issue: "2026-01-01", expiry: "2027-01-01" }, { filename: evil, issue: "", expiry: "" }]) {
    sameHtml(draw(<DocDates {...v} />), wrap(V.docDatesHtml(v)), "dates", { space: true });
  }
});
