// ── Batch C4: question cards, the email / portal text / Excel log, and tracking (spec stage 7, section 6) ──
function isClarCardRun(a) {
  const qs = (a && a.questions_table) || [];
  return qs.length > 0 && qs.every(q => q && q.ref);
}

const CLAR_STATUS = { draft: "Not sent", sent: "Sent", answered: "Answered" };

function fmtClarDate(iso) {
  const d = new Date(String(iso) + "T12:00:00");
  return isNaN(d) ? String(iso) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}





let _clarOut = null;

function renderClarOutputs(out) {
  _clarOut = out;
  if (clarRedraw()) return;
  const box = $("clarEmailBox");
  if (!box) return;
  const o = clarOutState(state.lastAnalysis, out);
  box.textContent = o.body;
  $("clarMail")?.classList.toggle("clar-mail--off", o.mailOff);
  const to = $("clarMailTo");
  if (to) to.textContent = o.to;
  const subj = $("clarMailSubject");
  if (subj) subj.textContent = o.subject;
  document.querySelectorAll('#clarMail [data-clar-copy]').forEach(b => { b.disabled = b.dataset.clarCopy === "to" ? o.toOff : b.dataset.clarCopy === "subject" ? o.subjectOff : o.bodyOff; });
  const mail = $("btnClarMailto");
  if (mail) {
    mail.classList.toggle("hidden", o.mailtoHidden);
    mail.href = o.mailto;
  }
  const counts = $("clarOutCounts");
  if (counts) counts.innerHTML = clarCountsHtml(o.counts);
  const portal = $("clarPortalBox");
  if (portal) portal.innerHTML = clarPortalHtml(o.portal);
}

// Copy text, with a fallback for browsers that refuse the Clipboard API (plain http, an unfocused page, Safari
// after an await). Returns true only when the text really reached the clipboard.
async function copyText(text) {
  text = String(text || "");
  if (!text) return false;
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* try the fallback */ }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
  const back = document.activeElement;
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove();
  if (back && typeof back.focus === "function") back.focus({ preventScroll: true });
  return ok;
}

// The button says "Copied" for two seconds; on failure the text is selected so Ctrl+C / Cmd+C works.
async function copyWithFeedback(btn, text, selectEl) {
  const ok = await copyText(text);
  if (ok) {
    if (btn) {
      if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
      btn.innerHTML = "✓ Copied";
      btn.classList.add("is-copied");
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => { btn.innerHTML = btn.dataset.label; btn.classList.remove("is-copied"); }, 2000);
    }
  } else {
    if (selectEl) {
      const r = document.createRange(); r.selectNodeContents(selectEl);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    _showToast("Your browser blocked copying. The text is selected: press Ctrl+C (Cmd+C on a Mac) to copy it.", "error");
  }
  return ok;
}

async function loadClarOutputs(a) {
  if (!a || !a._id || !$("clarOutputs")) return;
  try {
    const limit = Number($("clarPortalLimit")?.value) || 2000;
    const r = await (await fetch(`/api/analyses/${a._id}/clarification-outputs?portal_limit=${limit}`)).json();
    if (r.ok) renderClarOutputs(r);
  } catch (e) { /* the saved draft stays on screen */ }
}

function clarRefreshCards(a, questions) {
  a.questions_table = questions;
  if (clarRedraw()) return;
  for (const q of questions) {
    const card = document.querySelector(`.clar-card[data-ref="${CSS.escape(String(q.ref))}"]`);
    if (!card) continue;
    card.classList.toggle("clar-card--off", q.include === false);
    ["draft", "sent", "answered"].forEach(s => card.classList.toggle(`clar-card--${s}`, (q.status || "draft") === s));
    const pill = card.querySelector(".clar-status");
    if (pill) pill.outerHTML = clarStatusPill(q);
    const sel = card.querySelector(".clar-status-sel");
    if (sel && document.activeElement !== sel) sel.value = q.status || "draft";
    const inc = card.querySelector(".clar-inc");
    if (inc) inc.checked = q.include !== false;
    const ans = card.querySelector(".clar-answer");
    if (ans && document.activeElement !== ans) ans.value = q.answer || "";
    const sent = card.querySelector(".clar-card__sent");
    if (sent) sent.textContent = q.sent_on ? `Sent ${fmtClarDate(q.sent_on)}${q.batch ? ` (batch ${q.batch})` : ""}` : "";
    const oneLine = card.querySelector(".clar-card__q");
    if (oneLine) oneLine.textContent = q.question;
  }
}

function clarToast(msg, type) {
  if (typeof cpShowToast === "function") cpShowToast(msg, type);
}

async function clarSend(payload) {
  const a = state.lastAnalysis;
  if (!a || !a._id) return null;
  const limit = Number($("clarPortalLimit")?.value) || 2000;
  try {
    const r = await (await fetch(`/api/analyses/${a._id}/clarifications`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, portal_limit: limit }),
    })).json();
    if (!r.ok) { clarToast(r.error || "The change could not be saved."); return null; }
    clarRefreshCards(a, r.questions_table);
    renderClarOutputs(r);
    return r;
  } catch (e) {
    clarToast("The change could not be saved. Check your connection and try again.");
    return null;
  }
}

const _clarTimers = {};
const _clarPending = {};
function clarSendLater(ref, field, value) {
  clearTimeout(_clarTimers[ref + field]);
  _clarPending[ref + field] = { ref, [field]: value };
  _clarTimers[ref + field] = setTimeout(() => clarFlush(), 400);
}
// B5 (9 Dec): an edit is saved (and the email, portal text and log rebuilt) as soon as the box is left or an output
// tab is opened, not only after the typing pause: the Email tab showed the old wording until it was clicked again.
function clarFlush() {
  const updates = Object.values(_clarPending);
  Object.keys(_clarPending).forEach((k) => { clearTimeout(_clarTimers[k]); delete _clarPending[k]; });
  if (!updates.length) return Promise.resolve(null);
  const a = state.lastAnalysis;
  (a && a.questions_table || []).forEach((q) => { const u = updates.find((x) => x.ref === q.ref); if (u) Object.assign(q, u); });
  return clarSend({ updates });
}
document.addEventListener("focusout", (e) => {
  if (e.target instanceof Element && e.target.matches("#clarCards .clar-edit")) clarFlush();
}, true);

document.addEventListener("click", e => {
  const t = e.target;
  if (!(t instanceof Element) || !t.closest("#clarCards, #clarOutputs, #clarAnswersStep")) return;
  if (t.matches(".clar-inc")) { e.stopPropagation(); return; }  // ticking does not open the card
  const all = t.closest("[data-clar-all]");
  if (all) {
    const qs = (state.lastAnalysis && state.lastAnalysis.questions_table) || [];
    const first = all.dataset.clarAll === "first";
    clarSend({ updates: qs.map(q => ({ ref: q.ref, include: first ? !!q.send_first : true })) });
    return;
  }
  if (t.closest("[data-clar-expand]")) {
    const cards = document.querySelectorAll("#clarCards .clar-card");
    const open = ![...cards].every(c => c.open);
    cards.forEach(c => { c.open = open; });
    return;
  }
  const tab = t.closest("[data-clar-tab]");
  if (tab) {
    clarFlush();
    if (_clarUi) _clarUi.tab = tab.dataset.clarTab;
    if (clarRedraw()) return;
    document.querySelectorAll("#clarOutputs [data-clar-tab]").forEach(b => b.classList.toggle("is-active", b === tab));
    document.querySelectorAll("#clarOutputs [data-clar-pane]").forEach(p => p.classList.toggle("hidden", p.dataset.clarPane !== tab.dataset.clarTab));
    return;
  }
  const copyBtn = t.closest("[data-clar-copy]");
  if (copyBtn) {
    const e2 = (_clarOut && _clarOut.email) || {};
    const k = copyBtn.dataset.clarCopy;
    const box = $("clarEmailBox");
    const text = k === "to" ? e2.to : k === "subject" ? e2.subject : (e2.body || (box ? box.textContent : ""));
    copyWithFeedback(copyBtn, text, k === "body" ? box : copyBtn.previousElementSibling);
    return;
  }
  const portalCopy = t.closest("[data-clar-copy-portal]");
  if (portalCopy) {
    const i = Number(portalCopy.dataset.clarCopyPortal);
    const msgBox = portalCopy.closest(".clar-portal-msg")?.querySelector(".draft-box");
    copyWithFeedback(portalCopy, (_clarOut && _clarOut.portal && _clarOut.portal[i]) || (msgBox ? msgBox.textContent : ""), msgBox);
    return;
  }
  if (t.closest("#btnClarMarkSent, [data-clar-mark-sent]")) {
    const n = _clarOut ? _clarOut.counts.ticked : 0;
    if (!n) { clarToast("No ticked questions are waiting to be sent."); return; }
    if (!confirm(`Mark ${n} ticked question${n === 1 ? "" : "s"} as sent today?`)) return;
    clarSend({ action: "mark_sent" }).then(r => r && r.sent && clarToast(`Batch ${r.sent.batch}: ${r.sent.refs.length} marked as sent`));
  }
}, true);

