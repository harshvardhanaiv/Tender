// Run: node tests/team_supplier_extras_test.js
// Team › Suppliers extras (web/team-supplier-extras.js): the rating chip, money and award wording, the rating and AI call
// form checks, and how the card, the list, the quote comparison and the page bring them in.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const sx = require(path.join(ROOT, "web", "team-supplier-extras.js"));
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

t("rating chip: average, jobs and colour", () => {
  assert.strictEqual(sx.ratingChip(null), "");
  assert.strictEqual(sx.ratingChip({ count: 0, avg: null }), "");
  const good = sx.ratingChip({ avg: 4.25, count: 3, would_use: 2, would_not: 1 });
  assert.ok(good.includes("sx-good") && good.includes("★ 4.3 · 3 jobs") && good.includes("2 would use again, 1 would not"), good);
  assert.ok(sx.ratingChip({ avg: 3, count: 1 }, true).includes("★ 3.0 from 1 job") && sx.ratingChip({ avg: 3, count: 1 }).includes("sx-mid"));
  assert.ok(sx.ratingChip({ avg: 2.4, count: 2 }).includes("sx-low"));
  assert.ok(!sx.ratingChip({ avg: 4, count: 1, would_use: 0, would_not: 0 }).includes("would use"));
});

t("money and the awards line", () => {
  assert.strictEqual(sx.money(1234567), "£1.2m");
  assert.strictEqual(sx.money(2000000), "£2m");
  assert.strictEqual(sx.money(340000), "£340k");
  assert.strictEqual(sx.money(9500), "£9,500");
  assert.strictEqual(sx.money(5000, "EUR"), "€5,000");
  assert.strictEqual(sx.money(null), "");
  assert.ok(sx.awardsSummary({ matched_by: "" }).startsWith("Add their Companies House number"));
  assert.strictEqual(sx.awardsSummary({ matched_by: "name", count: 0 }), "No public contract awards found under this exact name.");
  assert.strictEqual(sx.awardsSummary({ matched_by: "number", count: 0 }), "No public contract awards found.");
  assert.strictEqual(sx.awardsSummary({ matched_by: "intel", count: 3, buyers: 2, total_value: 130000, latest: "2026-09-30" }),
    "3 public contracts won from 2 buyers, £130k in total. Latest 30 Sep 2026.");
  assert.strictEqual(sx.awardsSummary({ matched_by: "number", count: 1, buyers: 1, total_value: 0, latest: "" }), "1 public contract won from 1 buyer.");
});

t("rating form: fields and checks", () => {
  const f = sx.ratingFields({ rfq_id: "7", job: " x ", quality: "5", price: "", timing: "9", comms: "2", would_use: "no", comment: " ok " });
  assert.deepStrictEqual(f, { rfq_id: 7, job: "x", comment: "ok", would_use: false, quality: 5, price: null, timing: null, comms: 2 });
  assert.strictEqual(sx.ratingFields({ would_use: "" }).would_use, null);
  assert.strictEqual(sx.ratingProblem(sx.ratingFields({ quality: 4 })), "Say which job this was.");
  assert.strictEqual(sx.ratingProblem(sx.ratingFields({ job: "Roof" })), "Give at least one score from 1 to 5.");
  assert.strictEqual(sx.ratingProblem(sx.ratingFields({ rfq_id: 3, comms: 1 })), "");
});

t("AI call form: checks and landlines", () => {
  const ok = { contact_id: 4, goal: "Chase the quote", questions: [], business_line: true, tps_checked: true };
  assert.strictEqual(sx.callProblem(ok), "");
  assert.strictEqual(sx.callProblem(Object.assign({}, ok, { contact_id: null })), "Choose who to call.");
  assert.strictEqual(sx.callProblem(Object.assign({}, ok, { goal: "  " })), "Say what the call is for.");
  assert.ok(sx.callProblem(Object.assign({}, ok, { goal: "x".repeat(401) })).includes("too long"));
  assert.ok(sx.callProblem(Object.assign({}, ok, { questions: new Array(9).fill("q") })).includes("at most 8"));
  assert.ok(sx.callProblem(Object.assign({}, ok, { business_line: false })).includes("business line"));
  assert.ok(sx.callProblem(Object.assign({}, ok, { tps_checked: false })).includes("TPS"));
  ["020 7946 0000", "+44 (0)1632 960 001", "0300 123 4567", "0044 20 7946 0000"].forEach(function (num) { assert.ok(sx.landlineLike(num), num); });
  ["07700 900123", "0800 123 456", "12345", ""].forEach(function (num) { assert.ok(!sx.landlineLike(num), num); });
});

t("the card, list, comparison and page bring the extras in", () => {
  const sup = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  ["TFTeamSupExtras.ratingsHtml(ctx(), s)", "TFTeamSupExtras.awardsHtml(ctx(), s)", "TFTeamSupExtras.wireRatings(ctx(), s)",
   "TFTeamSupExtras.historyButtons(ctx(), s)", "TFTeamSupExtras.historyPanel(ctx(), s)", "TFTeamSupExtras.wireHistory(ctx(), s)",
   "TFTeamSupExtras.autoCheck(ctx())", "TFTeamSupExtras.ratingChip(s.ratings)", "TFTeamSupExtras.forget(id)",
   "redrawHistory:", "setActivity:", "reloadAll:", "reply read from"].forEach(function (k) { assert.ok(sup.includes(k), k); });
  const rfq = fs.readFileSync(path.join(ROOT, "web", "team-rfq.js"), "utf8");
  assert.ok(rfq.includes("TFTeamSupExtras.ratingChip(x.ratings, true)") && rfq.includes("data-rate=") && rfq.includes("startRating("));
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const a = html.indexOf("/team-supplier-extras.js"), b = html.indexOf("/team-suppliers.js");
  assert.ok(a > 0 && b > a, "the extras load before the Suppliers tab");
});

console.log(n + " passed");
