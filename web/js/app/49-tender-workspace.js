// =============================================================================
//  🚀  FIRST-TIME USER WALKTHROUGH TOUR
// =============================================================================

// A tour step's text as parts: [{ text, tag: "" | "em" | "strong" }], from the step's text with <em> / <strong> marks.
// React draws it in the built app (TourText in frontend/src/screens/Labels.tsx).
function tourTextParts(desc) {
  const parts = [];
  const re = /<(em|strong)>(.*?)<\/\1>/g;
  let at = 0, m;
  while ((m = re.exec(desc))) {
    if (m.index > at) parts.push({ text: desc.slice(at, m.index), tag: "" });
    parts.push({ text: m[2], tag: m[1] });
    at = re.lastIndex;
  }
  if (at < desc.length) parts.push({ text: desc.slice(at), tag: "" });
  return parts;
}

function tourTextHtml(parts) {
  return parts.map((p) => (p.tag ? `<${p.tag}>${esc(p.text)}</${p.tag}>` : esc(p.text))).join("");
}

// The extra blocks the workspace adds under its views (see enhanceView below). The page makes each block's box, with the
// class and data attributes other code looks for, and draws the insides with React (Labels.tsx) or these views:
// Key facts { rows: [{ label, value }] }, Ask the buyer { fold, draft } and the Deep analysis counts { total, done }.
function wsFactsInnerHtml(m) {
  return `<h3 class="ws-extra__h">Key facts</h3><div class="ws-facts">${m.rows.map((r) => `<div class="ws-fact"><span class="ws-fact__k">${esc(r.label)}</span><span class="ws-fact__v">${esc(r.value)}</span></div>`).join("")}</div>`;
}
function wsAskInnerHtml(m) {
  const inner = `<p class="ws-extra__p">Write your question here, copy it, and send it through the buyer's portal message area. TenderFlow does not send messages to buyers.</p>
        <textarea class="ws-ask__text" rows="6" aria-label="Question for the buyer">${esc(m.draft)}</textarea>
        <button type="button" class="btn btn--secondary ws-ask__copy">Copy question</button> <span class="ws-ask__done" aria-live="polite"></span>`;
  return m.fold ? `<summary>Write your own question to the buyer</summary><div class="ws-fold__body">${inner}</div>` : `<h3 class="ws-extra__h">Ask the buyer</h3>${inner}`;
}
function wsKpisInnerHtml(m) {
  return `<div class="ws-kpi"><b>${m.total}</b><span>steps found</span></div>
        <div class="ws-kpi"><b class="ws-kpi__done">${m.done}</b><span>done</span></div><div class="ws-kpi"><b class="ws-kpi__left">${m.total - m.done}</b><span>left</span></div>`;
}
// One block: a <tag class=cls data-…> box whose insides are drawn by TFDraw(name) or by html(m)
function wsExtraBlock(tag, cls, data, name, m, html) {
  const el = document.createElement(tag);
  el.className = cls;
  Object.keys(data).forEach((k) => { if (data[k] != null) el.dataset[k] = data[k]; });
  if (!window.TFDraw || !window.TFDraw(name, el, m)) el.innerHTML = html(m);
  return el;
}

