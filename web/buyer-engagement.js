/* TenderFlow buyer workspace: market engagement (preliminary market engagement planning).
   Registers the "engagements" view on window.BW (see buyer-workspace.js) and talks only to
   /api/market-engagement/*. A plan moves through five steps: scope, suppliers, notice, responses,
   hand-over. TenderFlow drafts the notice and keeps the record; it does not publish to Find a Tender
   or email suppliers, and the screens say so where it matters. */
(function () {
  "use strict";

  const root = typeof window !== "undefined" ? window : globalThis;
  const BW = (root.BW = root.BW || {});
  if (!BW.registerView) return; // core not loaded (e.g. a stray include)
  const { esc, fmtInt, fmtMoney, fmtDate, plural, api, toast, openModal, closeModal, navigate, copyText, download, skeleton } = BW;

  const STATUS = {
    draft: { label: "Draft", cls: "" },
    published: { label: "Published", cls: "bw-badge--good" },
    closed: { label: "Closed", cls: "bw-badge--info" },
    converted: { label: "Handed over", cls: "bw-badge--accent" },
  };
  const SUPPLIER_STATUS = [
    ["not_contacted", "Not yet contacted"], ["invited", "Invited"], ["responded", "Responded"],
    ["declined", "Declined"], ["no_response", "No response"],
  ];
  const TYPES = [
    ["questionnaire", "Supplier questionnaire"], ["supplier_day", "Supplier day"],
    ["both", "Questionnaire and supplier day"], ["meetings", "One-to-one meetings"],
  ];
  // Each piece has a model (plain data) and an HTML view of it; React (src/screens/BuyerEngagement.tsx) draws the same
  // model through TFDraw when it is loaded, and the view draws it when it is not. Both draw the same HTML.
  const txt = (v) => String(v ?? "");
  const statusModel = (s) => ({ label: (STATUS[s] || STATUS.draft).label, cls: (STATUS[s] || STATUS.draft).cls });
  const badgeViewHtml = (b) => `<span class="bw-badge ${b.cls}">${esc(b.label)}</span>`;
  const statusBadge = (s) => badgeViewHtml(statusModel(s));
  function draw(name, el, m, view) {
    if (typeof root.TFDraw === "function" && root.TFDraw(name, el, m)) return;
    el.innerHTML = view(m);
  }
  const byReact = (el) => Boolean(el && el.dataset && el.dataset.react);

  const detail = { plan: null, open: new Set(), scopeDraft: null, noticeDraft: null, missing: [], busy: false };

  // ── list ────────────────────────────────────────────────────────────────────────────────────
  const miniStepsModel = (steps) => steps.map((s) => (s.state === "done" ? "is-done" : s.state === "active" ? "is-active" : ""));
  function miniStepsViewHtml(m) {
    return `<div class="bw-mini-steps" aria-hidden="true">${m.map((cls) => `<i class="${cls}"></i>`).join("")}</div>`;
  }
  const miniSteps = (steps) => miniStepsViewHtml(miniStepsModel(steps));
  function planCardModel(p) {
    const active = p.steps.find((s) => s.state === "active");
    return {
      id: txt(p.id), title: txt(p.title), badge: statusModel(p.status), category: txt(p.category_label || ""),
      value: p.est_value != null ? `${fmtMoney(p.est_value)}${p.term_years ? ` over ${String(p.term_years)} yr${p.term_years === 1 ? "" : "s"}` : ""}` : null,
      suppliers: `${plural(p.supplier_counts.included, "supplier")}${p.supplier_counts.responded ? `, ${fmtInt(p.supplier_counts.responded)} responded` : ""}`,
      updated: `updated ${fmtDate(p.updated_at)}`, steps: miniStepsModel(p.steps), next: active ? `Next: ${active.title}` : "All steps complete",
    };
  }
  function planCardViewHtml(m) {
    return `<a class="bw-card bw-plan" href="#/engagements/${esc(m.id)}">
      <div class="bw-plan__top"><h2 class="bw-plan__title">${esc(m.title)}</h2>${badgeViewHtml(m.badge)}</div>
      <div class="bw-plan__meta"><span>${esc(m.category)}</span>
        ${m.value != null ? `<span>${esc(m.value)}</span>` : ""}
        <span>${esc(m.suppliers)}</span>
        <span>${esc(m.updated)}</span></div>
      ${miniStepsViewHtml(m.steps)}
      <div class="bw-hint">${esc(m.next)}</div></a>`;
  }
  const planCard = (p) => planCardViewHtml(planCardModel(p));
  // null while the list loads
  const listModel = (plans) => (plans ? { kind: "list", plans: plans.map(planCardModel) } : { kind: "loading" });
  function listViewHtml(m) {
    if (m.kind === "loading") return `<div class="bw-page"><div class="bw-head"><h1>Market engagement</h1></div>${skeleton(3)}</div>`;
    return `<div class="bw-page"><div class="bw-head"><div class="bw-head__row"><div><h1>Market engagement</h1>
        <p>Talk to the market before you write the specification. Plan a preliminary market engagement, choose who to approach from who actually wins this work, draft the notice, and keep a fair, auditable record.</p></div>
        <button class="bw-btn bw-btn--primary" data-action="eng-new">New market engagement</button></div></div>
      <div class="bw-note bw-note--info">TenderFlow drafts your notice and keeps the record. It does not publish to Find a Tender or email suppliers: you publish the notice yourself, then record the link here.</div>
      ${m.plans.length ? m.plans.map(planCardViewHtml).join("") : `<div class="bw-card"><div class="bw-empty"><strong>No engagements yet</strong>Start one when you are planning a new purchase or a re-procurement. You can begin from a contract that is ending soon on your dashboard.
        <div class="bw-actions" style="justify-content:center"><button class="bw-btn bw-btn--primary" data-action="eng-new">New market engagement</button></div></div></div>`}</div>`;
  }
  let lastList = null;
  async function renderList(ctx) {
    draw("bwEngList", ctx.main, listModel(null), listViewHtml);
    const { plans } = await api("/api/market-engagement");
    if (!ctx.isCurrent()) return;
    lastList = listModel(plans);
    draw("bwEngList", ctx.main, lastList, listViewHtml);
  }

  // ── create ──────────────────────────────────────────────────────────────────────────────────
  function categoryModel(spec, id = "engCategory", disabled = false) {
    const presets = (BW.state.options && BW.state.options.presets) || [];
    const isPreset = spec && spec.preset;
    // The API holds a CPV as the prefix without its trailing zeros (48445); show the full 8-digit code.
    const cpvShown = spec && /^\d{2,7}$/.test(String(spec.cpv || "")) ? String(spec.cpv).padEnd(8, "0") : spec && spec.cpv;
    const custom = spec && !spec.preset ? [cpvShown, spec.q].filter(Boolean).join(" ") : "";
    return { id, disabled: Boolean(disabled), custom: txt(custom),
      options: presets.map((p) => ({ value: txt(p.preset), label: txt(p.label), selected: Boolean(isPreset && spec.preset === p.preset) })) };
  }
  function categoryViewHtml(m) {
    const dis = m.disabled ? "disabled" : "";
    return `<label class="bw-label" for="${m.id}">Category</label>
      <select class="bw-select" id="${m.id}" data-category-select ${dis}>${m.options.map((o) => `<option value="${esc(o.value)}" ${o.selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
        <option value="__custom" ${m.custom ? "selected" : ""}>Something else…</option></select>
      <div id="${m.id}Wrap" class="${m.custom ? "" : "hidden"}"><input class="bw-input" id="${m.id}Custom" style="margin-top:8px" placeholder="A CPV code such as 50720000, or words such as “tree surgery”" value="${esc(m.custom)}" aria-label="CPV code or search words" ${dis}></div>`;
  }
  const categoryFields = (spec, id = "engCategory", disabled = "") => categoryViewHtml(categoryModel(spec, id, disabled));
  function readCategory(rootEl, id = "engCategory") {
    const choice = rootEl.querySelector(`#${id}`).value;
    if (choice !== "__custom") return { preset: choice };
    const text = rootEl.querySelector(`#${id}Custom`).value.trim();
    if (/^[\d\s-]+$/.test(text)) return { cpv: text.replace(/\D/g, "") };
    return { q: text };
  }
  function sameCategory(a, b) {
    // 5072, 50720 and 50720000 are the same CPV (the server keeps the prefix without trailing zeros).
    const cpv = (v) => (v ? String(v).replace(/\D/g, "").replace(/0+$/, "") || null : null);
    return JSON.stringify([a.preset || null, cpv(a.cpv), a.q || null]) === JSON.stringify([b.preset || null, cpv(b.cpv), b.q || null]);
  }
  // The category a new plan starts on: the one being researched in Market Radar when it comes from there (a full
  // spec), a CPV code from a contract that is ending, or nothing. It used to fall back to the first preset every time.
  function prefillSpec(prefill = {}) {
    const c = prefill.category;
    if (c && (c.preset || c.cpv || c.q)) return c.preset ? { preset: c.preset } : { cpv: c.cpv || undefined, q: c.q || undefined };
    if (prefill.cpv) {
      // A CPV that belongs to one of the listed categories pre-selects it ("Grounds & tree works" for 77211600), not "Something else…".
      const digits = String(prefill.cpv).replace(/\D/g, "");
      let best = null, bestLen = 0;
      for (const p of (BW.state.options && BW.state.options.presets) || []) {
        for (const c of p.cpv || []) if (digits.startsWith(c) && c.length > bestLen) { best = p.preset; bestLen = c.length; }
      }
      return best ? { preset: best } : { cpv: String(prefill.cpv) };
    }
    if (prefill.preset) return { preset: prefill.preset };
    return null;
  }
  // An account that is not verified as working for a public body can read Market Radar but not plan an engagement (QA W1). The server
  // refuses it too (403); this keeps the form from opening at all.
  function planningAllowed() {
    const v = BW.state && BW.state.verification;
    if (v && !v.verified) { toast((v.message || "Planning an engagement needs a verified public-body account."), true); return false; }
    return true;
  }
  function newModel(prefill = {}) {
    return {
      incumbent: prefill.incumbent ? String(prefill.incumbent).replace(/[\s:;,.]+$/, "") : null,
      title: txt(prefill.title || ""), category: categoryModel(prefillSpec(prefill)),
      value: txt(prefill.value || ""), term: txt(prefill.term || ""), types: TYPES.map(([value, label]) => ({ value, label })),
    };
  }
  function newViewHtml(m) {
    return `<h2 id="bwModalTitle">New market engagement</h2>
      <p class="bw-card__sub">Start with the basics. You can change everything later.${m.incumbent != null ? ` Filled in from the current contract with ${esc(m.incumbent)}; check the value and term.` : ""}</p>
      <div id="engNewError"></div>
      <label class="bw-label" for="engTitle">Title</label>
      <input class="bw-input" id="engTitle" maxlength="200" placeholder="For example: Responsive repairs and gas servicing, 2027 framework" value="${esc(m.title)}">
      ${categoryViewHtml(m.category)}
      <div class="bw-field-row"><div><label class="bw-label" for="engValue">Estimated value (£)</label><input class="bw-input" id="engValue" type="number" min="0" step="1000" value="${esc(m.value)}" placeholder="e.g. 2,100,000" aria-describedby="engValueHint"><span class="bw-hint" id="engValueHint">In pounds, for the whole term.</span></div>
        <div><label class="bw-label" for="engTerm">Term (years)</label><input class="bw-input" id="engTerm" type="number" min="0.5" max="30" step="0.5" value="${esc(m.term)}" placeholder="4"></div></div>
      <label class="bw-label" for="engType">How will you engage?</label>
      <select class="bw-select" id="engType">${m.types.map((t) => `<option value="${t.value}">${t.label}</option>`).join("")}</select>
      <div class="bw-actions bw-actions--end"><button class="bw-btn" data-action="modal-close">Cancel</button><button class="bw-btn bw-btn--primary" data-action="eng-create">Create plan</button></div>`;
  }
  async function openNewEngagement(prefill = {}) {
    if (!planningAllowed()) return;
    await BW.ensureOptions();
    const m = newModel(prefill);
    openModal((box) => draw("bwEngNew", box, m, newViewHtml));
  }
  // #engNewError: the dialog's error line ({ text }, nothing when empty), drawn into React's box by React (BadNote) or here
  function badNoteViewHtml(m) {
    return m.text ? `<div class="bw-note bw-note--bad">${esc(m.text)}</div>` : "";
  }
  async function createPlan() {
    if (!planningAllowed()) return;
    const box = document.getElementById("bwModalBox");
    const errorBox = box.querySelector("#engNewError");
    draw("bwBadNote", errorBox, { text: "" }, badNoteViewHtml);
    const body = {
      title: box.querySelector("#engTitle").value.trim(),
      category: readCategory(box),
      est_value: box.querySelector("#engValue").value || null,
      term_years: box.querySelector("#engTerm").value || null,
      engagement_type: box.querySelector("#engType").value,
    };
    if (body.category.q === "") { draw("bwBadNote", errorBox, { text: "Enter a CPV code or some words to describe the category." }, badNoteViewHtml); return; }
    try {
      const plan = await api("/api/market-engagement", { method: "POST", body });
      closeModal();
      toast("Engagement created");
      navigate(`#/engagements/${plan.id}`);
    } catch (err) {
      draw("bwBadNote", errorBox, { text: txt(err.message) }, badNoteViewHtml);
    }
  }

  // ── detail ──────────────────────────────────────────────────────────────────────────────────
  function locked() { return detail.plan.status === "converted"; }

  // plain text; stepSummary is the same as HTML
  function stepSummaryText(plan, n) {
    switch (n) {
      case 1: return `${txt(plan.category_label || "")}${plan.est_value != null ? ` · ${fmtMoney(plan.est_value)}` : ""}`;
      case 2: return plural(plan.supplier_counts.included, "supplier") + " chosen";
      case 3: {
        if (plan.published_at) return `Published ${fmtDate(plan.published_at)}`;
        // text generated or typed but not saved yet: "Not drafted yet" would be wrong, "Draft saved" worse
        const unsaved = detail.noticeDraft != null && String(detail.noticeDraft).trim() !== String(plan.notice_text || "").trim() && String(detail.noticeDraft).trim() !== "";
        return unsaved ? "Unsaved draft" : (plan.notice_text ? "Draft saved" : "Not drafted yet");
      }
      case 4: return plan.status === "draft" ? "Opens when you publish" : `${fmtInt(plan.supplier_counts.responded)} of ${fmtInt(plan.supplier_counts.included)} responded`;
      default: return plan.converted_at ? `Handed over ${fmtDate(plan.converted_at)}` : "Not yet";
    }
  }
  const stepSummary = (plan, n) => esc(stepSummaryText(plan, n));

  function scopeValue(key) {
    const d = detail.scopeDraft;
    return d && key in d ? d[key] : detail.plan[key];
  }
  const SCOPE_KEYS = ["title", "organisation", "est_value", "term_years", "objectives", "supplier_day_at", "supplier_day_place", "response_deadline", "contact_name", "contact_email"];
  function scopeModel(plan) {
    const type = scopeValue("engagement_type") || "questionnaire";
    const v = {};
    for (const k of SCOPE_KEYS) v[k] = txt(scopeValue(k));
    const c = plan.category;
    return {
      kind: "scope", disabled: locked(), v, type: txt(type), needsDay: type === "supplier_day" || type === "both",
      category: categoryModel(c || {}, "sCategory", locked()), categoryLabel: txt(plan.category_label || ""),
      radarHref: BW.buildHash(["radar"], BW.specToParams(c && c.preset ? { preset: c.preset } : { cpv: c && c.cpv, q: c && c.q })),
      types: TYPES.map(([value, label]) => ({ value, label })),
    };
  }
  function scopeViewHtml(m) {
    const dis = m.disabled ? "disabled" : "";
    const v = (k) => esc(m.v[k]);
    return `<div class="bw-field-row"><div><label class="bw-label" for="sTitle">Title</label><input class="bw-input" id="sTitle" data-scope="title" maxlength="200" value="${v("title")}" ${dis}></div>
        <div><label class="bw-label" for="sOrg">Contracting authority</label><input class="bw-input" id="sOrg" data-scope="organisation" maxlength="200" value="${v("organisation")}" ${dis}></div></div>
      <div style="margin-top:6px">${categoryViewHtml(m.category)}</div>
      <p class="bw-hint">Current category: <b>${esc(m.categoryLabel)}</b> · <a class="bw-link" href="${esc(m.radarHref)}">Research it in Market Radar</a></p>
      <div class="bw-field-row"><div><label class="bw-label" for="sValue">Estimated value (£)</label><input class="bw-input" id="sValue" data-scope="est_value" type="number" min="0" step="1000" value="${v("est_value")}" ${dis}></div>
        <div><label class="bw-label" for="sTerm">Term (years)</label><input class="bw-input" id="sTerm" data-scope="term_years" type="number" min="0.5" max="30" step="0.5" value="${v("term_years")}" ${dis}></div></div>
      <label class="bw-label" for="sType">How will you engage?</label>
      <select class="bw-select" id="sType" data-scope="engagement_type" ${dis}>${m.types.map((t) => `<option value="${t.value}" ${t.value === m.type ? "selected" : ""}>${t.label}</option>`).join("")}</select>
      <label class="bw-label" for="sObjectives">What do you want to learn from the market?</label>
      <textarea class="bw-textarea" id="sObjectives" data-scope="objectives" maxlength="4000" placeholder="For example: how suppliers would structure lots, realistic mobilisation times, price drivers, and risks in our draft requirements." ${dis}>${v("objectives")}</textarea>
      <div class="bw-field-row ${m.needsDay ? "" : "hidden"}" id="dayRow"><div><label class="bw-label" for="sDayAt">Supplier day: date and time</label><input class="bw-input" id="sDayAt" data-scope="supplier_day_at" maxlength="120" placeholder="20 November 2026, 10:00" value="${v("supplier_day_at")}" ${dis}></div>
        <div><label class="bw-label" for="sDayPlace">Supplier day: place or link</label><input class="bw-input" id="sDayPlace" data-scope="supplier_day_place" maxlength="200" value="${v("supplier_day_place")}" ${dis}></div></div>
      <div class="bw-field-row"><div><label class="bw-label" for="sDeadline">Response deadline</label><input class="bw-input" id="sDeadline" data-scope="response_deadline" type="date" value="${v("response_deadline")}" ${dis}></div><div></div></div>
      <div class="bw-field-row"><div><label class="bw-label" for="sContact">Contact name</label><input class="bw-input" id="sContact" data-scope="contact_name" maxlength="120" value="${v("contact_name")}" ${dis}></div>
        <div><label class="bw-label" for="sEmail">Contact email</label><input class="bw-input" id="sEmail" data-scope="contact_email" type="email" maxlength="200" value="${v("contact_email")}" ${dis}></div></div>
      ${m.disabled ? "" : '<div class="bw-actions"><button class="bw-btn bw-btn--primary" data-action="eng-save-scope">Save scope</button></div>'}`;
  }
  const stepScope = (plan) => scopeViewHtml(scopeModel(plan));

  function supplierRowModel(s) {
    const st = s.stats || {};
    const meta = [st.buyers ? `${plural(st.buyers, "buyer")}` : null, st.awards ? `${plural(st.awards, "award")}` : null, (st.typical_contract || st.avg_contract) ? `typical contract ${fmtMoney(st.typical_contract || st.avg_contract)}` : null].filter(Boolean).join(" · ");
    return {
      id: txt(s.id), name: txt(s.supplier_name), included: Boolean(s.included), manual: s.source === "manual", size: st.size_hint ? txt(st.size_hint) : null,
      sub: meta ? `${meta}${st.latest_signed ? ` · latest award ${fmtDate(st.latest_signed)}` : ""}` : null,
    };
  }
  function supplierRowViewHtml(r, dis) {
    return `<tr><td data-label="Include"><input type="checkbox" data-supplier="${esc(r.id)}" data-field="included" ${r.included ? "checked" : ""} ${dis} aria-label="Include ${esc(r.name)}"></td>
      <td class="bw-cell-main" data-label="Supplier"><span class="bw-name">${esc(r.name)}</span>
        ${r.manual ? ' <span class="bw-badge">Added by you</span>' : ""}${r.size != null ? ` <span class="bw-badge bw-badge--info" title="Typical contract size is only a proxy: notices do not say whether a supplier is an SME">${esc(r.size)}</span>` : ""}
        ${r.sub != null ? `<span class="bw-sub">${esc(r.sub)}</span>` : ""}</td>
      <td class="num"><button class="bw-link" data-action="eng-remove-supplier" data-id="${esc(r.id)}" ${dis}>Remove</button></td></tr>`;
  }
  function suppliersModel(plan) {
    return { kind: "suppliers", disabled: locked(), rows: plan.suppliers.map(supplierRowModel),
      count: `${fmtInt(plan.supplier_counts.included)} of ${fmtInt(plan.suppliers.length)} included.` };
  }
  function suppliersViewHtml(m) {
    const dis = m.disabled ? "disabled" : "";
    return `<p class="bw-card__sub">Start from the suppliers that have actually won this kind of work, then add anyone else you know. Include everyone you will approach, and give them the same information.</p>
      <div class="bw-toolbar"><button class="bw-btn bw-btn--primary" data-action="eng-match" ${dis}>Find suppliers from award history</button>
        <label class="bw-filters__check" style="padding:0"><input type="checkbox" id="smallerFirst"> Smaller suppliers first</label>
        <select class="bw-select" id="matchWindow" aria-label="Award history to use"><option value="3y">last 3 years</option><option value="5y" selected>last 5 years</option><option value="all">all time</option></select></div>
      <p class="bw-hint" style="margin:-4px 0 12px">“Smaller suppliers first” orders by typical contract size, a proxy for SME participation: award notices do not say whether a supplier is an SME.</p>
      <div class="bw-toolbar"><input class="bw-input" id="manualSupplier" maxlength="200" placeholder="Add a supplier by name" aria-label="Supplier name" ${dis}><button class="bw-btn" data-action="eng-add-supplier" ${dis}>Add</button></div>
      ${m.rows.length ? `<div class="bw-table-wrap"><table class="bw-table bw-table--stack"><thead><tr><th>Include</th><th>Supplier</th><th></th></tr></thead><tbody>${m.rows.map((r) => supplierRowViewHtml(r, dis)).join("")}</tbody></table></div>
        <p class="bw-hint">${esc(m.count)}</p>`
      : '<div class="bw-empty">No suppliers yet. Use “Find suppliers from award history” or add one by name.</div>'}`;
  }
  const stepSuppliers = (plan) => suppliersViewHtml(suppliersModel(plan));

  function noticeModel(plan) {
    const text = detail.noticeDraft != null ? detail.noticeDraft : (plan.notice_text || "");
    return {
      kind: "notice", disabled: locked(), text: txt(text), missing: detail.missing.map(txt), published: plan.status !== "draft",
      publishedAt: fmtDate(plan.published_at), url: plan.published_url ? { href: BW.safeUrl(plan.published_url) || "#", text: txt(plan.published_url) } : null,
    };
  }
  function noticeViewHtml(m) {
    const dis = m.disabled ? "disabled" : "";
    return `<p class="bw-card__sub">A draft you can edit, built from your scope. Check it against current Procurement Act 2023 guidance and your own notice template before you use it.</p>
      ${m.missing.length ? `<div class="bw-note bw-note--warn"><strong>Still to fill in:</strong> ${m.missing.map(esc).join(", ")}. Add them in step 1, then regenerate.</div>` : ""}
      <label class="bw-label" for="noticeText">Notice text</label>
      <textarea class="bw-textarea bw-textarea--tall" id="noticeText" ${dis} placeholder="Choose “Generate draft” to build the notice from your scope.">${esc(m.text)}</textarea>
      <div class="bw-actions"><button class="bw-btn bw-btn--primary" data-action="eng-save-notice" ${dis}>Save draft</button>
        <button class="bw-btn" data-action="eng-regenerate" ${dis}>${m.text ? "Regenerate from scope" : "Generate draft"}</button>
        <button class="bw-btn" data-action="eng-copy-notice">Copy</button><button class="bw-btn" data-action="eng-download-notice">Download .txt</button></div>
      <h3 class="bw-card__title" style="margin-top:20px">Publishing</h3>
      ${m.published ? `<div class="bw-note bw-note--info">Marked as published ${esc(m.publishedAt)}${m.url ? `: <a class="bw-link" href="${esc(m.url.href)}" target="_blank" rel="noopener noreferrer">${esc(m.url.text)}</a>` : ""}.</div>`
        : `<div class="bw-note">TenderFlow does not publish notices. Copy the text above into Find a Tender (or your own e-notification route), then record it here. Save the draft first.</div>
          <div class="bw-toolbar"><input class="bw-input" id="publishUrl" style="width:380px" placeholder="Link to the published notice (optional)" aria-label="Link to the published notice"><button class="bw-btn bw-btn--primary" data-action="eng-publish">Mark as published</button></div>`}`;
  }
  const stepNotice = (plan) => noticeViewHtml(noticeModel(plan));

  const logTime = (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  function responsesModel(plan) {
    return {
      kind: "responses", disabled: locked(),
      rows: plan.suppliers.filter((s) => s.included).map((s) => ({ id: txt(s.id), name: txt(s.supplier_name), status: txt(s.status), note: txt(s.note || "") })),
      statuses: SUPPLIER_STATUS.map(([value, label]) => ({ value, label })),
      log: plan.log.slice().reverse().map((e) => ({ at: logTime(e.at), message: txt(e.message) })),
      closable: plan.status === "published",
    };
  }
  function responsesViewHtml(m) {
    const dis = m.disabled ? "disabled" : "";
    const rows = m.rows.map((r) => `<tr><td class="bw-cell-main" data-label="Supplier"><span class="bw-name">${esc(r.name)}</span></td>
      <td data-label="Status"><select class="bw-select" data-supplier="${esc(r.id)}" data-field="status" aria-label="Status for ${esc(r.name)}" ${dis}>${m.statuses.map((o) => `<option value="${o.value}" ${r.status === o.value ? "selected" : ""}>${o.label}</option>`).join("")}</select></td>
      <td data-label="Note"><input class="bw-input" data-supplier="${esc(r.id)}" data-field="note" maxlength="1000" value="${esc(r.note)}" placeholder="What was said or sent" aria-label="Note for ${esc(r.name)}" ${dis}></td></tr>`).join("");
    return `<p class="bw-card__sub">Record who you approached and what came back. Every status change is written to the record below, which doubles as your audit trail. Individual responses stay confidential to you.</p>
      ${m.rows.length ? `<div class="bw-table-wrap"><table class="bw-table bw-table--stack"><thead><tr><th>Supplier</th><th>Status</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="bw-empty">Choose suppliers in step 2 first.</div>'}
      <h3 class="bw-card__title" style="margin-top:20px">Engagement record</h3>
      ${m.disabled ? "" : '<div class="bw-toolbar"><input class="bw-input" id="logNote" style="width:420px" maxlength="500" placeholder="Add a note to the record" aria-label="Note for the record"><button class="bw-btn" data-action="eng-add-note">Add note</button></div>'}
      <ul class="bw-log">${m.log.map((e) => `<li><time>${esc(e.at)}</time><span>${esc(e.message)}</span></li>`).join("")}</ul>
      ${m.closable ? '<div class="bw-actions"><button class="bw-btn" data-action="eng-close">Close the engagement</button></div><p class="bw-hint">Close it once the response deadline has passed and you have what you need.</p>' : ""}`;
  }
  const stepResponses = (plan) => responsesViewHtml(responsesModel(plan));

  function handoverModel(plan) {
    return {
      kind: "handover", can: plan.allowed_transitions.includes("converted"), locked: locked(), convertedAt: fmtDate(plan.converted_at),
      engaged: fmtInt(plan.supplier_counts.included), responded: fmtInt(plan.supplier_counts.responded), entries: fmtInt(plan.log.length),
    };
  }
  function handoverViewHtml(m) {
    return `<p class="bw-card__sub">When you are ready to write the tender, take the scope, supplier list and record with you.</p>
      <div class="bw-grid bw-grid--3"><div class="bw-stat"><div class="bw-stat__label">Suppliers engaged</div><div class="bw-stat__value">${esc(m.engaged)}</div></div>
        <div class="bw-stat"><div class="bw-stat__label">Responded</div><div class="bw-stat__value">${esc(m.responded)}</div></div>
        <div class="bw-stat"><div class="bw-stat__label">Record entries</div><div class="bw-stat__value">${esc(m.entries)}</div></div></div>
      <div class="bw-actions"><button class="bw-btn bw-btn--primary" data-action="eng-handoff">Download hand-over pack (.md)</button>
        ${m.can ? '<button class="bw-btn" data-action="eng-convert">Mark as handed over to the tender</button>' : ""}</div>
      ${m.locked ? `<div class="bw-note bw-note--info">Handed over ${esc(m.convertedAt)}. This engagement is now read-only.</div>` : (m.can ? "" : '<p class="bw-hint">You can hand over once the notice has been published.</p>')}
      <ul class="bw-detail-list" style="margin-top:12px"><li>Reflect what you learned in the specification, lots and procurement route.</li>
        <li>Make sure anything shared with suppliers during the engagement is available to every bidder.</li>
        <li>Record why you did or did not act on what you heard.</li></ul>`;
  }
  const stepHandover = (plan) => handoverViewHtml(handoverModel(plan));

  const STEP_MODELS = [scopeModel, suppliersModel, noticeModel, responsesModel, handoverModel];
  const STEP_VIEWS = { scope: scopeViewHtml, suppliers: suppliersViewHtml, notice: noticeViewHtml, responses: responsesViewHtml, handover: handoverViewHtml };
  function stepperModel(plan) {
    const cur = [...detail.open][0] || 1;
    const idx = Math.min(Math.max(cur, 1), plan.steps.length) - 1;
    const s = plan.steps[idx];
    const last = idx === plan.steps.length - 1;
    return {
      rail: plan.steps.map((st) => ({ n: st.n, state: txt(st.state), current: st.n === idx + 1, title: txt(st.title), summary: stepSummaryText(plan, st.n) })),
      n: s.n, title: txt(s.title), body: STEP_MODELS[idx](plan),
      back: idx > 0 ? s.n - 1 : null, next: last ? null : { n: s.n + 1, label: `Next: ${plan.steps[idx + 1].title}` },
    };
  }
  function stepperViewHtml(m) {
    const rail = m.rail.map((s) => {
      const on = s.current;
      return `<li class="bw-step bw-step--${esc(s.state)}${on ? " bw-step--current" : ""}"><div class="bw-step__rail"><span class="bw-step__dot" aria-hidden="true">${s.state === "done" ? "✓" : s.n}</span><span class="bw-step__line"></span></div>
        <div class="bw-step__body"><button class="bw-stepper__head" type="button" data-action="eng-step" data-step="${s.n}" aria-expanded="${on}" aria-controls="step-${s.n}"${on ? ' aria-current="step"' : ""}><span>${esc(s.title)}</span><small>${esc(s.summary)}</small></button></div></li>`;
    }).join("");
    return `<div class="bw-wiz"><ol class="bw-steps bw-steps--side" aria-label="Steps">${rail}</ol>
      <section class="bw-wiz__main" id="step-${m.n}" aria-label="${esc(m.title)}">
        <h2 class="bw-wiz__title">${esc(m.title)}</h2>
        ${STEP_VIEWS[m.body.kind](m.body)}
        <div class="bw-wiz__nav">${m.back != null ? `<button class="bw-btn" type="button" data-action="eng-step" data-step="${m.back}">Back</button>` : "<span></span>"}
          ${m.next ? `<button class="bw-btn bw-btn--primary" type="button" data-action="eng-step" data-step="${m.next.n}">${esc(m.next.label)}</button>` : ""}</div>
      </section></div>`;
  }

  // null while the plan loads
  function detailModel(plan) {
    if (!plan) return { kind: "loading" };
    return {
      kind: "plan", title: txt(plan.title), badge: statusModel(plan.status), locked: locked(),
      sub: `${txt(plan.category_label || "")}${plan.organisation ? ` · ${plan.organisation}` : ""}`, stepper: stepperModel(plan),
    };
  }
  function detailViewHtml(m) {
    if (m.kind === "loading") return `<div class="bw-page">${skeleton(5)}</div>`;
    return `<div class="bw-page"><p style="margin:0 0 10px"><a class="bw-link" href="#/engagements">← All engagements</a></p>
      <div class="bw-head"><div class="bw-head__row"><div><h1>${esc(m.title)} ${badgeViewHtml(m.badge)}</h1>
        <p>${esc(m.sub)}</p></div></div></div>
      <div class="bw-card">${stepperViewHtml(m.stepper)}</div>
      ${m.locked ? "" : '<div class="bw-actions"><button class="bw-btn bw-btn--danger bw-btn--sm" data-action="eng-delete">Delete this engagement</button></div>'}</div>`;
  }
  const detailHtml = (plan) => detailViewHtml(detailModel(plan));

  function paint() {
    const main = document.getElementById("bwMain");
    const y = main.scrollTop;
    draw("bwEngDetail", main, detailModel(detail.plan), detailViewHtml);
    main.scrollTop = y;
  }

  async function loadMissing() {
    try {
      const n = await api(`/api/market-engagement/${detail.plan.id}/notice`);
      detail.missing = n.missing;
      detail.generated = n.text;
    } catch { detail.missing = []; }
  }

  async function renderDetail(ctx) {
    draw("bwEngDetail", ctx.main, detailModel(null), detailViewHtml);
    const plan = await api(`/api/market-engagement/${ctx.parts[1]}`);
    if (!ctx.isCurrent()) return;
    detail.plan = plan;
    detail.scopeDraft = null;
    detail.noticeDraft = null;
    const stepParam = Number(ctx.params.get("step"));
    detail.open = new Set([stepParam >= 1 && stepParam <= 5 ? stepParam : (plan.steps.find((s) => s.state === "active") || { n: 5 }).n]);
    await loadMissing();
    if (!ctx.isCurrent()) return;
    paint();
  }

  async function renderEngagements(ctx) {
    if (ctx.parts[1]) return renderDetail(ctx);
    return renderList(ctx);
  }

  // ── detail actions ──────────────────────────────────────────────────────────────────────────
  async function mutate(request, { ok } = {}) {
    if (detail.busy) return null;
    detail.busy = true;
    try {
      const res = await request();
      if (ok) toast(ok);
      return res;
    } catch (err) {
      toast(err.message, true);
      return null;
    } finally {
      detail.busy = false;
    }
  }
  function applyPlan(plan) { detail.plan = plan; }
  function scopeBody() {
    const body = {};
    Object.entries(detail.scopeDraft || {}).forEach(([k, v]) => { body[k] = v === "" ? null : v; });
    const select = document.getElementById("sCategory");
    if (select) {
      const chosen = readCategory(document.getElementById("bwMain"), "sCategory");
      if (chosen.q === "") throw new Error("Enter a CPV code or some words to describe the category.");
      if (!sameCategory(chosen, detail.plan.category || {})) body.category = chosen;
    }
    return body;
  }
  async function saveScope() {
    let body;
    try { body = scopeBody(); } catch (err) { toast(err.message, true); return; }
    if (!Object.keys(body).length) { toast("Nothing to save"); return; }
    if ("title" in body && !body.title) { toast("The title cannot be empty", true); return; }
    const plan = await mutate(() => api(`/api/market-engagement/${detail.plan.id}`, { method: "PATCH", body }), { ok: "Scope saved" });
    if (plan) { applyPlan(plan); detail.scopeDraft = null; await loadMissing(); paint(); }
  }
  async function matchSuppliers() {
    const smaller = document.getElementById("smallerFirst")?.checked || false;
    const window = document.getElementById("matchWindow")?.value || "5y";
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/suppliers/match`, { method: "POST", body: { smaller_first: smaller, window } }));
    if (!res) return;
    detail.plan = await api(`/api/market-engagement/${detail.plan.id}`);
    toast(res.added ? `Added ${plural(res.added, "supplier")} from ${res.basis.toLowerCase()}` : "No new suppliers to add");
    paint();
  }
  async function addSupplier() {
    const input = document.getElementById("manualSupplier");
    const name = (input.value || "").trim();
    if (name.length < 2) { toast("Enter the supplier's name", true); return; }
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/suppliers`, { method: "POST", body: { name } }));
    if (!res) return;
    detail.plan = await api(`/api/market-engagement/${detail.plan.id}`);
    toast(res.added ? "Supplier added" : "That supplier is already on the list");
    paint();
  }
  async function updateSupplier(id, change) {
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/suppliers/${id}`, { method: "PATCH", body: change }));
    if (!res) { paint(); return; }
    detail.plan = await api(`/api/market-engagement/${detail.plan.id}`);
    paint();
  }
  async function removeSupplier(id) {
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/suppliers/${id}`, { method: "DELETE" }), { ok: "Supplier removed" });
    if (!res) return;
    detail.plan = await api(`/api/market-engagement/${detail.plan.id}`);
    paint();
  }
  function noticeText() { return document.getElementById("noticeText")?.value ?? (detail.plan.notice_text || ""); }
  async function saveNotice() {
    const text = noticeText().trim();
    if (!text) { toast("Write or generate the notice first", true); return; }
    const plan = await mutate(() => api(`/api/market-engagement/${detail.plan.id}`, { method: "PATCH", body: { notice_text: text } }), { ok: "Draft saved" });
    if (plan) { applyPlan(plan); detail.noticeDraft = null; paint(); }
  }
  async function regenerate() {
    await loadMissing();
    detail.noticeDraft = detail.generated || "";
    paint();
    toast("Draft regenerated from your scope. Save it to keep it.");
  }
  async function publish() {
    const text = noticeText().trim();
    if (text !== (detail.plan.notice_text || "").trim()) { toast("Save your changes to the notice first", true); return; }
    const url = document.getElementById("publishUrl")?.value.trim() || null;
    const plan = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/publish`, { method: "POST", body: { url } }), { ok: "Marked as published" });
    if (plan) { applyPlan(plan); detail.open = new Set([4]); paint(); }
  }
  async function transition(kind, ok, nextStep) {
    const plan = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/${kind}`, { method: "POST", body: {} }), { ok });
    if (plan) { applyPlan(plan); detail.open = new Set([nextStep]); paint(); }
  }
  async function addNote() {
    const input = document.getElementById("logNote");
    const message = (input.value || "").trim();
    if (!message) return;
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/log`, { method: "POST", body: { message } }), { ok: "Note added" });
    if (res) { detail.plan.log = res.log; paint(); }
  }
  async function handoff() {
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}/handoff`));
    if (res) download(res.filename, res.markdown, "text/markdown");
  }
  function deleteViewHtml() {
    return `<h2 id="bwModalTitle">Delete this engagement?</h2><p class="bw-card__sub">The plan, supplier list and record will be removed. This cannot be undone. Download the hand-over pack first if you want to keep them.</p>
      <div class="bw-actions bw-actions--end"><button class="bw-btn" data-action="modal-close">Keep it</button><button class="bw-btn bw-btn--danger" data-action="eng-confirm-delete">Delete</button></div>`;
  }
  function confirmDelete() {
    openModal((box) => draw("bwEngDelete", box, {}, deleteViewHtml));
  }
  async function doDelete() {
    const res = await mutate(() => api(`/api/market-engagement/${detail.plan.id}`, { method: "DELETE" }));
    closeModal();
    if (res) { toast("Engagement deleted"); navigate("#/engagements"); }
  }

  async function onClick(e) {
    const t = e.target.closest("[data-action]");
    if (!t || !t.dataset.action.startsWith("eng-")) return;
    try {
      await dispatch(t);
    } catch (err) {
      toast((err && err.message) || "Something went wrong", true);
    }
  }
  async function dispatch(t) {
    switch (t.dataset.action) {
      case "eng-new": await openNewEngagement({ category: BW.state.lastCategory }); break;
      case "eng-create": await createPlan(); break;
      case "eng-step": {
        const n = Number(t.dataset.step);
        detail.open = new Set([n]);
        paint();
        document.getElementById("bwMain").scrollTop = 0;
        document.querySelector(`[data-action="eng-step"][data-step="${n}"]`)?.focus();
        break;
      }
      case "eng-save-scope": await saveScope(); break;
      case "eng-match": await matchSuppliers(); break;
      case "eng-add-supplier": await addSupplier(); break;
      case "eng-remove-supplier": await removeSupplier(t.dataset.id); break;
      case "eng-save-notice": await saveNotice(); break;
      case "eng-regenerate": await regenerate(); break;
      case "eng-copy-notice": toast((await copyText(noticeText())) ? "Notice copied" : "Could not copy. Select the text and copy it manually.", false); break;
      case "eng-download-notice": download(`${(detail.plan.title || "notice").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "notice"}-notice.txt`, noticeText()); break;
      case "eng-publish": await publish(); break;
      case "eng-close": await transition("close", "Engagement closed", 5); break;
      case "eng-convert": await transition("convert", "Handed over to the tender", 5); break;
      case "eng-add-note": await addNote(); break;
      case "eng-handoff": await handoff(); break;
      case "eng-delete": confirmDelete(); break;
      case "eng-confirm-delete": await doDelete(); break;
      default: break;
    }
  }

  function onChange(e) {
    const el = e.target;
    if (el.dataset && "categorySelect" in el.dataset) {
      document.getElementById(`${el.id}Wrap`).classList.toggle("hidden", el.value !== "__custom");
      return;
    }
    if (el.dataset && el.dataset.scope && detail.plan) {
      detail.scopeDraft = detail.scopeDraft || {};
      detail.scopeDraft[el.dataset.scope] = el.type === "number" && el.value !== "" ? Number(el.value) : el.value;
      if (el.dataset.scope === "engagement_type") {
        document.getElementById("dayRow")?.classList.toggle("hidden", !["supplier_day", "both"].includes(el.value));
      }
      return;
    }
    if (el.dataset && el.dataset.supplier) {
      const field = el.dataset.field;
      const value = field === "included" ? el.checked : el.value;
      updateSupplier(el.dataset.supplier, { [field]: field === "note" ? value.trim() : value });
    }
  }
  function onInput(e) {
    const el = e.target;
    if (el.id === "noticeText") detail.noticeDraft = el.value;
    else if (el.dataset && el.dataset.scope && detail.plan) {
      detail.scopeDraft = detail.scopeDraft || {};
      detail.scopeDraft[el.dataset.scope] = el.value;
    }
  }

  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("input", onInput);

  BW.openNewEngagement = openNewEngagement;
  BW.registerView("engagements", renderEngagements, "Market engagement");
  // When React's screens arrive after a page was drawn as HTML, the page on show is drawn again by React (the same markup).
  function repaint() {
    const main = document.getElementById("bwMain");
    if (!main || byReact(main) || !BW.parseHash) return;
    const { parts } = BW.parseHash();
    if (parts[0] !== "engagements") return;
    if (parts[1] && detail.plan && String(detail.plan.id) === parts[1] && main.querySelector(".bw-wiz")) paint();
    else if (!parts[1] && lastList && main.querySelector(".bw-plan, .bw-empty")) draw("bwEngList", main, lastList, listViewHtml);
  }
  if (typeof root.addEventListener === "function") root.addEventListener("tf:react-screens", repaint);

  BW.engagement = {
    detail, prefillSpec, stepSummary, planCard, miniSteps, statusBadge, stepSuppliers, stepNotice, stepResponses, stepHandover, stepScope, detailHtml, categoryFields, readCategory, sameCategory,
    stepSummaryText, planCardModel, listModel, listViewHtml, categoryModel, newModel, newViewHtml, deleteViewHtml, detailModel, detailViewHtml,
    badNoteViewHtml,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = BW.engagement;
})();
