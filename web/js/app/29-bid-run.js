let _bidClickAt = 0;   // the seconds shown while busy count from the click (local re-test 10.1)
// While "Before we write your bid" waits for an answer the button says so instead of counting on: it read
// "Starting… 245 s" and looked stuck (local full test 18 Dec, E4)
const BID_WAIT_MARK = "⏳ Waiting for your answer…";
async function runBidAssistant(isRefresh = false) {
  if (_bidStarting) return;
  _bidStarting = true;
  const MARK = "⏳ Starting…";
  const btns = ["btnRunBidAssistant", "btnReRunBidAssistant"].map(id => $(id)).filter(Boolean);
  const orig = btns.map(b => b.textContent);
  _bidClickAt = Date.now();
  // the seconds count from the click while it starts: on a tender from search the notice is read again first, which took
  // about 3.5 s with no seconds shown (live re-test 11.3)
  const starting = () => `${MARK} ${Math.floor((Date.now() - _bidClickAt) / 1000)} s`;
  btns.forEach(b => { b.disabled = true; b.textContent = starting(); });
  const tick = setInterval(() => btns.forEach(b => { if (b.textContent.startsWith(MARK)) b.textContent = starting(); }), 1000);
  const busy = (b) => b.textContent.startsWith(MARK) || b.textContent.startsWith(BID_WAIT_MARK);
  try {
    return await _runBidAssistantInner(isRefresh);
  } finally {
    clearInterval(tick);
    _bidStarting = false;
    btns.forEach((b, i) => { if (busy(b)) { b.disabled = false; b.textContent = orig[i]; } });
  }
}

