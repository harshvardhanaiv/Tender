# TenderFlow: full test prompt

Copy everything below the line into a testing agent (for example Claude with a browser), or give it to a human tester. It is written so the tester needs no other context.

---

## Your role

You are the QA tester for **TenderFlow**, a web app for UK suppliers. It lets them find public tenders, judge whether to bid, write the bid, track it in a pipeline, and research buyers, suppliers, planning applications and funding.

Your job is to make sure a real user will have **no problem at all**. Test every feature in every way a user might use it, including mistakes, odd input, slow networks, small screens and the keyboard. Do not fix code. Find problems, and report each one so a developer can reproduce it in under a minute.

## Ground rules

1. **Act like three different users.** Run every section with each of these accounts:
   - **A, multi-company:** an account with at least 3 company profiles, for example "Windows Etc", "Positive Contractors" and "Acme Heating". This is where most company mix-ups show up.
   - **B, single company:** an account with exactly 1 company profile.
   - **C, brand new:** no profile, no history, no credits used.

   If the app has team or role features, also test a team member who is not the owner.
2. **Test each feature in four ways:**
   - **Happy path:** the normal use.
   - **Edge input:** empty, very long text, special characters (`& < > " ' £ € é —`), emoji, leading or trailing spaces, numbers like `1000`, `1,000`, `£1k`, `1.5m`, `0`, negative numbers, and dates in the past or far future.
   - **Interruptions:** refresh mid-action, use the browser Back and Forward buttons, open the same page in two tabs, double-click buttons, close a dialog half way, lose the network (DevTools → Offline), and let the session expire.
   - **Devices:** desktop at 1920 and 1366 wide, a tablet at 768, a phone at 390 (iPhone) and 360 (Android). Test in Chrome, Firefox, Safari and Edge if you can.
3. **Check what a user sees, not only whether it works.** On every screen check:
   - nothing overlaps, is cut off or needs side-scrolling on a phone;
   - every button and icon has a clear label or tooltip;
   - loading states appear, and empty states explain what to do next;
   - error messages say what went wrong in plain English (no raw JSON, stack traces, `undefined`, `NaN`, `null` or `[object Object]`);
   - numbers, money (£) and dates are formatted consistently;
   - the browser console has no red errors (record any you see).
4. **Persistence check:** after every change, refresh the page, sign out and back in, and open it in a second browser. The change must still be there, or must be correctly gone if it was meant to be temporary.
5. **Company check:** everywhere a company profile is involved, confirm the app **never switches company on its own**. This was the client's biggest complaint. The company shown must always be the one the user chose.

## How to report

Write one table row per problem:

| # | Severity | Area | Account | Device/browser | Steps to reproduce | Expected | Actual | Screenshot/console |
|---|----------|------|---------|----------------|--------------------|----------|--------|--------------------|

Severity:
- **Blocker:** data loss, wrong company used, cannot sign in, cannot search, crash.
- **Major:** a feature gives a wrong result, or a filter is ignored.
- **Minor:** layout, wording or a slow step.
- **Suggestion:** something confusing that is not strictly a bug.

Finish with a short summary listing:
- what passed;
- what failed;
- what you could not test, and why (no access, no credits, an external portal was down).

---

## 1. Sign-in, account and navigation

- **Sign up:** valid details; an email already in use; a weak password; a badly formed email; empty fields.
- **Sign in:** right password; wrong password; the email typed in a different letter case; spaces around the email.
- **Sign out, then press Back.** No private data may be visible.
- **Session expiry:** leave the tab idle (or delete the session cookie), then click something. The app should send you to sign-in cleanly and bring you back afterwards.
- **Sidebar and top navigation:** every link opens the right page.
  - The active item is highlighted.
  - The rail collapse button works and is remembered.
  - Browser Back and Forward move between pages correctly.
- **Language menu:** switch language. Labels change, nothing breaks, and the choice is remembered.
- **Profile menu:** initials are shown; Manage profiles, Billing, Team and Integrations all open.
- **Take the tour / Getting started:** finish it, skip it, and restart it.
- **Public pages** (home, pricing, legal) load while signed out, and their links work.

## 2. Company profiles

