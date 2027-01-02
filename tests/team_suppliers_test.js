// Run: node tests/team_suppliers_test.js
// Team › Suppliers page helpers (web/team-suppliers.js) and how team.js / index.html bring the tab in.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "web", "team-suppliers.js"));
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

const list = [
  { id: 1, name: "KML Scaffolding Ltd", status: "approved", trades: ["Scaffolding"], region: "Essex", profiles: [{ id: 44, name: "KML" }],
    contacts: [{ name: "Sam", email: "sam@kml.co.uk", is_primary: false }, { name: "Office", phone: "01702 000000", is_primary: true }] },
  { id: 2, name: "Roof Co", status: "new", trades: ["Roofing"], profiles: [], contacts: [{ name: "Pat", email: "pat@roof.co.uk", do_not_contact: true }] },
  { id: 3, name: "Quiet Ltd", status: "blocked", trades: [], profiles: [], contacts: [], notes: "Late on two jobs" },
];

t("WhatsApp links turn UK numbers into international ones", () => {
  assert.strictEqual(ts.waLink("07700 900000"), "https://wa.me/447700900000");
  assert.strictEqual(ts.waLink("+44 7700 900000"), "https://wa.me/447700900000");
  assert.strictEqual(ts.waLink("0044 7700 900000"), "https://wa.me/447700900000");
  assert.strictEqual(ts.waLink("+353 87 123 4567"), "https://wa.me/353871234567");
  assert.strictEqual(ts.waLink("123"), "");
  assert.strictEqual(ts.waLink(""), "");
});

const people = (k) => Array.from({ length: k }, (_, i) => ({ s: { id: i + 1, name: "S" + (i + 1) }, c: { id: 100 + i } }));
const sentAll = (part) => Promise.resolve({ ok: true, sent: part.map((x) => ({ supplier_id: x.s.id })), failed: [], skipped: [], warnings: [] });
const later = [];
later.push(["60 suppliers go in three parts and come back as one answer", async () => {
  const sizes = [];
  const r = await ts.sendInParts(people(60), 25, (p) => { sizes.push(p.length); return sentAll(p); });
  assert.deepStrictEqual(sizes, [25, 25, 10]);
  assert.ok(r.ok && r.sent.length === 60 && new Set(r.sent.map((x) => x.supplier_id)).size === 60);
}]);
later.push(["a daily limit part way lists the rest as left out, and nothing more is tried", async () => {
  let k = 0;
  const r = await ts.sendInParts(people(60), 25, (p) => (k++ ? Promise.resolve({ ok: false, error: "Limit used up." }) : sentAll(p)));
  assert.strictEqual(k, 2);
  assert.ok(r.ok && r.sent.length === 25 && r.skipped.length === 35 && r.skipped[0].name === "S26" && r.skipped[34].reason === "Limit used up.");
}]);
later.push(["a mailbox that stops part way, and an error before anything went", async () => {
  const r = await ts.sendInParts(people(30), 25, (p) => Promise.resolve({ ok: true, sent: [{ supplier_id: 1 }], failed: p.slice(1).map((x) => ({ supplier_id: x.s.id })), stopped: "Sign-in refused" }));
  assert.ok(r.sent.length === 1 && r.failed.length === 29 && /earlier email failed/.test(r.failed[28].reason));
  const e = await ts.sendInParts(people(30), 25, () => Promise.resolve({ ok: false, error: "No mailbox" }));
  assert.ok(e.error === "No mailbox" && !e.sent);
}]);

t("search results and suggestions can be ticked together and sent the requirements", () => {
  const src = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  assert.ok(src.includes("pickBarHtml(found)") && src.includes("pickBarHtml(suggRows())"));
  assert.ok(src.includes('root.TFTeamRfq.start(ctx(), ids, { note: note, profile: pid })'));
});

t("phone links keep a leading + only", () => {
  assert.strictEqual(ts.telLink("01702 000 000"), "tel:01702000000");
  assert.strictEqual(ts.telLink("+44 (0)1702 000000"), "tel:+4401702000000");
  assert.strictEqual(ts.telLink("12"), "");
});

