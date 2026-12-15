// Market engagement plans in every state, shared by test/buyerengagement.test.tsx (React vs the old HTML views).
"use strict";
const EVIL = `<img src=x onerror="alert(1)">&'"`;
const PRESETS = [
  { preset: "housing-repairs-gas", label: "Housing repairs & gas servicing", hint: "", cpv: ["5072", "4533"] },
  { preset: "crm-case-management", label: "CRM & case management " + EVIL, hint: "", cpv: ["48445"] },
];
const STEP_TITLES = ["Define scope & category", "Identify suppliers to engage", "Publish the engagement notice", "Collect responses & keep it fair", "Hand over to the tender"];
const steps = (...states) => STEP_TITLES.map((title, i) => ({ n: i + 1, title, state: states[i] }));
const plan = (over = {}) => ({
  id: 7, title: 'Heat "meters" <PME>', organisation: "Camden", category: { key: "preset:housing-repairs-gas", label: "Housing repairs & gas servicing", preset: "housing-repairs-gas" },
  category_label: "Housing repairs & gas servicing", est_value: 2100000, term_years: 4, engagement_type: "both", objectives: "Line one\nline <two>", supplier_day_at: "20 Nov",
  supplier_day_place: "Hall", response_deadline: "2026-11-14", contact_name: "Jane", contact_email: "jane@example.org", status: "draft", notice_text: null,
  published_url: null, published_at: null, closed_at: null, converted_at: null, created_at: "2026-10-05T10:00:00", updated_at: "2026-10-05T10:00:00",
  steps: steps("done", "active", "upcoming", "upcoming", "upcoming"), supplier_counts: { included: 2, responded: 1, contacted: 1 },
  suppliers: [
    { id: 11, supplier_name: "Acme <Ltd>", included: true, status: "invited", note: "Phoned " + EVIL, source: "matched",
      stats: { buyers: 4, awards: 5, avg_contract: 187500, size_hint: "smaller contracts", latest_signed: "2025-03-01" } },
    { id: 12, supplier_name: "Local Plumbing", included: true, status: "responded", note: null, source: "manual", stats: null },
    { id: 13, supplier_name: "Left Out Ltd", included: false, status: "not_contacted", note: null, source: "matched", stats: { buyers: 1, typical_contract: 50000 } },
    { id: 14, supplier_name: EVIL, included: true, status: "weird", note: "", source: "manual", stats: { size_hint: EVIL } },
  ],
  log: [{ id: 1, at: "2026-10-05T10:00:00", kind: "created", message: "Plan created" }, { id: 2, at: "2026-10-06T09:00:00", kind: "note", message: "Second <entry>" }],
  allowed_transitions: ["published"], ...over,
});
const plans = [
  plan(),
  plan({ title: EVIL, organisation: null, category_label: EVIL, est_value: null, term_years: null, engagement_type: "questionnaire", suppliers: [], supplier_counts: { included: 0, responded: 0, contacted: 0 }, log: [] }),
  plan({ category: { cpv: "5072", q: "boiler " + EVIL }, category_label: "CPV 5072", term_years: 1, engagement_type: null, objectives: null, est_value: 0 }),
  plan({ category: { q: "" }, engagement_type: "supplier_day", status: "published", notice_text: "Notice " + EVIL, published_at: "2026-11-02T09:00:00",
    published_url: "https://www.find-tender.service.gov.uk/Notice/1?a=1&b=" + EVIL, steps: steps("done", "done", "done", "active", "upcoming"), allowed_transitions: ["closed", "converted"] }),
  plan({ status: "published", published_url: "javascript:alert(1)", published_at: "2026-11-02T09:00:00", steps: steps("done", "done", "done", "done", "active"), allowed_transitions: ["converted"] }),
  plan({ status: "converted", notice_text: "Saved", converted_at: "2026-11-20T09:00:00", published_at: "2026-11-02T09:00:00", steps: steps("done", "done", "done", "done", "done"), allowed_transitions: [] }),
  plan({ status: "closed", category: null, category_label: null, steps: steps("done", "done", "done", "done", "active"), allowed_transitions: ["converted"] }),
  plan({ status: "nonsense", title: null }),
];
// detail-page states: [open step, scope draft, notice draft, missing fields]
const states = [
  [1, null, null, []], [2, null, null, []], [3, null, null, ["Response deadline", EVIL]], [3, null, "Typed " + EVIL, []], [3, null, "", []], [3, null, "   ", []],
  [4, null, null, []], [5, null, null, []], [9, null, null, []], [0, null, null, []],
  [1, { title: "Draft " + EVIL, engagement_type: "meetings", est_value: 12, objectives: "" }, null, []],
  [1, { engagement_type: "supplier_day", term_years: "" }, null, []],
];
const prefills = [
  {}, { category: { preset: "crm-case-management" } }, { category: { cpv: "5072" } }, { category: { q: "tree " + EVIL } }, { cpv: 50720000 }, { cpv: 48445123 }, { cpv: 99999 },
  { preset: "housing-repairs-gas" }, { title: EVIL, value: 2100000, term: 4, incumbent: "Acme Ltd:;, " }, { incumbent: EVIL + "." }, { incumbent: "..." },
];
module.exports = { EVIL, PRESETS, plan, plans, states, prefills };
