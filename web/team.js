/* Team workspace and Integrations panels. Both are self-contained overlays opened from the sidebar
   (Team, Integrations). Talks to /api/team* and /api/integrations*, /api/export/*, /api/calendar/*. */
(function () {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function api(url, method, body) {
    var opts = { method: method || "GET", credentials: "same-origin", headers: {} };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }

  var STAGES = ["watching", "bidding", "submitted", "won", "lost"];
  var ROLES = ["owner", "admin", "member", "viewer"];
  var ROLE_HELP = { owner: "Everything, including deleting the team", admin: "Manage members and anyone's items", member: "Share tenders, comment, update stage, add tasks", viewer: "Read only" };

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
      ".tm-link{font:inherit;font-size:12.5px;background:var(--ground,#f1f5f9);padding:6px 8px;border-radius:6px;word-break:break-all;display:block;margin:6px 0}";
    document.head.appendChild(s);
  }

  var ov = null;
  function close() { if (ov) { ov.remove(); ov = null; } document.removeEventListener("keydown", onKey); }
  function onKey(e) { if (e.key === "Escape") close(); }
  function open(title, sub) {
    addStyle(); close();
    ov = document.createElement("div"); ov.className = "tm-ov";
    ov.innerHTML = '<div class="tm-box" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="tm-head"><h2>' + esc(title) + '</h2><small>' + esc(sub || "") + '</small><button class="tm-x" type="button" aria-label="Close">×</button></div><div class="tm-tabs" hidden></div><div class="tm-body"></div></div>';
    ov.addEventListener("mousedown", function (e) { if (e.target === ov) close(); });
    ov.querySelector(".tm-x").addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(ov);
    return ov;
  }

  // ───────────────────────── Team ─────────────────────────
  var T = { data: null, tab: "pipeline", openComments: {} };

  function canEdit() { return T.data && T.data.team && T.data.team.role !== "viewer"; }
  function isAdmin() { return T.data && T.data.team && (T.data.team.role === "owner" || T.data.team.role === "admin"); }

  function openTeam() {
    open("Team workspace", "Share tenders, assign work, keep notes in one place");
    load();
  }
  function load() {
    var body = ov && ov.querySelector(".tm-body"); if (!body) return;
    body.innerHTML = '<p class="tm-muted">Loading…</p>';
    api("/api/team").then(function (d) { T.data = d; render(); });
  }

  function render() {
    if (!ov) return;
    var body = ov.querySelector(".tm-body"), tabs = ov.querySelector(".tm-tabs"), d = T.data || {};
    if (d._status && d._status >= 400 && !d.team && d.error) { tabs.hidden = true; body.innerHTML = '<p class="tm-err">' + esc(d.error) + '</p>'; return; }
    if (!d.team) {
      tabs.hidden = true;
      body.innerHTML = '<div class="tm-card"><h3>Create a team workspace</h3><p class="tm-muted">A team shares a tender pipeline, comments and tasks. You become its owner and can add colleagues by their sign-in email (they need an account first).</p>' +
        '<div class="tm-row"><input id="tmName" class="tm-in" maxlength="80" placeholder="Team name, e.g. Bid team"><button id="tmCreate" class="tm-btn tm-btn--p" type="button">Create team</button></div><div id="tmErr" class="tm-err"></div></div>';
      body.querySelector("#tmCreate").addEventListener("click", function () {
        var name = body.querySelector("#tmName").value.trim();
        if (!name) { body.querySelector("#tmErr").textContent = "Give the team a name."; return; }
        api("/api/team", "POST", { name: name }).then(function (r) { if (r.ok) load(); else body.querySelector("#tmErr").textContent = r.error || "Could not create the team."; });
      });
      return;
    }
    ov.querySelector(".tm-head h2").textContent = d.team.name;
    ov.querySelector(".tm-head small").textContent = "Your role: " + d.team.role;
    tabs.hidden = false;
    var open_tasks = (d.tasks || []).filter(function (t) { return !t.done; }).length;
    tabs.innerHTML = [["pipeline", "Shared pipeline (" + (d.items || []).length + ")"], ["tasks", "Tasks (" + open_tasks + " open)"], ["members", "Members (" + (d.members || []).length + ")"]].map(function (t) {
      return '<button type="button" class="tm-tab' + (T.tab === t[0] ? " is-on" : "") + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
    }).join("");
    Array.prototype.forEach.call(tabs.querySelectorAll(".tm-tab"), function (b) { b.addEventListener("click", function () { T.tab = b.getAttribute("data-tab"); render(); }); });
    if (T.tab === "tasks") renderTasks(body); else if (T.tab === "members") renderMembers(body); else renderPipeline(body);
  }

  function memberOptions(sel, withNone) {
    return (withNone ? '<option value="">Unassigned</option>' : "") + (T.data.members || []).map(function (m) {
      return '<option value="' + esc(m.username) + '"' + (m.username === sel ? " selected" : "") + '>' + esc(m.username) + '</option>';
    }).join("");
  }

  function renderPipeline(body) {
    var items = T.data.items || [], h = "";
    if (canEdit()) {
      h += '<div class="tm-row"><select id="tmMine" class="tm-sel" style="flex:1 1 260px"><option value="">Share a tender from my pipeline…</option></select><button id="tmShare" class="tm-btn tm-btn--p" type="button">Share with team</button></div><div id="tmErr" class="tm-err"></div>';
    }
    if (!items.length) h += '<p class="tm-muted">Nothing shared yet. Track tenders in your own Pipeline, then share the ones the team should work on.</p>';
    else {
      h += '<table class="tm-tbl"><thead><tr><th>Tender</th><th>Deadline</th><th>Stage</th><th>Owner</th><th></th></tr></thead><tbody>';
      items.forEach(function (it) {
        var k = esc(it.tender_key);
        h += '<tr><td><b>' + esc(it.title || it.tender_key) + '</b><div class="tm-muted">' + esc(it.contracting_authority || "") + (it.source ? " · " + esc(it.source) : "") + ' · shared by ' + esc(it.added_by) + '</div></td>' +
          '<td>' + esc(it.submission_deadline || "—") + '</td>' +
          '<td><select class="tm-sel" data-stage="' + k + '"' + (canEdit() ? "" : " disabled") + '>' + STAGES.map(function (s) { return '<option' + (s === it.stage ? " selected" : "") + '>' + s + '</option>'; }).join("") + '</select></td>' +
          '<td><select class="tm-sel" data-assign="' + k + '"' + (canEdit() ? "" : " disabled") + '>' + memberOptions(it.assignee, true) + '</select></td>' +
          '<td style="white-space:nowrap"><button class="tm-btn" type="button" data-cm="' + k + '">Comments (' + (it.comment_count || 0) + ')</button>' +
          ((isAdmin() || it.added_by === T.data.me) ? ' <button class="tm-btn" type="button" data-rm="' + k + '" title="Remove from team">✕</button>' : "") + '</td></tr>' +
          (T.openComments[it.tender_key] ? '<tr><td colspan="5"><div class="tm-cm" data-cmbox="' + k + '"><span class="tm-muted">Loading…</span></div></td></tr>' : "");
      });
      h += "</tbody></table>";
    }
    body.innerHTML = h;
    if (canEdit()) fillMine(body);
    Array.prototype.forEach.call(body.querySelectorAll("[data-stage]"), function (s) { s.addEventListener("change", function () { patchItem(s.getAttribute("data-stage"), { stage: s.value }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-assign]"), function (s) { s.addEventListener("change", function () { patchItem(s.getAttribute("data-assign"), { assignee: s.value }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-rm]"), function (b) { b.addEventListener("click", function () { if (window.confirm("Remove this tender from the team pipeline? It stays in your own pipeline.")) api("/api/team/items/" + encodeURIComponent(b.getAttribute("data-rm")), "DELETE").then(load); }); });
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
      if (!r.ok) { window.alert(r.error || "Could not save that change."); }
      load();
    });
  }

  function loadComments(box) {
    var key = box.getAttribute("data-cmbox");
    api("/api/team/comments?tender_key=" + encodeURIComponent(key)).then(function (r) {
      var list = (r.comments || []).map(function (c) { return '<p><b>' + esc(c.username) + '</b> <span class="tm-muted">' + esc(String(c.created_at || "").slice(0, 16).replace("T", " ")) + '</span><br>' + esc(c.body) + '</p>'; }).join("") || '<p class="tm-muted">No comments yet.</p>';
      box.innerHTML = list + (canEdit() ? '<div class="tm-row" style="margin:6px 0 0"><input class="tm-in" maxlength="1000" placeholder="Add a comment" data-cmin><button class="tm-btn tm-btn--p" type="button" data-cmgo>Post</button></div>' : "");
      var go = box.querySelector("[data-cmgo]");
      if (go) go.addEventListener("click", function () {
        var inp = box.querySelector("[data-cmin]"), v = inp.value.trim(); if (!v) return;
        api("/api/team/comments", "POST", { tender_key: key, body: v }).then(function () { load(); });
      });
    });
  }

  function renderTasks(body) {
    var tasks = T.data.tasks || [], h = "";
    if (canEdit()) {
      h += '<div class="tm-row"><input id="tkTitle" class="tm-in" maxlength="200" placeholder="New task, e.g. Draft the method statement"><select id="tkWho" class="tm-sel">' + memberOptions(T.data.me, true) + '</select><input id="tkDue" class="tm-in" type="date" style="flex:0 0 150px"><select id="tkFor" class="tm-sel"><option value="">No tender</option>' + (T.data.items || []).map(function (i) { return '<option value="' + esc(i.tender_key) + '">' + esc((i.title || i.tender_key).slice(0, 50)) + '</option>'; }).join("") + '</select><button id="tkAdd" class="tm-btn tm-btn--p" type="button">Add task</button></div><div id="tmErr" class="tm-err"></div>';
    }
    if (!tasks.length) h += '<p class="tm-muted">No tasks yet.</p>';
    else {
      h += '<table class="tm-tbl"><thead><tr><th></th><th>Task</th><th>Assigned to</th><th>Due</th><th></th></tr></thead><tbody>' + tasks.map(function (t) {
        var tender = (T.data.items || []).filter(function (i) { return i.tender_key === t.tender_key; })[0];
        return '<tr><td><input type="checkbox" data-done="' + t.id + '"' + (t.done ? " checked" : "") + (canEdit() ? "" : " disabled") + ' aria-label="Done"></td><td' + (t.done ? ' style="text-decoration:line-through;color:#64748b"' : "") + '>' + esc(t.title) + (tender ? '<div class="tm-muted">' + esc(tender.title) + '</div>' : "") + '</td><td>' + esc(t.assignee || "—") + '</td><td>' + esc(t.due || "—") + '</td><td>' + (canEdit() ? '<button class="tm-btn" type="button" data-tkrm="' + t.id + '">✕</button>' : "") + '</td></tr>';
      }).join("") + "</tbody></table>";
    }
    body.innerHTML = h;
    var add = body.querySelector("#tkAdd");
    if (add) add.addEventListener("click", function () {
      var title = body.querySelector("#tkTitle").value.trim();
      if (!title) { body.querySelector("#tmErr").textContent = "Describe the task."; return; }
      api("/api/team/tasks", "POST", { title: title, assignee: body.querySelector("#tkWho").value, due: body.querySelector("#tkDue").value, tender_key: body.querySelector("#tkFor").value }).then(function (r) { if (r.ok) load(); else body.querySelector("#tmErr").textContent = r.error || "Could not add the task."; });
    });
    Array.prototype.forEach.call(body.querySelectorAll("[data-done]"), function (c) { c.addEventListener("change", function () { api("/api/team/tasks/" + c.getAttribute("data-done"), "PATCH", { done: c.checked }).then(load); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-tkrm]"), function (b) { b.addEventListener("click", function () { api("/api/team/tasks/" + b.getAttribute("data-tkrm"), "DELETE").then(load); }); });
  }

  function renderMembers(body) {
    var h = '<table class="tm-tbl"><thead><tr><th>Member</th><th>Role</th><th></th></tr></thead><tbody>' + (T.data.members || []).map(function (m) {
      var self = m.username === T.data.me;
      var roleCell = (isAdmin() && m.role !== "owner" && !self)
        ? '<select class="tm-sel" data-role="' + esc(m.username) + '">' + ROLES.filter(function (r) { return r !== "owner"; }).map(function (r) { return '<option' + (r === m.role ? " selected" : "") + '>' + r + '</option>'; }).join("") + '</select>'
        : esc(m.role);
      var act = (m.role !== "owner" && (isAdmin() || self)) ? '<button class="tm-btn" type="button" data-kick="' + esc(m.username) + '">' + (self ? "Leave team" : "Remove") + '</button>' : "";
      return '<tr><td>' + esc(m.username) + (self ? ' <span class="tm-muted">(you)</span>' : "") + '</td><td>' + roleCell + '</td><td>' + act + '</td></tr>';
    }).join("") + "</tbody></table>";
    h += '<p class="tm-muted" style="margin-top:10px">' + ROLES.map(function (r) { return "<b>" + r + "</b>: " + ROLE_HELP[r]; }).join(" · ") + "</p>";
    if (isAdmin()) {
      h += '<div class="tm-card" style="margin-top:12px"><h3>Add a colleague</h3><div class="tm-row"><input id="mbEmail" class="tm-in" type="email" placeholder="Their sign-in email"><select id="mbRole" class="tm-sel"><option>member</option><option>viewer</option><option>admin</option></select><button id="mbAdd" class="tm-btn tm-btn--p" type="button">Add</button></div><div id="tmErr" class="tm-err"></div></div>';
    }
    if (T.data.team.role === "owner") h += '<button id="mbDel" class="tm-btn" type="button" style="margin-top:8px;color:#b91c1c">Delete this team</button>';
    body.innerHTML = h;
    var add = body.querySelector("#mbAdd");
    if (add) add.addEventListener("click", function () {
      var em = body.querySelector("#mbEmail").value.trim();
      if (!em) { body.querySelector("#tmErr").textContent = "Enter their email."; return; }
      api("/api/team/members", "POST", { username: em, role: body.querySelector("#mbRole").value }).then(function (r) { if (r.ok) load(); else body.querySelector("#tmErr").textContent = r.error || "Could not add them."; });
    });
    Array.prototype.forEach.call(body.querySelectorAll("[data-role]"), function (s) { s.addEventListener("change", function () { api("/api/team/members/" + encodeURIComponent(s.getAttribute("data-role")), "PATCH", { role: s.value }).then(load); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-kick]"), function (b) { b.addEventListener("click", function () { if (window.confirm("Are you sure?")) api("/api/team/members/" + encodeURIComponent(b.getAttribute("data-kick")), "DELETE").then(load); }); });
    var del = body.querySelector("#mbDel");
    if (del) del.addEventListener("click", function () { if (window.confirm("Delete the team, its shared pipeline, comments and tasks? Your own pipeline is not affected.")) api("/api/team", "DELETE").then(load); });
  }

  // ───────────────────────── Integrations ─────────────────────────
  function openIntegrations() {
    open("Integrations", "Calendar, export and CRM");
    var body = ov.querySelector(".tm-body");
    body.innerHTML = '<p class="tm-muted">Loading…</p>';
    api("/api/integrations").then(function (d) {
      if (!ov) return;
      var cal = d.calendar_url ? (location.origin + d.calendar_url) : "";
      body.innerHTML =
        '<div class="tm-card"><h3>Calendar: tender deadlines</h3><p class="tm-muted">Every tender in your pipeline with a deadline, as calendar events. Subscribe once in Google Calendar, Outlook or Apple Calendar (add by URL) and it stays up to date.</p>' +
        '<code class="tm-link" id="icUrl">' + esc(cal || "Not created yet") + '</code>' +
        '<div class="tm-row"><button id="icMake" class="tm-btn tm-btn--p" type="button">' + (cal ? "Create a new link (old one stops working)" : "Create subscription link") + '</button>' +
        (cal ? '<button id="icCopy" class="tm-btn" type="button">Copy link</button>' : "") +
        '<a class="tm-btn" href="/api/calendar/deadlines.ics" download>Download .ics once</a></div><div class="tm-muted">Anyone with the link can see these tender titles and deadlines, so keep it private.</div></div>' +
        '<div class="tm-card"><h3>Export</h3><p class="tm-muted">Your pipeline as a spreadsheet, or laid out for a CRM import.</p><div class="tm-row">' +
        '<a class="tm-btn" href="/api/export/pipeline.csv">Pipeline (CSV)</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=hubspot">For HubSpot</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=salesforce">For Salesforce</a><a class="tm-btn" href="/api/export/pipeline.csv?crm=pipedrive">For Pipedrive</a><a class="tm-btn" href="/api/export/team.csv">Team pipeline (CSV)</a></div></div>' +
        '<div class="tm-card"><h3>CRM webhook</h3><p class="tm-muted">Send your pipeline to any tool that accepts a webhook (Zapier, Make, n8n, or your CRM\'s own). We POST JSON to the address below when you press Send. https addresses only.</p>' +
        '<div class="tm-row"><input id="icHook" class="tm-in" type="url" placeholder="https://hooks.example.com/…" value="' + esc((d.webhook && d.webhook.url) || "") + '"><button id="icSave" class="tm-btn" type="button">Save</button></div>' +
        '<div class="tm-row"><button id="icTest" class="tm-btn" type="button">Send a test</button><button id="icSend" class="tm-btn tm-btn--p" type="button">Send my pipeline</button></div><div id="icMsg" class="tm-muted"></div></div>';
      var msg = function (t, bad) { var m = body.querySelector("#icMsg"); m.className = bad ? "tm-err" : "tm-ok"; m.textContent = t; };
      body.querySelector("#icMake").addEventListener("click", function () { api("/api/integrations/calendar/rotate", "POST", {}).then(function () { openIntegrations(); }); });
      var cp = body.querySelector("#icCopy");
      if (cp) cp.addEventListener("click", function () { try { navigator.clipboard.writeText(cal); cp.textContent = "Copied"; } catch (e) { window.prompt("Copy this link", cal); } });
      body.querySelector("#icSave").addEventListener("click", function () { api("/api/integrations/webhook", "POST", { url: body.querySelector("#icHook").value.trim() }).then(function (r) { r.ok ? msg("Saved.") : msg(r.error || "Could not save.", true); }); });
      var send = function (test) { msg("Sending…"); api("/api/integrations/webhook/send", "POST", { test: !!test }).then(function (r) { r.ok ? msg(test ? "Test delivered." : "Sent " + (r.sent || 0) + " tender(s).") : msg(r.error || "Delivery failed.", true); }); };
      body.querySelector("#icTest").addEventListener("click", function () { send(true); });
      body.querySelector("#icSend").addEventListener("click", function () { send(false); });
    });
  }

  function wire() {
    var t = document.getElementById("btnTeam"), i = document.getElementById("btnIntegrations");
    if (t) t.addEventListener("click", openTeam);
    if (i) i.addEventListener("click", openIntegrations);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
