# Civenta / TenderFlow: full application review (30 Nov 2026)

How this was made: a read of the code layout, the local database, the portal registry, the scripts and the earlier QA notes, plus what was built or tested in recent sessions. Anything marked **(not verified)** comes from code or notes and was not exercised live in this review. Counts are from the local dev database, not production.

## 1. The product in one paragraph

A tender-intelligence and bid-writing platform for UK and Irish suppliers (with some international portals). It finds tenders across many portals, scores fit to a company profile, tracks them in a pipeline, mines historic awards for buyer and supplier intelligence, surfaces private-sector planning leads and government grants, helps write bids with AI, and (for admins) runs outreach campaigns.

## 2. Size and shape

| Area | Size |
|---|---|
| `server.py` | 12,104 lines, about 82 routes, plus about 16,500 lines in 17 blueprints |
| `tender_app/*.py` | about 26,300 lines (bid writer, billing, credits, email, growth, radar) |
| Frontend | `app.js` 29,980 lines, `styles.css` 14,640, `index.html` 3,637, plus about 20 feature files |
| Tests | 196 files in `tests/` (Python and Node), one CI workflow |
| Database | 84 tables. Main data: 387,854 contract awards, 124,917 suppliers, 8,632 buyers, 24,429 stored tenders, 32,948 planning applications, 125 grants, 5,429 grant awards, 172,055 charities |
| Portals | 20 in the registry (UK 10, Ireland 1, France, Germany, USA, Canada, EU TED, Australia, Singapore, NZ). YORtender is paused in the front end only |
| Stack | Flask on waitress, Postgres 17, Firebase auth, Stripe, Sentry, Python 3.10 |

## 3. Feature by feature

Rating: **Strong** (works and is tested), **OK** (works, gaps), **Weak** (visible problems), **New** (built recently, thinly tested).

### 3.1 Tender search
What it does: multi-portal search with progressive results, a per-portal status and retry strip, county/value/date/type filters, saved searches, recent searches, table and card views, keyword and fit scoring.
Rating: **OK to Strong** after rounds 26 to 28.
Needs improvement:
- Portals still fail in different ways: Contracts Finder throttles (429 or an empty 200), Find a Tender needs a single-use form token, eTenders NI needs a captcha, YORtender blocks automation. The strip explains this, but a user still sees "no results" for reasons that are not theirs.
- County filtering is text matching, which is lossy. It dropped whole portals once (round 26).
- YORtender is removed in `web/app.js` only; the server registry still lists it.
- Count gaps (header total vs rows) are explained only partly.
Suggestions:
1. Make the portal index (`index_portals.py`, `tender_index.py`) the main search path, and call live portals only to top up. Search speed then stops depending on the slowest portal. This is the single biggest reliability win.
2. Add a "why this count" line to the results header ("612 found, 40 hidden by county, 3 portals still loading").
3. Remove YORtender from the registry or keep it behind a feature flag, so front and back agree.
4. Store a per-portal success rate (last 7 days) and show it in an admin page, so breakages are seen before users report them.

### 3.2 Tender detail, documents and AI analysis
What it does: opens a notice, downloads and extracts documents, clarification analysis, deep-check checklists, form pre-fill, AI summaries.
Rating: **OK**. **(not verified live)**
Needs improvement: AI actions cost credits (proposal 10, download 3 by default) but the cost is shown in different places. Long extraction jobs have a status route but no clear retry/failure message.
Suggestions: one "credit cost" tag on every AI button; a visible failure state with a "retry free if it failed" rule.

### 3.3 Company profiles, fit scoring and answer bank
What it does: several profiles per user, a default profile, fit scores per tender, an answer bank with a "profile vs answer" split.
Rating: **Strong**.
Needs improvement: the new quick-start form creates a thin profile (one sentence of text). Fit scores will be weak until it is filled in.
Suggestions: after quick-start, show a "profile strength" meter and the two fields that would improve matches most (CPV codes, regions).

