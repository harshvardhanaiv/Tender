function renderRows() {
  try { renderPossibleDuplicates(); } catch (e) { /* a side list: never costs the results */ }
  if (typeof syncSearchUrl === "function") syncSearchUrl();
  if (typeof distanceFilterOn === "function" && distanceFilterOn()) tenderLocator.want(state.rows); // answers redraw the list, which asks for the next batch
  const wrap = document.querySelector(".table-wrap");
  // Reading scrollTop makes the browser lay out the whole page there and then (~100-180 ms at start-up on a
  // mid-range laptop, and renderRows runs several times before the first search). The list's own scroll
  // listener says whether there is anything to keep, so an unscrolled list never pays for the read.
  if (wrap && !wrap._tfScrollWatch && wrap.addEventListener) {
    wrap._tfScrollWatch = true;
    wrap.addEventListener("scroll", () => { wrap._tfScrolled = wrap.scrollTop > 0; }, { passive: true });
  }
  const scrollTop = wrap && wrap._tfScrolled ? wrap.scrollTop : 0;

  const tableEl = document.querySelector(".table");
  const cardsWrap = $("resultsCards");
  const body = $("resultsBody");
  const isCard = state.view === "card";

  if (tableEl) tableEl.classList.toggle("hidden", isCard);
  if (cardsWrap) cardsWrap.classList.toggle("hidden", !isCard);

  updateFitColumnVisibility();

  const allRows = filteredAndSortedRows();
  if (typeof renderValueHiddenHint === "function") renderValueHiddenHint(allRows.length);
  if (typeof renderDistanceHiddenHint === "function") renderDistanceHiddenHint();
  const totalCount = allRows.length;

  if (!state.currentPage) state.currentPage = 1;
  if (!state.pageSize) state.pageSize = 25;

  const pageSize = state.pageSize === "all" ? (totalCount || 1) : parseInt(state.pageSize, 10);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  if (state.currentPage > totalPages) state.currentPage = totalPages;
  if (state.currentPage < 1) state.currentPage = 1;

  const startIndex = (state.currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalCount);
  const rows = (state.pageSize === "all") ? allRows : allRows.slice(startIndex, endIndex);

  // Keep skeletons while a search is still loading and nothing has arrived yet.
  if (!allRows.length && state.searchPhase === "loading" && !state.rows.length) {
    renderSkeletonRows();
    updateViewToggle();
    renderPagination(0, 0, 0, 1);
    return;
  }

  const rawQ = (state.q || "").trim();
  const parsedQ = parseKeywordQuery(rawQ, state.keywordScope || "all");
  const isGrouping = shouldGroupMatchRoles(allRows, parsedQ.scope, parsedQ.query);
  const activeTableScope = getActiveTableScope();
  renderTableHeader(activeTableScope);
  applyColumnChoice(activeTableScope);

  const list = resultsListModel(rows, allRows, isGrouping, activeTableScope, isCard);
  _listedRows = rows;
  if (isCard && cardsWrap) drawResultsList(cardsWrap, "searchCards", list);
  else if (body) drawResultsList(body, "searchRows", list);

  if (wrap && scrollTop) wrap.scrollTop = scrollTop;
  updateSortHeader();
  updateViewToggle();
  updateDetailsWatchlistButton();
  initTableColumnResizing();

  renderPagination(totalCount, startIndex + 1, endIndex, totalPages);
  if (typeof updateResultSelectionUI === "function") updateResultSelectionUI(allRows);
  // The header count is refreshed from this very list, so a filter, tab or term change that only re-renders the rows
  // can no longer leave "N tenders" describing an older list.
  try { updateResultsTotal(allRows); } catch (e) { /* non-critical header refresh */ }
}

function renderPagination(totalCount, startItem, endItem, totalPages) {
  let container = $("paginationBar");
  if (!container) {
    const tableWrap = document.querySelector(".table-wrap");
    if (tableWrap && tableWrap.parentNode) {
      container = document.createElement("div");
      container.id = "paginationBar";
      container.className = "pagination-bar";
      tableWrap.parentNode.insertBefore(container, tableWrap.nextSibling);
    }
  }
  if (!container) return;
  wirePagination(container);

  if (totalCount === 0) {
    _pager = null;
    container.innerHTML = "";
    container.style.display = "none";
    return;
  }

  container.style.display = "flex";
  container.style.flexShrink = "0";
  _pager = paginationModel(totalCount, startItem, endItem, totalPages);
  if (!window.TFDraw || !window.TFDraw("searchPager", container, _pager)) container.innerHTML = paginationHtml(_pager);
}

let _pager = null;

// The pager under the results as data: { total, start, end, totalPages, cur, size, pages: [page number, or 0 for "…"] }
function paginationModel(totalCount, startItem, endItem, totalPages) {
  const cur = state.currentPage || 1;
  const maxButtons = 5;
  let startPage = Math.max(1, cur - 2);
  let endPage = Math.min(totalPages, startPage + maxButtons - 1);
  if (endPage - startPage < maxButtons - 1) {
    startPage = Math.max(1, endPage - maxButtons + 1);
  }
  const pages = [];
  if (startPage > 1) {
    pages.push(1);
    if (startPage > 2) pages.push(0);
  }
  for (let p = startPage; p <= endPage; p++) pages.push(p);
  if (endPage < totalPages) {
    if (endPage < totalPages - 1) pages.push(0);
    pages.push(totalPages);
  }
  return {
    total: totalCount.toLocaleString(), start: (totalCount === 0 ? 0 : startItem).toLocaleString(), end: (totalCount === 0 ? 0 : endItem).toLocaleString(),
    totalPages, cur, size: String(state.pageSize || 25), pages,
  };
}

