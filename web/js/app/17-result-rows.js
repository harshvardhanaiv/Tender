function buildResultRow(row) {
  const key = rowKey(row);
  const urgency = row.deadline_urgency || "unknown";
  const isCritical = urgency === "critical";

  const tr = document.createElement("tr");
  if (isCritical) tr.classList.add("tr--critical");
  if (state.activeKey && key === state.activeKey) tr.classList.add("tr--active");
  const stage = pipelineStageOf(key);
  if (stage === "watching") tr.classList.add("tr--watchlist");

  const activeScope = getActiveTableScope();

  // 0. Tick-box: picks tenders for Export. The star beside it is the watchlist, a different thing.
  const tdSelect = document.createElement("td");
  tdSelect.className = "col-select td--select";
  tdSelect.appendChild(resultSelectBox(row));
  tdSelect.addEventListener("click", (e) => e.stopPropagation());
  tr.appendChild(tdSelect);
  if (state.selectedKeys?.has(key)) tr.classList.add("tr--selected");

  // 1. Watchlist star
  const tdWatchlist = document.createElement("td");
  tdWatchlist.className = "col-watchlist td--watchlist";
  tdWatchlist.innerHTML = watchlistBtnHtml(row);
  tdWatchlist.querySelector(".watchlist-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isCurrentlyWatching = pipelineStageOf(key) === "watching";
    if (isCurrentlyWatching) {
      untrackTender(key);
    } else {
      trackTender(row, "watching");
    }
  });
  tr.appendChild(tdWatchlist);

  // 2. Source
  const tdSource = document.createElement("td");
  tdSource.className = "col-source";
  tdSource.appendChild(sourceBadgeEl(row));
  tr.appendChild(tdSource);

  if (activeScope === "supplier") {
    // SUPPLIER Scope:
    // Source | Title | Buyer / Authority | Contract Value | Contract Duration | Award Date | Procurement Route | Pipeline

    // Title
    const tdTitle = document.createElement("td");
    tdTitle.className = "col-title td--title";
    const a = document.createElement("a");
    a.href = tenderPermalink(row);
    a.className = "link";
    if (isSourcePortalError(row)) {
      a.innerHTML = `<span class="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>` + esc(row.title || "Bad Page parameters");
    } else {
      a.textContent = row.title || "";
    }
    a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      loadDetails(row);
    });
    tdTitle.appendChild(a);
    if (row._match_reason && row._match_reason !== "title") {
      const matchBadge = document.createElement("span");
      matchBadge.className = "matched-field-badge";
      matchBadge.title = `Matched via ${row._match_reason}`;
      matchBadge.textContent = `Matched: ${row._match_reason}`;
      tdTitle.appendChild(matchBadge);
    }
    if (_deepAlerts.length) tdTitle.insertAdjacentHTML("beforeend", deepAlertChip(rowKey(row)));
    tr.appendChild(tdTitle);

    // Buyer / Authority
    const tdAuth = document.createElement("td");
    tdAuth.className = "col-authority td--authority";
    const authVal = (getBuyerAuthority(row) || "").trim();
    const supplyChain = typeof SearchStatus !== "undefined" && SearchStatus.supplyChainLabel ? SearchStatus.supplyChainLabel(authVal) : "";
    if (authVal && authVal !== "Not available" && supplyChain) {
      // a contractor advertising a sub-contract package: no public award history, so no Buyer intel link
      tdAuth.innerHTML = `
        <div class="col-authority__wrap">
          <span class="auth-name-text">${esc(displayName(authVal))}</span>
          <div class="col-authority__links">
            <span class="btn-intel-badge btn-intel-badge--private" title="This notice is placed by a contractor, not a public buyer, so there is no public contract history to show.">${supplyChain}</span>
          </div>
        </div>
      `;
    } else if (authVal && authVal !== "Not available") {
      tdAuth.innerHTML = `
        <div class="col-authority__wrap">
          <span class="auth-name-link" title="Open Buyer Profile for ${esc(authVal)}" onclick="event.stopPropagation(); window.openBuyerProfileDrawer('${esc(authVal)}')">${esc(displayName(authVal))}</span>
          <div class="col-authority__links">
            <button type="button" class="btn-intel-badge btn-intel-badge--buyer" title="View Buyer Profile for ${esc(authVal)}" onclick="event.stopPropagation(); window.openBuyerProfileDrawer('${esc(authVal)}')">
              Buyer intel
            </button>
          </div>
        </div>
      `;
    } else {
      tdAuth.innerHTML = `<span class="td--not-available">Not available</span>`;
    }
    tr.appendChild(tdAuth);

    // Contract Value
    const tdVal = document.createElement("td");
    tdVal.className = "col-value td--value";
    const valText = getContractValue(row);
    if (valText === "Not available") {
      tdVal.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdVal.textContent = valText;
    }
    tr.appendChild(tdVal);

    // Contract Duration
    const tdDur = document.createElement("td");
    tdDur.className = "col-duration td--duration";
    const durText = getContractDuration(row);
    if (durText === "Not available") {
      tdDur.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdDur.textContent = durText;
    }
    tr.appendChild(tdDur);

    // Award Date
    const tdAwDate = document.createElement("td");
    tdAwDate.className = "col-award-date td--award-date";
    const awDate = getAwardDate(row);
    if (awDate === "Not available") {
      tdAwDate.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdAwDate.textContent = awDate;
    }
    tr.appendChild(tdAwDate);

    // Procurement Route
    const tdRoute = document.createElement("td");
    tdRoute.className = "col-procurement-route td--procurement-route";
    const routeText = getProcurementRoute(row);
    if (routeText === "Not available") {
      tdRoute.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdRoute.textContent = routeText;
    }
    tr.appendChild(tdRoute);

  } else if (activeScope === "buyer") {
    // BUYER Scope:
    // Source | Title | Awarded Supplier | Contract Value | Contract Duration | Award Date | Procurement Route | Pipeline

    // Title
    const tdTitle = document.createElement("td");
    tdTitle.className = "col-title td--title";
    const a = document.createElement("a");
    a.href = tenderPermalink(row);
    a.className = "link";
    if (isSourcePortalError(row)) {
      a.innerHTML = `<span class="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>` + esc(row.title || "Bad Page parameters");
    } else {
      a.textContent = row.title || "";
    }
    a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      loadDetails(row);
    });
    tdTitle.appendChild(a);
    if (row._match_reason && row._match_reason !== "title") {
      const matchBadge = document.createElement("span");
      matchBadge.className = "matched-field-badge";
      matchBadge.title = `Matched via ${row._match_reason}`;
      matchBadge.textContent = `Matched: ${row._match_reason}`;
      tdTitle.appendChild(matchBadge);
    }
    if (_deepAlerts.length) tdTitle.insertAdjacentHTML("beforeend", deepAlertChip(rowKey(row)));
    tr.appendChild(tdTitle);

    // Awarded Supplier
    const tdSup = document.createElement("td");
    tdSup.className = "col-supplier td--supplier-cell";
    const supVal = (getAwardedSupplier(row) || "").trim();
    if (supVal && supVal !== "Not available") {
      tdSup.innerHTML = `
        <div class="col-authority__wrap">
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence & BD Playbook for ${esc(supVal)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceModal('${esc(supVal)}')">
            ${esc(supVal)}
          </button>
        </div>
      `;
    } else {
      const bAuth = (row.contracting_authority || "").trim();
      tdSup.innerHTML = `
        <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(bAuth)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceForTender('${esc(bAuth)}', '${esc(row.title || '')}', true)">
          Search suppliers
        </button>
      `;
    }
    tr.appendChild(tdSup);

    // Contract Value
    const tdVal = document.createElement("td");
    tdVal.className = "col-value td--value";
    const valText = getContractValue(row);
    if (valText === "Not available") {
      tdVal.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdVal.textContent = valText;
    }
    tr.appendChild(tdVal);

    // Contract Duration
    const tdDur = document.createElement("td");
    tdDur.className = "col-duration td--duration";
    const durText = getContractDuration(row);
    if (durText === "Not available") {
      tdDur.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdDur.textContent = durText;
    }
    tr.appendChild(tdDur);

    // Award Date
    const tdAwDate = document.createElement("td");
    tdAwDate.className = "col-award-date td--award-date";
    const awDate = getAwardDate(row);
    if (awDate === "Not available") {
      tdAwDate.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdAwDate.textContent = awDate;
    }
    tr.appendChild(tdAwDate);

    // Procurement Route
    const tdRoute = document.createElement("td");
    tdRoute.className = "col-procurement-route td--procurement-route";
    const routeText = getProcurementRoute(row);
    if (routeText === "Not available") {
      tdRoute.innerHTML = `<span class="td--not-available">Not available</span>`;
    } else {
      tdRoute.textContent = routeText;
    }
    tr.appendChild(tdRoute);

  } else {
    // DEFAULT / ALL FIELDS Scope:
    // Source | FIT | AI Score | Title | Authority | Value | Procedure | Published | Days Left | Status | Pipeline

    // FIT Score Column (Progress Bar)
    const tdFit = document.createElement("td");
    tdFit.className = "col-fit";
    tdFit.innerHTML = fitBarHtml(getQuickFit(row), key);
    tr.appendChild(tdFit);

    // AI Score Column
    const tdAi = document.createElement("td");
    tdAi.className = "col-ai-score";
    const cachedDeep = state.fitCache[key]?.deep;
    if (cachedDeep) {
      const deepScore = cachedDeep.score || 0;
      const band = cachedDeep.band || fitBandFor(deepScore);
      let colorClass = "fit-badge--weak";
      if (band === "strong") colorClass = "fit-badge--strong";
      else if (band === "possible") colorClass = "fit-badge--possible";
      
      tdAi.innerHTML = `<span class="fit-badge ${colorClass}">${deepScore}</span>`;
    } else {
      tdAi.innerHTML = `<span class="fit-bar-empty">—</span>`;
    }
    tr.appendChild(tdAi);

    const tdTitle = document.createElement("td");
    tdTitle.className = "col-title td--title";
    const a = document.createElement("a");
    a.href = tenderPermalink(row);
    a.className = "link";
    if (isSourcePortalError(row)) {
      a.innerHTML = `<span class="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>` + esc(row.title || "Bad Page parameters");
    } else {
      a.textContent = row.title || "";
    }
    a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      loadDetails(row);
    });
    tdTitle.appendChild(a);
    if (row._match_reason && row._match_reason !== "title") {
      const matchBadge = document.createElement("span");
      matchBadge.className = "matched-field-badge";
      matchBadge.title = `Matched via ${row._match_reason}`;
      matchBadge.textContent = `Matched: ${row._match_reason}`;
      tdTitle.appendChild(matchBadge);
    }
    if (_deepAlerts.length) tdTitle.insertAdjacentHTML("beforeend", deepAlertChip(rowKey(row)));
    tr.appendChild(tdTitle);

    const authTd = document.createElement("td");
    authTd.className = "col-authority td--authority";
    const auth = (row.contracting_authority || "").trim();
    const rawSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
    const sup = (rawSup && rawSup !== "Not available" && rawSup !== "Not specified") ? rawSup : "";

    let cellHtml = `<div class="col-authority__wrap">`;
    const cardSupplyChain = typeof SearchStatus !== "undefined" && SearchStatus.supplyChainLabel ? SearchStatus.supplyChainLabel(auth) : "";
    if (auth && auth !== "Not available" && cardSupplyChain) {
      cellHtml += `
        <div><span class="auth-name-text">${esc(displayName(auth))}</span></div>
        <div class="col-authority__links">
          <span class="btn-intel-badge btn-intel-badge--private" title="This notice is placed by a contractor, not a public buyer, so there is no public contract history to show.">${cardSupplyChain}</span>
        </div>`;
    } else if (auth && auth !== "Not available") {
      cellHtml += `
        <div>
          <span class="auth-name-link" title="Open Buyer Intelligence for ${esc(auth)}" onclick="event.stopPropagation(); window.openBuyerProfileDrawer('${esc(auth)}')">
            ${esc(displayName(auth))}
          </span>
        </div>
        <div class="col-authority__links">
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" title="View Buyer Intelligence profile & contract history for ${esc(auth)}" onclick="event.stopPropagation(); window.openBuyerProfileDrawer('${esc(auth)}')">
            Buyer intel
          </button>
          ${sup ? `
            <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence & BD Playbook for ${esc(sup)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceModal('${esc(sup)}')">
              Awarded to ${esc(displayName(sup))}
            </button>
          ` : `
            <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(auth)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceForTender('${esc(auth)}', '${esc(row.title || '')}', true)">
              Supplier intel
            </button>
          `}
        </div>
      `;
    } else if (sup) {
      cellHtml += `
        <div class="col-authority__links">
          <span class="td--not-available">Authority not listed</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence for ${esc(sup)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceModal('${esc(sup)}')">
            Awarded to ${esc(displayName(sup))}
          </button>
        </div>
      `;
    } else {
      cellHtml += `<span class="td--not-available">Not available</span>`;
    }
    const placeText = typeof placeLabel === "function" && !(typeof isLocationUnstated === "function" && isLocationUnstated(row)) ? placeLabel(row) : "";
    if (placeText) {
      // where the notice says the work is, which is what the county filter matched on (client feedback R1.5)
      const from = row.location_source ? ` (${row.location_source})` : "";
      cellHtml += `<div class="td--place" title="Notice location: ${esc(row.location || placeText)}">📍 ${esc(placeText + from)}</div>`;
    } else {
      cellHtml += `<div class="td--place">📍 Location not stated</div>`;
    }
    cellHtml += `</div>`;
    authTd.innerHTML = cellHtml;
    tr.appendChild(authTd);

    const value = row.estimated_value_eur || row.estimated_value || "";
    tr.appendChild(tdText(value ? formatValue(value, row.source) : "", "col-value td--value"));
    if (value && row.value_source === "description") tr.lastElementChild.insertAdjacentHTML("beforeend", VALUE_FROM_DESC_HTML);
    if (value && row.value_vat) tr.lastElementChild.insertAdjacentHTML("beforeend", valueVatNoteHtml(row.value_vat));

    tr.appendChild(tdText(row.procedure || "", "col-procedure td--procedure"));

    let pubDate = row.date_published || "";
    if (pubDate.includes(" ")) pubDate = pubDate.split(" ")[0];
    const tdPublished = tdText(tableDate(pubDate), "col-published td--published");
    if (editedAfterDeadline(row)) tdPublished.insertAdjacentHTML("beforeend", `<div class="td--deadline-raw">last updated</div>`);
    tr.appendChild(tdPublished);

    const tdDeadline = document.createElement("td");
    tdDeadline.className = "col-days td--days";
    const rawDl = row.submission_deadline || "";
    let cleanDl = rawDl;
    if (cleanDl.includes(" ")) cleanDl = cleanDl.split(" ")[0];
    tdDeadline.innerHTML = formatDaysLeft(row)
      + (cleanDl ? `<div class="td--deadline-raw">${esc(tableDate(cleanDl))}</div>` : "");
    tr.appendChild(tdDeadline);

    const tdStatus = tdText(statusLabel(row), "col-status td--status");
    const correctsHtml = correctsLinkHtml(row);
    if (correctsHtml) tdStatus.insertAdjacentHTML("beforeend", `<div class="td--corrects">${correctsHtml}</div>`);
    tr.appendChild(tdStatus);
  }

  // Pipeline track button cell (always last)
  const tdTrack = document.createElement("td");
  tdTrack.className = "col-track td--track";
  tdTrack.innerHTML = trackBtnHtml(row);
  tdTrack.querySelector(".track-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    showStagePopover(e.currentTarget, row);
  });
  tr.appendChild(tdTrack);

  tr.addEventListener("click", (e) => {
    if (e.target.closest("input, button, a")) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      window.open(tenderPermalink(row), "_blank");
      return;
    }
    loadDetails(row);
  });
  tr.addEventListener("dblclick", () => loadDetails(row));
  if (row._distance) tr.querySelector(".col-title")?.insertAdjacentHTML("beforeend", distanceBadgeHtml(row));
  if (valueUnstatedInRange(row)) tr.querySelector(".col-title")?.insertAdjacentHTML("beforeend", valueUnstatedBadgeHtml());
  if (editedAfterDeadline(row)) tr.querySelector(".col-title")?.insertAdjacentHTML("beforeend", editedAfterDeadlineBadgeHtml());
  return tr;
}