document.addEventListener("change", async e => {
  const t = e.target;
  if (!(t instanceof Element) || !t.closest("#clarCards, #clarOutputs, #clarAnswersStep")) return;
  const ref = t.dataset && t.dataset.ref;
  if (t.matches(".clar-inc")) clarSend({ updates: [{ ref, include: t.checked }] });
  else if (t.matches(".clar-status-sel")) clarSend({ updates: [{ ref, status: t.value }] });
  else if (t.matches(".clar-answer")) clarSend({ updates: [{ ref, answer: t.value }] });
  else if (t.matches(".clar-impact")) clarSend({ updates: [{ ref, impact: t.value }] });
  else if (t.matches("#clarPortalLimit")) loadClarOutputs(state.lastAnalysis);
  else if (t.matches("#clarImportFile") && t.files && t.files[0]) {
    const f = t.files[0];
    const out = $("clarImportResult");
    const say = (text) => { if (_clarUi) _clarUi.importMsg = text; if (!clarRedraw() && out) out.textContent = text; };
    say("Reading the buyer's log…");
    try {
      const content = await new Promise((ok, bad) => {
        const rd = new FileReader();
        rd.onload = () => ok(String(rd.result).split(",")[1] || "");
        rd.onerror = bad;
        rd.readAsDataURL(f);
      });
      const a = state.lastAnalysis;
      const r = await (await fetch(`/api/analyses/${a._id}/clarifications/import`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: { filename: f.name, content } }),
      })).json();
      if (!r.ok) { say(r.error || "The log could not be read."); return; }
      if (_clarUi) _clarUi.importMsg = "";
      clarRefreshCards(a, r.questions_table);
      renderClarOutputs(r);
      say(r.matched.length
        ? `${r.found} answer${r.found === 1 ? "" : "s"} found; ${r.matched.length} matched to your questions (${r.matched.map(m => m.ref).join(", ")}). Check them in the cards.`
        : `${r.found} answer${r.found === 1 ? "" : "s"} found, none matching your questions. You can paste answers into the cards instead.`);
    } catch (err) {
      say("The log could not be read. Try another format, or paste the answers into the cards.");
    }
  }
});

document.addEventListener("input", e => {
  const t = e.target;
  if (!(t instanceof Element) || !t.matches("#clarCards .clar-edit") || !t.value.trim()) return;
  clarSendLater(t.dataset.ref, "question", t.value);
  // the card's one line shows the new wording at once: with React it is drawn from the run, so the run takes the edit now
  if (clarIsReact()) {
    const q = ((state.lastAnalysis && state.lastAnalysis.questions_table) || []).find(x => String(x.ref) === String(t.dataset.ref));
    if (q) { q.question = t.value; clarRedraw(); }
    return;
  }
  const one = t.closest(".clar-card")?.querySelector(".clar-card__q");
  if (one) one.textContent = t.value;
});

// "0509-PA" when the buyer's files share it ("0509-PA ... ITT ....docx", "0509-PA ... PSQ ....docx")
function refFromFileNames(names) {
  const counts = {};
  (names || []).forEach(n => {
    const m = String(n).match(/^\s*([A-Za-z]{0,6}\d[\w/.]*(?:-[A-Za-z0-9]+)*)/);
    if (m && m[1].length >= 3) counts[m[1]] = (counts[m[1]] || 0) + 1;
  });
  const best = Object.entries(counts).sort((x, y) => y[1] - x[1])[0];
  return best && best[1] >= 2 ? best[0] : "";
}

document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-clar-upload]");
  if (!b) return;
  const input = $("tenderFiles");
  if (input) { input.scrollIntoView({ block: "center" }); input.click(); }
});




function wireQuestionnaireButtons() {
  $("btnCopyQuestionnaire")?.addEventListener("click", () => {
    copyQuestionnaireToClipboard();
  });
  $("btnCopyAssumptions")?.addEventListener("click", async () => {
    const text = state.lastAnalysis?.assumptions_draft || "";
    if (!text) return;
    copyWithFeedback($("btnCopyAssumptions"), text, $("assumptionsBox"));
  });
  $("btnDownloadQuestionnaire")?.addEventListener("click", () => {
    downloadQuestionnaireDoc();
  });
  markAnalysisCompany();
}

// M2 (9 Dec): clarifications made for one company are never shown or sent as another's. When the tender's company changes
// after a run, the result says whose it is, and copying, emailing and downloading wait for a re-run.
function analysisMadeForOther() {
  const a = state.lastAnalysis;
  const made = String((a && a._company) || "").trim();
  const now = String($("companyName")?.value || "").trim();
  if (!made || !now) return "";
  return companyNameKey(made) === companyNameKey(now) ? "" : made;
}
function markAnalysisCompany() {
  const body = $("modalBody");
  if (!body) return;
  if (body.querySelector(_CLAR_EXPORT_SEL) && _analyseRow && state.lastAnalysis) noteTenderWork(_analyseRow, "analysis", state.lastAnalysis._company);
  // N4 (9 Dec evening): only with clarification questions on screen, never on the Summary tab
  const other = body.querySelector(_CLAR_EXPORT_SEL) ? analysisMadeForOther() : "";
  let note = $("clarCompanyStale");
  body.classList.toggle("analysis-other-company", !!other);
  if (!other) { note?.remove(); return; }
  const now = String($("companyName")?.value || "").trim();
  const signed = new RegExp(String(other).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(String((state.lastAnalysis || {}).final_draft || ""));
  if (!note) {
    note = document.createElement("div");
    note.id = "clarCompanyStale";
    note.className = "clar-company-stale";
    note.setAttribute("role", "alert");
    body.prepend(note);
  }
  note.textContent = `These questions were written for ${other}, not ${now}${signed ? `, and the email names ${other}` : ""}. To use them for ${now}, re-run the analysis with ${now} selected.`;
}
// 10 Dec live test (C.4, D.5, F.4): after "Change company" the other company's Summary stayed on screen under the new
// company's name. It stays readable (it is saved in History), but says whose it is and offers the run for the tender's company.
function summaryMadeForOther() {
  const body = $("modalBody");
  if (!body || !body.querySelector(".ws-overview")) return "";
  const made = String(window._lastSummaryCompany || "").trim();
  const now = _analyseRow && typeof summaryRunCompany === "function" ? summaryRunCompany(_analyseRow) : "";
  if (!made || !now) return "";
  return companyNameKey(made) === companyNameKey(now) ? "" : made;
}
// The note above a Summary made for another company: { other, now, cost }. React draws it in the built app
// (SummaryStale in Labels.tsx); markSummaryCompany() wires the button after each draw.
function summaryStaleHtml(m) {
  return `This Summary was made for <strong>${esc(m.other)}</strong>. This tender is now bid as <strong>${esc(m.now)}</strong>, `
    + `so nothing below is for ${esc(m.now)}. <button type="button" class="btn btn--small btn--summary" data-summary-rerun>Run Summary for ${esc(m.now)}${m.cost ? ` (${esc(m.cost)})` : ""}</button>`;
}
function markSummaryCompany() {
  const body = $("modalBody");
  if (!body) return;
  if (body.querySelector(".ws-overview") && _analyseRow) noteTenderWork(_analyseRow, "summary", window._lastSummaryCompany);
  const other = summaryMadeForOther();
  let note = $("summaryCompanyStale");
  body.classList.toggle("summary-other-company", !!other);
  if (!other) { note?.remove(); return; }
  const now = summaryRunCompany(_analyseRow);
  if (!note) {
    note = document.createElement("div");
    note.id = "summaryCompanyStale";
    note.className = "clar-company-stale";
    note.setAttribute("role", "alert");
    body.prepend(note);
  }
  const cost = typeof creditCostText === "function" ? creditCostText("summary") : "";
  const m = { other: String(other), now: String(now ?? ""), cost: String(cost || "") };
  if (!window.TFDraw || !window.TFDraw("summaryStale", note, m)) note.innerHTML = summaryStaleHtml(m);
  note.querySelector("[data-summary-rerun]").onclick = () => openSummaryModal(_analyseRow, true);
}
const _CLAR_EXPORT_SEL = "#btnCopyQuestionnaire, #btnDownloadQuestionnaire, #btnCopyAssumptions, #btnClarMailto, #btnClarMarkSent, [data-clar-copy], [data-clar-mark-sent], [data-clar-copy-portal], a[href*='/clarification-log']";
// M2 (9 Dec), softened 9 Dec re-test: copying was blocked outright (greyed buttons and an error) when the run was made
// for another company, which read as "copy does not work". Now one clear question, asked once per run; on window, in
// the capture phase, so it runs before every handler that copies or sends.
window.addEventListener("click", (e) => {
  const t = e.target instanceof Element ? e.target.closest(_CLAR_EXPORT_SEL) : null;
  if (!t || !t.closest("#modalBody")) return;
  const other = analysisMadeForOther();
  const a = state.lastAnalysis;
  if (!other || (a && a._companyConfirmed === other)) return;
  const now = String($("companyName")?.value || "").trim();
  if (confirm(`These questions were written for ${other}, and the sign-off names ${other}.\n\nYou have ${now} selected. Use them for ${other} anyway?\n\n(To get questions for ${now}, cancel and re-run the analysis.)`)) {
    if (a) a._companyConfirmed = other;
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

async function copyQuestionnaireToClipboard() {
  if (!state.lastAnalysis?.final_draft) return;
  await copyWithFeedback($("btnCopyQuestionnaire"), state.lastAnalysis.final_draft, $("draftBox"));
}

async function downloadQuestionnaireDoc() {
  if (!_analyseRow || !state.lastAnalysis?.final_draft) return;
  const title = _analyseRow.title || "Unknown Tender";
  const authority = _analyseRow.contracting_authority || "Unknown Authority";

  try {
    const res = await fetch("/api/download-questionnaire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title,
        authority: authority,
        final_draft: state.lastAnalysis.final_draft
      })
    });
    if (!res.ok) {
      throw new Error(`Failed to generate DOCX (${res.status})`);
    }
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

function updateReadiness(answers) {
  const total = document.querySelectorAll(".q-item").length;
  if (!total) return;
  const yesCount = Object.values(answers).filter(v => v === "yes").length;
  const pct = Math.round((yesCount / total) * 100);
  const fill = $("readinessFill");
  const label = $("readinessLabel");
  if (fill) {
    fill.style.width = pct + "%";
    fill.style.background = pct >= 80 ? "#16a34a" : pct >= 50 ? "#d97706" : "#b91c1c";
  }
  if (label) {
    const answered = Object.keys(answers).length;
    label.textContent = answered < total
      ? `${answered}/${total} answered — ${pct}% ready`
      : pct >= 80
        ? `${pct}% ready — Strong position to bid`
        : pct >= 50
          ? `${pct}% ready — Address gaps before bidding`
          : `${pct}% ready — Significant gaps, consider carefully`;
  }
}

// Wire modal events
$("btnCloseModal")?.addEventListener("click", closeAnalyseModal);
$("analyseModal")?.addEventListener("click", (e) => {
  if (e.target === $("analyseModal")) closeAnalyseModal();
});
$("btnRunAnalysis")?.addEventListener("click", runAnalysis);
$("tenderFiles")?.addEventListener("change", handleFileSelect);
$("btnLogout")?.addEventListener("click", async () => {
  try {
    const res = await fetch("/api/logout", { method: "POST" });
    sessionStorage.removeItem("tf_csrf");
    clearUserBrowserData();
    if (res.ok) {
      window.location.href = "/login.html";
    } else {
      const text = await res.text();
      await showAlert(`Logout failed (status ${res.status}): ${text.slice(0, 100)}`);
    }
  } catch (err) {
    await showAlert("Logout failed: " + err.message);
  }
});
$("btnCredits")?.addEventListener("click", (e) => {
  e.preventDefault();
  if (state.creditBalance == null) return;
  openPricingModal();
});
$("btnCreditsBanner")?.addEventListener("click", () => { openPricingModal(); });
$("btnDismissLowCredit")?.addEventListener("click", () => {
  sessionStorage.setItem("tf_low_credit_dismissed", "1");
  $("lowCreditBanner")?.classList.add("hidden");
});
$("btnCreditsModalGo")?.addEventListener("click", () => {
  closeCreditsModal();
  openPricingModal();
});
$("btnCreditsModalClose")?.addEventListener("click", closeCreditsModal);
$("btnCreditsModalCloseX")?.addEventListener("click", closeCreditsModal);
$("creditsModal")?.addEventListener("click", (e) => {
  if (e.target === $("creditsModal")) closeCreditsModal();
});
$("btnPricingModalClose")?.addEventListener("click", closePricingModal);
$("btnPricingModalCloseX")?.addEventListener("click", closePricingModal);
$("pricingModal")?.addEventListener("click", (e) => {
  if (e.target === $("pricingModal")) closePricingModal();
});
$("btnAnalyse")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openAnalyseModal(row);
  }
});
$("btnSummary")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openSummaryModal(row);
  }
});
$("btnReadyBid")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openBidModal(row);
  }
});
["btnDeepAnalysis", "btnExpandDeepAnalysis"].forEach(id => {
  $(id)?.addEventListener("click", () => {
    if (!state.activeKey) return;
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openDeepModal(row);
  });
});


