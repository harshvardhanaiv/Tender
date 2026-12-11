// Bid / no-bid advice from the bid pipeline (fix plan M16) plus the procurement stages already passed (G6/R10).
function bidDecisionCardHtml(d, stages) {
  const passed = Array.isArray(stages) ? stages : [];
  if (!d && !passed.length) return "";
  const verdict = d ? String(d.verdict || "") : "";
  const tone = verdict === "No-bid" ? ["#fecaca", "#fef2f2", "#991b1b", "⛔"]
    : verdict === "Bid with partner" ? ["#fde68a", "#fffbeb", "#92400e", "🤝"]
    : verdict === "Bid" ? ["#bbf7d0", "#f0fdf4", "#166534", "✅"] : ["#e5e7eb", "#f9fafb", "#374151", "📅"];
  const fit = d && d.fit_score != null ? ` · fit ${Number(d.fit_score)}/100 on the evidence` : "";
  const SV = typeof window !== "undefined" && window.ScoringView && d && d.fit_score != null ? window.ScoringView : null;
  const list = (title, items) => items.length
    ? `<div style="margin-top:8px"><strong style="font-size:12px">${esc(title)}</strong><ul class="placeholder-warning-list" style="margin-top:4px">${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></div>` : "";
  const mand = d && Array.isArray(d.mandatory) ? d.mandatory.filter(m => m.status !== "met").map(m => `${m.requirement}: ${m.status}${m.note ? " (" + m.note + ")" : ""}`) : [];
  const crit = d && Array.isArray(d.criteria) ? d.criteria.map(c => `${c.criterion}${c.weight ? " (" + c.weight + "%)" : ""}: ${c.rating}${c.evidence ? " - " + c.evidence : ""}`) : [];
  const gaps = d && Array.isArray(d.capability_gaps) ? d.capability_gaps : [];
  // The verdict, why, the top gaps and passed stages stay in view; the full assessment folds away.
  const more = [
    list("More gaps", gaps.slice(3)),
    list("Work a partner would cover", d && Array.isArray(d.partner_for) ? d.partner_for : []),
    list("Mandatory requirements not evidenced", mand),
    list("How each criterion was rated", crit),
  ].join("");
  return `
    <div class="placeholder-warning-card" style="border-color:${tone[0]};background:${tone[1]}">
      <h4 class="placeholder-warning-title" style="color:${tone[2]};display:flex;align-items:center;gap:8px;flex-wrap:wrap">${tone[3]} ${verdict ? `Advice: ${esc(verdict)}${SV ? " " + SV.badge(d) : esc(fit)}` : "Stages already passed"}</h4>
      ${d && d.summary ? `<p style="margin:4px 0 0;font-size:13px">${esc(d.summary)}</p>` : ""}
      ${SV && verdict && verdict !== "Bid" ? list("Why", SV.reasons(d)) : ""}
      ${d && Array.isArray(d.adjusted_because) && d.adjusted_because.length ? `<p style="margin:4px 0 0;font-size:12px;opacity:.8">Changed to this verdict because: ${esc(d.adjusted_because.join("; "))}.</p>` : ""}
      ${list("What your company data doesn't show", gaps.slice(0, 3))}
      ${list("Stages already passed", passed.map(s => s.detail))}
      ${more ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;font-weight:600">Full assessment</summary>${more}</details>` : ""}
      ${verdict && verdict !== "Bid" ? `<p style="margin:8px 0 0;font-size:12px">The draft below was still written: gaps are marked [NEEDS INPUT] or [CONFIRM], never filled in.</p>` : ""}
    </div>`;
}

// The top of the Tender details panel: what the notice is called, who is buying, when it ends and how well it fits (Re-test 8 UI refresh).
function detailsHeroHtml(row) {
  const title = String((row && row.title) || "").trim();
  if (!title) return "";
  const auth = String((row && row.contracting_authority) || "").trim();
  const chip = String((row && (row.source_label || statusLabel(row))) || "").trim();
  let timing;
  if (isAwardNotice(row)) timing = "Awarded";
  else if (isClosedTender(row)) timing = "Closed";
  else {
    const dl = (row && row.newer_deadline_elsewhere && row.newer_deadline_elsewhere.date) || (row && row.submission_deadline) || "";
    timing = dl && !/:\s*$/.test(String(dl)) ? "Ends " + noticeDate(dl) : "No deadline";
    // N5: with a clock time, say whether the zone is known (from a draft's buyer documents) or not stated by the notice.
    const zone = recalledDeadlineZone(row);
    if (zone && !(row && (row.deadline_source === "documents" || row.deadline_source === "user"))) timing = "Ends " + zone;
    else if (/\d{1,2}:\d{2}/.test(String(dl))) timing += " (time zone not stated in the notice)";
  }
  // The quick score only counts keyword overlap with the profile, so it is labelled as such: "Strong fit · 96" on a
  // print tender for a data company read as capability advice (fix plan M16). The AI fit check keeps the "fit" words.
  let fit = "Not scored";
  if (fitActive()) {
    const deep = (state.fitCache[rowKey(row)] || {}).deep;
    const q = getQuickFit(row);
    if (deep) fit = (deep.band === "strong" ? "Strong fit" : deep.band === "possible" ? "Possible fit" : "Weak fit") + " · " + deep.score;
    else if (q) fit = "Keyword match · " + q.score;
  }
  // A1: the same tender on another portal, and a later deadline there.
  const linked = Array.isArray(row && row.linked_notices) ? row.linked_notices : [];
  const newer = row && row.newer_deadline_elsewhere;
  const linkedHtml = linked.length ? `<div class="td-hero__auth" style="font-size:12px">${newer
      ? `⚠️ Deadline on ${esc(newer.source_label)}: ${esc(newer.date)} (later than this notice). `
      : ""}Also listed on ${linked.map(l => l.url
        ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.source_label || l.source)}</a>`
        : esc(l.source_label || l.source)).join(", ")}.</div>` : "";
  return `<div class="td-hero">
    ${chip ? `<span class="td-hero__chip">${esc(chip)}</span>` : ""}
    <h3 class="td-hero__title">${esc(title)}</h3>
    ${auth && auth !== "Not available" ? `<div class="td-hero__auth">${esc(displayName(auth))}</div>` : ""}
    ${linkedHtml}
    <div class="td-hero__cards">
      <div class="td-hero__card"><small>TIMING</small><b>${esc(timing)}</b>${isCustomTender(row) && !isAwardNotice(row)
        ? `<button type="button" class="td-hero__edit" data-edit-deadline title="Correct the deadline of this tender: the date you enter is used everywhere from now on">Change deadline</button>` : ""}</div>
      <div class="td-hero__card"><small>FIT</small><b>${esc(fit)}</b></div>
    </div>
  </div>`;
}

