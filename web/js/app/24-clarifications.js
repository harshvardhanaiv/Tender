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

function clarStatusPill(q) {
  const s = q.status || "draft";
  const when = s === "sent" && q.sent_on ? ` ${fmtClarDate(q.sent_on)}` : s === "answered" && q.answered_on ? ` ${fmtClarDate(q.answered_on)}` : "";
  return `<span class="clar-status clar-status--${esc(s)}">${CLAR_STATUS[s] || "Not sent"}${esc(when)}</span>`;
}

function clarCardHtml(a, q) {
  const p = (q.priority || "Medium").toLowerCase();
  const ed = a._id ? "" : "disabled";
  const link = a.notice && a.notice.url ? ` <a href="${esc(a.notice.url)}" target="_blank" rel="noopener">Open the notice and documents ↗</a>` : "";
  return `<details class="clar-card clar-card--${esc(q.status || "draft")}${q.include === false ? " clar-card--off" : ""}" data-ref="${esc(q.ref)}">
    <summary>
      <input type="checkbox" class="clar-inc" data-ref="${esc(q.ref)}" ${q.include === false ? "" : "checked"} ${ed} title="Include in the email and the log" aria-label="Include ${esc(q.ref)}" />
      <strong class="clar-card__ref">${esc(q.ref)}</strong>
      <span class="clar-prio clar-prio--${esc(p)}" title="How much the answer affects your bid">${esc(q.priority || "Medium")}</span>
      ${q.send_first ? `<span class="clar-send-first" title="One of the most important questions: send it even if time is short">Send first</span>` : ""}
      ${q.origin === "contradiction" ? `<span class="clar-contra">Contradiction</span>` : ""}
      <span class="clar-card__q">${esc(q.question)}</span>
      ${clarStatusPill(q)}
      <span class="clar-card__chev" aria-hidden="true">▾</span>
    </summary>
    <div class="clar-card__body">
      <div class="clar-card__why">
        <div class="clar-card__h">Why we ask this</div>
        <div class="clar-card__src">📄 ${esc(q.reference || "Tender documents")}${link}</div>
        ${q.quote ? `<blockquote class="clar-card__quote">“${esc(q.quote)}”</blockquote>` : ""}
        ${q.issue ? `<div><strong>The gap:</strong> ${esc(q.issue)}</div>` : ""}
        ${q.why_it_matters || q.bid_impact ? `<div><strong>Why it matters:</strong> ${esc(q.why_it_matters || q.bid_impact)}</div>` : ""}
        ${q.assumption_if_unanswered ? `<div><strong>If the buyer does not answer, we assume:</strong> ${esc(q.assumption_if_unanswered)}</div>` : ""}
        ${q.check ? `<div class="clar-check" title="${esc(q.original_question || "")}">Reworded: the documents partly answer this</div>` : ""}
      </div>
      <label class="clar-card__label"><span>The question sent to the buyer <span class="muted">(you can edit it)</span></span>
        <textarea class="clar-edit" data-ref="${esc(q.ref)}" rows="3" ${ed}>${esc(q.question)}</textarea></label>
      <div class="clar-card__track">
        <label>Status
          <select class="clar-status-sel" data-ref="${esc(q.ref)}" ${ed}>
            ${Object.entries(CLAR_STATUS).map(([k, v]) => `<option value="${k}" ${(q.status || "draft") === k ? "selected" : ""}>${v}</option>`).join("")}
          </select></label>
        <span class="muted clar-card__sent">${q.sent_on ? `Sent ${esc(fmtClarDate(q.sent_on))}${q.batch ? ` (batch ${esc(q.batch)})` : ""}` : ""}</span>
      </div>
      <label class="clar-card__label"><span>Buyer's answer <span class="muted">(paste it when it arrives: the question becomes Answered and the answer is used in the Bid response)</span></span>
        <textarea class="clar-answer" data-ref="${esc(q.ref)}" rows="2" ${ed} placeholder="Paste the buyer's answer">${esc(q.answer || "")}</textarea></label>
      <label class="clar-card__label"><span>What this changes in our bid <span class="muted">(optional)</span></span>
        <input type="text" class="clar-impact" data-ref="${esc(q.ref)}" value="${esc(q.impact || "")}" ${ed} placeholder="e.g. price 140 properties, not 120" /></label>
    </div>
  </details>`;
}