// ── The Clarifications result (the workspace's #modalBody): its model and its HTML view ──
// clarViewModel() works out everything shown; clarViewHtml() draws it, and React draws the same model in the built app
// (src/screens/Clarifications.tsx). showAnalysis() puts it on screen. The old code still loads the run, saves each edit
// and handles the clicks (24-clarifications.js); with React, a saved edit, the email / portal text that arrives, the
// output tab and the import message are drawn again from the model (clarRedraw) instead of being patched in the page.

// The result on screen: its box, the run and what the reader chose (the output tab, the import message)
let _clarUi = null;

// before: a failed run's red box above the last good result (analyseFailureHtml's model), or nothing
function showAnalysis(body, a, row, docCount = 0, docNames = [], savedRun = false, before = null) {
  if (!body) return;
  clarAnalysisShown(a, row, docCount, docNames);
  _clarOut = null;   // the email and portal text of this run arrive with loadClarOutputs()
  body.innerHTML = (before ? `<div class="ws-clar-before"></div>` : "") + `<div class="ws-clar-view"></div>`;
  if (before) drawAnalyseFailure(body.firstElementChild, before);
  const el = body.lastElementChild;
  // which documents are the reader's own, as they were when the run was shown (later uploads are for the next run)
  const uploaded = (state.uploadedFiles || []).map(f => f.filename);
  _clarUi = { el, args: [a, row, docCount, docNames, savedRun], uploaded, tab: "email", importMsg: "" };
  const m = clarViewModel(a, row, docCount, docNames, savedRun, _clarUi);
  if (!window.TFDraw || !window.TFDraw("clarifications", el, m)) el.innerHTML = clarViewHtml(m);
  if (m.outputs) setTimeout(() => loadClarOutputs(a), 0);
}

// What showing a run always does: N2, the run is remembered with its tender, so a failed re-run can keep it on screen
function clarAnalysisShown(a, row, docCount, docNames) {
  try { if (a && typeof a === "object" && row) { a._rowKey = rowKey(row); a._shown = { docCount, docNames }; } } catch (e) { /* label only */ }
  const modalTitle = $("modalTitle");
  if (modalTitle) modalTitle.textContent = "Tender Clarification Analysis";
}

// True when React draws the result on screen
function clarIsReact() {
  return Boolean(_clarUi && _clarUi.el && _clarUi.el.isConnected && _clarUi.el.dataset.react === "clarifications");
}
// Draws the result again from the run and what was chosen; false (nothing done) when React does not draw it
function clarRedraw() {
  if (!clarIsReact() || !window.TFDraw) return false;
  const [a, row, docCount, docNames, savedRun] = _clarUi.args;
  return window.TFDraw("clarifications", _clarUi.el, clarViewModel(a, row, docCount, docNames, savedRun, _clarUi));
}

// ── the model ──────────────────────────────────────────────────────────────────────────────────────────────────────
function clarViewModel(a, row, docCount = 0, docNames = [], savedRun = false, ui = null) {
  a = a || {};
  docNames = Array.isArray(docNames) ? docNames : [];
  const cardRun = isClarCardRun(a);
  const partial = (a.missing_documents || []).length > 0;
  const docTotal = (a.pack && Array.isArray(a.pack.documents) ? a.pack.documents.length : 0)
    || (Array.isArray(a.documents_read) ? a.documents_read.length : 0) || docNames.length;
  const docsCheck = documentsCheckModel(a);
  const pqa = a.published_qa || {};
  return {
    deadline: deadlineBannerModel(row),
    overview: clarOverviewModel(a),
    docsCheckTop: partial ? docsCheck : null,
    checklist: !a.coverage && a.checklist && Object.keys(a.checklist).length > 0 ? clarChecklistModel(a.checklist) : null,
    cards: cardRun ? clarCardsModel(a) : null,
    table: !cardRun && a.questions_table && a.questions_table.length ? clarTableModel(a) : null,
    assumptions: a.mode === "assumptions" ? { draft: String(a.assumptions_draft || "") } : null,
    outputs: cardRun ? clarOutputsModel(a, ui) : null,
    draft: a.final_draft && !(cardRun && a._id) ? String(a.final_draft) : "",
    more: {
      docTotal,
      docs: clarDocBadgeModel(a, row, docCount, docNames, savedRun, ui),
      docsCheck: partial ? null : docsCheck,
      facts: factSheetModel(a.fact_sheet),
      instructions: a.submission_instructions ? {
        where: String(a.submission_instructions.where_to_submit || "Not specified in the tender documents"),
        how: String(a.submission_instructions.how_to_submit || "Not specified in the tender documents"),
      } : null,
      coverage: a.coverage && a.coverage.length ? coverageModel(a) : null,
      priority: clarPriorityModel(a.priority_questions),
      avoid: (a.questions_to_avoid || []).map(q => ({ question: String(q.question ?? ""), answeredIn: String(q.answered_in ?? ""),
        published: q.published_question ? String(q.published_question) : "", answer: String(q.answer ?? "") })),
      published: (pqa.pairs || []).length ? { docs: (pqa.documents || []).join(", "),
        pairs: pqa.pairs.map(p => ({ n: String(p.n), question: String(p.question ?? ""), answer: String(p.answer ?? "") })) } : null,
      noLog: !(pqa.pairs || []).length && a.pack && !(pqa.documents || []).length
        ? { hasPortal: Boolean(a.pack.portal), portal: a.pack.portal ? String(a.pack.portal.name ?? "") : "" } : null,
    },
  };
}