- Create a profile with every field filled, and one with the minimum fields.
- Edit a profile, rename it, and delete it. When you delete the active one, the app must pick a sensible fallback and say so.
- Two profiles with similar names (e.g. "Acme" and "Acme Ltd") must never be confused.
- Switch the company from the top dropdown. Then check every module (search, analyse, bid, pipeline, history) uses the new company, and none silently reverts.
- **Clear all filters must keep the chosen company.**
- After switching company, the filters that belong to the old company must be cleared or refreshed. No stale results may stay.
- Brand kit: upload a logo, set colours, save, and confirm they appear in generated documents.

## 3. Tender search (the main screen)

### 3.1 Running a search
- Search for a keyword (`roofing`), a phrase (`window replacement`), several words, a word with a typo, and a word with no results.
- Try the different search modes or tabs (e.g. Opportunities / All).
- **Pause, Resume and Stop** a search that is in progress, from every place those buttons appear (sidebar, banner).
- Watch the per-portal status:
  - each source shows progress;
  - a portal that fails or times out (e.g. eTenders NI) shows a clear message and a **Retry** button that works;
  - the other portals' results are not lost when one fails.
- Run a second search before the first finishes. Old results must not mix into the new ones.
- Repeat a search. A cached result should appear quickly and still be correct.

### 3.2 Filters (test each alone, then combined)
- **Counties/regions:** pick one, pick several, Select all, Clear.
  - Region-only notices (e.g. "UKJ44") must show a **name** ("East Kent"), never a raw code.
- **Date:** each date pill (e.g. 7 / 30 / 90 days). Check that every result really falls inside the range.
- **Value:**
  - Min only, max only, both, and Clear. Use `1000`, `1,000`, `£1000`, `1k`, `1.5m`, `0`, and min higher than max.
  - **A tender worth exactly £1,000 must appear when min = 1000.**
  - Check the option for tenders with no value.
- **Distance:**
  - Type a postcode (e.g. `N3 2JX`), a town name, and an invalid postcode. Also try the "use my location" button, both allowing and denying permission.
  - Change the miles limit and check the results are really within range.
  - Notices that name only a region show "**Partly in range**" or a real distance, never a fixed "about 35 mi".
  - Tick and untick "show unknown distance" and "show partly in range".
- **SME only / VCSE only** buttons.
- **Keyword chips:** each chip shows how many results match and how many are hidden by filters ("+N hidden"). Removing a chip updates the results.
- **Reset all filters** (normal view and focus mode): everything resets **except the company**.
- **Combined:** county + date + value + distance + company together. The result count must match what you see.

### 3.3 Results list
- **Table view and Card view:** switch between them. The choice is remembered, and both show the same tenders.
- Sort by each column, in both directions.
- **Value column:** shows one figure and says whether it is **incl. VAT or excl. VAT**. It matches the detail panel; if they differ, the panel explains both.
- **Score / fit:**
  - A tender only scores high when it truly matches.
  - Searching `heating` must **not** give 100 to "Heat and Humidity…" titles.
- Pagination or infinite scroll: reach the end and the beginning.
- **Full screen button** (next to Table/Cards):
  - enter and leave it;
  - **Esc** first closes any open dialog or tender panel, and only then leaves full screen;
  - try it with a tender open, and on a phone.
- **Focus mode:** enter, use filters, and exit.

### 3.4 Export
- **Export → CSV / Excel / copy list** (whatever options are shown) with:
  - 0 results;
  - 1 result;
  - more than 100 results;
  - results filtered down.
- Open the file. Every row must have a **real, working link to the actual tender page** (click 10 at random across different portals).
- Check:
  - columns are labelled;
  - £ values and dates are correct;
  - special characters (é, —, £) are not garbled;
  - the export contains only the filtered rows.
- **Tick-boxes:** tick a few rows (table and cards). Export shows "(N selected)"; "Selected tenders only" writes just those.
  - The header box ticks every tender in the filtered list (all pages), shows a dash when only some are ticked, and unticks all.
  - Ticking a box does not open the tender and does not star it; the star still only adds to the watchlist.
  - "Clear selection" unticks all; a new search or a company change starts with nothing ticked.

### 3.5 Share link (search URL)
- After searching with filters, copy the address bar URL and open it in a **new tab**, a **new browser** (signed in as the same user), and as a **different user**.
  - **Same user:** keyword, mode, counties, date, value, distance and company are all restored.
  - **Different user:** the filters are restored, and the company falls back safely (no error, no wrong company).