function fitPanelHtml(row) {
  if (!fitActive()) {
    return `
      <div class="fit-panel fit-panel--no-profile" id="fitPanel">
        <div class="fit-panel__no-profile-msg">
          <span class="fit-panel__no-profile-icon">💡</span>
          <span><strong>Select a company profile</strong> to see how well this tender fits your business capabilities.</span>
        </div>
      </div>`;
  }

  const key = rowKey(row);
  const quick = getQuickFit(row);
  const cached = state.fitCache[key];
  const deep = cached?.deep || null;

  const quickVal = quick ? quick.score : "—";
  const quickBand = quick ? quick.band : "weak";

  let leftHtml = "";
  let bannerHtml = "";

  if (deep) {
    const deepBand = deep.band;
    const deepLabel = deepBand === "strong" ? "Strong fit" : deepBand === "possible" ? "Possible fit" : "Weak fit";
    leftHtml = `
      <div class="fit-card fit-card--deep fit-card--${deepBand}">
        <div class="fit-card__score-block">
          <div class="fit-card__score-row">
            <span class="fit-card__num">${deep.score}</span>
            <span class="fit-card__den">/100</span>
          </div>
          <div class="fit-card__band-label">${deepLabel}</div>
        </div>
        <div class="fit-card__info-block">
          <div class="fit-card__title">★ AI deep score</div>
          <div class="fit-card__desc">Full spec analysis · 1 credit used</div>
        </div>
      </div>`;

    if (quick && quick.score >= 50 && deep.score < 50) {
      const gapsText = deep.gaps && deep.gaps.length > 0
        ? deep.gaps.slice(0, 2).map(g => g.toLowerCase()).join(" and ")
        : "location mismatch and requirement gaps";
      bannerHtml = `
        <div class="fit-explain-banner fit-explain-banner--warning">
          <span class="fit-explain-banner__icon">⚠️</span>
          <span class="fit-explain-banner__text">Quick score was high because keywords matched, but the AI deep score found critical gaps — ${esc(gapsText)}. The AI deep score is more reliable.</span>
        </div>`;
    } else {
      bannerHtml = `
        <div class="fit-explain-banner fit-explain-banner--info">
          <span class="fit-explain-banner__icon">💡</span>
          <span class="fit-explain-banner__text">The AI deep score performs a full-specification analysis and is more reliable than the quick keyword estimate.</span>
        </div>`;
    }
  } else if (state.fitLoading && state.fitLoading[key]) {
    leftHtml = `
      <div class="fit-card fit-card--deep fit-card--loading">
        <div class="fit-card__score-block">
          <div class="fit-card__spinner"></div>
        </div>
        <div class="fit-card__info-block">
          <div class="fit-card__title" id="fitDeepLoading">✨ Calculating AI deep score…</div>
          <div class="fit-card__desc">Using advanced LLM analysis · 1 credit</div>
        </div>
      </div>`;
  } else if (isClosedTender(row)) {
    // A bid is not possible on a closed or awarded notice, so the paid score is not offered.
    leftHtml = `
      <div class="fit-card fit-card--deep">
        <div class="fit-card__info-block">
          <div class="fit-card__title">AI deep score</div>
          <div class="fit-card__desc">Not available: this notice is closed or awarded · no credit used</div>
        </div>
      </div>`;
  } else {
    // Opening a tender must not spend a credit: the paid score runs only when the user asks for it.
    leftHtml = `
      <div class="fit-card fit-card--deep">
        <div class="fit-card__info-block">
          <div class="fit-card__title">AI deep score</div>
          <button type="button" class="btn btn-sm" data-run-deep-fit="1">Run AI deep score · 1 credit</button>
        </div>
      </div>`;
  }

  const rightHtml = `
    <div class="fit-card fit-card--quick fit-card--${quickBand}">
      <div class="fit-card__score-block">
        <div class="fit-card__score-row">
          <span class="fit-card__num">${quickVal}</span>
        </div>
        <div class="fit-card__band-label">Quick fit</div>
      </div>
      <div class="fit-card__info-block">
        <div class="fit-card__title">Keyword match</div>
        <div class="fit-card__desc">Fast estimate · no credit</div>
      </div>
    </div>`;

  const goodItems = deep ? (deep.reasons || []).map((r) => `<li class="fit-reason fit-reason--good">${esc(r)}</li>`).join("") : "";
  // Each suggestion pairs with the gap at the same index (the AI prompt generates
  // them in matching order) — shown right under that gap instead of in a separate
  // section, so the fix is immediately next to the problem it addresses.
  const gaps = deep ? (deep.gaps || []) : [];
  const suggestions = deep ? (deep.suggestions || []) : [];
  const advisoryItems = gaps.map((g, i) => {
    const suggestion = suggestions[i]
      ? `<li class="fit-reason fit-reason--suggestion fit-reason--nested">${esc(suggestions[i])}</li>`
      : "";
    return `<li class="fit-reason fit-reason--gap">${esc(g)}</li>${suggestion}`;
  }).join("");

  return `
    <div class="fit-panel-opt-c" id="fitPanel">
      <div class="fit-cards-row">
        ${leftHtml}
        <div class="fit-cards-separator"></div>
        ${rightHtml}
      </div>
      ${bannerHtml}
      ${goodItems ? `<div class="fit-panel__section"><div class="fit-panel__section-title">Strengths</div><ul class="fit-panel__list">${goodItems}</ul></div>` : ""}
      ${advisoryItems ? `<div class="fit-panel__section"><div class="fit-panel__section-title">Advisory</div><ul class="fit-panel__list">${advisoryItems}</ul></div>` : ""}
    </div>`;
}

