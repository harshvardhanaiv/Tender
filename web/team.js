/* Team workspace and Integrations panels. Both are self-contained overlays opened from the sidebar
   (Team, Integrations). Talks to /api/team* and /api/integrations*, /api/export/*, /api/calendar/*. */
(function (root) {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function api(url, method, body) {
    var opts = { method: method || "GET", credentials: "same-origin", headers: {} };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; if (r.ok && j.ok !== false) showSaved(savedText(url, opts.method)); return j; }); });
  }
  // What a finished change says beside the title ("" for a read, or for a post that only works something out)
  function savedText(url, method) {
    if (method === "DELETE") return "Removed ✓";
    if (method === "PATCH" || method === "PUT") return "Saved ✓";
    return method === "POST" && /^\/api\/team\/(items|tasks|comments)$/.test(url) ? "Saved ✓" : "";
  }
  var savedTimer = null;
  function showSaved(text) {
    var el = text && ov && ov.querySelector(".tm-saved");
    if (!el) return;
    el.textContent = text;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { el.textContent = ""; }, 4000);
  }

  var STAGES = ["watching", "bidding", "submitted", "won", "lost"];
  var ROLES = ["owner", "admin", "member", "viewer"];
  var ROLE_HELP = { owner: "Everything, including deleting the team", admin: "Manage members and anyone's items", member: "Share tenders, comment, update stage, add tasks", viewer: "Read only" };

  var SV = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICON = {
    copy: SV + '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    check: SV + '<path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    download: SV + '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/></svg>',
    calAdd: SV + '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4.5M9.75 15.25h4.5"/></svg>',
    users: SV + '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2"/></svg>',
    refresh: SV + '<path d="M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4"/></svg>'
  };

  function addStyle() {
    if (document.getElementById("tmStyle")) return;
    var s = document.createElement("style");
    s.id = "tmStyle";
    s.textContent =
      ".tm-ov{position:fixed;inset:0;z-index:900;background:rgba(15,23,42,.45);display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto}" +
      ".tm-box{background:var(--panel,#fff);color:var(--ink,#0f172a);border-radius:14px;width:min(920px,100%);box-shadow:0 20px 60px rgba(0,0,0,.3);display:flex;flex-direction:column;max-height:92vh}" +
      ".tm-head{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--line,#e2e8f0)}" +
      ".tm-head h2{margin:0;font-size:17px;flex:1}.tm-head small{color:var(--muted,#64748b)}" +
      ".tm-x{border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:var(--muted,#64748b)}" +
      ".tm-tabs{display:flex;gap:4px;padding:8px 14px 0;border-bottom:1px solid var(--line,#e2e8f0);flex-wrap:wrap}" +
      ".tm-tab{border:0;background:none;padding:8px 12px;font:inherit;font-size:13.5px;cursor:pointer;border-bottom:2px solid transparent;color:var(--muted,#64748b)}" +
      ".tm-tab.is-on{color:var(--ink,#0f172a);border-bottom-color:var(--teal,#0f766e);font-weight:600}" +
      ".tm-body{padding:16px 18px;overflow:auto}" +
      ".tm-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}" +
      ".tm-in,.tm-sel{font:inherit;font-size:13px;padding:7px 9px;border:1px solid var(--line,#cbd5e1);border-radius:8px;background:var(--panel,#fff);color:inherit;min-width:0}" +
      ".tm-in{flex:1 1 180px}" +
      ".tm-btn{font:inherit;font-size:13px;padding:7px 13px;border-radius:8px;border:1px solid var(--line,#cbd5e1);background:none;color:inherit;cursor:pointer}" +
      ".tm-btn--p{background:var(--teal,#0f766e);border-color:var(--teal,#0f766e);color:#fff}.tm-btn:disabled{opacity:.5;cursor:default}" +
      ".tm-tbl{width:100%;border-collapse:collapse;font-size:13px}.tm-tbl th{text-align:left;font-size:11.5px;color:var(--muted,#64748b);font-weight:600;padding:6px 8px;border-bottom:1px solid var(--line,#e2e8f0)}" +
      ".tm-tbl td{padding:8px;border-bottom:1px solid var(--line,#eef2f7);vertical-align:top}" +
      ".tm-muted{color:var(--muted,#64748b);font-size:12.5px}.tm-err{color:#b91c1c;font-size:12.5px;min-height:16px}.tm-ok{color:#15803d;font-size:12.5px}" +
      ".tm-cm{background:var(--ground,#f8fafc);border-radius:8px;padding:8px 10px;margin-top:6px}.tm-cm p{margin:0 0 6px;font-size:12.5px}" +
      ".tm-card{border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:12px 14px;margin:0 0 12px}.tm-card h3{margin:0 0 6px;font-size:14px}" +
      ".tm-link{font:inherit;font-size:12.5px;background:var(--ground,#f1f5f9);padding:6px 8px;border-radius:6px;word-break:break-all;display:block;margin:6px 0}" +
      ".tm-dlg{position:absolute;inset:0;z-index:5;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:16px}" +
      ".tm-dlg__box{background:var(--panel,#fff);color:var(--ink,#0f172a);border-radius:16px;padding:24px;width:min(460px,100%);box-shadow:0 18px 50px rgba(0,0,0,.35)}" +
      ".tm-dlg__box h3{margin:0 0 8px;font-size:19px}.tm-dlg__box p{margin:0 0 20px;font-size:15px;line-height:1.5;color:var(--muted,#475569)}" +
      ".tm-btn--danger{background:#b91c1c;border-color:#b91c1c;color:#fff}.tm-box{position:relative}" +
      ".tm-linkbox{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#cbd5e1);border-radius:12px;padding:6px 6px 6px 14px;background:var(--ground,#f8fafc);margin:10px 0 4px}" +
      ".tm-linkbox code{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;user-select:all}" +
      ".tm-ibtn{flex:none;width:40px;height:40px;border-radius:9px;border:0;background:transparent;color:var(--ink,#334155);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;text-decoration:none}" +
      ".tm-ibtn:hover{background:rgba(15,23,42,.08)}.tm-ibtn:focus-visible{outline:3px solid rgba(15,118,110,.35)}" +
      ".tm-ibtn--p{background:var(--teal,#0f766e);color:#fff}.tm-ibtn--p:hover{background:var(--teal,#0f766e);filter:brightness(1.1)}" +
      ".tm-menuwrap{position:relative;flex:none}.tm-menu{position:absolute;right:0;top:46px;z-index:6;min-width:230px;background:var(--panel,#fff);border:1px solid var(--line,#e2e8f0);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.22);padding:6px}" +
      ".tm-menu[hidden]{display:none}.tm-menu a{display:block;padding:11px 14px;border-radius:8px;color:inherit;text-decoration:none;font-size:15px}.tm-menu a:hover{background:rgba(15,23,42,.07)}" +
      ".tm-btn--link{border-color:transparent;color:var(--muted,#475569);gap:8px;padding:0 6px}.tm-btn--link:hover{color:var(--ink,#0f172a);text-decoration:underline}.tm-btn svg{margin-right:6px}.tm-btn--link svg{margin-right:0}" +
      /* larger, easier to read and tap: text 15px, controls 44px high, wider panel, plain-language set-up steps */
      ".tm-box{width:min(1080px,100%);min-height:min(620px,88vh);border-radius:18px;font-size:15px}" +
      ".tm-head{padding:20px 28px}.tm-head h2{font-size:22px}.tm-head small{font-size:14px}.tm-x{font-size:30px;padding:0 6px}" +
      ".tm-tabs{padding:10px 24px 0}.tm-tab{font-size:15px;padding:12px 16px}" +
      ".tm-body{padding:18px 28px 20px}" +
      ".tm-in,.tm-sel{font-size:15px;padding:0 14px;height:46px;border-radius:10px}.tm-in{flex:1 1 240px}" +
      ".tm-btn{font-size:15px;padding:0 20px;height:46px;border-radius:10px;font-weight:600;display:inline-flex;align-items:center;text-decoration:none}" +
      ".tm-btn--p:hover{filter:brightness(1.08)}.tm-btn:focus-visible,.tm-in:focus-visible,.tm-sel:focus-visible{outline:3px solid rgba(15,118,110,.35);outline-offset:1px}" +
      ".tm-tbl{font-size:14.5px}.tm-tbl th{font-size:12.5px;padding:10px}.tm-tbl td{padding:12px 10px}" +
      ".tm-muted{font-size:14px;line-height:1.5}.tm-err{font-size:14px;min-height:20px}.tm-ok{font-size:14px}" +
      ".tm-card{padding:18px 20px;border-radius:14px}.tm-card h3{font-size:17px;margin-bottom:8px}" +
      ".tm-hero{text-align:center;padding:6px 0 22px}.tm-hero h3{font-size:26px;margin:0 0 8px;letter-spacing:-.01em}.tm-hero p{margin:0 auto;max-width:560px;color:var(--muted,#64748b);font-size:16px;line-height:1.5}" +
      ".tm-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin:0 0 24px}" +
      ".tm-tile{border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:18px;background:var(--ground,#f8fafc)}.tm-tile b{display:block;font-size:16px;margin:8px 0 4px}.tm-tile span{color:var(--muted,#64748b);font-size:14px;line-height:1.45}" +
      ".tm-ico{width:40px;height:40px;border-radius:12px;background:var(--teal,#0f766e);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px}" +
      ".tm-setup{max-width:680px;margin:0 auto}.tm-setup label{display:block;font-weight:700;font-size:15px;margin:0 0 8px}" +
      ".tm-big .tm-in{height:54px;font-size:17px}.tm-big .tm-btn{height:54px;font-size:16px;padding:0 28px}" +
      ".tm-chips{display:flex;gap:8px;flex-wrap:wrap;margin:2px 0 14px}.tm-chip{font:inherit;font-size:14px;border:1px solid var(--line,#cbd5e1);background:none;color:inherit;border-radius:999px;padding:6px 14px;cursor:pointer}.tm-chip:hover{border-color:var(--teal,#0f766e);color:var(--teal,#0f766e)}" +
      ".tm-steps{display:flex;gap:10px;justify-content:center;margin:0 0 10px;font-size:14px;color:var(--muted,#64748b)}.tm-steps b{color:var(--ink,#0f172a)}" +
      ".tm-step{display:inline-flex;align-items:center;gap:8px}.tm-step i{font-style:normal;width:26px;height:26px;border-radius:50%;background:var(--line,#e2e8f0);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}.tm-step.is-on i{background:var(--teal,#0f766e);color:#fff}.tm-step.is-on{color:var(--ink,#0f172a);font-weight:600}" +
      ".tm-roles{display:grid;gap:8px;margin:0 0 14px}.tm-role{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line,#cbd5e1);border-radius:12px;padding:12px 14px;cursor:pointer}.tm-role input{margin-top:4px;width:18px;height:18px}.tm-role.is-on{border-color:var(--teal,#0f766e);background:rgba(15,118,110,.07)}.tm-role b{display:block;font-size:15px}.tm-role span{font-size:13.5px;color:var(--muted,#64748b)}" +
      ".tm-added{display:flex;flex-direction:column;gap:6px;margin:14px 0}.tm-added div{background:rgba(21,128,61,.09);color:#166534;border-radius:10px;padding:9px 14px;font-size:14.5px}" +
      ".tm-empty{text-align:center;padding:34px 10px;color:var(--muted,#64748b);font-size:15px;line-height:1.5}.tm-empty b{display:block;color:var(--ink,#0f172a);font-size:18px;margin-bottom:6px}" +
      /* share-and-permissions style: icon header, two panes, footer */
      ".tm-hicon{flex:none;width:48px;height:48px;border-radius:12px;background:rgba(15,118,110,.12);color:var(--teal,#0f766e);display:flex;align-items:center;justify-content:center}.tm-hicon svg{width:24px;height:24px}" +
      ".tm-htext{flex:1;min-width:0}.tm-htext h2{margin:0}.tm-htext small{display:block;margin-top:2px}" +
      ".tm-saved{flex:none;font-size:13px;font-weight:600;color:#15803d}[data-theme=dark] .tm-saved{color:#4ade80}" +
      ".tm-late{font-size:12.5px;font-weight:600;color:#b91c1c}[data-theme=dark] .tm-late{color:#f87171}" +
      ".tm-foot{display:flex;justify-content:flex-end;align-items:center;gap:12px;padding:14px 28px;border-top:1px solid var(--line,#e2e8f0)}" +
      ".tm-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}" +
      ".tm-pane{border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:12px;min-width:0}" +
      ".tm-pane__h{display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#64748b)}" +
      ".tm-pill{font-size:12.5px;letter-spacing:0;text-transform:none;background:rgba(15,118,110,.12);color:var(--teal,#0f766e);border-radius:999px;padding:4px 12px;font-weight:600}" +
      ".tm-seg{display:flex;border:1px solid var(--line,#cbd5e1);border-radius:12px;padding:4px;background:var(--ground,#f8fafc);gap:4px;align-self:stretch}" +
      ".tm-seg button{flex:1;border:0;background:none;font:inherit;font-size:15px;font-weight:600;padding:10px 12px;border-radius:9px;cursor:pointer;color:var(--muted,#64748b)}" +
      ".tm-seg button.is-on{background:var(--teal,#0f766e);color:#fff}" +
      ".tm-mems{border:1px solid var(--line,#e2e8f0);border-radius:12px;padding:4px 10px}" +
      ".tm-mem{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid var(--line,#eef2f7)}.tm-mem:last-child{border-bottom:0}" +
      ".tm-av{flex:none;width:42px;height:42px;border-radius:50%;background:rgba(15,118,110,.14);color:var(--teal,#0f766e);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}" +
      ".tm-mem__who{flex:1;min-width:0}.tm-mem__who b{display:block;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tm-mem__who span{display:block;font-size:13px;color:var(--muted,#64748b);overflow:hidden;text-overflow:ellipsis}" +
      ".tm-mem .tm-sel{height:38px;font-size:14px;padding:0 8px}.tm-mem .tm-btn{height:38px;font-size:13.5px;padding:0 12px}" +
      ".tm-badge{font-size:13px;font-weight:600;background:var(--line,#e2e8f0);border-radius:8px;padding:6px 12px;text-transform:capitalize}" +
      ".tm-info{background:rgba(59,130,246,.09);border:1px solid rgba(59,130,246,.25);border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.55}.tm-info b{display:block;margin-bottom:4px;color:#1d4ed8}" +
      "@media(max-width:820px){.tm-two{grid-template-columns:1fr}.tm-foot{padding:12px 16px}}" +
      ".tm-split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:32px;align-items:center}" +
      ".tm-split .tm-hero{text-align:left;padding:0 0 12px}.tm-split .tm-hero h3{font-size:24px}.tm-split .tm-hero p{margin:0;font-size:15px}" +
      ".tm-split .tm-tiles{display:grid;grid-template-columns:1fr;gap:8px;margin:0}" +
      ".tm-split .tm-tile{display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:12px}.tm-split .tm-tile b{margin:0 0 1px;font-size:15px}.tm-split .tm-tile span{font-size:13.5px}" +
      ".tm-split .tm-ico{flex:none;width:36px;height:36px;font-size:17px}" +
      ".tm-split__r{border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:20px}.tm-split__r .tm-row{margin:0 0 12px}.tm-split__r .tm-chips{margin:0 0 12px}" +
      "@media(max-width:820px){.tm-split{grid-template-columns:1fr;gap:16px}}" +
      ".tm-row--one{flex-wrap:nowrap}.tm-row--one .tm-in{flex:2 1 150px}.tm-row--one .tm-sel{flex:1 1 110px;width:auto}.tm-row--one .tm-btn{flex:none;white-space:nowrap}" +
      "@media(max-width:820px){.tm-row--one{flex-wrap:wrap}}" +
      // as a page beside the sidebar (shell layout): fills the page area like History or Billing
      "body.tf-shell .tm-ov.tm-page{inset:calc(var(--tf-head) + 3px) 0 var(--tf-bottom-banner,0px) var(--tf-rail);z-index:150;padding:0;background:var(--paper,#f8fafc);display:block;overflow:hidden}" +
      "body.tf-shell .tm-ov.tm-page.hidden{display:none}" +
      "body.tf-shell .tm-page .tm-box{width:100%;max-width:none;height:100%;max-height:none;min-height:0;border-radius:0;box-shadow:none;background:var(--paper,#f8fafc)}" +
      "body.tf-shell .tm-page .tm-head{background:var(--panel,#fff)}" +
      "body.tf-shell .tm-page .tm-tabs{background:var(--panel,#fff)}" +
      "body.tf-shell .tm-page .tm-body{flex:1 1 auto;min-height:0;margin:12px 20px 16px;border:1px solid var(--line,#e2e8f0);border-radius:12px;background:var(--panel,#fff)}" +
      "body.tf-shell .tm-page .tm-x,body.tf-shell .tm-page [data-close]{display:none}" +
      "body.tf-shell .tm-page .tm-foot{display:none}" +
      // the icon menu stays on screen on phones too (var(--tf-rail) is its width), so the page keeps starting beside it;
      // left:0 here put the page's first 48 px under the menu (22 Dec)
      "@media(max-width:819px){body.tf-shell .tm-page .tm-body{margin:8px}}" +
      "@media(max-width:640px){.tm-body{padding:18px 16px}.tm-head{padding:16px}.tm-hero h3{font-size:21px}}";
    document.head.appendChild(s);
  }

  var ov = null;
  // The tab title follows the panel (UI test 9 Dec: Team kept "Pipeline · TenderFlow", Integrations "Tender search")
  var prevTitle = null;
  // In the app's shell (sidebar layout) Team and Integrations open as pages beside the sidebar, like History or
  // Billing: each has its own lasting element (#teamModal, #integrationsModal) that shell.js closes when another
  // sidebar page opens. Elsewhere (no sidebar) they stay a window over the page.
  function shellMode() { return !!(document.body && document.body.classList.contains("tf-shell")); }
  function pageHost(title) {
    var id = title === "Integrations" ? "integrationsModal" : "teamModal";
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      el.className = "tm-ov tm-page hidden";
      document.body.appendChild(el);
      document.dispatchEvent(new CustomEvent("tf:section-created", { detail: { id: id } }));
    }
    return el;
  }
  function close() {
    if (ov) {
      if (ov.classList.contains("tm-page")) { ov.classList.add("hidden"); ov.innerHTML = ""; }
      else ov.remove();
      ov = null;
    }
    document.removeEventListener("keydown", onKey);
    if (prevTitle !== null) {
      // The page behind may have closed meanwhile (Escape closes both): then the search page's title, not a stale one
      var behind = document.querySelector(".modal-overlay:not(.hidden), .cx-overlay:not(.hidden)");
      document.title = behind || !/ · TenderFlow$/.test(prevTitle) ? prevTitle : (typeof window.searchPageTitle === "function" ? window.searchPageTitle() : typeof searchPageTitle === "function" ? searchPageTitle() : "Tender search");
      prevTitle = null;
    }
  }
  // A Team or Integrations page stays open on Escape (v5 D6); only the old floating panel closes on it
  function onKey(e) { if (e.key === "Escape" && !(ov && ov.classList.contains("tm-page"))) close(); }
  function open(title, sub) {
    addStyle(); close();
    prevTitle = document.title;
    var en = (title === "Team workspace" ? "Team" : title) + " · TenderFlow";
    document.title = typeof window.localTitle === "function" ? window.localTitle(en, title === "Integrations" ? "nav_integrations" : "nav_team") : en;
    if (shellMode()) ov = pageHost(title);
    else { ov = document.createElement("div"); ov.className = "tm-ov"; }
    var page = ov.classList.contains("tm-page");
    paint(ov, "teamFrame", { title: title, sub: sub || "", page: page }, frameHtml);
    ov.addEventListener("mousedown", function (e) { if (e.target === ov) close(); });
    ov.querySelector(".tm-x").addEventListener("click", close);
    ov.querySelector("[data-close]").addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    if (page) ov.classList.remove("hidden"); else document.body.appendChild(ov);
    return ov;
  }

  // In-panel replacements for the browser's confirm() and alert() pop-ups.
  function ask(title, message, okLabel, danger) {
    return new Promise(function (resolve) {
      if (!ov) { resolve(false); return; }
      var d = document.createElement("div");
      d.className = "tm-dlg";
      paint(d, "teamAsk", { title: title, message: message, okLabel: okLabel || "", danger: !!danger }, askHtml);
      var done = function (v) { document.removeEventListener("keydown", key, true); d.remove(); resolve(v); };
      var key = function (e) { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
      document.addEventListener("keydown", key, true);
      d.addEventListener("mousedown", function (e) { if (e.target === d) done(false); });
      d.querySelector("[data-no]").addEventListener("click", function () { done(false); });
      var y = d.querySelector("[data-yes]"); if (y) y.addEventListener("click", function () { done(true); });
      ov.appendChild(d);
      (y || d.querySelector("[data-no]")).focus();
    });
  }

  // Pure views (frontend/src/screens/Team.tsx draws the same markup); listeners are added to the drawn elements after each draw
  function paint(el, name, v, html) { if (!root.TFDraw || !root.TFDraw(name, el, v)) el.innerHTML = html(v); }
  function invitesHtml(list) { return list.length && root.TFTeamRoles ? root.TFTeamRoles.invitesHtml(list) : ""; }
  function noTeamHtml(v) {
    var invites = invitesHtml(v.invites);
    return invites + stepsHtml(1) + '<div class="tm-split"><div class="tm-split__l">' +
        '<div class="tm-hero"><h3>Bid together, in one place</h3><p>Set up a team workspace in under a minute. Everyone sees the same tenders, who is doing what, and what has been said.</p></div>' +
        '<div class="tm-tiles">' +
        '<div class="tm-tile"><div class="tm-ico">&#9776;</div><div><b>Shared pipeline</b><span>One list of the tenders your team is tracking.</span></div></div>' +
        '<div class="tm-tile"><div class="tm-ico">&#10003;</div><div><b>Tasks with owners</b><span>Assign work with a due date.</span></div></div>' +
        '<div class="tm-tile"><div class="tm-ico">&#9993;</div><div><b>Comments on each tender</b><span>Keep notes on the tender, not in email.</span></div></div></div></div>' +
        '<div class="tm-split__r tm-big"><label for="tmName">What is your team called?</label>' +
        '<div class="tm-chips">' + ["Bid team", "Tender response team", "Sales and bids"].map(function (n) { return '<button type="button" class="tm-chip" data-name="' + esc(n) + '">' + esc(n) + '</button>'; }).join("") + '</div>' +
        '<div class="tm-row"><input id="tmName" class="tm-in" maxlength="80" placeholder="Type a name, e.g. Bid team" autocomplete="off"></div>' +
        '<button id="tmCreate" class="tm-btn tm-btn--p" type="button" style="width:100%;justify-content:center">Create team</button>' +
        '<div id="tmErr" class="tm-err"></div><p class="tm-muted" style="margin:0">You become the owner. Next you can invite colleagues by their sign-in email; they need a TenderFlow account first.</p></div></div>';
  }
  var INVITE_ROLES = [["member", "Member", "Shares tenders, comments, updates stages and adds tasks. Right for most colleagues."],
      ["viewer", "Viewer", "Can look but not change anything. Good for managers or partners."],
      ["admin", "Admin", "Everything a member can do, plus managing the team's members."]];
  function inviteStepHtml(v) {
    var roles = INVITE_ROLES;
    var added = v.added.map(function (a) { return '<div>&#10003; ' + esc(a) + ' added</div>'; }).join("");
    return stepsHtml(2) + '<div class="tm-split"><div class="tm-split__l">' +
      '<div class="tm-hero"><h3>Invite your colleagues</h3><p>Add the people who will work on tenders with you. You can skip this and do it later from the Members tab.</p></div>' +
      '<div class="tm-added" style="margin:0">' + (added || '<div style="background:none;color:var(--muted,#64748b);padding:0">Nobody added yet.</div>') + '</div></div>' +
      '<div class="tm-split__r tm-big"><label for="mbEmail">Their sign-in email</label>' +
      '<div class="tm-row"><input id="mbEmail" class="tm-in" type="email" placeholder="name@company.com" autocomplete="off"></div>' +
      '<label>What can they do?</label><div class="tm-seg" role="radiogroup" aria-label="What can they do?">' + roles.map(function (r, i) {
        return '<button type="button" role="radio" aria-checked="' + (i === 0) + '" class="' + (i === 0 ? "is-on" : "") + '" data-r="' + r[0] + '">' + r[1] + '</button>';
      }).join("") + '</div><p id="mbHelp" class="tm-muted" style="margin:8px 0 12px">' + roles[0][2] + '</p>' +
      '<div class="tm-row" style="margin:0"><button id="mbAdd" class="tm-btn tm-btn--p" type="button">Add colleague</button><button id="mbDone" class="tm-btn" type="button">' + (v.added.length ? "Finish" : "Skip for now") + '</button></div>' +
      '<div id="tmErr" class="tm-err"></div></div></div>';
  }
  function tabsHtml(v) {
    return v.tabs.map(function (t) {
      return '<button type="button" class="tm-tab' + (v.tab === t[0] ? " is-on" : "") + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
    }).join("");
  }
  function pipelineHtml(v) {
    var items = v.items, h = "";
    if (v.hidden) return '<div class="tm-empty"><b>The team pipeline is not shared with your role</b>Ask the team owner or an admin if you need to see it.</div>';
    if (v.canShare) {
      h += '<div class="tm-row"><select id="tmMine" class="tm-sel" style="flex:1 1 260px"><option value="">Share a tender from my pipeline…</option></select><button id="tmShare" class="tm-btn tm-btn--p" type="button">Share with team</button></div><div id="tmErr" class="tm-err"></div>';
    }
    if (!items.length) h += '<div class="tm-empty"><b>No tenders shared yet</b>Track a tender in your own Pipeline, then pick it in the box above and press &ldquo;Share with team&rdquo;. Your colleagues will see it here.</div>';
    else {
      h += '<table class="tm-tbl"><thead><tr><th>Tender</th><th>Deadline</th><th>Stage</th><th>Owner</th><th></th></tr></thead><tbody>';
      items.forEach(function (it) {
        var k = esc(it.tender_key);
        h += '<tr><td><b>' + esc(it.title || it.tender_key) + '</b><div class="tm-muted">' + esc(it.contracting_authority || "") + (it.source ? " · " + esc(it.source) : "") + ' · shared by ' + esc(it.added_by) + '</div></td>' +
          '<td>' + esc(timeText(it.submission_deadline) || "—") + (deadlinePassed(it) ? '<div class="tm-late">Deadline passed</div>' : "") + '</td>' +
          '<td><select class="tm-sel" data-stage="' + k + '"' + (v.canUpdate ? "" : " disabled") + '>' + STAGES.map(function (s) { return '<option' + (s === it.stage ? " selected" : "") + '>' + s + '</option>'; }).join("") + '</select></td>' +
          '<td><select class="tm-sel" data-assign="' + k + '"' + (v.canUpdate ? "" : " disabled") + '>' + memberOptions(v.members, it.assignee, true) + '</select></td>' +
          '<td style="white-space:nowrap"><button class="tm-btn" type="button" data-cm="' + k + '">Comments (' + (it.comment_count || 0) + ')</button>' +
          ((v.canRemoveAny || (it.added_by === v.me && v.canShare)) ? ' <button class="tm-btn" type="button" data-rm="' + k + '" title="Remove from team">✕</button>' : "") + '</td></tr>' +
          (v.open[it.tender_key] ? '<tr><td colspan="5"><div class="tm-cm" data-cmbox="' + k + '"><span class="tm-muted">Loading…</span></div></td></tr>' : "");
      });
      h += "</tbody></table>";
    }
    return h;
  }
  function commentsHtml(v) {
    var list = v.comments.map(function (c) { return '<p><b>' + esc(c.username) + '</b> <span class="tm-muted">' + esc(timeText(c.created_at)) + '</span><br>' + esc(c.body) + '</p>'; }).join("") || '<p class="tm-muted">No comments yet.</p>';
    return list + (v.canComment ? '<div class="tm-row" style="margin:6px 0 0"><input class="tm-in" maxlength="1000" placeholder="Add a comment" data-cmin><button class="tm-btn tm-btn--p" type="button" data-cmgo>Post</button></div>' : "");
  }
  // "2026-12-23" as "23 Dec 2026", the style of the rest of the app
  function dueText(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    return m ? +m[3] + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m[2] - 1] + " " + m[1] : String(ymd || "—");
  }
  // "2026-12-23T12:20" as "23 Dec 2026, 12:20"; a date alone, or one in another form, as dueText gives it
  function timeText(at) {
    var m = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(String(at || ""));
    return at ? dueText(at) + (m && m[1] !== "00:00" ? ", " + m[1] : "") : "";
  }
  // A shared tender that was not sent in before its last day went by
  function deadlinePassed(it) { return !/^(submitted|won|lost)$/.test(it.stage || "") && !!overdue({ due: it.submission_deadline }); }
  // How late a task is: { days: 5, text: "5 days overdue" }, or null when it is done, has no date or is not late yet
  function overdue(t, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String((t && t.due) || ""));
    if (!m || t.done) return null;
    var d = now || new Date();
    var days = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 864e5);
    return days > 0 ? { days: days, text: days + (days === 1 ? " day overdue" : " days overdue") } : null;
  }
  // Late tasks first (the latest at the top), then the order the server gave
  function overdueFirst(tasks, now) {
    return tasks.map(function (t, i) { var o = overdue(t, now); return { t: t, i: i, d: o ? o.days : 0 }; })
      .sort(function (a, b) { return b.d - a.d || a.i - b.i; }).map(function (x) { return x.t; });
  }
  function tasksHtml(v) {
    var tasks = overdueFirst(v.tasks), h = "";
    if (v.canManage) {
      h += '<div class="tm-row tm-row--one"><input id="tkTitle" class="tm-in" maxlength="200" placeholder="New task, e.g. Draft the method statement"><select id="tkWho" class="tm-sel">' + memberOptions(v.members, v.me, true) + '</select><input id="tkDue" class="tm-in" type="date" style="flex:0 0 150px"><select id="tkFor" class="tm-sel"><option value="">No tender</option>' + v.items.map(function (i) { return '<option value="' + esc(i.tender_key) + '">' + esc((i.title || i.tender_key).slice(0, 50)) + '</option>'; }).join("") + '</select><button id="tkAdd" class="tm-btn tm-btn--p" type="button">Add task</button></div><div id="tmErr" class="tm-err"></div>';
    }
    if (!tasks.length) h += '<div class="tm-empty"><b>No tasks yet</b>Type what needs doing above, choose who does it and a due date, then press &ldquo;Add task&rdquo;.</div>';
    else {
      h += '<table class="tm-tbl"><thead><tr><th></th><th>Task</th><th>Assigned to</th><th>Due</th><th></th></tr></thead><tbody>' + tasks.map(function (t) {
        var tender = v.items.filter(function (i) { return i.tender_key === t.tender_key; })[0], late = overdue(t);
        return '<tr><td><input type="checkbox" data-done="' + t.id + '"' + (t.done ? " checked" : "") + (v.canManage ? "" : " disabled") + ' aria-label="Done"></td><td' + (t.done ? ' style="text-decoration:line-through;color:#64748b"' : "") + '>' + esc(t.title) + (tender ? '<div class="tm-muted">' + esc(tender.title) + '</div>' : "") + (t.rfq_id ? '<div><button type="button" class="tm-btn tm-btn--link" data-tkrfq="' + esc(t.rfq_id) + '">Open the quote request</button></div>' : "") + '</td><td>' + esc(t.assignee || "—") + '</td><td>' + esc(dueText(t.due)) + (late ? '<div class="tm-late">' + esc(late.text) + '</div>' : "") + '</td><td>' + (v.canManage ? '<button class="tm-btn" type="button" data-tkrm="' + t.id + '">✕</button>' : "") + '</td></tr>';
      }).join("") + "</tbody></table>";
    }
    return h;
  }
  function membersHtml(v) {
    var members = v.members;
    var rows = members.map(function (m) {
      var self = m.username === v.me;
      var roleCell = (v.isAdmin && m.role !== "owner" && !self)
        ? '<select class="tm-sel" data-role="' + esc(m.username) + '" aria-label="Role for ' + esc(m.username) + '">' + ROLES.filter(function (r) { return r !== "owner"; }).map(function (r) { return '<option value="' + r + '"' + (r === m.role ? " selected" : "") + '>' + r.charAt(0).toUpperCase() + r.slice(1) + '</option>'; }).join("") + '</select>'
        : '<span class="tm-badge">' + esc(m.role) + '</span>';
      var act = (m.role !== "owner" && (v.isAdmin || self)) ? '<button class="tm-btn" type="button" data-kick="' + esc(m.username) + '">' + (self ? "Leave" : "Remove") + '</button>' : "";
      return '<div class="tm-mem"><span class="tm-av" aria-hidden="true">' + esc(initials(m.username)) + '</span><div class="tm-mem__who"><b>' + esc(String(m.username).split("@")[0]) + (self ? ' <span style="display:inline;font-weight:400">(You)</span>' : "") + '</b><span>' + esc(m.username) + '</span></div>' + roleCell + act + '</div>';
    }).join("");

    var left;
    if (v.isAdmin) {
      left = '<div class="tm-pane"><div class="tm-pane__h">Add a colleague</div>' +
        '<p class="tm-muted" style="margin:0">Type their TenderFlow sign-in email, then choose what they can do.</p>' +
        '<div class="tm-seg" role="radiogroup" aria-label="What can they do?">' + ["member", "viewer", "admin"].map(function (r, i) { return '<button type="button" role="radio" aria-checked="' + (i === 0) + '" class="' + (i === 0 ? "is-on" : "") + '" data-r="' + r + '">' + r.charAt(0).toUpperCase() + r.slice(1) + '</button>'; }).join("") + '</div>' +
        '<p id="mbHelp" class="tm-muted" style="margin:0">' + esc(ROLE_HELP.member) + '</p>' +
        '<input id="mbEmail" class="tm-in" type="email" placeholder="name@company.com" autocomplete="off" aria-label="Their sign-in email" style="flex:none">' +
        '<button id="mbAdd" class="tm-btn tm-btn--p" type="button" style="justify-content:center">Add to team</button><div id="tmErr" class="tm-err"></div>' +
        '<div class="tm-muted">They need a TenderFlow account first.</div></div>';
    } else {
      left = '<div class="tm-pane"><div class="tm-pane__h">Add a colleague</div><p class="tm-muted" style="margin:0">Only the team owner and admins can add people. Ask one of them if someone needs access.</p></div>';
    }
    var right = '<div class="tm-pane"><div class="tm-pane__h">Team members <span class="tm-pill">' + members.length + (members.length === 1 ? ' member' : ' members') + '</span></div>' +
      '<div class="tm-mems">' + rows + '</div>' +
      '<div class="tm-info"><b>Role summary</b>' + ROLES.map(function (r) { return '<div><b style="display:inline;color:inherit;text-transform:capitalize">' + r + ':</b> ' + esc(ROLE_HELP[r]) + '</div>'; }).join("") + '</div>' +
      (v.owner ? '<button id="mbDel" class="tm-btn" type="button" style="color:#b91c1c;align-self:flex-start">Delete this team</button>' : "") + '</div>';
    return '<div class="tm-two">' + left + right + '</div>';
  }

  // v: { title, sub, page } — the panel's frame; team.js fills .tm-tabs and .tm-body
  function frameHtml(v) {
    return '<div class="tm-box"' + (v.page ? ' role="region"' : ' role="dialog" aria-modal="true"') + ' aria-label="' + esc(v.title) + '"><div class="tm-head"><span class="tm-hicon">' +
      (v.title === "Integrations" ? ICON.calAdd : ICON.users) + '</span><div class="tm-htext"><h2>' + esc(v.title) + '</h2><small>' + esc(v.sub || "") + '</small></div><span class="tm-saved" role="status" aria-live="polite"></span>' +
      '<button class="tm-x" type="button" aria-label="Close">×</button></div><div class="tm-tabs" hidden></div><div class="tm-body"></div>' +
      '<div class="tm-foot"><button class="tm-btn" type="button" data-close>Close</button></div></div>';
  }
  // v: { title, message, okLabel, danger } — the in-panel confirm() / alert()
  function askHtml(v) {
    return '<div class="tm-dlg__box" role="alertdialog" aria-modal="true" aria-label="' + esc(v.title) + '"><h3>' + esc(v.title) + '</h3><p>' + esc(v.message) + '</p>' +
      '<div class="tm-row" style="justify-content:flex-end;margin:0"><button type="button" class="tm-btn" data-no>' + (v.okLabel ? "Cancel" : "OK") + '</button>' +
      (v.okLabel ? '<button type="button" class="tm-btn tm-btn--p' + (v.danger ? " tm-btn--danger" : "") + '" data-yes>' + esc(v.okLabel) + '</button>' : "") + '</div></div>';
  }
  // v: { kind: "loading" | "error", text } — what a tab shows while it loads, or why it could not
  function noteHtml(v) {
    return '<p class="' + (v.kind === "error" ? "tm-err" : "tm-muted") + '">' + esc(v.text) + '</p>';
  }
  // The Integrations page from its plain model (integrationsModel)
  function integrationsModel(d, origin) {
    var cal = d.calendar_url ? (origin + d.calendar_url) : "";
    var webcal = cal.replace(/^https?:/, "webcal:");
    return { cal: cal, webcal: webcal, google: cal ? "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(webcal) : "",
      hook: (d.webhook && d.webhook.url) || "", menu: false, copied: false, copyNote: "", msg: null };
  }
  function integrationsHtml(v) {
    return '<div class="tm-card"><h3>Calendar: tender deadlines</h3><p class="tm-muted">Every tender in your pipeline with a deadline, as calendar events. Subscribe once in Google Calendar, Outlook or Apple Calendar (add by URL) and it stays up to date.</p>' +
      (v.cal
        ? '<div class="tm-linkbox"><code id="icUrl">' + esc(v.cal) + '</code>' +
          '<button id="icCopy" class="tm-ibtn" type="button" title="Copy link" aria-label="Copy link">' + (v.copied ? ICON.check : ICON.copy) + '</button>' +
          '<a class="tm-ibtn" href="/api/calendar/deadlines.ics" download title="Download .ics file (one-off)" aria-label="Download .ics file">' + ICON.download + '</a>' +
          '<div class="tm-menuwrap"><button id="icAdd" class="tm-ibtn tm-ibtn--p" type="button" title="Add to calendar" aria-label="Add to calendar" aria-haspopup="true" aria-expanded="' + (v.menu ? "true" : "false") + '">' + ICON.calAdd + '</button>' +
          '<div id="icMenu" class="tm-menu"' + (v.menu ? "" : " hidden") + '>' +
          '<a href="' + esc(v.google) + '" target="_blank" rel="noopener">Google Calendar</a>' +
          '<a href="' + esc(v.webcal) + '">Outlook or Apple Calendar</a></div></div></div>' +
          '<div id="icCopied" class="tm-ok" style="min-height:20px">' + esc(v.copyNote) + '</div>' +
          '<div class="tm-row" style="margin:0"><button id="icMake" class="tm-btn tm-btn--link" type="button">' + ICON.refresh + ' Create a new link</button></div>'
        : '<div class="tm-row"><button id="icMake" class="tm-btn tm-btn--p" type="button">Create subscription link</button>' +
          '<a class="tm-btn" href="/api/calendar/deadlines.ics" download>' + ICON.download + ' Download .ics once</a></div>') +
      '<div class="tm-muted">Anyone with the link can see these tender titles and deadlines, so keep it private. Creating a new link stops the old one working.</div></div>' +
      '<div class="tm-card"><h3>Export</h3><p class="tm-muted">Your pipeline as a spreadsheet, or laid out for a CRM import.</p><div class="tm-row">' +
      '<a class="tm-btn" href="/api/export/pipeline.csv">Pipeline (CSV)</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=hubspot">For HubSpot</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=salesforce">For Salesforce</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=pipedrive">For Pipedrive</a><a class="tm-btn" href="/api/export/team.csv">Team pipeline (CSV)</a></div></div>' +
      '<div class="tm-card"><h3>CRM webhook</h3><p class="tm-muted">Send your pipeline to any tool that accepts a webhook (Zapier, Make, n8n, or your CRM\'s own). We POST JSON to the address below when you press Send. https addresses only.</p>' +
      '<div class="tm-row"><input id="icHook" class="tm-in" type="url" placeholder="https://hooks.example.com/…" value="' + esc(v.hook) + '"><button id="icSave" class="tm-btn" type="button">Save</button></div>' +
      '<div class="tm-row"><button id="icTest" class="tm-btn" type="button">Send a test</button><button id="icSend" class="tm-btn tm-btn--p" type="button">Send my pipeline</button></div>' +
      '<div id="icMsg" class="' + (v.msg ? (v.msg.bad ? "tm-err" : "tm-ok") : "tm-muted") + '">' + esc(v.msg ? v.msg.text : "") + '</div></div>';
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { noTeamHtml: noTeamHtml, inviteStepHtml: inviteStepHtml, tabsHtml: tabsHtml, pipelineHtml: pipelineHtml,
      commentsHtml: commentsHtml, tasksHtml: tasksHtml, overdue: overdue, overdueFirst: overdueFirst, savedText: savedText, membersHtml: membersHtml, frameHtml: frameHtml, askHtml: askHtml, noteHtml: noteHtml,
      integrationsModel: integrationsModel, integrationsHtml: integrationsHtml };
  }
  if (typeof document === "undefined") return;

  // ───────────────────────── Team ─────────────────────────
  var T = { data: null, tab: "pipeline", openComments: {} };

  function canEdit() { return T.data && T.data.team && T.data.team.role !== "viewer"; }
  function isAdmin() { return T.data && T.data.team && (T.data.team.role === "owner" || T.data.team.role === "admin"); }
  function rolesOn() { return !!(T.data && T.data.roles_enabled && window.TFTeamRoles); }
  // With team roles on, each button follows its own permission; otherwise the old fixed roles decide.
  function can(perm) {
    if (!rolesOn()) {
      if (perm === "pipeline.remove_any") return isAdmin();
      if (perm === "pipeline.view" || perm === "suppliers.view") return true;
      if (perm === "suppliers.manage") return isAdmin();
      return canEdit();
    }
    return (T.data.perms || []).indexOf(perm) >= 0;
  }

  function openTeam() {
    open("Team workspace", "Share tenders, assign work, keep notes in one place");
    if (window.TFTeamSuppliers) window.TFTeamSuppliers.reset();   // read the supplier list again each time
    load();
  }
  function load() {
    var body = ov && ov.querySelector(".tm-body"); if (!body) return;
    note(body, "loading", "Loading…");
    api("/api/team").then(function (d) { T.data = d; render(); });
  }
  // React's file arrived while the Team panel was open: draw it again with React (it looks the same)
  root.addEventListener("tf:react-screens", function () {
    if (ov && T.data && ov.querySelector('[aria-label="Team workspace"]') && T.tab !== "suppliers" && !(rolesOn() && ["roles", "activity", "members"].indexOf(T.tab) >= 0)) render();
  });
  // Reads the team again without drawing (the Roles screens redraw their own part).
  function refresh() { return api("/api/team").then(function (d) { T.data = d; return d; }); }
  // The loading line, or why a tab could not load (also for team-roles.js)
  function note(el, kind, text) { paint(el, "teamNote", { kind: kind, text: text }, noteHtml); }
  window.TFTeam = {
    api: api, esc: esc, ask: ask, load: load, refresh: refresh, note: note,
    data: function () { return T.data; },
    // The name a member set for themselves, else their login (live test 23 Dec: notes and ratings showed the email)
    who: function (username) { var n = T.data && T.data.names; return (n && username && n[username]) || username || ""; },
    can: function (perm) { return can(perm); },
    tab: function () { return T.tab; },
    // From the Pipeline's "Needs attention": the Tasks tab, or one request for quote
    openAt: function (what, id) {
      T.tab = what === "rfq" && window.TFTeamSuppliers && window.TFTeamSuppliers.openRfq ? "suppliers" : "tasks";
      var nav = document.getElementById("btnTeam");
      if (nav) nav.click(); else openTeam();   // the menu button also marks the page and its address
      if (T.tab === "suppliers") window.TFTeamSuppliers.openRfq(id);
    },
    body: function () { return ov && ov.querySelector(".tm-body"); },
    overlay: function () { return ov; }
  };

  function render() {
    if (!ov) return;
    var body = ov.querySelector(".tm-body"), tabs = ov.querySelector(".tm-tabs"), d = T.data || {};
    if (d._status && d._status >= 400 && !d.team && d.error) { tabs.hidden = true; note(body, "error", d.error); return; }
    if (!d.team) {
      tabs.hidden = true;
      var invList = (d.invites && d.invites.length && window.TFTeamRoles) ? d.invites : [];
      var invites = invList.length > 0;
      paint(body, "teamStart", { invites: invList }, noTeamHtml);
      var nameIn = body.querySelector("#tmName");
      Array.prototype.forEach.call(body.querySelectorAll(".tm-chip"), function (c) { c.addEventListener("click", function () { nameIn.value = c.getAttribute("data-name"); nameIn.focus(); }); });
      var create = function () {
        var name = nameIn.value.trim();
        if (!name) { body.querySelector("#tmErr").textContent = "Give the team a name, or pick one above."; nameIn.focus(); return; }
        var btn = body.querySelector("#tmCreate"); btn.disabled = true; btn.textContent = "Creating…";
        api("/api/team", "POST", { name: name }).then(function (r) {
          if (r.ok) { T.setup = true; T.added = []; if (window.TFTeamRoles) window.TFTeamRoles.refreshMine(); load(); }
          else { btn.disabled = false; btn.textContent = "Create team"; body.querySelector("#tmErr").textContent = r.error || "Could not create the team."; }
        });
      };
      if (invites) window.TFTeamRoles.wireInvites(body);
      body.querySelector("#tmCreate").addEventListener("click", create);
      nameIn.addEventListener("keydown", function (e) { if (e.key === "Enter") create(); });
      setTimeout(function () { nameIn.focus(); }, 50);
      return;
    }
    if (T.setup) { renderInviteStep(body, tabs, d); return; }
    ov.querySelector(".tm-head h2").textContent = d.team.name;
    ov.querySelector(".tm-head small").textContent = "Your role: " + (d.team.role_name || d.team.role);
    tabs.hidden = false;
    var open_tasks = (d.tasks || []).filter(function (t) { return !t.done; }).length;
    var tabList = [["pipeline", "Shared pipeline (" + (d.items || []).length + ")"], ["tasks", "Tasks (" + open_tasks + " open)"], ["members", "Members (" + (d.members || []).length + ")"]];
    if (window.TFTeamSuppliers && can("suppliers.view")) tabList.splice(2, 0, ["suppliers", "Suppliers (" + (d.supplier_count || 0) + ")"]);
    if (rolesOn()) {
      tabList.push(["roles", "Roles"]);
      if (can("team.activity")) tabList.push(["activity", "Activity"]);
    }
    if (!tabList.some(function (t) { return t[0] === T.tab; })) T.tab = "pipeline";
    paint(tabs, "teamTabs", { tabs: tabList, tab: T.tab }, tabsHtml);
    Array.prototype.forEach.call(tabs.querySelectorAll(".tm-tab"), function (b) { b.addEventListener("click", function () {
      T.tab = b.getAttribute("data-tab");
      // Tasks are also made elsewhere (supplier follow-ups, a request for quote's reply-by date): read them again first
      if (T.tab !== "tasks") { render(); return; }
      var again = function () { if (T.tab === "tasks") render(); };
      refresh().then(again, again);
    }); });
    if (T.tab === "suppliers") {
      // The Suppliers tab writes its own HTML. If React drew the last tab here, give it a new, empty box: React would
      // otherwise go on working on nodes that are gone ("removeChild" errors) and could leave this tab's HTML showing
      // under the Tasks tab. Its late drawing stops by itself once its box is off the page.
      if (body.dataset.react) {
        var fresh = body.cloneNode(false);
        delete fresh.dataset.react;
        body.parentNode.replaceChild(fresh, body);
        body = fresh;
      }
      window.TFTeamSuppliers.render(body);
    }
    else if (rolesOn() && T.tab === "roles") window.TFTeamRoles.renderRoles(body);
    else if (rolesOn() && T.tab === "activity") window.TFTeamRoles.renderActivity(body);
    else if (rolesOn() && T.tab === "members") window.TFTeamRoles.renderMembers(body);
    else if (T.tab === "tasks") renderTasks(body); else if (T.tab === "members") renderMembers(body); else renderPipeline(body);
  }

  function stepsHtml(n) {
    return '<div class="tm-steps"><span class="tm-step' + (n === 1 ? " is-on" : "") + '"><i>1</i>Name your team</span><span>&rarr;</span><span class="tm-step' + (n === 2 ? " is-on" : "") + '"><i>2</i>Invite colleagues</span></div>';
  }

  // Second set-up step, shown right after the team is created: invite people (optional), then land on the shared pipeline.
  function renderInviteStep(body, tabs, d) {
    tabs.hidden = true;
    ov.querySelector(".tm-head h2").textContent = d.team.name;
    ov.querySelector(".tm-head small").textContent = "Team created";
    var roles = INVITE_ROLES;
    paint(body, "teamInvite", { added: T.added || [] }, inviteStepHtml);
    var emailIn = body.querySelector("#mbEmail"), role = "member";
    Array.prototype.forEach.call(body.querySelectorAll(".tm-seg button"), function (b) {
      b.addEventListener("click", function () {
        role = b.getAttribute("data-r");
        Array.prototype.forEach.call(body.querySelectorAll(".tm-seg button"), function (x) { var on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", String(on)); });
        body.querySelector("#mbHelp").textContent = roles.filter(function (r) { return r[0] === role; })[0][2];
      });
    });
    var done = function () { T.setup = false; T.tab = "pipeline"; load(); };
    var add = function () {
      var em = emailIn.value.trim();
      if (!em) { body.querySelector("#tmErr").textContent = "Type their email, or press Skip for now."; emailIn.focus(); return; }
      api("/api/team/members", "POST", { username: em, role: role }).then(function (r) {
        if (r.ok) { (T.added = T.added || []).push(em); load(); }
        else body.querySelector("#tmErr").textContent = (r.error || "Could not add them.") + " They may need to sign up to TenderFlow first.";
      });
    };
    body.querySelector("#mbAdd").addEventListener("click", add);
    body.querySelector("#mbDone").addEventListener("click", done);
    emailIn.addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
    setTimeout(function () { emailIn.focus(); }, 50);
  }

  function memberOptions(members, sel, withNone) {
    return (withNone ? '<option value="">Unassigned</option>' : "") + members.map(function (m) {
      return '<option value="' + esc(m.username) + '"' + (m.username === sel ? " selected" : "") + '>' + esc(m.username) + '</option>';
    }).join("");
  }

  function renderPipeline(body) {
    var v = { hidden: rolesOn() && T.data.can_see_pipeline === false, items: T.data.items || [], members: T.data.members || [], me: T.data.me,
      open: T.openComments, canShare: can("pipeline.share"), canUpdate: can("pipeline.update"), canRemoveAny: can("pipeline.remove_any") };
    paint(body, "teamPipeline", v, pipelineHtml);
    if (v.hidden) return;
    if (can("pipeline.share")) fillMine(body);
    Array.prototype.forEach.call(body.querySelectorAll("[data-stage]"), function (s) { s.addEventListener("change", function () { patchItem(s.getAttribute("data-stage"), { stage: s.value }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-assign]"), function (s) { s.addEventListener("change", function () { patchItem(s.getAttribute("data-assign"), { assignee: s.value }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-rm]"), function (b) { b.addEventListener("click", function () { ask("Remove this tender?", "It is removed from the team pipeline for everyone. It stays in your own pipeline.", "Remove").then(function (ok) { if (ok) api("/api/team/items/" + encodeURIComponent(b.getAttribute("data-rm")), "DELETE").then(load); }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-cm]"), function (b) { b.addEventListener("click", function () { var k = b.getAttribute("data-cm"); T.openComments[k] = !T.openComments[k]; render(); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-cmbox]"), function (box) { loadComments(box); });
  }

  function fillMine(body) {
    api("/api/pipeline").then(function (p) {
      var shared = {}; (T.data.items || []).forEach(function (i) { shared[i.tender_key] = 1; });
      var sel = body.querySelector("#tmMine"); if (!sel) return;
      (p.items || []).filter(function (i) { return !shared[i.tender_key]; }).forEach(function (i) {
        var o = document.createElement("option"); o.value = i.tender_key; o.textContent = (i.title || i.tender_key).slice(0, 90); sel.appendChild(o);
      });
      var btn = body.querySelector("#tmShare");
      btn.addEventListener("click", function () {
        if (!sel.value) { body.querySelector("#tmErr").textContent = "Pick a tender first."; return; }
        api("/api/team/items", "POST", { tender_key: sel.value }).then(function (r) { if (r.ok) load(); else body.querySelector("#tmErr").textContent = r.error || "Could not share."; });
      });
    });
  }

  function patchItem(key, patch) {
    api("/api/team/items/" + encodeURIComponent(key), "PATCH", patch).then(function (r) {
      if (!r.ok) { ask("Could not save", r.error || "Could not save that change.").then(load); return; }
      load();
    });
  }

  function loadComments(box) {
    var key = box.getAttribute("data-cmbox");
    api("/api/team/comments?tender_key=" + encodeURIComponent(key)).then(function (r) {
      paint(box, "teamComments", { comments: r.comments || [], canComment: can("pipeline.comment") }, commentsHtml);
      var go = box.querySelector("[data-cmgo]");
      if (go) go.addEventListener("click", function () {
        var inp = box.querySelector("[data-cmin]"), v = inp.value.trim(); if (!v) return;
        api("/api/team/comments", "POST", { tender_key: key, body: v }).then(function () { load(); });
      });
    });
  }

  function renderTasks(body) {
    paint(body, "teamTasks", { tasks: T.data.tasks || [], items: T.data.items || [], members: T.data.members || [], me: T.data.me, canManage: can("tasks.manage") }, tasksHtml);
    var add = body.querySelector("#tkAdd");
    if (add) add.addEventListener("click", function () {
      var title = body.querySelector("#tkTitle").value.trim();
      if (!title) { body.querySelector("#tmErr").textContent = "Describe the task."; return; }
      api("/api/team/tasks", "POST", { title: title, assignee: body.querySelector("#tkWho").value, due: body.querySelector("#tkDue").value, tender_key: body.querySelector("#tkFor").value }).then(function (r) { if (r.ok) load(); else body.querySelector("#tmErr").textContent = r.error || "Could not add the task."; });
    });
    Array.prototype.forEach.call(body.querySelectorAll("[data-done]"), function (c) { c.addEventListener("change", function () { api("/api/team/tasks/" + c.getAttribute("data-done"), "PATCH", { done: c.checked }).then(load); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-tkrm]"), function (b) { b.addEventListener("click", function () { api("/api/team/tasks/" + b.getAttribute("data-tkrm"), "DELETE").then(load); }); });
    // A request for quote's "Quotes due" task (phase 4) opens that request in Suppliers › Quote requests
    Array.prototype.forEach.call(body.querySelectorAll("[data-tkrfq]"), function (b) {
      b.addEventListener("click", function () {
        if (!window.TFTeamSuppliers || !window.TFTeamSuppliers.openRfq) return;
        window.TFTeamSuppliers.openRfq(b.getAttribute("data-tkrfq"));
        T.tab = "suppliers"; render();
      });
    });
  }

  function initials(u) {
    var p = String(u || "?").split("@")[0].split(/[._\- ]+/).filter(Boolean);
    return ((p[0] || "?").charAt(0) + (p[1] ? p[1].charAt(0) : (p[0] || "").charAt(1))).toUpperCase();
  }

  function renderMembers(body) {
    paint(body, "teamMembers", { members: T.data.members || [], me: T.data.me, isAdmin: isAdmin(), owner: T.data.team.role === "owner" }, membersHtml);

    var role = "member";
    Array.prototype.forEach.call(body.querySelectorAll(".tm-seg button"), function (b) {
      b.addEventListener("click", function () {
        role = b.getAttribute("data-r");
        Array.prototype.forEach.call(body.querySelectorAll(".tm-seg button"), function (x) { var on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", String(on)); });
        body.querySelector("#mbHelp").textContent = ROLE_HELP[role];
      });
    });
    var add = body.querySelector("#mbAdd");
    if (add) {
      var go = function () {
        var em = body.querySelector("#mbEmail").value.trim();
        if (!em) { body.querySelector("#tmErr").textContent = "Type their email first."; body.querySelector("#mbEmail").focus(); return; }
        add.disabled = true;
        api("/api/team/members", "POST", { username: em, role: role }).then(function (r) { if (r.ok) load(); else { add.disabled = false; body.querySelector("#tmErr").textContent = (r.error || "Could not add them.") + " They may need to sign up to TenderFlow first."; } });
      };
      add.addEventListener("click", go);
      body.querySelector("#mbEmail").addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
    }
    Array.prototype.forEach.call(body.querySelectorAll("[data-role]"), function (s) { s.addEventListener("change", function () { api("/api/team/members/" + encodeURIComponent(s.getAttribute("data-role")), "PATCH", { role: s.value }).then(load); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-kick]"), function (b) { b.addEventListener("click", function () {
      var self = b.getAttribute("data-kick") === T.data.me;
      ask(self ? "Leave this team?" : "Remove this member?", self ? "You will lose access to the team's shared pipeline, tasks and comments." : b.getAttribute("data-kick") + " will lose access to the team's shared pipeline, tasks and comments.", self ? "Leave team" : "Remove", true)
        .then(function (ok) { if (ok) api("/api/team/members/" + encodeURIComponent(b.getAttribute("data-kick")), "DELETE").then(load); });
    }); });
    var del = body.querySelector("#mbDel");
    if (del) del.addEventListener("click", function () {
      ask("Delete this team?", "The team, its shared pipeline, comments and tasks are deleted for everyone. Your own pipeline is not affected. This cannot be undone.", "Delete team", true)
        .then(function (ok) { if (ok) { T.setup = false; api("/api/team", "DELETE").then(load); } });
    });
  }

  // ───────────────────────── Integrations ─────────────────────────
  function openIntegrations() {
    open("Integrations", "Calendar, export and CRM");
    ov.querySelector(".tm-head h2").textContent = "Connections";
    // one menu entry, two pages (28 Dec, S5): the same switch is on the Connections page
    var sw = ov.querySelector(".tm-tabs");
    sw.hidden = false;
    sw.innerHTML = '<div class="pg-switch" role="group" aria-label="Connections"><button type="button" aria-pressed="false" data-goto-nav="btnConnectionsNav">Apps and accounts</button><button type="button" class="is-on" aria-pressed="true">Calendar, export and CRM</button></div>';
    var body = ov.querySelector(".tm-body");
    note(body, "loading", "Loading…");
    api("/api/integrations").then(function (d) {
      if (!ov) return;
      var v = integrationsModel(d, location.origin), first = true, timer = null;
      // React redraws only what changed (the webhook address being typed stays); the HTML view is drawn once, then
      // changed in place for the same reason
      var draw = function () {
        v.nonce = drawNo;
        if (root.TFDraw && root.TFDraw("teamIntegrations", body, v)) return;
        if (first) { body.innerHTML = integrationsHtml(v); return; }
        var cp = body.querySelector("#icCopy"), menu = body.querySelector("#icMenu"), add = body.querySelector("#icAdd"), m = body.querySelector("#icMsg");
        if (cp) { cp.innerHTML = v.copied ? ICON.check : ICON.copy; body.querySelector("#icCopied").textContent = v.copyNote; }
        if (menu) { menu.hidden = !v.menu; add.setAttribute("aria-expanded", String(v.menu)); }
        m.className = v.msg ? (v.msg.bad ? "tm-err" : "tm-ok") : "tm-muted"; m.textContent = v.msg ? v.msg.text : "";
      };
      var drawNo = ++integrationsDraws;
      draw(); first = false;
      var msg = function (text, bad) { v.msg = { text: text, bad: !!bad }; draw(); };
      var copyNote = function (copied, text) { v.copied = copied; v.copyNote = text; draw(); };
      body.addEventListener("click", function (e) {
        var t = e.target.closest ? e.target.closest("button") : null, id = t && t.id;
        if (id !== "icAdd" && v.menu) { v.menu = false; draw(); }   // a click anywhere else closes the calendar menu
        if (id === "icAdd") { v.menu = !v.menu; draw(); }
        else if (id === "icMake") {
          var rotate = function () { api("/api/integrations/calendar/rotate", "POST", {}).then(function () { openIntegrations(); }); };
          if (!v.cal) { rotate(); return; }
          ask("Create a new link?", "The current link stops working, so any calendar already subscribed to it will stop updating until you add the new one.", "Create new link").then(function (ok) { if (ok) rotate(); });
        } else if (id === "icCopy") {
          var u = body.querySelector("#icUrl");
          var showSel = function () { var rg = document.createRange(); rg.selectNodeContents(u); var sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(rg); copyNote(false, "Press Ctrl+C to copy the selected link"); };
          var ok = function () { copyNote(true, "Link copied"); clearTimeout(timer); timer = setTimeout(function () { if (ov) copyNote(false, ""); }, 2000); };
          try { navigator.clipboard.writeText(v.cal).then(ok, showSel); } catch (err) { showSel(); }
        } else if (id === "icSave") {
          api("/api/integrations/webhook", "POST", { url: body.querySelector("#icHook").value.trim() }).then(function (r) { r.ok ? msg("Saved.") : msg(r.error || "Could not save.", true); });
        } else if (id === "icTest" || id === "icSend") {
          var test = id === "icTest";
          msg("Sending…");
          api("/api/integrations/webhook/send", "POST", { test: test }).then(function (r) { r.ok ? msg(test ? "Test delivered." : "Sent " + (r.sent || 0) + " tender(s).") : msg(r.error || "Delivery failed.", true); });
        }
      });
    });
  }
  var integrationsDraws = 0;

  function wire() {
    var t = document.getElementById("btnTeam"), i = document.getElementById("btnIntegrations");
    if (t) t.addEventListener("click", openTeam);
    if (i) i.addEventListener("click", openIntegrations);
    // shell.js closes these pages when another sidebar page opens
    window.closeTeamPage = function () { if (ov && ov.id === "teamModal") close(); };
    window.closeIntegrationsPage = function () { if (ov && ov.id === "integrationsModal") close(); };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})(typeof window !== "undefined" ? window : globalThis);
