"use strict";
// Sample states for the Growth Studio Social, Calls and Inbox panes and the services picker lists (odd and hostile data included).
const evil = `<img src=x onerror="alert(1)">'&"`;
const ready = { ready: true, mode: "test", wallet: { credits: 40, social_channels: ["linkedin", "facebook"], phone_numbers: 1 }, call_cap: 20 };
const live = { ready: true, mode: "live", wallet: { credits: 0, social_channels: [], phone_numbers: 0, phone_status: { active: 0 } }, call_cap: 5 };
const notReady = { ready: false, problem: "Outreach key missing " + evil, wallet: {} };
const own = { ready: false, problem: "Not connected", mail_accounts: [{ id: 3, from_email: "me@" + evil, is_default: true, verified: true, sent_today: 2, daily_cap: 50 }, { id: 4, from_email: "two@x.org", verified: false }], wallet: { mailboxes: [{ email: "box@o.io", can_send: false, status: "needs_warmup" }, { email: "ok@o.io", status: "active" }, { email: "" }] } };
const png = "data:image/png;base64,iVBORw0KGgo=";
const post = (o) => Object.assign({ id: 1, status: "needs_approval", channels: ["linkedin", "facebook"], prompt: "Announce it", caption: "Our new Leeds office opens 1 November", mode: "test",
  publish_at: "2026-11-01T09:00:00Z", image_url: "https://outreach.example/img/office.png", preview_url: "https://outreach.example/api/p/abc", published_url: null, variants: [], error: null }, o);
const postForm = (o) => Object.assign({ how: "ai", prompt: "Announce our new Leeds office opening", caption: "", polish: false, profileId: null, channels: ["linkedin"], publishAt: "", pictureKind: "ai", pictureNote: "", pictureData: null, pictureError: null, attempt: "a", busy: false, error: null, nonce: 1 }, o);
const edit = (o) => Object.assign({ time: "2026-11-01T09:00", kind: "text", note: "", caption: null, pictureData: null, pictureError: null, busy: false, error: null, nonce: 2 }, o);
const company = (o) => Object.assign({ status: "ok", profiles: [{ id: 7, name: "Acme " + evil, is_default: true }, { id: 8, name: "Beta Ltd" }], brief: null, hints: [] }, o);
const social = (o) => Object.assign({ status: "ok", posts: [post()], form: postForm(), refreshing: false, selectedId: 1, edit: edit(), company: company(), panel: "approve" }, o);
const callForm = (o) => Object.assign({ buyer: "Leeds City Council", number: "0113 496 0000", goal: "Ask who handles gas servicing", scriptId: "", instructions: "", questionsText: "", business: true, tps: true, attempt: "a", busy: false, error: null, lookupBusy: false, lookupNote: "", nonce: 3 }, o);
const calls = (o) => Object.assign({ status: "ok", list: [], form: callForm(), refreshing: false, scripts: [], details: {} }, o);
const ch = (o) => Object.assign({ status: "ok", info: ready, social: social(), calls: calls() }, o);

