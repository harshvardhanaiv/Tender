# Frontend build (speed plan, Day 1, 10 Dec 2026)

`web/` is still the source. Edit files there as before. Production serves a **built copy** in `web_dist/`, which
`frontend/build.mjs` makes inside the Docker image:

- **Minified:** each `.js` and `.css` file is minified on its own. The scripts are classic scripts that share global
  names, so they are not bundled; only names inside functions are shortened. `app.js` goes from 1.72 MB to 1.14 MB.
- **Versioned by content:** every local `<script src>` and stylesheet link in the HTML pages gets `?v=<hash of the file>`.
  The browser keeps these files for a year (`Cache-Control: immutable`). A changed file gets a new hash, so users get it
  on their next page load. In production the hand-bumped `?v=` numbers in `web/index.html` no longer matter; keep bumping
  them for local development without the build.
- **Pre-compressed:** `.br` and `.gz` copies are written at build time and sent as they are. Flask no longer compresses
  scripts on every request. `app.js` goes over the network as 233 KB (brotli) instead of about 450 KB.

## app.js and styles.css are kept in parts (Phase 1, 11 Dec 2026)

`web/app.js` (34,700 lines) and `web/styles.css` (14,900 lines) are no longer single files in the repository. They are
kept as numbered parts, one per feature, and joined back into the same single file the browser always loaded:

| Served file | Parts | Map |
|---|---|---|
| `/app.js` | `web/js/app/01-…js` to `50-…js` | `web/js/app/README.md` |
| `/styles.css` | `web/css/styles/01-…css` to `22-…css` | `web/css/styles/README.md` |

- `web/joined-files.json` lists them. The parts are joined in name order with nothing added, so the result is
  byte-for-byte the old file: the page behaves exactly as before and the built `web_dist/app.js` is unchanged.
- **Development** (`python server.py`, or `FRONTEND_DIST=0`): Flask joins the parts on each request
  (`tender_app/joined_files.py`), so an edit to a part shows on the next reload.
- **Production:** `frontend/build.mjs` joins them before minifying; the part folders are not copied to `web_dist/`.
- **Tests** read the joined text through `frontend/joined-files.cjs` (Node) or `tender_app.joined_files.joined_text`
  (Python), never `web/app.js`. `tests/joined_files_test.js` checks that every JavaScript part parses on its own (no
  function cut in two) and that nobody re-creates `web/app.js` or `web/styles.css`.

This step is for maintenance only and makes nothing faster. Phase 2 loads each section's parts when it is opened.

## Start-up hot spots (Phase 2, 11 Dec 2026)

Before moving code to load on demand, start-up was measured in Chrome with the CPU slowed 4x (about a mid-range
laptop), on the production build. Compiling the whole of `app.js` costs only about 70-80 ms there, so loading the Bid
writer on demand would save roughly 10-25 ms. Three hot spots cost far more and were fixed instead:

| What | Cost before | Fix |
|---|---|---|
| `responsive-fixes.js` named unnamed controls with one `querySelector('label[for=..]')` per control (920 controls), and re-scanned the whole page 400 ms after every change | ~420 ms at start-up, ~100 ms again after each redraw | one set of labelled ids per pass; first pass when the browser is idle; afterwards only added content is looked at |
| `renderRows()` read the list's `scrollTop` on every call, which makes the browser lay out the whole page there and then | ~100-180 ms (it runs several times before the first search) | a passive scroll listener records whether the list was scrolled; an unscrolled list skips the read |
| `renderCountyFilterList()` read scroll positions while the sidebar was hidden | ~20 ms | only when the list is on screen |
| 107 CSS rules ending in `:is(...)` (mostly `body.tf-shell :is(.a, .b, ...)` in `theme.css` and `pages.css`). Chrome files a rule under the last class/id/tag of its selector and only tries it on elements that have it; a rule ending in `:is()` has none, so it was tried on all ~1,900 elements at every style update | ~110 of the ~170 ms of selector matching; style time ~220 ms -> ~165 ms | written out as plain selector lists by `scripts/css_expand_is.py`, only where that is exactly the same rule (same specificity, no combinators); computed styles of 16,481 element states (main page, every dialog, light and dark) were compared before and after: no differences |

Result: script time at start-up about 470 ms -> 240 ms; style time about 220 ms -> 165 ms; total CPU work about 1,540 ms -> 1,170 ms (medians, 4x slow-down).

