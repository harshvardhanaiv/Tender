// ── Deep analysis: crawl every page / document / link of the tender ──
// The crawl prompt and the result are drawn from a model (deepPromptModel, deepViewModel) by React (DeepPrompt, Deep in
// frontend/src/screens/Deep.tsx) in the built app, or by deepPromptViewHtml / deepViewHtml here; both draw the same
// markup, each inside its own .ws-deep-view box in #modalBody. The code here loads everything and handles every click and
// change (delegated on the page); with React it keeps what changed in _deepUi and draws again (deepRedraw), otherwise it
// writes the changed part as before. The loading lines and the error line are still written here.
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
    const m = deepPromptModel(row);
    const body = $("modalBody");
    body.innerHTML = `<div class="ws-deep-view"></div>`;
    const el = body.lastElementChild;
    if (!window.TFDraw || !window.TFDraw("deepPrompt", el, m)) el.innerHTML = deepPromptViewHtml(m);
    // A deep analysis already run for this tender is in History: it is shown again instead of the Run button.
    savedRecordFor(row, "deep").then((rec) => {
      if (!rec || window._deepPageRow !== row || !el.isConnected || !$("btnDeepConfirmRun")) return;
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
// What changed on the result on screen since it was drawn: { el, savedAt, tab, ai, progress, forms, acts, clarLoaded }
let _deepUi = null;
// A crawl result on the page: a live one, or the one kept in History (savedAt) when the tab is opened again.
function showDeepResult(data, row, refresh, savedAt) {
  _deepData = data;
  _deepRow = row;
  _deepDone = new Set();       // this tender's ticks arrive with initDeepAi()
  _deepFormAnswers = {};
  _deepBriefing = null;
  _deepClar = [];
  const body = $("modalBody");
  body.innerHTML = `<div class="ws-deep-view"></div>`;
  const el = body.lastElementChild;
  _deepUi = { el, savedAt, tab: "overview", ai: null, progress: false, forms: {}, acts: {}, clarLoaded: false };
  const m = deepViewModel();
  if (!window.TFDraw || !window.TFDraw("deep", el, m)) el.innerHTML = deepViewHtml(m);
  initDeepAi(row, refresh);
}

// True when React draws the result on screen
function deepIsReact() {
  return Boolean(_deepUi && _deepUi.el && _deepUi.el.isConnected && _deepUi.el.dataset.react === "deep");
}
// Draws the result again from what is known now; false (nothing done) when React does not draw it
function deepRedraw() {
  if (!deepIsReact() || !window.TFDraw) return false;
  return window.TFDraw("deep", _deepUi.el, deepViewModel());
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
  if (deepIsReact()) {
    _deepUi.progress = true;
    deepRedraw();
    return;
  }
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

document.addEventListener("change", async (e) => {
  const cb = e.target.closest?.(".deep-check");
  if (!cb || !_deepRow) return;
  const key = deepItemKey(cb.getAttribute("data-label"));
  const keep = (on) => { if (on) _deepDone.add(key); else _deepDone.delete(key); };
  keep(cb.checked);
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
    keep(cb.checked);
    updateDeepProgress();
    cpShowToast("Could not save the tick. Try again.", "error");
  }
});

let _deepCosts = { briefing: 5, form_answers: 3 };
let _deepFormAnswers = {};

function deepForms() {
  return (_deepData?.action_items || []).filter(a => a.type === "form");
}

// The AI briefing box: null (nothing yet), the Run button, reading, an error, or the briefing
function deepSetAi(ai) {
  if (!_deepUi) return;
  _deepUi.ai = ai;
  if (deepRedraw()) return;
  const box = $("deepAiBox");
  if (box) box.innerHTML = deepAiViewHtml(deepAiModel({ ai, progress: false }));
}

function showDeepBriefing(analysis, coverage) {
  if (!$("deepAiBox")) return;
  _deepBriefing = { analysis: analysis || {}, coverage: coverage || [] };
  deepSetAi({ state: "done", analysis: _deepBriefing.analysis, coverage: _deepBriefing.coverage });
  updateDeepProgress();
}

async function initDeepAi(row, refresh) {
  const box = $("deepAiBox");
  if (!box) return;
  const ui = _deepUi;
  _deepFormAnswers = {};
  let saved = null;
  try {
    saved = await (await fetch(`/api/tender-deep-saved?source=${encodeURIComponent(row.source)}&resource_id=${encodeURIComponent(row.resource_id)}`)).json();
  } catch (e) { /* saved drafts are optional */ }
  let done = new Set();
  try {
    const cl = await (await fetch(`/api/tender-deep-checklist?source=${encodeURIComponent(row.source)}&resource_id=${encodeURIComponent(row.resource_id)}`)).json();
    done = new Set(cl.done || []);
  } catch (e) { done = new Set(); }
  if (ui !== _deepUi) return;   // another result was opened meanwhile
  _deepDone = done;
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
    deepSetAi({ state: "run" });
  }
}

async function runDeepAi(row) {
  if (!$("deepAiBox")) return;
  if (!(await confirmFitBeforeSpend(row, "The AI briefing"))) return;
  const ui = _deepUi;
  deepSetAi({ state: "loading" });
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
    if (ui !== _deepUi) return;
    showDeepBriefing(data.analysis, data.coverage);
  } catch (err) {
    if (ui !== _deepUi) return;
    if ($("deepAiBox")) deepSetAi({ state: "error", error: String(err.message || err) });
  }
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

// A form's drafted answers (or a line about them) under the form
function drawFormOut(idx) {
  if (!_deepFormAnswers[idx]) return;
  deepSetFormOut(idx, { answers: true });
}
// st: { answers: true } | { msg, busy } | { msg } (an error)
function deepSetFormOut(idx, st) {
  if (!_deepUi) return;
  _deepUi.forms[idx] = st;
  Object.keys(_deepUi.acts).forEach(k => { if (k.startsWith(`${idx}:`)) delete _deepUi.acts[k]; });
  if (deepRedraw()) return;
  const out = document.getElementById(`deepFormOut${idx}`);
  if (out) out.innerHTML = deepFormOutViewHtml(deepFormOutModel(idx, _deepUi));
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
    deepSetFormOut(idx, { msg: "Paste the form's questions (or upload the questionnaire) above first." });
    return;
  }
  const react = deepIsReact();
  if (!react) btn.disabled = true;
  deepSetFormOut(idx, { msg: "✍️ Checking your Answer Bank, then drafting the rest…", busy: true });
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
    deepSetFormOut(idx, { msg: String(err.message || err) });
  } finally {
    if (!react) btn.disabled = false;
  }
}