async function loadDeepFit(row, detail) {
  if (!fitActive()) return;
  const key = rowKey(row);
  // Already have a deep score for this tender+profile in memory
  if (state.fitCache[key]?.deep) {
    refreshFitPanel(row);
    return;
  }
  state.fitLoading = { ...(state.fitLoading || {}), [key]: true };
  if (state.activeKey === key) refreshFitPanel(row);
  try {
    const res = await fetch("/api/fit-score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: row.source || "etenders_ie",
        resource_id: String(row.resource_id || ""),
        profile_id: state.activeProfileId,
        tender: {
          title: row.title || "",
          contracting_authority: row.contracting_authority || "",
          value: row.estimated_value_eur || row.estimated_value || "",
          procedure: row.procedure || "",
          status: row.status || "",
          submission_deadline: row.submission_deadline || "",
          description: (detail && detail.description) || row.description || "",
        },
      }),
    });
    if (!res.ok) {
      const l = $("fitDeepLoading");
      if (l) l.textContent = "AI deep score unavailable — showing quick estimate.";
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      const l = $("fitDeepLoading");
      if (l) l.textContent = "AI deep score unavailable — showing quick estimate.";
      return;
    }
    refreshCredits();
    const deep = {
      score: data.score,
      band: data.band,
      reasons: data.reasons || [],
      gaps: data.gaps || [],
      suggestions: data.suggestions || [],
      summary: data.summary || "",
      tier: "deep",
    };
    state.fitCache[key] = { ...(state.fitCache[key] || {}), deep };
    // Only refresh the panel if this tender is still the active one
    if (state.activeKey === key) refreshFitPanel(row);
    renderRows();
  } catch {
    const loaders = document.querySelectorAll("#fitDeepLoading");
    loaders.forEach(l => {
      l.textContent = "AI deep score unavailable — showing quick estimate.";
    });
  } finally {
    state.fitLoading = { ...(state.fitLoading || {}), [key]: false };
  }
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest && e.target.closest("[data-run-deep-fit]");
  if (!btn || !window._detailRow) return;
  loadDeepFit(window._detailRow, window._detailData || null);
});