Unused CSS rules were not deleted: a rule keyed on a class no element has is never tried, so it costs bytes (a few KB compressed), not time.
`tests/startup_layout_cost_test.js` and `tests/test_css_rightmost_is.py` guard these (`python scripts/css_expand_is.py --write` fixes a new `:is()` rule). To find the next one, profile a reload with the CPU slowed and look for
`Layout` / `UpdateLayoutTree` events whose stack starts in our code ("forced layout"): reading `scrollTop`,
`offsetWidth` or `getBoundingClientRect()` straight after changing the page is the usual cause.

## Commands

```bash
cd frontend && npm ci && npm run build     # writes ../web_dist
FRONTEND_DIST=1 python server.py           # serve the built copy locally, as production does
python server.py                           # serve web/ as it is (default without FRONTEND_DIST=1)
```

The Dockerfile builds the frontend in a Node stage and sets `FRONTEND_DIST=1`, so `deploy.sh` and
`docker compose up --build` need no change. If a script does not parse, the build fails, so the deploy stops before
the running site is replaced.

**Rollback without a code change:** add `FRONTEND_DIST=0` to `.env.production` and restart. The app then serves `web/`
as before.

## Map library

Leaflet and its marker-cluster plugin (5 CDN files) no longer block the first paint. `window.tfLeaflet()` in
`index.html` loads them after the page is up. A map opened earlier waits for them (`window.tfWhenLeaflet`) and is then
drawn. If the CDN cannot be reached, the maps show the same "map library failed to load" message as before.

# React + TypeScript (Day 2, 10 Dec 2026)

New screens are written in React + TypeScript in `frontend/src/` and live inside the same page as the current app,
one screen at a time. The build bundles them into `web_dist/react/`:

- `react/islands.js` (1 KB): loaded by the app page as a module script after the current scripts. It holds the shared
  company store and `window.TFReact`, the door through which the current app hands a part of the page to React.
- `react/chunks/*.js`: React itself and the screens (60 KB brotli). Fetched only the first time a React screen opens,
  so the first page load does not grow. Their names carry a hash, so they are cached for a year.

`npm run build` type-checks first (`tsc`), so a type error stops the Docker build and the deploy, like a syntax error.

## The company store

`frontend/src/store/company.ts` (Zustand). The current app still owns the company choice: `web/app.js` publishes every
change of `state.activeProfileId` / `state.companyProfiles` as a `tf:company` event (and in `window.tfCompany`), and the
store follows it. React screens read it with `useCompany((s) => s.activeId)` and change it with
`companyStore.getState().chooseCompany(id)`, which goes through the app's own handler. When the screens that set the
company move to React, the store becomes the owner and the event goes the other way.

## Screens in React