function paginationHtml(m) {
  const pageButtonsHtml = m.pages.map((p) => p === 0 ? `<span class="pg-dots">…</span>`
    : `<button type="button" class="pg-btn${p === m.cur ? " pg-btn--active" : ""}" data-page="${p}">${p}</button>`).join("");
  return `
    <div class="pg-info">
      Showing <strong>${m.start}–${m.end}</strong> of <strong>${m.total}</strong> tenders
    </div>

    <div class="pg-controls">
      <div class="pg-size-wrap">
        <label for="pgPageSizeSelect" class="pg-label">Per page:</label>
        <select id="pgPageSizeSelect" class="pg-select">
          <option value="25" ${m.size === "25" ? 'selected' : ''}>25</option>
          <option value="50" ${m.size === "50" ? 'selected' : ''}>50</option>
          <option value="100" ${m.size === "100" ? 'selected' : ''}>100</option>
          <option value="all" ${m.size === "all" ? 'selected' : ''}>All</option>
        </select>
      </div>

      <div class="pg-nav">
        <button type="button" class="pg-nav-btn" id="pgFirst" ${m.cur <= 1 ? 'disabled' : ''} title="First page">« First</button>
        <button type="button" class="pg-nav-btn" id="pgPrev" ${m.cur <= 1 ? 'disabled' : ''} title="Previous page">‹ Prev</button>

        <div class="pg-numbers">
          ${pageButtonsHtml}
        </div>

        <button type="button" class="pg-nav-btn" id="pgNext" ${m.cur >= m.totalPages ? 'disabled' : ''} title="Next page">Next ›</button>
        <button type="button" class="pg-nav-btn" id="pgLast" ${m.cur >= m.totalPages ? 'disabled' : ''} title="Last page">Last »</button>
      </div>

      <div class="pg-jump-wrap">
        <span class="pg-label">Page</span>
        <input type="number" id="pgJumpInput" class="pg-jump-input" min="1" max="${m.totalPages}" value="${m.cur}" />
        <span class="pg-label">of ${m.totalPages}</span>
      </div>
    </div>
  `;
}

// The pager's buttons, page size and page box, handled once for the bar (it is drawn again on every change)
function wirePagination(container) {
  if (container._tfWired) return;
  container._tfWired = true;
  const goTo = (p) => {
    if (!_pager) return;
    p = Math.min(Math.max(p, 1), _pager.totalPages);
    if (p !== state.currentPage) {
      state.currentPage = p;
      renderRows();
    }
  };
  container.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("button");
    if (!btn || btn.disabled || !_pager) return;
    if (btn.id === "pgFirst") goTo(1);
    else if (btn.id === "pgPrev") goTo((state.currentPage || 1) - 1);
    else if (btn.id === "pgNext") goTo((state.currentPage || 1) + 1);
    else if (btn.id === "pgLast") goTo(_pager.totalPages);
    else if (btn.matches(".pg-btn[data-page]")) {
      const p = parseInt(btn.getAttribute("data-page"), 10);
      if (p) goTo(p);
    }
  });
  container.addEventListener("change", (e) => {
    if (e.target.id !== "pgPageSizeSelect") return;
    state.pageSize = e.target.value;
    state.currentPage = 1;
    renderRows();
  });
  const jump = (input) => {
    const p = parseInt(input.value, 10);
    if (!isNaN(p)) goTo(p);
  };
  container.addEventListener("keydown", (e) => { if (e.target.id === "pgJumpInput" && e.key === "Enter") jump(e.target); });
  container.addEventListener("focusout", (e) => { if (e.target.id === "pgJumpInput") jump(e.target); });
}

// ---- The results list (Phase 3 step 8) ----

let _listedRows = []; // the rows drawn on this page of the list, in order: a click finds its row by its place

// The page of results as data: { view, cols, items: [{ group } | { row }], empty }
function resultsListModel(rows, allRows, isGrouping, scope, isCard) {
  const counts = {};
  if (isGrouping) {
    for (const r of allRows) {
      const role = getRowMatchRole(r);
      if (role) counts[role] = (counts[role] || 0) + 1;
    }
  }
  const items = [];
  let lastRole = null;
  for (const row of rows) {
    const role = isGrouping ? getRowMatchRole(row) : null;
    if (isGrouping && role && role !== lastRole) {
      lastRole = role;
      const meta = MATCH_ROLES[role];
      if (meta) items.push({ group: { role, icon: meta.icon, label: meta.label, count: counts[role] || 0, collapsed: _collapsedMatchGroups.has(role) } });
    }
    const m = isCard ? resultCardModel(row) : resultRowModel(row, scope);
    if (isGrouping && role) { m.group = role; m.hidden = _collapsedMatchGroups.has(role); }
    items.push({ row: m });
  }
  return { view: isCard ? "card" : "table", cols: (TABLE_COLUMNS[scope] || TABLE_COLUMNS.all).length - (typeof hiddenColumns === "function" ? hiddenColumns(scope).length : 0), items, empty: rows.length ? null : emptyStateModel() };
}

