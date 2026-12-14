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
};

function getRowMatchRole(row) {
  if (!row) return null;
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
  if (!parsed.query || parsed.query === "all" || parsed.query === "*") return false;
  if (!rows || rows.length < 2) return false;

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
    { id: "fit", label: "Keyword Score", labelKey: "th_ai_fit", width: "112px", className: "col-fit", type: "fit", sortable: true },
    { id: "ai_score", label: "AI Deep Score", labelKey: "th_ai_score", width: "76px", className: "col-ai-score", type: "ai_score" },
    { id: "title", label: "Title", labelKey: "th_title", width: "320px", className: "col-title", type: "title", sortable: true },
    { id: "authority", label: "Authority", labelKey: "th_authority", width: "210px", className: "col-authority", type: "authority" },
    { id: "value", label: "Value", labelKey: "th_value", width: "100px", className: "col-value", type: "value", sortable: true },
    { id: "procedure", label: "Procedure", labelKey: "th_procedure", width: "110px", className: "col-procedure", type: "procedure" },
    { id: "published", label: "Published", labelKey: "th_published", width: "96px", className: "col-published", type: "published", sortable: true },
    { id: "days", label: "Days Left", labelKey: "th_days_left", width: "90px", className: "col-days", type: "days" },
    { id: "status", label: "Status", labelKey: "th_status", width: "90px", className: "col-status", type: "status" },
    { id: "track", label: "Pipeline", labelKey: "th_pipeline", width: "90px", className: "col-track", type: "track" },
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

let _lastRenderedTableScope = null;

function renderTableHeader(activeScope) {
  const table = document.querySelector(".table");
  if (!table) return;

  const cols = TABLE_COLUMNS[activeScope] || TABLE_COLUMNS.all;
  const colgroup = $("resultsColgroup") || table.querySelector("colgroup");
  const thead = $("resultsHead") || table.querySelector("thead");

  if (_lastRenderedTableScope !== activeScope) {
    _lastRenderedTableScope = activeScope;

    if (colgroup) {
      colgroup.innerHTML = "";
      for (const c of cols) {
        const colEl = document.createElement("col");
        colEl.className = c.className;
        colEl.style.width = c.width;
        colgroup.appendChild(colEl);
      }
    }

    if (thead) {
      thead.innerHTML = "";
      const tr = document.createElement("tr");

      for (const c of cols) {
        const th = document.createElement("th");
        const label = c.labelKey ? t(c.labelKey) : c.label;
        th.className = c.className;
        th.setAttribute("data-col", c.id);
        if (c.sortable) {
          th.classList.add("th--sortable");
          th.style.cursor = "pointer";
          th.title = `Click to sort by ${label}`;
        }
        if (c.id === "select") {
          th.innerHTML = `<input type="checkbox" id="chkSelectAllResults" title="Tick every tender in this list (for Export)" aria-label="Select all tenders in this list">`;
          th.querySelector("input").addEventListener("change", (e) => selectAllResults(e.target.checked));
        } else if (c.id === "watchlist") {
          // Empty watchlist col header
        } else if (c.id === "fit") {
          th.id = "thFit";
          th.innerHTML = `<span class="fit-sort-label">${esc(label)} ↕</span>`;
        } else if (c.id === "value") {
          th.id = "thValue";
          th.innerHTML = `<span class="sort-label">${esc(String(label).replace(/\s*[↑↓↕]+\s*$/, ""))} ↕</span>`;
        } else if (c.sortable) {
          th.id = `th_${c.id}`;
          th.innerHTML = `<span class="sort-label">${esc(label)} ↕</span>`;
        } else {
          const span = document.createElement("span");
          span.textContent = label;
          th.appendChild(span);
        }

        if (c.sortable) {
          th.addEventListener("click", () => {
            if (!state.rows || !state.rows.length) return;
            handleTableColumnSort(c.id);
          });
        }

        tr.appendChild(th);
      }

      thead.appendChild(tr);
    }

    if (typeof initTableColumnResizing === "function") {
      initTableColumnResizing();
    }
  }

  updateSortHeader();
}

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
    }

    renderRows();
    if (wrap) wrap.classList.remove("sorting-fade");
  }, 50);
}

// ── Scope label + hint bar ────────────────────────────────────────────────
const SCOPE_LABEL_KEYS = {
  all:      "label_all_fields",
  title:    "scope_label_title",
  supplier: "scope_label_supplier",
  buyer:    "scope_label_buyer",
};

const SCOPE_HINT_KEYS = {
  supplier: "scope_hint_supplier",
  buyer:    "scope_hint_buyer",
  title:    null,
  all:      null,
};

function updateScopeLabelAndHint(scope) {
  // Update the visible text inside the custom segment button
  const labelEl = $("searchScopeText");
  if (labelEl) {
    labelEl.textContent = t(SCOPE_LABEL_KEYS[scope] || "label_all_fields");
  }
  const labelElRm = $("searchScopeTextRm");
  if (labelElRm) {
    labelElRm.textContent = t(SCOPE_LABEL_KEYS[scope] || "label_all_fields");
  }

  // Update active state on dropdown items (if the panel is open)
  document.querySelectorAll(".search-scope-dropdown-item").forEach(el => {
    el.classList.toggle("active", el.dataset.scopeValue === scope);
  });

  // Update the hint bar below the search input
  const hintBar = $("scopeHintBar");
  if (!hintBar) return;
  const hintKey = SCOPE_HINT_KEYS[scope];
  const hint = hintKey ? t(hintKey) : null;
  if (hint) {
    hintBar.innerHTML =
      `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">` +
      `<circle cx="6" cy="6" r="5.5" stroke="currentColor" stroke-opacity="0.5"/>` +
      `<path d="M6 5v3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>` +
      `<circle cx="6" cy="3.75" r="0.6" fill="currentColor"/>` +
      `</svg>${hint}`;
    hintBar.classList.remove("hidden");
  } else {
    hintBar.classList.add("hidden");
  }
}

function setKeywordScope(scope, syncInputPrefix = false) {
  const prevTableScope = getActiveTableScope();
  const validScopes = ["all", "title", "supplier", "buyer"];
  state.keywordScope = validScopes.includes(scope) ? scope : "all";

  // Persist so scope survives page refresh
  lsSet(LS_KEYWORD_SCOPE, state.keywordScope);

  const select1 = $("keywordScopeSelect");
  if (select1 && select1.value !== state.keywordScope) {
    select1.value = state.keywordScope;
  }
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
    syncInput($("q"));
    syncInput($("rmSearchKeywordInput"));
    syncInput($("rmSearchInput"));
    state.q = ($("q")?.value || $("rmSearchKeywordInput")?.value || state.q || "").trim();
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
      const s1 = $("keywordScopeSelect");
      if (s1) s1.value = parsed.scope;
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