function buildResultCard(row) {
  const key = rowKey(row);
  const urgency = row.deadline_urgency || "unknown";

  const card = document.createElement("article");
  card.className = "result-card";
  if (urgency === "critical") card.classList.add("result-card--critical");
  if (state.activeKey && key === state.activeKey) card.classList.add("result-card--active");
  const stage = pipelineStageOf(key);
  if (stage === "watching") card.classList.add("result-card--watchlist");

  const top = document.createElement("div");
  top.className = "result-card__top";
  top.appendChild(resultSelectBox(row));
  if (state.selectedKeys?.has(key)) card.classList.add("result-card--selected");

  // Watchlist toggle star button in card
  const watchBtn = document.createElement("button");
  const isWatching = stage === "watching";
  watchBtn.className = `watchlist-btn result-card__watchlist-btn${isWatching ? " watchlist-btn--active" : ""}`;
  watchBtn.title = isWatching ? "Remove from watchlist" : "Add to watchlist";
  watchBtn.textContent = isWatching ? "★" : "☆";
  watchBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isWatching) {
      untrackTender(key);
    } else {
      trackTender(row, "watching");
    }
  });
  top.appendChild(watchBtn);

  top.appendChild(sourceBadgeEl(row));

  if (fitActive()) {
    const fitWrap = document.createElement("span");
    fitWrap.className = "result-card__fit";
    fitWrap.innerHTML = fitBadgeHtml(getRowFit(row));
    top.appendChild(fitWrap);
  }

  const spacer = document.createElement("div");
  spacer.className = "result-card__spacer";
  top.appendChild(spacer);

  const daysWrap = document.createElement("div");
  daysWrap.className = "result-card__days";
  daysWrap.innerHTML = formatDaysLeft(row);
  top.appendChild(daysWrap);
  card.appendChild(top);

  const title = document.createElement("a");
  title.href = tenderPermalink(row);
  title.className = "result-card__title link";
  if (isSourcePortalError(row)) {
    title.innerHTML = `<span class="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>` + esc(row.title || "Bad Page parameters");
  } else {
    title.textContent = row.title || "Untitled tender";
  }
  if (row._match_reason && row._match_reason !== "title") {
    const matchBadge = document.createElement("span");
    matchBadge.className = "matched-field-badge";
    matchBadge.title = `Matched via ${row._match_reason}`;
    matchBadge.textContent = `Matched: ${row._match_reason}`;
    title.appendChild(matchBadge);
  }
  title.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    loadDetails(row);
  });
  card.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "result-card__meta";
  const authority = row.contracting_authority || "";
  let value = row.estimated_value_eur || row.estimated_value || "";
  // a dash or "n/a" is no value: omit the row the same way every portal does (Sell2Wales showed "VALUE –")
  if (/^[\s–—-]*$|^(n\/?a|none|not (stated|available)|tbc|nil)$/i.test(String(value).trim())) value = "";
  const published = row.date_published || "";
  const deadline = row.submission_deadline || "";
  const cardSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
  const bits = [];
  if (authority && authority !== "Not available") {
    bits.push(`<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--buyer" title="View Buyer Profile for ${esc(authority)}" onclick="event.stopPropagation(); window.openBuyerProfileDrawer('${esc(authority)}')">${esc(displayName(authority))}</button>`);
  }
  const _buyerPlace = (/^(?:the\s+)?(?:london borough of\s+|royal borough of\s+|city of\s+)?(.+?)(?:\s+(?:metropolitan|city|borough|county|district|unitary))*\s+council$/i.exec(authority) || [])[1];
  if ((row.location_not_stated || (typeof isLocationUnstated === "function" && isLocationUnstated(row))) && _buyerPlace && _buyerPlace.length < 40) {
    // The notice gives no place, but a council's own name does: show it, labelled as the buyer's (re-test T7).
    bits.push(`<span class="result-card__meta-item badge" style="padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;" title="The notice does not state where the work is; this is the buyer's area">📍 ${esc(_buyerPlace)} (buyer's area)</span>`);
  } else if (row.location_source && row.location) {
    bits.push(`<span class="result-card__meta-item badge" style="padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;" title="The notice does not state where the work is; this comes from its ${esc(row.location_source)}">📍 ${esc(typeof itlName === "function" ? itlName(row.location) : row.location)} (${esc(row.location_source)})</span>`);
  } else if (typeof placeLabel === "function" && !(typeof isLocationUnstated === "function" && isLocationUnstated(row)) && placeLabel(row)) {
    // the place the county filter matched on, so it is plain why a notice is in the list (client feedback R1.5)
    bits.push(`<span class="result-card__meta-item result-card__meta-item--place" title="Notice location: ${esc(row.location)}">📍 ${esc(placeLabel(row))}</span>`);
  } else if (row.location_not_stated || (typeof isLocationUnstated === "function" && isLocationUnstated(row))) {
    bits.push(`<span class="result-card__meta-item badge badge--unstated-location" style="background:#fff7ed; color:#c2410c; border:1px solid #ffedd5; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;" title="Notice does not state a specific UK county or region">📍 Location not stated</span>`);
  }
  if (row._distance) bits.push(distanceBadgeHtml(row));
  if (valueUnstatedInRange(row)) bits.push(valueUnstatedBadgeHtml());
  if (cardSup && cardSup !== "Not available") {
    bits.push(`<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence for ${esc(cardSup)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceModal('${esc(cardSup)}')">Awarded to ${esc(displayName(cardSup))}</button>`);
  } else if (authority && authority !== "Not available") {
    bits.push(`<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(authority)}" onclick="event.stopPropagation(); window.openSupplierIntelligenceForTender('${esc(authority)}', '${esc(row.title || '')}', true)">Supplier intel</button>`);
  }
  if (value) bits.push(`<span class="result-card__meta-item" title="Estimated value"><span class="result-card__meta-label">Value</span> ${esc(formatValue(value, row.source))}${row.value_source === "description" ? VALUE_FROM_DESC_HTML : ""}</span>`);
  if (row.procedure) bits.push(`<span class="result-card__meta-item" title="Procedure"><span class="result-card__meta-label">Procedure</span> ${esc(row.procedure)}</span>`);
  const publishedName = editedAfterDeadline(row) ? "Last updated" : "Published";
  if (published) bits.push(`<span class="result-card__meta-item" title="${publishedName}"><span class="result-card__meta-label">${publishedName}</span> ${esc(noticeDate(published))}</span>`);
  if (deadline) bits.push(`<span class="result-card__meta-item" title="${deadlineName(row)}"><span class="result-card__meta-label">${deadlineName(row)}</span> ${esc(noticeDate(deadline))}</span>`);
  if (editedAfterDeadline(row)) bits.push(editedAfterDeadlineBadgeHtml());
  if (row.status) bits.push(`<span class="result-card__meta-item" title="Status"><span class="result-card__meta-label">Status</span> ${esc(statusLabel(row))}${correctsLinkHtml(row) ? ` · ${correctsLinkHtml(row)}` : ""}</span>`);
  meta.innerHTML = bits.join("");
  card.appendChild(meta);

  // Track button on card bottom-right
  const cardTrackWrap = document.createElement("div");
  cardTrackWrap.className = "result-card__track";
  cardTrackWrap.innerHTML = trackBtnHtml(row);
  cardTrackWrap.querySelector(".track-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    showStagePopover(e.currentTarget, row);
  });
  card.appendChild(cardTrackWrap);

  card.addEventListener("click", (e) => {
    if (e.target.closest("input, button, a")) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      window.open(tenderPermalink(row), "_blank");
      return;
    }
    loadDetails(row);
  });
  card.addEventListener("dblclick", () => loadDetails(row));
  return card;
}