const channels = [
  { status: "idle" },
  { status: "loading", info: null },
  ch({ info: notReady }),
  ch({ status: "error", info: { ready: false, problem: "" }, error: "Server down " + evil }),
  ch({ info: { ready: true, mode: "test", wallet: {} } }),
  ch({ info: live }),
  ch(),
  ch({ social: social({ posts: [], status: "loading", selectedId: null }) }),
  ch({ social: social({ posts: [], status: "ok", selectedId: null, refreshing: true, company: company({ status: "idle" }) }) }),
  ch({ social: social({ company: company({ profiles: [], hints: ["Add your company " + evil] }) }) }),
  ch({ social: social({ company: company({ profiles: [] }) }) }),
  ch({ social: social({ form: postForm({ profileId: 7 }), company: company({ brief: { name: "Acme " + evil, where: "Leeds", about: "Boilers " + evil, website: "https://acme.example" }, hints: ["Short description " + evil] }) }) }),
  ch({ social: social({ form: postForm({ profileId: 8 }), company: company({ brief: { name: "Beta" } }) }) }),
  ch({ social: social({ form: postForm({ how: "mine", caption: "Hello " + evil, polish: true, channels: [] }) }) }),
  ch({ social: social({ form: postForm({ how: "mine", caption: "Hi", busy: true }) }) }),
  ch({ social: social({ form: postForm({ busy: true, error: "Refused " + evil, pictureKind: "none", publishAt: "2026-12-01T10:00" }) }) }),
  ch({ social: social({ form: postForm({ pictureKind: "mine", pictureData: png, pictureError: "Too big " + evil }) }) }),
  ch({ social: social({ form: postForm({ pictureKind: "mine", pictureData: "data:text/html,<b>" }) }) }),
  ch({ social: social({ form: postForm({ pictureOn: false, pictureKind: undefined, pictureNote: evil }) }) }),
  ch({ social: social({ panel: "edit" }) }),
  ch({ social: social({ panel: "edit", edit: edit({ caption: "Changed caption " + evil, pictureData: png }) }) }),
  ch({ social: social({ panel: "edit", edit: edit({ caption: "x".repeat(3001), busy: "caption" }) }) }),
  ch({ social: social({ panel: "edit", edit: edit({ pictureData: png, busy: "picture", error: "No " + evil }) }) }),
  ch({ social: social({ panel: "edit", posts: [post({ status: "writing", caption: "", image_url: null })] }) }),
  ch({ social: social({ panel: "ai", edit: edit({ kind: "both", note: evil, busy: "rewrite" }) }) }),
  ch({ social: social({ panel: "ai" }) }),
  ch({ social: social({ panel: "time", edit: edit({ time: "2026-11-02T10:00" }) }) }),
  ch({ social: social({ panel: "time", edit: edit({ time: "2026-11-02T10:00", busy: "time" }), posts: [post({ mode: "live", publish_at: null })] }) }),
  ch({ social: social({ panel: "nonsense", edit: edit({ time: "2026-11-02T10:00" }) }) }),
  ch({ social: social({ posts: [post({ status: "approved" })] }) }),
  ch({ social: social({ posts: [post({ status: "scheduled", publish_at: null })] }) }),
  ch({ social: social({ posts: [post({ status: "writing", caption: "" })] }) }),
  ch({ social: social({ posts: [post({ status: "published", published_url: "https://linkedin.com/p/1", preview_url: "javascript:alert(1)" })] }) }),
  ch({ social: social({ posts: [post({ status: "failed", caption: "", prompt: "", error: "Failed " + evil })] }) }),
  ch({ social: social({ posts: [post({ status: "weird_state", company_name: "Acme " + evil, image_url: "http://insecure/x.png", channels: [], prompt: "p".repeat(200),
    variants: [{ channel: "x", text: "Short " + evil }, { channel: "linkedin", text: "" }, null, { channel: "threads", text: "T" }] })] }) }),
  ch({ social: social({ selectedId: 2, posts: [post(), post({ id: 2, caption: "  many   spaces\n" + "w ".repeat(80), channels: ["twitter", "instagram"], publish_at: "bad" }), post({ id: evil, status: null })] }) }),
  ch({ calls: calls({ status: "loading" }) }),
  ch({ calls: calls({ refreshing: true, form: callForm({ buyer: "ab", lookupNote: "Found " + evil, error: "Refused " + evil, business: false }) }) }),
  ch({ calls: calls({ form: callForm({ lookupBusy: true, busy: true, scriptId: "s2", questionsText: "Q1\n" + evil, instructions: evil }), scripts: [{ id: "s1", name: "Intro" }, { id: "s2", name: evil }] }) }),
  ch({ calls: calls({ list: [
    { id: 1, status: "completed", buyer_name: "Leeds " + evil, number_masked: "0113 ••• 0000", duration_seconds: 125, mode: "live", outcome: "meeting_booked", meeting_booked: true, goal: "g".repeat(200) },
    { id: 2, status: "ringing", buyer_name: "York", duration_seconds: null, error: "Oops " + evil },
    { id: 3, status: "mystery_state", buyer_name: null, number_masked: null, outcome: "no_answer" },
  ], details: { 1: { answers: [{ key: "sites_managed", answer: "12 " + evil }], transcript: [{ who: "AI", text: "Hello" }, { text: evil }], has_recording: true }, 3: { answers: [], transcript: [] } } }) }),
  ch({ info: { ready: true, mode: "test", wallet: { credits: null, social_channels: ["linkedin"], phone_numbers: 2 } } }),
];