document.addEventListener("click", async (e) => {
  if (e.target.closest?.("#btnDeepConfirmRun") && window._deepPageRow) { openDeepModal(window._deepPageRow, false, true); return; }
  if (e.target.closest?.("#btnDeepRefresh") && _deepRow) { openDeepModal(_deepRow, true); return; }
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
  // the link says what happened: React draws the new words, otherwise they are written into the link
  const say = (text) => {
    if (deepIsReact()) { _deepUi.acts[`${idx}:${act}:${i}`] = text; deepRedraw(); } else el.textContent = text;
  };
  if (act === "copy") {
    navigator.clipboard?.writeText(answers[i]?.answer || "");
    say("Copied");
  } else if (act === "copyall") {
    const lines = [];
    answers.forEach((a, n) => { lines.push(`${n + 1}. ${a.question}`); lines.push(a.answer || ""); lines.push(""); });
    navigator.clipboard?.writeText(lines.join("\n"));
    say("Copied all");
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
      say("Saved to Answer Bank");
    } catch (err) {
      cpShowToast(String(err.message || err), "error");
    }
  } else if (act === "redraft") {
    const a = answers[i];
    if (!a) return;
    say("Re-drafting…");
    try {
      const fresh = await callFormAnswers(idx, [{ title: a.question, type: a.type || "", options: a.options || [] }], "");
      if (fresh[0]) answers[i] = { ...answers[i], ...fresh[0], question: a.question };
      saveFormAnswers(idx);
      drawFormOut(idx);
    } catch (err) {
      say("Re-draft failed");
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
    if (deepIsReact()) {
      _deepUi.tab = name;
      deepRedraw();
      return;
    }
    if (_deepUi) _deepUi.tab = name;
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
  const ui = _deepUi;
  let items = [];
  try {
    const res = await fetch(`/api/tender-clarifications?source=${encodeURIComponent(_deepRow.source)}&resource_id=${encodeURIComponent(_deepRow.resource_id)}`);
    items = (await res.json()).items || [];
  } catch { items = []; }
  if (ui !== _deepUi) return;
  _deepClar = items;
  drawDeepClar();
}

function drawDeepClar() {
  if (_deepUi) _deepUi.clarLoaded = true;
  if (deepRedraw()) return;
  const box = $("deepClarBox");
  if (!box) return;
  box.innerHTML = deepClarViewHtml(deepClarModel(_deepClar));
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
      const box = $("deepClarNew");
      const q = (box?.value || "").trim();
      if (!q) return;
      await clarCall("POST", "/api/tender-clarifications", { source: _deepRow.source, resource_id: _deepRow.resource_id, question: q });
      if (box) box.value = "";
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

// ── The Deep analysis result: models ────────────────────────────────────────────────────────────────────────────────
function deepPromptModel(row) {
  return { closed: Boolean(isClosedTender(row) || isAwardNotice(row)) };
}

function deepViewModel(ui = _deepUi) {
  ui = ui || {};
  const when = ui.savedAt ? (typeof serverDate === "function" ? serverDate(ui.savedAt) : new Date(String(ui.savedAt).replace(" ", "T"))) : null;
  return {
    savedAt: when && !isNaN(when.getTime())
      ? when.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "",
    tab: ui.tab || "overview",
    ai: deepAiModel(ui),
    ready: ui.progress ? deepReadyModel(ui) : null,
    result: deepResultModel(_deepData, ui),
    clar: ui.clarLoaded ? deepClarModel(_deepClar) : null,
  };
}

// The labels of the briefing's ticks: the steps, then the documents to submit
function deepBriefingLabels(a) {
  return [...((a && a.how_to_respond) || []).map(x => x.step), ...((a && a.documents_to_submit) || [])];
}

// The "Ready to submit" bar: every tick on the result (the forms' and the briefing's)
function deepReadyModel(ui) {
  const labels = deepForms().map(f => "Submit form: " + f.url);
  if (ui.ai && ui.ai.state === "done") labels.push(...deepBriefingLabels(ui.ai.analysis));
  const done = labels.filter(l => _deepDone.has(deepItemKey(l))).length;
  const pct = labels.length ? Math.round((done / labels.length) * 100) : 0;
  return { done, total: labels.length, pct, color: pct === 100 ? "#16a34a" : "#f59e0b" };
}

function deepAiModel(ui) {
  const ai = (ui && ui.ai) || null;
  if (!ai) return null;
  if (ai.state === "run" || ai.state === "loading") return { state: ai.state, cost: _deepCosts.briefing };
  if (ai.state === "error") return { state: "error", error: String(ai.error || "") };
  return { state: "done", briefing: deepBriefingModel(ai.analysis, ai.coverage, Boolean(ui.progress)) };
}

function deepBriefingModel(a, coverage, withCount) {
  a = a || {};
  const s = (v) => (v == null ? "" : String(v));
  const strs = (arr) => (arr || []).map(s);
  const tick = (label) => ({ label: s(label), done: _deepDone.has(deepItemKey(label)) });
  const steps = (a.how_to_respond || []).map(x => ({ ...tick(x.step), step: s(x.step), deadline: s(x.deadline), detail: s(x.detail), url: deepSafeUrl(x.url), source: s(x.source) }));
  const docs = (a.documents_to_submit || []).map(tick);
  const com = a.commercial || {};
  const all = [...steps, ...docs];
  const done = all.filter(x => x.done).length;
  return {
    headline: s(a.headline),
    count: withCount ? { text: all.length ? `${done} of ${all.length} done` : "", color: all.length && done === all.length ? "#166534" : "#b45309" } : null,
    steps,
    mustNotMiss: (a.must_not_miss || []).map(x => ({ item: s(x.item), why: s(x.why), source: s(x.source) })),
    deadlines: (a.deadlines || []).map(x => ({ when: s(x.when), what: s(x.what), source: s(x.source) })),
    mandatory: strs(a.mandatory_requirements),
    docs,
    evaluation: strs(a.evaluation_criteria),
    scope: s(a.scope_summary || "Not stated"),
    commercial: ["value", "duration", "payment", "extension"].map(k => s(com[k] || "Not stated")),
    changes: strs(a.notice_changes),
    risks: strs(a.risks_or_ambiguities),
    contacts: (a.contacts || []).map(x => ({ who: s(x.name_or_role), how: s(x.email_or_phone) })),
    coverage: strs(coverage),
    cost: _deepCosts.briefing,
  };
}

function deepFormOutModel(idx, ui) {
  const st = ui && ui.forms && ui.forms[idx];
  if (!st) return null;
  if (!st.answers) return { msg: String(st.msg || ""), busy: Boolean(st.busy) };
  const answers = _deepFormAnswers[idx];
  if (!answers) return null;
  const s = (v) => (v == null ? "" : String(v));
  const label = (act, i, text) => (ui.acts && ui.acts[`${idx}:${act}:${i}`]) || text;
  return {
    fi: idx,
    answers: answers.map((a, i) => ({
      question: s(a.question),
      options: (a.options || []).length ? a.options.join(" / ") : "",
      needs: a.status === "needs_input" && !(a.answer || "").trim(),
      note: s(a.note),
      answer: s(a.answer),
      source: s(a.source),
      copy: label("copy", i, "Copy"),
      redraft: label("redraft", i, `Re-draft (${_deepCosts.form_answers} credits)`),
      bank: label("bank", i, "Save to Answer Bank"),
    })),
    copyAll: label("copyall", 0, "Copy all answers"),
  };
}

function deepClarModel(list) {
  const s = (v) => (v == null ? "" : String(v));
  return (list || []).map(c => ({
    id: s(c.id), question: s(c.question), askedAt: s(c.asked_at), answer: s(c.answer),
    answered: c.status === "answered", answeredAt: s(c.answered_at),
    changes: Boolean(c.changes_requirement), flag: Boolean(c.changes_requirement && !c.acknowledged),
  }));
}

// A link found on a crawled page opens only if it is a web or mail address (a "javascript:" link in a buyer's page is dropped)
function deepSafeUrl(u) {
  const t = u == null ? "" : String(u).trim();
  return /^(https?:|mailto:)/i.test(t) ? t : "";
}

function deepResultModel(d, ui = null) {
  d = d || {};
  const s = (v) => (v == null ? "" : String(v));
  const url = deepSafeUrl;
  const items = d.action_items || [];
  const forms = items.filter(a => a.type === "form");
  const portals = items.filter(a => a.type === "portal");
  const docs = d.documents || [];
  const unread = d.documents_unread || [];
  const pages = d.pages || [];
  const deadlines = d.deadlines || [];
  // 8 Dec UI refresh: the same overview card as Summary and Clarifications. pre and post are plain words and numbers;
  // b is the strong part
  const docsAll = docs.length + unread.length;
  const ok = docs.filter(x => x.status === "read").length + pages.filter(p => p.status === "read").length
    + forms.filter(f => f.form && f.form.readable).length;
  const total = docsAll + pages.length + forms.length;
  const full = ok === total;
  const counts = [{ cls: `ws-stat ${full ? "ws-stat--ok" : "ws-stat--warn"}`, pre: "", b: `${ok}/${total}`, post: " items read" },
    { cls: "ws-stat", pre: `${pages.length} pages` }, { cls: "ws-stat", pre: `${docsAll} documents` }];
  if (!full) counts.push({ cls: "ws-stat ws-stat--warn", pre: `${total - ok} not read: check them on the buyer's portal` });
  // red "must not miss" strip: everything that loses a bid if it is overlooked, in one place
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const upcoming = deadlines.filter(x => x.kind === "submission" && x.iso && new Date(x.iso) >= today)
    .sort((a, b) => a.iso.localeCompare(b.iso))[0];
  const unreadDocs = docs.filter(x => x.status === "scanned_no_ocr").length + unread.length;
  const strip = [];
  if (forms.length) strip.push({ cls: "ws-stat ws-stat--critical", pre: "", b: String(forms.length), post: ` response form${forms.length === 1 ? "" : "s"} to submit` });
  if (upcoming) {
    const days = Math.round((new Date(upcoming.iso) - today) / 864e5);
    strip.push({ cls: "ws-stat ws-stat--high", pre: "Submit by ", b: s(upcoming.date), post: ` (${days === 0 ? "today" : days + " day" + (days === 1 ? "" : "s")})` });
  }
  if ((d.date_conflicts || []).length) strip.push({ cls: "ws-stat ws-stat--warn", pre: "Conflicting dates found" });
  if (unreadDocs) strip.push({ cls: "ws-stat ws-stat--warn", pre: `${unreadDocs} document${unreadDocs === 1 ? "" : "s"} not read` });
  const formTick = (f) => "Submit form: " + f.url;
  const busy = (fi) => Boolean(ui && ui.forms && ui.forms[fi] && ui.forms[fi].busy);
  return {
    chips: [...strip, ...counts],
    stripNote: strip.length > 0,
    conflicts: (d.date_conflicts || []).map(c => ({
      clar: c.kind === "clarification",
      dates: (c.dates || []).map(x => ({ date: s(x.date), url: url(x.source_url), foundIn: s(x.found_in) })),
    })),
    forms: forms.map((f, fi) => ({
      url: url(f.url), label: s(f.label), unreachable: f.reachable === false,
      tick: formTick(f), done: _deepDone.has(deepItemKey(formTick(f))),
      context: s(f.context), foundIn: (f.found_in || []).join(", "),
      readable: Boolean(f.form && f.form.readable),
      questions: f.form && f.form.readable ? f.form.questions.length : 0,
      reason: s((f.form && f.form.reason) || "Questions could not be read."),
      busy: busy(fi),
      out: deepFormOutModel(fi, ui),
    })),
    formCost: _deepCosts.form_answers,
    portals: portals.map(p => ({ url: url(p.url), label: s(p.label), foundIn: (p.found_in || []).join(", ") })),
    ics: deadlines.some(x => x.iso),
    deadlines: deadlines.map(x => ({
      date: s(x.date), tag: x.kind && x.kind !== "other" ? (x.kind === "submission" ? "submission" : "clarification") : "",
      context: s(x.context), foundIn: s(x.found_in || "source"), url: url(x.source_url),
    })),
    instructions: (d.instructions || []).map(x => ({ text: s(x.text), foundIn: s(x.found_in), url: url(x.source_url) })),
    emails: (d.emails || []).map(s),
    docsRead: docs.length,
    docs: docs.map(x => ({ url: url(x.url), title: s(x.title), status: s(x.status), chars: x.chars ? x.chars.toLocaleString() : "",
      excerpt: x.excerpt ? x.excerpt.slice(0, 220) : "" })),
    unread: unread.map(x => ({ url: url(x.url), title: s(x.title) })),
    pages: pages.map(p => ({ url: url(p.url), title: s(p.title), status: s(p.status), chars: (p.chars || 0).toLocaleString() })),
    otherLinks: (d.other_links || []).map(l => ({ url: url(l.url), label: s(l.label || l.url) })),
    notes: (d.notes || []).map(s),
    fullText: s(d.full_text),
    textChars: (d.text_chars || 0).toLocaleString(),
    elapsed: `${d.elapsed_s}`,
    cached: Boolean(d.cached),
  };
}

// ── The Deep analysis result: views (React draws the same in Deep.tsx) ─────────────────────────────────────────────
function deepPromptViewHtml(m) {
  return `
      <div style="padding:6px 0">
        <p style="margin:0 0 8px">Reads the notice, its linked pages and documents, and lists the deadlines, forms and requirements it finds. This can take a minute or more.</p>
        <p style="margin:0 0 14px;font-size:13px;color:#64748b">The crawl itself uses no credits. The optional AI briefing afterwards shows its cost before it runs.</p>
        ${m.closed ? `<p style="margin:0 0 14px;font-size:13px;color:#b45309">This notice is closed or awarded, so there is nothing left to bid on and deep analysis is switched off.</p>` : ""}
        <button type="button" class="btn btn--summary" id="btnDeepConfirmRun" ${m.closed ? "disabled" : ""}>🔬 Run deep analysis</button>
      </div>`;
}

const DEEP_TABS = [["overview", "Overview"], ["dates", "Dates & asks"], ["docs", "Documents & pages"], ["text", "Everything read"], ["clar", "Questions to buyer"]];

function deepViewHtml(m) {
  const savedNote = m.savedAt
    ? `<div class="notice notice--info" style="margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px">Saved deep analysis from ${esc(m.savedAt)}, kept in History. Use Refresh to crawl the tender again.</div>`
    : "";
  return `<div id="deepAiBox">${deepAiViewHtml(m.ai)}</div>` + savedNote + deepResultViewHtml(m);
}

function deepLinkHtml(u, t) {
  return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">${esc(t || u)}</a>`;
}

function deepResultViewHtml(m) {
  const r = m.result;
  const link = deepLinkHtml;
  const sec = (title, body) => `<div class="analysis-section ws-section"><h3>${title}</h3>${body}</div>`;
  const srcLink = (name, url) => url ? link(url, name) : esc(name);
  const rd = m.ready;
  let overview = `<div class="ws-overview"><div class="ws-overview__stats">${r.chips.map(c =>
    `<span class="${c.cls}">${c.pre}${c.b != null ? `<strong>${esc(c.b)}</strong>` : ""}${c.post || ""}</span>`).join("")}</div>
      ${r.stripNote ? `<p class="ws-overview__meta">Red and amber items lose a bid if they are missed.</p>` : ""}</div>`;
  overview += `<div class="deep-ready" id="deepReadyBar"${rd && rd.total ? "" : " hidden"}><div style="font-size:12px;font-weight:700;margin-bottom:4px">Ready to submit: <span id="deepReadyText">${rd ? `${rd.done} of ${rd.total} steps done` : ""}</span></div>
      <div class="deep-ready__track"><div class="deep-ready__fill" id="deepReadyFill"${rd ? ` style="width:${rd.pct}%;background:${rd.color}"` : ""}></div></div></div>`;
  r.conflicts.forEach(c => {
    overview += `<div style="border:1px solid #fdba74;background:#fff7ed;border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:13px;color:#9a3412">
        <strong>⚠ The ${c.clar ? "clarification" : "submission"} date is given as more than one value.</strong> Confirm the right one with the buyer:
        <ul style="margin:4px 0 0;padding-left:18px">${c.dates.map(x => `<li>${esc(x.date)} ${x.url ? link(x.url, x.foundIn) : `<span style="color:#94a3b8">(${esc(x.foundIn)})</span>`}</li>`).join("")}</ul></div>`;
  });
  if (r.forms.length) {
    overview += `<div style="border:1px solid #fca5a5;background:#fef2f2;border-radius:10px;padding:12px 14px;margin-bottom:16px">
      <div style="font-weight:700;color:#b91c1c;margin-bottom:6px">⚠️ Action required: ${r.forms.length === 1 ? "a response form must be submitted" : r.forms.length + " response forms found"}</div>
      ${r.forms.map((f, fi) => `<div style="margin-bottom:10px">
        <div>${link(f.url, f.label)}${f.unreachable ? ' <span style="color:#b91c1c">(link did not open)</span>' : ""}</div>
        <label style="font-size:12px;display:inline-flex;gap:6px;align-items:center;margin-top:3px"><input type="checkbox" class="deep-check" data-form-tick="1" data-label="${esc(f.tick)}"${f.done ? " checked" : ""}> I have submitted this form</label>
        ${f.context ? `<div style="font-size:12px;color:#475569;margin-top:3px">…${esc(f.context)}…</div>` : ""}
        <div style="font-size:11px;color:#64748b;margin-top:2px">Found in: ${esc(f.foundIn)}</div>
        <div style="margin-top:8px">
          ${f.readable
            ? `<div style="font-size:12px;color:#166534">Read ${f.questions} questions from this form.</div>`
            : `<div style="font-size:12px;color:#92400e">${esc(f.reason)} Open the form, copy its questions and paste them here:</div>
               <textarea id="deepFormPaste${fi}" rows="4" style="width:100%;margin-top:4px;font-size:12px" placeholder="Paste the form's questions here"></textarea>
               <div style="font-size:12px;color:#475569;margin-top:2px">Or upload the questionnaire (Word, PDF, Excel or text): <input type="file" data-deep-file="${fi}" accept=".docx,.doc,.pdf,.txt,.xlsx"></div>`}
          <button type="button" class="btn btn--summary" style="margin-top:6px" data-deep-draft="${fi}"${f.busy ? " disabled" : ""}>✍️ Draft answers with AI (${r.formCost} credits)</button>
          <div id="deepFormOut${fi}" style="margin-top:8px;font-size:13px">${deepFormOutViewHtml(f.out)}</div>
        </div>
      </div>`).join("")}
    </div>`;
  } else {
    overview += `<div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:10px 14px;margin-bottom:16px;color:#166534">
      No online response form was found in the notice, its linked pages or its documents. Check the buyer's portal before bidding.</div>`;
  }
  if (r.portals.length) {
    overview += sec("🔗 Portals and external systems", r.portals.map(p =>
      `<div style="margin-bottom:6px">${link(p.url, p.label)}<div style="font-size:11px;color:#64748b">Found in: ${esc(p.foundIn)}</div></div>`).join(""));
  }

  let dates = "";
  if (r.ics) {
    dates += `<div style="margin-bottom:10px"><button type="button" class="btn" data-deep-ics="1">📅 Add dates to my calendar (.ics)</button>
      <span style="font-size:12px;color:#64748b;margin-left:6px">With reminders 3 days and 1 day before.</span></div>`;
  }
  if (r.deadlines.length) {
    dates += sec("⏰ Dates and deadlines", `<ul style="margin:0;padding-left:18px">${r.deadlines.map(x =>
      `<li style="margin-bottom:4px"><strong>${esc(x.date)}</strong>${x.tag ? ` <span style="font-size:11px;background:#e2e8f0;border-radius:4px;padding:0 5px">${x.tag}</span>` : ""} <span style="color:#64748b;font-size:12px">…${esc(x.context)}…</span> <span style="font-size:11px">(${srcLink(x.foundIn, x.url)})</span></li>`).join("")}</ul>`);
  }
  if (r.instructions.length) {
    dates += sec("📌 What the buyer asks bidders to do", `<ul style="margin:0;padding-left:18px">${r.instructions.map(x =>
      `<li style="margin-bottom:4px">${esc(x.text)} <span style="color:#94a3b8;font-size:11px">(${srcLink(x.foundIn, x.url)})</span></li>`).join("")}</ul>`);
  }
  if (r.emails.length) {
    dates += sec("✉️ Contact emails", r.emails.map(e => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join(" · "));
  }

  let docs = "";
  if (r.docs.length || r.unread.length) {
    docs += sec(`📎 Documents (${r.docsRead} read)`, [
      ...r.docs.map(x => `<div style="margin-bottom:8px">
        ${x.url ? link(x.url, x.title) : esc(x.title)}
        <span style="font-size:11px;color:#64748b"> · ${esc(x.status)}${x.chars ? ` · ${x.chars} characters` : ""}</span>
        ${x.excerpt ? `<div style="font-size:12px;color:#475569;margin-top:2px">${esc(x.excerpt)}…</div>` : ""}</div>`),
      ...r.unread.map(x => `<div style="margin-bottom:6px">${link(x.url, x.title)} <span style="font-size:11px;color:#b45309">· not read</span></div>`),
    ].join(""));
  }
  if (r.pages.length) {
    docs += sec(`📄 Pages crawled (${r.pages.length})`, `<ul style="margin:0;padding-left:18px">${r.pages.map(p =>
      `<li style="margin-bottom:3px">${link(p.url, p.title)} <span style="font-size:11px;color:#64748b">· ${esc(p.status)} · ${p.chars} characters</span></li>`).join("")}</ul>`);
  }
  if (r.otherLinks.length) {
    docs += `<details class="ws-fold"><summary>Other links found (${r.otherLinks.length})</summary>
      <ul class="ws-fold__body" style="margin:6px 0 0;padding-left:32px">${r.otherLinks.map(l => `<li>${link(l.url, l.label)}</li>`).join("")}</ul></details>`;
  }
  r.notes.forEach(n => { docs += `<p style="font-size:12px;color:#b45309">${esc(n)}</p>`; });

  const text = r.fullText
    ? `<div style="font-weight:600;font-size:13px;margin-bottom:6px">Everything that was read (${r.textChars} characters)</div>
      <pre style="white-space:pre-wrap;font-size:12px;max-height:60vh;overflow:auto;background:#f8fafc;padding:10px;border-radius:8px">${esc(r.fullText)}</pre>`
    : `<p style="color:#64748b">No text was read.</p>`;

  const body = { overview, dates, docs, text, clar: `<div id="deepClarBox">${deepClarViewHtml(m.clar)}</div>` };
  const tabs = `<div class="deep-tabs" role="tablist">${DEEP_TABS.map(([n, label]) =>
    `<button type="button" role="tab" class="deep-tab${n === m.tab ? " is-active" : ""}" data-deep-tab="${n}">${label}</button>`).join("")}</div>`;
  const panels = DEEP_TABS.map(([n]) => `<div class="deep-tabpanel" data-deeptab="${n}"${n !== m.tab ? " hidden" : ""}>${body[n]}</div>`).join("");
  const footer = `<div style="font-size:11px;color:#64748b;margin-top:8px">Crawled in ${esc(r.elapsed)}s${r.cached ? " (saved result)" : ""} ·
    <button type="button" id="btnDeepRefresh" class="btn" style="font-size:11px;padding:2px 8px">Re-scan</button>
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-export="word">Download Word</button>
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-export="pdf">Print / save as PDF</button></div>`;
  return tabs + panels + footer;
}

function deepAiViewHtml(ai) {
  if (!ai) return "";
  if (ai.state === "run") {
    return `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:12px 14px;margin-bottom:16px">
      <button type="button" class="btn btn--summary" data-deep-run-ai="1">🧠 Run AI briefing (${ai.cost} credits)</button>
      <span style="font-size:12px;color:#475569;margin-left:8px">The crawl results below are free. The briefing lists every step, deadline and requirement.</span></div>`;
  }
  if (ai.state === "loading") {
    return `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:12px 14px;margin-bottom:16px">
    <span class="blink-cursor">🧠 AI is reading everything that was crawled…</span></div>`;
  }
  if (ai.state === "error") {
    return `<p style="color:#b91c1c;font-size:13px;margin-bottom:12px">AI briefing unavailable: ${esc(ai.error)}. The crawl results below are still complete.
      <button type="button" class="btn" style="font-size:11px;padding:2px 8px" data-deep-run-ai="1">Try again</button></p>`;
  }
  return deepBriefingViewHtml(ai.briefing);
}

function deepBriefingViewHtml(b) {
  const list = (arr, fn) => arr.length ? `<ul style="margin:0;padding-left:18px">${arr.map(fn).join("")}</ul>` : `<span style="color:#64748b">Not stated</span>`;
  const sec = (t, body) => `<div style="margin-bottom:12px"><div style="font-weight:700;font-size:13px;color:#1e293b;margin-bottom:4px">${t}</div>${body}</div>`;
  const lnk = (u) => u ? ` <a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">${esc(u)}</a>` : "";
  const src = (s) => s ? ` <span style="color:#94a3b8;font-size:11px">(${esc(s)})</span>` : "";
  const tick = (x, html) => `<li style="list-style:none;margin-left:-18px;margin-bottom:6px;display:flex;gap:8px;align-items:flex-start">
    <input type="checkbox" class="deep-check" data-label="${esc(x.label)}" ${x.done ? "checked" : ""} style="margin-top:3px">
    <div>${html}</div></li>`;
  const count = b.count ? ` style="font-weight:600;font-size:12px;margin-left:6px;color:${b.count.color}">${b.count.text}` : ` style="font-weight:600;font-size:12px;margin-left:6px">`;
  let h = `<div style="border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:14px;margin-bottom:16px">
    <div style="font-weight:700;color:#0369a1;margin-bottom:8px">🧠 AI briefing: nothing to miss</div>
    <p style="margin:0 0 12px;line-height:1.5">${esc(b.headline)}</p>`;
  h += sec(`✅ How to respond, in order <span id="deepChecklistCount"${count}</span>`, list(b.steps, x =>
    tick(x, `<strong>${esc(x.step)}</strong>${x.deadline ? ` · <span style="color:#b45309">${esc(x.deadline)}</span>` : ""}<br>${esc(x.detail)}${lnk(x.url)}${src(x.source)}`)));
  h += sec("⚠️ Must not miss", list(b.mustNotMiss, x => `<li style="margin-bottom:3px"><strong>${esc(x.item)}</strong>: ${esc(x.why)}${src(x.source)}</li>`));
  h += sec("⏰ Deadlines", list(b.deadlines, x => `<li><strong>${esc(x.when)}</strong> ${esc(x.what)}${src(x.source)}</li>`));
  h += sec("🔒 Mandatory requirements", list(b.mandatory, x => `<li>${esc(x)}</li>`));
  h += sec("📎 Documents to submit", list(b.docs, x => tick(x, esc(x.label))));
  h += sec("🎯 Evaluation criteria", list(b.evaluation, x => `<li>${esc(x)}</li>`));
  h += sec("📦 Scope", `<div>${esc(b.scope)}</div>`);
  const [value, duration, payment, extension] = b.commercial;
  h += sec("💷 Commercial", `<div>Value: ${esc(value)} · Duration: ${esc(duration)} · Payment: ${esc(payment)} · Extension: ${esc(extension)}</div>`);
  if (b.changes.length) h += sec("🔄 Changes between notice versions", list(b.changes, x => `<li>${esc(x)}</li>`));
  if (b.risks.length) h += sec("❓ Risks and ambiguities", list(b.risks, x => `<li>${esc(x)}</li>`));
  if (b.contacts.length) h += sec("☎️ Contacts", list(b.contacts, x => `<li>${esc(x.who)} ${esc(x.how)}</li>`));
  if (b.coverage.length) {
    h += `<div style="border-top:1px dashed #94a3b8;padding-top:8px;margin-top:8px"><div style="font-weight:700;font-size:12px;color:#b45309">Not covered by this analysis</div>
      <ul style="margin:4px 0 0;padding-left:18px;font-size:12px;color:#92400e">${b.coverage.map(c => `<li>${esc(c)}</li>`).join("")}</ul></div>`;
  }
  h += `<div style="font-size:11px;color:#64748b;margin-top:8px">AI summary of the crawled text. Check dates and instructions against the buyer's notice before relying on them. Saved for you.
    <button type="button" class="btn" style="font-size:11px;padding:2px 8px;margin-left:6px" data-deep-run-ai="1">Re-run (${b.cost} credits)</button></div></div>`;
  return h;
}

function deepFormOutViewHtml(o) {
  if (!o) return "";
  if (!o.answers) return o.busy ? `<span class="blink-cursor">${esc(o.msg)}</span>` : `<span style="color:#b91c1c">${esc(o.msg)}</span>`;
  const act = (name, i, label) => `<a href="#" data-deep-act="${name}" data-form="${o.fi}" data-i="${i}">${label}</a>`;
  return `<div style="font-size:12px;color:#92400e;margin-bottom:6px">Drafts only. Nothing was submitted. Edit any answer below (your edits are saved), fill the ones marked "needs your input", then paste into the form.</div>` +
    o.answers.map((a, i) => `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${a.needs ? "#fffbeb" : "#fff"}">
      <div style="font-weight:600">${i + 1}. ${esc(a.question)}</div>
      ${a.options ? `<div style="font-size:11px;color:#64748b">Options: ${esc(a.options)}</div>` : ""}
      ${a.needs ? `<div style="color:#b45309;margin-top:3px">⚠️ Needs your input: ${esc(a.note)}</div>` : ""}
      <textarea class="deep-ans" data-form="${o.fi}" data-i="${i}" rows="3" style="width:100%;margin-top:4px;font-size:13px">${esc(a.answer)}</textarea>
      <div style="font-size:11px;color:#94a3b8;margin-top:2px">${a.source ? "Based on: " + esc(a.source) + " · " : ""}${act("copy", i, esc(a.copy))} · ${act("redraft", i, esc(a.redraft))} · ${act("bank", i, esc(a.bank))}</div>
    </div>`).join("") +
    `<button type="button" class="btn" data-deep-act="copyall" data-form="${o.fi}" data-i="0">${esc(o.copyAll)}</button>`;
}

function deepClarViewHtml(items) {
  if (!items) return `<span style="color:#64748b">Loading…</span>`;
  const list = items.map(c => `<div style="border:1px solid ${c.flag ? "#f59e0b" : "#e2e8f0"};border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${c.flag ? "#fffbeb" : "#fff"}">
      <div style="display:flex;gap:8px;justify-content:space-between"><div><strong>Q:</strong> ${esc(c.question)} <span style="font-size:11px;color:#94a3b8">asked ${esc(c.askedAt)}</span></div>
        <a href="#" data-clar-del="${esc(c.id)}" style="font-size:11px;color:#b91c1c">Delete</a></div>
      <textarea data-clar-answer="${esc(c.id)}" rows="2" style="width:100%;margin-top:4px;font-size:13px" placeholder="Paste the buyer's answer when it arrives">${esc(c.answer)}</textarea>
      <div style="font-size:12px;margin-top:3px;display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <span style="color:${c.answered ? "#166534" : "#b45309"}">${c.answered ? "Answered " + esc(c.answeredAt) : "Waiting for the buyer"}</span>
        <label><input type="checkbox" data-clar-change="${esc(c.id)}" ${c.changes ? "checked" : ""}> This answer changes a requirement</label>
        ${c.flag ? `<a href="#" data-clar-ack="${esc(c.id)}">I have updated my bid</a>` : ""}</div>
    </div>`).join("");
  return `<p style="font-size:12px;color:#64748b;margin:0 0 8px">Send your questions through the buyer's portal, then log them here. When an answer changes what the bid must contain, tick the box: it stays on your Pipeline until you confirm the bid is updated.</p>
    ${list || `<p style="color:#64748b">No questions logged yet.</p>`}
    <textarea id="deepClarNew" rows="2" style="width:100%;font-size:13px" placeholder="Question you sent (or will send) to the buyer"></textarea>
    <button type="button" class="btn btn--summary" style="margin-top:4px" data-clar-add="1">Log question</button>`;
}
