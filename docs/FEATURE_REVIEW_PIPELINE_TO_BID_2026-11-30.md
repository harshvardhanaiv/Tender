# Feature review: pipeline, teams, integrations, summary, clarifications, bid response, bid plan, detailed analysis (30 Nov 2026)

Based on reading the code for each feature, plus one live reproduction on the dev database (marked **[reproduced]**). Findings marked **[code]** come from reading the code only. Nothing here has been changed yet.

## Summary: what to fix first

| # | Finding | Feature | Severity |
|---|---|---|---|
| 1 | Moving a tender's stage erases its saved notes **[reproduced]** | Pipeline | High: silent data loss |
| 2 | A user-supplied `detail_url` is fetched by the server with no address check (server-side request forgery) **[code]** | Bid plan, summary, proposal | High: security |
| 3 | Technical scope is dropped from summaries when the notice has no description **[code]** | Tender summary | Medium: wrong output |
| 4 | If every AI agent fails, a fallback summary is returned as success, charged and cached **[code]** | Tender summary | Medium: money and trust |
| 5 | The same "read the tender" AI step runs separately for plan, draft and deep analysis | Plan, proposal, deep | Medium: cost and speed |
| 6 | Deep-analysis jobs live in server memory and have no rate limit **[code]** | Detailed analysis | Medium |
| 7 | No tests for pipeline API, clarifications, summary, deep analysis or the proposal route | All | Medium: regression risk |

---

## 1. Pipeline

**What it does.** Per-user list with five stages (watching, bidding, submitted, won, lost), notes, fit score, board view with stage menu, a "Track" button in search, de-duplication of the same notice saved under two keys.

**Bugs and gaps**
- **Notes are erased on a stage move [reproduced].** The stage menu and Track button call `trackTender`, which POSTs the whole item without `notes`. The server upsert sets `notes = EXCLUDED.notes`, which is empty. Test: notes "my important notes", then move to Bidding, and notes became empty. The screen keeps the notes in memory, so the loss shows only after a reload.
  - Fix: on conflict, keep existing notes when the body has none (`notes = COALESCE(NULLIF(EXCLUDED.notes,''), pipeline.notes)`), and make stage moves use the PATCH route. Also stop the same upsert resetting stage to "watching" when a search row is re-tracked.
- **PATCH of a missing key returns ok [code].** Always `{"ok": true}`, so a failed save looks like a success.
- **Deadlines are text [code].** `submission_deadline` is stored as the portal's string, so there is no sorting by date, no overdue state, no reminders. (An "Expired" stage was an open defect in the 13 Oct retest.)
- **No history [code].** No record of when a tender moved stage or who moved it, so no win-rate or time-in-stage reporting.
- **No won/lost reason, value won, or contract dates.** Needed for the intelligence the product claims to offer.
- **No limits [code].** Notes have no length cap; the list has no paging.
- **No pipeline API tests** (only `pipeline_fit_test.js`).

**Improvements**
1. Fix the notes bug now (small change, high value) and add a regression test.
2. Parse the deadline into a real date column at save time (the integrations code already has `parse_deadline`).
3. Add a `pipeline_events` table (key, from, to, when) and show a timeline per tender.
4. Reminders: email or in-app at 7, 3 and 1 days before the deadline for items in Watching or Bidding.
5. On Won/Lost, ask for the reason and value; feed the answers into fit scoring.
6. Bulk actions (move, delete, export) and a "closing this week" smart view.

---

## 2. Teams (built 26 Nov, new)

**What it does.** One team per user, roles (owner/admin/member/viewer), shared copies of pipeline items, stage and assignee, comments, tasks with due dates.

**Gaps**
- Shared items are **snapshots**: later deadline or stage changes in the owner's pipeline do not reach the team copy.
- No notifications (assignment, comment, due task). Without them a team page is checked rarely.
- Members must already have an account; no invite link or email invite.
- Not tied to a plan: anyone can create a team, so the Teams plan has no teeth.
- Comments are plain text: no mentions, no edit/delete, no attachments.
- Team stage moves have no history, and there is no activity feed.
- Browser testing covered only create, add task, delete; role-specific screens were tested only by API tests.

**Improvements**
1. Notifications: in-app badge plus a daily digest email (assigned to you, due this week, new comments).
2. Invite by email link that signs the person up and joins the team.
3. A "sync from pipeline" option so a shared tender updates when the original changes, or make the team copy the single source once shared.
4. Gate team creation and seat limits on the Teams plan.
5. Mentions (`@name`), edit and delete for your own comments, and a per-tender activity feed.
6. Let a team share bid documents and the answer bank, which is where teams actually collaborate.

---

## 3. Integrations (built 26 Nov, new)

**What it does.** Calendar subscription link (ICS), CSV export laid out for HubSpot, Salesforce and Pipedrive, and a generic webhook (https only, public addresses only, no redirects).

