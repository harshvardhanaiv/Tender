/* Team › Suppliers (supplier contacts plan, phases 1 and 2, 21 Dec 2026).
   The team's shared list of suppliers and subcontractors: details, the bidding companies each one serves, a status,
   a rating, notes and the people to contact. Phase 2: emails from the person's own mailbox (one or many suppliers,
   templates with {fields}), call / WhatsApp / LinkedIn links that open a log form, the contact history on each card and
   follow-up dates that become Team tasks (/api/team/suppliers/email, /mail-setup, /<id>/activity).
   Phase 3: the "Quote requests" views (rfqs, rfq, rfqedit, rfqsend) are drawn by team-rfq.js through ctx().
   Talks to /api/team/suppliers*, and to /api/suppliers/search and /api/suppliers/<id>/contacts/enrich for
   "Add from Supplier intelligence" and "Find contact details". Drawn inside the Team panel by team.js. */
(function (root) {
  "use strict";

  var STATUS_LABEL = { "new": "New", approved: "Approved", preferred: "Preferred", blocked: "Blocked" };

  // ── Pure helpers (tested in Node) ───────────────────────────────────────────────────────────────────────────
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // The member's own name when they set one, else their login (live test 23 Dec)
  function who(u) { return root.TFTeam && root.TFTeam.who ? root.TFTeam.who(u) : (u || ""); }

  function digits(num) { return String(num || "").replace(/\D/g, ""); }

  // A WhatsApp link for a number. A UK number written 07… / 01… becomes 44…; one starting + or 00 keeps its code.
  function waLink(num) {
    var raw = String(num || "").trim(), d = digits(raw);
    if (!d) return "";
    if (raw.charAt(0) === "+") { /* already international */ }
    else if (d.indexOf("00") === 0) d = d.slice(2);
    else if (d.charAt(0) === "0") d = "44" + d.slice(1);
    return d.length >= 8 && d.length <= 15 ? "https://wa.me/" + d : "";
  }

  function telLink(num) {
    var raw = String(num || "").trim(), d = digits(raw);
    return d.length >= 7 ? "tel:" + (raw.charAt(0) === "+" ? "+" : "") + d : "";
  }

  function mainContact(s) {
    var cs = (s && s.contacts) || [];
    for (var i = 0; i < cs.length; i++) if (cs[i].is_primary) return cs[i];
    return cs[0] || null;
  }

  function reachable(c) { return !!(c && !c.do_not_contact && (c.email || c.phone || c.mobile || c.linkedin)); }

  // The list as filtered by the toolbar: f = {q, status, profile, reach, trade}
  function filterSuppliers(list, f) {
    f = f || {};
    var q = String(f.q || "").trim().toLowerCase();
    return (list || []).filter(function (s) {
      if (f.status && s.status !== f.status) return false;
      if (f.profile && !(s.profiles || []).some(function (p) { return String(p.id) === String(f.profile); })) return false;
      if (f.trade && !(s.trades || []).some(function (t) { return t.toLowerCase() === String(f.trade).toLowerCase(); })) return false;
      if (f.reach === "email" && !(s.contacts || []).some(function (c) { return c.email && !c.do_not_contact; })) return false;
      if (f.reach === "phone" && !(s.contacts || []).some(function (c) { return (c.phone || c.mobile) && !c.do_not_contact; })) return false;
      if (f.reach === "none" && (s.contacts || []).some(reachable)) return false;
      if (!q) return true;
      var hay = [s.name, s.company_number, s.region, s.address, s.notes, (s.trades || []).join(" "), (s.tags || []).join(" ")]
        .concat((s.profiles || []).map(function (p) { return p.name; }))
        .concat((s.contacts || []).map(function (c) { return [c.name, c.role, c.email, c.phone, c.mobile].join(" "); }))
        .join(" ").toLowerCase();
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }

  function allTrades(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (s) { (s.trades || []).forEach(function (t) { var k = t.toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(t); } }); });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  function splitList(text) {
    return String(text || "").split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function stars(n) { n = +n || 0; return n ? new Array(n + 1).join("★") + new Array(6 - n).join("☆") : ""; }

  // Suggested suppliers: the request key (company + the words, "" = the profile's own words) and the one-line reason.
  function suggestKey(pid, words) { return String(pid || "") + "|" + (words && words.length ? words.join(",") : ""); }
  function suggestReason(r) {
    var n = +r.awards || 0;
    return "Won " + n + " public contract" + (n === 1 ? "" : "s") + ((r.matched || []).length ? " matching " + r.matched.join(", ") : "");
  }
  function addWord(words, raw) {
    var w = String(raw || "").toLowerCase().replace(/[^a-z0-9 &-]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
    var list = (words || []).slice();
    if (w.length >= 3 && list.indexOf(w) < 0 && list.length < 6) list.push(w);
    return list;
  }

  // ── Phase 2: contacting suppliers (pure; the server does the same for what it sends) ───────────────────────────
  var MERGE_FIELDS = ["first_name", "contact_name", "supplier", "company", "my_name", "tender", "deadline"];
  var FIELD_LABEL = { first_name: "the contact's first name", contact_name: "the contact's name", supplier: "the supplier",
                      company: "your company", my_name: "your name", tender: "the tender", deadline: "the reply-by date" };
  var KIND_LABEL = { email: "Email", call: "Call", whatsapp: "WhatsApp", linkedin: "LinkedIn", meeting: "Meeting", note: "Note", quote: "Quote" };
  var OUTCOME_LABEL = { answered: "Answered", voicemail: "Left a voicemail", no_answer: "No answer", wrong_number: "Wrong number" };

  function firstName(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "";
    if (/^(mr|mrs|ms|miss|dr|prof|sir)\.?$/i.test(parts[0]) && parts.length > 1) return parts.length === 2 ? parts.join(" ") : parts[0] + " " + parts[parts.length - 1];
    return parts[0];
  }
  function mergeValues(s, c, company, myName, tender, deadline) {
    c = c || {};
    return { first_name: firstName(c.name) || "there", contact_name: c.name || (s && s.name) || "", supplier: (s && s.name) || "",
             company: company || "", my_name: myName || company || "", tender: tender || "", deadline: deadline || "" };
  }
  // {field}s filled in; `missing` lists the known fields used that have no value (unknown {words} are left as they are)
  function fillTemplate(text, vals) {
    var missing = [];
    var out = String(text || "").replace(/\{([a-z_]+)\}/g, function (m, k) {
      if (MERGE_FIELDS.indexOf(k) < 0) return m;
      var v = (vals && vals[k]) || "";
      if (!v && missing.indexOf(k) < 0) missing.push(k);
      return v;
    });
    return { text: out, missing: missing };
  }
  // Who an email to this supplier goes to: the chosen contact, else the main contact with an email, else any with one.
  function pickContact(s, cid) {
    if (!s) return { contact: null, why: "it is not in your list" };
    if (s.status === "blocked") return { contact: null, why: "the supplier is marked Blocked" };
    var cs = s.contacts || [];
    if (cid != null && cid !== "") {
      var c = cs.filter(function (x) { return String(x.id) === String(cid); })[0];
      if (!c) return { contact: null, why: "that contact is not at this supplier" };
      if (c.do_not_contact) return { contact: null, why: "the contact asked not to be contacted" };
      if (!c.email) return { contact: null, why: "the contact has no email address" };
      return { contact: c, why: "" };
    }
    var ok = cs.filter(function (x) { return x.email && !x.do_not_contact; });
    if (!ok.length) return { contact: null, why: cs.some(function (x) { return x.email && x.do_not_contact; }) ? "the contact asked not to be contacted" : "no contact has an email address" };
    ok.sort(function (a, b) { return (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0); });
    return { contact: ok[0], why: "" };
  }
  // One press can go to more suppliers than the server takes in one call (2 Jan 2027: "share all suppliers together").
  // list = [{s, c}], post(part) -> the server's answer. The parts go one after the other and come back as one answer;
  // once the daily limit or the mailbox stops a part, the rest are listed as left out instead of being tried.
  function sendInParts(list, size, post) {
    var parts = [], i, out = null;
    for (i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
    var rest = function (from, why) {
      return [].concat.apply([], parts.slice(from)).map(function (t) { return { supplier_id: t.s.id, name: t.s.name, reason: why }; });
    };
    var step = function (k) {
      if (k >= parts.length) return Promise.resolve(out);
      return post(parts[k]).then(function (r) {
        if (!r.sent && !r.failed) {
          if (!out) return r;                       // nothing has gone yet: the plain error
          out.skipped = out.skipped.concat(rest(k, r.error || "it could not be sent"));
          return out;
        }
        var was = out || { sent: [], failed: [], skipped: [], warnings: [], suppliers: [] };
        out = Object.assign({}, r);
        ["sent", "failed", "skipped", "warnings", "suppliers"].forEach(function (f) { out[f] = was[f].concat(r[f] || []); });
        out.warnings = out.warnings.filter(function (w, j, a) { return a.indexOf(w) === j; });
        out.ok = out.sent.length > 0;
        if (r.stopped) { out.failed = out.failed.concat(rest(k + 1, "not sent because an earlier email failed")); return out; }
        return step(k + 1);
      });
    };
    return step(0);
  }

  function ago(iso, now) {
    if (!iso) return "";
    var t = Date.parse(String(iso).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? "" : "Z"));
    if (isNaN(t)) return "";
    var days = Math.floor(((now || Date.now()) - t) / 86400000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    var months = Math.floor(days / 30);
    return months < 12 ? months + (months === 1 ? " month ago" : " months ago") : Math.floor(days / 365) + "+ years ago";
  }
  function lastContactText(lc, now) {
    if (!lc || !lc.at) return "";
    return (KIND_LABEL[lc.kind] || "Contact") + " · " + ago(lc.at, now);
  }
  function shortDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    if (!m) return "";
    return +m[3] + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1] + " " + m[1];
  }
  function addDays(days, now) {
    var d = new Date(now || Date.now());
    d.setDate(d.getDate() + days);
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  var CSV_TEMPLATE ="name,company_number,trades,region,status,contact_name,contact_role,contact_email,contact_phone,contact_mobile\n" +
    "Example Scaffolding Ltd,01234567,Scaffolding; Access,Essex,approved,Sam Lee,Estimator,sam@example.co.uk,01702 000000,07700 900000\n";

  var api = { esc: esc, waLink: waLink, telLink: telLink, mainContact: mainContact, reachable: reachable, filterSuppliers: filterSuppliers,
              allTrades: allTrades, splitList: splitList, stars: stars, CSV_TEMPLATE: CSV_TEMPLATE,
              suggestKey: suggestKey, suggestReason: suggestReason, addWord: addWord,
              MERGE_FIELDS: MERGE_FIELDS, firstName: firstName, mergeValues: mergeValues, fillTemplate: fillTemplate,
              pickContact: pickContact, ago: ago, lastContactText: lastContactText, shortDate: shortDate, addDays: addDays,
              mergeIntelResults: mergeIntelResults, sendInParts: sendInParts };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  // ── State and plumbing ─────────────────────────────────────────────────────────────────────────────────────
  var S = { data: null, f: { q: "", status: "", profile: "", reach: "", trade: "" }, view: "list", openId: null,
            editContact: null, found: null, busy: false, msg: "", err: "", intel: { q: "", results: null, busy: false },
            sugg: { pid: null, words: null, key: "", data: null, busy: false, err: "", hidden: false, adding: null },
            picked: {}, picking: false, sel: {}, mail: null, mailBusy: false, act: {}, log: null, compose: null };
  var BODY = null;

  function call(url, method, body) {
    var opts = { method: method || "GET", credentials: "same-origin", headers: {} };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    }, function () { return { ok: false, error: "Could not reach TenderFlow. Check your connection and try again.", _status: 0 }; });
  }
  function ask(title, message, okLabel, danger) {
    if (root.TFTeam && root.TFTeam.ask) return root.TFTeam.ask(title, message, okLabel, danger);
    return Promise.resolve(root.confirm(title + "\n\n" + message));
  }
  function can(k) { return !!(S.data && S.data.can && S.data.can[k]); }
  function sup(id) { return ((S.data && S.data.suppliers) || []).filter(function (s) { return s.id === id; })[0] || null; }
  function replaceSup(s) {
    var list = S.data.suppliers, i;
    for (i = 0; i < list.length; i++) if (list[i].id === s.id) { list[i] = s; return; }
    list.push(s);
    list.sort(function (a, b) { return a.name.toLowerCase().localeCompare(b.name.toLowerCase()); });
  }
  function setCount() {
    var tab = document.querySelector('.tm-tab[data-tab="suppliers"]');
    if (tab && S.data) tab.textContent = "Suppliers (" + S.data.suppliers.length + ")";
    var d = root.TFTeam && root.TFTeam.data && root.TFTeam.data();
    if (d && S.data) d.supplier_count = S.data.suppliers.length;
  }
  function selIds() { return Object.keys(S.sel).map(Number).filter(function (id) { return !!sup(id); }); }
  function selCount() { return selIds().length; }
  function stillHere() { return BODY && document.body.contains(BODY) && root.TFTeam && root.TFTeam.tab && root.TFTeam.tab() === "suppliers"; }

  function css() {
    if (document.getElementById("tsStyle")) return;
    var st = document.createElement("style");
    st.id = "tsStyle";
    st.textContent =
      ".ts-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}.ts-bar .tm-in{flex:1 1 220px}" +
      ".ts-bar .ts-sp{flex:1 1 auto}.ts-actions{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}" +
      ".ts-tbl td{vertical-align:middle}.ts-tbl tr[data-open]{cursor:pointer}.ts-tbl tr[data-open]:hover td{background:rgba(15,118,110,.05)}" +
      ".ts-name{font-weight:600}.ts-sub{color:var(--muted,#64748b);font-size:12.5px;margin-top:2px}" +
      ".ts-chip{display:inline-block;font-size:11.5px;padding:2px 8px;border-radius:999px;background:var(--ground,#f1f5f9);margin:3px 4px 0 0;color:var(--ink,#334155)}" +
      ".ts-pill{display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px}" +
      ".ts-pill--new{background:#e0f2fe;color:#075985}.ts-pill--approved{background:#dcfce7;color:#166534}" +
      ".ts-pill--preferred{background:#fef3c7;color:#92400e}.ts-pill--blocked{background:#fee2e2;color:#991b1b}" +
      ".ts-stars{color:#d97706;letter-spacing:1px;white-space:nowrap}" +
      ".ts-reach a{margin-right:10px;font-size:13px;color:var(--teal,#0f766e);text-decoration:none;white-space:nowrap}.ts-reach a:hover{text-decoration:underline}" +
      ".ts-dnc{display:inline-block;font-size:11.5px;font-weight:600;color:#991b1b;background:#fee2e2;border-radius:6px;padding:2px 6px}" +
      ".ts-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}" +
      "@media (max-width:820px){.ts-grid{grid-template-columns:minmax(0,1fr)}.ts-hide-sm{display:none}}" +
      // phones: the contact goes under the name, so Add is on the screen without scrolling sideways
      "@media (max-width:560px){.ts-intel thead{display:none}.ts-intel,.ts-intel tbody{display:block}" +
      ".ts-intel tr{display:grid;grid-template-columns:auto minmax(0,1fr) auto;border-bottom:1px solid var(--line,#eef2f7);padding:10px 0}" +
      ".ts-intel tr td{border:0;padding:2px 8px 2px 0;grid-column:2;overflow-wrap:anywhere}.ts-intel tr td.ts-selc{grid-column:1;grid-row:1/span 2;align-self:center}" +
      ".ts-intel tr td:last-child:not([colspan]){grid-column:3;grid-row:1/span 2;align-self:center;padding-right:0}.ts-intel tr td[colspan]{grid-column:1/-1}}" +
      ".ts-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}.ts-form .ts-wide{grid-column:1/-1}" +
      "@media (max-width:560px){.ts-form{grid-template-columns:1fr}}" +
      ".ts-form label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted,#64748b)}" +
      ".ts-form .tm-in,.ts-form .tm-sel,.ts-form textarea{width:100%;box-sizing:border-box}" +
      ".ts-form .tm-in,.ts-form .tm-sel{flex:0 0 auto}" +   /* the panel's .tm-in flex basis would become a height in these column labels */
      ".ts-form textarea{font:inherit;font-size:13px;padding:7px 9px;border:1px solid var(--line,#cbd5e1);border-radius:8px;min-height:74px;background:var(--panel,#fff);color:inherit}" +
      ".ts-checks{display:flex;flex-wrap:wrap;gap:6px 14px}.ts-checks label{flex-direction:row;align-items:center;color:var(--ink,#0f172a);font-size:13px}" +
      ".ts-contact{border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:10px 12px;margin:0 0 10px}" +
      ".ts-contact h4{margin:0;font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}" +
      ".ts-contact .ts-reach{margin-top:6px}.ts-cbtns{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}" +
      ".ts-back{margin:0 0 12px}.ts-head{display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap;margin:0 0 12px}.ts-head h3{margin:0;font-size:19px;flex:1 1 auto}" +
      ".ts-found li{margin:4px 0}.ts-empty{text-align:center;padding:28px 12px}.ts-empty h3{margin:0 0 6px}" +
      ".ts-sugg{margin-top:22px;border-top:1px solid var(--line,#e2e8f0);padding-top:16px}" +
      ".ts-sugg-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 6px}.ts-sugg-head h3{margin:0;font-size:16px}" +
      ".ts-sugg-head .tm-sel{max-width:260px}.ts-sugg-head .ts-sp{flex:1 1 auto}" +
      ".ts-words{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 12px;font-size:13px}" +
      ".ts-word{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;padding:3px 4px 3px 10px;border-radius:999px;background:#e6f4f1;color:#0f5f58}" +
      ".ts-word button{border:0;background:none;cursor:pointer;color:inherit;font-size:14px;line-height:1;padding:0 4px;border-radius:999px}" +
      ".ts-word button:hover{background:rgba(15,118,110,.15)}.ts-words .tm-in{width:150px;padding:4px 8px;font-size:12.5px}" +
      ".ts-why{font-size:12.5px;color:var(--ink,#334155);margin-top:3px}.ts-eg{font-size:12px;color:var(--muted,#64748b);margin-top:2px}" +
      ".ts-near{background:#dcfce7;color:#166534}.ts-sme{background:#ede9fe;color:#5b21b6}" +
      ".ts-selc{width:28px;text-align:center}.ts-selc input{width:16px;height:16px;cursor:pointer}" +
      ".ts-pick{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:0 0 10px;padding:10px 12px;border:1px solid var(--line,#e2e8f0);border-radius:10px;background:var(--ground,#f8fafc);font-size:13.5px}" +
      ".ts-pick label{display:inline-flex;gap:8px;align-items:center;font-weight:600;cursor:pointer}.ts-pick input{width:16px;height:16px}" +
      ".ts-pick .ts-pickb{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}" +
      ".ts-fu{background:#fef3c7;color:#92400e}" +
      ".ts-tl{list-style:none;margin:0;padding:0}.ts-ev{border-left:3px solid var(--line,#e2e8f0);padding:6px 0 8px 10px;margin:0 0 6px}" +
      ".ts-evh{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;font-size:13px}.ts-evh .ts-sp{flex:1 1 auto}" +
      ".ts-evh .tm-btn,.ts-quick .tm-btn{height:auto;min-height:0;padding:2px 6px;font-size:12.5px}" +
      ".ts-kind{font-weight:600;font-size:12px;padding:2px 8px;border-radius:999px;background:var(--ground,#f1f5f9)}" +
      ".ts-kind--email{background:#e0f2fe;color:#075985}.ts-kind--call{background:#dcfce7;color:#166534}.ts-kind--note{background:#f1f5f9;color:#334155}" +
      ".ts-kind--whatsapp{background:#dcfce7;color:#14532d}.ts-kind--linkedin{background:#dbeafe;color:#1e3a8a}.ts-kind--meeting{background:#ede9fe;color:#5b21b6}" +
      ".ts-esub{font-weight:600;font-size:13px;margin-top:3px}.ts-ebody{white-space:pre-wrap;font-size:13px;margin-top:4px;overflow-wrap:anywhere}" +
      ".ts-ev details summary{cursor:pointer;font-size:12.5px;color:var(--teal,#0f766e);margin-top:3px}" +
      ".ts-log{border:1px solid var(--line,#e2e8f0);border-radius:10px;padding:10px 12px;margin:0 0 12px;background:var(--ground,#f8fafc)}" +
      ".ts-quick{display:flex;gap:6px;align-items:flex-end;font-size:12.5px}" +
      ".ts-fus{font-size:13px;margin:0 0 10px}.ts-fus ul{margin:4px 0 0;padding-left:18px}.ts-fus label{display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap}" +
      ".ts-rcpt{margin:0;padding-left:18px;font-size:13.5px}.ts-rcpt li{margin:4px 0}.ts-rcpt .tm-sel{max-width:100%}.ts-skip{opacity:.8}" +
      ".ts-prev{font-size:13px;display:flex;flex-direction:column;gap:4px}.ts-prev .ts-ebody{border-top:1px solid var(--line,#e2e8f0);padding-top:8px;margin-top:6px}" +
      ".ts-subnav{display:flex;gap:4px;margin:0 0 14px;border-bottom:1px solid var(--line,#e2e8f0)}" +
      ".ts-subnav button{border:0;background:none;font:inherit;font-size:14px;padding:8px 12px;cursor:pointer;color:var(--muted,#64748b);border-bottom:2px solid transparent;margin-bottom:-1px}" +
      ".ts-subnav button[aria-pressed=true]{color:var(--ink,#0f172a);font-weight:600;border-bottom-color:var(--teal,#0f766e)}" +
      ".ts-dup{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 12px;margin:8px 0;font-size:13px}";
    document.head.appendChild(st);
  }

  // ── Entry point (called by team.js when the Suppliers tab is chosen) ──────────────────────────────────────────
  function render(body) {
    BODY = body;
    css();
    if (!body._tsWired) { body._tsWired = true; body.addEventListener("click", onReachClick); body.addEventListener("click", clearOldMessages, true); }
    if (!S.data) {
      body.innerHTML = '<p class="tm-muted">Loading suppliers…</p>';
      load();
      return;
    }
    draw();
  }

  // A supplier's card has several parts (details, history, documents, ratings), each with its own "Saved" line. Live test
  // 23 Dec: "Saved to the history." stayed on screen next to "Rating saved.". Any button press on the card now clears the
  // lines already shown; the button's own handler then shows its new message. Runs before that handler (capture phase).
  function clearOldMessages(e) {
    if (S.view !== "card" || !e.target || !e.target.closest || !e.target.closest("button")) return;
    S.msg = ""; S.err = "";
    ["TFTeamSupExtras", "TFTeamSupDocs"].forEach(function (m) { if (root[m] && root[m].clearMessages) root[m].clearMessages(); });
    Array.prototype.forEach.call(BODY.querySelectorAll('.tm-ok[role="status"], .tm-err[role="alert"]'), function (el) { el.remove(); });
  }

  function load() {
    return call("/api/team/suppliers").then(function (d) {
      if (!d.ok) { S.data = null; if (stillHere()) BODY.innerHTML = '<p class="tm-err">' + esc(d.error || "The supplier list could not load.") + "</p>"; return; }
      S.data = d;
      if (root.TFTeamSupExtras && root.TFTeamSupExtras.autoCheck) root.TFTeamSupExtras.autoCheck(ctx());   // replies in the person's mailbox, at most every few minutes
      if (S.view === "card" && S.openId && !sup(S.openId)) { S.openId = null; S.view = "list"; }   // a quote request's id is not a supplier's
      setCount();
      if (stillHere()) draw();
    });
  }

  function draw() {
    if (!BODY) return;
    if (S.view === "card" && sup(S.openId)) drawCard();
    else if (S.view === "add") drawAdd();
    else if (S.view === "intel") drawIntel();
    else if (S.view === "import") drawImport();
    else if (S.view === "email" && S.compose) drawCompose();
    else if (S.view.indexOf("rfq") === 0 && root.TFTeamRfq) root.TFTeamRfq.draw(ctx());
    else { S.view = "list"; drawList(); }
  }

  // What team-rfq.js (the Quote requests views, phase 3) uses from this tab.
  function ctx() {
    return { body: function () { return BODY; }, view: function () { return S.view; }, openId: function () { return S.openId; },
             go: go, call: call, ask: ask, can: can, sup: sup, data: function () { return S.data; }, stillHere: stillHere,
             mail: function () { return S.mail; }, loadMail: loadMail, pickContact: pickContact, mergeValues: mergeValues,
             MERGE_FIELDS: MERGE_FIELDS, FIELD_LABEL: FIELD_LABEL, openCompose: openCompose,
             sendInParts: sendInParts, selIds: selIds, unselect: function (id) { delete S.sel[id]; }, replaceSup: replaceSup,
             me: function () { return (root.TFTeam && root.TFTeam.data && root.TFTeam.data() && root.TFTeam.data().me) || ""; },
             redrawHistory: function (sid) { if (stillHere() && S.view === "card" && S.openId === sid) { var box = BODY.querySelector("#tsHist"); if (box) { box.outerHTML = historyHtml(sup(sid)); wireHistory(sup(sid)); } } },
             setActivity: function (s, r, msg) { afterActivity(s, r, msg); },
             reloadAll: function (sids) { (sids || []).forEach(function (id) { delete S.act[id]; }); load(); } };
  }

  function go(view, id) {
    S.view = view; S.openId = id || null; S.msg = ""; S.err = ""; S.editContact = null; S.found = null; S.log = null;
    if (view === "card" && id && root.TFTeamSupDocs && root.TFTeamSupDocs.forget) root.TFTeamSupDocs.forget(id);   // fresh documents each time a card opens
    if (view === "card" && id && root.TFTeamSupExtras && root.TFTeamSupExtras.forget) root.TFTeamSupExtras.forget(id);   // and fresh ratings and awards
    draw();
    if (BODY && BODY.scrollIntoView && BODY.getBoundingClientRect().top < 0) BODY.scrollIntoView({ block: "start" });
  }

  function msgHtml() {
    return (S.err ? '<div class="tm-err" role="alert">' + esc(S.err) + "</div>" : "") + (S.msg ? '<div class="tm-ok" role="status">' + esc(S.msg) + "</div>" : "");
  }

  function profileOptions(sel, all) {
    return (all ? '<option value="">All companies</option>' : "") + (S.data.profiles || []).map(function (p) {
      return '<option value="' + p.id + '"' + (String(sel) === String(p.id) ? " selected" : "") + ">" + esc(p.name) + "</option>";
    }).join("");
  }

  function reachHtml(c) {
    if (!c) return '<span class="tm-muted">No contact yet</span>';
    if (c.do_not_contact) return '<span class="ts-dnc">Do not contact</span>';
    var h = "", act = function (kind) { return ' data-act="' + kind + '" data-sid="' + c.team_supplier_id + '" data-cid="' + c.id + '"'; };
    if (c.email) h += '<a href="mailto:' + esc(c.email) + '" data-stop' + act("email") + ">Email</a>";
    var ph = c.phone || c.mobile;
    if (ph && telLink(ph)) h += '<a href="' + esc(telLink(ph)) + '" data-stop' + act("call") + ">Call</a>";
    if (c.mobile && c.whatsapp && waLink(c.mobile)) h += '<a href="' + esc(waLink(c.mobile)) + '" target="_blank" rel="noopener" data-stop' + act("whatsapp") + ">WhatsApp</a>";
    if (c.linkedin) h += '<a href="' + esc(c.linkedin) + '" target="_blank" rel="noopener noreferrer" data-stop' + act("linkedin") + ">LinkedIn</a>";
    return '<span class="ts-reach">' + (h || '<span class="tm-muted">No email or phone</span>') + "</span>";
  }

  // Email opens the composer (when the person may contact suppliers); Call, WhatsApp and LinkedIn open as links and
  // then show the log form on the supplier's card, so what happened can be noted.
  function onReachClick(e) {
    var a = e.target.closest && e.target.closest("[data-act]");
    if (!a || !BODY.contains(a) || !can("contact")) return;
    var sid = +a.getAttribute("data-sid"), cid = +a.getAttribute("data-cid"), kind = a.getAttribute("data-act");
    if (!sup(sid)) return;
    if (kind === "email") {
      e.preventDefault();
      var pick = {}; pick[sid] = cid;
      openCompose([sid], pick);
      return;
    }
    setTimeout(function () {
      if (!stillHere()) return;
      if (S.view !== "card" || S.openId !== sid) go("card", sid);
      S.log = { kind: kind, contact_id: cid };
      drawCard();
      var n = BODY.querySelector("#tsLogNote"); if (n) n.focus();
    }, 50);
  }

  // ── List ───────────────────────────────────────────────────────────────────────────────────────────────────
  function drawList() {
    var d = S.data, f = S.f, rows = filterSuppliers(d.suppliers, f), trades = allTrades(d.suppliers), mayPick = can("contact") || can("rfq");
    var h = (root.TFTeamRfq ? root.TFTeamRfq.subnav("list") + '<div id="tsFor"></div>' : "") +
      '<div class="ts-bar">' +
      '<input class="tm-in" id="tsQ" type="search" placeholder="Search name, trade, contact, notes…" aria-label="Search suppliers" value="' + esc(f.q) + '">' +
      '<select class="tm-sel" id="tsStatus" aria-label="Status"><option value="">Any status</option>' + d.statuses.map(function (s) { return '<option value="' + s + '"' + (f.status === s ? " selected" : "") + ">" + STATUS_LABEL[s] + "</option>"; }).join("") + "</select>" +
      '<select class="tm-sel" id="tsProfile" aria-label="Company">' + profileOptions(f.profile, true) + "</select>" +
      (trades.length ? '<select class="tm-sel" id="tsTrade" aria-label="Trade"><option value="">Any trade</option>' + trades.map(function (t) { return '<option' + (f.trade === t ? " selected" : "") + ">" + esc(t) + "</option>"; }).join("") + "</select>" : "") +
      '<select class="tm-sel" id="tsReach" aria-label="Contact details"><option value="">Any contact details</option>' +
        [["email", "Has an email"], ["phone", "Has a phone"], ["none", "No way to contact"]].map(function (o) { return '<option value="' + o[0] + '"' + (f.reach === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>" +
      '<div class="ts-actions">' +
        (can("rfq") && root.TFTeamRfq && selCount() ? '<button type="button" class="tm-btn tm-btn--p" id="tsQuoteSel">Send requirements (' + selCount() + ")</button>" : "") +
        (can("contact") && selCount() ? '<button type="button" class="tm-btn" id="tsMailSel">Email selected (' + selCount() + ")</button>" : "") +
        (can("edit") ? '<button type="button" class="tm-btn' + (mayPick && selCount() ? "" : " tm-btn--p") + '" data-go="add">+ Add supplier</button>' : "") +
        (can("edit") && can("intel") ? '<button type="button" class="tm-btn" data-go="intel">Add from Supplier intelligence</button>' : "") +
        (can("manage") ? '<button type="button" class="tm-btn" data-go="import">Import CSV</button>' : "") +
        (can("manage") && d.suppliers.length ? '<a class="tm-btn" href="/api/team/suppliers/export.csv" download>Export CSV</a>' : "") +
      "</div></div>" + msgHtml();
    // 23 Dec: an empty list led with a paragraph and kept the ready-made suggestions at the bottom of the page; with
    // nothing to show yet, the suggestions come first, under one line
    var suggFirst = !d.suppliers.length && can("edit") && can("intel") && (d.profiles || []).length > 0;
    if (!d.suppliers.length) {
      h += suggFirst
        ? '<div class="ts-empty ts-empty--short"><h3>Start your supplier list</h3><p class="tm-muted">Add suppliers that won public contracts for your kind of work with one click below, or add one by hand, from Supplier intelligence or from a CSV.</p></div>' +
          '<section class="ts-sugg" id="tsSugg" aria-label="Suggested suppliers"></section>'
        : '<div class="ts-empty"><h3>No suppliers yet</h3><p class="tm-muted">Keep the subcontractors and suppliers your team works with in one list, with who to call or email at each.' +
          (can("edit") ? " Add one by hand, pick them from Supplier intelligence, or import a CSV." : " Ask a team member who can edit the list to add them.") + "</p></div>";
    } else if (!rows.length) {
      h += '<p class="tm-muted">No supplier matches these filters. <button type="button" class="tm-btn tm-btn--link" id="tsClear">Clear filters</button></p>';
    } else {
      h += '<p class="tm-muted" style="margin:0 0 8px">' + (rows.length === d.suppliers.length ? rows.length + (rows.length === 1 ? " supplier" : " suppliers") : rows.length + " of " + d.suppliers.length + " suppliers") + "</p>" +
        (mayPick && !selCount() ? '<p class="tm-muted" style="margin:0 0 8px">Tick suppliers, or the box at the top for all of them, to send them your requirements or an email together.</p>' : "") +
        '<table class="tm-tbl ts-tbl"><thead><tr>' +
        (mayPick ? '<th class="ts-selc"><input type="checkbox" id="tsSelAll" aria-label="Select all suppliers shown"' + (rows.every(function (s) { return S.sel[s.id]; }) ? " checked" : "") + "></th>" : "") +
        '<th>Supplier</th><th class="ts-hide-sm">Companies</th><th>Main contact</th><th class="ts-hide-sm">Last contact</th><th>Status</th><th class="ts-hide-sm">Rating</th></tr></thead><tbody>' +
        rows.map(function (s) {
          var c = mainContact(s), fu = s.follow_ups;
          return '<tr data-open="' + s.id + '" tabindex="0" aria-label="Open ' + esc(s.name) + '">' +
            (mayPick ? '<td class="ts-selc" data-stop><input type="checkbox" data-sel="' + s.id + '" aria-label="Select ' + esc(s.name) + '"' + (S.sel[s.id] ? " checked" : "") + "></td>" : "") +
            '<td><div class="ts-name">' + esc(s.name) + "</div>" +
              '<div class="ts-sub">' + esc([s.company_number ? "No. " + s.company_number : "", s.region].filter(Boolean).join(" · ")) + "</div>" +
              (s.trades || []).slice(0, 4).map(function (t) { return '<span class="ts-chip">' + esc(t) + "</span>"; }).join("") + "</td>" +
            '<td class="ts-hide-sm">' + ((s.profiles || []).map(function (p) { return esc(p.name); }).join("<br>") || '<span class="tm-muted">Any</span>') + "</td>" +
            "<td>" + (c ? '<div>' + esc(c.name || c.role || c.email || c.phone || "Contact") + "</div>" : "") + reachHtml(c) + "</td>" +
            '<td class="ts-hide-sm">' + (s.last_contact ? esc(lastContactText(s.last_contact)) : '<span class="tm-muted">Never</span>') +
              (fu && fu.open ? '<div><span class="ts-chip ts-fu">Follow-up' + (fu.next_due ? " " + esc(shortDate(fu.next_due)) : "") + "</span></div>" : "") + "</td>" +
            '<td><span class="ts-pill ts-pill--' + esc(s.status) + '">' + esc(STATUS_LABEL[s.status] || s.status) + "</span>" +
              (root.TFTeamSupDocs && s.docs && (s.docs.expired || s.docs.soon) ? "<div>" + root.TFTeamSupDocs.docChip(s.docs) + "</div>" : "") + "</td>" +
            '<td class="ts-hide-sm"><span class="ts-stars" aria-label="' + (s.rating ? s.rating + " out of 5" : "Not rated") + '">' + (stars(s.rating) || (s.ratings ? "" : '<span class="tm-muted">–</span>')) + "</span>" +
              (root.TFTeamSupExtras && s.ratings ? "<div>" + root.TFTeamSupExtras.ratingChip(s.ratings) + "</div>" : "") + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    if (!suggFirst) h += '<section class="ts-sugg" id="tsSugg" aria-label="Suggested suppliers"></section>';
    BODY.innerHTML = h;
    if (root.TFTeamRfq) root.TFTeamRfq.forBar(ctx(), BODY.querySelector("#tsFor"));
    drawSugg();
    var q = BODY.querySelector("#tsQ");
    q.addEventListener("input", function () { S.f.q = q.value; var pos = q.selectionStart; drawList(); var n = BODY.querySelector("#tsQ"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* search inputs */ } });
    [["#tsStatus", "status"], ["#tsProfile", "profile"], ["#tsTrade", "trade"], ["#tsReach", "reach"]].forEach(function (p) {
      var el = BODY.querySelector(p[0]); if (el) el.addEventListener("change", function () {
        S.f[p[1]] = el.value;
        if (p[1] === "profile" && el.value && String(el.value) !== String(S.sugg.pid)) { S.sugg.pid = +el.value; S.sugg.words = null; }
        drawList();
      });
    });
    var clr = BODY.querySelector("#tsClear"); if (clr) clr.addEventListener("click", function () { S.f = { q: "", status: "", profile: "", reach: "", trade: "" }; drawList(); });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-sel]"), function (cb) {
      cb.addEventListener("change", function () { var id = +cb.getAttribute("data-sel"); if (cb.checked) S.sel[id] = true; else delete S.sel[id]; drawList(); var n = BODY.querySelector('[data-sel="' + id + '"]'); if (n) n.focus(); });
    });
    var all = BODY.querySelector("#tsSelAll");
    if (all) all.addEventListener("change", function () { rows.forEach(function (s) { if (all.checked) S.sel[s.id] = true; else delete S.sel[s.id]; }); drawList(); var n = BODY.querySelector("#tsSelAll"); if (n) n.focus(); });
    var ms = BODY.querySelector("#tsMailSel");
    if (ms) ms.addEventListener("click", function () { openCompose(selIds(), {}); });
    var qs = BODY.querySelector("#tsQuoteSel");
    if (qs) qs.addEventListener("click", function () { root.TFTeamRfq.start(ctx(), selIds()); });
    wireGo();
    Array.prototype.forEach.call(BODY.querySelectorAll("tr[data-open]"), function (tr) {
      var open = function () { go("card", +tr.getAttribute("data-open")); };
      tr.addEventListener("click", function (e) { if (!e.target.closest("[data-stop]")) open(); });
      tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
    });
  }

  // ── Suggested suppliers for a company ───────────────────────────────────────────────────────────────────────
  // Suppliers that won public contracts for the kind of work the chosen company does (its profile's own words, which
  // the user can change). Shown under the list; needs the Supplier intelligence permission, as the data is from there.
  function suggPid() {
    var profs = S.data.profiles || [], ok = function (id) { return profs.some(function (p) { return String(p.id) === String(id); }); };
    if (S.sugg.pid && ok(S.sugg.pid)) return S.sugg.pid;
    if (S.f.profile && ok(S.f.profile)) return +S.f.profile;
    return profs.length ? profs[0].id : null;
  }
  function loadSugg() {
    var pid = suggPid(), key = suggestKey(pid, S.sugg.words);
    if (!pid || S.sugg.key === key) return;
    S.sugg.key = key; S.sugg.data = null; S.sugg.err = ""; S.sugg.busy = true;
    var url = "/api/team/suppliers/suggested?profile_id=" + encodeURIComponent(pid) +
      (S.sugg.words && S.sugg.words.length ? "&words=" + encodeURIComponent(S.sugg.words.join(",")) : "");
    call(url).then(function (d) {
      if (S.sugg.key !== key) return;
      S.sugg.busy = false;
      if (!d.ok) S.sugg.err = d.error || "Suggestions could not load.";
      else S.sugg.data = d;
      if (stillHere() && S.view === "list") drawSugg();
    });
  }
  function drawSugg() {
    var box = BODY && BODY.querySelector("#tsSugg");
    if (!box) return;
    if (!can("intel")) { box.remove(); return; }
    var profs = S.data.profiles || [];
    if (!profs.length) { box.innerHTML = '<p class="tm-muted">Add a company profile to see suppliers that do the kind of work your company bids for.</p>'; return; }
    var pid = suggPid();
    loadSugg();
    var d = S.sugg.data, words = (d && d.words) || S.sugg.words || [];
    var h = '<div class="ts-sugg-head"><h3>Suggested suppliers for</h3>' +
      (profs.length > 1 ? '<select class="tm-sel" id="tsSgProf" aria-label="Suggested suppliers for which company">' + profileOptions(pid, false) + "</select>"
                        : "<h3>" + esc(profs[0].name) + "</h3>") +
      '<span class="ts-sp"></span><button type="button" class="tm-btn tm-btn--link" id="tsSgHide" aria-expanded="' + (S.sugg.hidden ? "false" : "true") + '">' + (S.sugg.hidden ? "Show" : "Hide") + "</button></div>";
    if (S.sugg.hidden) { box.innerHTML = h; wireSugg(box); return; }
    h += '<p class="tm-muted" style="margin:0">Companies that won public contracts for the same kind of work, from Supplier intelligence. Specialists come first.</p>' +
      '<div class="ts-words"><span class="tm-muted">' + (S.sugg.words ? "Your words:" : "Words from the company profile:") + "</span>" +
      words.map(function (w, i) { return '<span class="ts-word">' + esc(w) + '<button type="button" data-sgdel="' + i + '" aria-label="Remove ' + esc(w) + '">×</button></span>'; }).join("") +
      (words.length < 6 ? '<input class="tm-in" id="tsSgWord" placeholder="Add a word" aria-label="Add a word to match" maxlength="30">' : "") +
      (S.sugg.words ? '<button type="button" class="tm-btn tm-btn--link" id="tsSgReset">Use the profile\'s words</button>' : "") + "</div>";
    if (S.sugg.busy) h += '<p class="tm-muted" aria-live="polite">Finding suppliers that won this kind of work… this takes a few seconds.</p>';
    else if (S.sugg.err) h += '<p class="tm-err">' + esc(S.sugg.err) + "</p>";
    else if (d && !words.length) h += '<p class="tm-muted">The company profile doesn\'t say enough about what the company does. Add a word above, for example a trade or a service.</p>';
    else if (d && !d.suggestions.length) h += '<p class="tm-muted">No suppliers found for these words that aren\'t already in your list. Try other words.</p>';
    else if (d) {
      var tick = can("edit");
      h += (tick ? pickBarHtml(suggRows()) : "") + '<table class="tm-tbl ts-tbl"><thead><tr>' + (tick ? '<th class="ts-selc"></th>' : "") + '<th>Supplier</th><th class="ts-hide-sm">Contact on record</th><th></th></tr></thead><tbody>' +
        d.suggestions.map(function (r) {
          var reach = (r.email ? '<a href="mailto:' + esc(r.email) + '">Email</a>' : "") + (r.phone && telLink(r.phone) ? '<a href="' + esc(telLink(r.phone)) + '">Call</a>' : "") +
            (r.website ? '<a href="' + esc(r.website) + '" target="_blank" rel="noopener noreferrer">Website</a>' : "");
          return "<tr>" + (tick ? pickCell(r.supplier_id, r.name) : "") + "<td><div class=\"ts-name\">" + esc(r.name) + "</div>" +
            '<div class="ts-sub">' + esc([r.company_number ? "No. " + r.company_number : "", r.region && r.region !== "UK" ? r.region : ""].filter(Boolean).join(" · ")) +
              (r.near ? ' <span class="ts-chip ts-near">Near you</span>' : "") + (r.sme ? ' <span class="ts-chip ts-sme">SME</span>' : "") + "</div>" +
            '<div class="ts-why">' + esc(suggestReason(r)) + "</div>" +
            (r.example ? '<div class="ts-eg">For example: ' + esc(r.example) + (r.latest ? " (" + esc(shortDate(r.latest) || r.latest) + ")" : "") + "</div>" : "") + "</td>" +
            '<td class="ts-hide-sm"><span class="ts-reach">' + (reach || '<span class="tm-muted">None on record</span>') + "</span></td>" +
            '<td style="text-align:right">' + (can("edit") ? '<button type="button" class="tm-btn" data-sgadd="' + r.supplier_id + '"' + (S.sugg.adding === r.supplier_id ? " disabled aria-busy=\"true\"" : "") + ' aria-label="Add ' + esc(r.name) + ' to your list">Add</button>' : "") + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    box.innerHTML = h;
    wireSugg(box);
  }
  function suggRows() {
    return ((S.sugg.data && S.sugg.data.suggestions) || []).map(function (r) { return { id: r.supplier_id, name: r.name, email: r.email, have: 0 }; });
  }
  function wireSugg(box) {
    wirePick(box, suggRows, function () { return suggPid(); }, drawSugg);
    var hide = box.querySelector("#tsSgHide");
    if (hide) hide.addEventListener("click", function () { S.sugg.hidden = !S.sugg.hidden; drawSugg(); });
    var sel = box.querySelector("#tsSgProf");
    if (sel) sel.addEventListener("change", function () { S.sugg.pid = +sel.value; S.sugg.words = null; drawSugg(); });
    var current = function () { return (S.sugg.data && S.sugg.data.words) || S.sugg.words || []; };
    Array.prototype.forEach.call(box.querySelectorAll("[data-sgdel]"), function (b) {
      b.addEventListener("click", function () {
        var list = current().slice(); list.splice(+b.getAttribute("data-sgdel"), 1);
        S.sugg.words = list.length ? list : null; drawSugg();
        var n = BODY.querySelector("#tsSgWord"); if (n) n.focus();
      });
    });
    var inp = box.querySelector("#tsSgWord");
    if (inp) inp.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      var list = addWord(current(), inp.value);
      if (list.length === current().length) return;
      S.sugg.words = list; drawSugg();
      var n = BODY.querySelector("#tsSgWord"); if (n) n.focus();
    });
    var reset = box.querySelector("#tsSgReset");
    if (reset) reset.addEventListener("click", function () { S.sugg.words = null; drawSugg(); });
    Array.prototype.forEach.call(box.querySelectorAll("[data-sgadd]"), function (b) {
      b.addEventListener("click", function () {
        var id = +b.getAttribute("data-sgadd"), pid = suggPid();
        S.sugg.adding = id; b.disabled = true;
        call("/api/team/suppliers/from-intel", "POST", { supplier_id: id, profile_ids: pid ? [pid] : [] }).then(function (r) {
          S.sugg.adding = null;
          if (r.ok && r.supplier) {
            replaceSup(r.supplier); setCount();
            if (S.sugg.data) S.sugg.data.suggestions = S.sugg.data.suggestions.filter(function (x) { return x.supplier_id !== id; });
            S.err = ""; S.msg = r.supplier.name + " was added to your list.";
          } else {
            S.msg = ""; S.err = r.error || "The supplier could not be added.";
          }
          if (stillHere() && S.view === "list") drawList();
        });
      });
    });
  }

  // ── Tick suppliers that were found (search results, suggestions) and use them together ──────────────────────
  // rows = [{id: Supplier intelligence id, name, email, have: id in the team's list or 0}]. Ticks are kept in S.picked by
  // that id. Pressing a button first puts the new ones in the team's list (emails and requests go to suppliers there).
  function pickCell(id, name) {
    return '<td class="ts-selc"><input type="checkbox" data-pick="' + id + '" aria-label="Select ' + esc(name) + '"' + (S.picked[id] ? " checked" : "") + (S.picking ? " disabled" : "") + "></td>";
  }
  function canMailRow(r) { return !!(r.have ? pickContact(sup(r.have)).contact : r.email); }
  function pickedRows(rows) { return rows.filter(function (r) { return S.picked[r.id]; }); }
  function pickBarHtml(rows) {
    var on = pickedRows(rows), n = on.length, fresh = on.filter(function (r) { return !r.have; }).length, off = S.picking ? ' disabled aria-busy="true"' : "";
    var mail = on.filter(canMailRow).length;
    return '<div class="ts-pick" role="group" aria-label="Selected suppliers"><label><input type="checkbox" data-pickall' + (n && n === rows.length ? " checked" : "") + (S.picking ? " disabled" : "") + "> <span>Select all (" + rows.length + ")</span></label>" +
      (n ? '<span class="tm-muted" aria-live="polite">' + n + " selected, " + mail + " with an email address</span>" +
        (mail && mail < n ? '<button type="button" class="tm-btn tm-btn--link" data-pickmail' + off + ">Only those with an email (" + mail + ")</button>" : "") +
        '<span class="ts-pickb">' +
          (can("rfq") && root.TFTeamRfq ? '<button type="button" class="tm-btn tm-btn--p" data-pickgo="rfq"' + off + ">Send my requirements (" + n + ")</button>" : "") +
          (can("contact") ? '<button type="button" class="tm-btn" data-pickgo="mail"' + off + ">Email (" + n + ")</button>" : "") +
          (fresh ? '<button type="button" class="tm-btn" data-pickgo="add"' + off + ">Add to list (" + fresh + ")</button>" : "") + "</span>"
        : '<span class="tm-muted">Tick some suppliers, or all of them, then send them your requirements in one go.</span>') + "</div>";
  }
  function wirePick(box, rowsOf, profileOf, redraw) {
    Array.prototype.forEach.call(box.querySelectorAll("[data-pick]"), function (cb) {
      cb.addEventListener("change", function () {
        var id = cb.getAttribute("data-pick");
        if (cb.checked) S.picked[id] = true; else delete S.picked[id];
        redraw(); var n = BODY.querySelector('[data-pick="' + id + '"]'); if (n) n.focus();
      });
    });
    var all = box.querySelector("[data-pickall]");
    if (all) all.addEventListener("change", function () {
      rowsOf().forEach(function (r) { if (all.checked) S.picked[r.id] = true; else delete S.picked[r.id]; });
      redraw(); var n = BODY.querySelector("[data-pickall]"); if (n) n.focus();
    });
    var only = box.querySelector("[data-pickmail]");
    if (only) only.addEventListener("click", function () {
      rowsOf().forEach(function (r) { if (!canMailRow(r)) delete S.picked[r.id]; });
      redraw(); var n = BODY.querySelector('[data-pickgo]'); if (n) n.focus();
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-pickgo]"), function (b) {
      b.addEventListener("click", function () { usePicked(pickedRows(rowsOf()), b.getAttribute("data-pickgo"), profileOf(), redraw); });
    });
  }
  function usePicked(rows, what, pid, redraw) {
    var view = S.view, fresh = rows.filter(function (r) { return !r.have; });
    if (S.picking || !rows.length) return;
    S.picking = true; S.msg = ""; S.err = ""; redraw();
    (fresh.length ? call("/api/team/suppliers/from-intel-many", "POST", { supplier_ids: fresh.map(function (r) { return r.id; }), profile_ids: pid ? [+pid] : [] })
                  : Promise.resolve({ ok: true, results: [], suppliers: [] })).then(function (d) {
      S.picking = false;
      var at = {}, names = {}, added = 0, bad = [];
      rows.forEach(function (r) { names[r.id] = r.name; if (r.have) at[r.id] = r.have; });
      (d.suppliers || []).forEach(replaceSup);
      (d.results || []).forEach(function (x) {
        if (x.id) { at[x.supplier_id] = x.id; if (x.state === "added") added++; }
        else bad.push((names[x.supplier_id] || "A supplier") + " (" + x.error + ")");
      });
      if (added) setCount();
      var here = stillHere() && S.view === view;
      if (!d.ok) { S.err = d.error || "The suppliers could not be added."; if (here) draw(); return; }
      var ids = rows.map(function (r) { return at[r.id]; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
      rows.forEach(function (r) { if (at[r.id]) delete S.picked[r.id]; });
      if (S.sugg.data) S.sugg.data.suggestions = S.sugg.data.suggestions.filter(function (x) { return !at[x.supplier_id]; });
      var note = bad.length ? "Not added: " + bad.join(", ") + "." : "";
      if (!here) return;
      if (what === "add" || !ids.length) {
        S.msg = added ? added + (added === 1 ? " supplier was" : " suppliers were") + " added to your list." : ids.length ? "They are already in your list." : "";
        S.err = note; draw();
      } else if (what === "rfq") root.TFTeamRfq.start(ctx(), ids, { note: note, profile: pid });
      else openCompose(ids, {}, view, { note: note, profile: pid });
    });
  }

  function wireGo() {
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-go]"), function (b) {
      b.addEventListener("click", function () { go(b.getAttribute("data-go")); });
    });
  }

  // ── Supplier fields (add and edit share them) ─────────────────────────────────────────────────────────────
  function supplierFields(s, prefix) {
    s = s || {};
    var ids = (s.profiles || []).map(function (p) { return String(p.id); });
    // only the viewer's own companies are offered; a teammate's company this supplier is already linked to stays
    // listed (ticked) so saving the form does not drop that link
    var profs = (S.data.profiles || []).concat((s.profiles || []).filter(function (p) {
      return !(S.data.profiles || []).some(function (m) { return String(m.id) === String(p.id); });
    }));
    return '<label class="ts-wide">Supplier name *<input class="tm-in" id="' + prefix + 'Name" maxlength="160" value="' + esc(s.name) + '"></label>' +
      '<label>Companies House number<input class="tm-in" id="' + prefix + 'Cnum" maxlength="12" value="' + esc(s.company_number) + '" placeholder="e.g. 01234567"></label>' +
      '<label>Website<input class="tm-in" id="' + prefix + 'Web" maxlength="300" value="' + esc(s.website) + '" placeholder="example.co.uk"></label>' +
      '<label>Trades or services<input class="tm-in" id="' + prefix + 'Trades" value="' + esc((s.trades || []).join("; ")) + '" placeholder="Scaffolding; Access towers"></label>' +
      '<label>Region<input class="tm-in" id="' + prefix + 'Region" maxlength="300" value="' + esc(s.region) + '" placeholder="Essex"></label>' +
      '<label class="ts-wide">Address<input class="tm-in" id="' + prefix + 'Addr" maxlength="300" value="' + esc(s.address) + '"></label>' +
      '<label>Status<select class="tm-sel" id="' + prefix + 'Status">' + S.data.statuses.map(function (k) { return '<option value="' + k + '"' + ((s.status || "new") === k ? " selected" : "") + ">" + STATUS_LABEL[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>Rating<select class="tm-sel" id="' + prefix + 'Rating"><option value="">Not rated</option>' + [5, 4, 3, 2, 1].map(function (n) { return '<option value="' + n + '"' + (s.rating === n ? " selected" : "") + ">" + stars(n) + " (" + n + ")</option>"; }).join("") + "</select></label>" +
      '<label>Tags<input class="tm-in" id="' + prefix + 'Tags" value="' + esc((s.tags || []).join("; ")) + '" placeholder="CHAS; Local"></label>' +
      '<div class="ts-wide"><div class="tm-muted" style="margin:0 0 4px">Works for these companies (leave all unticked for any)</div><div class="ts-checks">' +
        (profs.length ? profs.map(function (p) { return '<label><input type="checkbox" data-prof="' + p.id + '"' + (ids.indexOf(String(p.id)) >= 0 ? " checked" : "") + "> " + esc(p.name) + "</label>"; }).join("") : '<span class="tm-muted">No company profiles in the team yet.</span>') +
      "</div></div>" +
      '<label class="ts-wide">Notes<textarea id="' + prefix + 'Notes" maxlength="4000">' + esc(s.notes) + "</textarea></label>";
  }

  function readSupplier(root_, prefix) {
    var v = function (id) { var el = root_.querySelector("#" + prefix + id); return el ? el.value : ""; };
    return {
      name: v("Name").trim(), company_number: v("Cnum").trim(), website: v("Web").trim(), trades: splitList(v("Trades")),
      region: v("Region").trim(), address: v("Addr").trim(), status: v("Status"), rating: v("Rating") ? +v("Rating") : null,
      tags: splitList(v("Tags")), notes: v("Notes"),
      profile_ids: Array.prototype.map.call(root_.querySelectorAll("[data-prof]:checked"), function (c) { return +c.getAttribute("data-prof"); })
    };
  }

  function contactFields(c, prefix) {
    c = c || {};
    return '<label>Name<input class="tm-in" id="' + prefix + 'CName" maxlength="120" value="' + esc(c.name) + '"></label>' +
      '<label>Role<input class="tm-in" id="' + prefix + 'CRole" maxlength="120" value="' + esc(c.role) + '" placeholder="Estimator"></label>' +
      '<label>Email<input class="tm-in" id="' + prefix + 'CEmail" type="email" maxlength="254" value="' + esc(c.email) + '"></label>' +
      '<label>Phone<input class="tm-in" id="' + prefix + 'CPhone" type="tel" maxlength="40" value="' + esc(c.phone) + '"></label>' +
      '<label>Mobile<input class="tm-in" id="' + prefix + 'CMobile" type="tel" maxlength="40" value="' + esc(c.mobile) + '"></label>' +
      '<label>LinkedIn<input class="tm-in" id="' + prefix + 'CLinked" maxlength="300" value="' + esc(c.linkedin) + '" placeholder="linkedin.com/in/…"></label>' +
      '<div class="ts-wide ts-checks">' +
        '<label><input type="checkbox" id="' + prefix + 'CWa"' + (c.whatsapp ? " checked" : "") + "> Uses WhatsApp on the mobile</label>" +
        '<label><input type="checkbox" id="' + prefix + 'CPrimary"' + (c.is_primary ? " checked" : "") + "> Main contact</label>" +
        '<label><input type="checkbox" id="' + prefix + 'CDnc"' + (c.do_not_contact ? " checked" : "") + "> Do not contact (they asked us not to)</label>" +
      "</div>";
  }

  function readContact(root_, prefix) {
    var v = function (id) { var el = root_.querySelector("#" + prefix + id); return el ? el.value.trim() : ""; };
    var ch = function (id) { var el = root_.querySelector("#" + prefix + id); return !!(el && el.checked); };
    return { name: v("CName"), role: v("CRole"), email: v("CEmail"), phone: v("CPhone"), mobile: v("CMobile"), linkedin: v("CLinked"),
             whatsapp: ch("CWa"), is_primary: ch("CPrimary"), do_not_contact: ch("CDnc") };
  }

  function dupHtml(r) {
    return '<div class="ts-dup">' + esc(r.error) + ' <button type="button" class="tm-btn" data-open-dup="' + r.duplicate.id + '">Open it</button> ' +
      '<button type="button" class="tm-btn" data-add-anyway>Add anyway</button></div>';
  }

  // ── Add by hand ────────────────────────────────────────────────────────────────────────────────────────────
  function drawAdd() {
    BODY.innerHTML = '<button type="button" class="tm-btn tm-btn--link ts-back" data-go="list">← All suppliers</button>' +
      '<div class="ts-head"><h3>Add a supplier</h3></div>' +
      '<div class="tm-card"><h3>Supplier</h3><div class="ts-form">' + supplierFields(null, "tsA") + "</div></div>" +
      '<div class="tm-card"><h3>First contact (optional)</h3><div class="ts-form">' + contactFields(null, "tsA") + "</div></div>" +
      '<div id="tsDup"></div>' + msgHtml() +
      '<div class="tm-row"><button type="button" class="tm-btn tm-btn--p" id="tsSave">Add supplier</button><button type="button" class="tm-btn" data-go="list">Cancel</button></div>';
    wireGo();
    BODY.querySelector("#tsAName").focus();
    var save = function (anyway) {
      var body = readSupplier(BODY, "tsA"), c = readContact(BODY, "tsA");
      if (!body.name) { S.err = "Give the supplier a name."; return redrawMsg(); }
      if (c.name || c.email || c.phone || c.mobile || c.linkedin) body.contacts = [c];
      if (anyway) body.allow_duplicate = true;
      busy("#tsSave", true);
      call("/api/team/suppliers", "POST", body).then(function (r) {
        busy("#tsSave", false);
        if (r.ok) { replaceSup(r.supplier); setCount(); go("card", r.id); S.msg = "Added to your team's list."; drawCard(); return; }
        if (r._status === 409 && r.duplicate) { showDup(r, function () { save(true); }); return; }
        S.err = r.error || "Could not add the supplier."; redrawMsg();
      });
    };
    BODY.querySelector("#tsSave").addEventListener("click", function () { save(false); });
  }

  function showDup(r, again) {
    var box = BODY.querySelector("#tsDup") || BODY.querySelector("[data-dup-box]");
    if (!box) return;
    box.innerHTML = dupHtml(r);
    box.querySelector("[data-open-dup]").addEventListener("click", function () { go("card", r.duplicate.id); });
    box.querySelector("[data-add-anyway]").addEventListener("click", again);
  }

  function busy(sel, on) { var b = BODY && BODY.querySelector(sel); if (b) { b.disabled = on; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); } }

  function redrawMsg() {
    var old = BODY.querySelectorAll(".tm-err[role=alert], .tm-ok[role=status]");
    Array.prototype.forEach.call(old, function (n) { n.remove(); });
    var anchor = BODY.querySelector("#tsMsg") || BODY.querySelector(".tm-row:last-child");
    var wrap = document.createElement("div"); wrap.innerHTML = msgHtml();
    while (wrap.firstChild) { if (anchor) anchor.parentNode.insertBefore(wrap.firstChild, anchor); else BODY.insertBefore(wrap.firstChild, BODY.firstChild); }
    S.err = ""; S.msg = "";
  }

  // ── Supplier card ──────────────────────────────────────────────────────────────────────────────────────────
  function drawCard() {
    var s = sup(S.openId);
    if (!s) { go("list"); return; }
    var edit = can("edit");
    var contacts = s.contacts || [];
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" data-go="list">← All suppliers</button>' +
      '<div class="ts-head"><h3>' + esc(s.name) + '</h3><span class="ts-pill ts-pill--' + esc(s.status) + '">' + esc(STATUS_LABEL[s.status]) + "</span>" +
      (s.rating ? '<span class="ts-stars" aria-label="' + s.rating + ' out of 5">' + stars(s.rating) + "</span>" : "") +
      (root.TFTeamSupExtras && s.ratings ? root.TFTeamSupExtras.ratingChip(s.ratings, true) : "") +
      (can("rfq") && root.TFTeamRfq && s.status !== "blocked" ? '<button type="button" class="tm-btn" id="tsAskQuote" style="margin-left:auto">Ask for a quote</button>' : "") + "</div>" +
      '<div id="tsMsg"></div>' + msgHtml() +
      '<div class="ts-grid"><div>' +
        '<div class="tm-card"><h3>Details</h3>' +
          (edit ? '<div class="ts-form">' + supplierFields(s, "tsE") + '</div><div data-dup-box></div><div class="tm-row" style="margin-top:10px"><button type="button" class="tm-btn tm-btn--p" id="tsSaveSup">Save details</button></div>'
                : detailsReadOnly(s)) +
        "</div>" +
        '<p class="tm-muted">Added by ' + esc(who(s.created_by)) + (s.source === "intel" ? " from Supplier intelligence" : s.source === "import" ? " from a CSV import" : "") +
          (s.updated_at ? " · last changed " + esc(String(s.updated_at).slice(0, 10)) + (s.updated_by ? " by " + esc(s.updated_by) : "") : "") + "</p>" +
        (can("manage") ? '<button type="button" class="tm-btn tm-btn--danger" style="color:#fff" id="tsDel">Delete supplier</button>' : "") +
      "</div><div>" +
        '<div class="tm-card"><h3>Contacts (' + contacts.length + ")</h3>" +
          (contacts.length ? contacts.map(function (c) { return contactHtml(c, edit); }).join("") : '<p class="tm-muted">No contacts yet.</p>') +
          (edit ? (S.editContact === "new" ? '<div class="ts-contact"><div class="ts-form">' + contactFields(null, "tsN") + '</div><div class="ts-cbtns"><button type="button" class="tm-btn tm-btn--p" id="tsCAdd">Add contact</button><button type="button" class="tm-btn" data-ccancel>Cancel</button></div></div>'
                  : '<button type="button" class="tm-btn" id="tsCNew">+ Add contact</button>') : "") +
        "</div>" +
        historyHtml(s) +
        (root.TFTeamSupDocs && root.TFTeamSupDocs.cardHtml ? root.TFTeamSupDocs.cardHtml(ctx(), s) : "") +
        (root.TFTeamSupExtras ? root.TFTeamSupExtras.ratingsHtml(ctx(), s) + root.TFTeamSupExtras.awardsHtml(ctx(), s) : "") +
        (edit && s.supplier_id && can("intel") ? '<div class="tm-card"><h3>Find contact details</h3><p class="tm-muted" style="margin:0 0 8px">Looks on the supplier\'s own website for a public email and phone number.</p>' +
          '<button type="button" class="tm-btn" id="tsFind">Find contact details</button><div id="tsFound">' + foundHtml(s) + "</div></div>" : "") +
      "</div></div>";
    BODY.innerHTML = h;
    wireGo();
    S.msg = ""; S.err = "";
    var aq = BODY.querySelector("#tsAskQuote");
    if (aq) aq.addEventListener("click", function () { root.TFTeamRfq.start(ctx(), [s.id]); });
    if (edit) wireCardEdit(s);
    wireHistory(s);
    if (root.TFTeamSupDocs && root.TFTeamSupDocs.wire) root.TFTeamSupDocs.wire(ctx(), s);
    if (root.TFTeamSupExtras) root.TFTeamSupExtras.wireRatings(ctx(), s);
    var del = BODY.querySelector("#tsDel");
    if (del) del.addEventListener("click", function () {
      // Live test 23 Dec: the text named only the contacts, but the database also deletes the rest (ON DELETE CASCADE).
      ask("Delete " + s.name + "?", "The supplier is removed from your team's list for everyone, with its " + contacts.length + " contact" + (contacts.length === 1 ? "" : "s") +
        ", contact history, documents and job ratings, and its quotes on your quote requests. This can't be undone.", "Delete", true).then(function (yes) {
        if (!yes) return;
        call("/api/team/suppliers/" + s.id, "DELETE").then(function (r) {
          if (!r.ok) { S.err = r.error || "Could not delete it."; return redrawMsg(); }
          S.data.suppliers = S.data.suppliers.filter(function (x) { return x.id !== s.id; });
          setCount(); go("list"); S.msg = s.name + " was deleted."; drawList();
        });
      });
    });
  }

  function detailsReadOnly(s) {
    var row = function (k, v) { return v ? "<div><span class=\"tm-muted\">" + k + ":</span> " + v + "</div>" : ""; };
    return row("Companies House", esc(s.company_number)) +
      row("Website", s.website ? '<a href="' + esc(s.website) + '" target="_blank" rel="noopener noreferrer">' + esc(s.website) + "</a>" : "") +
      row("Trades", (s.trades || []).map(esc).join(", ")) + row("Region", esc(s.region)) + row("Address", esc(s.address)) +
      row("Works for", (s.profiles || []).map(function (p) { return esc(p.name); }).join(", ") || "Any company") +
      row("Tags", (s.tags || []).map(esc).join(", ")) + (s.notes ? '<div style="white-space:pre-wrap;margin-top:6px">' + esc(s.notes) + "</div>" : "");
  }

  function contactHtml(c, edit) {
    if (S.editContact === c.id) {
      return '<div class="ts-contact" data-cid="' + c.id + '"><div class="ts-form">' + contactFields(c, "tsC") + '</div><div class="ts-cbtns"><button type="button" class="tm-btn tm-btn--p" data-csave="' + c.id + '">Save contact</button><button type="button" class="tm-btn" data-ccancel>Cancel</button></div></div>';
    }
    var line = [c.role, c.email, c.phone, c.mobile ? "Mobile " + c.mobile : ""].filter(Boolean).map(esc).join(" · ");
    return '<div class="ts-contact" data-cid="' + c.id + '"><h4>' + esc(c.name || c.role || "Contact") +
      (c.is_primary ? ' <span class="ts-chip">Main</span>' : "") + (c.do_not_contact ? ' <span class="ts-dnc">Do not contact</span>' : "") + "</h4>" +
      (line ? '<div class="ts-sub">' + line + "</div>" : "") + (c.do_not_contact ? "" : reachHtml(c)) +
      '<div class="ts-sub">Source: ' + esc({ manual: "added by hand", intel: "Supplier intelligence", website: "the supplier's website", "import": "CSV import" }[c.source] || c.source) + "</div>" +
      (edit ? '<div class="ts-cbtns"><button type="button" class="tm-btn" data-cedit="' + c.id + '">Edit</button><button type="button" class="tm-btn" data-cdel="' + c.id + '">Remove</button></div>' : "") +
      "</div>";
  }

  function foundHtml(s) {
    var f = S.found && S.found.id === s.id ? S.found : null;
    if (!f) return "";
    if (f.busy) return '<p class="tm-muted">Looking…</p>';
    if (f.error) return '<p class="tm-err">' + esc(f.error) + "</p>";
    var have = {};
    (s.contacts || []).forEach(function (c) { if (c.email) have[c.email.toLowerCase()] = 1; if (c.phone) have[digits(c.phone)] = 1; if (c.mobile) have[digits(c.mobile)] = 1; });
    var items = [];
    (f.emails || []).forEach(function (e) { e = typeof e === "string" ? e : (e && e.value) || ""; if (e) items.push({ kind: "email", value: e, have: !!have[e.toLowerCase()] }); });
    (f.phones || []).forEach(function (p) { p = typeof p === "string" ? p : (p && p.value) || ""; if (p) items.push({ kind: "phone", value: p, have: !!have[digits(p)] }); });
    if (!items.length) return '<p class="tm-muted">Nothing public was found' + (f.website ? " on " + esc(f.website) : "") + ".</p>";
    return '<ul class="ts-found">' + items.map(function (it, i) {
      return "<li>" + (it.kind === "email" ? "Email " : "Phone ") + esc(it.value) + " " + (it.have ? '<span class="tm-muted">already a contact</span>' : '<button type="button" class="tm-btn" data-found="' + i + '">Add as contact</button>') + "</li>";
    }).join("") + "</ul>" + (f.source_url ? '<p class="tm-muted">From <a href="' + esc(f.source_url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.source_url) + "</a></p>" : "");
  }

  function afterSave(r, okMsg) {
    if (!r.ok) { S.err = r.error || "Could not save."; redrawMsg(); return false; }
    replaceSup(r.supplier); setCount(); S.editContact = null; S.msg = okMsg; drawCard(); return true;
  }

  function wireCardEdit(s) {
    var saveSup = function (anyway) {
      var body = readSupplier(BODY, "tsE");
      if (!body.name) { S.err = "Give the supplier a name."; return redrawMsg(); }
      if (anyway) body.allow_duplicate = true;
      busy("#tsSaveSup", true);
      call("/api/team/suppliers/" + s.id, "PATCH", body).then(function (r) {
        busy("#tsSaveSup", false);
        if (r._status === 409 && r.duplicate) { showDup(r, function () { saveSup(true); }); return; }
        afterSave(r, "Details saved.");
      });
    };
    BODY.querySelector("#tsSaveSup").addEventListener("click", function () { saveSup(false); });
    var nw = BODY.querySelector("#tsCNew");
    if (nw) nw.addEventListener("click", function () { S.editContact = "new"; drawCard(); var n = BODY.querySelector("#tsNCName"); if (n) n.focus(); });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-ccancel]"), function (b) { b.addEventListener("click", function () { S.editContact = null; drawCard(); }); });
    var add = BODY.querySelector("#tsCAdd");
    if (add) add.addEventListener("click", function () {
      var c = readContact(BODY, "tsN");
      if (!(c.name || c.email || c.phone || c.mobile || c.linkedin)) { S.err = "Give the contact a name, an email, a phone number or a LinkedIn link."; return redrawMsg(); }
      add.disabled = true;
      call("/api/team/suppliers/" + s.id + "/contacts", "POST", c).then(function (r) { add.disabled = false; afterSave(r, "Contact added."); });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-cedit]"), function (b) {
      b.addEventListener("click", function () { S.editContact = +b.getAttribute("data-cedit"); drawCard(); var n = BODY.querySelector("#tsCCName"); if (n) n.focus(); });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-csave]"), function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        call("/api/team/suppliers/" + s.id + "/contacts/" + b.getAttribute("data-csave"), "PATCH", readContact(BODY, "tsC")).then(function (r) { b.disabled = false; afterSave(r, "Contact saved."); });
      });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-cdel]"), function (b) {
      b.addEventListener("click", function () {
        var cid = +b.getAttribute("data-cdel"), c = (s.contacts || []).filter(function (x) { return x.id === cid; })[0] || {};
        ask("Remove this contact?", (c.name || c.email || c.phone || "This contact") + " is removed from " + s.name + " for everyone in the team.", "Remove", true).then(function (yes) {
          if (yes) call("/api/team/suppliers/" + s.id + "/contacts/" + cid, "DELETE").then(function (r) { afterSave(r, "Contact removed."); });
        });
      });
    });
    var find = BODY.querySelector("#tsFind");
    if (find) find.addEventListener("click", function () {
      S.found = { id: s.id, busy: true }; BODY.querySelector("#tsFound").innerHTML = foundHtml(s); find.disabled = true;
      call("/api/suppliers/" + s.supplier_id + "/contacts/enrich", "POST").then(function (r) {
        var fc = r && r.found_contacts;
        S.found = r.ok && fc ? { id: s.id, emails: fc.emails || [], phones: fc.phones || [], website: fc.website, source_url: fc.source_url }
                             : { id: s.id, error: (r && r.error) || "The lookup did not work just now. Try again later." };
        if (!stillHere() || S.openId !== s.id) return;
        find.disabled = false;
        var box = BODY.querySelector("#tsFound"); box.innerHTML = foundHtml(s); wireFound(s);
      });
    });
    wireFound(s);
  }

  function wireFound(s) {
    var f = S.found;
    if (!f || f.id !== s.id) return;
    var items = [];
    (f.emails || []).forEach(function (e) { e = typeof e === "string" ? e : (e && e.value) || ""; if (e) items.push({ email: e }); });
    (f.phones || []).forEach(function (p) { p = typeof p === "string" ? p : (p && p.value) || ""; if (p) items.push({ phone: p }); });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-found]"), function (b) {
      b.addEventListener("click", function () {
        var it = items[+b.getAttribute("data-found")];
        b.disabled = true;
        call("/api/team/suppliers/" + s.id + "/contacts", "POST", { email: it.email || "", phone: it.phone || "", role: it.email ? (/^(info|enquiries|enquiry|contact|hello|office|sales|admin|mail)@/i.test(it.email) ? "General enquiries" : "") : "Office", source: "website" })
          .then(function (r) { afterSave(r, "Contact added."); });
      });
    });
  }

  // ── Contact history on the card (phase 2) ──────────────────────────────────────────────────────────────────
  function loadActivity(sid, force) {
    var a = S.act[sid];
    if (a && (a.busy || (a.data && !force))) return;
    S.act[sid] = { busy: true, data: a && a.data, err: "" };
    call("/api/team/suppliers/" + sid + "/activity").then(function (r) {
      S.act[sid] = r.ok ? { data: r, busy: false } : { busy: false, data: null, err: r.error || "The history could not load." };
      if (stillHere() && S.view === "card" && S.openId === sid) { var box = BODY.querySelector("#tsHist"); if (box) { box.outerHTML = historyHtml(sup(sid)); wireHistory(sup(sid)); } }
    });
  }

  function entryHtml(a, me) {
    var by = a.by_user ? esc(who(a.by_user)) : "";
    var head = '<span class="ts-kind ts-kind--' + esc(a.kind) + '">' + esc(KIND_LABEL[a.kind] || a.kind) + "</span>" +
      (a.direction === "in" ? ' <span class="tm-muted">from them</span>' : "") +
      (a.contact_name ? " · " + esc(a.contact_name) : "") + (a.outcome ? " · " + esc(OUTCOME_LABEL[a.outcome] || a.outcome) : "") +
      (a.status === "failed" ? ' · <span class="ts-dnc">Not sent</span>' : a.kind === "email" && a.direction === "in" && a.mail_account_id ? ' <span class="tm-muted">· reply read from ' + (a.by_user === me ? "your" : esc(who(a.by_user)) + "'s") + " mailbox</span>"
        : a.kind === "email" && a.mail_account_id ? ' <span class="tm-muted">· sent from TenderFlow</span>' : "");
    var incoming = a.kind === "email" && a.direction === "in" && a.mail_account_id;
    var body = incoming
      ? (a.subject ? '<div class="ts-esub">' + esc(a.subject) + "</div>" : "") + (a.to_address ? '<div class="ts-sub">From ' + esc(a.to_address) + "</div>" : "") +
        (a.body ? '<div class="ts-ebody">' + esc(a.body) + "</div>" : '<div class="ts-sub">No text in the reply (it may be only an attachment).</div>')
      : a.kind === "email" && a.mail_account_id
      ? (a.subject ? '<div class="ts-esub">' + esc(a.subject) + "</div>" : "") + (a.to_address ? '<div class="ts-sub">To ' + esc(a.to_address) + "</div>" : "") +
        (a.body ? '<details><summary>Show the email</summary><div class="ts-ebody">' + esc(a.body) + "</div></details>" : "")
      : (a.subject ? '<div class="ts-esub">' + esc(a.subject) + "</div>" : "") + (a.body ? '<div class="ts-ebody">' + esc(a.body) + "</div>" : "");
    var canDel = can("contact") && !(a.kind === "email" && a.mail_account_id && a.direction !== "in") && (a.by_user === me || can("manage"));
    return '<li class="ts-ev"><div class="ts-evh">' + head + '<span class="ts-sp"></span><span class="tm-muted">' + esc(ago(a.at)) + (by ? " · " + by : "") + "</span>" +
      (canDel ? '<button type="button" class="tm-btn tm-btn--link" data-adel="' + a.id + '" aria-label="Remove this entry">Remove</button>' : "") + "</div>" +
      body + (a.error ? '<div class="tm-err">' + esc(a.error) + "</div>" : "") + (a.task_id ? '<div class="ts-sub">Follow-up task added</div>' : "") + "</li>";
  }

  function logFormHtml(s) {
    var L = S.log || {}, cs = s.contacts || [];
    var kinds = [["call", "Phone call"], ["whatsapp", "WhatsApp"], ["linkedin", "LinkedIn message"], ["meeting", "Meeting"], ["email", "Email sent from my own mail"], ["note", "Note"]];
    return '<div class="ts-log" id="tsLog"><div class="ts-form">' +
      '<label>What happened<select class="tm-sel" id="tsLogKind">' + kinds.map(function (k) { return '<option value="' + k[0] + '"' + ((L.kind || "call") === k[0] ? " selected" : "") + ">" + k[1] + "</option>"; }).join("") + "</select></label>" +
      '<label>With<select class="tm-sel" id="tsLogContact"><option value="">The supplier</option>' + cs.map(function (c) { return '<option value="' + c.id + '"' + (String(L.contact_id) === String(c.id) ? " selected" : "") + ">" + esc(c.name || c.role || c.email || c.phone || "Contact") + "</option>"; }).join("") + "</select></label>" +
      '<label id="tsLogOutWrap"' + ((L.kind || "call") === "call" ? "" : " hidden") + '>How it went<select class="tm-sel" id="tsLogOutcome"><option value="">Choose…</option>' +
        Object.keys(OUTCOME_LABEL).map(function (k) { return '<option value="' + k + '">' + OUTCOME_LABEL[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>Who started it<select class="tm-sel" id="tsLogDir"><option value="out">We contacted them</option><option value="in">They contacted us</option></select></label>' +
      '<label class="ts-wide">Note<textarea id="tsLogNote" maxlength="2000" placeholder="What was said, prices or dates mentioned…"></textarea></label>' +
      (can("tasks") ? '<label>Follow up on (optional)<input class="tm-in" type="date" id="tsLogDue"></label>' +
        '<div class="ts-quick"><span class="tm-muted">Quick:</span> <button type="button" class="tm-btn tm-btn--link" data-due="2">In 2 days</button><button type="button" class="tm-btn tm-btn--link" data-due="7">In a week</button></div>' : "") +
      '</div><div class="ts-cbtns"><button type="button" class="tm-btn tm-btn--p" id="tsLogSave">Save to history</button><button type="button" class="tm-btn" id="tsLogCancel">Cancel</button></div></div>';
  }

  function historyHtml(s) {
    if (!s) return "";
    var a = S.act[s.id];
    if (!a) loadActivity(s.id);
    a = S.act[s.id] || {};
    var d = a.data, me = (root.TFTeam && root.TFTeam.data && root.TFTeam.data() && root.TFTeam.data().me) || "";
    var hasEmail = (s.contacts || []).some(function (c) { return c.email && !c.do_not_contact; });
    var h = '<div class="tm-card" id="tsHist"><h3>Contact history</h3>' +
      (can("contact") ? '<div class="ts-cbtns" style="margin:0 0 10px">' +
        (hasEmail && s.status !== "blocked" ? '<button type="button" class="tm-btn tm-btn--p" id="tsHistMail">Email</button>' : "") +
        (S.log ? "" : '<button type="button" class="tm-btn" id="tsHistLog">Log a call or note</button>') +
        (root.TFTeamSupExtras ? root.TFTeamSupExtras.historyButtons(ctx(), s) : "") + "</div>" : "") +
      (root.TFTeamSupExtras ? root.TFTeamSupExtras.historyPanel(ctx(), s) : "") +
      (s.status === "blocked" && can("contact") ? '<p class="tm-muted" style="margin:0 0 8px">This supplier is marked Blocked, so it can\'t be emailed from here.</p>' : "") +
      (S.log && can("contact") ? logFormHtml(s) : "");
    var fus = d ? (d.follow_ups || []).filter(function (t) { return !t.done; }) : [];
    if (fus.length) {
      h += '<div class="ts-fus"><strong>Follow-ups</strong><ul>' + fus.map(function (t) {
        return '<li>' + (can("tasks") ? '<label><input type="checkbox" data-fudone="' + t.id + '"> ' : "") + esc(t.title) +
          (t.due ? ' <span class="ts-chip ts-fu">' + esc(shortDate(t.due)) + "</span>" : "") + (t.assignee ? ' <span class="tm-muted">' + esc(t.assignee) + "</span>" : "") +
          (can("tasks") ? "</label>" : "") + "</li>";
      }).join("") + "</ul></div>";
    }
    if (a.busy && !d) h += '<p class="tm-muted">Loading the history…</p>';
    else if (a.err) h += '<p class="tm-err">' + esc(a.err) + "</p>";
    else if (d && !d.activity.length) h += '<p class="tm-muted">Nothing yet. Emails sent from here, and calls and notes you log, show up here for the whole team.</p>';
    else if (d) h += '<ul class="ts-tl">' + d.activity.map(function (x) { return entryHtml(x, me); }).join("") + "</ul>";
    return h + "</div>";
  }

  function afterActivity(s, r, okMsg) {
    if (!r.ok) { S.err = r.error || "Could not save."; redrawMsg(); return; }
    S.act[s.id] = { data: { activity: r.activity, follow_ups: r.follow_ups || (S.act[s.id] && S.act[s.id].data && S.act[s.id].data.follow_ups) || [] }, busy: false };
    if (r.supplier) replaceSup(r.supplier);
    S.log = null; S.msg = okMsg; drawCard();
  }

  function wireHistory(s) {
    if (!s || !BODY) return;
    var mail = BODY.querySelector("#tsHistMail");
    if (mail) mail.addEventListener("click", function () { openCompose([s.id], {}, "card"); });
    if (root.TFTeamSupExtras) root.TFTeamSupExtras.wireHistory(ctx(), s);
    var lg = BODY.querySelector("#tsHistLog");
    if (lg) lg.addEventListener("click", function () { S.log = { kind: "call" }; drawCard(); var k = BODY.querySelector("#tsLogKind"); if (k) k.focus(); });
    var kind = BODY.querySelector("#tsLogKind");
    if (kind) kind.addEventListener("change", function () { var w = BODY.querySelector("#tsLogOutWrap"); if (w) w.hidden = kind.value !== "call"; S.log.kind = kind.value; });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-due]"), function (b) {
      b.addEventListener("click", function () { var i = BODY.querySelector("#tsLogDue"); if (i) i.value = addDays(+b.getAttribute("data-due")); });
    });
    var cancel = BODY.querySelector("#tsLogCancel");
    if (cancel) cancel.addEventListener("click", function () { S.log = null; drawCard(); });
    var save = BODY.querySelector("#tsLogSave");
    if (save) save.addEventListener("click", function () {
      var v = function (id) { var n = BODY.querySelector(id); return n ? n.value : ""; };
      var body = { kind: v("#tsLogKind"), contact_id: v("#tsLogContact") || null, outcome: v("#tsLogKind") === "call" ? v("#tsLogOutcome") : "",
                   direction: v("#tsLogDir"), note: v("#tsLogNote").trim(), follow_up: v("#tsLogDue") };
      if (body.kind === "note" && !body.note) { S.err = "Write the note."; return redrawMsg(); }
      save.disabled = true;
      call("/api/team/suppliers/" + s.id + "/activity", "POST", body).then(function (r) {
        save.disabled = false;
        afterActivity(s, r, r.task_id ? "Saved, and a follow-up task was added to Team Tasks." : "Saved to the history.");
      });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-adel]"), function (b) {
      b.addEventListener("click", function () {
        ask("Remove this entry?", "It is removed from the supplier's history for everyone in the team.", "Remove", true).then(function (yes) {
          if (!yes) return;
          call("/api/team/suppliers/" + s.id + "/activity/" + b.getAttribute("data-adel"), "DELETE").then(function (r) { afterActivity(s, r, "Entry removed."); });
        });
      });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-fudone]"), function (cb) {
      cb.addEventListener("change", function () {
        cb.disabled = true;
        call("/api/team/tasks/" + cb.getAttribute("data-fudone"), "PATCH", { done: true }).then(function (r) {
          if (!r.ok) { cb.disabled = false; cb.checked = false; S.err = r.error || "Could not tick it off."; return redrawMsg(); }
          load();   // the list's follow-up counts
          loadActivity(s.id, true);
        });
      });
    });
  }

  // ── Email composer (phase 2) ───────────────────────────────────────────────────────────────────────────────
  function loadMail(force) {
    if (S.mailBusy || (S.mail && !force)) return;
    S.mailBusy = true;
    call("/api/team/suppliers/mail-setup").then(function (r) {
      S.mailBusy = false;
      S.mail = r.ok ? r : { error: r.error || "Email settings could not load." };
      if (stillHere() && (S.view === "email" || S.view === "rfqsend" || S.view === "rfq")) draw();
    });
  }
  if (typeof document !== "undefined") document.addEventListener("connections:changed", function () { if (S.mail) loadMail(true); });

  // opts (from a quote request): {template, tender, profile, backId}
  function openCompose(ids, pick, back, opts) {
    var o = opts || {};
    var first = sup(ids[0]) || {};
    var prof = o.profile || (first.profiles && first.profiles[0] && first.profiles[0].id) || S.f.profile || ((S.data.profiles || [])[0] || {}).id || "";
    S.compose = { ids: ids.slice(), pick: pick || {}, back: back || (S.view === "card" ? "card" : "list"), backId: o.backId || S.openId,
                  template: o.template || "", subject: "", body: "", tender: o.tender || "", deadline: "", account: "", profile: prof ? String(prof) : "", follow: "", result: null, busy: false };
    S.view = "email"; S.msg = ""; S.err = o.note || "";
    drawCompose();
    if (BODY && BODY.scrollIntoView && BODY.getBoundingClientRect().top < 0) BODY.scrollIntoView({ block: "start" });
  }

  function composeTargets() {
    var C = S.compose, ok = [], skipped = [];
    C.ids.forEach(function (id) {
      var s = sup(id), p = pickContact(s, C.pick[id]);
      if (p.contact) ok.push({ s: s, c: p.contact }); else skipped.push({ s: s, why: p.why });
    });
    return { ok: ok, skipped: skipped };
  }

  function composeAccount() {
    var M = S.mail || {}, acc = (M.accounts || []).filter(function (a) { return a.verified; });
    return acc.filter(function (a) { return String(a.id) === String(S.compose.account); })[0] || acc[0] || null;
  }
  function composeCompany() {
    var p = (S.data.profiles || []).filter(function (x) { return String(x.id) === String(S.compose.profile); })[0];
    return p ? p.name : "";
  }

  function previewHtml() {
    var C = S.compose, t = composeTargets(), acc = composeAccount();
    if (!t.ok.length) return '<p class="tm-muted">Nobody in this email can be reached by email.</p>';
    var x = t.ok[0], company = composeCompany();
    var vals = mergeValues(x.s, x.c, company, acc ? acc.from_name : "", C.tender, C.deadline);
    var sub = fillTemplate(C.subject, vals), body = fillTemplate(C.body, vals);
    var missing = sub.missing.concat(body.missing).filter(function (m, i, a) { return a.indexOf(m) === i; });
    var optOut = String((S.mail && S.mail.opt_out) || "").replace("{company}'s", company ? company + "'s" : "our");
    return (missing.length ? '<div class="tm-err" role="alert">Fill in ' + missing.map(function (m) { return FIELD_LABEL[m]; }).join(", ") + ", or take it out of the email.</div>" : "") +
      '<div class="ts-prev"><div class="ts-sub">Preview for ' + esc(x.s.name) + (t.ok.length > 1 ? " (each supplier gets its own names filled in)" : "") + "</div>" +
      "<div><strong>To:</strong> " + esc((x.c.name ? x.c.name + " " : "") + "<" + x.c.email + ">") + "</div>" +
      (acc ? "<div><strong>From:</strong> " + esc((acc.from_name ? acc.from_name + " " : "") + "<" + acc.from_email + ">") + "</div>" : "") +
      "<div><strong>Subject:</strong> " + esc(sub.text) + "</div>" +
      '<div class="ts-ebody">' + esc(body.text + optOut) + "</div></div>";
  }

  function drawCompose() {
    var C = S.compose;
    if (!C) { go("list"); return; }
    if (!S.mail) loadMail();
    var M = S.mail, t = composeTargets();
    var backLabel = C.back === "rfq" ? "← Quote request" : C.back === "card" && sup(C.backId) ? "← " + sup(C.backId).name : C.back === "intel" ? "← Search results" : "← All suppliers";
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" id="tsCBack">' + esc(backLabel) + "</button>" +
      '<div class="ts-head"><h3>Email ' + (C.ids.length === 1 ? esc((sup(C.ids[0]) || {}).name || "supplier") : C.ids.length + " suppliers") + "</h3></div>" +
      '<div id="tsMsg"></div>' + msgHtml();
    if (C.result) { BODY.innerHTML = h + resultHtml(C.result); wireCompose(); S.msg = ""; S.err = ""; return; }
    if (!M || S.mailBusy) { BODY.innerHTML = h + '<p class="tm-muted">Loading your email settings…</p>'; wireCompose(); return; }
    if (M.error) { BODY.innerHTML = h + '<p class="tm-err">' + esc(M.error) + "</p>"; wireCompose(); return; }
    var accounts = (M.accounts || []).filter(function (a) { return a.verified; });
    // who it goes to
    h += '<div class="tm-card"><h3>To</h3><ul class="ts-rcpt">' + t.ok.map(function (x) {
      var opts = (x.s.contacts || []).filter(function (c) { return c.email && !c.do_not_contact; });
      return "<li><strong>" + esc(x.s.name) + "</strong> " + (opts.length > 1
        ? '<select class="tm-sel" data-rc="' + x.s.id + '" aria-label="Contact at ' + esc(x.s.name) + '">' + opts.map(function (c) { return '<option value="' + c.id + '"' + (c.id === x.c.id ? " selected" : "") + ">" + esc((c.name || c.role || "Contact") + " <" + c.email + ">") + "</option>"; }).join("") + "</select>"
        : '<span class="tm-muted">' + esc((x.c.name ? x.c.name + " " : "") + "<" + x.c.email + ">") + "</span>") +
        (C.ids.length > 1 ? ' <button type="button" class="tm-btn tm-btn--link" data-rdrop="' + x.s.id + '" aria-label="Leave ' + esc(x.s.name) + ' out">Leave out</button>' : "") + "</li>";
    }).join("") + t.skipped.map(function (x) {
      return '<li class="ts-skip"><strong>' + esc(x.s ? x.s.name : "A supplier") + '</strong> <span class="tm-muted">won\'t be emailed: ' + esc(x.why) + "</span></li>";
    }).join("") + "</ul></div>";
    if (!M.available) {
      BODY.innerHTML = h + '<div class="tm-card"><p class="tm-err">Sending email is not switched on for this server yet. Ask your administrator.</p>' + mailtoHtml(t) + "</div>";
      wireCompose(); return;
    }
    if (!accounts.length) {
      BODY.innerHTML = h + '<div class="tm-card"><h3>Set up your email account first</h3><p class="tm-muted">Emails go from your own mailbox (Gmail, Outlook or any other), so replies come straight to you. You set it up once in Connections.</p>' +
        (root.TFConnections && root.TFConnections.open ? '<button type="button" class="tm-btn tm-btn--p" id="tsOpenConn">Open Connections</button>' : "") +
        mailtoHtml(t) + "</div>";
      wireCompose(); return;
    }
    if (!C.subject && !C.body) useTemplate(C.template || "intro");
    var left = Math.max(0, (M.per_user_daily || 50) - (M.sent_today || 0));
    h += '<div class="ts-grid"><div><div class="tm-card"><h3>Message</h3><div class="ts-form">' +
      '<label>Send from<select class="tm-sel" id="tsCAcc">' + accounts.map(function (a) { return '<option value="' + a.id + '"' + (String(C.account) === String(a.id) ? " selected" : "") + ">" + esc(a.from_email) + " (" + Math.max(0, a.daily_cap - a.sent_today) + " left today)</option>"; }).join("") + "</select></label>" +
      '<label>On behalf of<select class="tm-sel" id="tsCProf"><option value="">No company</option>' + profileOptions(C.profile, false) + "</select></label>" +
      '<label>Template<select class="tm-sel" id="tsCTpl">' + (M.templates || []).map(function (x) { return '<option value="' + x.id + '"' + (C.template === x.id ? " selected" : "") + ">" + esc(x.label) + "</option>"; }).join("") + "</select></label>" +
      '<label>Tender<input class="tm-in" id="tsCTender" maxlength="200" value="' + esc(C.tender) + '" placeholder="e.g. Roof repairs, Colchester schools"></label>' +
      '<label>Reply by<input class="tm-in" id="tsCDeadline" maxlength="60" value="' + esc(C.deadline) + '" placeholder="e.g. Friday 9 January"></label>' +
      (can("tasks") ? '<label>Follow-up task on (optional)<input class="tm-in" type="date" id="tsCFollow" value="' + esc(C.follow) + '"></label>' : "") +
      '<label class="ts-wide">Subject<input class="tm-in" id="tsCSubject" maxlength="200" value="' + esc(C.subject) + '"></label>' +
      '<label class="ts-wide">Message<textarea id="tsCBody" rows="12" maxlength="10000">' + esc(C.body) + "</textarea></label>" +
      '<p class="ts-wide tm-muted" style="margin:0">Words in {curly brackets} are filled in for each supplier: ' + MERGE_FIELDS.map(function (f) { return "{" + f + "}"; }).join(" ") +
        ". A line saying how to opt out is added at the end of every email.</p>" +
      '</div><div class="tm-row" style="margin-top:12px"><button type="button" class="tm-btn tm-btn--p" id="tsCSend"' + (t.ok.length && !C.busy ? "" : " disabled") + (C.busy ? ' aria-busy="true"' : "") + ">" +
        (C.busy ? "Sending…" : "Send " + (t.ok.length === 1 ? "email" : t.ok.length + " emails")) + "</button>" +
        '<span class="tm-muted">You can send ' + left + " more supplier email" + (left === 1 ? "" : "s") + " today.</span></div></div></div>" +
      '<div><div class="tm-card"><h3>Preview</h3><div id="tsCPrev">' + previewHtml() + "</div></div></div></div>";
    BODY.innerHTML = h;
    S.msg = ""; S.err = "";
    wireCompose();
  }

  function mailtoHtml(t) {
    if (!t.ok.length) return "";
    return '<p class="tm-muted" style="margin:10px 0 4px">Or write from your own mail program, then log it on the supplier\'s card:</p><ul class="ts-rcpt">' +
      t.ok.map(function (x) { return '<li><a href="mailto:' + esc(x.c.email) + '">' + esc(x.s.name) + " &lt;" + esc(x.c.email) + "&gt;</a></li>"; }).join("") + "</ul>";
  }

  function useTemplate(id) {
    var C = S.compose, tpl = ((S.mail && S.mail.templates) || []).filter(function (x) { return x.id === id; })[0];
    if (!tpl) return;
    C.template = id; C.subject = tpl.subject; C.body = tpl.body;
  }

  function resultHtml(r) {
    var h = '<div class="tm-card">';
    if (r.sent && r.sent.length) h += '<div class="tm-ok" role="status">Sent ' + r.sent.length + " email" + (r.sent.length === 1 ? "" : "s") + (r.from ? " from " + esc(r.from) : "") + ". Each one is on the supplier's history.</div>" +
      '<ul class="ts-rcpt">' + r.sent.map(function (x) { return "<li>" + esc(x.name) + ' <span class="tm-muted">' + esc(x.to) + "</span></li>"; }).join("") + "</ul>";
    if (r.failed && r.failed.length) h += '<div class="tm-err" role="alert">Not sent:</div><ul class="ts-rcpt">' + r.failed.map(function (x) { return "<li>" + esc(x.name) + ' <span class="tm-muted">' + esc(x.reason) + "</span></li>"; }).join("") + "</ul>";
    if (r.skipped && r.skipped.length) h += '<p class="tm-muted" style="margin:10px 0 4px">Left out:</p><ul class="ts-rcpt">' + r.skipped.map(function (x) { return "<li>" + esc(x.name || "A supplier") + ' <span class="tm-muted">' + esc(x.reason) + "</span></li>"; }).join("") + "</ul>";
    (r.warnings || []).forEach(function (w) { h += '<p class="tm-muted">' + esc(w) + "</p>"; });
    return h + '<div class="tm-row" style="margin-top:12px"><button type="button" class="tm-btn tm-btn--p" id="tsCDone">Done</button></div></div>';
  }

  function composeBack() {
    var C = S.compose; S.compose = null;
    if (C && C.back === "rfq" && root.TFTeamRfq) root.TFTeamRfq.open(ctx(), C.backId);
    else if (C && C.back === "card" && sup(C.backId)) go("card", C.backId); else go(C && C.back === "intel" ? "intel" : "list");
  }

  function wireCompose() {
    var C = S.compose;
    var back = BODY.querySelector("#tsCBack"); if (back) back.addEventListener("click", composeBack);
    var done = BODY.querySelector("#tsCDone"); if (done) done.addEventListener("click", composeBack);
    var oc = BODY.querySelector("#tsOpenConn");
    if (oc) oc.addEventListener("click", function () { root.TFConnections.open(oc, "mail"); });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-rc]"), function (sel) {
      sel.addEventListener("change", function () { C.pick[+sel.getAttribute("data-rc")] = +sel.value; refreshPreview(); });
    });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-rdrop]"), function (b) {
      b.addEventListener("click", function () { var id = +b.getAttribute("data-rdrop"); C.ids = C.ids.filter(function (x) { return x !== id; }); readCompose(); drawCompose(); });
    });
    var tpl = BODY.querySelector("#tsCTpl");
    if (tpl) tpl.addEventListener("change", function () { readCompose(); useTemplate(tpl.value); drawCompose(); });
    ["#tsCAcc", "#tsCProf", "#tsCTender", "#tsCDeadline", "#tsCSubject", "#tsCBody", "#tsCFollow"].forEach(function (sel) {
      var el = BODY.querySelector(sel); if (el) el.addEventListener(el.tagName === "SELECT" ? "change" : "input", function () { readCompose(); refreshPreview(); });
    });
    var send = BODY.querySelector("#tsCSend");
    if (send) send.addEventListener("click", function () {
      readCompose();
      var t = composeTargets(), acc = composeAccount();
      if (!t.ok.length || !acc) return;
      var vals = mergeValues(t.ok[0].s, t.ok[0].c, composeCompany(), acc.from_name, C.tender, C.deadline);
      var miss = fillTemplate(C.subject, vals).missing.concat(fillTemplate(C.body, vals).missing);
      if (miss.length) { S.err = "Fill in " + miss.filter(function (m, i, a) { return a.indexOf(m) === i; }).map(function (m) { return FIELD_LABEL[m]; }).join(", ") + ", or take it out of the email."; return redrawMsg(); }
      if (!C.subject.trim() || !C.body.trim()) { S.err = "Write a subject and a message."; return redrawMsg(); }
      var n = t.ok.length;
      ask("Send " + (n === 1 ? "this email" : n + " emails") + "?", (n === 1 ? "It goes to " + t.ok[0].s.name : "Each of the " + n + " suppliers gets its own email") + ", from " + acc.from_email + ". Replies come to that mailbox.", "Send", false).then(function (yes) {
        if (!yes) return;
        C.busy = true; drawCompose();
        sendInParts(t.ok, (S.mail && S.mail.max_bulk) || 25, function (part) {
          return call("/api/team/suppliers/email", "POST", {
            recipients: part.map(function (x) { return { supplier_id: x.s.id, contact_id: x.c.id }; }),
            subject: C.subject, body: C.body, account_id: acc.id, profile_id: C.profile || null, tender: C.tender, deadline: C.deadline, follow_up: C.follow
          });
        }).then(function (r) {
          C.busy = false;
          if (!r.sent && !r.failed) { S.err = r.error || "The email could not be sent."; if (stillHere() && S.view === "email") drawCompose(); return; }
          (r.suppliers || []).forEach(function (s) { replaceSup(s); delete S.act[s.id]; });
          (r.sent || []).forEach(function (x) { delete S.sel[x.supplier_id]; });
          C.result = r; loadMail(true);
          if (stillHere() && S.view === "email") drawCompose();
        });
      });
    });
  }

  function readCompose() {
    var C = S.compose, v = function (id) { var n = BODY.querySelector(id); return n ? n.value : null; };
    var map = { account: "#tsCAcc", profile: "#tsCProf", tender: "#tsCTender", deadline: "#tsCDeadline", subject: "#tsCSubject", body: "#tsCBody", follow: "#tsCFollow" };
    Object.keys(map).forEach(function (k) { var x = v(map[k]); if (x !== null) C[k] = x; });
  }
  function refreshPreview() { var p = BODY.querySelector("#tsCPrev"); if (p) p.innerHTML = previewHtml(); }

  // ── Add from Supplier intelligence ─────────────────────────────────────────────────────────────────────────
  // byName: /api/suppliers/search, byTrade: /api/team/suppliers/by-trade. Name matches come first (someone typing a name
  // wants that company); then the suppliers that won work of that trade, each once (same id or company number).
  function mergeIntelResults(byName, byTrade) {
    var nameOk = byName && byName.ok, tradeOk = byTrade && byTrade.ok;
    if (!nameOk && !tradeOk) return { ok: false, error: (byName && byName.error) || (byTrade && byTrade.error) || "The search did not work just now." };
    var out = [], ids = {}, nums = {};
    var add = function (r, why) {
      var cnum = r.company_number && r.company_number !== "Not available" ? String(r.company_number) : "";
      if ((r.id && ids[r.id]) || (cnum && nums[cnum])) return;
      if (r.id) ids[r.id] = 1;
      if (cnum) nums[cnum] = 1;
      out.push(Object.assign({}, r, { why: why }));
    };
    (nameOk ? byName.suppliers || [] : []).forEach(function (r) { add(r, "name"); });
    (tradeOk ? byTrade.suppliers || [] : []).forEach(function (r) { add(r, "trade"); });
    return { ok: true, results: out.slice(0, tradeOk && byTrade.place ? 50 : 40), place: tradeOk && byTrade.place ? String(byTrade.place) : "", trade: tradeOk && byTrade.trade ? String(byTrade.trade) : "" };
  }

  // Where each result already is in the team's list (by its Supplier intelligence id or Companies House number)
  function intelRows() {
    var inList = {};
    (S.data.suppliers || []).forEach(function (s) { if (s.supplier_id) inList[s.supplier_id] = s.id; if (s.company_number) inList["c" + s.company_number] = s.id; });
    return (S.intel.results || []).map(function (r) {
      var cnum = r.company_number && r.company_number !== "Not available" ? r.company_number : "";
      return { id: r.id, name: r.name, email: r.email, have: inList[r.id] || (cnum && inList["c" + cnum]) || 0 };
    });
  }

  function drawIntel() {
    var I = S.intel, found = intelRows();
    var profs = S.data.profiles || [];
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" data-go="list">← All suppliers</button>' +
      '<div class="ts-head"><h3>Add from Supplier intelligence</h3></div>' +
      '<p class="tm-muted" style="margin-top:0">Search the companies that have won public contracts, by name, trade or Companies House number. Their public contact details are copied in.</p><div id="tsFor"></div>' +
      '<div class="ts-bar"><input class="tm-in" id="tsIQ" type="search" placeholder="e.g. scaffolding, roofing in Kent, 01234567" value="' + esc(I.q) + '" aria-label="Search Supplier intelligence">' +
      '<button type="button" class="tm-btn tm-btn--p" id="tsIGo">Search</button>' +
      (profs.length ? '<select class="tm-sel" id="tsIProf" aria-label="Works for company"><option value="">Works for any company</option>' + profileOptions(I.profile || "", false) + "</select>" : "") +
      "</div>" + msgHtml() + '<div id="tsIRes">';
    if (I.busy) h += '<p class="tm-muted">Searching…</p>';
    else if (I.error) h += '<p class="tm-err">' + esc(I.error) + "</p>";
    else if (I.results && !I.results.length) h += '<p class="tm-muted">' + esc(I.place ? "No supplier of " + I.trade + " found in or near " + I.place + ". Try the trade on its own." : "No supplier found. Try one word, such as the trade.") + "</p>";
    else if (I.results) {
      if (I.place) h += '<p class="tm-muted" id="tsIPlace">' + esc("Suppliers of " + I.trade + " in or near " + I.place + ", or with contracts there") + "</p>";
      var restAt = I.place ? I.results.findIndex(function (r) { return r.located === false; }) : -1;
      h += pickBarHtml(found) + '<table class="tm-tbl ts-tbl ts-intel"><thead><tr><th class="ts-selc"></th><th>Supplier</th><th class="ts-hide-sm">Region</th><th>Contact on record</th><th class="ts-hide-sm">Awards</th><th></th></tr></thead><tbody>' +
        I.results.map(function (r, i) {
          var cnum = r.company_number && r.company_number !== "Not available" ? r.company_number : "";
          var have = found[i].have;
          var won = r.why === "trade" && r.example
            ? '<div class="ts-sub">' + (+r.matching_awards || 0) + " matching contract" + (+r.matching_awards === 1 ? "" : "s") + ", e.g. " + esc(r.example) + "</div>" : "";
          // why a company is in a "trade in place" list: where it is, and what it won there
          if (r.based) won += '<div class="ts-sub">' + esc("Based in or near " + I.place) + "</div>";
          if (r.here) won += '<div class="ts-sub">' + esc(r.here + (r.here === 1 ? " contract" : " contracts") + " in " + I.place) + "</div>";
          return (i === restAt ? '<tr><td colspan="6"><b>Location not on record</b><div class="ts-sub">These won work of this kind, but nothing says where they are based.</div></td></tr>' : "") +
            "<tr>" + pickCell(r.id, r.name) + "<td><div class=\"ts-name\">" + esc(r.name) + '</div><div class="ts-sub">' + esc(cnum ? "No. " + cnum : "No Companies House number") + "</div>" + won + "</td>" +
            '<td class="ts-hide-sm">' + esc(r.region || "") + "</td>" +
            "<td>" + esc([r.email, r.phone].filter(Boolean).join(" · ") || "None on record") + "</td>" +
            '<td class="ts-hide-sm">' + (+r.total_awards || 0) + "</td>" +
            "<td>" + (have ? '<button type="button" class="tm-btn" data-iopen="' + have + '">In your list</button>' : '<button type="button" class="tm-btn tm-btn--p" data-iadd="' + i + '">Add</button>') + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    BODY.innerHTML = h + "</div>";
    if (root.TFTeamRfq) root.TFTeamRfq.forBar(ctx(), BODY.querySelector("#tsFor"));
    S.msg = ""; S.err = "";   // shown once: ticking a box draws the page again
    wireGo();
    wirePick(BODY, intelRows, function () { return I.profile; }, drawIntel);
    var q = BODY.querySelector("#tsIQ");
    var run = function () {
      I.q = q.value.trim();
      if (!I.q) { q.focus(); return; }
      I.busy = true; I.error = ""; S.picked = {}; drawIntel();
      var asked = I.q;
      // Names and numbers from Supplier intelligence, and the trade from the work suppliers won (live test 23 Dec: the text
      // promises "by name, trade or Companies House number", but "data analytics" found 1 company by its name).
      Promise.all([
        call("/api/suppliers/search?fast=1&per_page=25&q=" + encodeURIComponent(asked) + "&names=1"),
        call("/api/team/suppliers/by-trade?q=" + encodeURIComponent(asked))
      ]).then(function (both) {
        if (asked !== I.q) return;   // a newer search is on its way
        I.busy = false;
        var merged = mergeIntelResults(both[0], both[1]);
        I.place = merged.place || ""; I.trade = merged.trade || "";
        if (merged.ok) I.results = merged.results; else { I.results = null; I.error = merged.error; }
        if (stillHere() && S.view === "intel") drawIntel();
      });
    };
    BODY.querySelector("#tsIGo").addEventListener("click", run);
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
    if (!I.results && !I.busy) q.focus();
    var prof = BODY.querySelector("#tsIProf"); if (prof) prof.addEventListener("change", function () { I.profile = prof.value; });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-iopen]"), function (b) { b.addEventListener("click", function () { go("card", +b.getAttribute("data-iopen")); }); });
    Array.prototype.forEach.call(BODY.querySelectorAll("[data-iadd]"), function (b) {
      b.addEventListener("click", function () {
        var r = I.results[+b.getAttribute("data-iadd")];
        b.disabled = true; b.textContent = "Adding…";
        var body = { supplier_id: r.id, profile_ids: I.profile ? [+I.profile] : [] };
        var send = function (anyway) {
          if (anyway) body.allow_duplicate = true;
          call("/api/team/suppliers/from-intel", "POST", body).then(function (res) {
            if (res.ok) { replaceSup(res.supplier); setCount(); S.msg = r.name + " was added to your list."; drawIntel(); return; }
            if (res._status === 409 && res.duplicate) {
              ask("Already in your list", res.error + " Add it again anyway?", "Add anyway").then(function (yes) { if (yes) send(true); else drawIntel(); });
              return;
            }
            S.err = res.error || "Could not add it."; drawIntel();
          });
        };
        send(false);
      });
    });
  }

  // ── Import a CSV ───────────────────────────────────────────────────────────────────────────────────────────
  var IMP = { text: "", name: "", preview: null, profile: "" };
  function drawImport() {
    var p = IMP.preview;
    var h = '<button type="button" class="tm-btn tm-btn--link ts-back" data-go="list">← All suppliers</button>' +
      '<div class="ts-head"><h3>Import suppliers from a CSV</h3></div>' +
      '<div class="tm-card"><p style="margin-top:0">The first row names the columns. TenderFlow reads <b>name</b> (needed), company_number, trades, region, address, website, status, rating, tags, notes, and one contact per row: contact_name, contact_role, contact_email, contact_phone, contact_mobile. ' +
      "A supplier already in your list gets the row's contact added to it; nothing else about it changes.</p>" +
      '<div class="tm-row"><label class="tm-btn" style="display:inline-flex;align-items:center">Choose CSV file<input type="file" id="tsFile" accept=".csv,text/csv" hidden></label>' +
      '<span class="tm-muted" id="tsFileName">' + esc(IMP.name || "No file chosen") + "</span>" +
      '<a class="tm-btn tm-btn--link" id="tsTpl" href="#">Download an example file</a></div>' +
      ((S.data.profiles || []).length ? '<label class="tm-muted">These suppliers work for <select class="tm-sel" id="tsImpProf">' + '<option value="">any company</option>' + profileOptions(IMP.profile, false) + "</select></label>" : "") +
      "</div>" + msgHtml();
    if (p) {
      h += '<div class="tm-card"><h3>' + (p.preview ? "Check before importing" : "Imported") + "</h3>" +
        "<p>" + p.lines + " rows read: <b>" + p.added + "</b> new supplier" + (p.added === 1 ? "" : "s") + ", " + p.contacts_added + " contact" + (p.contacts_added === 1 ? "" : "s") +
        (p.merged ? ", " + p.merged + " already in your list with nothing new" : "") + ", " + p.skipped.length + " skipped.</p>" +
        (p.skipped.length ? '<details><summary>Skipped rows</summary><ul>' + p.skipped.slice(0, 200).map(function (s) { return "<li>Line " + s.line + ": " + esc(s.reason) + "</li>"; }).join("") + "</ul></details>" : "") +
        ((p.notes || []).length ? '<p class="tm-muted">' + p.notes.map(esc).join(" ") + "</p>" : "") +
        (p.preview && (p.added || p.contacts_added) ? '<div class="tm-row"><button type="button" class="tm-btn tm-btn--p" id="tsImpGo">Import now</button></div>' : "") +
        (!p.preview ? '<div class="tm-row"><button type="button" class="tm-btn tm-btn--p" data-go="list">See the list</button></div>' : "") + "</div>";
    }
    BODY.innerHTML = h;
    wireGo();
    var prof = BODY.querySelector("#tsImpProf"); if (prof) prof.addEventListener("change", function () { IMP.profile = prof.value; if (IMP.text) send(true); });
    BODY.querySelector("#tsTpl").addEventListener("click", function (e) {
      e.preventDefault();
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv" })); a.download = "suppliers-example.csv";
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    });
    BODY.querySelector("#tsFile").addEventListener("change", function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 1000000) { S.err = "The file is bigger than 1 MB. Split it into smaller files."; IMP.preview = null; drawImport(); return; }
      var rd = new FileReader();
      rd.onload = function () { IMP.text = String(rd.result || ""); IMP.name = file.name; send(true); };
      rd.onerror = function () { S.err = "The file could not be read."; drawImport(); };
      rd.readAsText(file);
    });
    var goBtn = BODY.querySelector("#tsImpGo"); if (goBtn) goBtn.addEventListener("click", function () { goBtn.disabled = true; send(false); });
  }
  function send(preview) {
    call("/api/team/suppliers/import", "POST", { csv: IMP.text, preview: preview, profile_ids: IMP.profile ? [+IMP.profile] : [] }).then(function (r) {
      if (!r.ok) { IMP.preview = null; S.err = r.error || "The file could not be imported."; drawImport(); return; }
      IMP.preview = r;
      if (!preview) { IMP.text = ""; IMP.name = ""; load(); }
      if (stillHere() && S.view === "import") drawImport();
    });
  }

  // Leaving the Team panel and coming back reads the list again (someone else may have changed it).
  function reset() {
    S.data = null; S.view = "list"; S.openId = null; S.intel = { q: "", results: null, busy: false }; IMP.preview = null;
    S.sel = {}; S.picked = {}; S.picking = false; S.mail = null; S.act = {}; S.log = null; S.compose = null;
    if (root.TFTeamRfq) root.TFTeamRfq.reset();
  }

  // Phase 4: a "Quotes due" task in Team Tasks opens its request here. Call before team.js draws the Suppliers tab.
  function openRfq(id) {
    S.view = "rfq"; S.openId = +id; S.msg = ""; S.err = "";
    if (root.TFTeamRfq && root.TFTeamRfq.focus) root.TFTeamRfq.focus(+id);
  }

  root.TFTeamSuppliers = { render: render, reset: reset, reload: load, openRfq: openRfq, _api: api };
})(typeof window !== "undefined" ? window : globalThis);
