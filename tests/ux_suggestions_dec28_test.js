"use strict";
/* Run: node tests/ux_suggestions_dec28_test.js
   28 Dec 2026: the 19 suggestions of the UX test, the parts that are decided in the page's own code. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const lines = app.split("\n");
function cut(first) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!/^}/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const one = (first) => { const l = lines.find((x) => x.startsWith(first)); assert.ok(l, first); return l; };
const run = (parts, names, globals = {}) => {
  const ctx = vm.createContext({ console, ...globals });
  vm.runInContext(parts.join("\n") + `\nObject.assign(this, { ${names.join(", ")} });`, ctx);
  return ctx;
};
const plain = (x) => JSON.parse(JSON.stringify(x));
let failed = 0, n = 0;
const test = (name, fn) => { n += 1; try { fn(); console.log("ok   ", name); } catch (e) { failed += 1; console.log("FAIL ", name, "\n", e.stack); } };

test("S3: what needs attention: late first, then the nearest; closed stages and far dates are left out", () => {
  const c = run([cut("function needsWhen("), cut("function pipelineNeedsModel(")], ["pipelineNeedsModel"],
    { dashDaysLeft: (d, now) => (d ? Math.round((Date.parse(String(d).slice(0, 10)) - now) / 864e5) : null) });
  const now = Date.parse("2027-01-01");
  const items = [{ tender_key: "a:1", stage: "bidding", title: "Roof", submission_deadline: "2027-01-04" }, { tender_key: "a:2", stage: "won", title: "Won", submission_deadline: "2027-01-02" },
    { tender_key: "a:3", title: "Far", submission_deadline: "2027-02-01" }];
  const dates = [{ tender_key: "a:1", kind: "clarification", iso: "2027-01-01" }, { tender_key: "a:3", kind: "site_visit", iso: "2027-01-02" }, { tender_key: "a:2", kind: "site_visit", iso: "2027-01-02" }];
  const m = plain(c.pipelineNeedsModel(items, [{ id: 7, title: "Method statement", due: "2026-12-30" }, { id: 8, rfq_id: 4, title: "Quotes due: Scaffold", due: "2027-01-06" }], dates, now, false));
  assert.deepEqual(m.rows.map((r) => [r.when, r.what, r.title, r.open, r.tone]), [["2 days overdue", "Task", "Method statement", "task", "late"], ["Today", "Last day for questions", "Roof", "tender", "soon"],
    ["Tomorrow", "Site visit", "Far", "tender", "soon"], ["In 3 days", "Deadline", "Roof", "tender", "week"], ["In 5 days", "Quotes due", "Scaffold", "rfq", "week"]]);
  assert.equal(c.pipelineNeedsModel([], [], [], now, false), null, "nothing to do: no empty box");
});

test("S7: only routine statements are standard declarations", () => {
  const { isStandardDeclaration: is } = run([cut("function isStandardDeclaration(")], ["isStandardDeclaration"]);
  for (const t of ["no conflicts of interest exist", "none of the mandatory exclusion grounds apply", "we have not colluded with any other bidder", "the information is complete and accurate",
    "the tender remains valid for 90 days", "we accept the terms and conditions"]) assert.ok(is(t), t);
  for (const t of ["ISO 9001 certificate is current", "public liability insurance of £10m", "our partner has no conflict of interest", "whether any conflict of interest exists", "the revised date for the tender to remain valid",
    "director's name", "GBP 2.1m turnover", "our sub-contractor accepts the terms and conditions", "4 apprentices", ""]) assert.ok(!is(t), t);
});

test("S7: confirming the declarations together shows every one first, and nothing goes in without a yes", () => {
  const i = app.indexOf('closest("#btnTodoConfirmDeclarations")'), part = app.slice(i, i + 1500);
  assert.ok(part.indexOf("showConfirm") > 0 && part.indexOf("showConfirm") < part.indexOf("resolveBidTodoText"));
  assert.match(part, /if \(!ok \|\| !_lastProposal\) return;/);
  assert.match(part, /all\.map\(it => "• " \+ text\(it\)\)/);
});

test("S7: the pill says how many need the user", () => {
  const { _todoPillText: t } = run([cut("function _todoPillText(")], ["_todoPillText"]);
  const it = (k) => ({ kind: k });
  assert.equal(t([it("input"), it("declare"), it("confirm")]), "⚠ 3 to confirm · 1 needs your input");
  assert.equal(t([it("declare")]), "⚠ 1 to confirm");
  assert.equal(t([]), "✓ Nothing to confirm");
});

test("S8: the button says what a bid costs, once, and nothing while the price is not known", () => {
  let cost = "10 credits";
  const c = run([one("const COSTED_BUTTONS") .includes("}") ? one("const COSTED_BUTTONS") : cut("const COSTED_BUTTONS"), cut("function withCost("), cut("function labelCostedButton(")], ["withCost", "labelCostedButton"],
    { creditCostText: (k) => (k === "download" ? "3 credits" : cost) });
  const b = { id: "btnRunBidAssistant", textContent: "Generate bid", title: "" };
  c.labelCostedButton(b); c.labelCostedButton(b);
  assert.equal(b.textContent, "Generate bid – 10 credits");
  assert.match(b.title, /3 credits for each Word or PDF download/);
  cost = "";
  assert.equal(c.withCost("Generate bid", "proposal"), "Generate bid");
  assert.ok(!/okText: "Generate anyway"/.test(app) && !app.includes("📝 Generate Bid Response"));
});

test("S9: a list that stays open for years is named so, and comes after tenders with a real deadline", () => {
  assert.match(cut("function daysLeftModel("), /Open list – join any time/);
  assert.match(app, /const MATCH_ORDER_NONE = 5;/);
  assert.match(app, /openlist:\s*\{[^}]*order: 6/);
});

test("S10: the extra columns are off until chosen, and a stored choice is read strictly", () => {
  assert.match(app, /const OPTIONAL_COLUMNS = \["source", ?"procedure", ?"published", ?"status"\]/);
  const css = read("pages.css");
  for (const id of ["source", "procedure", "published", "status"]) assert.ok(css.includes(`.tf-hide-${id} :is(col, th, td).col-${id}`), id);
});

test("S5: one Connections entry; both pages, both addresses and the account menu entries stay", () => {
  const html = read("index.html"), css = read("pages.css");
  assert.match(html, /id="btnIntegrations" class="tf-nav tf-nav--merged"/);
  assert.match(css, /\.tf-nav\.tf-nav--merged \{ display: none !important; \}/);
  const menu = html.slice(html.indexOf('id="profileDropdownMenu"'), html.indexOf('id="btnThemeToggle"'));
  assert.ok(menu.includes('id="btnProfile"') && menu.includes('id="navBilling"'), "My Profile and Billing are in the account menu");
  assert.equal(html.split('id="btnProfile"').length, 2);
  assert.match(app, /path: "\/integrations"/);
  assert.ok(read("connections.js").includes('data-goto-nav="btnIntegrations"') && read("team.js").includes('data-goto-nav="btnConnectionsNav"'));
  assert.match(app, /if \(data\.aiv_configured === false\)/, "an older server that does not say so hides nothing");
});

test("S12: a trade can be looked up in what suppliers won, and the choice stays while paging", () => {
  const { supplierHintsModel: m, supplierHintsHtml: h } = run([cut("function supplierHintsModel("), cut("function supplierHintsHtml(")], ["supplierHintsModel", "supplierHintsHtml"],
    { esc: (s) => String(s).replace(/</g, "&lt;") });
  assert.match(h(m({ can_widen: true }, "<b>roof")), /Find companies that won "&lt;b>roof" contracts/);
  assert.match(h(m({ widened: true }, "roof")), /data-supplier-names/);
  assert.equal(h(m({}, "14127456")), "");
  assert.match(cut("async function fetchAndRenderSuppliersList("), /_supplierWideQuery/);
});

test("S14, S15: phones get a Filters button on both pages, and a bottom bar of four", () => {
  assert.match(read("responsive-fixes.js"), /\["planningFilterBar", "supplierFilterBar"\]\.forEach\(addPageFiltersButton\)/);
  const html = read("index.html");
  const bar = html.slice(html.indexOf('id="tfTabbar"'), html.indexOf("</nav>", html.indexOf('id="tfTabbar"')));
  assert.deepEqual([...bar.matchAll(/data-tab-nav="(\w+)"/g)].map((x) => x[1]), ["navSearch", "btnDashboard", "btnTeam"]);
  assert.match(bar, /id="btnTabMore"/);
  assert.match(read("role.js"), /html\.role-buyer #tfTabbar/);
});

test("S16, S17: the page's gold for main buttons, and small grey text that can be read", () => {
  const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const mute = read("theme.css").match(/--mute: (#[0-9A-Fa-f]{6})/)[1], paper = (read("theme.css").match(/--paper: (#[0-9A-Fa-f]{6})/) || [, "#F4F6FA"])[1];
  assert.ok(ratio(mute, "#FFFFFF") >= 4.5 && ratio(mute, paper) >= 4.5, `${mute} on white ${ratio(mute, "#FFFFFF").toFixed(2)}, on ${paper} ${ratio(mute, paper).toFixed(2)}`);
  assert.match(read("pages.css"), /\.tm-btn--p, \.gs-btn--primary, \.cx-btn--primary[^{]*\{\s*background: var\(--pg-gold\) !important/);
});

test("S18: an old charge with no name says so", () => {
  assert.match(app, /x\.tender \|\| \(n < 0 \? "Not recorded" : "—"\)/);
});

console.log(`${n - failed} of ${n} passed`);
process.exitCode = failed ? 1 : 0;