**Gaps**
- The calendar covers the **personal** pipeline only, not the team's.
- The webhook check resolves the name once, then the request resolves it again, so a hostile DNS answer could slip through (needs IP pinning).
- Webhook is manual ("Send my pipeline"); there is no automatic push when a tender changes stage or is won.
- No retry, signature header or delivery log on the webhook, so receivers cannot verify the sender and failures are invisible.
- CSV and webhook are one-way. No CRM sign-in, no two-way sync.
- The calendar link is a bearer link. Anyone with it sees tender titles and deadlines.

**Improvements**
1. Automatic webhooks on events (added, stage change, won) with an HMAC signature header, retries, and a "last 20 deliveries" panel.
2. Team calendar feed alongside the personal one.
3. Pin the resolved IP for the webhook request.
4. Zapier/Make-ready sample payloads in the panel.
5. Later: native HubSpot and Google Calendar connections.

---

## 4. Tender summary (`/api/summary`)

**What it does.** Reads the notice and up to 120k characters of tender documents, runs four AI "agents" in parallel (executive, technical, compliance, commercial), merges them, caches the result per user and tender, and lists it in History. Costs credits.

**Bugs and gaps**
- **Scope dropped when the notice has no description [code].** The line `tech_part.get("scope_of_work") or [description[:250]] if description else ["Refer to tender documentation..."]` binds as `(A or B) if description else C`. With an empty description, the AI's technical scope is thrown away and replaced by the placeholder, even when the documents were read well. Many portal notices have a short or empty description, so this is common.
- **Silent total failure [code].** Each agent's error is caught and returns `{}`. If all four fail (AI outage, bad key), the code builds a summary from the notice description, returns `ok: true`, saves it to History and the cache, and the credits are spent. The user sees a thin summary that looks normal and is then served from cache next time.
- **No source references [code].** Items are not tied to a document or page, so a user cannot check "mandatory insurance £5m" against the source.
- **Cache is per user [code].** Two users summarising the same notice each pay for it.
- `username` defaults to `"admin"` if the session is missing; the auth gate should make that unreachable, but a default account name should never exist.
- No tests.

**Improvements**
1. Fix the precedence bug (one line) and add a test for an empty description.
2. If fewer than two agents return content, return an error (5xx) so the existing refund runs, and do not cache.
3. Ask the model for a short quote and document name per key requirement, and show "source" links.
4. Share a document-level cache across users keyed by tender and document hash (the summary text itself can stay per user because of the profile and language).
5. A "what changed since you last read it" note when a notice is amended.

---

## 5. Clarifications

**What it does.** Two parts: (a) an AI clarification analysis (`/api/analyse`, `btnAnalyse`) that finds ambiguities and suggests questions; (b) a tracker (`deep_clarifications`) where the user records questions asked, answers received, whether an answer changes a requirement, and whether they acknowledged it. Changes feed into the bid draft (`clarifications_block`, `uncited_clarification_changes`) and a Word download exists.

**Gaps**
- The clarification **deadline** is held in the notice, but the tracker does not show a countdown or warn when the window is about to close (the closed-window logic exists in the bid decision code, not in this screen).
- Answers are typed in by hand. The buyer's published Q&A, where the portal has it, is not imported.
- Tracker is personal: a team cannot share the question log, though the team workspace now exists.
- No duplicate check: the same question can be added repeatedly; no cap per tender or per user.
- Questions asked on the portal and in the tool can drift apart; no "sent on portal" marker with a date.
- No tests.

**Improvements**
1. Countdown to the clarification deadline on the tender and in the tracker; a reminder 2 days before.
2. Import published buyer answers where the portal exposes them, and flag the ones that change scope.
3. Share the tracker with the team and show it in the shared tender view.
4. Status `drafted / sent / answered / no reply`, with the date sent.
5. "Draft the question" from an ambiguity, with word limits and a polite template, plus a duplicate warning.
6. When an answer changes a requirement, mark the affected draft sections as "needs review".

---

## 6. Bid response (`/api/proposal` and related)

**What it does.** The largest feature: streams a full draft through several AI stages (read the tender, checklist, question extraction, writing each answer from the answer bank and company data, pricing, Gantt/methodology, covering letter), with readiness checks, section regeneration, price application, sign-off, style learning and download. Refunds credits if nothing is delivered.

**Strengths.** Credits are refunded on failure, there are many guardrails (closed window, lots, pre-market notices, superseded deadlines), and 20+ test files cover releases 4 to 7 and style.

**Gaps**
- **One 1,200-line function in `server.py`** (generator inside a route). It is hard to test, to time out cleanly, or to retry from the middle.
- **No resume.** If the stream drops after stage 4, the whole job restarts; the user waits again.
- **No rate limit** on `/api/proposal` or `/api/summary`; only credits limit use. A buggy client loop costs the user credits and the platform AI spend.
- **Server-side fetch of a client-supplied `detail_url` [code]** (see section 8).
- Benchmarks for release 7 and some fix-plan items were not run, so quality is not measured over time.
- Citations: the draft cites tender sections, but a reviewer cannot click from a claim to the source paragraph.
- Quality loop: sign-off exists, but nothing records which edits users make to the draft (the best data for improving prompts).

