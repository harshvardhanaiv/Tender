// The Summary's scoring card (ScoringCard in src/screens/Scoring.tsx) draws exactly what ScoringView.sectionViewHtml()
// in web/scoring-view.js draws from the same sectionModel(), with and without the fit check's ratings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { ScoringCard } from "../src/screens/Scoring";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const SV: any = require(path.join(here, "..", "..", "web", "scoring-view.js"));
const { OPTS }: any = require(path.join(here, "..", "test", "scoring.fixtures.cjs"));
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("the scoring card is drawn exactly as ScoringView.sectionViewHtml() draws it", () => {
  for (const [i, o] of OPTS.entries()) {
    const m = SV.sectionModel(o);
    sameHtml(draw(<ScoringCard m={m} />), wrap(SV.sectionViewHtml(m)), `card ${i}`, { space: true });
  }
});

test("section() is the view of the model, and nothing is shown without criteria or an empty note", () => {
  assert.equal(SV.sectionModel({ criteria: [] }), null);
  assert.equal(SV.section({ criteria: [] }), "");
  const m = SV.sectionModel(OPTS[1]);
  assert.ok(m.badge && m.badge.score === 48 && m.comp && m.sw);
  assert.ok(SV.section(OPTS[0]).startsWith('<div class="sv-card">'));
});