(function initWalkthrough() {
  let activeLsKey = "tf_walkthrough_seen_v2";

  // ── Tour step definitions ──────────────────────────────────────────────────
  // anchor: CSS selector for the element to spotlight (null = centred card)
  // placement: preferred position of tooltip relative to anchor
  const STEPS = [
    {
      anchor: null,           // welcome slide — no spotlight
      icon: "👋",
      title: "Welcome to TenderFlow!",
      desc: "This quick tour will walk you through the key features so you can find and win your first tender in minutes.",
      centered: true,
    },
    {
      anchor: "#rmSearchKeywordInput",
      placement: "bottom",
      icon: "🔍",
      title: "Search Keywords",
      desc: "Type your keywords here — e.g. <em>software, cybersecurity, roads</em>. Separate terms with commas to find tenders that match <strong>any</strong> of them, then press Enter.",
    },
    {
      anchor: "#chipCountries",
      placement: "bottom",
      icon: "🌍",
      title: "Country Filters",
      desc: "Select the countries you want to monitor. TenderFlow searches <strong>21+ portals</strong> including eTenders IE, Find a Tender, Sell2Wales and more.",
    },
    {
      anchor: ".table-wrap",
      placement: "top",
      icon: "📋",
      title: "Results Table",
      desc: "Every matching tender appears here. Click any row to open the detail panel, or double-click to open it full screen. Drag the edge of a column heading to change its width.",
    },
    {
      anchor: "#btnDashboard",
      placement: "right",
      icon: "📊",
      title: "Pipeline Dashboard",
      desc: "Star a tender to add it to your <strong>Pipeline</strong>. Track it through stages — Watching → Bidding → Won. Open your dashboard here.",
    },
    {
      anchor: "#btnDropdownCompanyProfiles",
      placement: "right",
      icon: "🏢",
      title: "Company Profiles & FIT Score",
      desc: "Open <strong>Company profiles</strong> in the sidebar to describe your capabilities. TenderFlow's AI will then score every tender for fit and highlight the best opportunities.",
    },
    {
      anchor: "#btnAnswerBank",
      placement: "right",
      icon: "📝",
      title: "Answer Bank",
      desc: "Store reusable answers to common tender questions. The AI uses these when drafting bid responses, saving you hours on every submission.",
    },
    {
      anchor: null,           // finish slide
      icon: "🎉",
      title: "You're all set!",
      desc: "Start by entering keywords in the search bar and selecting your countries. Good luck with your tenders!",
      centered: true,
      finishBtn: true,
    },
  ];

  const TOOLTIP_GAP = 14;   // px between spotlight and tooltip
  const TOOLTIP_MARGIN = 16; // min distance from viewport edges

  let currentStep = 0;
  let _overlay, _spotlight, _tooltip, _progressBar, _stepLabel,
      _icon, _title, _desc, _skipBtn, _backBtn, _nextBtn;

  function markSeen() {
    try { localStorage.setItem(activeLsKey, "1"); } catch {}
  }

  function getEls() {
    _overlay     = document.getElementById("walkthroughOverlay");
    _spotlight   = document.getElementById("wtSpotlight");
    _tooltip     = document.getElementById("wtTooltip");
    _progressBar = document.getElementById("wtProgressBar");
    _stepLabel   = document.getElementById("wtStepLabel");
    _icon        = document.getElementById("wtIcon");
    _title       = document.getElementById("wtTitle");
    _desc        = document.getElementById("wtDesc");
    _skipBtn     = document.getElementById("wtSkip");
    _backBtn     = document.getElementById("wtBack");
    _nextBtn     = document.getElementById("wtNext");
  }

  function renderStep(index) {
    const step = STEPS[index];
    const total = STEPS.length;

    // Progress bar + label
    _progressBar.style.width = `${((index + 1) / total) * 100}%`;
    _stepLabel.textContent = `${index + 1} / ${total}`;

    // Animate icon change
    _icon.style.animation = "none";
    _icon.offsetWidth; // reflow
    _icon.style.animation = "";
    _icon.textContent = step.icon;
    _title.textContent = step.title;
    const descParts = tourTextParts(step.desc);
    if (!window.TFDraw || !window.TFDraw("tourText", _desc, { parts: descParts })) _desc.innerHTML = tourTextHtml(descParts);

    // Back button
    _backBtn.style.display = index === 0 ? "none" : "";

    // Next / Finish button label
    if (step.finishBtn) {
      _nextBtn.textContent = "🎉 Get started";
    } else {
      _nextBtn.textContent = index === total - 1 ? "Finish" : "Next →";
    }

    positionForStep(step);
  }

  function positionForStep(step) {
    // Centred welcome / finish cards
    if (step.centered || !step.anchor) {
      _spotlight.style.cssText = "top:0;left:0;width:0;height:0;box-shadow:none;outline:none;";
      _tooltip.className = "wt-tooltip wt-tooltip--centered";
      _tooltip.style.cssText = "";
      return;
    }

    // Find anchor element
    const anchorEl = document.querySelector(step.anchor);
    if (!anchorEl) {
      // Fallback: centre the card
      _spotlight.style.cssText = "top:0;left:0;width:0;height:0;box-shadow:none;outline:none;";
      _tooltip.className = "wt-tooltip wt-tooltip--centered";
      _tooltip.style.cssText = "";
      return;
    }

    const rect = anchorEl.getBoundingClientRect();
    const pad = 6; // spotlight padding around the element

    // Position spotlight
    _spotlight.style.top    = `${rect.top - pad}px`;
    _spotlight.style.left   = `${rect.left - pad}px`;
    _spotlight.style.width  = `${rect.width + pad * 2}px`;
    _spotlight.style.height = `${rect.height + pad * 2}px`;
    _spotlight.style.boxShadow = "0 0 0 9999px rgba(0,0,0,0.62)";
    _spotlight.style.outline = "2.5px solid rgba(99,102,241,0.7)";
    _tooltip.className = "wt-tooltip";

    // Calculate tooltip position after a microtask (so dimensions are known)
    requestAnimationFrame(() => {
      const tw = _tooltip.offsetWidth  || 340;
      const th = _tooltip.offsetHeight || 180;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pl = step.placement || "bottom";

      let top, left;

      if (pl === "bottom") {
        top  = rect.bottom + pad + TOOLTIP_GAP;
        left = rect.left + rect.width / 2 - tw / 2;
      } else if (pl === "top") {
        top  = rect.top - th - TOOLTIP_GAP;
        left = rect.left + rect.width / 2 - tw / 2;
      } else if (pl === "right") {
        top  = rect.top + rect.height / 2 - th / 2;
        left = rect.right + TOOLTIP_GAP;
      } else { // left
        top  = rect.top + rect.height / 2 - th / 2;
        left = rect.left - tw - TOOLTIP_GAP;
      }

      // Clamp to viewport
      left = Math.max(TOOLTIP_MARGIN, Math.min(left, vw - tw - TOOLTIP_MARGIN));
      top  = Math.max(TOOLTIP_MARGIN, Math.min(top,  vh - th - TOOLTIP_MARGIN));

      _tooltip.style.top  = `${top}px`;
      _tooltip.style.left = `${left}px`;
      _tooltip.style.transform = "";
    });
  }

  function advance() {
    if (currentStep < STEPS.length - 1) {
      currentStep++;
      renderStep(currentStep);
    } else {
      endTour();
    }
  }

  function retreat() {
    if (currentStep > 0) {
      currentStep--;
      renderStep(currentStep);
    }
  }

  function endTour() {
    markSeen();
    _overlay.classList.add("hidden");
    // If profile dropdown was opened to spotlight it, close it
    const profileMenu = document.getElementById("profileDropdownMenu");
    if (profileMenu) profileMenu.classList.remove("open");
  }

  function startTour() {
    getEls();
    if (!_overlay) return;

    // The tour spotlights the base Tender search page — close any open
    // section (Company profiles, Answer bank, Pipeline, etc.) first so
    // its anchors aren't hidden behind a modal.
    document.getElementById("navSearch")?.click();

    currentStep = 0;
    _overlay.classList.remove("hidden");
    renderStep(0);

    _nextBtn.addEventListener("click", advance);
    _backBtn.addEventListener("click", retreat);
    _skipBtn.addEventListener("click", endTour);

    // Allow pressing Escape to skip
    document.addEventListener("keydown", function onKey(e) {
      if (e.key === "Escape") { endTour(); document.removeEventListener("keydown", onKey); }
      if (e.key === "ArrowRight" || e.key === "Enter") advance();
      if (e.key === "ArrowLeft") retreat();
    });

    // Reposition on resize
    window.addEventListener("resize", () => {
      if (!_overlay.classList.contains("hidden")) {
        positionForStep(STEPS[currentStep]);
      }
    }, { passive: true });
  }

  const landedElsewhere = !/^\/(index\.html)?$/.test(location.pathname);

  window.maybeTriggerWalkthroughForUser = function(userIdentifier) {
    const key = (userIdentifier || state.username || state.email || "user").toLowerCase().trim();
    activeLsKey = `tf_walkthrough_seen_v2_${key}`;
    if (!landedElsewhere && !localStorage.getItem(activeLsKey)) {
      setTimeout(() => {
        startTour();
      }, 1000);
    }
  };

  // Expose globally so the profile menu / help button can re-trigger it
  window.startWalkthrough = function() {
    const key = (state.username || state.email || "user").toLowerCase().trim();
    activeLsKey = `tf_walkthrough_seen_v2_${key}`;
    localStorage.removeItem(activeLsKey); // reset "seen" flag so tour shows fully
    startTour();
  };
})();

