// ── Date Filter Preset Pills & Slider Helper Functions & Event Handlers ──

function syncAllDatePills(preset) {
  state.dateFilterPreset = preset || "all";
  const containers = [$("rmDatePills")].filter(Boolean);
  containers.forEach(container => {
    const pills = container.querySelectorAll(".pill, .rm-pill");
    pills.forEach(p => {
      const days = p.dataset.days || "all";
      if (days === state.dateFilterPreset) {
        p.classList.add("active");
      } else {
        p.classList.remove("active");
      }
    });
  });

  const sliderContainers = [$("rmCustomSliderContainer")].filter(Boolean);
  if (state.dateFilterPreset === "custom") {
    sliderContainers.forEach(sc => sc.classList.remove("hidden"));
    state.dateFilterActive = true;
    updateDateSliderBounds();
    const rmContainer = $("rmCustomSliderContainer");
    if (rmContainer && !rmContainer.classList.contains("hidden")) {
      setTimeout(() => {
        rmContainer.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 50);
    }
  } else {
    sliderContainers.forEach(sc => sc.classList.add("hidden"));
    state.dateFilterActive = state.dateFilterPreset !== "all";
    state.dateFilterValueMin = null;
    state.dateFilterValueMax = null;
  }

  if (typeof updateExplanationText === "function") updateExplanationText();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateFiltersPanelSummary === "function") updateFiltersPanelSummary();
}

function initDatePills() {
  const containers = [$("rmDatePills")].filter(Boolean);
  if (containers.length === 0) return;

  containers.forEach(container => {
    const pills = container.querySelectorAll(".pill, .rm-pill");
    pills.forEach(pill => {
      pill.addEventListener("click", () => {
        const days = pill.dataset.days || "all";
        const isAlreadyActive = pill.classList.contains("active") && days !== "all";
        const newPreset = isAlreadyActive ? "all" : days;
        syncAllDatePills(newPreset);
      });
    });
  });
}

function updateExplanationText() {
  const el = $("filterExplanation");
  if (!el) return;
  if (state.dateFilterPreset === "all") {
    el.textContent = "Showing all tenders";
  } else if (state.dateFilterPreset === "custom") {
    const sliderStart = $("rmDateSliderStart");
    const sliderEnd = $("rmDateSliderEnd");
    if (sliderStart && sliderEnd && state.dateFilterActive && state.dateFilterValueMin !== null && state.dateFilterValueMax !== null) {
      const dStart = new Date(state.dateFilterValueMin);
      const dEnd = new Date(state.dateFilterValueMax);
      const fmtStart = dStart.toLocaleDateString("en-GB", { day: 'numeric', month: 'short', year: 'numeric' });
      const fmtEnd = dEnd.toLocaleDateString("en-GB", { day: 'numeric', month: 'short', year: 'numeric' });
      el.textContent = `Showing tenders: ${state.dateFilterType === "published" ? "published" : "deadline"} from ${fmtStart} to ${fmtEnd}`;
    } else {
      el.textContent = `Showing all tenders (custom date range)`;
    }
  } else {
    el.textContent = `Showing tenders: ${state.dateFilterType === "published" ? "published" : "deadline"} within ${state.dateFilterPreset} days`;
  }
  updateFiltersPanelSummary();
}

function updateDateSliderBounds() {
  // which date the range is on: "published" (what the filter bar's pills are labelled) unless a saved search said otherwise
  const dateType = state.dateFilterType || "published";

  // Extract all valid dates from state.rows
  const dates = (state.rows || []).map(row => {
    const dateStr = dateType === "published"
      ? row.date_published
      : (row.deadline_date || row.submission_deadline);
    return parseDate(dateStr);
  }).filter(Boolean);

  const sliderSets = [["rmDateSliderStart", "rmDateSliderEnd"]]
    .map(([a, b]) => [$(a), $(b)]).filter(([a, b]) => a && b);
  if (!sliderSets.length) return;

  let minTime, maxTime;
  if (dates.length > 0) {
    // not Math.min(...) over every row: thousands of arguments overflow the stack
    minTime = Infinity; maxTime = -Infinity;
    dates.forEach((d) => { const t = d.getTime(); if (t < minTime) minTime = t; if (t > maxTime) maxTime = t; });
  } else {
    const now = new Date();
    minTime = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    maxTime = minTime + (30 * 24 * 60 * 60 * 1000);
  }
  // nothing is published in the future: a mistyped date on one notice ran the Published slider to 2029 (10 Dec live test D.5)
  if (dateType === "published") {
    const endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999);
    maxTime = Math.max(minTime, Math.min(maxTime, endOfToday.getTime()));
  }

  // If slider values haven't been set, or are out of bounds
  if (state.dateFilterValueMin === null || state.dateFilterValueMin < minTime || state.dateFilterValueMin > maxTime) {
    state.dateFilterValueMin = minTime;
  }
  if (state.dateFilterValueMax === null || state.dateFilterValueMax < minTime || state.dateFilterValueMax > maxTime) {
    state.dateFilterValueMax = maxTime;
  }
  sliderSets.forEach(([start, end]) => {
    [start, end].forEach((el) => { el.min = minTime; el.max = maxTime; el.step = 24 * 60 * 60 * 1000; });
    start.value = state.dateFilterValueMin;
    end.value = state.dateFilterValueMax;
  });

  updateDateSliderDisplay();
  updateExplanationText();
}