function matchGroupHeaderHtml(g, cols, isCard) {
  const inner = isCard ? `
              <span class="match-group-chevron ${g.collapsed ? 'collapsed' : ''}" data-match-group-chevron="${g.role}">▼</span>
              <span>${g.icon} ${esc(g.label)}</span>
              <span class="match-group-count">${g.count}</span>
            ` : `
              <td colspan="${cols}">
                <div class="match-group-header-content">
                  <span class="match-group-chevron ${g.collapsed ? 'collapsed' : ''}" data-match-group-chevron="${g.role}">▼</span>
                  <span>${g.icon} ${esc(g.label)}</span>
                  <span class="match-group-count">${g.count}</span>
                </div>
              </td>
            `;
  return isCard ? `<div class="match-group-header-card" data-match-group-header="${g.role}">${inner}</div>`
    : `<tr class="match-group-header-row" data-match-group-header="${g.role}">${inner}</tr>`;
}

function resultsListHtml(m) {
  const isCard = m.view === "card";
  if (m.empty) return isCard ? emptyStateHtml(m.empty) : `<tr><td colspan="${m.cols}">${emptyStateHtml(m.empty)}</td></tr>`;
  return m.items.map((it) => it.group ? matchGroupHeaderHtml(it.group, m.cols, isCard)
    : isCard ? resultCardHtml(it.row) : resultRowHtml(it.row)).join("");
}

function drawResultsList(el, name, m) {
  wireResultsList(el);
  if (!window.TFDraw || !window.TFDraw(name, el, m)) el.innerHTML = resultsListHtml(m);
}

// The row (or card) a click landed in, and the tender it shows; null for a group header, the empty state or loading rows
function _listedRowAt(el, target) {
  const item = target.closest("tr, article.result-card");
  if (!item || item.parentNode !== el || !item.querySelector(".track-btn")) return null;
  const items = [...el.children].filter((c) => !c.hasAttribute("data-match-group-header"));
  const row = _listedRows[items.indexOf(item)];
  return row ? { item, row } : null;
}

// A click opens the tender in the side panel; the second click of a double click shows that same tender full screen. By then
// the panel has opened and moved the list, so the second click can land on another row or on a button of the panel: it is
// caught on its way down (secondClickOfRow), wherever it lands.
let _rowClick = null; // the click that opened a tender last: { key, x, y, at }
function openListedRow(row, e) {
  _rowClick = e.detail ? { key: rowKey(row), x: e.clientX, y: e.clientY, at: Date.now() } : null; // detail 0: opened with the keyboard
  loadDetails(row);
}
function secondClickOfRow(e) {
  const first = _rowClick;
  _rowClick = null;
  if (!first || !e.detail || Date.now() - first.at > 500 || Math.abs(e.clientX - first.x) > 5 || Math.abs(e.clientY - first.y) > 5) return;
  if (state.activeKey !== first.key) return;
  e.preventDefault();
  e.stopPropagation();
  openExpandModal();
}
window.addEventListener("click", secondClickOfRow, true);

// Clicks in the results list, handled once for the table body and once for the cards (both are drawn again on every change)
function wireResultsList(el) {
  if (!el || el._tfWired) return;
  el._tfWired = true;
  el.addEventListener("click", (e) => {
    const t = e.target;
    if (!t.closest) return;
    if (t.closest("#btnEmptyStateCreateProfile")) {
      // This only ever shows when the user has zero profiles yet, so skip the (empty) list
      // view and go straight to the creation form — openCpModal would otherwise still make
      // them click "+ New Profile" a second time right after they just clicked this one.
      openCpModalForOnboarding();
      return;
    }
    const header = t.closest("[data-match-group-header]");
    if (header && header.parentNode === el) { window.toggleMatchGroupCollapse(header.getAttribute("data-match-group-header")); return; }
    const hit = _listedRowAt(el, t);
    if (!hit) return;
    const { row } = hit;
    if (t.closest(".result-select") || t.closest(".td--select")) { e.stopPropagation(); return; }
    // a buyer or supplier link: opened by the page-wide listener (openIntelFromList)
    if (t.closest("[data-open-buyer], [data-open-supplier], [data-find-suppliers]")) return;
    if (t.closest(".watchlist-btn")) {
      e.stopPropagation();
      const key = rowKey(row);
      if (pipelineStageOf(key) === "watching") untrackTender(key);
      else trackTender(row, "watching");
      return;
    }
    const track = t.closest(".track-btn");
    if (track) {
      e.stopPropagation();
      showStagePopover(track, row);
      return;
    }
    const title = t.closest("a.link");
    if (title && !title.classList.contains("corrects-link")) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      openListedRow(row, e);
      return;
    }
    if (t.closest("input, button, a")) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      window.open(tenderPermalink(row), "_blank");
      return;
    }
    openListedRow(row, e);
  });
  el.addEventListener("change", (e) => {
    const box = e.target;
    if (!box.classList || !box.classList.contains("result-select")) return;
    const hit = _listedRowAt(el, box);
    if (!hit) return;
    const key = rowKey(hit.row);
    if (el.dataset.react) {
      // React's tick follows the state, and React has already put it back by the time this runs: the click turns it over
      if (state.selectedKeys.has(key)) state.selectedKeys.delete(key); else state.selectedKeys.add(key);
      renderRows(); // React draws the tick and the row's colour from the state
      return;
    }
    if (box.checked) state.selectedKeys.add(key); else state.selectedKeys.delete(key);
    box.closest("tr")?.classList.toggle("tr--selected", box.checked);
    box.closest(".result-card")?.classList.toggle("result-card--selected", box.checked);
    updateResultSelectionUI();
  });
  el.addEventListener("submit", (e) => {
    if (e.target.id !== "qsForm") return;
    e.preventDefault();
    quickStartSubmit(el);
  });
}

