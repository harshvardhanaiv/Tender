/* Bid plan tracker: tick boxes, notes, section edits and delegation on the internal bid plan.
 *
 * Used by the bid page (owner) and by plan.html (a delegate opening the link from their email). The plan's sections are
 * turned into plain items with stable ids (section key + a hash of the item's text), so a tick or a note stays with its
 * item when the plan is rebuilt, and an edited section keeps the ticks of the lines that did not change.
 */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function hash(text) {
    let h = 5381;
    const s = String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  const muted = 'style="color:var(--muted,#64748b);"';
  const KIND_ICON = { technical: "📄", commercial: "💷", form: "✍️", certificate: "🏅", insurance: "🛡️",
    financial: "📊", references: "👥", social_value: "🌱", registration: "🔑" };

  // The plan's own sections as {key, title, items: [{id, text, html, faded}]}. `text` is what the Edit box shows.
  function planSections(plan) {
    plan = plan || {};
    const rq = plan.requirements || {};
    const pre = plan.notice_kind === "pre_market";
    const out = [];
    const add = (key, title, items) => out.push({ key, title, items: items.filter((i) => i && String(i.text || "").trim()) });
    add("steps", pre ? "What to do" : "How to bid", (plan.steps || []).map((s) => ({ text: String(s), html: esc(s) })));
    if (!pre) {
      add("files", "Files to prepare", (plan.files || []).map((f) => ({
        text: [f.name, f.who].filter(Boolean).join(" — "),
        html: `<strong>${KIND_ICON[f.kind] || "📎"} ${esc(f.name)}</strong>
          <span class="bpt-pill${f.mandatory ? " is-req" : ""}">${f.mandatory ? "Required" : "Scored or optional"}</span>
          ${f.who ? `<span ${muted}>${esc(f.who)}</span>` : ""}
          ${(f.rules || []).length ? `<ul class="bpt-rules">${f.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}`,
      })));
    }
    add("dates", "Timetable", (plan.dates || []).map((d) => ({
      text: [d.date, d.event].filter(Boolean).join(" — "),
      faded: Boolean(d.passed),
      html: `<strong>${esc(d.date)}</strong> ${esc(d.event)}${d.action && !d.passed ? " ⚑" : ""}${d.note ? ` <span ${muted}>(${esc(d.note)})</span>` : ""}${d.passed ? " <em>(passed)</em>" : ""}`,
    })));
    add("mandatory", "Mandatory requirements", (rq.mandatory || []).map((m) => ({
      text: String(m.requirement || ""),
      html: `${esc(m.requirement)}${m.evidence ? ` <span ${muted}>Proof: ${esc(m.evidence)}.</span>` : ""}${m.if_missed ? ` <strong>If missed: ${esc(m.if_missed)}.</strong>` : ""}`,
    })));
    add("rulings", "Buyer's published rulings (these override the tender text)", (rq.buyer_rulings || []).map((r) => ({
      text: [r.topic, r.ruling].filter(Boolean).join(": "),
      html: `${r.topic ? `<strong>${esc(r.topic)}:</strong> ` : ""}${esc(r.ruling)}`,
    })));
    add("scoring", "How it is scored", (rq.scoring || []).map((c) => ({
      text: `${c.criterion || ""}${c.weight != null ? ` — ${c.weight}%` : ""}${c.type ? ` (${c.type})` : ""}`,
      html: `${esc(c.criterion)}${c.weight != null ? ` — ${esc(c.weight)}%` : ""}${c.type ? ` (${esc(c.type)})` : ""}`,
    })));
    add("excluded", "Must not be offered", (rq.excluded || []).map((x) => ({ text: String(x), html: esc(x) })));
    return out;
  }

  // The sections as shown: an edited section is the user's lines; added sections ("custom") come last.
  function sections(plan, state) {
    const edits = (state && state.sections) || {};
    const list = planSections(plan).map((s) => {
      const lines = edits[s.key];
      if (Array.isArray(lines)) return { key: s.key, title: s.title, edited: true, items: lines.map((t) => ({ text: t, html: esc(t) })) };
      return s;
    });
    // an edit can also give a section the plan left empty (e.g. no rulings) or the user's own checklist
    Object.keys(edits).forEach((k) => {
      if (!list.some((s) => s.key === k) && Array.isArray(edits[k])) {
        list.push({ key: k, title: k === "custom" ? "Our own checklist" : k, edited: true, items: edits[k].map((t) => ({ text: t, html: esc(t) })) });
      }
    });
    list.forEach((s) => {
      const seen = {};
      s.items = s.items.filter((i) => String(i.text || "").trim()).map((i) => {
        let id = s.key + ":" + hash(i.text);
        seen[id] = (seen[id] || 0) + 1;
        if (seen[id] > 1) id += "-" + seen[id];       // the same line twice keeps two tick boxes
        return Object.assign({ id }, i);
      });
    });
    return list;
  }

  function progress(plan, state) {
    const items = (state && state.items) || {};
    let done = 0, total = 0;
    sections(plan, state).forEach((s) => s.items.forEach((i) => { total++; if (items[i.id] && items[i.id].done) done++; }));
    return { done, total };
  }

  function when(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  /* Render the sections into `host`.
   * opts: { plan, state, delegates: [{token, name, email, items}], canEdit, canTick, owner (shows Delegate buttons),
   *         highlight: [item ids or "section:<key>" assigned to the viewer], onItem(id, patch), onSection(key, lines|null),
   *         onDelegate({items, section, title}) }
   */
  function render(host, opts) {
    if (!host) return;
    const st = opts.state || {};
    const items = st.items || {};
    const mine = new Set(opts.highlight || []);
    const byItem = {};
    (opts.delegates || []).forEach((d) => (d.items || []).forEach((id) => { (byItem[id] = byItem[id] || []).push(d.name || d.email); }));
    const secs = sections(opts.plan, st);
    const editing = host._bptEditing || null;
    const html = secs.filter((s) => s.items.length || s.edited || editing === s.key).map((s) => {
      const done = s.items.filter((i) => items[i.id] && items[i.id].done).length;
      const secWho = byItem["section:" + s.key];
      const head = `<div class="bpt-sec__head">
          <h4>${esc(s.title)} <span class="bpt-count">${done}/${s.items.length}</span>${s.edited ? ' <span class="bpt-pill">Edited</span>' : ""}</h4>
          <span class="bpt-sec__tools">
            ${secWho ? `<span class="bpt-who">👤 ${esc(secWho.join(", "))}</span>` : ""}
            ${opts.canEdit && editing !== s.key ? `<button type="button" class="bpt-btn" data-bpt-edit="${esc(s.key)}">✎ Edit</button>` : ""}
            ${opts.owner ? `<button type="button" class="bpt-btn" data-bpt-delegate-sec="${esc(s.key)}">Delegate section</button>` : ""}
          </span></div>`;
      if (editing === s.key) {
        return `<section class="bpt-sec${mine.has("section:" + s.key) ? " is-mine" : ""}" data-sec="${esc(s.key)}">${head}
          <textarea class="bpt-editbox" rows="${Math.min(14, Math.max(4, s.items.length + 2))}" aria-label="${esc(s.title)}, one item per line">${esc(s.items.map((i) => i.text).join("\n"))}</textarea>
          <div class="bpt-hint">One item per line. Ticks and notes stay with lines you do not change.</div>
          <div class="bpt-row">
            <button type="button" class="bpt-btn bpt-btn--primary" data-bpt-save="${esc(s.key)}">Save section</button>
            <button type="button" class="bpt-btn" data-bpt-cancel="1">Cancel</button>
            ${s.edited && s.key !== "custom" ? `<button type="button" class="bpt-btn" data-bpt-reset="${esc(s.key)}">Back to the plan's text</button>` : ""}
          </div></section>`;
      }
      const rows = s.items.map((i) => {
        const it = items[i.id] || {};
        const who = byItem[i.id];
        const isMine = mine.has(i.id) || mine.has("section:" + s.key);
        return `<li class="bpt-item${it.done ? " is-done" : ""}${i.faded ? " is-faded" : ""}${isMine ? " is-mine" : ""}" data-id="${esc(i.id)}">
            <label class="bpt-check"><input type="checkbox" data-bpt-done="${esc(i.id)}" ${it.done ? "checked" : ""} ${opts.canTick ? "" : "disabled"} aria-label="Done" /></label>
            <div class="bpt-body">
              <div class="bpt-text">${i.html}</div>${typeof opts.extra === "function" ? (opts.extra(i, s.key) || "") : ""}
              <div class="bpt-meta">
                ${it.done && it.by ? `<span>✓ ${esc(it.by)}${it.at ? " · " + esc(when(it.at)) : ""}</span>` : ""}
                ${who ? `<span class="bpt-who">👤 ${esc(who.join(", "))}</span>` : ""}
                ${opts.canTick ? `<button type="button" class="bpt-link" data-bpt-note="${esc(i.id)}">${it.note ? "Edit note" : "+ Note"}</button>` : ""}
                ${opts.owner ? `<button type="button" class="bpt-link" data-bpt-delegate="${esc(i.id)}">Delegate</button>` : ""}
              </div>
              ${it.note ? `<div class="bpt-note">📝 ${esc(it.note)}${it.note_by ? ` <span ${muted}>— ${esc(it.note_by)}</span>` : ""}</div>` : ""}
              <div class="bpt-noteedit" hidden>
                <textarea rows="2" maxlength="2000" aria-label="Note">${esc(it.note || "")}</textarea>
                <div class="bpt-row"><button type="button" class="bpt-btn bpt-btn--primary" data-bpt-note-save="${esc(i.id)}">Save note</button>
                <button type="button" class="bpt-btn" data-bpt-note-cancel="1">Cancel</button></div>
              </div>
            </div></li>`;
      }).join("");
      return `<section class="bpt-sec${mine.has("section:" + s.key) ? " is-mine" : ""}" data-sec="${esc(s.key)}">${head}
        ${rows ? `<ul class="bpt-list">${rows}</ul>` : `<div class="bpt-hint">Nothing in this section.</div>`}</section>`;
    }).join("");
    const addOwn = opts.canEdit && !secs.some((s) => s.key === "custom")
      ? `<div class="bpt-row"><button type="button" class="bpt-btn" data-bpt-edit="custom">+ Add our own checklist</button></div>` : "";
    host.innerHTML = html + addOwn;
    host._bptSecs = secs;

    if (host._bptWired) { host._bptOpts = opts; return; }
    host._bptWired = true;
    host._bptOpts = opts;
    host.addEventListener("change", (e) => {
      const id = e.target && e.target.getAttribute("data-bpt-done");
      if (id && host._bptOpts.onItem) host._bptOpts.onItem(id, { done: e.target.checked });
    });
    host.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t || !host.contains(t)) return;
      const o = host._bptOpts;
      const rerender = () => render(host, host._bptOpts);
      if (t.hasAttribute("data-bpt-edit")) { host._bptEditing = t.getAttribute("data-bpt-edit"); rerender(); host.querySelector(".bpt-editbox")?.focus(); return; }
      if (t.hasAttribute("data-bpt-cancel")) { host._bptEditing = null; rerender(); return; }
      if (t.hasAttribute("data-bpt-save")) {
        const key = t.getAttribute("data-bpt-save");
        const box = t.closest(".bpt-sec").querySelector(".bpt-editbox");
        const lines = String(box ? box.value : "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 200);
        host._bptEditing = null;
        if (o.onSection) o.onSection(key, lines);
        return;
      }
      if (t.hasAttribute("data-bpt-reset")) { host._bptEditing = null; if (o.onSection) o.onSection(t.getAttribute("data-bpt-reset"), null); return; }
      if (t.hasAttribute("data-bpt-note")) {
        const ed = t.closest(".bpt-body").querySelector(".bpt-noteedit");
        if (ed) { ed.hidden = false; ed.querySelector("textarea")?.focus(); }
        return;
      }
      if (t.hasAttribute("data-bpt-note-cancel")) { const ed = t.closest(".bpt-noteedit"); if (ed) ed.hidden = true; return; }
      if (t.hasAttribute("data-bpt-note-save")) {
        const ta = t.closest(".bpt-noteedit").querySelector("textarea");
        if (o.onItem) o.onItem(t.getAttribute("data-bpt-note-save"), { note: String(ta ? ta.value : "").trim() });
        return;
      }
      if (t.hasAttribute("data-bpt-delegate") && o.onDelegate) {
        const id = t.getAttribute("data-bpt-delegate");
        const it = (host._bptSecs || []).flatMap((s) => s.items).find((i) => i.id === id);
        o.onDelegate({ items: [id], title: it ? it.text : "" });
        return;
      }
      if (t.hasAttribute("data-bpt-delegate-sec") && o.onDelegate) {
        const key = t.getAttribute("data-bpt-delegate-sec");
        const s = (host._bptSecs || []).find((x) => x.key === key);
        o.onDelegate({ items: ["section:" + key], title: s ? s.title : key });
      }
    });
  }

  // Shared styles (the bid page and plan.html both use them).
  const CSS = `
  .bpt-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:12px 0 4px;padding:8px 10px;border:1px solid var(--border,#e2e8f0);border-radius:10px;background:var(--surface-2,#f8fafc)}
  .bpt-bar{flex:1 1 160px;height:6px;border-radius:99px;background:#e2e8f0;overflow:hidden;min-width:120px}
  .bpt-bar>i{display:block;height:100%;background:#16a34a}
  .bpt-sec{margin:14px 0 4px;padding:8px 10px;border:1px solid transparent;border-radius:10px}
  .bpt-sec.is-mine{border-color:#93c5fd;background:#eff6ff}
  .bpt-sec__head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between}
  .bpt-sec__head h4{margin:0;font-size:13.5px}
  .bpt-sec__tools{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .bpt-count{font-weight:500;font-size:11.5px;color:var(--muted,#64748b);margin-left:4px}
  .bpt-list{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px}
  .bpt-item{display:flex;gap:8px;align-items:flex-start;padding:5px 6px;border-radius:8px}
  .bpt-item:hover{background:var(--surface-2,#f8fafc)}
  .bpt-item.is-mine{background:#eff6ff}
  .bpt-item.is-faded .bpt-text{opacity:.55}
  .bpt-item.is-done .bpt-text{text-decoration:line-through;color:var(--muted,#64748b)}
  .bpt-check input{width:16px;height:16px;margin-top:2px;cursor:pointer}
  .bpt-body{flex:1;min-width:0}
  .bpt-meta{display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--muted,#64748b);margin-top:2px}
  .bpt-note{margin-top:4px;padding:6px 8px;border-radius:6px;background:#fefce8;font-size:12.5px;white-space:pre-wrap}
  .bpt-noteedit textarea,.bpt-editbox{width:100%;box-sizing:border-box;font:inherit;font-size:12.5px;padding:6px 8px;border:1px solid var(--border,#cbd5e1);border-radius:8px;margin-top:6px}
  .bpt-row{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
  .bpt-btn{font:inherit;font-size:12px;padding:3px 10px;border-radius:7px;border:1px solid var(--border,#cbd5e1);background:var(--surface,#fff);color:inherit;cursor:pointer}
  .bpt-btn--primary{background:#166534;border-color:#166534;color:#fff}
  .bpt-link{font:inherit;font-size:11.5px;border:0;background:none;padding:0;color:#2563eb;cursor:pointer}
  .bpt-pill{font-size:11px;padding:1px 8px;border-radius:99px;background:#e2e8f0;color:#475569;font-weight:500}
  .bpt-pill.is-req{background:#fee2e2;color:#991b1b}
  .bpt-who{font-size:11.5px;color:#1d4ed8}
  .bpt-hint{font-size:11.5px;color:var(--muted,#64748b);margin-top:4px}
  .bpt-rules{margin:4px 0 0 18px;padding:0;font-size:12.5px}
  .bpt-dlg{position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px}
  .bpt-dlg__box{background:var(--surface,#fff);color:inherit;border-radius:12px;max-width:480px;width:100%;max-height:90vh;overflow:auto;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-size:13px}
  .bpt-dlg__box h3{margin:0 0 8px;font-size:15px}
  .bpt-dlg__box label{display:block;margin-top:10px;font-weight:600;font-size:12.5px}
  .bpt-dlg__box input[type=text],.bpt-dlg__box input[type=email],.bpt-dlg__box select,.bpt-dlg__box textarea{width:100%;box-sizing:border-box;font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--border,#cbd5e1);border-radius:8px;margin-top:4px;font-weight:400}
  .bpt-dlg__box .bpt-opt{display:flex;gap:6px;align-items:flex-start;font-weight:400;margin-top:6px}
  .bpt-dels{display:grid;gap:6px;margin-top:8px}
  .bpt-del{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:6px 8px;border:1px solid var(--border,#e2e8f0);border-radius:8px;font-size:12.5px}
  .bpt-ondocs{margin-top:4px;font-size:12.5px;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px 8px}
  @media (max-width:640px){.bpt-sec__head{align-items:flex-start}.bpt-dlg__box{padding:14px}}
  `;
  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("bptCss")) return;
    const s = document.createElement("style");
    s.id = "bptCss";
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // 11 Dec: "Gather the forms, certificates, insurance and references" read as if nothing had been uploaded, with the
  // company's certificates and policies already on file. Under that step: what is on file, and what is out of date.
  // docs: [{filename, expiry_date}]; deadline / today: Date or null. Returns "" when there is nothing to say.
  const GATHER_STEP = /^gather the forms, certificates/i;
  function dayOf(v) {
    const m = String(v || "").match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function docsOnFileHtml(docs, company, deadline, today) {
    const list = (Array.isArray(docs) ? docs : []).filter((d) => d && String(d.filename || "").trim());
    const who = company ? ` for ${esc(company)}` : "";
    if (!list.length) return `<div class="bpt-ondocs">No documents on file${who} yet: add certificates and policies in Company profiles → Documents, and they are reused in every bid.</div>`;
    const t = today || new Date();
    const day0 = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const name = (f) => String(f).replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/_/g, " ");
    const expired = [], beforeDeadline = [];
    list.forEach((d) => {
      const e = dayOf(d.expiry_date);
      if (!e) return;
      if (e < day0) expired.push(d);
      else if (deadline && e < deadline) beforeDeadline.push(d);
    });
    const shown = list.slice(0, 8).map((d) => esc(name(d.filename))).join(", ") + (list.length > 8 ? `, and ${list.length - 8} more` : "");
    const warn = [
      expired.length ? `⚠ Out of date: ${expired.map((d) => `${esc(name(d.filename))} (expired ${esc(String(d.expiry_date).slice(0, 10))})`).join(", ")}.` : "",
      beforeDeadline.length ? `⚠ Expires before the deadline: ${beforeDeadline.map((d) => `${esc(name(d.filename))} (${esc(String(d.expiry_date).slice(0, 10))})`).join(", ")}.` : "",
    ].filter(Boolean).join(" ");
    return `<div class="bpt-ondocs">✓ Already on file${who}: ${list.length} document${list.length === 1 ? "" : "s"} (${shown}).`
      + ` ${warn || "None is out of date."} Only what the buyer asks for and is not on file still needs gathering.</div>`;
  }

  const api = { esc, hash, planSections, sections, progress, render, injectCss, when, GATHER_STEP, docsOnFileHtml };
  root.BidPlanTracker = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
