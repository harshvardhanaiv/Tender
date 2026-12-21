// Run: node tests/team_rfq_test.js
// Team › Suppliers › Quote requests (web/team-rfq.js) helpers, the supplier's page (web/quote.html) and how the tab brings them in.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const rq = require(path.join(ROOT, "web", "team-rfq.js"));
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

t("dates read the same as in the email", () => {
  assert.strictEqual(rq.longDate("2027-01-08"), "Friday 8 January 2027");
  assert.strictEqual(rq.longDate("2027-02-30"), "", "not a real date");
  assert.strictEqual(rq.longDate(""), "");
  assert.strictEqual(rq.shortDay("2027-01-08T10:00:00"), "8 Jan 2027");
});

t("the reply-by line counts days from today", () => {
  const now = new Date(2027, 0, 6, 15, 0);
  assert.strictEqual(rq.daysLeft("2027-01-08", now), 2);
  assert.strictEqual(rq.deadlineText("2027-01-08", now), "Replies due 8 Jan 2027 (2 days)");
  assert.strictEqual(rq.deadlineText("2027-01-07", now), "Replies due tomorrow");
  assert.strictEqual(rq.deadlineText("2027-01-06", now), "Replies due today");
  assert.strictEqual(rq.deadlineText("2027-01-05", now), "Reply-by date passed (5 Jan 2027)");
  assert.strictEqual(rq.deadlineText("", now), "No reply-by date");
});

t("money shows pounds or euros with pence", () => {
  assert.strictEqual(rq.money("1234.5"), "£1,234.50");
  assert.strictEqual(rq.money(10, "EUR"), "€10.00");
  assert.strictEqual(rq.money(""), "");
});

t("each supplier asked shows where it stands", () => {
  assert.deepStrictEqual(rq.recipientLabel({ status: "quoted", quotes: [{ total_text: "£1,300.00" }] }), { text: "Quoted £1,300.00", tone: "ok" });
  assert.strictEqual(rq.recipientLabel({ status: "manual", quotes: [{ total_text: "£9.00" }] }).text, "Quoted £9.00 (entered by hand)");
  assert.deepStrictEqual(rq.recipientLabel({ status: "declined", decline_reason: "Booked" }), { text: "Can't quote: Booked", tone: "warn" });
  assert.strictEqual(rq.recipientLabel({ status: "sent", sent_at: "2027-01-02T09:00", reminded_at: "2027-01-05T09:00" }).text, "Sent 2 Jan 2027, reminded 5 Jan 2027");
  assert.strictEqual(rq.recipientLabel({ status: "failed", error: "refused" }).tone, "err");
  assert.strictEqual(rq.recipientLabel({ status: "quoted", revoked: true }).text, "Link withdrawn");
  assert.strictEqual(rq.recipientLabel({ status: "pending" }).text, "Not sent yet");
});

t("only those who have not answered are reminded", () => {
  const w = rq.waiting([{ id: 1, status: "sent" }, { id: 2, status: "opened" }, { id: 3, status: "quoted" }, { id: 4, status: "sent", revoked: true }, { id: 5, status: "failed" }]);
  assert.deepStrictEqual(w.map((x) => x.id), [1, 2]);
});

t("blank price lines are dropped before saving", () => {
  assert.deepStrictEqual(rq.linesForSave([{ text: " Tower ", qty: "3 ", unit: "wk" }, { text: "", qty: "" }, { text: "", qty: "2" }]),
    [{ text: "Tower", qty: "3", unit: "wk" }, { text: "", qty: "2", unit: "" }]);
});

t("the preview keeps a place for each supplier's own link and spots missing fields", () => {
  const vals = { first_name: "Sam", tender: "Roof", deadline: "" };
  assert.strictEqual(rq.previewText("Hi {first_name}: {link} by {deadline}", vals), "Hi Sam: [the supplier's private link] by {deadline}");
  assert.deepStrictEqual(rq.missingFields("{tender} {deadline} {unknown} {deadline}", vals, ["tender", "deadline"]), ["deadline"]);
});

t("the Suppliers tab hands its quote views to team-rfq.js, and index.html loads it", () => {
  const sup = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  assert.ok(/S\.view\.indexOf\("rfq"\) === 0 && root\.TFTeamRfq\) root\.TFTeamRfq\.draw\(ctx\(\)\)/.test(sup));
  assert.ok(sup.includes('id="tsQuoteSel"') && sup.includes('id="tsAskQuote"'), "Request quotes from the list and the card");
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  assert.ok(html.indexOf("/team-rfq.js") > html.indexOf("/team-suppliers.js"));
});

t("the supplier's page needs no sign-in and leaks nothing through the referrer or search engines", () => {
  const page = fs.readFileSync(path.join(ROOT, "web", "quote.html"), "utf8");
  assert.ok(page.includes('name="robots" content="noindex, nofollow"') && page.includes('name="referrer" content="no-referrer"'));
  assert.ok(page.includes('"/api/quote/" + encodeURIComponent(token)'));
  assert.ok(!/<script src=/.test(page), "no scripts from elsewhere: it works without the app's session");
  const server = fs.readFileSync(path.join(ROOT, "server.py"), "utf8");
  assert.ok(server.includes('"/quote.html",') && server.includes('"/api/quote/"'), "check_auth lets the link through");
  // every value drawn into the page goes through esc()
  const unsafe = page.match(/\+ (d|f|q|l|last|data)\.[a-z_]+ \+/g) || [];
  assert.deepStrictEqual(unsafe.filter((m) => !/max_file_mb|version|validity_days|id/.test(m)), [], unsafe.join(" "));
});

console.log(n + " passed");
