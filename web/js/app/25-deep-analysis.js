// ── Deep analysis: crawl every page / document / link of the tender ──
async function openDeepModal(row, refresh = false, confirmed = false) {
  window._deepPageRow = row;
  const source = row.source;
  const rid = row.resource_id;
  $("modalTitle").textContent = "Deep analysis: full tender crawl";
  $("docStatusRow").classList.add("hidden");
  $("btnRunAnalysis").classList.add("hidden");
  $("btnReRunSummary")?.classList.add("hidden");
  $("btnReRunAnalysis")?.classList.add("hidden");
  $("analyseModal").classList.remove("hidden");
  if (!refresh && !confirmed) {
    // Opening the tab does not start anything: the crawl is slow and opens many pages, so it waits for a click (Re-test 8 T1).
    const closedNote = (isClosedTender(row) || isAwardNotice(row));
    $("modalBody").innerHTML = `
      <div style="padding:6px 0">
        <p style="margin:0 0 8px">Reads the notice, its linked pages and documents, and lists the deadlines, forms and requirements it finds. This can take a minute or more.</p>
        <p style="margin:0 0 14px;font-size:13px;color:#64748b">The crawl itself uses no credits. The optional AI briefing afterwards shows its cost before it runs.</p>
        ${closedNote ? `<p style="margin:0 0 14px;font-size:13px;color:#b45309">This notice is closed or awarded, so there is nothing left to bid on and deep analysis is switched off.</p>` : ""}
        <button type="button" class="btn btn--summary" id="btnDeepConfirmRun" ${closedNote ? "disabled" : ""}>🔬 Run deep analysis</button>
      </div>`;
    $("btnDeepConfirmRun")?.addEventListener("click", () => openDeepModal(row, false, true));
    // A deep analysis already run for this tender is in History: it is shown again instead of the Run button.
    const shownFor = $("btnDeepConfirmRun");
    savedRecordFor(row, "deep").then((rec) => {
      if (!rec || window._deepPageRow !== row || !shownFor || !shownFor.isConnected) return;
      if (!/^Deep analysis/i.test($("modalTitle")?.textContent || "")) return;
      showDeepResult(rec.analysis_json || {}, row, false, rec.created_at);
    });
    return;
  }
  $("modalBody").innerHTML = `
    <div class="analysis-loading">
      <div class="shimmer-container">
        <div class="shimmer-line"></div><div class="shimmer-line"></div><div class="shimmer-line"></div>
      </div>
      <div style="margin-top:15px;text-align:center">
        <span id="deepLoadingText" class="blink-cursor">🔬 Reading the notice, linked pages and documents...</span>
        <div id="deepLoadingTimer" style="font-size:12px;font-weight:600;color:var(--primary);margin-top:6px">Time elapsed: 0.0s</div>
      </div>
    </div>`;
  const start = Date.now();
  const timer = setInterval(() => {
    const el = $("deepLoadingTimer");
    if (el) el.textContent = `Time elapsed: ${((Date.now() - start) / 1000).toFixed(1)}s`;
  }, 100);
  try {
    if (!source || !rid) throw new Error("This tender has no source or id to crawl.");
    const startRes = await fetch("/api/tender-deep-start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // a custom tender has no portal to crawl: its own files are read (sent too, in case they were only added here)
      body: JSON.stringify({ source, resource_id: rid, refresh: !!refresh, title: row.title || "",
        files: source === "custom" ? (state.uploadedFiles || []).filter(f => f && f.filename && f.content) : undefined }),
    });
    const started = await startRes.json();
    if (!startRes.ok || !started.ok) throw new Error(started.error || "Could not start the crawl");
    let data = null;
    const seenSteps = [];
    while (!data) {
      await new Promise(r => setTimeout(r, 700));
      const st = await (await fetch(`/api/tender-deep-status/${started.job_id}`)).json();
      if (!st.ok) throw new Error(st.error || "Deep analysis failed");
      if (st.costs) _deepCosts = st.costs;
      (st.steps || []).forEach(s => { if (!seenSteps.includes(s)) seenSteps.push(s); });
      const txt = $("deepLoadingText");
      if (txt) {
        txt.classList.remove("blink-cursor");
        txt.innerHTML = seenSteps.map((s, i) => i < seenSteps.length - 1
          ? `<div style="color:#166534">✓ ${esc(s)}</div>`
          : `<div class="blink-cursor">⏳ ${esc(s)}…</div>`).join("");
      }
      if (st.status === "done") data = st.result;
    }
    showDeepResult(data, row, refresh);
  } catch (err) {
    $("modalBody").innerHTML = `<p style="color:#b91c1c;padding:10px 0">Error: ${esc(String(err.message || err))}</p>`;
  } finally {
    clearInterval(timer);
  }
}

let _deepData = null;
let _deepRow = null;
// A crawl result on the page: a live one, or the one kept in History (savedAt) when the tab is opened again.
function showDeepResult(data, row, refresh, savedAt) {
  _deepData = data;
  _deepRow = row;
  const when = savedAt ? (typeof serverDate === "function" ? serverDate(savedAt) : new Date(String(savedAt).replace(" ", "T"))) : null;
  const savedNote = when && !isNaN(when.getTime())
    ? `<div class="notice notice--info" style="margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px">Saved deep analysis from ${esc(when.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }))}, kept in History. Use Refresh to crawl the tender again.</div>`
    : "";
  $("modalBody").innerHTML = `<div id="deepAiBox"></div>` + savedNote + renderDeepAnalysis(data, row);
  $("btnDeepRefresh")?.addEventListener("click", () => openDeepModal(row, true));
  initDeepAi(row, refresh);
}