**Improvements**
1. Break the route into stages that save their result (stage 1 analysis, checklist, answers, finishing) so a retry resumes. This also makes each stage testable.
2. Add `@rate_limit` to proposal and summary (for example 20 an hour).
3. Keep a small benchmark set (3 real tenders) and score each release on it.
4. Store the user's edits per section as a diff, and use them for style learning and prompt fixes.
5. Click-through citations from answer text to the document and page.
6. A "compliance matrix" export (requirement, where answered, status) for reviewers.

---

## 7. Bid plan (`/api/bid-plan`)

**What it does.** One read of the tender documents gives a plan: how to bid, files to prepare, what each must meet, dates and warnings. No credits, 15 an hour per user, cached 6 hours.

**Gaps**
- **Cache is in server memory [code].** Lost at each restart and not shared by workers; the first user after a deploy pays the full wait.
- **It does the same "read the tender" AI step as the draft** (stage 1) but does not store it where the draft can reuse it. Plan, draft and deep analysis each re-read and re-pay for the same documents.
- **Synchronous, slow [code].** Up to 15 documents fetched one after another with 15 s timeouts, then an AI call of up to 6,000 tokens, all inside one HTTP request. A slow portal can run into proxy time-outs.
- Dates in the plan do not become pipeline reminders or calendar entries automatically.
- Server-side fetch of the client-supplied `detail_url` (section 8).
- Plan and checklist progress are not shared with a team.

**Improvements**
1. Store stage 1 results in the database, keyed by tender and a hash of the documents, and have plan, proposal and deep analysis read from it. This is the biggest single cost and speed win in the bidding area.
2. Run the plan as a background job with progress (the deep-analysis job pattern), and fetch documents in parallel with a total time budget.
3. "Add all key dates to my calendar and pipeline" button from the plan.
4. Turn the plan's file list into a checklist with owners (uses Team tasks).

---

## 8. Detailed analysis (deep scrape, form answers, checklist)

**What it does.** Crawls the notice and its sub-pages, extracts documents, builds a briefing, can fill buyer forms (form answers, prefill), keeps a saved checklist and saved forms. Progress is polled by job id.

**Gaps**
- **Jobs held in memory [code].** `_DEEP_JOBS` is a dictionary in one process: restart loses running jobs, a second worker could not see them, and a user whose request lands on another process gets "job not found". Jobs older than 30 minutes are dropped.
- **No limit on starts [code].** `/api/tender-deep-start` has no rate limit and starts a new thread per call, so repeated calls can pile up crawls (each does many outbound requests).
- **The status route does not check who owns the job [code].** The id is 16 random hex characters, which is hard to guess, but a user-scoped check is cheap.
- **Server-side request forgery [code].** `list_non_etenders_documents` (used by bid plan, summary and proposal) takes `detail_url` from the request body and calls `requests.get` on it, then follows linked document URLs. There is no check that the address belongs to a known portal or that it is a public address. A signed-in user could make the server request internal addresses (database host, cloud metadata) and read back anything that ends up in the AI output. Fix: ignore the client's URL and use the stored `detail_url` for the tender, or allow only hosts that match the portal's configured root, and reuse the public-address check already written for the webhook.
- No tests for the deep routes.

**Improvements**
1. Store job state in the database (or a table with job id, user, status, steps) so it survives restarts, then add per-user limits (for example 3 running, 20 an hour).
2. Close the request-forgery hole as above, with a test that private addresses are refused.
3. Reuse the saved stage 1 analysis (section 7).
4. Show a "documents read / not read and why" list so users know what the analysis did not see (scanned PDFs, password-protected zips, login-gated portals).
5. Add a quality note: where text was OCR'd or truncated (`max_chars` limits) the output should say so.

---

## Suggested order of work

1. **This week (small, safe):** notes bug, summary precedence bug, summary failure handling, rate limits on summary/proposal/deep-start, close the `detail_url` hole. Each is a few lines plus a test.
2. **Next:** shared stage 1 cache (cost, speed), deep jobs in the database, bid plan as a background job.
3. **Then:** pipeline dates, reminders, history; team notifications and invites; automatic webhooks; clarification countdown and sharing.
4. **Later:** split the proposal route into resumable stages; click-through citations; native CRM and calendar connections.

## What was not checked
- Live behaviour of AI outputs (quality of summaries, plans and drafts) was not re-run in this review.
- Only the pipeline notes bug was reproduced; the others are from reading code.
- Browser testing of role-specific team screens and a real webhook delivery have not been done.