async function _runBidAssistantInner(isRefresh = false) {
  const pastedText = $("bidTenderText")?.value?.trim() || "";
  const files = [...(state.bidUploadedFiles || [])];
  if (pastedText) {
    const base64 = btoa(unescape(encodeURIComponent(pastedText)));
    files.push({
      filename: "Pasted_Tender_Details.txt",
      content: base64
    });
  }

  if (isRefresh && _bidRow) {
    try {
      const source = _bidRow.source;
      const rid = _bidRow.resource_id;
      // a custom tender has no portal notice to read again: GET /api/tender/custom/... was a 404 on every re-run
      if (source && rid && source !== "custom") {
        const langParam = state.lang ? `?lang=${state.lang}` : "";
        const refreshUrl = `/api/tender/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${langParam}${langParam ? '&' : '?'}refresh=1`;
        const detailsRes = await fetch(refreshUrl);
        if (detailsRes.ok) {
          const freshData = await detailsRes.json();
          _bidRow = mergeFreshTenderDetails(_bidRow, freshData);
        }
      }
    } catch (e) {
      console.warn("Failed to fetch fresh tender details for proposal:", e);
    }
  }

  if (!_bidRow) {
    if (files.length === 0) {
      await showAlert("Please upload at least one tender document or paste tender details for analysis.");
      return;
    }

    _bidRow = {
      title: (pastedText && (!state.bidUploadedFiles || state.bidUploadedFiles.length === 0)) ? "Analyzing Pasted Details..." : "Analyzing Documents...",
      contracting_authority: "Analyzing Custom Tender...",
      description: "Custom uploaded/pasted tender opportunity",
      estimated_value_eur: "—",
      procedure: "—",
      procurement_type: "—",
      submission_deadline: "—",
      contract_duration_in_months_or_years_including_any_options_and_renewals: "—",
      source: "custom",
      resource_id: "custom-" + Date.now()
    };
  }

  // Before any credits are spent (fix plan M15, first version): we cannot see documents behind a portal
  // login, so ask for the buyer's pack and clarification answers, and say when the deadline has passed.
  _bidFitDecision = null;
  {
    // Attached files must count: the step opened unticked on custom tenders and the documents were ignored (release 5).
    const _c4 = $("bidStepCheck4");
    if (_c4 && (state.bidUploadedFiles || []).length && !_c4.checked) {
      _c4.disabled = false; _c4.checked = true;
      if (typeof saveBidStepCheckStates === "function") saveBidStepCheckStates();
    }
  }
  {
    const uploads = state.bidUploadedFiles || [];
    const packKey = "tf_bid_pack_ok_" + String(rowKey(_bidRow)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120);
    const confirmedRecently = (Date.now() - Number(lsGet(packKey, 0) || 0)) < 24 * 3600 * 1000;
    const wbTitles = [];
    if (getSelectedWinningBidIds().length) {
      document.querySelectorAll(".bid-winning-bid-checkbox:checked").forEach(cb => {
        const t = document.querySelector(`label[for="${cb.id}"] .bid-user-doc-filename`)?.textContent?.trim();
        if (t) wbTitles.push(t);
      });
    }
    // A2: public documents on the notice count as buyer documents (the EEF brief is a public PDF).
    // M16: a fit check from the notice before credits are spent, alongside the public document lookup.
    const notCustom = _bidRow.source !== "custom";
    // N9: the 3-6 s fit check used to show nothing, so people clicked Generate again.
    const _busyBtns = ["btnRunBidAssistant", "btnReRunBidAssistant"].map(id => $(id)).filter(Boolean);
    const _busyText = _busyBtns.map(b => b.textContent);
    const _busyDisabled = _busyBtns.map(b => b.disabled);
    // the seconds since the click, so a longer check does not look stuck (v5 N8); shown from 0 s
    const _busyStart = _bidClickAt || Date.now();
    _busyBtns.forEach(b => { b.disabled = true; b.textContent = `⏳ Checking fit… ${Math.floor((Date.now() - _busyStart) / 1000)} s`; });
    const _busyTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - _busyStart) / 1000);
      _busyBtns.forEach(b => { b.textContent = `⏳ Checking fit… ${secs} s`; });
    }, 1000);
    let publicDocs, fitCheck, docFacts = { roles: [], facts: {} };
    try {
      docFacts = await classifyBidUploadsFull(uploads);
      // A custom tender (uploaded or pasted, not from search) has no notice: its fit check reads the text itself,
      // so this route gets the same check and the same credit confirmation as a tender from search (pilot P1).
      // The documents the user attached count for a tender from search too (release 7 re-test: the fit check said the
      // buyer's documents gave no criteria with the ITT, DDQ and Q&A attached).
      // the weighting lines first, so the 12,000-character cut never drops them (8 Dec: "no quality/price weighting")
      const customText = [docFacts.facts.weighting || "", pastedText, docFacts.facts.excerpt || ""].filter(Boolean).join("\n\n");
      [publicDocs, fitCheck] = await Promise.all([
        (!uploads.length && !pastedText && notCustom) ? fetchPublicTenderDocs(_bidRow) : Promise.resolve([]),
        (notCustom || customText.length >= 200)
          ? fetchBidCheck(_bidRow, $("bidCompanyProfileSelect")?.value || "", customText) : Promise.resolve(null),
      ]);
    } finally {
      clearInterval(_busyTimer);
      // back to how they were: still "Starting…" and not clickable while the run starts (local re-test 10.x)
      // with the seconds now, not the ones from when the check began: it read "Starting… 1 s" at 6.5 s (PR #155 retest)
      _busyBtns.forEach((b, i) => {
        b.disabled = _busyDisabled[i];
        b.textContent = _busyText[i].startsWith("⏳ Starting…")
          ? `⏳ Starting… ${Math.floor((Date.now() - _busyStart) / 1000)} s` : _busyText[i];
      });
    }
    const roles = docFacts.roles;
    _bidFitDecision = (fitCheck && typeof fitCheck === "object" && fitCheck.fit_score != null) ? fitCheck : null;
    // Release 12: the box says how many paragraphs will be reused; reading the plan is free (no credits).
    if ($("bidStepCheck5")?.checked && !_lastStyleData) { try { await loadStylePreview(); } catch (e) { /* the box says less */ } }
    const pre = bidPreflight(_bidRow, uploads, pastedText, wbTitles, confirmedRecently,
                             { proposal: creditCostText("proposal"), download: creditCostText("download") },
                             isClosedTender(_bidRow), publicDocs, fitCheck, roles,
                             { stepsOff: bidStepsOffWarnings(), facts: docFacts.facts,
                               deep: (state.fitCache && state.fitCache[rowKey(_bidRow)] && state.fitCache[rowKey(_bidRow)].deep) || null,
                               needsFinancials: Boolean(_lastProposal && _lastProposal.needs_financial_upload) });
    if (pre.show) {
      _busyBtns.forEach(b => { if (b.textContent.startsWith("⏳ Starting…")) b.textContent = BID_WAIT_MARK; });
      const go = window.showConfirm
        ? await window.showConfirm(pre.message, pre.noBid ? "Advice: do not bid" : "Before we write your bid",
            // S8: the cost is on the button, in the main colour: a red Generate looked like Delete, and the line with the cost
            // was below the fold of a long message
            pre.noBid ? { okText: withCost("Generate anyway", "proposal"), cancelText: "Don't generate", danger: false, html: pre.html }
                      : { okText: withCost("Generate bid", "proposal"), cancelText: "Add documents first", danger: false, html: pre.html })
        : window.confirm(pre.message);
      // the run starts now: count from the answer, not from the first click
      _bidClickAt = Date.now();
      _busyBtns.forEach(b => { if (b.textContent.startsWith(BID_WAIT_MARK)) b.textContent = "⏳ Starting… 0 s"; });
      if (!go) {
        if (!pre.noBid) openBidUploadStep();
        return;
      }
      // N7 (9 Dec evening): "Generate anyway" on the do-not-bid advice is the answer; the server's own
      // "Bid anyway? -> Draft anyway" is not asked a second time
      if (pre.noBid) _bidNoBidConfirmed = rowKey(_bidRow);
      lsSet(packKey, Date.now());
    }
  }

  // S13 (live 17 Dec): never draft when the company in step 1 is not the one the tender header names. Put step 1 (and with it
  // the documents and Answer Bank steps) back on the tender's company and ask for a second press, so two companies are
  // never mixed in one bid.
  if (_bidRow && typeof tenderCompanyId === "function") {
    const want = String(tenderCompanyId(_bidRow) || "");
    const have = String($("bidCompanyProfileSelect")?.value || "");
    if (want && have && want !== have && !(typeof proposalOnScreenCompanyId === "function" && proposalOnScreenCompanyId())) {
      setBidProfile(want);
      await showAlert(`Step 1 showed a different company from this tender (${companyNameById(want)}). It has been set back to ${companyNameById(want)} and the documents were reloaded. Check steps 1 to 3, then press Generate again.`);
      return;
    }
  }

  // Outstanding issues 18 Dec, S13: step 2 must list the documents of the company in step 1. A list still loading, or
  // drawn for another company (step 1 changed while it loaded), blocks Generate: the list is reloaded for step 1's company
  // and the reader presses Generate again once it shows. The server only ever reads the step 1 company's documents.
  {
    const step1 = String($("bidCompanyProfileSelect")?.value || "");
    const box = $("bidUserDocsChecklistContainer");
    const listFor = box ? String(box.dataset.profile || "") : step1;
    const usesDocs = Boolean($("bidStepCheck2")?.checked);
    if (step1 && step1 !== "__add_new__" && usesDocs && listFor !== step1 && bidCompanyMismatch(step1, listFor)) {
      try { loadBidUserDocsChecklist(); } catch (_) { /* the reader can reopen step 2 */ }
      await showAlert(listFor
        ? `Step 2 listed the documents of ${companyNameById(listFor) || "another company"}, but step 1 is ${companyNameById(step1) || "a different company"}. Step 2 is being reloaded with ${companyNameById(step1) || "that company"}'s documents. Check the ticks, then press Generate again.`
        : `Step 2 is still loading ${companyNameById(step1) || "the company"}'s documents. Wait for the list, check the ticks, then press Generate again.`);
      return;
    }
  }

  // Derive company name from selected profile (bidCompanyName field removed)
  const selectedProfileForName = state.companyProfiles?.find(p => String(p.id) === String($("bidCompanyProfileSelect")?.value || ""));
  const company = selectedProfileForName?.name?.trim() || "";
  const company_files = [...state.bidCompanyFiles];

  const profileSelect = $("bidCompanyProfileSelect");
  const selectedProfileId = profileSelect ? profileSelect.value : "";
  if (selectedProfileId) {
    if (_bidRow) rememberBidProfile(rowKey(_bidRow), selectedProfileId); // this tender is being bid as this company
    const profile = state.companyProfiles.find(p => String(p.id) === String(selectedProfileId));
    if (profile && profile.profile_text) {
      company_files.push({
        filename: `${profile.name.replace(/[^a-z0-9]/gi, '_')}_Profile_Details.txt`,
        content: btoa(unescape(encodeURIComponent(profile.profile_text)))
      });
    }
  }

  const user_document_ids = [];
  saveSelectedBidDocIds();   // this bid's ticks are the company's "last bid" for the next one (live re-test 8.4)
  document.querySelectorAll(".bid-user-doc-checkbox:checked").forEach(cb => {
    user_document_ids.push(parseInt(cb.dataset.id, 10));
  });
  const winning_bid_ids = getSelectedWinningBidIds();
  // Step 4 unticked means no past bid at all (release 7 re-test: the library was used with the step off).
  const past_bids_mode = !$("bidStepCheck5")?.checked ? "off"
    : (($("bidPastBidsMode")?.value) || (winning_bid_ids.length ? "library" : "auto"));

  rememberBidStepsForBid();
  rememberBidProfile(rowKey(_bidRow), selectedProfileId);
  const taskId = "proposal-" + rowKey(_bidRow);
  if (state.tasks.find(t => t.id === taskId && t.status === "running")) {
    await showAlert("A bid proposal generation is already running for this tender.");
    return;
  }

  state.tasks = state.tasks.filter(t => t.id !== taskId);

  const task = {
    id: taskId,
    type: "proposal",
    title: _bidRow.title,
    row: { ..._bidRow },
    company,
    files,
    company_files,
    user_document_ids,
    winning_bid_ids,
    past_bids_mode,
    profile_id: selectedProfileId,
    fit_check: _bidFitDecision,
    confirm_draft: _bidNoBidConfirmed === rowKey(_bidRow),
    refresh: isRefresh,
    status: "running",
    stage: 1,
    message: "Connecting to proposal pipeline...",
    elapsedSeconds: 0,
    startTime: Date.now(),
    proposal: null,
    error: null
  };

  state.tasks.push(task);

  const panel = $("tasksPanel");
  if (panel) {
    state.tasksPanelUserClosed = false;
    panel.classList.remove("hidden");
    panel.classList.remove("tasks-panel--collapsed");
    const chevron = $("tasksPanelChevron");
    if (chevron) chevron.textContent = "▼";
  }
  updateTasksUI();

  const btn = $("btnRunBidAssistant");
  if (btn) {
    btn.disabled = true;
    btn.textContent = bidGeneratingLabel(task);
  }
  const btnReRun = $("btnReRunBidAssistant");
  if (btnReRun) {
    btnReRun.disabled = true;
    btnReRun.textContent = bidGeneratingLabel(task);
  }

  _activeModalTaskId = task.id;
  updateActiveModalProgress(task);
  executeProposalTask(task);
}

