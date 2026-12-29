"use strict";
// Run: node tests/translate_keeps_layout_test.js   Changing the language must not change the layout (29 Dec 2026)
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const c = vm.createContext({ window: {} }); vm.runInContext(read("web/translations.js"), c);
const T = c.window.I18N_TRANSLATIONS, css = read("web/pages.css"), html = read("web/index.html"), app = require("../frontend/joined-files.cjs").readJoined("app.js");

// The page says which language it is in: the layout rules (and screen readers) go by it
assert.ok(app.includes("document.documentElement.lang = lang;"));

// Words in a control of fixed width: the most letters that fit it (measured in the running app at 1366 and 1518 px)
const room = { btn_search: 10, recent_searches: 12, btn_saved_searches: 14, btn_columns: 9, btn_full_screen: 13, label_all_fields: 11, btn_clear_all: 8,
  pill_status_opportunities: 13, pill_status_awarded: 9, pill_status_all: 4, label_view_table: 8, label_view_cards: 8, th_ai_fit: 5, btn_bid_custom: 21, btn_export: 10, chip_all_portals: 13 };
for (const lang of ["fr", "nl"]) {
  for (const [key, most] of Object.entries(room)) assert.ok(T[lang][key] && T[lang][key].length <= most, `${lang} ${key}: "${T[lang][key]}" is too long for its button`);
  assert.ok(T[lang].chip_portals_selected.length <= T.en.chip_portals_selected.length);
  for (const state of ["", ".active"]) assert.ok(css.includes(`html[lang="${lang}"] body.tf-shell .app-layout #focusPillBar #btnRmSaveSearch${state}::after`), "Save is translated");
}
// Each of those controls has its English width in the other languages
const rules = css.slice(css.indexOf("The page keeps its English layout"));
for (const id of ["btnRmSearchSubmit", "chipRecent", "btnRmSaveSearch", "btnManageSavedSearches", "btnColumns", "btnViewTable", "btnViewCard", "btnResultsFullscreen", "btnResetAllFiltersFocus"])
  assert.ok(new RegExp(`#${id} \\{ width: \\d+px`).test(rules), id);
// beside the open tender details the bar is narrow: these must not be squeezed ("Plein écra")
assert.ok(/:is\(#btnColumns, #btnViewTable, #btnViewCard, #btnResultsFullscreen\) \{ flex: none; \}/.test(rules));
for (const key of ["btn_columns", "btn_saved_searches"]) assert.ok(html.includes(`data-i18n="${key}"`), key);
assert.ok(html.includes('data-i18n-title="title_recent_searches"'));
console.log("translate_keeps_layout_test: all passed");