// Buyer and supplier links in the results list and the tender details (no inline handlers, so any name opens)
document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest("[data-open-buyer], [data-open-supplier], [data-find-suppliers]");
  if (!t) return;
  e.stopPropagation();
  if (t.hasAttribute("data-open-buyer")) window.openBuyerProfileDrawer(t.getAttribute("data-open-buyer"));
  else if (t.hasAttribute("data-open-supplier")) window.openSupplierIntelligenceModal(t.getAttribute("data-open-supplier"));
  else window.openSupplierIntelligenceForTender(t.getAttribute("data-find-suppliers"), t.getAttribute("data-tender-title") || "", true);
});

// React's file has arrived: draw the list, the pager and the possible duplicates with it
// and the header, which is otherwise built only when its columns change
window.addEventListener("tf:react-screens", () => {
  if (!($("resultsBody") || $("resultsCards"))) return;
  _lastRenderedTableScope = null;
  renderRows();
});

function initTableColumnResizing() {
  const table = document.querySelector(".table");
  if (!table) return;
  if (tableHeaderIsReact()) return; // React's header draws the saved widths and the handles from its model

  const ths = table.querySelectorAll("thead th");
  const cols = table.querySelectorAll("colgroup col");
  const savedWidths = JSON.parse(localStorage.getItem("tf_column_widths_v2") || "{}");

  ths.forEach((th, i) => {
    const col = cols[i];
    const colClass = (th.className || "").split(" ").find(c => c.startsWith("col-"));
    const storageKeyName = colClass || `col_${i}`;

    if (savedWidths[storageKeyName] && col) {
      col.style.width = savedWidths[storageKeyName] + "px";
    }

    if (!th.querySelector(".col-resizer") && i < ths.length - 1) {
      const resizer = document.createElement("div");
      resizer.className = "col-resizer";
      th.appendChild(resizer);
    }
  });
}

const COL_MIN_WIDTH = {
  "col-select": 30, "col-watchlist": 30, "col-title": 120, "col-authority": 80, "col-supplier": 80,
};

// The stylesheet sets every column's width with !important, so a width written on the <col> or <th> did nothing (2 Jan).
// The widths a person has dragged go in a rule of their own that is stronger. cols: the columns on show, [{ key, px }].
// One column takes up the rest of the table: the title, or the last column once the title has a width of its own.
function columnWidthRules(cols, widths) {
  const shown = cols.filter((c) => c.px > 0);
  if (!shown.some((c) => widths[c.key])) return "";
  const rest = widths["col-title"] ? shown[shown.length - 1].key : "col-title";
  const table = "html body.tf-shell .app-layout .table.table.table.table";
  const rules = shown.filter((c) => widths[c.key] || c.key === rest)
    .map((c) => `${table} :is(col, th).${c.key} { width: ${c.key === rest ? "auto" : Math.round(widths[c.key]) + "px"} !important; }`);
  const least = shown.reduce((sum, c) => sum + (c.key === rest ? (rest === "col-title" ? 160 : 90) : widths[c.key] || c.px), 0);
  return rules.concat(`${table} { min-width: ${Math.round(least)}px !important; }`).join("\n");
}
function applyColumnWidths() {
  let widths = {};
  try { widths = JSON.parse(localStorage.getItem("tf_column_widths_v2") || "{}") || {}; } catch (_) { /* the standard widths */ }
  widths = { ...widths, ..._colLive };
  let style = $("tfColumnWidths");
  if (!style && !Object.keys(widths).length) return;
  if (!style) {
    style = document.createElement("style");
    style.id = "tfColumnWidths";
    document.head.appendChild(style);
  }
  const ths = Object.keys(widths).length ? [...document.querySelectorAll(".table thead th")] : [];
  const cols = ths.map((th, i) => ({ key: tableColumnKey({ className: th.className }, i), px: th.offsetWidth }));
  if (ths.length && !cols.some((c) => c.px)) return; // the table is not on show (cards): nothing to measure
  const css = columnWidthRules(cols, widths);
  if (style.textContent !== css) style.textContent = css;
}

