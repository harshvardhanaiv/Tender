// History Modal UI & operations
// Live test 14 Dec: the server sends saved times in UTC without a zone ("2026-12-14T10:30:00"), which the browser read as
// local time, so History showed UTC while Billing showed local time. A time with no zone is UTC.
function serverDate(v) {
  if (v instanceof Date || typeof v === "number") return new Date(v);
  const s = String(v || "").trim().replace(" ", "T");
  return new Date(/^\d{4}-\d{2}-\d{2}T/.test(s) && !/([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s + "Z" : s);
}
function openHistoryModal() {
  if ($("historySearchInput")) $("historySearchInput").value = "";
  $("historyModal").classList.remove("hidden");
  state.historyFilterType = "all";

  const defProfile = (state.companyProfiles || []).find(p => p.is_default) ||
                     (state.companyProfiles || []).find(p => String(p.id) === String(state.defaultProfileId || state.activeProfileId));
  const defName = defProfile?.name?.trim() || "";
  state._historyFilterTouched = false;
  state.historyCompanyFilter = defName || "all";
  if ($("historyCompanyFilter")) {
    $("historyCompanyFilter").value = state.historyCompanyFilter;
    $("historyCompanyFilter").classList.toggle("is-set", state.historyCompanyFilter !== "all");
  }
  updateHistoryFilterPillsActive();
  loadHistory();
}

function closeHistoryModal() {
  $("historyModal").classList.add("hidden");
}

function updateHistoryFilterPillsActive() {
  const pills = document.querySelectorAll("#historyFilterPills .pill");
  pills.forEach(pill => {
    if (pill.dataset.type === state.historyFilterType) {
      pill.classList.add("active");
    } else {
      pill.classList.remove("active");
    }
  });
}

function populateHistoryCompanyFilter() {
  const sel = $("historyCompanyFilter");
  if (!sel) return;

  const defProfile = (state.companyProfiles || []).find(p => p.is_default) ||
                     (state.companyProfiles || []).find(p => String(p.id) === String(state.defaultProfileId || state.activeProfileId));
  const defName = defProfile?.name?.trim() || "";

  // The modal can open before the profiles have loaded (default unknown, filter "all"); until the reader picks a
  // company themselves, the default company is applied as soon as it is known
  if (defName && !state._historyFilterTouched && (!state.historyCompanyFilter || state.historyCompanyFilter === "all")) {
    state.historyCompanyFilter = defName;
  }
  const currentVal = state.historyCompanyFilter || defName || "all";
  // One entry per company whatever the letter case ("ACME LTD" on an old summary is Acme Ltd): the profile's own spelling wins
  // (client feedback R3.5; the list showed a company twice)
  const byLower = new Map();
  (state.companyProfiles || []).forEach(p => {
    const n = (p.name || "").trim();
    if (n && !byLower.has(n.toLowerCase())) byLower.set(n.toLowerCase(), n);
  });
  (state.historyItems || []).forEach(item => {
    const n = (item.company || "").trim();
    if (n && !byLower.has(n.toLowerCase())) byLower.set(n.toLowerCase(), n);
  });
  const companies = new Set(byLower.values());

  const sorted = Array.from(companies).sort((a, b) => a.localeCompare(b));
  const hasNoCompany = (state.historyItems || []).some(item => !item.company || !item.company.trim());

  // each option shows its number of runs, and they add up to the "All Companies" number (10 Dec live test G.2)
  const runs = new Map();
  (state.historyItems || []).forEach(item => { const k = String(item.company || "").trim().toLowerCase(); runs.set(k, (runs.get(k) || 0) + 1); });
  // Before the first load there are no runs to count: "(0)" beside every company read as lost work (full test 22 Dec),
  // so the numbers are left off until the list has arrived
  const loaded = !!state.historyLoaded;
  const n = (k) => loaded ? ` (${runs.get(k) || 0})` : "";
  let html = `<option value="all">🏢 All Companies${loaded ? ` (${state.historyItems.length})` : ""}</option>`;
  sorted.forEach(c => {
    const isDef = (defName && c.toLowerCase() === defName.toLowerCase());
    html += `<option value="${esc(c)}">${esc(c)}${isDef ? " (Default)" : ""}${n(c.toLowerCase())}</option>`;
  });
  if (hasNoCompany) {
    html += `<option value="__none__">📋 General / No Company${n("")}</option>`;
  }

  sel.innerHTML = html;
  const same = (v) => byLower.get(String(v || "").trim().toLowerCase());
  if (currentVal === "all" || currentVal === "__none__" || same(currentVal)) {
    const v = currentVal === "all" || currentVal === "__none__" ? currentVal : same(currentVal);
    sel.value = v;
    state.historyCompanyFilter = v;
  } else if (defName && same(defName)) {
    sel.value = same(defName);
    state.historyCompanyFilter = same(defName);
  } else {
    sel.value = "all";
    state.historyCompanyFilter = "all";
  }
  sel.classList.toggle("is-set", sel.value !== "all");
}

async function loadHistory() {
  const container = $("historyCardList");
  const emptyState = $("historyEmptyState");
  const countLabel = $("historyCountLabel");
  if (!container) return;

  drawHistoryState(container, { kind: "loading" });
  emptyState.style.display = "none";
  if (countLabel) countLabel.textContent = "";

  try {
    const res = await fetch("/api/analyses");
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Failed to load history");

    state.historyItems = data.analyses || [];
    state.historyLoaded = true;
    populateHistoryCompanyFilter();
    showAllIfNewestHidden();
    renderHistoryList();
  } catch (err) {
    drawHistoryState(container, { kind: "error", text: String(err) });
  }
}

// The list's loading and error line: { kind: "loading" | "error", text }
function historyStateHtml(v) {
  return v.kind === "loading"
    ? `<div style="text-align: center; padding: 20px; color: var(--muted);">⏳ Loading history...</div>`
    : `<div style="text-align: center; color: #b91c1c; padding: 20px;">Error: ${esc(v.text)}</div>`;
}
function drawHistoryState(el, v) {
  if (!window.TFDraw || !window.TFDraw("historyState", el, v)) el.innerHTML = historyStateHtml(v);
}
// The message when nothing is listed: { icon, text }
function historyEmptyHtml(v) {
  return `<span style="font-size: 36px; display: block; margin-bottom: 10px;">${v.icon}</span>${esc(v.text)}`;
}
function drawHistoryEmpty(el, v) {
  if (!window.TFDraw || !window.TFDraw("historyEmpty", el, v)) el.innerHTML = historyEmptyHtml(v);
}

// History opens on the default company. When that would hide what was made in the last day (a bid for another company),
// or hide everything, it opens on all companies instead, unless the reader has picked one.
function showAllIfNewestHidden() {
  const items = state.historyItems || [];
  if (state._historyFilterTouched || !items.length) return;
  const madeAt = (item) => {
    const s = String(item.created_at || "");
    return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(" ", "T") + "Z") || 0;
  };
  const newest = items.reduce((a, b) => (madeAt(b) > madeAt(a) ? b : a));
  const hidesNew = Date.now() - madeAt(newest) < 24 * 3600 * 1000 && !historyCompanyMatches(newest);
  if (!hidesNew && items.some(historyCompanyMatches)) return;
  state.historyCompanyFilter = "all";
  const sel = $("historyCompanyFilter");
  if (sel) { sel.value = "all"; sel.classList.remove("is-set"); }
}

// The "Recently viewed" tab of History: tenders, buyers and suppliers opened in this browser, newest first.
function renderRecentViews(container, emptyState, countLabel) {
  const q = ($("historySearchInput")?.value || "").toLowerCase().trim();
  const KIND = { tender: ["📄", "Tender"], buyer: ["🏛️", "Buyer"], supplier: ["🏢", "Supplier"] };
  const items = (window.RecentViews ? window.RecentViews.list() : []).filter(e => !q || `${e.title} ${e.sub}`.toLowerCase().includes(q));
  if (countLabel) countLabel.textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
  if (!items.length) {
    drawHistoryEmpty(emptyState, { icon: "🕘", text: q ? "Nothing viewed matches that." : "Tenders, buyers and suppliers you open will be listed here so you can get back to them." });
    emptyState.style.display = "block";
    return;
  }
  emptyState.style.display = "none";
  const rv = { items, ago: items.map(e => window.RecentViews.ago(e.ts)) };
  if (!window.TFDraw || !window.TFDraw("recentViews", container, rv)) container.innerHTML = recentViewsHtml(rv);
  const open = (e) => {
    closeHistoryModal();
    if (e.kind === "buyer") openBuyerProfileDrawer(e.title);
    else if (e.kind === "supplier") { openSupplierIntelligenceModal(); loadSupplierDetail(e.key); }
    else if (e.payload) { state.autoExpandDetails = true; loadDetails({ ...e.payload }); }
  };
  container.querySelectorAll(".rv-card").forEach(card => {
    const e = items[Number(card.dataset.rv)];
    card.addEventListener("click", () => open(e));
    card.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(e); } });
  });
  $("rvClear")?.addEventListener("click", () => { window.RecentViews.clear(); renderHistoryList(); });
}