function getSourceCountryCode(row) {
  const src = (row.source || "").toLowerCase();
  const cnt = (row.country || "").toLowerCase();
  const lbl = (row.source_label || "").toLowerCase();

  // USA
  if (src === "sam_gov" || src.includes("sam_gov") || src.includes("sam.gov") || lbl.includes("usa") || cnt.includes("united states")) return "US";
  // Ireland
  if (src === "etenders_ie" || src.includes("etenders_ie") || cnt.includes("ireland")) return "IE";
  // Canada
  if (src === "canadabuys" || src.includes("canada") || cnt.includes("canada")) return "CA";
  // Australia
  if (src === "austender" || src.includes("austender") || cnt.includes("australia")) return "AU";
  // Singapore
  if (src === "gebiz" || src.includes("gebiz") || cnt.includes("singapore")) return "SG";
  // France
  if (src === "boamp" || src.includes("boamp") || cnt.includes("france")) return "FR";
  // Germany
  if (src === "bund" || src.includes("bund") || cnt.includes("germany") || cnt.includes("deutschland")) return "DE";
  // New Zealand
  if (src === "gets_nz" || src.includes("gets_nz") || src.includes("gets") || cnt.includes("new zealand")) return "NZ";
  // EU / TED
  if (src === "ted" || src.includes("ted") || cnt.includes("european union") || cnt.includes(" eu ")) return "EU";
  // UK portals (all remaining UK sources)
  if (
    src.includes("pcs") || src.includes("sell2wales") || src.includes("wales") ||
    src.includes("ni_") || src.includes("_ni") || src.includes("find_tender") ||
    src.includes("contracts_finder") || src.includes("bravo") ||
    cnt.includes("united kingdom") || cnt.includes("scotland") ||
    cnt.includes("wales") || cnt.includes("northern ireland") || cnt.includes("uk")
  ) return "UK";
  // Default UK for unrecognised sources that are likely UK
  return "UK";
}

