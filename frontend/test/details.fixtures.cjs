"use strict";
// Sample models for the tender details panel (odd and hostile data included). They have the shape detailsPanelModel()
// in js/app/18-results-render.js gives, and its parts (detailsHeroModel, deadlineBannerModel, fitPanelModel,
// trackPanelModel, snippetDetailsModel, noticeDetailsModel).
const evil = `<img src=x onerror="alert(1)">'&"`;
const days = (o) => Object.assign({ cls: "days-badge--normal", title: "Deadline: 2026-12-30", text: "16 days" }, o);

const heroes = [
  { chip: "Find a Tender", title: "Roads maintenance", auth: "Leeds City Council", linked: null, timing: "Ends 30 Dec 2026", editDeadline: false, fit: "Keyword match · 64" },
  { chip: "", title: evil, auth: null, linked: null, timing: "No deadline", editDeadline: true, fit: "Not scored" },
  { chip: evil, title: "x".repeat(400), auth: evil, timing: evil, editDeadline: false, fit: "Strong fit · 91",
    linked: { newer: { label: evil, date: "9 Jan 2027" }, items: [{ url: "https://ted.example/1?a=" + evil, label: "TED" }, { url: "", label: evil }, { url: "", label: "" }] } },
  { chip: "Awarded", title: "Cleaning", auth: "", timing: "Awarded", editDeadline: false, fit: "Weak fit · 12",
    linked: { newer: null, items: [{ url: "https://x.example/", label: "Contracts Finder" }] } },
];

const deadlines = [null, { date: "2026-12-01" }, { date: evil }, { date: "Closed" }];

const stages = (active) => ["watching", "bidding", "submitted", "won", "lost"].map((s) => ({
  stage: s, color: "stage--" + s, label: s[0].toUpperCase() + s.slice(1), active: s === active }));

const fits = [
  null,
  { off: true },
  { off: false, quick: { score: "—", band: "weak" }, left: "offer", deep: null, banner: null, good: [], advisory: [] },
  { off: false, quick: { score: "64", band: "possible" }, left: "loading", deep: null, banner: null, good: [], advisory: [] },
  { off: false, quick: { score: "0", band: "weak" }, left: "closed", deep: null, banner: null, good: [], advisory: [] },
  { off: false, quick: { score: "81", band: "strong" }, left: "deep", deep: { score: "32", band: "weak", label: "Weak fit", title: "★ AI bid check", desc: "Your evidence for each thing the buyer asks for", note: "The AI fit check gave <72> before & so on" },
    banner: { warning: true, gaps: evil }, good: [evil, "Local office"], advisory: [{ gap: evil, suggestion: evil }, { gap: "No ISO 9001", suggestion: null }, { gap: "", suggestion: "" }] },
  { off: false, quick: { score: "40", band: "weak" }, left: "deep", deep: { score: "88", band: "strong", label: "Strong fit", title: "★ AI fit check", desc: null, note: "" },
    banner: { warning: false, gaps: "" }, good: [], advisory: [] },
  { off: false, quick: { score: "undefined", band: "undefined" }, left: "deep", deep: { score: "undefined", band: "undefined", label: "Weak fit" },
    banner: { warning: false, gaps: "" }, good: ["only strengths"], advisory: [] },
];

const tracks = [
  null,
  { key: "find_tender:1", stage: "", label: "Track this tender", stages: stages(""), notes: "" },
  { key: evil, stage: "bidding", label: "Tracking: Bidding", stages: stages("bidding"), notes: evil + "\nsecond line" },
  { key: "St John's \"College\"", stage: "odd", label: "Tracking: undefined", stages: stages(""), notes: "" },
];

const banners = [
  { portal: "Find a Tender", url: "https://www.find-tender.service.gov.uk/Notice/1", title: "Bad Page parameters" },
  { portal: evil, url: "", title: evil },
];