- Edit the URL by hand: remove parameters, add rubbish values, or give min greater than max. The page must load without breaking.

### 3.6 Tender detail panel
- Open tenders from each portal: Find a Tender, Contracts Finder, eTenders NI, PCS (Scotland), Sell2Wales, ProContract, Bravo, EU Supply, TED and so on.
- Check every field: buyer, dates, value with its VAT note, location by name, description and documents.
- The "view original notice" link opens the right page.
- Close it with the X, with Esc, and by clicking outside (if supported). Open the next tender without closing the current one.
- **Upload a custom tender** (your own PDF or DOCX), then analyse it.

## 4. Analyse a tender (AI analysis)

- Run an analysis, re-run it, stop it half way, and run it with no credits left.
- The analysis uses the **currently selected company**. Switch company and check the analysis selector follows.
- Summary, fit score, risks and requirements are readable, with no cut-off text.
- Expand and collapse the analyse panel.

## 5. Bid writing (Bid assistant / Bid plan)

- With account **A** (several companies), open a tender for bidding for the first time.
  - It should **ask "Which company is bidding?"** exactly once.
  - Pick one. Open the same tender again: it must not ask again, and it uses the same company.
  - Close the question without picking. The app must not choose silently.
- With account **B**, it should never ask.
- Run, Pause, Resume, Stop and Re-run the bid assistant.
- **After a bid is generated, all search filters must still work** (client complaint).
- **Clarification questions:**
  - Clicking a clarification must **not** switch company.
  - It must **not** take you back to Tender Search.
  - If a step needs confirmation, a clear prompt appears first.
- Add your own documents to the bid (upload a PDF, a DOCX, a big file, the wrong file type, and the same file twice).
- **Answer bank:** add, edit, delete and search answers. Assist inserts the right answer into the bid.
- Download or export the bid. The file opens, shows the right company name and logo, and has no placeholder text.

## 6. Pipeline / Dashboard

- Add tenders to the pipeline from search, from the detail panel and from the bid screen.
- Move cards between stages (drag, and the menu if there is one). Then refresh: the move is kept.
- **Company per card:** each card has a company picker. Change it and refresh: it is kept.
- **"N tracked tenders have no company set" bar:** choose a company and click Apply. All those cards update, and the bar disappears.
- **Date-change alerts:** a tender whose deadline changed many times shows one tidy line per change type ("changed N times"), with earlier changes folded. There must be no long "+11 more" list.
- Remove a card, and undo if offered.
- Expand pipeline view; check it on a phone.

## 7. History

- History lists past searches, analyses and bids.
- **Company filter:**
  - every company profile appears in the list;
  - the ▾ arrow is visible;
  - the counts on the pills change with the company chosen.
- Open an old item. It restores correctly, with the right company.
- Delete an item; clear the filter.

## 8. Saved searches and alerts

- Save a search; give it a name with special characters; save a duplicate name.
- Re-run a saved search; refresh its results; delete it.
- Turn the email alert on and off. **Send test email alert:** the email arrives, the links work, and the right company and filters are used.
- Email settings: add a recipient, add an invalid email, remove a recipient.
- Recent searches: they appear, and you can re-run and delete them.

## 9. Buyer intelligence

- Search for buyers by name, a partial name, and nonsense.
- Open a buyer: past contracts, spend and contacts.
- Tabs: Buyer map, Opportunity feed, Opportunity radar. Each loads, its filters work, and Clear works.
- The map pans and zooms, markers open details, and it works by touch on a phone.
- Buyer workspace page: every left-hand section (Dashboard, Buyers, Engagements, Radar, Watchlist, Planning, Funding, Settings) opens.

## 10. Supplier intelligence

- Supplier list and map: search, filter by location ("use my location"), Reset filter.
- Open a supplier: summary, Companies House data, group, contacts, similar awards, subcontractor candidates, BD playbook.
- Download supplier data; the file opens.
- Sync buttons (Contracts Finder, PCS, Sell2Wales), if the role allows: progress is shown, and running them twice does not duplicate data.

## 11. Planning leads

- Search an area by postcode, town, and "use my location". Switch List / Map view.
- Next / Previous pages; Clear.
- Open an application; **Find applicant**; **Track / Untrack**, then refresh to check it is kept.

## 12. Funding / Grants

- Search funding; open and close the filters; Clear.
- Set up a funding alert, turn it off, and delete it.
- The AI funding assist works and uses the selected company.