// Instant hover tooltip for the search chips (the full search when the chip's text is cut short)
(function initQHoverTooltip() {
  function setup() {
    const tooltip = $("qHoverTooltip");
    if (!tooltip) return;

    // Ensure tooltip is at top-level body for unconstrained fixed positioning
    if (tooltip.parentElement !== document.body) {
      document.body.appendChild(tooltip);
    }

    let activeTarget = null;

    function hideTooltip() {
      activeTarget = null;
      tooltip.classList.add("hidden");
    }

    function positionTooltip(targetEl, text) {
      if (!targetEl || !text) {
        hideTooltip();
        return;
      }
      activeTarget = targetEl;
      tooltip.textContent = text;
      tooltip.classList.remove("hidden");
      tooltip.style.visibility = "hidden";
      tooltip.style.display = "block";

      const targetRect = targetEl.getBoundingClientRect();
      const tooltipRect = tooltip.getBoundingClientRect();
      const gap = 6;

      // 1. Vertical placement: anchor directly relative to hovered element
      // Try just above with a small offset (6px gap)
      let top = targetRect.top - tooltipRect.height - gap;
      if (top < 8) {
        // If not enough room above, position below
        top = targetRect.bottom + gap;
      }

      // 2. Horizontal placement: centered relative to target element
      let left = targetRect.left + (targetRect.width - tooltipRect.width) / 2;

      // 3. Boundary constraints: keep the tooltip inside the window
      const minLeft = 8;
      const maxLeft = window.innerWidth - tooltipRect.width - 8;

      if (maxLeft >= minLeft) {
        left = Math.max(minLeft, Math.min(left, maxLeft));
      } else {
        left = minLeft;
      }

      tooltip.style.top = `${Math.round(top)}px`;
      tooltip.style.left = `${Math.round(left)}px`;
      tooltip.style.visibility = "visible";
    }

    // Tooltip handlers for search chips (event delegation on document)
    document.addEventListener("mouseover", (e) => {
      const chip = e.target.closest(".search-chip");
      if (!chip) return;
      // Do not trigger tooltip if hovering the remove button
      if (e.target.closest("[data-remove], [data-remove-recent]")) {
        hideTooltip();
        return;
      }
      const rawText = (chip.dataset.q || chip.querySelector(".search-chip__text")?.textContent || "").trim();
      const scopeLabel = chip.dataset.scopeLabel;
      const fullText = scopeLabel && scopeLabel !== "All" ? `${rawText} (${scopeLabel})` : rawText;
      if (fullText) {
        positionTooltip(chip, fullText);
      }
    });

    document.addEventListener("mouseout", (e) => {
      const chip = e.target.closest(".search-chip");
      if (chip) {
        const related = e.relatedTarget;
        if (related && chip.contains(related)) return;
        if (activeTarget === chip) {
          hideTooltip();
        }
      }
    });

    // Hide tooltip on scroll or window resize
    window.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("resize", hideTooltip);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setup);
  } else {
    setup();
  }
})();

// ── Tender workspace: Summary, Clarifications, Bid response and Deep analysis open as full pages ──
// The existing overlays keep their content and logic (see workspace.css); this adds one header with the tender and four tabs.

