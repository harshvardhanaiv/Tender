// Key people and CVs (10 Dec client request): the people who would deliver a company's contracts, with role,
// qualifications / licences (with expiry dates) and a CV. Shown under the company profile form. Each person belongs to
// that company only, so another company's bid never names them.
(function (root) {
  "use strict";

  const S = { pid: "", people: [], editing: null, busy: false, msg: "" };
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function css() {
    if ($("kpCss")) return;
    const st = document.createElement("style");
    st.id = "kpCss";
    st.textContent = `
.kp-intro{font-size:12px;color:#475569;margin:0 0 10px;line-height:1.5}
.kp-list{display:grid;gap:8px}
.kp-person{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;background:#fff}
.kp-person__head{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.kp-person__name{font-weight:700;color:#0f172a}
.kp-person__role{color:#475569;font-size:13px}
.kp-person__btns{display:flex;gap:6px;flex-wrap:wrap}
.kp-quals{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.kp-q{font-size:11.5px;border-radius:999px;padding:2px 9px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155}
.kp-q--valid{border-color:#86efac;background:#f0fdf4;color:#166534}
.kp-q--expiring{border-color:#fcd34d;background:#fffbeb;color:#92400e}
.kp-q--expired{border-color:#fca5a5;background:#fef2f2;color:#991b1b;font-weight:600}
.kp-cv{font-size:12px;margin-top:6px;color:#475569}
.kp-cv a{color:#4338ca}
.kp-form{border:1px solid #c7d2fe;background:#f8faff;border-radius:10px;padding:12px;display:grid;gap:8px;margin-top:8px}
.kp-row{display:grid;grid-template-columns:1fr 1fr 110px;gap:8px}
.kp-form label{display:grid;gap:3px;font-size:12px;font-weight:600;color:#334155}
.kp-form input,.kp-form textarea{font:inherit;font-size:13px;font-weight:400;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;min-width:0}
.kp-qrow{display:grid;grid-template-columns:2fr 1fr 150px 28px;gap:6px;align-items:center}
.kp-qrow button{border:0;background:none;color:#64748b;cursor:pointer;font-size:16px}
.kp-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.kp-msg{font-size:12px;color:#475569}
.kp-msg--err{color:#b91c1c}
.kp-empty{font-size:13px;color:#64748b;padding:6px 0}
@media (max-width:640px){.kp-row{grid-template-columns:1fr}.kp-qrow{grid-template-columns:1fr 1fr}.kp-qrow input[type=date]{grid-column:1}}`;
    document.head.appendChild(st);
  }

  function statusOf(expires, now) {
    if (!expires) return "";
    const d = new Date(expires + "T23:59:59");
    if (isNaN(d)) return "";
    const days = (d - (now == null ? new Date() : now)) / 86400000;
    return days < 0 ? "expired" : days <= 60 ? "expiring" : "valid";
  }
  function fmt(iso) {
    if (!iso) return "";
    const d = new Date(iso + "T00:00:00");
    return isNaN(d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  function qualChip(q, now) {
    const st = q.status || statusOf(q.expires, now);
    const when = q.expires ? (st === "expired" ? ` · expired ${fmt(q.expires)}` : ` · to ${fmt(q.expires)}`) : "";
    return `<span class="kp-q${st ? " kp-q--" + st : ""}" title="${esc(q.number ? "No. " + q.number : "")}">${esc(q.name)}${esc(when)}</span>`;
  }

  function summaryLine() {
    const sum = $("cpKeyPeopleSummary");
    if (!sum) return;
    if (!S.pid) { sum.textContent = "save the profile first"; return; }
    const n = S.people.length;
    const bad = S.people.reduce((a, p) => a + (p.qualifications || []).filter(q => statusOf(q.expires) === "expired").length, 0);
    sum.textContent = n ? `${n} ${n === 1 ? "person" : "people"}${bad ? ` · ${bad} expired` : ""}` : "none yet";
  }

  function personHtml(p, now) {
    return `<div class="kp-person" data-kp-id="${p.id}">
      <div class="kp-person__head">
        <div><div class="kp-person__name">${esc(p.name)}</div>
          <div class="kp-person__role">${esc([p.role, p.years_experience != null ? p.years_experience + " years' experience" : ""].filter(Boolean).join(" · "))}</div></div>
        <div class="kp-person__btns">
          <button type="button" class="btn btn--small" data-kp-edit="${p.id}">Edit</button>
          <button type="button" class="btn btn--small" data-kp-del="${p.id}">Remove</button>
        </div>
      </div>
      ${(p.qualifications || []).length ? `<div class="kp-quals">${p.qualifications.map((q) => qualChip(q, now)).join("")}</div>` : ""}
      <div class="kp-cv">${p.has_cv ? `CV: <a href="/api/people/${p.id}/cv">${esc(p.cv_filename)}</a>` : "No CV uploaded"}</div>
    </div>`;
  }

  function qrow(q) {
    return `<div class="kp-qrow">
      <input type="text" data-kq="name" maxlength="160" placeholder="e.g. 18th Edition BS 7671, CSCS Gold, NPORS 360 Excavator" value="${esc(q.name || "")}" aria-label="Qualification or licence">
      <input type="text" data-kq="number" maxlength="80" placeholder="Card / reg. no." value="${esc(q.number || "")}" aria-label="Card or registration number">
      <input type="date" data-kq="expires" value="${esc(q.expires || "")}" aria-label="Expiry date" title="Expiry date (leave empty if it does not expire)">
      <button type="button" data-kq-del aria-label="Remove this qualification">×</button>
    </div>`;
  }

  function formHtml(p, msg) {
    const quals = (p.qualifications && p.qualifications.length ? p.qualifications : [{}]);
    return `<div class="kp-form" id="kpForm">
      <div class="kp-row">
        <label>Name *<input type="text" id="kpName" maxlength="120" value="${esc(p.name || "")}" placeholder="e.g. Sam Hughes"></label>
        <label>Role on contracts<input type="text" id="kpRole" maxlength="160" value="${esc(p.role || "")}" placeholder="e.g. Technical Manager, Electrical Engineer"></label>
        <label>Years' experience<input type="number" id="kpYears" min="0" max="70" value="${p.years_experience != null ? esc(p.years_experience) : ""}"></label>
      </div>
      <label>Summary for bids<textarea id="kpSummary" rows="3" maxlength="3000" placeholder="What they have delivered, for whom, and what they would do on this contract">${esc(p.summary || "")}</textarea></label>
      <div><div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:4px">Qualifications, licences and cards <span style="font-weight:400;color:#64748b">(with expiry dates, so a bid never claims an expired one)</span></div>
        <div id="kpQuals" style="display:grid;gap:6px">${quals.map(qrow).join("")}</div>
        <button type="button" class="btn btn--small" id="kpAddQual" style="margin-top:6px">+ Add qualification</button></div>
      <label>CV (PDF or Word, up to 5 MB)${p.has_cv ? ` <span style="font-weight:400">current: <a href="/api/people/${p.id}/cv">${esc(p.cv_filename)}</a> · <a href="#" id="kpCvRemove">remove</a></span>` : ""}
        <input type="file" id="kpCv" accept=".pdf,.doc,.docx,.txt,.rtf"></label>
      <div class="kp-msg" style="margin-top:-4px">When you add a CV, it is read and the role, summary and qualifications it lists are filled in for you to check.</div>
      <div class="kp-actions">
        <button type="button" class="btn btn--primary btn--small" id="kpSave">${p.id ? "Save changes" : "Add person"}</button>
        <button type="button" class="btn btn--small" id="kpCancel">Cancel</button>
        <span class="kp-msg${/^Could|^Enter|^Upload|over 5/.test(msg) ? " kp-msg--err" : ""}" id="kpMsg">${esc(msg)}</span>
      </div>
    </div>`;
  }

  // Pure view (tests and frontend/src/screens/KeyPeople.tsx, which draws the same markup): st = {pid, people, editing, msg, now}
  function bodyHtml(st) {
    if (!st.pid) return `<p class="kp-intro">Save the profile first, then add the people who would deliver this company's contracts.</p>`;
    const editingNew = st.editing && !st.editing.id;
    return `<p class="kp-intro">The people who would deliver this company's contracts: technical manager, engineers, supervisors,
      operatives with licences. Bids name only these people, give the tender's required roles to the right person, and warn
      you when a role has no one or a card has expired. They belong to this company only.</p>
      <div class="kp-list">${st.people.map(p => st.editing && st.editing.id === p.id ? formHtml(st.editing, st.msg) : personHtml(p, st.now)).join("")
        || (editingNew ? "" : `<div class="kp-empty">No key people yet.</div>`)}</div>
      ${editingNew ? formHtml(st.editing, st.msg) : (st.editing ? "" : `<button type="button" class="btn btn--small" id="kpAdd" style="margin-top:8px">+ Add person</button>`)}`;
  }

  function render() {
    css();
    const body = $("cpKeyPeopleBody");
    if (!body) return;
    summaryLine();
    const st = { pid: S.pid, people: S.people, editing: S.editing, msg: S.msg, now: Date.now() };
    if (!root.TFDraw || !root.TFDraw("keyPeople", body, st)) body.innerHTML = bodyHtml(st);
  }

  if (typeof module === "object" && module.exports) module.exports = { bodyHtml, statusOf, qualChip };
  if (typeof document === "undefined") return;
  if (root.addEventListener) root.addEventListener("tf:react-screens", () => { if ($("cpKeyPeopleBody") && S.pid) render(); });

  function readForm() {
    const quals = Array.from(document.querySelectorAll("#kpQuals .kp-qrow")).map(r => ({
      name: r.querySelector('[data-kq="name"]').value.trim(),
      number: r.querySelector('[data-kq="number"]').value.trim(),
      expires: r.querySelector('[data-kq="expires"]').value,
    })).filter(q => q.name);
    return { name: $("kpName").value.trim(), role: $("kpRole").value.trim(), years_experience: $("kpYears").value,
             summary: $("kpSummary").value.trim(), qualifications: quals };
  }

  async function api(url, opts) {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not save. Try again.");
    return data;
  }

  async function load(pid) {
    S.pid = pid && String(pid) !== "null" ? String(pid) : "";
    S.editing = null; S.msg = "";
    if (!S.pid) { S.people = []; render(); return; }
    const want = S.pid;
    try {
      const data = await api(`/api/company-profiles/${encodeURIComponent(want)}/people`, { cache: "no-store" });
      if (want !== S.pid) return;
      S.people = data.people || [];
    } catch (e) { S.people = []; }
    render();
  }

  // a CV's suggestions fill empty fields and add qualifications not already listed
  function merge(p, sug) {
    if (!sug) return p;
    const out = { ...p };
    ["role", "summary"].forEach(k => { if (!String(out[k] || "").trim() && sug[k]) out[k] = sug[k]; });
    if ((out.years_experience == null || out.years_experience === "") && sug.years_experience != null) out.years_experience = sug.years_experience;
    const have = new Set((out.qualifications || []).map(q => q.name.toLowerCase()));
    out.qualifications = (out.qualifications || []).concat((sug.qualifications || []).filter(q => !have.has(String(q.name).toLowerCase())));
    return out;
  }

  async function save() {
    if (S.busy) return;
    const f = readForm();
    if (!f.name) { S.msg = "Enter the person's name."; S.editing = { ...S.editing, ...f }; render(); return; }
    const file = $("kpCv") && $("kpCv").files[0];
    S.busy = true;
    const btn = $("kpSave"); if (btn) { btn.disabled = true; btn.textContent = file ? "Saving and reading the CV…" : "Saving…"; }
    try {
      const id = S.editing && S.editing.id;
      const data = await api(id ? `/api/people/${id}` : `/api/company-profiles/${encodeURIComponent(S.pid)}/people`,
        { method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      let person = data.person;
      if (file) {
        const fd = new FormData(); fd.append("file", file);
        const up = await api(`/api/people/${person.id}/cv`, { method: "POST", body: fd });
        person = up.person;
        const merged = merge({ ...person, ...f, id: person.id, has_cv: true, cv_filename: person.cv_filename }, up.suggested);
        const changed = up.suggested && JSON.stringify(merged.qualifications) !== JSON.stringify(f.qualifications)
          || (up.suggested && (merged.role !== f.role || merged.summary !== f.summary));
        upsert(person);
        if (changed) {   // show what the CV added, for the user to check and save
          S.editing = merged;
          S.msg = "Read from the CV: check the details below, then Save changes.";
          return;
        }
        if (!up.cv_read) S.msg = "The CV was saved, but its text could not be read.";
      } else {
        upsert(person);
      }
      S.editing = null;
      if (!S.msg.startsWith("The CV")) S.msg = "";
    } catch (e) {
      S.msg = e.message; S.editing = { ...S.editing, ...f };
    } finally {
      S.busy = false;
      render();
    }
  }
  function upsert(person) {
    const i = S.people.findIndex(p => p.id === person.id);
    if (i >= 0) S.people[i] = person; else S.people.push(person);
  }

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!t || !t.closest || !t.closest("#cpKeyPeopleBody")) return;
    if (t.id === "kpAdd") { S.editing = { qualifications: [] }; S.msg = ""; render(); $("kpName") && $("kpName").focus(); }
    else if (t.dataset.kpEdit) { const p = S.people.find(x => String(x.id) === t.dataset.kpEdit); S.editing = JSON.parse(JSON.stringify(p)); S.msg = ""; render(); }
    else if (t.dataset.kpDel) {
      const p = S.people.find(x => String(x.id) === t.dataset.kpDel);
      const ok = typeof window.showConfirm === "function" ? await window.showConfirm(`Remove ${p ? p.name : "this person"} and their CV?`) : window.confirm("Remove this person?");
      if (!ok) return;
      try { await api(`/api/people/${t.dataset.kpDel}`, { method: "DELETE" }); S.people = S.people.filter(x => String(x.id) !== t.dataset.kpDel); } catch (err) { S.msg = err.message; }
      render();
    }
    else if (t.id === "kpAddQual") { $("kpQuals").insertAdjacentHTML("beforeend", qrow({})); }
    else if (t.hasAttribute("data-kq-del")) { const r = t.closest(".kp-qrow"); if (r) r.remove(); }
    else if (t.id === "kpCancel") { S.editing = null; S.msg = ""; render(); }
    else if (t.id === "kpSave") { save(); }
    else if (t.id === "kpCvRemove") {
      e.preventDefault();
      try { const d = await api(`/api/people/${S.editing.id}/cv`, { method: "DELETE" }); upsert(d.person); S.editing = { ...S.editing, ...readForm(), has_cv: false, cv_filename: "" }; } catch (err) { S.msg = err.message; }
      render();
    }
  });

  window.TFKeyPeople = { load, _state: S, _merge: merge, _statusOf: statusOf };
})(typeof window !== "undefined" ? window : globalThis);
