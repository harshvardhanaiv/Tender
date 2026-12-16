// AIV support widget on signed-in pages. The server says who is signed in (/api/support/context) and where the
// widget lives (SUPPORT_WIDGET_HOST); signed-out visitors and a turned-off widget load nothing.
// The top bar's Support button (#btnSupport, index.html) shows once support is on and opens the widget; before the
// widget has loaded, or if it has no way to be opened from here, it opens the support site in a new tab.
(function () {
  "use strict";
  if (window.__tfSupportWidget) return;
  window.__tfSupportWidget = true;

  var host = "";
  var ready = false;
  // toggle first: a second click on the top-bar button closes the drawer again
  var OPENERS = ["toggle", "open", "show"];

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

  function addStyle() {
    if (document.getElementById("swBtnStyle")) return;
    var st = document.createElement("style");
    st.id = "swBtnStyle";
    st.textContent = ".sw-btn{display:inline-flex;align-items:center;gap:6px}.sw-btn[hidden]{display:none}"
      + "@media (max-width:760px){.sw-btn__label{display:none}}";
    document.head.appendChild(st);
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

  function wireButton() {
    var btn = document.getElementById("btnSupport");
    if (!btn) return;
    addStyle();
    btn.hidden = false;
    if (btn.__swWired) return;
    btn.__swWired = true;
    btn.addEventListener("click", function () {
      if (!openWidget() && host) window.open(host, "_blank", "noopener");
    });
  }

  function start() {
    fetch("/api/support/context", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (ctx) {
        if (!ctx || !ctx.enabled || !ctx.host || !ctx.email) return null;
        host = ctx.host;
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

  // after the page itself: the widget never holds up the first paint
  if (document.readyState === "complete") setTimeout(start, 0);
  else window.addEventListener("load", function () { setTimeout(start, 0); });
})();