// The header (.ws-bar) from a plain model: { crumb, title, company, buyer, source, deadline: { kind: "notice" } |
// { kind: "when", text, title } | { kind: "none" }, tabs: [{ view, label, selected, title }] }. React draws it in the
// built app (WsBar in frontend/src/screens/WsBar.tsx); buildBar() below adds the listeners after each draw.
function wsSourceName(row) {   // "find_tender" stood in the header of everything opened from History (live, 29 Dec)
  if (row.source === "custom") return "Added by you";
  return String(row.source_label || SOURCES_LABEL[row.source] || row.source || "").replace(/_/g, " ");
}
function wsBarHtml(m) {
  const d = m.deadline;
  const when = d.kind === "notice" ? `<span class="ws-chip ws-chip--notice" title="A pre-market notice: nothing can be submitted yet">Notice · not open for bids</span>`
    : d.kind === "when" ? `<span class="ws-chip ws-chip--when"${d.title ? ` title="${esc(d.title)}"` : ""}>Closes ${esc(d.text)}</span>`
      + (d.entered ? `<span class="ws-chip ws-chip--dlnote">From the tender documents · you entered ${esc(d.entered)}`
        + ` <button type="button" class="ws-chip__btn" data-ws-use-entered title="Use the date you entered for this tender everywhere">Use ${esc(d.entered)}</button></span>` : "")
      : `<span class="ws-chip">No deadline stated</span>`;
  return `
      <div class="ws-bar__top">
        <button type="button" class="ws-bar__back" data-ws-back>&larr; Back to results</button>
        <span class="ws-bar__crumb">Tender search / ${esc(m.crumb)}</span>
      </div>
      <h1 class="ws-bar__title">${esc(m.title)}</h1>
      <div class="ws-bar__chips">
        ${m.company ? `<span class="ws-chip ws-chip--company" data-ws-company title="Every tab of this tender (Summary, Clarifications, Bid response) is worked on as this company. Change it in the company box of the Bid response tab.">Bidding as: <strong>${esc(m.company)}</strong></span>` : ""}
        ${m.buyer ? `<span class="ws-chip">${esc(m.buyer)}</span>` : ""}
        ${m.source ? `<span class="ws-chip">${esc(m.source)}</span>` : ""}
        ${when}
      </div>
      <div class="ws-tabs" role="tablist" aria-label="Tender views">
        ${m.tabs.map(t => `<button type="button" class="ws-tab" role="tab" data-ws-view="${esc(t.view)}" aria-selected="${t.selected}" title="${esc(t.title)}">${esc(t.label)}</button>`).join("")}
      </div>`;
}

