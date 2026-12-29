// Words as the server counts them (bid_writer.answer_words): each [NEEDS INPUT] / [CONFIRM] tag stands for one figure or
// name, so it counts as one word. The same count is printed under each answer in the Word and PDF drafts.
function bidAnswerWords(text) {
  return String(text || "").replace(/\[(?!\d+\])(?![xX ]\])(?:(?:NEEDS INPUT|CONFIRM)\b[^\[\]\n]{0,2000}|[^\[\]\n]{2,240})\](?!\()/g, "X").split(/\s+/).filter(Boolean).length;
}
// "650 / 1,000 words" against the buyer's limit (red when over), "650 words · target about 700" against the weighting
// budget, else "650 words": wordCountModel() below.
// The branding switch and a way to the brand kit, beside the download buttons: the step-4 switch is only on the setup
// screen, so on the results it could not be found.
function bidBrandChipHtml() {
  const on = typeof $ === "function" ? $("bidBrandingOn") : null;
  const hasKit = Boolean(on && !on.disabled);
  return `<label class="bid-brand-chip__switch" title="${hasKit ? "Use your logo, colour, font and footer in the Word and PDF files" : "No brand kit yet for this company"}">
      <input type="checkbox" id="bidBrandChipOn" ${hasKit && on.checked ? "checked" : ""} ${hasKit ? "" : "disabled"} /> Branding
    </label><a href="#" id="bidBrandChipEdit">${hasKit ? "Edit brand kit" : "Add brand kit"}</a>`;
}

// ── The generated bid response (Phase 3 step 9): bidResultModel() reads the draft into one plain model; bidResultViewHtml()
// draws it as HTML and React (frontend/src/screens/BidResult.tsx) draws the same model. showBidResult() puts it in
// #bidModalBody, in its own .bid-result-view box. The draft texts, the advice cards (bid / no-bid, scoring, key people)
// and the branding switch are filled by this code (bidFillSlots) in both cases, because the old code changes them in
// place: placeholders typed in the side panel, Enrich, the past-bid facts and the brand kit.
const BID_TABS = [
  ["tab-dissection", "🎯 Stage 1: Dissection"], ["tab-checklist", "📋 Stage 2: Checklist"],
  ["tab-response", "📝 Stage 3: Bid Draft"], ["tab-clarifications", "❓ Stage 4: Clarifications"],
];
// The draft sections shown in Stage 3, in order: [key, heading, Answer Bank category, wide header]
const BID_SECTIONS = [
  ["executive_summary", "📋 Executive Summary", "Company Overview"],
  ["understanding_of_requirements", "🔍 Understanding of Scope & Requirements", "Methodology"],
];
const BID_DL_IDS = ["btnDownloadCoveringLetter", "btnDownloadFullProposal", "btnDownloadDraftBoth", "btnDownloadFullProposalHeader",
  "btnDownloadProposalPdf", "btnFinalExport", "btnDownloadSubmissionPack", "btnDownloadFullProposalS1", "btnDownloadFullProposalS2",
  "btnDownloadFullProposalS4", "btnDownloadDissection", "btnDownloadChecklist", "btnDownloadClarifications"];

function wordCountModel(text, q) {
  const words = bidAnswerWords(applyPlaceholders(text || ""));
  if (!words) return null;
  const n = v => Number(v).toLocaleString("en-GB");
  const limit = Number(q && q.word_limit) || 0, budget = Number(q && q.budget_words) || 0;
  if (limit) {
    const over = words > limit;
    return { cls: "bid-wc" + (over ? " bid-wc--over" : ""), title: over ? "Over the buyer's word limit" : "Words used against the buyer's word limit", text: `${n(words)} / ${n(limit)} words` };
  }
  if (budget) return { cls: "bid-wc", title: "Target from this question's weighting", text: `${n(words)} words · target about ${n(budget)}` };
  return { cls: "bid-wc", title: "", text: `${n(words)} words` };
}
function wordCountViewHtml(w) {
  if (!w) return "";
  return `<span class="${w.cls}"${w.title ? ` title="${esc(w.title)}"` : ""}>${esc(w.text)}</span>`;
}

