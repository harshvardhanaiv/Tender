/* Team › Suppliers › Quote requests (supplier contacts plan, phase 3, 21 Dec 2026).

   A request for quote: title, company, reply-by date, site, scope, optional price lines and the requirement documents.
   It is emailed from the person's own mailbox to chosen suppliers; each gets a private link (quote.html, no sign-in)
   where they read the scope, download the documents and send a price or decline. The team compares the latest quote
   from each supplier and chooses one. Server: team_bp.py /api/team/rfqs*, team_rfq.py.

   team-suppliers.js owns the tab and calls TFTeamRfq.draw(ctx) for the views "rfqs", "rfq", "rfqedit", "rfqsend" and
   "rfqtenders" (the tenders and projects in the pipeline with the supplier quotes asked for each).
   The pure helpers at the top are exported for tests/team_rfq_test.js. */
(function (root) {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  // "2027-01-08" -> "Friday 8 January 2027" (the same words the server puts in the email)
  function longDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    if (!m) return "";
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (isNaN(d) || d.getMonth() !== +m[2] - 1) return "";
    return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function shortDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? +m[3] + " " + MONTHS[+m[2] - 1].slice(0, 3) + " " + m[1] : "";
  }
  function money(v, cur) {
    if (v == null || v === "" || isNaN(+v)) return "";
    return (cur === "EUR" ? "€" : "£") + (+v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function daysLeft(ymd, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    if (!m) return null;
    var t = now || new Date();
    var a = Date.UTC(+m[1], +m[2] - 1, +m[3]), b = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((a - b) / 86400000);
  }
  function deadlineText(ymd, now) {
    var n = daysLeft(ymd, now);
    if (n === null) return "No reply-by date";
    if (n < 0) return "Reply-by date passed (" + shortDay(ymd) + ")";
    if (n === 0) return "Replies due today";
    if (n === 1) return "Replies due tomorrow";
    return "Replies due " + shortDay(ymd) + " (" + n + " days)";
  }
  // What the team sees for one supplier asked
  function recipientLabel(r) {
    if (r.revoked) return { text: "Link withdrawn", tone: "muted" };
    var q = (r.quotes || [])[0];
    if (r.status === "quoted" || r.status === "manual") return { text: "Quoted " + (q ? q.total_text : "") + (r.status === "manual" ? " (entered by hand)" : ""), tone: "ok" };
    if (r.status === "declined") return { text: "Can't quote" + (r.decline_reason ? ": " + r.decline_reason : ""), tone: "warn" };
    if (r.status === "opened") return { text: "Opened the link " + shortDay(r.opened_at), tone: "info" };
    if (r.status === "sent") return { text: "Sent " + shortDay(r.sent_at) + (r.reminded_at ? ", reminded " + shortDay(r.reminded_at) : ""), tone: "info" };
    if (r.status === "failed") return { text: "Not sent: " + (r.error || "the email failed"), tone: "err" };
    return { text: "Not sent yet", tone: "muted" };
  }
  function waiting(recipients) {
    return (recipients || []).filter(function (r) { return !r.revoked && (r.status === "sent" || r.status === "opened"); });
  }
  // Price lines typed in the editor -> what the server takes (blank rows dropped)
  function linesForSave(rows) {
    return (rows || []).map(function (r) { return { text: String(r.text || "").trim(), qty: String(r.qty || "").trim(), unit: String(r.unit || "").trim() }; })
      .filter(function (r) { return r.text || r.qty; });
  }
  // {link} kept for the preview: the server puts each supplier's own link there
  function previewText(text, vals) {
    return String(text || "").replace(/\{([a-z_]+)\}/g, function (m, k) {
      if (k === "link") return "[the supplier's private link]";
      return Object.prototype.hasOwnProperty.call(vals, k) ? (vals[k] || m) : m;
    });
  }
  function missingFields(text, vals, known) {
    var out = [];
    String(text || "").replace(/\{([a-z_]+)\}/g, function (m, k) { if (known.indexOf(k) >= 0 && !vals[k] && out.indexOf(k) < 0) out.push(k); return m; });
    return out;
  }

  // Phase 4: the tender a request is for. tenders = [{key, title}] from the pipeline; a key no longer there still shows.
  function tenderChoices(tenders, key, ref) {
    var list = (tenders || []).slice();
    if (key && !list.some(function (t) { return t.key === key; })) list.unshift({ key: key, title: ref || key });
    return list;
  }
  // What the "Tender" line on a request says
  function tenderLine(r) {
    if (!r) return "";
    if (r.tender_key) return (r.tender_ref || r.tender_key) + " (linked to the bid)";
    return r.tender_ref || "";
  }

  // Tenders and projects, as the chooser and the "Tenders and projects" tab list them: what the company is working on now
  // (bidding first, then the soonest to close), projects won, bids submitted, and those closed or lost.
  var GROUPS = [["open", "Tenders you are working on"], ["won", "Projects you won"], ["submitted", "Bids submitted"], ["ended", "Closed or lost"]];
  function tenderGroups(tenders, rfqs, f, now) {
    var by = Object.create(null), g = { open: [], won: [], submitted: [], ended: [] }, want = f || {};
    var words = String(want.q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    (rfqs || []).forEach(function (r) { if (r.tender_key) (by[r.tender_key] = by[r.tender_key] || []).push(r); });
    (tenders || []).forEach(function (t) {
      if (want.company && t.company !== want.company) return;
      var hay = [t.title, t.buyer, t.company].join(" ").toLowerCase();
      if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return;
      var n = daysLeft(t.deadline, now), past = n !== null && n < 0;
      g[t.stage === "won" ? "won" : t.stage === "submitted" ? "submitted" : t.stage === "lost" || past ? "ended" : "open"].push({ t: t, left: n, rfqs: by[t.key] || [] });
    });
    g.open.sort(function (a, b) {
      var s = (b.t.stage === "bidding") - (a.t.stage === "bidding");
      return s || (a.left === null ? 1e6 : a.left) - (b.left === null ? 1e6 : b.left);
    });
    return g;
  }
  // "Tender closes 5 Feb 2027 (34 days)". Nothing for a project already won: its tender date no longer matters.
  function closesText(t, now) {
    var n = t && t.stage !== "won" ? daysLeft(t.deadline, now) : null;
    if (n === null) return "";
    if (n < 0) return "Tender closed " + shortDay(t.deadline);
    return n === 0 ? "Tender closes today" : "Tender closes " + shortDay(t.deadline) + " (" + n + (n === 1 ? " day)" : " days)");
  }
  // Under "Reply by": when the tender closes, as a warning when the suppliers' prices would come too late for it
  function replyByNote(t, reply, now) {
    var n = t && t.stage !== "won" ? daysLeft(t.deadline, now) : null;
    if (n === null) return { text: "", late: false };
    if (n >= 0 && reply && String(reply) >= t.deadline) return { text: "The tender closes " + shortDay(t.deadline) + ". Ask for prices before that day, so there is time to put them in the bid.", late: true };
    return { text: closesText(t, now), late: false };
  }
  // The team's company profile with the name the tender was tracked for
  function profileFor(t, profiles) {
    var name = String((t && t.company) || "").trim().toLowerCase();
    var p = name ? (profiles || []).filter(function (x) { return String(x.name || "").trim().toLowerCase() === name; })[0] : null;
    return p ? String(p.id) : "";
  }

  // Phase 4 B: what the AI scope draft's failure says (402 / 403 come from the credit check, not the route)
  function aiScopeError(d) {
    if (d && d.code === "INSUFFICIENT_CREDITS") return "Not enough credits: the draft needs " + d.required + " and you have " + d.balance + ".";
    if (d && d.code === "ROLE_FORBIDDEN") return "Your account can't use features that cost credits.";
    return (d && d.error) || "The draft could not be made. You have not been charged.";
  }
  // Phase 4 D: "2 days before the reply-by date (Wed 13 Jan), from sam@x's email"
  function autoRemindText(r) {
    if (!r || !r.auto_remind_days) return "";
    var n = r.auto_remind_days;
    return n + " day" + (n === 1 ? "" : "s") + " before the reply-by date" + (r.auto_remind_on ? " (" + shortDay(r.auto_remind_on) + ")" : "") +
      (r.auto_remind_by ? ", from " + r.auto_remind_by + "'s email" : "");
  }

  var api = { esc: esc, longDate: longDate, shortDay: shortDay, money: money, daysLeft: daysLeft, deadlineText: deadlineText,
              recipientLabel: recipientLabel, waiting: waiting, linesForSave: linesForSave, previewText: previewText, missingFields: missingFields,
              tenderChoices: tenderChoices, tenderLine: tenderLine, tenderGroups: tenderGroups, closesText: closesText, replyByNote: replyByNote, profileFor: profileFor, aiScopeError: aiScopeError, autoRemindText: autoRemindText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  // ── State ───────────────────────────────────────────────────────────────────────────────────────────────────
  var R = { list: null, listBusy: false, detail: null, detailId: null, edit: null, send: null, remind: null, manual: null, msg: "", err: "", uploading: false,
            forKey: "", tf: { q: "", company: "" } };   // forKey = the tender or project suppliers are being chosen for; tf = filters of the tenders tab
  var X = null;   // the context team-suppliers.js passes in: body, call, ask, can, sup, data, go, mail, loadMail, pickContact, ...
  var STATUS_TONE = { draft: "new", sent: "approved", closed: "blocked", awarded: "preferred" };

  function css() {
    if (document.getElementById("rqStyle")) return;
    var st = document.createElement("style");
    st.id = "rqStyle";
    st.textContent =
      ".ts-subnav{display:flex;gap:4px;margin:0 0 14px;border-bottom:1px solid var(--line,#e2e8f0)}" +
      ".ts-subnav button{border:0;background:none;font:inherit;font-size:14px;padding:8px 12px;cursor:pointer;color:var(--muted,#64748b);border-bottom:2px solid transparent;margin-bottom:-1px}" +
      ".ts-subnav button[aria-pressed=true]{color:var(--ink,#0f172a);font-weight:600;border-bottom-color:var(--teal,#0f766e)}" +
      ".rq-lines{width:100%;border-collapse:collapse;font-size:13px}.rq-lines td,.rq-lines th{padding:4px 4px;text-align:left;vertical-align:middle}" +
      ".rq-lines .tm-in{width:100%;box-sizing:border-box;flex:0 0 auto}.rq-lines .rq-q{width:90px}.rq-lines .rq-u{width:90px}" +
      ".rq-docs{list-style:none;margin:0 0 10px;padding:0}.rq-docs li{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:5px 0;border-bottom:1px solid var(--line,#eef2f7);font-size:13.5px}" +
      ".rq-docs li .ts-sp{flex:1 1 auto}.rq-docs .tm-btn{height:auto;min-height:0;padding:2px 8px;font-size:12.5px}" +
      ".rq-drop{display:block;cursor:pointer;border:2px dashed var(--line,#cbd5e1);border-radius:10px;padding:14px;text-align:center;font-size:13px;color:var(--muted,#64748b)}" +
      ".rq-drop.on{border-color:var(--teal,#0f766e);background:rgba(15,118,110,.05)}" +
      ".rq-scope{white-space:pre-wrap;font-size:13.5px;overflow-wrap:anywhere;margin:6px 0 0}" +
      ".rq-meta{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--muted,#64748b)}" +
      ".rq-low td{background:#f0fdf4}.rq-chosen td{background:#fef9c3}" +
      ".rq-tone-ok{color:#166534}.rq-tone-warn{color:#92400e}.rq-tone-err{color:#991b1b}.rq-tone-info{color:#075985}.rq-tone-muted{color:var(--muted,#64748b)}" +
      ".rq-pick{max-height:360px;overflow:auto;border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:4px 10px}" +
      ".rq-pick label{display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--line,#f1f5f9);font-size:13.5px;color:var(--ink,#0f172a)}" +
      ".rq-pick label>span{min-width:0;overflow-wrap:anywhere}.rq-pick input[type=checkbox]{margin-top:3px;flex:none}.rq-pick .ts-sub{margin:0}" +
      ".rq-panel{border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--ground,#f8fafc)}" +
      ".rq-for{margin:0 0 14px}.rq-for .tm-row{margin:0;flex-wrap:wrap;align-items:center;gap:8px}.rq-for label{font-weight:600;font-size:14px}.rq-for select{flex:1 1 260px;min-width:0;max-width:520px}.rq-for p{margin:6px 0 0}" +
      ".rq-tn{overflow-wrap:anywhere}.rq-tn .ts-sub{margin:2px 0 0}.rq-q1{margin:0 0 4px;font-size:13px}.rq-q1 .tm-btn{height:auto;min-height:0;padding:0;text-align:left;white-space:normal}" +
      "@media (min-width:821px){.rq-tt{table-layout:fixed}.rq-tt th:nth-child(2){width:18%}.rq-tt th:nth-child(3){width:20%}.rq-tt th:nth-child(4){width:225px}}" +
      ".rq-grp{margin:18px 0 6px;font-size:15px}.rq-ended{margin-top:18px}.rq-ended>summary{cursor:pointer;font-weight:600;font-size:15px}" +
      "@media (max-width:820px){.rq-tt,.rq-tt tbody,.rq-tt tr,.rq-tt td{display:block;width:auto}.rq-tt thead{display:none}.rq-tt tr{padding:8px 0;border-bottom:1px solid var(--line,#e2e8f0)}.rq-tt td{border:0;padding:3px 0}.rq-tt td.ts-hide-sm{display:none}}" +
      ".rq-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}";
    document.head.appendChild(st);
  }

  function call(url, method, body) { return X.call(url, method, body); }
  function can(k) { return X.can(k); }
  function body() { return X.body(); }
  function here(view) { return X.stillHere() && X.view() === view; }
  function msgHtml() {
    var h = (R.err ? '<div class="tm-err" role="alert">' + esc(R.err) + "</div>" : "") + (R.msg ? '<div class="tm-ok" role="status">' + esc(R.msg) + "</div>" : "");
    R.err = ""; R.msg = "";
    return h;
  }
  function subnav(active) {
    return '<div class="ts-subnav" role="group" aria-label="Suppliers area"><button type="button" data-go="list" aria-pressed="' + (active === "list") + '">Suppliers</button>' +
      '<button type="button" data-go="rfqtenders" aria-pressed="' + (active === "rfqtenders") + '">Tenders and projects</button>' +
      '<button type="button" data-go="rfqs" aria-pressed="' + (active === "rfqs") + '">Quote requests' + (R.list ? " (" + R.list.rfqs.length + ")" : "") + "</button></div>";
  }
  function wireGo(el) {
    Array.prototype.forEach.call(el.querySelectorAll("[data-go]"), function (b) {
      b.addEventListener("click", function () { X.go(b.getAttribute("data-go")); });
    });
  }
  function pill(status, label) { return '<span class="ts-pill ts-pill--' + (STATUS_TONE[status] || "new") + '">' + esc(label || status) + "</span>"; }

  // ── Entry ───────────────────────────────────────────────────────────────────────────────────────────────────
  function draw(ctx) {
    X = ctx;
    css();
    var v = X.view();
    if (!R.list && !R.listBusy) loadList();
    if (v === "rfq") return drawDetail();
    if (v === "rfqedit") return drawEdit();
    if (v === "rfqsend") return drawSend();
    if (v === "rfqtenders") return drawTenders();
    return drawList();
  }

  function loadList() {
    R.listBusy = true;
    return call("/api/team/rfqs").then(function (d) {
      R.listBusy = false;
      R.list = d.ok ? d : { error: d.error || "The quote requests could not load.", rfqs: [] };
      if (!X.stillHere()) return;
      if (X.view().indexOf("rfq") === 0) draw(X);
      else forBar(X, body().querySelector("#tsFor"));
    });
  }

  // ── Tenders and projects ────────────────────────────────────────────────────────────────────────────────────
  function tenderOf(key) { return (key && ((R.list || {}).tenders || []).filter(function (t) { return t.key === key; })[0]) || null; }
  function tenderOptionsHtml(key, ref) {
    var g = tenderGroups(tenderChoices((R.list || {}).tenders, key, ref), []);
    return GROUPS.map(function (G) {
      return g[G[0]].length ? '<optgroup label="' + esc(G[1]) + '">' + g[G[0]].map(function (x) {
        return '<option value="' + esc(x.t.key) + '"' + (x.t.key === key ? " selected" : "") + ">" + esc(String(x.t.title).slice(0, 90)) + "</option>";
      }).join("") + "</optgroup>" : "";
    }).join("");
  }
  function factsText(t) { return [t.buyer, closesText(t), t.value].filter(Boolean).join(" · "); }

  // The chooser above the supplier list and the supplier search: the request then starts for that tender or project
  function forBar(ctx, el) {
    if (!el) return;
    X = ctx;
    css();
    if (!can("rfq")) return;
    if (!R.list) { if (!R.listBusy) loadList(); return; }
    if (!(R.list.tenders || []).length) return;
    var t = tenderOf(R.forKey), facts = t ? factsText(t) : "";
    el.innerHTML = '<div class="rq-panel rq-for"><div class="tm-row"><label for="rqFor">Ask for quotes for</label><select class="tm-sel" id="rqFor"><option value="">Any job (no tender chosen)</option>' + tenderOptionsHtml(t ? t.key : "") + "</select>" +
      '<button type="button" class="tm-btn tm-btn--link" id="rqForAll">See tenders and projects</button></div>' +
      (facts ? '<p class="ts-sub">' + esc(facts) + "</p>" : "") +
      (t ? '<p class="ts-sub">Tick the suppliers to ask, or find new ones in Supplier intelligence, then send your requirements. The request is linked to this tender.</p>' : "") + "</div>";
    el.querySelector("#rqFor").addEventListener("change", function (e) { R.forKey = e.target.value; forBar(X, el); var n = el.querySelector("#rqFor"); if (n) n.focus(); });
    el.querySelector("#rqForAll").addEventListener("click", function () { X.go("rfqtenders"); });
  }

  function drawTenders() {
    var L = R.list, B = body(), F = R.tf;
    var h = subnav("rfqtenders") + '<p class="tm-muted" style="margin:0 0 12px">The tenders your company is bidding for and the projects it has won, from your pipeline. Choose one to ask suppliers for a price, and see the quotes you have for it.</p>' + msgHtml();
    if (!L || R.listBusy) h += '<p class="tm-muted">Loading your tenders…</p>';
    else if (L.error) h += '<p class="tm-err">' + esc(L.error) + "</p>";
    else if (!(L.tenders || []).length) h += '<div class="ts-empty"><h3>No tenders or projects yet</h3><p class="tm-muted">Track a tender from the search page and it shows here, ready to ask suppliers for quotes.</p></div>';
    else {
      var cos = L.tenders.map(function (t) { return t.company; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; }).sort();
      if (F.company && cos.indexOf(F.company) < 0) F.company = "";
      var g = tenderGroups(L.tenders, L.rfqs, F), any = GROUPS.some(function (G) { return g[G[0]].length; });
      h += '<div class="ts-bar"><input class="tm-in" id="rqTQ" type="search" placeholder="Search tender or buyer…" aria-label="Search tenders and projects" value="' + esc(F.q) + '">' +
        (cos.length > 1 ? '<select class="tm-sel" id="rqTCo" aria-label="Company"><option value="">All companies</option>' + cos.map(function (c) { return "<option" + (F.company === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select>" : "") + "</div>";
      if (!any) h += '<p class="tm-muted">No tender or project matches.</p>';
      GROUPS.forEach(function (G) {
        var rows = g[G[0]], title = esc(G[1] + " (" + rows.length + ")");
        if (!rows.length) return;
        h += G[0] === "ended" ? '<details class="rq-ended"' + (F.q || F.endedOpen ? " open" : "") + "><summary>" + title + "</summary>" + tenderTable(rows) + "</details>"
          : '<h3 class="rq-grp">' + title + "</h3>" + tenderTable(rows);
      });
    }
    B.innerHTML = h;
    wireGo(B);
    var q = B.querySelector("#rqTQ"), co = B.querySelector("#rqTCo"), en = B.querySelector(".rq-ended");
    if (q) q.addEventListener("input", function () { F.q = q.value; var pos = q.selectionStart; drawTenders(); var n = B.querySelector("#rqTQ"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* search inputs */ } });
    if (co) co.addEventListener("change", function () { F.company = co.value; drawTenders(); var n = B.querySelector("#rqTCo"); if (n) n.focus(); });
    if (en) en.addEventListener("toggle", function () { if (!F.q) F.endedOpen = en.open; });
    Array.prototype.forEach.call(B.querySelectorAll("[data-rqopen]"), function (b) { b.addEventListener("click", function () { openDetail(+b.getAttribute("data-rqopen")); }); });
    Array.prototype.forEach.call(B.querySelectorAll("[data-askfor]"), function (b) {
      b.addEventListener("click", function () {
        R.forKey = b.getAttribute("data-askfor");
        var ids = X.selIds();   // suppliers already ticked in the list are asked straight away
        if (ids.length) start(X, ids); else X.go("list");
      });
    });
  }
  function tenderTable(rows) {
    return '<table class="tm-tbl rq-tt"><thead><tr><th>Tender or project</th><th class="ts-hide-sm">Company</th><th>Supplier quotes</th><th></th></tr></thead><tbody>' + rows.map(function (x) {
      var facts = factsText(x.t);
      return '<tr><td class="rq-tn"><div class="ts-name">' + esc(x.t.title) + "</div>" + (facts ? '<div class="ts-sub">' + esc(facts) + "</div>" : "") +
        (x.t.stage === "bidding" ? '<span class="ts-chip">Bidding</span>' : "") + "</td>" +
        '<td class="ts-hide-sm">' + (esc(x.t.company) || '<span class="tm-muted">–</span>') + "</td><td>" +
        (x.rfqs.length ? x.rfqs.map(function (r) {
          return '<div class="rq-q1"><button type="button" class="tm-btn tm-btn--link" data-rqopen="' + r.id + '">' + esc(r.title) + '</button><div class="ts-sub">' +
            esc([r.asked ? r.quoted + " of " + r.asked + " quoted" : "Not sent", r.lowest ? "Lowest " + money(r.lowest.total, r.lowest.currency) : ""].filter(Boolean).join(" · ")) + "</div></div>";
        }).join("") : '<span class="tm-muted">None asked yet</span>') + "</td>" +
        "<td>" + (can("rfq") ? '<button type="button" class="tm-btn' + (x.rfqs.length ? "" : " tm-btn--p") + '" data-askfor="' + esc(x.t.key) + '" aria-label="' + esc("Ask suppliers to quote for " + x.t.title) + '">Ask suppliers to quote</button>' : "") + "</td></tr>";
    }).join("") + "</tbody></table>";
  }

  // Start a new request; ids = suppliers chosen in the list or just found, asked once it is saved
  function start(ctx, ids, opts) {
    var o = opts || {};
    X = ctx;
    if (o.note) R.err = o.note;
    var t = ids && ids.length ? tenderOf(R.forKey) : null, own = t ? profileFor(t, X.data().profiles) : "";
    R.edit = { id: null, title: t ? String(t.title).slice(0, 200) : "", profile: own ? own : o.profile ? String(o.profile) : (X.data().profiles || [])[0] ? String(X.data().profiles[0].id) : "", tender_key: t ? t.key : "", tender_ref: t ? t.title : "", deadline: "", site: "", scope: "",
               lines: [], pre: (ids || []).slice() };
    X.go("rfqedit");
  }

  // ── List of requests ──────────────────────────────────────────────────────────────────────────────────────────
  function drawList() {
    var L = R.list, B = body();
    var h = subnav("rfqs") + '<div class="ts-bar"><p class="tm-muted" style="margin:0;flex:1 1 300px">Ask several suppliers for a price on the same job, with your drawings and specifications attached. Each supplier answers on a private link, no account needed, and you compare the prices here.</p>' +
      (can("rfq") ? '<div class="ts-actions"><button type="button" class="tm-btn tm-btn--p" id="rqNew">+ New request for quote</button></div>' : "") + "</div>" + msgHtml();
    if (!L || R.listBusy) h += '<p class="tm-muted">Loading quote requests…</p>';
    else if (L.error) h += '<p class="tm-err">' + esc(L.error) + "</p>";
    else if (!L.rfqs.length) {
      h += '<div class="ts-empty"><h3>No quote requests yet</h3><p class="tm-muted">' + (can("rfq") ? "Start one here, or tick suppliers in your list or in search results and press \"Send requirements\"." : "Ask a team member who can send quote requests to start one.") + "</p></div>";
    } else {
      h += '<table class="tm-tbl ts-tbl"><thead><tr><th>Request</th><th class="ts-hide-sm">Company</th><th>Replies</th><th class="ts-hide-sm">Lowest price</th><th>Status</th></tr></thead><tbody>' +
        L.rfqs.map(function (r) {
          return '<tr data-rq="' + r.id + '" tabindex="0" aria-label="Open ' + esc(r.title) + '"><td><div class="ts-name">' + esc(r.title) + "</div>" +
            (r.tender_ref && r.tender_ref !== r.title ? '<div class="ts-sub">' + esc("Tender: " + r.tender_ref) + "</div>" : "") +
            '<div class="ts-sub">' + esc([r.status === "sent" ? deadlineText(r.deadline) : (r.deadline ? "Reply by " + shortDay(r.deadline) : ""), r.files ? r.files + " document" + (r.files === 1 ? "" : "s") : ""].filter(Boolean).join(" · ")) + "</div></td>" +
            '<td class="ts-hide-sm">' + (esc(r.company) || '<span class="tm-muted">–</span>') + "</td>" +
            "<td>" + (r.asked ? r.quoted + " of " + r.asked + " quoted" + (r.declined ? ", " + r.declined + " declined" : "") : '<span class="tm-muted">Not sent</span>') + "</td>" +
            '<td class="ts-hide-sm">' + (r.lowest ? esc(money(r.lowest.total, r.lowest.currency)) : '<span class="tm-muted">–</span>') + "</td>" +
            "<td>" + pill(r.status, r.status_label) + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    B.innerHTML = h;
    wireGo(B);
    var nb = B.querySelector("#rqNew"); if (nb) nb.addEventListener("click", function () { start(X, []); });
    Array.prototype.forEach.call(B.querySelectorAll("tr[data-rq]"), function (tr) {
      var open = function () { openDetail(+tr.getAttribute("data-rq")); };
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
    });
  }

  function openDetail(id) {
    if (R.detailId !== id) { R.detail = null; }
    R.detailId = id; R.remind = null; R.manual = null;
    X.go("rfq", id);
    loadDetail(id);
  }
  function loadDetail(id) {
    return call("/api/team/rfqs/" + id).then(function (d) {
      if (!d.ok) { R.detail = { error: d.error || "The request could not load." }; }
      else R.detail = d;
      if (here("rfq")) drawDetail();
    });
  }
  function setDetail(d) {
    R.detail = d;
    if (d.rfq) R.detailId = d.rfq.id;
    loadListQuiet();   // the list's counts and lowest price
  }
  function loadListQuiet() { call("/api/team/rfqs").then(function (d) { if (d.ok) R.list = d; }); }

  // ── New / edit ──────────────────────────────────────────────────────────────────────────────────────────────
  function editFrom(d) {
    var r = d.rfq;
    R.edit = { id: r.id, title: r.title, profile: r.profile_id ? String(r.profile_id) : "", tender_key: r.tender_key || "", tender_ref: r.tender_ref, deadline: r.deadline, site: r.site,
               scope: r.scope, lines: (r.lines || []).map(function (l) { return { text: l.text, qty: l.qty, unit: l.unit }; }), pre: [] };
    X.go("rfqedit");
  }
  // Chosen suppliers with nobody to email, by name, so an address can be added before sending
  function cantMailHtml(ids) {
    var bad = (ids || []).map(X.sup).filter(function (s) { return s && !X.pickContact(s).contact; });
    return bad.length ? '<p class="ts-skip tm-muted" id="rqCant">' + esc(bad.length + " of them can't be emailed yet: " + bad.slice(0, 8).map(function (s) { return s.name; }).join(", ") + (bad.length > 8 ? " and " + (bad.length - 8) + " more" : "") + ". Add an email address on the supplier's card to include them.") + "</p>" : "";
  }
  function drawEdit() {
    var E = R.edit, B = body();
    if (!E) { X.go("rfqs"); return; }
    var profs = X.data().profiles || [];
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" id="rqBack">← ' + (E.id ? "Back to the request" : "Quote requests") + "</button>" +
      '<div class="ts-head"><h3>' + (E.id ? "Edit the request" : "New request for quote") + "</h3></div>" +
      (E.pre && E.pre.length ? '<p class="tm-muted" style="margin-top:0">' + E.pre.length + " supplier" + (E.pre.length === 1 ? " is" : "s are") + " ready to be asked once the request is saved.</p>" + cantMailHtml(E.pre) : "") +
      msgHtml() +
      '<div class="tm-card"><div class="ts-form">' +
        '<label class="ts-wide">Tender or project (optional)<select class="tm-sel" id="rqTender"><option value="">Not one in my pipeline</option>' + tenderOptionsHtml(E.tender_key, E.tender_ref) + "</select></label>" +
        (E.tender_key ? '<p class="ts-sub ts-wide" style="margin:0" id="rqTFacts">' + esc([factsText(tenderOf(E.tender_key) || {}), (tenderOf(E.tender_key) || {}).stage === "won" ? "" : "When you choose a quote, its price can go straight into this tender's bid."].filter(Boolean).join(" · ")) + "</p>" : "") +
        '<label class="ts-wide">Title<input class="tm-in" id="rqTitle" maxlength="200" value="' + esc(E.title) + '" placeholder="e.g. Scaffolding for Colchester school roof"></label>' +
        (profs.length ? '<label>On behalf of<select class="tm-sel" id="rqProf"><option value="">No company</option>' + profs.map(function (p) { return '<option value="' + p.id + '"' + (String(E.profile) === String(p.id) ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") + "</select></label>" : "") +
        '<label>Reply by<input class="tm-in" type="date" id="rqDeadline" value="' + esc(E.deadline || "") + '"><span class="ts-sub" id="rqDlNote" role="status"></span></label>' +
        (E.tender_key ? ""
          : '<label>Tender name or reference<input class="tm-in" id="rqRef" maxlength="200" value="' + esc(E.tender_ref) + '" placeholder="If it is not in your pipeline"></label>') +
        '<label>Site or location<input class="tm-in" id="rqSite" maxlength="300" value="' + esc(E.site) + '" placeholder="e.g. Colchester, CO4"></label>' +
        '<label class="ts-wide">What you need priced<textarea id="rqScope" rows="8" maxlength="20000" placeholder="The work, the standards to meet, access, dates, what to include and what not to.">' + esc(E.scope) + "</textarea></label>" +
        aiScopeHtml(E, (R.list || {}).ai_scope_cost) +
      "</div>" +
      '<h3 style="margin:16px 0 6px;font-size:15px">Price lines <span class="tm-muted" style="font-weight:400;font-size:13px">(optional: suppliers price each line, so quotes compare line by line)</span></h3>' +
      '<table class="rq-lines"><thead><tr><th>Item</th><th class="rq-q">Quantity</th><th class="rq-u">Unit</th><th></th></tr></thead><tbody>' +
        E.lines.map(function (l, i) {
          return '<tr><td><input class="tm-in" data-lf="text" data-li="' + i + '" maxlength="300" value="' + esc(l.text) + '" aria-label="Line ' + (i + 1) + ' item"></td>' +
            '<td><input class="tm-in rq-q" data-lf="qty" data-li="' + i + '" inputmode="decimal" value="' + esc(l.qty) + '" aria-label="Line ' + (i + 1) + ' quantity"></td>' +
            '<td><input class="tm-in rq-u" data-lf="unit" data-li="' + i + '" maxlength="30" value="' + esc(l.unit) + '" placeholder="m², days…" aria-label="Line ' + (i + 1) + ' unit"></td>' +
            '<td><button type="button" class="tm-btn tm-btn--link" data-ldel="' + i + '" aria-label="Remove line ' + (i + 1) + '">Remove</button></td></tr>';
        }).join("") + "</tbody></table>" +
      '<button type="button" class="tm-btn" id="rqAddLine" style="margin-top:6px">+ Add a line</button>' +
      '<div class="tm-row" style="margin-top:16px"><button type="button" class="tm-btn tm-btn--p" id="rqSave">' + (E.id ? "Save changes" : "Save and add documents") + "</button>" +
      (E.id ? "" : '<span class="tm-muted">You add drawings, specifications and other documents on the next step.</span>') + "</div></div>";
    B.innerHTML = h;
    var read = function () {
      var v = function (id) { var n = B.querySelector(id); return n ? n.value : null; };
      E.title = v("#rqTitle"); if (v("#rqProf") !== null) E.profile = v("#rqProf");
      E.deadline = v("#rqDeadline"); E.site = v("#rqSite"); E.scope = v("#rqScope");
      var tk = v("#rqTender");
      if (tk !== null && tk !== E.tender_key) {
        var t = tenderChoices((R.list || {}).tenders, E.tender_key, E.tender_ref).filter(function (x) { return x.key === tk; })[0];
        E.tender_key = tk; E.tender_ref = t ? t.title : "";
      } else if (v("#rqRef") !== null) E.tender_ref = v("#rqRef");
      Array.prototype.forEach.call(B.querySelectorAll("[data-lf]"), function (n) { E.lines[+n.getAttribute("data-li")][n.getAttribute("data-lf")] = n.value; });
    };
    var dlNote = function () {
      var n = replyByNote(tenderOf(E.tender_key), B.querySelector("#rqDeadline").value), el = B.querySelector("#rqDlNote");
      el.textContent = n.late ? n.text : ""; el.className = "ts-sub" + (n.late ? " rq-tone-warn" : "");
    };
    dlNote();
    B.querySelector("#rqDeadline").addEventListener("change", dlNote);
    B.querySelector("#rqBack").addEventListener("click", function () { read(); if (E.id) openDetail(E.id); else { R.edit = null; X.go("rfqs"); } });
    // Picking a tender fills an empty title with its name (live test 23 Dec: the title stayed blank); a typed title is kept.
    B.querySelector("#rqTender").addEventListener("change", function () { var was = E.tender_ref; read(); if (was && String(E.title || "") === String(was).slice(0, 200)) E.title = ""; var own = E.id ? "" : profileFor(tenderOf(E.tender_key), profs); if (own) E.profile = own; if (E.tender_key && !String(E.title || "").trim()) E.title = String(E.tender_ref || "").slice(0, 200); drawEdit(); var s = B.querySelector("#rqTender"); if (s) s.focus(); });
    var ai = B.querySelector("#rqAi");
    if (ai) ai.addEventListener("click", function () {
      read();
      if (!String(E.title || "").trim()) { R.err = "Give the request a title first, for example \"Scaffolding for the school roof\": the draft is for that package."; drawEdit(); return; }
      var had = String(E.scope || "").trim() || (E.lines || []).some(function (l) { return String(l.text || "").trim(); });
      (had ? X.ask("Replace what you wrote?", "The AI draft replaces the description and the price lines in this form. Nothing is saved until you press Save.", "Replace", false)
           : Promise.resolve(true)).then(function (yes) {
        if (!yes || !here("rfqedit")) return;
        E.aiBusy = true; drawEdit();
        call("/api/team/rfqs/ai-scope", "POST", { tender_key: E.tender_key, title: E.title, site: E.site }).then(function (d) {
          E.aiBusy = false;
          if (d.ok) {
            E.scope = d.scope; E.lines = (d.lines || []).map(function (l) { return { text: l.text, qty: l.qty, unit: l.unit }; }); E.aiCheck = d.check || [];
            R.msg = "Draft added" + (d.cost ? " (" + d.cost + " credit" + (d.cost === 1 ? "" : "s") + ")" : "") + ". Read it, change what is wrong, then save.";
            if (typeof root.refreshCredits === "function") root.refreshCredits();
          } else R.err = aiScopeError(d);
          if (here("rfqedit")) drawEdit();
        });
      });
    });
    B.querySelector("#rqAddLine").addEventListener("click", function () {
      read();
      if (E.lines.length >= ((R.list && R.list.limits && R.list.limits.max_lines) || 50)) { R.err = "That's the most lines a request can have."; drawEdit(); return; }
      E.lines.push({ text: "", qty: "", unit: "" }); drawEdit();
      var ins = B.querySelectorAll('[data-lf="text"]'); if (ins.length) ins[ins.length - 1].focus();
    });
    Array.prototype.forEach.call(B.querySelectorAll("[data-ldel]"), function (b) {
      b.addEventListener("click", function () { read(); E.lines.splice(+b.getAttribute("data-ldel"), 1); drawEdit(); });
    });
    B.querySelector("#rqSave").addEventListener("click", function () {
      read();
      if (!String(E.title || "").trim()) { R.err = "Give the request a title."; drawEdit(); var t = B.querySelector("#rqTitle"); if (t) t.focus(); return; }
      var btn = B.querySelector("#rqSave"); btn.disabled = true; btn.setAttribute("aria-busy", "true");
      var payload = { title: E.title, profile_id: E.profile || null, deadline: E.deadline || "", tender_key: E.tender_key || "", tender_ref: E.tender_ref, site: E.site, scope: E.scope, lines: linesForSave(E.lines) };
      call(E.id ? "/api/team/rfqs/" + E.id : "/api/team/rfqs", E.id ? "PATCH" : "POST", payload).then(function (d) {
        if (!d.ok) { R.err = d.error || "The request could not be saved."; if (here("rfqedit")) drawEdit(); return; }
        var pre = E.pre || [];
        R.edit = null;
        setDetail(d); R.detailId = d.rfq.id;
        R.send = pre.length ? { pre: pre, rid: d.rfq.id } : E.id ? R.send : null;
        R.msg = E.id ? "Saved." : "Saved as a draft. Add the documents suppliers need, then send it.";
        X.go("rfq", d.rfq.id);
      });
    });
  }

  // Phase 4 B: a first draft of the scope and price lines from the linked tender's Summary (AI, charged when it comes back)
  function aiScopeHtml(E, cost) {
    var price = cost > 0 ? " · " + cost + " credit" + (cost === 1 ? "" : "s") : "";
    var h = '<div class="ts-wide rq-panel" style="margin:0">';
    if (!E.tender_key) {
      h += '<span class="ts-sub">Choose the tender above and AI can draft this description and the price lines from the tender\'s Summary.</span>';
    } else {
      h += '<div class="rq-acts"><button type="button" class="tm-btn" id="rqAi"' + (E.aiBusy ? ' disabled aria-busy="true"' : "") + ">" +
        (E.aiBusy ? "Drafting…" : "Draft with AI from the tender's Summary" + esc(price)) + "</button>" +
        '<span class="ts-sub">For the package in the title only. You read and edit it before saving; you are only charged when a draft comes back.</span></div>';
    }
    if (E.aiCheck && E.aiCheck.length) {
      h += '<div style="margin-top:8px"><b>Check before you send</b><ul style="margin:4px 0 0 18px;padding:0">' +
        E.aiCheck.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></div>";
    }
    return h + "</div>";
  }

  // Phase 4 D: the automatic reminder before the reply-by date
  function autoRemindHtml(D) {
    var r = D.rfq, open = r.status === "draft" || r.status === "sent";
    if (!open && !r.auto_remind_days) return "";
    var h = '<div class="tm-card"><h3>Automatic reminder</h3>';
    if (r.auto_remind_days) {
      h += '<p style="margin:0 0 6px">' + (r.auto_reminded_at ? "Ran on " + esc(shortDay(r.auto_reminded_at)) + ": " + esc(r.auto_remind_note || "") :
        "On: suppliers who haven't answered get the link again " + esc(autoRemindText(r)) + ".") + "</p>";
    } else {
      h += '<p class="tm-muted" style="margin:0 0 6px">Off. Switch it on and suppliers who haven\'t answered get the link again a few days before the reply-by date, without you having to remember.</p>';
    }
    if (!can("rfq") || !open) return h + "</div>";
    if (!r.deadline) return h + '<p class="ts-sub" style="margin:0">Set a reply-by date first (Edit).</p></div>';
    var M = X.mail();
    if (!M) { X.loadMail(); return h + '<p class="tm-muted" style="margin:0">Loading your email settings…</p></div>'; }
    var acc = (M.accounts || []).filter(function (a) { return a.verified; });
    if (!acc.length) return h + '<p class="ts-sub" style="margin:0">Set up your email account in Connections to switch it on.</p></div>';
    var days = (R.list && R.list.auto_remind_days) || [1, 2, 3, 5, 7];
    return h + '<div class="tm-row"><label class="tm-muted">When <select class="tm-sel" id="rqAutoDays"><option value="0">Off</option>' +
      days.map(function (d) { return '<option value="' + d + '"' + (r.auto_remind_days === d ? " selected" : "") + ">" + d + " day" + (d === 1 ? "" : "s") + " before</option>"; }).join("") + "</select></label>" +
      '<label class="tm-muted">From <select class="tm-sel" id="rqAutoAcc">' + acc.map(function (a) { return '<option value="' + a.id + '"' + (r.auto_remind_account === a.id ? " selected" : "") + ">" + esc(a.from_email) + "</option>"; }).join("") + "</select></label>" +
      '<button type="button" class="tm-btn" id="rqAutoSave">Save</button></div>' +
      '<p class="ts-sub" style="margin:6px 0 0">It goes once, only to suppliers who haven\'t answered and weren\'t reminded in the last day, within your daily email limit. Changing the reply-by date sets it again.</p></div>';
  }

  // ── One request ─────────────────────────────────────────────────────────────────────────────────────────────
  // How many suppliers were ticked for this request before it was written
  function preCount(rid) {
    return R.send && R.send.rid === rid && !R.send.init ? (R.send.pre || []).filter(function (id) { return X.pickContact(X.sup(id)).contact; }).length : 0;
  }
  function drawDetail() {
    var D = R.detail, B = body();
    var back = '<button type="button" class="tm-btn tm-btn--link ts-back" data-go="rfqs">← Quote requests</button>';
    if (!R.detailId && X.openId()) R.detailId = X.openId();
    if (D && D.rfq && D.rfq.id !== R.detailId) { D = R.detail = null; }
    if (!D) { B.innerHTML = back + '<p class="tm-muted">Loading the request…</p>'; wireGo(B); if (R.detailId) loadDetail(R.detailId); return; }
    if (D.error) { B.innerHTML = back + '<p class="tm-err">' + esc(D.error) + "</p>"; wireGo(B); return; }
    var r = D.rfq, open = r.status === "draft" || r.status === "sent", mayEdit = can("rfq") && open;
    var wait = waiting(D.recipients);
    var chosenId = r.chosen_quote_id;
    var h = back + '<div class="ts-head"><h3>' + esc(r.title) + " " + pill(r.status, r.status_label) + '</h3><div class="rq-acts">' +
      (mayEdit ? '<button type="button" class="tm-btn" id="rqEdit">Edit</button>' : "") +
      (mayEdit ? '<button type="button" class="tm-btn tm-btn--p" id="rqSendBtn">' + (D.recipients.some(function (x) { return x.sent_at; }) ? "Ask more suppliers" : preCount(r.id) ? "Send to " + preCount(r.id) + (preCount(r.id) === 1 ? " supplier" : " suppliers") : "Send to suppliers") + "</button>" : "") +
      (can("rfq") && r.status === "sent" && wait.length ? '<button type="button" class="tm-btn" id="rqRemind">Remind ' + wait.length + "</button>" : "") +
      (can("rfq") && open && r.status !== "draft" ? '<button type="button" class="tm-btn" id="rqClose">Close for prices</button>' : "") +
      (can("rfq") && r.status === "closed" ? '<button type="button" class="tm-btn" id="rqReopen">Reopen</button>' : "") +
      ((can("rfq") && r.status === "draft") || can("manage") ? '<button type="button" class="tm-btn tm-btn--danger" id="rqDel">Delete</button>' : "") +
      "</div></div>" + msgHtml();
    if (R.remind) h += remindHtml();
    // the request
    h += '<div class="tm-card"><div class="rq-meta">' +
      (r.company ? "<span><b>For:</b> " + esc(r.company) + "</span>" : "") +
      "<span><b>" + esc(r.deadline ? "Reply by:" : "") + "</b> " + esc(r.deadline ? longDate(r.deadline) : "No reply-by date") + "</span>" +
      (r.site ? "<span><b>Site:</b> " + esc(r.site) + "</span>" : "") + (tenderLine(r) ? "<span><b>Tender:</b> " + esc(tenderLine(r)) + "</span>" : "") + "</div>" +
      (r.scope ? '<div class="rq-scope">' + esc(r.scope) + "</div>" : '<p class="tm-muted" style="margin:8px 0 0">No description yet.' + (mayEdit ? " Press Edit to add one." : "") + "</p>") +
      ((r.lines || []).length ? '<table class="tm-tbl" style="margin-top:10px"><thead><tr><th>Price line</th><th>Quantity</th><th>Unit</th></tr></thead><tbody>' +
        r.lines.map(function (l) { return "<tr><td>" + esc(l.text) + "</td><td>" + esc(l.qty) + "</td><td>" + esc(l.unit) + "</td></tr>"; }).join("") + "</tbody></table>" : "") +
      "</div>";
    h += autoRemindHtml(D);
    // documents
    var lim = (R.list && R.list.limits) || { max_files: 10, max_file_mb: 10, accept: "" };
    h += '<div class="tm-card"><h3>Documents for suppliers</h3>' +
      (D.documents.length ? '<ul class="rq-docs">' + D.documents.map(function (f) {
        return '<li><a href="/api/team/rfqs/' + r.id + "/files/" + f.id + '" download>' + esc(f.name) + '</a><span class="tm-muted">' + esc(f.size_text) + '</span><span class="ts-sp"></span>' +
          (mayEdit ? '<button type="button" class="tm-btn" data-fdel="' + f.id + '" aria-label="Remove ' + esc(f.name) + '">Remove</button>' : "") + "</li>";
      }).join("") + "</ul>" : '<p class="tm-muted" style="margin-top:0">No documents yet.</p>') +
      (mayEdit ? '<label class="rq-drop" id="rqDrop"><input type="file" id="rqFile" multiple accept="' + esc(lim.accept) + '" hidden>' +
        (R.uploading ? "Uploading…" : "<b>Choose files</b> or drop them here: drawings, specifications, schedules, site photos. PDF, Word, Excel, images, DWG/DXF or ZIP, up to " + lim.max_file_mb + " MB each, " + lim.max_files + " in all.") + "</label>" +
        (r.status === "sent" ? '<p class="tm-muted" style="margin:6px 0 0">Suppliers who already have the link see new documents and changes straight away.</p>' : "") : "") +
      "</div>";
    // comparison
    h += compareHtml(D, chosenId);
    // suppliers asked
    h += '<div class="tm-card"><h3>Suppliers asked</h3>' + (D.recipients.length ? '<table class="tm-tbl"><thead><tr><th>Supplier</th><th>Status</th><th></th></tr></thead><tbody>' +
      D.recipients.map(function (x) {
        var lab = recipientLabel(x);
        return "<tr><td><div class=\"ts-name\">" + esc(x.supplier_name) + '</div><div class="ts-sub">' + esc(x.contact_name ? x.contact_name + (x.to_address ? " <" + x.to_address + ">" : "") : x.to_address) + "</div></td>" +
          '<td class="rq-tone-' + lab.tone + '">' + esc(lab.text) + ((x.files || []).length ? '<div class="ts-sub">Files: ' + x.files.map(function (f) { return '<a href="/api/team/rfqs/' + r.id + "/files/" + f.id + '" download>' + esc(f.name) + "</a>"; }).join(", ") + "</div>" : "") + "</td>" +
          "<td>" + (can("rfq") && x.sent_at && !x.revoked && open ? '<button type="button" class="tm-btn tm-btn--link" data-revoke="' + x.id + '">Withdraw link</button>' : "") + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="tm-muted" style="margin-top:0">Nobody yet.' + (mayEdit ? " Press \"Send to suppliers\"." : "") + "</p>") +
      (can("rfq") && r.status !== "awarded" ? (R.manual ? manualHtml(D) : '<button type="button" class="tm-btn" id="rqManual" style="margin-top:10px">Enter a quote received another way</button>') : "") +
      "</div>";
    B.innerHTML = h;
    wireGo(B);
    wireDetail(D);
  }

  function compareHtml(D, chosenId) {
    var rows = D.comparison || [], r = D.rfq, lines = r.lines || [];
    if (!rows.length) return '<div class="tm-card"><h3>Quotes</h3><p class="tm-muted" style="margin-top:0">' + (D.recipients.length ? "No prices yet. They appear here as suppliers answer." : "Send the request to suppliers to get prices.") + "</p></div>";
    var vats = rows.map(function (x) { return x.quote.vat; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var curs = rows.map(function (x) { return x.quote.currency; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var h = '<div class="tm-card"><h3>Quotes (' + rows.length + ")</h3>" +
      (vats.length > 1 ? '<p class="rq-tone-warn" style="margin-top:0">Not all prices are on the same VAT basis. Check the VAT column before comparing.</p>' : "") +
      (curs.length > 1 ? '<p class="rq-tone-warn" style="margin-top:0">Prices are in more than one currency; each is compared within its own currency.</p>' : "") +
      '<div style="overflow-x:auto"><table class="tm-tbl"><thead><tr><th>Supplier</th><th>Total</th><th>VAT</th><th class="ts-hide-sm">Lead time</th><th class="ts-hide-sm">Valid for</th><th class="ts-hide-sm">Received</th><th></th></tr></thead><tbody>' +
      rows.map(function (x) {
        var q = x.quote, chosen = chosenId && chosenId === q.id;
        return '<tr class="' + (chosen ? "rq-chosen" : x.lowest ? "rq-low" : "") + '"><td><div class="ts-name">' + esc(x.supplier) + "</div>" +
          (root.TFTeamSupDocs ? "<div>" + root.TFTeamSupDocs.docChip(x.docs, true) + "</div>" : "") +
          (root.TFTeamSupExtras && x.ratings ? "<div>" + root.TFTeamSupExtras.ratingChip(x.ratings, true) + "</div>" : "") +
          (q.notes ? '<details><summary class="ts-sub">Notes</summary><div class="ts-ebody">' + esc(q.notes) + "</div></details>" : "") + "</td>" +
          "<td><b>" + esc(q.total_text) + "</b>" + (x.lowest ? ' <span class="ts-chip ts-near">Lowest</span>' : x.above_pct != null ? ' <span class="ts-sub">+' + x.above_pct + "%</span>" : "") +
            (q.version > 1 ? '<div class="ts-sub">Version ' + q.version + "</div>" : "") + "</td>" +
          "<td>" + esc(q.vat === "excl" ? "Excl." : q.vat === "incl" ? "Incl." : "No VAT") + "</td>" +
          '<td class="ts-hide-sm">' + esc(q.lead_time || "–") + "</td>" +
          '<td class="ts-hide-sm">' + (q.validity_days ? q.validity_days + " days" : "–") + "</td>" +
          '<td class="ts-hide-sm">' + esc(shortDay(q.submitted_at)) + (q.entered_by ? '<div class="ts-sub">entered by hand</div>' : "") + "</td>" +
          "<td>" + (chosen ? "<b>Chosen</b>" + (can("award") ? ' <button type="button" class="tm-btn tm-btn--link" data-unchoose="1">Take back</button>' : "") +
              (can("contact") && x.team_supplier_id && root.TFTeamSupExtras ? '<div><button type="button" class="tm-btn tm-btn--link" data-rate="' + x.team_supplier_id + '">Rate this job</button></div>' : "")
            : (can("award") && !chosenId ? '<button type="button" class="tm-btn" data-choose="' + q.id + '" data-cname="' + esc(x.supplier) + '" data-ctotal="' + esc(q.total_text) + '">Choose</button>' : "")) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    if (lines.length && rows.some(function (x) { return (x.quote.line_prices || []).some(function (p) { return p; }); })) {
      h += '<details style="margin-top:10px"><summary>Compare line by line</summary><div style="overflow-x:auto"><table class="tm-tbl"><thead><tr><th>Line</th>' +
        rows.map(function (x) { return "<th>" + esc(x.supplier) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        lines.map(function (l, i) {
          var vals = rows.map(function (x) { var p = (x.quote.line_prices || [])[i]; return p ? +p : null; });
          var low = Math.min.apply(null, vals.filter(function (v) { return v !== null; }).concat([Infinity]));
          return "<tr><td>" + esc(l.text) + (l.qty ? ' <span class="ts-sub">× ' + esc(l.qty) + " " + esc(l.unit) + "</span>" : "") + "</td>" +
            vals.map(function (v, k) { return "<td" + (v !== null && v === low ? ' class="rq-tone-ok"' : "") + ">" + (v === null ? '<span class="tm-muted">–</span>' : esc(money(v, rows[k].quote.currency))) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div><p class=\"ts-sub\">Rates per unit, as each supplier gave them.</p></details>";
    }
    if (chosenId) {
      var win = rows.filter(function (x) { return x.quote.id === chosenId; })[0];
      var others = rows.filter(function (x) { return x.quote.id !== chosenId; });
      if (win && can("contact")) {
        h += '<div class="rq-panel">Let them know: <button type="button" class="tm-btn" id="rqTellWin">Email ' + esc(win.supplier) + "</button>" +
          (others.length ? ' <button type="button" class="tm-btn" id="rqTellOthers">Thank the other ' + (others.length === 1 ? "supplier" : others.length + " suppliers") + "</button>" : "") + "</div>";
      }
      if (D.bid) h += bidPanelHtml(D);
    }
    return h + "</div>";
  }

  // Phase 4 "Use in bid": the chosen price goes into the tender's bid draft from its bid page (Supplier quotes card).
  function bidPanelHtml(D) {
    var r = D.rfq, b = D.bid, tenders = (R.list || {}).tenders || [];
    var h = '<div class="rq-panel" id="rqBid"><b>Use in bid</b>';
    if (r.tender_key) {
      h += '<p style="margin:6px 0">The chosen price shows on the bid page for <b>' + esc(r.tender_ref || r.tender_key) + "</b>. Open that tender's bid and press <b>Add to draft</b> in the Supplier quotes card: it goes into Pricing notes and Team and personnel.</p>" +
        (r.used_in_bid_at ? '<p class="rq-tone-ok" style="margin:0 0 6px">Added to the bid on ' + esc(shortDay(r.used_in_bid_at)) + (r.used_in_bid_by ? " by " + esc(r.used_in_bid_by) : "") + ".</p>" : "");
    } else {
      h += '<p style="margin:6px 0">Link this request to a tender in your pipeline and the price shows on that tender\'s bid page, ready to add. Or copy the words below into any bid.</p>';
      if (can("rfq") && tenders.length) {
        h += '<div class="tm-row" style="margin:0 0 8px"><select class="tm-sel" id="rqLinkT" aria-label="Tender to link"><option value="">Choose a tender…</option>' +
          tenders.map(function (t) { return '<option value="' + esc(t.key) + '">' + esc(String(t.title).slice(0, 90)) + "</option>"; }).join("") +
          '</select><button type="button" class="tm-btn" id="rqLinkGo">Link to this tender</button></div>';
      }
    }
    return h + '<details><summary class="ts-sub">The words that go in the bid</summary><div class="ts-ebody" id="rqBidPricing">' + esc(b.pricing) + '</div><div class="ts-ebody" id="rqBidTeam">' + esc(b.team) + "</div></details>" +
      '<div class="tm-row" style="margin-top:8px"><button type="button" class="tm-btn" id="rqCopyBid">Copy the words</button><span class="ts-sub" id="rqCopyMsg" role="status"></span></div></div>';
  }

  function manualHtml(D) {
    var M = R.manual, L = R.list || {}, r = D.rfq;
    var asked = {}; D.recipients.forEach(function (x) { asked[x.team_supplier_id] = 1; });
    var all = (X.data().suppliers || []).slice().sort(function (a, b) { return (asked[b.id] || 0) - (asked[a.id] || 0) || a.name.localeCompare(b.name); });
    return '<div class="rq-panel"><h4 style="margin:0 0 8px">A quote that came by email, post or phone</h4><div class="ts-form">' +
      '<label>Supplier<select class="tm-sel" id="rqMSup">' + all.map(function (s) { return '<option value="' + s.id + '"' + (String(M.supplier) === String(s.id) ? " selected" : "") + ">" + esc(s.name) + (asked[s.id] ? "" : " (not asked)") + "</option>"; }).join("") + "</select></label>" +
      '<label>Total<input class="tm-in" id="rqMTotal" inputmode="decimal" value="' + esc(M.total) + '" placeholder="e.g. 12,500"></label>' +
      '<label>Currency<select class="tm-sel" id="rqMCur">' + (L.currencies || ["GBP", "EUR"]).map(function (c) { return "<option" + (M.currency === c ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></label>" +
      '<label>VAT<select class="tm-sel" id="rqMVat">' + (L.vat_bases || [{ id: "excl", label: "excluding VAT" }]).map(function (v) { return '<option value="' + v.id + '"' + (M.vat === v.id ? " selected" : "") + ">" + esc(v.label) + "</option>"; }).join("") + "</select></label>" +
      '<label>Lead time<input class="tm-in" id="rqMLead" maxlength="120" value="' + esc(M.lead) + '"></label>' +
      '<label>Valid for (days)<input class="tm-in" id="rqMValid" inputmode="numeric" maxlength="3" value="' + esc(M.valid) + '"></label>' +
      '<label class="ts-wide">Notes<textarea id="rqMNotes" maxlength="4000" rows="3">' + esc(M.notes) + "</textarea></label></div>" +
      ((r.lines || []).length ? '<p class="ts-sub">Line prices can only be given by the supplier on their link; here you enter the total.</p>' : "") +
      '<div class="tm-row" style="margin-top:8px"><button type="button" class="tm-btn tm-btn--p" id="rqMSave">Save quote</button><button type="button" class="tm-btn" id="rqMCancel">Cancel</button></div></div>';
  }

  function remindHtml() {
    var M = X.mail() || {}, acc = (M.accounts || []).filter(function (a) { return a.verified; }), n = waiting(R.detail.recipients).length;
    if (!X.mail()) { X.loadMail(); return '<div class="rq-panel tm-muted">Loading your email settings…</div>'; }
    if (!acc.length) return '<div class="rq-panel">Set up your email account in Connections first. ' + (root.TFConnections ? '<button type="button" class="tm-btn" id="rqConn">Open Connections</button>' : "") + ' <button type="button" class="tm-btn tm-btn--link" id="rqRemCancel">Cancel</button></div>';
    return '<div class="rq-panel"><b>Remind ' + n + " supplier" + (n === 1 ? "" : "s") + "</b> who haven't answered. They get the same link again." +
      '<div class="tm-row" style="margin-top:8px"><label class="tm-muted">Send from <select class="tm-sel" id="rqRemAcc">' + acc.map(function (a) { return '<option value="' + a.id + '">' + esc(a.from_email) + "</option>"; }).join("") + "</select></label>" +
      '<button type="button" class="tm-btn tm-btn--p" id="rqRemGo">Send reminder' + (n === 1 ? "" : "s") + '</button><button type="button" class="tm-btn" id="rqRemCancel">Cancel</button></div></div>';
  }

  function upload(fileList) {
    var D = R.detail;
    if (!fileList || !fileList.length || R.uploading) return;
    var lim = (R.list && R.list.limits) || { max_file_mb: 10 };
    var fd = new FormData(), big = [];
    Array.prototype.forEach.call(fileList, function (f) { if (f.size > lim.max_file_mb * 1024 * 1024) big.push(f.name); else fd.append("file", f); });
    if (big.length && big.length === fileList.length) { R.err = big.join(", ") + (big.length === 1 ? " is" : " are") + " over " + lim.max_file_mb + " MB."; drawDetail(); return; }
    R.uploading = true; drawDetail();
    fetch("/api/team/rfqs/" + D.rfq.id + "/files", { method: "POST", credentials: "same-origin", body: fd }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: r.status === 413 ? "The files are too big to send at once. Add them one at a time." : "The files could not be added." }; });
    }, function () { return { ok: false, error: "Could not reach TenderFlow. Check your connection and try again." }; }).then(function (d) {
      R.uploading = false;
      if (!d.ok) R.err = d.error || "The files could not be added.";
      else {
        setDetail(d);
        var notes = (d.problems || []).concat(big.map(function (n) { return n + ": over " + lim.max_file_mb + " MB."; }));
        R.msg = "Added " + d.added.join(", ") + ".";
        if (notes.length) R.err = "Not added: " + notes.join(" ");
      }
      if (here("rfq")) drawDetail();
    });
  }

  function wireDetail(D) {
    var B = body(), r = D.rfq;
    var on = function (sel, fn) { var n = B.querySelector(sel); if (n) n.addEventListener("click", fn); return n; };
    on("#rqEdit", function () { editFrom(D); });
    on("#rqSendBtn", function () { if (!R.send || R.send.rid !== r.id) R.send = { pre: [], rid: r.id }; X.go("rfqsend", r.id); });
    on("#rqRemind", function () { R.remind = {}; X.loadMail(); drawDetail(); });
    on("#rqRemCancel", function () { R.remind = null; drawDetail(); });
    on("#rqAutoSave", function (e) {
      var days = +B.querySelector("#rqAutoDays").value, acc = B.querySelector("#rqAutoAcc").value;
      e.currentTarget.disabled = true;
      call("/api/team/rfqs/" + r.id + "/auto-remind", "POST", { days: days, account_id: acc }).then(function (d) {
        if (d.ok) {
          setDetail(d);
          R.msg = days ? "Automatic reminder on: " + autoRemindText(d.rfq) + "." : "Automatic reminder off.";
        } else R.err = d.error || "The reminder setting could not be saved.";
        if (here("rfq")) drawDetail();
      });
    });
    on("#rqConn", function (e) { root.TFConnections.open(e.currentTarget, "mail"); });
    on("#rqRemGo", function (e) {
      var accId = B.querySelector("#rqRemAcc").value; e.currentTarget.disabled = true;
      call("/api/team/rfqs/" + r.id + "/remind", "POST", { account_id: accId }).then(function (d) {
        R.remind = null;
        if (d.rfq) setDetail(d);
        if (d.ok) R.msg = "Reminder sent to " + d.sent.map(function (x) { return x.name; }).join(", ") + "." + ((d.failed || []).length ? " Not sent: " + d.failed.map(function (x) { return x.name + " (" + x.reason + ")"; }).join(", ") + "." : "");
        else R.err = d.error || "The reminders could not be sent.";
        X.loadMail(true);
        if (here("rfq")) drawDetail();
      });
    });
    var status = function (want, title, text, label) {
      X.ask(title, text, label, false).then(function (yes) {
        if (!yes) return;
        call("/api/team/rfqs/" + r.id + "/status", "POST", { status: want }).then(function (d) {
          if (d.ok) setDetail(d); else R.err = d.error || "That didn't work.";
          if (here("rfq")) drawDetail();
        });
      });
    };
    on("#rqClose", function () { status("closed", "Close this request for prices?", "Suppliers can still open the link but can't send or change a price. You can reopen it later.", "Close"); });
    on("#rqReopen", function () { status("open", "Reopen this request?", "Suppliers can send prices again until the reply-by date.", "Reopen"); });
    on("#rqDel", function () {
      X.ask("Delete \"" + r.title + "\"?", r.status === "draft" ? "The draft and its documents are deleted." : "The request, its documents and every quote received are deleted for the whole team, and the suppliers' links stop working. This can't be undone.", "Delete", true).then(function (yes) {
        if (!yes) return;
        call("/api/team/rfqs/" + r.id, "DELETE").then(function (d) {
          if (!d.ok) { R.err = d.error || "It could not be deleted."; drawDetail(); return; }
          R.detail = null; R.detailId = null; R.msg = "Deleted.";
          loadList(); X.go("rfqs");
        });
      });
    });
    Array.prototype.forEach.call(B.querySelectorAll("[data-fdel]"), function (b) {
      b.addEventListener("click", function () {
        call("/api/team/rfqs/" + r.id + "/files/" + b.getAttribute("data-fdel"), "DELETE").then(function (d) {
          if (d.ok) setDetail(d); else R.err = d.error || "It could not be removed.";
          if (here("rfq")) drawDetail();
        });
      });
    });
    var inp = B.querySelector("#rqFile"), drop = B.querySelector("#rqDrop");
    if (inp) inp.addEventListener("change", function () { upload(inp.files); });
    if (drop) {
      drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("on"); });
      drop.addEventListener("dragleave", function () { drop.classList.remove("on"); });
      drop.addEventListener("drop", function (e) { e.preventDefault(); drop.classList.remove("on"); upload(e.dataTransfer && e.dataTransfer.files); });
    }
    Array.prototype.forEach.call(B.querySelectorAll("[data-revoke]"), function (b) {
      b.addEventListener("click", function () {
        X.ask("Withdraw this supplier's link?", "The link stops opening. Their quote, if any, stays here. Sending the request to them again gives them a working link.", "Withdraw", true).then(function (yes) {
          if (!yes) return;
          call("/api/team/rfqs/" + r.id + "/recipients/" + b.getAttribute("data-revoke") + "/revoke", "POST", {}).then(function (d) {
            if (d.ok) setDetail(d); else R.err = d.error || "That didn't work.";
            if (here("rfq")) drawDetail();
          });
        });
      });
    });
    Array.prototype.forEach.call(B.querySelectorAll("[data-choose]"), function (b) {
      b.addEventListener("click", function () {
        X.ask("Choose " + b.getAttribute("data-cname") + "?", "Their quote of " + b.getAttribute("data-ctotal") + " is marked as chosen and the request is finished. Nothing is sent to the suppliers until you email them.", "Choose", false).then(function (yes) {
          if (!yes) return;
          call("/api/team/rfqs/" + r.id + "/choose", "POST", { quote_id: +b.getAttribute("data-choose") }).then(function (d) {
            if (d.ok) { setDetail(d); R.msg = "Chosen. You can let the suppliers know below."; } else R.err = d.error || "That didn't work.";
            if (here("rfq")) drawDetail();
          });
        });
      });
    });
    Array.prototype.forEach.call(B.querySelectorAll("[data-rate]"), function (b) {
      b.addEventListener("click", function () { if (root.TFTeamSupExtras) root.TFTeamSupExtras.startRating(+b.getAttribute("data-rate"), r.id); X.go("card", +b.getAttribute("data-rate")); });
    });
    on("[data-unchoose]", function () {
      call("/api/team/rfqs/" + r.id + "/choose", "POST", { quote_id: null }).then(function (d) {
        if (d.ok) setDetail(d); else R.err = d.error || "That didn't work.";
        if (here("rfq")) drawDetail();
      });
    });
    var tell = function (ids, template) {
      var pick = {};
      X.openCompose(ids, pick, "rfq", { template: template, tender: r.title, profile: r.profile_id || "", backId: r.id });
    };
    on("#rqTellWin", function () {
      var w = (D.comparison || []).filter(function (x) { return x.quote.id === r.chosen_quote_id; })[0];
      if (w) tell([w.team_supplier_id], "award");
    });
    on("#rqTellOthers", function () {
      tell((D.comparison || []).filter(function (x) { return x.quote.id !== r.chosen_quote_id; }).map(function (x) { return x.team_supplier_id; }), "decline");
    });
    on("#rqCopyBid", function () {
      var text = D.bid ? D.bid.pricing + "\n\n" + D.bid.team : "", msg = B.querySelector("#rqCopyMsg");
      var done = function (ok) { if (msg) msg.textContent = ok ? "Copied. Paste it into the bid." : "Copy didn't work here: open \"The words that go in the bid\" and copy them by hand."; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      else done(false);
    });
    on("#rqLinkGo", function (e) {
      var sel = B.querySelector("#rqLinkT"), key = sel ? sel.value : "";
      if (!key) { if (sel) sel.focus(); return; }
      var t = ((R.list || {}).tenders || []).filter(function (x) { return x.key === key; })[0];
      e.currentTarget.disabled = true;
      call("/api/team/rfqs/" + r.id, "PATCH", { tender_key: key, tender_ref: t ? t.title : "" }).then(function (d) {
        if (d.ok) { setDetail(d); R.msg = "Linked. The chosen price now shows on that tender's bid page."; } else R.err = d.error || "It could not be linked.";
        if (here("rfq")) drawDetail();
      });
    });
    on("#rqManual", function () {
      var first = D.recipients.filter(function (x) { return !(x.quotes || []).length; })[0] || D.recipients[0] || (X.data().suppliers || [])[0] || {};
      R.manual = { supplier: first.team_supplier_id || first.id || "", total: "", currency: "GBP", vat: "excl", lead: "", valid: "", notes: "" };
      drawDetail();
    });
    on("#rqMCancel", function () { R.manual = null; drawDetail(); });
    on("#rqMSave", function (e) {
      var v = function (id) { return B.querySelector(id).value; };
      var M = R.manual;
      M.supplier = v("#rqMSup"); M.total = v("#rqMTotal"); M.currency = v("#rqMCur"); M.vat = v("#rqMVat"); M.lead = v("#rqMLead"); M.valid = v("#rqMValid"); M.notes = v("#rqMNotes");
      e.currentTarget.disabled = true;
      call("/api/team/rfqs/" + r.id + "/quotes", "POST", { supplier_id: M.supplier, total: M.total, currency: M.currency, vat: M.vat, lead_time: M.lead, validity_days: M.valid, notes: M.notes }).then(function (d) {
        if (d.ok) { setDetail(d); R.manual = null; R.msg = "Quote saved."; } else R.err = d.error || "The quote could not be saved.";
        if (here("rfq")) drawDetail();
      });
    });
  }

  // ── Send to suppliers ───────────────────────────────────────────────────────────────────────────────────────
  function drawSend() {
    var D = R.detail, B = body(), M = X.mail();
    if (!D || !D.rfq) { if (R.detailId) openDetail(R.detailId); else X.go("rfqs"); return; }
    var r = D.rfq, L = R.list || {};
    var S = R.send && R.send.rid === r.id ? R.send : (R.send = { pre: [], rid: r.id });
    if (!S.init) {
      S.init = true; S.q = ""; S.sel = {}; S.pick = {}; S.subject = L.default_subject || "Request for quote: {tender}"; S.message = L.default_message || "";
      S.first = {};
      (S.pre || []).forEach(function (id) { S.sel[id] = true; if (X.pickContact(X.sup(id)).contact) S.first[id] = 1; });
    }
    if (!M) X.loadMail();
    var asked = {}; D.recipients.forEach(function (x) { if (x.sent_at && !x.revoked) asked[x.team_supplier_id] = x; });
    var sups = (X.data().suppliers || []).filter(function (s) {
      if (!S.q) return true;
      var hay = [s.name, s.region].concat(s.trades || []).join(" ").toLowerCase();
      return S.q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    });
    sups.sort(function (x, y) { return (S.first[y.id] || 0) - (S.first[x.id] || 0); });   // the ones ticked before come first
    var chosen = Object.keys(S.sel).map(Number).filter(function (id) { return X.sup(id) && !asked[id]; });
    var targets = chosen.map(function (id) { var s = X.sup(id), p = X.pickContact(s, S.pick[id]); return { s: s, c: p.contact, why: p.why }; });
    var ok = targets.filter(function (t) { return t.c; });
    var canAsk = sups.filter(function (s) { return !asked[s.id] && X.pickContact(s, S.pick[s.id]).contact; });
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" id="rqSBack">← ' + esc(r.title) + "</button>" +
      '<div class="ts-head"><h3>Send to suppliers</h3></div>' + msgHtml();
    if (S.result) { B.innerHTML = h + sendResultHtml(S.result); wireSend(); return; }
    var accounts = M && M.accounts ? M.accounts.filter(function (a) { return a.verified; }) : [];
    h += '<div class="ts-grid"><div><div class="tm-card"><h3>Who to ask</h3>' +
      '<input class="tm-in" id="rqSQ" type="search" placeholder="Search name, trade or region" aria-label="Search suppliers" value="' + esc(S.q) + '" style="width:100%;box-sizing:border-box;margin:0 0 8px">' +
      (canAsk.length > 1 ? '<label class="tm-muted" style="display:flex;gap:8px;align-items:center;margin:0 0 8px"><input type="checkbox" id="rqSAll"' + (canAsk.every(function (s) { return S.sel[s.id]; }) ? " checked" : "") + "> <span>Select all (" + canAsk.length + ")</span></label>" : "") +
      '<div class="rq-pick">' + (sups.length ? sups.map(function (s) {
        var a = asked[s.id], p = X.pickContact(s, S.pick[s.id]);
        return "<label><input type=\"checkbox\" data-ss=\"" + s.id + '"' + (S.sel[s.id] && !a && p.contact ? " checked" : "") + (a || !p.contact ? " disabled" : "") + "><span><b>" + esc(s.name) + "</b>" +
          '<div class="ts-sub">' + esc(a ? "Already asked" : p.contact ? (p.contact.name ? p.contact.name + " <" + p.contact.email + ">" : p.contact.email) : "Can't be emailed: " + p.why) +
          ((s.trades || []).length ? " · " + esc(s.trades.slice(0, 3).join(", ")) : "") + "</div></span></label>";
      }).join("") : '<p class="tm-muted">No supplier matches.</p>') + "</div>" +
      '<p class="tm-muted" style="margin:8px 0 0">' + ok.length + " chosen.</p>" + cantMailHtml(chosen) + "</div></div>";
    // the message
    h += "<div>";
    if (!M) h += '<div class="tm-card tm-muted">Loading your email settings…</div>';
    else if (M.error) h += '<div class="tm-card tm-err">' + esc(M.error) + "</div>";
    else if (!M.available) h += '<div class="tm-card"><p class="tm-err">Sending email is not switched on for this server yet. Ask your administrator.</p></div>';
    else if (!accounts.length) {
      h += '<div class="tm-card"><h3>Set up your email account first</h3><p class="tm-muted">Requests go from your own mailbox, so suppliers\' questions come straight to you. You set it up once in Connections.</p>' +
        (root.TFConnections && root.TFConnections.open ? '<button type="button" class="tm-btn tm-btn--p" id="rqSConn">Open Connections</button>' : "") + "</div>";
    } else {
      var acc = accounts.filter(function (a) { return String(a.id) === String(S.account); })[0] || accounts[0];
      S.account = acc.id;
      h += '<div class="tm-card"><h3>Message</h3><div class="ts-form">' +
        '<label class="ts-wide">Send from<select class="tm-sel" id="rqSAcc">' + accounts.map(function (a) { return '<option value="' + a.id + '"' + (a.id === acc.id ? " selected" : "") + ">" + esc(a.from_email) + " (" + Math.max(0, a.daily_cap - a.sent_today) + " left today)</option>"; }).join("") + "</select></label>" +
        '<label class="ts-wide">Subject<input class="tm-in" id="rqSSub" maxlength="200" value="' + esc(S.subject) + '"></label>' +
        '<label class="ts-wide">Message<textarea id="rqSMsg" rows="12" maxlength="6000">' + esc(S.message) + "</textarea></label>" +
        '<p class="ts-wide tm-muted" style="margin:0">{link} is where each supplier\'s own private link goes (it is added at the end if you take it out). Also filled in: ' + X.MERGE_FIELDS.map(function (f) { return "{" + f + "}"; }).join(" ") + ". An opt-out line is added at the end.</p></div>" +
        '<div id="rqSPrev">' + sendPreviewHtml(ok, acc) + "</div></div>";
    }
    h += "</div></div>";
    B.innerHTML = h;
    wireSend(ok);
  }

  // The part of the send screen that changes as the message is typed: the missing-field warning, preview and button.
  function sendPreviewHtml(ok, acc) {
    var D = R.detail, r = D.rfq, S = R.send, M = X.mail() || {};
    var first = ok[0];
    var vals = first ? X.mergeValues(first.s, first.c, r.company, acc.from_name, r.title, longDate(r.deadline)) : {};
    var known = X.MERGE_FIELDS;
    var miss = first ? missingFields(S.subject, vals, known).concat(missingFields(S.message, vals, known)).filter(function (m, i, a) { return a.indexOf(m) === i; }) : [];
    var left = Math.max(0, (M.per_user_daily || 50) - (M.sent_today || 0));
    var now = Math.max(0, Math.min(left, acc.daily_cap - acc.sent_today));
    var empty = !D.documents.length && !(r.lines || []).length && !String(r.scope || "").trim();
    return (miss.length ? '<div class="tm-err" role="alert" style="margin-top:8px">Fill in ' + miss.map(function (m) { return X.FIELD_LABEL[m] || m; }).join(", ") + (miss.indexOf("deadline") >= 0 ? " (set a reply-by date on the request)" : "") + ", or take it out of the message.</div>" : "") +
      (first ? '<div class="ts-prev" style="margin-top:12px"><div class="ts-sub">Preview for ' + esc(first.s.name) + (ok.length > 1 ? " (each supplier gets its own names and link)" : "") + "</div><div><strong>Subject:</strong> " + esc(previewText(S.subject, vals)) + '</div><div class="ts-ebody">' + esc(previewText(S.message, vals)) + "</div></div>"
        : '<p class="tm-muted" style="margin-top:10px">Tick the suppliers to ask.</p>') +
      '<div class="tm-row" style="margin-top:12px"><button type="button" class="tm-btn tm-btn--p" id="rqSGo"' + (ok.length && !S.busy && !miss.length && !empty ? "" : " disabled") + ">" + (S.busy ? "Sending…" : "Send to " + ok.length + " supplier" + (ok.length === 1 ? "" : "s")) + "</button>" +
      '<span class="tm-muted">You can send ' + left + " more supplier email" + (left === 1 ? "" : "s") + " today.</span></div>" +
      (ok.length > now ? '<p class="tm-muted" style="margin:8px 0 0">' + (now ? "That is more than today's limit: the first " + now + " go now. Open this request tomorrow to send to the rest." : "Today's limit is used up. Open this request tomorrow to send it.") + "</p>" : "") +
      (empty ? '<p class="tm-err" style="margin-top:8px">Describe the work, add price lines or add documents before sending.</p>' : "");
  }

  function sendResultHtml(d) {
    var h = '<div class="tm-card">';
    if ((d.sent || []).length) h += '<div class="tm-ok" role="status">Sent to ' + d.sent.length + " supplier" + (d.sent.length === 1 ? "" : "s") + (d.from ? " from " + esc(d.from) : "") + ". Each has its own private link.</div>" +
      '<ul class="ts-rcpt">' + d.sent.map(function (x) { return "<li>" + esc(x.name) + ' <span class="tm-muted">' + esc(x.to) + "</span></li>"; }).join("") + "</ul>";
    if ((d.failed || []).length) h += '<div class="tm-err" role="alert">Not sent:</div><ul class="ts-rcpt">' + d.failed.map(function (x) { return "<li>" + esc(x.name) + ' <span class="tm-muted">' + esc(x.reason) + "</span></li>"; }).join("") + "</ul>";
    if ((d.skipped || []).length) h += '<p class="tm-muted" style="margin:10px 0 4px">Left out:</p><ul class="ts-rcpt">' + d.skipped.map(function (x) { return "<li>" + esc(x.name || "A supplier") + ' <span class="tm-muted">' + esc(x.reason) + "</span></li>"; }).join("") + "</ul>";
    (d.warnings || []).forEach(function (w) { h += '<p class="tm-muted">' + esc(w) + "</p>"; });
    return h + '<div class="tm-row" style="margin-top:12px"><button type="button" class="tm-btn tm-btn--p" id="rqSDone">See the request</button></div></div>';
  }

  function wireSend(ok) {
    var B = body(), S = R.send, r = R.detail.rfq;
    var backTo = function () { R.send = null; openDetail(r.id); };
    var n = B.querySelector("#rqSBack"); if (n) n.addEventListener("click", backTo);
    n = B.querySelector("#rqSDone"); if (n) n.addEventListener("click", backTo);
    n = B.querySelector("#rqSConn"); if (n) n.addEventListener("click", function (e) { root.TFConnections.open(e.currentTarget, "mail"); });
    var q = B.querySelector("#rqSQ");
    if (q) q.addEventListener("input", function () { S.q = q.value; var pos = q.selectionStart; drawSend(); var m = B.querySelector("#rqSQ"); if (m) { m.focus(); try { m.setSelectionRange(pos, pos); } catch (_) { /* search */ } } });
    Array.prototype.forEach.call(B.querySelectorAll("[data-ss]"), function (cb) {
      cb.addEventListener("change", function () { var id = +cb.getAttribute("data-ss"); if (cb.checked) S.sel[id] = true; else delete S.sel[id]; readSend(); drawSend(); var m = B.querySelector('[data-ss="' + id + '"]'); if (m) m.focus(); });
    });
    var all = B.querySelector("#rqSAll");
    if (all) all.addEventListener("change", function () {
      Array.prototype.forEach.call(B.querySelectorAll("[data-ss]"), function (cb) { var id = +cb.getAttribute("data-ss"); if (cb.disabled) return; if (all.checked) S.sel[id] = true; else delete S.sel[id]; });
      readSend(); drawSend(); var m = B.querySelector("#rqSAll"); if (m) m.focus();
    });
    var accSel = B.querySelector("#rqSAcc");
    if (accSel) accSel.addEventListener("change", function () { readSend(); drawSend(); });
    ["#rqSSub", "#rqSMsg"].forEach(function (sel) {
      var el = B.querySelector(sel);
      if (el) el.addEventListener("input", function () {
        readSend();
        var box = B.querySelector("#rqSPrev");
        var acc = ((X.mail() || {}).accounts || []).filter(function (a) { return String(a.id) === String(S.account); })[0];
        if (box && acc) { box.innerHTML = sendPreviewHtml(ok || [], acc); wireGoBtn(); }
      });
    });
    wireGoBtn();
    function wireGoBtn() {
    var go = B.querySelector("#rqSGo");
    if (go) go.addEventListener("click", function () {
      readSend();
      var list = ok || [];
      if (!list.length) return;
      var acc = ((X.mail() || {}).accounts || []).filter(function (a) { return String(a.id) === String(S.account); })[0];
      X.ask("Send the request to " + list.length + " supplier" + (list.length === 1 ? "" : "s") + "?", "Each gets its own email" + (acc ? " from " + acc.from_email : "") + " with a private link to the scope, the documents and a form for their price.", "Send", false).then(function (yes) {
        if (!yes) return;
        S.busy = true; drawSend();
        X.sendInParts(list, (R.list && R.list.limits && R.list.limits.max_bulk) || 25, function (part) {
          return call("/api/team/rfqs/" + r.id + "/send", "POST", {
            account_id: S.account, subject: S.subject, message: S.message,
            recipients: part.map(function (t) { return { supplier_id: t.s.id, contact_id: t.c.id }; })
          });
        }).then(function (d) {
          S.busy = false;
          if (d.rfq) setDetail(d);
          if (!d.sent && !d.failed) { R.err = d.error || "The request could not be sent."; }
          else { S.result = d; (d.sent || []).forEach(function (x) { X.unselect(x.supplier_id); }); }
          X.loadMail(true);
          if (here("rfqsend")) drawSend();
        });
      });
    });
    }
  }
  function readSend() {
    var B = body(), S = R.send, v = function (id) { var n = B.querySelector(id); return n ? n.value : null; };
    if (v("#rqSAcc") !== null) S.account = v("#rqSAcc");
    if (v("#rqSSub") !== null) S.subject = v("#rqSSub");
    if (v("#rqSMsg") !== null) S.message = v("#rqSMsg");
  }

  function reset() { R.list = null; R.listBusy = false; R.detail = null; R.detailId = null; R.edit = null; R.send = null; R.remind = null; R.manual = null; R.forKey = ""; R.tf = { q: "", company: "" }; }

  // Phase 4: Team Tasks opens a request before the Suppliers tab draws (team-suppliers.js openRfq)
  function focus(id) { if (R.detailId !== id) R.detail = null; R.detailId = id; R.remind = null; R.manual = null; }

  root.TFTeamRfq = { draw: draw, start: start, open: function (ctx, id) { X = ctx; openDetail(id); }, focus: focus, reset: reset, subnav: subnav, forBar: forBar, _api: api };
})(typeof window !== "undefined" ? window : globalThis);
