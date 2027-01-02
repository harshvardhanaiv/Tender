function extractTextFromField(val) {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (Array.isArray(val)) {
    return val.map(item => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object") {
        return (item.name || item.supplier_name || item.title || JSON.stringify(item));
      }
      return String(item);
    }).join(" ");
  }
  if (typeof val === "object") {
    return (val.name || val.supplier_name || val.title || JSON.stringify(val));
  }
  return String(val);
}

function parseKeywordQuery(rawInput, defaultScope = "all") {
  const str = String(rawInput || "").trim();
  if (!str) return { query: "", scope: defaultScope || "all", hasPrefix: false };
  const prefixMatch = str.match(/^(supplier|winner|contractor|buyer|authority|title):\s*(.*)$/i);
  if (prefixMatch) {
    const rawPrefix = prefixMatch[1].toLowerCase();
    let scope = "all";
    if (["supplier", "winner", "contractor"].includes(rawPrefix)) scope = "supplier";
    else if (["buyer", "authority"].includes(rawPrefix)) scope = "buyer";
    else if (rawPrefix === "title") scope = "title";
    return {
      query: prefixMatch[2].trim(),
      scope: scope,
      hasPrefix: true
    };
  }
  return {
    query: str,
    scope: defaultScope || "all",
    hasPrefix: false
  };
}

const MATCH_ROLES = {
  title: { id: "title", label: "Matched as Title", order: 0, icon: "📄" },
  supplier: { id: "supplier", label: "Matched as Supplier / Winner", order: 1, icon: "🏆" },
  buyer: { id: "buyer", label: "Matched as Buyer / Authority", order: 2, icon: "🏛️" },
  scope: { id: "scope", label: "Matched in Description / Scope", order: 3, icon: "📝" },
  // rows a portal returned for this search whose own text does not show the word (its match is on text the list row lacks)
  portal: { id: "portal", label: "Returned by the portal", order: 4, icon: "🔎" },
  // S9: years away from closing: kept apart from the tenders with a deadline to meet
  openlist: { id: "openlist", label: "Open lists and long-running frameworks", order: 6, icon: "📂" },
};
const MATCH_ORDER_NONE = 5; // a row with no known match: after the matches, before the open lists

// S9: a list or framework that stays open for years ("3322 days" sat among real deadlines): more than two years to go
function deadlineSortTime(row) {
  const raw = String(row.submission_deadline || "").trim();
  const d = parseDate(raw) || parseDate(raw.split(/[ T,]/)[0]) || parseDate(row.deadline_date);
  if (d) {
    // a date without a time is open until the end of that day
    return d.getHours() || d.getMinutes() ? d.getTime() : d.getTime() + 864e5 - 1;
  }
  return typeof row.days_until_deadline === "number" ? Date.now() + row.days_until_deadline * 864e5 : null;
}

function isOpenList(row) {
  if (!row) return false;
  let days = row.days_until_deadline;
  if (typeof days !== "number") {
    const d = parseDate(String(row.submission_deadline || "").split(/[ T,]/)[0]);
    if (!d) return false;
    days = (d.getTime() - Date.now()) / 864e5;
  }
  return days > 730 && !isClosedTender(row);
}

function getRowMatchRole(row) {
  if (!row) return null;
  if (typeof isOpenList === "function" && isOpenList(row)) return "openlist";
  const r = (row._match_reason || "").toLowerCase();
  if (r === "title") return "title";
  if (r === "supplier name" || r === "subcontractor") return "supplier";
  if (r === "authority" || r === "buyer") return "buyer";
  if (r === "scope text" || r === "description") return "scope";
  if (r === "portal") return "portal";
  return null;
}

function shouldGroupMatchRoles(rows, scope, query) {
  // A column sort orders the whole list; the match groups (title / supplier / description) only apply to the default order
  if (state.sort) return false;
  const parsed = parseKeywordQuery(query, scope || state.keywordScope || "all");
  if (parsed.scope !== "all") return false;
  if (!rows || rows.length < 2) return false;
  // open lists go below the rest, whatever was searched
  if (typeof isOpenList === "function") {
    const lists = rows.filter((r) => isOpenList(r)).length;
    if (lists) return lists < rows.length;
  }
  if (!parsed.query || parsed.query === "all" || parsed.query === "*") return false;

  const rolesFound = new Set();
  for (const r of rows) {
    const role = getRowMatchRole(r);
    if (role) rolesFound.add(role);
    if (rolesFound.size >= 2) return true;
  }
  return false;
}