function bidResultModel(p, row, ui) {
  p = p || {}; row = row || {};
  const u = ui || { tab: "tab-dissection", done: {} };
  const d = p.dissection || {}, c = p.checklist || {}, r = p.bid_response || {}, qObj = p.clarifications || {};
  const str = v => (v == null ? "" : String(v));
  const cost = typeof creditCostText === "function" ? creditCostText("download") : "";
  const dl = (id, label) => ({ id, label: cost ? `${label} · ${cost}` : label, title: cost ? `Each download uses ${cost}.` : "" });

  // Stage 2: what must be attached, from the dissection
  const groups = [];
  const add = (title, list, item) => { if (list && list.length) groups.push({ title, items: list.map(item) }); };
  add("✍️ Forms to Sign:", d.forms_to_sign, f => ({ pre: `${str(f.form_name)} ${f.reference ? `(${str(f.reference)})` : ""} — `, em: `Must be signed by: ${str(f.who_must_sign)}` }));
  add("🛡️ Certificates Required:", d.certificates_required, x => ({ pre: `${str(x.certificate)} (${str(x.mandatory_or_scored)}) ${x.minimum_level ? `— Level: ${str(x.minimum_level)}` : ""}` }));
  add("💼 Insurance Requirements:", d.insurance_requirements, x => ({ pre: `${str(x.type)}: Minimum limit ${str(x.minimum_value)}` }));
  add("📊 Financial Criteria:", d.financial_requirements, x => ({ pre: `${str(x.requirement)} — `, em: `Proof: ${str(x.evidence)}` }));
  const ref = d.references_required;
  if (ref && ref.number_required) groups.push({ title: "👥 References Required:", items: [{ pre: "Provide ", b: str(ref.number_required),
    post: ` references ${ref.type ? `(${str(ref.type)})` : ""} ${ref.recency_requirement ? `obtained within ${str(ref.recency_requirement)}` : ""}.` }] });

  const sum = c.checklist_summary;
  const decision = bidDecisionCardHtml(p.bid_decision, p.stage_warnings);
  const scoring = (typeof window !== "undefined" && window.ScoringView)
    ? window.ScoringView.section({ decision: p.bid_decision, criteria: (p.dissection || {}).evaluation_criteria,
        title: "Scoring criteria: where this bid wins and loses marks",
        unratedNote: "Weights as the buyer's documents give them. The fit check did not rate your evidence on this run." })
    : "";
  const advice = decision + scoring + keyPeopleCardHtml(p.key_people, p.bid_company || p.company);

  const qaIssues = (p.qa_report && Array.isArray(p.qa_report.issues)) ? p.qa_report.issues.filter(i => i.severity !== "P2" && !(i.check === "company" && (p.company_mixups || []).length)) : [];
  const docNotes = [];
  if (Array.isArray(p.docs_unreadable) && p.docs_unreadable.length) docNotes.push(`No text could be read from: ${p.docs_unreadable.join(", ")} (scanned PDFs need OCR).`);
  if (Array.isArray(p.docs_cut) && p.docs_cut.length) docNotes.push(`Only part of these was read (context limit): ${p.docs_cut.join(", ")}.`);
  if (p.tender_closed) docNotes.push(`The submission deadline${p.effective_deadline ? " (" + p.effective_deadline + ")" : ""} has passed.`);
  const mixups = Array.isArray(p.company_mixups) ? p.company_mixups : [];
  const mixIssue = ((p.qa_report || {}).issues || []).find(i => i && i.check === "company");

  const box = (key, text) => ({ key, text: str(text), html: renderFormattedMarkdownHtml(applyPlaceholders(text)) });
  const section = (key, title, category) => r[key] ? { ...box(key, r[key].content), title, category, wc: wordCountModel(r[key].content) } : null;

  return {
    tab: u.tab || "tab-dissection",
    todoPill: _todoPillText(collectBidTodos(p)),
    pack: Boolean(p.dissection && p.dissection.separate_technical_commercial),
    dl: Object.fromEntries([["pack", "btnDownloadSubmissionPack", "Technical + commercial (zip)"], ["both", "btnDownloadDraftBoth", "Download draft (Word + PDF)"],
      ["word", "btnDownloadFullProposalHeader", "Word only (.docx)"], ["pdf", "btnDownloadProposalPdf", "PDF only"], ["final", "btnFinalExport", "Final export"],
      ["s1", "btnDownloadFullProposalS1", "📦 Download draft (Word + PDF)"], ["d1", "btnDownloadDissection", "📥 Stage 1 (.docx)"],
      ["s2", "btnDownloadFullProposalS2", "📦 Download draft (Word + PDF)"], ["d2", "btnDownloadChecklist", "📥 Stage 2 (.docx)"],
      ["s4", "btnDownloadFullProposalS4", "📦 Download draft (Word + PDF)"], ["d4", "btnDownloadClarifications", "📥 Stage 4 (.docx)"],
      ["full", "btnDownloadFullProposal", "📥 Download Full Bid (.docx)"], ["letter", "btnDownloadCoveringLetter", "📥 Download (.docx)"]]
      .map(([k, id, label]) => [k, dl(id, label)])),
    brandChip: bidBrandChipHtml(),
    deadline: deadlineBannerModel(row),
    financialUpload: Boolean(p.needs_financial_upload),
    writerNote: p.writer_note ? str(p.writer_note) : "",
    facts: [
      ["Tender Title", d.tender_title || row.title || "—"],
      ["Official Reference", d.tender_reference || row.resource_id || "—"],
      ["Contracting Authority", d.contracting_authority || row.contracting_authority || "—"],
      ["Procurement Type", d.procurement_type || row.procurement_type || "—"],
      ["Contract Value (Estimated)", contractValueText(d.contract_value)],
      ["Duration", d.contract_duration || "—"],
      ["Submission Deadline", p.deadline_display || submissionDeadlineText(d.submission_deadline)],
    ].map(([k, v]) => [k, /^not (stated|specified)$/i.test(str(v).trim()) ? "Not stated" : str(v)]),   // "NOT STATED" is how the AI stores it
    scope: d.scope_of_work ? { summary: str(d.scope_of_work.summary), deliverables: (d.scope_of_work.key_deliverables || []).map(str) } : null,
    criteria: (d.evaluation_criteria || []).map(x => ({ name: str(x.criterion), weight: x.weighting_percent ? x.weighting_percent + "%" : "weight unstated", type: str(x.type || "—") })),
    ambiguities: (d.ambiguities_detected || []).map(a => ({ section: str(a.section), issue: str(a.issue) })),
    attach: groups,
    summary: sum ? { total: str(sum.total_items), mandatory: str(sum.mandatory_items), sign: str(sum.items_needing_signature), effort: str(sum.estimated_effort) } : null,
    items: (c.checklist_items || []).map(item => {
      const flag = String(item.status_flag || "").toUpperCase();
      const id = str(item.id);
      return { id, category: str(item.category), name: str(item.item_name), action: str(item.action_required), notes: item.notes ? str(item.notes) : "",
        flag: checklistFlagText(item.status_flag), badge: flag.includes("MANDATORY") || flag.includes("SIGN") ? "priority-badge--critical" : "priority-badge--soon",
        ref: str(item.tender_reference || "—"), done: Boolean(u.done && u.done[id]) };
    }),
    mixup: mixups.length ? { detail: str(mixIssue ? mixIssue.detail : "Check the parts marked NEEDS INPUT before you send it.") } : null,
    stage4: !(p.clarifications && (p.clarifications.questions?.length || p.clarifications.strategic_notes)),
    advice,
    qa: (qaIssues.length || docNotes.length) ? { p0: qaIssues.filter(i => i.severity === "P0").length,
      issues: qaIssues.map(i => ({ severity: str(i.severity), section: str(i.section), detail: str(i.detail) })), notes: docNotes } : null,
    placeholders: (r.all_placeholders || []).map(ph => {
      const tag = str(ph.placeholder_text);
      return { tag, what: str(ph.what_bidder_must_provide || ph.placeholder_text), location: str(ph.location),
        value: str(state.resolvedPlaceholders[tag] || ""), hint: "e.g. " + tag.replace('[PLACEHOLDER:', '').replace(']', '') };
    }),
    financialModel: hasFinancialQuestion(r),
    letter: r.cover_letter ? { ...box("cover_letter", r.cover_letter.content), wc: wordCountModel(r.cover_letter?.content) } : null,
    sections: BID_SECTIONS.map(([k, t, cat]) => section(k, t, cat)).filter(Boolean),
    questions: (r.itt_question_responses || []).map((q, i) => ({ ...box("itt_question_" + i, q.response), number: str(q.question_number),
      question: str(q.question_text), wc: wordCountModel(q.response, q) })),
    method: section("technical_methodology", "⚙️ Technical Methodology", "Methodology"),
    // what the Gantt and Methodology Studio buttons under it cost (23 Dec: they charged without saying so)
    extraCosts: { gantt: (typeof creditCostText === "function" && creditCostText("gantt")) || "2 credits",
      methodology: (typeof creditCostText === "function" && creditCostText("methodology")) || "2 credits" },
    social: section("social_value", "🌱 Social Value Commitments", "Social Value"),
    pricing: r.pricing_notes?.content ? { ...box("pricing_notes", r.pricing_notes.content), wc: wordCountModel(r.pricing_notes?.content) } : null,
    clarNotes: qObj.strategic_notes ? str(qObj.strategic_notes) : "",
    clarQuestions: (qObj.questions || []).map(q => {
      const prio = String(q.priority || "").toUpperCase();
      return { id: str(q.id), prio, badge: prio === "CRITICAL" ? "risk-badge--high" : prio === "HIGH" ? "risk-badge--medium" : "risk-badge--low",
        category: str(q.category), question: str(q.question), reason: str(q.reason_for_asking), impact: str(q.impact_if_not_clarified), src: str(q.ambiguity_source || "—") };
    }),
  };
}