// The top of a clarification result: how many questions and how urgent, whether the pack was complete, when and where
// to send them, and the one-paragraph summary.
function clarOverviewModel(a) {
  const qs = (a && a.questions_table) || [];
  const by = p => qs.filter(q => String(q.priority || "Medium").toLowerCase() === p).length;
  const missing = (a.missing_documents || []).length;
  const cov = Array.isArray(a.coverage) && a.coverage.length
    ? `${a.coverage.filter(c => (c.count || c.status === "nothing to ask") && !c.waiting_for).length}/${a.coverage.length} sections covered` : "";
  const stats = [{ cls: "", strong: String(qs.length), text: ` question${qs.length === 1 ? "" : "s"}` }];
  // 29 Dec: parts of the run came back unreadable and the page did not say so
  const inc = a.incomplete || null;
  const incNote = inc ? `The AI could not finish this analysis: ${inc.parts} of ${inc.of} parts gave no complete answer, so questions may be missing. `
    + (inc.refunded ? "Your credits were returned. " : "") + "Run it again to get the full list." : "";
  if (inc) stats.push({ cls: "ws-stat--warn", text: "Incomplete: run it again" });
  if (by("critical")) stats.push({ cls: "ws-stat--critical", text: `${by("critical")} Critical` });
  if (by("high")) stats.push({ cls: "ws-stat--high", text: `${by("high")} High` });
  if (by("medium")) stats.push({ cls: "", text: `${by("medium")} Medium` });
  if (cov) stats.push({ cls: "", text: cov });
  if (missing) stats.push({ cls: "ws-stat--warn", text: `Partial: ${missing} document${missing === 1 ? "" : "s"} missing` });
  else if (a.pack_status === "complete" && !a.notice_only) stats.push({ cls: "ws-stat--ok", text: "All referenced documents read" });
  else if (a.notice_only) stats.push({ cls: "ws-stat--warn", text: "Notice only: the tender documents were not read" });
  return {
    stats,
    window: clarWindowModel(a),
    clashes: [...(incNote ? [incNote] : []), ...(a.form_clashes || []).map(String)],
    summary: a.executive_summary ? String(a.executive_summary) : "",
    packs: (a.packs || []).map(p => p.label).join(", "),
    packCount: (a.packs || []).length,
  };
}

function clarificationWindowHtml(a) {
  const m = clarWindowModel(a);
  return m ? clarWindowViewHtml(m) : "";
}
// Batch C2: the clarification deadline with a countdown, where to send questions and to whom (stage 7). `when` is a list
// of parts; {b} parts are bold.
function clarWindowModel(a) {
  const w = a && a.clarification_window;
  if (!w) return null;
  const ch = w.channel;
  // no channel: the view says where to look (CLAR_NO_CHANNEL)
  const where = !ch ? ""
    : ch.kind === "email" ? `Email ${ch.addresses.join(", ")}` : String(ch.text ?? "");
  let when;
  if (w.status === "closed") when = [{ b: `Clarification window closed on ${w.deadline}.` }, { t: " The questions are shown as assumptions for your tender." }];
  else if (w.deadline) {
    // Counted from now, not from when the run was made (a run reopened from History a week later still said "7 days
    // left"); a record without a time (older runs, hand-made ones) said "NaN hours left".
    const at = Date.parse(w.deadline_iso || "");
    const h = Number.isFinite(at) ? (at - Date.now()) / 3600000
      : (w.hours_left != null && w.hours_left !== "" ? Number(w.hours_left) : (w.days_left != null && w.days_left !== "" ? Number(w.days_left) * 24 : NaN));
    const left = !Number.isFinite(h) ? "" : h >= 48 ? `${Math.floor(h / 24)} days left` : `${Math.max(0, Math.floor(h))} hours left`;
    when = [{ t: "Send questions by " }, { b: String(w.deadline) },
      { t: `${left ? ` (${left})` : ""}${w.status === "closing" ? ": send the most important ones first" : ""}.` }];
  } else if (w.tender_deadline) {
    when = w.tender_deadline_passed
      ? [{ t: "No separate clarification deadline is stated. " }, { b: `The tender deadline (${w.tender_deadline}) has passed.` }]
      : [{ t: "No separate clarification deadline is stated. Tender deadline: " }, { b: String(w.tender_deadline) }, { t: ": send questions well before it." }];
  } else when = [{ t: "The clarification deadline is not stated in the notice or the documents." }];
  return {
    status: String(w.status ?? ""),
    when,
    where,
    noChannel: !ch,
    source: ch && ch.source ? { title: String(ch.source), short: shortSource(ch.source) } : null,
    addressee: w.addressee ? String(w.addressee) : "",
    conflict: w.deadline_conflict
      ? `⚠ The sources give different deadlines: ${w.deadlines.map(d => `${d.when} (${d.source})`).join(" and ")}. The earliest is used.` : "",
    channelConflict: Boolean(w.channel_conflict),
  };
}

// "Analysis based on 3 tender documents", or the pack's list of what was read
function clarDocBadgeModel(a, row, docCount, docNames, savedRun, ui) {
  if (a.pack) return { kind: "pack", pack: tenderPackModel(a.pack) };
  if (docCount > 0) {
    // Say which documents the user uploaded: they used to be labelled "fetched from portal" (fix plan H7).
    const uploadedNames = new Set(ui && ui.uploaded ? ui.uploaded : (state.uploadedFiles || []).map(f => f.filename));
    // a custom tender has no portal: every document is the user's, however it was opened (Colchester review F5)
    if (isCustomTender(row) || savedRun) docNames.forEach(n => uploadedNames.add(n));
    const nUploaded = docNames.filter(n => uploadedNames.has(n)).length;
    const nPortal = Math.max(0, docCount - nUploaded);
    const origin = nUploaded && nPortal ? ` (${nPortal} from the portal, ${nUploaded} uploaded by you)`
      : nUploaded ? " uploaded by you" : " fetched from the portal";
    return { kind: "docs", count: String(docCount), plural: docCount > 1, origin,
      files: docNames.map(n => ({ name: String(n ?? ""), short: shortDocName(n), uploaded: uploadedNames.has(n) })) };
  }
  return { kind: isCustomTender(row) ? "custom" : "none" };
}

/* The "Documents read" list: what was read with its page count, what was not and why, and where the pack is when it
   is not published with the notice. */
function tenderPackModel(pack) {
  const link = (url, text) => /^https?:\/\//i.test(url || "") ? { url: String(url), text: String(text) } : null;
  return {
    label: pack.label ? String(pack.label) : "",
    message: pack.message ? String(pack.message) : "",
    cutNote: pack.cut_note ? String(pack.cut_note) : "",
    links: [pack.portal ? link(pack.portal.url, `Open the ${pack.portal.name}`) : null, link(pack.notice_url, "View on Find a Tender")].filter(Boolean),
    docs: (pack.documents || []).map(d => {
      const details = [];
      if (d.pages) details.push(`${d.pages} ${d.pages === 1 ? d.unit.replace(/s$/, "") : d.unit}`);
      if (d.status === "not_read") details.push(`not read: ${d.note || "no text found"}`);
      else if (d.note) details.push(d.note);
      if (d.read_percent) details.push(`too long: first ${d.read_percent}% included`);
      return { name: String(d.name ?? ""), short: shortDocName(d.name), unread: d.status === "not_read", details: details.join(" · ") };
    }),
  };
}

// Colchester review, Block 1: what was read, and what the pack refers to that was not uploaded (an upload prompt,
// never a question to the buyer). Shown up front only when documents are missing.
function documentsCheckModel(a) {
  const read = Array.isArray(a.documents_read) ? a.documents_read : [];
  const missing = Array.isArray(a.missing_documents) ? a.missing_documents : [];
  if (!read.length && !missing.length) return null;
  return {
    read: read.map(n => ({ name: String(n ?? ""), short: shortDocName(n) })),
    missing: missing.map(d => ({ name: String(d.name ?? ""), cite: d.cited_in ? shortSource(d.cited_in) : "" })),
    held: heldModel(a),
    note: a.priority_note ? String(a.priority_note) : "",
  };
}
// 8 Dec re-test: questions a missing document normally answers (the pricing basis, dayworks, volumes when the Pricing
// Document was not uploaded) wait for it instead of going to the buyer
function heldModel(a) {
  const held = Array.isArray(a.held_for_documents) ? a.held_for_documents : [];
  if (!held.length) return null;
  const byDoc = new Map();
  held.forEach(h => { if (!byDoc.has(h.document)) byDoc.set(h.document, []); byDoc.get(h.document).push(h.question); });
  return { count: held.length, docs: [...byDoc].map(([doc, qs]) => ({ short: shortDocName(doc), questions: qs.map(q => String(q ?? "")) })) };
}

// Batch C3: what the sector packs checked, heading by heading (replaces the old checklist)
function coverageModel(a) {
  return {
    packs: (a.packs || []).map(p => String(p.label ?? "")).join(" and "),
    packCount: (a.packs || []).length,
    done: a.coverage.filter(c => (c.count || c.status === "nothing to ask") && !c.waiting_for).length,
    total: a.coverage.length,
    cells: a.coverage.map(c => {
      const cls = c.waiting_for && !c.count ? "open" : c.count ? "has" : (c.status === "nothing to ask" ? "none" : "open");
      let what = c.count ? `${c.count} question${c.count === 1 ? "" : "s"}` : (c.status === "nothing to ask" ? "Covered by the pack" : c.status === "upload the pack to check" ? "Upload the pack to check" : "No questions");
      // 8 Dec re-test: a section whose own document was not uploaded is not "covered by the pack"
      if (c.waiting_for) what = (c.count ? what + ". " : "") + `Not fully checked: upload ${shortDocName(c.waiting_for)}`;
      return { cls, title: c.waiting_for ? String(c.waiting_for) : "", letter: c.letter && /^[A-K]$/.test(c.letter) ? String(c.letter) : "",
        heading: String(c.heading ?? ""), what };
    }),
  };
}

