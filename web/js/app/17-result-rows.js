// The results list (Phase 3 step 8): each table row and card is worked out as plain data (resultRowModel /
// resultCardModel) and drawn from it, by resultRowHtml / resultCardHtml here or by React (src/screens/Search.tsx).
// Clicks are handled once for the whole list (wireResultsList in 18-results-render.js), by the row's place in it.
const PORTAL_ISSUE_HTML = `<span class="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>`;

function resultTitleModel(row, untitled) {
  const error = isSourcePortalError(row);
  return { href: tenderPermalink(row), error, text: String((error ? row.title || "Bad Page parameters" : row.title || untitled) ?? "") };
}

function resultSelectModel(row) {
  return { checked: state.selectedKeys.has(rowKey(row)), label: `Select ${row.title || "this tender"} for export` };
}

// A buyer name as shown in the list: { kind: "chain", display, chain } for a contractor's sub-contract notice (no public
// award history, so no Buyer intel link), { kind: "link", name, display } for a buyer, or { kind: "na" }
function buyerCellModel(name) {
  const supplyChain = typeof SearchStatus !== "undefined" && SearchStatus.supplyChainLabel ? SearchStatus.supplyChainLabel(name) : "";
  if (name && name !== "Not available" && supplyChain) return { kind: "chain", display: displayName(name), chain: supplyChain };
  if (name && name !== "Not available") return { kind: "link", name, display: displayName(name) };
  return { kind: "na" };
}

function resultRowModel(row, scope) {
  const key = rowKey(row);
  const stage = pipelineStageOf(key);
  const m = {
    key, scope: scope === "supplier" || scope === "buyer" ? scope : "all",
    critical: (row.deadline_urgency || "unknown") === "critical",
    active: !!(state.activeKey && key === state.activeKey),
    watchlist: stage === "watching",
    selected: !!state.selectedKeys?.has(key),
    select: resultSelectModel(row),
    watch: watchlistBtnModel(row),
    source: sourceBadgeModel(row),
    title: resultTitleModel(row, ""),
    match: row._match_reason && row._match_reason !== "title" ? String(row._match_reason) : "",
    alert: _deepAlerts.length ? deepAlertChipModel(rowKey(row)) : null,
    distance: row._distance ? distanceBadgeModel(row) : null,
    valueUnstated: !!valueUnstatedInRange(row),
    edited: !!editedAfterDeadline(row),
    track: trackBtnModel(row),
    group: "", hidden: false, // set by the list: the match group the row is in, and whether that group is folded
  };
  const cell = (text) => String(text ?? "");
  if (m.scope === "supplier") {
    m.buyer = buyerCellModel((getBuyerAuthority(row) || "").trim());
    m.cells = [cell(getContractValue(row)), cell(getContractDuration(row)), cell(getAwardDate(row)), cell(getProcurementRoute(row))];
  } else if (m.scope === "buyer") {
    const supVal = (getAwardedSupplier(row) || "").trim();
    m.supplier = supVal && supVal !== "Not available" ? { name: supVal } : { find: (row.contracting_authority || "").trim(), title: String(row.title || "") };
    m.cells = [cell(getContractValue(row)), cell(getContractDuration(row)), cell(getAwardDate(row)), cell(getProcurementRoute(row))];
  } else {
    m.fit = fitBarModel(getRowFit(row), key);
    const auth = (row.contracting_authority || "").trim();
    const rawSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
    const sup = (rawSup && rawSup !== "Not available" && rawSup !== "Not specified") ? rawSup : "";
    const b = buyerCellModel(auth);
    if (b.kind === "link") b.supplier = sup ? { name: sup, display: displayName(sup) } : { find: auth, title: String(row.title || "") };
    else if (b.kind === "na" && sup) Object.assign(b, { kind: "supOnly", supplier: { name: sup, display: displayName(sup) } });
    m.buyer = b;
    const placeText = typeof placeLabel === "function" && !(typeof isLocationUnstated === "function" && isLocationUnstated(row)) ? placeLabel(row) : "";
    // where the notice says the work is, which is what the county filter matched on (client feedback R1.5)
    m.place = placeText ? { title: `Notice location: ${row.location || placeText}`, text: `📍 ${placeText + (row.location_source ? ` (${row.location_source})` : "")}` } : null;
    const value = row.estimated_value_eur || row.estimated_value || "";
    m.value = value ? { text: formatValue(value, row.source), fromDesc: row.value_source === "description", vat: row.value_vat || "" } : { text: "", fromDesc: false, vat: "" };
    m.procedure = cell(row.procedure || "");
    let pubDate = row.date_published || "";
    if (pubDate.includes(" ")) pubDate = pubDate.split(" ")[0];
    m.published = cell(tableDate(pubDate));
    let cleanDl = row.submission_deadline || "";
    if (cleanDl.includes(" ")) cleanDl = cleanDl.split(" ")[0];
    m.days = daysLeftModel(row);
    m.deadline = cleanDl ? tableDate(cleanDl) : "";
    m.status = cell(statusLabel(row));
    m.corrects = correctsNotice(row);
  }
  return m;
}

const NOT_AVAILABLE_HTML = `<span class="td--not-available">Not available</span>`;
const _naCell = (cls, text) => `<td class="${cls}">${text === "Not available" ? NOT_AVAILABLE_HTML : esc(text)}</td>`;

function resultTitleCellHtml(m) {
  const t = m.title;
  return `<td class="col-title td--title"><a href="${esc(t.href)}" class="link">${t.error ? PORTAL_ISSUE_HTML : ""}${esc(t.text)}</a>`
    + (m.match ? `<span class="matched-field-badge" title="Matched via ${esc(m.match)}">Matched: ${esc(m.match)}</span>` : "")
    + deepAlertChipHtml(m.alert)
    + distanceBadgeViewHtml(m.distance)
    + (m.valueUnstated ? valueUnstatedBadgeHtml() : "")
    + (m.edited ? editedAfterDeadlineBadgeHtml() : "")
    + `</td>`;
}

