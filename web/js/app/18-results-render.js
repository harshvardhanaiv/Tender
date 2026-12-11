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

  const groupTotalCounts = {};
  if (isGrouping) {
    for (const r of allRows) {
      const role = getRowMatchRole(r);
      if (role) {
        groupTotalCounts[role] = (groupTotalCounts[role] || 0) + 1;
      }
    }
  }

  if (isCard && cardsWrap) {
    cardsWrap.innerHTML = "";
    if (!rows.length) {
      renderEmptyState(cardsWrap, true);
    } else {
      const frag = document.createDocumentFragment();
      let lastRole = null;
      for (const row of rows) {
        const role = isGrouping ? getRowMatchRole(row) : null;
        if (isGrouping && role && role !== lastRole) {
          lastRole = role;
          const roleMeta = MATCH_ROLES[role];
          if (roleMeta) {
            const cardHeader = document.createElement("div");
            cardHeader.className = "match-group-header-card";
            cardHeader.setAttribute("data-match-group-header", role);
            const isCollapsed = _collapsedMatchGroups.has(role);
            cardHeader.innerHTML = `
              <span class="match-group-chevron ${isCollapsed ? 'collapsed' : ''}" data-match-group-chevron="${role}">▼</span>
              <span>${roleMeta.icon} ${esc(roleMeta.label)}</span>
              <span class="match-group-count">${groupTotalCounts[role] || 0}</span>
            `;
            cardHeader.onclick = () => window.toggleMatchGroupCollapse(role);
            frag.appendChild(cardHeader);
          }
        }
        const cardEl = buildResultCard(row);
        if (isGrouping && role) {
          cardEl.setAttribute("data-match-group-row", role);
          if (_collapsedMatchGroups.has(role)) {
            cardEl.style.display = "none";
          }
        }
        frag.appendChild(cardEl);
      }
      cardsWrap.appendChild(frag);
    }
  } else if (body) {
    body.innerHTML = "";
    if (!rows.length) {
      renderEmptyState(body, false);
    } else {
      const frag = document.createDocumentFragment();
      let lastRole = null;
      const colsCount = (TABLE_COLUMNS[activeTableScope] || TABLE_COLUMNS.all).length;
      for (const row of rows) {
        const role = isGrouping ? getRowMatchRole(row) : null;
        if (isGrouping && role && role !== lastRole) {
          lastRole = role;
          const roleMeta = MATCH_ROLES[role];
          if (roleMeta) {
            const trHeader = document.createElement("tr");
            trHeader.className = "match-group-header-row";
            trHeader.setAttribute("data-match-group-header", role);
            const isCollapsed = _collapsedMatchGroups.has(role);
            trHeader.innerHTML = `
              <td colspan="${colsCount}">
                <div class="match-group-header-content">
                  <span class="match-group-chevron ${isCollapsed ? 'collapsed' : ''}" data-match-group-chevron="${role}">▼</span>
                  <span>${roleMeta.icon} ${esc(roleMeta.label)}</span>
                  <span class="match-group-count">${groupTotalCounts[role] || 0}</span>
                </div>
              </td>
            `;
            trHeader.onclick = () => window.toggleMatchGroupCollapse(role);
            frag.appendChild(trHeader);
          }
        }
        const trRow = buildResultRow(row);
        if (isGrouping && role) {
          trRow.setAttribute("data-match-group-row", role);
          if (_collapsedMatchGroups.has(role)) {
            trRow.style.display = "none";
          }
        }
        frag.appendChild(trRow);
      }
      body.appendChild(frag);
    }
  }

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

  if (totalCount === 0) {
    container.innerHTML = "";
    container.style.display = "none";
    return;
  }

  container.style.display = "flex";
  container.style.flexShrink = "0";

  const currPage = state.currentPage || 1;
  const ps = state.pageSize || 25;

  let pageButtonsHtml = "";
  const maxButtons = 5;
  let startPage = Math.max(1, currPage - 2);
  let endPage = Math.min(totalPages, startPage + maxButtons - 1);
  if (endPage - startPage < maxButtons - 1) {
    startPage = Math.max(1, endPage - maxButtons + 1);
  }

  if (startPage > 1) {
    pageButtonsHtml += `<button type="button" class="pg-btn" data-page="1">1</button>`;
    if (startPage > 2) {
      pageButtonsHtml += `<span class="pg-dots">…</span>`;
    }
  }

  for (let p = startPage; p <= endPage; p++) {
    const activeClass = p === currPage ? " pg-btn--active" : "";
    pageButtonsHtml += `<button type="button" class="pg-btn${activeClass}" data-page="${p}">${p}</button>`;
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) {
      pageButtonsHtml += `<span class="pg-dots">…</span>`;
    }
    pageButtonsHtml += `<button type="button" class="pg-btn" data-page="${totalPages}">${totalPages}</button>`;
  }

  const startText = totalCount === 0 ? 0 : startItem;
  const endText = totalCount === 0 ? 0 : endItem;

  container.innerHTML = `
    <div class="pg-info">
      Showing <strong>${startText.toLocaleString()}–${endText.toLocaleString()}</strong> of <strong>${totalCount.toLocaleString()}</strong> tenders
    </div>

    <div class="pg-controls">
      <div class="pg-size-wrap">
        <label for="pgPageSizeSelect" class="pg-label">Per page:</label>
        <select id="pgPageSizeSelect" class="pg-select">
          <option value="25" ${ps == 25 ? 'selected' : ''}>25</option>
          <option value="50" ${ps == 50 ? 'selected' : ''}>50</option>
          <option value="100" ${ps == 100 ? 'selected' : ''}>100</option>
          <option value="all" ${ps == 'all' ? 'selected' : ''}>All</option>
        </select>
      </div>

      <div class="pg-nav">
        <button type="button" class="pg-nav-btn" id="pgFirst" ${currPage <= 1 ? 'disabled' : ''} title="First page">« First</button>
        <button type="button" class="pg-nav-btn" id="pgPrev" ${currPage <= 1 ? 'disabled' : ''} title="Previous page">‹ Prev</button>

        <div class="pg-numbers">
          ${pageButtonsHtml}
        </div>

        <button type="button" class="pg-nav-btn" id="pgNext" ${currPage >= totalPages ? 'disabled' : ''} title="Next page">Next ›</button>
        <button type="button" class="pg-nav-btn" id="pgLast" ${currPage >= totalPages ? 'disabled' : ''} title="Last page">Last »</button>
      </div>

      <div class="pg-jump-wrap">
        <span class="pg-label">Page</span>
        <input type="number" id="pgJumpInput" class="pg-jump-input" min="1" max="${totalPages}" value="${currPage}" />
        <span class="pg-label">of ${totalPages}</span>
      </div>
    </div>
  `;

  container.querySelector("#pgPageSizeSelect")?.addEventListener("change", (e) => {
    state.pageSize = e.target.value;
    state.currentPage = 1;
    renderRows();
  });

  container.querySelector("#pgFirst")?.addEventListener("click", () => {
    if (state.currentPage > 1) {
      state.currentPage = 1;
      renderRows();
    }
  });

  container.querySelector("#pgPrev")?.addEventListener("click", () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      renderRows();
    }
  });

  container.querySelector("#pgNext")?.addEventListener("click", () => {
    if (state.currentPage < totalPages) {
      state.currentPage++;
      renderRows();
    }
  });

  container.querySelector("#pgLast")?.addEventListener("click", () => {
    if (state.currentPage < totalPages) {
      state.currentPage = totalPages;
      renderRows();
    }
  });

  container.querySelectorAll(".pg-btn[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = parseInt(btn.getAttribute("data-page"), 10);
      if (p && p !== state.currentPage) {
        state.currentPage = p;
        renderRows();
      }
    });
  });

  const jumpInput = container.querySelector("#pgJumpInput");
  if (jumpInput) {
    const handleJump = () => {
      let p = parseInt(jumpInput.value, 10);
      if (isNaN(p)) return;
      if (p < 1) p = 1;
      if (p > totalPages) p = totalPages;
      if (p !== state.currentPage) {
        state.currentPage = p;
        renderRows();
      }
    };
    jumpInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleJump();
    });
    jumpInput.addEventListener("blur", handleJump);
  }
}

