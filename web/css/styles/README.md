# styles.css, in parts

The browser loads one `styles.css`. It is kept here as numbered parts, joined in name order with nothing added, in the
same way as `web/js/app/` (see its README). Later rules still win over earlier ones exactly as in the one file, so keep
an override in a part that comes after the rule it overrides.

Known leftovers kept as they were (fix them on purpose, not as part of a move): `04-analysis-docs.css` near line 267
and `14-tasks-documents.css` near line 523 each have a few loose declarations and a stray `}` left by an old edit. A
browser then skips the rule that follows each one.

| Part | Lines |
|---|---:|
| `01-base-topbar.css` | 1,003 |
| `02-layout-sidebar.css` | 908 |
| `03-results-table.css` | 719 |
| `04-analysis-docs.css` | 546 |
| `05-toolbar-chips-cards.css` | 542 |
| `06-fit-score.css` | 518 |
| `07-details-skeletons-clarify.css` | 527 |
| `08-topbar-modals-components.css` | 1,045 |
| `09-pipeline.css` | 498 |
| `10-nav-fitbar-dark.css` | 763 |
| `11-answer-bank.css` | 753 |
| `12-credits-aiv-watchlist.css` | 772 |
| `13-profile-modal.css` | 458 |
| `14-tasks-documents.css` | 782 |
| `15-portal-picker.css` | 882 |
| `16-bid-modal.css` | 782 |
| `17-document-dates.css` | 578 |
| `18-filter-bar-drawer.css` | 1,036 |
| `19-supplier-pagination.css` | 286 |
| `20-mobile.css` | 266 |
| `21-search-badges-errors.css` | 650 |
| `22-later-fixes.css` | 568 |