// Dragging a column's handle, for React's header and the old one alike. React's header is redrawn with the width being
// dragged (_colLive); applyColumnWidths() makes the width count.
document.addEventListener("mousedown", (e) => {
  const resizer = e.target.closest && e.target.closest(".table thead .col-resizer");
  if (!resizer) return;
  const table = resizer.closest(".table");
  const th = resizer.closest("th");
  const ths = [...table.querySelectorAll("thead th")];
  const i = ths.indexOf(th);
  const cols = table.querySelectorAll("colgroup col");
  const colClass = (th.className || "").split(" ").find(c => c.startsWith("col-"));
  const storageKeyName = colClass || `col_${i}`;
  const react = tableHeaderIsReact();

  e.preventDefault();
  e.stopPropagation();

  const startX = e.pageX;
  const targetCol = cols[i] || th;
  const startWidth = targetCol.offsetWidth || th.offsetWidth;
  // The buyer's width is a share of the table, which a drag changes: it is fixed at what it is now
  const buyer = ths.find((x) => x.classList.contains("col-authority"));
  const buyerWidth = buyer ? buyer.offsetWidth : 0;
  let moved = false;

  if (react) { _colDragKey = storageKeyName; drawTableHeader(); }
  else resizer.classList.add("is-resizing");
  document.body.classList.add("is-col-resizing");

  const minColWidth = COL_MIN_WIDTH[storageKeyName] || 50;

  const onMouseMove = (moveEvent) => {
    const deltaX = moveEvent.pageX - startX;
    const newWidth = Math.max(minColWidth, startWidth + deltaX);
    moved = true;
    if (buyerWidth) _colLive["col-authority"] = buyerWidth;
    _colLive[storageKeyName] = newWidth;
    applyColumnWidths();
  };

  const onMouseUp = () => {
    _colJustDragged = true; // the click this mouseup makes is not a sort
    setTimeout(() => { _colJustDragged = false; }, 0);
    document.body.classList.remove("is-col-resizing");
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);

    if (moved) {
      const currentWidths = JSON.parse(localStorage.getItem("tf_column_widths_v2") || "{}");
      localStorage.setItem("tf_column_widths_v2", JSON.stringify({ ...currentWidths, ..._colLive }));
      Object.keys(_colLive).forEach((k) => { delete _colLive[k]; });
    }
    if (react) { _colDragKey = null; drawTableHeader(); }
    else resizer.classList.remove("is-resizing");
    applyColumnWidths();
  };

  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", onMouseUp);
}, true); // on the way down, so stopping it keeps it from the header cell and everything above, as the handle's own listener did
window.initTableColumnResizing = initTableColumnResizing;

// A double click on a handle puts every column back to its standard width
document.addEventListener("dblclick", (e) => {
  if (!e.target.closest || !e.target.closest(".table thead .col-resizer")) return;
  localStorage.removeItem("tf_column_widths_v2");
  if (tableHeaderIsReact()) drawTableHeader();
  applyColumnWidths();
});

function updateViewToggle() {
  const btnTable = $("btnViewTable");
  const btnCard = $("btnViewCard");
  if (btnTable) btnTable.classList.toggle("active", state.view !== "card");
  if (btnCard) btnCard.classList.toggle("active", state.view === "card");
  $("btnColumns")?.closest(".tf-columns")?.classList.toggle("hidden", state.view === "card" || getActiveTableScope() !== "all");
}

// S2 (28 Dec): a phone or an upright tablet always shows cards (a table chosen on the computer showed only the portal and the score there). The
// saved choice is not touched: it is kept aside and comes back when the window is wide again.
var PHONE_VIEW = "(max-width: 820px)";
var _wideView = null;
function onPhoneView() { return typeof window.matchMedia === "function" && window.matchMedia(PHONE_VIEW).matches; }
function applyPhoneView() {
  const before = state.view;
  if (onPhoneView()) {
    if (state.view !== "card") { _wideView = state.view; state.view = "card"; }
  } else if (_wideView) {
    state.view = _wideView;
    _wideView = null;
  }
  return state.view !== before;
}
if (typeof window.matchMedia === "function") {
  const mq = window.matchMedia(PHONE_VIEW);
  const changed = () => { if (applyPhoneView()) { renderRows(); updateViewToggle(); } };
  if (mq.addEventListener) mq.addEventListener("change", changed);
}

