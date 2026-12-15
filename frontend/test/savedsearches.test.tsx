// The Saved searches window (SavedSearches in src/screens/SearchFilters.tsx) draws exactly what savedSearchesHtml()
// in web/js/app/11-search-chips.js draws from the same savedSearchesModel().
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { SavedSearches } from "../src/screens/SearchFilters";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["savedSearchesModel", "savedSearchesHtml"], `const SOURCES_LABEL = { find_tender: "Find a Tender" };`);
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

const LISTS: [any[], boolean][] = [
  [[], false],
  [[], true],
  [[{ id: 4, name: "Cleaning", q: "cleaning", scope: "all", emailAlertsEnabled: true }], false],
  [[{ id: "7", q: "software", scope: "find_tender" }, { q: "local only", scope: "pcs" }, { id: 9, name: evil, q: evil, scope: evil, emailAlertsEnabled: false }], false],
  [[{ id: 0, q: "roads" }, { id: null, name: "", q: "" }], true],
];

test("the Saved searches window is drawn exactly as savedSearchesHtml() draws it", () => {
  for (const [i, [saved, failed]] of LISTS.entries()) {
    const m = V.savedSearchesModel(saved, failed);
    sameHtml(draw(<SavedSearches {...m} />), wrap(V.savedSearchesHtml(m)), `saved ${i}`, { space: true });
  }
});

test("the model keeps the old rules: no id means no Rename or alert button, scope 'all' reads All portals", () => {
  const m = V.savedSearchesModel([{ q: "x" }, { id: 3, q: "y", scope: "find_tender" }], false);
  assert.equal(m.rows[0].id, null);
  assert.equal(m.rows[0].scopeText, "All portals");
  assert.equal(m.rows[1].scopeText, "Find a Tender");
  const html = draw(<SavedSearches {...m} />);
  assert.equal((html.match(/data-saved-rename/g) || []).length, 1);
  assert.equal(V.savedSearchesModel([], true).kind, "failed");
});
