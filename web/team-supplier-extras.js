/* Team › Suppliers extras (phase 4): job ratings, past public contracts, replies read from the person's mailbox into
   the timeline, and an AI call through Outreach. Drawn into team-suppliers.js through its ctx(); the pure helpers are
   exported for Node. */
(function (root) {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // The member's own name when they set one, else their login (live test 23 Dec)
  function who(u) { return root.TFTeam && root.TFTeam.who ? root.TFTeam.who(u) : (u || ""); }
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dayText(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? +m[3] + " " + MONTHS[+m[2] - 1] + " " + m[1] : ""; }

  var CRITERIA = [["quality", "Quality of work"], ["price", "Price and value"], ["timing", "On time"], ["comms", "Communication"]];

  function oneDp(n) { return (Math.round(n * 10) / 10).toFixed(1); }

  // "★ 4.3 · 3 jobs" for the list, the card heading and the quote comparison; "" with no ratings.
  function ratingChip(sum, long) {
    if (!sum || !sum.count || sum.avg == null) return "";
    var jobs = sum.count + " job" + (sum.count === 1 ? "" : "s");
    var cls = sum.avg >= 4 ? "sx-good" : sum.avg >= 3 ? "sx-mid" : "sx-low";
    var title = "Average job rating " + oneDp(sum.avg) + " out of 5 from " + jobs +
      (sum.would_use || sum.would_not ? "; " + sum.would_use + " would use again, " + sum.would_not + " would not" : "");
    return '<span class="ts-chip ' + cls + '" title="' + esc(title) + '">★ ' + oneDp(sum.avg) + (long ? " from " + jobs : " · " + jobs) + "</span>";
  }

  // £1.2m, £340k, £12,300; "" when unknown.
  function money(v, currency) {
    if (v == null || isNaN(+v)) return "";
    var sym = (currency || "GBP") === "EUR" ? "€" : (currency || "GBP") === "GBP" ? "£" : (currency + " ");
    v = +v;
    if (v >= 1e9) return sym + oneDp(v / 1e9).replace(/\.0$/, "") + "bn";
    if (v >= 1e6) return sym + oneDp(v / 1e6).replace(/\.0$/, "") + "m";
    if (v >= 1e4) return sym + Math.round(v / 1e3) + "k";
    return sym + Math.round(v).toLocaleString("en-GB");
  }

  // The line above the list of awards.
  function awardsSummary(d) {
    if (!d) return "";
    if (!d.matched_by) return "Add their Companies House number (or link them from Supplier intelligence) to look up public contracts they have won.";
    if (!d.count) return "No public contract awards found" + (d.matched_by === "name" ? " under this exact name." : ".");
    return d.count + " public contract" + (d.count === 1 ? "" : "s") + " won from " + d.buyers + " buyer" + (d.buyers === 1 ? "" : "s") +
      (d.total_value ? ", " + money(d.total_value) + " in total" : "") + (d.latest ? ". Latest " + dayText(d.latest) : "") + ".";
  }

  // What the rating form sends, from plain field values.
  function ratingFields(v) {
    v = v || {};
    var out = { rfq_id: v.rfq_id ? +v.rfq_id : null, job: String(v.job || "").trim(), comment: String(v.comment || "").trim(),
                would_use: v.would_use === "yes" || v.would_use === true ? true : v.would_use === "no" || v.would_use === false ? false : null };
    CRITERIA.forEach(function (c) { var n = +v[c[0]]; out[c[0]] = n >= 1 && n <= 5 ? n : null; });
    return out;
  }
  function ratingProblem(f) {
    if (!f.rfq_id && !f.job) return "Say which job this was.";
    if (!CRITERIA.some(function (c) { return f[c[0]]; })) return "Give at least one score from 1 to 5.";
    return "";
  }

  // The AI call form's checks before sending (the server checks all of them again).
  function callProblem(f) {
    if (!f.contact_id) return "Choose who to call.";
    if (!String(f.goal || "").trim()) return "Say what the call is for.";
    if (String(f.goal).length > 400) return "The goal is too long (the limit is 400 characters).";
    if ((f.questions || []).length > 8) return "Ask at most 8 questions.";
    if (!f.business_line) return "Confirm that this is the supplier's business line, not a person's own phone.";
    if (!f.tps_checked) return "Confirm that you have checked the number against the TPS / CTPS.";
    return "";
  }
  function landlineLike(num) {
    var raw = String(num || "").trim(), d = raw.replace(/\D/g, "");
    if (d.indexOf("00") === 0) d = d.slice(2);
    else if (raw.charAt(0) !== "+") return /^0[123]\d{8,9}$/.test(d);
    if (d.indexOf("44") !== 0) return false;
    d = d.slice(2);
    if (d.charAt(0) === "0") d = d.slice(1);        // "+44 (0)20 ..."
    return /^[123]\d{8,9}$/.test(d);
  }

  var api = { esc: esc, ratingChip: ratingChip, money: money, awardsSummary: awardsSummary, ratingFields: ratingFields,
              ratingProblem: ratingProblem, callProblem: callProblem, landlineLike: landlineLike, CRITERIA: CRITERIA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TFTeamSupExtras = api;
  if (typeof document === "undefined") return;

  // ── Browser ──────────────────────────────────────────────────────────────────────────────────────────────────
  var R = {};      // supplier id -> ratings { busy, data, err, msg, edit: null | "new" | id, draft }
  var A = {};      // supplier id -> past awards { busy, data, err }
  var H = { busy: false, msg: "", err: "", forSid: null, call: null, autoDone: false, last: null };
  // Called by team-suppliers.js when another button on the card is pressed, so an old "Rating saved." does not come back.
  api.clearMessages = function () { Object.keys(R).forEach(function (k) { R[k].msg = ""; R[k].err = ""; }); H.msg = ""; H.err = ""; };

  function css() {
    if (document.getElementById("sxStyle")) return;
    var st = document.createElement("style");
    st.id = "sxStyle";
    st.textContent =
      ".sx-good{background:#dcfce7!important;color:#166534!important}.sx-mid{background:#fef3c7!important;color:#92400e!important}.sx-low{background:#fee2e2!important;color:#991b1b!important}" +
      ".sx-list{list-style:none;margin:0 0 10px;padding:0}.sx-item{border-top:1px solid var(--line,#e2e8f0);padding:9px 0}.sx-item:first-child{border-top:0}" +
      ".sx-head{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.sx-sp{flex:1}.sx-meta{font-size:12.5px;color:var(--muted,#64748b);margin-top:2px}" +
      ".sx-scores{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;margin:4px 0}.sx-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px 12px;margin:8px 0}" +
      ".sx-form label{display:flex;flex-direction:column;gap:4px;font-size:13px}.sx-form .sx-wide{grid-column:1/-1}.sx-form .sx-check{flex-direction:row;align-items:flex-start;gap:6px}" +
      ".sx-panel{border:1px solid var(--line,#e2e8f0);border-radius:8px;padding:10px 12px;margin:0 0 10px}";
    document.head.appendChild(st);
  }
  css();

  function redrawCard(X, id, sid, html, wire) {
    if (!X.stillHere() || X.view() !== "card" || X.openId() !== sid) return;
    var box = X.body().querySelector("#" + id), s = X.sup(sid);
    if (!box || !s) return;
    box.outerHTML = html(X, s);
    wire(X, s);
  }

  // ── job ratings ────────────────────────────────────────────────────────────────────────────────────────────────
  function loadRatings(X, sid, force) {
    var st = R[sid];
    if (st && (st.busy || (st.data && !force))) return;
    R[sid] = { busy: true, data: st && st.data, err: "", msg: (st && st.msg) || "", edit: st ? st.edit : null, draft: st ? st.draft : null };
    X.call("/api/team/suppliers/" + sid + "/ratings").then(function (r) {
      var cur = R[sid]; cur.busy = false;
      if (r.ok) cur.data = r; else cur.err = r.error || "The ratings could not load.";
      redrawRatings(X, sid);
    });
  }
  function redrawRatings(X, sid) { redrawCard(X, "tsRate", sid, ratingsHtml, wireRatings); }

  function scoresHtml(r) {
    return '<div class="sx-scores">' + CRITERIA.filter(function (c) { return r[c[0]]; }).map(function (c) {
      return "<span>" + esc(c[1]) + ' <strong>' + r[c[0]] + "</strong>/5</span>";
    }).join("") + (r.would_use === true ? "<span>Would use again</span>" : r.would_use === false ? "<span>Would not use again</span>" : "") + "</div>";
  }

  function ratingFormHtml(st, v) {
    v = v || {};
    var jobs = (st.data && st.data.jobs) || [];
    var other = !v.rfq_id;
    var sel = function (key) {
      return '<select class="tm-sel" id="sxS_' + key + '"><option value="">–</option>' + [5, 4, 3, 2, 1].map(function (n) {
        return '<option value="' + n + '"' + (+v[key] === n ? " selected" : "") + ">" + n + (n === 5 ? " (excellent)" : n === 1 ? " (poor)" : "") + "</option>";
      }).join("") + "</select>";
    };
    return '<div class="sx-form" id="sxForm">' +
      '<label class="sx-wide">Which job<select class="tm-sel" id="sxJobSel"><option value="">Another job (type it below)</option>' + jobs.map(function (j) {
        return '<option value="' + j.id + '"' + (String(v.rfq_id) === String(j.id) ? " selected" : "") + ">" + esc(j.title) + (j.chosen ? " (their quote was chosen)" : "") + "</option>";
      }).join("") + "</select></label>" +
      '<label class="sx-wide" id="sxJobWrap"' + (other ? "" : " hidden") + '>Job<input class="tm-in" id="sxJob" maxlength="200" value="' + esc(v.job || "") + '" placeholder="e.g. Scaffolding at Riverside School, Oct 2026"></label>' +
      CRITERIA.map(function (c) { return "<label>" + esc(c[1]) + sel(c[0]) + "</label>"; }).join("") +
      '<label>Would you use them again?<select class="tm-sel" id="sxWould"><option value="">Not said</option><option value="yes"' + (v.would_use === true ? " selected" : "") + '>Yes</option><option value="no"' + (v.would_use === false ? " selected" : "") + ">No</option></select></label>" +
      '<label class="sx-wide">Comment (optional, the whole team sees it)<textarea class="tm-in" id="sxComment" rows="3" maxlength="1000">' + esc(v.comment || "") + "</textarea></label>" +
      '<div class="tm-row sx-wide"><button type="button" class="tm-btn tm-btn--p" id="sxSave">' + (st.edit === "new" ? "Save rating" : "Save changes") + '</button><button type="button" class="tm-btn" id="sxCancel">Cancel</button></div></div>';
  }

  function ratingsHtml(X, s) {
    var st = R[s.id];
    if (!st || (!st.data && !st.busy && !st.err)) { setTimeout(function () { loadRatings(X, s.id); }, 0); st = { busy: true }; }
    var d = st.data || {}, rows = d.ratings || [], sum = d.summary, me = X.me ? X.me() : "";
    var h = '<div class="tm-card" id="tsRate"><h3>Job ratings' + (rows.length ? " (" + rows.length + ")" : "") + "</h3>" +
      (st.err ? '<p class="tm-err" role="alert">' + esc(st.err) + "</p>" : "") + (st.msg ? '<p class="tm-ok" role="status">' + esc(st.msg) + "</p>" : "");
    if (st.busy && !st.data) return h + '<p class="tm-muted">Loading…</p></div>';
    if (sum && sum.count) {
      h += '<p style="margin:0 0 4px">' + ratingChip(sum, true) + (sum.would_use || sum.would_not ? ' <span class="tm-muted">' + sum.would_use + " would use again" + (sum.would_not ? ", " + sum.would_not + " would not" : "") + "</span>" : "") + "</p>" +
        scoresHtml(sum);
    }
    if (rows.length) {
      h += '<ul class="sx-list">' + rows.map(function (r) {
        if (st.edit === r.id) return '<li class="sx-item">' + ratingFormHtml(st, st.draft || r) + "</li>";
        var mine = r.by_user === me, canDel = X.can("contact") && (mine || X.can("manage"));
        return '<li class="sx-item"><div class="sx-head"><strong>' + esc(r.rfq_title || r.job || "A job") + "</strong>" +
          (r.overall != null ? ' <span class="ts-chip">★ ' + oneDp(r.overall) + "</span>" : "") + '<span class="sx-sp"></span>' +
          (mine && X.can("contact") ? '<button type="button" class="tm-btn tm-btn--link" data-sxedit="' + r.id + '">Change</button>' : "") +
          (canDel ? '<button type="button" class="tm-btn tm-btn--link" data-sxdel="' + r.id + '">Remove</button>' : "") + "</div>" +
          scoresHtml(r) + (r.comment ? '<div class="ts-ebody">' + esc(r.comment) + "</div>" : "") +
          '<div class="sx-meta">' + esc(who(r.by_user)) + " · " + esc(dayText(r.created_at)) + "</div></li>";
      }).join("") + "</ul>";
    } else if (st.edit !== "new") {
      h += '<p class="tm-muted" style="margin-top:0">No ratings yet. After a job, rate the quality, price, timeliness and communication so the team knows who to use next time.</p>';
    }
    if (X.can("contact")) h += st.edit === "new" ? ratingFormHtml(st, st.draft || { rfq_id: ((d.jobs || []).filter(function (j) { return j.chosen; })[0] || {}).id }) : '<button type="button" class="tm-btn" id="sxNew">+ Rate a job</button>';
    return h + "</div>";
  }

  function readRating(box) {
    var v = function (id) { var el = box.querySelector("#" + id); return el ? el.value : ""; };
    var f = { rfq_id: v("sxJobSel"), job: v("sxJob"), would_use: v("sxWould"), comment: v("sxComment") };
    CRITERIA.forEach(function (c) { f[c[0]] = v("sxS_" + c[0]); });
    return ratingFields(f);
  }

  function wireRatings(X, s) {
    var box = X.body().querySelector("#tsRate");
    if (!box) return;
    var st = R[s.id] || {};
    var nw = box.querySelector("#sxNew");
    if (nw) nw.addEventListener("click", function () { st.edit = "new"; st.draft = null; st.msg = ""; st.err = ""; redrawRatings(X, s.id); var n = X.body().querySelector("#sxJobSel"); if (n) n.focus(); });
    Array.prototype.forEach.call(box.querySelectorAll("[data-sxedit]"), function (b) {
      b.addEventListener("click", function () { st.edit = +b.getAttribute("data-sxedit"); st.draft = null; st.msg = ""; st.err = ""; redrawRatings(X, s.id); });
    });
    var js = box.querySelector("#sxJobSel");
    if (js) js.addEventListener("change", function () { var w = box.querySelector("#sxJobWrap"); if (w) w.hidden = !!js.value; });
    var cancel = box.querySelector("#sxCancel");
    if (cancel) cancel.addEventListener("click", function () { st.edit = null; st.draft = null; st.err = ""; redrawRatings(X, s.id); });
    var save = box.querySelector("#sxSave");
    if (save) save.addEventListener("click", function () {
      var f = readRating(box), why = ratingProblem(f);
      if (f.rfq_id) f.job = "";
      st.draft = f;
      if (why) { st.err = why; st.msg = ""; redrawRatings(X, s.id); return; }
      save.disabled = true;
      var isNew = st.edit === "new";
      X.call("/api/team/suppliers/" + s.id + "/ratings" + (isNew ? "" : "/" + st.edit), isNew ? "POST" : "PATCH", f).then(function (r) {
        if (!r.ok) { st.err = r.error || "The rating could not be saved."; st.msg = ""; redrawRatings(X, s.id); return; }
        st.data = r; st.edit = null; st.draft = null; st.err = ""; st.msg = isNew ? "Rating saved." : "Rating changed.";
        if (r.supplier && X.replaceSup) X.replaceSup(r.supplier);
        redrawRatings(X, s.id);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-sxdel]"), function (b) {
      b.addEventListener("click", function () {
        var id = +b.getAttribute("data-sxdel");
        X.ask("Remove this rating?", "It is removed from " + s.name + " for everyone in the team.", "Remove", true).then(function (yes) {
          if (!yes) return;
          X.call("/api/team/suppliers/" + s.id + "/ratings/" + id, "DELETE").then(function (r) {
            if (!r.ok) { st.err = r.error || "The rating could not be removed."; redrawRatings(X, s.id); return; }
            st.data = r; st.msg = "Rating removed."; st.err = "";
            if (r.supplier && X.replaceSup) X.replaceSup(r.supplier);
            redrawRatings(X, s.id);
          });
        });
      });
    });
  }

  // ── past public contracts ───────────────────────────────────────────────────────────────────────────────────────
  function loadAwards(X, sid) {
    if (A[sid] && (A[sid].busy || A[sid].data)) return;
    A[sid] = { busy: true };
    X.call("/api/team/suppliers/" + sid + "/awards").then(function (r) {
      A[sid] = r.ok ? { data: r } : { err: r.error || "Past contracts could not be looked up." };
      redrawCard(X, "tsAwards", sid, awardsHtml, function () {});
    });
  }

  function awardsHtml(X, s) {
    var st = A[s.id];
    if (!st) { setTimeout(function () { loadAwards(X, s.id); }, 0); st = { busy: true }; }
    var h = '<div class="tm-card" id="tsAwards"><h3>Past public contracts</h3>';
    if (st.busy) return h + '<p class="tm-muted">Looking up public contract awards…</p></div>';
    if (st.err) return h + '<p class="tm-err">' + esc(st.err) + "</p></div>";
    var d = st.data;
    h += '<p style="margin:0 0 8px">' + esc(awardsSummary(d)) + "</p>";
    if (d.matched_by === "name" && d.count) h += '<p class="tm-muted" style="margin:0 0 8px">Matched by name only, so check these are the same company. Adding their Companies House number makes the match exact.</p>';
    if (d.awards && d.awards.length) {
      h += '<ul class="sx-list">' + d.awards.map(function (a) {
        var title = a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener noreferrer">' + esc(a.title) + "</a>" : esc(a.title);
        return '<li class="sx-item"><div><strong>' + title + "</strong></div><div class=\"sx-meta\">" +
          esc([a.buyer, money(a.value, a.currency), dayText(a.date)].filter(Boolean).join(" · ")) + "</div></li>";
      }).join("") + "</ul>";
      if (d.count > d.awards.length) h += '<p class="tm-muted" style="margin:0">Showing the latest ' + d.awards.length + " of " + d.count + ".</p>";
    }
    return h + "</div>";
  }

  // ── replies and the AI call, inside the contact history card ─────────────────────────────────────────────────────
  function callable(s) {
    return (s.contacts || []).filter(function (c) { return c.phone && !c.do_not_contact; });
  }

  function historyButtons(X, s) {
    if (!X.can("contact")) return "";
    var h = '<button type="button" class="tm-btn" id="sxReplies"' + (H.busy ? " disabled aria-busy=\"true\"" : "") + ">" + (H.busy ? "Checking for replies…" : "Check for replies") + "</button>";
    if (s.status !== "blocked" && callable(s).length && !(H.call && H.call.sid === s.id)) h += '<button type="button" class="tm-btn" id="sxCall">AI call</button>';
    return h;
  }

  function lastText(last) {
    if (!last || !last.at) return "";
    var t = new Date(String(last.at).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(last.at) ? "" : "Z"));
    var mins = Math.round((Date.now() - t.getTime()) / 60000);
    return "Replies last checked " + (isNaN(mins) ? "" : mins < 1 ? "just now" : mins < 60 ? mins + " min ago" : mins < 1440 ? Math.round(mins / 60) + " h ago" : dayText(last.at)) + ".";
  }

  function callFormHtml(s) {
    var C = H.call, cs = callable(s);
    return '<div class="sx-panel" id="sxCallBox"><strong>AI call through Outreach</strong>' +
      '<p class="tm-muted" style="margin:4px 0 0">Outreach\'s AI phones the supplier from your Outreach number, for example to chase a quote. Only UK office landlines (01, 02, 03) can be called, one call per click. You can follow the call in Growth Studio › Calls.</p>' +
      (C.err ? '<p class="tm-err" role="alert">' + esc(C.err) + "</p>" : "") +
      '<div class="sx-form">' +
      '<label class="sx-wide">Call<select class="tm-sel" id="sxCallWho">' + cs.map(function (c) {
        return '<option value="' + c.id + '"' + (String(C.contact_id) === String(c.id) ? " selected" : "") + ">" + esc((c.name || c.role || "Office") + " · " + c.phone) + (landlineLike(c.phone) ? "" : " (not a landline)") + "</option>";
      }).join("") + "</select></label>" +
      '<label class="sx-wide">What the call is for<textarea class="tm-in" id="sxCallGoal" rows="3" maxlength="400">' + esc(C.goal) + "</textarea></label>" +
      '<label class="sx-wide">Questions to ask (optional, one per line, up to 8)<textarea class="tm-in" id="sxCallQs" rows="3">' + esc((C.questions || []).join("\n")) + "</textarea></label>" +
      '<label class="sx-wide sx-check"><input type="checkbox" id="sxCallBiz"' + (C.business_line ? " checked" : "") + "> This is the supplier's business line, not a person's own phone.</label>" +
      '<label class="sx-wide sx-check"><input type="checkbox" id="sxCallTps"' + (C.tps_checked ? " checked" : "") + "> I have checked this number against the TPS / CTPS.</label>" +
      '<div class="tm-row sx-wide"><button type="button" class="tm-btn tm-btn--p" id="sxCallGo"' + (C.busy ? " disabled aria-busy=\"true\"" : "") + ">" + (C.busy ? "Calling…" : "Call now") + '</button><button type="button" class="tm-btn" id="sxCallCancel">Cancel</button></div></div></div>';
  }

  function historyPanel(X, s) {
    var h = "";
    if (H.forSid === s.id || H.forSid === "all") {
      if (H.err) h += '<p class="tm-err" role="alert">' + esc(H.err) + "</p>";
      if (H.msg) h += '<p class="tm-ok" role="status">' + esc(H.msg) + "</p>";
    }
    if (X.can("contact") && H.last && !H.busy) h += '<p class="tm-muted" style="margin:0 0 8px;font-size:12.5px">' + esc(lastText(H.last)) + "</p>";
    if (H.call && H.call.sid === s.id) h += callFormHtml(s);
    return h;
  }

  function readCall(X) {
    var b = X.body(), v = function (id) { var el = b.querySelector("#" + id); return el ? el : null; };
    var C = H.call;
    if (v("sxCallWho")) C.contact_id = +v("sxCallWho").value;
    if (v("sxCallGoal")) C.goal = v("sxCallGoal").value;
    if (v("sxCallQs")) C.questions = v("sxCallQs").value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
    if (v("sxCallBiz")) C.business_line = v("sxCallBiz").checked;
    if (v("sxCallTps")) C.tps_checked = v("sxCallTps").checked;
    return C;
  }

  function attempt() {
    var a = "";
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    for (var i = 0; i < 24; i++) a += chars.charAt(Math.floor(Math.random() * chars.length));
    return a;
  }

  function checkReplies(X, sid, auto) {
    if (H.busy) return;
    H.busy = true; H.err = ""; H.msg = ""; H.forSid = sid || "all";
    if (sid) X.redrawHistory(sid);
    X.call("/api/team/suppliers/replies/check", "POST", { auto: !!auto }).then(function (r) {
      H.busy = false;
      if (r.last) H.last = r.last;
      if (!r.ok) { if (!auto) H.err = r.error || "Replies could not be checked."; }
      else if (r.available === false) { if (!auto) H.err = "Reading replies needs email sending switched on for this server."; }
      else if (!r.skipped) {
        var errs = (r.errors || []).join(" ");
        if (!auto) {
          H.msg = r.checked ? (r.found ? r.found + " new repl" + (r.found === 1 ? "y" : "ies") + " added to the timeline." : "No new replies.") :
            "There are no supplier emails you sent from TenderFlow in the last 60 days to look for replies to.";
          H.err = errs;
        } else if (r.found) {
          H.msg = r.found + " new supplier repl" + (r.found === 1 ? "y" : "ies") + " found in your mailbox."; H.forSid = "all";
        }
        if (r.found) X.reloadAll((r.suppliers || []));
      }
      var open = X.openId();
      if (open && X.view() === "card") X.redrawHistory(open);
    });
  }

  function wireHistory(X, s) {
    var b = X.body();
    var rb = b.querySelector("#sxReplies");
    if (rb) rb.addEventListener("click", function () { checkReplies(X, s.id, false); });
    var cb = b.querySelector("#sxCall");
    if (cb) cb.addEventListener("click", function () {
      var first = callable(s).filter(function (c) { return landlineLike(c.phone); })[0] || callable(s)[0];
      H.call = { sid: s.id, contact_id: first ? first.id : null, goal: "Ask " + s.name + " for an update on our quote request and when we can expect their price.",
                 questions: [], business_line: false, tps_checked: false, busy: false, err: "" };
      X.redrawHistory(s.id);
      var g = X.body().querySelector("#sxCallGoal"); if (g) g.focus();
    });
    var cancel = b.querySelector("#sxCallCancel");
    if (cancel) cancel.addEventListener("click", function () { H.call = null; X.redrawHistory(s.id); });
    var go = b.querySelector("#sxCallGo");
    if (go) go.addEventListener("click", function () {
      var C = readCall(X), why = callProblem(C);
      if (why) { C.err = why; X.redrawHistory(s.id); return; }
      var c = callable(s).filter(function (x) { return x.id === C.contact_id; })[0] || {};
      X.ask("Call " + s.name + " now?", "Outreach's AI phones " + (c.name || "the office") + " on " + (c.phone || "this number") + " straight away. The call is logged on the timeline.", "Call now", false).then(function (yes) {
        if (!yes) return;
        C.busy = true; C.err = ""; X.redrawHistory(s.id);
        X.call("/api/team/suppliers/" + s.id + "/ai-call", "POST", { contact_id: C.contact_id, goal: C.goal, questions: C.questions,
          business_line: C.business_line, tps_checked: C.tps_checked, confirm: true, attempt: attempt() }).then(function (r) {
          C.busy = false;
          if (!r.ok) { C.err = r.error || "The call could not be made."; X.redrawHistory(s.id); return; }
          H.call = null;
          X.setActivity(s, r, "The AI is calling " + s.name + (r.mode === "test" ? " (test mode: no real call is made)" : "") + ". Follow it in Growth Studio › Calls.");
        });
      });
    });
  }

  function autoCheck(X) {
    if (H.autoDone || !X.can("contact")) return;
    H.autoDone = true;
    X.call("/api/team/suppliers/replies").then(function (r) {
      if (r && r.ok) H.last = r.last;
      if (r && r.ok && r.available) checkReplies(X, null, true);
    });
  }

  api.ratingsHtml = ratingsHtml;
  api.wireRatings = wireRatings;
  api.awardsHtml = awardsHtml;
  api.historyButtons = historyButtons;
  api.historyPanel = historyPanel;
  api.wireHistory = wireHistory;
  api.autoCheck = autoCheck;
  var startWith = null;   // {sid, rfq_id}: "Rate this job" in a quote request opens the card with the form ready
  api.startRating = function (sid, rfqId) { startWith = { sid: sid, rfq_id: rfqId }; };
  api.forget = function (sid) {
    delete R[sid]; delete A[sid];
    if (H.call && H.call.sid !== sid) H.call = null;
    if (H.forSid !== sid) { H.msg = ""; H.err = ""; }
    if (startWith && startWith.sid === sid) { R[sid] = { edit: "new", draft: { rfq_id: startWith.rfq_id } }; startWith = null; }
  };
})(typeof window !== "undefined" ? window : globalThis);
