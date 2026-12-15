// ── Expand Details Modal ───────────────────────────────────────────────────
// The pipeline's full-screen button icon (arrows in when expanded, out when not). React draws it in the built app
// (PipelineExpandIcon in frontend/src/screens/Labels.tsx).
function pipelineExpandIconHtml(expanded) {
  if (expanded) {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 14h6v6"></path>
        <path d="M20 10h-6V4"></path>
        <path d="M14 10l7-7"></path>
        <path d="M3 21l7-7"></path>
      </svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 3h6v6"></path>
        <path d="M9 21H3v-6"></path>
        <path d="M21 3l-7 7"></path>
        <path d="M3 21l7-7"></path>
      </svg>`;
}
let _pipelineIsExpanded = false;
function togglePipelineFullscreen() {
  const modal = document.querySelector("#dashboardModal .modal");
  const btn = document.getElementById("btnExpandPipeline");
  const icon = document.getElementById("pipelineExpandIcon");
  if (!modal) return;
  _pipelineIsExpanded = modal.classList.toggle("modal--fullscreen");
  window._pipelineIsExpanded = _pipelineIsExpanded;
  if (btn) {
    btn.title = _pipelineIsExpanded ? "Collapse view" : "Expand to fullscreen for better view";
  }
  if (icon && (!window.TFDraw || !window.TFDraw("pipelineExpandIcon", icon, { expanded: _pipelineIsExpanded }))) icon.innerHTML = pipelineExpandIconHtml(_pipelineIsExpanded);
}

function openExpandModal() {
  const src = $("details");
  const dest = $("expandDetails");
  const modal = $("expandModal");
  if (!src || !dest || !modal) return;
  // The modal shows the rendered details (including fit panel).
  copyDetailsToExpand();
  syncExpandActionButtons();
  modal.classList.remove("hidden");
  document.body.classList.add("modal-open");
}

function closeExpandModal() {
  const modal = $("expandModal");
  if (modal) modal.classList.add("hidden");
  document.body.classList.remove("modal-open");
}

$("btnExpandDetails")?.addEventListener("click", openExpandModal);
$("btnExpandPipeline")?.addEventListener("click", togglePipelineFullscreen);
$("btnCloseExpand")?.addEventListener("click", closeExpandModal);
$("btnWatchlistDetails")?.addEventListener("click", () => {
  const key = state.activeKey;
  if (!key) return;
  const row = window._detailRow || state.rows.find(r => rowKey(r) === key) || state.pipeline[key];
  if (!row) return;
  const isWatching = pipelineStageOf(key) === "watching";
  if (isWatching) {
    untrackTender(key);
  } else {
    trackTender(row, "watching");
  }
});
$("btnWatchlistExpand")?.addEventListener("click", () => {
  const key = state.activeKey;
  if (!key) return;
  const row = window._detailRow || state.rows.find(r => rowKey(r) === key) || state.pipeline[key];
  if (!row) return;
  const isWatching = pipelineStageOf(key) === "watching";
  if (isWatching) {
    untrackTender(key);
  } else {
    trackTender(row, "watching");
  }
});
$("expandModal")?.addEventListener("click", (e) => {
  if (e.target === $("expandModal")) closeExpandModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("expandModal")?.classList.contains("hidden")) closeExpandModal();
});

// Mirror disabled state of main panel buttons onto expand modal buttons.
function syncExpandActionButtons() {
  const states = [
    ["btnSummary", "btnExpandSummary"],
    ["btnAnalyse", "btnExpandAnalyse"],
    ["btnReadyBid", "btnExpandReadyBid"],
    ["btnDeepAnalysis", "btnExpandDeepAnalysis"],
  ];
  for (const [srcId, dstId] of states) {
    const src = $(srcId);
    const dst = $(dstId);
    if (src && dst) dst.disabled = src.disabled;
  }
}

$("btnExpandSummary")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openSummaryModal(row);
  }
});
$("btnExpandAnalyse")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openAnalyseModal(row);
  }
});
$("btnExpandReadyBid")?.addEventListener("click", () => {
  if (state.activeKey) {
    const row = window._detailRow || state.rows.find(r => rowKey(r) === state.activeKey) || state.pipeline[state.activeKey];
    if (row) openBidModal(row);
  }
});
$("btnSearch")?.addEventListener("click", search);
$("btnStopSearch")?.addEventListener("click", () => {
  const btn = $("btnStopSearch");
  if (btn && btn.textContent === "Resume") {
    resumeSearch();
  } else {
    stopSearch();
  }
});
$("btnSidebarSearch")?.addEventListener("click", search);
$("btnSidebarStopSearch")?.addEventListener("click", () => {
  const btn = $("btnSidebarStopSearch");
  if (btn && btn.textContent === "Resume") {
    resumeSearch();
  } else {
    stopSearch();
  }
});
$("btnRmDrawerSearch")?.addEventListener("click", search);
$("btnRmDrawerStop")?.addEventListener("click", () => {
  const btn = $("btnRmDrawerStop");
  if (btn && btn.textContent === "Resume") {
    resumeSearch();
  } else {
    stopSearch();
  }
});
$("btnRmDrawerSaveSearch")?.addEventListener("click", saveCurrentSearch);

// Guard flag to prevent circular input event triggers
let _isUpdatingSearchInputs = false;

$("q")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") search();
});
$("q")?.addEventListener("input", (e) => {
  if (_isUpdatingSearchInputs) return; // Prevent circular trigger
  _isUpdatingSearchInputs = true;
  
  $("q").classList.remove("input--invalid");
  state.q = e.target.value;
  syncKeywordScopeFromInput(e.target.value);
  if ($("rmSearchKeywordInput") && $("rmSearchKeywordInput").value !== e.target.value) {
    $("rmSearchKeywordInput").value = e.target.value;
  }
  if ($("rmSearchInput") && $("rmSearchInput").value !== e.target.value) {
    $("rmSearchInput").value = e.target.value;
  }
  syncSaveSearchButtonStates();
  if (typeof updateActiveChipHighlight === "function") updateActiveChipHighlight();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
  
  _isUpdatingSearchInputs = false;
});
$("rmSearchKeywordInput")?.addEventListener("input", (e) => {
  if (_isUpdatingSearchInputs) return; // Prevent circular trigger
  setTimeout(() => { if (typeof updateActiveSearchKeywordBadge === "function") updateActiveSearchKeywordBadge(); }, 0);
  _isUpdatingSearchInputs = true;
  
  state.q = e.target.value;
  syncKeywordScopeFromInput(e.target.value);
  if ($("q") && $("q").value !== e.target.value) {
    $("q").value = e.target.value;
  }
  if ($("rmSearchInput") && $("rmSearchInput").value !== e.target.value) {
    $("rmSearchInput").value = e.target.value;
  }
  syncSaveSearchButtonStates();
  if (typeof updateActiveChipHighlight === "function") updateActiveChipHighlight();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
  
  _isUpdatingSearchInputs = false;
});
$("keywordScopeSelect")?.addEventListener("change", (e) => {
  setKeywordScope(e.target.value, true);
});
$("rmKeywordScopeSelect")?.addEventListener("change", (e) => {
  setKeywordScope(e.target.value, true);
});

// ── Custom scope segment dropdown (sidebar) ───────────────────────────────
// The real <select> is opacity:0 / pointer-events:none (styled-only);
// we drive everything through this custom panel instead.
(function initScopeSegment() {
  const segment1 = $("searchScopeSegment");
  const segment2 = $("searchScopeSegmentRm");
  const segments = [segment1, segment2].filter(Boolean);
  if (segments.length === 0) return;

  // Build the dropdown panel once and append to <body> so it floats freely
  const panel = document.createElement("div");
  panel.id = "scopeDropdownPanel";
  panel.className = "search-scope-dropdown";
  panel.setAttribute("role", "listbox");
  panel.setAttribute("aria-label", "Search scope options");

  const options = [
    { value: "all",      label: "All fields" },
    { value: "title",    label: "Title" },
    { value: "supplier", label: "Supplier / Winner" },
    { value: "buyer",    label: "Buyer / Authority" },
  ];

  options.forEach(({ value, label }) => {
    const item = document.createElement("div");
    item.className = "search-scope-dropdown-item";
    item.dataset.scopeValue = value;
    item.setAttribute("role", "option");
    item.textContent = label;
    item.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    item.addEventListener("click", () => {
      setKeywordScope(value, true);
      closePanel();
    });
    panel.appendChild(item);
  });

  document.body.appendChild(panel);

  let _panelOpen = false;

  function openPanel(seg) {
    const rect = seg.getBoundingClientRect();
    panel.style.minWidth = rect.width + "px";
    panel.style.top  = (rect.bottom + window.scrollY + 4) + "px";
    panel.style.left = (rect.left  + window.scrollX)     + "px";
    // Mark current active item
    panel.querySelectorAll(".search-scope-dropdown-item").forEach(el => {
      el.classList.toggle("active", el.dataset.scopeValue === (state.keywordScope || "all"));
    });
    panel.classList.add("show");
    _panelOpen = true;
  }

  function closePanel() {
    panel.classList.remove("show");
    _panelOpen = false;
  }

  segments.forEach(seg => {
    seg.addEventListener("click", (e) => {
      e.stopPropagation();
      if (_panelOpen) {
        closePanel();
      } else {
        openPanel(seg);
      }
    });
    seg.setAttribute("tabindex", "0");
    seg.setAttribute("role", "button");
    seg.setAttribute("aria-haspopup", "listbox");
  });

  // Close when clicking anywhere else
  document.addEventListener("click", (e) => {
    if (_panelOpen && !panel.contains(e.target) && !segments.includes(e.target) && !segments.some(s => s?.contains(e.target))) {
      closePanel();
    }
  });

  // Close on Escape
  document.addEventListener("keydown", (e) => {
    if (_panelOpen && e.key === "Escape") {
      closePanel();
    }
  });

  // Keyboard nav when segments are focused (for accessibility)
  segments.forEach(seg => {
    seg.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        _panelOpen ? closePanel() : openPanel(seg);
      }
    });
  });
})();

$("scope")?.addEventListener("change", () => {
  state.scope = $("scope").value || "all";
  if (state.q && state.q.trim()) {
    loadPage(true);
  }
});

// View toggle (table / card)
$("btnViewTable")?.addEventListener("click", () => setView("table"));
$("btnViewCard")?.addEventListener("click", () => setView("card"));

// Active search keyword badge handlers
$("btnClearActiveKeyword")?.addEventListener("click", async (e) => {
  e.stopPropagation();
  await clearActiveKeywordSearch();
});

$("activeSearchKeywordBadge")?.addEventListener("click", (e) => {
  if (e.target.closest("#btnClearActiveKeyword")) return;
  if (typeof setSidebarCollapsed === "function") {
    setSidebarCollapsed(false);
  }
  const qInput = $("rmSearchKeywordInput") || $("q");
  if (qInput) {
    qInput.focus();
    qInput.select();
  }
});

// Source filter
$("sourceFilter")?.addEventListener("change", () => {
  state.sourceFilter = $("sourceFilter").value || "all";
  renderRows();
  updateResultsTotal();
});

// Value range filter
// A minimum above the maximum matches nothing: say so beside the boxes and leave the filter off until it is put right.
function checkValueRange(min, max) {
  const ok = !(min != null && max != null && min > max);
  const note = $("rmValueError");
  if (note) {
    note.textContent = ok ? "" : "The minimum is higher than the maximum, so the value filter is off. Change one of them.";
    note.classList.toggle("hidden", ok);
  }
  ["rmValueMin", "rmValueMax"].forEach((id) => $(id)?.setAttribute("aria-invalid", ok ? "false" : "true"));
  return ok;
}

function applyValueFilter() {
  const minRaw = $("valueMin")?.value;
  const maxRaw = $("valueMax")?.value;
  const minVal = minRaw !== "" && minRaw != null ? Number(minRaw) : null;
  const maxVal = maxRaw !== "" && maxRaw != null ? Number(maxRaw) : null;
  const ok = checkValueRange(minVal, maxVal);
  state.valueMin = ok ? minVal : null;
  state.valueMax = ok ? maxVal : null;
  const btnClear = $("btnClearValue");
  if (btnClear) btnClear.disabled = state.valueMin == null && state.valueMax == null;
  renderRows();
  updateResultsTotal();
}
$("valueMin")?.addEventListener("change", applyValueFilter);
$("valueMin")?.addEventListener("input", applyValueFilter);
$("valueMax")?.addEventListener("change", applyValueFilter);
$("valueMax")?.addEventListener("input", applyValueFilter);
$("btnClearValue")?.addEventListener("click", () => {
  if ($("valueMin")) $("valueMin").value = "";
  if ($("valueMax")) $("valueMax").value = "";
  applyValueFilter();
});

// Save current search
$("btnSaveSearch")?.addEventListener("click", saveCurrentSearch);

// Value column sort: click cycles none → asc → desc → none
$("thValue")?.addEventListener("click", () => {
  if (!state.rows.length) return;
  const wrap = document.querySelector(".table-wrap");
  if (wrap) wrap.classList.add("sorting-fade");
  setTimeout(() => {
    state.sort = state.sort === null ? "value_asc"
      : state.sort === "value_asc" ? "value_desc"
        : null;
    renderRows();
    if (wrap) wrap.classList.remove("sorting-fade");
  }, 100);
});

// FIT column sort
$("thFit")?.addEventListener("click", () => {
  if (!state.rows.length) return;
  const wrap = document.querySelector(".table-wrap");
  if (wrap) wrap.classList.add("sorting-fade");
  setTimeout(() => {
    state.sort = state.sort === "fit_deep_desc" ? null : "fit_deep_desc";
    renderRows();
    if (wrap) wrap.classList.remove("sorting-fade");
  }, 100);
});

