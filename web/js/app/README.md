# app.js, in parts

The browser loads one `app.js`. It is kept here as numbered parts, **joined in name order with nothing added**:
by the development server (`tender_app/joined_files.py`), by the production build (`frontend/build.mjs`) and by the tests
(`frontend/joined-files.cjs`). The page behaves exactly as when this was one file.

- Edit the part that holds the code. Do not re-create `web/app.js`; `tests/joined_files_test.js` fails if it is back.
- The scripts are still classic scripts that share global names, so a function in one part can call a function in
  another, and the order matters only for code that runs straight away at load (as it did in the one file).
- Every part must be whole top-level code (no function cut between two parts): the test parses each part on its own.
- A new part needs a free two-digit number at the right place in the order (renumber the parts after it if there is
  no gap). Names are `NN-lowercase-words.js`.

| Part | Lines | What is in it |
|---|---:|---|
| `01-core-fetch-session.js` | 248 | fetch wrapper (CSRF, 401, 402 credits dialog), shared GETs, session end, storage keys, logout clean-up |
| `02-cache-and-state.js` | 133 | stale-while-revalidate cache, the global `state` object |
| `03-preferences.js` | 371 | localStorage preferences, theme, rail, server preference sync |
| `04-account-credits.js` | 242 | AIV dashboard, current user, plan badge, credit balance |
| `05-filter-panels.js` | 816 | sidebar and focus filters, portal/country filter pills, reset filters, welcome |
| `06-pipeline-tracking.js` | 365 | pipeline stages, deep-analysis alerts, track / untrack, stage popover |
| `07-recent-saved-searches.js` | 303 | recent and saved searches |
| `08-portals-countries.js` | 691 | portal list and selection, countries and flags |
| `09-county-filter.js` | 756 | UK county filter, region to portal scoping |
| `10-rows-distance.js` | 383 | server health, row normalising and keys, distance filter, portal errors |
| `11-search-chips.js` | 804 | what each portal did, search chips, cached chip searches, saved-searches dialog |
| `12-results-status.js` | 493 | portal chips, loading rows, results total, profile search note, details panel open/close |
| `13-format-dialogs.js` | 403 | escaping, alert/confirm/prompt dialogs, dates, deadlines, values |
| `14-fit-score.js` | 450 | quick fit score, status labels, award/closed checks |
| `15-row-fields-table.js` | 532 | keyword query parsing, match roles, row fields, table columns and sorting, scope label |
| `16-matching-filtering.js` | 705 | word matching, fuzzy titles, filter and sort of the results |
| `17-result-rows.js` | 943 | table rows and cards, empty state, hidden-by-filter notes |
| `18-results-render.js` | 671 | renderRows, pagination, column resizing, table/card view, loading tender details, track panel |
| `19-pipeline-dashboard.js` | 498 | Pipeline page (board, filters, cards) |
| `20-details-panel.js` | 550 | bid decision card, details header, fit panel, details HTML |
| `21-search-run.js` | 1,066 | search(), stop/resume, polling and progress, late results |
| `22-search-controls.js` | 397 | expand dialog, search box and filter event wiring |
| `23-analysis-summary.js` | 1,159 | custom tenders, analyse dialog, Summary, fit check, running and drawing the analysis |
| `24-clarifications.js` | 732 | clarification question cards, email / portal text / Excel outputs, tracking, button wiring |
| `25-deep-analysis.js` | 778 | deep analysis, form answers, calendar file, questions to the buyer |
| `26-date-status-filters.js` | 452 | date pills and slider, status pills, hidden-result hints |
| `27-fit-controls.js` | 426 | fit profile select and threshold slider |
| `28-bid-modal.js` | 1,271 | bid assistant dialog: open, company choice, plan, readiness, branding, preview |
| `29-bid-run.js` | 745 | running the bid assistant, background tasks |
| `30-bid-proposal.js` | 510 | drawing the proposal |
| `31-bid-checks.js` | 1,052 | pre-market notices, fresh tender details, fit before spending, costs, prices, to-do sections |
| `32-bid-enrich-tabs.js` | 468 | save to Answer Bank, category picker, enrich sections, tab navigation |
| `33-bid-downloads.js` | 457 | proposal and dissection Word downloads |
| `34-bid-uploads-brand.js` | 824 | bid uploads, tender work map, company per tender, past-bid preferences, brand kit, custom tender start |
| `35-company-profile-modal.js` | 1,547 | company profile dialog (steps, validation, saving, documents) |
| `36-profile-documents.js` | 476 | document expiry badges, document dates dialog, deleting documents |
| `37-company-profiles-list.js` | 155 | loading company profiles, legacy profile-dialog shims |
| `38-history.js` | 759 | History page |
| `39-answer-bank.js` | 976 | Answer Bank |
| `40-profile-settings.js` | 622 | profile colour, profile save state, admin users |
| `41-profile-page.js` | 4,870 | initProfile(): My Profile page, supplier intelligence and more (one 4,870-line function; split it in a later step) |
| `42-bid-documents.js` | 341 | company documents in the bid assistant |
| `43-user-documents.js` | 687 | winning bids, document preview, My Documents |
| `44-shell-language.js` | 391 | profile menu, page titles, language, start-up |
| `45-gantt.js` | 565 | Gantt chart panel |
| `46-methodology.js` | 329 | methodology studio |
| `47-pricing-notifications.js` | 768 | email settings, pricing dialog, notification recipients |
| `48-bid-company.js` | 332 | bid company choice (remembered company, changing it) |
| `49-tender-workspace.js` | 675 | Summary / Clarifications / Bid response / Deep analysis as full pages |
| `50-results-export-misc.js` | 507 | export results, full screen, shared-link filters, company on tracked tenders, key people, credit history |
