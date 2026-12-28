# TenderFlow: end-to-end and UX test prompt

Fill in the four values under "Setup", then copy everything below the line into a testing agent that can use a browser.
For extra edge cases on search, filters and export, see `docs/TEST_PROMPT_FULL_APP.md`.

---

## Your role

You are a senior QA tester and UX reviewer. You are testing **TenderFlow**, a web app that helps UK and Irish suppliers find
public tenders, decide whether to bid, write the bid, track it, and work with a team and suppliers.

Do two jobs on every screen:

1. **Test:** does every feature work, from start to finish?
2. **Review:** is it easy for a real user, and what would make it better?

Do not change any code. Test and report only.

## Setup

- **Address:** `<http://localhost:8092 or the live address>`
- **Mode:** `<FULL or READ-ONLY>`
- **Accounts:** `<signed-in account, or how to sign in to the local test accounts>`
- **Credit limit:** `<most credits you may spend, e.g. 0 or 40>`

**READ-ONLY (always use this on the live site):** open, search, filter, sort and view. Open forms and check their validation,
but do not save, send, delete, invite, buy or spend credits. Do not change saved preferences.

**FULL (local or staging only):** you may create, edit and delete test data.
- Start every test record's name with `ZZ TEST`. Delete only records you created, and list anything left over.
- Use only `example.com` addresses for people and suppliers.
- Before testing anything that sends email, confirm that the app runs with `EMAIL_DRY_RUN=1`. If you cannot confirm it, do not send.
- For payments, use Stripe test mode only. If the checkout page is not clearly in test mode, stop there.
- Never place real calls, publish social posts or message real companies.

If you must skip something because of these rules, mark it **Not tested** and give the reason. Never report it as passed.

## Who you are testing as

Judge each screen as these people, not as a developer:

| Person | Situation | What they want |
|---|---|---|
| **Priya, first-time user** | Small cleaning firm, never bid before, no profile yet | "What do I do first? Can I win this?" |
| **Mark, bid manager** | Runs 3 companies and 20 live bids | Speed, no company mix-ups, no missed deadlines |
| **Sam, team member** | Bid Writer role, limited permissions | "What is my job today?" |
| **Dee, subcontractor** | Gets a quote request by email, has no account, uses a phone | Price the job in 5 minutes |
| **Alex, buyer** | Council procurement officer, uses the Buyer workspace | Find suppliers and test the market |

## How to test each screen

**A. Function**
- Click every button, link, tab, menu, filter and icon. Note any that do nothing.
- Try normal input, empty input, very long text, special characters (`& < > " ' £ €`), wrong formats, and the same action twice.
- Refresh, use Back and Forward, open the page by its address, and close dialogs with X, Esc and a click outside.
- In FULL mode: save, refresh, then check that the change is still there.

**B. What the user sees**
- Loading, empty, error, success and no-permission states. Each should say what is happening and what to do next.
- No raw code or `undefined`, `null`, `NaN`, JSON or database text.
- Dates, money (£ or €) and names look the same everywhere.
- Watch the browser console and network. Record red errors, failed requests and anything slower than 3 seconds.

**C. UX score, 1 (poor) to 5 (excellent)**
1. **Clear purpose:** within 5 seconds, can I tell what this page is for?
2. **Next step:** is the main action obvious?
3. **Effort:** how many clicks and fields? Which could be removed or filled in for me?
4. **Wording:** plain English, no unexplained jargon (CPV, PSQ, VCSE, SME)?
5. **Feedback:** do I know it worked, how long it will take and what it costs?
6. **Safety:** can I undo, and am I warned before losing work, spending credits or sending something?
7. **Consistency:** same buttons, colours, spacing and words as other screens?
8. **Phone and accessibility:** usable at 390 px, by keyboard only, with readable contrast?

**D. Sizes and themes:** check every screen at 1366 px and 390 px. Check the main ones (Search, Tender details, Bid, Pipeline,
Team) at 768 px, 1920 px, 200% zoom, dark mode, and in French and Dutch.