const snippets = [
  { banner: null, source: "Find a Tender", place: "Leeds", auth: "Leeds City Council", supplier: "", findTitle: "Roads", match: "", error: null, desc: "No description available.", notice: "" },
  { banner: banners[1], source: evil, place: "", auth: evil, supplier: evil, findTitle: evil, match: evil, error: { url: "https://x.example/" + evil, site: evil }, desc: evil, notice: "https://x.example/n" },
  { banner: banners[0], source: "", place: evil, auth: "", supplier: "", findTitle: "", match: "", error: { url: "", site: "Source Site" }, desc: "x", notice: "" },
  { banner: null, source: "PCS", place: "Fife", auth: "St John's College", supplier: "", findTitle: "", match: "title", error: null, desc: evil, notice: evil },
];

const item = (o) => o;
const notices = [
  { banner: null, source: "Find a Tender", days: days(), deadline: "30 Dec 2026", place: "Leeds", placeTitle: "Leeds, LS1", fallback: null,
    items: [
      item({ kind: "supplier", label: "Awarded Supplier", name: "Beta Ltd" }),
      item({ kind: "buyer", label: "Contracting Authority", name: "Leeds City Council" }),
      item({ kind: "text", label: "Description", text: "Resurfacing\n\nof roads" }),
      item({ kind: "value", label: "Estimated Value", text: "£120,000", vat: "excl", vatUnstated: false, gross: { text: "£144,000", listed: true } }),
      item({ kind: "value", label: "Estimated Value", text: "£5", vat: "incl", vatUnstated: false, gross: null }),
      item({ kind: "value", label: "Estimated Value", text: "£9", vat: "", vatUnstated: true, gross: { text: "£10", listed: false } }),
      item({ kind: "value", label: "Estimated Value", text: "TBC", vat: "", vatUnstated: false, gross: null }),
      item({ kind: "link", label: "Tender URL", url: "https://www.find-tender.service.gov.uk/Notice/1" }),
      item({ kind: "text", label: "Publication / invitation date", text: "1 Dec 2026" }),
    ] },
  { banner: banners[1], source: "", days: days({ cls: "days-badge--past", title: evil, text: "Closed" }), deadline: evil, place: "", placeTitle: evil, fallback: null,
    items: [
      item({ kind: "portalError", label: "Description", url: "https://x.example/" + evil, site: evil, raw: evil + "\n  raw page  " }),
      item({ kind: "supplier", label: "Awarded Supplier", name: evil }),
      item({ kind: "buyer", label: "Contracting Authority", name: evil }),
      item({ kind: "link", label: "TED notice links", url: "https://ted.example/?q=" + evil }),
      item({ kind: "text", label: evil, text: evil }),
    ] },
  { banner: banners[0], source: "eTenders", days: days({ cls: "days-badge--unknown", text: "No deadline" }), deadline: "", place: "Dublin", placeTitle: null,
    items: [item({ kind: "portalError", label: "Description", url: "", site: "Source Site", raw: "Bad page" })], fallback: null },
  { banner: null, source: "", days: days(), deadline: "", place: "", placeTitle: null, items: [],
    fallback: { title: evil, portal: evil, url: "https://x.example/" + evil } },
  { banner: null, source: "SAM.gov", days: days(), deadline: "", place: "", placeTitle: "", items: [],
    fallback: { title: "Tender Opportunity", portal: "Public Portal", url: "" } },
];

const panels = [{ loading: true }];
let n = 0;
for (let i = 0; i < 12; i++) {
  panels.push({
    loading: false, nonce: ++n,
    hero: i % 5 === 4 ? null : heroes[i % heroes.length],
    deadline: deadlines[i % deadlines.length],
    fit: fits[i % fits.length],
    track: tracks[i % tracks.length],
    notice: i % 2 ? notices[i % notices.length] : null,
    snippet: i % 2 ? null : snippets[i % snippets.length],
  });
}

module.exports = { evil, heroes, deadlines, fits, tracks, snippets, notices, panels };