// Batch C2: the fact sheet (stage 2). Disagreeing sources are shown side by side.
function factSheetModel(sheet) {
  if (!sheet || !Object.keys(sheet).length) return null;
  return Object.values(sheet).map(f => ({
    label: String(f.label ?? ""), conflict: Boolean(f.conflict),
    values: (f.values || []).map(v => ({ shown: String((v.shown || v.value) ?? ""), source: String(v.source ?? ""), short: shortSource(v.source) })),
  }));
}

// The old validation checklist (runs from before the sector packs)
function clarChecklistModel(checklist) {
  return Object.entries(checklist).map(([key, val]) => {
    const lower = String(val).toLowerCase();
    const tone = lower.includes("fully") || lower.includes("clear") || lower.includes("defined") || lower.includes("available") || lower.includes("specified") ? "ok"
      : lower.includes("not") || lower.includes("none") || lower.includes("missing") ? "bad" : "mid";
    return { key: String(key), val: String(val ?? ""), tone };
  });
}

function clarPriorityModel(pq) {
  if (!pq) return null;
  const list = (v) => (v && v.length ? v.map(q => String(q ?? "")) : []);
  const m = { critical: list(pq.critical), high: list(pq.high), medium: list(pq.medium) };
  return m.critical.length || m.high.length || m.medium.length ? m : null;
}

// Runs before Batch C4 (questions without refs): the questions as a table
function clarTableModel(a) {
  const qs = a.questions_table;
  return {
    assumptions: a.mode === "assumptions",
    count: qs.length,
    dropped: a.answered_check && a.answered_check.dropped ? a.answered_check.dropped : 0,
    againstDocs: Boolean(a.answered_check && a.answered_check.against_documents),
    heading: a.coverage ? "Heading" : "Category & Agent",
    rows: qs.map(q => ({
      ref: String((q.ref || q.no) ?? ""), sendFirst: Boolean(q.send_first), priority: String(q.priority || "Medium"),
      tone: ["critical", "high", "low"].includes((q.priority || "Medium").toLowerCase()) ? (q.priority || "Medium").toLowerCase() : "medium",
      category: String(q.category ?? ""), sub: q.sub_category ? String(q.sub_category) : "", agent: q.agent ? String(q.agent) : "",
      reference: String(q.reference ?? ""), contra: q.origin === "contradiction", issue: String(q.issue ?? ""), quote: q.quote ? String(q.quote) : "",
      question: String(q.question ?? ""), check: Boolean(q.check), original: String(q.original_question || ""),
      assume: a.mode === "assumptions" && q.assumption_if_unanswered ? String(q.assumption_if_unanswered) : "",
      rationale: String(q.bid_impact || q.priority_reason || ""),
    })),
    droppedList: clarDroppedModel(a),
  };
}
function clarDroppedModel(a) {
  return (a.dropped || []).map(d => ({ question: String(d.question ?? ""), reason: String(d.reason ?? "") }));
}

// Batch C4: a run with refs (P1, E1 ...) gets editable question cards
function clarCardsModel(a) {
  const groups = [];
  for (const q of a.questions_table) {
    const t = q.group_title || q.category || "Questions";
    // "A. Tender process and documents", as the email lists them (8 Dec re-test 5a)
    const g = q.group_title && /^[A-K]$/.test(String(q.group || "")) && !/^[A-K]\.\s/.test(t) ? `${q.group}. ${t}` : t;
    let last = groups[groups.length - 1];
    if (!last || last.title !== g) groups.push(last = { title: g, cards: [] });
    last.cards.push(clarCardModel(a, q));
  }
  groups.forEach(g => { g.title = String(g.title ?? ""); });
  return {
    assumptions: a.mode === "assumptions",
    count: a.questions_table.length,
    dropped: a.answered_check && a.answered_check.dropped ? a.answered_check.dropped : 0,
    againstDocs: Boolean(a.answered_check && a.answered_check.against_documents),
    closing: Boolean(a.clarification_window && a.clarification_window.status === "closing"),
    editable: Boolean(a._id),
    groups,
    droppedList: clarDroppedModel(a),
  };
}
function clarPillModel(q) {
  const s = q.status || "draft";
  const when = s === "sent" && q.sent_on ? ` ${fmtClarDate(q.sent_on)}` : s === "answered" && q.answered_on ? ` ${fmtClarDate(q.answered_on)}` : "";
  return { status: String(s), text: (CLAR_STATUS[s] || "Not sent") + when };
}
function clarCardModel(a, q) {
  return {
    ref: String(q.ref ?? ""), prio: (q.priority || "Medium").toLowerCase(), prioLabel: String(q.priority || "Medium"),
    status: String(q.status || "draft"), off: q.include === false, sendFirst: Boolean(q.send_first), contra: q.origin === "contradiction",
    question: String(q.question ?? ""), pill: clarPillModel(q),
    link: a.notice && a.notice.url ? String(a.notice.url) : "",
    reference: String(q.reference || "Tender documents"), quote: q.quote ? String(q.quote) : "", issue: q.issue ? String(q.issue) : "",
    why: String(q.why_it_matters || q.bid_impact || ""), assume: String(q.assumption_if_unanswered || ""),
    check: Boolean(q.check), original: String(q.original_question || ""),
    sent: q.sent_on ? `Sent ${fmtClarDate(q.sent_on)}${q.batch ? ` (batch ${q.batch})` : ""}` : "",
    answer: String(q.answer || ""), impact: String(q.impact || ""),
  };
}

// Steps 2 and 3: the email, the portal messages and the Excel log of the ticked questions, then the buyer's answers.
// `o` is what the email and portal panes show: the saved draft until the outputs of the run arrive (_clarOut).
function clarOutputsModel(a, ui) {
  return {
    editable: Boolean(a._id),
    logUrl: a._id ? `/api/analyses/${a._id}/clarification-log.xlsx` : "",
    tab: (ui && ui.tab) || "email",
    importMsg: (ui && ui.importMsg) || "",
    o: clarOutState(a, ui ? _clarOut : null),
  };
}
function clarOutState(a, out) {
  if (!out) return { body: String((a && a.final_draft) || ""), mailOff: false, to: "", subject: "", toOff: false, subjectOff: false, bodyOff: false,
    mailto: "#", mailtoHidden: false, counts: null, portal: null };
  const e = out.email || {};
  const none = !e.count;
  const mailOn = !e.portal_only && !none;
  const c = out.counts || {};
  return {
    body: String(e.portal_only
      ? `This tender asks for questions through ${e.channel || "the buyer's portal"}, not by email. Use the "Portal message" tab.`
      : none ? "Nothing to send: every ticked question has been sent already. Tick a question above to add it." : (e.body || "")),
    mailOff: !mailOn,
    to: String(e.to || "Not stated in the documents: add the buyer's address"),
    subject: String(e.subject || ""),
    toOff: !mailOn || !e.to, subjectOff: !mailOn, bodyOff: !mailOn,
    mailto: `mailto:${encodeURIComponent(e.to || "")}?subject=${encodeURIComponent(e.subject || "")}&body=${encodeURIComponent(e.body || "")}`,
    mailtoHidden: !mailOn,
    counts: { ticked: String(c.ticked || 0), sent: String(c.sent || 0), answered: String(c.answered || 0) },
    portal: (out.portal || []).map(m => String(m ?? "")),
  };
}

// ── the view (React draws the same: src/screens/Clarifications.tsx) ───────────────────────────────────────────────────
function clarViewHtml(m) {
  // 8 Dec UI refresh: the result first (overview, missing documents, the questions, what to send), and the working
  // (documents read, fact sheet, coverage, priorities, already answered) folded under "More details".
  const fold = (title, body, open) => body ? `<details class="ws-fold"${open ? " open" : ""}><summary>${title}</summary><div class="ws-fold__body">${body}</div></details>` : "";
  let html = "";
  if (m.checklist) html += clarChecklistHtml(m.checklist);
  if (m.cards) html += clarCardsViewHtml(m.cards);
  if (m.table) html += clarTableHtml(m.table);
  if (m.assumptions) html += clarAssumptionsOpenHtml(m.assumptions);
  if (m.outputs) html += clarOutputsViewHtml(m.outputs);
  if (m.draft) html += clarDraftHtml(m.draft);
  if (m.assumptions) html += `</details></div>`;
  const x = m.more;
  let more = "";
  more += fold(`Documents read${x.docTotal ? ` (${x.docTotal})` : ""}`, clarDocBadgeHtml(x.docs) + (x.docsCheck ? documentsCheckViewHtml(x.docsCheck) : ""));
  more += fold("Fact sheet: what the documents state", x.facts ? factSheetViewHtml(x.facts) : "");
  more += fold("How and where to send questions", x.instructions ? clarInstructionsHtml(x.instructions) : "");
  more += fold("Sections checked", x.coverage ? coverageViewHtml(x.coverage) : "");
  more += fold("Priority overview", x.priority ? clarPriorityHtml(x.priority) : "");
  more += fold("Already answered or asked", clarAvoidHtml(x.avoid) + (x.published ? clarPublishedHtml(x.published) : x.noLog ? clarNoLogHtml(x.noLog) : ""));
  return (m.deadline ? deadlineBannerViewHtml(m.deadline) : "") + clarOverviewViewHtml(m.overview)
    + (m.docsCheckTop ? documentsCheckViewHtml(m.docsCheckTop) : "") + html
    + (more ? `<div class="ws-more"><h3 class="ws-more__title">More details</h3>${more}</div>` : "");
}

