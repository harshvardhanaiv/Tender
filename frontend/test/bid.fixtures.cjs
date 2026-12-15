// Made-up bid responses for the tests (no real tender or company): drafts covering every branch of the Bid response
// result (the four stages, the notices above the draft, the side panel of placeholders, the advice cards).
const evil = `<img src=x onerror="alert(1)">'&"`;

const FULL = {
  deadline_display: "20 January 2027 12:00 (UK time)",
  needs_financial_upload: true,
  writer_note: "Two answers are short.\nCheck the price table.",
  dissection: {
    tender_title: "Window replacement, 40 homes", tender_reference: "REF-0001", contracting_authority: "Example Borough Council",
    procurement_type: "Open", contract_value: { estimated: "£1,200,000", currency: "GBP" }, contract_duration: "24 months",
    separate_technical_commercial: true,
    scope_of_work: { summary: "Replace windows in 40 homes.", key_deliverables: ["Survey", "Install", "Handover"] },
    evaluation_criteria: [{ criterion: "Quality", weighting_percent: 60, type: "Technical" }, { criterion: "Price", weighting_percent: 0, type: "" }],
    ambiguities_detected: [{ section: "Spec 2.1", issue: "Two U-values are given." }],
    forms_to_sign: [{ form_name: "Form of Tender", reference: "App A", who_must_sign: "A director" }, { form_name: "Declaration", who_must_sign: "Anyone" }],
    certificates_required: [{ certificate: "ISO 9001", mandatory_or_scored: "Mandatory", minimum_level: "Certified" }, { certificate: "FENSA", mandatory_or_scored: "Scored" }],
    insurance_requirements: [{ type: "Public liability", minimum_value: "£5m" }],
    financial_requirements: [{ requirement: "Turnover over £2m", evidence: "Accounts" }],
    references_required: { number_required: 3, type: "Social housing", recency_requirement: "3 years" },
  },
  checklist: {
    checklist_summary: { total_items: 3, mandatory_items: 2, items_needing_signature: 1, estimated_effort: "2 days" },
    checklist_items: [
      { id: 1, category: "Forms", item_name: "Form of Tender", action_required: "Sign and upload", status_flag: "MANDATORY", tender_reference: "App A", notes: "Wet signature" },
      { id: 2, category: "Forms", item_name: "Declaration", action_required: "Sign", status_flag: "Needs sign-off" },
      { id: 3, category: "Evidence", item_name: "Case study", action_required: "Write one", status_flag: "Scored" },
    ],
  },
  bid_response: {
    cover_letter: { content: "Dear Sir or Madam,\n\n## Our offer\nWe are **pleased** to bid. [NEEDS INPUT: director name]\n\nYours, [CONFIRM: Jane Example - from a past bid]" },
    executive_summary: { content: "We fit *well*. [PLACEHOLDER: years trading]" },
    understanding_of_requirements: { content: "### Scope\nForty homes." },
    itt_question_responses: [
      { question_number: "1", question_text: "Describe your approach.", response: "Our approach is careful and quick.", word_limit: 5 },
      { question_number: "2a", question_text: "Social value?", response: "Local jobs. [CONFIRM: 4 apprentices]", word_limit: 500 },
      { question_number: "3", question_text: "Quality?", response: "ISO 9001 since 2010.", budget_words: 700 },
      { question_number: "4", question_text: "Empty?", response: "" },
    ],
    technical_methodology: { content: "1. Survey\n2. Install" },
    social_value: { content: "Apprentices and a community day." },
    pricing_notes: { content: "| Item | Price |\n|---|---|\n| Window | [NEEDS INPUT: unit price] |\n" },
    all_placeholders: [
      { placeholder_text: "[PLACEHOLDER: years trading]", what_bidder_must_provide: "Years trading", location: "Executive summary" },
      { placeholder_text: "[NEEDS INPUT: director name]", location: "Cover letter" },
    ],
  },
  clarifications: {
    strategic_notes: "Ask about access first.",
    questions: [
      { id: 1, priority: "critical", category: "Access", question: "Can we work weekends?", reason_for_asking: "Speed", impact_if_not_clarified: "Delay", ambiguity_source: "Spec 4" },
      { id: 2, priority: "High", category: "Price", question: "Is VAT included?", reason_for_asking: "Clarity", impact_if_not_clarified: "Wrong price" },
      { id: 3, priority: "low", category: "Other", question: "Parking?", reason_for_asking: "", impact_if_not_clarified: "" },
    ],
  },
  qa_report: { issues: [
    { severity: "P0", section: "Question 1", detail: "Over the word limit." },
    { severity: "P1", section: "Cover letter", detail: "No signatory." },
    { severity: "P2", section: "Style", detail: "Long sentences." },
    { severity: "P0", check: "company", section: "Draft", detail: "Another company's name: Other Ltd." },
  ] },
  company_mixups: ["Other Ltd"],
  docs_unreadable: ["scan.pdf"], docs_cut: ["big.pdf", "huge.pdf"], tender_closed: true, effective_deadline: "1 Dec 2026",
  bid_decision: { verdict: "No-bid", fit_score: 38, summary: "Weak on evidence.", capability_gaps: ["FENSA", "Turnover", "Case studies", "Insurance"],
    mandatory: [{ requirement: "ISO 9001", status: "missing", note: "No certificate" }, { requirement: "Insurance", status: "met" }],
    criteria: [{ criterion: "Quality", weight: 60, rating: "partial", evidence: "Some" }], partner_for: ["Glazing"] },
  stage_warnings: [{ detail: "Selection stage has passed." }],
  key_people: { filled: [{ requirement: "Site manager", person: "Sam Example", role: "Manager" }], missing: ["CSCS card"],
    expired: [{ person: "Pat Example", qualification: "SMSTS", expires: "2026-01-01", status: "expired" }], people: [{ name: "Sam Example", has_cv: false }] },
  bid_company: "Example Builders Ltd",
};

