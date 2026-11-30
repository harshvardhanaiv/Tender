# AI output quality review, 30 Nov 2026

Method: each AI feature was run through the real route (Flask test client, DeepSeek `deepseek-chat`, the same prompts and credit
rules as production) with a synthetic bidder profile ("Northgate Build & Digital", Leeds construction + software SME) against
real stored tenders: a Welsh NHS social-prescribing platform notice, a Grade II listed M&E works tender (Contracts Finder),
and an NHS Wales mortuary works ITT. Tender documents were not fetched for summary / fit / bid plan (description only), so
document-grounded quality is not covered for those three. Supplier features ran on real suppliers (Deloitte, Right at Home
Sefton, Creative Support). Test rows were removed afterwards.

Not run (read from code only): deep analysis (`/api/tender-deep-ai`, form answers), enrich-proposal, company-profile
generate / DUNS / experience / contacts enrichment, buyer insight (Market Radar).

## Scorecard

| Feature | Quality | Verdict |
|---|---|---|
| Fit score `/api/fit-score` | 7/10 | Sensible bands, concrete reasons, actionable suggestions. Some noise gaps ("Welsh not required here", "Leeds is distant"). |
| Tender summary `/api/summary` | 7/10 | Faithful to the notice. Pads scope with restated verbs; eligibility mixes technical duties with eligibility; a template phrase leaks (see S2). |
| Bid plan `/api/bid-plan` | 5/10 on description only | Honest ("not stated") but thin without documents; ambiguity warnings are noisy (see B1). |
| Draft bid `/api/proposal` | 8/10 | Best feature. Honest placeholders, no invented claims, caught conflicting deadlines, said "no-bid". Four real defects (P1-P4). |
| Methodology `/api/generate-methodology` | n/a | Correct refusal for a questionnaire-style tender. |
| Clarification questions `/api/analyse` | 7/10 | Good, specific questions; generic checklist ("Not clear" x11) adds nothing. |
| Answer bank generate | 3/10 | Invents facts. Most serious finding (A1). |
| Supplier summary `/api/suppliers/<id>/summary` | 6/10 | Numbers grounded; narrative speculates and contradicts its own bullets (SS1-SS3). |
| BD playbook | 5/10 | Well structured, labels inferences, but pitches services the seller does not offer (BD1). |
| Buyer insight (Market Radar) | not run | Design is the model for the rest: numbers checked against the data before showing. |

## Findings, most serious first

**A1. Answer bank invents evidence (high).** Asked for a social-value answer using only the profile (a £420k school extension),
the output stated "70% of the workforce living within 15 miles", "two paid work-experience placements", "one apprentice",
"donated surplus materials", monthly KPI reporting. The health-and-safety answer added "SMSTS and CSCS certification",
"weekly recorded safety walks" and "without enforcement action". None is in the profile. Users will paste these into bids.
The draft bid pipeline does not do this, so the rules exist; the answer bank just does not use them.

**P1. Cover letter greeting is corrupted.** "Dear Victoria Moore (contact name on notice); tenders to be submitted by email to," -
the addressee field holds a sentence and is cut at the first dot of the email address.

**P2. Bid decision text is cut mid-sentence** ("...accreditations (e.g. The submission deadline..."). The same truncated text
is copied into the writer note.

**P3. Draft is written for a closed, no-bid tender.** All four stages ran (full credit cost) although the deadline had passed and
the verdict was "No-bid, fit 0". The pipeline knew both before drafting.

**P4. Two answers repeat a paragraph** (the QA step flagged it, but the draft was still returned unchanged).

**X1. Two scores disagree.** Same tender, same profile: fit score 38 "weak" versus bid decision "fit 0, no-bid". Users will see
both. They should come from one assessment or be explained.

**D1. Stored deadline disagrees with the notice.** Stored 31/08/2026; the notice page says 13/09/2026 12pm (edited later). The
draft caught it; search results and the pipeline still show the old date.

**BD1. Playbook sells services the user does not offer.** When the user has not entered services, `_resolve_seller_services`
(`suppliers_bp.py:2175-2190`) falls back to a hard-coded list from an internal company (surge support, PMO, cloud, staffing,
cyber). Result: a construction and software firm wrote emails offering "PMO assurance and specialist staffing". It also
quotes "41 framework appointments / 78 direct wins" and calls the supplier an SME with an unclassified registry record.

**SS1-SS3. Supplier summary.** Bullet says "5 direct contract awards", same record says 0% direct. The narrative says "Fast Track,
likely a simplified or emergency process" - a guess presented as analysis. "Reg #GB-FTS-1488" is a Find a Tender id, not a
Companies House number. Deloitte's "62% direct award" rate counts awards with no stated route as non-competitive.

**S1. Summary scope padding.** The scope list restates one requirement as five "Enhance ..." lines. **S2.** Eligibility for a
works tender included "Required accreditations (ISO 27001, Cyber Essentials) not specified" - those names are not in the tender;
they come from the prompt's example text. **S3.** The authority shown is the notice publisher, while the text names the real buyer.

**B1. Bid plan warnings** include "estimated value in EUR or GBP?" because the field is named `estimated_value_eur` and sent as
is. The currency should be passed explicitly.

**G1. Provider.** Everything runs on DeepSeek by default; BYO keys exist. No evidence in the code of a quality comparison.

## Improvements

1. **One grounding rule for every generator** (do first). Reuse the draft pipeline's rule: facts about the bidder only from the
   profile / uploaded evidence, otherwise `[NEEDS INPUT: ...]`. Apply it to answer bank, enrich-proposal and playbook emails.
   Add a post-check like Market Radar's `numbers_are_grounded`: any number, percentage or named certification in the output must
   appear in the profile or source text, else flag or remove it. Show unverified claims in amber in the editor.
2. **Gate drafting.** Before stage 1, if the tender is closed or the fit/decision says no-bid, stop and ask "Draft anyway?"
   (no charge until they confirm).
3. **One assessment, shown once.** Compute fit and bid decision from a single call (or feed the fit result into the decision) and
   show one score.
4. **Fix the text bugs** P1, P2, P4: addressee parsing, truncation of the decision summary (raise the limit or cut at a sentence),
   duplicate-paragraph removal before returning.
5. **Playbook:** never use the internal fallback services for a real user; ask them to enter services, or derive them from their
   company profile. Mark any figure not in the supplier record as unverified.
6. **Supplier summary:** generate the narrative from the computed metrics only, forbid causal guesses ("likely emergency"),
   and fix the direct-award wording and the registration-number label.
7. **Summary prompt:** remove the example accreditations from the eligibility template, split "eligibility" from "technical
   requirements", cap scope at ~8 deduplicated items, name the real buyer.
8. **Pass the currency** (GBP/EUR) with the value to every prompt.
9. **Quality harness.** Turn this review into a repeatable test: 10 fixed tenders x 5 features, automatic checks (invented numbers,
   placeholders present, no truncation, no duplicate paragraphs, deadline equals notice), run before each release and when the
   model or prompt changes. Keep results so a provider switch (DeepSeek to Claude or other) can be compared on the same set.
10. **Evidence on screen.** For summary, fit and plan show "based on: description only / 3 documents read", so a thin input is
    visible and the user can upload documents.
11. **Refresh deadlines** from the notice page when a tender is opened, and show "deadline changed" if it differs.
12. **Cost control.** Cache the stage-1 document read once per tender and share it between summary, bid plan and draft (already on
    the earlier review list).