| Screen | React file | Fallback |
|---|---|---|
| Billing & credits → Credit history | `src/screens/CreditHistory.tsx` | `loadCreditHistory()` in `app.js` draws the same list when React is not there (source pages, or the file did not load) |
| Billing & credits (whole body: balance, allowance, plans, top-up packs, checkout, history), Phase 3 step 1, 11 Dec 2026 | `src/screens/Billing.tsx`, rules in `src/billing/plans.ts` | `renderPricingModalContent()` in `js/app/47-pricing-notifications.js`. The modal frame (header, Manage subscription, Close) stays in the old code, which reads the account (`refreshCredits()`) and hands it over with its own confirm/alert dialogs |
| Connected apps (the whole Connections window body: Outreach steps, Email / Calls / Social tabs, email accounts, numbers, social accounts), Phase 3 step 2, 11 Dec 2026 | `src/screens/Connections.tsx` | `connectionsHtml()` in `web/connections.js`. The window frame, the state and every action stay in `connections.js`, which listens on the window for clicks, typing and submits by the same `data-cx` / `data-cxm` marks, and calls `TFReact.drawConnections()` from its `render()`. React draws exactly the old markup: `test/connections.test.tsx` renders every state that `tests/connections_test.js` draws, in every tab, and compares the two (attribute order and escaping aside). Boxes are not controlled by React; a form gets a new key when it is sent, so a sent password is wiped as before |
| Message center (the 🔔 panel), Phase 3 step 3, 11 Dec 2026 | `src/screens/MessageCenter.tsx` | `panelHtml()` in `web/message-center.js`, which still polls `/api/messages` and handles the clicks (`data-mc-*`) |
| Key people and CVs (under the company profile form), Phase 3 step 3 | `src/screens/KeyPeople.tsx` | `bodyHtml()` in `web/key-people.js`, which keeps the list, reads the form and handles the clicks (`kp*` ids, `data-kp-*`) |
| History list and Recently viewed, Phase 3 step 3 | `src/screens/History.tsx` | `historyListHtml()` / `recentViewsHtml()` in `js/app/38-history.js`, which loads and filters the runs and wires the row buttons after each draw (so React draws new rows every time, as `innerHTML` did) |
| Team workspace: set-up steps, tabs, shared pipeline, comments, tasks, members (roles off), Phase 3 step 4 | `src/screens/Team.tsx` | `noTeamHtml()`, `inviteStepHtml()`, `tabsHtml()`, `pipelineHtml()`, `commentsHtml()`, `tasksHtml()`, `membersHtml()` in `web/team.js`, which loads the team and wires the drawn elements after each draw. The Roles / Members / Activity tabs with roles switched on are step 12 below; Integrations is still the old HTML |
| Team with roles switched on: Roles tab (role list, people, permission ticks), Members tab (invites, role per person), Activity log, Phase 3 step 12 | `src/screens/TeamRoles.tsx` | `rolesHtml()`, `membersRolesHtml()`, `activityHtml()` in `web/team-roles.js`, which loads the roles, keeps the picked role, tab and unsaved ticks, and wires the drawn elements after each draw. Its dialogs (new role, rename, delete, one person's permissions) are still the old HTML |
| Company Profiles window: the saved profiles list, Phase 3 step 5 | `src/screens/CompanyProfiles.tsx` | `cpProfilesListHtml()` in `js/app/35-company-profile-modal.js`; the profile form is step 11 below; the brand kit is still the old HTML |
| Answer Bank: category tabs and the list (answer cards, needs-attention strip, empty state, document checklist), Phase 3 step 7 | `src/screens/AnswerBank.tsx` | `abCatTabsHtml()` / `abListHtml()` in `js/app/39-answer-bank.js`, which loads the answers, filters them, builds the checklist model and wires the buttons after each draw. The add/edit form is still the old HTML |
| Documents page: filter chips and the documents list (validity bar, status pill, actions, empty states), Phase 3 step 8 | `src/screens/Documents.tsx` | `docChipsHtml()` / `userDocsListHtml()` in `js/app/43-user-documents.js`, which loads the documents, filters them by company and wires Dates, View, Delete and the chips after each draw. Uploading and the preview/dates windows are still the old HTML |
| My Profile: the country cards under Countries & portals, Phase 3 step 9 | `src/screens/Profile.tsx` | `profileCountryCardsHtml()` in `js/app/08-portals-countries.js`, which works out the cards and wires their clicks after each draw. The rest of My Profile (account, colour, AI and email settings) is fixed HTML in `index.html` filled in by the old code |
| Answer Bank add/edit form: the attached documents under the upload zone, Phase 3 step 10 | `src/screens/AnswerBank.tsx` (`AnswerBankFileBadges`) | `abFileBadgesHtml()` in `js/app/39-answer-bank.js`; `abRenderFileBadges()` wires each ✕ by its place in the list. The rest of the form is fixed HTML in `index.html`; its three drop-down lists (category, company, question template) stay plain `<option>` lists filled by the old code, because other code sets and reads their values directly |
| Company profile form: the company search results under the company name (step 1), Phase 3 step 11 | `src/screens/CompanyProfiles.tsx` (`CompanyLookupResults`) | `cpChResultsHtml()` in `js/app/35-company-profile-modal.js`; each result is wired by its place in the list (reading the company back from `data-comp` broke on names with an apostrophe). The rest of the 4 steps is fixed HTML in the page. The form's old documents step (`cpDocsList`, `cpUploadZone`) left the page long ago; its leftover code in `36-profile-documents.js` was removed, and documents live on the Documents page |
| Pipeline board (alerts banner, tenders with no company, stats, deadlines / high-fit lists, stage columns and cards), Phase 3 step 6 | `src/screens/PipelineBoard.tsx` | `pipelineBoardHtml(m)` in `js/app/19-pipeline-dashboard.js`. `pipelineBoardModel()` reads the state (filters, pipeline, watchlist, deep alerts) into one plain model that both draw; the helpers it uses are split the same way (`deepAlertsBannerModel/View`, `deepAlertStripModel/View`, `deepProgressModel/View`, `pipelineNoCompanyModel/View`, `pipelineCompanySelectModel/View`). Drag and drop and the buttons are still wired by the old code after each draw. Saved grants keep their own board (`grants-board.js`) |
| Buyer and Supplier intelligence lists: the supplier results table, the buyer opportunity feed cards (match score card, "why it fits"), the renewals table (Opportunity Radar), Phase 3 step 13 | `src/screens/Intelligence.tsx` | `supplierListHtml()` / `buyerFeedHtml()` / `buyerRadarHtml()` in `js/app/41-profile-page.js`, each drawing the plain model of `supplierListModel()` / `buyerFeedModel()` / `buyerRadarModel()`. Clicks are delegated on the lists: a buyer name travels in `data-buyer-open` (no inline `onclick`, so names with an apostrophe open), a supplier row by `data-supplier-id`. The watch star is `WatchButton`, drawn from `TFWatch.buttonModel()` exactly as `TFWatch.modelHtml()` in `web/watchlist.js`. Still old: the loading and error states, the supplier pagination, the map views and the buyer / supplier profile drawers |
| Buyer and Supplier profiles: the whole supplier profile panel (header, contacts, charity, action buttons, KPI cards, buyers won from, CPV sectors, award notices, grants) and the buyer drawer's lists (open tenders, top suppliers, sectors, renewals coming up, latest contracts, grants), Phase 3 step 14 | `src/screens/IntelProfiles.tsx` | `supplierPanelHtml()`, `grantsHtml()`, `buyerOppsHtml()`, `buyerTopSuppliersHtml()`, `buyerSectorsHtml()`, `buyerRenewalsHtml()`, `buyerHistoryHtml()` at the end of `js/app/41-profile-page.js`, drawing the models of `supplierPanelModel()`, `grantsModel()`, `buyerOppsModel()` and `buyerDrawerModels()`. The contact, charity and notice-link helpers are split the same way (`supplierContactModel` / `contactItemHtml`, `charityModel` / `charityHtml`, `supplierNoticeModel` / `supplierNoticeHtml`); the old `supplierContactDisplays()`, `charityLineHtml()`, `grantsPanelHtml()` and `buildSupplierNoticeHtml()` still return HTML for the AI Summary and BD Playbook windows. No inline handlers: one click listener in `initProfile()` reads `data-sd-action` (+ `data-supplier-id`, `data-award-id`), `a[data-authority-name]`, `a[data-supplier-name]` and `a[data-open-notice]`; hover effects are CSS. Note that all of `41-profile-page.js` is the body of `initProfile()`: new code goes inside it |
| Planning leads: the list of applications and the open lead (scheme, timeline, who is involved, lead score, nearby schemes, Track lead and Find the applicant), Phase 3 step 15 | `src/screens/Planning.tsx` | `listHtml()` and `detailHtml()` in `web/planning.js`, drawing `listModel(rows, selectedId)` and `detailModel(app, ui)`. `ui` holds what changes after drawing (tracked, trackBusy, findBusy, findNote), so Track lead and Find the applicant redraw from the model instead of changing the page. These two screens have no fresh key: choosing a lead or tracking it redraws only what changed, so the focused row keeps its focus. `mount.tsx` no longer counts an attribute set on the drawn element itself (`aria-busy` while loading) as the old code changing React's markup. Still old: the map and its pop-ups, the figures banner, the filters, and the loading and error messages |
| Funding: the grant cards, the pager, the filter chips, the "no grants match" box and the grant drawer (fit, facts, summary, eligibility, Apply, AI tools, Save), Phase 3 step 16 | `src/screens/Funding.tsx` | `listHtml()`, `pagerViewHtml()`, `chipsHtml()`, `emptyHtml()` and `detailViewHtml()` in `web/funding.js`, drawing `listModel(items)`, `pagerModel(data)`, `{chips}`, `emptyModel(data, chips)` and `detailModel(grant)`. Save redraws from the grant (`showSaved`); the cards and the drawer have no fresh key, so the pressed Save button keeps its focus (the HTML fallback changes the two buttons in place for the same reason). Apply and Full page links are shown only for http(s) addresses. `mount.tsx` no longer counts tooltips.js moving a `title` into `data-tip` as the old code changing React's markup. Still old: the filters, the company picker, the weekly email box and the AI tools window (`funding-ai.js`) |
| Growth Studio: the Signals pane (signal cards, fit breakdown, contracts, selection bar), the Campaigns pane (table, do-not-contact list), the Performance pane and the connection chips beside the tabs, Phase 3 step 17 | `src/screens/Growth.tsx` | `signalsPaneHtml()`, `campaignsPaneHtml()`, `performancePaneHtml()` and `connHtml()` in `web/growth-view.js`, drawing `signalsView(m)`, `campaignsView(m)`, `performanceView(m)` and `connView(conn)`. The old `signalsPane(m)` and the rest are kept as wrappers, and give byte-identical HTML to before. No fresh key: ticking a signal redraws only its card and the bar, so the checkbox keeps focus. The checkbox is controlled (growth-studio.js redraws straight after the change); the two selects are not, so the controller reads the choice from them as before. `mount.tsx` no longer counts an attribute that ends back at its old value (React does that to a checkbox while it handles a click) or a `<details>` opened by hand. Still old: the filter bar, and the Social, Calls, Inbox and services panes |
| Growth Studio's campaign builder: the campaign header (name, settings, Export, Send, steps), the Buyers list, the Preview and Message tabs (subject, formatting bar, editor, files, merge fields, drafts) and the Send card (sender, results, sent table), Phase 3 step 18 | `src/screens/GrowthBuilder.tsx` | `builderPaneHtml()` in `web/growth-view.js`, drawing `builderView(m)` (and `previewViewHtml(previewModel(...))` for the preview). Nothing the user types is controlled by React: each box, select and tick box is drawn with its value once and drawn again only when the server's value changes, or when growth-studio.js bumps `resetNonce` after a refused change. The editor is filled by `fillRich()` and kept until the message is replaced from outside (`draftVersion`: opened, saved, redrafted), so typing in it is never interrupted. The editor, the formatted preview and the watch button are marked with `keepOut` (`foreign.ts`), so `mount.tsx` does not count what happens inside them as the old code changing React's markup. Tabs, the buyer filter, the previewed buyer, Unsaved changes, a saved address and the Mailchimp box are now drawn from the model instead of patched in place (the HTML fallback still patches). Two small markup changes: the preview's `gs-mail` has `has-rich` from the start (fillRich added it before), and the hidden plain-text twin of the message is labelled by the Message label. `mount.tsx` also no longer counts an `aria-label` added to a control that had none (responsive-fixes.js names it) |
| Growth Studio's Social, Calls and Inbox tabs (the not-connected box, the Outreach strip, the post composer, the post list, the preview with its Approve / Edit / Improve with AI / Schedule panels, the call form and call history, the email accounts card, the inbox filters, messages and replies) and the services picker's two lists (the services to tick, the CPV search results), Phase 3 step 19 | `src/screens/GrowthChannels.tsx` | `socialPaneHtml()` / `callsPaneHtml()` in `web/growth-channels.js` (drawing `socialView(m)` / `callsView(m)`), `inboxPaneHtml()` in `web/growth-inbox.js` (drawing `inboxView(m)`) and `listHtml()` / `cpvHtml()` in `web/growth-services.js` (drawing `listModel()` / `cpvModel()`). The old function names (`socialPane`, `callForm`, `rowHtml`, …) are kept as wrappers and give byte-identical HTML to before. The shared not-connected box is `channelNoticeModel()` / `channelNoticeHtml()` in `web/growth-view.js`. Boxes are not controlled by React: each is drawn with its value when it first appears and drawn again only when the controller puts a value into it from outside, which it marks by changing the form's `nonce` (a new form, a starter idea, a post's time, a number found on a notice). With React, the buttons that follow what is typed are kept in step by drawing the pane again (React changes only those buttons); the HTML fallback still changes them in place. The service tick boxes follow the model (growth-services.js draws straight after a change, as the Signals tick boxes do). `mount.tsx` no longer counts a textarea's own text (React writes a textarea's starting text again on each draw) or tooltips.js pointing a control at its tip (`aria-describedby="tfTip"`) as the old code changing React's markup. Still old: the filter bar itself (fixed HTML in `index.html` whose drop-down lists are filled by `syncFilterBar()`, and set and read directly by other code, as the Answer Bank form's are) |
| Tender search results: the table rows, the cards, the match-group headers, the empty states (including the first-run form and "Try these search terms"), the pager and the "Possible duplicates" list, Phase 3 step 8 | `src/screens/Search.tsx` | `resultRowHtml(resultRowModel(row, scope))` / `resultCardHtml(resultCardModel(row))` and `resultsListHtml()` in `web/js/app/17-result-rows.js` / `18-results-render.js`, `emptyStateHtml(emptyStateModel())`, `paginationHtml(paginationModel())` and `possibleDuplicatesHtml()`; the small parts they use are split the same way (`daysLeftModel` / `daysLeftHtml`, `trackBtnModel`, `watchlistBtnModel`, `deepAlertChipModel`, `fitBarModel`, `fitBadgeModel`, `distanceBadgeModel`, `sourceBadgeModel`). The old names (`buildResultRow`, `buildResultCard`, `formatDaysLeft`, `trackBtnHtml`, `fitBarHtml`, `sourceBadgeEl`, …) are kept as wrappers and give byte-identical HTML to before. Clicks are page-wide listeners on the list (`wireResultsList()`, `wirePagination()`) that find the row by its place on the page (`_listedRows`), so the markup has no new attributes; the buyer / supplier / "find suppliers" buttons had inline `onclick` handlers, which React cannot draw: they are now `data-open-buyer`, `data-open-supplier` and `data-find-suppliers` + `data-tender-title`, opened by one document listener (the names are escaped attributes, so a name with a quote opens as before). A ticked row now carries the `checked` attribute in its markup (it was set on the element after drawing). With React, ticking a row, folding a match group and the pager draw the list again from the state; the HTML fallback still changes them in place. The React chunk now loads on the first draw of the results list. Still old: the loading (skeleton) rows, the table header with its sort and column-resize listeners, the filters and the details panel (later parts of step 8) |
| Tender search details panel (`#details`) and the enlarged window that copies it (`#expandDetails`): the top (title, buyer, timing, fit, "Also listed on", Change deadline), the deadline-passed banner, the fit panel (no company, quick fit, AI deep score offer / running / result / closed, strengths and advisory), the track panel with its notes box, the portal-error banner, the notice fields from the portal and the list-only (snippet) view, and the "Fetching tender details" placeholder, Phase 3 step 8 | `src/screens/TenderDetails.tsx` | `detailsPanelHtml(detailsPanelModel(row, parts))` in `web/js/app/18-results-render.js`, which `loadDetails()` draws through `showDetailsPanel()` in each of its branches (custom tender, no id, portal error, portal details, fetch failed) with the parts that branch drew before. The parts are split the same way: `detailsHeroModel` / `detailsHeroViewHtml`, `deadlineBannerModel` / `deadlineBannerViewHtml` (13-format-dialogs.js), `fitPanelModel` / `fitPanelViewHtml`, `trackPanelModel` / `trackPanelViewHtml`, `snippetDetailsModel` / `snippetDetailsViewHtml`, `noticeDetailsModel` / `noticeDetailsViewHtml` and `portalErrorBannerModel` / `portalErrorBannerViewHtml` (20-details-panel.js). The old names (`detailsHeroHtml`, `getDeadlinePassedBannerHtml`, `fitPanelHtml`, `trackPanelHtml`, `renderSnippetDetails`, `renderDetailsHtml`, `renderPortalErrorBannerHtml`) are wrappers; the deadline banner is still used by the analysis, summary and bid pages. The panel's last model is kept (`_detailsPanel`), so `refreshFitPanel()`, `refreshTrackPanel()` and the changed-deadline top (`refreshDetailsHero()`, from `applyKeptDeadline()`) draw the panel again from it with React, and replace their part in place with the HTML fallback as before. The enlarged window is drawn from the same model with React (`copyDetailsToExpand()`), and copied as HTML otherwise. The places that emptied the panel call `clearDetailsPanel()`. Inline `onclick` handlers became data attributes with page-wide listeners: the buyer / supplier / find-suppliers buttons use the step-8 `data-open-*` attributes, and the track panel's stage buttons, View in pipeline and Remove are `data-track-stage`, `data-view-pipeline` and `data-untrack`. The notes box is saved by one page-wide `input` listener (800 ms after the last key, as before), so the notes box in the enlarged window now saves too (its copy had no listener before). With React the notes box keeps what was typed while the panel is drawn again (it starts from the saved notes when a tender is opened), and a clicked stage button keeps its focus. The deep-score and fit numbers and the band class are now escaped (they were written as they came from the server; same output for the numbers and bands the server sends) |

