# All screens: look and feel plan

30 December 2026. Based on every main screen of the local app, captured at desktop (1366 px) and phone (390 px) size, and on
the UX review of 28 December. Nothing here is built yet.

Designs: https://claude.ai/artifact/4qNUVTVg7dmuJoZ5RFeDSk (30 screens: 20 desktop pages, 8 phone screens, a dark version and
the shared style). Company setup has its own designs and plan: `ORGANISATION_SETUP_PLAN.md`.

## Recommendation

Fix the shared style and the page frame first, then move the screens over in groups. Most of what feels untidy is not one bad
screen. It is that each screen was styled on its own.

| Found in the app today | Count |
|---|---|
| Text sizes in the stylesheets | 35 |
| Different colours (six-digit codes) | 350 |
| Corner sizes | 22 |
| Rules forced with `!important` | about 1,670 |
| Page header styles | 4 (large on grey, large on white, small with a close button, Team's own) |
| Places to choose the company | 5 (top bar, search filter, Funding, Growth Studio, Answer bank) |

## What changes on every screen

1. **One page layout.** Title, one line of explanation, main button on the right, one filter row, then the content.
2. **One accent colour** for buttons and for whatever is selected. Today purple, green, navy and amber all do this job. Each user
   can still choose their own accent.
3. **The company is chosen once**, at the top of the menu. The top bar goes; messages, credits, account and help move into the
   menu. This gives every page about 50 px more height.
4. **List on the left, detail on the right** for tenders, buyers, planning and funding. Learn one and you know the rest.
5. **Fit in words first:** Good fit 86, Possible 71, Poor fit 42. Poor fit is grey. Red is kept for things that are late or missing.
6. **No rows of zeros.** Counters appear only when they say something.
7. **Every empty page gives one next step.**
8. **Six text sizes, one corner style, drawn icons instead of emoji.**

## Screen by screen

| Screen | Problem today | In the design |
|---|---|---|
| Today (new) | No home page; people land on an empty search | Carry on with your bid, what needs you, new tenders that fit, dates coming up |
| Find tenders | Two filter rows, two status rows and a table; about 5 tenders fit | One filter row, one status line, clear rows, and a preview with "Should you bid?" |
| Tender | Narrow side panel with four buttons competing | A full page: the answer first, then what the buyer wants, key dates and the buyer |
| Your bid | A company pop-up, six setup cards and a preview at once | A short checklist, then a list of questions marked Ready, Please check or Needs you |
| Pipeline | Five counters, mostly 0, push the board down; five narrow columns | One attention line, four wider columns; Won and Lost become Decided |
| Team | Opens on an empty "Shared pipeline" tab; six tabs | Opens on tasks and shared tenders; four tabs |
| Buyers | Search, eight type buttons, three tabs, three filters and five more buttons before any buyer | One filter row and a buyer panel with contract end dates and spending |
| Suppliers | Two filter rows and a table inside two boxes | One filter row, one table, bars to compare wins |
| Planning leads | Filters take the whole left side; the detail starts empty | The first scheme is open, with its planning stage shown |
| Funding | All four grants on the first view say "Check eligibility" | "You can apply", "Check first" or "Not for you", with the reasons |
| Growth Studio | Seven tabs and three "not connected" labels | Four tabs and one clear setup step |
| Answers | Fourteen topic buttons, most of them empty | Progress bar, topics at the side, status and owner for each answer |
| Companies | "0 documents, 0 answers" on each card | "Ready to bid" and what would help most |
| Documents | Four ways to add a file above an empty list | Expiry warning first, then the list with valid dates |
| History | Red Delete on every row | Open and Download; Delete moves under More |
| Connections | Long setup text and nested boxes | One row for each app, with one button |
| Settings | One long page; "Save changes" at the bottom | Sections at the side; changes save as they are made |
| Plan and credits | Large dark box with one number | Credits left, how many bids that is, and what they were used on |
| Messages | A pop-up over the page; each update is its own message, so one quote can fill the list; four controls on every message | A full page: list on the left, the message on the right, one main button; updates on the same quote are joined |
| Help and support | A separate blue "AIV Support Hub" pop-up that does not look like TenderFlow. The local test account got "Account Not Registered" and could not ask for help | One page in the app: a short form, your requests with replies, short guides and the tour |
| Phone | Five separate counter boxes; tabs wrap to three rows; no company shown | Cards, filters in a slide-up sheet, bid gaps answered one at a time |

Kept as they are, because the review found they build trust: progress for each portal, the check before a bid is written, credit
costs on buttons, and wording that says exactly what a delete removes.

## Not only a restyle

These parts need new data or new logic, so they cost more than they look:

| Part | What is needed |
|---|---|
| Today page | Most data exists (attention list, bid history, fit scores). Certificate expiry and "carry on" need joining to it |
| "Your evidence" for each scoring part | New: match the buyer's scoring to approved answers |
| "8 of 10 questions ready" | A stored status for each bid question |
| "Ready to bid" percentage | An agreed rule. It must list what is missing, not only show a number |
| "Asked for in 3 of your last 4 tenders" | New: count requirements across tenders already analysed |
| Answer owner, approval and review date | New fields, planned in phase 3 of the organisation plan |
| Joined messages | Group messages about the same quote request or tender. Today each one is stored on its own |
| Help page | Support runs in a separate system (the AIV support portal). TenderFlow can open it and receive reply notices, but it cannot yet list requests, send one or post a reply. The portal must offer those three, or its own window must take the TenderFlow style |
| Short guides | Someone has to write them. Leave the box out until they exist |
| Funding "You can apply" | Only when every rule could be checked. Otherwise "Check first" |

If one of these is not ready, leave that part off the screen. Never show a guess.

## Order of work

| Phase | What | Size | Done when |
|---|---|---|---|
| 1 | Shared style: colours, text sizes, corners, buttons, labels, empty, loading and error states | Medium | Every page uses the shared parts; light, dark and the user's accent all read well |
| 2 | Page frame: new menu, company switcher, no top bar, one page header, phone menu | Medium | Every page opens in the new frame and every old address still works |
| 3 | Find tenders, Tender, Your bid, Pipeline, Today | Large | A person can go from search to a downloaded bid on a computer and on a phone |
| 4 | Buyers, Suppliers, Planning, Funding, Growth Studio | Medium | All use the list and detail layout, or the shared table |
| 5 | Team, Answers, Companies, Documents, History, Connections, Settings, Plan and credits, Messages, Help | Medium | No page has its own header, filter or button style |
| 6 | Website and sign-in: home, plans and prices, sign in, create account, reset password | Medium | A new visitor can go from the home page to a new account on a computer and on a phone |

Phase 6 does not depend on phases 3 to 5, so it can come at any point.

Phases 1 and 2 improve every screen at once, so users see a difference early. Phase 5 should follow or join phase 3 of the
organisation plan, because Answers and Companies change in both.

**Phases 1 and 2 were built on 30 Dec 2026** (`web/new-look.css`, `web/new-look.js`), off by default. To see them, open the app
with `/?look=new`; "Go back to the old look" in the account menu, or `/?look=old`, turns them off. The choice is kept in that
browser. To turn them on for everyone, set `LOOK_DEFAULT` to `"new"` in `web/index.html`. Pages keep their own content and their
own company pickers until phases 3 to 5.

## Working safely

- Put the new look behind a switch, off by default. Turn it on for test accounts, then for everyone.
- Move one screen at a time. Do not rewrite the stylesheets in one go: 1,670 forced rules mean one change can break a page far
  from it. Delete a screen's old rules only after it has moved.
- Many screens are drawn twice, by plain scripts and by React, and must match. Change both, or finish moving a screen to React first.
- Each finished screen: run the project's tests, then compare it before and after at 1366, 768 and 390 px, light and dark, in
  English, French and Dutch.
- The single company switcher changes behaviour, not only looks. A saved search or an open bid must keep its own company.
- Keep every feature. Columns, table view, full screen, export, recent searches, portal choice and the awarded notices move into
  View, Saved searches or More filters.

## Website and sign-in

Designs: the private canvas "TenderFlow website and sign-in" (https://claude.ai/artifact/73jWCAA32f1vC5toe5KekF), 7 screens.

| Today | New |
|---|---|
| Teal, navy and an orange logo; the app is purple with a purple logo | One logo, one colour and one style from the website into the app |
| The main buttons on the home page are both "sign-in" | "Create a free account" is the main button; one "Sign in" at the top |
| Three home page sections cover similar ground, each with its own supplier and buyer switch | One switch at the top changes the page; three steps, then the rest of the workspace |
| No picture of what the app does | An example of real search results, marked as an example |
| Main menu links are missing on a phone | A menu button |
| Plans and prices has no website menu, and says "Back to app" to people who are signed out | Same header and footer as the home page |
| Separate supplier and buyer sign-in pages | One sign-in page. Supplier or buyer is asked once, when the account is created |

Two changes are more than looks:

- **Supplier or buyer** is saved only in the browser today (`tf_role`), so a buyer on a new computer lands on the supplier side. Save it
  on the account. Existing accounts have no saved choice: keep the browser's choice for them and save it at the next sign-in.
- **Reset password** tells anyone whether an email has an account. Show the same message for every address.

Keep: Google sign-in, "Keep me signed in", three languages, the live figures and latest awards, the company and privacy text, and the
old addresses (`/login.html#signup`, `/login.html#forgot`, `/pricing.html`). Build it behind the same `?look=new` switch.

## Not drawn

Admin, the buyer workspace, the supplier quote page, the "Add your own tender" steps,
map views, and the inside of Deep analysis and Questions to the buyer. They take the shared style in phases 1 and 2. AIV dashboard
stays in the menu for accounts that have it.

## Check first: support access

Before any redesign, check on the live site that every customer can open Support. "Account Not Registered" was seen with the local
test account, on the older support setup, so live may be fine. If a real customer can see it, fix that now: it stops people asking
for help. An unregistered person should still get a form or an email address.

How people open Support in the new menu: "Help and support" at the bottom of the menu, or More, then Help and support, on a phone.
It opens over the page they are on. With `SUPPORT_API_KEY` set, it is a panel inside TenderFlow and accounts are registered
automatically; without it, the portal's own window opens. Which one live uses has not been checked.

## Decisions needed

1. **Home page:** should people land on Today or on Find tenders? Recommended: Today, with Find tenders for brand new accounts.
2. **Top bar:** remove it as drawn, or keep a slim one? Recommended: remove it.
3. **Menu names:** "Buyers" and "Suppliers" in place of "Buyer intelligence" and "Supplier intelligence"? Recommended: yes.