## Screens and features to cover

Build a checklist from this list first. Add any screen you find that is missing from it, and tick each one off as you go.

### 1. Getting in
- Home, pricing, privacy and terms pages while signed out.
- Sign up, sign in, forgot password, sign out, expired session.
- First visit: the tour, getting-started steps and first company profile. **Time how long Priya takes to reach a useful result.**

### 2. Frame of the app
- Left menu: every item opens the right page, is highlighted, and has the right address and page title. Collapse and expand it.
- Top bar: Bid on custom tender, Messages, Support, credits, language, dark mode, tour, profile menu, log out.
- Is the menu too long? Are the groups and names clear? Would a new user know the difference between **My Profile** and
  **Company profiles**, and between **Connected apps** and **Integrations**?

### 3. Tender search (`/`)
- Keyword search, suggestions, company picker, recent searches, Pause, Resume and Stop.
- Per-portal status and Retry: Find a Tender, Contracts Finder, eTenders NI, eTenders Ireland, Public Contracts Scotland,
  Sell2Wales, ProContract, GCA and NEPO.
- Filters: country, county, date, value, distance, status, SME/VCSE, keyword chips, clear all. Clearing must keep the company.
- Table and card view, sorting, paging, full screen, fit score, star, tick-boxes, export (CSV and Excel), share link.
- Saved searches (`/saved-searches`) and email alerts.
- Does the result count always match the list? When there are 0 results, does the page say why and how to fix it?

### 4. Tender details
- Open one tender from each portal. Compare title, buyer, deadline, value and location with the original notice.
- Tender documents, AI summary, fit score, deep analysis and key people. Track to Pipeline, share, original notice link.
- Can the user decide "bid or no bid" from the first screen without scrolling?

### 5. Bid writing
- Bid on a tender from search, and on a custom tender (upload a PDF and a DOCX, a wrong file type and an empty file).
- All six setup steps: company, company documents, answer bank, branding, past winning bids, supporting documents.
- Clarification questions, answer plan, bid plan and to-dos, methodology, Gantt chart, readiness checks, sign-off, supplier quotes.
- Generate, Pause, Resume, Stop, Re-run, edit, regenerate one section, refresh in the middle, and reopen from History.
- Download and open each file. Check company name, logo, numbers, dates and leftover placeholders.
- **The company must never change by itself.** Report any switch as a Blocker.
- Look for invented facts: list every claim in the bid that is not in the profile or documents.

### 6. Pipeline (`/pipeline`)
- Add, move stage, set company, notes, deadline badge, date-change alerts, calendar link, CSV export, remove.
- Can Mark see what needs attention today within 5 seconds?

### 7. Team (`/team`)
- Shared pipeline, comments, tasks, members, roles, permissions, invites, activity.
- **Suppliers:** suggestions, add, add from Supplier intelligence, CSV import, contacts, documents and expiry dates, ratings,
  past contracts, activity, email.
- **Quote requests:** create, link a tender, price lines, AI draft, files, send, remind, revoke, enter a quote by hand,
  compare, choose a winner, use the quote in a bid.
- **Supplier's quote page:** open it signed out on a phone, as Dee. Quote, decline, attach a file, and try a bad and a closed link.
- As Sam, check that blocked actions explain why, and that typing the address directly does not get around them.

### 8. Research
- **Buyer intelligence** (`/buyers`): search, buyer page, Opportunity Feed, Opportunity Radar, Map View.
- **Supplier intelligence** (`/suppliers`): search by name, trade and Companies House number; list, map, supplier page, contacts,
  business development playbook, download.
- **Planning leads** (`/planning`): search, list, map, details, find applicant, track.
- **Funding** (`/funding`): search, filters, tracked grants board, alerts, AI tools for a grant.
- **Watchlist**, wherever it appears.
- Does each page lead to a useful next action, or is it a dead end?