// The Columns and Export menus open under their button, above everything else. The results card hides what sticks out of it,
// so a menu drawn inside it was cut off (2 Jan). Without the popover API the menu stays where the CSS puts it.
function showBarMenu(btn, menu, on) {
  menu.classList.toggle("hidden", !on);
  btn.setAttribute("aria-expanded", String(on));
  if (!menu.showPopover) return;
  if (!on) { if (menu.matches(":popover-open")) menu.hidePopover(); return; }
  menu.setAttribute("popover", "manual");
  if (!menu.matches(":popover-open")) menu.showPopover();
  const b = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  const below = b.bottom + 4;
  menu.style.left = `${Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8))}px`;
  menu.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, b.top - h - 4) : below}px`;
}

// S10: the "Columns" menu beside the view buttons
(function initColumnsMenu() {
  const btn = $("btnColumns"), menu = $("columnsMenu");
  if (!btn || !menu) return;
  const show = (on) => {
    if (on) menu.querySelectorAll("input[data-col-toggle]").forEach((c) => { c.checked = shownOptionalColumns().includes(c.dataset.colToggle); });
    showBarMenu(btn, menu, on);
  };
  window.addEventListener("resize", () => show(false));
  btn.addEventListener("click", (e) => { e.stopPropagation(); show(menu.classList.contains("hidden")); });
  menu.addEventListener("click", (e) => e.stopPropagation());
  menu.addEventListener("change", (e) => { const c = e.target.closest("input[data-col-toggle]"); if (c) setOptionalColumn(c.dataset.colToggle, c.checked); });
  document.addEventListener("click", () => show(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.classList.contains("hidden")) { show(false); btn.focus(); } });
})();

function setView(view) {
  const newView = view === "card" ? "card" : "table";
  if (newView === "table" && onPhoneView()) return;
  if (state.view === newView) return;

  const tableWrap = document.querySelector(".table-wrap");
  const cardsWrap = $("resultsCards");
  const currentWrap = state.view === "card" ? cardsWrap : tableWrap;

  if (currentWrap) {
    currentWrap.classList.add("view-fade-out");
    setTimeout(() => {
      state.view = newView;
      lsSet(LS_VIEW, state.view);
      savePrefsToServer({ view: state.view });
      renderRows();
      updateViewToggle();
      if (tableWrap) tableWrap.classList.remove("view-fade-out");
      if (cardsWrap) cardsWrap.classList.remove("view-fade-out");
    }, 140);
  } else {
    state.view = newView;
    lsSet(LS_VIEW, state.view);
    savePrefsToServer({ view: state.view });
    renderRows();
    updateViewToggle();
  }
}

function tdText(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function retryDetails() {
  const key = state.activeKey;
  if (!key) return;
  const row = state.rows.find((r) => rowKey(r) === key);
  if (!row) return;
  loadDetails(row);
}

// The address names a tender ("/?source=procontract&id=DN238524") and another one opens: that part of the address goes, or a
// reload or a copied link opens the wrong tender (local re-test 17 Dec: Climate Action opened from Pipeline kept DN238524's)
function dropOtherTenderAddress(source, rid) {
  try {
    if (location.pathname !== "/") return;
    const p = new URLSearchParams(location.search);
    const src = p.get("source"), id = p.get("id") || p.get("tender_id");
    if (!src || !id || (src === String(source) && id === String(rid))) return;
    ["source", "id", "tender_id", "title", "tender_title"].forEach((k) => p.delete(k));
    const q = p.toString();
    history.replaceState(history.state, "", "/" + (q ? "?" + q : "") + location.hash);
  } catch (_) { /* no history */ }
}
async function loadDetails(row) {
  if (row && !row.resource_id && row.tender_key && row.tender_key.includes(":")) {
    const colonIdx = row.tender_key.indexOf(":");
    row.source = row.tender_key.substring(0, colonIdx);
    row.resource_id = row.tender_key.substring(colonIdx + 1);
  }
  const source = row.source || "etenders_ie";
  const rid = String(row.resource_id || "");
  const key = rowKey(row);
  state.activeKey = key;
  dropOtherTenderAddress(source, rid);
  if (window.RecentViews && key && row.title) window.RecentViews.record("tender", key, row.title, row.contracting_authority || "", window.RecentViews.slimRow(row));
  renderRows();

  // Reset the new-tab button to hidden until we know the URL.
  const btnTab = $("btnOpenNewTab");
  if (btnTab) { btnTab.href = "#"; btnTab.classList.add("hidden"); }

  setDetailsPanelVisible(true);
  // Live test 14 Dec: the panel stayed on a spinner for 24 s. What the results row already says (title, buyer, dates,
  // summary) shows at once, with a line saying the full notice is on its way; the full notice replaces it when it arrives.
  showDetailsPanel(row && row.title ? { ...detailsPanelModel(row, {}), fetching: true } : DETAILS_LOADING);
  const btnA = $("btnAnalyse");
  if (btnA) btnA.disabled = true;
  const btnS = $("btnSummary");
  if (btnS) btnS.disabled = true;
  const btnR = $("btnReadyBid");
  if (btnR) btnR.disabled = true;
  const btnD = $("btnDeepAnalysis");
  if (btnD) btnD.disabled = true;

  const enableRunButtons = () => ["btnAnalyse", "btnSummary", "btnReadyBid", "btnDeepAnalysis"].forEach(id => { const b = $(id); if (b) b.disabled = false; });
  // 8 Dec re-test T2: a custom tender has no notice to fetch (GET /api/tender/custom/... is a 404, which left every run
  // button disabled when it was opened from the Pipeline). Its details are kept with the tender: show those.
  if (isCustomTender(row)) {
    await hydrateCustomTender(row);
    if (state.activeKey !== key) return;
    window._detailRow = row;
    showDetailsPanel(detailsPanelModel(row, { deadline: true, fit: true, track: true }));
    enableRunButtons();
    syncExpandActionButtons();
    renderRows();
    if (!$("expandModal")?.classList.contains("hidden")) copyDetailsToExpand();
    if (state.autoExpandDetails) { state.autoExpandDetails = false; openExpandModal(); }
    return;
  }

  let url;
  const langParam = state.lang ? `?lang=${state.lang}` : "";
  if (source === "etenders_ie" && rid) {
    url = `/api/tender/${encodeURIComponent(rid)}${langParam}`;
  } else if (rid) {
    url = `/api/tender/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${langParam}`;
  } else {
    showDetailsPanel(detailsPanelModel(row, {}));
    const snippetUrl = row.detail_url || row.tender_url || "";
    if (btnTab && snippetUrl) { btnTab.href = snippetUrl; btnTab.classList.remove("hidden"); }
    if (state.autoExpandDetails) {
      state.autoExpandDetails = false;
      openExpandModal();
    }
    return;
  }

  try {
    const res = await fetch(url);
    if (!res.ok) {
      window._detailRow = row;
      showDetailsPanel(detailsPanelModel(row, { deadline: true, fit: true, track: true }));
      const fallbackUrl = row.detail_url || row.tender_url || "";
      if (btnTab && fallbackUrl) {
        btnTab.href = fallbackUrl;
        btnTab.classList.remove("hidden");
      }
      enableRunButtons();
      syncExpandActionButtons();
      renderRows();
      if (!$("expandModal")?.classList.contains("hidden")) copyDetailsToExpand();
      return;
    }
    const raw = await res.json();
    const data = detailsOverRow(row, raw);
    // Merge fetched detail fields back into the list row so everything is current.
    const idx = state.rows.findIndex((r) => rowKey(r) === key);
    if (idx !== -1) {
      Object.assign(state.rows[idx], detailsOverRow(state.rows[idx], raw));
    }
    // TF-R4 F3: the portal did not answer and the row has no real title (a tender's own link, an old saved row): ask once more
    if (raw && raw._stub && isStandInTitle((idx !== -1 ? state.rows[idx] : row).title) && !row._titleRetried) {
      row._titleRetried = true;
      setTimeout(() => { if (state.activeKey === key || (window._detailRow && rowKey(window._detailRow) === key)) loadDetails(idx !== -1 ? state.rows[idx] : row); }, 4000);
    }
    // The quick score is not worked out again here: opening a tender must not change its number in the list.
    const enrichedRow = idx !== -1 ? state.rows[idx] : { ...row, ...data };
    window._detailRow = enrichedRow;
    showDetailsPanel(detailsPanelModel(enrichedRow, { deadline: true, fit: true, track: true, notice: data }));
    // Show the new-tab button once we have the external notice URL.
    const tenderUrl = data.detail_url || data.tender_url || enrichedRow.detail_url || enrichedRow.tender_url || "";
    if (btnTab && tenderUrl) {
      btnTab.href = tenderUrl;
      btnTab.classList.remove("hidden");
    }
    const btnA = $("btnAnalyse");
    if (btnA) btnA.disabled = false;
    const btnS = $("btnSummary");
    if (btnS) btnS.disabled = false;
    const btnR = $("btnReadyBid");
    if (btnR) btnR.disabled = false;
    const btnD = $("btnDeepAnalysis");
    if (btnD) btnD.disabled = false;
    syncExpandActionButtons();
    renderRows();
    window._detailData = data;
    if (!$("expandModal")?.classList.contains("hidden")) copyDetailsToExpand();
    if (state.autoExpandDetails) {
      state.autoExpandDetails = false;
      openExpandModal();
    }
  } catch {
    window._detailRow = row;
    showDetailsPanel(detailsPanelModel(row, { deadline: true, track: true }));
    // Still try to surface external link from snippet data.
    const fallbackUrl = row.detail_url || row.tender_url || "";
    if (btnTab && fallbackUrl) {
      btnTab.href = fallbackUrl;
      btnTab.classList.remove("hidden");
    }
    syncExpandActionButtons();
    if (!$("expandModal")?.classList.contains("hidden")) copyDetailsToExpand();
    if (state.autoExpandDetails) {
      state.autoExpandDetails = false;
      openExpandModal();
    }
  }
}

function viewInPipeline(key) {
  // The tender's details window would otherwise stay open over the Pipeline and over whatever page is opened next (Re-test 8 B5)
  if (!$("expandModal")?.classList.contains("hidden")) closeExpandModal();
  openDashboard();
  if (!key) return;
  setTimeout(() => {
    const card = document.querySelector(`.dash-card[data-key="${CSS.escape(key)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("dash-card--highlighted");
      setTimeout(() => {
        card.classList.remove("dash-card--highlighted");
      }, 2500);
    }
  }, 150);
}
window.viewInPipeline = viewInPipeline;