## 13. Watchlist

- Add a buyer, supplier and tender to the watchlist. Edit a note, remove items, and refresh to check they are kept.

## 14. Growth Studio / outreach (if enabled for the account)

- Each tab: Builder, Campaigns, Inbox, Calls, Social, Signals, Performance.
- Create a campaign and save a draft. Email outreach permissions must be asked before any email is sent.
- No message is sent without an explicit confirm step.

## 15. Policies and certification guides

- Generate a policy for the selected company; download it; check the company name.
- Open the certification guides.

## 16. Credits, billing and pricing

- The credits banner shows the right balance. A low-credit warning appears and can be dismissed.
- Starting a paid action with too few credits shows a clear message and a link to buy credits.
- Pricing modal: open and close it (X, button, Esc). Buy pack: use test or sandbox payment only, and **never a real card**.
- The billing page shows the plan and usage.

## 17. Team and roles

- Invite a member (valid email, invalid email, an email already invited); remove a member.
- A member sees only what their role allows. Admin pages are blocked for non-admins, even if the URL is typed directly.

## 18. Admin (admin account only)

- Admin page loads, and every admin tool runs or shows a clear status.
- A normal user who opens `/admin.html` is refused.

## 19. Cross-feature journeys (do these end to end)

1. **New user, first bid:** sign up → create company → search `roofing` in Kent within 50 miles → filter value £10k–£500k → open a tender → analyse → write bid → add to pipeline → check History.
2. **Multi-company switch:** with account A, search as Windows Etc → switch to Positive Contractors → confirm filters reset correctly and results refresh → open a bid → it asks which company → clarification → **still** Positive Contractors and still on the bid screen.
3. **Share and export:** search with all filters → copy link → open it in a new browser → same results → Export → every link opens the real tender.
4. **Alert loop:** save a search with an alert → send a test alert → click a link in the email → the app opens on that tender with the right filters.
5. **Phone only:** do journey 1 entirely on a 390-wide phone screen.

## 20. Non-functional checks

- **Speed:** time how long a full search takes and note anything over 30 seconds. The page must stay usable while a search runs.
- **Slow network:** DevTools → "Slow 3G". Loading indicators appear, and nothing freezes or double-submits.
- **Offline:** go offline mid-search and mid-save. A clear message appears, and work is not lost when you go back online.
- **Keyboard only:**
  - Tab through each main screen; the focus outline is visible;
  - Enter and Space press buttons;
  - Esc closes dialogs;
  - no keyboard trap.
- **Screen reader basics:** buttons and inputs have names; images have alt text.
- **Zoom** to 200%: everything still usable.
- **Dark or light theme** (if offered): text remains readable.
- **Security sanity:**
  - type `<script>alert(1)</script>` and `"><img src=x onerror=alert(1)>` into every text box (search, profile name, saved search name, notes). Nothing may pop up, and the text must show as plain text;
  - change IDs in URLs or API calls (another user's saved search, pipeline card or company). You must get "not found" or "not allowed", never their data.

---

## Known recent fixes to re-check specially (client re-test, December 2026)

Mark each as **Pass** or **Fail** in your summary:

- [ ] Min value £1,000 shows £1,000 tenders.
- [ ] Changing company clears the old company's filters and results.
- [ ] Clicking a clarification keeps the same company and stays on the bid screen.
- [ ] Filters still work after a bid is generated.
- [ ] Export list includes real links to the tenders.
- [ ] The full screen button sits next to Table/Cards, and Esc behaves correctly.
- [ ] Region-only notices: a name instead of a code, and a real distance or "Partly in range" instead of "about 35 mi".
- [ ] Clear all keeps the company.
- [ ] The search link restores counties, date, value, distance and company.
- [ ] "Which company is bidding?" is asked once, for multi-company accounts only.
- [ ] Pipeline cards: company picker and the "no company set" bar work.
- [ ] History: counts follow the company, all companies are listed, and the ▾ arrow is visible.
- [ ] One value figure with an incl./excl. VAT note.
- [ ] Keyword chips show "+N hidden".
- [ ] eTenders NI timeout shows Retry, and Retry works.
- [ ] "heating" does not score 100 on "Heat and Humidity".
- [ ] Date-change alerts are grouped ("changed N times"), with no "+11 more" list.