### 3.4 Pipeline
What it does: per-user tracked tenders with stages, notes, fit, deadlines.
Rating: **OK**.
Needs improvement: an Expired stage and an "Awarded" pill were open defects in the 13 Oct retest **(status not re-checked)**. A new user starts with an empty pipeline.
Suggestions: a starter pipeline (three real open tenders matching the quick-start answer) so the first screen is never empty. Deadline reminders by email as an option.

### 3.5 Bid writing (proposals, templates, style, submission pack)
What it does: bid planner, writer, style learning from past bids, past-bid reuse, financial Q brief, Gantt, methodology, submission pack, policies library, brand kit.
Rating: **OK** (the largest area by code: `bid_writer`, `bid_release4/5/7`, `bid_style*`, `submission_pack`, `policy_*`).
Needs improvement: release 8 left branding (F3) and style learning unbuilt; benchmarks for release 7 were not run; no live re-run of fix plan 6 items 8, 9, 12.
Suggestions: freeze new bid features and run one end-to-end benchmark on 3 real tenders (works, consultancy, goods), and record the scores in the repo so regressions are visible.

### 3.6 Buyer intelligence and Buyer workspace
What it does: buyer profiles with spend, CPV mix, suppliers, contacts; a buyer-side workspace (Market Radar, Market Engagement) behind a flag.
Rating: **OK**.
Needs improvement: only 902 of about 8,600 buyers have a location. The rest are mostly NHS trusts and procurement hubs. CPV-from-title is a guess. Buyer type reclassification is a repeating clean-up.
Suggestions: take the location from the buyer's own notice address fields (already in `contract_awards.authority_*`) rather than geocoding names. Mark guessed fields as "estimated" in the UI.

### 3.7 Supplier intelligence
What it does: search of about 125k suppliers with win history, spend, regions, contacts, deep paging.
Rating: **OK**.
Needs improvement:
- 27,481 suppliers have no coordinates (no usable UK postcode); another run found nothing.
- The header count (120,247 earlier) and list count (116,640) did not match. **Unexplained.**
- Duplicate and alias suppliers needed several clean-up scripts (`supplier_dedup_*`, `canonicalize`, `fix_duplicate_suppliers`), which means duplicates keep coming back.
Suggestions: add Companies House number as the join key at import time so duplicates stop at the source; show "N hidden (no activity or merged)" next to the list count to explain the gap.

### 3.8 Contract awards data
Rating: **Weak on coverage**, strong on volume (387,854 rows).
Facts from the database:
- Find a Tender 261,408 and Contracts Finder 126,322 make up 99.9% of rows.
- Public Contracts Scotland 68, Sell2Wales 47, eTenders Ireland 6, eTenders NI 3. Scotland, Wales and Ireland are almost empty, which weakens any "UK-wide" claim.
- 111,038 awards (29%) have no value.
- 387,837 awards have no latitude/longitude, so any map of awards is effectively unusable.
Suggestions: build award harvesters for PCS and Sell2Wales (scripts exist: `fetch_all_portal_awards.py`; the blocker was throttling). Until then, say "England only" on the awards pages. Derive award coordinates from the buyer location, not per row.

### 3.9 Planning leads
What it does: pulls large and medium planning applications from PlanIt, scores them, tracks them, links applicants. 32,948 applications across 398 authorities today.
Rating: **OK**.
Needs improvement:
- PlanIt allows about 300 requests a day, so history takes days to fill. The nightly job last logged success on 6 Oct, so the status line says "last nightly run: 2026-10-06" **(check this on production; locally the scheduler is off)**.
- Only Large and Medium sizes are harvested; no small commercial schemes.
Suggestions: alert if the nightly job has not succeeded for 3 days; show "data to <date>" on the page; a daily "new leads in your area" email.

