async function downloadFullProposalDoc(btnElem = null, opts = null) {
  if (!_bidRow || !_lastProposal?.bid_response) return;
  // O1: a final export is the file that goes to the buyer: no writer's note, no working appendices, and the
  // server refuses it (without charging) while any [NEEDS INPUT] / [CONFIRM] item or failed check remains.
  const finalExport = Boolean(opts && opts.final);
  // "Download draft (Word + PDF)": both files of the working draft in one zip, for one charge (the server does not
  // charge the PDF of a Word file it has just been paid for).
  const withPdf = Boolean(opts && opts.withPdf) && !finalExport;
  const title = _bidRow.title || "Unknown Tender";
  // N4: the buyer named in the buyer's own documents beats the notice's (a parent company, an agent).
  const authority = _lastProposal.buyer_name || _bidRow.contracting_authority || "Unknown Authority";
  const companyName = _lastProposal.bid_company || _lastProposal.company || _bidRow.company || "[NEEDS INPUT: legal company name]";

  const r = _lastProposal.bid_response;
  // Only the written text, as Appendix C counts it (scanning the JSON also counted arrays and each tag twice).
  const fullTextToScan = [
    r.cover_letter?.content,
    ...(r.itt_question_responses || []).map(q => q?.response),
    ...["executive_summary", "understanding_of_requirements", "technical_methodology", "relevant_experience",
        "team_and_personnel", "quality_and_compliance", "social_value", "pricing_notes", "declarations"]
      .map(k => r[k]?.content)
  ].filter(Boolean).map(t => applyPlaceholders(t)).join("\n\n");

  // Export QA gate (fix plan M10): name what blocks a clean export before downloading. The server marks
  // such a document "DRAFT - NOT READY TO SUBMIT" on its first page.
  const qaP0 = ((_lastProposal.qa_report || {}).issues || []).filter(i => i.severity === "P0");
  let _skipPlaceholderConfirm = false;
  if (qaP0.length && !finalExport) {
    const qaMsg = `This draft fails ${qaP0.length} export check${qaP0.length === 1 ? "" : "s"}:\n\n`
      + qaP0.slice(0, 8).map(i => `• ${i.section}: ${i.detail}`).join("\n")
      + (qaP0.length > 8 ? `\n• ...and ${qaP0.length - 8} more` : "")
      + "\n\nIt will download marked \"DRAFT - NOT READY TO SUBMIT\". Download anyway?";
    // One pop-up, not two: the open placeholders are counted in the same message.
    const _phN = countUnresolvedPlaceholdersInText(fullTextToScan);
    const qaMsg2 = qaMsg.split("\n\nIt will download marked")[0]
      + (_phN ? `\n\nStill open in the draft: ${placeholderSummary(fullTextToScan, collectBidTodos(_lastProposal))}.` : "")
      + "\n\nIt will download marked \"DRAFT - NOT READY TO SUBMIT\". Download anyway?";
    const okQa = window.showConfirm
      ? await window.showConfirm(qaMsg2, "Before you download", { okText: "Download draft", cancelText: "Go back" })
      : window.confirm(qaMsg2);
    if (!okQa) return;
    _skipPlaceholderConfirm = true;
  }

  const targetBtns = [
    btnElem instanceof HTMLElement ? btnElem : null,
    $("btnDownloadFullProposalHeader"),
    $("btnDownloadDraftBoth"),
    $("btnDownloadFullProposalS1"),
    $("btnDownloadFullProposalS2"),
    $("btnDownloadFullProposal"),
    $("btnDownloadFullProposalS4")
  ].filter(Boolean);

  const origTexts = targetBtns.map(b => b.textContent || b.innerText);
  targetBtns.forEach(b => {
    b.disabled = true;
    b.textContent = withPdf ? "⏳ Building Word + PDF..." : "⏳ Assembling DOCX...";
  });

  const resetButtons = () => {
    targetBtns.forEach((b, idx) => {
      b.disabled = false;
      b.textContent = origTexts[idx] || "📦 Download Full Proposal (.docx)";
    });
  };

  const runExport = async () => {
    try {
      const checklistItems = (_lastProposal.checklist?.checklist_items || []).map((item, idx) => ({
        no: item.id || (idx + 1),
        name: item.item_name || "Unnamed Document",
        reference: item.tender_reference || "—",
        type: item.status_flag || "MANDATORY",
        status: item.action_required || "To obtain",
        notes: item.notes || "—"
      }));

      const resolvedBid = {
        document_title: applyPlaceholders(r.document_title || ""),
        cover_letter: {
          content: applyPlaceholders(r.cover_letter?.content || "")
        },
        executive_summary: {
          content: applyPlaceholders(r.executive_summary?.content || "")
        },
        understanding_of_requirements: {
          content: applyPlaceholders(r.understanding_of_requirements?.content || "")
        },
        itt_question_responses: (r.itt_question_responses || r.itт_question_responses || []).map(q => ({
          question_number: applyPlaceholders(q.question_number || ""),
          question_text: applyPlaceholders(q.question_text || ""),
          response: applyPlaceholders(q.response || ""),
          // Kept so the export QA gate can tell a cut-off or failed answer from a finished one.
          status: q.status || null,
          budget_words: q.budget_words || null,
          word_limit: q.word_limit || null,
          page_limit: q.page_limit || null
        })),
        technical_methodology: {
          content: applyPlaceholders(r.technical_methodology?.content || "")
        },
        relevant_experience: {
          content: applyPlaceholders(r.relevant_experience?.content || "")
        },
        team_and_personnel: {
          content: applyPlaceholders(r.team_and_personnel?.content || "")
        },
        quality_and_compliance: {
          content: applyPlaceholders(r.quality_and_compliance?.content || "")
        },
        social_value: {
          content: applyPlaceholders(r.social_value?.content || "")
        },
        pricing_notes: {
          content: applyPlaceholders(r.pricing_notes?.content || "")
        },
        declarations: {
          content: applyPlaceholders(r.declarations?.content || "")
        }
      };

      let methodologyImageB64 = null;
      try {
        const svgEl = document.querySelector('#methDiagramSvg svg');
        if (svgEl) {
          const serialized = new XMLSerializer().serializeToString(svgEl);
          const img = new Image();
          methodologyImageB64 = await Promise.race([
            new Promise((resolve) => {
              img.onload = () => {
                try {
                  const cv = document.createElement('canvas');
                  const w = (svgEl.viewBox.baseVal.width || 800);
                  const h = (svgEl.viewBox.baseVal.height || 300);
                  cv.width = w * 2;
                  cv.height = h * 2;
                  const ctx2 = cv.getContext('2d');
                  ctx2.fillStyle = '#ffffff';
                  ctx2.fillRect(0, 0, cv.width, cv.height);
                  ctx2.drawImage(img, 0, 0, cv.width, cv.height);
                  const dataUrl = cv.toDataURL('image/png');
                  resolve(dataUrl.split(',')[1]);
                } catch (e) { resolve(null); }
              };
              img.onerror = () => resolve(null);
              img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(serialized)));
            }),
            new Promise(resolve => setTimeout(() => resolve(null), 1000))
          ]);
        }
      } catch (e) { console.warn("Failed to capture methodology image b64:", e); }

      let ganttImageB64 = null;
      try {
        const ganttSvgEl = document.querySelector('#ganttPanel svg');
        if (ganttSvgEl) {
          const serialized = new XMLSerializer().serializeToString(ganttSvgEl);
          const img = new Image();
          ganttImageB64 = await Promise.race([
            new Promise((resolve) => {
              img.onload = () => {
                try {
                  const cv = document.createElement('canvas');
                  const w = (ganttSvgEl.viewBox.baseVal.width || 900);
                  const h = (ganttSvgEl.viewBox.baseVal.height || 400);
                  cv.width = w * 2;
                  cv.height = h * 2;
                  const ctx2 = cv.getContext('2d');
                  ctx2.fillStyle = '#ffffff';
                  ctx2.fillRect(0, 0, cv.width, cv.height);
                  ctx2.drawImage(img, 0, 0, cv.width, cv.height);
                  const dataUrl = cv.toDataURL('image/png');
                  resolve(dataUrl.split(',')[1]);
                } catch (e) { resolve(null); }
              };
              img.onerror = () => resolve(null);
              img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(serialized)));
            }),
            new Promise(resolve => setTimeout(() => resolve(null), 1000))
          ]);
        }
      } catch (e) { console.warn("Failed to capture gantt image b64:", e); }

      const res = await fetch("/api/download-proposal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title,
          authority: authority,
          company_name: companyName,
          bid_response: resolvedBid,
          checklist: checklistItems,
          clarifications: _lastProposal.clarifications?.questions || [],
          methodology: _methodologyData,
          methodology_image_b64: methodologyImageB64,
          gantt: _lastProposal?.gantt || { unit: _ganttUnit, phases: _ganttPhases },
          gantt_image_b64: ganttImageB64,
          tender_closed: Boolean(_lastProposal?.tender_closed),
          format_requirements: _lastProposal?.dissection?.format_requirements || null,
          writer_note: _lastProposal?.writer_note || "",
          final_export: finalExport,
          with_pdf: withPdf,
          profile_id: bidExportProfileId(),
          bid_key: _bidRow ? rowKey(_bidRow) : "",
          dissection: _lastProposal?.dissection || null,
          branding_enabled: $("bidBrandingOn") ? $("bidBrandingOn").checked : true,
          anonymise_answers: Boolean($("bidAnonymiseAnswers")?.checked),
          dissection_rulings: {
            clarification_rulings: _lastProposal?.dissection?.clarification_rulings || [],
            published_clarifications: _lastProposal?.dissection?.published_clarifications || []
          }
        })
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        if (errJson && errJson.code === "FINAL_EXPORT_BLOCKED") {
          showFinalExportBanner(errJson);
          const card = $("bidReadinessCard");
          if (card) { card.open = true; loadReadiness(true); }
          return;
        }
        if (errJson && errJson.code === "SIGNOFF_REQUIRED") {
          const card = $("bidReadinessCard");
          if (card) { card.open = true; card.scrollIntoView({ behavior: "smooth", block: "center" }); }
          loadReadiness(true);
          await showAlert("Nothing is open in the draft. Tick the sign-off list in the readiness panel, then export again.");
          return;
        }
        throw new Error((errJson && errJson.error) || `Docx creation failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const sanitizedTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
      const docxName = `${sanitizedTitle}_${finalExport ? "bid_submission" : "full_bid_proposal"}.docx`;
      if (withPdf) {
        let pdf = null;
        try { pdf = await fetchProposalPdf(true); } catch (e) { showToastError("The PDF could not be built, so only the Word file was downloaded: " + e.message); }
        refreshCredits();
        if (pdf) {
          const zip = await makeStoredZip([{ name: docxName, blob }, { name: `${sanitizedTitle}_bid.pdf`, blob: pdf.blob }]);
          saveBlobAs(zip, `${sanitizedTitle}_draft_word_and_pdf.zip`);
          reportPdfPages(pdf.counts);
          return;
        }
      }
      refreshCredits();
      saveBlobAs(blob, docxName);
    } catch (err) {
      showToastError("Failed to download DOCX: " + err.message);
    } finally {
      resetButtons();
    }
  };
  if (finalExport) await runExport();
  else if (_skipPlaceholderConfirm) runExport();
  else checkAndWarnUnresolvedPlaceholders(fullTextToScan, runExport, resetButtons, collectBidTodos(_lastProposal));
}

// Release 7: a refused final export is a banner on the page, not a pop-up, with one count split by type and the open
// items grouped by section. Nothing was charged. A plain model (Phase 3 step 9); frontend BidExtras.tsx draws the same
// from it, and finalExportBannerHtml is what shows when React is off. Dismiss is read by a page-wide listener.
function finalExportBannerModel(info) {
  const c = info.counts || {};
  const parts = [];
  if (c.input) parts.push(`${c.input} need input`);
  if (c.confirm) parts.push(`${c.confirm} need confirming`);
  if (c.other) parts.push(`${c.other} other gaps`);
  if (c.failed) parts.push(`${c.failed} failed section${c.failed === 1 ? "" : "s"} to regenerate`);
  const kindLabel = { input: "Needs input", confirm: "Confirm", failed: "Failed section", other: "Gap" };
  const bySection = new Map();
  (info.items || []).forEach(it => {
    if (!bySection.has(it.section)) bySection.set(it.section, []);
    bySection.get(it.section).push(it);
  });
  const groups = [...bySection.entries()].map(([sec, its]) => ({
    section: String(sec ?? ""), count: its.length,
    items: its.slice(0, 12).map(i => ({ kind: kindLabel[i.kind] || "Gap", tag: String(i.tag ?? "") })),
    more: Math.max(0, its.length - 12),
  }));
  const others = (info.blockers || []).filter(b => !/still need your input/.test(b)).slice(0, 6).map(String);
  return { total: Number(c.total) || 0, open: parts.join(", "), others, groups, shown: c.total || (info.items || []).length };
}
function finalExportBannerHtml(m) {
  const groups = m.groups.map(g =>
    `<div style="margin-top:8px"><strong>${esc(g.section)}</strong> (${g.count})<ul style="margin:4px 0 0 18px">`
    + g.items.map(i => `<li><em>${esc(i.kind)}:</em> ${esc(i.tag)}</li>`).join("")
    + (g.more ? `<li>and ${g.more} more in this section</li>` : "") + `</ul></div>`).join("");
  return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
      <div><strong>Final export is not available yet. Nothing was charged.</strong><br>${m.total ? `${m.total} items still open: ${esc(m.open)}.` : ""}</div>
      <button type="button" id="finalExportBannerClose" class="btn btn--small" style="flex:none">Dismiss</button></div>
    ${m.others.length ? `<ul style="margin:6px 0 0 18px">${m.others.map(b => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
    ${groups ? `<details style="margin-top:6px"><summary style="cursor:pointer;font-weight:600">Show the ${m.shown} items, by section</summary>${groups}</details>` : ""}
    <div style="margin-top:6px">Use Download Full Proposal for a working draft.</div>`;
}
document.addEventListener("click", (e) => {
  if (e.target && e.target.closest && e.target.closest("#finalExportBannerClose")) document.getElementById("finalExportBanner")?.remove();
});
function showFinalExportBanner(info) {
  let el = document.getElementById("finalExportBanner");
  if (!el) {
    el = document.createElement("div");
    el.id = "finalExportBanner";
    el.setAttribute("role", "alert");
    const anchor = $("bidReadinessCard") || document.querySelector(".pills-container");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(el, anchor);
    else document.body.prepend(el);
  }
  el.style.cssText = "border:1px solid #b45309;background:#fffbeb;color:#78350f;border-radius:8px;padding:12px 14px;margin:0 0 12px;font-size:13px;line-height:1.45";
  const m = finalExportBannerModel(info);
  if (!(typeof window.TFDraw === "function" && window.TFDraw("finalExportBanner", el, m))) el.innerHTML = finalExportBannerHtml(m);
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// N6: PDF export with the page count of every section; a section over its page limit is named.
async function downloadFullProposalPdf() {
  if (!_bidRow || !_lastProposal?.bid_response) return;
  // Release 12: a click meant for "Re-run" landed here and charged 3 credits. A PDF download now asks first, like the
  // Word download, so a stray click costs nothing.
  const cost = Number((state.creditCosts || {}).download);
  const ask = `Download this bid as a PDF${cost > 0 ? ` for ${cost} credit${cost === 1 ? "" : "s"}` : ""}? It shows the page count of each section.`;
  const go = window.showConfirm
    ? await window.showConfirm(ask, "Download PDF", { okText: cost > 0 ? `Download (${cost} credit${cost === 1 ? "" : "s"})` : "Download", cancelText: "Cancel", danger: false })
    : window.confirm(ask);
  if (!go) return;
  const btn = $("btnDownloadProposalPdf");
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "Building PDF..."; }
  try {
    const pdf = await fetchProposalPdf(false);
    refreshCredits();
    saveBlobAs(pdf.blob, `${(_bidRow.title || "Tender").replace(/[^a-z0-9]/gi, "_").toLowerCase()}_bid.pdf`);
    reportPdfPages(pdf.counts);
  } catch (err) {
    showToastError("Failed to download PDF: " + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// The working draft as a PDF. `paired`: the PDF half of "Download draft (Word + PDF)", not charged again.
async function fetchProposalPdf(paired) {
  const r = _lastProposal.bid_response;
  const title = _bidRow.title || "Tender";
  const res = await fetch("/api/download-proposal-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...brandExportFields(),
      title,
      paired: Boolean(paired),
      bid_key: _bidRow ? rowKey(_bidRow) : "",
      authority: _lastProposal.buyer_name || _bidRow.contracting_authority || "",
      company_name: _lastProposal.bid_company || _lastProposal.company || _bidRow.company || "",
      tender_closed: Boolean(_lastProposal.tender_closed),
      writer_note: _lastProposal.writer_note || "",
      dissection_rulings: {
        clarification_rulings: _lastProposal.dissection?.clarification_rulings || [],
        published_clarifications: _lastProposal.dissection?.published_clarifications || []
      },
      bid_response: {
        document_title: applyPlaceholders(r.document_title || ""),
        cover_letter: { content: applyPlaceholders(r.cover_letter?.content || "") },
        itt_question_responses: (r.itt_question_responses || []).map(q => ({
          question_number: q.question_number || "", question_text: q.question_text || "",
          response: applyPlaceholders(q.response || ""), status: q.status || null,
          budget_words: q.budget_words || null, word_limit: q.word_limit || null, page_limit: q.page_limit || null
        })),
        ...Object.fromEntries(["executive_summary", "understanding_of_requirements", "technical_methodology",
          "relevant_experience", "team_and_personnel", "quality_and_compliance", "social_value", "pricing_notes",
          "declarations"].map(k => [k, { content: applyPlaceholders(r[k]?.content || "") }]))
      }
    })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error((err && err.error) || `PDF creation failed (HTTP ${res.status})`);
  }
  let counts = [];
  try { counts = JSON.parse(res.headers.get("X-Page-Counts") || "[]"); } catch (e) { /* header optional */ }
  return { blob: await res.blob(), counts };
}

function reportPdfPages(counts) {
  const over = (counts || []).filter(c => c.over);
  const summary = (counts || []).filter(c => /^Question|Covering/.test(c.label)).map(c => `${c.label}: ${c.pages} p${c.limit ? "/" + c.limit : ""}`).join(", ");
  if (over.length && typeof showToastError === "function") {
    showToastError("Over the page limit: " + over.map(c => `${c.label} is ${c.pages} pages (limit ${c.limit})`).join("; "));
  } else if (summary && typeof showToast === "function") {
    showToast("PDF ready. Pages: " + summary);
  }
}

function saveBlobAs(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A zip with the files stored as they are (Word and PDF files are compressed already), so no library is needed and
// one download carries both files: two downloads in a row make Edge and Chrome ask "allow multiple downloads?".
let _crcTable = null;
function _crc32(bytes) {
  if (!_crcTable) {
    _crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; _crcTable[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = _crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
async function makeStoredZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name), crc = _crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, dosTime, 2], [12, dosDate, 2], [14, crc, 4],
     [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => n === 4 ? head.setUint32(o, v, true) : head.setUint16(o, v, true));
    const cen = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, dosTime, 2], [14, dosDate, 2],
     [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2],
     [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
      .forEach(([o, v, n]) => n === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true));
    parts.push(head, name, data);
    central.push(cen, name);
    offset += 30 + name.length + data.length;
  }
  const cenSize = central.reduce((t, p) => t + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, cenSize, 4],
   [16, offset, 4], [20, 0, 2]].forEach(([o, v, n]) => n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true));
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

async function downloadDissectionDoc() {
  if (!_bidRow || !_lastProposal?.dissection) return;
  const title = _bidRow.title || "Unknown Tender";
  const authority = _bidRow.contracting_authority || "Unknown Authority";

  try {
    const res = await fetch("/api/download-dissection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title,
        authority: authority,
        dissection: _lastProposal.dissection
      })
    });
    if (!res.ok) throw new Error("Docx creation failed");
    refreshCredits();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const sanitizedTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    a.download = `${sanitizedTitle}_dissection_summary.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    await showAlert("Failed to download DOCX: " + err.message);
  }
}

async function downloadChecklistDoc() {
  if (!_bidRow || !_lastProposal?.checklist) return;
  const title = _bidRow.title || "Unknown Tender";
  const authority = _bidRow.contracting_authority || "Unknown Authority";

  try {
    const res = await fetch("/api/download-checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title,
        authority: authority,
        checklist: _lastProposal.checklist
      })
    });
    if (!res.ok) throw new Error("Docx creation failed");
    refreshCredits();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const sanitizedTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    a.download = `${sanitizedTitle}_submission_checklist.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    await showAlert("Failed to download DOCX: " + err.message);
  }
}

async function downloadClarificationsDoc() {
  if (!_bidRow || !_lastProposal?.clarifications) return;
  const title = _bidRow.title || "Unknown Tender";
  const authority = _bidRow.contracting_authority || "Unknown Authority";

  try {
    const res = await fetch("/api/download-clarifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title,
        authority: authority,
        clarifications: _lastProposal.clarifications
      })
    });
    if (!res.ok) throw new Error("Docx creation failed");
    refreshCredits();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const sanitizedTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    a.download = `${sanitizedTitle}_clarifications.docx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    await showAlert("Failed to download DOCX: " + err.message);
  }
}