const SMALL = {
  dissection: { evaluation_criteria: [{ criterion: "Quality" }] },
  checklist: { checklist_items: [] },
  bid_response: { executive_summary: { content: "Short." }, itt_question_responses: [] },
  clarifications: { strategic_notes: "Nothing to ask." },
  qa_report: { issues: [{ severity: "P2", section: "Style", detail: "Fine." }] },
  bid_decision: { verdict: "Bid", fit_score: 81, summary: "Good fit." },
};

const EVIL = {
  deadline_display: evil, writer_note: evil,
  dissection: { tender_title: evil, tender_reference: evil, contracting_authority: evil, procurement_type: evil,
    contract_value: { estimated: evil, currency: evil }, contract_duration: evil,
    scope_of_work: { summary: evil, key_deliverables: [evil] }, evaluation_criteria: [{ criterion: evil, weighting_percent: 10, type: evil }],
    ambiguities_detected: [{ section: evil, issue: evil }], forms_to_sign: [{ form_name: evil, reference: evil, who_must_sign: evil }],
    certificates_required: [{ certificate: evil, mandatory_or_scored: evil, minimum_level: evil }], insurance_requirements: [{ type: evil, minimum_value: evil }],
    financial_requirements: [{ requirement: evil, evidence: evil }], references_required: { number_required: 2, type: evil, recency_requirement: evil } },
  checklist: { checklist_summary: { total_items: 1, mandatory_items: 0, items_needing_signature: 0, estimated_effort: evil },
    checklist_items: [{ id: 7, category: evil, item_name: evil, action_required: evil, status_flag: evil, tender_reference: evil, notes: evil }] },
  bid_response: {
    cover_letter: { content: evil }, executive_summary: { content: evil }, understanding_of_requirements: { content: evil },
    itt_question_responses: [{ question_number: evil, question_text: evil, response: evil }],
    technical_methodology: { content: evil }, social_value: { content: evil }, pricing_notes: { content: evil },
    all_placeholders: [{ placeholder_text: evil, what_bidder_must_provide: evil, location: evil }],
  },
  clarifications: { strategic_notes: evil, questions: [{ id: 9, priority: evil, category: evil, question: evil, reason_for_asking: evil, impact_if_not_clarified: evil, ambiguity_source: evil }] },
  qa_report: { issues: [{ severity: "P1", section: evil, detail: evil }] },
  company_mixups: [evil], docs_unreadable: [evil],
};

const PROPOSALS = [{}, FULL, SMALL, EVIL];
const ROWS = [
  { title: "Notice title", resource_id: "R-1", contracting_authority: "Notice buyer", procurement_type: "Restricted", submission_deadline: "2099-01-01" },
  { title: "Closed notice", submission_deadline: "2020-01-01" },
  {},
];

module.exports = { evil, FULL, SMALL, EVIL, PROPOSALS, ROWS };
