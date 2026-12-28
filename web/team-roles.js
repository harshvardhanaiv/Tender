/* Team roles and permissions screens (TEAM_ROLES=1), shown inside the Team panel (team.js):
   - Roles: the team's roles with "N permissions · N people"; for the chosen role a People tab (move people in and out)
     and a Permissions tab (grouped tick boxes, "uses credits" marked, Save says how many people it affects).
   - Members: invite by email with a role, pending invites (resend / cancel), each person's role, a Custom badge when they
     have their own changes, credits used this month, and a Permissions dialog (Use role / Allow / Deny per permission).
   - Activity: who changed which role, permission, person or invite.
   - Across the app: buttons the person's role doesn't allow are greyed with the reason; the server refuses them anyway.
   Uses window.TFTeam (api, esc, ask, load, body, data) from team.js. */
(function () {
  "use strict";

  var P = { me: null };          // /api/me/permissions
  var R = { data: null, sel: null, tab: "people", draft: null, actUser: "" };

  function TT() { return window.TFTeam; }
  function esc(s) { return TT().esc(s); }
  function api(u, m, b) { return TT().api(u, m, b); }

  function addStyle() {
    if (document.getElementById("trStyle")) return;
    var s = document.createElement("style");
    s.id = "trStyle";
    s.textContent =
      ".tr-wrap{display:grid;grid-template-columns:300px minmax(0,1fr);gap:18px;align-items:start}" +
      "@media(max-width:820px){.tr-wrap{grid-template-columns:1fr}}" +
      ".tr-list{border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:8px;display:flex;flex-direction:column;gap:4px}" +
      ".tr-role{display:flex;align-items:center;gap:8px;border:0;background:none;text-align:left;font:inherit;padding:10px 12px;border-radius:10px;cursor:pointer;color:inherit;width:100%}" +
      ".tr-role:hover{background:rgba(15,23,42,.05)}.tr-role.is-on{background:rgba(15,118,110,.1)}" +
      ".tr-role b{display:block;font-size:15px}.tr-role small{display:block;color:var(--muted,#64748b);font-size:12.5px;margin-top:2px}" +
      ".tr-role__t{flex:1;min-width:0}.tr-tag{font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 8px;background:var(--line,#e2e8f0);color:var(--muted,#475569)}" +
      ".tr-tag--lock{background:rgba(180,83,9,.12);color:#92400e}.tr-tag--custom{background:rgba(124,58,237,.12);color:#6d28d9}" +
      ".tr-main{border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:18px;min-width:0}" +
      ".tr-main h3{margin:0;font-size:19px}.tr-main .tr-desc{color:var(--muted,#64748b);font-size:14px;margin:4px 0 12px}" +
      ".tr-sub{display:flex;gap:4px;border-bottom:1px solid var(--line,#e2e8f0);margin:0 0 14px}" +
      ".tr-sub button{border:0;background:none;font:inherit;font-size:14.5px;padding:10px 14px;cursor:pointer;color:var(--muted,#64748b);border-bottom:2px solid transparent}" +
      ".tr-sub button.is-on{color:var(--ink,#0f172a);border-bottom-color:var(--teal,#0f766e);font-weight:600}" +
      ".tr-grp{border:1px solid var(--line,#eef2f7);border-radius:12px;padding:10px 14px;margin:0 0 10px}" +
      ".tr-grp__h{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:14px;margin:0 0 6px}" +
      ".tr-grp__h label{font-weight:500;font-size:13px;color:var(--muted,#64748b);display:flex;gap:6px;align-items:center;cursor:pointer}" +
      ".tr-perm{display:flex;align-items:center;gap:10px;padding:7px 0;font-size:14.5px;border-top:1px solid var(--line,#f1f5f9)}" +
      ".tr-perm:first-of-type{border-top:0}.tr-perm input{width:18px;height:18px}.tr-perm span{flex:1}" +
      ".tr-cr{font-size:11.5px;font-weight:600;color:#b45309;background:rgba(245,158,11,.14);border-radius:999px;padding:2px 8px}" +
      ".tr-save{position:sticky;bottom:0;background:var(--panel,#fff);display:flex;gap:10px;align-items:center;justify-content:flex-end;padding:10px 0 0;border-top:1px solid var(--line,#e2e8f0)}" +
      ".tr-memx{flex-wrap:wrap;row-gap:8px}.tr-memx .tm-mem__who{flex:1 1 200px;min-width:200px}.tr-memx .tm-mem__who span{overflow-wrap:anywhere}" +
      ".tr-mem-ctl{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-left:auto}" +
      ".tr-pp{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line,#eef2f7)}.tr-pp:last-child{border-bottom:0}" +
      ".tr-pp .tm-sel{height:38px;font-size:14px}.tr-pp .tm-btn{height:38px;font-size:13.5px;padding:0 12px}" +
      ".tr-tri{display:inline-flex;border:1px solid var(--line,#cbd5e1);border-radius:9px;overflow:hidden}" +
      ".tr-tri button{border:0;background:none;font:inherit;font-size:12.5px;padding:6px 10px;cursor:pointer;color:var(--muted,#475569)}" +
      ".tr-tri button.is-on{background:var(--teal,#0f766e);color:#fff}.tr-tri button.is-deny.is-on{background:#b91c1c}" +
      ".tr-has{font-size:12px;color:var(--muted,#64748b);min-width:86px}" +
      ".tr-dlg{max-height:80vh;overflow:auto;width:min(720px,100%)!important}" +
      ".tr-inv{border:1px solid rgba(15,118,110,.35);background:rgba(15,118,110,.06);border-radius:14px;padding:16px 18px;margin:0 0 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}" +
      ".tr-inv div{flex:1;min-width:220px;font-size:15px}" +
      ".tr-act td{font-size:13.5px}.tr-act .tm-muted{font-size:12.5px}" +
      ".tf-perm-off{opacity:.45!important;cursor:not-allowed!important}";
    document.head.appendChild(s);
  }

  // ── What the signed-in person may do, for greying buttons across the app ───────────────────────────────────────
  var GATED = [
    ["ai.bid", "#btnRunBidAssistant, #btnReRunBidAssistant"],
    ["ai.analysis", "#btnRunAnalysis, #btnReRunAnalysis, #btnDeepAnalysis, #btnDeepConfirmRun, #btnDeepRefresh"],
    ["ai.summary", "#btnSummary, #btnReRunSummary"],
    ["ai.fit", "[data-sv-fit]"],
    ["ai.export", "#btnDownloadFullProposal, #btnDownloadFullProposalHeader, #btnDownloadFullProposalS, #btnDownloadProposalPdf, #btnDownloadSubmissionPack, #btnDownloadCoveringLetter, #btnDownloadDissection, #btnDownloadChecklist, #btnDownloadClarifications"],
    ["intel.buyers", "#btnBuyerIntelligence"],
    ["intel.suppliers", "#btnSupplierIntelligence"],
    ["intel.planning", "#btnPlanningLeads"],
    ["intel.funding", "#btnFunding"],
    ["intel.growth", "#btnGrowthStudio"],
    ["billing.buy", "#btnBuySelectedPack, #btnCreditsModalGo"],
    ["export.csv", "#btnExportResults"]
  ];
  function allowed(perm) { return !P.me || !P.me.in_team || (P.me.perms || []).indexOf(perm) >= 0; }
  function reason(perm) { return (P.me && P.me.refusals && P.me.refusals[perm]) || "Your team role doesn't allow this."; }

  function markButtons() {
    if (!P.me || !P.me.in_team) return;
    GATED.forEach(function (g) {
      var off = !allowed(g[0]);
      Array.prototype.forEach.call(document.querySelectorAll(g[1]), function (el) {
        if (off) {
          var why = reason(g[0]);
          if (!el.classList.contains("tf-perm-off")) {
            el.classList.add("tf-perm-off"); el.setAttribute("aria-disabled", "true");
            el.dataset.tfPermTitle = el.getAttribute("title") || el.dataset.tip || "";
          }
          // tooltips.js moves title into data-tip, and translations rewrite titles: keep the reason showing
          var cur = el.getAttribute("title") || el.dataset.tip || "";
          if (cur !== why) { if (cur) el.dataset.tfPermTitle = cur; el.title = why; }
        } else if (el.classList.contains("tf-perm-off")) {
          el.classList.remove("tf-perm-off"); el.removeAttribute("aria-disabled");
          el.title = el.dataset.tfPermTitle || "";
        }
      });
    });
  }
  var markTimer = null;
  function scheduleMark() { if (markTimer) return; markTimer = setTimeout(function () { markTimer = null; markButtons(); }, 250); }

  function loadMyPerms() {
    return fetch("/api/me/permissions", { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.ok) return P.me;
      P.me = d;
      window.tfPerms = d;
      markButtons();
      return d;
    }).catch(function () { return P.me; });
  }

  function startGating() {
    // a click on a button the role doesn't allow says why instead of starting (the server refuses it anyway)
    document.addEventListener("click", function (e) {
      if (!P.me || !P.me.in_team || !e.target || !e.target.closest) return;
      for (var i = 0; i < GATED.length; i++) {
        var el = e.target.closest(GATED[i][1]);
        if (el && !allowed(GATED[i][0])) {
          e.preventDefault(); e.stopImmediatePropagation();
          if (typeof window.showToast === "function") window.showToast(reason(GATED[i][0]), "error");
          return;
        }
      }
    }, true);
    try { new MutationObserver(scheduleMark).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["title"] }); } catch (e) { /* old browser */ }
    loadMyPerms().then(function (d) {
      // the invitation link opens the Team panel, where the invitation is waiting
      if (!d || !d.enabled || d.in_team) return;
      var b = document.getElementById("btnTeam");
      if (/[?&]team_invite=1/.test(location.search)) {
        if (b) setTimeout(function () { b.click(); }, 400);
      } else if (d.invites > 0 && b) {
        // signed in another way: say there is an invitation waiting, once per visit
        try { if (sessionStorage.getItem("tf_invite_seen")) return; sessionStorage.setItem("tf_invite_seen", "1"); } catch (e) { /* storage blocked */ }
        var bar = document.createElement("div");
        bar.setAttribute("role", "status");
        bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:950;background:#0f766e;color:#fff;border-radius:12px;padding:12px 16px;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center;font-size:15px";
        paint(bar, "teamInviteBar", {}, inviteBarHtml);
        var btns = bar.querySelectorAll("button");
        btns[0].addEventListener("click", function () { bar.remove(); b.click(); });
        btns[1].addEventListener("click", function () { bar.remove(); });
        document.body.appendChild(bar);
      }
    });
  }

  // The bar that says an invitation is waiting (once per visit, for someone signed in another way)
  function inviteBarHtml() {
    return '<span>You have an invitation to join a team.</span><button type="button" style="border:0;border-radius:8px;padding:8px 14px;font:inherit;font-weight:700;cursor:pointer">Open Team</button>' +
      '<button type="button" aria-label="Close" style="border:0;background:none;color:#fff;font-size:20px;cursor:pointer">×</button>';
  }

  // ── Invitations waiting for someone not in a team (top of the "create a team" screen) ──────────────────────────
  function invitesHtml(list) {
    return (list || []).map(function (i) {
      return '<div class="tr-inv"><div><b>' + esc(i.invited_by) + '</b> invited you to <b>' + esc(i.team) + '</b> as <b>' + esc(i.role) + '</b>.</div>' +
        '<button type="button" class="tm-btn tm-btn--p" data-inv-ok="' + i.id + '">Join team</button>' +
        '<button type="button" class="tm-btn" data-inv-no="' + i.id + '">Decline</button></div>';
    }).join("");
  }
  function wireInvites(body) {
    Array.prototype.forEach.call(body.querySelectorAll("[data-inv-ok]"), function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        api("/api/team/invites/" + b.getAttribute("data-inv-ok") + "/accept", "POST", {}).then(function (r) {
          if (r.ok) { loadMyPerms(); TT().load(); } else { b.disabled = false; TT().ask("Could not join", r.error || "The invitation could not be used."); }
        });
      });
    });
    Array.prototype.forEach.call(body.querySelectorAll("[data-inv-no]"), function (b) {
      b.addEventListener("click", function () { api("/api/team/invites/" + b.getAttribute("data-inv-no") + "/decline", "POST", {}).then(function () { TT().load(); }); });
    });
  }

  function has(perm) { var d = TT().data(); return !!(d && (d.perms || []).indexOf(perm) >= 0); }
  function roleOptions(roles, sel, opts) {
    opts = opts || {};
    return roles.filter(function (r) { return !r.locked && (!r.hidden || r.id === sel); }).map(function (r) {
      return '<option value="' + r.id + '"' + (r.id === sel ? " selected" : "") + '>' + esc(r.name) + '</option>';
    }).join("");
  }
  function withRoles(fn) {
    return api("/api/team/roles").then(function (d) {
      if (!d.ok) { TT().note(TT().body(), "error", d.error || "Roles could not be loaded."); return; }
      R.data = d; fn(d);
    });
  }

  // ── Roles tab ───────────────────────────────────────────────────────────────────────────────────────────────
  function renderRoles(body) {
    addStyle();
    TT().note(body, "loading", "Loading roles…");
    withRoles(function (d) { drawRoles(body, d); });
  }

  // Draws with React when it is there (TFDraw), else with the HTML-string view of the same plain model.
  function paint(el, name, v, html) { if (!window.TFDraw || !window.TFDraw(name, el, v)) el.innerHTML = html(v); }

  function drawRoles(body, d) {
    var roles = d.roles;
    if (!R.sel || !roles.some(function (r) { return r.id === R.sel; })) R.sel = (roles.filter(function (r) { return !r.locked; })[0] || roles[0] || {}).id;
    var role = roles.filter(function (r) { return r.id === R.sel; })[0];
    var canRoles = has("team.roles");
    if (role && R.tab === "perms" && (!R.draft || R.draft.role !== role.id)) R.draft = { role: role.id, perms: (role.locked ? d.catalogue.map(function (c) { return c.key; }) : role.permissions).slice() };
    var team = TT().data() || {};
    paint(body, "teamRoles", { roles: roles, sel: R.sel, tab: R.tab, canRoles: canRoles, canAssign: has("team.assign"), members: team.members || [], me: team.me,
      myRoleId: d.my_role_id, isOwner: !!d.is_owner, catalogue: d.catalogue, groups: d.groups, perms: d.perms || [], draft: R.draft && role && R.draft.role === role.id ? R.draft.perms : [] }, rolesHtml);
    Array.prototype.forEach.call(body.querySelectorAll("[data-role]"), function (b) {
      b.addEventListener("click", function () { R.sel = Number(b.getAttribute("data-role")); R.draft = null; drawRoles(body, d); });
    });
    var nb = body.querySelector("#trNew"); if (nb) nb.addEventListener("click", function () { newRole(body, d); });
    if (role) wireRoleMain(body, role, d, canRoles);
  }

  // v: { roles, sel, tab, canRoles, canAssign, members, me, myRoleId, isOwner, catalogue, groups, perms (mine), draft (ticked keys) }
  function rolesHtml(v) {
    var roles = v.roles, canRoles = v.canRoles;
    var role = roles.filter(function (r) { return r.id === v.sel; })[0];
    var list = roles.map(function (r) {
      return '<button type="button" class="tr-role' + (r.id === v.sel ? " is-on" : "") + '" data-role="' + r.id + '"><span class="tr-role__t"><b>' + esc(r.name) + '</b>' +
        '<small>' + (r.locked ? "All permissions" : r.permissions.length + " permission" + (r.permissions.length === 1 ? "" : "s")) + ' · ' + r.people + (r.people === 1 ? " person" : " people") + '</small></span>' +
        (r.locked ? '<span class="tr-tag tr-tag--lock">Locked</span>' : r.hidden ? '<span class="tr-tag">Hidden</span>' : "") + '</button>';
    }).join("");
    var main = role ? roleMain(role, v) : '<p class="tm-muted">No roles yet.</p>';
    return '<div class="tr-wrap"><div><div class="tr-list">' + list + '</div>' +
      (canRoles ? '<button type="button" id="trNew" class="tm-btn tm-btn--p" style="width:100%;justify-content:center;margin-top:10px">+ New role</button>' : "") +
      '<p class="tm-muted" style="margin:10px 2px 0">' + (canRoles ? "Tick what each role can do. People get their role's permissions; you can also change single permissions for one person in Members." : "Only people allowed to manage roles can change them.") + '</p></div>' +
      '<div class="tr-main">' + main + '</div></div>';
  }

  function roleMain(role, v) {
    var canRoles = v.canRoles, mine = role.id === v.myRoleId && !v.isOwner;
    var head = '<div style="display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap"><div style="flex:1;min-width:0"><h3>' + esc(role.name) + '</h3>' +
      '<div class="tr-desc">' + esc(role.description || (role.locked ? "Always has every permission." : "")) + '</div></div>' +
      (canRoles && !role.locked ? '<button type="button" class="tm-btn" id="trEdit">Rename</button>' +
        '<button type="button" class="tm-btn" id="trHide">' + (role.hidden ? "Show" : "Hide") + '</button>' +
        (!role.system_key ? '<button type="button" class="tm-btn" id="trDel" style="color:#b91c1c">Delete</button>' : "") : "") + '</div>';
    var sub = '<div class="tr-sub"><button type="button" data-sub="people" class="' + (v.tab === "people" ? "is-on" : "") + '">People (' + role.people + ')</button>' +
      '<button type="button" data-sub="perms" class="' + (v.tab === "perms" ? "is-on" : "") + '">Permissions (' + (role.locked ? "all" : role.permissions.length) + ')</button></div>';
    var inner = v.tab === "perms" ? permsPane(role, v, canRoles && !role.locked && !mine, mine) : peoplePane(role, v);
    return head + sub + inner;
  }

  function peoplePane(role, v) {
    var canAssign = v.canAssign;
    var people = v.members.filter(function (m) { return m.role_id === role.id; });
    var others = v.members.filter(function (m) { return m.role_id !== role.id && m.system_key !== "owner" && m.username !== v.me; });
    var rows = people.map(function (m) {
      var self = m.username === v.me, locked = m.system_key === "owner";
      return '<div class="tr-pp"><span class="tm-av" aria-hidden="true">' + esc(initials(m.username)) + '</span><div class="tm-mem__who"><b>' + esc(String(m.username).split("@")[0]) + (self ? ' <span style="font-weight:400">(You)</span>' : "") + '</b><span>' + esc(m.username) + '</span></div>' +
        (m.custom ? '<span class="tr-tag tr-tag--custom" title="Has their own permission changes">Custom</span>' : "") +
        (canAssign && !self && !locked ? '<select class="tm-sel" data-move="' + esc(m.username) + '" aria-label="Move ' + esc(m.username) + ' to role"><option value="">Move to role…</option>' + roleOptions(v.roles.filter(function (r) { return r.id !== role.id; }), null) + '</select>' : "") + '</div>';
    }).join("") || '<p class="tm-muted">Nobody has this role yet.</p>';
    var add = canAssign && !role.locked && others.length
      ? '<div class="tm-row" style="margin:14px 0 0"><select id="trAddWho" class="tm-sel" style="flex:1 1 240px"><option value="">Add people to this role…</option>' +
        others.map(function (m) { return '<option value="' + esc(m.username) + '">' + esc(m.username) + ' (now ' + esc(m.role_name) + ')</option>'; }).join("") + '</select>' +
        '<button type="button" id="trAddGo" class="tm-btn tm-btn--p">Add to role</button></div><div id="trErr" class="tm-err"></div>' +
        '<p class="tm-muted" style="margin:4px 0 0">To bring in someone new, invite them from Members.</p>'
      : '<div id="trErr" class="tm-err"></div>';
    return rows + add;
  }

  function permsPane(role, v, editable, mine) {
    var on = {}; v.draft.forEach(function (k) { on[k] = 1; });
    var mineSet = {}; v.perms.forEach(function (k) { mineSet[k] = 1; });
    var groups = v.groups.map(function (g) {
      var items = v.catalogue.filter(function (c) { return c.group === g; });
      var all = items.every(function (c) { return on[c.key]; });
      return '<div class="tr-grp"><div class="tr-grp__h"><span>' + esc(g) + '</span>' +
        (editable ? '<label><input type="checkbox" data-grp="' + esc(g) + '"' + (all ? " checked" : "") + '> Select all</label>' : "") + '</div>' +
        items.map(function (c) {
          var lock = !editable || (!v.isOwner && !mineSet[c.key] && !on[c.key]);
          return '<label class="tr-perm"><input type="checkbox" data-perm="' + c.key + '"' + (on[c.key] ? " checked" : "") + (lock ? " disabled" : "") + '>' +
            '<span>' + esc(c.label) + '</span>' + (c.credits ? '<em class="tr-cr" style="font-style:normal">uses credits</em>' : "") + '</label>';
        }).join("") + '</div>';
    }).join("");
    var note = role.locked ? '<p class="tm-muted">The Owner role is locked: the owner always has every permission.</p>'
      : mine ? '<p class="tm-muted">This is your own role, so you can\'t change it. Ask the owner.</p>'
      : !editable ? '<p class="tm-muted">You can see this role\'s permissions; only people allowed to manage roles can change them.</p>' : "";
    return note + groups + (editable ? '<div class="tr-save"><span id="trChanges" class="tm-muted"></span><button type="button" id="trReset" class="tm-btn">Undo changes</button><button type="button" id="trSave" class="tm-btn tm-btn--p">Save permissions</button></div><div id="trErr" class="tm-err"></div>' : "");
  }

  function wireRoleMain(body, role, d, canRoles) {
    Array.prototype.forEach.call(body.querySelectorAll("[data-sub]"), function (b) { b.addEventListener("click", function () { R.tab = b.getAttribute("data-sub"); drawRoles(body, d); }); });
    var err = function (t) { var e = body.querySelector("#trErr"); if (e) e.textContent = t || ""; else if (t) TT().ask("Could not save", t); };
    var reload = function () { TT().refresh().then(function () { withRoles(function (nd) { drawRoles(body, nd); }); }); };
    var ed = body.querySelector("#trEdit");
    if (ed) ed.addEventListener("click", function () { renameRole(role, reload); });
    var hd = body.querySelector("#trHide");
    if (hd) hd.addEventListener("click", function () { api("/api/team/roles/" + role.id, "PATCH", { hidden: !role.hidden }).then(function (r) { if (r.ok) reload(); else err(r.error); }); });
    var dl = body.querySelector("#trDel");
    if (dl) dl.addEventListener("click", function () { deleteRole(role, d, reload); });
    // People
    Array.prototype.forEach.call(body.querySelectorAll("[data-move]"), function (s) {
      s.addEventListener("change", function () {
        if (!s.value) return;
        api("/api/team/members/" + encodeURIComponent(s.getAttribute("data-move")), "PATCH", { role_id: Number(s.value) }).then(function (r) { if (r.ok) reload(); else { s.value = ""; err(r.error); } });
      });
    });
    var addGo = body.querySelector("#trAddGo");
    if (addGo) addGo.addEventListener("click", function () {
      var who = body.querySelector("#trAddWho").value;
      if (!who) { err("Pick a person first."); return; }
      api("/api/team/members/" + encodeURIComponent(who), "PATCH", { role_id: role.id }).then(function (r) { if (r.ok) reload(); else err(r.error); });
    });
    // Permissions
    var boxes = body.querySelectorAll("[data-perm]");
    var count = function () {
      var orig = {}; role.permissions.forEach(function (k) { orig[k] = 1; });
      var now = {}; R.draft.perms.forEach(function (k) { now[k] = 1; });
      var n = 0; d.catalogue.forEach(function (c) { if (!!orig[c.key] !== !!now[c.key]) n++; });
      var el = body.querySelector("#trChanges");
      if (el) el.textContent = n ? n + " change" + (n === 1 ? "" : "s") + " · affects " + role.people + (role.people === 1 ? " person" : " people") : "No changes";
      var sv = body.querySelector("#trSave"); if (sv) sv.disabled = !n;
    };
    var sync = function () {
      R.draft.perms = Array.prototype.filter.call(boxes, function (b) { return b.checked; }).map(function (b) { return b.getAttribute("data-perm"); });
      Array.prototype.forEach.call(body.querySelectorAll("[data-grp]"), function (g) {
        var items = Array.prototype.filter.call(boxes, function (b) { return b.closest(".tr-grp") === g.closest(".tr-grp"); });
        g.checked = items.every(function (b) { return b.checked; });
      });
      count();
    };
    Array.prototype.forEach.call(boxes, function (b) { b.addEventListener("change", sync); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-grp]"), function (g) {
      g.addEventListener("change", function () {
        Array.prototype.forEach.call(boxes, function (b) { if (b.closest(".tr-grp") === g.closest(".tr-grp") && !b.disabled) b.checked = g.checked; });
        sync();
      });
    });
    if (boxes.length) count();
    var rs = body.querySelector("#trReset"); if (rs) rs.addEventListener("click", function () { R.draft = null; drawRoles(body, d); });
    var sv = body.querySelector("#trSave");
    if (sv) sv.addEventListener("click", function () {
      sv.disabled = true;
      api("/api/team/roles/" + role.id, "PATCH", { permissions: R.draft.perms }).then(function (r) {
        if (r.ok) { R.draft = null; loadMyPerms(); reload(); } else { sv.disabled = false; err(r.error); }
      });
    });
  }

  // A small form dialog inside the panel (name + description, or a role to move people to).
  // fields: [{ t: "input", label, key, max, placeholder, value } | { t: "select", label, key, options: [{ value, text, selected }] } | { t: "p", text }]
  var formDialogs = 0;
  function formDialog(title, fields, okLabel, onOk, boxClass) {
    var box = TT().overlay(); if (!box) return;
    var dlg = document.createElement("div"); dlg.className = "tm-dlg";
    var v = { title: title, fields: fields, okLabel: okLabel, boxClass: boxClass || "", nonce: ++formDialogs };
    paint(dlg, "teamForm", v, formHtml);
    // Draws the dialog again with new fields: React changes only what changed (focus stays); false without React, when
    // the caller changes the page itself
    dlg.redraw = function (f) { v.fields = f; return !!(window.TFDraw && window.TFDraw("teamForm", dlg, v)); };
    var close = function () { dlg.remove(); };
    dlg.querySelector("[data-no]").addEventListener("click", close);
    dlg.addEventListener("mousedown", function (e) { if (e.target === dlg) close(); });
    dlg.querySelector("[data-yes]").addEventListener("click", function () {
      onOk(dlg, function (msg) { dlg.querySelector("[data-err]").textContent = msg || ""; }, close);
    });
    box.appendChild(dlg);
    var first = dlg.querySelector("input,select,textarea"); if (first) first.focus();
    return dlg;
  }
  // v: { title, fields, okLabel } (formDialog); the old code writes the error line ([data-err]) itself
  function formHtml(v) {
    var field = function (f) {
      if (f.t === "p") return '<p>' + esc(f.text) + '</p>';
      if (f.t === "perms") return permsFieldHtml(f);
      var ctl = f.t === "select"
        ? '<select class="tm-sel" data-' + f.key + ' style="width:100%' + (f.label ? ";margin-top:6px" : "") + '">' + f.options.map(function (o) {
            return '<option value="' + esc(o.value) + '"' + (o.selected ? " selected" : "") + '>' + esc(o.text) + '</option>';
          }).join("") + '</select>'
        : '<input class="tm-in" data-' + f.key + ' maxlength="' + f.max + '" style="width:100%;margin-top:6px"' + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : "") +
          (f.value != null ? ' value="' + esc(f.value) + '"' : "") + '>';
      return f.label ? '<label style="display:block;font-weight:600;font-size:14px;margin:0 0 6px">' + esc(f.label) + ctl + '</label>' : ctl;
    };
    return '<div class="tm-dlg__box' + (v.boxClass ? " " + v.boxClass : "") + '" role="dialog" aria-modal="true" aria-label="' + esc(v.title) + '"><h3>' + esc(v.title) + '</h3>' + v.fields.map(field).join("") +
      '<div class="tm-err" data-err></div><div class="tm-row" style="justify-content:flex-end;margin:10px 0 0"><button type="button" class="tm-btn" data-no>Cancel</button><button type="button" class="tm-btn tm-btn--p" data-yes>' + esc(v.okLabel) + '</button></div></div>';
  }
  // One person's permissions (openMemberPerms): { t: "perms", sum, groups: [{ name, items: [{ key, label, credits, has,
  // editable, st ("role" | "grant" | "deny"), fromRole, canAllow, allowed }] }] }
  function permsFieldHtml(f) {
    return '<p class="tm-muted" style="margin:0 0 10px" data-sum>' + esc(f.sum) + '</p>' + f.groups.map(function (g) {
      return '<div class="tr-grp"><div class="tr-grp__h"><span>' + esc(g.name) + '</span></div>' + g.items.map(function (c) {
        return '<div class="tr-perm"><span>' + esc(c.label) + (c.credits ? ' <em class="tr-cr" style="font-style:normal">uses credits</em>' : "") + '</span>' +
          '<span class="tr-has">' + esc(c.has) + '</span>' +
          (c.editable ? '<span class="tr-tri" data-k="' + esc(c.key) + '">' +
            '<button type="button" data-v="role" class="' + (c.st === "role" ? "is-on" : "") + '">Use role</button>' +
            (c.fromRole ? "" : '<button type="button" data-v="grant" class="' + (c.st === "grant" ? "is-on" : "") + '"' + (c.canAllow ? "" : ' disabled title="You don\'t have this permission yourself"') + '>Allow</button>') +
            (c.fromRole ? '<button type="button" data-v="deny" class="is-deny' + (c.st === "deny" ? " is-on" : "") + '">Remove</button>' : "") + '</span>'
            : '<span class="tr-has">' + (c.allowed ? "✓ Allowed" : "Not allowed") + '</span>') + '</div>';
      }).join("") + '</div>';
    }).join("");
  }
  // The roles someone can be given or moved to, as select options (roleOptions as a model)
  function roleOptionList(roles, sel) {
    return roles.filter(function (r) { return !r.locked && (!r.hidden || r.id === sel); }).map(function (r) { return { value: String(r.id), text: r.name, selected: r.id === sel }; });
  }

  function newRole(body, d) {
    formDialog("New role", [
      { t: "input", label: "Name", key: "n", max: 60, placeholder: "e.g. Bid Writer" },
      { t: "input", label: "What is it for? (optional)", key: "d", max: 300 },
      { t: "select", label: "Start from", key: "c", options: [{ value: "", text: "No permissions" }].concat(d.roles.map(function (r) { return { value: String(r.id), text: r.name + "'s permissions" }; })) }],
      "Create role",
      function (dlg, err, close) {
        var name = dlg.querySelector("[data-n]").value.trim();
        if (!name) { err("Give the role a name."); return; }
        api("/api/team/roles", "POST", { name: name, description: dlg.querySelector("[data-d]").value.trim(), copy_from: dlg.querySelector("[data-c]").value || null }).then(function (r) {
          if (!r.ok) { err(r.error); return; }
          close(); R.sel = r.id; R.tab = "perms"; R.draft = null;
          TT().refresh().then(function () { withRoles(function (nd) { drawRoles(body, nd); }); });
        });
      });
  }

  function renameRole(role, reload) {
    formDialog("Rename role", [
      { t: "input", label: "Name", key: "n", max: 60, value: role.name || "" },
      { t: "input", label: "What is it for?", key: "d", max: 300, value: role.description || "" }],
      "Save",
      function (dlg, err, close) {
        api("/api/team/roles/" + role.id, "PATCH", { name: dlg.querySelector("[data-n]").value.trim(), description: dlg.querySelector("[data-d]").value.trim() }).then(function (r) {
          if (!r.ok) { err(r.error); return; } close(); reload();
        });
      });
  }

  function deleteRole(role, d, reload) {
    if (!role.people) {
      TT().ask("Delete " + role.name + "?", "The role is deleted. Nobody has it now.", "Delete role", true).then(function (ok) {
        if (ok) api("/api/team/roles/" + role.id, "DELETE").then(function (r) { if (r.ok) { R.sel = null; reload(); } else TT().ask("Could not delete", r.error); });
      });
      return;
    }
    formDialog("Delete " + role.name + "?", [
      { t: "p", text: role.people + (role.people === 1 ? " person has" : " people have") + " this role. Choose the role they move to." },
      { t: "select", label: "", key: "m", options: roleOptionList(d.roles.filter(function (r) { return r.id !== role.id; }), null) }],
      "Move them and delete",
      function (dlg, err, close) {
        api("/api/team/roles/" + role.id, "DELETE", { move_to: Number(dlg.querySelector("[data-m]").value) }).then(function (r) {
          if (!r.ok) { err(r.error); return; } close(); R.sel = null; reload();
        });
      });
  }

  // ── Members tab (roles on) ─────────────────────────────────────────────────────────────────────────────────
  function initials(u) {
    var p = String(u || "?").split("@")[0].split(/[._\- ]+/).filter(Boolean);
    return ((p[0] || "?").charAt(0) + (p[1] ? p[1].charAt(0) : (p[0] || "").charAt(1))).toUpperCase();
  }

  function renderMembers(body) {
    addStyle();
    TT().note(body, "loading", "Loading…");
    withRoles(function (d) {
      var go = function (inv) { drawMembers(body, d, inv || []); };
      if (has("team.members")) api("/api/team/invites").then(function (r) { go(r.invites); }); else go([]);
    });
  }

  function drawMembers(body, d, invites) {
    var team = TT().data(), canAdd = has("team.members");
    paint(body, "teamRoleMembers", { members: team.members || [], me: team.me, roles: d.roles, invites: invites, canAdd: canAdd, canAssign: has("team.assign"),
      roleName: team.team.role_name || "", isOwner: !!team.team.is_owner }, membersRolesHtml);
    wireMembers(body, team);
  }

  // v: { members, me, roles, invites, canAdd, canAssign, roleName (mine), isOwner }
  function membersRolesHtml(v) {
    var canAdd = v.canAdd, canAssign = v.canAssign, invites = v.invites;
    var memberRole = (v.roles.filter(function (r) { return r.system_key === "member"; })[0] || {}).id;
    var rows = v.members.map(function (m) {
      var self = m.username === v.me, owner = m.system_key === "owner";
      var roleCell = canAssign && !self && !owner
        ? '<select class="tm-sel" data-mrole="' + esc(m.username) + '" aria-label="Role for ' + esc(m.username) + '">' + roleOptions(v.roles, m.role_id) + '</select>'
        : '<span class="tm-badge" style="text-transform:none">' + esc(m.role_name) + '</span>';
      return '<div class="tm-mem tr-memx"><span class="tm-av" aria-hidden="true">' + esc(initials(m.username)) + '</span><div class="tm-mem__who"><b>' + esc(String(m.username).split("@")[0]) + (self ? ' <span style="display:inline;font-weight:400">(You)</span>' : "") + '</b>' +
        '<span>' + esc(m.username) + ' · ' + (m.credits_month || 0) + ' credits this month</span></div><div class="tr-mem-ctl">' +
        (m.custom ? '<span class="tr-tag tr-tag--custom" title="Has their own permission changes">Custom</span>' : "") + roleCell +
        ((canAssign && !owner) || self ? '<button class="tm-btn" type="button" data-mperm="' + esc(m.username) + '">Permissions</button>' : "") +
        (!owner && (canAdd || self) ? '<button class="tm-btn" type="button" data-kick="' + esc(m.username) + '">' + (self ? "Leave" : "Remove") + '</button>' : "") + '</div></div>';
    }).join("");
    var left = canAdd
      ? '<div class="tm-pane"><div class="tm-pane__h">Invite people</div>' +
        '<p class="tm-muted" style="margin:0">They get an email. Someone without a TenderFlow account can sign up with that email and join.</p>' +
        '<input id="mbEmail" class="tm-in" type="email" placeholder="name@company.com" autocomplete="off" aria-label="Their email" style="flex:none">' +
        '<select id="mbRole" class="tm-sel" aria-label="Role">' + roleOptions(v.roles, memberRole) + '</select>' +
        '<button id="mbInvite" class="tm-btn tm-btn--p" type="button" style="justify-content:center">Send invitation</button><div id="tmErr" class="tm-err"></div>' +
        (invites.length ? '<div class="tm-pane__h" style="margin-top:6px">Waiting to join <span class="tm-pill">' + invites.length + '</span></div>' +
          invites.map(function (i) {
            return '<div class="tr-pp"><div class="tm-mem__who"><b style="font-size:14px">' + esc(i.email) + '</b><span>' + esc(i.role) + (i.expired ? " · expired" : " · expires " + esc(String(i.expires_at).slice(0, 10))) + '</span></div>' +
              '<button type="button" class="tm-btn" data-resend="' + i.id + '">Resend</button><button type="button" class="tm-btn" data-cancel="' + i.id + '">Cancel</button></div>';
          }).join("") : "") + '</div>'
      : '<div class="tm-pane"><div class="tm-pane__h">Invite people</div><p class="tm-muted" style="margin:0">Your role doesn\'t allow inviting people. Ask the team owner or an admin.</p></div>';
    var right = '<div class="tm-pane"><div class="tm-pane__h">Team members <span class="tm-pill">' + v.members.length + '</span></div>' +
      '<div class="tm-mems">' + rows + '</div>' +
      '<div class="tm-info"><b>Your role: ' + esc(v.roleName) + '</b>Roles decide what each person can do; open Roles to change them. "Custom" means the person has their own changes on top of their role.</div>' +
      (v.isOwner ? '<button id="mbDel" class="tm-btn" type="button" style="color:#b91c1c;align-self:flex-start">Delete this team</button>' : "") + '</div>';
    return '<div class="tm-two">' + left + right + '</div>';
  }

  function wireMembers(body, team) {
    var reload = function () { TT().refresh().then(function () { renderMembers(body); }); };
    var err = function (t) { var e = body.querySelector("#tmErr"); if (e) e.textContent = t || ""; else if (t) TT().ask("Could not save", t); };
    var inv = body.querySelector("#mbInvite");
    if (inv) {
      var send = function () {
        var em = body.querySelector("#mbEmail").value.trim();
        if (!em) { err("Type their email first."); return; }
        inv.disabled = true;
        api("/api/team/invites", "POST", { email: em, role_id: Number(body.querySelector("#mbRole").value) }).then(function (r) {
          inv.disabled = false;
          if (r.ok) { if (!r.emailed) TT().ask("Invitation saved", "The email could not be sent just now, but " + em + " will see the invitation when they sign in with that address."); reload(); }
          else err(r.error || "Could not send the invitation.");
        });
      };
      inv.addEventListener("click", send);
      body.querySelector("#mbEmail").addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
    }
    Array.prototype.forEach.call(body.querySelectorAll("[data-resend]"), function (b) { b.addEventListener("click", function () { api("/api/team/invites/" + b.getAttribute("data-resend") + "/resend", "POST", {}).then(function (r) { if (r.ok) reload(); else err(r.error); }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-cancel]"), function (b) { b.addEventListener("click", function () { api("/api/team/invites/" + b.getAttribute("data-cancel"), "DELETE").then(function (r) { if (r.ok) reload(); else err(r.error); }); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-mrole]"), function (s) {
      s.addEventListener("change", function () {
        api("/api/team/members/" + encodeURIComponent(s.getAttribute("data-mrole")), "PATCH", { role_id: Number(s.value) }).then(function (r) { if (r.ok) reload(); else { err(r.error); reload(); } });
      });
    });
    Array.prototype.forEach.call(body.querySelectorAll("[data-mperm]"), function (b) { b.addEventListener("click", function () { openMemberPerms(b.getAttribute("data-mperm"), reload); }); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-kick]"), function (b) {
      b.addEventListener("click", function () {
        var who = b.getAttribute("data-kick"), self = who === team.me;
        TT().ask(self ? "Leave this team?" : "Remove this member?", self ? "You will lose access to the team's shared pipeline, tasks and comments." : who + " will lose access to the team's shared pipeline, tasks and comments.", self ? "Leave team" : "Remove", true)
          .then(function (ok) { if (ok) api("/api/team/members/" + encodeURIComponent(who), "DELETE").then(function () { loadMyPerms(); TT().load(); }); });
      });
    });
    var del = body.querySelector("#mbDel");
    if (del) del.addEventListener("click", function () {
      TT().ask("Delete this team?", "The team, its roles, shared pipeline, comments and tasks are deleted for everyone. Your own pipeline is not affected. This cannot be undone.", "Delete team", true)
        .then(function (ok) { if (ok) api("/api/team", "DELETE").then(function () { loadMyPerms(); TT().load(); }); });
    });
  }

  // One person's permissions: the role's are shown, each can be left to the role, allowed or removed for this person.
  function openMemberPerms(username, after) {
    addStyle();
    api("/api/team/members/" + encodeURIComponent(username) + "/permissions").then(function (d) {
      if (!d.ok) { TT().ask("Permissions", d.error || "Could not load their permissions."); return; }
      var team = TT().data(), self = username === team.me;
      var editable = !self && !d.is_owner && has("team.assign");
      var state = {};
      d.grants.forEach(function (k) { state[k] = "grant"; });
      d.denies.forEach(function (k) { state[k] = "deny"; });
      var fromRole = {}; d.role_permissions.forEach(function (k) { fromRole[k] = 1; });
      var mine = {}; (team.perms || []).forEach(function (k) { mine[k] = 1; });
      var sumText = d.summary + (d.is_owner ? " · the owner always has every permission" : self ? " · you can't change your own permissions" : "");
      var fields = function () {
        return [{ t: "perms", sum: sumText, groups: d.groups.map(function (g) {
          return { name: g, items: d.catalogue.filter(function (c) { return c.group === g; }).map(function (c) {
            return { key: c.key, label: c.label, credits: !!c.credits, has: d.is_owner ? "Owner: yes" : fromRole[c.key] ? "Role: yes" : "Role: no",
              editable: editable, st: state[c.key] || "role", fromRole: !!fromRole[c.key], canAllow: !!(team.team.is_owner || mine[c.key]), allowed: d.effective.indexOf(c.key) >= 0 };
          }) };
        }) }];
      };
      var dlg = formDialog(String(username).split("@")[0] + "'s permissions", fields(),
        editable ? "Save" : "Close",
        function (box, err, close) {
          if (!editable) { close(); return; }
          var grants = [], denies = [];
          Object.keys(state).forEach(function (k) { if (state[k] === "grant") grants.push(k); else if (state[k] === "deny") denies.push(k); });
          api("/api/team/members/" + encodeURIComponent(username) + "/permissions", "PUT", { grants: grants, denies: denies }).then(function (r) {
            if (!r.ok) { err(r.error); return; } close(); if (after) after();
          });
        }, "tr-dlg");
      if (!dlg) return;
      dlg.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".tr-tri button");
        if (!b || b.disabled) return;
        var k = b.parentNode.getAttribute("data-k"), v = b.getAttribute("data-v");
        if (v === "role") delete state[k]; else state[k] = v;
        var g = 0, n = 0; Object.keys(state).forEach(function (x) { if (state[x] === "grant") g++; else n++; });
        sumText = d.role_name + (g ? " + " + g + " extra" : "") + (n ? " − " + n + " removed" : "");
        if (dlg.redraw(fields())) return;
        Array.prototype.forEach.call(b.parentNode.querySelectorAll("button"), function (x) { x.classList.toggle("is-on", x === b); });
        dlg.querySelector("[data-sum]").textContent = sumText;
      });
    });
  }

  // ── Activity tab ───────────────────────────────────────────────────────────────────────────────────────────
  var ACTION = {
    "team.created": "created the team", "member.added": "added", "member.removed": "removed", "member.left": "left the team",
    "member.role": "changed the role of", "member.permissions": "changed the permissions of", "role.created": "created the role",
    "role.changed": "changed the role", "role.deleted": "deleted the role", "invite.sent": "invited", "invite.resent": "resent the invitation to",
    "invite.cancelled": "cancelled the invitation to", "invite.accepted": "joined the team", "invite.declined": "declined the invitation",
    "supplier.added": "added the supplier", "supplier.deleted": "deleted the supplier", "supplier.status": "changed the status of",
    "supplier.do_not_contact": "changed \"do not contact\" for", "supplier.doc_added": "added a document for", "supplier.doc_renewed": "renewed a document for",
    "supplier.doc_removed": "removed a document from", "supplier.rated": "rated", "supplier.rating_removed": "removed a rating of",
    "supplier.ai_called": "used the AI agent to call", "suppliers.imported": "imported", "suppliers.emailed": "emailed",
    "rfq.created": "created the quote request", "rfq.sent": "sent the quote request", "rfq.deleted": "deleted the quote request",
    "rfq.closed": "closed the quote request", "rfq.open": "reopened the quote request",
    "rfq.auto_remind": "changed the automatic reminder for", "rfq.auto_reminded": "sent the automatic reminder for",
    "rfq.chosen": "chose a quote for", "rfq.unchosen": "took back the chosen quote for", "rfq.used_in_bid": "used the chosen quote in the bid for"
  };
  // A code this page has no words for is still shown as words ("supplier.merged" -> "supplier merged"); older entries kept
  // only the supplier's number, which means nothing to the reader.
  function actionText(a) { return ACTION[a] || String(a || "").replace(/[._]/g, " "); }
  function actTarget(a) { return /^supplier\./.test(a.action) && /^\d+$/.test(String(a.target || "")) ? "a supplier" : a.target; }
  function actDetail(a) {
    var d = String(a.detail || "");
    if (a.action === "supplier.added") return { manual: "Added by hand", intel: "From Supplier intelligence", import: "From a CSV file", csv: "From a CSV file", intelligence: "From Supplier intelligence" }[d] || d;
    if (a.action === "supplier.do_not_contact") return d === "on" ? "Do not contact: on" : "Do not contact: off";
    return d;
  }
  // "2026-12-23T12:20:05Z" as "23 Dec 2026, 12:20", the style of the rest of the app
  function timeText(at) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/.exec(String(at || ""));
    return m ? +m[3] + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m[2] - 1] + " " + m[1] + (m[4] === "00:00" ? "" : ", " + m[4]) : String(at || "");
  }
  function renderActivity(body) {
    addStyle();
    TT().note(body, "loading", "Loading…");
    var team = TT().data();
    api("/api/team/activity" + (R.actUser ? "?user=" + encodeURIComponent(R.actUser) : "")).then(function (d) {
      if (!d.ok) { TT().note(body, "error", d.error || "The activity log could not be loaded."); return; }
      paint(body, "teamActivity", { members: team.members || [], actUser: R.actUser, activity: d.activity || [] }, activityHtml);
      body.querySelector("#actWho").addEventListener("change", function (e) { R.actUser = e.target.value; renderActivity(body); });
    });
  }

  // v: { members, actUser (the person picked, "" for everyone), activity }
  function activityHtml(v) {
    var rows = v.activity.map(function (a) {
      var self = /^(invite\.accepted|member\.left|team\.created|invite\.declined)$/.test(a.action);
      return '<tr><td class="tm-muted" style="white-space:nowrap">' + esc(timeText(a.at)) + '</td><td><b>' + esc(a.actor) + '</b> ' + esc(actionText(a.action)) +
        (self ? "" : ' <b>' + esc(actTarget(a)) + '</b>') + (a.detail ? '<div class="tm-muted">' + esc(actDetail(a)) + '</div>' : "") + '</td></tr>';
    }).join("");
    return '<div class="tm-row"><select id="actWho" class="tm-sel"><option value="">Everyone</option>' + v.members.map(function (m) {
      return '<option value="' + esc(m.username) + '"' + (m.username === v.actUser ? " selected" : "") + '>' + esc(m.username) + '</option>';
    }).join("") + '</select></div>' +
      (rows ? '<table class="tm-tbl tr-act"><thead><tr><th>When (UTC)</th><th>What happened</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="tm-empty"><b>Nothing yet</b>Changes to roles, permissions, people and invitations are listed here.</div>');
  }

  window.TFTeamRoles = { renderRoles: renderRoles, renderMembers: renderMembers, renderActivity: renderActivity, openMemberPerms: openMemberPerms,
    invitesHtml: invitesHtml, wireInvites: wireInvites, refreshMine: loadMyPerms, addStyle: addStyle };
  if (typeof module === "object" && module.exports) module.exports = { rolesHtml: rolesHtml, membersRolesHtml: membersRolesHtml, activityHtml: activityHtml,
    inviteBarHtml: inviteBarHtml, formHtml: formHtml, roleOptionList: roleOptionList, permsFieldHtml: permsFieldHtml };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startGating); else startGating();
})();