function clarOverviewViewHtml(o) {
  const chips = o.stats.map(s => `<span class="ws-stat${s.cls ? " " + s.cls : ""}">${s.strong ? `<strong>${esc(s.strong)}</strong>` : ""}${esc(s.text)}</span>`).join("");
  return `<div class="ws-overview">
    <div class="ws-overview__stats">${chips}</div>
    ${o.window ? clarWindowViewHtml(o.window) : ""}
    ${o.clashes.map(t => `<p class="ws-overview__note">⚠️ ${esc(t)}</p>`).join("")}
    ${o.summary ? `<p class="ws-overview__summary">${esc(o.summary)}</p>` : ""}
    ${o.packs ? `<p class="ws-overview__meta">Checked with the ${esc(o.packs)} question pack${o.packCount > 1 ? "s" : ""}</p>` : ""}
  </div>`;
}

const CLAR_NO_CHANNEL = "Not stated in the notice or the documents: check the ITT's communications section.";
function clarWindowViewHtml(w) {
  const when = w.when.map(p => p.b != null ? `<strong>${esc(p.b)}</strong>` : esc(p.t)).join("");
  return `<div class="clar-window clar-window--${esc(w.status)}">
    <div>${when}</div>
    <div>Send to: ${w.noChannel ? CLAR_NO_CHANNEL : esc(w.where)}${w.source ? ` <span class="clar-src" title="${esc(w.source.title)}">(${esc(w.source.short)})</span>` : ""}${w.addressee ? ` · Addressed to ${esc(w.addressee)}` : ""}</div>
    ${w.conflict ? `<div class="clar-window__conflict">${esc(w.conflict)}</div>` : ""}${w.channelConflict ? `<div class="clar-window__conflict">⚠ The notice and the documents name different places to send questions: the documents' one is used.</div>` : ""}
  </div>`;
}

function clarDocBadgeHtml(d) {
  if (d.kind === "pack") return `<div class="analysis-doc-badge analysis-pack">${tenderPackViewHtml(d.pack)}</div>`;
  if (d.kind === "docs") {
    const names = d.files.map(f => `<span class="file-chip" title="${esc(f.name)}">📄 ${esc(f.short)}${f.uploaded ? " (uploaded)" : ""}</span>`).join("");
    return `<div class="analysis-doc-badge">📋 Analysis based on <strong>${esc(d.count)}</strong> tender document${d.plural ? "s" : ""}${esc(d.origin)}${names ? `:<div class="file-list" style="margin-top:6px">${names}</div>` : ""}</div>`;
  }
  if (d.kind === "custom") return `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender text was found for this custom tender — paste it or upload the documents and run again</div>`;
  return `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender documents found on portal — analysis based on tender description</div>`;
}

function tenderPackViewHtml(p) {
  const items = p.docs.map(d => `<li class="pack-doc${d.unread ? " pack-doc--unread" : ""}" title="${esc(d.name)}">${esc(d.short)}${d.details ? ` <span>— ${esc(d.details)}</span>` : ""}</li>`).join("");
  let html = p.label ? `<div class="pack-label">${esc(p.label)}</div>` : "";
  if (p.message) html += `<div class="pack-message">${esc(p.message)}</div>`;
  if (p.cutNote) html += `<div class="pack-message">${esc(p.cutNote)}</div>`;
  const links = p.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.text)}</a>`).join(" · ");
  if (links) html += `<div class="pack-links">${links}</div>`;
  if (items) html += `<div class="pack-heading">📋 Documents read</div><ul class="pack-docs">${items}</ul>`;
  return html;
}

function clarInstructionsHtml(i) {
  return `<div class="clarification-instructions">
      <h3 style="margin-top: 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 10px;">How & Where to Submit Clarification Questions</h3>
      <div class="instructions-grid">
        <div class="instruction-card">
          <div class="instruction-card__title">📬 Where to Submit</div>
          <div class="instruction-card__content">${esc(i.where)}</div>
        </div>
        <div class="instruction-card">
          <div class="instruction-card__title">🛠️ How to Submit</div>
          <div class="instruction-card__content">${esc(i.how)}</div>
        </div>
      </div>
    </div>`;
}

function documentsCheckViewHtml(d) {
  const readList = d.read.map(n => `<li title="${esc(n.name)}">📄 ${esc(n.short)}</li>`).join("");
  const missList = d.missing.map(x => `<li class="clar-docs__missing">
      <span>⚠️ <strong>${esc(x.name)}</strong>${x.cite ? ` <span class="clar-docs__cite">(referred to in ${esc(x.cite)})</span>` : ""}</span>
      <button type="button" class="btn btn--small" data-clar-upload="${esc(x.name)}">Upload</button></li>`).join("");
  const missing = d.missing.length;
  return `<div class="analysis-section clar-docs${missing ? " clar-docs--partial" : ""}">
    <h3>${missing ? `Missing documents: upload them to complete the analysis` : "Documents"}</h3>
    ${d.read.length && !missing ? `<p class="clar-docs__label">Documents read (${d.read.length})</p><ul class="clar-docs__list">${readList}</ul>` : ""}
    ${missing ? `<p class="clar-docs__label">Referenced but not uploaded (${missing})</p><ul class="clar-docs__list">${missList}</ul>
      <p class="clar-docs__note">These are referred to in the documents you uploaded. Download them from the buyer's portal and upload them here, then re-run for a complete analysis. They are not asked for in the questions below. If one is not on the portal, ask the buyer in section A.</p>` : ""}
    ${d.held ? heldViewHtml(d.held) : ""}
    ${d.note ? `<p class="clar-docs__note">${esc(d.note)}</p>` : ""}
  </div>`;
}
function heldViewHtml(h) {
  return `<details class="ws-fold clar-held"><summary>${h.count} question${h.count === 1 ? "" : "s"} held back until you read the missing documents</summary>
    ${h.docs.map(x => `<p class="clar-docs__label">${esc(x.short)} may answer:</p><ul class="clar-docs__list">${x.questions.map(q => `<li>${esc(q)}</li>`).join("")}</ul>`).join("")}
    <p class="clar-docs__note">Upload the document and re-run: anything it leaves open is then asked.</p></details>`;
}

function coverageViewHtml(c) {
  const cells = c.cells.map(x => `<div class="clar-cov clar-cov--${x.cls}"${x.title ? ` title="${esc(x.title)}"` : ""}><strong>${x.letter ? esc(x.letter) + ". " : ""}${esc(x.heading)}</strong><span>${esc(x.what)}</span></div>`).join("");
  return `<div class="analysis-section">
    <h3>What was checked <span class="clar-packs">· Sections covered ${c.done}/${c.total}</span></h3>
    ${c.packs ? `<p class="clar-packs">Checked against the ${esc(c.packs)} question pack${c.packCount > 1 ? "s" : ""}.</p>` : ""}
    <div class="clar-cov-grid">${cells}</div>
  </div>`;
}

function factSheetViewHtml(rows) {
  const body = rows.map(f => {
    const vals = f.values.map(v => `<div>${esc(v.shown)} <span class="clar-src" title="${esc(v.source)}">(${esc(v.short)})</span></div>`).join("");
    return `<tr class="${f.conflict ? "fact--conflict" : ""}"><th>${esc(f.label)}${f.conflict ? " ⚠" : ""}</th><td>${vals}</td></tr>`;
  }).join("");
  return `<div class="fact-sheet"><p class="clar-src">⚠ marks where the sources disagree</p>
    <table class="fact-sheet__table">${body}</table></div>`;
}

const CLAR_CHECK_TONE = {
  ok: ["background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0;", "🟢"],
  bad: ["background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;", "🔴"],
  mid: ["background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;", "🟡"],
};
function clarChecklistHtml(list) {
  let html = `<div class="analysis-section">
      <h3>📋 Tender Validation Checklist</h3>
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; margin-top: 8px;">`;
  for (const c of list) {
    const [badgeStyle, statusIcon] = CLAR_CHECK_TONE[c.tone];
    html += `
        <div style="padding: 8px 12px; border-radius: 6px; font-size: 11.5px; ${badgeStyle} display: flex; justify-content: space-between; align-items: center;">
          <strong style="font-weight: 700;">${esc(c.key)}</strong>
          <span style="font-size: 10.5px; font-weight: 600;">${statusIcon} ${esc(c.val)}</span>
        </div>
      `;
  }
  return html + `</div></div>`;
}

function clarDroppedHtml(list) {
  return list.length ? `<details class="clar-dropped"><summary>Not sent (${list.length}): no source in the documents, or outside this tender's sector</summary><ul>${list.map(d => `<li>${esc(d.question)} <span class="muted">(${esc(d.reason)})</span></li>`).join("")}</ul></details>` : "";
}

