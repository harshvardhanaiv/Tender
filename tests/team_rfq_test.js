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

t("tenders and projects are grouped for the company's work", () => {
  const now = new Date(2027, 0, 2, 12, 0);
  const T = (key, stage, deadline, company) => ({ key, title: "Job " + key, buyer: "QA Council", stage, deadline, company: company || "A Ltd" });
  const list = [T("w1", "watching", "2027-02-05"), T("w2", "watching", ""), T("w3", "watching", "2027-01-08"), T("b", "bidding", "2027-03-01"), T("old", "bidding", "2026-12-18"),
                T("s", "submitted", "2026-12-18"), T("won", "won", "2026-11-01", "B Ltd"), T("lost", "lost", "2027-01-08")];
  const g = rq.tenderGroups(list, [{ id: 1, tender_key: "w1" }, { id: 2, tender_key: "" }, { id: 3, tender_key: "w1" }], {}, now);
  const keys = (x) => x.map((r) => r.t.key);
  assert.deepStrictEqual(keys(g.open), ["b", "w3", "w1", "w2"], "bidding first, then the soonest to close, no date last");
  assert.deepStrictEqual([keys(g.won), keys(g.submitted), keys(g.ended)], [["won"], ["s"], ["old", "lost"]]);
  assert.deepStrictEqual(g.open[2].rfqs.map((r) => r.id), [1, 3], "each with its own quote requests");
  assert.deepStrictEqual(keys(rq.tenderGroups(list, [], { company: "B Ltd" }, now).won), ["won"]);
  assert.deepStrictEqual(keys(rq.tenderGroups(list, [], { q: "council w3" }, now).open), ["w3"]);
  assert.strictEqual(rq.closesText(list[0], now), "Tender closes 5 Feb 2027 (34 days)");
  assert.strictEqual(rq.closesText(list[4], now), "Tender closed 18 Dec 2026");
  assert.strictEqual(rq.closesText(list[6], now), "", "a project already won has no closing date to meet");
  assert.strictEqual(rq.replyByNote(list[0], "2027-02-05", now).late, true, "prices on the closing day are too late");
  assert.strictEqual(rq.replyByNote(list[0], "2027-02-04", now).late, false);
  assert.strictEqual(rq.replyByNote(null, "2027-02-04", now).text, "");
  assert.strictEqual(rq.profileFor(list[6], [{ id: 4, name: "b ltd" }]), "4");
  assert.strictEqual(rq.profileFor({ company: "" }, [{ id: 4, name: "" }]), "");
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

t("phase 4: the tender a request is for comes from the pipeline, and a linked one says so", () => {
  const list = [{ key: "a:1", title: "Roof" }, { key: "b:2", title: "Floor" }];
  assert.deepStrictEqual(rq.tenderChoices(list, "a:1", "Roof"), list);
  assert.deepStrictEqual(rq.tenderChoices(list, "gone:9", "Old tender")[0], { key: "gone:9", title: "Old tender" }, "a tender no longer in the pipeline still shows");
  assert.deepStrictEqual(rq.tenderChoices(null, "", ""), []);
  assert.strictEqual(rq.tenderLine({ tender_key: "a:1", tender_ref: "Roof" }), "Roof (linked to the bid)");
  assert.strictEqual(rq.tenderLine({ tender_key: null, tender_ref: "Paper tender" }), "Paper tender");
  assert.strictEqual(rq.tenderLine({}), "");
});

t("phase 4: a Quotes due task opens its request, and the bid page has the Supplier quotes card", () => {
  const team = fs.readFileSync(path.join(ROOT, "web", "team.js"), "utf8");
  assert.ok(team.includes('data-tkrfq="') && team.includes("window.TFTeamSuppliers.openRfq(b.getAttribute(\"data-tkrfq\"))"));
  const tsx = fs.readFileSync(path.join(ROOT, "frontend", "src", "screens", "Team.tsx"), "utf8");
  assert.ok(tsx.includes("data-tkrfq={str(t.rfq_id)}"), "React draws the same link");
  const sup = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  assert.ok(sup.includes("openRfq: openRfq") && sup.includes('if (S.view === "card" && S.openId && !sup(S.openId))'),
    "loading the supplier list no longer sends an open quote request back to the list");
  const rfq = fs.readFileSync(path.join(ROOT, "web", "team-rfq.js"), "utf8");
  assert.ok(rfq.includes('id="rqTender"') && rfq.includes('id="rqBid"') && rfq.includes("focus: focus"));
  const bid = fs.readFileSync(path.join(ROOT, "web", "js", "app", "31-bid-checks.js"), "utf8");
  assert.ok(bid.includes("renderBidSupplierQuotesCard().catch(") && bid.includes('"/api/bid-supplier-quotes?tender_key="'));
});

t("phase 4: Add to draft appends the supplier's price once, and names them once", () => {
  const bid = fs.readFileSync(path.join(ROOT, "web", "js", "app", "31-bid-checks.js"), "utf8");
  const src = bid.slice(bid.indexOf("function bidHasText"), bid.indexOf("function bidSupplierQuotesHtml"));
  const fns = new Function(src + "; return { bidHasText, addSupplierQuoteToBid };")();
  const texts = { pricing: "Subcontract price, Roof: A quoted £10.00 excluding VAT.", team: "Subcontractor: A, for Roof.", mark: "A quoted £10.00" };
  const r = { pricing_notes: { content: "Our rates.\n\n", pricing_table_placeholder: "x" } };
  assert.strictEqual(fns.addSupplierQuoteToBid(r, texts), true);
  assert.strictEqual(r.pricing_notes.content, "Our rates.\n\n" + texts.pricing);
  assert.strictEqual(r.pricing_notes.pricing_table_placeholder, "x", "the rest of the section is kept");
  assert.strictEqual(r.team_and_personnel.content, texts.team, "an empty section gets the line");
  assert.strictEqual(fns.addSupplierQuoteToBid(r, texts), false, "pressing again adds nothing");
  assert.strictEqual(fns.addSupplierQuoteToBid(null, texts), false);
  assert.strictEqual(fns.addSupplierQuoteToBid({}, { pricing: "" }), false);
});

t("phase 4 B: the AI scope draft says plainly why it failed", () => {
  assert.strictEqual(rq.aiScopeError({ code: "INSUFFICIENT_CREDITS", required: 2, balance: 1 }), "Not enough credits: the draft needs 2 and you have 1.");
  assert.strictEqual(rq.aiScopeError({ error: "This tender has no Summary yet." }), "This tender has no Summary yet.");
  assert.ok(/not been charged/.test(rq.aiScopeError({})));
  const src = fs.readFileSync(path.join(ROOT, "web", "team-rfq.js"), "utf8");
  assert.ok(src.includes('"/api/team/rfqs/ai-scope"') && src.includes('id="rqAi"') && src.includes("Replace what you wrote?"),
    "asks before replacing what was typed");
});

t("phase 4 D: the automatic reminder is described in words", () => {
  assert.strictEqual(rq.autoRemindText({ auto_remind_days: null }), "");
  assert.strictEqual(rq.autoRemindText({ auto_remind_days: 1 }), "1 day before the reply-by date");
  const s = rq.autoRemindText({ auto_remind_days: 2, auto_remind_on: "2027-01-13", auto_remind_by: "sam" });
  assert.ok(s.startsWith("2 days before the reply-by date (") && s.endsWith("), from sam's email"), s);
  const src = fs.readFileSync(path.join(ROOT, "web", "team-rfq.js"), "utf8");
  assert.ok(src.includes('"/auto-remind"') && src.includes('id="rqAutoDays"') && src.includes("h += autoRemindHtml(D);"));
});

console.log(n + " passed");