// ── The HTML view. slots=false leaves the boxes this code fills empty, as React draws them (for the tests).
function bidDlBtnHtml(b, cls, style, extra) {
  return `<button id="${b.id}" class="${cls}"${extra || ""}${b.title ? ` title="${esc(b.title)}" data-cost-labelled="1"` : ""}${style ? ` style="${style}"` : ""}>${esc(b.label)}</button>`;
}
const BID_HEAD_BTN = "padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;";
const BID_SAVE_BTN = "padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;";
const BID_ENRICH_BTN = "padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;";
const BID_DRAFT_STYLE = "max-height: 200px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;";

function bidStageHeadHtml(title, sub, bg, dlBtn, fullBtn, color) {
  return `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: ${bg}; padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <div>
            <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">${title}</h3>
            <span style="font-size: 10px; opacity: 0.9;">${sub}</span>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
            ${bidDlBtnHtml(dlBtn, "btn btn--small", "background: rgba(255,255,255,0.2); color: #fff; border: 1px solid rgba(255,255,255,0.5); " + BID_HEAD_BTN)}
            ${bidDlBtnHtml(fullBtn, "btn btn--small", `background: #fff; color: ${color}; border: none; ` + BID_HEAD_BTN)}
          </div>
        </div>`;
}
function bidDraftBoxHtml(b, style, slots, id) {
  return `<div class="draft-box text-block-draft"${id ? ` id="${id}"` : ""} data-section-key="${b.key}" data-original-text="${esc(b.text)}" style="${style}">${slots ? b.html : ""}</div>`;
}
function bidSectionHtml(s, slots, extraBtns, boxStyle, after) {
  return `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">${esc(s.title)} ${wordCountViewHtml(s.wc)}</h4>
                <div style="${extraBtns ? "display:flex; gap:6px; flex-wrap:wrap; align-items: center;" : "display: flex; gap: 6px; align-items: center;"}">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="${s.key}" data-category="${esc(s.category)}" style="${BID_SAVE_BTN}">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="${s.key}" style="${BID_ENRICH_BTN}">✨ Enrich</button>${extraBtns || ""}
                </div>
              </div>
              ${bidDraftBoxHtml(s, boxStyle || BID_DRAFT_STYLE, slots)}${after || ""}`;
}

function bidResultViewHtml(m, slots = true) {
  const dl = m.dl;
  const tab = id => (m.tab === id ? "" : " hidden");
  let html = `
    <div class="pills-container" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 2px solid var(--border); padding-bottom: 8px; margin-bottom: 15px; position: sticky; top: -20px; z-index: 100; background: var(--card); margin-top: -20px; padding-top: 20px; flex-wrap: wrap;">
      <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
        ${BID_TABS.map(([id, label]) => `<button type="button" class="pill${m.tab === id ? " active" : ""} bid-tab-btn" data-tab="${id}" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;">${label}</button>`).join("\n        ")}
        <button type="button" id="bidTodoPill" class="pill" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;" title="Jump to the list of things to confirm">${esc(m.todoPill)}</button>
      </div>
      ${m.pack ? bidDlBtnHtml(dl.pack, "btn btn--small", "background-color: #fff; color: #1e3a8a; border: 1px solid #1e3a8a; padding: 7px 14px; font-size: 12px; border-radius: 6px; font-weight: 700; cursor: pointer; white-space: nowrap; flex: 0 0 auto;", dl.pack.title ? "" : ` title="Technical offer with no prices, and the buyer's price schedule as a separate Excel file"`) : ""}
      <div class="bid-dl-bar">
        <span class="bid-brand-chip" id="bidBrandChip">${slots ? m.brandChip : ""}</span>
        ${bidDlBtnHtml(dl.both, "btn btn--small bid-dl-main", "", dl.both.title ? "" : ` title="The working draft as a Word file and a PDF, in one zip, for one charge"`)}
        <details class="bid-dl-more">
          <summary class="btn btn--small" title="Download one file only" aria-label="More download options">▾</summary>
          <div class="bid-dl-menu">
            ${bidDlBtnHtml(dl.word, "btn btn--small", "", ` type="button"`)}
            ${bidDlBtnHtml(dl.pdf, "btn btn--small", "", ` type="button"${dl.pdf.title ? "" : ` title="PDF with a page count for each section"`}`)}
          </div>
        </details>
        ${bidDlBtnHtml(dl.final, "btn btn--small bid-dl-final", "", dl.final.title ? "" : ` title="The file for the buyer: no writer's note, no to-do appendices (word counts stay). Only available once every [NEEDS INPUT] and [CONFIRM] item is filled in."`)}
      </div>
    </div>
  `;
  html += m.deadline ? deadlineBannerViewHtml(m.deadline) : "";
  if (m.financialUpload) {
    html += `<div style="margin:0 0 12px;padding:10px 14px;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;font-size:12.5px;color:#78350f"><b>A heavily weighted question is financial.</b> Upload your financial model or P&amp;L (.xlsx or .csv) with the buyer documents and re-run, so the figures replace the [NEEDS INPUT] gaps.</div>`;
  }
  if (m.writerNote) {
    html += `<div style="margin:0 0 12px;padding:10px 14px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:8px;font-size:12.5px;color:#0f172a;white-space:pre-line"><b>Bid writer's note</b> <span style="color:#64748b">(printed at the top of the working draft; left out of a Final export)</span>\n${esc(m.writerNote)}</div>`;
  }

  // Stage 1
  const factRow = ([k, v], i) => `
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600;${i ? "" : " width:30%;"} background:#f8fafc">${esc(k)}</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(v)}</td>
            </tr>`;
  html += `
    <div id="tab-dissection" class="bid-tab-content${tab("tab-dissection")}">
      <div class="analysis-section">
        ${bidStageHeadHtml("🎯 Stage 1: Dissection Summary Report", "Includes Scope of Work summary, deliverables, criteria, and ambiguities", "linear-gradient(135deg, #0f766e, #0d9488)", dl.d1, dl.s1, "#0f766e")}

        <h3>Tender Dissection Summary</h3>
        <table class="clarification-table" style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:15px;">
          <tbody>${m.facts.map(factRow).join("")}
          </tbody>
        </table>

        ${m.scope ? `
          <h4 style="margin-top: 15px; margin-bottom: 6px; font-size: 13px; color: var(--primary);">🎯 Scope of Work Overview</h4>
          <p style="font-size: 12px; line-height: 1.5; color: #334155; margin-bottom: 10px;">${esc(m.scope.summary)}</p>
          ${m.scope.deliverables.length ? `
            <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #475569; margin-bottom: 15px;">
              ${m.scope.deliverables.map(x => `<li>${esc(x)}</li>`).join("")}
            </ul>
          ` : ""}
        ` : ""}

        ${m.criteria.length ? `
          <h4 style="margin-top: 15px; margin-bottom: 6px; font-size: 13px; color: var(--primary);">📈 Evaluation Criteria</h4>
          <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #475569; margin-bottom: 15px;">
            ${m.criteria.map(c => `<li><strong>${esc(c.name)}</strong> (${esc(c.weight)}) - Type: ${esc(c.type)}</li>`).join("")}
          </ul>
        ` : ""}

        ${m.ambiguities.length ? `
          <div class="avoid-box" style="margin-top:15px; background: rgba(239, 68, 68, 0.04); border-color: rgba(239, 68, 68, 0.2);">
            <h4 style="margin: 0 0 8px; font-size: 13px; color: #b91c1c;">⚠️ Ambiguities / Contradictions Identified</h4>
            <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #991b1b;">
              ${m.ambiguities.map(a => `<li><strong>${esc(a.section)}</strong>: ${esc(a.issue)}</li>`).join("")}
            </ul>
          </div>
        ` : ""}
      </div>
    </div>
  `;

  // Stage 2
  const attachHtml = m.attach.map(g => `<div style="margin-bottom: 10px;"><strong>${g.title}</strong><ul style="margin-left: 20px; margin-top: 4px;">${g.items.map(it =>
    `<li>${esc(it.pre)}${it.b ? `<strong>${esc(it.b)}</strong>` : ""}${esc(it.post || "")}${it.em ? `<em>${esc(it.em)}</em>` : ""}</li>`).join("")}</ul></div>`).join("");
  html += `
    <div id="tab-checklist" class="bid-tab-content${tab("tab-checklist")}">
      <div class="analysis-section">
        ${bidStageHeadHtml("📋 Stage 2: Submission Checklist Report", "Includes full checklist table for certificates, forms, and compliance requirements", "linear-gradient(135deg, #4338ca, #6366f1)", dl.d2, dl.s2, "#4338ca")}
        ${attachHtml ? `
          <div class="avoid-box" style="margin-bottom: 20px; background: rgba(59, 130, 246, 0.04); border-color: rgba(59, 130, 246, 0.2); border-left-width: 4px;">
            <h4 style="margin: 0 0 10px; font-size: 13px; color: var(--primary);">📋 Mandatory Submission Attachments Checklist</h4>
            <div style="font-size: 11px; line-height: 1.5; color: #334155;">
              ${attachHtml}
            </div>
          </div>
        ` : ""}

        ${m.summary ? `
          <div class="row row--gap" style="margin-bottom: 15px; flex-wrap: wrap; background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid var(--border);">
            <div style="font-size:11px; color:#475569;"><strong>Total Items:</strong> ${esc(m.summary.total)}</div>
            <div style="font-size:11px; color:#b91c1c;"><strong>Mandatory:</strong> ${esc(m.summary.mandatory)}</div>
            <div style="font-size:11px; color:#4f46e5;"><strong>Needs Signature:</strong> ${esc(m.summary.sign)}</div>
            <div style="font-size:11px; color:#d97706;"><strong>Estimated Effort:</strong> ${esc(m.summary.effort)}</div>
          </div>
        ` : ""}

        ${m.items.length ? `
          <div style="overflow-x: auto;">
            <table class="clarification-table">
              <thead>
                <tr>
                  <th style="width: 40px; text-align: center;">ID</th>
                  <th style="width: 120px;">Category</th>
                  <th style="width: 180px;">Item Name</th>
                  <th>Action Required</th>
                  <th style="width: 100px;">Type</th>
                  <th style="width: 120px;">Ref</th>
                  <th style="width: 40px; text-align: center;">Done</th>
                </tr>
              </thead>
              <tbody>
                ${m.items.map(item => `
                    <tr id="checklist-row-${esc(item.id)}"${item.done ? ` class="checklist-row--completed"` : ""}>
                      <td style="text-align: center; font-weight: bold;">${esc(item.id)}</td>
                      <td><span class="category-badge" style="background: #e0e7ff; color: #4338ca;">${esc(item.category)}</span></td>
                      <td style="font-weight: 600;">${esc(item.name)}</td>
                      <td style="font-size: 11px;">
                        ${esc(item.action)}
                        ${item.notes ? `<div class="muted" style="margin-top: 4px; font-style: italic;">Note: ${esc(item.notes)}</div>` : ""}
                      </td>
                      <td><span class="priority-badge ${item.badge}">${esc(item.flag)}</span></td>
                      <td style="font-size: 11px; color: #64748b; font-style: italic;">${esc(item.ref)}</td>
                      <td style="text-align: center; vertical-align: middle;">
                        <input type="checkbox" class="checklist-check-input" data-id="${esc(item.id)}"${item.done ? " checked" : ""} />
                      </td>
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>
        ` : "<p class='muted'>No checklist items generated.</p>"}
      </div>
    </div>
  `;

  // Stage 3
  const ph = m.placeholders;
  const sideHtml = ph.length ? `
      <div style="flex: 1; min-width: min(260px, 100%); position: sticky; top: 10px; background: #f8fafc; border: 1px solid var(--border); padding: 15px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.02);">
        <h4 style="margin: 0 0 10px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 6px;">✍️ Resolve Bid Placeholders</h4>
        <p style="font-size: 10px; color: #64748b; margin-bottom: 12px; line-height: 1.4;">Type details below to insert them into the draft letter and responses in real-time:</p>
        <div style="max-height: 480px; overflow-y: auto; padding-right: 5px;">
    ${ph.map(x => `
        <div class="form-group" style="margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px;">
          <label style="font-size: 11px; font-weight: 600; color: #475569;">${esc(x.what)}</label>
          <input class="input placeholder-input" data-tag="${esc(x.tag)}" value="${esc(x.value)}" placeholder="${esc(x.hint)}" style="padding: 6px 10px; font-size: 12px; height: 32px; border-radius: 6px; border: 1px solid var(--border);" />
          <span style="font-size: 9px; color: var(--mute,#64748b); font-style: italic;">Appears in: ${esc(x.location)}</span>
        </div>
      `).join("")}</div></div>` : "";
  const phWarnHtml = ph.length ? `
      <div class="placeholder-warning-card">
        <h4 class="placeholder-warning-title">⚠️ Human Attention Required: Unresolved Placeholders</h4>
        <p style="font-size: 11px; margin: 0 0 8px; color: #78350f;">The AI has identified the following details that must be resolved prior to bid export. Enter details in the sidebar to dynamically fill them in:</p>
        <ul class="placeholder-warning-list">
          ${ph.map(x => `<li><strong>${esc(x.location)}</strong>: Supply ${esc(x.what)}</li>`).join("")}
        </ul>
      </div>
    ` : "";
  const qa = m.qa;
  const qaHtml = qa ? `
      <div class="placeholder-warning-card"${qa.p0 ? ` style="border-color:#fecaca;background:#fef2f2"` : ""}>
        <h4 class="placeholder-warning-title"${qa.p0 ? ` style="color:#991b1b"` : ""}>${qa.p0 ? `⛔ ${qa.p0} export check${qa.p0 === 1 ? "" : "s"} failed: fix before submitting` : "⚠️ Export checks"}</h4>
        <ul class="placeholder-warning-list">
          ${qa.issues.map(i => `<li><strong>${esc(i.severity)} · ${esc(i.section)}</strong>: ${esc(i.detail)}</li>`).join("")}
          ${qa.notes.map(n => `<li>${esc(n)}</li>`).join("")}
        </ul>
      </div>` : "";
  const mixHtml = m.mixup ? `<div class="placeholder-warning-card" role="alert" style="border-color:#fecaca;background:#fef2f2">
      <h4 class="placeholder-warning-title" style="color:#991b1b">⛔ Another company's details were found in this draft</h4>
      <p style="font-size:12px;margin:0;color:#7f1d1d">${esc(m.mixup.detail)}</p>
    </div>` : "";
  const stage4Html = m.stage4 ? `
    <div style="background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; padding: 10px 14px; border-radius: 8px; font-weight: 600; font-size: 12px; margin-bottom: 15px; display: flex; justify-content: space-between; align-items: center;">
      <span>⚠️ Not yet cross-checked against clarification findings — run Stage 4: Clarifications first for a more accurate draft.</span>
      <button type="button" class="btn btn--small" data-bid-tab-go="tab-clarifications" style="background: #991b1b; color: #fff; border: none; padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;">⚡ Go to Stage 4 Clarifications</button>
    </div>
  ` : "";
  const L = m.letter;
  html += `
    <div id="tab-response" class="bid-tab-content${tab("tab-response")}">
      <div style="display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap;">
        <!-- Left Column: Draft Outputs -->
        <div style="flex: 2; min-width: min(480px, 100%);">
          <div class="ai-draft-banner">⚠️ AI DRAFT — review before submitting</div>
          ${mixHtml}
          ${stage4Html}
          ${m.advice ? `<div class="bid-advice-slot">${slots ? m.advice : ""}</div>` : ""}
          ${qaHtml}
          ${phWarnHtml}
          <div class="analysis-section" style="margin-bottom: 0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #1e3a8a, #3b82f6); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
              <div>
                <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">📄 Complete Proposal Draft</h3>
                <span style="font-size: 10px; opacity: 0.9;">Includes cover letter, TOC, checklists, methodology, answers & declarations</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
                ${m.financialModel ? `<button id="btnDownloadFinancialModel" class="btn btn--small" title="The buyer's figures and every gap in the financial answer, with a 10-year projection that works out the outcome. No credits." style="background: #fff; color: #166534; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;">📊 Financial model (.xlsx) · free</button>` : ""}
                ${bidDlBtnHtml(dl.full, "btn btn--small", "background: #fff; color: #1e3a8a; border: none; " + BID_HEAD_BTN)}
              </div>
            </div>

            ${L ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-bottom: 1px dashed var(--border); padding-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">✉️ Draft Bid Covering Letter ${wordCountViewHtml(L.wc)}</h4>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="cover_letter" data-category="Company Overview" style="${BID_SAVE_BTN}">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="cover_letter" style="${BID_ENRICH_BTN}">✨ Enrich</button>
                  <button id="btnCopyCoveringLetter" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy Letter</button>
                  ${bidDlBtnHtml(dl.letter, "btn btn--small", "padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;")}
                </div>
              </div>
              ${bidDraftBoxHtml(L, "max-height: 250px; margin-bottom: 20px; white-space: pre-wrap;", slots, "coveringLetterBox")}
            ` : ""}

            ${m.sections.map(s => bidSectionHtml(s, slots)).join("")}

            ${m.questions.length ? `
              <h4 style="margin-top: 15px; margin-bottom: 8px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 4px;">📝 Answered ITT Questions</h4>
              ${m.questions.map(q => `
                <div style="margin-bottom: 15px; background: #f8fafc; border: 1px solid var(--border); padding: 12px; border-radius: 8px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <div style="font-weight: 700; font-size: 12px; color: #1e3a8a;">Question ${esc(q.number)} ${wordCountViewHtml(q.wc)}</div>
                    <div style="display: flex; gap: 4px; align-items: center;">
                      <button class="btn-save-to-ab btn btn--small" data-section-key="${q.key}" data-category="General" style="padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                      <button class="btn-enrich-section btn btn--small" data-section="${q.key}" style="padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                    </div>
                  </div>
                  <div style="font-style: italic; font-size: 11px; color: #475569; margin-bottom: 8px;">"${esc(q.question)}"</div>
                  ${bidDraftBoxHtml(q, "max-height: 200px; background: #fff; font-size: 12px; line-height: 1.5; white-space: pre-wrap;", slots)}
                </div>
              `).join("")}
            ` : ""}

            ${m.method ? bidSectionHtml(m.method, slots, `
                  <button id="btnBuildGantt" class="btn btn--small" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #0f766e; color:#fff; border:none; cursor:pointer;" title="Draws a project timeline from the bid with AI. Not charged if it fails.">📊 Build Gantt (${esc(m.extraCosts?.gantt)})</button>
                  <button id="btnMethodologyStudio" class="btn btn--small" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #b45309; color:#fff; border:none; cursor:pointer;" title="Opens the studio and draws a methodology diagram with AI. Each new diagram uses credits.">🖼️ Methodology Studio (${esc(m.extraCosts?.methodology)})</button>`,
                "max-height: 200px; margin-bottom: 12px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;", `
              <div id="methodologyStudioPanel" style="display:none; margin-bottom:16px;"></div>
              <div id="ganttPanel" style="display:none; margin-bottom:20px;"></div>`) : ""}

            ${m.social ? bidSectionHtml(m.social, slots) : ""}

            ${m.pricing ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">💷 Pricing and commercial offer ${wordCountViewHtml(m.pricing.wc)}</h4>
              </div>
              ${bidDraftBoxHtml(m.pricing, "max-height: 360px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9;", slots, "bidPricingDraft")}
            ` : ""}
          </div>
        </div>
        ${sideHtml}
      </div>
    </div>
  `;

  // Stage 4
  html += `
    <div id="tab-clarifications" class="bid-tab-content${tab("tab-clarifications")}">
      <div class="analysis-section">
        ${bidStageHeadHtml("❓ Stage 4: Clarification Questions Report", "Includes strategic notes and detailed suggested portal questions", "linear-gradient(135deg, #b45309, #d97706)", dl.d4, dl.s4, "#b45309")}
        ${m.clarNotes ? `
          <div class="analysis-summary" style="margin-bottom:15px; color:#0f766e; border-color:#ccfbf1; background-color:#f0fdfa; padding:12px 14px; border-radius:10px;">
            <strong>Clarification Strategy Note:</strong> ${esc(m.clarNotes)}
          </div>
        ` : ""}

        ${m.clarQuestions.length ? `
          <div style="overflow-x: auto;">
            <table class="clarification-table">
              <thead>
                <tr>
                  <th style="width: 40px; text-align: center;">No.</th>
                  <th style="width: 100px;">Priority</th>
                  <th style="width: 120px;">Category</th>
                  <th>Suggested Question</th>
                  <th>Strategic Reason / Impact</th>
                  <th style="width: 120px;">Ref Section</th>
                </tr>
              </thead>
              <tbody>
                ${m.clarQuestions.map(q => `
                    <tr>
                      <td style="text-align: center; font-weight: bold;">${esc(q.id)}</td>
                      <td><span class="risk-badge ${q.badge}" style="margin-top:0;">${esc(q.prio)}</span></td>
                      <td><span class="category-badge" style="background:#f1f5f9; color:#475569;">${esc(q.category)}</span></td>
                      <td style="font-weight: 600; color: #1e3a8a;">${esc(q.question)}</td>
                      <td style="font-size: 11px;">
                        <strong>Reason:</strong> ${esc(q.reason)}
                        <div style="margin-top: 4px; color: #b91c1c;"><strong>Impact if unclarified:</strong> ${esc(q.impact)}</div>
                      </td>
                      <td style="font-size: 11px; color:#64748b; font-style:italic;">${esc(q.src)}</td>
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>
        ` : "<p class='muted'>No clarification questions generated.</p>"}
      </div>
    </div>
  `;
  return html;
}

// The old name: the same HTML as before (History and the tests read it)
function renderProposal(p, row) {
  return bidResultViewHtml(bidResultModel(p, row));
}

// ── Drawing it: React when it is there, else the HTML above. One draw per proposal shown; what changes afterwards
// (the tab, a ticked checklist row, an enriched section) is kept in _bidUi and drawn again.
let _bidUi = null;
function bidIsReact() {
  return Boolean(_bidUi && _bidUi.el && _bidUi.el.isConnected && _bidUi.el.dataset.react === "bidResult");
}
function showBidResult(p, row) {
  const body = $("bidModalBody");
  if (!body) return;
  body.innerHTML = "";
  const el = document.createElement("div");
  el.className = "bid-result-view";
  body.appendChild(el);
  _bidUi = { el, p, row, tab: "tab-dissection", done: {} };
  const m = bidResultModel(p, row, _bidUi);
  if (!(typeof window.TFDraw === "function" && window.TFDraw("bidResult", el, m))) el.innerHTML = bidResultViewHtml(m);
  else bidFillSlots(el, m);
  wireBidResultButtons();
}
function bidRedraw() {
  if (!bidIsReact()) return false;
  const m = bidResultModel(_bidUi.p, _bidUi.row, _bidUi);
  window.TFDraw("bidResult", _bidUi.el, m);
  bidFillSlots(_bidUi.el, m);
  return true;
}
// The boxes React leaves to this code: the draft texts (from their data-original-text, with the typed placeholders),
// the advice cards and the branding switch. A box already showing the same HTML is left alone, so an opened
// "Full assessment" stays open and the past-bid facts stay marked.
function bidFillSlots(el, m) {
  const put = (box, html) => { if (box && box._bidHtml !== html) { box.innerHTML = html; box._bidHtml = html; } };
  el.querySelectorAll(".draft-box[data-original-text]").forEach(b => put(b, renderFormattedMarkdownHtml(applyPlaceholders(b.getAttribute("data-original-text")))));
  put(el.querySelector(".bid-advice-slot"), m.advice);
  const chip = el.querySelector("#bidBrandChip");
  if (chip && !chip.firstChild) refreshBidBrandChip();
  markReusedParagraphs();
}

// One set of page-wide listeners for the result, whichever draws it (React may draw the buttons again)
function bidTabTo(id) {
  if (!id) return;
  if (bidIsReact()) { _bidUi.tab = id; bidRedraw(); return; }
  const body = $("bidModalBody");
  if (!body) return;
  body.querySelectorAll(".bid-tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === id));
  body.querySelectorAll(".bid-tab-content").forEach(c => c.classList.toggle("hidden", c.id !== id));
  if (_bidUi) _bidUi.tab = id;
}
const BID_CLICKS = {
  btnCopyCoveringLetter: () => copyCoveringLetterToClipboard(),
  btnDownloadCoveringLetter: () => downloadCoveringLetterDoc(),
  btnDownloadFullProposal: () => downloadFullProposalDoc(),
  btnDownloadFullProposalHeader: () => downloadFullProposalDoc(),
  btnDownloadProposalPdf: () => downloadFullProposalPdf(),
  btnFinalExport: () => downloadFullProposalDoc($("btnFinalExport"), { final: true }),
  btnDownloadSubmissionPack: () => downloadSubmissionPack(),
  btnDownloadDissection: () => downloadDissectionDoc(),
  btnDownloadChecklist: () => downloadChecklistDoc(),
  btnDownloadClarifications: () => downloadClarificationsDoc(),
  btnDownloadFinancialModel: () => downloadFinancialModel(),
  btnBuildGantt: () => openGanttPanel(),
  btnMethodologyStudio: () => openMethodologyStudio(true),
};
["btnDownloadDraftBoth", "btnDownloadFullProposalS1", "btnDownloadFullProposalS2", "btnDownloadFullProposalS4"].forEach(id => {
  BID_CLICKS[id] = () => downloadFullProposalDoc($(id), { withPdf: true });
});
document.addEventListener("click", (e) => {
  const t = e.target && e.target.closest ? e.target : null;
  const view = t && t.closest(".bid-result-view");
  if (!view) return;
  const tabBtn = t.closest(".bid-tab-btn, [data-bid-tab-go]");
  if (tabBtn) { bidTabTo(tabBtn.dataset.tab || tabBtn.dataset.bidTabGo); return; }
  const enrich = t.closest(".btn-enrich-section");
  if (enrich) { openEnrichModal(enrich.dataset.section || ""); return; }
  const save = t.closest(".btn-save-to-ab");
  if (save) { openSaveToAnswerBankDialog(save.dataset.sectionKey, save.dataset.category || "General"); return; }
  const btn = t.closest("button[id]");
  const run = btn && BID_CLICKS[btn.id];
  if (!run) return;
  // The "Word only / PDF only" menu closes once a choice is made.
  if (btn.closest(".bid-dl-menu")) btn.closest("details")?.removeAttribute("open");
  run();
});
document.addEventListener("change", (e) => {
  const cb = e.target && e.target.closest ? e.target.closest(".bid-result-view .checklist-check-input") : null;
  if (!cb) return;
  if (_bidUi) _bidUi.done[cb.dataset.id] = cb.checked;
  if (bidRedraw()) return;
  $("checklist-row-" + cb.dataset.id)?.classList.toggle("checklist-row--completed", cb.checked);
});
document.addEventListener("input", (e) => {
  if (e.target && e.target.closest && e.target.closest(".bid-result-view .placeholder-input")) updateResolvedPlaceholders();
});
