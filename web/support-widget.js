// AIV support widget on signed-in pages. The server says who is signed in (/api/support/context) and where the
// widget lives (SUPPORT_WIDGET_HOST); signed-out visitors and a turned-off widget load nothing.
(function () {
  "use strict";
  if (window.__tfSupportWidget) return;
  window.__tfSupportWidget = true;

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

  function start() {
    fetch("/api/support/context", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (ctx) {
        if (!ctx || !ctx.enabled || !ctx.host || !ctx.email) return null;
        return loadScript(ctx.host + "/aiv-support-widget.js").then(function () {
          if (!window.AivSupport || typeof window.AivSupport.init !== "function") return;
          window.AivSupport.init({
            host: ctx.host,
            email: ctx.email,
            name: ctx.name || "",
            company: ctx.company || "",
            tenant: ctx.tenant || "default",
          });
        });
      })
      .catch(function (err) { if (window.console) console.warn("[support]", err && err.message); });
  }

  // after the page itself: the widget never holds up the first paint
  if (document.readyState === "complete") setTimeout(start, 0);
  else window.addEventListener("load", function () { setTimeout(start, 0); });
})();