function updateDateSliderDisplay() {
  const fmt = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  ["rmDateSlider"].forEach((idp) => {
    const sliderStart = $(`${idp}Start`);
    const sliderEnd = $(`${idp}End`);
    const valStartSpan = $(`${idp}StartVal`);
    const valEndSpan = $(`${idp}EndVal`);
    if (!sliderStart || !sliderEnd || !valStartSpan || !valEndSpan) return;
    const valStart = parseInt(sliderStart.value);
    const valEnd = parseInt(sliderEnd.value);
    const fmtStart = fmt(valStart);
    const fmtEnd = fmt(valEnd);
    valStartSpan.textContent = fmtStart;
    valEndSpan.textContent = fmtEnd;

    // Update dynamic floating tooltips above the thumbs
    const tooltipStart = $(`${idp}StartTooltip`);
    const tooltipEnd = $(`${idp}EndTooltip`);
    if (tooltipStart && tooltipEnd) {
      const min = parseInt(sliderStart.min) || valStart;
      const max = parseInt(sliderStart.max) || valEnd;
      const range = max - min || 1;
      const startPercent = ((valStart - min) / range) * 100;
      const endPercent = ((valEnd - min) / range) * 100;

      tooltipStart.textContent = fmtStart;
      tooltipStart.style.left = `calc(${startPercent}% + ${(8 - startPercent * 0.16)}px)`;

      tooltipEnd.textContent = fmtEnd;
      tooltipEnd.style.left = `calc(${endPercent}% + ${(8 - endPercent * 0.16)}px)`;

      // Avoid overlap if thumbs are close
      tooltipEnd.style.bottom = (endPercent - startPercent) < 15 ? "42px" : "24px";
      tooltipStart.style.bottom = "24px";
    }
  });
}

// Wire date slider events
function handleDateSliderStartInput(e) {
  const val = parseInt(e.target.value);
  const maxVal = state.dateFilterValueMax || val;
  if (val > maxVal) {
    e.target.value = maxVal;
    state.dateFilterValueMin = maxVal;
  } else {
    state.dateFilterValueMin = val;
  }
  state.dateFilterActive = true;
  [$("rmDateSliderStart")].forEach(s => { if (s) s.value = state.dateFilterValueMin; });
  updateDateSliderDisplay();
  updateExplanationText();
  renderRows();
  updateResultsTotal();
}

function handleDateSliderEndInput(e) {
  const val = parseInt(e.target.value);
  const minVal = state.dateFilterValueMin || val;
  if (val < minVal) {
    e.target.value = minVal;
    state.dateFilterValueMax = minVal;
  } else {
    state.dateFilterValueMax = val;
  }
  state.dateFilterActive = true;
  [$("rmDateSliderEnd")].forEach(s => { if (s) s.value = state.dateFilterValueMax; });
  updateDateSliderDisplay();
  updateExplanationText();
  renderRows();
  updateResultsTotal();
}

$("rmDateSliderStart")?.addEventListener("input", handleDateSliderStartInput);
$("rmDateSliderEnd")?.addEventListener("input", handleDateSliderEndInput);

// With a county chosen, notices that name no place are hidden by default: say how many, and show them on a click.
function renderUnstatedHiddenHint(n) {
  // the county note says whether these are hidden or kept, so it follows each change
  Promise.resolve().then(() => { try { updateCountyFilterNote(); } catch (_) { /* no note on this page */ } });
  let el = document.getElementById("unstatedHiddenHint");
  const anchor = $("resultsGrid");
  if (!n || !anchor) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "unstatedHiddenHint";
    el.className = "value-hidden-hint";
    el.addEventListener("click", (e) => {
      if (!e.target.closest("button")) return;
      state.hideLocationNotStated = false;
      lsSet(LS_HIDE_UNSTATED_LOCATION, false);
      if ($("chkHideUnstatedLocation")) $("chkHideUnstatedLocation").checked = false;
      renderRows();
      updateResultsTotal();
    });
    anchor.insertAdjacentElement("beforebegin", el);
  }
  drawHiddenHint(el, "unstated", { n: n.toLocaleString(), one: n === 1 });
}