function resultSelectHtml(s) {
  return `<input type="checkbox" class="result-select"${s.checked ? " checked" : ""} title="Tick to include in Export" aria-label="${esc(s.label)}">`;
}

// The buyer cell of the Supplier search table (old markup kept: its indents and line breaks are part of it)
function supplierScopeBuyerHtml(b) {
  if (b.kind === "chain") {
    return `
        <div class="col-authority__wrap">
          <span class="auth-name-text">${esc(b.display)}</span>
          <div class="col-authority__links">
            <span class="btn-intel-badge btn-intel-badge--private" title="This notice is placed by a contractor, not a public buyer, so there is no public contract history to show.">${b.chain}</span>
          </div>
        </div>
      `;
  }
  if (b.kind === "link") {
    return `
        <div class="col-authority__wrap">
          <span class="auth-name-link" title="Open Buyer Profile for ${esc(b.name)}" data-open-buyer="${esc(b.name)}">${esc(b.display)}</span>
          <div class="col-authority__links">
            <button type="button" class="btn-intel-badge btn-intel-badge--buyer" title="View Buyer Profile for ${esc(b.name)}" data-open-buyer="${esc(b.name)}">
              Buyer intel
            </button>
          </div>
        </div>
      `;
  }
  return NOT_AVAILABLE_HTML;
}

function findSuppliersAttrs(auth, title) {
  return `data-find-suppliers="${esc(auth)}" data-tender-title="${esc(title)}"`;
}

function allScopeBuyerHtml(m) {
  const b = m.buyer;
  let cellHtml = `<div class="col-authority__wrap">`;
  if (b.kind === "chain") {
    cellHtml += `
        <div><span class="auth-name-text">${esc(b.display)}</span></div>
        <div class="col-authority__links">
          <span class="btn-intel-badge btn-intel-badge--private" title="This notice is placed by a contractor, not a public buyer, so there is no public contract history to show.">${b.chain}</span>
        </div>`;
  } else if (b.kind === "link") {
    const s = b.supplier;
    cellHtml += `
        <div>
          <span class="auth-name-link" title="Open Buyer Intelligence for ${esc(b.name)}" data-open-buyer="${esc(b.name)}">
            ${esc(b.display)}
          </span>
        </div>
        <div class="col-authority__links">
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" title="View Buyer Intelligence profile & contract history for ${esc(b.name)}" data-open-buyer="${esc(b.name)}">
            Buyer intel
          </button>
          ${s.name ? `
            <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence & BD Playbook for ${esc(s.name)}" data-open-supplier="${esc(s.name)}">
              Awarded to ${esc(s.display)}
            </button>
          ` : `
            <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(s.find)}" ${findSuppliersAttrs(s.find, s.title)}>
              Supplier intel
            </button>
          `}
        </div>
      `;
  } else if (b.kind === "supOnly") {
    cellHtml += `
        <div class="col-authority__links">
          <span class="td--not-available">Authority not listed</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence for ${esc(b.supplier.name)}" data-open-supplier="${esc(b.supplier.name)}">
            Awarded to ${esc(b.supplier.display)}
          </button>
        </div>
      `;
  } else {
    cellHtml += NOT_AVAILABLE_HTML;
  }
  cellHtml += m.place ? `<div class="td--place" title="${esc(m.place.title)}">${esc(m.place.text)}</div>` : `<div class="td--place">📍 Location not stated</div>`;
  return cellHtml + `</div>`;
}

function correctsLinkViewHtml(c) {
  return `<a class="corrects-link" href="${esc(c.url)}" target="_blank" rel="noreferrer noopener" title="The notice this corrigendum changes">Corrects ${esc(c.id)}</a>`;
}

function resultRowHtml(m) {
  const cls = [m.critical && "tr--critical", m.active && "tr--active", m.watchlist && "tr--watchlist", m.selected && "tr--selected"].filter(Boolean).join(" ");
  let html = `<tr${cls ? ` class="${cls}"` : ""}${m.group ? ` data-match-group-row="${esc(m.group)}"` : ""}${m.hidden ? ` style="display: none;"` : ""}>`
    + `<td class="col-select td--select">${resultSelectHtml(m.select)}</td>`
    + `<td class="col-watchlist td--watchlist">${watchlistBtnViewHtml(m.watch)}</td>`
    + `<td class="col-source">${sourceBadgeHtml(m.source)}</td>`;
  if (m.scope === "supplier" || m.scope === "buyer") {
    html += resultTitleCellHtml(m);
    if (m.scope === "supplier") {
      html += `<td class="col-authority td--authority">${supplierScopeBuyerHtml(m.buyer)}</td>`;
    } else {
      const s = m.supplier;
      html += `<td class="col-supplier td--supplier-cell">${s.name ? `
        <div class="col-authority__wrap">
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence & BD Playbook for ${esc(s.name)}" data-open-supplier="${esc(s.name)}">
            ${esc(s.name)}
          </button>
        </div>
      ` : `
        <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(s.find)}" ${findSuppliersAttrs(s.find, s.title)}>
          Search suppliers
        </button>
      `}</td>`;
    }
    html += _naCell(valueCellClass(m.cells[0]), m.cells[0]) + _naCell("col-duration td--duration", m.cells[1])
      + _naCell("col-award-date td--award-date", m.cells[2]) + _naCell("col-procurement-route td--procurement-route", m.cells[3]);
  } else {
    html += `<td class="col-fit">${fitBarViewHtml(m.fit)}</td>`
      + resultTitleCellHtml(m)
      + `<td class="col-authority td--authority">${allScopeBuyerHtml(m)}</td>`
      + `<td class="${valueCellClass(m.value.text)}">${esc(m.value.text)}${m.value.fromDesc ? VALUE_FROM_DESC_HTML : ""}${m.value.vat ? valueVatNoteHtml(m.value.vat) : ""}</td>`
      + `<td class="col-procedure td--procedure">${esc(m.procedure)}</td>`
      + `<td class="col-published td--published">${esc(m.published)}${m.edited ? `<div class="td--deadline-raw">last updated</div>` : ""}</td>`
      + `<td class="col-days td--days">${daysLeftHtml(m.days)}${m.deadline ? `<div class="td--deadline-raw">${esc(m.deadline)}</div>` : ""}</td>`
      + `<td class="col-status td--status">${esc(m.status)}${m.corrects ? `<div class="td--corrects">${correctsLinkViewHtml(m.corrects)}</div>` : ""}</td>`;
  }
  // Pipeline track button cell (always last)
  return html + `<td class="col-track td--track">${trackBtnViewHtml(m.track)}</td></tr>`;
}

