// ── Export the results list (client feedback, 7 Dec): the tenders on screen, or only the starred ones, as a CSV file that
// Excel and Google Sheets open, each with the actual link to the notice on its portal.
function noticeLinkOf(row) {
  const url = String(row.detail_url || row.tender_url || row.url || "").trim();
  return /^https?:\/\/[^\s"]+$/i.test(url) && !url.startsWith(location.origin) ? url : "";
}

function exportCell(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // a spreadsheet must not read a title as a formula
  return `"${s.replace(/"/g, '""')}"`;
}

function resultsExportCsv(rows) {
  const head = ["Title", "Buyer", "Portal", "Value", "Published", "Closing date", "Status", "Location", "Keyword score", "Link to the notice"];
  const lines = [head.map(exportCell).join(",")];
  for (const r of rows) {
    const link = noticeLinkOf(r);
    const title = String(r.title || "").trim();
    // plain text: a formula reads as code in a text editor and other tools; the link has its own column
    const titleCell = exportCell(title);
    let score = "";
    try { score = typeof fitActive === "function" && fitActive() && typeof getRowFit === "function" ? (getRowFit(r)?.score ?? "") : ""; } catch (_) { /* no company chosen */ }
    const value = typeof formatValue === "function" && (r.estimated_value_eur || r.estimated_value)
      ? formatValue(r.estimated_value_eur || r.estimated_value, r.source) : "";
    const day = (d) => (typeof noticeDate === "function" ? noticeDate(d) : d) || "";
    lines.push([
      null, r.contracting_authority || r.authority_name || "", r.source_label || r.source || "", value, day(r.date_published),
      day(r.submission_deadline), r.status || "", r.location_text || r.location || r.region || "", score, link,
    ].map((v, i) => (i === 0 ? titleCell : exportCell(v))).join(","));
  }
  return "﻿" + lines.join("\r\n");
}

// Tick-boxes in the results list choose what Export writes. They are not the star: the star adds to the watchlist.
function resultSelectBox(row) {
  const key = rowKey(row);
  const box = document.createElement("input");
  box.type = "checkbox";
  box.className = "result-select";
  box.checked = state.selectedKeys.has(key);
  box.title = "Tick to include in Export";
  box.setAttribute("aria-label", `Select ${row.title || "this tender"} for export`);
  box.addEventListener("click", (e) => e.stopPropagation());
  box.addEventListener("change", () => {
    if (box.checked) state.selectedKeys.add(key); else state.selectedKeys.delete(key);
    box.closest("tr")?.classList.toggle("tr--selected", box.checked);
    box.closest(".result-card")?.classList.toggle("result-card--selected", box.checked);
    updateResultSelectionUI();
  });
  return box;
}

function selectAllResults(on) {
  const shown = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []);
  for (const r of shown) {
    if (on) state.selectedKeys.add(rowKey(r)); else state.selectedKeys.delete(rowKey(r));
  }
  renderRows();
}

// The header box (all / some / none ticked) and the count on the Export button.
function updateResultSelectionUI(shownRows) {
  const shown = shownRows || (typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []));
  const ticked = shown.filter((r) => state.selectedKeys.has(rowKey(r))).length;
  const all = $("chkSelectAllResults");
  if (all) {
    all.checked = !!shown.length && ticked === shown.length;
    all.indeterminate = ticked > 0 && ticked < shown.length;
    _selectAllTip = all.checked ? "Untick every tender in this list" : `Tick all ${shown.length} tenders in this list (for Export)`;
    // React's header draws the tip from the model; the old header is changed in place
    if (tableHeaderIsReact()) drawTableHeader();
    else all.title = _selectAllTip;
  }
  const btn = $("btnExportResults");
  if (btn) btn.textContent = ticked ? tl("export_selected", { n: ticked }) : t("btn_export");
}

