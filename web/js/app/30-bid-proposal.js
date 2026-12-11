// Words as the server counts them (bid_writer.answer_words): each [NEEDS INPUT] / [CONFIRM] tag stands for one figure or
// name, so it counts as one word. The same count is printed under each answer in the Word and PDF drafts.
function bidAnswerWords(text) {
  return String(text || "").replace(/\[(?!\d+\])(?![xX ]\])[^\[\]\n]{2,240}\](?!\()/g, "X").split(/\s+/).filter(Boolean).length;
}
// "650 / 1,000 words" against the buyer's limit (red when over), "650 words · target about 700" against the weighting
// budget, else "650 words".
function wordCountBadgeHtml(text, q) {
  const words = bidAnswerWords(applyPlaceholders(text || ""));
  if (!words) return "";
  const n = v => Number(v).toLocaleString("en-GB");
  const limit = Number(q && q.word_limit) || 0, budget = Number(q && q.budget_words) || 0;
  if (limit) {
    const over = words > limit;
    return `<span class="bid-wc${over ? " bid-wc--over" : ""}" title="${over ? "Over the buyer's word limit" : "Words used against the buyer's word limit"}">${n(words)} / ${n(limit)} words</span>`;
  }
  if (budget) return `<span class="bid-wc" title="Target from this question's weighting">${n(words)} words · target about ${n(budget)}</span>`;
  return `<span class="bid-wc">${n(words)} words</span>`;
}
// The branding switch and a way to the brand kit, beside the download buttons: the step-4 switch is only on the setup
// screen, so on the results it could not be found.
function bidBrandChipHtml() {
  const on = typeof $ === "function" ? $("bidBrandingOn") : null;
  const hasKit = Boolean(on && !on.disabled);
  return `<label class="bid-brand-chip__switch" title="${hasKit ? "Use your logo, colour, font and footer in the Word and PDF files" : "No brand kit yet for this company"}">
      <input type="checkbox" id="bidBrandChipOn" ${hasKit && on.checked ? "checked" : ""} ${hasKit ? "" : "disabled"} /> Branding
    </label><a href="#" id="bidBrandChipEdit">${hasKit ? "Edit brand kit" : "Add brand kit"}</a>`;
}