t("the main contact is the one marked, else the first", () => {
  assert.strictEqual(ts.mainContact(list[0]).name, "Office");
  assert.strictEqual(ts.mainContact(list[1]).name, "Pat");
  assert.strictEqual(ts.mainContact(list[2]), null);
});

t("a do-not-contact person is not reachable", () => {
  assert.strictEqual(ts.reachable(list[0].contacts[0]), true);
  assert.strictEqual(ts.reachable(list[1].contacts[0]), false);
  assert.strictEqual(ts.reachable({ name: "No details" }), false);
});

t("filters: words, status, company, trade, how to reach", () => {
  const ids = (f) => ts.filterSuppliers(list, f).map((s) => s.id);
  assert.deepStrictEqual(ids({}), [1, 2, 3]);
  assert.deepStrictEqual(ids({ q: "scaffolding essex" }), [1], "every word must match");
  assert.deepStrictEqual(ids({ q: "sam@kml" }), [1], "contact details are searched");
  assert.deepStrictEqual(ids({ q: "late" }), [3], "notes are searched");
  assert.deepStrictEqual(ids({ q: "kml" }), [1], "company names are searched");
  assert.deepStrictEqual(ids({ status: "blocked" }), [3]);
  assert.deepStrictEqual(ids({ profile: "44" }), [1]);
  assert.deepStrictEqual(ids({ trade: "roofing" }), [2]);
  assert.deepStrictEqual(ids({ reach: "email" }), [1], "a do-not-contact email does not count");
  assert.deepStrictEqual(ids({ reach: "phone" }), [1]);
  assert.deepStrictEqual(ids({ reach: "none" }), [2, 3]);
});

t("trades list, list splitting, stars", () => {
  assert.deepStrictEqual(ts.allTrades(list.concat([{ trades: ["roofing", "Access"] }])), ["Access", "Roofing", "Scaffolding"]);
  assert.deepStrictEqual(ts.splitList(" a; b ,, c "), ["a", "b", "c"]);
  assert.strictEqual(ts.stars(4), "★★★★☆");
  assert.strictEqual(ts.stars(0), "");
});

t("text is escaped", () => {
  assert.strictEqual(ts.esc('<b a="1">&\''), "&lt;b a=&quot;1&quot;&gt;&amp;&#39;");
});

t("the example CSV uses headings the server reads", () => {
  const head = ts.CSV_TEMPLATE.split("\n")[0].split(",");
  ["name", "company_number", "trades", "contact_email", "contact_phone"].forEach((h) => assert.ok(head.includes(h), h));
  const py = fs.readFileSync(path.join(ROOT, "tender_app", "team_suppliers.py"), "utf8");
  head.forEach((h) => assert.ok(py.includes('"' + h.replace(/_/g, "") + '"') || py.includes('"' + h + '"'), "server reads " + h));
});