function refreshFitPanel(row) {
  const panels = document.querySelectorAll("#fitPanel");
  if (!panels.length) return;
  panels.forEach(panel => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = fitPanelHtml(row);
    const fresh = wrapper.firstElementChild;
    if (fresh) panel.replaceWith(fresh);
  });
}

function isSourcePortalError(t) {
  if (!t) return false;
  if (t.is_error_page === true || t.is_bad_page === true) return true;
  const title = String(t.title || "").toLowerCase().trim();
  const desc = String(t.description || "").toLowerCase().trim();
  
  const errorPatterns = [
    "bad page parameters",
    "bad page",
    "log-in bad page",
    "page you requested has not been supplied",
    "page not found",
    "404 not found",
    "500 internal server error",
    "service unavailable",
    "access denied",
    "the page you requested has not been supplied with the correct parameters"
  ];

  return errorPatterns.some(p => title.includes(p) || desc.includes(p));
}

function renderPortalErrorBannerHtml(merged, row) {
  const portalName = merged.source_label || row?.source_label || merged.source || "Source Portal Website";
  const detailUrl = merged.detail_url || merged.tender_url || merged.url || row?.detail_url || row?.tender_url || row?.url || "";
  const rawTitle = merged.title || row?.title || "Bad Page parameters";
  const cleanTitle = rawTitle.replace(/[\r\n\t]+/g, ' ').trim();

  return `
    <div class="portal-error-banner" role="alert">
      <div class="portal-error-banner__header">
        <span class="portal-error-banner__icon">🌐 ⚠️</span>
        <div>
          <div class="portal-error-banner__title">Source Portal Website Error</div>
          <div class="portal-error-banner__subtitle">
            The original portal site (<strong>${esc(portalName)}</strong>) returned an error page when fetching this tender notice.
          </div>
        </div>
      </div>
      <div class="portal-error-banner__body">
        <p><strong>Please Note:</strong> This issue is on the official external website (<em>${esc(portalName)}</em>), <u>not inside TenderFlow</u>.</p>
        <p><strong>Portal Response:</strong> "${esc(cleanTitle)}"</p>
      </div>
      ${detailUrl ? `
        <div class="portal-error-banner__url-box">
          <div class="portal-error-banner__url-label">Direct Notice Web Page URL:</div>
          <div class="portal-error-banner__url-row">
            <a href="${esc(detailUrl)}" target="_blank" rel="noreferrer" class="btn btn--portal-link">
              🔗 Open Original Portal Page ↗
            </a>
          </div>
          <div class="portal-error-banner__url-text">${esc(detailUrl)}</div>
        </div>
      ` : `
        <div class="portal-error-banner__no-url" style="font-size:12px;color:#991b1b;font-style:italic;">No direct portal link was provided by the source feed.</div>
      `}
    </div>
  `;
}