function _htmlElement(html, parentTag) {
  const holder = document.createElement(parentTag);
  holder.innerHTML = html;
  return holder.firstElementChild;
}

// The old names still give an element (the list itself is drawn from the models in renderRows)
function buildResultRow(row) {
  return _htmlElement(resultRowHtml(resultRowModel(row, getActiveTableScope())), "tbody");
}

function resultCardModel(row) {
  const key = rowKey(row);
  const stage = pipelineStageOf(key);
  const unstated = !!(row.location_not_stated || (typeof isLocationUnstated === "function" && isLocationUnstated(row)));
  const m = {
    key,
    critical: (row.deadline_urgency || "unknown") === "critical",
    active: !!(state.activeKey && key === state.activeKey),
    watchlist: stage === "watching",
    selected: !!state.selectedKeys?.has(key),
    select: resultSelectModel(row),
    source: sourceBadgeModel(row),
    fit: fitActive() ? { badge: fitBadgeModel(getRowFit(row)) } : null,
    days: daysLeftModel(row),
    title: resultTitleModel(row, "Untitled tender"),
    match: row._match_reason && row._match_reason !== "title" ? String(row._match_reason) : "",
    meta: [],
    track: trackBtnModel(row),
    group: "", hidden: false,
  };
  const authority = row.contracting_authority || "";
  let value = row.estimated_value_eur || row.estimated_value || "";
  // a dash or "n/a" is no value: omit the row the same way every portal does (Sell2Wales showed "VALUE –")
  if (/^[\s–—-]*$|^(n\/?a|none|not (stated|available)|tbc|nil)$/i.test(String(value).trim())) value = "";
  const published = row.date_published || "";
  const deadline = row.submission_deadline || "";
  const cardSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
  const bits = m.meta;
  if (authority && authority !== "Not available") bits.push({ kind: "buyer", name: String(authority), display: displayName(authority) });
  const _buyerPlace = (/^(?:the\s+)?(?:london borough of\s+|royal borough of\s+|city of\s+)?(.+?)(?:\s+(?:metropolitan|city|borough|county|district|unitary))*\s+council$/i.exec(authority) || [])[1];
  if (unstated && _buyerPlace && _buyerPlace.length < 40) {
    // The notice gives no place, but a council's own name does: show it, labelled as the buyer's (re-test T7).
    bits.push({ kind: "buyerArea", place: _buyerPlace });
  } else if (row.location_source && row.location) {
    bits.push({ kind: "placeFrom", place: String(typeof itlName === "function" ? itlName(row.location) : row.location), from: String(row.location_source) });
  } else if (typeof placeLabel === "function" && !(typeof isLocationUnstated === "function" && isLocationUnstated(row)) && placeLabel(row)) {
    // the place the county filter matched on, so it is plain why a notice is in the list (client feedback R1.5)
    bits.push({ kind: "place", location: String(row.location ?? ""), label: String(placeLabel(row)) });
  } else if (unstated) {
    bits.push({ kind: "unstated" });
  }
  if (row._distance) bits.push({ kind: "distance", badge: distanceBadgeModel(row) });
  if (valueUnstatedInRange(row)) bits.push({ kind: "valueUnstated" });
  if (cardSup && cardSup !== "Not available") bits.push({ kind: "supplier", name: cardSup, display: displayName(cardSup) });
  else if (authority && authority !== "Not available") bits.push({ kind: "findSuppliers", auth: String(authority), title: String(row.title || "") });
  if (value) bits.push({ kind: "value", text: String(formatValue(value, row.source)), fromDesc: row.value_source === "description" });
  if (row.procedure) bits.push({ kind: "procedure", text: String(row.procedure) });
  const publishedName = editedAfterDeadline(row) ? "Last updated" : "Published";
  if (published) bits.push({ kind: "date", name: publishedName, date: noticeDate(published) });
  if (deadline) bits.push({ kind: "date", name: deadlineName(row), date: noticeDate(deadline) });
  if (editedAfterDeadline(row)) bits.push({ kind: "edited" });
  if (row.status) bits.push({ kind: "status", text: String(statusLabel(row) ?? ""), corrects: correctsNotice(row) });
  return m;
}

const PLACE_BADGE_STYLE = "padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;";