t("team.js shows the tab only with the permission and hands it to team-suppliers.js", () => {
  const src = fs.readFileSync(path.join(ROOT, "web", "team.js"), "utf8");
  assert.ok(/window\.TFTeamSuppliers && can\("suppliers\.view"\)/.test(src));
  assert.ok(/if \(T\.tab === "suppliers"\) \{[\s\S]{0,700}?window\.TFTeamSuppliers\.render\(body\);/.test(src));
  assert.ok(src.includes("if (body.dataset.react) {") && src.includes("body.parentNode.replaceChild(fresh, body);"),
    "after a React tab the Suppliers tab gets a new box, so React never works on its HTML (removeChild errors, stale Tasks)");
  assert.ok(src.includes('perm === "suppliers.manage") return isAdmin();'), "TEAM_ROLES off: only owner/admin manage");
  assert.ok(src.includes("window.TFTeamSuppliers.reset()"), "opening Team reads the list again");
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const a = html.indexOf("/team.js?v="), b = html.indexOf("/team-suppliers.js?v=");
  assert.ok(a > 0 && b > a, "team-suppliers.js is loaded after team.js");
});

t("every link the page builds from stored data is escaped and opens safely", () => {
  const src = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  (src.match(/target="_blank"[^>']*/g) || []).forEach((m) => assert.ok(/rel="noopener/.test(m), m));
  assert.ok(!/innerHTML\s*=\s*[^;]*\+\s*(s|c|r)\.(name|email|notes)\b(?![^;]*esc)/.test(src), "names and notes go through esc()");
});

t("suggested suppliers: request key, reason line, adding words", () => {
  assert.strictEqual(ts.suggestKey(5, null), "5|");
  assert.strictEqual(ts.suggestKey(5, []), "5|", "no words = the profile's own words");
  assert.strictEqual(ts.suggestKey(5, ["roofing", "flat roofs"]), "5|roofing,flat roofs");
  assert.strictEqual(ts.suggestReason({ awards: 1, matched: ["roofing"] }), "Won 1 public contract matching roofing");
  assert.strictEqual(ts.suggestReason({ awards: 26, matched: ["data", "analytics"] }), "Won 26 public contracts matching data, analytics");
  assert.deepStrictEqual(ts.addWord(["data"], "  Analytics "), ["data", "analytics"]);
  assert.deepStrictEqual(ts.addWord(["data"], "DATA"), ["data"], "no repeats");
  assert.deepStrictEqual(ts.addWord(["data"], "ab"), ["data"], "too short");
  assert.deepStrictEqual(ts.addWord(["data"], "<b>x&y</b>"), ["data", "bx&yb"], "markup is stripped");
  assert.deepStrictEqual(ts.addWord(["a1", "a2", "a3", "a4", "a5", "a6"], "more"), ["a1", "a2", "a3", "a4", "a5", "a6"], "at most six");
});

t("the suggestions use the server's route, need Supplier intelligence and add through from-intel", () => {
  const src = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  assert.ok(src.includes('"/api/team/suppliers/suggested?profile_id="'));
  assert.ok(src.includes('if (!can("intel")) { box.remove(); return; }'));
  assert.ok(/call\("\/api\/team\/suppliers\/from-intel", "POST", \{ supplier_id: id, profile_ids: pid \? \[pid\] : \[\] \}\)/.test(src));
  const py = fs.readFileSync(path.join(ROOT, "tender_app", "blueprints", "team_bp.py"), "utf8");
  const route = py.slice(py.indexOf('"/api/team/suppliers/suggested"'), py.indexOf('"/api/team/suppliers/<int:sid>")'));
  assert.ok(route.includes('_can(team, "intel.suppliers", True)') && route.includes('_sup_team("view")'));
  assert.ok(py.indexOf('"/api/team/suppliers/suggested"') < py.indexOf('@team_bp.get("/api/team/suppliers/<int:sid>")'), "declared before the <sid> route");
});

t("phase 2: templates are filled in the same way as the server does it", () => {
  const s = { id: 1, name: "Acme Roofing", status: "approved", contacts: [] };
  const c = { id: 2, name: "Mr Jon Smith", email: "jon@acme.invalid" };
  assert.strictEqual(ts.firstName("Sam Lee"), "Sam");
  assert.strictEqual(ts.firstName("Mr Jon Smith"), "Mr Smith");
  const v = ts.mergeValues(s, c, "QA Scaffolds", "", "Roof repairs", "9 January");
  assert.strictEqual(v.my_name, "QA Scaffolds", "your name falls back to the company");
  const f = ts.fillTemplate("Hello {first_name}, {supplier} by {deadline} for {tender} {unknown}", v);
  assert.strictEqual(f.text, "Hello Mr Smith, Acme Roofing by 9 January for Roof repairs {unknown}");
  assert.deepStrictEqual(f.missing, []);
  assert.deepStrictEqual(ts.fillTemplate("{tender} {tender} {deadline}", ts.mergeValues(s, null, "", "")).missing, ["tender", "deadline"]);
  assert.strictEqual(ts.mergeValues(s, null, "", "").first_name, "there");
  assert.deepStrictEqual(ts.MERGE_FIELDS, ["first_name", "contact_name", "supplier", "company", "my_name", "tender", "deadline"]);
  const py = fs.readFileSync(path.join(ROOT, "tender_app", "team_suppliers.py"), "utf8");
  assert.ok(py.includes('MERGE_FIELDS = ("first_name", "contact_name", "supplier", "company", "my_name", "tender", "deadline")'), "same fields as the server");
});

t("phase 2: who gets an email, as the server picks", () => {
  const s = { name: "Acme", status: "approved", contacts: [
    { id: 1, name: "Pat", email: "pat@a.invalid" }, { id: 2, name: "Sam", email: "sam@a.invalid", is_primary: true },
    { id: 3, name: "No", email: "no@a.invalid", do_not_contact: true }, { id: 4, name: "Phone", email: "" }] };
  assert.strictEqual(ts.pickContact(s).contact.id, 2);
  assert.strictEqual(ts.pickContact(s, 1).contact.id, 1);
  assert.strictEqual(ts.pickContact(s, "1").contact.id, 1);
  assert.strictEqual(ts.pickContact(s, 3).why, "the contact asked not to be contacted");
  assert.strictEqual(ts.pickContact(s, 4).why, "the contact has no email address");
  assert.strictEqual(ts.pickContact(Object.assign({}, s, { status: "blocked" })).why, "the supplier is marked Blocked");
  assert.strictEqual(ts.pickContact({ contacts: [s.contacts[2]] }).why, "the contact asked not to be contacted");
  assert.strictEqual(ts.pickContact({ contacts: [] }).why, "no contact has an email address");
  assert.strictEqual(ts.pickContact(null).why, "it is not in your list");
});

t("phase 2: last contact, dates and follow-up shortcuts", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  assert.strictEqual(ts.ago("2026-12-21T09:00:00", now), "today");
  assert.strictEqual(ts.ago("2026-12-20T09:00:00", now), "yesterday");
  assert.strictEqual(ts.ago("2026-12-11T12:00:00", now), "10 days ago");
  assert.strictEqual(ts.ago("2026-10-01T12:00:00", now), "2 months ago");
  assert.strictEqual(ts.ago("", now), "");
  assert.strictEqual(ts.lastContactText({ at: "2026-12-18T12:00:00", kind: "call" }, now), "Call · 3 days ago");
  assert.strictEqual(ts.lastContactText(null, now), "");
  assert.strictEqual(ts.shortDate("2027-01-05"), "5 Jan 2027");
  assert.strictEqual(ts.shortDate("nope"), "");
  assert.strictEqual(ts.addDays(7, Date.parse("2026-12-28T12:00:00")), "2027-01-04");
});

t("phase 2: the screen uses the server's routes and its permissions", () => {
  const src = fs.readFileSync(path.join(ROOT, "web", "team-suppliers.js"), "utf8");
  ["/api/team/suppliers/mail-setup", '"/api/team/suppliers/email", "POST"', '"/activity", "POST"', '"/api/team/tasks/"'].forEach((x) => assert.ok(src.includes(x), x));
  assert.ok(src.includes('if (!a || !BODY.contains(a) || !can("contact")) return;'), "links work as plain links without the permission");
  assert.ok(src.includes('ask("Send "'), "sending asks first");
  assert.ok(/c\.do_not_contact\) return '<span class="ts-dnc">Do not contact<\/span>'/.test(src), "no links for do-not-contact");
  const py = fs.readFileSync(path.join(ROOT, "tender_app", "blueprints", "team_bp.py"), "utf8");
  const send = py.slice(py.indexOf('"/api/team/suppliers/email"'), py.indexOf("# ── Roles and permissions"));
  assert.ok(send.includes('_sup_team("contact")') && send.includes("ts.pick_contact") && send.includes("ts.opt_out_line(company)"));
  assert.ok(send.includes("ts.PER_USER_DAILY") && send.includes('account["daily_cap"]'), "both daily limits");
});

(async () => {
  for (const [name, fn] of later) { await fn(); n++; console.log("ok -", name); }
  console.log(n + " passed");
})().catch((e) => { console.error(e); process.exit(1); });