async function executeProposalTask(task) {
  task.controller = new AbortController();
  const signal = task.controller.signal;

  const btnPause = $("btnPauseBidAssistant");
  if (btnPause) {
    btnPause.disabled = false;
    btnPause.classList.remove("is-paused");
    drawBidLabel(btnPause, "pause");
  }

  const btnStop = $("btnStopBidAssistant");
  if (btnStop) {
    btnStop.disabled = false;
    btnStop.classList.remove("hidden");
    drawBidLabel(btnStop, "stop");
    btnStop.onclick = () => stopTask(task.id);
  }

  // Live retest 17 Dec: the draft came back ("Done in 30s") but the page stayed on stage 5/5 with "Generating..." for
  // minutes. This timer ran until the response closed, which can be long after the "complete" line (the connection is
  // held open on the way), and every 100 ms it drew the progress view over the finished draft. It now stops at the end.
  const timerInterval = setInterval(() => {
    if (task.status !== "running") { clearInterval(timerInterval); return; }
    if (!task.isPaused) {
      task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    }
    updateTasksUI();
    if (_activeModalTaskId === task.id) {
      updateActiveModalProgress(task);
    }
  }, 100);

  try {
    const langParam = state.lang ? `?lang=${state.lang}` : "";
    const res = await fetch(`/api/proposal${langParam}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({ tender: task.row, company: task.company, files: task.files, company_files: task.company_files, user_document_ids: task.user_document_ids, winning_bid_ids: task.winning_bid_ids || [], past_bids_mode: task.past_bids_mode || "", profile_id: task.profile_id, fit_check: task.fit_check || null, refresh: task.refresh || false, confirm_draft: !!task.confirm_draft, ...bidPricesPayload(task.row) }),
    });

    if (res.status === 409 && !task.confirm_draft) {
      // Closed tender or a No-bid check: nothing has been charged. Ask before spending credits.
      let gate = {};
      try { gate = await res.json(); } catch (_) { gate = {}; }
      if (gate && gate.gate === "confirm") {
        // Re-test 9 Dec (new bug 11): a browser confirm() box was easy to miss (and is closed unanswered by test tools),
        // so a No-bid looked like a dead end. The page's own dialog names both choices.
        const msg = (gate.message || "This draft may not be worth it.") + "\n\nDraft it anyway? Credits are only charged if you continue.";
        const go = typeof window.showConfirm === "function"
          ? await window.showConfirm(msg, "Bid anyway?", { okText: "Draft anyway", cancelText: "Don't draft", danger: false })
          : window.confirm(msg);
        if (go) {
          task.confirm_draft = true;
          return executeProposalTask(task);
        }
        throw new Error("Draft cancelled. Nothing was charged. " + (gate.message || "") + " To draft it anyway, press Generate again and choose Draft anyway.");
      }
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText || `Server error: ${res.status}`);
    }
    // charged as the run starts: the header showed the old balance until the draft was done, about a minute (live re-test 11)
    refreshCreditsSoon();

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    // Pause holds back what is shown. The connection is still read, so the server is never left writing to nobody.
    const held = [];

    while (true) {
      const { done, value } = await reader.read();
      if (!done) {
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        held.push(...lines);
        if (task.isPaused) continue;
      } else {
        while (task.isPaused && task.status !== "failed") {
          await new Promise(r => setTimeout(r, 150));
        }
        if (task.status === "failed") break;
      }

      for (const line of held.splice(0)) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.status === "progress") {
          task.stage = event.stage;
          task.message = event.message;
          updateTasksUI();
          if (_activeModalTaskId === task.id) {
            updateActiveModalProgress(task);
          }
        } else if (event.status === "error") {
          throw new Error((event.error || "Generation failed") + (event.refunded ? " (your credits have been refunded)" : ""));
        } else if (event.status === "complete") {
          task.proposal = event.proposal;

          if (task.row.source === "custom") {
            task.row.title = event.proposal?.dissection?.tender_title || task.row.title || "Custom Tender";
            task.title = task.row.title;
          }

          task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
          task.status = "completed";
          clearInterval(timerInterval);   // the stream may stay open a while longer; nothing more to tick
          updateTasksUI();

          saveProposalToServer(event.proposal, rowKey(task.row));

          if (_activeModalTaskId === task.id) {
            showProposalResultInModal(task);
          }
          refreshCredits();
        }
      }
      if (done) break;
    }
  } catch (err) {
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    task.status = "failed";
    task.error = String(err.message || err);
    updateTasksUI();
    if (_activeModalTaskId === task.id) {
      showModalError(task.error);
    }
  } finally {
    clearInterval(timerInterval);
    updateTasksUI();
  }
}

function updateTasksUI() {
  const panel = $("tasksPanel");
  const badge = $("tasksCountBadge");
  const body = $("tasksPanelBody");
  if (!panel || !body) return;

  const activeTasks = state.tasks.filter(t => t.status === "running");

  if (badge) {
    if (activeTasks.length > 0) {
      badge.textContent = activeTasks.length;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  if (state.tasks.length === 0) {
    drawTasksList(body);
    panel.classList.add("tasks-panel--collapsed");
    panel.classList.add("hidden");
    return;
  }

  if (state.tasksPanelUserClosed) {
    panel.classList.add("hidden");
    return;
  }

  panel.classList.remove("hidden");
  // Auto-expand when tasks exist
  const chevron = $("tasksPanelChevron");
  if (!panel.classList.contains("tasks-panel--collapsed")) {
    if (chevron) chevron.textContent = "▼";
  }
  drawTasksList(body);
}

// The background tasks list (Phase 3 step 9): a plain model; frontend BidExtras.tsx draws the same from it, keyed by
// task so a row being pointed at stays put while its time ticks. When React is off the rows are updated in place, as
// before. The ✕, View and Open buttons are read by the panel's own listener.
function tasksListModel(tasks) {
  return {
    tasks: (tasks || []).map((task) => {
      const elapsed = Math.max(0, Math.round(task.elapsedSeconds || 0));
      const proposal = task.type === "proposal";
      let status = "", style = "", action = "";
      if (task.status === "running") { status = `⚙️ ${task.message ?? ""} (${elapsed}s)`; style = "color: var(--primary); font-weight: 600;"; action = "running"; }
      else if (task.status === "completed") { status = `✓ Done in ${elapsed}s`; style = "color: #16a34a; font-weight: 600;"; action = "completed"; }
      else if (task.status === "failed") { status = `✕ ${task.error || "Failed"}`; style = "color: #dc2626; font-weight: 600;"; action = "failed"; }
      return {
        id: String(task.id), title: String(task.title ?? ""), status, style, action,
        type: proposal ? "PROPOSAL" : "ANALYSIS", bg: proposal ? "#dbeafe" : "#dcfce7", clr: proposal ? "#1d4ed8" : "#15803d",
        start: task.startTime ? new Date(task.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
      };
    }),
  };
}
function taskActionsHtml(t) {
  if (t.action === "running") return `<button class="btn btn--small task-view-btn" data-task-id="${esc(t.id)}" style="padding:2px 8px;font-size:10px;">View</button>`;
  if (t.action === "completed") return `<button class="btn btn--small btn--primary task-view-btn" data-task-id="${esc(t.id)}" style="padding:2px 8px;font-size:10px;">Open</button>`;
  return "";
}
function taskItemHtml(t) {
  return `
        <button type="button" class="task-item__close" title="Dismiss task" data-task-id="${esc(t.id)}"><span style="pointer-events:none;">✕</span></button>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;padding-right:24px;">
          <span style="font-size:9px;font-weight:800;text-transform:uppercase;background:${t.bg};color:${t.clr};padding:1px 5px;border-radius:4px;">${t.type}</span>
          <span style="font-size:9.5px;color:var(--muted);">${t.start}</span>
        </div>
        <div class="task-item__title" title="${esc(t.title)}" style="padding-right:16px;">${esc(t.title)}</div>
        <div class="task-item__status" style="${t.style}">${esc(t.status)}</div>
        <div class="task-item__actions" data-action-type="${t.action}">${taskActionsHtml(t)}</div>
      `;
}
const TASKS_EMPTY_HTML = `<p class="muted" style="text-align: center; font-size: 12px; margin: 10px 0;">No active background tasks.</p>`;
function drawTasksList(body) {
  const m = tasksListModel(state.tasks);
  if (typeof window.TFDraw === "function" && window.TFDraw("tasksList", body, m)) return;
  if (body.dataset.react) { body.textContent = ""; delete body.dataset.react; }
  if (!m.tasks.length) { body.innerHTML = TASKS_EMPTY_HTML; return; }
  // 1. Remove elements for tasks no longer listed, and the empty line
  const ids = new Set(m.tasks.map(t => t.id));
  body.querySelectorAll(".task-item").forEach(item => { if (!ids.has(item.dataset.taskId)) item.remove(); });
  body.querySelector("p.muted")?.remove();
  // 2. Update existing items in place (keeps the close button and hover state), add new ones
  for (const t of m.tasks) {
    const item = body.querySelector(`.task-item[data-task-id="${CSS.escape(t.id)}"]`);
    if (item) {
      const statusEl = item.querySelector(".task-item__status");
      if (statusEl && statusEl.textContent !== t.status) { statusEl.textContent = t.status; statusEl.style.cssText = t.style; }
      const actionsEl = item.querySelector(".task-item__actions");
      if (actionsEl && actionsEl.dataset.actionType !== t.action) { actionsEl.dataset.actionType = t.action; actionsEl.innerHTML = taskActionsHtml(t); }
    } else {
      const div = document.createElement("div");
      div.className = "task-item";
      div.dataset.taskId = t.id;
      div.id = `task-item-${t.id}`;
      div.style.position = "relative";
      div.innerHTML = taskItemHtml(t);
      body.appendChild(div);
    }
  }
}

function dismissTask(taskId) {
  state.tasks = state.tasks.filter(t => t.id !== taskId);
  if (state.tasks.length === 0) {
    state.tasksPanelUserClosed = false;
  }
  updateTasksUI();
}

function viewTask(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;

  if (task.type === "proposal") {
    _activeModalTaskId = task.id;
    _bidRow = task.row;
    _lastProposal = task.proposal;
    rememberDeadlineZone(_bidRow, _lastProposal);

    $("bidModal").classList.remove("hidden");
    setBidProfile(rememberedBidProfile(rowKey(task.row))); // closing the page emptied the picker

    const btnRun = $("btnRunBidAssistant");
    if (btnRun) {
      btnRun.disabled = task.status === "running";
      btnRun.textContent = task.status === "running" ? bidGeneratingLabel(task) : "Generate bid";
    }
    const btnReRun = $("btnReRunBidAssistant");
    if (btnReRun) {
      btnReRun.disabled = task.status === "running";
      btnReRun.textContent = task.status === "running" ? bidGeneratingLabel(task) : "🔄 Re-run Bid Response";
    }

    // company name is from profile, no separate input field

    if (task.status === "running") {
      updateActiveModalProgress(task);
    } else if (task.status === "completed") {
      state.resolvedPlaceholders = {};
      if (task.proposal?.bid_response?.all_placeholders) {
        task.proposal.bid_response.all_placeholders.forEach(ph => {
          state.resolvedPlaceholders[ph.placeholder_text] = "";
        });
      }
      showBidResult(task.proposal, task.row);
    } else if (task.status === "failed") {
      showModalError(task.error);
    }
  } else if (task.type === "analysis") {
    _activeModalTaskId = task.id;
    _analyseRow = task.row;

    $("analyseModal").classList.remove("hidden");
    $("btnReRunSummary")?.classList.add("hidden");

    const btnRun = $("btnRunAnalysis");
    const btnReRun = $("btnReRunAnalysis");

    $("companyName").value = task.company || "";

    if (task.status === "running") {
      if (btnRun) {
        btnRun.classList.remove("hidden");
        btnRun.disabled = true;
        btnRun.textContent = "Analysing...";
      }
      if (btnReRun) btnReRun.classList.add("hidden");
      updateActiveModalAnalysisProgress(task);
    } else if (task.status === "completed") {
      if (btnRun) btnRun.classList.hidden = true;
      if (btnReRun) {
        btnReRun.classList.remove("hidden");
        btnReRun.disabled = false;
        btnReRun.textContent = analyseRunLabel(true);
        btnReRun.onclick = () => {
          reRunAnalysis(task.row, task.company, task.files);
        };
      }
      if (task.analysis) task.analysis._company = task.company || "";
      state.lastAnalysis = task.analysis;
      state.questionnaireAnswers = {};
      showAnalysis($("modalBody"), task.analysis, task.row, task.docs_found, task.docs_used);
      wireQuestionnaireButtons();
    } else if (task.status === "failed") {
      if (btnRun) {
        btnRun.classList.remove("hidden");
        btnRun.disabled = false;
        btnRun.textContent = analyseRunLabel();
      }
      if (btnReRun) btnReRun.classList.add("hidden");
      showAnalyseFailure(task);
    }
  }
}

function initTasksPanel() {
  const header = $("tasksPanelHeader");
  const toggle = $("tasksPanelToggle");
  const panel = $("tasksPanel");
  if (!panel) return;

  function doToggle(e) {
    if (e && e.target && e.target.closest && (e.target.closest("#tasksPanelClose") || e.target.closest(".task-item__close"))) {
      return;
    }
    if (e) e.stopPropagation();
    panel.classList.toggle("tasks-panel--collapsed");
    const chevron = $("tasksPanelChevron");
    if (chevron) {
      chevron.textContent = panel.classList.contains("tasks-panel--collapsed") ? "▲" : "▼";
    }
  }

  // Clicking the toggle button minimizes/expands
  if (toggle) toggle.addEventListener("click", doToggle);
  // Clicking the header title area also works
  if (header) header.addEventListener("click", doToggle);

  const closeBtn = $("tasksPanelClose");
  if (closeBtn) {
    closeBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      panel.classList.add("hidden");
      state.tasksPanelUserClosed = true;
    });
  }

  // Event delegation for task item actions (dismiss ✕ and view/open buttons)
  const body = $("tasksPanelBody");
  if (body) {
    body.addEventListener("click", function (e) {
      // Dismiss button (✕)
      const closeBtn = e.target.closest(".task-item__close");
      if (closeBtn) {
        e.stopPropagation();
        const tid = closeBtn.dataset.taskId;
        if (tid) dismissTask(tid);
        return;
      }
      // View / Open button
      const viewBtn = e.target.closest(".task-view-btn");
      if (viewBtn) {
        e.stopPropagation();
        const tid = viewBtn.dataset.taskId;
        if (tid) viewTask(tid);
      }
    });
  }
}

window.viewTask = viewTask;
window.dismissTask = dismissTask;
window.closeAnalyseModal = closeAnalyseModal;
window.closeBidModal = closeBidModal;

function applyPlaceholders(text) {
  if (!text) return "";
  let result = text;
  if (state.resolvedPlaceholders) {
    for (const [tag, val] of Object.entries(state.resolvedPlaceholders)) {
      if (val && val.trim()) {
        result = result.replaceAll(tag, val);
      }
    }
  }
  return result;
}

function renderFormattedMarkdownHtml(text) {
  if (!text) return "";
  // Preview check 20 Nov: the cover letter / summary / methodology / social value / pricing boxes showed raw "|---|"
  // tables and "####" headings, because this renderer only knew bold, ## and ###. Text with a table or a deeper heading
  // goes through the block renderer (which uses _inlineMarkdown for each line, so this cannot loop).
  if (/^\s*\|.*\|\s*$/m.test(String(text)) || /^\s*#{4,6}\s/m.test(String(text))) return _previewMarkdown(text);
  return _inlineMarkdown(text);
}

function _inlineMarkdown(text) {
  if (!text) return "";
  let s = String(text);
  
  // Escape raw special characters except HTML markup we generate
  s = esc(s);
  
  // Format bold text **word** -> <strong>word</strong>
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  
  // Format italic text *word* -> <em>word</em>
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  
  // Format headers ### Heading -> <h4>
  s = s.replace(/^### (.*$)/gim, '<h4 style="color:var(--primary,#1e3a8a); margin:12px 0 6px; font-size:13px; font-weight:700;">$1</h4>');
  s = s.replace(/^## (.*$)/gim, '<h3 style="color:var(--primary,#1e3a8a); margin:14px 0 6px; font-size:14px; font-weight:700;">$1</h3>');
  
  // Format unresolved placeholders [PLACEHOLDER:...], [Add...], [Insert...], [Verify...], [Status...]
  s = s.replace(/(\[(?:PLACEHOLDER|NEEDS INPUT|CONFIRM|Add|Insert|Verify|Status)[^\]]*\])/gi, '<span class="placeholder-highlight">$1</span>');
  
  return s;
}

function countUnresolvedPlaceholdersInText(text) {
  if (!text) return 0;
  // Same pattern as the server's QA gate and Appendix C (tender_app/bid_writer.py PLACEHOLDER_RE), so the
  // count here matches the document (fix plan G9): any [bracketed note], not links, checkboxes or [1].
  const matches = String(text).match(/\[(?!\d+\])(?![xX ]\])(?:(?:NEEDS INPUT|CONFIRM)\b[^\[\]\n]{0,2000}|[^\[\]\n]{2,240})\](?!\()/g);
  return matches ? matches.length : 0;
}

// "143 things to confirm (193 places): ..." - items are counted as the "to confirm" pill counts them, so the two agree.
function placeholderSummary(text, todos) {
  let items = Array.isArray(todos) && todos.length ? todos : null;
  const places = items ? items.reduce((n, it) => n + it.count, 0) : countUnresolvedPlaceholdersInText(text);
  if (!items) {
    const tags = String(text || "").match(/\[(?!\d+\])(?![xX ]\])(?:(?:NEEDS INPUT|CONFIRM)\b[^\[\]\n]{0,2000}|[^\[\]\n]{2,240})\](?!\()/g) || [];
    items = [...new Set(tags)].map((tag) => ({ kind: /^\[NEEDS INPUT/i.test(tag) ? "input" : /^\[CONFIRM/i.test(tag) ? "confirm" : "other" }));
  }
  const input = items.filter((it) => it.kind === "input").length;
  const confirm = items.filter((it) => it.kind === "confirm" || it.kind === "past" || it.kind === "declare").length;
  const other = items.length - input - confirm;
  const parts = [input && `${input} need${input === 1 ? "s" : ""} input`, confirm && `${confirm} need${confirm === 1 ? "s" : ""} confirming`, other && `${other} other gap${other === 1 ? "" : "s"}`].filter(Boolean);
  const where = places > items.length ? ` (in ${places} places)` : "";
  return `${items.length} thing${items.length === 1 ? "" : "s"} to confirm${where}: ${parts.join(", ")}`;
}

async function checkAndWarnUnresolvedPlaceholders(text, onConfirmed, onCancelled, todos) {
  const count = countUnresolvedPlaceholdersInText(text);
  if (count > 0) {
    // window.confirm() is a native, page-blocking modal dialog — it freezes ALL script
    // execution on the tab (including any automation driving it) until a human clicks a
    // button in browser chrome the DOM can't see or dismiss. Generated proposals routinely
    // still have a placeholder or two left unresolved at this point, so this fired on
    // almost every real download attempt and looked exactly like the whole tab hanging.
    // window.showConfirm() is the app's own in-page, non-blocking equivalent.
    const confirmMsg = `This draft still has ${placeholderSummary(text, todos)}.\n\nDo you want to proceed with downloading/copying now, or go back and review first?`;
    const proceed = window.showConfirm
      ? await window.showConfirm(confirmMsg, "⚠️ Unresolved placeholders")
      : window.confirm(confirmMsg);
    // A caller that put a button into a disabled/"Working…" state before calling this needs
    // to hear back on Cancel too, or that button is stuck that way forever — declining used
    // to silently do nothing here, which is exactly that bug (see downloadFullProposalDoc).
    if (proceed) onConfirmed();
    else if (onCancelled) onCancelled();
  } else {
    onConfirmed();
  }
}

function updateResolvedPlaceholders() {
  const inputs = document.querySelectorAll(".placeholder-input");
  inputs.forEach(input => {
    const tag = input.dataset.tag;
    state.resolvedPlaceholders[tag] = input.value;
  });

  // Apply placeholders and format markdown dynamically
  const textBlocks = document.querySelectorAll("[data-original-text]");
  textBlocks.forEach(block => {
    const originalText = block.getAttribute("data-original-text");
    block.innerHTML = renderFormattedMarkdownHtml(applyPlaceholders(originalText));
  });
  // the facts from a past bid stay marked and clickable (refilling the boxes dropped their marks)
  markReusedParagraphs();
}

// S13: true when step 2's documents list (listFor: the company it was drawn for, "" while it loads) does not belong to
// step 1's company (step1)
function bidCompanyMismatch(step1, listFor) {
  return Boolean(step1) && String(listFor || "") !== String(step1);
}