// Rows that match only because a supplier's name has the word start folded away (D19); the group header shows the count
const _collapsedMatchGroups = new Set(["supplier"]);
function _resetCollapsedMatchGroups() {
  _collapsedMatchGroups.clear();
  _collapsedMatchGroups.add("supplier");
}
window.toggleMatchGroupCollapse = function (role) {
  if (_collapsedMatchGroups.has(role)) {
    _collapsedMatchGroups.delete(role);
  } else {
    _collapsedMatchGroups.add(role);
  }
  const isCollapsed = _collapsedMatchGroups.has(role);
  // React draws the fold from the state; the old HTML is changed where it stands
  const list = state.view === "card" ? $("resultsCards") : $("resultsBody");
  if (list && list.dataset.react) { renderRows(); return; }
  document.querySelectorAll(`[data-match-group-chevron="${role}"]`).forEach((el) => {
    el.classList.toggle("collapsed", isCollapsed);
  });
  document.querySelectorAll(`[data-match-group-row="${role}"]`).forEach((el) => {
    el.style.display = isCollapsed ? "none" : "";
  });
};

function getContractDuration(row) {
  if (!row) return "Not available";
  const direct = row.contract_duration_in_months_or_years_including_any_options_and_renewals ||
                 row.contract_duration ||
                 row.duration ||
                 row.duration_str;
  if (direct && String(direct).trim()) {
    const s = String(direct).trim();
    if (s.toLowerCase() !== "null" && s.toLowerCase() !== "undefined") {
      return s;
    }
  }
  if (row.duration_months != null && row.duration_months !== "" && !isNaN(row.duration_months)) {
    const m = parseInt(row.duration_months, 10);
    return m === 1 ? "1 month" : `${m} months`;
  }
  if (row.duration_days != null && row.duration_days !== "" && !isNaN(row.duration_days)) {
    const d = parseInt(row.duration_days, 10);
    if (d >= 30 && d % 30 === 0) {
      const m = Math.round(d / 30);
      return m === 1 ? "1 month" : `${m} months`;
    }
    return d === 1 ? "1 day" : `${d} days`;
  }
  const startRaw = row.contract_start_date || row.start_date || row.award_start_date;
  const endRaw = row.contract_end_date || row.end_date || row.award_end_date;
  if (startRaw && endRaw) {
    const dtStart = new Date(startRaw);
    const dtEnd = new Date(endRaw);
    if (!isNaN(dtStart.getTime()) && !isNaN(dtEnd.getTime()) && dtEnd > dtStart) {
      const diffDays = Math.round((dtEnd - dtStart) / (1000 * 60 * 60 * 24));
      const diffMonths = Math.round(diffDays / 30.4375);
      if (diffMonths >= 12 && diffMonths % 12 === 0) {
        const y = diffMonths / 12;
        return y === 1 ? "1 year" : `${y} years`;
      }
      if (diffMonths >= 1) {
        return diffMonths === 1 ? "1 month" : `${diffMonths} months`;
      }
      return `${diffDays} days`;
    }
  }
  return "Not available";
}

function getAwardDate(row) {
  if (!row) return "Not available";
  const raw = row.award_date ||
              row.contract_award_date ||
              row.date_signed ||
              row.date_awarded ||
              row.awarded_date ||
              row.award_notice_date;
  if (raw && String(raw).trim()) {
    const str = String(raw).trim().split(" ")[0].split("T")[0];
    if (str && str.toLowerCase() !== "null" && str.toLowerCase() !== "undefined") {
      return str;
    }
  }
  const isAward = (row.status || "").toLowerCase() === "awarded" ||
                  (row.notice_type || "").toLowerCase().includes("award");
  if (isAward && row.date_published) {
    const str = String(row.date_published).trim().split(" ")[0].split("T")[0];
    if (str) return str;
  }
  return "Not available";
}