function resultCardMetaHtml(b) {
  switch (b.kind) {
    case "buyer": return `<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--buyer" title="View Buyer Profile for ${esc(b.name)}" data-open-buyer="${esc(b.name)}">${esc(b.display)}</button>`;
    case "buyerArea": return `<span class="result-card__meta-item badge" style="${PLACE_BADGE_STYLE}" title="The notice does not state where the work is; this is the buyer's area">📍 ${esc(b.place)} (buyer's area)</span>`;
    case "placeFrom": return `<span class="result-card__meta-item badge" style="${PLACE_BADGE_STYLE}" title="The notice does not state where the work is; this comes from its ${esc(b.from)}">📍 ${esc(b.place)} (${esc(b.from)})</span>`;
    case "place": return `<span class="result-card__meta-item result-card__meta-item--place" title="Notice location: ${esc(b.location)}">📍 ${esc(b.label)}</span>`;
    case "unstated": return `<span class="result-card__meta-item badge badge--unstated-location" style="background:#fff7ed; color:#c2410c; border:1px solid #ffedd5; ${PLACE_BADGE_STYLE}" title="Notice does not state a specific UK county or region">📍 Location not stated</span>`;
    case "distance": return distanceBadgeViewHtml(b.badge);
    case "valueUnstated": return valueUnstatedBadgeHtml();
    case "supplier": return `<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--supplier" title="View Supplier Intelligence for ${esc(b.name)}" data-open-supplier="${esc(b.name)}">Awarded to ${esc(b.display)}</button>`;
    case "findSuppliers": return `<button type="button" class="result-card__meta-item btn-intel-badge btn-intel-badge--supplier-find" title="Find suppliers who win with ${esc(b.auth)}" ${findSuppliersAttrs(b.auth, b.title)}>Supplier intel</button>`;
    case "value": return `<span class="result-card__meta-item" title="Estimated value"><span class="result-card__meta-label">Value</span> ${esc(b.text)}${b.fromDesc ? VALUE_FROM_DESC_HTML : ""}</span>`;
    case "procedure": return `<span class="result-card__meta-item" title="Procedure"><span class="result-card__meta-label">Procedure</span> ${esc(b.text)}</span>`;
    case "date": return `<span class="result-card__meta-item" title="${b.name}"><span class="result-card__meta-label">${b.name}</span> ${esc(b.date)}</span>`;
    case "edited": return editedAfterDeadlineBadgeHtml();
    case "status": return `<span class="result-card__meta-item" title="Status"><span class="result-card__meta-label">Status</span> ${esc(b.text)}${b.corrects ? ` · ${correctsLinkViewHtml(b.corrects)}` : ""}</span>`;
    default: return "";
  }
}

function resultCardHtml(m) {
  const cls = ["result-card", m.critical && "result-card--critical", m.active && "result-card--active", m.watchlist && "result-card--watchlist", m.selected && "result-card--selected"].filter(Boolean).join(" ");
  const t = m.title;
  return `<article class="${cls}"${m.group ? ` data-match-group-row="${esc(m.group)}"` : ""}${m.hidden ? ` style="display: none;"` : ""}>`
    + `<div class="result-card__top">${resultSelectHtml(m.select)}`
    + `<button class="watchlist-btn result-card__watchlist-btn${m.watchlist ? " watchlist-btn--active" : ""}" title="${m.watchlist ? "Remove from watchlist" : "Add to watchlist"}">${m.watchlist ? "★" : "☆"}</button>`
    + sourceBadgeHtml(m.source)
    + (m.fit ? `<span class="result-card__fit">${fitBadgeViewHtml(m.fit.badge)}${m.fit.label ? `<span class="fit-bar-label">${esc(m.fit.label)}</span>` : ""}</span>` : "")
    + `<div class="result-card__spacer"></div><div class="result-card__days">${daysLeftHtml(m.days)}</div></div>`
    + `<a href="${esc(t.href)}" class="result-card__title link">${t.error ? PORTAL_ISSUE_HTML : ""}${esc(t.text)}`
    + (m.match ? `<span class="matched-field-badge" title="Matched via ${esc(m.match)}">Matched: ${esc(m.match)}</span>` : "") + `</a>`
    + `<div class="result-card__meta">${m.meta.map(resultCardMetaHtml).join("")}</div>`
    + `<div class="result-card__track">${trackBtnViewHtml(m.track)}</div></article>`;
}