### 3.10 Funding (grants)
What it does: Find a Grant import (125 grants), fit to profile, saved grants, tracking, AI help, digest preferences, 5,429 historic grant awards.
Rating: **Strong** for a small dataset.
Needs improvement: only one source. UKRI, Innovate UK, local authority funds, and Scottish/Welsh/NI funders are absent.
Suggestions: add Innovate UK and UKRI feeds next; they are the biggest sources of grants for tech suppliers.

### 3.11 Growth Studio (admin) and Outreach integration
What it does: signals from contract renewals, planning approvals and engagements; campaigns; email drafts; inbox; channel connections (email, social via partner Outreach).
Rating: **New**, hidden behind admin access.
Needs improvement: the Outreach partner integration is tested against fakes only. Social connect and embed screens need partner secrets and registered addresses. Suppression and unsubscribe handling should be proven before any real send.
Suggestions: do a staged live test with one real mailbox and a test recipient list before enabling for users. Confirm unsubscribe and bounce handling in writing.

### 3.12 Email alerts and notifications
What it does: saved-search alerts, deep alerts, recommendations, funding digests.
Rating: **OK**. Duplicate sends were a real defect and were fixed locally (shared DB connection, 7-day marker).
Needs improvement: the dev container really sends email; a code reload triggered a real alert on 2026-10-06. Residual dedupe risks are listed in the memory notes.
Suggestions: a "send to log only" switch that is on by default outside production.

### 3.13 Team workspace and Integrations (new, uncommitted)
Rating: **New**. API tests pass; one browser pass.
Needs improvement: one team per user; no invites for people without accounts; no email notifications; a team plan is not tied to billing; the calendar link is a bearer link; the webhook check is not IP-pinned.
Suggestions: tie team creation to the Teams plan; add a "copy invite link" flow; add a daily digest of team activity.

### 3.14 Billing, credits and pricing
What it does: Stripe plans, credit wallet, credit costs by action, billing page, pricing page.
Rating: **OK**.
Needs improvement: the public pricing page does not say what a credit buys; plans must load when signed out (item 3 of the list); if the price is an offer, it needs an end date.
Suggestions: one shared "what you get" table used by the app, the pricing page and the landing page.

### 3.15 Authentication, accounts, admin
What it does: Firebase sign-in, session cookies, admin dashboard (AIV), policy library, user prefs.
Rating: **OK**.
Needs improvement: the secure-cookie flag defaults off (`SESSION_COOKIE_SECURE=0` unless set); CSP is report-only; sessions do not survive a restart if `FLASK_SECRET_KEY` is missing.
Suggestions: fail start-up in production when the secret key or secure cookie is not set.

### 3.16 Landing page, onboarding and navigation
What it does: landing page (real coverage number), tour, quick-start form, first-run checklist, labelled sidebar.
Rating: **OK**.
Needs improvement: no real screenshots or demo clip; signed-out plans load; "sample answers" and a starter pipeline are not built; the region answer is not yet a filter.

## 4. Cross-cutting findings

### 4.1 Architecture and maintainability
- **Monoliths.** `app.js` (30k lines), `server.py` (12k), `styles.css` (14.6k). Every edit risks side effects and reviews are slow. The blueprint split has started (17 blueprints) but the largest ones (`suppliers_bp` 3.5k, `profiles_bp` 3.2k, `growth_bp` 3.1k) are monoliths too.
- **Reload fragility.** Any `.py` edit reloads the dev worker, which has deadlocked or killed running jobs (three incidents in the notes). A dev setting that disables the reloader during jobs, or a `--no-reload` job runner, would remove this class of incident.
- **Broad exception handling.** 191 `except Exception` in `server.py`, 83 in `profiles_bp`, 37 in `suppliers_bp`. Failures become silent empty results, which is exactly how the "0 results" reports happened.
- **Shared SQL placeholder trap.** A literal `?` or `%` in shared SQL broke whole endpoints twice. A lint test that scans SQL strings would catch it.