function renderSnippetDetails(row) {
  const isError = isSourcePortalError(row);
  let html = "";
  if (isError) {
    html += renderPortalErrorBannerHtml(row, row);
  }
  const desc = row.description || "No description available.";
  html += `<div class="kv">`;
  html += `<div class="item"><div class="k">Source</div><div class="v">${esc(row.source_label || "")}</div></div>`;
  const snippetPlace = typeof placeLabel === "function" ? placeLabel(row) : "";
  html += `<div class="item"><div class="k">Location</div><div class="v">${snippetPlace ? esc(snippetPlace) : "Not stated in the notice"}</div></div>`;
  const snippetAuth = (row.contracting_authority || "").trim();
  if (snippetAuth && snippetAuth !== "Not available") {
    html += `
      <div class="item">
        <div class="k">Contracting Authority</div>
        <div class="v" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:600;">${esc(snippetAuth)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" onclick="window.openBuyerProfileDrawer('${esc(snippetAuth)}')" title="View Buyer Profile & Win History">
            🏛️ View Buyer Profile
          </button>
        </div>
      </div>
    `;
  }
  const snippetSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
  if (snippetSup && snippetSup !== "Not available") {
    html += `
      <div class="item">
        <div class="k">Awarded Supplier</div>
        <div class="v" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="color:#d97706; font-weight:700;">🏆 ${esc(snippetSup)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" onclick="window.openSupplierIntelligenceModal('${esc(snippetSup)}')" title="View Supplier Intelligence & BD Playbook">
            🏆 View Supplier Playbook
          </button>
        </div>
      </div>
    `;
  } else if (snippetAuth && snippetAuth !== "Not available") {
    html += `
      <div class="item">
        <div class="k">Supplier Intelligence</div>
        <div class="v">
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" onclick="window.openSupplierIntelligenceForTender('${esc(snippetAuth)}', '${esc(row.title || '')}', true)" title="Search suppliers who win with ${esc(snippetAuth)}">
            🏆 Search Competitors & Suppliers in this Domain
          </button>
        </div>
      </div>
    `;
  }
  if (row._match_reason) {
    html += `<div class="item"><div class="k">Search Match</div><div class="v"><span class="matched-field-badge" style="margin-left:0;">Matched: ${esc(row._match_reason)}</span></div></div>`;
  }
  if (isError) {
    const detailUrl = row.detail_url || row.tender_url || "";
    html += `<div class="item"><div class="k">Description</div><div class="v"><span class="portal-error-text-summary">⚠️ Original notice page returned error parameters. ${detailUrl ? `<a href="${esc(detailUrl)}" target="_blank" rel="noreferrer">Open on ${esc(row.source_label || "Source Site")} ↗</a>` : ""}</span></div></div>`;
  } else {
    html += `<div class="item"><div class="k">Description</div><div class="v">${esc(desc)}</div></div>`;
  }
  if (row.detail_url) {
    html += `<div class="item"><div class="k">Notice</div><div class="v"><a href="${esc(row.detail_url)}" target="_blank" rel="noreferrer">Open official tender notice ↗</a></div></div>`;
  }
  html += `</div>`;
  return html;
}