function clarCardsHtml(a) {
  const qs = a.questions_table;
  const groups = [];
  for (const q of qs) {
    const t = q.group_title || q.category || "Questions";
    // "A. Tender process and documents", as the email lists them (8 Dec re-test 5a)
    const g = q.group_title && /^[A-K]$/.test(String(q.group || "")) && !/^[A-K]\.\s/.test(t) ? `${q.group}. ${t}` : t;
    let last = groups[groups.length - 1];
    if (!last || last.title !== g) groups.push(last = { title: g, items: [] });
    last.items.push(q);
  }
  const closing = a.clarification_window && a.clarification_window.status === "closing";
  const dis = a._id ? "" : "disabled";
  return `<div class="analysis-section clar-cards" id="clarCards">
    <h3 class="clar-step"><span class="clar-step__n">1</span> ${a.mode === "assumptions" ? "Questions, kept as assumptions" : "Check the questions"} <span class="clar-step__count">${qs.length}</span></h3>
    <p class="clar-step__help">These are the points the tender documents leave unclear. <strong>Tick</strong> the ones to send. <strong>Click a question</strong> to see why it is asked, change the wording, or add the buyer's answer later.</p>
    <p class="clar-legend"><span class="clar-prio clar-prio--critical">Critical</span> <span class="clar-prio clar-prio--high">High</span> <span class="clar-prio clar-prio--medium">Medium</span> how much the answer affects your bid · <span class="clar-send-first">Send first</span> the most important ones</p>
    ${a.answered_check && a.answered_check.dropped ? `<p class="clar-answered-note">${a.answered_check.dropped} question${a.answered_check.dropped === 1 ? " was" : "s were"} left out because the ${a.answered_check.against_documents ? "tender documents" : "notice"} already answer${a.answered_check.dropped === 1 ? "s" : ""} ${a.answered_check.dropped === 1 ? "it" : "them"}: see "Already answered or asked" under More details.</p>` : ""}
    ${closing ? `<p class="clar-answered-note">Less than 48 hours left: only the "Send first" questions are ticked.</p>` : ""}
    ${a._id ? "" : `<p class="clar-answered-note">This run was not saved, so the cards cannot be edited. Run the analysis again to track the questions.</p>`}
    <div class="clar-cards__bar">
      <button type="button" class="btn btn--small" data-clar-all="all" ${dis}>☑ Tick all</button>
      <button type="button" class="btn btn--small" data-clar-all="first" ${dis}>Tick "Send first" only</button>
      <button type="button" class="btn btn--small" data-clar-expand="1">Open all</button>
    </div>
    ${groups.map(g => `<div class="clar-group"><h4>${esc(g.title)}</h4>${g.items.map(q => clarCardHtml(a, q)).join("")}</div>`).join("")}
    ${a.dropped && a.dropped.length ? `<details class="clar-dropped"><summary>Not sent (${a.dropped.length}): no source in the documents, or outside this tender's sector</summary><ul>${a.dropped.map(d => `<li>${esc(d.question)} <span class="muted">(${esc(d.reason)})</span></li>`).join("")}</ul></details>` : ""}
  </div>`;
}

function clarOutputsHtml(a) {
  const dis = a._id ? "" : "disabled";
  return `<div class="analysis-section clar-out" id="clarOutputs">
    <h3 class="clar-step"><span class="clar-step__n">2</span> Send the questions to the buyer</h3>
    <p class="clar-step__help">Use the way the tender asks for questions: by email, or as a message on the buyer's portal. Only the <strong>ticked</strong> questions that have <strong>not been sent yet</strong> are included.</p>
    <p class="clar-out__counts" id="clarOutCounts"></p>
    <div class="clar-out__tabs" role="tablist">
      <button type="button" class="clar-out__tab is-active" role="tab" data-clar-tab="email">✉️ By email</button>
      <button type="button" class="clar-out__tab" role="tab" data-clar-tab="portal">🌐 Portal message</button>
      <button type="button" class="clar-out__tab" role="tab" data-clar-tab="log">📊 Excel log</button>
    </div>
    <div class="clar-out__pane" data-clar-pane="email">
      <ol class="clar-out__how">
        <li>Click <strong>Open in email app</strong>, or copy the address, subject and message into a new email.</li>
        <li>Send it, then click <strong>Mark as sent</strong> so the same questions are not sent twice.</li>
      </ol>
      <div class="clar-mail" id="clarMail">
        <div class="clar-mail__row"><span class="clar-mail__label">To</span><span class="clar-mail__val" id="clarMailTo"></span>
          <button type="button" class="btn btn--small" data-clar-copy="to">📋 Copy</button></div>
        <div class="clar-mail__row"><span class="clar-mail__label">Subject</span><span class="clar-mail__val" id="clarMailSubject"></span>
          <button type="button" class="btn btn--small" data-clar-copy="subject">📋 Copy</button></div>
        <div class="clar-mail__row clar-mail__row--body"><span class="clar-mail__label">Message</span>
          <button type="button" class="btn btn--small" id="btnClarCopyEmail" data-clar-copy="body">📋 Copy message</button></div>
        <div class="draft-box clar-mail__body" id="clarEmailBox">${esc(a.final_draft || "")}</div>
      </div>
      <div class="clar-out__actions">
        <a class="btn btn--small btn--primary" id="btnClarMailto" href="#" target="_blank" rel="noopener">✉️ Open in email app</a>
        <button type="button" class="btn btn--small" id="btnClarMarkSent" ${dis}>✔ Mark as sent</button>
      </div>
    </div>
    <div class="clar-out__pane hidden" data-clar-pane="portal">
      <ol class="clar-out__how">
        <li>Open the tender on the buyer's portal and find its messages or clarifications area.</li>
        <li>Copy each message below and paste it in. Long lists are split to fit the portal; the question numbers stay the same.</li>
        <li>Then click <strong>Mark as sent</strong>.</li>
      </ol>
      <div class="clar-out__actions"><label>Characters allowed per portal message <input type="number" id="clarPortalLimit" min="300" step="100" value="2000" /></label>
        <button type="button" class="btn btn--small" data-clar-mark-sent ${dis}>✔ Mark as sent</button></div>
      <div id="clarPortalBox"></div>
    </div>
    <div class="clar-out__pane hidden" data-clar-pane="log">
      <p class="clar-step__help">A spreadsheet of the ticked questions, to share with your bid team and keep track. It has the question details filled in, and empty columns for the buyer's answer, the date answered and the impact on your bid.</p>
      ${a._id ? `<a class="btn btn--small btn--primary" href="/api/analyses/${a._id}/clarification-log.xlsx">📥 Download Excel log</a>` : `<p class="muted">Run the analysis again to download the log.</p>`}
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
    <div id="clarImportResult" class="clar-packs"></div>
  </div>`;
}

let _clarOut = null;

function renderClarOutputs(out) {
  _clarOut = out;
  const box = $("clarEmailBox");
  if (!box) return;
  const e = out.email || {};
  const none = !e.count;
  box.textContent = e.portal_only
    ? `This tender asks for questions through ${e.channel || "the buyer's portal"}, not by email. Use the "Portal message" tab.`
    : none ? "Nothing to send: every ticked question has been sent already. Tick a question above to add it." : (e.body || "");
  const mailOn = !e.portal_only && !none;
  $("clarMail")?.classList.toggle("clar-mail--off", !mailOn);
  const to = $("clarMailTo");
  if (to) to.textContent = e.to || "Not stated in the documents: add the buyer's address";
  const subj = $("clarMailSubject");
  if (subj) subj.textContent = e.subject || "";
  document.querySelectorAll('#clarMail [data-clar-copy]').forEach(b => { b.disabled = !mailOn || (b.dataset.clarCopy === "to" && !e.to); });
  const mail = $("btnClarMailto");
  if (mail) {
    mail.classList.toggle("hidden", !mailOn);
    mail.href = `mailto:${encodeURIComponent(e.to || "")}?subject=${encodeURIComponent(e.subject || "")}&body=${encodeURIComponent(e.body || "")}`;
  }
  const c = out.counts || {};
  const counts = $("clarOutCounts");
  if (counts) counts.innerHTML = [
    `<span class="clar-count clar-count--todo"><strong>${c.ticked || 0}</strong> to send</span>`,
    `<span class="clar-count"><strong>${c.sent || 0}</strong> sent</span>`,
    `<span class="clar-count clar-count--ok"><strong>${c.answered || 0}</strong> answered</span>`,
  ].join("");
  const portal = $("clarPortalBox");
  if (portal) {
    portal.innerHTML = (out.portal || []).length ? out.portal.map((m, i) => `<div class="clar-portal-msg">
      <div class="clar-out__actions"><strong>Message ${i + 1} of ${out.portal.length}</strong> <span class="muted">${m.length} characters</span>
      <button type="button" class="btn btn--small" data-clar-copy-portal="${i}">📋 Copy message ${i + 1}</button></div>
      <div class="draft-box">${esc(m)}</div></div>`).join("") : `<p class="muted">Nothing to send: every ticked question has been sent already.</p>`;
  }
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
    if (out) out.textContent = "Reading the buyer's log…";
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
      if (!r.ok) { if (out) out.textContent = r.error || "The log could not be read."; return; }
      clarRefreshCards(a, r.questions_table);
      renderClarOutputs(r);
      if (out) out.textContent = r.matched.length
        ? `${r.found} answer${r.found === 1 ? "" : "s"} found; ${r.matched.length} matched to your questions (${r.matched.map(m => m.ref).join(", ")}). Check them in the cards.`
        : `${r.found} answer${r.found === 1 ? "" : "s"} found, none matching your questions. You can paste answers into the cards instead.`;
    } catch (err) {
      if (out) out.textContent = "The log could not be read. Try another format, or paste the answers into the cards.";
    }
  }
});

document.addEventListener("input", e => {
  const t = e.target;
  if (!(t instanceof Element) || !t.matches("#clarCards .clar-edit") || !t.value.trim()) return;
  const one = t.closest(".clar-card")?.querySelector(".clar-card__q");
  if (one) one.textContent = t.value;
  clarSendLater(t.dataset.ref, "question", t.value);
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

function documentsCheckHtml(a) {
  const read = Array.isArray(a.documents_read) ? a.documents_read : [];
  const missing = Array.isArray(a.missing_documents) ? a.missing_documents : [];
  if (!read.length && !missing.length) return "";
  const readList = read.map(n => `<li title="${esc(n)}">📄 ${esc(shortDocName(n))}</li>`).join("");
  const missList = missing.map(d => `<li class="clar-docs__missing">
      <span>⚠️ <strong>${esc(d.name)}</strong>${d.cited_in ? ` <span class="clar-docs__cite">(referred to in ${esc(shortSource(d.cited_in))})</span>` : ""}</span>
      <button type="button" class="btn btn--small" data-clar-upload="${esc(d.name)}">Upload</button></li>`).join("");
  return `<div class="analysis-section clar-docs${missing.length ? " clar-docs--partial" : ""}">
    <h3>${missing.length ? `Missing documents: upload them to complete the analysis` : "Documents"}</h3>
    ${read.length && !missing.length ? `<p class="clar-docs__label">Documents read (${read.length})</p><ul class="clar-docs__list">${readList}</ul>` : ""}
    ${missing.length ? `<p class="clar-docs__label">Referenced but not uploaded (${missing.length})</p><ul class="clar-docs__list">${missList}</ul>
      <p class="clar-docs__note">These are referred to in the documents you uploaded. Download them from the buyer's portal and upload them here, then re-run for a complete analysis. They are not asked for in the questions below. If one is not on the portal, ask the buyer in section A.</p>` : ""}
    ${heldHtml(a)}
    ${a.priority_note ? `<p class="clar-docs__note">${esc(a.priority_note)}</p>` : ""}
  </div>`;
}
// 8 Dec re-test: questions a missing document normally answers (the pricing basis, dayworks, volumes when the Pricing
// Document was not uploaded) wait for it instead of going to the buyer
function heldHtml(a) {
  const held = Array.isArray(a.held_for_documents) ? a.held_for_documents : [];
  if (!held.length) return "";
  const byDoc = new Map();
  held.forEach(h => { if (!byDoc.has(h.document)) byDoc.set(h.document, []); byDoc.get(h.document).push(h.question); });
  return `<details class="ws-fold clar-held"><summary>${held.length} question${held.length === 1 ? "" : "s"} held back until you read the missing documents</summary>
    ${[...byDoc].map(([doc, qs]) => `<p class="clar-docs__label">${esc(shortDocName(doc))} may answer:</p><ul class="clar-docs__list">${qs.map(q => `<li>${esc(q)}</li>`).join("")}</ul>`).join("")}
    <p class="clar-docs__note">Upload the document and re-run: anything it leaves open is then asked.</p></details>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-clar-upload]");
  if (!b) return;
  const input = $("tenderFiles");
  if (input) { input.scrollIntoView({ block: "center" }); input.click(); }
});

