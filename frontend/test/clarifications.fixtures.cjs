// Clarification runs for test/clarifications.test.tsx: card runs, table runs, assumptions, packs, missing documents, the
// deadline cases and hostile text. Made-up data.
const evil = `<img src=x onerror="alert(1)">'&"`;
const q = (o) => Object.assign({ ref: "P1", priority: "High", question: "What is the volume?", category: "Pricing", reference: "ITT 4.2" }, o);
const win = (o) => Object.assign({ status: "open", deadline: "2 Jan 2027, 12:00", deadline_iso: "2027-01-02T12:00:00Z", channel: { kind: "email", addresses: ["a@b.com", "c@d.com"], source: "ITT long name.docx, section 5" }, addressee: "Jo Bloggs" }, o);
const cardsA = { _id: 42, questions_table: [q({ send_first: true, quote: "the works", issue: "gap", why_it_matters: "matters", assumption_if_unanswered: "assume", check: true, original_question: "orig", group: "A", group_title: "Tender process" }),
  q({ ref: "P2", priority: "Critical", status: "sent", sent_on: "2026-12-01", batch: 1, include: false, origin: "contradiction", group: "A", group_title: "Tender process" }),
  q({ ref: "E1", priority: "Medium", status: "answered", answered_on: "2026-12-03", answer: "120", impact: "price", category: "Eligibility" })],
  final_draft: "Dear buyer\n1. What?", clarification_window: win({ status: "closing" }), notice: { url: "https://x.example/n" },
  answered_check: { dropped: 2, against_documents: true }, dropped: [{ question: "dq", reason: "no source" }],
  coverage: [{ letter: "A", heading: "Process", count: 2 }, { letter: "B", heading: "Pricing", status: "nothing to ask" }, { heading: "Other", waiting_for: "Pricing Document.xlsx" }, { letter: "Z", heading: "Z", status: "upload the pack to check" }],
  packs: [{ label: "Housing" }, { label: "Windows" }], executive_summary: "Summary text", form_clashes: ["Form says X"],
  pack: { label: "Pack", message: "msg", cut_note: "cut", portal: { name: "In-Tend", url: "https://intend.example" }, notice_url: "https://fts.example",
    documents: [{ name: "ITT.pdf", pages: 1, unit: "pages", note: "n" }, { name: "Spec.docx", status: "not_read" }, { name: "Big.pdf", pages: 40, unit: "pages", read_percent: 60 }] },
  fact_sheet: { a: { label: "Value", conflict: true, values: [{ value: "£1m", source: "ITT.pdf" }, { shown: "£2m", source: "Notice" }] }, b: { label: "Term", values: [{ value: 0, source: "x" }] } },
  submission_instructions: { where_to_submit: "Portal" }, priority_questions: { critical: ["c1"], high: [], medium: ["m1"] },
  questions_to_avoid: [{ question: "aq", answered_in: "ITT", answer: "yes", published_question: "pq" }],
  published_qa: { pairs: [{ n: 1, question: "pq1", answer: "pa1" }], documents: ["log.xlsx"] }, pack_status: "complete" };
const H = (o) => JSON.parse(JSON.stringify(o).replace(/"(What is the volume\?|gap|matters|Summary text|Pack|msg|Housing|Value|aq|pq1|ITT 4.2|Jo Bloggs|Dear buyer\\n1. What\?)"/g, JSON.stringify(evil)));
module.exports = [
  ["card run", cardsA, { title: "T" }, 3, ["ITT.pdf"], false],
  ["card run, unsaved", Object.assign({}, cardsA, { _id: undefined }), {}, 0, [], false],
  ["card run, assumptions", Object.assign({}, cardsA, { mode: "assumptions", assumptions_draft: "We assume", clarification_window: win({ status: "closed" }) }), {}, 0, [], false],
  ["card run, assumptions, no draft", Object.assign({}, cardsA, { mode: "assumptions", clarification_window: win({ status: "closed" }), pack: undefined, published_qa: {} }), {}, 2, ["a.pdf", "b.pdf"], true],
  ["hostile card run", H(cardsA), { title: evil }, 1, [evil], false],
  ["table run", { questions_table: [q({ ref: undefined, no: 1, send_first: true, agent: "Agent", sub_category: "sub", quote: "qq", origin: "contradiction", check: true, bid_impact: "imp" }), q({ ref: undefined, no: 2, priority: "Low" }), q({ ref: undefined, no: 3, priority: "Critical" }), q({ ref: undefined, no: 4, priority: undefined })],
    answered_check: { dropped: 1 }, final_draft: "draft", clarification_window: win({ deadline_iso: "", days_left: 3, channel: { kind: "portal", text: "Use the portal" }, deadline_conflict: true, deadlines: [{ when: "1 Jan", source: "ITT" }, { when: "2 Jan", source: "Notice" }], channel_conflict: true }),
    checklist: { Scope: "Fully defined", Price: "Not stated", Other: "partly" }, priority_questions: { critical: [], high: ["h1"] }, pack: { portal: { name: "Delta" } }, published_qa: {} }, {}, 5, ["a.pdf"], false],
  ["table run, assumptions, coverage", { mode: "assumptions", coverage: [{ heading: "H", count: 1 }], questions_table: [q({ ref: undefined, no: 1, assumption_if_unanswered: "as" })], final_draft: "d", clarification_window: win({ deadline: "", tender_deadline: "1 Jan 2020", tender_deadline_passed: true, channel: null }) }, null, 0, [], false],
  ["missing documents", { questions_table: [], documents_read: ["ITT.pdf", "PSQ.docx"], missing_documents: [{ name: "Pricing Document", cited_in: "ITT.pdf, 3.1" }, { name: evil }], held_for_documents: [{ document: "Pricing Document.xlsx", question: "rate?" }, { document: "Pricing Document.xlsx", question: "dayworks?" }, { document: "Other.pdf", question: "x" }], priority_note: "note", notice_only: true, clarification_window: win({ deadline: "", tender_deadline: "1 Jan 2099", channel: null }) }, { source: "custom", resource_id: "custom-1" }, 0, [], false],
  ["documents read, none missing", { questions_table: [q({ ref: undefined })], documents_read: ["ITT.pdf"], notice_only: true, clarification_window: win({ deadline: "", channel: { kind: "email", addresses: [] } }) }, {}, 2, ["ITT.pdf", "x.pdf"], false],
  ["empty run", {}, null, 0, [], false],
  ["custom tender no docs", { questions_table: [] }, { source: "custom", resource_id: "custom-9" }, 0, [], false],
  ["pack portal without name", { pack: { portal: {} }, questions_table: [q({})] }, {}, 0, [], false],
];