// Pure view of the Recently viewed list (frontend/src/screens/History.tsx draws the same markup): rv = {items, ago}
function recentViewsHtml(rv) {
  const KIND = { tender: ["📄", "Tender"], buyer: ["🏛️", "Buyer"], supplier: ["🏢", "Supplier"] };
  return `<div class="rv-bar"><span>Kept in this browser only.</span> <button type="button" class="rv-clear" id="rvClear">Clear</button></div>` + rv.items.map((e, i) => `
    <div class="history-card rv-card" data-rv="${i}" tabindex="0" role="button" style="cursor:pointer;">
      <div class="history-card__icon-wrapper icon--summary" aria-hidden="true">${KIND[e.kind][0]}</div>
      <div class="history-card__info">
        <h4 class="history-card__title" title="${esc(e.title)}">${esc(e.title)}</h4>
        <div class="history-card__meta">
          <span class="history-card__badge badge--summary">${KIND[e.kind][1]}</span>
          ${e.sub ? `<span>${esc(e.sub)}</span>` : ""}
          <span class="history-card__date">🕘 ${esc(rv.ago[i])}${e.views > 1 ? ` · viewed ${e.views}×` : ""}</span>
        </div>
      </div>
      <div class="history-card__actions"><button type="button" class="btn-history-view" tabindex="-1">Open</button></div>
    </div>`).join("");
}

