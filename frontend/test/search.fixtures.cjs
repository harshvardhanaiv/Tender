"use strict";
// Sample models for the Tender search results list, pager and possible duplicates (odd and hostile data included).
// They have the shape resultsListModel(), paginationModel() and possibleDuplicatesModel() give (js/app/17-, 18-).
const evil = `<img src=x onerror="alert(1)">'&"`;
const days = (o) => Object.assign({ cls: "days-badge--normal", title: "Deadline: 2026-12-30", text: "16 days" }, o);
const track = (o) => Object.assign({ key: "find_tender:1", stage: "", label: "", color: "" }, o);
const base = (o) => Object.assign({
  key: "find_tender:1", critical: false, active: false, watchlist: false, selected: false,
  select: { checked: false, label: "Select Roads maintenance for export" },
  source: { code: "UK", label: "Find a Tender" },
  title: { href: "/tender/find_tender/1", error: false, text: "Roads maintenance" },
  match: "", track: track(), group: "", hidden: false,
}, o);
const row = (o) => base(Object.assign({
  scope: "all", watch: { key: "find_tender:1", on: false }, alert: null, distance: null, valueUnstated: false, edited: false,
  fit: { kind: "off" }, ai: null,
  buyer: { kind: "link", name: "Leeds City Council", display: "Leeds City Council", supplier: { find: "Leeds City Council", title: "Roads maintenance" } },
  place: { title: "Notice location: Leeds", text: "📍 Leeds" },
  value: { text: "£120,000", fromDesc: false, vat: "" }, procedure: "Open", published: "1 Dec 2026",
  days: days(), deadline: "30 Dec 2026", status: "Active", corrects: null,
}, o));
const card = (o) => base(Object.assign({ fit: null, days: days(), meta: [] }, o));

const rows = [
  row(),
  row({ critical: true, active: true, watchlist: true, selected: true, select: { checked: true, label: "Select " + evil + " for export" },
    watch: { key: evil, on: true }, track: track({ key: evil, stage: "watching", label: "Watching", color: "stage--watching" }),
    title: { href: "/t?x=" + evil, error: true, text: evil }, match: "description " + evil,
    alert: { red: true, tip: evil, text: "Form due" }, distance: { unknown: true, why: evil, text: "Checking distance…" },
    valueUnstated: true, edited: true,
    fit: { kind: "bar", score: 73, color: "fit-bar--strong", star: "⚡ ", tip: "⚡ Recalculated AI Deep Score: 73/100\n\nReasons:\n+ " + evil },
    ai: { score: 81, color: "fit-badge--strong" },
    buyer: { kind: "link", name: evil, display: evil, supplier: { name: evil, display: evil } }, place: { title: "Notice location: " + evil, text: "📍 " + evil + " (buyer)" },
    value: { text: evil, fromDesc: true, vat: "incl" }, procedure: evil, published: evil, days: days({ cls: "days-badge--critical", title: "Deadline: " + evil, text: "Today" }),
    deadline: evil, status: evil, corrects: { id: "012345-2026", url: "https://www.find-tender.service.gov.uk/Notice/012345-2026" }, group: "scope", hidden: true }),
  row({ fit: { kind: "none" }, buyer: { kind: "chain", display: "Acme Builders Ltd", chain: "Private / supply-chain opportunity" }, place: null,
    value: { text: "", fromDesc: false, vat: "" }, procedure: "", published: "", deadline: "", status: "", days: days({ cls: "days-badge--unknown", title: "No deadline stated", text: "No deadline" }) }),
  row({ buyer: { kind: "supOnly", supplier: { name: "Beta Ltd", display: "Beta" } }, value: { text: "£5", fromDesc: false, vat: "excl" }, distance: { unknown: false, why: "Measured", text: "12 miles" } }),
  row({ buyer: { kind: "na" }, fit: { kind: "bar", score: 0, color: "fit-bar--weak", star: "", tip: "Quick Fit: 0/100\n" }, ai: { score: 0, color: "fit-badge--weak" }, value: { text: "£1", fromDesc: false, vat: "other" } }),
  row({ title: { href: "", error: false, text: "x".repeat(600) }, match: "authority", group: "buyer" }),
  base({ scope: "supplier", watch: { key: "a", on: false }, alert: null, distance: null, valueUnstated: false, edited: false,
    buyer: { kind: "link", name: "St John's College", display: "St John's College" }, cells: ["£1,000", "Not available", "1 Dec 2026", evil] }),
  base({ scope: "supplier", watch: { key: "a", on: true }, alert: { red: false, tip: "Moved", text: "Changed" }, distance: null, valueUnstated: true, edited: false,
    buyer: { kind: "chain", display: evil, chain: "Private / supply-chain opportunity" }, cells: ["Not available", "Not available", "Not available", "Not available"] }),
  base({ scope: "supplier", watch: { key: "a", on: false }, alert: null, distance: null, valueUnstated: false, edited: true, buyer: { kind: "na" }, cells: ["", "3 years", "", ""] }),
  base({ scope: "buyer", watch: { key: "b", on: false }, alert: null, distance: null, valueUnstated: false, edited: false,
    supplier: { name: evil }, cells: ["£9", "Not available", "", "Open"] }),
  base({ scope: "buyer", watch: { key: "b", on: false }, alert: null, distance: { unknown: false, why: "x", text: "3 miles" }, valueUnstated: false, edited: false,
    supplier: { find: evil, title: evil }, cells: ["Not available", "", "", ""], critical: true }),
];