function getProcurementRoute(row) {
  if (!row) return "Not available";
  const raw = row.procurement_route ||
              row.procedure ||
              row.procurement_type ||
              row.award_procedure ||
              row.procurement_method ||
              row.procurementMethodDetails;
  if (raw && String(raw).trim()) {
    const s = String(raw).trim();
    if (s.toLowerCase() !== "null" && s.toLowerCase() !== "undefined") {
      if (s.toLowerCase() === "open") return "Open competition";
      if (s.toLowerCase() === "directaward" || s.toLowerCase() === "direct_award") return "Direct award";
      return s;
    }
  }
  return "Not available";
}

// S3: the value field was empty, so the figure was read from the notice's description (tender_app/value_text.py)
const VALUE_FROM_DESC_HTML = ` <span class="value-from-desc" title="The notice gives no value; this figure is from its description">(from description)</span>`;

// "£60,000,000,000" is wider than the column at its usual size: those get smaller figures, so a number is never split over two lines.
// The same rule is in frontend/src/screens/Search.tsx.
function valueCellClass(text) {
  return "col-value td--value" + (/^\S{15,}$/.test(String(text || "")) ? " td--value-long" : "");
}

function getContractValue(row) {
  if (!row) return "Not available";
  const v = row.contract_value || row.awarded_can_value || row.estimated_value_eur || row.estimated_value;
  if (v != null && String(v).trim() && String(v).trim() !== "0" && String(v).trim() !== "-1") {
    const formatted = formatValue(v, row.source);
    if (formatted) return formatted + (row.value_source === "description" && !row.contract_value && !row.awarded_can_value ? " (from description)" : "");
  }
  return "Not available";
}

function getAwardedSupplier(row) {
  if (!row) return "Not available";
  const s = row.supplier_name ||
            row.awarded_supplier ||
            row.awarded_to ||
            row.winner ||
            row.winning_bidder ||
            row.contractor ||
            row.company_name;
  if (s && String(s).trim()) {
    const str = extractTextFromField(s).trim();
    if (str && str.toLowerCase() !== "null" && str.toLowerCase() !== "undefined") {
      return str;
    }
  }
  return "Not available";
}

function getBuyerAuthority(row) {
  if (!row) return "Not available";
  const a = row.contracting_authority ||
            row.authority_name ||
            row.authority ||
            row.buyer ||
            row.buyer_name ||
            row.published_by ||
            row.customer_name;
  if (a && String(a).trim()) {
    const str = extractTextFromField(a).trim();
    if (str && str.toLowerCase() !== "null" && str.toLowerCase() !== "undefined") {
      return str;
    }
  }
  return "Not available";
}

function getActiveTableScope() {
  const rawQ = (state.q || "").trim();
  const parsed = parseKeywordQuery(rawQ, state.keywordScope || "all");
  if (parsed.scope === "supplier" || parsed.scope === "buyer") {
    return parsed.scope;
  }
  return "all";
}