// The newest History record of one kind ("analysis", "summary", "deep", "proposal") for this tender, or null.
// With a company, a record made for that company is preferred.
// B4 (9 Dec evening): Manwood reopened from search showed only "Run"; its result was reachable only from History. A Find a
// Tender notice is saved under its OCDS id or its notice number, and a merged row may come from another portal: every id
// the row carries is tried, newest result first.
function savedRecordIds(row) {
  const out = [];
  const add = (src, id) => { if (src && id && !out.some(([a, b]) => a === src && b === String(id))) out.push([src, String(id)]); };
  add(row.source, row.resource_id);
  add(row.source, row.ocid);
  const m = String(row.detail_url || row.url || "").match(/(\d{6}-\d{4})/);
  if (m) add(row.source, m[1]);
  const m2 = String(row.resource_id || "").match(/(\d{6}-\d{4})/);
  if (m2) add(row.source, m2[1]);
  (row.linked_notices || []).forEach((l) => {
    const k = String(l.tender_key || "");
    const i = k.indexOf(":");
    if (i > 0) add(k.slice(0, i), k.slice(i + 1));
  });
  return out;
}
async function savedRecordFor(row, type, company, { exact = false } = {}) {
  if (!row || !row.source || !row.resource_id) return null;
  try {
    let items = [];
    for (const [src, id] of savedRecordIds(row)) {
      const q = `source=${encodeURIComponent(src)}&resource_id=${encodeURIComponent(id)}&type=${encodeURIComponent(type)}`;
      const list = await (await fetch(`/api/analyses/history?${q}`)).json();
      items = items.concat((list && list.ok && list.history) || []);
    }
    items.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));  // ids rise with time: newest first
    if (!items.length) return null;
    const want = String(company || "").trim().toLowerCase();
    const pick = (want && items.find((h) => String(h.company || "").trim().toLowerCase() === want)) || (exact ? null : items[0]);
    if (!pick) return null;
    const rec = await (await fetch(`/api/analyses/${pick.id}`)).json();
    return rec && rec.ok ? rec.analysis : null;
  } catch (e) {
    return null;
  }
}
let _deepDone = new Set();

function deepItemKey(label) {
  return String(label || "").toLowerCase().split(/\s+/).filter(Boolean).join(" ").slice(0, 280);
}

function updateDeepProgress() {
  const all = document.querySelectorAll("#modalBody .deep-check");
  const allDone = Array.from(all).filter(b => b.checked).length;
  const bar = document.getElementById("deepReadyBar");
  if (bar) {
    bar.hidden = !all.length;
    const pct = all.length ? Math.round((allDone / all.length) * 100) : 0;
    document.getElementById("deepReadyText").textContent = `${allDone} of ${all.length} steps done`;
    const fill = document.getElementById("deepReadyFill");
    fill.style.width = `${pct}%`;
    fill.style.background = pct === 100 ? "#16a34a" : "#f59e0b";
  }
  const boxes = document.querySelectorAll("#deepAiBox .deep-check");
  const el = document.getElementById("deepChecklistCount");
  if (!el) return;
  const done = Array.from(boxes).filter(b => b.checked).length;
  el.textContent = boxes.length ? `${done} of ${boxes.length} done` : "";
  el.style.color = boxes.length && done === boxes.length ? "#166534" : "#b45309";
}

function deepCheckRow(label, html) {
  const done = _deepDone.has(deepItemKey(label));
  return `<li style="list-style:none;margin-left:-18px;margin-bottom:6px;display:flex;gap:8px;align-items:flex-start">
    <input type="checkbox" class="deep-check" data-label="${esc(label)}" ${done ? "checked" : ""} style="margin-top:3px">
    <div>${html}</div></li>`;
}

document.addEventListener("change", async (e) => {
  const cb = e.target.closest?.(".deep-check");
  if (!cb || !_deepRow) return;
  updateDeepProgress();
  try {
    const res = await fetch("/api/tender-deep-checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: _deepRow.source, resource_id: _deepRow.resource_id, label: cb.getAttribute("data-label"), done: cb.checked }),
    });
    if (!res.ok) throw new Error("save failed");
    loadDeepAlerts();
  } catch (err) {
    cb.checked = !cb.checked;
    updateDeepProgress();
    cpShowToast("Could not save the tick. Try again.", "error");
  }
});

let _deepCosts = { briefing: 5, form_answers: 3 };
let _deepFormAnswers = {};

function deepForms() {
  return (_deepData?.action_items || []).filter(a => a.type === "form");
}

function showDeepBriefing(analysis, coverage) {
  if (!$("deepAiBox")) return;
  _deepBriefing = { analysis: analysis || {}, coverage: coverage || [] };
  $("deepAiBox").innerHTML = renderDeepAi(analysis || {}, coverage || []);
  updateDeepProgress();
}

async function initDeepAi(row, refresh) {
  const box = $("deepAiBox");
  if (!box) return;
  _deepFormAnswers = {};
  let saved = null;
  try {
    saved = await (await fetch(`/api/tender-deep-saved?source=${encodeURIComponent(row.source)}&resource_id=${encodeURIComponent(row.resource_id)}`)).json();
  } catch (e) { /* saved drafts are optional */ }
  try {
    const cl = await (await fetch(`/api/tender-deep-checklist?source=${encodeURIComponent(row.source)}&resource_id=${encodeURIComponent(row.resource_id)}`)).json();
    _deepDone = new Set(cl.done || []);
  } catch (e) { _deepDone = new Set(); }
  _deepBriefing = null;
  document.querySelectorAll(".deep-check[data-form-tick]").forEach(cb => {
    cb.checked = _deepDone.has(deepItemKey(cb.getAttribute("data-label")));
  });
  updateDeepProgress();
  loadDeepClar();
  const byUrl = {};
  Object.values(saved?.forms || {}).forEach(f => { byUrl[f.form_url] = f.answers; });
  deepForms().forEach((f, i) => {
    if (byUrl[f.url]) { _deepFormAnswers[i] = byUrl[f.url]; drawFormOut(i); }
  });
  if (saved?.briefing && !refresh) {
    showDeepBriefing(saved.briefing.analysis, saved.briefing.coverage);
  } else {
    box.innerHTML = `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:12px 14px;margin-bottom:16px">
      <button type="button" class="btn btn--summary" data-deep-run-ai="1">🧠 Run AI briefing (${_deepCosts.briefing} credits)</button>
      <span style="font-size:12px;color:#475569;margin-left:8px">The crawl results below are free. The briefing lists every step, deadline and requirement.</span></div>`;
  }
}

