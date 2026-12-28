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
// Drawn from detailsHeroModel(row) by detailsHeroViewHtml() and by React (frontend/src/screens/TenderDetails.tsx).
function detailsHeroHtml(row) {
  const m = detailsHeroModel(row);
  return m ? detailsHeroViewHtml(m) : "";
}

function detailsHeroModel(row) {
  const title = String((row && row.title) || "").trim();
  if (!title) return null;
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
  // The keyword match only counts shared words, so it says so: "Strong fit · 96" on a print tender for a data company read
  // as capability advice (fix plan M16). The AI fit check takes its place as soon as there is one (S1).
  let fit = "Not scored";
  if (fitActive()) {
    const deep = aiFitOf(rowKey(row));
    const q = getQuickFit(row);
    if (deep) fit = fitWord(deep.band) + " · " + deep.score;
    else if (q) fit = "Keyword match (rough guide) · " + q.score;
  }
  // A1: the same tender on another portal, and a later deadline there.
  const linked = Array.isArray(row && row.linked_notices) ? row.linked_notices : [];
  const newer = row && row.newer_deadline_elsewhere;
  return {
    chip, title,
    auth: auth && auth !== "Not available" ? String(displayName(auth) ?? "") : null,
    linked: linked.length ? {
      newer: newer ? { label: String(newer.source_label ?? ""), date: String(newer.date ?? "") } : null,
      items: linked.map(l => ({ url: l.url ? String(l.url) : "", label: String((l.source_label || l.source) ?? "") })),
    } : null,
    timing, editDeadline: isCustomTender(row) && !isAwardNotice(row), fit,
  };
}

