// Support on signed-in pages. The server says what to show (/api/support/context):
//  - "embed" (SUPPORT_API_KEY set): the AIV Support Portal in a side panel. Opening it asks the server for a short-lived
//    signed address (/api/support/embed-token); the API key stays on the server and nothing in the address names the user.
//  - "widget" (older setup, until the key is set): the portal's own widget script, told who is signed in.
// The top bar's Support button (#btnSupport, index.html) opens it; pages without that button get a small floating one.
// Signed-out visitors and a turned-off support load nothing.
(function () {
  "use strict";
  if (window.__tfSupportWidget) return;
  window.__tfSupportWidget = true;

  var host = "";
  var mode = "";
  var ready = false;   // widget mode: the portal's script has loaded
  // toggle first: a second click on the top-bar button closes the drawer again
  var OPENERS = ["toggle", "open", "show"];

  // ── embed mode: the panel ──────────────────────────────────────────────────────────────────────────────────────────
  var panel = null;
  var frame = null;
  var note = null;
  var tokenUntil = 0;   // ms: the address in the frame is good until then (less a minute)
  var loading = false;

  function addStyle() {
    if (document.getElementById("swBtnStyle")) return;
    var st = document.createElement("style");
    st.id = "swBtnStyle";
    st.textContent = ".sw-btn{display:inline-flex;align-items:center;gap:6px}.sw-btn[hidden]{display:none}"
      + "@media (max-width:760px){.sw-btn__label{display:none}}"
      + ".sw-panel{position:fixed;top:0;right:0;bottom:0;width:min(460px,100vw);background:#fff;z-index:2147483000;"
      + "box-shadow:-8px 0 30px rgba(15,23,42,.18);display:flex;flex-direction:column;border-left:1px solid #e2e8f0}"
      + ".sw-panel[hidden]{display:none}"
      + ".sw-panel__head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e2e8f0;"
      + "font:600 15px/1.3 Inter,-apple-system,sans-serif;color:#0f172a}"
      + ".sw-panel__title{flex:1}"
      + ".sw-panel__btn{border:0;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:4px 8px;"
      + "border-radius:6px;color:#475569}.sw-panel__btn:hover{background:#f1f5f9}"
      + ".sw-panel__note{padding:14px 16px;font:14px/1.5 Inter,-apple-system,sans-serif;color:#475569}"
      + ".sw-panel__note[hidden]{display:none}"
      + ".sw-panel__frame{flex:1;border:0;width:100%}"
      + ".sw-float{position:fixed;right:18px;bottom:18px;z-index:2147482999;border:0;border-radius:999px;padding:10px 16px;"
      + "background:#4f46e5;color:#fff;font:600 14px/1 Inter,-apple-system,sans-serif;cursor:pointer;"
      + "box-shadow:0 6px 18px rgba(79,70,229,.35)}";
    document.head.appendChild(st);
  }

  function buildPanel() {
    if (panel) return;
    addStyle();
    panel = document.createElement("aside");
    panel.className = "sw-panel";
    panel.id = "supportPanel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Support");
    panel.hidden = true;
    panel.innerHTML = '<div class="sw-panel__head"><span class="sw-panel__title">Support</span>'
      + '<button type="button" class="sw-panel__btn" data-sw-close aria-label="Close support" title="Close">\u2715</button></div>'
      + '<div class="sw-panel__note" role="status"></div>';
    note = panel.querySelector(".sw-panel__note");
    frame = document.createElement("iframe");
    frame.className = "sw-panel__frame";
    frame.title = "Support";
    frame.setAttribute("allow", "clipboard-write");
    frame.hidden = true;
    panel.appendChild(frame);
    panel.querySelector("[data-sw-close]").addEventListener("click", closePanel);
    document.body.appendChild(panel);
  }

  function showNote(text) {
    note.textContent = text;
    note.hidden = !text;
  }

  function panelOpen() { return Boolean(panel && !panel.hidden); }

  function opener() { return document.getElementById("btnSupport") || document.getElementById("btnSupportFloat"); }

  function closePanel() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    var btn = opener();
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
      // live test 23 Dec: keyboard users were left nowhere after closing; go back to the button that opened it
      if (btn.offsetParent !== null) { try { btn.focus(); } catch (e) { /* ignore */ } }
    }
  }

  // The portal's own ✕ (inside the frame) sends {type: "AIV_SUPPORT_WIDGET_CLOSE"}; live test 23 Dec: nothing listened, so
  // it did nothing. Only that message, only from our frame and only from the support host, closes the panel.
  function isCloseMessage(data) {
    if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { return false; } }
    return Boolean(data && typeof data === "object" && data.type === "AIV_SUPPORT_WIDGET_CLOSE");
  }
  function hostOrigin() { try { return new URL(host).origin; } catch (e) { return ""; } }
  window.addEventListener("message", function (e) {
    if (!frame || e.source !== frame.contentWindow || !panelOpen()) return;
    if (!host || e.origin !== hostOrigin()) return;
    if (isCloseMessage(e.data)) closePanel();
  });

  function openPanel() {
    buildPanel();
    panel.hidden = false;
    var btn = opener();
    if (btn) btn.setAttribute("aria-expanded", "true");
    // the page in the frame keeps its own place between opens; a new address only once the old one has run out
    if (frame.src && Date.now() < tokenUntil) return;
    if (loading) return;
    loading = true;
    frame.hidden = true;
    showNote("Opening support\u2026");
    fetch("/api/support/embed-token", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (d) {
        if (!d || !d.ok || !d.url) throw new Error((d && d.error) || "Support could not be opened just now. Please try again in a minute.");
        tokenUntil = Date.now() + Math.max(60, (Number(d.expires_in) || 900) - 60) * 1000;
        frame.src = d.url;
        frame.hidden = false;
        showNote("");
      })
      .catch(function (err) { showNote((err && err.message) || "Support could not be opened just now."); })
      .then(function () { loading = false; });
  }

  function togglePanel() { if (panelOpen()) closePanel(); else openPanel(); }

  // Escape closes the panel first, not the page under it
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panelOpen()) { e.stopImmediatePropagation(); e.preventDefault(); closePanel(); }
  }, true);

  // A support message in Messages ("Support replied on TEND-12") opens the panel
  window.TFMessageCenter = window.TFMessageCenter || { open: {} };
  window.TFMessageCenter.open = window.TFMessageCenter.open || {};
  window.TFMessageCenter.open.support = function () { if (mode === "embed") openPanel(); else openSupport(); };

  // ── widget mode (older setup) ──────────────────────────────────────────────────────────────────────────────────────
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = function () { reject(new Error("support widget did not load")); };
      document.head.appendChild(s);
    });
  }

  // Opens the widget through whichever opener it offers; false when it offers none.
  function openWidget() {
    var w = window.AivSupport;
    if (!ready || !w) return false;
    for (var i = 0; i < OPENERS.length; i++) {
      if (typeof w[OPENERS[i]] === "function") {
        try { w[OPENERS[i]](); return true; } catch (e) { /* try the next */ }
      }
    }
    return false;
  }

  function openSupport() {
    if (mode === "embed") { togglePanel(); return; }
    if (!openWidget() && host) window.open(host, "_blank", "noopener");
  }

  function wireButton() {
    addStyle();
    var btn = document.getElementById("btnSupport");
    if (!btn && mode === "embed") {
      // pages without the top bar (Pricing, Buyer workspace): a small button of our own
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "btnSupportFloat";
      btn.className = "sw-float";
      btn.textContent = "Support";
      btn.setAttribute("aria-label", "Support");
      document.body.appendChild(btn);
    }
    if (!btn) return;
    btn.hidden = false;
    if (btn.__swWired) return;
    btn.__swWired = true;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.addEventListener("click", openSupport);
  }

  function start() {
    fetch("/api/support/context", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (ctx) {
        if (!ctx || !ctx.enabled || !ctx.host) return null;
        host = ctx.host;
        mode = ctx.mode === "embed" ? "embed" : "widget";
        if (mode === "embed") { wireButton(); return null; }
        if (!ctx.email) return null;
        wireButton();
        return loadScript(ctx.host + "/aiv-support-widget.js").then(function () {
          if (!window.AivSupport || typeof window.AivSupport.init !== "function") return;
          window.AivSupport.init({
            host: ctx.host,
            email: ctx.email,
            name: ctx.name || "",
            company: ctx.company || "",
            tenant: ctx.tenant || "default",
            // pages with the top-bar Support button don't need the widget's own floating button as well
            button: !document.getElementById("btnSupport"),
          });
          ready = true;
        });
      })
      .catch(function (err) { if (window.console) console.warn("[support]", err && err.message); });
  }

  // after the page itself: support never holds up the first paint
  if (document.readyState === "complete") setTimeout(start, 0);
  else window.addEventListener("load", function () { setTimeout(start, 0); });
})();