async function runDeepAi(row) {
  const box = $("deepAiBox");
  if (!box) return;
  if (!(await confirmFitBeforeSpend(row, "The AI briefing"))) return;
  box.innerHTML = `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:12px 14px;margin-bottom:16px">
    <span class="blink-cursor">🧠 AI is reading everything that was crawled…</span></div>`;
  try {
    const res = await fetch("/api/tender-deep-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: row.source, resource_id: row.resource_id, title: row.title,
        profile_id: tenderCompanyId(row) || null,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || "AI analysis failed");
    refreshCredits();
    showDeepBriefing(data.analysis, data.coverage);
  } catch (err) {
    if ($("deepAiBox")) $("deepAiBox").innerHTML = `<p style="color:#b91c1c;font-size:13px;margin-bottom:12px">AI briefing unavailable: ${esc(String(err.message || err))}. The crawl results below are still complete.
      <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-run-ai="1">Try again</button></p>`;
  }
}

function renderDeepAi(a, coverage) {
  const list = (arr, fn) => (arr && arr.length) ? `<ul style="margin:0;padding-left:18px">${arr.map(fn).join("")}</ul>` : `<span style="color:#64748b">Not stated</span>`;
  const sec = (t, b) => `<div style="margin-bottom:12px"><div style="font-weight:700;font-size:13px;color:#1e293b;margin-bottom:4px">${t}</div>${b}</div>`;
  const lnk = (u) => u ? ` <a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">${esc(u)}</a>` : "";
  const src = (s) => s ? ` <span style="color:#94a3b8;font-size:11px">(${esc(s)})</span>` : "";
  const com = a.commercial || {};
  let h = `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:14px;margin-bottom:16px">
    <div style="font-weight:700;color:#0369a1;margin-bottom:8px">🧠 AI briefing: nothing to miss</div>
    <p style="margin:0 0 12px;line-height:1.5">${esc(a.headline || "")}</p>`;
  h += sec(`✅ How to respond, in order <span id="deepChecklistCount" style="font-weight:600;font-size:12px;margin-left:6px"></span>`, list(a.how_to_respond, x =>
    deepCheckRow(x.step, `<strong>${esc(x.step)}</strong>${x.deadline ? ` · <span style="color:#b45309">${esc(x.deadline)}</span>` : ""}<br>${esc(x.detail || "")}${lnk(x.url)}${src(x.source)}`)));
  h += sec("⚠️ Must not miss", list(a.must_not_miss, x => `<li style="margin-bottom:3px"><strong>${esc(x.item)}</strong>: ${esc(x.why || "")}${src(x.source)}</li>`));
  h += sec("⏰ Deadlines", list(a.deadlines, x => `<li><strong>${esc(x.when)}</strong> ${esc(x.what)}${src(x.source)}</li>`));
  h += sec("🔒 Mandatory requirements", list(a.mandatory_requirements, x => `<li>${esc(x)}</li>`));
  h += sec("📎 Documents to submit", list(a.documents_to_submit, x => deepCheckRow(x, esc(x))));
  h += sec("🎯 Evaluation criteria", list(a.evaluation_criteria, x => `<li>${esc(x)}</li>`));
  h += sec("📦 Scope", `<div>${esc(a.scope_summary || "Not stated")}</div>`);
  h += sec("💷 Commercial", `<div>Value: ${esc(com.value || "Not stated")} · Duration: ${esc(com.duration || "Not stated")} · Payment: ${esc(com.payment || "Not stated")} · Extension: ${esc(com.extension || "Not stated")}</div>`);
  if ((a.notice_changes || []).length) h += sec("🔄 Changes between notice versions", list(a.notice_changes, x => `<li>${esc(x)}</li>`));
  if ((a.risks_or_ambiguities || []).length) h += sec("❓ Risks and ambiguities", list(a.risks_or_ambiguities, x => `<li>${esc(x)}</li>`));
  if ((a.contacts || []).length) h += sec("☎️ Contacts", list(a.contacts, x => `<li>${esc(x.name_or_role || "")} ${esc(x.email_or_phone || "")}</li>`));
  if (coverage.length) {
    h += `<div style="border-top:1px dashed #94a3b8;padding-top:8px;margin-top:8px"><div style="font-weight:700;font-size:12px;color:#b45309">Not covered by this analysis</div>
      <ul style="margin:4px 0 0;padding-left:18px;font-size:12px;color:#92400e">${coverage.map(c => `<li>${esc(c)}</li>`).join("")}</ul></div>`;
  }
  h += `<div style="font-size:11px;color:#64748b;margin-top:8px">AI summary of the crawled text. Check dates and instructions against the buyer's notice before relying on them. Saved for you.
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px;margin-left:6px" data-deep-run-ai="1">Re-run (${_deepCosts.briefing} credits)</button></div></div>`;
  return h;
}

function saveFormAnswers(idx) {
  const item = deepForms()[idx];
  if (!item || !_deepFormAnswers[idx]) return;
  fetch("/api/tender-deep-saved-form", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: _deepRow.source, resource_id: _deepRow.resource_id, form_url: item.url, answers: _deepFormAnswers[idx] }),
  }).catch(() => {});
}

