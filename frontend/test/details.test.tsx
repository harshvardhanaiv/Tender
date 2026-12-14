// The tender details panel (src/screens/TenderDetails.tsx) draws exactly what detailsPanelHtml() in
// web/js/app/18-results-render.js draws from the same model, with each of its parts (20-details-panel.js, 13-format-dialogs.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { TenderDetails } from "../src/screens/TenderDetails";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const V = fromAppJs(["detailsPanelHtml", "detailsLoadingHtml", "detailsHeroViewHtml", "deadlineBannerViewHtml", "fitPanelViewHtml",
  "trackPanelViewHtml", "noticeDetailsViewHtml", "noticeDetailItemHtml", "snippetDetailsViewHtml", "portalErrorBannerViewHtml",
  "findSuppliersAttrs", "daysLeftHtml", "valueVatNoteHtml"]);
const F: any = require(path.join(here, "..", "test", "details.fixtures.cjs"));

const draw = (m: any) => renderToStaticMarkup(<TenderDetails {...m} />);
const blank = { loading: false, nonce: 1, hero: null, deadline: null, fit: null, track: null, notice: null };

test("the whole panel is drawn exactly as detailsPanelHtml() draws it", () => {
  for (const [i, m] of F.panels.entries()) sameHtml(draw(m), V.detailsPanelHtml(m), `panel ${i}`, { space: true });
  assert.ok(F.panels.length >= 13);
});

test("each part on its own: the top, deadline banner, fit panel and track panel", () => {
  const snippet = F.snippets[0];
  for (const [i, hero] of F.heroes.entries()) sameHtml(draw({ ...blank, hero, snippet }), V.detailsPanelHtml({ ...blank, hero, snippet }), `hero ${i}`, { space: true });
  for (const [i, deadline] of F.deadlines.entries()) sameHtml(draw({ ...blank, deadline, snippet }), V.detailsPanelHtml({ ...blank, deadline, snippet }), `deadline ${i}`, { space: true });
  for (const [i, fit] of F.fits.entries()) sameHtml(draw({ ...blank, fit, snippet }), V.detailsPanelHtml({ ...blank, fit, snippet }), `fit ${i}`, { space: true });
  for (const [i, track] of F.tracks.entries()) sameHtml(draw({ ...blank, track, snippet }), V.detailsPanelHtml({ ...blank, track, snippet }), `track ${i}`, { space: true });
});

test("the notice: from the results list (snippet) and from the portal (notice)", () => {
  for (const [i, snippet] of F.snippets.entries()) sameHtml(draw({ ...blank, snippet }), V.detailsPanelHtml({ ...blank, snippet }), `snippet ${i}`, { space: true });
  for (const [i, notice] of F.notices.entries()) sameHtml(draw({ ...blank, notice }), V.detailsPanelHtml({ ...blank, notice }), `notice ${i}`, { space: true });
});

test("no markup from the data reaches the page, and there are no inline handlers", () => {
  const all = F.panels.map(draw).join("");
  const old = F.panels.map((m: any) => V.detailsPanelHtml(m)).join("");
  for (const html of [all, old]) {
    assert.equal(html.includes("<img src=x"), false);
    assert.equal(html.includes('onerror="'), false);
    assert.equal(/\sonclick=/.test(html), false, "buttons are data attributes, handled by page-wide listeners");
  }
  // the clicks the old code listens for are all there
  for (const a of ["data-open-buyer=", "data-open-supplier=", "data-find-suppliers=", "data-track-stage=", "data-view-pipeline=", "data-untrack=", "data-run-deep-fit=", "data-edit-deadline="]) {
    assert.ok(all.includes(a), a);
  }
});

test("the notes box starts from the saved notes", () => {
  const html = draw({ ...blank, track: F.tracks[2], snippet: F.snippets[0] });
  assert.match(html, /<textarea class="track-panel__notes" id="trackNotes" placeholder="Add notes…" rows="2">&lt;img src=x/);
});