function exportResults(which) {
  const shown = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []);
  const rows = which === "selected" ? shown.filter((r) => state.selectedKeys.has(rowKey(r))) : shown;
  if (!rows.length) {
    _showToast(which === "selected" ? "No tenders ticked in this list. Tick the boxes beside the tenders you want, then export again." : "There are no tenders to export.", "info");
    return;
  }
  const q = (state.searchedQ || state.q || "tenders").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "tenders";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([resultsExportCsv(rows)], { type: "text/csv;charset=utf-8" }));
  a.download = `${which === "selected" ? "selected_" : ""}${q}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const noLink = rows.filter((r) => !noticeLinkOf(r)).length;
  _showToast(`Downloaded ${rows.length} tender${rows.length === 1 ? "" : "s"}${noLink ? ` (${noLink} without a portal link, such as custom tenders)` : ""}.`, "success");
}

(function initResultsExport() {
  const btn = $("btnExportResults");
  const menu = $("exportResultsMenu");
  if (!btn || !menu) return;
  const close = () => { menu.classList.add("hidden"); btn.setAttribute("aria-expanded", "false"); };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = menu.classList.contains("hidden");
    if (!open) return close();
    const shown = typeof filteredAndSortedRows === "function" ? filteredAndSortedRows() : (state.rows || []);
    const ticked = shown.filter((r) => state.selectedKeys.has(rowKey(r))).length;
    const all = menu.querySelector('[data-export="shown"]');
    const sel = menu.querySelector('[data-export="selected"]');
    const clear = menu.querySelector("[data-clear-selection]");
    all.textContent = `All ${shown.length} tender${shown.length === 1 ? "" : "s"} shown`;
    all.disabled = !shown.length;
    sel.textContent = ticked ? `Selected tenders only · ${ticked}` : "Selected tenders only · tick the boxes first";
    sel.disabled = !ticked;
    if (clear) clear.hidden = !ticked;
    menu.classList.remove("hidden");
    btn.setAttribute("aria-expanded", "true");
  });
  menu.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-selection]")) {
      close();
      state.selectedKeys.clear();
      renderRows();
      return;
    }
    const item = e.target.closest("[data-export]");
    if (!item || item.disabled) return;
    close();
    exportResults(item.getAttribute("data-export"));
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".results-export")) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
})();


// ── Full screen results (client feedback, 7 Dec): the list and the tender panel take the whole window; the browser goes
// full screen too where it allows. Esc, the button again, or leaving the browser's full screen returns to the page.
function setResultsFullscreen(on) {
  const btn = $("btnResultsFullscreen");
  document.body.classList.toggle("results-fullscreen", on);
  if (btn) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.textContent = on ? "✕ Exit full screen" : "⛶ Full screen";
  }
  try {
    if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { /* the layout is enough */ });
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => { /* already left */ });
  } catch (_) { /* no Fullscreen API */ }
}
(function initResultsFullscreen() {
  const btn = $("btnResultsFullscreen");
  if (!btn) return;
  btn.addEventListener("click", () => setResultsFullscreen(!document.body.classList.contains("results-fullscreen")));
  // Esc closes an open menu, dialog or tender panel first; only then the full screen view. Read before the page's own Esc
  // handlers run (capture), as they close those first.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !document.body.classList.contains("results-fullscreen")) return;
    if (document.querySelector(".modal-overlay:not(.hidden), .results-export__menu:not(.hidden), .tf-popover:not(.hidden)")) return;
    const panel = $("detailsPanel");
    if (panel && !panel.classList.contains("hidden")) { $("btnCloseDetails")?.click(); return; } // the tender first
    setResultsFullscreen(false);
  }, true);
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && document.body.classList.contains("results-fullscreen")) setResultsFullscreen(false);
  });
})();


// ── A shared search link's filters (client re-test 4 Dec, C3): counties, date, value, distance and company, applied once
// when the page opens on a link that has them. The link is not rewritten until they are all in place.
// Puts a link's or a saved search's filters on the page. f: SearchUrl.filtersFromSearch's shape.
// exact (TF-R3): what f leaves out goes back to its default (no counties = all of the UK, no days = any date, no value or
// distance = none), so the search is the one in the link, not the link plus the reader's last filters. Without exact,
// only what f names changes. The counties are not remembered as the reader's own.
function applyLinkFilters(f, exact, keepCounties) {
  f = f || {};
  if (!exact && !Object.keys(f).length) return;
  state._linkFilters = true;
  state._applyingFilters = true;
  state._placeFilter = null;   // these filters replace a "cleaning in berkshire" search's own county
  try {
    if ((f.counties || exact) && !keepCounties && typeof UK_COUNTIES !== "undefined") {
      const known = new Set(UK_COUNTIES.map((c) => (typeof c === "object" ? c.name : c)));
      const names = (f.counties || []).filter((c) => known.has(c));
      if (names.length || exact) {
        state.selectedUkCounties = names;
        if (typeof onCountySelectionChanged === "function") onCountySelectionChanged();
      }
    }
    if (f.days || exact) {
      const days = f.days || "all";
      if (typeof syncAllDatePills === "function") syncAllDatePills(days);
      state.dateFilterPreset = days;
      state.dateFilterActive = days !== "all";
      ["rmDateAddedSelect", "rmQuickDate"].forEach((id) => { if ($(id)) $(id).value = days; });
    }
    if (f.valueMin != null || f.valueMax != null || exact) {
      const ok = typeof checkValueRange === "function" ? checkValueRange(f.valueMin ?? null, f.valueMax ?? null) : true;
      state.valueMin = ok ? (f.valueMin ?? null) : null;
      state.valueMax = ok ? (f.valueMax ?? null) : null;
      state.valueIncludeUnstated = f.valueUnstated !== false;
      [["rmValueMin", f.valueMin], ["rmValueMax", f.valueMax]].forEach(([id, v]) => {
        const el = $(id); if (el) el.value = v != null ? String(v) : "";
      });
      if ($("rmValueUnstated")) $("rmValueUnstated").checked = state.valueIncludeUnstated;
    }
    if (f.company) {
      state._linkCompany = f.company;
      if ((state.companyProfiles || []).length && typeof populateFitProfileSelect === "function") populateFitProfileSelect();
    }
  } catch (err) {
    console.warn("A filter in the link could not be applied:", err);
  }
  state._applyingFilters = false;
  const done = () => { state._linkFilters = false; if (typeof renderRows === "function") renderRows(); };
  if (f.miles && f.from && typeof applyDistanceControls === "function") {
    state.distanceFromManual = true;
    state.distanceIncludeUnknown = !!f.distanceUnknown;
    state.distanceStrict = !f.distancePartly;
    if ($("rmDistanceFrom")) $("rmDistanceFrom").value = f.from;
    if ($("rmDistanceMiles")) {
      const sel = $("rmDistanceMiles");
      if (![...sel.options].some((o) => o.value === String(f.miles))) sel.add(new Option(`${f.miles} mi`, String(f.miles)));
      sel.value = String(f.miles);
    }
    if ($("rmDistanceIncludeUnknown")) $("rmDistanceIncludeUnknown").checked = state.distanceIncludeUnknown;
    if ($("rmDistanceStrict")) $("rmDistanceStrict").checked = state.distanceStrict;
    Promise.resolve(applyDistanceControls()).catch(() => { /* the status line says why */ }).then(done);
  } else {
    if (exact && state.distanceMiles > 0 && typeof resetDistanceFilter === "function") resetDistanceFilter();
    done();
  }
  if (typeof renderRightmoveFocusFilters === "function") renderRightmoveFocusFilters();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}


// ── D2 (client re-test 4 Dec): the company a tracked tender is for can be set on its card, and on every card that has
// none at once (cards tracked before the company was recorded showed as "No company set" for good).
function pipelineCompanyNames(selected) {
  const names = [...new Set((state.companyProfiles || []).map((p) => String(p.name || "").trim()).filter(Boolean))];
  const cur = String(selected || "").trim();
  if (cur && !names.includes(cur)) names.push(cur); // a company since renamed or removed still shows what the card says
  return names;
}
function pipelineCompanyOptions(selected) { return pipelineCompanyOptionsView(pipelineCompanyNames(selected), selected); }
function pipelineCompanyOptionsView(names, selected, none) {
  const cur = String(selected || "").trim();
  return `<option value="">${none || "No company"}</option>` + names.map((n) => `<option value="${esc(n)}"${n === cur ? " selected" : ""}>${esc(n)}</option>`).join("");
}

function pipelineCompanySelectHtml(key, company) { return pipelineCompanySelectView(key, pipelineCompanySelectModel(company)); }
function pipelineCompanySelectModel(company) {
  if (!(state.companyProfiles || []).length) return null;
  const cur = String(company || "").trim();
  return { cur, names: pipelineCompanyNames(cur) };
}
// Pure view (frontend/src/screens/PipelineBoard.tsx draws the same markup)
function pipelineCompanySelectView(key, sel) {
  if (!sel) return "";
  const cur = sel.cur;
  return `<select class="dash-card__company-select${cur ? "" : " is-empty"}" data-key="${esc(key)}" title="${cur ? `Tracked for ${esc(cur)}. Change the company` : "Set the company this tender is tracked for"}" aria-label="Company">${pipelineCompanyOptionsView(sel.names, cur)}</select>`;
}

// 10 Dec: the bar lists every tracked tender without a company. Each has a tick box and its own company menu, so a
// user with several companies can set each tender to the one it is for; "Apply to ticked" sets the ticked ones at once.
function pipelineNoCompanyItems() {
  return Object.entries(state.pipeline || {})
    .filter(([, i]) => i && !String(i.company || "").trim())
    .map(([k, i]) => ({ key: i.tender_key || k, title: String(i.title || i.tender_key || k), buyer: String(i.contracting_authority || "") }));
}

function pipelineNoCompanyBarHtml() { return pipelineNoCompanyView(pipelineNoCompanyModel()); }
function pipelineNoCompanyModel() {
  if (!(state.companyProfiles || []).length) return null;
  const items = pipelineNoCompanyItems();
  if (!items.length) return null;
  return { items, many: (state.companyProfiles || []).length > 1, names: pipelineCompanyNames("") };
}
// Pure view (frontend/src/screens/PipelineBoard.tsx draws the same markup)
function pipelineNoCompanyView(nc) {
  if (!nc) return "";
  const items = nc.items;
  const without = items.length;
  const many = nc.many;
  const rows = items.map((i) => `<li class="dash-nocompany__row">
      <label class="dash-nocompany__tick"><input type="checkbox" data-nocompany-tick value="${esc(i.key)}" checked aria-label="Tick ${esc(i.title)}" /></label>
      <button type="button" class="dash-nocompany__title" data-nocompany-goto="${esc(i.key)}" title="Show this tender's card">${esc(i.title)}${i.buyer ? ` <span class="dash-nocompany__buyer">· ${esc(i.buyer)}</span>` : ""}</button>
      <select class="dash-nocompany__pick" data-nocompany-one="${esc(i.key)}" aria-label="Company for ${esc(i.title)}">${pipelineCompanyOptionsView(nc.names, "", "Choose a company")}</select>
    </li>`).join("");
  return `<div class="dash-nocompany" role="note">
    <div class="dash-nocompany__head"><span>⚠ <strong>${without}</strong> tracked tender${without === 1 ? " has" : "s have"} no company set.</span>
      <span class="dash-nocompany__hint">${many ? "Pick a company for each tender below, or tick several and set them together." : "Pick the company below."} Cards without a company are outlined on the board.</span></div>
    <ul class="dash-nocompany__list">${rows}</ul>
    <div class="dash-nocompany__bulk">
      ${without > 1 ? `<label><input type="checkbox" data-nocompany-all checked /> All</label>` : ""}
      <label><span>Set ticked (<span data-nocompany-count>${without}</span>) to</span> <select id="pipelineNoCompanyPick" class="tf-chip tf-chip--select">${pipelineCompanyOptionsView(nc.names, "", "Choose a company")}</select></label>
      <button type="button" class="btn btn--small btn--secondary" data-set-no-company>Apply to ticked</button>
    </div></div>`;
}

function pipelineNoCompanyTicked(root) {
  return [...root.querySelectorAll("[data-nocompany-tick]")].filter((c) => c.checked).map((c) => c.value);
}

function wirePipelineNoCompanyBar(body) {
  const bar = body.querySelector(".dash-nocompany");
  if (!bar) return;
  const ticks = () => [...bar.querySelectorAll("[data-nocompany-tick]")];
  const sync = () => {
    const n = pipelineNoCompanyTicked(bar).length;
    const c = bar.querySelector("[data-nocompany-count]"); if (c) c.textContent = String(n);
    const all = bar.querySelector("[data-nocompany-all]");
    if (all) { all.checked = n === ticks().length; all.indeterminate = n > 0 && n < ticks().length; }
    const btn = bar.querySelector("[data-set-no-company]"); if (btn) btn.disabled = !n;
  };
  bar.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-nocompany-all]")) { ticks().forEach((c) => { c.checked = t.checked; }); sync(); }
    else if (t.matches("[data-nocompany-tick]")) sync();
    else if (t.matches("[data-nocompany-one]") && t.value) setPipelineCompany([t.dataset.nocompanyOne], t.value);
  });
  bar.addEventListener("click", (e) => {
    const go = e.target.closest("[data-nocompany-goto]");
    if (go) {
      const card = [...body.querySelectorAll(".dash-card")].find((c) => c.dataset.key === go.dataset.nocompanyGoto);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.remove("dash-card--flash"); void card.offsetWidth; card.classList.add("dash-card--flash");
      }
      return;
    }
    if (!e.target.closest("[data-set-no-company]")) return;
    const pick = bar.querySelector("#pipelineNoCompanyPick")?.value || "";
    const keys = pipelineNoCompanyTicked(bar);
    if (!keys.length) { _showToast("Tick at least one tender first.", "info"); return; }
    if (!pick) { _showToast("Choose a company first.", "info"); return; }
    setPipelineCompany(keys, pick);
  });
  sync();
}

async function setPipelineCompany(keys, company) {
  keys = keys.filter(Boolean);
  if (!keys.length) return;
  const before = keys.map((k) => [k, state.pipeline[k]?.company || ""]);
  try {
    const res = await fetch("/api/pipeline/company", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys, company }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `the server answered ${res.status}`);
    keys.forEach((k) => { if (state.pipeline[k]) state.pipeline[k].company = company; });
    _showToast(company ? `${keys.length === 1 ? "Tender" : `${keys.length} tenders`} now tracked for ${company}.` : "Company removed from the tender.", "success");
  } catch (err) {
    before.forEach(([k, c]) => { if (state.pipeline[k]) state.pipeline[k].company = c; });
    _showToast(`The company was not changed: ${err.message}.`, "error");
  }
  if (typeof renderPipelineBoard === "function") renderPipelineBoard();
}


// E1 (client re-test 4 Dec): a value says whether it includes VAT when the portal says so
function valueVatNoteHtml(vat) {
  if (vat === "excl") return ` <span class="value-vat" title="The notice gives this figure without VAT">excl. VAT</span>`;
  if (vat === "incl") return ` <span class="value-vat value-vat--incl" title="The notice gives this figure with VAT included">incl. VAT</span>`;
  return "";
}


// Issue 1.9 (10 Dec): the company a tender is worked on as is always on screen, so a Windows Etc bid is never mistaken
// for a Solitaire one. On a tender page the header and the top bar say "Bidding as"; elsewhere the top bar says which
// company the search ranks results for.
function companyNameById(id) {
  const p = (state.companyProfiles || []).find(x => String(x.id) === String(id));
  return p ? String(p.name || "").trim() : "";
}
function wsCompanyName(row) {
  return row && typeof tenderCompanyId === "function" ? companyNameById(tenderCompanyId(row)) : "";
}
// v5 T4: the company of the tender last worked on. Answer Bank and Documents open on it, and the top bar names it there,
// so after bidding as KML the Answer Bank shows KML's answers, not the search's company. Kept for the browser tab's life.
const SS_WORK_COMPANY = "tf_work_company";
function workCompanyId() {
  if (state.workCompanyId === undefined) {
    try { state.workCompanyId = sessionStorage.getItem(SS_WORK_COMPANY) || ""; } catch (_) { state.workCompanyId = ""; }
  }
  const id = String(state.workCompanyId || "");
  return id && companyNameById(id) ? id : "";
}
function setWorkCompany(id) {
  const v = String(id || "");
  if (!v || v === "__add_new__" || v === String(state.workCompanyId || "")) return;
  state.workCompanyId = v;
  try { sessionStorage.setItem(SS_WORK_COMPANY, v); } catch (_) { /* storage blocked: kept for this page */ }
}
// The pages that follow the tender last worked on
const WORK_PAGES = ["abModal", "userDocumentsModal"];
function onWorkPage() {
  return WORK_PAGES.some((id) => { const el = document.getElementById(id); return el && !el.classList.contains("hidden"); });
}
function updateCompanyPill() {
  if (typeof document === "undefined") return;
  const pill = document.getElementById("tfCompanyPill");
  if (!pill) return;
  const onTender = document.body.classList.contains("ws-open") && window._wsCompanyRow;
  if (onTender) setWorkCompany(tenderCompanyId(window._wsCompanyRow));
  const work = !onTender && onWorkPage() ? workCompanyId() : "";
  const id = onTender ? tenderCompanyId(window._wsCompanyRow) : (work || String(state.activeProfileId || ""));
  const name = companyNameById(id);
  const k = t(onTender ? "pill_bidding_as" : work ? "pill_working_as" : "pill_searching_as");
  pill.hidden = !name;
  if (!name) return;
  const kEl = pill.querySelector(".tf-company-pill__k"), vEl = pill.querySelector(".tf-company-pill__v");
  if (kEl.textContent !== k) kEl.textContent = k;
  if (vEl.textContent !== name) vEl.textContent = name;
  pill.classList.toggle("tf-company-pill--bid", !!onTender);
  pill.title = onTender ? `This tender is being worked on as ${name}.` : work ? `The tender you last worked on is for ${name}, so this page opens on ${name}. Search results are still ranked for the company chosen in Tender search.` : `Search results are ranked for ${name}. A tender you open uses the company chosen for it, shown here as "Bidding as".`;
  document.querySelectorAll("[data-ws-company] strong").forEach(el => { if (el.textContent !== name && onTender) el.textContent = name; });
}
if (typeof document !== "undefined") {
  const css = document.createElement("style");
  css.textContent = `.tf-company-pill{display:inline-flex;align-items:center;gap:6px;max-width:300px;cursor:default;white-space:nowrap}