// The track panel in the tender details: drawn from trackPanelModel(row) by trackPanelViewHtml() and by React
function trackPanelHtml(row) {
  return trackPanelViewHtml(trackPanelModel(row));
}

function trackPanelModel(row) {
  const key = rowKey(row);
  const stage = pipelineStageOf(key);
  return {
    key: String(key ?? ""),
    stage: stage ? String(stage) : "",
    label: stage ? `Tracking: ${STAGE_LABEL[stage]}` : "Track this tender",
    stages: PIPELINE_STAGES.map(s => ({ stage: s, color: String(STAGE_COLOR[s]), label: String(STAGE_LABEL[s]), active: stage === s })),
    notes: String(state.pipeline[key]?.notes || ""),
  };
}

function trackPanelViewHtml(m) {
  const stageButtons = m.stages.map(s =>
    `<button class="stage-btn ${esc(s.color)}${s.active ? " stage-btn--active" : ""}"
      data-track-stage="${esc(s.stage)}">${esc(s.label)}</button>`
  ).join("");
  return `
    <div class="track-panel" id="trackPanel">
      <div class="track-panel__head">
        <span class="track-panel__label">${esc(m.label)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="track-panel__view-pipeline" data-view-pipeline="${esc(m.key)}" title="View in Pipeline board">📊 View in pipeline</button>
          ${m.stage ? `<button class="track-panel__remove" data-untrack="${esc(m.key)}">Remove</button>` : ""}
        </div>
      </div>
      <div class="track-panel__stages">${stageButtons}</div>
      ${m.stage ? `<textarea class="track-panel__notes" id="trackNotes" placeholder="Add notes…" rows="2">${esc(m.notes)}</textarea>` : ""}
    </div>`;
}

function refreshTrackPanel(row) {
  if (detailsPanelIsReact()) {
    if (_detailsPanel.track) { _detailsPanel = { ..._detailsPanel, track: trackPanelModel(row) }; redrawDetailsPanel(); }
    return;
  }
  const panels = document.querySelectorAll("#trackPanel");
  if (!panels.length) return;
  panels.forEach(panel => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = trackPanelHtml(row);
    const fresh = wrapper.firstElementChild;
    if (fresh) panel.replaceWith(fresh);
  });
}