function drawFormOut(idx) {
  const out = document.getElementById(`deepFormOut${idx}`);
  const answers = _deepFormAnswers[idx];
  if (!out || !answers) return;
  const act = (name, i, label) => `<a href="#" data-deep-act="${name}" data-form="${idx}" data-i="${i}">${label}</a>`;
  out.innerHTML = `<div style="font-size:12px;color:#92400e;margin-bottom:6px">Drafts only. Nothing was submitted. Edit any answer below (your edits are saved), fill the ones marked "needs your input", then paste into the form.</div>` +
    answers.map((a, i) => `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${a.status === "needs_input" && !(a.answer || "").trim() ? "#fffbeb" : "#fff"}">
      <div style="font-weight:600">${i + 1}. ${esc(a.question)}</div>
      ${(a.options || []).length ? `<div style="font-size:11px;color:#64748b">Options: ${esc(a.options.join(" / "))}</div>` : ""}
      ${a.status === "needs_input" && !(a.answer || "").trim() ? `<div style="color:#b45309;margin-top:3px">⚠️ Needs your input: ${esc(a.note || "")}</div>` : ""}
      <textarea class="deep-ans" data-form="${idx}" data-i="${i}" rows="3" style="width:100%;margin-top:4px;font-size:13px">${esc(a.answer || "")}</textarea>
      <div style="font-size:11px;color:#94a3b8;margin-top:2px">${a.source ? "Based on: " + esc(a.source) + " · " : ""}${act("copy", i, "Copy")} · ${act("redraft", i, `Re-draft (${_deepCosts.form_answers} credits)`)} · ${act("bank", i, "Save to Answer Bank")}</div>
    </div>`).join("") +
    `<button type="button" class="btn" data-deep-act="copyall" data-form="${idx}" data-i="0">Copy all answers</button>`;
}

async function callFormAnswers(idx, questions, pasted) {
  const item = deepForms()[idx];
  const res = await fetch("/api/tender-deep-form-answers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source: _deepRow.source, resource_id: _deepRow.resource_id, title: _deepRow.title,
      form_url: item.url, profile_id: tenderCompanyId(_deepRow) || null,
      questions: questions || [], pasted_text: pasted || "",
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || "Could not draft answers");
  refreshCredits();
  return data.answers || [];
}

async function draftFormAnswers(idx, btn) {
  const item = deepForms()[idx];
  const out = document.getElementById(`deepFormOut${idx}`);
  if (!item || !out) return;
  const readable = !!(item.form && item.form.readable);
  const pasted = (document.getElementById(`deepFormPaste${idx}`)?.value || "").trim();
  if (!readable && !pasted) {
    out.innerHTML = `<span style="color:#b91c1c">Paste the form's questions (or upload the questionnaire) above first.</span>`;
    return;
  }
  btn.disabled = true;
  out.innerHTML = `<span class="blink-cursor">✍️ Checking your Answer Bank, then drafting the rest…</span>`;
  try {
    const questions = readable ? item.form.questions : [];
    let matches = {};
    if (readable) {
      try {
        const pr = await fetch("/api/tender-deep-form-prefill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questions, profile_id: tenderCompanyId(_deepRow) || null }),
        });
        matches = (await pr.json()).matches || {};
      } catch (e) { matches = {}; }
    }
    const remaining = questions.map((q, i) => i).filter(i => !matches[String(i)]);
    let drafted = [];
    if (!readable || remaining.length) {
      drafted = await callFormAnswers(idx, readable ? remaining.map(i => questions[i]) : [], readable ? "" : pasted);
    }
    if (readable) {
      let n = 0;
      _deepFormAnswers[idx] = questions.map((q, i) => {
        const m = matches[String(i)];
        if (m) {
          return { question: q.title, type: q.type || "", options: q.options || [], answer: m.answer, status: "answered",
            source: `Answer Bank: "${m.bank_question}"`, note: "Taken from your Answer Bank. Check it still applies to this tender." };
        }
        return drafted[n++] || { question: q.title, type: q.type || "", options: q.options || [], answer: "", status: "needs_input", note: "No draft was returned." };
      });
      const free = Object.keys(matches).length;
      if (free) cpShowToast(`${free} answer${free === 1 ? "" : "s"} filled from your Answer Bank${remaining.length ? "" : ". No credits used"}.`, "success");
    } else {
      _deepFormAnswers[idx] = drafted;
    }
    saveFormAnswers(idx);
    drawFormOut(idx);
  } catch (err) {
    out.innerHTML = `<span style="color:#b91c1c">${esc(String(err.message || err))}</span>`;
  } finally {
    btn.disabled = false;
  }
}

document.addEventListener("click", async (e) => {
  const runAi = e.target.closest?.("[data-deep-run-ai]");
  if (runAi && _deepRow) { runDeepAi(_deepRow); return; }
  const draft = e.target.closest?.("[data-deep-draft]");
  if (draft) { draftFormAnswers(Number(draft.getAttribute("data-deep-draft")), draft); return; }
  const el = e.target.closest?.("[data-deep-act]");
  if (!el) return;
  e.preventDefault();
  const idx = Number(el.getAttribute("data-form"));
  const i = Number(el.getAttribute("data-i"));
  const answers = _deepFormAnswers[idx] || [];
  const act = el.getAttribute("data-deep-act");
  if (act === "copy") {
    navigator.clipboard?.writeText(answers[i]?.answer || "");
    el.textContent = "Copied";
  } else if (act === "copyall") {
    const lines = [];
    answers.forEach((a, n) => { lines.push(`${n + 1}. ${a.question}`); lines.push(a.answer || ""); lines.push(""); });
    navigator.clipboard?.writeText(lines.join("\n"));
    el.textContent = "Copied all";
  } else if (act === "bank") {
    const a = answers[i];
    if (!a || !(a.answer || "").trim()) { cpShowToast("Write an answer first.", "error"); return; }
    try {
      const res = await fetch("/api/answer-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "Tender form answers", question: a.question, answer: a.answer, profile_id: tenderCompanyId(_deepRow) || null }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Save failed");
      el.textContent = "Saved to Answer Bank";
    } catch (err) {
      cpShowToast(String(err.message || err), "error");
    }
  } else if (act === "redraft") {
    const a = answers[i];
    if (!a) return;
    el.textContent = "Re-drafting…";
    try {
      const fresh = await callFormAnswers(idx, [{ title: a.question, type: a.type || "", options: a.options || [] }], "");
      if (fresh[0]) answers[i] = { ...answers[i], ...fresh[0], question: a.question };
      saveFormAnswers(idx);
      drawFormOut(idx);
    } catch (err) {
      el.textContent = "Re-draft failed";
      cpShowToast(String(err.message || err), "error");
    }
  }
});