// Batch C2: the clarification deadline with a countdown, where to send questions and to whom (stage 7)
function coverageHtml(a) {
  const packs = (a.packs || []).map(p => esc(p.label)).join(" and ");
  const cells = a.coverage.map(c => {
    const cls = c.waiting_for && !c.count ? "open" : c.count ? "has" : (c.status === "nothing to ask" ? "none" : "open");
    let what = c.count ? `${c.count} question${c.count === 1 ? "" : "s"}` : (c.status === "nothing to ask" ? "Covered by the pack" : c.status === "upload the pack to check" ? "Upload the pack to check" : "No questions");
    // 8 Dec re-test: a section whose own document was not uploaded is not "covered by the pack"
    if (c.waiting_for) what = (c.count ? what + ". " : "") + `Not fully checked: upload ${shortDocName(c.waiting_for)}`;
    return `<div class="clar-cov clar-cov--${cls}"${c.waiting_for ? ` title="${esc(c.waiting_for)}"` : ""}><strong>${c.letter && /^[A-K]$/.test(c.letter) ? esc(c.letter) + ". " : ""}${esc(c.heading)}</strong><span>${esc(what)}</span></div>`;
  }).join("");
  const done = a.coverage.filter(c => (c.count || c.status === "nothing to ask") && !c.waiting_for).length;
  return `<div class="analysis-section">
    <h3>What was checked <span class="clar-packs">· Sections covered ${done}/${a.coverage.length}</span></h3>
    ${packs ? `<p class="clar-packs">Checked against the ${packs} question pack${(a.packs || []).length > 1 ? "s" : ""}.</p>` : ""}
    <div class="clar-cov-grid">${cells}</div>
  </div>`;
}