// The bars above the results that say what a filter hides (Phase 3 step 8c), as data:
// unstated / value: { n, one }; distance: { unknown: {n, one}|null, partly: {n, one}|null }
function hiddenHintHtml(kind, m) {
  const them = (h) => (h.one ? "it" : "them");
  if (kind === "unstated") {
    return `<span><strong>${esc(m.n)}</strong> notice${m.one ? "" : "s"} with no location stated ${m.one ? "is" : "are"} hidden by your county filter</span>`
      + `<button type="button" class="btn btn--small btn--secondary">Show ${them(m)}</button>`;
  }
  if (kind === "value") {
    return `<span><strong>${esc(m.n)}</strong> more tender${m.one ? "" : "s"} above your maximum value</span>`
      + `<button type="button" class="btn btn--small btn--secondary" data-relax-filter="valuemax">Show ${them(m)}</button>`;
  }
  const bits = [];
  if (m.unknown) bits.push(`<span><strong>${esc(m.unknown.n)}</strong> with no known place</span>`
    + `<button type="button" class="btn btn--small btn--secondary" data-relax-filter="distance-unknown">Show ${them(m.unknown)}</button>`);
  if (m.partly) bits.push(`<span><strong>${esc(m.partly.n)}</strong> only partly in range (the area's centre is further away)</span>`
    + `<button type="button" class="btn btn--small btn--secondary" data-relax-filter="distance-partly">Show ${them(m.partly)}</button>`);
  return `<span>Hidden by the distance limit:</span> ${bits.join(" ")}`;
}

function drawHiddenHint(el, kind, m) {
  if (!(window.TFDraw && window.TFDraw("hiddenHint", el, { kind, m }))) el.innerHTML = hiddenHintHtml(kind, m);
}

// "n more tenders above your maximum value" beside the results, also when other results remain (R2.1).
function renderValueHiddenHint(shownCount) {
  let el = document.getElementById("valueHiddenHint");
  let hidden = 0;
  if (state.valueMax != null && shownCount && state.rows && state.rows.length) {
    const max = state.valueMax;
    state.valueMax = null;
    try {
      hidden = filteredAndSortedRows().filter((r) => parseValueNum(r) > max).length;
    } finally {
      state.valueMax = max;
    }
    filteredAndSortedRows(); // restore the per-row match labels for the real filters
  }
  if (!hidden) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "valueHiddenHint";
    el.className = "value-hidden-hint";
    const anchor = $("resultsGrid");
    if (anchor) anchor.insertAdjacentElement("beforebegin", el);
  }
  drawHiddenHint(el, "value", { n: hidden.toLocaleString(), one: hidden === 1 });
}

// What the distance limit left out besides the notices beyond it (R2.4): those with no known place, and areas whose centre
// is beyond the limit although part of them reaches inside it. Each can be shown again with one click.
function renderDistanceHiddenHint() {
  let el = document.getElementById("distanceHiddenHint");
  const h = state.distanceHidden || { unknown: 0, partly: 0 };
  if (!h.unknown && !h.partly) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "distanceHiddenHint";
    el.className = "value-hidden-hint";
    const anchor = $("resultsGrid");
    if (anchor) anchor.insertAdjacentElement("beforebegin", el);
  }
  const count = (k) => (k ? { n: k.toLocaleString(), one: k === 1 } : null);
  drawHiddenHint(el, "distance", { unknown: count(h.unknown), partly: count(h.partly) });
}

// The status the page starts on (Opportunities unless this browser remembers another); the search bar's tabs show it.
function initStatusPills() {
  state.statusFilter = state.statusFilter || lsGet(LS_STATUS_FILTER, "opportunities");
  syncStatusFilterUI();
}

initStatusPills();

function initValueRangeStep() {
  const valMin = $("valueMin");
  const valMax = $("valueMax");
  const forceMin1000 = (input) => {
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" && !input.value) {
        e.preventDefault();
        input.value = 1000;
        input.dispatchEvent(new Event("input"));
      }
    });
  };
  if (valMin) forceMin1000(valMin);
  if (valMax) forceMin1000(valMax);
}

// Run pill initialization
initDatePills();
initStatusPills();
initValueRangeStep();