// "NOT STATED NOT STATED (NOT STATED)" read as three missing facts: say it once, and leave out any part that was not stated (re-test 3 HS4).
function submissionDeadlineText(sd) {
  const clean = (v) => {
    const t = String(v == null ? "" : v).trim();
    return /^(not stated|not specified|n\/?a|unknown|tbc|—|-)$/i.test(t) ? "" : t;
  };
  const date = clean(sd && sd.date), time = clean(sd && sd.time), zone = clean(sd && sd.timezone);
  if (!date && !time) return "Not stated";
  return [date, time].filter(Boolean).join(" ") + (zone ? ` (${zone})` : "");
}

// "NOT STATED (NOT STATED)" for a value the notice leaves out (live, 28 Dec)
function contractValueText(cv) {
  const clean = (v) => {
    const t = String(v == null ? "" : v).trim();
    return /^(not stated|not specified|null|n\/?a|unknown|—|-)$/i.test(t) ? "" : t;
  };
  const value = clean(cv && cv.estimated), currency = clean(cv && cv.currency);
  return value ? value + (currency ? ` (${currency})` : "") : "Not stated";
}
// A checklist item's kind in words: "PLACEHOLDER_NEEDED" was shown as it is stored (live, 28 Dec). As flag_label() in plain_words.py.
function checklistFlagText(flag) {
  const raw = String(flag == null ? "" : flag).trim();
  const known = { MANDATORY: "Mandatory", SCORED: "Scored", DESIRABLE: "Desirable", SIGN_REQUIRED: "Signature needed", PLACEHOLDER_NEEDED: "You supply this" }[raw.toUpperCase()];
  return known || (raw.includes("_") ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase().replace(/_/g, " ") : raw);
}

// Runs of the same tender (same source, id and kind) in History: newest first, with the earlier runs under it (re-test 3 HS3).
function groupHistoryRuns(items) {
  const groups = [];
  const byKey = new Map();
  (items || []).forEach(item => {
    // A run with no portal id (a pasted notice, an older save) is grouped by its title instead, so the same tender is one entry (Re-test 4 HS3)
    const titleKey = String(item.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const key = item.source && item.resource_id ? [item.source, item.resource_id, item.type, (item.company || "").toLowerCase().trim()].join("|")
      : titleKey.length >= 12 ? ["title", titleKey, item.type, (item.company || "").toLowerCase().trim()].join("|") : null;
    if (key && byKey.has(key)) { byKey.get(key).runs.push(item); return; }
    const g = { latest: item, runs: [item] };
    if (key) byKey.set(key, g);
    groups.push(g);
  });
  return groups;
}

function renderHistoryList() {
  const container = $("historyCardList");
  const emptyState = $("historyEmptyState");
  const countLabel = $("historyCountLabel");
  if (!container) return;
  updateHistoryPillCounts();
  if (state.historyFilterType === "viewed") {
    container.innerHTML = "";
    renderRecentViews(container, emptyState, countLabel);
    return;
  }

  container.innerHTML = "";

  const searchQuery = ($("historySearchInput")?.value || "").toLowerCase().trim();

  let filtered = state.historyFilterType === "all"
    ? state.historyItems
    : state.historyItems.filter(item => item.type === state.historyFilterType);

  filtered = filtered.filter(historyCompanyMatches);

  if (searchQuery) {
    filtered = filtered.filter(item => {
      const title = (item.tender_title || "").toLowerCase();
      const company = (item.company || "").toLowerCase();
      const type = (item.type || "").toLowerCase();
      return title.includes(searchQuery) || company.includes(searchQuery) || type.includes(searchQuery);
    });
  }

  const groups = groupHistoryRuns(filtered);
  if (countLabel) {
    // one wording for every filter, so the counts can be compared: "12 tenders · 21 runs"
    countLabel.textContent = `${groups.length} ${groups.length === 1 ? 'item' : 'items'} · ${filtered.length} ${filtered.length === 1 ? 'run' : 'runs'}`;
  }

  if (filtered.length === 0) {
    if (searchQuery || (state.historyCompanyFilter && state.historyCompanyFilter !== "all") || state.historyFilterType !== "all") {
      drawHistoryEmpty(emptyState, { icon: "🔍", text: "No matching history items found for the selected filters. Try changing company or search query!" });
    } else {
      drawHistoryEmpty(emptyState, { icon: "📭", text: "No generation history found. Try summarizing, analyzing, or preparing a bid for a tender first!" });
    }
    emptyState.style.display = "block";
    return;
  }

  emptyState.style.display = "none";

  const list = { groups, now: Date.now() };
  if (!window.TFDraw || !window.TFDraw("historyList", container, list)) container.innerHTML = historyListHtml(list);
  updateHistoryPillCounts();

  container.querySelectorAll("[data-runs-toggle]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const panel = container.querySelector(`[data-runs-for="${btn.dataset.runsToggle}"]`);
      const open = panel ? panel.classList.toggle("hidden") === false : false;
      btn.setAttribute("aria-expanded", String(open));
    });
  });

  container.querySelectorAll(".btn-history-view").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      loadHistoryItem(btn.dataset.id, btn);
    });
  });

  container.querySelectorAll(".btn-history-download").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      downloadHistoryItem(btn.dataset.id, btn.dataset.title, btn.dataset.type);
    });
  });

  container.querySelectorAll(".btn-history-delete").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      if (await showConfirm("Are you sure you want to delete this history record?")) {
        await deleteHistoryItem(id);
      }
    });
  });
}