function renderDetailsHtml(d, row) {
  const keys = [
    ["supplier_name", "Awarded Supplier"],
    ["awarded_supplier", "Awarded Supplier"],
    ["contracting_authority", "Contracting Authority"],
    ["description", "Description"],
    ["estimated_value_eur", "Estimated Value"],
    ["cpv_codes", "CPV Codes"],
    ["procedure", "Procedure Type"],
    ["procurement_type", "Procurement Type"],
    ["contract_duration_in_months_or_years_including_any_options_and_renewals", "Contract Duration"],
    ["end_of_clarification_period", "Clarification period end"],
    ["allow_suppliers_to_make_an_online_expression_of_interest", "Online expression of interest"],
    ["contract_awarded_in_lots", "Contract awarded in lots"],
    ["eu_funding", "EU funding"],
    ["date_of_publication_invitation", "Publication / invitation date"],
    ["ted_links_for_published_notices", "TED notice links"],
    ["detail_url", "Tender URL"],
  ];

  const linkify = (v) => {
    const s = String(v ?? "").trim();
    if (!s) return "";
    if (s.startsWith("http://") || s.startsWith("https://")) {
      return `<a href="${esc(s)}" target="_blank" rel="noreferrer">${esc(s)}</a>`;
    }
    return esc(s);
  };

  // Merge list-row data so fields scraped at list time (e.g. Bravo portals) are visible
  // even when the detail API doesn't re-fetch them.
  const merged = { ...row, ...d };
  const isError = isSourcePortalError(merged);
  // some notices give the procedure ("Restricted procedure") as the procurement type: it is listed once, as the procedure
  if (/procedure/i.test(merged.procurement_type || "")) {
    merged.procedure = merged.procurement_type;
    merged.procurement_type = "";
  }

  let html = "";
  if (isError) {
    html += renderPortalErrorBannerHtml(merged, row);
  }

  html += `<div class="kv">`;
  if (row?.source_label) {
    html += `<div class="item"><div class="k">Source</div><div class="v">${esc(row.source_label)}</div></div>`;
  }

  // Days-left badge at the top of the detail panel
  const daysHtml = formatDaysLeft(row);
  const rawDeadline = row.submission_deadline || merged.submission_deadline || "";
  html += `<div class="item"><div class="k">Days Left</div><div class="v">${daysHtml}${rawDeadline ? `<span class="detail-deadline-raw"> — ${esc(noticeDate(rawDeadline))}</span>` : ""}</div></div>`;

  const place = typeof placeLabel === "function" ? placeLabel(merged) || placeLabel(row) : "";
  html += `<div class="item"><div class="k">Location</div><div class="v"${merged.location ? ` title="${esc(merged.location)}"` : ""}>${place ? esc(place) : "Not stated in the notice"}</div></div>`;

  let nonEmpty = 0;
  const shownLabelValues = new Set();   // supplier_name and awarded_supplier hold the same name: list it once (re-test T7)
  for (const [k, label] of keys) {
    const v = merged[k] ?? "";
    const vs = String(v).trim();
    if (!vs) continue;   // skip blank rows entirely
    const dupKey = `${label}|${vs.toLowerCase().replace(/\s+/g, " ")}`;
    if (shownLabelValues.has(dupKey)) continue;
    shownLabelValues.add(dupKey);
    nonEmpty += 1;
    let rendered;
    if (k === "description" && isError) {
      const detailUrl = merged.detail_url || merged.tender_url || row?.detail_url || row?.tender_url || "";
      rendered = `
        <div class="portal-error-text-summary">
          ⚠️ <strong>Original Portal Error:</strong> The source website returned error page parameters. 
          ${detailUrl ? `<a href="${esc(detailUrl)}" target="_blank" rel="noreferrer" style="margin-left:4px;font-weight:600;">View on ${esc(merged.source_label || "Source Site")} ↗</a>` : ""}
        </div>
        <details class="portal-error-raw-toggle" style="margin-top:6px;">
          <summary style="cursor:pointer;font-size:12px;color:var(--muted);">View raw scraped page response</summary>
          <div style="margin-top:6px;font-size:11.5px;max-height:120px;overflow-y:auto;background:var(--bg-muted);padding:8px;border-radius:4px;white-space:pre-wrap;color:var(--text-muted);">${esc(vs)}</div>
        </details>
      `;
    } else if (k === "estimated_value_eur") {
      // say whether VAT is in it, and when the results list showed the figure with VAT, give both (re-test E1)
      rendered = esc(formatValue(vs, row?.source)) + (valueVatNoteHtml(merged.value_vat)
        || (/\d/.test(vs) ? ' <span class="value-vat" title="The notice does not say whether VAT is included">VAT not stated</span>' : ""));
      const listed = row && row.value_vat === "incl" && merged.value_vat === "excl" ? (row.estimated_value_eur || "") : "";
      const gross = merged.value_incl_vat || listed;
      if (gross && typeof parseValueNum === "function" && parseValueNum({ estimated_value_eur: gross }) !== parseValueNum({ estimated_value_eur: vs })) {
        rendered += `<div class="value-vat-alt">${esc(formatValue(gross, row?.source))} including VAT${listed && !merged.value_incl_vat ? " (the figure in the results list)" : ""}</div>`;
      }
    } else if (k === "date_of_publication_invitation" || k === "submission_deadline" || k === "end_of_clarification_period") {
      rendered = esc(noticeDate(vs));
    } else if (k === "contract_duration_in_months_or_years_including_any_options_and_renewals") {
      rendered = esc(vs.replace(/\d{4}-\d{2}-\d{2}/g, (day) => noticeDate(day)));
    } else if (k === "contracting_authority") {
      rendered = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:600;">${esc(vs)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" onclick="window.openBuyerProfileDrawer('${esc(vs)}')" title="View Buyer Profile & Win History">
            🏛️ View Buyer Profile
          </button>
        </div>
      `;
    } else if (k === "supplier_name" || k === "awarded_supplier") {
      rendered = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:700; color:#d97706;">🏆 ${esc(vs)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" onclick="window.openSupplierIntelligenceModal('${esc(vs)}')" title="View Supplier Intelligence & BD Playbook">
            🏆 View Supplier Playbook
          </button>
        </div>
      `;
    } else {
      rendered = linkify(v);
    }
    html += `<div class="item"><div class="k">${esc(label)}</div><div class="v">${rendered}</div></div>`;
  }

  if (nonEmpty === 0) {
    // If specific structured fields are missing, render fallback notice summary
    const titleVal = merged.title || row?.title || "Tender Opportunity";
    const sourceLabel = merged.source_label || row?.source_label || merged.source || "Public Portal";
    const detailUrl = merged.detail_url || row?.detail_url || "";
    html += `<div class="item"><div class="k">Notice Title</div><div class="v">${esc(titleVal)}</div></div>`;
    html += `<div class="item"><div class="k">Portal</div><div class="v">${esc(sourceLabel)}</div></div>`;
    if (detailUrl) {
      html += `<div class="item"><div class="k">Official Notice</div><div class="v"><a href="${esc(detailUrl)}" target="_blank" rel="noreferrer">Open official tender notice ↗</a></div></div>`;
    }
    html += `<div class="item"><div class="k">Status</div><div class="v">Open Opportunity</div></div>`;
  }

  html += `</div>`;
  return html;
}