function sourceBadgeEl(row) {
  const container = document.createElement("div");
  container.className = "col-source-container";

  const code = getSourceCountryCode(row);
  const badge = document.createElement("span");
  badge.className = `source-badge-icon source-badge-icon--${code.toLowerCase()}`;
  badge.textContent = code;

  const text = document.createElement("span");
  text.className = "source-badge-text";
  text.textContent = row.source_label || SOURCES_LABEL[row.source] || row.source || "—";

  container.appendChild(badge);
  container.appendChild(text);

  return container;
}

// The words a profile uses most, as one-click searches for the empty start page (re-test T8). Pure: no request is made until one is clicked.
// Words from the company's legal details, not from what it sells ("registered" came from "registered company": re-test 4 T8)
// The last words are ordinary words of a description ("construction, include, essex" was offered to a heating firm)
const NOT_SOLD_WORDS = new Set(["registered", "registration", "limited", "company", "incorporated", "england", "wales", "scotland", "ireland", "number", "address", "office", "private", "public", "director", "directors", "include", "includes", "including", "based", "cover", "covers", "covering", "within", "across", "around", "approximately", "miles", "ideally", "further", "other", "their", "which", "would", "initially", "preferred", "types"]);
function suggestedSearchTerms(meta, limit = 4) {
  if (!meta) return [];
  const counts = new Map();
  const clean = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  // the company's own name is not something it sells ("aivhub" was the first suggestion for AIVHUB LTD, re-test 3 T8)
  const ownName = new Set(clean(meta._name).split(/\s+/).filter(Boolean));
  // where the company works is the county filter's job, not a search word
  const places = new Set(typeof UK_COUNTIES !== "undefined" && Array.isArray(UK_COUNTIES)
    ? UK_COUNTIES.flatMap((c) => clean(typeof c === "object" ? c.name : c).split(/\s+/)) : []);
  for (const w of clean(meta._text).split(/\s+/)) {
    if (w.length < 5 || STOPWORDS.has(w) || ownName.has(w) || NOT_SOLD_WORDS.has(w) || places.has(w) || /^\d+$/.test(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, limit).map(([w]) => w);
}

document.addEventListener("click", (e) => {
  const chip = e.target.closest && e.target.closest("[data-suggested-search]");
  if (!chip) return;
  const box = $("rmSearchKeywordInput") || $("q");
  if (box) box.value = chip.dataset.suggestedSearch;
  state.q = chip.dataset.suggestedSearch;
  setProfileSearch(chip.dataset.suggestedSearch, chip.dataset.profileName || "");
  search();
});

// Has a search for the words in the box run (or is one running)? A link or a reload that searches by itself counts too.
function _searchedThisText() {
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  return Boolean(norm(state.searchedQ)) && norm(state.searchedQ) === norm(state.q);
}

function renderEmptyState(container, asCard) {
  const loading = state.searchPhase === "loading";
  const hasQuery = Boolean((state.q || "").trim());
  let icon = "🔍";
  let title = t("empty_search_title");
  let msg = t("empty_search_msg");

  // Results are in but the filters hide every one of them: say that, while searching as much as afterwards. The
  // loading text used to read "Results appear as each portal responds" under a bar showing 24 rows had arrived.
  const hidden = hasQuery && state.rows.length > 0 && typeof hiddenByFilters === "function" ? hiddenByFilters() : null;
  let actionsHtml = "";

  if (hidden) {
    const said = SearchCache.hiddenMessage(hidden, loading);
    icon = loading ? "⏳" : "🧹";
    title = said.title;
    msg = esc(said.msg);
    actionsHtml = said.actions.length
      ? `<div style="margin-top:14px">${said.actions.map((a) => `<button type="button" class="btn btn--sm" style="margin:0 4px 6px" data-relax-filter="${esc(a.key)}">${esc(a.label)}</button>`).join("")}</div>`
      : "";
  } else if (loading) {
    icon = "⏳";
    title = "Searching portals…";
    msg = "Results appear as each portal responds.";
  } else if (!hasQuery && !state.profilesLoaded) {
    // A reload draws the page before the companies have been read: say so, instead of the first-run "Welcome" form
    // that is only for someone who really has no company yet.
    icon = "⏳";
    title = "Loading your companies…";
    msg = "";
  } else if (!hasQuery && (!state.companyProfiles || state.companyProfiles.length === 0)) {
    icon = "🏢";
    title = "Welcome! Let's get started";
    msg = "Create a company profile first to get AI fit scores, capability matches, and proposal drafts.";
  } else if (!hasQuery && state.companyProfiles && state.companyProfiles.length > 0 && !state.activeProfileId) {
    icon = "🎯";
    title = "Select a company profile";
    msg = "Choose a company profile in the filter bar above to see how well each tender fits your business.";
  } else if (hasQuery && state.rows.length === 0 && !_searchedThisText()) {
    // Typed but not searched yet (TF-R2, F5): "No tenders found" only once a search for these words has run
    icon = "🔍";
    title = "Press Search to look for these words";
    msg = `Press Search to look for “${esc(state.q.trim())}”.`;
  } else if (hasQuery && state.rows.length === 0) {
    icon = "📭";
    title = "No tenders found";
    msg = `Nothing matched “${esc(state.q)}”. Try a broader keyword or a different portal.`;
    // Say which portals answered with nothing and which did not answer at all: "no results" is only
    // true of the first kind, and a portal that failed must never be reported as having found nothing.
    const said = typeof SearchStatus !== "undefined" && state.jobId
      ? SearchStatus.emptyState(currentPortalList(), {
        searching: loading, hasQuery, query: state.q, rowsFromServer: state.rows.length,
        hiddenByCounty: state.meta?.county_filter?.hidden_total || 0,
      }, esc)
      : null;
    if (said) { icon = said.icon; title = said.title; msg = said.msg; }
  } else if (hasQuery && state.rows.length > 0) {
    icon = "🧹";
    title = "No results match your filters";
    msg = "Try widening the value range, status, source, or date filters.";
    const hiddenByCounty = state.meta?.county_filter?.hidden_total || 0;
    if (hiddenByCounty > 0) {
      msg += ` ${hiddenByCounty.toLocaleString()} result${hiddenByCounty === 1 ? " was" : "s were"} also hidden by your county filter.`;
    }
    if (state.unstatedHidden > 0) {
      const n = state.unstatedHidden;
      msg += ` ${n.toLocaleString()} notice${n === 1 ? " that states" : "s that state"} no location ${n === 1 ? "is" : "are"} hidden: use "Show" above the results to see ${n === 1 ? "it" : "them"}.`;
    }
  }

  const showCreateBtn = !loading && !hasQuery && state.profilesLoaded && (!state.companyProfiles || state.companyProfiles.length === 0);
  const suggested = !loading && !hasQuery && state.activeProfileId ? suggestedSearchTerms(getActiveProfileMeta()) : [];
  // One click for the whole profile: the top words searched together (a comma means "or"), so a new user gets a result list
  // from one button instead of having to guess which single word to try first.
  const allTerms = suggested.slice(0, 3).join(", ");
  const profileCta = suggested.length > 1
    ? `<button type="button" class="btn btn--primary" style="margin:16px 0 4px;padding:10px 22px;font-size:14px" data-suggested-search="${esc(allTerms)}" data-profile-name="${esc((getActiveProfile() || {}).name || "")}">${esc(tl("find_tenders_for", { name: (getActiveProfile() || {}).name || "my profile" }))}</button><div style="font-size:12px;color:var(--muted,#64748b)">${esc(tl("find_tenders_note", { terms: allTerms }))}</div>`
    : "";
  const suggestedHtml = suggested.length
    ? `${profileCta}<div class="empty-state__suggest" style="margin-top:16px"><div style="font-size:12px;color:var(--muted,#64748b);margin-bottom:8px">${suggested.length > 1 ? esc(t("or_try_one_word")) : esc(tl("tenders_for_start", { name: (getActiveProfile() || {}).name || "your profile" }))}</div>${suggested.map((w) => `<button type="button" class="btn btn--sm" style="margin:0 4px 4px 0" data-suggested-search="${esc(w)}" data-profile-name="${esc((getActiveProfile() || {}).name || "")}">${esc(w)}</button>`).join("")}</div>`
    : "";

  const html = `
    <div class="empty-state">
      <div class="empty-state__icon">${icon}</div>
      <div class="empty-state__title">${esc(title)}</div>
      <div class="empty-state__msg">${msg}</div>
      ${actionsHtml}
      ${suggestedHtml}
      ${showCreateBtn ? `
        <form id="qsForm" class="qs" style="margin:18px auto 0;max-width:420px;text-align:left;display:grid;gap:10px">
          <label style="font-size:12.5px;font-weight:600">Company name
            <input id="qsName" class="input" style="width:100%;margin-top:4px" maxlength="100" placeholder="e.g. Acme Facilities Ltd" autocomplete="organization" required></label>
          <label style="font-size:12.5px;font-weight:600">What do you sell?
            <textarea id="qsSell" class="input" style="width:100%;margin-top:4px;min-height:64px" maxlength="600" placeholder="e.g. commercial cleaning, grounds maintenance, security guarding" required></textarea></label>
          <label style="font-size:12.5px;font-weight:600">Where do you work?
            <select id="qsWhere" class="input" style="width:100%;margin-top:4px">
              <option value="">Anywhere in the UK</option>
              <option>England</option><option>Scotland</option><option>Wales</option><option>Northern Ireland</option><option>Ireland</option>
            </select></label>
          <button type="submit" id="qsGo" class="btn btn--primary" style="padding:10px 22px;font-size:14px">Show me matching tenders</button>
          <div id="qsErr" style="font-size:12px;color:#b91c1c" role="alert"></div>
          <button type="button" id="btnEmptyStateCreateProfile" class="btn btn--sm" style="justify-self:start;background:none;border:0;color:var(--muted,#64748b);text-decoration:underline;padding:0">Or fill in the full company profile</button>
        </form>
      ` : ''}
    </div>`;

  if (asCard) {
    container.innerHTML = html;
  } else {
    container.innerHTML = `<tr><td colspan="12">${html}</td></tr>`;
  }

  if (showCreateBtn) {
    // This only ever shows when the user has zero profiles yet, so skip the (empty) list
    // view and go straight to the creation form — openCpModal would otherwise still make
    // them click "+ New Profile" a second time right after they just clicked this one.
    container.querySelector("#btnEmptyStateCreateProfile")?.addEventListener("click", openCpModalForOnboarding);
    container.querySelector("#qsForm")?.addEventListener("submit", (ev) => { ev.preventDefault(); quickStartSubmit(container); });
  }
}

// First-run quick start: three answers become a default company profile, then the first search runs on what they sell.
// The full profile form stays available (and the profile can be completed there later).
async function quickStartSubmit(container) {
  const val = (id) => (container.querySelector(id)?.value || "").trim();
  const name = val("#qsName"), sell = val("#qsSell"), where = val("#qsWhere");
  const err = container.querySelector("#qsErr"), go = container.querySelector("#qsGo");
  if (!name || !sell) { if (err) err.textContent = "Please add your company name and what you sell."; return; }
  if (err) err.textContent = "";
  if (go) { go.disabled = true; go.textContent = "Setting up…"; }
  try {
    const profileText = `${name} supplies: ${sell}.` + (where ? ` Works in ${where}.` : " Works across the UK.");
    const res = await fetch("/api/company-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": _csrfToken || sessionStorage.getItem("tf_csrf") || "" },
      body: JSON.stringify({
        // the default only when it is their first company: a quick start must not take the default from another (R3.8)
        id: null, name, profile_text: profileText, is_default: !(state.companyProfiles || []).length,
        meta_json: JSON.stringify({ org_name: name, country: "GB", cov_country: "GB", cov_region: where, business_type: "", quick_start: true }),
      }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.id) throw new Error(result.error || "Could not save your profile");
    await loadCompanyProfiles();
    if (result.is_default || !state.activeProfileId) {
      state.defaultProfileId = String(result.id);
      state.activeProfileId = String(result.id);
      lsSet(LS_PROFILE, String(result.id));
      if (typeof populateFitProfileSelect === "function") populateFitProfileSelect();
      if (typeof populateCompanyProfileDropdown === "function") populateCompanyProfileDropdown();
      autoSelectFitProfile(result.id);
    }
    // Their own words are the search: "a, b, c" already means "a or b or c" in the search box.
    const terms = sell.split(/[,;\n]+/).map((s) => s.trim()).filter((s) => s.length >= 2).slice(0, 3).join(", ");
    const box = $("rmSearchKeywordInput") || $("q");
    if (box) box.value = terms;
    state.q = terms;
    setProfileSearch(terms, result.name || name || "");
    search();
  } catch (e) {
    if (err) err.textContent = (e && e.message) || "Something went wrong. Please try again.";
    if (go) { go.disabled = false; go.textContent = "Show me matching tenders"; }
  }
}

function updateDetailsWatchlistButton() {
  const key = state.activeKey;
  const stage = key ? pipelineStageOf(key) : null;
  const isWatching = stage === "watching";

  const btnDetails = $("btnWatchlistDetails");
  if (btnDetails) {
    btnDetails.classList.toggle("hidden", !key);
    btnDetails.innerHTML = isWatching ? "★" : "☆";
    btnDetails.title = isWatching ? "Remove from watchlist" : "Add to watchlist";
    btnDetails.classList.toggle("watchlist-btn--active", isWatching);
  }

  const btnExpand = $("btnWatchlistExpand");
  if (btnExpand) {
    btnExpand.innerHTML = isWatching ? "★" : "☆";
    btnExpand.title = isWatching ? "Remove from watchlist" : "Add to watchlist";
    btnExpand.classList.toggle("watchlist-btn--active", isWatching);
  }
}

function updateFitColumnVisibility() {
  const on = fitActive();
  const btn = $("btnSortFit");
  if (btn) btn.classList.toggle("active", on && state.sort === "fit_deep_desc");

  const thFit = $("thFit");
  if (thFit) {
    const arrow = !on ? " ↕" : state.sort === "fit_deep_desc" ? " ↓" : state.sort === "fit_deep_asc" ? " ↑" : " ↕";
    const label = thFit.querySelector(".fit-sort-label");
    if (label) {
      label.innerHTML = `${t("th_ai_fit")}${arrow}`;
    }
    thFit.classList.toggle("th--sorted", on && (state.sort === "fit_deep_desc" || state.sort === "fit_deep_asc"));
  }
}

// With rows in hand and none showing: how many the filters hide, and what lifting each one alone would bring back.
// null when no filter is the reason (the rows simply do not match the words).
// The filters that can hide results, each with the settings that switch it off.
function _activeHidingFilters() {
  const filters = [];
  if (state.valueMin != null || state.valueMax != null) filters.push({ key: "value", off: { valueMin: null, valueMax: null } });
  if (state.dateFilterPreset !== "all") filters.push({ key: "date", off: { dateFilterPreset: "all" } });
  if (state.statusFilter !== "all") filters.push({ key: "status", off: { statusFilter: "all" } });
  if (state.fitMin != null) filters.push({ key: "fit", off: { fitMin: null } });
  if (activeCountySelection().length > 0) filters.push({ key: "county", off: { selectedUkCounties: [] } });
  if (typeof distanceFilterOn === "function" && distanceFilterOn()) filters.push({ key: "distance", off: { distanceMiles: 0 } });
  return filters;
}

// The list with every one of those filters switched off: what the search found (the "N results found" figure).
function rowsWithoutFilters() {
  const filters = _activeHidingFilters();
  if (!filters.length) return filteredAndSortedRows();
  const patch = Object.assign({}, ...filters.map((f) => f.off));
  const before = {};
  Object.keys(patch).forEach((k) => { before[k] = state[k]; state[k] = patch[k]; });
  try { return filteredAndSortedRows(); } finally { Object.assign(state, before); filteredAndSortedRows(); }
}

function hiddenByFilters() {
  const filters = _activeHidingFilters();
  if (!filters.length) return null;
  const countWith = (patch) => {
    const before = {};
    Object.keys(patch).forEach((k) => { before[k] = state[k]; state[k] = patch[k]; });
    try { return filteredAndSortedRows().slice(); } finally { Object.assign(state, before); }
  };
  const lifted = countWith(Object.assign({}, ...filters.map((f) => f.off)));
  const total = lifted.length;
  const alone = filters.map((f) => ({ key: f.key, count: countWith(f.off).length }));
  const noValue = state.valueIncludeUnstated === false ? lifted.filter((r) => parseValueNum(r) === -1).length : 0;
  filteredAndSortedRows(); // restore the per-row match labels for the real filters
  return total > 0 ? { total, filters: alone, noValue } : null;
}

function relaxFilter(key) {
  const keys = key === "all" ? ["value", "date", "status", "fit", "distance"] : [key];
  if (keys.includes("distance")) resetDistanceFilter();
  if (keys.includes("distance-unknown") || keys.includes("distance-partly")) {
    if (keys.includes("distance-unknown")) state.distanceIncludeUnknown = true;
    if (keys.includes("distance-partly")) state.distanceStrict = false;
    if ($("rmDistanceIncludeUnknown")) $("rmDistanceIncludeUnknown").checked = state.distanceIncludeUnknown !== false;
    if ($("rmDistanceStrict")) $("rmDistanceStrict").checked = !!state.distanceStrict;
    if (typeof applyDistanceControls === "function") applyDistanceControls();
  }
  if (keys.includes("valuemax")) {
    ["rmValueMax", "valueMax"].forEach((id) => { if ($(id)) $(id).value = ""; });
    state.valueMax = null;
  }
  if (keys.includes("value")) {
    ["rmValueMin", "rmValueMax", "valueMin", "valueMax"].forEach((id) => { if ($(id)) $(id).value = ""; });
    state.valueMin = null;
    state.valueMax = null;
  }
  if (keys.includes("date")) {
    ["rmDateAddedSelect", "rmQuickDate"].forEach((id) => { if ($(id)) $(id).value = "all"; });
    syncAllDatePills("all");
  }
  if (keys.includes("status") && state.statusFilter !== "all") document.querySelector('.rm-pill[data-status="all"]')?.click();
  if (keys.includes("fit")) updateRmFitSliderUI(0);
  state.currentPage = 1;
  renderRows();
  updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest && e.target.closest("[data-relax-filter]");
  if (btn) relaxFilter(btn.dataset.relaxFilter);
});

// S4 (9 Dec 2026): a notice on another portal that only partly matches one in the list (same buyer and a similar title but
// another deadline, or the same title and deadline from a buyer named differently) is kept out of the list and the count,
// and listed here, closed, so the count is the same before and after the live check.
function renderPossibleDuplicates() {
  const el = $("possibleDuplicates");
  if (!el) return;
  const list = ((state.meta && state.meta.possible_duplicates) || []).filter((r) => r && r.title);
  if (!list.length || !(state.q || "").trim()) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }
  const wasOpen = el.open;
  el.innerHTML = `<summary>${list.length} possible duplicate${list.length === 1 ? "" : "s"} on other portals (not counted in the results)</summary>`
    + `<ul>${list.map((r) => {
      const twin = r.maybe_same_as || {};
      const url = r.detail_url || r.url || "";
      const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title);
      return `<li>${title} <span class="possible-dups__meta">· ${esc(SOURCES_LABEL[r.source] || r.source_label || r.source || "")}`
        + `${r.contracting_authority ? " · " + esc(r.contracting_authority) : ""}${r.submission_deadline ? " · closes " + esc(String(r.submission_deadline)) : ""}</span>`
        + `<div class="possible-dups__why">Maybe the same as “${esc(twin.title || "")}” on ${esc(SOURCES_LABEL[twin.source] || twin.source_label || twin.source || "another portal")}: ${esc(twin.why || "")}</div></li>`;
    }).join("")}</ul>`;
  el.open = wasOpen;
  el.classList.remove("hidden");
}