const meta = [
  { kind: "buyer", name: evil, display: evil },
  { kind: "buyerArea", place: "Leeds" },
  { kind: "placeFrom", place: evil, from: "buyer's address" },
  { kind: "place", location: evil, label: "Kent" },
  { kind: "place", location: "", label: "Kent" },
  { kind: "unstated" },
  { kind: "distance", badge: { unknown: false, why: evil, text: "4 miles" } },
  { kind: "valueUnstated" },
  { kind: "supplier", name: evil, display: evil },
  { kind: "findSuppliers", auth: "St John's College", title: evil },
  { kind: "value", text: "£1,000", fromDesc: true },
  { kind: "value", text: evil, fromDesc: false },
  { kind: "procedure", text: evil },
  { kind: "date", name: "Published", date: "1 Dec 2026" },
  { kind: "date", name: "Engagement deadline", date: evil },
  { kind: "edited" },
  { kind: "status", text: "Corrigendum", corrects: { id: "012345-2026", url: "https://www.find-tender.service.gov.uk/Notice/012345-2026" } },
  { kind: "status", text: evil, corrects: null },
  { kind: "nonsense" },
];
const cards = [
  card(),
  card({ critical: true, active: true, watchlist: true, selected: true, select: { checked: true, label: evil }, fit: { badge: null }, meta,
    title: { href: evil, error: true, text: evil }, match: evil, track: track({ stage: "won", label: "Won", color: "stage--won" }), group: "supplier", hidden: true }),
  card({ fit: { badge: { band: "strong", deep: true, score: 91, tip: evil } }, meta: meta.slice(0, 3), title: { href: "/x", error: false, text: "Untitled tender" } }),
  card({ fit: { badge: { band: "weak", deep: false, score: 12, tip: "Weak fit" } }, meta: meta.slice(9), days: days({ cls: "days-badge--past", text: "Closed" }) }),
  card({ fit: { badge: { band: "possible", deep: false, score: 55, tip: "" } } }),
  card({ fit: { badge: { band: "undefined", deep: false, score: "undefined", tip: "Weak fit — undefined/100 (quick estimate)" } }, track: track({ stage: "applied", label: "undefined", color: "undefined" }) }),
];

const group = (role, o) => ({ group: Object.assign({ role, icon: "📄", label: "Matched as Title", count: 3, collapsed: false }, o) });
const empty = (o) => Object.assign({ icon: "🔍", title: "Search public tenders", msg: "Enter a keyword above.", actions: [], suggest: null, form: false }, o);
const empties = [
  empty(),
  empty({ icon: "🧹", title: "3 results found, all hidden by your filters", msg: "Active filters: value range. " + evil, actions: [{ key: "value", label: "Remove the value range (3)" }, { key: evil, label: evil }] }),
  empty({ icon: "🏢", title: "Welcome! Let's get started", msg: "", form: true }),
  empty({ suggest: { name: "Acme " + evil, words: ["boilers", evil], cta: { terms: "boilers, " + evil, label: "Find tenders for Acme", note: "Searches " + evil }, intro: "Or try one word" } }),
  empty({ suggest: { name: "", words: ["roofing"], cta: null, intro: "Tenders for your profile" }, msg: `Nothing matched “${evil}”. Use "Show" above.` }),
];

const lists = [
  { view: "table", cols: 12, items: rows.map((r) => ({ row: r })), empty: null },
  { view: "table", cols: 12, items: [group("title"), { row: rows[0] }, group("scope", { collapsed: true, icon: "📝", label: evil, count: 0 }), { row: rows[1] }, { row: rows[1] }], empty: null },
  { view: "card", cols: 12, items: cards.map((c) => ({ row: c })), empty: null },
  { view: "card", cols: 9, items: [group("supplier", { collapsed: true }), { row: cards[1] }, group("portal"), { row: cards[0] }], empty: null },
  ...empties.flatMap((e) => [{ view: "table", cols: 12, items: [], empty: e }, { view: "card", cols: 12, items: [], empty: e }]),
];

const pager = (o) => Object.assign({ total: "120", start: "1", end: "25", totalPages: 5, cur: 1, size: "25", pages: [1, 2, 3, 4, 5] }, o);
const pagers = [
  pager(),
  pager({ total: "1,234", start: "101", end: "125", totalPages: 50, cur: 5, size: "25", pages: [1, 0, 3, 4, 5, 6, 7, 0, 50] }),
  pager({ total: "7", start: "1", end: "7", totalPages: 1, cur: 1, size: "all", pages: [1] }),
  pager({ totalPages: 3, cur: 3, size: "100", pages: [1, 2, 3] }),
  pager({ size: "50", cur: 2, pages: [1, 2, 3, 4, 5] }),
];

const dups = [
  { items: [{ title: "Roads", url: "https://x.example/1", meta: "· Find a Tender · Leeds · closes 2026-12-01", twin: { title: "Roads", portal: "Contracts Finder", why: "same buyer" } }] },
  { items: [{ title: evil, url: "", meta: "· " + evil, twin: { title: evil, portal: "another portal", why: evil } }, { title: "B", url: "https://y.example/2?a=1&b=2", meta: "· ", twin: { title: "", portal: "", why: "" } }] },
];

module.exports = { evil, rows, cards, lists, pagers, dups };