// Pure view of the History list (frontend/src/screens/History.tsx draws the same markup): list = {groups, now}
function historyListHtml(list) {
  // Day, then tender, then one row per kind of output (latest run first), so related outputs stay together
  const TYPE_ROW = { proposal: ["Proposal", "Bid proposal draft"], analysis: ["Analysis", "Tender analysis"], summary: ["Summary", "Tender summary"], deep: ["Deep", "Deep analysis"] };
  const dayStart = (d) => { const x = serverDate(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const todayMs = dayStart(new Date(list.now));
  const dayLabel = (iso) => {
    const diff = Math.round((todayMs - dayStart(iso)) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    return serverDate(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: diff > 300 ? "numeric" : undefined });
  };
  const titleKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const days = new Map();
  list.groups.forEach(group => {
    const item = group.latest;
    const dk = String(dayStart(item.created_at));
    if (!days.has(dk)) days.set(dk, { label: dayLabel(item.created_at), tenders: new Map() });
    const tk = item.source && item.resource_id ? `${item.source}|${item.resource_id}` : "t|" + titleKey(item.tender_title);
    const day = days.get(dk);
    if (!day.tenders.has(tk)) day.tenders.set(tk, { title: item.tender_title || "Untitled", companies: new Set(), rows: [] });
    const tender = day.tenders.get(tk);
    if (item.company) tender.companies.add(item.company);
    tender.rows.push(group);
  });

  const timeOf = (iso) => serverDate(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  let html = "";
  days.forEach(day => {
    html += `<div class="hs-day"><div class="hs-day__label">${esc(day.label)}</div>`;
    day.tenders.forEach(tender => {
      const n = tender.rows.length;
      const who = tender.companies.size ? ` ${esc([...tender.companies].join(", "))}.` : "";
      html += `<section class="hs-card"><h4 class="hs-card__title" title="${esc(tender.title)}">${esc(tender.title)}</h4>
        <p class="hs-card__sub">${n === 1 ? "One output." : n + " outputs combined."}${who}</p>`;
      tender.rows.forEach(group => {
        const item = group.latest;
        const earlier = group.runs.slice(1);
        const [badge, label] = TYPE_ROW[item.type] || [item.type || "Item", "Saved result"];
        html += `<div class="hs-row" data-id="${item.id}">
          <span class="hs-badge hs-badge--${esc(item.type || "other")}">${esc(badge)}</span>
          <div class="hs-row__main">
            <div class="hs-row__title">${esc(label)}${item.company ? ` <span class="hs-row__company" title="Made for this company">· ${esc(item.company)}</span>` : ""}${item.doc_count ? ` <span class="hs-row__docs" title="Documents this run read">📄 ${item.doc_count} document${item.doc_count === 1 ? "" : "s"}</span>` : ""}</div>
            <div class="hs-row__time">${esc(timeOf(item.created_at))}${earlier.length ? ` <button type="button" class="history-card__runs" data-runs-toggle="${item.id}" aria-expanded="false">${group.runs.length} runs</button>` : ""}</div>
            ${earlier.length ? `<div class="history-card__earlier hidden" data-runs-for="${item.id}">${earlier.map(r => `<div class="history-card__earlier-row"><span>${esc(serverDate(r.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span> <button type="button" class="btn-history-view" data-id="${r.id}">Open</button></div>`).join("")}</div>` : ""}
          </div>
          <div class="hs-row__act">
            <button type="button" class="btn-history-view" data-id="${item.id}">Open</button>
            <button type="button" class="btn-history-download" data-id="${item.id}" data-type="${esc(item.type)}" data-title="${esc(item.tender_title || "history")}">Download</button>
            <button type="button" class="btn-history-delete" data-id="${item.id}" title="Delete this history record" aria-label="Delete">Delete</button>
          </div>
        </div>`;
      });
      html += `</section>`;
    });
    html += `</div>`;
  });

  return html;
}

// Counts on the type chips (All, Proposal, Analysis, Summary, Recently viewed)
// The History company filter. Items with no company (summaries made before the company was recorded) belong to no
// company in particular, so they stay in the list for whichever company is selected.
function historyCompanyMatches(item) {
  const want = state.historyCompanyFilter;
  if (!want || want === "all") return true;
  const c = String(item.company || "").toLowerCase().trim();
  if (want === "__none__") return !c;
  // 10 Dec live test (G.2): runs with no company were counted under every company, so the companies' counts added up to
  // more than "All companies". They are listed under "General / No Company" only.
  return c === String(want).toLowerCase().trim();
}

function updateHistoryPillCounts() {
  // the counts follow the company picked (client re-test D3: they stayed at the totals)
  const items = (state.historyItems || []).filter(historyCompanyMatches);
  const count = (type) => type === "all" ? items.length
    : type === "viewed" ? (window.RecentViews ? window.RecentViews.list().length : 0)
    : items.filter(i => i.type === type).length;
  document.querySelectorAll("#historyFilterPills .pill").forEach(pill => {
    let n = pill.querySelector(".pill__n");
    if (!n) { n = document.createElement("span"); n.className = "pill__n"; pill.append(" ", n); }
    n.textContent = String(count(pill.dataset.type));
  });
}

// Saves a history result as a readable Markdown file
async function downloadHistoryItem(id, title, type) {
  try {
    const res = await fetch(`/api/analyses/${id}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Could not load this item");
    const toMd = (v, depth) => {
      const pad = "  ".repeat(depth);
      if (v == null || v === "") return "";
      if (Array.isArray(v)) return v.map(x => (typeof x === "object" && x !== null ? `${pad}-\n${toMd(x, depth + 1)}` : `${pad}- ${x}`)).join("\n") + "\n";
      if (typeof v === "object") return Object.entries(v).map(([k, x]) => {
        const label = k.replace(/_/g, " ");
        return (typeof x === "object" && x !== null) ? `${pad}**${label}**\n${toMd(x, depth + 1)}` : `${pad}**${label}:** ${x}\n`;
      }).join("");
      return `${pad}${v}\n`;
    };
    const body = `# ${title}\n\n_${type || "history"} · ${serverDate(data.analysis.created_at || Date.now()).toLocaleString("en-GB")}_\n\n${toMd(data.analysis.analysis_json, 0)}`;
    const blob = new Blob([body], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${String(title).replace(/[^a-z0-9]+/gi, "_").slice(0, 60) || "history"}_${type || "item"}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    await showAlert("Could not download: " + err.message);
  }
}

// TF-R4 F4: a run reopened from History shows the company this tender is bid as (set on Bid response, Clarifications or
// Summary). A tender with no choice yet takes the company the run was made for, which is then remembered for it.
function adoptTenderCompany(row, companyName) {
  const key = row && rowKey(row);
  if (!key) return;
  const name = String(companyName || "").trim().toLowerCase();
  // 8 Dec re-test T9: a run reopened from History shows the company it was made for (a Windows Etc run showed Solitaire,
  // the company last used on the Bid response, so a Re-run would have quietly run as the other company)
  // 10 Dec live test (G.3): opening a saved run also changed the tender's company, with no question. Now only a tender
  // with no company yet takes the run's company; otherwise the run is shown marked as made for its own company
  // (markSummaryCompany / markAnalysisCompany), and the tender keeps its company.
  if (name) {
    const hit = (state.companyProfiles || []).find((p) => String(p.name || "").trim().toLowerCase() === name);
    if (hit && !rememberedBidProfile(key)) rememberBidProfile(key, hit.id);
  }
  if (typeof populateCompanyProfileDropdown === "function") populateCompanyProfileDropdown();
  if (typeof syncAnalyseCompanyNameInput === "function") syncAnalyseCompanyNameInput();
}

async function loadHistoryItem(id, btn) {
  // F5 (live 18 Dec): History closed before the record arrived, so a slow one looked like nothing happened. It stays
  // open, with "Opening…" on the button, until the record is here.
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "Opening…"; }
  try {
    let data;
    try {
      const res = await fetch(`/api/analyses/${id}`);
      data = await res.json();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label; }
    }
    if (!data.ok) throw new Error(data.error || "Failed to retrieve history item");
    closeHistoryModal();
    state._returnToHistory = true;

    const d = data.analysis;
    if (d.type === "analysis") {
      _analyseRow = { title: d.tender_title, source: d.source, resource_id: d.resource_id, contracting_authority: d.contracting_authority || "", known_deadline: d.known_deadline || "" };
      // N1/N3: a custom tender gets its deadline, buyer and text back (a re-run used to be "scope undefined")
      if (isCustomTender(_analyseRow)) {
        const reopened = _analyseRow;
        hydrateCustomTender(reopened).then(() => {
          if (_analyseRow === reopened && $("modalTitle")) $("modalTitle").textContent = $("modalTitle").textContent;
        });
      }
      adoptTenderCompany(_analyseRow, d.company);
      // The documents kept with this tender and the portal's documents, as when the tender is opened from Search
      state.uploadedFiles = [];
      if ($("fileList")) $("fileList").innerHTML = "";
      loadAnalyseKept(_analyseRow);
      showAnalyseDocStatus(_analyseRow);
      const rkey = rowKey(_analyseRow);
      const isRunning = state.tasks.some(t => t.id === "analysis-" + rkey && t.status === "running");
      _activeModalTaskId = isRunning ? "analysis-" + rkey : null;

      showSavedAnalysis(d, isRunning);
    } else if (d.type === "deep") {
      const row = { title: d.tender_title, source: d.source, resource_id: d.resource_id, contracting_authority: d.contracting_authority || "", known_deadline: d.known_deadline || "" };
      if (isCustomTender(row)) hydrateCustomTender(row).catch(() => {});
      window._deepPageRow = row;
      $("modalTitle").textContent = "Deep analysis: full tender crawl";
      $("docStatusRow").classList.add("hidden");
      $("btnRunAnalysis").classList.add("hidden");
      $("btnReRunSummary")?.classList.add("hidden");
      $("btnReRunAnalysis")?.classList.add("hidden");
      $("analyseModal").classList.remove("hidden");
      showDeepResult(d.analysis_json || {}, row, false, d.created_at);
    } else if (d.type === "summary") {
      _analyseRow = { title: d.tender_title, source: d.source, resource_id: d.resource_id, contracting_authority: d.contracting_authority || "", known_deadline: d.known_deadline || "" };
      // N1/N3: a custom tender gets its deadline, buyer and text back (a re-run used to be "scope undefined")
      if (isCustomTender(_analyseRow)) {
        const reopened = _analyseRow;
        hydrateCustomTender(reopened).then(() => {
          if (_analyseRow === reopened && $("modalTitle")) $("modalTitle").textContent = $("modalTitle").textContent;
        });
      }
      adoptTenderCompany(_analyseRow, d.company);
      // The documents kept with this tender and the portal's documents, as when the tender is opened from Search
      state.uploadedFiles = [];
      if ($("fileList")) $("fileList").innerHTML = "";
      loadAnalyseKept(_analyseRow);
      showAnalyseDocStatus(_analyseRow);
      const rkey = rowKey(_analyseRow);
      const isRunning = state.tasks.some(t => t.id === "analysis-" + rkey && t.status === "running");
      _activeModalTaskId = isRunning ? "analysis-" + rkey : null;

      $("modalTitle").textContent = "Tender Summary & Overview";
      $("docStatusRow").classList.add("hidden");
      $("btnRunAnalysis").classList.add("hidden");
      $("btnReRunAnalysis")?.classList.add("hidden");
      const btnReRunSum = $("btnReRunSummary");
      if (btnReRunSum) {
        btnReRunSum.classList.remove("hidden");
        btnReRunSum.disabled = isRunning;
        const freeRe = summaryIncomplete(d.analysis_json);
        btnReRunSum.textContent = isRunning ? "Generating…" : (freeRe ? "🔄 Re-run Summary (free)" : "🔄 Re-run Summary");
        if (freeRe) btnReRunSum.title = "Some sections of this Summary came back empty, so a Re-run is free.";
        btnReRunSum.onclick = () => {
          openSummaryModal(_analyseRow, true);
        };
      }
      $("analyseModal").classList.remove("hidden");
      window._lastSummaryCompany = String(d.company || "").trim();
      showSummary($("modalBody"), (window._lastSummaryData = d.analysis_json), _analyseRow);
      markSummaryCompany();
    } else if (d.type === "proposal") {
      _bidRow = { title: d.tender_title, source: d.source, resource_id: d.resource_id, contracting_authority: d.contracting_authority || "", known_deadline: d.known_deadline || "", company: d.company };
      const rkey = rowKey(_bidRow);
      const isRunning = state.tasks.some(t => t.id === "proposal-" + rkey && t.status === "running");
      _activeModalTaskId = isRunning ? "proposal-" + rkey : null;

      // Auto-discover placeholders and init state
      state.resolvedPlaceholders = {};
      if (d.analysis_json?.bid_response?.all_placeholders) {
        d.analysis_json.bid_response.all_placeholders.forEach(ph => {
          state.resolvedPlaceholders[ph.placeholder_text] = "";
        });
      }
      _lastProposal = d.analysis_json;
      // The buyer documents attached to this tender come back too (release 7 re-test: step 5 read "No details provided").
      try {
        state.bidUploadedFiles = [];
        if (typeof loadBidSupportingDocs === "function") loadBidSupportingDocs();
        // Release 12: Chemonics and Thetford came back with no documents and Cornwall College with 2 of 5, where the
        // browser copy and the server copy were both short. The History record holds the files the bid was written
        // from: any of those not on screen are added back (and kept on the server by the next sync).
        // F5 (live 18 Dec): the record comes without the files' contents, so the bid shows at once; they are read after.
        const putBack = (recFiles) => {
          const have = new Set((state.bidUploadedFiles || []).map(f => f && f.filename));
          recFiles.forEach(f => {
            if (f && f.filename && f.content && !have.has(f.filename)) { state.bidUploadedFiles.push({ filename: f.filename, content: f.content }); have.add(f.filename); }
          });
          if (recFiles.length) { renderBidUploadedFiles(); state._bidUploadsFromRecord = recFiles.length; }
        };
        const recFiles = (d.files_json && Array.isArray(d.files_json.files)) ? d.files_json.files : [];
        if (recFiles.some(f => f && f.content_omitted)) {
          const forBid = _bidRow;
          fetch(`/api/analyses/${d.id}?files=1`).then(r => r.json()).then(r => {
            const full = r && r.ok && r.analysis.files_json && Array.isArray(r.analysis.files_json.files) ? r.analysis.files_json.files : [];
            if (_bidRow === forBid) putBack(full);
          }).catch(() => { /* the tender's kept documents stay */ });
        } else putBack(recFiles);
        setTimeout(() => { try { applyPastBidPrefs(); restoreBidStepsForBid(); } catch (e) { /* default stays */ } }, 600);
        if (typeof updateBidStepSummary === "function") updateBidStepSummary(4);
        if (typeof updateBidStepSummary === "function") updateBidStepSummary(3);
      } catch (e) { /* the steps keep their state */ }
      // The bid's own company is shown and used (release 7 re-test: a Priority Plumbing bid opened as "AIVHUB (Default)").
      try {
        const sel = $("bidCompanyProfileSelect");
        const want = String(d.company || d.analysis_json?.bid_company || "").trim().toLowerCase();
        const prof = (state.companyProfiles || []).find(p => (d.profile_id && String(p.id) === String(d.profile_id))
          || (want && String(p.name || "").trim().toLowerCase() === want));
        if (sel && prof) {
          if (typeof setBidProfile === "function") setBidProfile(prof.id);
          else { sel.value = String(prof.id); if (typeof updateBidStepSummary === "function") updateBidStepSummary(1); }
        }
      } catch (e) { /* the selector keeps its value */ }

      $("bidModalTitle").textContent = "Bid Application Response Assistant";
      $("btnRunBidAssistant")?.classList.add("hidden");
      const btnReRunBid = $("btnReRunBidAssistant");
      if (btnReRunBid) {
        btnReRunBid.classList.remove("hidden");
        btnReRunBid.disabled = isRunning;
        btnReRunBid.textContent = isRunning ? "Generating…" : "🔄 Re-run Bid Response";
        btnReRunBid.onclick = () => {
          runBidAssistant(true);
        };
      }
      $("bidModal").classList.remove("hidden");
      showBidResult(d.analysis_json, _bidRow);
      try { loadBrandKit(); renderBidPreview(); } catch (e) { /* preview is optional */ }
    }
  } catch (err) {
    state._returnToHistory = false;
    await showAlert("Error loading cached record: " + err.message);
  }
}

// A clarification analysis kept in History, drawn on the Clarifications page of _analyseRow (opened from History, or
// the Clarifications tab of a tender that already has one, e.g. after reopening its Summary from History).
function showSavedAnalysis(d, isRunning) {
  $("modalTitle").textContent = "Tender Clarification Analysis";
  $("btnRunAnalysis").classList.add("hidden");
  $("btnReRunSummary")?.classList.add("hidden");
  const btnReRunAnalyse = $("btnReRunAnalysis");
  if (btnReRunAnalyse) {
    btnReRunAnalyse.classList.remove("hidden");
    btnReRunAnalyse.disabled = isRunning;
    btnReRunAnalyse.textContent = isRunning ? "Running Clarification Analysis…" : analyseRunLabel(true);
    btnReRunAnalyse.onclick = async () => {
      // the record came without its files' contents (F5): they are read only for a Re-run
      let files = d.files_json;
      if (Array.isArray(files) && files.some(f => f && f.content_omitted) && d.id) {
        try { const r = await (await fetch(`/api/analyses/${d.id}?files=1`)).json(); if (r && r.ok) files = r.analysis.files_json; } catch (_) { /* the kept files are used */ }
      }
      reRunAnalysis(_analyseRow, d.company, files);
    };
  }
  $("analyseModal").classList.remove("hidden");
  if (d.analysis_json) { d.analysis_json._id = d.id; d.analysis_json._company = d.company || ""; }
  state.lastAnalysis = d.analysis_json;
  state.questionnaireAnswers = {};
  const recFiles = (Array.isArray(d.files_json) ? d.files_json : []).filter(f => f && f.filename && f.filename !== QA_LOG_FILENAME);
  showAnalysis($("modalBody"), d.analysis_json, _analyseRow, recFiles.length, recFiles.map(f => f.filename), true);
  wireQuestionnaireButtons();
}

async function reRunAnalysis(row, company, files) {
  // Batch C5: the company shown on the screen now, and its fit check, not the one from the last run
  const shown = ($("companyName")?.value || "").trim();
  if (shown) company = shown;
  if (!(await analyseFitCheckBusy(() => confirmFitBeforeSpend(row, "The clarification analysis", $("analyseCompanyProfileSelect")?.value || "")))) return;
  if (!(await confirmMissingDocuments(row, state.uploadedFiles))) return;
  let activeRow = { ...row };
  try {
    const source = row.source;
    const rid = row.resource_id;
    if (source && rid && source !== "custom") {   // a custom tender has no portal notice (404)
      const langParam = state.lang ? `?lang=${state.lang}` : "";
      const refreshUrl = `/api/tender/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${langParam}${langParam ? '&' : '?'}refresh=1`;
      const detailsRes = await fetch(refreshUrl);
      if (detailsRes.ok) {
        const freshData = await detailsRes.json();
        activeRow = mergeFreshTenderDetails(row, freshData);
        _analyseRow = activeRow;
      }
    }
  } catch (e) {
    console.warn("Failed to fetch fresh tender details for analysis re-run:", e);
  }

  const taskId = "analysis-" + rowKey(activeRow);
  if (state.tasks.find(t => t.id === taskId && t.status === "running")) {
    await showAlert("An analysis is already running for this tender.");
    return;
  }

  state.tasks = state.tasks.filter(t => t.id !== taskId);

  const task = {
    id: taskId,
    type: "analysis",
    title: activeRow.title || "Custom Tender",
    row: { ...activeRow },
    company: company || "",
    // N1: the files on screen when this window shows the tender's kept set; otherwise the server reads the kept ones
    files: (state._analyseFilesLoadedFor && state._analyseFilesLoadedFor === rowKey(activeRow)) ? (state.uploadedFiles || []) : (files || []),
    ...analyseKeptPayload(activeRow),
    status: "running",
    stage: 1,
    message: "Downloading and parsing tender documents...",
    elapsedSeconds: 0,
    startTime: Date.now(),
    analysis: null,
    docs_found: 0,
    docs_used: [],
    error: null
  };

  state.tasks.push(task);

  const panel = $("tasksPanel");
  if (panel) {
    state.tasksPanelUserClosed = false;
    panel.classList.remove("hidden");
    panel.classList.remove("tasks-panel--collapsed");
    const chevron = $("tasksPanelChevron");
    if (chevron) chevron.textContent = "▼";
  }
  updateTasksUI();

  const btnRun = $("btnRunAnalysis");
  if (btnRun) btnRun.classList.add("hidden");
  const btnReRun = $("btnReRunAnalysis");
  if (btnReRun) {
    btnReRun.classList.remove("hidden");
    btnReRun.disabled = true;
    btnReRun.textContent = "Analysing…";
  }

  _activeModalTaskId = task.id;

  // Show loading spinner in modalBody
  const loadBody = $("modalBody");
  const loadView = { lines: 4, layout: "column", textId: "analysisModalLoadingText", text: "⏳ Analysing tender...", steps: null,
    timerId: "analysisModalLoadingTimer", timer: "0.0", background: false };
  drawWsLoading(loadBody, loadView);

  const messages = [
    "⏳ Downloading and parsing tender documents...",
    "🧠 Dissecting evaluation criteria and weightings...",
    "🔍 Scanning for mandatory vs. desirable requirements...",
    "📝 Compiling checklist items and signable forms...",
    "💡 Formulating strategic bidder advice...",
    "✨ Preparing full analysis report..."
  ];
  let msgIdx = 0;
  const rotateInterval = setInterval(() => {
    if (!$("analysisModalLoadingText")) return;
    msgIdx = (msgIdx + 1) % messages.length;
    loadView.text = messages[msgIdx];
    tickWsLoading(loadBody, loadView);
  }, 3500);

  const startTime = Date.now();
  const timerInterval = setInterval(() => {
    loadView.timer = wsSeconds(startTime);
    tickWsLoading(loadBody, loadView);
  }, 100);

  try {
    const langParam = state.lang ? `?lang=${state.lang}` : "";
    refreshCreditsSoon();
    const { res, data } = await runAnalyseJob(langParam, { tender: activeRow, company: company || "", profile_id: tenderCompanyId(activeRow) || "", files: files || [], refresh: true });
    try { refreshCredits(); } catch (_) { /* badge only */ }  // round 2: the badge showed 59 with 53 left after a re-run
    if (!data.ok) throw analyseError(data, res.status);

    task.analysis = data.analysis;
    if (data.analysis && data.analysis.tender_deadline) applyKeptDeadline(task.row, data.analysis.tender_deadline);
    if (data.analysis_id) task.analysis._id = data.analysis_id;  // batch C4: the cards save to this run
    task.docs_found = data.docs_found || 0;
    task.docs_used = data.docs_used || [];
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    task.status = "completed";
    updateTasksUI();

    if (_activeModalTaskId === task.id) {
      if (data.analysis) data.analysis._company = company || "";
      state.lastAnalysis = data.analysis;
      state.questionnaireAnswers = {};
      showAnalysis($("modalBody"), data.analysis, activeRow, data.docs_found || 0, data.docs_used || []);
      wireQuestionnaireButtons();
    }
  } catch (err) {
    task.elapsedSeconds = (Date.now() - task.startTime) / 1000;
    task.status = "failed";
    task.error = String(err.message || err);
    task.errorHint = err.hint || "";
    task.errorKind = err.kind || "";
    updateTasksUI();
    if (_activeModalTaskId === task.id) {
      showAnalyseFailure(task);
    }
  } finally {
    clearInterval(rotateInterval);
    clearInterval(timerInterval);
    $("btnRunAnalysis")?.classList.add("hidden");
    if (_activeModalTaskId === task.id && btnReRun) {
      btnReRun.classList.remove("hidden");
      btnReRun.disabled = false;
      btnReRun.textContent = analyseRunLabel(true);
    }
  }
}

async function deleteHistoryItem(id) {
  try {
    const res = await fetch(`/api/analyses/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Failed to delete record");
    loadHistory();
  } catch (err) {
    await showAlert("Error deleting record: " + err.message);
  }
}


// React's file arrived while History was open: draw the list again with React (it looks the same)
window.addEventListener("tf:react-screens", () => {
  if ($("historyModal") && !$("historyModal").classList.contains("hidden") && state.historyItems) renderHistoryList();
});