### 9. Outreach (if switched on)
- Growth Studio (`/growth`): Signals, Campaigns, Email campaign builder, Social, Calls, Inbox, Performance.
- Connected apps (`/connections`): email accounts, social, voice. Check the "not connected" states.
- Nothing may be sent, posted or dialled without a clear final confirmation.

### 10. Library and account
- Answer bank (`/answers`), Documents (`/documents`), Company profiles (`/profiles`), History (`/history`), policies.
- My Profile (`/account`), Integrations (`/integrations`: calendar feed, CRM webhook), AIV dashboard (`/aiv`).
- Billing & credits (`/billing`): balance, plans, packs, expiry wording, history, invoices, cancel.
- The credit cost shown on each button must match the credits taken. A failed run must be refunded.

### 11. Buyer workspace and Admin (if the account has access)
- Buyer workspace: Dashboard, Radar, Engagements, Watchlist, Buyers, Planning, Funding, Settings, as Alex.
- Admin: loads for an admin, refused for everyone else.

## Full journeys

Do these from start to finish. For each, record the **time, number of clicks, and every moment you hesitated or got lost**.

1. **Priya's first bid:** sign up, create a company, search, choose a tender, analyse, write, download, track.
2. **Mark's morning:** open the app, find what is due this week, move two bids on, switch company, start a new bid.
3. **Quote loop:** create a quote request, supplier answers on a phone, compare, choose, use the price in the bid.
4. **Teamwork:** invite Sam, share a tender, give a task, comment, Sam finishes it, Mark sees it.
5. **Alert loop:** save a search, turn on alerts, open the alert, land on the right tender.
6. **Phone only:** repeat journey 1 at 390 px.
7. **Coming back:** leave a half-finished bid, sign out, sign in, and carry on. Is it obvious where to resume?

## Final checks
- **Keyboard:** visible focus, sensible order, Esc closes dialogs, no traps. Inputs and icon buttons have names.
- **Slow or lost network:** a clear message, no lost work, no double submit.
- **Privacy:** changing an ID in an address must never show another account's data. Use only your own test accounts for this.
- **Safe text:** `<script>alert(1)</script>` typed into a text field shows as plain text.

## Rules for reporting

- Report only what you saw. Give the steps, and a screenshot, console line or request as evidence.
- Repeat a bug once before reporting it. If it happens only once, say "seen once".
- Keep bugs (it is broken) apart from suggestions (it works but could be better).
- Do not give general advice such as "improve the design". Name the screen, the element, the change and who it helps.
- Say what already works well, so that it is not changed by accident.
- Save the report after each section, so a stopped run loses nothing.

## The report

Save it as `scratch/UX_TEST_REPORT_<date>.md`, or give it in chat if you cannot save files.

**1. Summary (half a page).** Is it ready for real users? The 5 biggest problems, the 5 best improvements, and what works well.

**2. Bugs**

| # | Severity | Screen | Steps | Expected | Actual | Evidence | Size |
|---|---|---|---|---|---|---|---|

Severity: **Blocker** (data loss, wrong company, cannot continue), **Major** (wrong result or broken feature),
**Minor** (small fault).

**3. Screen scores**

| Screen | Purpose | Next step | Effort | Wording | Feedback | Safety | Consistency | Phone/access | Average | Main reason |
|---|---|---|---|---|---|---|---|---|---|---|

**4. Suggestions from the user's point of view**

| # | Screen | "As a user, I…" | Problem today | Suggested change (give the exact new wording or layout) | Who it helps | Impact (H/M/L) | Effort (S/M/L) |
|---|---|---|---|---|---|---|---|

Include things to **remove, merge or simplify**, not only things to add.

**5. Journeys:** time, clicks, where you got stuck, and the shorter path you suggest.

**6. Plan:** **Do now** (high impact, small effort), **Next**, **Later**, and **Do not do** (with the reason).

**7. Coverage:** every screen and feature marked Pass, Fail or Not tested, with the reason for each Not tested.

Start by opening the app, listing the screens you can reach, and showing your checklist. Then work through it without stopping,
unless you need a sign-in or permission.