To move the next screen: write it under `src/screens/`, add it to `DRAW` in `src/screens/mount.tsx`, and in the old
code replace `el.innerHTML = xHtml(st)` with `if (!window.TFDraw || !window.TFDraw("name", el, st)) el.innerHTML = xHtml(st);`
(`web/react-draw.js`; it returns false until React's file has loaded, and for good after a React error, so the old
HTML is always the fallback). The old code listens for `tf:react-screens` on window to draw again once React is there.
If the old code changes the drawn element itself (a row it adds, a button it disables), `draw()` notices
(a MutationObserver) and React starts again on a clean element, as `innerHTML` did. Not counted: an attribute on the
element itself (`aria-busy`), tooltips.js's changes (`title` moved into `data-tip`, an `aria-label` added, `aria-describedby`
pointing at the tip), a `<details>` opened by hand, a textarea's own text (React writes its starting text again on each draw),
and an attribute that ends back at its old value. Text that mixes words and values
is written as one string, so the browser lays it out exactly as before (split text nodes move glyphs by a sub-pixel). Remove the fallback
once the screen has run in production for a while.

`css("a:b; c:d")` in `src/format.ts` turns an old template's inline style into a React style object word for word, so
screens with many inline styles (the intelligence pages, Planning, Funding) can keep them unchanged.