// The track panel's buttons (in the details panel and in the enlarged window)
document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest("#trackPanel [data-track-stage], #trackPanel [data-view-pipeline], #trackPanel [data-untrack]");
  if (!t) return;
  if (t.hasAttribute("data-track-stage")) trackTender(window._detailRow, t.getAttribute("data-track-stage"));
  else if (t.hasAttribute("data-view-pipeline")) viewInPipeline(t.getAttribute("data-view-pipeline"));
  else untrackTender(t.getAttribute("data-untrack"));
});

// Notes typed into the track panel are saved 800 ms after the last key, and the other copy of the box (the enlarged
// window's) shows them too. One listener for every copy, so the enlarged window's box saves as well.
const _trackNotesTimers = new WeakMap();
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!el || el.id !== "trackNotes") return;
  const key = el.closest("#trackPanel")?.querySelector("[data-view-pipeline]")?.getAttribute("data-view-pipeline");
  if (!key) return;
  clearTimeout(_trackNotesTimers.get(el));
  _trackNotesTimers.set(el, setTimeout(() => {
    savePipelineNotes(key, el.value);
    document.querySelectorAll("#trackNotes").forEach(other => {
      if (other !== el) other.value = el.value;
    });
  }, 800));
});

// ── The tender details panel (#details; the enlarged window #expandDetails shows the same) ─────────────────────
// What it shows last is kept, so the fit panel, the track panel or the top can be drawn again on their own.
// Drawn by detailsPanelHtml() and by React (frontend/src/screens/TenderDetails.tsx).
const DETAILS_LOADING = { loading: true };
let _detailsPanel = null;
let _detailsNonce = 0;

// parts: which pieces under the top (deadline banner, fit panel, track panel) and, with notice, the portal's details
function detailsPanelModel(row, parts) {
  return {
    loading: false,
    nonce: ++_detailsNonce,   // a newly opened tender: the notes box starts from the saved notes
    hero: detailsHeroModel(row),
    deadline: parts.deadline ? deadlineBannerModel(row) : null,
    fit: parts.fit ? fitPanelModel(row) : null,
    track: parts.track ? trackPanelModel(row) : null,
    notice: parts.notice ? noticeDetailsModel(parts.notice, row) : null,
    snippet: parts.notice ? null : snippetDetailsModel(row),
  };
}

function detailsLoadingHtml() {
  return `
    <div class="detail-loading">
      <div class="detail-loading__spinner"></div>
      <div class="detail-loading__text">Fetching tender details…</div>
    </div>
    <div class="detail-skel">
      <div class="skel-line skel-line--title" style="width:85%;height:14px;margin-bottom:18px"></div>
      <div class="skel-line" style="width:40%;margin-bottom:10px"></div>
      <div class="skel-line" style="width:60%;margin-bottom:10px"></div>
      <div class="skel-line" style="width:50%;margin-bottom:10px"></div>
      <div class="skel-line" style="width:70%;margin-bottom:10px"></div>
      <div class="skel-line" style="width:45%;margin-bottom:10px"></div>
    </div>`;
}

function detailsPanelHtml(m) {
  if (m.loading) return detailsLoadingHtml();
  return (m.hero ? detailsHeroViewHtml(m.hero) : "")
    + (m.fetching ? `<div class="detail-loading detail-loading--inline"><div class="detail-loading__spinner"></div><div class="detail-loading__text">Fetching the full notice…</div></div>` : "")
    + (m.deadline ? deadlineBannerViewHtml(m.deadline) : "")
    + (m.fit ? fitPanelViewHtml(m.fit) : "")
    + (m.track ? trackPanelViewHtml(m.track) : "")
    + (m.notice ? noticeDetailsViewHtml(m.notice) : snippetDetailsViewHtml(m.snippet));
}

function drawDetailsPanel(el, m) {
  if (!el) return;
  if (!(window.TFDraw && window.TFDraw("tenderDetails", el, m))) el.innerHTML = detailsPanelHtml(m);
}

function showDetailsPanel(m) {
  _detailsPanel = m;
  drawDetailsPanel($("details"), m);
}

// The old code emptied the panel (a new search, the panel closed)
function clearDetailsPanel() {
  _detailsPanel = null;
  const el = $("details");
  if (el) el.innerHTML = "";
}

function detailsPanelIsReact() {
  return !!(_detailsPanel && !_detailsPanel.loading && $("details")?.dataset.react === "tenderDetails");
}

// The fit panel, track panel or top changed: draw the panel again, and the enlarged window if React drew it
function redrawDetailsPanel() {
  drawDetailsPanel($("details"), _detailsPanel);
  const dest = $("expandDetails");
  if (dest && dest.dataset.react === "tenderDetails") drawDetailsPanel(dest, _detailsPanel);
}

// The enlarged window shows what the panel shows
function copyDetailsToExpand() {
  const src = $("details"), dest = $("expandDetails");
  if (!src || !dest) return;
  if (_detailsPanel && src.dataset.react === "tenderDetails") drawDetailsPanel(dest, _detailsPanel);
  else dest.innerHTML = src.innerHTML;
}

// React's file has arrived: draw an open tender again with it
window.addEventListener("tf:react-screens", () => {
  if (!_detailsPanel || !$("details") || !$("details").innerHTML) return;
  showDetailsPanel(_detailsPanel);
  if (!$("expandModal")?.classList.contains("hidden")) copyDetailsToExpand();
});

