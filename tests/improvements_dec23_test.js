// Run: node tests/improvements_dec23_test.js
// 23 Dec user-view improvements: Pipeline due-soon badge, credit costs on the Gantt / methodology / enrich / deep-score
// buttons, the company picker without a "Select" choice once a company is chosen, supplier suggestions first on an
// empty list, the Pipeline calendar link and the AIV dashboard's new-tab link.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const src = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const lines = src.split("\n");
function cut(first, lastPattern) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!lastPattern.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const ctx = vm.createContext({});
vm.runInContext([cut("function parseDate(", /^}/), cut("function dashDaysLeft(", /^}/), cut("function pipelineDueSoonCount(", /^}/),
  "this.due = pipelineDueSoonCount;"].join("\n"), ctx);

test("the Pipeline badge counts watched and bid tenders closing within 7 days, and nothing else", () => {
  const now = Date.parse("2026-12-23T09:00:00Z");
  const iso = (days) => new Date(now + days * 86400000).toISOString().slice(0, 16);
  const items = [
    { stage: "watching", submission_deadline: iso(2) },
    { stage: "bidding", submission_deadline: iso(6.9) },
    { stage: undefined, submission_deadline: iso(1) },               // an old item without a stage is "watching"
    { stage: "submitted", submission_deadline: iso(1) },             // already sent
    { stage: "won", submission_deadline: iso(1) },
    { stage: "watching", submission_deadline: iso(-1) },             // closed
    { stage: "watching", submission_deadline: iso(9) },              // not yet
    { stage: "watching", submission_deadline: "Deadline Time:" },    // not a date
    { stage: "bidding", submission_deadline: "" },
  ];
  assert.equal(ctx.due(items, now), 3);
  assert.equal(ctx.due([], now), 0);
});

test("the badge is shown on the Pipeline button and named for screen readers", () => {
  assert.ok(src.includes('badge.className = "tf-nav__due"') && src.includes("btn.dataset.ariaExtra"));
  assert.ok(src.includes("btn.dataset.ariaExtra ? `${name}, ${btn.dataset.ariaExtra}` : name"), "the menu label must carry the count");
  assert.ok(/state\.pipeline\[item\.tender_key\] = item;\n    }\n    try \{ updatePipelineDueBadge\(\); \}/.test(src), "loading the Pipeline updates the badge");
  const css = fs.readFileSync(path.join(__dirname, "../web/pages.css"), "utf8");
  assert.ok(css.includes(".tf-nav__due {"));
  assert.ok(!/:visible\)/.test(css), "no jQuery-only selectors in CSS");
});

test("paid buttons say what they cost, from the server's prices", () => {
  for (const kind of ["gantt", "methodology", "enrich", "fit_score"]) {
    assert.ok(src.includes(`creditCostText("${kind}")`), `${kind} has no cost label`);
  }
  assert.ok(src.includes("📊 Build Gantt (") && src.includes("🖼️ Methodology Studio ("), "Gantt / Methodology Studio buttons");
  assert.ok(src.includes("✨ Generate diagram (${esc(m.cost)})"), "the Generate diagram button");
  assert.ok(!src.includes('<strong>3 credits</strong> will be deducted'), "the enrich price is no longer typed in");
  const py = fs.readFileSync(path.join(__dirname, "../tender_app/blueprints/auth_bp.py"), "utf8");
  for (const k of ['"gantt": CREDIT_COST_GANTT', '"methodology": CREDIT_COST_METHODOLOGY', '"enrich": CREDIT_COST_ENRICH', '"fit_score": CREDIT_COST_FIT_SCORE']) {
    assert.ok(py.includes(k), `/api/credits does not send ${k}`);
  }
});

test("the company picker offers 'Select Company Profile' only while no company is chosen", () => {
  assert.ok(src.includes("if (blank && hasProfiles && s.value) blank.remove();"));
  assert.ok(src.includes('sep.disabled = true; sep.textContent = "──────────"'), "Add new profile is set apart");
});

test("an empty supplier list shows the suggestions first; the Pipeline links to the calendar; AIV has a new-tab link", () => {
  const ts = fs.readFileSync(path.join(__dirname, "../web/team-suppliers.js"), "utf8");
  assert.ok(ts.includes("Start your supplier list") && ts.includes("if (!suggFirst) h += '<section class=\"ts-sugg\""));
  const html = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8");
  assert.ok(html.includes('id="btnPipelineCalendar"') && src.includes('closest("#btnPipelineCalendar")'));
  assert.ok(src.includes('a.className = "aiv-newtab"') && src.includes('a.rel = "noopener noreferrer"'));
});