function initTableColumnResizing() {
  const table = document.querySelector(".table");
  if (!table) return;

  const ths = table.querySelectorAll("thead th");
  const cols = table.querySelectorAll("colgroup col");
  const savedWidths = JSON.parse(localStorage.getItem("tf_column_widths") || "{}");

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

      let startX = 0;
      let startWidth = 0;

      resizer.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();

        startX = e.pageX;
        const targetCol = cols[i] || th;
        startWidth = targetCol.offsetWidth || th.offsetWidth;

        resizer.classList.add("is-resizing");
        document.body.classList.add("is-col-resizing");

        const minColWidth = storageKeyName === "col-title" ? 240
          : storageKeyName === "col-authority" ? 150
          : storageKeyName === "col-supplier" ? 150
          : storageKeyName === "col-source" ? 110
          : storageKeyName === "col-value" ? 85
          : storageKeyName === "col-duration" ? 95
          : storageKeyName === "col-award-date" ? 90
          : storageKeyName === "col-procurement-route" ? 100
          : storageKeyName === "col-procedure" ? 95
          : storageKeyName === "col-published" ? 90
          : storageKeyName === "col-days" ? 85
          : 50;

        const onMouseMove = (moveEvent) => {
          const deltaX = moveEvent.pageX - startX;
          const newWidth = Math.max(minColWidth, startWidth + deltaX);
          if (cols[i]) {
            cols[i].style.width = newWidth + "px";
          }
          th.style.width = newWidth + "px";
        };

        const onMouseUp = () => {
          resizer.classList.remove("is-resizing");
          document.body.classList.remove("is-col-resizing");
          window.removeEventListener("mousemove", onMouseMove);
          window.removeEventListener("mouseup", onMouseUp);

          const currentWidths = JSON.parse(localStorage.getItem("tf_column_widths") || "{}");
          currentWidths[storageKeyName] = cols[i] ? parseInt(cols[i].style.width) : th.offsetWidth;
          localStorage.setItem("tf_column_widths", JSON.stringify(currentWidths));
        };

        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
      });
    }
  });
}
window.initTableColumnResizing = initTableColumnResizing;