.tf-company-pill[hidden]{display:none}
.tf-company-pill__k{font-weight:500;opacity:.75}
.tf-company-pill__v{font-weight:700;overflow:hidden;text-overflow:ellipsis}
.tf-company-pill--bid{border-color:#7c3aed !important;background:#f5f3ff !important}
.ws-chip.ws-chip--company{background:#f5f3ff;border:1px solid #7c3aed;color:#4c1d95}
@media (max-width:1100px){.tf-company-pill__k{display:none}.tf-company-pill{max-width:170px}}
@media (max-width:640px){.tf-company-pill{display:none}}`;
  document.head.appendChild(css);
  document.addEventListener("change", (e) => {
    if (e.target && /CompanyProfileSelect|profileSelect/i.test(e.target.id || "")) setTimeout(updateCompanyPill, 0);
  });
  // paused in a background tab (Day 1 speed plan); redrawn at once when the tab is shown again
  setInterval(() => { if (!document.hidden) updateCompanyPill(); }, 1500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) updateCompanyPill(); });
}


// 10 Dec: the tender's required roles and qualifications against the company's key people (Company profiles → Key people).
function keyPeopleCardHtml(kp, company) {
  if (!kp || typeof kp !== "object") return "";
  const filled = kp.filled || [], missing = kp.missing || [], exp = kp.expired || [], people = kp.people || [];
  if (!filled.length && !missing.length && !exp.length && !people.length) return "";
  const li = (t, color) => `<li style="margin:3px 0;color:${color}">${t}</li>`;
  const fmt = (iso) => { const d = new Date(String(iso) + "T00:00:00"); return isNaN(d) ? esc(iso) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  const rows = []
    .concat(exp.filter(e => e.status === "expired").map(e => li(`⛔ ${esc(e.person)}: ${esc(e.qualification)} expired ${fmt(e.expires)}. The draft does not claim it; renew it or update the date.`, "#991b1b")))
    .concat(missing.map(m => li(`⚠ Required: ${esc(m)}. No one in your key people matches it.`, "#92400e")))
    .concat(exp.filter(e => e.status === "expiring").map(e => li(`⏳ ${esc(e.person)}: ${esc(e.qualification)} expires ${fmt(e.expires)}.`, "#92400e")))
    .concat(filled.map(f => li(`✓ ${esc(f.requirement)}: <strong>${esc(f.person)}</strong>${f.role ? ` (${esc(f.role)})` : ""}`, "#166534")));
  const noCv = people.filter(x => !x.has_cv).map(x => x.name);
  const intro = people.length
    ? `${people.length} key ${people.length === 1 ? "person" : "people"} of ${esc(company || "this company")} were given to the writer${noCv.length ? `; no CV yet for ${esc(noCv.slice(0, 4).join(", "))}${noCv.length > 4 ? "…" : ""}` : ""}.`
    : `${esc(company || "This company")} has no key people yet, so every named role in this draft is a NEEDS INPUT.`;
  return `<div class="analysis-section" style="margin-bottom:14px;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px">
    <h4 style="margin:0 0 6px;font-size:14px">Key people for this bid</h4>
    <p style="margin:0 0 6px;font-size:12.5px;color:#475569">${intro}</p>
    ${rows.length ? `<ul style="margin:0;padding-left:4px;list-style:none;font-size:13px">${rows.join("")}</ul>` : ""}
    <button type="button" class="btn btn--small" style="margin-top:8px" onclick="openCpEditForCurrentBidProfile()">${people.length ? "Edit key people and CVs" : "Add key people and CVs"}</button>
  </div>`;
}


// N2 (9 Dec evening): a clarification run takes minutes. Sent as one request, the gateway in front of the server gave up
// first: the page said "No credits were used" while the run went on and was charged. The run now goes in the background
// and the page asks for it every few seconds. A lost connection while asking is retried; the run itself goes on.
async function runAnalyseJob(langParam, payload) {
  const start = await fetch(`/api/analyse-job${langParam || ""}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  let first = null;
  try { first = await start.json(); } catch (e) { first = null; }
  if (!start.ok || !first || !first.job_id) {
    return { res: start, data: first || { ok: false, error: "The analysis couldn't start. No credits were used.", credits_used: 0 } };
  }
  let misses = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    let job = null;
    try {
      const r = await fetch(`/api/run-jobs/${encodeURIComponent(first.job_id)}`, { cache: "no-store" });
      job = await r.json();
      if (r.status === 404) return { res: r, data: { ok: false, error: job.error || "This run is no longer known.", hint: "Look in History: a run that finished is there." } };
    } catch (e) {
      if (++misses > 40) return { res: { status: 0 }, data: { ok: false, error: "The connection to TenderFlow was lost.", hint: "The run goes on: its result will be in History." } };
      continue;
    }
    misses = 0;
    if (job && job.done) return { res: { status: job.status, ok: job.status < 400 }, data: job.result || { ok: false } };
  }
}