### 4.2 Security
- CSRF is checked on 29 routes and rate limits on 69 routes. Check that every state-changing route has CSRF (a test that walks the route table and fails on any POST/PATCH/DELETE without it).
- 379 `innerHTML` uses in `app.js`. Each needs a check that dynamic text goes through `esc()`. A lint rule is cheap.
- CSP is report-only. Move to enforcing once the console is clean.
- Webhook SSRF guard (new) resolves the name once; add IP pinning.
- Calendar feed token is a bearer link; offer a "rotate" reminder.

### 4.3 Data quality and freshness
- Scheduled harvesters (nightly planning, funding refresh, awards sync) have no freshness dashboard. The nightly planning log said last success 6 Oct on the local copy.
- Geocoding is one-off scripts; there is no scheduled job to keep new buyers and suppliers located.
- Awards and supplier counts disagree across screens (see 3.7).

### 4.4 Operations
- Deploy: `deploy.sh` pulls from the V2 branch. The notes record a deploy process but no rollback step.
- Backups: no backup or restore procedure was found in the docs or scripts. **(confirm on the live server)**
- Python 3.10 reached end of life in October 2026; plan a move to 3.12.
- One CI workflow runs tests; there is no deploy check or smoke test after release.
- Sentry is configured through an environment variable; check that it is set on production.

### 4.5 Testing
- 196 test files is a strong base, but most Python tests need a live Postgres and some talk to the real dev DB. Throwaway users named `zz_*` mean cleanup depends on `finally` blocks.
- Live portal behaviour (the main source of customer-visible failures) has no scheduled canary. A daily "search one known tender on each portal" check would find breakages before users do.

### 4.6 UX and accessibility
- The interface is dense (many sidebar items, many filters). New users face about 15 sidebar entries; the checklist and labels help.
- 271 `aria-` attributes in `index.html` is a start; there is no recorded keyboard or screen-reader audit.
- Mobile: the layout works at phone width in the preview, but it was not audited screen by screen.
- Translations exist (`translations.js`, 370 lines) but cover only part of the UI.

## 5. Prioritised recommendations

### Do first (protects trust and revenue)
1. **Portal index as the main search path**, live portals as top-up (3.1).
2. **Freshness dashboard and alerts** for nightly jobs (planning, funding, awards, alerts).
3. **Production safety checks at start-up**: secret key, secure cookie, Sentry DSN, no real email from dev (4.2, 3.12).
4. **Backups and restore test** for the live database (4.4).
5. **Say true things on the landing and pricing pages**: England-focused awards, real prices with an end date if promotional, what a credit buys.

### Next (growth)
6. Starter pipeline and sample answers after sign-up (3.4, 3.16).
7. Award harvesters for Scotland and Wales, then Ireland (3.8).
8. More grant sources: Innovate UK and UKRI (3.10).
9. Team plan tied to billing, invites, notifications (3.13).
10. Daily digests: new matching tenders, planning leads, grants, team activity.

### Then (engineering health)
11. Split `app.js`, `server.py`, and the three biggest blueprints along feature lines, one per release.
12. Lints: SQL placeholder scan, route-table CSRF test, `innerHTML` check.
13. Replace broad `except Exception` in search and data paths with specific handling and logging.
14. Daily portal canary tests; Python 3.12 upgrade.
15. Accessibility and mobile audit; finish translations.

## 6. Open items already on the list
- Item 1: YORtender in the server registry.
- Item 2: sample answers, starter pipeline, region as a filter.
- Item 3: real screenshots, demo clip, plans signed out.
- Item 7: Scotland and Wales awards, 27,481 suppliers without coordinates, buyer locations, the 120,247 vs 116,640 gap.
- Item 8: credit line on the public pricing page; offer end date.
- Planning backfill: running (about 37 windows, resumes on re-run).
- Everything built in the last several sessions is uncommitted.