const TABLE_COLUMNS = {
  all: [
    { id: "select", label: "", width: "34px", className: "col-select", type: "select" },
    { id: "watchlist", label: "", width: "32px", className: "col-watchlist", type: "watchlist" },
    { id: "source", label: "Source", labelKey: "th_source", width: "130px", className: "col-source", type: "source" },
    { id: "fit", label: "Fit", labelKey: "th_ai_fit", width: "112px", className: "col-fit", type: "fit", sortable: true },
    { id: "title", label: "Title", labelKey: "th_title", width: "320px", className: "col-title", type: "title", sortable: true },
    { id: "authority", label: "Buyer", labelKey: "th_authority", width: "210px", className: "col-authority", type: "authority" },
    { id: "value", label: "Value", labelKey: "th_value", width: "100px", className: "col-value", type: "value", sortable: true },
    { id: "procedure", label: "Procedure", labelKey: "th_procedure", width: "110px", className: "col-procedure", type: "procedure" },
    { id: "published", label: "Published", labelKey: "th_published", width: "96px", className: "col-published", type: "published", sortable: true },
    { id: "days", label: "Deadline", labelKey: "th_days_left", width: "90px", className: "col-days", type: "days", sortable: true },
    { id: "status", label: "Status", labelKey: "th_status", width: "90px", className: "col-status", type: "status" },
    { id: "track", label: "Track", labelKey: "th_pipeline", width: "90px", className: "col-track", type: "track" },
  ],
  supplier: [
    { id: "select", label: "", width: "34px", className: "col-select", type: "select" },
    { id: "watchlist", label: "", width: "32px", className: "col-watchlist", type: "watchlist" },
    { id: "source", label: "Source", width: "130px", className: "col-source", type: "source" },
    { id: "title", label: "Title", width: "320px", className: "col-title", type: "title", sortable: true },
    { id: "authority", label: "Buyer / Authority", width: "210px", className: "col-authority", type: "authority", sortable: true },
    { id: "value", label: "Contract Value", width: "130px", className: "col-value", type: "value", sortable: true },
    { id: "duration", label: "Contract Duration", width: "150px", className: "col-duration", type: "duration", sortable: true },
    { id: "award_date", label: "Award Date", width: "104px", className: "col-award-date", type: "award_date", sortable: true },
    { id: "procurement_route", label: "Procurement Route", width: "140px", className: "col-procurement-route", type: "procurement_route" },
    { id: "track", label: "Pipeline", width: "90px", className: "col-track", type: "track" },
  ],
  buyer: [
    { id: "select", label: "", width: "34px", className: "col-select", type: "select" },
    { id: "watchlist", label: "", width: "32px", className: "col-watchlist", type: "watchlist" },
    { id: "source", label: "Source", width: "130px", className: "col-source", type: "source" },
    { id: "title", label: "Title", width: "320px", className: "col-title", type: "title", sortable: true },
    { id: "supplier", label: "Awarded Supplier", width: "210px", className: "col-supplier", type: "supplier", sortable: true },
    { id: "value", label: "Contract Value", width: "130px", className: "col-value", type: "value", sortable: true },
    { id: "duration", label: "Contract Duration", width: "150px", className: "col-duration", type: "duration", sortable: true },
    { id: "award_date", label: "Award Date", width: "104px", className: "col-award-date", type: "award_date", sortable: true },
    { id: "procurement_route", label: "Procurement Route", width: "140px", className: "col-procurement-route", type: "procurement_route" },
    { id: "track", label: "Pipeline", width: "90px", className: "col-track", type: "track" },
  ],
};
window.TABLE_COLUMNS = TABLE_COLUMNS;

// S10 (28 Dec): 13 columns left room for three tenders on the screen. The table opens with the six people compare by; the
// others are switched on in the "Columns" menu and remembered. Only the search table of all fields has optional columns.
const OPTIONAL_COLUMNS = ["source", "procedure", "published", "status"];
const LS_TABLE_COLUMNS = "tf_table_columns";
function shownOptionalColumns() {
  const v = lsGet(LS_TABLE_COLUMNS, null);
  return Array.isArray(v) ? OPTIONAL_COLUMNS.filter((id) => v.includes(id)) : [];
}
function hiddenColumns(scope) {
  if (scope && scope !== "all") return [];
  const on = shownOptionalColumns();
  return OPTIONAL_COLUMNS.filter((id) => !on.includes(id));
}
// The columns are hidden by the table's class (tf-hide-status ...), so the rows need not be drawn again
function applyColumnChoice(scope) {
  const table = document.querySelector(".table");
  if (!table) return;
  const hidden = hiddenColumns(scope || _lastRenderedTableScope || "all");
  OPTIONAL_COLUMNS.forEach((id) => table.classList.toggle("tf-hide-" + id, hidden.includes(id)));
  // with optional columns on, the table scrolls sideways before its titles get too narrow to read (pages.css)
  table.classList.toggle("tf-more-columns", hidden.length > 0 ? hidden.length < OPTIONAL_COLUMNS.length : (scope || _lastRenderedTableScope || "all") === "all");
  applyColumnWidths();
}
function setOptionalColumn(id, on) {
  const next = OPTIONAL_COLUMNS.filter((x) => (x === id ? on : shownOptionalColumns().includes(x)));
  lsSet(LS_TABLE_COLUMNS, next);
  savePrefsToServer({ table_columns: JSON.stringify(next) });
  renderRows();
}

let _lastRenderedTableScope = null;