// N2: after a failed run the last good result of the same tender stays on screen under the error, as in History
// opts.retry adds "Retry Analysis" (#btnRetryAnalysis); the caller adds its listener.
function showAnalyseFailure(task, opts = {}) {
  const prev = state.lastAnalysis;
  let key = "";
  try { key = task && task.row ? rowKey(task.row) : ""; } catch (e) { key = ""; }
  const v = Object.assign(analyseErrorModel(task), { retry: !!opts.retry, kept: false });
  if (prev && key && prev._rowKey === key) {
    const shown = prev._shown || {};
    v.kept = true;
    showAnalysis($("modalBody"), prev, task.row, shown.docCount || 0, shown.docNames || [], true, v);
    try { wireQuestionnaireButtons(); } catch (e) { /* buttons wire on the next open */ }
  } else {
    drawAnalyseFailure($("modalBody"), v);
  }
}

// N9 (9 Dec evening): Billing & credits lists each charge, refund and top-up, so a charge can be checked.
// Day 2: in the built app React draws this list (frontend/src/screens/CreditHistory.tsx); the code below stays as the
// fallback for the source pages and for a React file that does not load.
async function loadCreditHistory() {
  const box = $("pricingModalHistory");
  if (!box) return;
  if (window.TFReact && typeof window.TFReact.mountCreditHistory === "function") {
    try { await window.TFReact.mountCreditHistory(box); return; } catch (e) { console.warn("Credit history: React part did not load, using the built-in list", e); }
  }
  try {
    const r = await fetch("/api/billing/history?limit=200", { cache: "no-store" });
    const d = await r.json();
    const rows = (d && d.history) || [];
    if (!rows.length) { box.innerHTML = `<p class="bl-sub">No charges or top-ups yet.</p>`; return; }
    const when = (t) => { const x = new Date(String(t).replace(" ", "T") + (/[zZ+]/.test(String(t).slice(10)) ? "" : "Z")); return isNaN(x) ? esc(String(t)) : x.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
    box.innerHTML = `<div style="max-height:320px;overflow:auto;border:1px solid var(--pg-line,#e5e7eb);border-radius:8px;">
      <table class="bl-history__t" style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="text-align:left;position:sticky;top:0;background:var(--pg-paper,#fff);">
          <th style="padding:8px;">Date</th><th style="padding:8px;">Item</th><th style="padding:8px;">For</th>
          <th style="padding:8px;text-align:right;">Credits</th><th style="padding:8px;text-align:right;">Balance after</th></tr></thead>
        <tbody>${rows.map((x) => {
          const n = Number(x.delta) || 0;
          return `<tr style="border-top:1px solid var(--pg-line,#e5e7eb);">
            <td style="padding:6px 8px;white-space:nowrap;">${when(x.created_at)}</td>
            <td style="padding:6px 8px;">${esc(x.item || "")}</td>
            <td style="padding:6px 8px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(x.tender || "")}">${esc(x.tender || (n < 0 ? "Not recorded" : "—"))}</td>
            <td style="padding:6px 8px;text-align:right;font-weight:600;color:${n < 0 ? "#b91c1c" : "#15803d"};">${n > 0 ? "+" : ""}${n.toLocaleString()}</td>
            <td style="padding:6px 8px;text-align:right;">${(Number(x.balance_after) || 0).toLocaleString()}</td></tr>`;
        }).join("")}</tbody></table></div>`;
  } catch (e) {
    box.innerHTML = `<p class="bl-sub">Credit history could not be loaded.</p>`;
  }
}

// N5: a row whose title holds every word of the search (any comma term), e.g. "Boiler Replacement" for "boiler replacement"
function titleMatchesSearch(row) {
  const q = String(state.q || "").trim().toLowerCase();
  if (!q || !row) return false;
  const title = " " + String(row.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const stop = new Set(["and", "or", "the", "of", "for", "to", "in", "a", "an", "&"]);
  return q.split(",").some((term) => {
    const words = term.replace(/["']/g, " ").split(/[^a-z0-9]+/).filter((w) => w && !stop.has(w));
    return words.length > 0 && words.every((w) => title.includes(" " + w + " ") || title.includes(" " + w + "s ") || title.includes(" " + w.replace(/s$/, "") + " "));
  });
}