document.addEventListener("change", (e) => {
  const ta = e.target.closest?.(".deep-ans");
  if (ta) {
    const idx = Number(ta.getAttribute("data-form"));
    const i = Number(ta.getAttribute("data-i"));
    const a = (_deepFormAnswers[idx] || [])[i];
    if (a) {
      a.answer = ta.value;
      a.status = ta.value.trim() ? "answered" : "needs_input";
      saveFormAnswers(idx);
    }
    return;
  }
  const fileInput = e.target.closest?.("[data-deep-file]");
  if (fileInput && fileInput.files && fileInput.files[0]) {
    const idx = Number(fileInput.getAttribute("data-deep-file"));
    const file = fileInput.files[0];
    const target = document.getElementById(`deepFormPaste${idx}`);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const b64 = String(reader.result).split(",")[1] || "";
        const res = await fetch("/api/tender-deep-extract-file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, content: b64 }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Could not read the file");
        if (target) target.value = data.text;
      } catch (err) {
        cpShowToast(String(err.message || err), "error");
      }
    };
    reader.readAsDataURL(file);
  }
});

function renderDeepAnalysis(d, row) {
  const link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">${esc(t || u)}</a>`;
  const sec = (title, body) => `<div class="analysis-section ws-section"><h3>${title}</h3>${body}</div>`;
  let html = "";
  let overviewChips = [];

  const forms = (d.action_items || []).filter(a => a.type === "form");
  const portals = (d.action_items || []).filter(a => a.type === "portal");
  {
    const docsAll = (d.documents || []).length + (d.documents_unread || []).length;
    const docsOk = (d.documents || []).filter(x => x.status === "read").length;
    const pagesOk = (d.pages || []).filter(p => p.status === "read").length;
    const formsOk = forms.filter(f => f.form && f.form.readable).length;
    const total = docsAll + (d.pages || []).length + forms.length;
    const ok = docsOk + pagesOk + formsOk;
    const full = ok === total;
    // 8 Dec UI refresh: the same overview card as Summary and Clarifications
    overviewChips.push(`<span class="ws-stat ${full ? "ws-stat--ok" : "ws-stat--warn"}"><strong>${ok}/${total}</strong> items read</span>`,
      `<span class="ws-stat">${(d.pages || []).length} pages</span>`, `<span class="ws-stat">${docsAll} documents</span>`);
    if (!full) overviewChips.push(`<span class="ws-stat ws-stat--warn">${total - ok} not read: check them on the buyer's portal</span>`);
  }
  {
    // red "must not miss" strip: everything that loses a bid if it is overlooked, in one place
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const upcoming = (d.deadlines || []).filter(x => x.kind === "submission" && x.iso && new Date(x.iso) >= today)
      .sort((a, b) => a.iso.localeCompare(b.iso))[0];
    const unreadDocs = (d.documents || []).filter(x => x.status === "scanned_no_ocr").length + (d.documents_unread || []).length;
    const strip = [];
    if (forms.length) strip.push(`<span class="ws-stat ws-stat--critical"><strong>${forms.length}</strong> response form${forms.length === 1 ? "" : "s"} to submit</span>`);
    if (upcoming) {
      const days = Math.round((new Date(upcoming.iso) - today) / 864e5);
      strip.push(`<span class="ws-stat ws-stat--high">Submit by <strong>${esc(upcoming.date)}</strong> (${days === 0 ? "today" : days + " day" + (days === 1 ? "" : "s")})</span>`);
    }
    if ((d.date_conflicts || []).length) strip.push(`<span class="ws-stat ws-stat--warn">Conflicting dates found</span>`);
    if (unreadDocs) strip.push(`<span class="ws-stat ws-stat--warn">${unreadDocs} document${unreadDocs === 1 ? "" : "s"} not read</span>`);
    html += `<div class="ws-overview"><div class="ws-overview__stats">${[...strip, ...overviewChips].join("")}</div>
      ${strip.length ? `<p class="ws-overview__meta">Red and amber items lose a bid if they are missed.</p>` : ""}</div>`;
    html += `<div class="deep-ready" id="deepReadyBar" hidden><div style="font-size:12px;font-weight:700;margin-bottom:4px">Ready to submit: <span id="deepReadyText"></span></div>
      <div class="deep-ready__track"><div class="deep-ready__fill" id="deepReadyFill"></div></div></div>`;
    (d.date_conflicts || []).forEach(c => {
      html += `<div style="border:1px solid #fdba74;background:#fff7ed;border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:13px;color:#9a3412">
        <strong>⚠ The ${c.kind === "clarification" ? "clarification" : "submission"} date is given as more than one value.</strong> Confirm the right one with the buyer:
        <ul style="margin:4px 0 0;padding-left:18px">${c.dates.map(x => `<li>${esc(x.date)} ${x.source_url ? link(x.source_url, x.found_in) : `<span style="color:#94a3b8">(${esc(x.found_in)})</span>`}</li>`).join("")}</ul></div>`;
    });
  }
  if (forms.length) {
    html += `<div style="border:1px solid #fca5a5;background:#fef2f2;border-radius:10px;padding:12px 14px;margin-bottom:16px">
      <div style="font-weight:700;color:#b91c1c;margin-bottom:6px">⚠️ Action required: ${forms.length === 1 ? "a response form must be submitted" : forms.length + " response forms found"}</div>
      ${forms.map((f, fi) => `<div style="margin-bottom:10px">
        <div>${link(f.url, f.label)}${f.reachable === false ? ' <span style="color:#b91c1c">(link did not open)</span>' : ""}</div>
        <label style="font-size:12px;display:inline-flex;gap:6px;align-items:center;margin-top:3px"><input type="checkbox" class="deep-check" data-form-tick="1" data-label="${esc("Submit form: " + f.url)}"> I have submitted this form</label>
        ${f.context ? `<div style="font-size:12px;color:#475569;margin-top:3px">…${esc(f.context)}…</div>` : ""}
        <div style="font-size:11px;color:#64748b;margin-top:2px">Found in: ${esc((f.found_in || []).join(", "))}</div>
        <div style="margin-top:8px">
          ${f.form && f.form.readable
            ? `<div style="font-size:12px;color:#166534">Read ${f.form.questions.length} questions from this form.</div>`
            : `<div style="font-size:12px;color:#92400e">${esc((f.form && f.form.reason) || "Questions could not be read.")} Open the form, copy its questions and paste them here:</div>
               <textarea id="deepFormPaste${fi}" rows="4" style="width:100%;margin-top:4px;font-size:12px" placeholder="Paste the form's questions here"></textarea>
               <div style="font-size:12px;color:#475569;margin-top:2px">Or upload the questionnaire (Word, PDF, Excel or text): <input type="file" data-deep-file="${fi}" accept=".docx,.doc,.pdf,.txt,.xlsx"></div>`}
          <button type="button" class="btn btn--summary" style="margin-top:6px" data-deep-draft="${fi}">✍️ Draft answers with AI (${_deepCosts.form_answers} credits)</button>
          <div id="deepFormOut${fi}" style="margin-top:8px;font-size:13px"></div>
        </div>
      </div>`).join("")}
    </div>`;
  } else {
    html += `<div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:10px 14px;margin-bottom:16px;color:#166534">
      No online response form was found in the notice, its linked pages or its documents. Check the buyer's portal before bidding.</div>`;
  }

  if (portals.length) {
    html += sec("🔗 Portals and external systems", portals.map(p =>
      `<div style="margin-bottom:6px">${link(p.url, p.label)}<div style="font-size:11px;color:#64748b">Found in: ${esc((p.found_in || []).join(", "))}</div></div>`).join(""));
  }
  html += "<!--TAB:dates-->";
  if ((d.deadlines || []).some(x => x.iso)) {
    html += `<div style="margin-bottom:10px"><button type="button" class="btn" data-deep-ics="1">📅 Add dates to my calendar (.ics)</button>
      <span style="font-size:12px;color:#64748b;margin-left:6px">With reminders 3 days and 1 day before.</span></div>`;
  }
  const srcLink = (name, url) => url ? link(url, name) : esc(name);
  if ((d.deadlines || []).length) {
    html += sec("⏰ Dates and deadlines", `<ul style="margin:0;padding-left:18px">${d.deadlines.map(x =>
      `<li style="margin-bottom:4px"><strong>${esc(x.date)}</strong>${x.kind && x.kind !== "other" ? ` <span style="font-size:11px;background:#e2e8f0;border-radius:4px;padding:0 5px">${x.kind === "submission" ? "submission" : "clarification"}</span>` : ""} <span style="color:#64748b;font-size:12px">…${esc(x.context)}…</span> <span style="font-size:11px">(${srcLink(x.found_in || "source", x.source_url)})</span></li>`).join("")}</ul>`);
  }
  if ((d.instructions || []).length) {
    html += sec("📌 What the buyer asks bidders to do", `<ul style="margin:0;padding-left:18px">${d.instructions.map(x =>
      `<li style="margin-bottom:4px">${esc(x.text)} <span style="color:#94a3b8;font-size:11px">(${srcLink(x.found_in, x.source_url)})</span></li>`).join("")}</ul>`);
  }
  if ((d.emails || []).length) {
    html += sec("✉️ Contact emails", d.emails.map(e => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join(" · "));
  }
  html += "<!--TAB:docs-->";
  if ((d.documents || []).length || (d.documents_unread || []).length) {
    html += sec(`📎 Documents (${(d.documents || []).length} read)`, [
      ...(d.documents || []).map(x => `<div style="margin-bottom:8px">
        ${x.url ? link(x.url, x.title) : esc(x.title)}
        <span style="font-size:11px;color:#64748b"> · ${esc(x.status)}${x.chars ? ` · ${x.chars.toLocaleString()} characters` : ""}</span>
        ${x.excerpt ? `<div style="font-size:12px;color:#475569;margin-top:2px">${esc(x.excerpt.slice(0, 220))}…</div>` : ""}</div>`),
      ...(d.documents_unread || []).map(x => `<div style="margin-bottom:6px">${link(x.url, x.title)} <span style="font-size:11px;color:#b45309">· not read</span></div>`),
    ].join(""));
  }
  if ((d.pages || []).length) {
    html += sec(`📄 Pages crawled (${d.pages.length})`, `<ul style="margin:0;padding-left:18px">${d.pages.map(p =>
      `<li style="margin-bottom:3px">${link(p.url, p.title)} <span style="font-size:11px;color:#64748b">· ${esc(p.status)} · ${(p.chars || 0).toLocaleString()} characters</span></li>`).join("")}</ul>`);
  }
  if ((d.other_links || []).length) {
    html += `<details class="ws-fold"><summary>Other links found (${d.other_links.length})</summary>
      <ul class="ws-fold__body" style="margin:6px 0 0;padding-left:32px">${d.other_links.map(l => `<li>${link(l.url, l.label || l.url)}</li>`).join("")}</ul></details>`;
  }
  (d.notes || []).forEach(n => { html += `<p style="font-size:12px;color:#b45309">${esc(n)}</p>`; });
  html += "<!--TAB:text-->";
  if (d.full_text) {
    html += `<div style="font-weight:600;font-size:13px;margin-bottom:6px">Everything that was read (${(d.text_chars || 0).toLocaleString()} characters)</div>
      <pre style="white-space:pre-wrap;font-size:12px;max-height:60vh;overflow:auto;background:#f8fafc;padding:10px;border-radius:8px">${esc(d.full_text)}</pre>`;
  } else {
    html += `<p style="color:#64748b">No text was read.</p>`;
  }

  // tabs: the first chunk is the overview, each marker starts the next tab
  const names = ["overview", "dates", "docs", "text", "clar"];
  const labels = ["Overview", "Dates & asks", "Documents & pages", "Everything read", "Questions to buyer"];
  const chunks = html.split(/<!--TAB:(?:dates|docs|text)-->/);
  chunks.push(`<div id="deepClarBox"><span style="color:#64748b">Loading…</span></div>`);
  const tabs = `<div class="deep-tabs" role="tablist">${names.map((n, i) =>
    `<button type="button" role="tab" class="deep-tab${i === 0 ? " is-active" : ""}" data-deep-tab="${n}">${labels[i]}</button>`).join("")}</div>`;
  const panels = chunks.map((c, i) => `<div class="deep-tabpanel" data-deeptab="${names[i]}"${i ? " hidden" : ""}>${c}</div>`).join("");
  const footer = `<div style="font-size:11px;color:#64748b;margin-top:8px">Crawled in ${d.elapsed_s}s${d.cached ? " (saved result)" : ""} ·
    <button type="button" id="btnDeepRefresh" class="btn" style="font-size:11px;padding:2px 8px">Re-scan</button>
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-export="word">Download Word</button>
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-export="pdf">Print / save as PDF</button></div>`;
  return tabs + panels + footer;
}

let _deepBriefing = null;

function deepExportHtml() {
  const d = _deepData || {};
  const e = esc;
  const ul = (arr, fn) => (arr && arr.length) ? `<ul>${arr.map(fn).join("")}</ul>` : "<p>None found.</p>";
  const b = _deepBriefing;
  let h = `<h1>Deep analysis: ${e(_deepRow?.title || "tender")}</h1><p>Source: ${e(_deepRow?.source || "")} · ${d.detail_url ? e(d.detail_url) : ""}</p>`;
  h += "<h2>Must not miss</h2>" + ul((d.action_items || []), a => `<li><b>${a.type === "form" ? "Form" : "Portal"}:</b> ${e(a.label || "")} - ${e(a.url)}</li>`);
  (d.date_conflicts || []).forEach(c => { h += `<p><b>Conflicting ${e(c.kind)} dates:</b> ${c.dates.map(x => e(x.date) + " (" + e(x.found_in) + ")").join("; ")}</p>`; });
  h += "<h2>Dates and deadlines</h2>" + ul(d.deadlines, x => `<li><b>${e(x.date)}</b> ${e(x.context)} (${e(x.found_in || "")})</li>`);
  h += "<h2>What the buyer asks bidders to do</h2>" + ul(d.instructions, x => `<li>${e(x.text)} (${e(x.found_in)})</li>`);
  deepForms().forEach((f, i) => {
    const ans = _deepFormAnswers[i];
    if (ans && ans.length) h += `<h2>Draft answers: ${e(f.label || f.url)}</h2><p>Drafts only, not submitted.</p>` +
      ans.map((a, n) => `<p><b>${n + 1}. ${e(a.question)}</b><br>${e(a.answer || "(needs input)")}</p>`).join("");
  });
  if (b && b.analysis) {
    const a = b.analysis;
    h += `<h2>AI briefing</h2><p>${e(a.headline || "")}</p><h3>How to respond</h3>` + ul(a.how_to_respond, x => `<li><b>${e(x.step)}</b> ${e(x.deadline || "")} ${e(x.detail || "")}</li>`) +
      "<h3>Must not miss</h3>" + ul(a.must_not_miss, x => `<li><b>${e(x.item)}</b>: ${e(x.why || "")}</li>`) +
      "<h3>Mandatory requirements</h3>" + ul(a.mandatory_requirements, x => `<li>${e(x)}</li>`) +
      "<h3>Documents to submit</h3>" + ul(a.documents_to_submit, x => `<li>${e(x)}</li>`);
  }
  h += "<h2>Documents read</h2>" + ul(d.documents, x => `<li>${e(x.title)} (${e(x.status)}) ${e(x.url || "")}</li>`);
  return h;
}

function deepExport(kind) {
  const body = deepExportHtml();
  const doc = `<html><head><meta charset="utf-8"><title>Deep analysis</title><style>body{font-family:Calibri,Arial,sans-serif;font-size:11pt}h1{font-size:18pt}h2{font-size:14pt;margin-top:16pt}</style></head><body>${body}</body></html>`;
  if (kind === "word") {
    const blob = new Blob(["﻿", doc], { type: "application/msword" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `deep-analysis-${String(_deepRow?.resource_id || "tender").replace(/[^\w-]+/g, "_")}.doc`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } else {
    const w = window.open("", "_blank");
    if (!w) { cpShowToast("Allow pop-ups to print or save as PDF.", "error"); return; }
    w.document.write(doc);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }
}

document.addEventListener("click", (e) => {
  const tab = e.target.closest?.("[data-deep-tab]");
  if (tab) {
    const name = tab.getAttribute("data-deep-tab");
    document.querySelectorAll(".deep-tab").forEach(t => t.classList.toggle("is-active", t === tab));
    document.querySelectorAll(".deep-tabpanel").forEach(p => { p.hidden = p.getAttribute("data-deeptab") !== name; });
    return;
  }
  const ex = e.target.closest?.("[data-deep-export]");
  if (ex) deepExport(ex.getAttribute("data-deep-export"));
  if (e.target.closest?.("[data-deep-ics]")) deepDownloadIcs();
});

// ── Calendar file: submission / clarification dates with reminders 3 days and 1 day before ──
function deepDownloadIcs() {
  const d = _deepData || {};
  const seen = new Set();
  const events = (d.deadlines || []).filter(x => x.iso && x.kind !== "other").filter(x => {
    const k = `${x.kind}|${x.iso}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!events.length) { cpShowToast("No dated deadlines were found to add.", "error"); return; }
  const icsText = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, m => "\\" + m);
  const title = _deepRow?.title || "Tender";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TenderFlow//Deep analysis//EN", "CALSCALE:GREGORIAN"];
  events.forEach((x, i) => {
    const day = x.iso.replace(/-/g, "");
    const next = new Date(`${x.iso}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const end = next.toISOString().slice(0, 10).replace(/-/g, "");
    const label = x.kind === "clarification" ? "Clarification deadline" : "Submission deadline";
    lines.push("BEGIN:VEVENT", `UID:${deepItemKey(title).replace(/\W+/g, "-").slice(0, 40)}-${day}-${x.kind}-${i}@tenderflow`,
      `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsText(`${label}: ${title}`)}`,
      `DESCRIPTION:${icsText(`${x.context || ""}\n${d.detail_url || ""}`)}`);
    ["-P3D", "-P1D"].forEach(t => lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(label)}`, `TRIGGER:${t}`, "END:VALARM"));
    lines.push("END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `tender-deadlines-${String(_deepRow?.resource_id || "tender").replace(/[^\w-]+/g, "_")}.ics`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ── Questions to the buyer: what was asked, what they answered, and answers that change a requirement ──
let _deepClar = [];

async function loadDeepClar() {
  if (!_deepRow || !$("deepClarBox")) return;
  try {
    const res = await fetch(`/api/tender-clarifications?source=${encodeURIComponent(_deepRow.source)}&resource_id=${encodeURIComponent(_deepRow.resource_id)}`);
    _deepClar = (await res.json()).items || [];
  } catch { _deepClar = []; }
  drawDeepClar();
}

function drawDeepClar() {
  const box = $("deepClarBox");
  if (!box) return;
  const items = _deepClar.map(c => `<div style="border:1px solid ${c.changes_requirement && !c.acknowledged ? "#f59e0b" : "#e2e8f0"};border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${c.changes_requirement && !c.acknowledged ? "#fffbeb" : "#fff"}">
      <div style="display:flex;gap:8px;justify-content:space-between"><div><strong>Q:</strong> ${esc(c.question)} <span style="font-size:11px;color:#94a3b8">asked ${esc(c.asked_at)}</span></div>
        <a href="#" data-clar-del="${c.id}" style="font-size:11px;color:#b91c1c">Delete</a></div>
      <textarea data-clar-answer="${c.id}" rows="2" style="width:100%;margin-top:4px;font-size:13px" placeholder="Paste the buyer's answer when it arrives">${esc(c.answer)}</textarea>
      <div style="font-size:12px;margin-top:3px;display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <span style="color:${c.status === "answered" ? "#166534" : "#b45309"}">${c.status === "answered" ? "Answered " + esc(c.answered_at) : "Waiting for the buyer"}</span>
        <label><input type="checkbox" data-clar-change="${c.id}" ${c.changes_requirement ? "checked" : ""}> This answer changes a requirement</label>
        ${c.changes_requirement && !c.acknowledged ? `<a href="#" data-clar-ack="${c.id}">I have updated my bid</a>` : ""}</div>
    </div>`).join("");
  box.innerHTML = `<p style="font-size:12px;color:#64748b;margin:0 0 8px">Send your questions through the buyer's portal, then log them here. When an answer changes what the bid must contain, tick the box: it stays on your Pipeline until you confirm the bid is updated.</p>
    ${items || `<p style="color:#64748b">No questions logged yet.</p>`}
    <textarea id="deepClarNew" rows="2" style="width:100%;font-size:13px" placeholder="Question you sent (or will send) to the buyer"></textarea>
    <button type="button" class="btn btn--summary" style="margin-top:4px" data-clar-add="1">Log question</button>`;
}

async function clarCall(method, url, body) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error("Could not save");
  return res.json();
}

document.addEventListener("click", async (e) => {
  const add = e.target.closest?.("[data-clar-add]");
  const del = e.target.closest?.("[data-clar-del]");
  const ack = e.target.closest?.("[data-clar-ack]");
  if (!add && !del && !ack) return;
  e.preventDefault();
  try {
    if (add) {
      const q = ($("deepClarNew")?.value || "").trim();
      if (!q) return;
      await clarCall("POST", "/api/tender-clarifications", { source: _deepRow.source, resource_id: _deepRow.resource_id, question: q });
    } else if (del) {
      await clarCall("DELETE", `/api/tender-clarifications/${del.getAttribute("data-clar-del")}`);
    } else {
      await clarCall("PATCH", `/api/tender-clarifications/${ack.getAttribute("data-clar-ack")}`, { acknowledged: true });
    }
    await loadDeepClar();
    loadDeepAlerts();
  } catch (err) { cpShowToast(String(err.message || err), "error"); }
});

document.addEventListener("change", async (e) => {
  const ans = e.target.closest?.("[data-clar-answer]");
  const chg = e.target.closest?.("[data-clar-change]");
  if (!ans && !chg) return;
  try {
    if (ans) await clarCall("PATCH", `/api/tender-clarifications/${ans.getAttribute("data-clar-answer")}`, { answer: ans.value });
    else await clarCall("PATCH", `/api/tender-clarifications/${chg.getAttribute("data-clar-change")}`, { changes_requirement: chg.checked });
    await loadDeepClar();
    loadDeepAlerts();
  } catch (err) { cpShowToast(String(err.message || err), "error"); }
});