// ── The table header as data (Phase 3 step 8c) ─────────────────────────────────────────────────────────────────
// One model for what renderTableHeader(), updateSortHeader(), updateFitColumnVisibility(), initTableColumnResizing() and
// updateResultSelectionUI() each used to write into the header: labels, sort arrows, widths, the resize handles and the
// "tick all" box's tip. React draws it whole (tableHead / tableCols); without React the header is built from
// tableHeadHtml() when the columns change and those functions keep changing it in place, as before.
const _colLive = {};    // widths of a column being dragged, by column key (saved when the mouse is let go)
let _thWidths = {};     // header cells dragged since the columns were last built: the old header kept their width
let _colDragKey = null; // the column whose handle is being dragged
let _selectAllTip = null; // the "tick all" box's tip, from updateResultSelectionUI()

function tableColumnKey(c, i) {
  return (c.className || "").split(" ").find((x) => x.startsWith("col-")) || `col_${i}`;
}

// The label a sortable column shows before its arrow (updateSortHeader)
function sortHeaderBase(colId, scope, label) {
  return colId === "fit" ? t("th_ai_fit")
    : colId === "value" ? (scope === "all" ? t("th_value") : "Contract Value")
    : colId === "award_date" ? "Award Date"
    : colId === "duration" ? "Contract Duration"
    : colId === "title" ? t("th_title")
    : colId === "supplier" ? "Awarded Supplier"
    : colId === "authority" ? (scope === "all" ? t("th_authority") : "Buyer / Authority")
    : colId === "published" ? t("th_published")
    : colId === "days" ? t("th_days_left")
    : label;
}

// fitOn: given only by updateFitColumnVisibility(), which draws the fit column from whether a company is chosen (while a
// search is still loading the header is not otherwise redrawn)
// labelScope: the scope the sort labels are worded for (the search box's, which can be ahead of the columns drawn)
function tableHeaderModel(scope, fitOn, labelScope = scope) {
  const cols = TABLE_COLUMNS[scope] || TABLE_COLUMNS.all;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("tf_column_widths_v2") || "{}") || {}; } catch (_) { saved = {}; }
  return {
    cols: cols.map((c, i) => {
      const key = tableColumnKey(c, i);
      const label = c.labelKey ? t(c.labelKey) : c.label;
      let text = String(label);
      let sorted = false;
      if (c.sortable) {
        const clean = String(sortHeaderBase(c.id, labelScope, label)).replace(/\s*[↑↓↕]+\s*$/g, "").trim();
        let arrow = " ↕";
        if (c.id === "fit") {
          const fitSorted = state.sort === "fit_deep_desc" || state.sort === "fit_deep_asc";
          if (fitOn === undefined) {
            sorted = fitSorted;
            arrow = state.sort === "fit_deep_asc" ? " ↑" : fitSorted ? " ↓" : " ↕";
            text = clean + arrow;
          } else {
            sorted = fitOn && fitSorted;
            arrow = !fitOn ? " ↕" : state.sort === "fit_deep_desc" ? " ↓" : state.sort === "fit_deep_asc" ? " ↑" : " ↕";
            text = `${t("th_ai_fit")}${arrow}`;
          }
        } else {
          if (state.sort === `${c.id}_asc`) { sorted = true; arrow = " ↑"; }
          else if (state.sort === `${c.id}_desc`) { sorted = true; arrow = " ↓"; }
          text = clean + arrow;
        }
      }
      const live = _colLive[key];
      return {
        id: c.id, cls: c.className, key, sortable: !!c.sortable, sorted, label: String(label), text,
        colWidth: live ? `${live}px` : saved[key] ? `${saved[key]}px` : c.width,
        thWidth: _thWidths[key] ? `${_thWidths[key]}px` : "",
        thId: c.id === "fit" ? "thFit" : c.id === "value" ? "thValue" : c.sortable && c.id !== "select" ? `th_${c.id}` : "",
        resizer: i < cols.length - 1, resizing: _colDragKey === key,
        tip: c.id === "select" ? (_selectAllTip || "Tick every tender in this list (for Export)") : "",
      };
    }),
  };
}

function tableColsHtml(m) {
  return m.cols.map((c) => `<col class="${esc(c.cls)}" style="width: ${esc(c.colWidth)};">`).join("");
}

