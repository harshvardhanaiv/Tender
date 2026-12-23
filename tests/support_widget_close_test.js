// Run: node tests/support_widget_close_test.js
// Live test 23 Dec, Support panel (web/support-widget.js), run for real against a small fake page:
//   1. The portal's own ✕ sends {type: "AIV_SUPPORT_WIDGET_CLOSE"} from the frame; it now closes the panel.
//      The same message from another site, from another window, or a different message, does nothing.
//   2. Closing the panel (✕, Escape, the portal's ✕) puts keyboard focus back on the Support button.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "web", "support-widget.js"), "utf8");
const HOST = "https://support.example.test";
let n = 0;
async function t(name, fn) { await fn(); n++; console.log("ok -", name); }

function fakePage() {
  const listeners = { window: {}, document: {} };
  const on = (where) => (type, fn) => { (listeners[where][type] = listeners[where][type] || []).push(fn); };
  const byId = {};
  let active = null;
  function el(tag) {
    const e = {
      tagName: tag.toUpperCase(), hidden: false, attrs: {}, children: [], _h: {}, className: "", id: "", textContent: "",
      offsetParent: {}, style: {},
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = v; },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      appendChild(c) { this.children.push(c); if (c.id) byId[c.id] = c; return c; },
      addEventListener(type, fn) { (this._h[type] = this._h[type] || []).push(fn); },
      click() { (this._h.click || []).forEach((fn) => fn({ target: this })); },
      focus() { active = this; },
      contains(x) { return x === this || this.children.includes(x) || this._parts.includes(x); },
      _parts: [],
      querySelector(sel) { return this._q[sel] || null; },
      _q: {},
    };
    if (tag === "iframe") e.contentWindow = { name: "portal frame" };
    return e;
  }
  const head = el("head"), body = el("body");
  const btn = el("button"); btn.id = "btnSupport"; byId.btnSupport = btn;
  const document = {
    readyState: "complete", head, body,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => {
      const e = el(tag);
      if (tag === "aside") {
        // the panel's innerHTML holds the close button and the note; give querySelector those two
        const close = el("button"), note = el("div");
        e._q["[data-sw-close]"] = close; e._q[".sw-panel__note"] = note; e._parts.push(close, note);
        Object.defineProperty(e, "innerHTML", { set() {}, get() { return ""; } });
      }
      return e;
    },
    addEventListener: on("document"),
    get activeElement() { return active; },
  };
  const window = {
    addEventListener: on("window"),
    console: { warn() {} },
  };
  const fetch = async (url) => ({
    ok: true,
    json: async () => (url.includes("context") ? { ok: true, enabled: true, mode: "embed", host: HOST }
                                               : { ok: true, url: HOST + "/embed?token=x", expires_in: 900 }),
  });
  const ctx = { window, document, fetch, setTimeout, URL, Promise, JSON, Date, Math, Number, Boolean, String, console };
  window.window = window;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const panel = () => body.children.find((c) => c.className === "sw-panel");
  const post = (data, origin, source) => (listeners.window.message || []).forEach((fn) => fn({ data, origin, source }));
  const key = (k) => (listeners.document.keydown || []).forEach((fn) => fn({ key: k, stopImmediatePropagation() {}, preventDefault() {} }));
  return { btn, panel, post, key, tick, focusOnBtn: () => document.activeElement === btn, setActive: (x) => { active = x; } };
}

async function openedPage() {
  const p = fakePage();
  await p.tick(); await p.tick();          // start(): context fetched, button wired
  p.btn.click();                           // open
  await p.tick(); await p.tick();          // embed token fetched, frame src set
  assert.ok(p.panel() && p.panel().hidden === false, "panel open");
  assert.strictEqual(p.btn.getAttribute("aria-expanded"), "true");
  return p;
}

(async () => {
  await t("the portal's ✕ message closes the panel and focus goes back to Support", async () => {
    const p = await openedPage();
    const frame = p.panel().children.find((c) => c.tagName === "IFRAME");
    p.setActive(frame);
    p.post('{"type":"AIV_SUPPORT_WIDGET_CLOSE"}', HOST, frame.contentWindow);   // exactly what the live portal sends
    assert.strictEqual(p.panel().hidden, true, "closed");
    assert.strictEqual(p.btn.getAttribute("aria-expanded"), "false");
    assert.ok(p.focusOnBtn(), "focus back on the Support button");
  });

  await t("the message as an object works too", async () => {
    const p = await openedPage();
    const frame = p.panel().children.find((c) => c.tagName === "IFRAME");
    p.post({ type: "AIV_SUPPORT_WIDGET_CLOSE" }, HOST, frame.contentWindow);
    assert.strictEqual(p.panel().hidden, true);
  });

  await t("other sites, other windows and other messages are ignored", async () => {
    const p = await openedPage();
    const frame = p.panel().children.find((c) => c.tagName === "IFRAME");
    p.post('{"type":"AIV_SUPPORT_WIDGET_CLOSE"}', "https://evil.example", frame.contentWindow);
    p.post('{"type":"AIV_SUPPORT_WIDGET_CLOSE"}', HOST, { name: "some other window" });
    p.post('{"type":"SOMETHING_ELSE"}', HOST, frame.contentWindow);
    p.post("not json", HOST, frame.contentWindow);
    p.post(null, HOST, frame.contentWindow);
    assert.strictEqual(p.panel().hidden, false, "still open");
  });

  await t("TenderFlow's ✕ and Escape also return focus to Support", async () => {
    let p = await openedPage();
    p.panel().querySelector("[data-sw-close]").click();
    assert.strictEqual(p.panel().hidden, true);
    assert.ok(p.focusOnBtn());
    p = await openedPage();
    p.setActive(null);
    p.key("Escape");
    assert.strictEqual(p.panel().hidden, true);
    assert.ok(p.focusOnBtn());
  });

  await t("a close message while the panel is shut changes nothing", async () => {
    const p = await openedPage();
    const frame = p.panel().children.find((c) => c.tagName === "IFRAME");
    p.btn.click();                                   // toggle shut
    assert.strictEqual(p.panel().hidden, true);
    const other = { focus() {} };
    p.setActive(other);
    p.post('{"type":"AIV_SUPPORT_WIDGET_CLOSE"}', HOST, frame.contentWindow);
    assert.ok(!p.focusOnBtn(), "focus is not pulled to the button when nothing closed");
  });

  console.log(n + " passed");
})().catch((e) => { console.error(e); process.exit(1); });
