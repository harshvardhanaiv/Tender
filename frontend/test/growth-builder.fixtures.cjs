// Odd and hostile campaigns for the builder tests: the HTML of builderPaneHtml() and BuilderPane must match for all of them.
const EVIL = `<img src=x onerror=alert(1)>"'><script>alert(2)</script> & O'Neill`;
const target = (i, extra) => ({
  id: i, buyer_name: i === 2 ? EVIL : "Buyer " + i, signal_label: "Contract renewal", signal_type: ["renewal", "development", "engagement", "odd"][i % 4], headline: i % 2 ? "Ends soon " + EVIL : "",
  included: i !== 3, opted_out: i === 4, contact_email: i % 3 === 0 ? "procurement@b" + i + ".gov.uk" : "", personal_email: i === 6, status: ["not_sent", "sent", "replied", "meeting", "opted_out"][i % 5],
  contact_found: i === 0 ? { source: "notice", url: "https://n.example/" + i } : i === 6 ? { source: "website", url: "javascript:x" } : null,
  links: i === 1 ? [{ url: "https://notice.example/1?a=1&b=2" }] : i === 5 ? [{ url: "javascript:alert(1)" }] : [],
  _lookup: [undefined, "looking", "personal_only", "not_found", undefined, "personal_only", undefined, "not_found"][i % 8],
  _suggest: i === 2 ? { email: "jo." + EVIL + "@x.gov.uk", source: "website" } : i === 5 ? null : undefined, ...extra,
});
const targets = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => target(i));
const campaign = (extra) => ({ id: 7, name: "Spring " + EVIL, status: "active", channel: "email", channel_label: "Email", subject: "Hello {{buyer_name}}", body: "Line one\n\nLine <two> & 'three'", body_html: "",
  profile_id: 3, profile_name: "Acme", category_label: "Cleaning", ...extra });
const detail = (extra, cextra) => ({ campaign: campaign(cextra), targets, eligible: 3, sender: { company_name: "Acme" }, attachments: [], warnings: [{ text: "Warn " + EVIL }], ...extra });
const options = { channels: [{ id: "email", label: "Email" }, { id: "post", label: "Post" }], credit_cost_draft: 2,
  merge_fields: [{ name: "buyer_name", label: "Buyer", types: ["renewal"] }, { name: "dev", label: "Dev " + EVIL, types: ["development"] }, { name: "x", label: "X", types: ["funding"] }] };
const profiles = [{ id: 3, name: "Acme" }, { id: 4, name: EVIL }];
const own = (extra) => ({ id: 11, from_email: "bids@acme.example", verified: true, is_default: true, daily_cap: 40, sent_today: 3, reply_to: "", ...extra });
const infos = {
  none: { ready: false, problem: "Not connected " + EVIL },
  own: { ready: false, mail_accounts: [own()] },
  ownTwo: { ready: false, mail_accounts: [own(), own({ id: 12, from_email: "b2@acme.example", is_default: false, reply_to: "r@acme.example" })] },
  live: { ready: true, mode: "live", max_per_push: 10, wallet: { credits: 50, mailboxes: [{ id: "m1", email: "a@o.example" }, { email: "b@o.example", can_send: false }, { email: "c@o.example" }] } },
  test: { ready: true, mode: "test", wallet: { mailboxes: [{ id: "m1", email: "a@o.example" }] } },
  testNoBox: { ready: true, mode: "test", wallet: {} },
  liveOwn: { ready: true, mode: "live", wallet: { mailboxes: [] }, mail_accounts: [own()] },
};
const outreach = (info, extra) => ({ status: "ok", info, drafts: [], last: null, pushing: false, refreshing: false, personal: false, error: null, ...extra });
const drafts = [{ buyer: EVIL, mode: "smtp", outreach_id: null }, { buyer: "B", outreach_id: "o-1", approval: "approved", status: "Delivered", sent: 1, replies: 0 },
  { buyer: "C", outreach_id: "o-2", approval: "sent_now", sent: null, error: "Bounced " + EVIL }, { buyer: "D", outreach_id: "o-3", approval: "pending" }];