function tableHeadHtml(m) {
  return "<tr>" + m.cols.map((c) => {
    const cls = c.cls + (c.sortable ? " th--sortable" : "") + (c.sorted ? " th--sorted" : "");
    const style = (c.sortable ? "cursor: pointer;" : "") + (c.thWidth ? ` width: ${c.thWidth};` : "");
    const inner = c.id === "select"
      ? `<input type="checkbox" id="chkSelectAllResults" title="${esc(c.tip)}" aria-label="Select all tenders in this list">`
      : c.id === "watchlist" ? ""
      : c.id === "fit" ? `<span class="fit-sort-label">${esc(c.text)}</span>`
      : c.sortable ? `<span class="sort-label">${esc(c.text)}</span>`
      : `<span>${esc(c.text)}</span>`;
    return `<th class="${esc(cls)}" data-col="${esc(c.id)}"`
      + (style ? ` style="${style.trim()}"` : "")
      + (c.sortable ? ` title="${esc(`Click to sort by ${c.label}`)}"` : "")
      + (c.thId ? ` id="${esc(c.thId)}"` : "")
      + `>${inner}`
      + (c.resizer ? `<div class="col-resizer${c.resizing ? " is-resizing" : ""}"></div>` : "")
      + `</th>`;
  }).join("") + "</tr>";
}

function tableHeaderIsReact() {
  const thead = $("resultsHead");
  return !!thead && thead.dataset.react === "tableHead";
}

// React draws the header whole from the model; false when React has not loaded (the caller changes the header in place).
// With no scope: the columns drawn last, worded for the search box's scope (what updateSortHeader() did in place).
function drawTableHeader(scope, fitOn) {
  const thead = $("resultsHead");
  const colgroup = $("resultsColgroup");
  if (!thead || !colgroup || !window.TFDraw) return false;
  const m = scope ? tableHeaderModel(scope, fitOn) : tableHeaderModel(_lastRenderedTableScope || "all", fitOn, getActiveTableScope());
  if (!window.TFDraw("tableHead", thead, m)) return false;
  window.TFDraw("tableCols", colgroup, m);
  return true;
}

function renderTableHeader(activeScope) {
  const table = document.querySelector(".table");
  if (!table) return;

  const colgroup = $("resultsColgroup") || table.querySelector("colgroup");
  const thead = $("resultsHead") || table.querySelector("thead");

  if (_lastRenderedTableScope !== activeScope) {
    _lastRenderedTableScope = activeScope;
    _thWidths = {}; // new header cells: no dragged widths yet

    if (!drawTableHeader(activeScope)) {
      const m = tableHeaderModel(activeScope);
      if (colgroup) colgroup.innerHTML = tableColsHtml(m);
      if (thead) thead.innerHTML = tableHeadHtml(m);
    }

    if (typeof initTableColumnResizing === "function") {
      initTableColumnResizing();
    }
  } else if (tableHeaderIsReact()) {
    drawTableHeader(activeScope);
    return;
  }

  updateSortHeader();
}

let _colJustDragged = false; // set by a drag of a column's handle (18-results-render.js) until its click has passed

// The header's clicks, for React's header and the old one alike: sort, tick all. A click on a column's resize handle, or
// the click that ends a drag of it, is not a sort (each used to sort the column as well).
document.addEventListener("click", (e) => {
  const th = e.target.closest && e.target.closest("#resultsHead th.th--sortable[data-col]");
  if (!th) return;
  if (_colJustDragged || e.target.closest(".col-resizer")) return;
  if (!state.rows || !state.rows.length) return;
  handleTableColumnSort(th.getAttribute("data-col"));
});
document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "chkSelectAllResults") selectAllResults(e.target.checked);
});