const row = (o) => Object.assign({ id: "m1", status: "replied", to: "procurement@leeds.gov.uk", buyer: "Leeds City Council", subject: "Gas servicing", campaign_name: "Spring", sent_at: "2026-11-01T09:00:00Z", replied_at: "2026-11-02T10:00:00Z", unread: true }, o);
const detail = (o) => Object.assign({ message: { id: "m1", status: "replied", subject: "Gas servicing", original: "Hello " + evil, replies: [{ from: "Ann <ann@leeds.gov.uk>", at: "2026-11-02T10:00:00Z", subject: "Re: Gas", text: "Thanks " + evil }] },
  reply_to: "procurement@leeds.gov.uk", target_id: 5, campaign: { id: 9 }, target_status: "replied", buyer: "Leeds", opt_out_hint: false }, o);
const inb = (o) => Object.assign({ status: "ok", info: ready, error: null, filter: "replies", q: "", items: [row()], nextCursor: null, loading: false, loadingMore: false, openId: null, details: {}, marked: [] }, o);
const inbox = [
  { status: "idle" },
  { status: "loading", info: null },
  inb({ info: notReady }),
  inb({ status: "ok", info: own }),
  inb({ status: "error", info: { ready: false }, error: "Down " + evil }),
  inb({ info: { ready: false, mail_account: { from_email: "solo@x.org", verified: true } } }),
  inb(),
  inb({ info: own.wallet ? Object.assign({}, own, { ready: true }) : own }),
  inb({ loading: true, items: [] }),
  inb({ error: "Broken " + evil, items: [] }),
  inb({ filter: "sent", items: [] }),
  inb({ filter: "bounced", items: [] }),
  inb({ filter: "all", items: [], q: evil }),
  inb({ error: "Partly " + evil, marked: ["Leeds " + evil], nextCursor: "c1", loading: true }),
  inb({ marked: ["A", "B"], nextCursor: "c1", loadingMore: true }),
  inb({ openId: "m1" }),
  inb({ openId: "m1", details: { m1: { error: "Gone " + evil } } }),
  inb({ openId: "m1", details: { m1: detail() } }),
  inb({ openId: "m1", details: { m1: detail({ opt_out_hint: true, buyer: evil, target_status: "sent" }) } }),
  inb({ openId: "m1", details: { m1: detail({ opt_out_hint: true, buyer: null, target_status: "opted_out", reply_to: "a@b.c, d@e.f" }) } }),
  inb({ openId: "m1", details: { m1: detail({ message: { status: "replied", replies: [] }, target_id: null }) } }),
  inb({ openId: "m1", details: { m1: detail({ message: { id: "m1", status: "bounced", bounce_reason: "No such user " + evil, replies: [{ text: "" }, { at: "not a date" }] }, target_status: "meeting" }) } }),
  inb({ openId: "m1", details: { m1: detail({ message: { id: "m1", status: "sent", subject: "Re: x" } }) } }),
  inb({ items: [row({ id: evil, status: "weird_status", buyer: null, to: null, subject: "", campaign_name: null, unread: false, replied_at: null }), row({ id: "m2", status: "bounced", buyer: "York", to: null, sent_at: null, replied_at: null })] }),
];

const svc = (o) => Object.assign({ ids: [], query: "", cpv: [], items: [] }, o);
const items = [
  { id: "cleaning", label: "Cleaning", hint: "Office cleaning", group: "Facilities" },
  { id: "service:3", label: "Pools " + evil, hint: "pool, 5041", group: "Your services", mine: true, custom: true, visibility: "suggested" },
  { id: "service:4", label: "Mine", hint: "", group: "Your services", mine: true, custom: true, visibility: "private" },
  { id: "service:9", label: "Shared", hint: evil, group: "Shared by other users", custom: true },
];
const services = [
  svc({ items }),
  svc({ items, ids: ["cleaning", "service:3"] }),
  svc({ items, query: "zz" }),
  svc({ items, query: "pool" }),
  svc({ items, query: "boiler", cpv: [] }),
  svc({ items, query: "boiler", cpv: [{ label: "Boiler servicing " + evil, cpv: "50721" + evil, awards: 12345 }, { label: "B", cpv: "1", awards: "7" }] }),
  svc({ items: [], query: "ab", cpv: [{ label: "x", cpv: "1", awards: 1 }] }),
];

module.exports = { channels, inbox, services, evil };