function buildResultCard(row) {
  return _htmlElement(resultCardHtml(resultCardModel(row)), "div");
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

// The portal badge (country code and portal name) as data: { code, label }
function sourceBadgeModel(row) {
  return { code: getSourceCountryCode(row), label: String(row.source_label || SOURCES_LABEL[row.source] || row.source || "—") };
}

function sourceBadgeHtml(m) {
  return `<div class="col-source-container"><span class="source-badge-icon source-badge-icon--${m.code.toLowerCase()}">${m.code}</span><span class="source-badge-text">${esc(m.label)}</span></div>`;
}

function sourceBadgeEl(row) {
  return _htmlElement(sourceBadgeHtml(sourceBadgeModel(row)), "div");
}

// The words a profile uses most, as one-click searches for the empty start page (re-test T8). Pure: no request is made until one is clicked.
// Words from the company's legal details, not from what it sells ("registered" came from "registered company": re-test 4 T8)
// The last words are ordinary words of a description ("construction, include, essex" was offered to a heating firm)
const NOT_SOLD_WORDS = new Set(["registered", "registration", "limited", "company", "incorporated", "england", "wales", "scotland", "ireland", "number", "address", "office", "private", "public", "director", "directors", "include", "includes", "including", "based", "cover", "covers", "covering", "within", "across", "around", "approximately", "miles", "ideally", "further", "other", "their", "which", "would", "initially", "preferred", "types", "fictional", "demo", "contact", "reference", "group", "groups", "holdings", "subsidiary", "subsidiaries", "parent", "united", "kingdom", "britain", "british", "europe", "european", "states", "america", "france", "germany", "netherlands", "belgium", "spain", "italy", "international", "worldwide", "nationwide"]);
// Words that make a two-word phrase vague rather than a trade ("real time", "small businesses", "strong focus"). Tender
// words such as business, services, support and data are allowed in a phrase, though not alone: "business intelligence",
// "support services" and "data analytics" are what buyers write in tender titles (22 Dec: AIVHUB LTD was offered
// "intelligence, analytics, organisations, platforms" because single words were counted and "business" was a stopword).
const PHRASE_JUNK = new Set(("the a an and or of for to in on with by from our we are is will be this that these those its it "
  + "their as at all any each both such also via under into other more most well highly very new based including include "
  + "includes across various wide range small large medium sized strong real time value needs unique client clients customer "
  + "customers user users team teams years year company companies organisation organisations enterprise enterprises businesses "
  + "founded headquartered located mission product products flagship solution solutions option options focus commitment quality "
  + "global growing demand competitive advantage decision decisions making driven informed further continue continues ensure "
  + "ensuring help helping allowing enable enables enabling empowering provide provides providing offer offers offering offerings "
  + "designed built used ease cost effective pricing minimal operational efficiency insights actionable raw powerful friendly "
  + "comprehensive advanced modern robust seamless seamlessly existing separate agreements delivered personalised rapid agile lean "
  + "regulatory preferences different diverse sources volumes capable flexible scalable standalone intuitive expanded enhanced "
  + "roadmap space positioned particularly seeking leverage leverages leveraging key leading trusted dedicated experienced "
  + "professional high level levels first latest best full end various typical using delivering contractor contractors "
  + "installer installers contracts manager managers approx staff homes capability capabilities supports operates serves handles places "
  + "has have had having was were been being became become began grew grown traces traced roots who whom whose what when where how not but if so than then "
  + "there here they them his her him she you your can could should may might must does did done only since until while about after before between "
  + "over out per yet still now today always often many much some few same own though although because during through throughout against").split(/\s+/));
// How a company is organised, who owns it and who it works for: never something it sells ("estate division" came from "the
// group's real estate division", client report 29 Dec), and verbs and labels that only join a sentence together.
const ORG_WORDS = new Set(("division divisions department departments branch branches unit units arm arms brand brands segment segments "
  + "sector sectors portfolio conglomerate headquarters operation operations operating activity activities entity entities venture ventures "
  + "affiliate affiliates corporate corporation firm firms practice market markets marketplace history reputation presence vision values strategy "
  + "board chairman founder founders owner owners shareholder shareholders investor investors stakeholder stakeholders roots "
  + "trusts school schools adults local recent project projects scheme schemes programme programmes regulation regulations legislation "
  + "workmanship materials standards associated complementary specialised specialises specialising specialist subsector responsible "
  + "planned typical delivers delivered leads employs supplies supplied builds build built works working manages managed carries carrying "
  + "advises advising undertakes undertaking performs installs maintains develops developed owns owned focuses focused serving served "
  + "liability handover relevant uk compliance").split(/\s+/));
// Who a company works for: the words in front of these describe the customer ("for social housing landlords"), not a service.
const CUSTOMER_WORDS = new Set("landlord landlords association associations authority authorities council councils homeowner homeowners resident residents tenant tenants".split(" "));
// Trades that name themselves in a tender title, so the one word is a search of its own: "construction" finds what "construction
// activities" never does.
const TRADE_WORDS = new Set(("construction refurbishment demolition roofing plumbing heating electrical ventilation scaffolding plastering "
  + "painting decorating flooring glazing joinery carpentry bricklaying groundworks earthworks piling surfacing resurfacing paving driveways "
  + "landscaping drainage highways surveying architecture cleaning security cctv catering recruitment training logistics haulage "
  + "transport recycling printing signage software cybersecurity telecoms telecare translation interpreting advertising marketing auditing "
  + "payroll laundry fencing lifts furniture uniforms housebuilding homecare nursing childcare archaeology ecology forestry arboriculture "
  + "horticulture playgrounds lighting asbestos insulation solar boilers stationery photography conveyancing").split(/\s+/));
// Of those, the ones any company mentions about itself ("staff training", "recycling our waste").
const SIDE_TRADES = new Set("training recruitment security transport logistics marketing advertising recycling software furniture lighting printing".split(" "));
// The last word of a service as buyers write it ("grounds maintenance", "flood defence", "data analytics"). A phrase ending in one
// of these, or in a trade, is a service; any other pair of words may only be two words that stood side by side.
const SERVICE_ENDS = new Set(("maintenance management replacement installation repair repairs renovation design engineering development consultancy "
  + "consulting support systems control infrastructure migration transformation analytics intelligence planning surveys inspection testing "
  + "monitoring removal clearance treatment care living property hire rental storage collection disposal guarding hosting networks integration "
  + "housing learning education modelling conversion fabrication windows doors detection prevention protection defence alarms preparation").split(/\s+/));
// Countries are where a company is, not what it sells. Read with their capital letter, so "china" and "turkey" stay words.
const COUNTRY_RX = /\b(?:United Arab Emirates|Saudi Arabia|South Africa|Sri Lanka|Hong Kong|New Zealand|South Korea|Czech Republic|UAE|USA|India|China|Thailand|Singapore|Malaysia|Indonesia|Vietnam|Philippines|Japan|Pakistan|Bangladesh|Nepal|Australia|Canada|Mexico|Brazil|Argentina|Chile|Nigeria|Ghana|Kenya|Uganda|Tanzania|Egypt|Morocco|Qatar|Kuwait|Bahrain|Oman|Jordan|Israel|Turkey|Cyprus|Greece|Malta|Portugal|Poland|Romania|Bulgaria|Hungary|Austria|Switzerland|Sweden|Norway|Denmark|Finland|Iceland|Estonia|Latvia|Lithuania|Ukraine|Russia|Croatia|Serbia|Slovakia|Slovenia|Luxembourg|Monaco|Dubai|Abu Dhabi|Asia|Africa|Middle East)\b/g;

// A profile's sentences written the way a buyer names the service, before phrases are read from them. "realestate" stands for
// "real estate" while the words are counted: it is one word there, and "real" alone ("real time") is not.
function _serviceWording(text) {
  return text
    .replace(/\breal[\s-]+estate\b/gi, "realestate")
    .replace(COUNTRY_RX, " , ")
    // "residential and commercial complexes" is two things: residential complexes, commercial complexes
    .replace(/\b(residential|commercial|industrial|retail)\s*(?:,|and|&|or)\s*(residential|commercial|industrial|retail)\s+([a-z]+)/gi, "$1 $3 , $2 $3")
    .replace(/\bresidential (?:complex(?:es)?|tower(?:s)?|township(?:s)?|apartment(?:s)?|building(?:s)?|propert(?:y|ies)|unit(?:s)?|real ?estate|project(?:s)?|development(?:s)?)\b/gi, " , residential development , ")
    .replace(/\bcommercial (?:complex(?:es)?|tower(?:s)?|premises|space(?:s)?|building(?:s)?|propert(?:y|ies)|unit(?:s)?|real ?estate|development(?:s)?)\b/gi, " , commercial property , ")
    // who does it -> what is done
    .replace(/\b(realestate|property|land|software|web|housing) developers?\b/gi, "$1 development")
    .replace(/\bhouse ?builders?\b/gi, "housebuilding");
}

// The words "Find tenders for <company>" searches: the strongest suggestions, at most four.
// A phrase that holds a word already searched adds nothing ("window cleaning" beside "cleaning").
function profileSearchTerms(words, limit = 4) {
  const out = [];
  for (const w of words) {
    const mine = w.split(" ");
    if (!out.some((o) => o.split(" ").every((x) => mine.includes(x)))) out.push(w);
  }
  return out.slice(0, limit);
}

function suggestedSearchTerms(meta, limit = 5) {
  if (!meta) return [];
  const clean = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  // contact people, staff, references, turnover, addresses and web/email details are not what the company sells
  // ("Contact: Diana Solworth. Reference SOL-7X1." gave "diana solworth"; "Key Personnel: Caroline Corrigan, Bid Manager")
  let text = String(meta._text || "")
    .replace(/\b(key personnel|personnel|contact|recent projects?(?=\s*:)|reference marker|reference|ref|tel|telephone|phone|email|e-mail|address|registered office|turnover)\b\s*[:\-]?[^.\n]*/gi, " . ")
    .replace(/\S+@\S+|https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/\bdemo data\b/gi, " ")
    .replace(/\breal[\s-]+estate\b/gi, "real estate")
    // brackets hold abbreviations and product names ("(BI)", "AIV (Active Intelligence Visualization)")
    .replace(/\([^)]*\)/g, " , ")
    // a hyphenated word ("self-service", "real-time") is one idea: it neither starts nor ends a phrase
    .replace(/\b[A-Za-z]+(?:-[A-Za-z]+)+\b/g, " , ");
  // what a company says about its owners, money and history is not what it sells, unless it is in finance (sector K).
  // 28 Dec: Solitaire Group Limited was searched as "capital markets, group has, united kingdom"
  if (meta.business_type !== "K") {
    text = text.replace(/\b(capital markets?|private equity|stock exchange|shareholders?|investors?|share price|annual report|group'?s? brand|traces? (?:its|their|our) (?:roots|history|origins?))\b/gi, " , ");
  }
  // the company's own name is not something it sells ("aivhub" was the first suggestion for AIVHUB LTD, re-test 3 T8),
  // but a trade in the name is ("scaffolding" for KML Scaffolding Ltd). The name itself is taken out, then a word of it
  // counts as a brand only when the description never writes it in small letters.
  const name = String(meta._name || "").trim();
  const bare = name.replace(/\s+(ltd|limited|plc|llp|group|uk)\.?$/i, "").replace(/\s+(ltd|limited|plc|llp|group|uk)\.?$/i, "");
  for (const n of [name, bare]) {
    if (n.length >= 3) text = text.split(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")).join(" , ");
  }
  text = _serviceWording(text);
  const ownName = new Set(clean(name).split(/\s+/).filter((w) => w && !new RegExp(`\\b${w}\\b`).test(text)));
  // where the company works is the county filter's job, not a search word; nor is its street or town
  const places = new Set((typeof UK_COUNTIES !== "undefined" && Array.isArray(UK_COUNTIES)
    ? UK_COUNTIES.flatMap((c) => clean(typeof c === "object" ? c.name : c).split(/\s+/)) : [])
    .concat(clean([meta.addr1, meta.addr2, meta.city, meta.county, meta.cov_city, meta.postcode].join(" ")).split(/\s+/))
    .filter(Boolean));
  const notHere = (w) => !w || ownName.has(w) || NOT_SOLD_WORDS.has(w) || places.has(w) || /^\d+$/.test(w);
  const finance = meta.business_type === "K";
  const inPhraseOk = (w) => w.length >= 2 && !PHRASE_JUNK.has(w) && !(ORG_WORDS.has(w) && !(finance && /^markets?$/.test(w))) && !CUSTOMER_WORDS.has(w) && !notHere(w);
  const okWord = (w) => w.length >= 5 && w !== "realestate" && !STOPWORDS.has(w) && inPhraseOk(w);
  const service = (w) => SERVICE_ENDS.has(w) || TRADE_WORDS.has(w);
  // "fire door" and "fire doors", "boiler repair" and "boiler repairs" are one phrase, shown as it is first written
  const same = (key) => key.split(" ").map((w) => (w.length > 4 ? w.replace(/([^s])s$/, "$1") : w)).join(" ");
  const single = new Map(), found = new Map(), firstAt = new Map();
  let at = 0;
  const add = (words, isService) => {
    const text = words.join(" "), key = same(text);
    const p = found.get(key) || { text, n: 0, first: at, service: isService, size: words.length };
    p.n++; found.set(key, p);
  };
  // Phrases never run across a full stop, comma or bracket, nor across a word that is no part of a service: what is left are runs
  // of words that belong together ("fire alarm maintenance").
  for (const part of text.split(/[.,;:!?()\[\]\n]+/)) {
    const runs = [[]];
    let joined = false;   // the word before this one was "and"
    for (const w of clean(part).split(/\s+/).filter(Boolean)) {
      at++;
      if (okWord(w) || TRADE_WORDS.has(w)) { single.set(w, (single.get(w) || 0) + 1); if (!firstAt.has(w)) firstAt.set(w, at); }
      if (inPhraseOk(w)) {
        runs[runs.length - 1].push(w);
        if (joined) { runs[runs.length - 1].afterAnd = true; joined = false; }
      } else {
        if (CUSTOMER_WORDS.has(w)) runs[runs.length - 1] = [];
        joined = w === "and" && runs[runs.length - 1].length > 0;
        runs.push([]);
      }
    }
    runs.forEach((run, r) => {
      // "support services" alone says nothing a buyer searches for
      const says = (ws) => ws.length > 1 && ws.some((w) => !STOPWORDS.has(w)) && ws.some((w) => w.length > 2);
      let whole = null;
      let end = run.length;
      while (end > 0 && !service(run[end - 1])) end--;
      if (end === 3 && says(run.slice(0, 3)) && !STOPWORDS.has(run[0])) { whole = run.slice(0, 3); add(whole, true); }
      for (let i = 0; i + 1 < run.length; i++) {
        const pair = [run[i], run[i + 1]];
        if (says(pair)) add(pair, service(pair[1]));
      }
      // "window and door replacement" is window replacement too
      const other = run.afterAnd && run.length === 2 && service(run[1]) ? runs[r - 1] : null;
      if (other && other.length === 1 && !service(other[0]) && !STOPWORDS.has(other[0])) add([other[0], run[1]], true);
    });
  }
  // a longer phrase stands for the pairs inside it, unless the profile uses the pair more often on its own
  const all = [...found.values()];
  const within = (short, long) => ` ${same(long)} `.includes(` ${same(short)} `);
  for (const long of all.filter((p) => p.size === 3)) {
    for (const p of all) if (p.size === 2 && within(p.text, long.text)) { if (p.n > long.n) long.drop = true; else p.drop = true; }
  }
  const weight = (text) => text.split(" ").reduce((s, w) => s + (single.get(w) || 0), 0);
  const byUse = (a, b) => b.n - a.n || weight(b.text) - weight(a.text) || a.first - b.first;
  const phrases = all.filter((p) => !p.drop).sort(byUse);
  // a trade the profile names more often than any one phrase that holds it is a search of its own ("cleaning" beside "window
  // cleaning"); otherwise the phrase says it better
  const trades = [...single.entries()].filter(([w]) => TRADE_WORDS.has(w))
    .filter(([w, n]) => !phrases.some((p) => p.service && p.n >= n && p.text.split(" ").includes(w)))
    .map(([w, n]) => ({ text: w, n, first: firstAt.get(w), service: true }));
  // A side trade ("training", "software") is the business itself when the company is named after it, or when the opening lines name
  // it before any other service. Otherwise it is part of how the company works: a profile with services of its own is not searched
  // by it ("training" and "software" led the search for a data analytics company and found training courses, live 30 Dec).
  const side = (p) => SIDE_TRADES.has(p.text);
  const named = new Set(clean(name).split(/\s+/));
  const others = [...trades, ...phrases.filter((p) => p.service)].filter((p) => !side(p));
  const business = (p) => named.has(p.text)
    || (p.first <= 25 && !others.some((o) => o.first < p.first && !o.text.split(" ").includes(p.text)));
  const passing = (p) => side(p) && !business(p) && (p.first > 25 ? p.n < 3 || others.length >= 3 : false);
  const used = (p) => (side(p) && !business(p) && others.length >= 3 ? 1 : p.n);
  // Most used first; at the same count a main trade leads. A trade is a main one when the opening lines name it or the profile
  // repeats it: one mentioned in passing ("waste segregated for recycling", "minimal training") takes its place among the rest.
  const main = (p) => used(p) >= 2 && TRADE_WORDS.has(p.text) && (p.first <= 25 || p.n >= 3 || !side(p));
  const services = [...trades, ...phrases.filter((p) => p.service)].filter((p) => !passing(p))
    .sort((a, b) => used(b) - used(a) || main(b) - main(a) || byUse(a, b));
  let picked = services.map((p) => p.text).slice(0, limit);
  // too little to go on: other phrases the profile uses, then its most used words
  const fill = (list, upTo) => { for (const t of list) if (picked.length < upTo && !picked.some((p) => within(t, p))) picked.push(t); };
  fill(phrases.filter((p) => !p.service).map((p) => p.text), 3);
  fill([...single.entries()].filter(([w]) => okWord(w)).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([w]) => w), 2);
  picked = picked.map((t) => t.replace("realestate", "real estate"));
  // a profile with almost no description: the words of its chosen sector
  if (picked.length < 2 && meta.business_type && typeof NACE_KEYWORDS !== "undefined" && NACE_KEYWORDS[meta.business_type]) {
    for (const kw of NACE_KEYWORDS[meta.business_type]) {
      const k = kw.trim();
      if (k.length >= 3 && !picked.includes(k) && picked.length < limit) picked.push(k);
    }
  }
  return picked;
}

document.addEventListener("click", (e) => {
  const chip = e.target.closest && e.target.closest("[data-suggested-search]");
  if (!chip) return;
  const box = $("rmSearchKeywordInput");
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

// What the empty results list says, as data: { icon, title, msg, actions: [{key, label}], suggest, form }. msg is plain text.
function emptyStateModel() {
  const loading = state.searchPhase === "loading";
  const hasQuery = Boolean((state.q || "").trim());
  let icon = "🔍";
  let title = t("empty_search_title");
  let msg = t("empty_search_msg");

  // Results are in but the filters hide every one of them: say that, while searching as much as afterwards. The
  // loading text used to read "Results appear as each portal responds" under a bar showing 24 rows had arrived.
  const hidden = hasQuery && state.rows.length > 0 && typeof hiddenByFilters === "function" ? hiddenByFilters() : null;
  let actions = [];

  if (hidden) {
    const said = SearchCache.hiddenMessage(hidden, loading);
    icon = loading ? "⏳" : "🧹";
    title = said.title;
    msg = said.msg;
    actions = said.actions.map((a) => ({ key: String(a.key), label: String(a.label) }));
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
    msg = `Press Search to look for “${state.q.trim()}”.`;
  } else if (hasQuery && state.rows.length === 0) {
    icon = "📭";
    title = "No tenders found";
    msg = `Nothing matched “${state.q}”. Try a broader keyword or a different portal.`;
    // Say which portals answered with nothing and which did not answer at all: "no results" is only
    // true of the first kind, and a portal that failed must never be reported as having found nothing.
    const said = typeof SearchStatus !== "undefined" && state.jobId
      ? SearchStatus.emptyState(currentPortalList(), {
        searching: loading, hasQuery, query: state.q, rowsFromServer: state.rows.length,
        hiddenByCounty: state.meta?.county_filter?.hidden_total || 0,
      }, (v) => String(v ?? ""))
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

  const form = !loading && !hasQuery && !!state.profilesLoaded && (!state.companyProfiles || state.companyProfiles.length === 0);
  const words = !loading && !hasQuery && state.activeProfileId ? suggestedSearchTerms(getActiveProfileMeta()) : [];
  let suggest = null;
  if (words.length) {
    const name = String((getActiveProfile() || {}).name || "");
    // One click for the whole profile: the top words searched together (a comma means "or"), so a new user gets a result list
    // from one button instead of having to guess which single word to try first.
    const terms = profileSearchTerms(words).join(", ");
    suggest = {
      name, words: words.map(String),
      cta: words.length > 1 ? { terms, label: tl("find_tenders_for", { name: name || "my profile" }), note: tl("find_tenders_note", { terms }) } : null,
      intro: words.length > 1 ? t("or_try_one_word") : tl("tenders_for_start", { name: name || "your profile" }),
    };
  }
  return { icon, title: String(title ?? ""), msg: String(msg ?? ""), actions, suggest, form };
}

function emptyStateHtml(m) {
  const actionsHtml = m.actions.length
    ? `<div style="margin-top:14px">${m.actions.map((a) => `<button type="button" class="btn btn--sm" style="margin:0 4px 6px" data-relax-filter="${esc(a.key)}">${esc(a.label)}</button>`).join("")}</div>`
    : "";
  const g = m.suggest;
  const profileCta = g && g.cta
    ? `<button type="button" class="btn btn--primary" style="margin:16px 0 4px;padding:10px 22px;font-size:14px" data-suggested-search="${esc(g.cta.terms)}" data-profile-name="${esc(g.name)}">${esc(g.cta.label)}</button><div style="font-size:12px;color:var(--muted,#64748b)">${esc(g.cta.note)}</div>`
    : "";
  const suggestedHtml = g
    ? `${profileCta}<div class="empty-state__suggest" style="margin-top:16px"><div style="font-size:12px;color:var(--muted,#64748b);margin-bottom:8px">${esc(g.intro)}</div>${g.words.map((w) => `<button type="button" class="btn btn--sm" style="margin:0 4px 4px 0" data-suggested-search="${esc(w)}" data-profile-name="${esc(g.name)}">${esc(w)}</button>`).join("")}</div>`
    : "";

  return `
    <div class="empty-state">
      <div class="empty-state__icon">${m.icon}</div>
      <div class="empty-state__title">${esc(m.title)}</div>
      <div class="empty-state__msg">${esc(m.msg)}</div>
      ${actionsHtml}
      ${suggestedHtml}
      ${m.form ? `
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
    const box = $("rmSearchKeywordInput");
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
    btnDetails.textContent = isWatching ? "★" : "☆";
    btnDetails.title = isWatching ? "Remove from watchlist" : "Add to watchlist";
    btnDetails.classList.toggle("watchlist-btn--active", isWatching);
  }

  const btnExpand = $("btnWatchlistExpand");
  if (btnExpand) {
    btnExpand.textContent = isWatching ? "★" : "☆";
    btnExpand.title = isWatching ? "Remove from watchlist" : "Add to watchlist";
    btnExpand.classList.toggle("watchlist-btn--active", isWatching);
  }
}

function updateFitColumnVisibility() {
  const on = fitActive();
  const btn = $("btnSortFit");
  if (btn) btn.classList.toggle("active", on && state.sort === "fit_deep_desc");

  if (tableHeaderIsReact()) { drawTableHeader(null, on); return; }
  const thFit = $("thFit");
  if (thFit) {
    const arrow = !on ? " ↕" : state.sort === "fit_deep_desc" ? " ↓" : state.sort === "fit_deep_asc" ? " ↑" : " ↕";
    const label = thFit.querySelector(".fit-sort-label");
    if (label) {
      label.textContent = `${t("th_ai_fit")}${arrow}`;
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
    if ($("rmValueMax")) $("rmValueMax").value = "";
    state.valueMax = null;
  }
  if (keys.includes("value")) {
    ["rmValueMin", "rmValueMax"].forEach((id) => { if ($(id)) $(id).value = ""; });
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
  const m = possibleDuplicatesModel(list);
  if (!window.TFDraw || !window.TFDraw("searchDups", el, m)) el.innerHTML = possibleDuplicatesHtml(m);
  el.open = wasOpen;
  el.classList.remove("hidden");
}

// The possible duplicates as data: { items: [{ title, url, meta, twin: { title, portal, why } }] }
function possibleDuplicatesModel(list) {
  return { items: list.map((r) => {
    const twin = r.maybe_same_as || {};
    return {
      title: String(r.title), url: String(r.detail_url || r.url || ""),
      meta: `· ${SOURCES_LABEL[r.source] || r.source_label || r.source || ""}`
        + `${r.contracting_authority ? " · " + r.contracting_authority : ""}${r.submission_deadline ? " · closes " + String(r.submission_deadline) : ""}`,
      twin: { title: String(twin.title || ""), portal: String(SOURCES_LABEL[twin.source] || twin.source_label || twin.source || "another portal"), why: String(twin.why || "") },
    };
  }) };
}

function possibleDuplicatesHtml(m) {
  const list = m.items;
  return `<summary>${list.length} possible duplicate${list.length === 1 ? "" : "s"} on other portals (not counted in the results)</summary>`
    + `<ul>${list.map((r) => {
      const title = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title);
      return `<li>${title} <span class="possible-dups__meta">${esc(r.meta)}</span>`
        + `<div class="possible-dups__why">Maybe the same as “${esc(r.twin.title)}” on ${esc(r.twin.portal)}: ${esc(r.twin.why)}</div></li>`;
    }).join("")}</ul>`;
}
