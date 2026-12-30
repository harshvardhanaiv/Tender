# Organisation setup: plan

30 December 2026. Based on a review of bloom.services and cimple.uk, three further references, and the TenderFlow code at
8a85ce6.
Nothing here is built yet. Screens: https://claude.ai/artifact/MnZzNZnZgNmNVjEWqqTT9t

## Recommendation

Make the organisation a shared record, and put one guided setup in front of it. Today a company profile, its documents
and its standard answers belong to one login. A colleague who joins the same team cannot use them. Both reviewed sites
have the company sign up once and its people join it.

Build it by extending the existing `teams` table, not by adding a second "organisation" idea beside teams. Teams already
have an owner, roles, email invites and an activity log.

## What was reviewed

- **Bloom**: the public pages, the supplier and buyer registration forms, and the user guide list.
- **Cimple**: the home page, the first sign-up screen, and the help articles on organisations, roles, profiles and matching.
- **Find a Tender, Constructionline and Loopio**: public guides, checklists and help articles.
- **Not seen**: the screens behind sign-in on any of these sites. No accounts were created. Bloom's full registration runs on a
  separate system (BravoSolution).

## What to take from each site

| Idea | Seen on | TenderFlow today | Decision |
|---|---|---|---|
| Search for the company before creating it | Cimple | Companies House and CRO lookup fills the form, but does not check for an existing customer | Add |
| Ask to join, and an administrator approves | Cimple | Invites only, sent by an administrator | Add |
| CPV and area codes chosen at setup, used for matching | Cimple | A broad business sector, one area code box, no CPV | Add, as plain categories |
| Invite colleagues as the last setup step | Cimple | Separate Team page | Add |
| Company questionnaire stored once and reused | Cimple | Answer bank, with no fixed list to complete | Add, adapted (see below) |
| Case studies on the profile | Cimple | Only as answer bank text | Add in phase 3 |
| Three simple roles | Cimple | Finer roles and permissions already exist | Keep ours |
| Short first form, full details later, with the steps shown | Bloom | Four-step pop-up with many required fields | Add |
| Insurance documents collected during registration | Bloom | Uploads and expiry reminders exist, but are not part of setup | Add |
| Plain service categories (20 of them) | Bloom | Industry sector codes | Add our own list |
| Staff approve each supplier | Bloom | None | Skip: we do not run a framework |
| Company page visible to other organisations | Cimple | None | Skip for now: privacy risk, and no buyer audience for it yet |

## Added from three more references

