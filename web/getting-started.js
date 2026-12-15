/* First-run checklist on the Tender search screen: profile, first search, first track.
   Each step is ticked from the user's own data (profiles, recent searches, pipeline), so it
   stays correct across devices. Dismissed per browser; disappears once all three are done. */
(function () {
  "use strict";
  var LS_HIDE = "tf_getting_started_hidden";

  function hidden() { try { return localStorage.getItem(LS_HIDE) === "1"; } catch (e) { return false; } }
  function setHidden() { try { localStorage.setItem(LS_HIDE, "1"); } catch (e) {} }

  function getJson(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function addStyle() {
    if (document.getElementById("gsStyle")) return;
    var s = document.createElement("style");
    s.id = "gsStyle";
    s.textContent =
      ".gs{margin:12px 0 0;padding:12px 14px;border:1px solid var(--line,#e2e8f0);border-radius:12px;background:var(--panel,#fff);max-width:760px}" +
      ".gs__top{display:flex;align-items:center;gap:10px;margin-bottom:8px}" +
      ".gs__top b{font-size:13.5px}.gs__top span{font-size:12px;color:var(--muted,#64748b)}" +
      ".gs__bar{flex:1;height:5px;border-radius:3px;background:var(--line,#e2e8f0);overflow:hidden}" +
      ".gs__bar i{display:block;height:100%;background:var(--teal,#0f766e);transition:width .3s}" +
      ".gs__x{border:0;background:none;color:var(--muted,#64748b);font-size:18px;line-height:1;cursor:pointer;padding:2px 6px}" +
      ".gs__list{display:flex;flex-wrap:wrap;gap:8px}" +
      ".gs__step{display:flex;align-items:center;gap:8px;flex:1 1 200px;min-width:0;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#e2e8f0);background:none;color:inherit;font:inherit;font-size:13px;text-align:left;cursor:pointer}" +
      ".gs__step:hover{border-color:var(--teal,#0f766e)}" +
      ".gs__step small{display:block;font-size:11.5px;color:var(--muted,#64748b)}" +
      ".gs__tick{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--line,#cbd5e1);display:grid;place-items:center;font-size:12px;color:#fff}" +
      ".gs__step.is-done .gs__tick{background:var(--teal,#0f766e);border-color:var(--teal,#0f766e)}" +
      ".gs__step.is-done b{text-decoration:line-through;color:var(--muted,#64748b);font-weight:500}" +
      ".gs__step.is-done{cursor:default}";
    document.head.appendChild(s);
  }

  var STEPS = [
    { key: "profile", title: "Create your company profile", hint: "What you sell, where you work",
      go: function () { var b = document.getElementById("btnDropdownCompanyProfiles"); if (b) b.click(); } },
    { key: "search", title: "Run your first search", hint: "Try a keyword like “cleaning” or “IT support”",
      go: function () { var q = document.getElementById("rmSearchKeywordInput") || document.getElementById("q"); if (q) { q.scrollIntoView({ block: "center" }); q.focus(); } } },
    { key: "track", title: "Track your first tender", hint: "Open any result and press Track",
      go: function () { var q = document.getElementById("rmSearchKeywordInput") || document.getElementById("q"); if (q) q.focus(); } }
  ];

  var done = {};

  // The card's insides: { n, total, pct, steps: [{ key, title, hint, done }] }. React draws it in the built app
  // (GettingStarted in frontend/src/screens/Labels.tsx); render() wires the buttons after each draw.
  function model(doneMap) {
    var n = STEPS.filter(function (s) { return doneMap[s.key]; }).length;
    return {
      n: n, total: STEPS.length, pct: Math.round((n / STEPS.length) * 100),
      steps: STEPS.map(function (s) { return { key: s.key, title: s.title, hint: s.hint, done: !!doneMap[s.key] }; })
    };
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function viewHtml(m) {
    return '<div class="gs__top"><b>Get started</b><span>' + m.n + ' of ' + m.total + ' done</span>' +
      '<div class="gs__bar"><i style="width:' + m.pct + '%"></i></div>' +
      '<button type="button" class="gs__x" aria-label="Hide getting started" title="Hide">×</button></div>' +
      '<div class="gs__list">' + m.steps.map(function (s) {
        return '<button type="button" class="gs__step' + (s.done ? " is-done" : "") + '" data-step="' + esc(s.key) + '"' + (s.done ? " disabled" : "") + '>' +
          '<span class="gs__tick">' + (s.done ? "✓" : "") + '</span><span><b>' + esc(s.title) + '</b><small>' + esc(s.hint) + '</small></span></button>';
      }).join("") + '</div>';
  }

  function render(host) {
    var el = host.querySelector(".gs");
    if (!el) { el = document.createElement("div"); el.className = "gs"; el.setAttribute("role", "region"); el.setAttribute("aria-label", "Getting started"); host.appendChild(el); }
    var m = model(done);
    if (!(typeof window.TFDraw === "function" && window.TFDraw("gettingStarted", el, m))) el.innerHTML = viewHtml(m);
    el.querySelector(".gs__x").addEventListener("click", function () { setHidden(); el.remove(); });
    Array.prototype.forEach.call(el.querySelectorAll(".gs__step:not(.is-done)"), function (b) {
      b.addEventListener("click", function () {
        var st = STEPS.filter(function (s) { return s.key === b.getAttribute("data-step"); })[0];
        if (st) st.go();
      });
    });
  }

  function refresh() {
    var host = document.getElementById("tenderSearchHead");
    if (!host || hidden()) return;
    Promise.all([getJson("/api/company-profiles"), getJson("/api/recent-searches"), getJson("/api/pipeline")]).then(function (r) {
      // A failed fetch leaves its step open rather than guessing.
      done.profile = !!(r[0] && r[0].profiles && r[0].profiles.length);
      done.search = !!(r[1] && r[1].searches && r[1].searches.length);
      done.track = !!(r[2] && r[2].items && r[2].items.length);
      if (STEPS.every(function (s) { return done[s.key]; })) {
        setHidden();
        var old = host.querySelector(".gs"); if (old) old.remove();
        return;
      }
      render(host);
    });
  }

  function init() {
    if (hidden()) return;
    addStyle();
    refresh();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
    setInterval(function () { if (!document.hidden && document.getElementById("tenderSearchHead") && !hidden()) refresh(); }, 15000);
  }

  var api = { model: model, viewHtml: viewHtml };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