function renderProposal(p, row) {
  let html = "";

  // Render Premium Tab Headers
  html += `
    <div class="pills-container" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 2px solid var(--border); padding-bottom: 8px; margin-bottom: 15px; position: sticky; top: -20px; z-index: 100; background: var(--card); margin-top: -20px; padding-top: 20px; flex-wrap: wrap;">
      <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
        <button type="button" class="pill active bid-tab-btn" data-tab="tab-dissection" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;">🎯 Stage 1: Dissection</button>
        <button type="button" class="pill bid-tab-btn" data-tab="tab-checklist" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;">📋 Stage 2: Checklist</button>
        <button type="button" class="pill bid-tab-btn" data-tab="tab-response" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;">📝 Stage 3: Bid Draft</button>
        <button type="button" class="pill bid-tab-btn" data-tab="tab-clarifications" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;">❓ Stage 4: Clarifications</button>
        <button type="button" id="bidTodoPill" class="pill" style="padding: 6px 12px; font-weight: 600; border-radius: 6px;" title="Jump to the list of things to confirm">${_todoPillText(collectBidTodos(p).length)}</button>
      </div>
      ${(p.dissection && p.dissection.separate_technical_commercial) ? `<button id="btnDownloadSubmissionPack" class="btn btn--small" title="Technical offer with no prices, and the buyer's price schedule as a separate Excel file" style="background-color: #fff; color: #1e3a8a; border: 1px solid #1e3a8a; padding: 7px 14px; font-size: 12px; border-radius: 6px; font-weight: 700; cursor: pointer; white-space: nowrap; flex: 0 0 auto;">Technical + commercial (zip)</button>` : ""}
      <div class="bid-dl-bar">
        <span class="bid-brand-chip" id="bidBrandChip">${bidBrandChipHtml()}</span>
        <button id="btnDownloadDraftBoth" class="btn btn--small bid-dl-main" title="The working draft as a Word file and a PDF, in one zip, for one charge">Download draft (Word + PDF)</button>
        <details class="bid-dl-more">
          <summary class="btn btn--small" title="Download one file only" aria-label="More download options">▾</summary>
          <div class="bid-dl-menu">
            <button id="btnDownloadFullProposalHeader" class="btn btn--small" type="button">Word only (.docx)</button>
            <button id="btnDownloadProposalPdf" class="btn btn--small" type="button" title="PDF with a page count for each section">PDF only</button>
          </div>
        </details>
        <button id="btnFinalExport" class="btn btn--small bid-dl-final" title="The file for the buyer: no writer's note, no to-do appendices (word counts stay). Only available once every [NEEDS INPUT] and [CONFIRM] item is filled in.">Final export</button>
      </div>
    </div>
  `;

  html += getDeadlinePassedBannerHtml(row);

  // R1 / R2 / N5: what the bidder must know before submitting (also printed at the top of the downloaded draft).
  if (p.needs_financial_upload) {
    html += `<div style="margin:0 0 12px;padding:10px 14px;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;font-size:12.5px;color:#78350f"><b>A heavily weighted question is financial.</b> Upload your financial model or P&amp;L (.xlsx or .csv) with the buyer documents and re-run, so the figures replace the [NEEDS INPUT] gaps.</div>`;
  }
  if (p.writer_note) {
    html += `<div style="margin:0 0 12px;padding:10px 14px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:8px;font-size:12.5px;color:#0f172a;white-space:pre-line"><b>Bid writer's note</b> <span style="color:#64748b">(printed at the top of the working draft; left out of a Final export)</span>\n${esc(p.writer_note)}</div>`;
  }

  // ----------------------------------------------------
  // Tab 1: Tender Dissection (Stage 1)
  // ----------------------------------------------------
  const d = p.dissection || {};
  html += `
    <div id="tab-dissection" class="bid-tab-content">
      <div class="analysis-section">
        <!-- Stage 1 Download Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #0f766e, #0d9488); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <div>
            <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">🎯 Stage 1: Dissection Summary Report</h3>
            <span style="font-size: 10px; opacity: 0.9;">Includes Scope of Work summary, deliverables, criteria, and ambiguities</span>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
            <button id="btnDownloadDissection" class="btn btn--small" style="background: rgba(255,255,255,0.2); color: #fff; border: 1px solid rgba(255,255,255,0.5); padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📥 Stage 1 (.docx)</button>
            <button id="btnDownloadFullProposalS1" class="btn btn--small" style="background: #fff; color: #0f766e; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📦 Download draft (Word + PDF)</button>
          </div>
        </div>

        <h3>Tender Dissection Summary</h3>
        <table class="clarification-table" style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:15px;">
          <tbody>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; width:30%; background:#f8fafc">Tender Title</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.tender_title || row.title || "—")}</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Official Reference</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.tender_reference || row.resource_id || "—")}</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Contracting Authority</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.contracting_authority || row.contracting_authority || "—")}</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Procurement Type</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.procurement_type || row.procurement_type || "—")}</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Contract Value (Estimated)</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.contract_value?.estimated || "—")} (${esc(d.contract_value?.currency || "")})</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Duration</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(d.contract_duration || "—")}</td>
            </tr>
            <tr>
              <td style="padding:8px; border:1px solid #e2e8f0; font-weight:600; background:#f8fafc">Submission Deadline</td>
              <td style="padding:8px; border:1px solid #e2e8f0">${esc(p.deadline_display || submissionDeadlineText(d.submission_deadline))}</td>
            </tr>
          </tbody>
        </table>

        ${d.scope_of_work ? `
          <h4 style="margin-top: 15px; margin-bottom: 6px; font-size: 13px; color: var(--primary);">🎯 Scope of Work Overview</h4>
          <p style="font-size: 12px; line-height: 1.5; color: #334155; margin-bottom: 10px;">${esc(d.scope_of_work.summary)}</p>
          ${d.scope_of_work.key_deliverables && d.scope_of_work.key_deliverables.length ? `
            <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #475569; margin-bottom: 15px;">
              ${d.scope_of_work.key_deliverables.map(x => `<li>${esc(x)}</li>`).join("")}
            </ul>
          ` : ""}
        ` : ""}

        ${d.evaluation_criteria && d.evaluation_criteria.length ? `
          <h4 style="margin-top: 15px; margin-bottom: 6px; font-size: 13px; color: var(--primary);">📈 Evaluation Criteria</h4>
          <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #475569; margin-bottom: 15px;">
            ${d.evaluation_criteria.map(c => `<li><strong>${esc(c.criterion)}</strong> (${c.weighting_percent ? c.weighting_percent + "%" : "weight unstated"}) - Type: ${esc(c.type || "—")}</li>`).join("")}
          </ul>
        ` : ""}

        ${d.ambiguities_detected && d.ambiguities_detected.length ? `
          <div class="avoid-box" style="margin-top:15px; background: rgba(239, 68, 68, 0.04); border-color: rgba(239, 68, 68, 0.2);">
            <h4 style="margin: 0 0 8px; font-size: 13px; color: #b91c1c;">⚠️ Ambiguities / Contradictions Identified</h4>
            <ul style="font-size: 12px; margin-left: 20px; line-height: 1.4; color: #991b1b;">
              ${d.ambiguities_detected.map(a => `<li><strong>${esc(a.section)}</strong>: ${esc(a.issue)}</li>`).join("")}
            </ul>
          </div>
        ` : ""}
      </div>
    </div>
  `;

  // ----------------------------------------------------
  // Tab 2: Actionable Checklist & Submissions (Stage 2)
  // ----------------------------------------------------
  const c = p.checklist || {};

  // Extract and compile explicit list of documents from Stage 1 dissection
  let submissionListHtml = "";
  if (d.forms_to_sign && d.forms_to_sign.length) {
    submissionListHtml += `<div style="margin-bottom: 10px;"><strong>✍️ Forms to Sign:</strong><ul style="margin-left: 20px; margin-top: 4px;">`;
    d.forms_to_sign.forEach(f => {
      submissionListHtml += `<li>${esc(f.form_name)} ${f.reference ? `(${esc(f.reference)})` : ""} — <em>Must be signed by: ${esc(f.who_must_sign)}</em></li>`;
    });
    submissionListHtml += `</ul></div>`;
  }
  if (d.certificates_required && d.certificates_required.length) {
    submissionListHtml += `<div style="margin-bottom: 10px;"><strong>🛡️ Certificates Required:</strong><ul style="margin-left: 20px; margin-top: 4px;">`;
    d.certificates_required.forEach(cert => {
      submissionListHtml += `<li>${esc(cert.certificate)} (${esc(cert.mandatory_or_scored)}) ${cert.minimum_level ? `— Level: ${esc(cert.minimum_level)}` : ""}</li>`;
    });
    submissionListHtml += `</ul></div>`;
  }
  if (d.insurance_requirements && d.insurance_requirements.length) {
    submissionListHtml += `<div style="margin-bottom: 10px;"><strong>💼 Insurance Requirements:</strong><ul style="margin-left: 20px; margin-top: 4px;">`;
    d.insurance_requirements.forEach(ins => {
      submissionListHtml += `<li>${esc(ins.type)}: Minimum limit ${esc(ins.minimum_value)}</li>`;
    });
    submissionListHtml += `</ul></div>`;
  }
  if (d.financial_requirements && d.financial_requirements.length) {
    submissionListHtml += `<div style="margin-bottom: 10px;"><strong>📊 Financial Criteria:</strong><ul style="margin-left: 20px; margin-top: 4px;">`;
    d.financial_requirements.forEach(fin => {
      submissionListHtml += `<li>${esc(fin.requirement)} — <em>Proof: ${esc(fin.evidence)}</em></li>`;
    });
    submissionListHtml += `</ul></div>`;
  }
  if (d.references_required && d.references_required.number_required) {
    submissionListHtml += `<div style="margin-bottom: 10px;"><strong>👥 References Required:</strong><ul style="margin-left: 20px; margin-top: 4px;">`;
    const ref = d.references_required;
    submissionListHtml += `<li>Provide <strong>${ref.number_required}</strong> references ${ref.type ? `(${esc(ref.type)})` : ""} ${ref.recency_requirement ? `obtained within ${esc(ref.recency_requirement)}` : ""}.</li>`;
    submissionListHtml += `</ul></div>`;
  }

  html += `
    <div id="tab-checklist" class="bid-tab-content hidden">
      <div class="analysis-section">
        <!-- Stage 2 Download Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #4338ca, #6366f1); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <div>
            <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">📋 Stage 2: Submission Checklist Report</h3>
            <span style="font-size: 10px; opacity: 0.9;">Includes full checklist table for certificates, forms, and compliance requirements</span>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
            <button id="btnDownloadChecklist" class="btn btn--small" style="background: rgba(255,255,255,0.2); color: #fff; border: 1px solid rgba(255,255,255,0.5); padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📥 Stage 2 (.docx)</button>
            <button id="btnDownloadFullProposalS2" class="btn btn--small" style="background: #fff; color: #4338ca; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📦 Download draft (Word + PDF)</button>
          </div>
        </div>
        ${submissionListHtml ? `
          <div class="avoid-box" style="margin-bottom: 20px; background: rgba(59, 130, 246, 0.04); border-color: rgba(59, 130, 246, 0.2); border-left-width: 4px;">
            <h4 style="margin: 0 0 10px; font-size: 13px; color: var(--primary);">📋 Mandatory Submission Attachments Checklist</h4>
            <div style="font-size: 11px; line-height: 1.5; color: #334155;">
              ${submissionListHtml}
            </div>
          </div>
        ` : ""}

        ${c.checklist_summary ? `
          <div class="row row--gap" style="margin-bottom: 15px; flex-wrap: wrap; background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid var(--border);">
            <div style="font-size:11px; color:#475569;"><strong>Total Items:</strong> ${c.checklist_summary.total_items}</div>
            <div style="font-size:11px; color:#b91c1c;"><strong>Mandatory:</strong> ${c.checklist_summary.mandatory_items}</div>
            <div style="font-size:11px; color:#4f46e5;"><strong>Needs Signature:</strong> ${c.checklist_summary.items_needing_signature}</div>
            <div style="font-size:11px; color:#d97706;"><strong>Estimated Effort:</strong> ${esc(c.checklist_summary.estimated_effort)}</div>
          </div>
        ` : ""}

        ${c.checklist_items && c.checklist_items.length ? `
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
                ${c.checklist_items.map(item => {
    const flag = String(item.status_flag || "").toUpperCase();
    let badgeClass = "priority-badge--soon";
    if (flag.includes("MANDATORY") || flag.includes("SIGN")) {
      badgeClass = "priority-badge--critical";
    }
    return `
                    <tr id="checklist-row-${item.id}">
                      <td style="text-align: center; font-weight: bold;">${item.id}</td>
                      <td><span class="category-badge" style="background: #e0e7ff; color: #4338ca;">${esc(item.category)}</span></td>
                      <td style="font-weight: 600;">${esc(item.item_name)}</td>
                      <td style="font-size: 11px;">
                        ${esc(item.action_required)}
                        ${item.notes ? `<div class="muted" style="margin-top: 4px; font-style: italic;">Note: ${esc(item.notes)}</div>` : ""}
                      </td>
                      <td><span class="priority-badge ${badgeClass}">${esc(item.status_flag)}</span></td>
                      <td style="font-size: 11px; color: #64748b; font-style: italic;">${esc(item.tender_reference || "—")}</td>
                      <td style="text-align: center; vertical-align: middle;">
                        <input type="checkbox" class="checklist-check-input" data-id="${item.id}" />
                      </td>
                    </tr>
                  `;
  }).join("")}
              </tbody>
            </table>
          </div>
        ` : "<p class='muted'>No checklist items generated.</p>"}
      </div>
    </div>
  `;

  // ----------------------------------------------------
  // Tab 3: Bid Draft & Placeholders Panel (Stage 3)
  // ----------------------------------------------------
  const r = p.bid_response || {};

  // Render right-side interactive placeholders form panel
  let placeholdersFormHtml = "";
  const phList = r.all_placeholders || [];
  if (phList.length) {
    placeholdersFormHtml += `
      <div style="flex: 1; min-width: min(260px, 100%); position: sticky; top: 10px; background: #f8fafc; border: 1px solid var(--border); padding: 15px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.02);">
        <h4 style="margin: 0 0 10px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 6px;">✍️ Resolve Bid Placeholders</h4>
        <p style="font-size: 10px; color: #64748b; margin-bottom: 12px; line-height: 1.4;">Type details below to insert them into the draft letter and responses in real-time:</p>
        <div style="max-height: 480px; overflow-y: auto; padding-right: 5px;">
    `;
    phList.forEach(ph => {
      const tag = ph.placeholder_text;
      const desc = ph.what_bidder_must_provide || ph.placeholder_text;
      const currentVal = state.resolvedPlaceholders[tag] || "";
      placeholdersFormHtml += `
        <div class="form-group" style="margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px;">
          <label style="font-size: 11px; font-weight: 600; color: #475569;">${esc(desc)}</label>
          <input class="input placeholder-input" data-tag="${esc(tag)}" value="${esc(currentVal)}" placeholder="e.g. ${esc(tag.replace('[PLACEHOLDER:', '').replace(']', ''))}" style="padding: 6px 10px; font-size: 12px; height: 32px; border-radius: 6px; border: 1px solid var(--border);" />
          <span style="font-size: 9px; color: #94a3b8; font-style: italic;">Appears in: ${esc(ph.location)}</span>
        </div>
      `;
    });
    placeholdersFormHtml += `</div></div>`;
  }

  // Highlight Warning Card for Placeholders Panel (at the top of Bid Draft response list)
  let placeholdersWarningCardHtml = "";
  if (phList.length) {
    placeholdersWarningCardHtml = `
      <div class="placeholder-warning-card">
        <h4 class="placeholder-warning-title">⚠️ Human Attention Required: Unresolved Placeholders</h4>
        <p style="font-size: 11px; margin: 0 0 8px; color: #78350f;">The AI has identified the following details that must be resolved prior to bid export. Enter details in the sidebar to dynamically fill them in:</p>
        <ul class="placeholder-warning-list">
          ${phList.map(ph => `<li><strong>${esc(ph.location)}</strong>: Supply ${esc(ph.what_bidder_must_provide || ph.placeholder_text)}</li>`).join("")}
        </ul>
      </div>
    `;
  }

  // Export checks found when the draft was generated (fix plan M10), and documents that were not fully read.
  let qaCardHtml = "";
  const qaIssues = (p.qa_report && Array.isArray(p.qa_report.issues)) ? p.qa_report.issues.filter(i => i.severity !== "P2" && !(i.check === "company" && (p.company_mixups || []).length)) : [];
  const docNotes = [];
  if (Array.isArray(p.docs_unreadable) && p.docs_unreadable.length) docNotes.push(`No text could be read from: ${p.docs_unreadable.join(", ")} (scanned PDFs need OCR).`);
  if (Array.isArray(p.docs_cut) && p.docs_cut.length) docNotes.push(`Only part of these was read (context limit): ${p.docs_cut.join(", ")}.`);
  if (p.tender_closed) docNotes.push(`The submission deadline${p.effective_deadline ? " (" + p.effective_deadline + ")" : ""} has passed.`);
  if (qaIssues.length || docNotes.length) {
    const p0n = qaIssues.filter(i => i.severity === "P0").length;
    qaCardHtml = `
      <div class="placeholder-warning-card" style="${p0n ? "border-color:#fecaca;background:#fef2f2" : ""}">
        <h4 class="placeholder-warning-title" style="${p0n ? "color:#991b1b" : ""}">${p0n ? `⛔ ${p0n} export check${p0n === 1 ? "" : "s"} failed: fix before submitting` : "⚠️ Export checks"}</h4>
        <ul class="placeholder-warning-list">
          ${qaIssues.map(i => `<li><strong>${esc(i.severity)} · ${esc(i.section)}</strong>: ${esc(i.detail)}</li>`).join("")}
          ${docNotes.map(n => `<li>${esc(n)}</li>`).join("")}
        </ul>
      </div>`;
  }

  // Bid / no-bid advice made before drafting (fix plan M16): the verdict, why, and what the company can't evidence.
  const decisionCardHtml = bidDecisionCardHtml(p.bid_decision, p.stage_warnings);
  // Issue 1.5: the buyer's scoring criteria and their weights, where this bid is strongest and weakest, and the
  // pass/fail position, from the fit check on the documents (or the dissection's criteria when there is no check)
  const scoringHtml = (typeof window !== "undefined" && window.ScoringView)
    ? window.ScoringView.section({ decision: p.bid_decision, criteria: (p.dissection || {}).evaluation_criteria,
        title: "Scoring criteria: where this bid wins and loses marks",
        unratedNote: "Weights as the buyer's documents give them. The fit check did not rate your evidence on this run." })
    : "";

  const hasClarificationsRun = Boolean(p.clarifications && (p.clarifications.questions?.length || p.clarifications.strategic_notes));
  const stage4WarningBannerHtml = hasClarificationsRun ? "" : `
    <div style="background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; padding: 10px 14px; border-radius: 8px; font-weight: 600; font-size: 12px; margin-bottom: 15px; display: flex; justify-content: space-between; align-items: center;">
      <span>⚠️ Not yet cross-checked against clarification findings — run Stage 4: Clarifications first for a more accurate draft.</span>
      <button type="button" class="btn btn--small" onclick="document.querySelector('[data-tab=tab-clarifications]')?.click()" style="background: #991b1b; color: #fff; border: none; padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;">⚡ Go to Stage 4 Clarifications</button>
    </div>
  `;

  html += `
    <div id="tab-response" class="bid-tab-content hidden">
      <div style="display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap;">
        <!-- Left Column: Draft Outputs -->
        <div style="flex: 2; min-width: min(480px, 100%);">
          <div class="ai-draft-banner">⚠️ AI DRAFT — review before submitting</div>
          ${companyMixupHtml(p)}
          ${stage4WarningBannerHtml}
          ${decisionCardHtml}
          ${scoringHtml}
          ${keyPeopleCardHtml(p.key_people, p.bid_company || p.company)}
          ${qaCardHtml}
          ${placeholdersWarningCardHtml}
          <div class="analysis-section" style="margin-bottom: 0;">
            <!-- Complete Proposal Download Header -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #1e3a8a, #3b82f6); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
              <div>
                <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">📄 Complete Proposal Draft</h3>
                <span style="font-size: 10px; opacity: 0.9;">Includes cover letter, TOC, checklists, methodology, answers & declarations</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
                ${hasFinancialQuestion(r) ? `<button id="btnDownloadFinancialModel" class="btn btn--small" title="The buyer's figures and every gap in the financial answer, with a 10-year projection that works out the outcome. No credits." style="background: #fff; color: #166534; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;">📊 Financial model (.xlsx) · free</button>` : ""}
                <button id="btnDownloadFullProposal" class="btn btn--small" style="background: #fff; color: #1e3a8a; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📥 Download Full Bid (.docx)</button>
              </div>
            </div>

            ${r.cover_letter ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-bottom: 1px dashed var(--border); padding-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">✉️ Draft Bid Covering Letter ${wordCountBadgeHtml(r.cover_letter?.content)}</h4>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="cover_letter" data-category="Company Overview" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="cover_letter" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                  <button id="btnCopyCoveringLetter" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy Letter</button>
                  <button id="btnDownloadCoveringLetter" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📥 Download (.docx)</button>
                </div>
              </div>
              <div class="draft-box text-block-draft" id="coveringLetterBox" data-section-key="cover_letter" data-original-text="${esc(r.cover_letter.content)}" style="max-height: 250px; margin-bottom: 20px; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(r.cover_letter.content))}</div>
            ` : ""}

            ${r.executive_summary ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">📋 Executive Summary ${wordCountBadgeHtml(r.executive_summary?.content)}</h4>
                <div style="display: flex; gap: 6px; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="executive_summary" data-category="Company Overview" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="executive_summary" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                </div>
              </div>
              <div class="draft-box text-block-draft" data-section-key="executive_summary" data-original-text="${esc(r.executive_summary.content)}" style="max-height: 200px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(r.executive_summary.content))}</div>
            ` : ""}

            ${r.understanding_of_requirements ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">🔍 Understanding of Scope & Requirements ${wordCountBadgeHtml(r.understanding_of_requirements?.content)}</h4>
                <div style="display: flex; gap: 6px; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="understanding_of_requirements" data-category="Methodology" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="understanding_of_requirements" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                </div>
              </div>
              <div class="draft-box text-block-draft" data-section-key="understanding_of_requirements" data-original-text="${esc(r.understanding_of_requirements.content)}" style="max-height: 200px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(r.understanding_of_requirements.content))}</div>
            ` : ""}

            ${r.itt_question_responses && r.itt_question_responses.length ? `
              <h4 style="margin-top: 15px; margin-bottom: 8px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 4px;">📝 Answered ITT Questions</h4>
              ${r.itt_question_responses.map((q, qIdx) => `
                <div style="margin-bottom: 15px; background: #f8fafc; border: 1px solid var(--border); padding: 12px; border-radius: 8px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <div style="font-weight: 700; font-size: 12px; color: #1e3a8a;">Question ${esc(q.question_number)} ${wordCountBadgeHtml(q.response, q)}</div>
                    <div style="display: flex; gap: 4px; align-items: center;">
                      <button class="btn-save-to-ab btn btn--small" data-section-key="itt_question_${qIdx}" data-category="General" style="padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                      <button class="btn-enrich-section btn btn--small" data-section="itt_question_${qIdx}" style="padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                    </div>
                  </div>
                  <div style="font-style: italic; font-size: 11px; color: #475569; margin-bottom: 8px;">"${esc(q.question_text)}"</div>
                  <div class="draft-box text-block-draft" data-section-key="itt_question_${qIdx}" data-original-text="${esc(q.response)}" style="max-height: 200px; background: #fff; font-size: 12px; line-height: 1.5; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(q.response))}</div>
                </div>
              `).join("")}
            ` : ""}

            ${r.technical_methodology ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">⚙️ Technical Methodology ${wordCountBadgeHtml(r.technical_methodology?.content)}</h4>
                <div style="display:flex; gap:6px; flex-wrap:wrap; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="technical_methodology" data-category="Methodology" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="technical_methodology" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                  <button id="btnBuildGantt" class="btn btn--small" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #0f766e; color:#fff; border:none; cursor:pointer;">📊 Build Gantt</button>
                  <button id="btnMethodologyStudio" class="btn btn--small" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #b45309; color:#fff; border:none; cursor:pointer;">🖼️ Methodology Studio</button>
                </div>
              </div>
              <div class="draft-box text-block-draft" data-section-key="technical_methodology" data-original-text="${esc(r.technical_methodology.content)}" style="max-height: 200px; margin-bottom: 12px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(r.technical_methodology.content))}</div>

              <!-- Methodology Studio Panel -->
              <div id="methodologyStudioPanel" style="display:none; margin-bottom:16px;"></div>

              <!-- Gantt Chart Panel -->
              <div id="ganttPanel" style="display:none; margin-bottom:20px;"></div>
            ` : ""}


            ${r.social_value ? `
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">🌱 Social Value Commitments ${wordCountBadgeHtml(r.social_value?.content)}</h4>
                <div style="display: flex; gap: 6px; align-items: center;">
                  <button class="btn-save-to-ab btn btn--small" data-section-key="social_value" data-category="Social Value" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;">🗂 Save to Answer Bank</button>
                  <button class="btn-enrich-section btn btn--small" data-section="social_value" style="padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;">✨ Enrich</button>
                </div>
              </div>
              <div class="draft-box text-block-draft" data-section-key="social_value" data-original-text="${esc(r.social_value.content)}" style="max-height: 200px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;">${renderFormattedMarkdownHtml(applyPlaceholders(r.social_value.content))}</div>
            ` : ""}

            ${r.pricing_notes?.content ? `
              <!-- Shown on screen too (preview check 20 Nov): "Put prices in the draft" changed only the Word/PDF, so the
                   priced table and its total could not be seen before downloading. -->
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;">
                <h4 style="margin: 0; font-size: 13px; color: var(--primary);">💷 Pricing and commercial offer ${wordCountBadgeHtml(r.pricing_notes?.content)}</h4>
              </div>
              <div class="draft-box text-block-draft" id="bidPricingDraft" data-section-key="pricing_notes" data-original-text="${esc(r.pricing_notes.content)}" style="max-height: 360px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9;">${renderFormattedMarkdownHtml(applyPlaceholders(r.pricing_notes.content))}</div>
            ` : ""}
          </div>
        </div>

        <!-- Right Column: Interactive resolved input widgets -->
        ${placeholdersFormHtml}
      </div>
    </div>
  `;

  // ----------------------------------------------------
  // Tab 4: Clarification Questions (Stage 4)
  // ----------------------------------------------------
  const qObj = p.clarifications || {};
  html += `
    <div id="tab-clarifications" class="bid-tab-content hidden">
      <div class="analysis-section">
        <!-- Stage 4 Download Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #b45309, #d97706); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <div>
            <h3 style="margin: 0; font-size: 14px; color: #fff; font-weight: 700;">❓ Stage 4: Clarification Questions Report</h3>
            <span style="font-size: 10px; opacity: 0.9;">Includes strategic notes and detailed suggested portal questions</span>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
            <button id="btnDownloadClarifications" class="btn btn--small" style="background: rgba(255,255,255,0.2); color: #fff; border: 1px solid rgba(255,255,255,0.5); padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📥 Stage 4 (.docx)</button>
            <button id="btnDownloadFullProposalS4" class="btn btn--small" style="background: #fff; color: #b45309; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;">📦 Download draft (Word + PDF)</button>
          </div>
        </div>
        ${qObj.strategic_notes ? `
          <div class="analysis-summary" style="margin-bottom:15px; color:#0f766e; border-color:#ccfbf1; background-color:#f0fdfa; padding:12px 14px; border-radius:10px;">
            <strong>Clarification Strategy Note:</strong> ${esc(qObj.strategic_notes)}
          </div>
        ` : ""}

        ${qObj.questions && qObj.questions.length ? `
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
                ${qObj.questions.map(q => {
    const prio = String(q.priority || "").toUpperCase();
    const badgeClass = prio === "CRITICAL" ? "risk-badge--high"
      : prio === "HIGH" ? "risk-badge--medium"
        : "risk-badge--low";
    return `
                    <tr>
                      <td style="text-align: center; font-weight: bold;">${q.id}</td>
                      <td><span class="risk-badge ${badgeClass}" style="margin-top:0;">${esc(prio)}</span></td>
                      <td><span class="category-badge" style="background:#f1f5f9; color:#475569;">${esc(q.category)}</span></td>
                      <td style="font-weight: 600; color: #1e3a8a;">${esc(q.question)}</td>
                      <td style="font-size: 11px;">
                        <strong>Reason:</strong> ${esc(q.reason_for_asking)}
                        <div style="margin-top: 4px; color: #b91c1c;"><strong>Impact if unclarified:</strong> ${esc(q.impact_if_not_clarified)}</div>
                      </td>
                      <td style="font-size: 11px; color:#64748b; font-style:italic;">${esc(q.ambiguity_source || "—")}</td>
                    </tr>
                  `;
  }).join("")}
              </tbody>
            </table>
          </div>
        ` : "<p class='muted'>No clarification questions generated.</p>"}
      </div>
    </div>
  `;

  return html;
}