function handleTableColumnSort(colId) {
  const wrap = document.querySelector(".table-wrap");
  if (wrap) wrap.classList.add("sorting-fade");

  setTimeout(() => {
    if (colId === "fit") {
      // highest first, then lowest first, then unsorted, like the other columns (10 Dec live test D.10)
      state.sort = state.sort === "fit_deep_desc" ? "fit_deep_asc" : state.sort === "fit_deep_asc" ? null : "fit_deep_desc";
    } else if (colId === "value") {
      state.sort = state.sort === "value_asc" ? "value_desc"
        : state.sort === "value_desc" ? null
        : "value_asc";
    } else if (colId === "award_date") {
      state.sort = state.sort === "award_date_desc" ? "award_date_asc"
        : state.sort === "award_date_asc" ? null
        : "award_date_desc";
    } else if (colId === "duration") {
      state.sort = state.sort === "duration_desc" ? "duration_asc"
        : state.sort === "duration_asc" ? null
        : "duration_desc";
    } else if (colId === "title") {
      state.sort = state.sort === "title_asc" ? "title_desc"
        : state.sort === "title_desc" ? null
        : "title_asc";
    } else if (colId === "supplier") {
      state.sort = state.sort === "supplier_asc" ? "supplier_desc"
        : state.sort === "supplier_desc" ? null
        : "supplier_asc";
    } else if (colId === "authority") {
      state.sort = state.sort === "authority_asc" ? "authority_desc"
        : state.sort === "authority_desc" ? null
        : "authority_asc";
    } else if (colId === "published") {
      state.sort = state.sort === "published_desc" ? "published_asc"
        : state.sort === "published_asc" ? null
        : "published_desc";
    } else if (colId === "days") {
      state.sort = state.sort === "days_asc" ? "days_desc"
        : state.sort === "days_desc" ? null
        : "days_asc";
    }

    renderRows();
    if (wrap) wrap.classList.remove("sorting-fade");
  }, 50);
}

// ── Scope label ────────────────────────────────────────────────────────────
const SCOPE_LABEL_KEYS = {
  all:      "label_all_fields",
  title:    "scope_label_title",
  supplier: "scope_label_supplier",
  buyer:    "scope_label_buyer",
};

function updateScopeLabelAndHint(scope) {
  // Update the visible text inside the custom segment button
  const labelElRm = $("searchScopeTextRm");
  if (labelElRm) {
    labelElRm.textContent = t(SCOPE_LABEL_KEYS[scope] || "label_all_fields");
  }

  // Update active state on dropdown items (if the panel is open)
  document.querySelectorAll(".search-scope-dropdown-item").forEach(el => {
    el.classList.toggle("active", el.dataset.scopeValue === scope);
  });
}

function setKeywordScope(scope, syncInputPrefix = false) {
  const prevTableScope = getActiveTableScope();
  const validScopes = ["all", "title", "supplier", "buyer"];
  state.keywordScope = validScopes.includes(scope) ? scope : "all";

  // Persist so scope survives page refresh
  lsSet(LS_KEYWORD_SCOPE, state.keywordScope);

  const select2 = $("rmKeywordScopeSelect");
  if (select2 && select2.value !== state.keywordScope) {
    select2.value = state.keywordScope;
  }

  // Update the visible label in the custom scope segment
  updateScopeLabelAndHint(state.keywordScope);

  if (syncInputPrefix) {
    const syncInput = (inputEl) => {
      if (!inputEl) return;
      const parsed = parseKeywordQuery(inputEl.value, "all");
      inputEl.value = parsed.query;
      inputEl.title = parsed.query;
    };
    syncInput($("rmSearchKeywordInput"));
    syncInput($("rmSearchInput"));
    state.q = ($("rmSearchKeywordInput")?.value || state.q || "").trim();
  }

  const newTableScope = getActiveTableScope();
  if (newTableScope === "supplier" || newTableScope === "buyer") {
    if (!state.sort || state.sort === "fit_deep_desc") {
      state.sort = "award_date_desc";
    }
  } else {
    if (state.sort === "award_date_desc" || state.sort === "award_date_asc") {
      state.sort = null;
    }
  }

  _resetCollapsedMatchGroups();
  if (typeof renderRows === "function") renderRows();
  if (typeof updateResultsTotal === "function") updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

function syncKeywordScopeFromInput(val) {
  const parsed = parseKeywordQuery(val, state.keywordScope || "all");
  if (parsed.hasPrefix) {
    if (state.keywordScope !== parsed.scope) {
      state.keywordScope = parsed.scope;
      lsSet(LS_KEYWORD_SCOPE, state.keywordScope);
      const s2 = $("rmKeywordScopeSelect");
      if (s2) s2.value = parsed.scope;
      updateScopeLabelAndHint(parsed.scope);
    }
  }
  const newTableScope = getActiveTableScope();
  if (newTableScope === "supplier" || newTableScope === "buyer") {
    if (!state.sort || state.sort === "fit_deep_desc") {
      state.sort = "award_date_desc";
    }
  } else {
    if (state.sort === "award_date_desc" || state.sort === "award_date_asc") {
      state.sort = null;
    }
  }
}