| Idea | Seen on | In the design |
|---|---|---|
| Ask which register the organisation is on, then its number; fill in name and address; ask for a shared team email | [Find a Tender](https://www.gov.uk/government/publications/procurement-act-2023-short-guides/suppliers-how-to-register-your-organisation-and-first-administrator-on-find-a-tender-in-three-easy-steps-html) | Setup steps 1 and 2 |
| Agree who the first administrator is, and have the information ready | Find a Tender, [Constructionline](https://www.constructionline.co.uk/wp-content/uploads/2026/10/CL-Gold-Platinum-Supplier-Checklist-Guide-Sept-2026.pdf) | "Before you start" page |
| Enter each insurance separately, and make the figures match the certificate | Constructionline | Setup step 4 |
| Give each saved answer an owner and a review date, with reminders | [Loopio](https://loopio.com/faq/) | Standard answers |

Do not copy any site's look, wording or artwork. The screens use TenderFlow's own colours and type.

## Do not copy Cimple's questionnaire as it is

Under the Procurement Act 2023, UK suppliers register on Find a Tender (the central digital platform), store their core
information there and give the buyer a share code or file. Buyers must not ask separately for information that belongs there
([GOV.UK guidance](https://www.gov.uk/government/publications/procurement-act-2023-guidance-documents-procure-phase/guidance-central-digital-platform-and-publication-of-information-html)).
A search of the code found no field or guide for this. So:

- Store the government supplier ID on the organisation.
- Store the share code on each bid, not on the organisation.
- Keep our standard answers for what buyers still ask themselves: insurance, health and safety, quality, social value.

## Screens

1. **Setup steps** (clickable): what to have ready, find the organisation, check the details, services and areas, documents, invite colleagues.
   Documents and invites can be skipped. The other route is "Ask to join".
2. **Organisation overview**: what is ready, what is missing, what runs out soon.
3. **Standard answers**: grouped questions with an approval state. Each has an owner
   and a review date. Missing figures stay marked as missing.
4. **People**: join requests, members and roles, and what stays private.

## Phases

### Phase 1: new setup, no change to sharing (medium)

- Replace the first-run pop-up with the full-page steps. Keep the current pop-up for editing until phase 2.
- Reuse the Companies House, CRO, address and document-date endpoints in `profiles_bp.py`.
- Start with a "Before you start" page. Offer Companies House, CRO, the charity register and "not registered". The app
  already imports the Charity Commission register, which covers England and Wales only. Scottish and Northern Irish
  charities enter details by hand at first.
- For each insurance, store type, cover amount, policy number and expiry. Expiry dates are already read from files; the
  cover amount and policy number need a new reader. When the file cannot be read, ask the person to confirm the figure
  and do not call it a match. When they differ, bids leave that cover out until it is corrected.
- Save after each step in the profile's `meta_json`. The save endpoint currently requires `profile_text`, so it needs a
  draft state. Drafts must be left out of fit scoring and bids.
- Add categories, CPV codes and areas to `meta_json`, and offer a saved search from them.
- Show documents and the government supplier ID as setup items.

Done when: a new user goes from sign-up to a scored search without typing their registered address, and can leave and resume.

### Phase 2: shared organisation (large, highest risk)

- Add registration country and number, website domain and verified state to `teams`.
- Add a nullable `team_id` to company profiles, profile documents, answers and key people. Empty means private, as now.
- Put the access rule in one helper, then move every query to it. `company_profiles` alone is used in 74 places across
  17 files, and the profile endpoints read it by username.
- Add permissions: view, edit and approve company information.
- Existing users choose which profile to share. Never merge or share automatically.
- Put it behind a switch, as was done with `TEAM_ROLES`.

Done when: a colleague can bid with the shared profile, a person who leaves loses access at once, and tests prove that
one organisation cannot read another's data.

### Phase 3: join requests, standard answers, case studies (medium)

- Join requests with approve, decline and 7-day expiry, recorded in the activity log.
- A fixed question list on top of the answer bank, with draft, waiting and approved states.
- Add owner, approver, approval date and review date to `answer_bank`, which has none of these today. An answer built from
  a certificate falls due when the certificate runs out.
- Remind the owner before the review date. "Still correct" sets the next date. An overdue answer can still be used in a
  bid, but the bid shows a warning. When an owner leaves, their answers pass to an administrator.
- Case studies: client, value, dates, contact, outcome, and whether the client agreed to be named.
- Bids use approved answers first.

### Phase 4: overview page (small)

- The overview screen, replacing the "Get started" card and the company profiles list for people in an organisation.

## Rules that must hold

- **A company number is public, so it proves nothing.** The first person to register a company must not be able to block or
  impersonate it. Mark an organisation verified only when a confirmed work email matches the company's website domain, or an
  administrator checks it. Give the real company a way to dispute a claim.
- **The website cannot be the only evidence**, because the user types it. Compare it with a source we did not get from them.
- **Free email domains** (such as Gmail) never count as a match.
- **"Already on TenderFlow" reveals that a company is a customer.** Show it only to signed-in users on an exact company
  number, limit how often it can be checked, and never show names or emails.
- **Approval is always by a person.** A matching email helps the administrator decide. It does not grant access.
- Credits, saved searches and mailboxes stay personal.

## Decisions needed

1. **Can one person belong to several organisations?** Today the database allows one team per person. Bid consultants need
   more. Find a Tender lets one person register several. Recommendation: keep one for phase 2, and let consultants keep private profiles as now.
2. **Who pays?** Credits are personal. Recommendation: leave this alone until sharing works.
3. **Do buyers use the same setup?** Recommendation: suppliers first. Buyers already have a work email check in the buyer
   workspace.
