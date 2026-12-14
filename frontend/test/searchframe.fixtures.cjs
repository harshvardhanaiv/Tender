"use strict";
// Sample models for what stands around the Tender search results (odd and hostile data included): the loading rows,
// the line above the results and the bars that say what a filter hides. They have the shape searchWait's model,
// resultsTotalModel() and the hidden-hint models give (js/app/12-results-status.js, 26-date-status-filters.js).
const evil = `<img src=x onerror="alert(1)">'&"`;
const note = (still, advice) => ({ still, advice });
const waits = [];
for (const card of [false, true]) {
  for (const skeletons of [true, false]) {
    for (const n of [note(false, []), note(true, []), note(false, ["Only the first five phrases are searched."]), note(true, [evil, "Use commas"])]) {
      waits.push({ card, note: n, skeletons });
    }
  }
}

const count = (n, one) => ({ n, one });
const total = (o) => Object.assign({
  main: "1,234 tenders", sub: "Across 6 portals in 2 countries", recon: "", index: "", pendingNew: null, partial: null, unchecked: null,
  hidden: null, loose: null, terms: null, profileNote: null, advice: [], leftOut: null,
}, o);
const term = (o) => Object.assign({ term: "roads", count: "12", hidden: "", tip: "roads", active: false }, o);
const totals = [
  total(),
  total({ main: "0 tenders", sub: "2 of 3 portals answered" }),
  total({ index: "Find a Tender: stored list from 5 min ago, live search still running" }),
  total({ pendingNew: count("1", true) }),
  total({ pendingNew: count("1,500", false), partial: count("1", true), unchecked: count("3", false) }),
  total({ partial: count("12", false), unchecked: count("1", true) }),
  total({ hidden: { n: "280", what: "tenders (105 still open, 175 closed with no award notice)", why: "You are looking at Awarded, which leaves out tenders that are still open" } }),
  total({ hidden: { n: "1", what: "closed or awarded tender", why: "You are looking at Opportunities, which lists only tenders you can still bid for" }, loose: { what: "12 weaker matches not counted", press: "Show them" } }),
  total({ loose: { what: "1 weaker match included in this count", press: "Hide it" } }),
  total({ terms: [term(), term({ term: "bridges", count: "0", hidden: "1", tip: "bridges: 0 shown, 1 hidden by your filters", active: true })] }),
  total({ terms: [term({ term: evil, tip: evil }), term({ term: "a&b" })], profileNote: { name: "Acme <Ltd>" } }),
  total({ profileNote: { name: evil } }),
  total({ advice: ["Only the first five phrases are searched.", evil] }),
  total({ leftOut: "six, seven" }),
  total({ leftOut: "" }),
  total({ leftOut: evil, advice: ["x"], terms: [term(), term({ term: "y" })] }),
  total({
    main: evil, sub: evil, index: evil, pendingNew: count(evil, false), partial: count(evil, false), unchecked: count(evil, true),
    hidden: { n: evil, what: evil, why: evil }, loose: { what: evil, press: evil }, terms: [term({ term: evil, count: evil, hidden: evil, tip: evil })],
    profileNote: { name: evil }, advice: [evil], leftOut: evil,
  }),
];

const hints = [
  { kind: "unstated", m: count("1", true) },
  { kind: "unstated", m: count("1,204", false) },
  { kind: "value", m: count("1", true) },
  { kind: "value", m: count("37", false) },
  { kind: "distance", m: { unknown: count("1", true), partly: null } },
  { kind: "distance", m: { unknown: null, partly: count("4", false) } },
  { kind: "distance", m: { unknown: count("2,000", false), partly: count("1", true) } },
  { kind: "unstated", m: count(evil, false) },
  { kind: "value", m: count(evil, true) },
  { kind: "distance", m: { unknown: count(evil, false), partly: count(evil, false) } },
];

// A few header models written out by hand, with what no real column has (the real ones are made by tableHeaderModel())
const col = (o) => Object.assign({
  id: "title", cls: "col-title", key: "col-title", sortable: true, sorted: false, label: "Title", text: "Title ↕", colWidth: "320px",
  thWidth: "", thId: "th_title", resizer: true, resizing: false, tip: "",
}, o);
const heads = [
  { cols: [col({ id: "select", cls: "col-select", key: "col-select", sortable: false, label: "", text: "", thId: "", tip: evil }), col({ label: evil, text: evil + " ↑", sorted: true, thWidth: "333px", resizing: true }), col({ id: "x", cls: "col-x", key: "col-x", sortable: false, label: evil, text: evil, thId: "", resizer: false, colWidth: "12px" })] },
  { cols: [col({ id: "fit", cls: "col-fit", key: "col-fit", label: "Keyword Score", text: "Keyword Score ↓", thId: "thFit", sorted: true }), col({ id: "watchlist", cls: "col-watchlist", key: "col-watchlist", sortable: false, text: "", thId: "", thWidth: "40px" })] },
];

module.exports = { evil, waits, totals, hints, heads };