const CLAR_PRIO_STYLE = {
  critical: "background: #fef2f2; color: #991b1b; border: 1px solid #fca5a5;",
  high: "background: #fff7ed; color: #c2410c; border: 1px solid #ffedd5;",
  low: "background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;",
  medium: "background: #fef3c7; color: #92400e; border: 1px solid #fde68a;",
};
function clarTableHtml(t) {
  let html = `<div class="analysis-section">
      <h3>${t.assumptions ? "Questions, kept as assumptions" : "Clarification Questions"} (${t.count})</h3>
      ${t.dropped ? `<p class="clar-answered-note">${esc(t.dropped)} question${t.dropped === 1 ? " was" : "s were"} dropped because the ${t.againstDocs ? "tender pack" : "notice"} already answers ${t.dropped === 1 ? "it" : "them"}: see "Already answered in the documents" below.</p>` : ""}
      <div style="overflow-x: auto;">
        <table class="clarification-table">
          <thead>
            <tr>
              <th style="width: 40px; text-align: center;">No.</th>
              <th style="width: 85px; text-align: center;">Priority</th>
              <th style="width: 140px;">${t.heading}</th>
              <th style="width: 140px;">Reference</th>
              <th>Issue / Gap Identified</th>
              <th>Clarification Question</th>
              <th style="width: 160px;">Business Rationale / Impact</th>
            </tr>
          </thead>
          <tbody>`;
  t.rows.forEach(q => {
    const agentBadge = q.agent ? `<div style="font-size: 9px; color: #475569; font-weight: 600; margin-top: 2px;">👤 ${esc(q.agent)}</div>` : "";
    const subCat = q.sub ? `<div style="font-size: 9.5px; color: #64748b; font-style: italic;">${esc(q.sub)}</div>` : "";
    html += `<tr>
        <td style="font-weight: 700; text-align: center;">${esc(q.ref)}${q.sendFirst ? `<div class="clar-send-first" title="One of the ten that matter most">Send first</div>` : ""}</td>
        <td style="text-align: center;">
          <span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:800;text-transform:uppercase;${CLAR_PRIO_STYLE[q.tone]}">${esc(q.priority)}</span>
        </td>
        <td>
          <span class="category-badge">${esc(q.category)}</span>
          ${subCat}
          ${agentBadge}
        </td>
        <td style="font-style: italic; color: #475569;">${esc(q.reference)}</td>
        <td>${q.contra ? `<span class="clar-contra">Contradiction</span> ` : ""}${esc(q.issue)}${q.quote ? `<div class="clar-quote">“${esc(q.quote)}”</div>` : ""}</td>
        <td style="font-weight: 600; color: #1e3a8a;">${esc(q.question)}${q.check ? `<div class="clar-check" title="${esc(q.original)}">Reworded: the pack partly answers this</div>` : ""}${q.assume ? `<div class="clar-assume">Assumption: ${esc(q.assume)}</div>` : ""}</td>
        <td style="font-size: 11px; color: #334155;">${esc(q.rationale)}</td>
      </tr>`;
  });
  return html + `</tbody>
        </table>
      </div>
      ${clarDroppedHtml(t.droppedList)}
    </div>`;
}

function clarPriorityHtml(p) {
  let html = `<div class="analysis-section">
        <h3>Priority Questions Overview</h3>
        <div class="priority-list">`;
  p.critical.forEach(q => {
    html += `<div class="priority-item priority-item--critical">
            <span class="risk-badge risk-badge--high" style="margin-top: 0;">Critical</span>
            <div style="font-weight: 600; color: #991b1b; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
  });
  p.high.forEach(q => {
    html += `<div class="priority-item priority-item--high">
            <span class="risk-badge risk-badge--medium" style="margin-top: 0;">High</span>
            <div style="font-weight: 600; color: #9a3412; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
  });
  p.medium.forEach(q => {
    html += `<div class="priority-item priority-item--medium">
            <span class="risk-badge risk-badge--low" style="margin-top: 0; background: #e2e8f0; color: #475569;">Medium</span>
            <div style="font-weight: 600; color: #44403c; font-size: 12px; line-height: 1.4;">${esc(q)}</div>
          </div>`;
  });
  return html + `</div></div>`;
}

function clarAvoidHtml(list) {
  if (!list.length) return "";
  let html = `<div class="analysis-section">
      <h3>Questions to avoid (already answered) (${list.length}): not sent</h3>
      <div class="avoid-box">`;
  list.forEach(q => {
    html += `<div class="avoid-item">
        <div style="font-weight: 600; color: #64748b; text-decoration: line-through; font-size: 12px;">${esc(q.question)}</div>
        <div style="font-size: 11px; margin-top: 6px; color: #0f766e; background: #f0fdfa; border: 1px solid #ccfbf1; padding: 6px 10px; border-radius: 6px; line-height: 1.4;">
          <strong>Answered in:</strong> ${esc(q.answeredIn)}<br>
          ${q.published ? `<strong>Asked by another bidder:</strong> ${esc(q.published)}<br>` : ""}
          <strong>Answer:</strong> ${esc(q.answer)}
        </div>
      </div>`;
  });
  return html + `</div></div>`;
}

// The buyer's published clarification log: what other bidders have already asked, and the answers
function clarPublishedHtml(p) {
  return `<details class="analysis-section published-qa"><summary><h3 style="display:inline">Already asked by other bidders (${p.pairs.length})</h3>
      <span class="clar-src">from ${esc(p.docs)}: not asked again; the answers are used</span></summary>
      <div class="avoid-box">${p.pairs.map(x => `<div class="avoid-item">
        <div style="font-weight:600;font-size:12px">Q${esc(x.n)}. ${esc(x.question)}</div>
        <div style="font-size:12px;margin-top:4px;color:#334155"><strong>Answer:</strong> ${esc(x.answer)}</div></div>`).join("")}</div></details>`;
}
function clarNoLogHtml(n) {
  return `<div class="analysis-doc-badge analysis-doc-badge--none">ℹ️ No published clarification log was found${n.hasPortal ? ` on Find a Tender. Questions other bidders asked are usually in the ${esc(n.portal)} message area: download them and add them here` : ". If the buyer has published answers to other bidders' questions, upload or paste the log"} so they are not asked again.</div>`;
}

// The window has closed: the assumptions for the tender come first; the email stays one click away (closed by clarViewHtml)
function clarAssumptionsOpenHtml(s) {
  return `<div class="analysis-section">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <h3 style="margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted);">Tender assumptions</h3>
        <button type="button" id="btnCopyAssumptions" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy assumptions</button>
      </div>
      ${s.draft ? `<div class="draft-box" id="assumptionsBox">${esc(s.draft)}</div>`
        : `<p class="clar-answered-note">No assumptions could be written for this run. Run the analysis again to get them.</p>`}
      <details class="clar-email-anyway"><summary>Show the clarification email anyway</summary>`;
}

// Final Recommended Clarification Document (Draft Letter)
function clarDraftHtml(text) {
  return `<div class="analysis-section">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <h3 style="margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted);">Final Recommended Clarification Document</h3>
        <div style="display: flex; gap: 8px;">
          <button id="btnCopyQuestionnaire" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📋 Copy Draft</button>
          <button id="btnDownloadQuestionnaire" class="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;">📥 Download (.docx)</button>
        </div>
      </div>
      <div class="draft-box" id="draftBox">${esc(text)}</div>
    </div>`;
}

function clarCardViewHtml(c, editable) {
  const ed = editable ? "" : "disabled";
  const link = c.link ? ` <a href="${esc(c.link)}" target="_blank" rel="noopener">Open the notice and documents ↗</a>` : "";
  return `<details class="clar-card clar-card--${esc(c.status)}${c.off ? " clar-card--off" : ""}" data-ref="${esc(c.ref)}">
    <summary>
      <input type="checkbox" class="clar-inc" data-ref="${esc(c.ref)}" ${c.off ? "" : "checked"} ${ed} title="Include in the email and the log" aria-label="Include ${esc(c.ref)}" />
      <strong class="clar-card__ref">${esc(c.ref)}</strong>
      <span class="clar-prio clar-prio--${esc(c.prio)}" title="How much the answer affects your bid">${esc(c.prioLabel)}</span>
      ${c.sendFirst ? `<span class="clar-send-first" title="One of the most important questions: send it even if time is short">Send first</span>` : ""}
      ${c.contra ? `<span class="clar-contra">Contradiction</span>` : ""}
      <span class="clar-card__q">${esc(c.question)}</span>
      ${clarPillViewHtml(c.pill)}
      <span class="clar-card__chev" aria-hidden="true">▾</span>
    </summary>
    <div class="clar-card__body">
      <div class="clar-card__why">
        <div class="clar-card__h">Why we ask this</div>
        <div class="clar-card__src">📄 ${esc(c.reference)}${link}</div>
        ${c.quote ? `<blockquote class="clar-card__quote">“${esc(c.quote)}”</blockquote>` : ""}
        ${c.issue ? `<div><strong>The gap:</strong> ${esc(c.issue)}</div>` : ""}
        ${c.why ? `<div><strong>Why it matters:</strong> ${esc(c.why)}</div>` : ""}
        ${c.assume ? `<div><strong>If the buyer does not answer, we assume:</strong> ${esc(c.assume)}</div>` : ""}
        ${c.check ? `<div class="clar-check" title="${esc(c.original)}">Reworded: the documents partly answer this</div>` : ""}
      </div>
      <label class="clar-card__label"><span>The question sent to the buyer <span class="muted">(you can edit it)</span></span>
        <textarea class="clar-edit" data-ref="${esc(c.ref)}" rows="3" ${ed}>${esc(c.question)}</textarea></label>
      <div class="clar-card__track">
        <label>Status
          <select class="clar-status-sel" data-ref="${esc(c.ref)}" ${ed}>
            ${Object.entries(CLAR_STATUS).map(([k, v]) => `<option value="${k}" ${c.status === k ? "selected" : ""}>${v}</option>`).join("")}
          </select></label>
        <span class="muted clar-card__sent">${esc(c.sent)}</span>
      </div>
      <label class="clar-card__label"><span>Buyer's answer <span class="muted">(paste it when it arrives: the question becomes Answered and the answer is used in the Bid response)</span></span>
        <textarea class="clar-answer" data-ref="${esc(c.ref)}" rows="2" ${ed} placeholder="Paste the buyer's answer">${esc(c.answer)}</textarea></label>
      <label class="clar-card__label"><span>What this changes in our bid <span class="muted">(optional)</span></span>
        <input type="text" class="clar-impact" data-ref="${esc(c.ref)}" value="${esc(c.impact)}" ${ed} placeholder="e.g. price 140 properties, not 120" /></label>
    </div>
  </details>`;
}
function clarPillViewHtml(p) {
  return `<span class="clar-status clar-status--${esc(p.status)}">${esc(p.text)}</span>`;
}
function clarStatusPill(q) {
  return clarPillViewHtml(clarPillModel(q));
}