(function () {
  // 8 Dec re-test T3: the Summary tab runs as soon as it opens, so its cost is on the tab
  // The tab's tooltip. The prices can arrive after the header is drawn, so it is filled again on hover (round 2: the
  // Summary tab showed an empty tooltip).
  function wsTabHow(view) {
    const kind = { summary: "summary", clarifications: "analyse", bid: "proposal" }[view];
    const cost = kind && typeof creditCostText === "function" ? creditCostText(kind) : "";
    if (view === "summary") return cost ? `Opening the Summary uses ${cost} the first time; a saved Summary is shown again free.`
      : "The tender's key facts, fit and deadlines. A saved Summary is shown again free.";
    if (view === "analysis") return "A deeper read of the tender documents, section by section.";
    return cost ? `A run here uses ${cost}; opening the page is free.` : "Opening the page is free; you are told the cost before a run.";
  }
  const VIEWS = [
    ["summary", "Summary", "btnSummary"],
    ["clarifications", "Clarifications", "btnAnalyse"],
    ["bid", "Bid response", "btnReadyBid"],
    ["analysis", "Deep analysis", "btnDeepAnalysis"],
  ];
  const OVERLAYS = ["analyseModal", "bidModal"];

  function currentRow() {
    if (!state.activeKey) return window._detailRow || null;
    return window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || (state.pipeline || {})[state.activeKey] || null;
  }
  function activeView(overlayId) {
    if (overlayId === "bidModal") return "bid";
    const t = ($("modalTitle")?.textContent || "").trim();
    if (/^Tender Summary/i.test(t)) return "summary";
    if (/^Deep analysis/i.test(t)) return "analysis";
    return "clarifications";
  }
  function closeOverlay(overlayId) {
    if (overlayId === "bidModal") closeBidModal(); else closeAnalyseModal();
  }
  // What the reader had typed or attached on a tender, kept while they look at its other tabs.
  const kept = new Map();
  function openView(view, fromOverlay) {
    const btn = VIEWS.find(v => v[0] === view);
    if (!btn) return;
    // The tender of the page being left. The hidden buttons of the results list work only for a tender picked there:
    // from a custom tender they did nothing, and the reader landed on Tender search (client report, 5 Dec).
    const row = fromOverlay === "bidModal" ? _bidRow
      : (activeView(fromOverlay) === "analysis" ? window._deepPageRow : _analyseRow) || currentRow();
    if (!row) { closeOverlay(fromOverlay); $(btn[2])?.click(); return; }
    const key = rowKey(row);
    const have = kept.get(key) || {};
    if (fromOverlay === "bidModal") {
      have.company = $("bidCompanyProfileSelect")?.value || have.company;
      have.files = (state.bidUploadedFiles || []).slice();
      have.companyFiles = (state.bidCompanyFiles || []).slice();
      have.text = $("bidTenderText")?.value || "";
    } else {
      have.company = rememberedBidProfile(key) || $("analyseCompanyProfileSelect")?.value || have.company;
    }
    kept.set(key, have);
    rememberBidProfile(key, have.company);
    // A page opened from History goes back to History when it is closed; moving to another tab is not closing it.
    const backToHistory = state._returnToHistory;
    state._returnToHistory = false;
    closeOverlay(fromOverlay);
    state._returnToHistory = backToHistory;
    if (view === "summary") openSummaryModal(row);
    else if (view === "clarifications") openAnalyseModal(row);
    else if (view === "bid") openBidModal(row);
    else openDeepModal(row);
    if (view === "bid") {
      if (have.company) setBidProfile(have.company);
      if (have.files) { state.bidUploadedFiles = have.files.slice(); renderBidUploadedFiles(); }
      if (have.companyFiles) state.bidCompanyFiles = have.companyFiles.slice();
      if (have.text && $("bidTenderText")) $("bidTenderText").value = have.text;
    } else {
      const sel = $("analyseCompanyProfileSelect");
      if (sel && have.company) { sel.value = String(have.company); syncAnalyseCompanyNameInput(); }
      if (view === "clarifications" && have.files && !(state.uploadedFiles || []).length) {
        state.uploadedFiles = have.files.slice(); // a custom tender's documents are what there is to analyse
        renderUploadedFiles();
      }
    }
  }
  // Live re-test 15 Dec: a bid reopened from History opens on Bid response, so the header said "No deadline stated" until
  // the Summary tab was opened, even with a saved Summary giving the date. A tender with no deadline asks once for its
  // saved Summary (free: never runs one) and, when that has a date, the header shows it.
  const summaryDateAsked = new Set();
  function askSavedSummaryDate(row, targets) {
    if (!row.source || !row.resource_id || typeof applySummaryDeadline !== "function") return;
    const key = `${row.source}|${row.resource_id}`;
    if (summaryDateAsked.has(key)) return;
    summaryDateAsked.add(key);
    const q = new URLSearchParams({ source: row.source, resource_id: String(row.resource_id), lang: (typeof state !== "undefined" && state.lang) || "en" });
    fetch(`/api/summary/saved?${q}`).then(r => (r.ok ? r.json() : null)).then(d => {
      if (!d || !d.saved || !d.summary) return;
      let changed = false;
      targets.forEach(t => {
        if (t && t.source === row.source && String(t.resource_id) === String(row.resource_id)) changed = applySummaryDeadline(t, d.summary) || changed;
      });
      if (changed) sync();
    }).catch(() => { /* the header keeps "No deadline stated" */ });
  }
  function buildBar(overlay) {
    const modal = overlay.querySelector(":scope > .modal");
    if (!modal) return;
    let bar = modal.querySelector(":scope > .ws-bar");
    // The overlay's own tender first (a bid opened from History has no open details panel behind it).
    const own = overlay.id === "bidModal" ? (typeof _bidRow !== "undefined" ? _bidRow : null)
      : (activeView(overlay.id) === "analysis" && window._deepPageRow)
        || (typeof _analyseRow !== "undefined" && _analyseRow) || (typeof _deepRow !== "undefined" ? _deepRow : null);
    const cur = currentRow();
    const row = own && own.title ? { ...(cur && cur.title === own.title ? cur : {}), ...own } : cur;
    const view = activeView(overlay.id);
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "ws-bar";
      modal.insertBefore(bar, modal.firstChild);
    }
    window._wsCompanyRow = row || null;
    if (row && !(row.submission_deadline && String(row.submission_deadline).trim())) askSavedSummaryDate(row, [own, cur]);
    const rawWhen = row && row.submission_deadline ? String(row.submission_deadline).trim() : "";
    // an item opened from History brings the stored notice's closing date (known_deadline)
    const when = /^[-–—.\s]*$|^(unknown|not stated|n\/a)/i.test(rawWhen) ? String((row && row.known_deadline) || "") : rawWhen;
    const notice = isPreMarketNotice(row);
    const whenTitle = row && row.form_deadline && row.deadline_source === "documents" ? `From the tender documents (you entered ${enteredDate(row.form_deadline)})`
      : row && row.deadline_source === "user" ? "The date you set with Change deadline"
        : row && row.deadline_source === "summary" ? "From the tender summary" : "";
    const m = {
      crumb: String((row && row.title) || (row && (row.reference || row.resource_id)) || "").slice(0, 70),
      title: String((row && row.title) || "Tender"),
      company: String(wsCompanyName(row) || ""),
      buyer: String((row && row.contracting_authority) || (typeof _lastProposal !== "undefined" && _lastProposal && _lastProposal.buyer_name) || ""),
      source: row ? wsSourceName(row) : "",
      deadline: notice ? { kind: "notice" }
        : when ? { kind: "when", text: String(typeof noticeDate === "function" ? noticeDate(when) : when), title: whenTitle,
          // v5 D3: the documents' date replaced the one entered: said beside it, with a button to keep the entered one
          entered: row && row.form_deadline && row.deadline_source === "documents" && isCustomTender(row)
            && deadlineOtherDay(row.form_deadline, row.submission_deadline) ? String(enteredDate(row.form_deadline)) : "" }
          : { kind: "none" },
      tabs: VIEWS.map(v => ({ view: v[0], label: v[1], selected: v[0] === view, title: wsTabHow(v[0]) })),
    };
    if (!window.TFDraw || !window.TFDraw("wsBar", bar, m)) bar.innerHTML = wsBarHtml(m);
    bar.querySelector("[data-ws-back]").addEventListener("click", () => closeOverlay(overlay.id));
    bar.querySelector("[data-ws-use-entered]")?.addEventListener("click", (e) => { e.preventDefault(); useEnteredDeadline(row); });
    bar.querySelectorAll("[data-ws-view]").forEach(b => b.addEventListener("mouseenter", () => { b.setAttribute(b.hasAttribute("title") ? "title" : "data-tip", wsTabHow(b.dataset.wsView)); }));
    bar.querySelectorAll("[data-ws-view]").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.wsView !== view) openView(b.dataset.wsView, overlay.id);
    }));
  }
  // The page fills the area to the right of the left menu and below the top bar, so credits and the menu stay visible.
  function placeBelowChrome() {
    const head = document.querySelector(".tf-masthead");
    const rail = document.querySelector(".tf-rail");
    // In full screen results the list covers the top bar and the menu, so the page takes the whole window; otherwise the
    // list's header and the tender panel's header showed in the gap above and left of it.
    const full = document.body.classList.contains("results-fullscreen");
    const top = !full && head ? Math.max(0, Math.round(head.getBoundingClientRect().bottom)) : 0;
    const left = !full && rail && rail.offsetParent !== null ? Math.max(0, Math.round(rail.getBoundingClientRect().right)) : 0;
    document.documentElement.style.setProperty("--ws-top", top + "px");
    document.documentElement.style.setProperty("--ws-left", left + "px");
    const wb = document.querySelector(".ws-page .ws-bar");
    if (wb) document.documentElement.style.setProperty("--ws-bar-h", Math.round(wb.getBoundingClientRect().height) + "px");
  }
  function sync() {
    placeBelowChrome();
    let any = false;
    OVERLAYS.forEach(id => {
      const o = $(id);
      if (!o) return;
      const open = !o.classList.contains("hidden");
      if (o.classList.contains("ws-page") !== open) o.classList.toggle("ws-page", open);
      if (open) { any = true; buildBar(o); }
    });
    if (document.body.classList.contains("ws-open") !== any) document.body.classList.toggle("ws-open", any);
    try { enhanceView(); } catch (_) { /* the page works without the extra block */ }   // the header may name a new tender
  }
  // The three views each get one extra block from the design: Summary a key-facts card, Clarifications an "Ask the buyer" box,
  // Deep analysis a row of counts. They are added to what the existing renderers draw, so those stay as they are.
  function factRow(label, value) {
    return value ? [{ label, value: String(value) }] : [];
  }
  // CQ-R5.4: the "Ask the buyer" box is for the tender on this page: its title as the page header shows it, the
  // buyer's own reference, the named contact and deadline, and the first question not yet sent, once the analysis of
  // this tender is on screen. Never the last tender opened, never an empty "Regarding the tender".
  function askBuyerDraft(row, body, overlay) {
    const barTitle = ((overlay && overlay.querySelector(".ws-bar__title")) || {}).textContent || "";
    const title = tidyName(row.title || row.tender_title || row.name || (barTitle.trim() !== "Tender" ? barTitle.trim() : ""));
    const shown = body.querySelector(".analysis-section");
    const a = state.lastAnalysis && shown ? state.lastAnalysis : null;
    const w = (a && a.clarification_window) || {};
    const refs = (a && a.fact_sheet && a.fact_sheet.buyer_reference && a.fact_sheet.buyer_reference.values) || [];
    const ref = (refs[0] && refs[0].value) || row.reference || row.buyer_reference || (typeof refFromFileNames === "function" ? refFromFileNames((a && a.documents_read) || []) : "");
    const named = w.addressee && !/@/.test(w.addressee) ? String(w.addressee).split(/\s*[,(]/)[0] : "";
    const to = tidyName(named || row.contracting_authority || row.authority_name || row.authority || row.buyer || "");
    const qs = ((a && a.questions_table) || []).filter(q => q && q.include !== false && (q.status || "draft") === "draft");
    const first = qs.find(q => q.send_first) || qs[0];
    const ask = first ? String(first.question || "").replace(/\s+/g, " ").trim() : "[Write your question here]";
    const deadline = w.deadline && w.status !== "closed" ? ` We note the clarification deadline of ${w.deadline}.` : "";
    return `Dear ${to || "Procurement Team"},\n\n`
      + `${title ? `Regarding "${title}"` : "Regarding this tender"}${ref ? ` (Ref ${ref})` : ""}, could you please clarify the following?${deadline}\n\n`
      + `1. ${ask}\n\nKind regards`;
  }
  function enhanceView() {
    const body = $("modalBody");
    const overlay = $("analyseModal");
    if (!body || !overlay || overlay.classList.contains("hidden")) return;
    const view = activeView("analyseModal");
    // Batch C5: the tender this page is for (the Clarifications row), not the last tender opened elsewhere
    const row = (typeof _analyseRow !== "undefined" && _analyseRow) || currentRow() || {};
    const shownTitle = ((overlay.querySelector(".ws-bar__title") || {}).textContent || "").trim();
    const key = (rowKey(row) || String(row.title || row.tender_title || "")) + "|" + shownTitle;
    // Outstanding issues 18 Dec, N10: the notice banner had no key, so on a notice's Summary (the Run Summary step) it never
    // matched, was removed and added again, and each change woke this observer: an endless loop that froze the tab.
    const extras = Array.from(body.querySelectorAll(":scope > .ws-extra"));
    if (extras.length && extras.every(e => e.dataset.view === view && e.dataset.key === key)) return;
    body.querySelectorAll(":scope > .ws-extra").forEach(e => e.remove());
    if (body.querySelector(".modal-placeholder, .analysis-loading")) return;
    const banner = () => isPreMarketNotice(row)
      ? wsExtraBlock("div", "ws-extra ws-extra--notice", { notice: "pre_market", view, key }, "noticeBanner", preMarketBannerModel(row, view !== "summary"), noticeBannerInnerHtml)
      : null;
    const first = (...els) => body.prepend(...els.filter(Boolean));
    if (view === "summary") {
      const rows = [
        factRow("Buyer", row.contracting_authority || row.authority_name || row.authority || row.buyer),
        factRow("Deadline", isPreMarketNotice(row) ? "None: a notice, not open for bids" : noticeDate(row.submission_deadline || row.deadline)),
        factRow("Value", (row.estimated_value || row.value) ? formatValue(row.estimated_value || row.value, row.source) : ""),
        factRow("Portal", row.source_label || row.source),
        factRow("Reference", row.reference || row.resource_id),
      ].flat();
      const notice = banner();
      if (!rows.length && !notice) return;
      // 8 Dec UI refresh: a Summary result has its own key-facts card at the top; this one only fills the empty page
      if (body.querySelector(".ws-overview")) { first(notice); return; }
      first(notice, rows.length ? wsExtraBlock("div", "ws-extra ws-extra--facts", { view: "summary", key }, "wsFacts", { rows }, wsFactsInnerHtml) : null);
    } else if (view === "clarifications") {
      const m = { fold: false, draft: String(askBuyerDraft(row, body, overlay) ?? "") };
      // 8 Dec UI refresh: with a result on screen the results come first; the box for one's own question is folded below
      if (body.querySelector(".ws-overview")) {
        first(banner());
        body.append(wsExtraBlock("details", "ws-extra ws-fold ws-extra--ask", { view: "clarifications", key }, "wsAsk", { ...m, fold: true }, wsAskInnerHtml));
        return;
      }
      first(banner(), wsExtraBlock("div", "ws-extra ws-extra--ask", { view: "clarifications", key }, "wsAsk", m, wsAskInnerHtml));
    } else if (view === "analysis") {
      const all = body.querySelectorAll(".deep-check");
      const notice = banner();
      if (!all.length && !notice) return;
      if (!all.length) { first(notice); return; }
      const done = Array.from(all).filter(b => b.checked).length;
      first(notice, wsExtraBlock("div", "ws-extra ws-extra--kpis", { view: "analysis", key }, "wsKpis", { total: all.length, done }, wsKpisInnerHtml));
    }
  }
  function startViewExtras() {
    const body = $("modalBody");
    if (!body) return;
    // A safety net against any other redraw loop: at most 20 redraws in a row before the page gets a chance to paint
    let burst = 0;
    new MutationObserver(() => {
      if (burst++ > 20) return;
      if (burst === 1) setTimeout(() => { burst = 0; }, 0);
      try { enhanceView(); } catch (_) { /* the page works without the extra block */ }
    }).observe(body, { childList: true });
    body.addEventListener("click", e => {
      const b = e.target.closest && e.target.closest(".ws-ask__copy");
      if (!b) return;
      const ta = body.querySelector(".ws-ask__text"), msg = body.querySelector(".ws-ask__done");
      const done = ok => { if (msg) msg.textContent = ok ? "Copied." : "Select the text and copy it."; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(() => done(true), () => { ta.select(); done(false); });
      else { ta.select(); done(false); }
    });
    body.addEventListener("change", e => {
      if (!(e.target.classList && e.target.classList.contains("deep-check"))) return;
      const all = body.querySelectorAll(".deep-check"), n = Array.from(all).filter(b => b.checked).length;
      const box = body.querySelector(":scope > .ws-extra--kpis");
      if (box && box.dataset.react && window.TFDraw && window.TFDraw("wsKpis", box, { total: all.length, done: n })) return;
      const d = body.querySelector(".ws-kpi__done"), l = body.querySelector(".ws-kpi__left");
      if (d) d.textContent = n;
      if (l) l.textContent = all.length - n;
    });
  }
  function start() {
    startViewExtras();
    OVERLAYS.forEach(id => {
      const o = $(id);
      if (o) new MutationObserver(sync).observe(o, { attributes: true, attributeFilter: ["class"] });
    });
    const t = $("modalTitle");
    if (t) new MutationObserver(sync).observe(t, { childList: true, characterData: true, subtree: true });
    new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });   // menu collapse
    window.addEventListener("resize", placeBelowChrome);
    // Going somewhere else (a left-menu page, a new custom tender, the browser's back button) leaves the tender page first,
    // otherwise the new page opens hidden behind it.
    function leaveTenderPage() {
      OVERLAYS.forEach(id => {
        const o = $(id);
        if (o && !o.classList.contains("hidden")) closeOverlay(id);
      });
    }
    document.addEventListener("click", e => {
      const hit = e.target.closest && e.target.closest(".tf-rail .tf-nav, .tf-rail a, #btnUploadCustomTender");
      if (hit && !hit.closest(".tf-rail__collapse-btn")) leaveTenderPage();
    }, true);
    window.addEventListener("popstate", leaveTenderPage);
    startLayerHistory();
    sync();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();


// ── Browser Back steps out one layer at a time (live retest 7.5) ─────────────────────────────────────────────────────
// The tender details panel and a tender's Summary / Bid response page are layers over a page with no address of their own,
// so Back closed them all at once and left the page. Each open layer now has a history entry (same address,
// state.tfLayers = how many layers are open), and Back closes the top one only. A layer closed another way (its x, Escape,
// "Back to results", a sidebar page) takes its entry off again quietly, so the next Back is not spent on nothing.
const TF_WS_LAYERS = ["analyseModal", "bidModal"];

// Which open layers to close so that at most `keep` stay: the Summary / Bid page first, then the details panel under it
function tfLayersToClose(open, keep) {
  let depth = (open.details ? 1 : 0) + (open.ws.length ? 1 : 0);
  const out = [];
  if (open.ws.length && depth > keep) { out.push(...open.ws); depth--; }
  if (open.details && depth > keep) out.push("expandModal");
  return out;
}

function startLayerHistory() {
  if (typeof history === "undefined" || typeof history.pushState !== "function") return;
  const shownId = (id) => { const el = $(id); return Boolean(el) && !el.classList.contains("hidden"); };
  const openNow = () => ({ details: shownId("expandModal"), ws: TF_WS_LAYERS.filter(shownId) });
  const depthOf = (o) => (o.details ? 1 : 0) + (o.ws.length ? 1 : 0);
  const ours = (s) => Boolean(s && typeof s === "object" && typeof s.tfLayers === "number");
  const plain = (s) => { const c = { ...s }; delete c.tfLayers; delete c.tfAddr; return Object.keys(c).length ? c : null; };
  // hrefAtOpen: the address when a layer opened. Opening the details panel from Pipeline closes Pipeline, and the page then
  // takes a new address (/pipeline -> /) about 0.1 s later; that new entry is the panel's own, so Back from it reopens
  // Pipeline through the page's routing, as before.
  let silent = 0, timer = 0, layerHref = "", hrefAtOpen = "", lastDepth = 0;

  // After a reload no layer is open, so the entry must not claim one
  if (ours(history.state)) history.replaceState(plain(history.state), "");
  // A page that sets its address in place (same address) keeps the entry's layer count; a new address is a new page
  const prevReplace = history.replaceState;
  history.replaceState = function (st, title, url) {
    const cur = history.state;
    let same = url == null;
    if (!same) { try { same = new URL(url, location.href).href === location.href; } catch (_) { same = false; } }
    if (same && ours(cur) && !ours(st) && (st == null || typeof st === "object")) {
      st = { ...(st || {}), tfLayers: cur.tfLayers };
      if (cur.tfAddr) st.tfAddr = true;
    }
    return prevReplace.call(history, st, title, url);
  };
  // The page's new address can land after the 0.4 s wait (local re-test 17 Dec: Pipeline -> a tender, 1 run in 3): the
  // layer's entry was already pushed on /pipeline, and the page's push came on top of it, so Back closed the details on
  // Tender search and only a third Back reached Pipeline. The new entry now stands for the layers, and the one under it is
  // a plain page entry again, as when the address lands in time. shell.js binds this push at its start, after this one.
  const prevPush = history.pushState;
  history.pushState = function (st, title, url) {
    const cur = history.state;
    let other = url != null;
    if (other) { try { other = new URL(url, location.href).href !== location.href; } catch (_) { other = false; } }
    if (other && ours(cur) && !ours(st) && (st == null || typeof st === "object") && depthOf(openNow()) >= cur.tfLayers) {
      prevReplace.call(history, plain(cur), "");
      st = { ...(st || {}), tfLayers: cur.tfLayers, tfAddr: true };
    }
    return prevPush.call(history, st, title, url);
  };

  function reconcile() {
    timer = 0;
    if (silent) return;   // our own step back has not landed yet
    const want = depthOf(openNow());
    const st = history.state;
    let have = ours(st) ? st.tfLayers : 0;
    const moved = hrefAtOpen && location.href !== hrefAtOpen;
    hrefAtOpen = "";
    if (want > have) {
      if (!have) layerHref = location.href;
      if (moved && !ours(st)) {   // the layer came with its own new address: that entry stands for it
        prevReplace.call(history, { ...(st && typeof st === "object" ? st : {}), tfLayers: have + 1, tfAddr: true }, "");
        have++;
      }
      for (let n = have + 1; n <= want; n++) history.pushState({ tfLayers: n }, "");
    } else if (want < have) {
      if (st.tfAddr) {   // a page address, not an entry of ours: keep it, it just no longer stands for a layer
        prevReplace.call(history, want ? { ...st, tfLayers: want } : plain(st), "");
        return;
      }
      silent++;
      history.back();
    }
  }
  // 0.4 s lets a page's own address change land first (see hrefAtOpen)
  const schedule = () => { if (!timer) timer = setTimeout(reconcile, 400); };
  const onLayerChange = () => {
    const d = depthOf(openNow());
    if (d > lastDepth && !hrefAtOpen) hrefAtOpen = location.href;
    lastDepth = d;
    schedule();
  };
  ["expandModal", ...TF_WS_LAYERS].forEach((id) => {
    const el = $(id);
    if (el) new MutationObserver(onLayerChange).observe(el, { attributes: true, attributeFilter: ["class"] });
  });

  // Runs from the listener added while app.js loads (below), before the shell's and the tender page's own handlers
  _tfLayerPop = (e) => {
    if (silent) { silent--; e.stopImmediatePropagation(); schedule(); return; }
    const keep = ours(e.state) ? e.state.tfLayers : 0;
    const close = tfLayersToClose(openNow(), keep);
    schedule();   // a stale entry (its layer was closed by a sidebar page) is stepped over
    if (!close.length) return;   // nothing of ours to close: the page's own routing runs
    close.forEach((id) => {
      if (id === "expandModal") closeExpandModal();
      else if (id === "bidModal") closeBidModal();
      else closeAnalyseModal();
    });
    if (ours(e.state) || location.href === layerHref) e.stopImmediatePropagation();
  };
}
// Listeners on window run in the order they were added, capture or not (checked in Chrome 156), so this one is added
// while app.js loads: shell.js loads after it and adds its routing at DOMContentLoaded, the tender page at start(). The
// two added earlier (the supplier page's returnToBuyer, the search box's popover) ignore these entries.
let _tfLayerPop = null;
window.addEventListener("popstate", (e) => { if (_tfLayerPop) _tfLayerPop(e); });