function updateViewToggle() {
  const btnTable = $("btnViewTable");
  const btnCard = $("btnViewCard");
  if (btnTable) btnTable.classList.toggle("active", state.view !== "card");
  if (btnCard) btnCard.classList.toggle("active", state.view === "card");
}

function setView(view) {
  const newView = view === "card" ? "card" : "table";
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
  // Evict any cached quick-fit so it recomputes cleanly on retry.
  if (state.fitCache[key]) delete state.fitCache[key];
  loadDetails(row);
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
  if (window.RecentViews && key && row.title) window.RecentViews.record("tender", key, row.title, row.contracting_authority || "", window.RecentViews.slimRow(row));
  renderRows();

  // Reset the new-tab button to hidden until we know the URL.
  const btnTab = $("btnOpenNewTab");
  if (btnTab) { btnTab.href = "#"; btnTab.classList.add("hidden"); }

  setDetailsPanelVisible(true);
  $("details").innerHTML = `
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
    $("details").innerHTML = detailsHeroHtml(row) + getDeadlinePassedBannerHtml(row) + fitPanelHtml(row) + trackPanelHtml(row) + renderSnippetDetails(row);
    bindTrackPanelNotes(row);
    enableRunButtons();
    syncExpandActionButtons();
    renderRows();
    if (!$("expandModal")?.classList.contains("hidden")) {
      const dest = $("expandDetails");
      if (dest) dest.innerHTML = $("details").innerHTML;
    }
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
    $("details").innerHTML = detailsHeroHtml(row) + renderSnippetDetails(row);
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
      $("details").innerHTML = detailsHeroHtml(row) + getDeadlinePassedBannerHtml(row) + fitPanelHtml(row) + trackPanelHtml(row) + renderSnippetDetails(row);
      bindTrackPanelNotes(row);
      const fallbackUrl = row.detail_url || row.tender_url || "";
      if (btnTab && fallbackUrl) {
        btnTab.href = fallbackUrl;
        btnTab.classList.remove("hidden");
      }
      enableRunButtons();
      syncExpandActionButtons();
      renderRows();
      if (!$("expandModal")?.classList.contains("hidden")) {
        const dest = $("expandDetails");
        if (dest) dest.innerHTML = $("details").innerHTML;
      }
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
    // Always use the enriched row from state for fit scoring (has description now).
    const enrichedRow = idx !== -1 ? state.rows[idx] : { ...row, ...data };
    // Evict stale quick-fit cache so it recomputes with the full description.
    if (state.fitCache[key]?.quick) {
      state.fitCache[key] = { deep: state.fitCache[key].deep };
    }
    window._detailRow = enrichedRow;
    $("details").innerHTML = detailsHeroHtml(enrichedRow) + getDeadlinePassedBannerHtml(enrichedRow) + fitPanelHtml(enrichedRow) + trackPanelHtml(enrichedRow) + renderDetailsHtml(data, enrichedRow);
    bindTrackPanelNotes(enrichedRow);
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
    if (!$("expandModal")?.classList.contains("hidden")) {
      const dest = $("expandDetails");
      if (dest) dest.innerHTML = $("details").innerHTML;
    }
    if (state.autoExpandDetails) {
      state.autoExpandDetails = false;
      openExpandModal();
    }
  } catch {
    window._detailRow = row;
    $("details").innerHTML = detailsHeroHtml(row) + getDeadlinePassedBannerHtml(row) + trackPanelHtml(row) + renderSnippetDetails(row);
    bindTrackPanelNotes(row);
    // Still try to surface external link from snippet data.
    const fallbackUrl = row.detail_url || row.tender_url || "";
    if (btnTab && fallbackUrl) {
      btnTab.href = fallbackUrl;
      btnTab.classList.remove("hidden");
    }
    syncExpandActionButtons();
    if (!$("expandModal")?.classList.contains("hidden")) {
      const dest = $("expandDetails");
      if (dest) dest.innerHTML = $("details").innerHTML;
    }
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

function trackPanelHtml(row) {
  const key = rowKey(row);
  const stage = pipelineStageOf(key);
  const notes = state.pipeline[key]?.notes || "";
  const stageButtons = PIPELINE_STAGES.map(s =>
    `<button class="stage-btn ${STAGE_COLOR[s]}${stage === s ? " stage-btn--active" : ""}"
      onclick="trackTender(window._detailRow,'${s}')">${STAGE_LABEL[s]}</button>`
  ).join("");
  return `
    <div class="track-panel" id="trackPanel">
      <div class="track-panel__head">
        <span class="track-panel__label">${stage ? `Tracking: ${STAGE_LABEL[stage]}` : "Track this tender"}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="track-panel__view-pipeline" onclick="viewInPipeline('${esc(key)}')" title="View in Pipeline board">📊 View in pipeline</button>
          ${stage ? `<button class="track-panel__remove" onclick="untrackTender('${esc(key)}')">Remove</button>` : ""}
        </div>
      </div>
      <div class="track-panel__stages">${stageButtons}</div>
      ${stage ? `<textarea class="track-panel__notes" id="trackNotes" placeholder="Add notes…" rows="2">${esc(notes)}</textarea>` : ""}
    </div>`;
}

function refreshTrackPanel(row) {
  const panels = document.querySelectorAll("#trackPanel");
  if (!panels.length) return;
  panels.forEach(panel => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = trackPanelHtml(row);
    const fresh = wrapper.firstElementChild;
    if (fresh) panel.replaceWith(fresh);
  });
  bindTrackPanelNotes(row);
}

function bindTrackPanelNotes(row) {
  const notesElements = document.querySelectorAll("#trackNotes");
  if (!notesElements.length) return;
  const key = rowKey(row);
  notesElements.forEach(el => {
    let debounce;
    el.addEventListener("input", () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        savePipelineNotes(key, el.value);
        document.querySelectorAll("#trackNotes").forEach(other => {
          if (other !== el) other.value = el.value;
        });
      }, 800);
    });
  });
}