function clarCardsViewHtml(m) {
  const dis = m.editable ? "" : "disabled";
  return `<div class="analysis-section clar-cards" id="clarCards">
    <h3 class="clar-step"><span class="clar-step__n">1</span> ${m.assumptions ? "Questions, kept as assumptions" : "Check the questions"} <span class="clar-step__count">${m.count}</span></h3>
    <p class="clar-step__help">These are the points the tender documents leave unclear. <strong>Tick</strong> the ones to send. <strong>Click a question</strong> to see why it is asked, change the wording, or add the buyer's answer later.</p>
    <p class="clar-legend"><span class="clar-prio clar-prio--critical">Critical</span> <span class="clar-prio clar-prio--high">High</span> <span class="clar-prio clar-prio--medium">Medium</span> how much the answer affects your bid · <span class="clar-send-first">Send first</span> the most important ones</p>
    ${m.dropped ? `<p class="clar-answered-note">${esc(m.dropped)} question${m.dropped === 1 ? " was" : "s were"} left out because the ${m.againstDocs ? "tender documents" : "notice"} already answer${m.dropped === 1 ? "s" : ""} ${m.dropped === 1 ? "it" : "them"}: see "Already answered or asked" under More details.</p>` : ""}
    ${m.closing ? `<p class="clar-answered-note">Less than 48 hours left: only the "Send first" questions are ticked.</p>` : ""}
    ${m.editable ? "" : `<p class="clar-answered-note">This run was not saved, so the cards cannot be edited. Run the analysis again to track the questions.</p>`}
    <div class="clar-cards__bar">
      <button type="button" class="btn btn--small" data-clar-all="all" ${dis}>☑ Tick all</button>
      <button type="button" class="btn btn--small" data-clar-all="first" ${dis}>Tick "Send first" only</button>
      <button type="button" class="btn btn--small" data-clar-expand="1">Open all</button>
    </div>
    ${m.groups.map(g => `<div class="clar-group"><h4>${esc(g.title)}</h4>${g.cards.map(c => clarCardViewHtml(c, m.editable)).join("")}</div>`).join("")}
    ${clarDroppedHtml(m.droppedList)}
  </div>`;
}

function clarCountsHtml(c) {
  return [
    `<span class="clar-count clar-count--todo"><strong>${esc(c.ticked)}</strong> to send</span>`,
    `<span class="clar-count"><strong>${esc(c.sent)}</strong> sent</span>`,
    `<span class="clar-count clar-count--ok"><strong>${esc(c.answered)}</strong> answered</span>`,
  ].join("");
}
function clarPortalHtml(list) {
  return list.length ? list.map((m, i) => `<div class="clar-portal-msg">
      <div class="clar-out__actions"><strong>Message ${i + 1} of ${list.length}</strong> <span class="muted">${m.length} characters</span>
      <button type="button" class="btn btn--small" data-clar-copy-portal="${i}">📋 Copy message ${i + 1}</button></div>
      <div class="draft-box">${esc(m)}</div></div>`).join("") : `<p class="muted">Nothing to send: every ticked question has been sent already.</p>`;
}

function clarOutputsViewHtml(m) {
  const dis = m.editable ? "" : "disabled";
  const o = m.o;
  const tab = (k) => m.tab === k ? " is-active" : "";
  const pane = (k) => m.tab === k ? "" : " hidden";
  const off = (b) => b ? " disabled" : "";
  return `<div class="analysis-section clar-out" id="clarOutputs">
    <h3 class="clar-step"><span class="clar-step__n">2</span> Send the questions to the buyer</h3>
    <p class="clar-step__help">Use the way the tender asks for questions: by email, or as a message on the buyer's portal. Only the <strong>ticked</strong> questions that have <strong>not been sent yet</strong> are included.</p>
    <p class="clar-out__counts" id="clarOutCounts">${o.counts ? clarCountsHtml(o.counts) : ""}</p>
    <div class="clar-out__tabs" role="tablist">
      <button type="button" class="clar-out__tab${tab("email")}" role="tab" data-clar-tab="email">✉️ By email</button>
      <button type="button" class="clar-out__tab${tab("portal")}" role="tab" data-clar-tab="portal">🌐 Portal message</button>
      <button type="button" class="clar-out__tab${tab("log")}" role="tab" data-clar-tab="log">📊 Excel log</button>
    </div>
    <div class="clar-out__pane${pane("email")}" data-clar-pane="email">
      <ol class="clar-out__how">
        <li>Click <strong>Open in email app</strong>, or copy the address, subject and message into a new email.</li>
        <li>Send it, then click <strong>Mark as sent</strong> so the same questions are not sent twice.</li>
      </ol>
      <div class="clar-mail${o.mailOff ? " clar-mail--off" : ""}" id="clarMail">
        <div class="clar-mail__row"><span class="clar-mail__label">To</span><span class="clar-mail__val" id="clarMailTo">${esc(o.to)}</span>
          <button type="button" class="btn btn--small" data-clar-copy="to"${off(o.toOff)}>📋 Copy</button></div>
        <div class="clar-mail__row"><span class="clar-mail__label">Subject</span><span class="clar-mail__val" id="clarMailSubject">${esc(o.subject)}</span>
          <button type="button" class="btn btn--small" data-clar-copy="subject"${off(o.subjectOff)}>📋 Copy</button></div>
        <div class="clar-mail__row clar-mail__row--body"><span class="clar-mail__label">Message</span>
          <button type="button" class="btn btn--small" id="btnClarCopyEmail" data-clar-copy="body"${off(o.bodyOff)}>📋 Copy message</button></div>
        <div class="draft-box clar-mail__body" id="clarEmailBox">${esc(o.body)}</div>
      </div>
      <div class="clar-out__actions">
        <a class="btn btn--small btn--primary${o.mailtoHidden ? " hidden" : ""}" id="btnClarMailto" href="${esc(o.mailto)}" target="_blank" rel="noopener">✉️ Open in email app</a>
        <button type="button" class="btn btn--small" id="btnClarMarkSent" ${dis}>✔ Mark as sent</button>
      </div>
    </div>
    <div class="clar-out__pane${pane("portal")}" data-clar-pane="portal">
      <ol class="clar-out__how">
        <li>Open the tender on the buyer's portal and find its messages or clarifications area.</li>
        <li>Copy each message below and paste it in. Long lists are split to fit the portal; the question numbers stay the same.</li>
        <li>Then click <strong>Mark as sent</strong>.</li>
      </ol>
      <div class="clar-out__actions"><label>Characters allowed per portal message <input type="number" id="clarPortalLimit" min="300" step="100" value="2000" /></label>
        <button type="button" class="btn btn--small" data-clar-mark-sent ${dis}>✔ Mark as sent</button></div>
      <div id="clarPortalBox">${o.portal ? clarPortalHtml(o.portal) : ""}</div>
    </div>
    <div class="clar-out__pane${pane("log")}" data-clar-pane="log">
      <p class="clar-step__help">A spreadsheet of the ticked questions, to share with your bid team and keep track. It has the question details filled in, and empty columns for the buyer's answer, the date answered and the impact on your bid.</p>
      ${m.logUrl ? `<a class="btn btn--small btn--primary" href="${esc(m.logUrl)}">📥 Download Excel log</a>` : `<p class="muted">Run the analysis again to download the log.</p>`}
    </div>
  </div>
  <div class="analysis-section clar-out" id="clarAnswersStep">
    <h3 class="clar-step"><span class="clar-step__n">3</span> Add the buyer's answers</h3>
    <p class="clar-step__help">When the buyer replies, add the answers here. They are matched to your questions, which change to <strong>Answered</strong>, and are used when the Bid response is written.</p>
    <div class="clar-answers-ways">
      <div><strong>One answer at a time</strong><p>Open a question above and paste the answer into "Buyer's answer".</p></div>
      <div><strong>The buyer's whole log</strong><p>Upload the clarification log the buyer published (Excel, CSV, PDF or Word).</p>
        <input type="file" id="clarImportFile" accept=".xlsx,.xlsm,.csv,.pdf,.docx,.txt" ${dis} /></div>
    </div>
    <div id="clarImportResult" class="clar-packs">${esc(m.importMsg)}</div>
  </div>`;
}