React screens show only in the built app (`FRONTEND_DIST=1`); `python server.py` without it serves the old versions.

Unit tests for the React part are in `frontend/test/*.test.ts(x)`: rules are tested directly, screens with
`renderToStaticMarkup`. Where the old screen is an HTML-string view, `test/htmlsame.ts` compares the React markup with
the old markup the way a browser reads it, so the move can be checked state by state (`{ space: true }`: the line
breaks and indents of the old templates read as the browser reads them). `test/appjs.ts` takes a pure view function
out of the old `app.js` parts so a test can call it. Run `cd frontend && npm test` (CI runs it with the type check). A screen keeps the ids and
CSS classes of the version it replaces, so the page's CSS, translations (`data-i18n`) and the browser tests still apply.

### Phase 3 order (one section at a time)

1. Billing & credits: **done**
2. Connected apps: **done**; My Profile (country cards: **done**; the rest is fixed HTML)
3. Company profiles (Key people, saved profiles list, the profile form's search results: **done**; the rest of the form is fixed HTML): owns the company store
4. History: **done**
5. Answer Bank (list, tabs and the form's attached documents: **done**; the rest of the form is fixed HTML), Documents (chips and list: **done**)
6. Pipeline, Team, Messages: **done**, Team roles / Members / Activity tabs too (their small dialogs and Integrations still old)
7. Buyer / Supplier intelligence (results lists and profiles: **done**; pagination, maps, loading states and the AI Summary / BD Playbook / invite windows still old), Planning leads (list and lead: **done**; map, banner, filters and messages still old), Funding (cards, pager, chips, empty box and grant drawer: **done**; filters and the AI tools window still old), Growth Studio (Signals, Campaigns, Performance, connection chips, the campaign builder, Social, Calls, Inbox and the services picker's lists: **done**; the filter bar is fixed HTML)
8. Tender search (results rows and cards, match-group headers, empty states, pager and possible duplicates: **done**; the details panel and the enlarged details window: **done**; loading rows, the table header and the filters still old)
9. The tender workspace (Summary, Clarifications, Bid response, Deep analysis), last

## Browser tests of the main flows

`e2e/main-flows.test.mjs` (Playwright): the app opens without JavaScript errors, every sidebar page opens, Billing shows
the credit history and its plans and packs, and choosing a pack updates the Buy button (drawn by React in the built app), changing the search company updates the page and the store,
History opens, the buyer map draws. Run them against a local app before each deploy; see `e2e/README.md`.