function clarificationWindowHtml(a) {
  const w = a && a.clarification_window;
  if (!w) return "";
  const ch = w.channel;
  const where = !ch ? "Not stated in the notice or the documents: check the ITT's communications section."
    : ch.kind === "email" ? `Email ${ch.addresses.map(esc).join(", ")}` : esc(ch.text);
  let when = "";
  if (w.status === "closed") when = `<strong>Clarification window closed on ${esc(w.deadline)}.</strong> The questions are shown as assumptions for your tender.`;
  else if (w.deadline) {
    // Counted from now, not from when the run was made (a run reopened from History a week later still said "7 days
    // left"); a record without a time (older runs, hand-made ones) said "NaN hours left".
    const at = Date.parse(w.deadline_iso || "");
    const h = Number.isFinite(at) ? (at - Date.now()) / 3600000
      : (w.hours_left != null && w.hours_left !== "" ? Number(w.hours_left) : (w.days_left != null && w.days_left !== "" ? Number(w.days_left) * 24 : NaN));
    const left = !Number.isFinite(h) ? "" : h >= 48 ? `${Math.floor(h / 24)} days left` : `${Math.max(0, Math.floor(h))} hours left`;
    when = `Send questions by <strong>${esc(w.deadline)}</strong>${left ? ` (${left})` : ""}${w.status === "closing" ? ": send the most important ones first" : ""}.`;
  } else if (w.tender_deadline) {
    when = w.tender_deadline_passed
      ? `No separate clarification deadline is stated. <strong>The tender deadline (${esc(w.tender_deadline)}) has passed.</strong>`
      : `No separate clarification deadline is stated. Tender deadline: <strong>${esc(w.tender_deadline)}</strong>: send questions well before it.`;
  } else when = "The clarification deadline is not stated in the notice or the documents.";
  const conflict = w.deadline_conflict
    ? `<div class="clar-window__conflict">⚠ The sources give different deadlines: ${w.deadlines.map(d => `${esc(d.when)} (${esc(d.source)})`).join(" and ")}. The earliest is used.</div>` : "";
  const chConflict = w.channel_conflict ? `<div class="clar-window__conflict">⚠ The notice and the documents name different places to send questions: the documents' one is used.</div>` : "";
  return `<div class="clar-window clar-window--${esc(w.status)}">
    <div>${when}</div>
    <div>Send to: ${where}${ch && ch.source ? ` <span class="clar-src" title="${esc(ch.source)}">(${esc(shortSource(ch.source))})</span>` : ""}${w.addressee ? ` · Addressed to ${esc(w.addressee)}` : ""}</div>
    ${conflict}${chConflict}
  </div>`;
}

// Batch C2: the fact sheet at the top of the Clarifications screen (stage 2). Disagreeing sources are shown side by side.
function factSheetHtml(sheet) {
  if (!sheet || !Object.keys(sheet).length) return "";
  const rows = Object.values(sheet).map(f => {
    const vals = (f.values || []).map(v => `<div>${esc(v.shown || v.value)} <span class="clar-src" title="${esc(v.source)}">(${esc(shortSource(v.source))})</span></div>`).join("");
    return `<tr class="${f.conflict ? "fact--conflict" : ""}"><th>${esc(f.label)}${f.conflict ? " ⚠" : ""}</th><td>${vals}</td></tr>`;
  }).join("");
  return `<div class="fact-sheet"><p class="clar-src">⚠ marks where the sources disagree</p>
    <table class="fact-sheet__table">${rows}</table></div>`;
}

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
  note.innerHTML = `This Summary was made for <strong>${esc(other)}</strong>. This tender is now bid as <strong>${esc(now)}</strong>, `
    + `so nothing below is for ${esc(now)}. <button type="button" class="btn btn--small btn--summary" data-summary-rerun>Run Summary for ${esc(now)}${cost ? ` (${esc(cost)})` : ""}</button>`;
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