function detailsHeroViewHtml(m) {
  const linkedHtml = m.linked ? `<div class="td-hero__auth" style="font-size:12px">${m.linked.newer
      ? `⚠️ Deadline on ${esc(m.linked.newer.label)}: ${esc(m.linked.newer.date)} (later than this notice). `
      : ""}Also listed on ${m.linked.items.map(l => l.url
        ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`
        : esc(l.label)).join(", ")}.</div>` : "";
  return `<div class="td-hero">
    ${m.chip ? `<span class="td-hero__chip">${esc(m.chip)}</span>` : ""}
    <h3 class="td-hero__title">${esc(m.title)}</h3>
    ${m.auth != null ? `<div class="td-hero__auth">${esc(m.auth)}</div>` : ""}
    ${linkedHtml}
    <div class="td-hero__cards">
      <div class="td-hero__card"><small>TIMING</small><b>${esc(m.timing)}</b>${m.editDeadline
        ? `<button type="button" class="td-hero__edit" data-edit-deadline title="Correct the deadline of this tender: the date you enter is used everywhere from now on">Change deadline</button>` : ""}</div>
      <div class="td-hero__card"><small>FIT</small><b>${esc(m.fit)}</b></div>
    </div>
  </div>`;
}

function fitPanelHtml(row) {
  return fitPanelViewHtml(fitPanelModel(row));
}

// What the fit panel shows: drawn by fitPanelViewHtml() and by React (TenderDetails.tsx)
function fitPanelModel(row) {
  if (!fitActive()) return { off: true };

  const key = rowKey(row);
  const quick = getQuickFit(row);
  const deep = aiFitOf(key);

  const m = {
    off: false,
    quick: { score: String(quick ? quick.score : "—"), band: String(quick ? quick.band : "weak") },
    left: "offer", deep: null, banner: null, good: [], advisory: [],
  };
  if (deep) {
    const deepBand = deep.band;
    m.left = "deep";
    m.deep = { score: String(deep.score), band: String(deepBand), label: fitWord(deepBand),
      title: deep.basis === "bid" ? "★ AI bid check" : "★ AI fit check",
      desc: deep.basis === "bid" ? "Your evidence for each thing the buyer asks for" : null,
      note: deep.basis === "bid" ? fitReplacedText(deep.score, deep.was) : "" };
    m.quick = null;   // one score: the AI check replaces the keyword match
    if (quick && quick.score >= 50 && deep.score < 50) {
      const gapsText = deep.gaps && deep.gaps.length > 0
        ? deep.gaps.slice(0, 2).map(g => g.toLowerCase()).join(" and ")
        : "location mismatch and requirement gaps";
      m.banner = { warning: true, gaps: gapsText };
    }
  } else if (state.fitLoading && state.fitLoading[key]) {
    m.left = "loading";
  } else if (isClosedTender(row)) {
    // A bid is not possible on a closed or awarded notice, so the paid score is not offered.
    m.left = "closed";
  }
  // Opening a tender must not spend a credit: the paid score runs only when the user asks for it ("offer").

  m.good = deep ? (deep.reasons || []).map((r) => String(r ?? "")) : [];
  // Each suggestion pairs with the gap at the same index (the AI prompt generates
  // them in matching order) — shown right under that gap instead of in a separate
  // section, so the fix is immediately next to the problem it addresses.
  const gaps = deep ? (deep.gaps || []) : [];
  const suggestions = deep ? (deep.suggestions || []) : [];
  m.advisory = gaps.map((g, i) => ({ gap: String(g ?? ""), suggestion: suggestions[i] ? String(suggestions[i]) : null }));
  return m;
}

function fitPanelViewHtml(m) {
  if (m.off) {
    return `
      <div class="fit-panel fit-panel--no-profile" id="fitPanel">
        <div class="fit-panel__no-profile-msg">
          <span class="fit-panel__no-profile-icon">💡</span>
          <span><strong>Select a company profile</strong> to see how well this tender fits your business capabilities.</span>
        </div>
      </div>`;
  }

  let leftHtml = "";
  let bannerHtml = "";

  if (m.left === "deep") {
    leftHtml = `
      <div class="fit-card fit-card--deep fit-card--${esc(m.deep.band)}">
        <div class="fit-card__score-block">
          <div class="fit-card__score-row">
            <span class="fit-card__num">${esc(m.deep.score)}</span>
            <span class="fit-card__den">/100</span>
          </div>
          <div class="fit-card__band-label">${m.deep.label}</div>
        </div>
        <div class="fit-card__info-block">
          <div class="fit-card__title">${esc(m.deep.title)}</div>
          <div class="fit-card__desc">${m.deep.desc ? esc(m.deep.desc) : `Read against your company profile · ${typeof creditCostText === "function" && creditCostText("fit_score") ? creditCostText("fit_score") : "1 credit"} used`}</div>${m.deep.note ? `<div class="fit-card__desc">${esc(m.deep.note)}</div>` : ""}
        </div>
      </div>`;

    if (m.banner && m.banner.warning) {
      bannerHtml = `
        <div class="fit-explain-banner fit-explain-banner--warning">
          <span class="fit-explain-banner__icon">⚠️</span>
          <span class="fit-explain-banner__text">The keyword match was higher because the words matched, but the AI check found gaps — ${esc(m.banner.gaps)}.</span>
        </div>`;
    }
  } else if (m.left === "loading") {
    leftHtml = `
      <div class="fit-card fit-card--deep fit-card--loading">
        <div class="fit-card__score-block">
          <div class="fit-card__spinner"></div>
        </div>
        <div class="fit-card__info-block">
          <div class="fit-card__title" id="fitDeepLoading">✨ Checking the fit with AI…</div>
          <div class="fit-card__desc">Reading the notice against your company profile · ${typeof creditCostText === "function" && creditCostText("fit_score") ? creditCostText("fit_score") : "1 credit"}</div>
        </div>
      </div>`;
  } else if (m.left === "closed") {
    leftHtml = `
      <div class="fit-card fit-card--deep">
        <div class="fit-card__info-block">
          <div class="fit-card__title">AI fit check</div>
          <div class="fit-card__desc">Not available: this notice is closed or awarded · no credit used</div>
        </div>
      </div>`;
  } else {
    leftHtml = `
      <div class="fit-card fit-card--deep">
        <div class="fit-card__info-block">
          <div class="fit-card__title">AI fit check</div>
          <button type="button" class="btn btn-sm" data-run-deep-fit="1">Run AI fit check · ${typeof creditCostText === "function" && creditCostText("fit_score") ? creditCostText("fit_score") : "1 credit"}</button>
        </div>
      </div>`;
  }

  const rightHtml = !m.quick ? "" : `
        <div class="fit-cards-separator"></div>
    <div class="fit-card fit-card--quick fit-card--${esc(m.quick.band)}">
      <div class="fit-card__score-block">
        <div class="fit-card__score-row">
          <span class="fit-card__num">${esc(m.quick.score)}</span>
        </div>
        <div class="fit-card__band-label">Rough guide</div>
      </div>
      <div class="fit-card__info-block">
        <div class="fit-card__title">Keyword match</div>
        <div class="fit-card__desc">Counts the words you share · no credit</div>
      </div>
    </div>`;

  const goodItems = m.good.map((r) => `<li class="fit-reason fit-reason--good">${esc(r)}</li>`).join("");
  const advisoryItems = m.advisory.map((a) => {
    const suggestion = a.suggestion != null
      ? `<li class="fit-reason fit-reason--suggestion fit-reason--nested">${esc(a.suggestion)}</li>`
      : "";
    return `<li class="fit-reason fit-reason--gap">${esc(a.gap)}</li>${suggestion}`;
  }).join("");

  return `
    <div class="fit-panel-opt-c" id="fitPanel">
      <div class="fit-cards-row">
        ${leftHtml}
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
  if (aiFitOf(key)) {
    refreshFitPanel(row);
    return;
  }
  state.fitLoading = { ...(state.fitLoading || {}), [key]: true };
  if (state.activeKey === key) refreshFitPanel(row);
  const askedFor = state.activeProfileId;   // the company may be changed while the answer is on its way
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
      if (l) l.textContent = "The AI fit check did not work. The keyword match is shown.";
      return;
    }
    const data = await res.json();
    if (!data.ok) {
      const l = $("fitDeepLoading");
      if (l) l.textContent = "The AI fit check did not work. The keyword match is shown.";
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
      ...(data.basis ? { basis: data.basis, was: data.was ?? null } : {}),
      tier: "deep",
    };
    saveAiFit(key, askedFor, deep);
    // Only refresh the panel if this tender is still the active one
    if (state.activeKey === key) {
      refreshFitPanel(row);
      refreshDetailsHero(row);   // its "Fit" box still said "Keyword match · 97" beside the AI's 72 (live, 28 Dec)
    }
    renderRows();
  } catch {
    const loaders = document.querySelectorAll("#fitDeepLoading");
    loaders.forEach(l => {
      l.textContent = "The AI fit check did not work. The keyword match is shown.";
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
  if (detailsPanelIsReact()) {
    if (_detailsPanel.fit) { _detailsPanel = { ..._detailsPanel, fit: fitPanelModel(row) }; redrawDetailsPanel(); }
    return;
  }
  const panels = document.querySelectorAll("#fitPanel");
  if (!panels.length) return;
  panels.forEach(panel => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = fitPanelHtml(row);
    const fresh = wrapper.firstElementChild;
    if (fresh) panel.replaceWith(fresh);
  });
}

// A changed deadline: the top of the details panel again (the enlarged window too when React draws both)
function refreshDetailsHero(row) {
  if (detailsPanelIsReact()) {
    if (_detailsPanel.hero) { _detailsPanel = { ..._detailsPanel, hero: detailsHeroModel(row) }; redrawDetailsPanel(); }
    return;
  }
  const hero = document.querySelector("#details .td-hero");
  if (!hero) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = detailsHeroHtml(row);
  if (tmp.firstElementChild) hero.replaceWith(tmp.firstElementChild);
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
  return portalErrorBannerViewHtml(portalErrorBannerModel(merged, row));
}

function portalErrorBannerModel(merged, row) {
  const portalName = merged.source_label || row?.source_label || merged.source || "Source Portal Website";
  const detailUrl = merged.detail_url || merged.tender_url || merged.url || row?.detail_url || row?.tender_url || row?.url || "";
  const rawTitle = merged.title || row?.title || "Bad Page parameters";
  const cleanTitle = rawTitle.replace(/[\r\n\t]+/g, ' ').trim();
  return { portal: String(portalName ?? ""), url: detailUrl ? String(detailUrl) : "", title: cleanTitle };
}

function portalErrorBannerViewHtml(m) {
  return `
    <div class="portal-error-banner" role="alert">
      <div class="portal-error-banner__header">
        <span class="portal-error-banner__icon">🌐 ⚠️</span>
        <div>
          <div class="portal-error-banner__title">Source Portal Website Error</div>
          <div class="portal-error-banner__subtitle">
            The original portal site (<strong>${esc(m.portal)}</strong>) returned an error page when fetching this tender notice.
          </div>
        </div>
      </div>
      <div class="portal-error-banner__body">
        <p><strong>Please Note:</strong> This issue is on the official external website (<em>${esc(m.portal)}</em>), <u>not inside TenderFlow</u>.</p>
        <p><strong>Portal Response:</strong> "${esc(m.title)}"</p>
      </div>
      ${m.url ? `
        <div class="portal-error-banner__url-box">
          <div class="portal-error-banner__url-label">Direct Notice Web Page URL:</div>
          <div class="portal-error-banner__url-row">
            <a href="${esc(m.url)}" target="_blank" rel="noreferrer" class="btn btn--portal-link">
              🔗 Open Original Portal Page ↗
            </a>
          </div>
          <div class="portal-error-banner__url-text">${esc(m.url)}</div>
        </div>
      ` : `
        <div class="portal-error-banner__no-url" style="font-size:12px;color:#991b1b;font-style:italic;">No direct portal link was provided by the source feed.</div>
      `}
    </div>
  `;
}

// The notice as the results list gave it (no details from the portal): drawn by snippetDetailsViewHtml() and by React
function renderSnippetDetails(row) {
  return snippetDetailsViewHtml(snippetDetailsModel(row));
}

function snippetDetailsModel(row) {
  const isError = isSourcePortalError(row);
  const snippetAuth = (row.contracting_authority || "").trim();
  const authShown = !!snippetAuth && snippetAuth !== "Not available";
  const snippetSup = (row.supplier_name || row.awarded_supplier || row.winner || "").trim();
  return {
    banner: isError ? portalErrorBannerModel(row, row) : null,
    source: String(row.source_label || ""),
    place: String((typeof placeLabel === "function" ? placeLabel(row) : "") || ""),
    auth: authShown ? snippetAuth : "",
    // the awarded supplier, or else a search for the buyer's suppliers
    supplier: snippetSup && snippetSup !== "Not available" ? snippetSup : "",
    findTitle: String(row.title || ''),
    match: row._match_reason ? String(row._match_reason) : "",
    error: isError ? { url: String(row.detail_url || row.tender_url || ""), site: String(row.source_label || "Source Site") } : null,
    desc: String(row.description || "No description available."),
    notice: row.detail_url ? String(row.detail_url) : "",
  };
}

function snippetDetailsViewHtml(m) {
  let html = "";
  if (m.banner) {
    html += portalErrorBannerViewHtml(m.banner);
  }
  html += `<div class="kv">`;
  html += `<div class="item"><div class="k">Source</div><div class="v">${esc(m.source)}</div></div>`;
  html += `<div class="item"><div class="k">Location</div><div class="v">${m.place ? esc(m.place) : "Not stated in the notice"}</div></div>`;
  if (m.auth) {
    html += `
      <div class="item">
        <div class="k">Contracting Authority</div>
        <div class="v" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:600;">${esc(m.auth)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" data-open-buyer="${esc(m.auth)}" title="View Buyer Profile & Win History">
            🏛️ View Buyer Profile
          </button>
        </div>
      </div>
    `;
  }
  if (m.supplier) {
    html += `
      <div class="item">
        <div class="k">Awarded Supplier</div>
        <div class="v" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="color:#d97706; font-weight:700;">🏆 ${esc(m.supplier)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" data-open-supplier="${esc(m.supplier)}" title="View Supplier Intelligence & BD Playbook">
            🏆 View Supplier Playbook
          </button>
        </div>
      </div>
    `;
  } else if (m.auth) {
    html += `
      <div class="item">
        <div class="k">Supplier Intelligence</div>
        <div class="v">
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier-find" ${findSuppliersAttrs(m.auth, m.findTitle)} title="Search suppliers who win with ${esc(m.auth)}">
            🏆 Search Competitors & Suppliers in this Domain
          </button>
        </div>
      </div>
    `;
  }
  if (m.match) {
    html += `<div class="item"><div class="k">Search Match</div><div class="v"><span class="matched-field-badge" style="margin-left:0;">Matched: ${esc(m.match)}</span></div></div>`;
  }
  if (m.error) {
    html += `<div class="item"><div class="k">Description</div><div class="v"><span class="portal-error-text-summary">⚠️ Original notice page returned error parameters. ${m.error.url ? `<a href="${esc(m.error.url)}" target="_blank" rel="noreferrer">Open on ${esc(m.error.site)} ↗</a>` : ""}</span></div></div>`;
  } else {
    html += `<div class="item"><div class="k">Description</div><div class="v">${esc(m.desc)}</div></div>`;
  }
  if (m.notice) {
    html += `<div class="item"><div class="k">Notice</div><div class="v"><a href="${esc(m.notice)}" target="_blank" rel="noreferrer">Open official tender notice ↗</a></div></div>`;
  }
  html += `</div>`;
  return html;
}

const DETAIL_FIELDS = [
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

// The notice's details from the portal (d) over the list row: drawn by noticeDetailsViewHtml() and by React
function renderDetailsHtml(d, row) {
  return noticeDetailsViewHtml(noticeDetailsModel(d, row));
}

function noticeDetailsModel(d, row) {
  // Merge list-row data so fields scraped at list time (e.g. Bravo portals) are visible
  // even when the detail API doesn't re-fetch them.
  const merged = { ...row, ...d };
  const isError = isSourcePortalError(merged);
  // some notices give the procedure ("Restricted procedure") as the procurement type: it is listed once, as the procedure
  if (/procedure/i.test(merged.procurement_type || "")) {
    merged.procedure = merged.procurement_type;
    merged.procurement_type = "";
  }

  const rawDeadline = row.submission_deadline || merged.submission_deadline || "";
  const place = typeof placeLabel === "function" ? placeLabel(merged) || placeLabel(row) : "";
  const m = {
    banner: isError ? portalErrorBannerModel(merged, row) : null,
    source: row?.source_label ? String(row.source_label) : "",
    // Days-left badge at the top of the detail panel
    days: daysLeftModel(row),
    deadline: rawDeadline ? String(noticeDate(rawDeadline) ?? "") : "",
    place: place ? String(place) : "",
    placeTitle: merged.location ? String(merged.location) : null,
    items: [],
    fallback: null,
  };

  const shownLabelValues = new Set();   // supplier_name and awarded_supplier hold the same name: list it once (re-test T7)
  for (const [k, label] of DETAIL_FIELDS) {
    const v = merged[k] ?? "";
    const vs = String(v).trim();
    if (!vs) continue;   // skip blank rows entirely
    const dupKey = `${label}|${vs.toLowerCase().replace(/\s+/g, " ")}`;
    if (shownLabelValues.has(dupKey)) continue;
    shownLabelValues.add(dupKey);
    let item;
    if (k === "description" && isError) {
      item = { kind: "portalError", url: String(merged.detail_url || merged.tender_url || row?.detail_url || row?.tender_url || ""),
        site: String(merged.source_label || "Source Site"), raw: vs };
    } else if (k === "estimated_value_eur") {
      // say whether VAT is in it, and when the results list showed the figure with VAT, give both (re-test E1)
      const vat = merged.value_vat === "excl" || merged.value_vat === "incl" ? merged.value_vat : "";
      item = { kind: "value", text: String(formatValue(vs, row?.source) ?? ""), vat, vatUnstated: !vat && /\d/.test(vs), gross: null };
      const listed = row && row.value_vat === "incl" && merged.value_vat === "excl" ? (row.estimated_value_eur || "") : "";
      const gross = merged.value_incl_vat || listed;
      if (gross && typeof parseValueNum === "function" && parseValueNum({ estimated_value_eur: gross }) !== parseValueNum({ estimated_value_eur: vs })) {
        item.gross = { text: String(formatValue(gross, row?.source) ?? ""), listed: !!(listed && !merged.value_incl_vat) };
      }
    } else if (k === "date_of_publication_invitation" || k === "submission_deadline" || k === "end_of_clarification_period") {
      item = { kind: "text", text: String(noticeDate(vs) ?? "") };
    } else if (k === "contract_duration_in_months_or_years_including_any_options_and_renewals") {
      item = { kind: "text", text: vs.replace(/\d{4}-\d{2}-\d{2}/g, (day) => noticeDate(day)) };
    } else if (k === "contracting_authority") {
      item = { kind: "buyer", name: vs };
    } else if (k === "supplier_name" || k === "awarded_supplier") {
      item = { kind: "supplier", name: vs };
    } else if (vs.startsWith("http://") || vs.startsWith("https://")) {
      item = { kind: "link", url: vs };
    } else {
      item = { kind: "text", text: vs };
    }
    item.label = label;
    m.items.push(item);
  }

  if (!m.items.length) {
    // If specific structured fields are missing, render fallback notice summary
    const detailUrl = merged.detail_url || row?.detail_url || "";
    m.fallback = {
      title: String(merged.title || row?.title || "Tender Opportunity"),
      portal: String(merged.source_label || row?.source_label || merged.source || "Public Portal"),
      url: detailUrl ? String(detailUrl) : "",
    };
  }
  return m;
}

function noticeDetailItemHtml(it) {
  switch (it.kind) {
    case "portalError": return `
        <div class="portal-error-text-summary">
          ⚠️ <strong>Original Portal Error:</strong> The source website returned error page parameters. 
          ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noreferrer" style="margin-left:4px;font-weight:600;">View on ${esc(it.site)} ↗</a>` : ""}
        </div>
        <details class="portal-error-raw-toggle" style="margin-top:6px;">
          <summary style="cursor:pointer;font-size:12px;color:var(--muted);">View raw scraped page response</summary>
          <div style="margin-top:6px;font-size:11.5px;max-height:120px;overflow-y:auto;background:var(--bg-muted);padding:8px;border-radius:4px;white-space:pre-wrap;color:var(--text-muted);">${esc(it.raw)}</div>
        </details>
      `;
    case "value": {
      let h = esc(it.text) + (valueVatNoteHtml(it.vat)
        || (it.vatUnstated ? ' <span class="value-vat" title="The notice does not say whether VAT is included">VAT not stated</span>' : ""));
      if (it.gross) h += `<div class="value-vat-alt">${esc(it.gross.text)} including VAT${it.gross.listed ? " (the figure in the results list)" : ""}</div>`;
      return h;
    }
    case "buyer": return `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:600;">${esc(it.name)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--buyer" data-open-buyer="${esc(it.name)}" title="View Buyer Profile & Win History">
            🏛️ View Buyer Profile
          </button>
        </div>
      `;
    case "supplier": return `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-weight:700; color:#d97706;">🏆 ${esc(it.name)}</span>
          <button type="button" class="btn-intel-badge btn-intel-badge--supplier" data-open-supplier="${esc(it.name)}" title="View Supplier Intelligence & BD Playbook">
            🏆 View Supplier Playbook
          </button>
        </div>
      `;
    case "link": return `<a href="${esc(it.url)}" target="_blank" rel="noreferrer">${esc(it.url)}</a>`;
    default: return esc(it.text);
  }
}

function noticeDetailsViewHtml(m) {
  let html = "";
  if (m.banner) {
    html += portalErrorBannerViewHtml(m.banner);
  }

  html += `<div class="kv">`;
  if (m.source) {
    html += `<div class="item"><div class="k">Source</div><div class="v">${esc(m.source)}</div></div>`;
  }
  html += `<div class="item"><div class="k">Days Left</div><div class="v">${daysLeftHtml(m.days)}${m.deadline ? `<span class="detail-deadline-raw"> — ${esc(m.deadline)}</span>` : ""}</div></div>`;
  html += `<div class="item"><div class="k">Location</div><div class="v"${m.placeTitle != null ? ` title="${esc(m.placeTitle)}"` : ""}>${m.place ? esc(m.place) : "Not stated in the notice"}</div></div>`;

  for (const it of m.items) {
    html += `<div class="item"><div class="k">${esc(it.label)}</div><div class="v">${noticeDetailItemHtml(it)}</div></div>`;
  }

  if (m.fallback) {
    html += `<div class="item"><div class="k">Notice Title</div><div class="v">${esc(m.fallback.title)}</div></div>`;
    html += `<div class="item"><div class="k">Portal</div><div class="v">${esc(m.fallback.portal)}</div></div>`;
    if (m.fallback.url) {
      html += `<div class="item"><div class="k">Official Notice</div><div class="v"><a href="${esc(m.fallback.url)}" target="_blank" rel="noreferrer">Open official tender notice ↗</a></div></div>`;
    }
    html += `<div class="item"><div class="k">Status</div><div class="v">Open Opportunity</div></div>`;
  }

  html += `</div>`;
  return html;
}
