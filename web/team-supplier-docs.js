/* Team › Suppliers: insurance and accreditations with expiry dates on the supplier card (phase 4 extras).
   The card's "Insurance and accreditations" box lists each document with its state (expired, expires soon, current, no
   expiry date), its file to download, and an add/edit form. The list and the quote comparison show a chip from the
   supplier's summary (docChip). Drawn into team-suppliers.js through its ctx(); the pure helpers are exported for Node. */
(function (root) {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // The member's own name when they set one, else their login (live test 23 Dec)
  function who(u) { return root.TFTeam && root.TFTeam.who ? root.TFTeam.who(u) : (u || ""); }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function ymd(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }
  function dayText(iso) { var p = ymd(iso); return p ? p.d + " " + MONTHS[p.m - 1] + " " + p.y : ""; }
  function daysUntil(iso, now) {
    var p = ymd(iso); if (!p) return null;
    var n = now || new Date();
    var a = Date.UTC(p.y, p.m - 1, p.d), b = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((a - b) / 86400000);
  }

  // "Expired 1 Dec 2026", "Expires today", "Expires 3 Jan 2027 (in 12 days)", "Valid until 1 Jun 2027", "No expiry date"
  function expiryText(doc, now) {
    if (!doc || !doc.expires_on) return "No expiry date";
    var n = daysUntil(doc.expires_on, now), when = dayText(doc.expires_on);
    if (n === null) return "";
    if (n < 0) return "Expired " + when;
    if (n === 0) return "Expires today";
    if (n === 1) return "Expires tomorrow";
    if (doc.state === "soon" || n <= 30) return "Expires " + when + " (in " + n + " days)";
    return "Valid until " + when;
  }

  // The chip for the list, the card heading and the quote comparison, from the supplier's docs summary.
  function docChip(sum, long) {
    if (!sum || !sum.total) return long ? '<span class="ts-chip sd-none">No insurance or accreditations on file</span>' : "";
    var cls = sum.worst === "expired" ? "sd-expired" : sum.worst === "soon" ? "sd-soon" : sum.worst === "current" ? "sd-current" : "sd-none";
    var text = sum.worst === "expired" ? sum.expired + " document" + (sum.expired === 1 ? "" : "s") + " expired"
      : sum.worst === "soon" ? (sum.next_name ? sum.next_name + " expires " : "Expires ") + shortDay(sum.next_expiry)
      : sum.worst === "current" ? (long ? "Documents current" : sum.current + " current") + (sum.no_date && long ? " (" + sum.no_date + " with no expiry date)" : "")
      : sum.total + " on file, no expiry dates";
    if (!long && sum.worst === "soon") text = "Expires " + shortDay(sum.next_expiry);
    return '<span class="ts-chip ' + cls + '" title="' + esc(chipTitle(sum)) + '">' + esc(text) + "</span>";
  }
  function shortDay(iso) { var p = ymd(iso); return p ? p.d + " " + MONTHS[p.m - 1] : ""; }
  function chipTitle(sum) {
    var bits = [];
    if (sum.expired) bits.push(sum.expired + " expired");
    if (sum.soon) bits.push(sum.soon + " expiring within 30 days");
    if (sum.current) bits.push(sum.current + " current");
    if (sum.no_date) bits.push(sum.no_date + " with no expiry date");
    return "Insurance and accreditations: " + bits.join(", ");
  }

  // What the form sends (FormData keys), from plain field values; the file is added by the caller.
  function formFields(v) {
    v = v || {};
    return { kind: v.kind || "", label: String(v.label || "").trim(), reference: String(v.reference || "").trim(),
             cover: String(v.cover || "").trim(), issued_on: v.issued_on || "", expires_on: v.expires_on || "",
             notes: String(v.notes || "").trim() };
  }
  // A check before sending, so the obvious mistakes don't need a round trip.
  function formProblem(f) {
    if (!f.kind) return "Choose what kind of document this is.";
    if (f.kind === "other" && !f.label) return "Give the document a name.";
    if (f.issued_on && f.expires_on && f.expires_on < f.issued_on) return "The expiry date is before the issue date.";
    return "";
  }

  var api = { esc: esc, dayText: dayText, daysUntil: daysUntil, expiryText: expiryText, docChip: docChip,
              formFields: formFields, formProblem: formProblem };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TFTeamSupDocs = api;
  if (typeof document === "undefined") return;

  // ── Browser ──────────────────────────────────────────────────────────────────────────────────────────────────
  var D = {};          // supplier id -> { busy, data: {docs, kinds, limits}, err, msg, edit: null | "new" | id, saving }
  // Called by team-suppliers.js when another button on the card is pressed, so an old "Document added." does not come back.
  api.clearMessages = function () { Object.keys(D).forEach(function (k) { D[k].msg = ""; D[k].err = ""; }); };

  function css() {
    if (document.getElementById("sdStyle")) return;
    var st = document.createElement("style");
    st.id = "sdStyle";
    st.textContent =
      ".sd-expired{background:#fee2e2!important;color:#991b1b!important}.sd-soon{background:#fef3c7!important;color:#92400e!important}" +
      ".sd-current{background:#dcfce7!important;color:#166534!important}.sd-none{color:var(--muted,#64748b)!important}" +
      ".sd-list{list-style:none;margin:0 0 10px;padding:0}.sd-item{border-top:1px solid var(--line,#e2e8f0);padding:9px 0;display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap}" +
      ".sd-item:first-child{border-top:0}.sd-main{flex:1 1 220px;min-width:0}.sd-name{font-weight:600}.sd-meta{font-size:12.5px;color:var(--muted,#64748b);margin-top:2px}" +
      ".sd-btns{display:flex;gap:6px;flex-wrap:wrap}.sd-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 12px;margin:8px 0}" +
      ".sd-form label{display:flex;flex-direction:column;gap:4px;font-size:13px}.sd-form .sd-wide{grid-column:1/-1}";
    document.head.appendChild(st);
  }

  css();   // the list and the quote comparison show docChip before any card is opened

  function load(X, sid, force) {
    var st = D[sid];
    if (st && (st.busy || (st.data && !force))) return;
    D[sid] = { busy: true, data: st && st.data, err: "", msg: (st && st.msg) || "", edit: st ? st.edit : null, draft: st ? st.draft : null };
    X.call("/api/team/suppliers/" + sid + "/docs").then(function (r) {
      var cur = D[sid] || {};
      D[sid] = { busy: false, data: r.ok ? r : cur.data, err: r.ok ? "" : (r.error || "The documents could not load."), msg: cur.msg, edit: cur.edit, draft: cur.draft };
      redraw(X, sid);
    });
  }

  function redraw(X, sid) {
    if (!X.stillHere() || X.view() !== "card" || X.openId() !== sid) return;
    var box = X.body().querySelector("#tsDocs"), s = X.sup(sid);
    if (!box || !s) return;
    box.outerHTML = cardHtml(X, s);
    wire(X, s);
  }

  function itemHtml(X, s, d, st) {
    var edit = X.can("edit");
    if (st.edit === d.id && edit) return '<li class="sd-item">' + formHtml(st, st.draft || d) + "</li>";
    var cls = d.state === "expired" ? "sd-expired" : d.state === "soon" ? "sd-soon" : d.state === "current" ? "sd-current" : "sd-none";
    var meta = [expiryText(d), d.reference ? "Ref. " + d.reference : "", d.cover ? "Cover " + d.cover : "",
                d.issued_on ? "Issued " + dayText(d.issued_on) : ""].filter(Boolean).join(" · ");
    return '<li class="sd-item"><div class="sd-main"><div class="sd-name">' + esc(d.name) + ' <span class="ts-chip ' + cls + '">' + esc(d.state_label) + "</span></div>" +
      '<div class="sd-meta">' + esc(meta) + "</div>" +
      (d.has_file ? '<div class="sd-meta"><a href="/api/team/suppliers/' + s.id + "/docs/" + d.id + '/file" download>' + esc(d.filename) + "</a> (" + esc(d.size_text) + ")</div>" : '<div class="sd-meta">No file attached</div>') +
      (d.notes ? '<div class="sd-meta">' + esc(d.notes) + "</div>" : "") +
      '<div class="sd-meta">Added by ' + esc(who(d.created_by)) + (d.updated_by && d.updated_by !== d.created_by ? ", last changed by " + esc(who(d.updated_by)) : "") + "</div></div>" +
      (edit ? '<div class="sd-btns"><button type="button" class="tm-btn" data-sdedit="' + d.id + '">Edit</button><button type="button" class="tm-btn" data-sddel="' + d.id + '">Remove</button></div>' : "") +
      "</li>";
  }

  function formHtml(st, d) {
    var data = st.data || {}, kinds = data.kinds || [], lim = data.limits || {};
    d = d || {};
    var group = (kinds.filter(function (k) { return k.key === d.kind; })[0] || {}).group;
    return '<div class="sd-formwrap" data-sdform="' + (d.id || "new") + '"><div class="sd-form">' +
      '<label>Kind of document<select class="tm-sel" id="sdKind"><option value="">Choose…</option>' +
        kinds.map(function (k) { return '<option value="' + esc(k.key) + '" data-group="' + esc(k.group) + '"' + (d.kind === k.key ? " selected" : "") + ">" + esc(k.label) + "</option>"; }).join("") + "</select></label>" +
      '<label>Name <span class="tm-muted" id="sdLabelHint">' + (d.kind === "other" ? "(needed)" : "(optional, e.g. the insurer or scheme)") + '</span><input class="tm-in" id="sdLabel" maxlength="120" value="' + esc(d.label || "") + '"></label>' +
      '<label>Policy or certificate number<input class="tm-in" id="sdRef" maxlength="80" value="' + esc(d.reference || "") + '"></label>' +
      '<label id="sdCoverWrap"' + (group === "insurance" ? "" : " hidden") + '>Cover (e.g. £5m)<input class="tm-in" id="sdCover" maxlength="60" value="' + esc(d.cover || "") + '"></label>' +
      '<label>Issue date<input class="tm-in" type="date" id="sdIssued" value="' + esc(d.issued_on ? String(d.issued_on).slice(0, 10) : "") + '"></label>' +
      '<label>Expiry date<input class="tm-in" type="date" id="sdExpires" value="' + esc(d.expires_on ? String(d.expires_on).slice(0, 10) : "") + '"></label>' +
      '<label class="sd-wide">' + (d.has_file ? "Replace the file (" + esc(d.filename) + ")" : "File (optional)") +
        '<input type="file" id="sdFile" accept="' + esc(lim.accept || "") + '"><span class="tm-muted">Up to ' + (lim.max_file_mb || 10) + " MB. PDF, Word, Excel or an image.</span></label>" +
      (d.has_file ? '<label class="sd-wide" style="flex-direction:row;align-items:center"><input type="checkbox" id="sdDropFile"> Remove the file and keep the details</label>' : "") +
      '<label class="sd-wide">Notes<textarea class="tm-in" id="sdNotes" rows="2" maxlength="1000">' + esc(d.notes || "") + "</textarea></label>" +
      '</div><div class="sd-btns"><button type="button" class="tm-btn tm-btn--p" id="sdSave"' + (st.saving ? " disabled aria-busy=\"true\"" : "") + ">" + (st.saving ? "Saving…" : d.id ? "Save document" : "Add document") + "</button>" +
      '<button type="button" class="tm-btn" id="sdCancel">Cancel</button></div></div>';
  }

  function cardHtml(X, s) {
    css();
    var st = D[s.id];
    if (!st || (!st.data && !st.busy && !st.err)) { setTimeout(function () { load(X, s.id); }, 0); st = { busy: true }; }
    var docs = (st.data && st.data.docs) || [], edit = X.can("edit");
    var h = '<div class="tm-card" id="tsDocs"><h3>Insurance and accreditations' + (docs.length ? " (" + docs.length + ")" : "") + "</h3>" +
      (s.docs && s.docs.total ? '<p style="margin:0 0 8px">' + docChip(s.docs, true) + "</p>" : "") +
      (st.err ? '<p class="tm-err" role="alert">' + esc(st.err) + "</p>" : "") +
      (st.msg ? '<p class="tm-ok" role="status">' + esc(st.msg) + "</p>" : "");
    if (st.busy && !st.data) return h + '<p class="tm-muted">Loading…</p></div>';
    if (docs.length) h += '<ul class="sd-list">' + docs.map(function (d) { return itemHtml(X, s, d, st); }).join("") + "</ul>";
    else if (st.edit !== "new") h += '<p class="tm-muted" style="margin-top:0">No documents yet. Add their public liability and employer\'s liability insurance, and accreditations such as CHAS or ISO, with the expiry dates. You get a notice in the Message centre 30 days before one lapses.</p>';
    if (edit) h += st.edit === "new" ? formHtml(st, st.draft) : '<button type="button" class="tm-btn" id="sdNew">+ Add document</button>';
    return h + "</div>";
  }

  function readForm(box) {
    var v = function (id) { var el = box.querySelector("#" + id); return el ? el.value : ""; };
    return formFields({ kind: v("sdKind"), label: v("sdLabel"), reference: v("sdRef"), cover: v("sdCover"),
                        issued_on: v("sdIssued"), expires_on: v("sdExpires"), notes: v("sdNotes") });
  }

  function save(X, s, docId) {
    var st = D[s.id], box = X.body().querySelector("#tsDocs");
    if (!st || !box || st.saving) return;
    var f = readForm(box), why = formProblem(f);
    if (why) { st.err = why; st.msg = ""; keepForm(X, s, f); return; }
    var fileEl = box.querySelector("#sdFile"), file = fileEl && fileEl.files && fileEl.files[0];
    var lim = (st.data && st.data.limits) || {};
    if (file && lim.max_file_mb && file.size > lim.max_file_mb * 1024 * 1024) { st.err = file.name + " is over " + lim.max_file_mb + " MB."; keepForm(X, s, f); return; }
    var fd = new FormData();
    Object.keys(f).forEach(function (k) { fd.append(k, f[k]); });
    if (file) fd.append("file", file);
    var drop = box.querySelector("#sdDropFile");
    if (drop && drop.checked && !file) fd.append("remove_file", "1");
    st.saving = true; st.err = ""; keepForm(X, s, f);
    var url = "/api/team/suppliers/" + s.id + "/docs" + (docId ? "/" + docId : "");
    fetch(url, { method: docId ? "PATCH" : "POST", credentials: "same-origin", body: fd }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: r.status === 413 ? "The file is too big to send." : "The document could not be saved." }; });
    }, function () { return { ok: false, error: "Could not reach TenderFlow. Check your connection and try again." }; }).then(function (r) {
      st.saving = false;
      if (!r.ok) { st.err = r.error || "The document could not be saved."; keepForm(X, s, f); return; }
      st.data = Object.assign({}, st.data || {}, { docs: r.docs });
      st.edit = null; st.draft = null; st.err = ""; st.msg = docId ? "Document saved." : "Document added.";
      if (r.supplier && X.replaceSup) X.replaceSup(r.supplier);
      redraw(X, s.id);
    });
  }

  // Redraw with what was typed kept (a file input can't be refilled, so the user is told to choose the file again).
  function keepForm(X, s, f) {
    var st = D[s.id], box = X.body().querySelector("#tsDocs");
    var file = box && box.querySelector("#sdFile"), hadFile = !!(file && file.files && file.files.length);
    var old = st.edit === "new" ? null : ((st.data && st.data.docs) || []).filter(function (d) { return d.id === st.edit; })[0];
    st.draft = Object.assign({}, old || {}, f);
    redraw(X, s.id);
    if (hadFile && !st.saving) {
      var n = X.body().querySelector("#tsDocs #sdFile");
      if (n) n.insertAdjacentHTML("afterend", '<span class="tm-muted">Choose the file again.</span>');
    }
  }

  function wire(X, s) {
    var box = X.body().querySelector("#tsDocs");
    if (!box) return;
    var st = D[s.id] || {};
    var nw = box.querySelector("#sdNew");
    if (nw) nw.addEventListener("click", function () { st.edit = "new"; st.draft = null; st.msg = ""; st.err = ""; redraw(X, s.id); var k = X.body().querySelector("#sdKind"); if (k) k.focus(); });
    Array.prototype.forEach.call(box.querySelectorAll("[data-sdedit]"), function (b) {
      b.addEventListener("click", function () { st.edit = +b.getAttribute("data-sdedit"); st.draft = null; st.msg = ""; st.err = ""; redraw(X, s.id); var k = X.body().querySelector("#sdKind"); if (k) k.focus(); });
    });
    var cancel = box.querySelector("#sdCancel");
    if (cancel) cancel.addEventListener("click", function () { st.edit = null; st.draft = null; st.err = ""; redraw(X, s.id); });
    var kind = box.querySelector("#sdKind");
    if (kind) kind.addEventListener("change", function () {
      var opt = kind.options[kind.selectedIndex], g = opt ? opt.getAttribute("data-group") : "";
      var cw = box.querySelector("#sdCoverWrap"); if (cw) cw.hidden = g !== "insurance";
      var hint = box.querySelector("#sdLabelHint"); if (hint) hint.textContent = kind.value === "other" ? "(needed)" : "(optional, e.g. the insurer or scheme)";
    });
    var sv = box.querySelector("#sdSave");
    if (sv) sv.addEventListener("click", function () { save(X, s, st.edit === "new" ? null : st.edit); });
    Array.prototype.forEach.call(box.querySelectorAll("[data-sddel]"), function (b) {
      b.addEventListener("click", function () {
        var id = +b.getAttribute("data-sddel"), d = ((st.data && st.data.docs) || []).filter(function (x) { return x.id === id; })[0] || {};
        X.ask("Remove this document?", (d.name || "The document") + (d.has_file ? " and its file are" : " is") + " removed from " + s.name + " for everyone in the team. This can't be undone.", "Remove", true).then(function (yes) {
          if (!yes) return;
          X.call("/api/team/suppliers/" + s.id + "/docs/" + id, "DELETE").then(function (r) {
            if (!r.ok) { st.err = r.error || "The document could not be removed."; redraw(X, s.id); return; }
            st.data = Object.assign({}, st.data || {}, { docs: r.docs }); st.msg = "Document removed."; st.err = "";
            if (r.supplier && X.replaceSup) X.replaceSup(r.supplier);
            redraw(X, s.id);
          });
        });
      });
    });
  }

  api.cardHtml = cardHtml;
  api.wire = wire;
  api.forget = function (sid) { delete D[sid]; };
})(typeof window !== "undefined" ? window : globalThis);
