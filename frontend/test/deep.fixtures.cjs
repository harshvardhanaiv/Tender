// Made-up Deep analysis results for the tests (no real tender): crawl results, AI briefings, drafted form answers and
// questions logged to the buyer, covering every branch of the view.
const evil = `<img src=x onerror="alert(1)">'&"`;
const future = (days) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const RUNS = [
  // everything empty
  {},
  // a full crawl: forms (readable, not readable, unreachable), portals, conflicts, deadlines, docs, pages, links, notes
  {
    action_items: [
      { type: "form", url: "https://forms.example.org/f/1", label: "Expression of interest form", found_in: ["Notice", "ITT.pdf"],
        context: "complete the online form before the deadline", form: { readable: true, questions: [{ title: "Company name" }, { title: "Turnover" }] } },
      { type: "form", url: "https://forms.example.org/f/2", label: "", reachable: false, found_in: [], form: { readable: false, reason: "The form needs a login." } },
      { type: "form", url: "https://forms.example.org/f/3", label: evil, found_in: [evil], context: evil },
      { type: "portal", url: "https://portal.example.org", label: "Buyer portal", found_in: ["Notice"] },
      { type: "portal", url: "https://other.example.org/x", found_in: [] },
    ],
    date_conflicts: [
      { kind: "submission", dates: [{ date: "12 Feb 2027", found_in: "Notice", source_url: "https://n.example.org" }, { date: "14 Feb 2027", found_in: "ITT.pdf" }] },
      { kind: "clarification", dates: [{ date: evil, found_in: evil, source_url: "" }] },
    ],
    deadlines: [
      { date: "12 Feb 2027", iso: future(10), kind: "submission", context: "tenders must be returned by noon", found_in: "Notice", source_url: "https://n.example.org" },
      { date: "1 Feb 2027", iso: future(1), kind: "clarification", context: "questions by", found_in: "" },
      { date: "Last year", iso: "2020-01-01", kind: "submission", context: "old", found_in: "Old notice" },
      { date: evil, kind: "other", context: evil, found_in: evil, source_url: "javascript:alert(1)" },
    ],
    instructions: [
      { text: "Submit through the portal", found_in: "ITT.pdf", source_url: "https://n.example.org/itt.pdf" },
      { text: evil, found_in: evil },
    ],
    emails: ["procurement@example.org", evil],
    documents: [
      { title: "ITT.pdf", url: "https://n.example.org/itt.pdf", status: "read", chars: 123456, excerpt: "x".repeat(300) },
      { title: "Scan.pdf", status: "scanned_no_ocr", chars: 0 },
      { title: evil, url: evil, status: evil, chars: 12, excerpt: evil },
    ],
    documents_unread: [{ title: "Pricing.xlsx", url: "https://n.example.org/p.xlsx" }],
    pages: [
      { title: "Notice", url: "https://n.example.org", status: "read", chars: 9876 },
      { title: "", url: "https://n.example.org/b", status: "failed" },
    ],
    other_links: [{ url: "https://a.example.org", label: "A" }, { url: "https://b.example.org" }],
    notes: ["Some documents were too large.", evil],
    full_text: "All the text\nread " + evil,
    text_chars: 54321,
    elapsed_s: 42.5,
    cached: true,
    detail_url: "https://n.example.org",
  },
  // one form, today's deadline, all read
  {
    action_items: [{ type: "form", url: "https://forms.example.org/only", label: "Only form", found_in: ["Notice"], form: { readable: true, questions: [{ title: "Q" }] } }],
    deadlines: [{ date: "Today", iso: future(0), kind: "submission", context: "today", found_in: "Notice" }],
    documents: [{ title: "Spec.docx", status: "read", chars: 10 }],
    pages: [{ title: "Notice", url: "https://n.example.org", status: "read", chars: 0 }],
    elapsed_s: 3,
  },
  // one day left, one unread doc, no forms
  {
    deadlines: [{ date: "Tomorrow", iso: future(1), kind: "submission", context: "", found_in: "Notice", source_url: "https://n.example.org" }],
    documents_unread: [{ title: "Lot 2.pdf", url: "https://n.example.org/l2.pdf" }],
    full_text: "",
    elapsed_s: 0,
  },
];

const BRIEFINGS = [
  [{}, []],
  [{
    headline: "Bid by 12 Feb " + evil,
    how_to_respond: [
      { step: "Register on the portal", deadline: "1 Feb", detail: "Use the buyer's portal", url: "https://portal.example.org", source: "Notice" },
      { step: evil, detail: evil, source: evil },
      { step: "Upload the response" },
    ],
    must_not_miss: [{ item: "Insurance", why: "£5m public liability", source: "ITT.pdf" }, { item: evil }],
    deadlines: [{ when: "12 Feb", what: "Submission", source: "Notice" }, { when: evil, what: evil }],
    mandatory_requirements: ["ISO 9001", evil],
    documents_to_submit: ["Form of tender", evil],
    evaluation_criteria: ["60% quality", "40% price"],
    scope_summary: "Window replacement " + evil,
    commercial: { value: "£1m", duration: "3 years", payment: evil },
    notice_changes: ["Deadline moved"],
    risks_or_ambiguities: [evil],
    contacts: [{ name_or_role: "Buyer", email_or_phone: "b@example.org" }, { email_or_phone: evil }],
  }, ["Pricing schedule not read", evil]],
];

const ANSWERS = [
  { question: "Company name", options: [], answer: "Acme Ltd", status: "answered", source: 'Answer Bank: "Name"', note: "" },
  { question: evil, options: ["Yes", "No", evil], answer: "", status: "needs_input", note: evil },
  { question: "Turnover", answer: "  ", status: "needs_input" },
  { question: "Staff", answer: evil, status: "answered", source: evil },
];

const CLAR = [
  { id: 1, question: "Is the site open?", asked_at: "1 Feb 2027", answer: "", status: "open", changes_requirement: false },
  { id: 2, question: evil, asked_at: evil, answer: evil, status: "answered", answered_at: "3 Feb 2027", changes_requirement: true, acknowledged: false },
  { id: 3, question: "Lots?", asked_at: "", answer: "Two", status: "answered", answered_at: "", changes_requirement: true, acknowledged: true },
];

module.exports = { RUNS, BRIEFINGS, ANSWERS, CLAR, evil };