const lasts = [
  { mode: "smtp", sent: [1, 2], mailbox: "bids@" + EVIL, failed: [{ reason: "x" }], warnings: ["W " + EVIL], skipped: [{ buyer: EVIL, reason: "opted out" }] },
  { mode: "live", route: "single", sent: [{ from: "a@o.example" }], stopped: "Limit", deferred: 2 },
  { mode: "test", route: "single", sent: [{}], failed: [{ reason: "Limit" }, { reason: "y" }], stopped: "Limit" },
  { mode: "test", route: "campaign", sent: [1, 2, 3] },
];
const seen = [{ buyer: EVIL, mailbox: "a@o", mailbox_id: "mb-1" }, { buyer: "B", fields: ["from", "to"] }, { buyer: "C" }];
const preview = { to: "p@b.gov.uk", target_id: 0, subject: "Hi " + EVIL, body: "Body " + EVIL, html: "<p>Rich " + EVIL + "</p>", attachments: [{ name: "a.pdf" }, { name: EVIL }], missing: ["contact_name"], unknown: ["typo", EVIL] };
const base = { status: "ok", options, profiles, filterCategory: "Cleaning", rightTab: "preview", buyerFilter: "all", aiNote: "", drafting: false, dirty: false, previewTarget: 0 };
const M = [
  { status: "loading" }, { status: "error", error: EVIL }, { status: "ok" },
  { ...base, detail: detail(), outreach: { status: "idle" } },
  { ...base, detail: detail(), outreach: outreach(infos.none, { drafts }), preview, dirty: true, rightTab: "message", aiNote: EVIL, drafting: true, draft: { subject: "S " + EVIL, body: "B", html: "<p>Edited</p>" } },
  { ...base, detail: detail({ attachments: [{ id: 1, name: EVIL, size: 2048 }, { id: 2, name: "big.pdf", size: 3500000 }], sender: {} }, { status: "draft", profile_id: null, profile_name: null }),
    outreach: outreach(infos.own, { last: lasts[0], drafts: drafts.slice(0, 1), mailbox: "smtp" }), preview: { ...preview, to: "", html: "", attachments: [] }, buyerFilter: "ready", filterCategory: "Roofing" },
  { ...base, detail: detail({}, { category_label: "Cleaning + Roofing + Windows" }), outreach: outreach(infos.ownTwo, { mailbox: "smtp:12", personal: true, pushing: true }), buyerFilter: "needs", filterCategory: "Roofing", previewTarget: 99 },
  { ...base, detail: detail({ eligible: 0 }, { profile_id: 99, profile_name: "Gone Ltd" }), outreach: outreach(infos.live, { drafts, last: lasts[1], seen, refreshing: true, mailbox: "" }), profiles: [], preview },
  { ...base, detail: detail({ targets: [] }), outreach: outreach(infos.test, { last: lasts[2], drafts: drafts.slice(1, 3) }), options: { channels: null } },
  { ...base, detail: detail(), outreach: outreach(infos.testNoBox, { last: lasts[3] }), preview, options: undefined, profiles: undefined },
  { ...base, detail: detail({ targets: targets.map((t) => ({ ...t, included: true, opted_out: false, contact_email: "x@y" })) }), outreach: outreach(infos.liveOwn, { mailbox: "m1" }), dirty: false },
  { ...base, detail: detail({ attachments: [{ id: 3, name: "f", size: 10 }] }), outreach: outreach(infos.live, { mailbox: "m1" }), previewError: "Could not " + EVIL },
  { ...base, detail: detail(), outreach: { status: "loading", info: null } },
  { ...base, detail: detail(), outreach: { status: "error", info: { ready: false, problem: "Down" }, error: "Down" } },
];
M.push({ ...base, detail: detail(), outreach: outreach(infos.live, { mailbox: "m1" }), mcText: "*|FNAME|* " + EVIL, resetNonce: 3, draftVersion: 2 });
module.exports = { M, EVIL, infos, lasts, seen, drafts, targets, preview };
