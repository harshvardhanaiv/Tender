/* Planning leads: UK planning applications as pre-tender private-sector opportunities.
   Kept out of app.js on purpose. Talks only to /api/planning/*, which serves data harvested
   nightly into Postgres, so nothing here waits on an external portal.
   Pricing (see planning_bp._is_free_request): the unfiltered list and paging are free; a keyword
   or filter search costs credits. The global fetch wrapper in app.js shows the credits dialog on 402. */
(function () {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const PER_PAGE = 25;

  const SIZE_LABEL = { Large: "Major", Medium: "Medium", Small: "Small" };
  const STATE_LABEL = {
    Permitted: "Approved",
    Conditions: "Approved with conditions",
    Undecided: "Awaiting decision",
    Rejected: "Refused",
    Withdrawn: "Withdrawn",
    Referred: "Referred",
    Unresolved: "Closed without decision",
    Other: "Status unknown",
  };
  const TYPE_LABEL = {
    Full: "Full application",
    Outline: "Outline application",
    Amendment: "Amendment",
    Conditions: "Discharge of conditions",
    Heritage: "Heritage",
    Trees: "Trees",
    Advertising: "Advertising",
    Telecoms: "Telecoms",
    Other: "Other",
  };
  // [breakdown key, label, maximum points] — mirrors etenders_scraper/planning/scoring.py
  const SCORE_PARTS = [
    ["size", "Scheme size", 35],
    ["state", "Decision", 22],
    ["type", "Application stage", 13],
    ["dwellings", "Dwellings", 17],
    ["recency", "Recency", 13],
  ];

  const view = {
    initialised: false,
    page: 1,
    pages: 0,
    total: 0,
    rows: [],
    selectedId: null,
    mode: "list", // "list" | "map"
    creditCost: null,
    creditsWarningShown: false,
    searchController: null,
    detailController: null,
    emptyShown: true, // the detail panel shows "Pick an application" (no lead or message in it)
  };

  // ── Formatting ──────────────────────────────────────────────────────────
  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Upstream URLs come from ~400 council systems; only ever link http(s).
  function safeUrl(value) {
    if (!value) return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch {
      return null;
    }
  }

  function fmtDate(iso) {
    if (!iso) return null;
    const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function fmtInt(n) {
    return n == null ? null : Number(n).toLocaleString("en-GB");
  }

  function scoreClass(score) {
    if (score >= 75) return "planning-score planning-score--high";
    if (score >= 45) return "planning-score planning-score--mid";
    return "planning-score";
  }

  function stateTagClass(state) {
    if (state === "Permitted" || state === "Conditions") return "planning-tag planning-tag--approved";
    if (state === "Rejected") return "planning-tag planning-tag--refused";
    return "planning-tag";
  }

  // [{cls, text, title}] for a lead's size, decision, type and low-value tags; tagsHtml draws them (as the React view does)
  function tagsModel(row) {
    const out = [];
    if (row.app_size) {
      out.push({ cls: row.app_size === "Large" ? "planning-tag planning-tag--major" : "planning-tag", text: SIZE_LABEL[row.app_size] || String(row.app_size) });
    }
    if (row.app_state) out.push({ cls: stateTagClass(row.app_state), text: STATE_LABEL[row.app_state] || String(row.app_state) });
    if (row.app_type) out.push({ cls: "planning-tag", text: TYPE_LABEL[row.app_type] || String(row.app_type) });
    if (row.low_value_reason === "minor_works") out.push({ cls: "planning-tag", text: "Minor works", title: "Householder-scale works that PlanIt sized as a larger scheme" });
    else if (row.low_value_reason === "paperwork") out.push({ cls: "planning-tag", text: "Paperwork", title: "Follow-up paperwork on an existing scheme" });
    return out;
  }

  function tagsHtml(list) {
    return list.map((t) => `<span class="${t.cls}"${t.title ? ` title="${esc(t.title)}"` : ""}>${esc(t.text)}</span>`).join("");
  }

  function tags(row) {
    return tagsHtml(tagsModel(row));
  }

  function leadParty(row) {
    return row.agent_company || row.applicant_company || row.agent_name || row.applicant_name || null;
  }

  // ── Filters ─────────────────────────────────────────────────────────────
  function isoDaysAgo(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  }

  // Resolved fresh off the live "measure from" control every time it's needed (search params,
  // the map's radius circle), rather than trusting the hidden lat/lng fields
  // bindDistanceFilter's own change handler is supposed to have kept in sync: selecting a city
  // updated the chip label correctly (syncChips() reads the select's live value) while the
  // hidden fields could still be stale, so a search silently kept using whichever location
  // (usually London, the "no value yet" fallback) they last held — the chip could say "Within
  // 50 mi of Dublin" while the request still went out for London. A single shared resolver
  // means there's only one copy of this logic left to keep in sync with itself.
  // Returns null when there's no active radius filter.
  function resolveDistanceFilter() {
    const form = byId("planningFilterBar");
    const radiusKm = parseFloat(form.elements.radius_km.value || "0");
    if (!(radiusKm > 0)) return null;

    const cityEl = byId("selPlanningLocationCity");
    const cityVal = cityEl ? cityEl.value : "";
    let lat = form.elements.lat.value;
    let lng = form.elements.lng.value;
    if (cityVal === "custom") {
      const txt = (byId("txtPlanningLocationCustom")?.value || "").trim();
      // The custom-location handler below has already resolved the text into the hidden lat/lng fields;
      // keep those rather than guessing again (and never fall back to London).
      const found = txt && !(lat && lng) ? resolveCustomBuyerLocation(txt) : null;
      if (found) { lat = found.lat; lng = found.lon; }
    } else if (cityVal && cityVal !== "gps" && cityVal !== "pin") {
      // "gps" and "pin" have no live source beyond what the Geolocation callback or the map pin already wrote into the
      // hidden fields, so they keep using those (lat/lng above); a pin used to fall back to London here.
      const preset = UK_BUYER_CITY_COORDS[cityVal.toLowerCase()] || UK_BUYER_CITY_COORDS["london"];
      lat = preset.lat;
      lng = preset.lon;
    }
    lat = parseFloat(lat) || 51.5074;
    lng = parseFloat(lng) || -0.1278;
    return { lat, lng, radiusKm };
  }

  function buildParams(page) {
    const form = byId("planningFilterBar");
    const params = new URLSearchParams();
    const add = (key, value) => {
      const v = (value ?? "").toString().trim();
      if (v) params.set(key, v);
    };

    add("q", form.elements.q.value);
    add("developer", form.elements.developer.value);
    add("country", form.elements.country.value);
    add("size", form.elements.size.value);
    add("state", form.elements.state.value);
    add("authority", form.elements.authority.value);

    const type = form.elements.type.value;
    // minor works and paperwork are listed unless the reader asks for new schemes only
    if (!type) params.set("include_low_value", "1");
    else if (type !== "__new__") add("type", type);

    const dwellings = parseInt(form.elements.min_dwellings.value, 10);
    if (dwellings > 0) params.set("min_dwellings", String(dwellings));

    const within = form.querySelector('input[name="submitted_within"]:checked')?.value;
    if (within) params.set("submitted_from", isoDaysAgo(parseInt(within, 10)));

    const sort = form.elements.sort.value;
    if (sort && sort !== "lead_score") params.set("sort", sort);

    // Only sent once a radius is actually set — the backend rejects lat/lng given with
    // radius_km<=0, and resolveDistanceFilter() itself returns null for that case.
    const distance = resolveDistanceFilter();
    if (distance) {
      add("lat", String(distance.lat));
      add("lng", String(distance.lng));
      add("radius_km", String(distance.radiusKm));
    }

    params.set("page", String(page));
    params.set("per_page", String(PER_PAGE));
    return params;
  }

  // Mirrors the server rule: anything beyond page/per_page/sort is a paid search.
  function isFilteredSearch(params) {
    for (const key of params.keys()) {
      if (!["page", "per_page", "sort", "include_low_value"].includes(key)) return true;
    }
    return false;
  }

  function setChip(id, text, isSet) {
    const chip = byId(id);
    if (!chip) return;
    const label = chip.querySelector(".tf-chip__text");
    if (label) label.textContent = text;
    chip.classList.toggle("is-set", Boolean(isSet));
  }

  function syncChips() {
    const form = byId("planningFilterBar");
    const dwellings = parseInt(form.elements.min_dwellings.value, 10) || 0;
    byId("lblPlanningDwellings").textContent = dwellings > 0 ? `${dwellings}+` : "Any";
    setChip("chipPlanningDwellings", dwellings > 0 ? `${dwellings}+ dwellings` : "Any dwellings", dwellings > 0);

    const checked = form.querySelector('input[name="submitted_within"]:checked');
    const within = checked?.value;
    setChip("chipPlanningDates", within ? `Submitted: ${checked.parentElement.textContent.trim().toLowerCase()}` : "Submitted any time", Boolean(within));

    const authority = form.elements.authority.value.trim();
    setChip("chipPlanningAuthority", authority || "All councils", Boolean(authority));

    const radius = parseFloat(byId("rngPlanningRadiusFilter")?.value || "0"); // slider is in miles
    const city = byId("selPlanningLocationCity");
    let place = city && city.selectedIndex >= 0 ? city.options[city.selectedIndex].text.replace(" (Default)", "") : "London";
    if (city && city.value === "custom") place = (byId("txtPlanningLocationCustom")?.value || "").trim() || "your postcode";
    if (city && city.value === "gps") place = "your location";
    setChip("chipPlanningDistance", radius > 0 ? `Within ${radius} mi of ${place}` : "Any distance", radius > 0);
  }

  function updateCreditNote() {
    const note = byId("planningCreditNote");
    if (!note || view.creditCost == null) return;
    note.textContent = view.creditCost > 0
      ? `Browsing free · filtered search ${view.creditCost} credit${view.creditCost === 1 ? "" : "s"}`
      : "";
  }

  // ── Messages, the count line, the figures and the empty panel ──────────
  // Plain models, drawn by the *Html views here or by frontend/src/screens/PlanningFrame.tsx (the same markup).
  const ACTION_LABEL = { retry: "Try again", upgrade: "See plans" };

  /** A message in the list or the detail panel: { text, error, action: "retry" | "upgrade" | null } */
  function messageHtml(m) {
    const action = m.action && ACTION_LABEL[m.action]
      ? `<div><button type="button" class="tf-chip" data-planning-action="${m.action}">${ACTION_LABEL[m.action]}</button></div>` : "";
    return `<div class="planning-alert${m.error ? " planning-alert--error" : ""}">${esc(m.text)}${action}</div>`;
  }

  /** A message as one line of plain text (a toast, the map's status line) */
  function messageText(m) {
    return (String(m.text || "").trim() + (m.action === "retry" ? " Try again." : "")).trim();
  }

  function drawMessage(el, m) {
    if (!window.TFDraw || !window.TFDraw("planningMessage", el, m)) el.innerHTML = messageHtml(m);
  }

  const SPIN_SVG = `<svg class="spin-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" style="vertical-align:-2px; margin-right:5px;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2 a10 10 0 0 1 10 10"></path></svg>`;

  /** The line above the list: { busy } while a search runs, else { text } */
  function countHtml(m) {
    return m.busy ? `${SPIN_SVG}Searching…` : esc(m.text || "");
  }

  function setCount(m) {
    const el = byId("planningResultsCount");
    if (el && (!window.TFDraw || !window.TFDraw("planningCount", el, m))) el.innerHTML = countHtml(m);
  }

  /** The three figure tiles above the list */
  function statsModel(data) {
    const n = (v) => (v == null ? "–" : fmtInt(v));
    return { label: `Major and medium ${data.includes_low_value ? "applications" : "schemes"}`,
      total: n(data.total), submitted: n(data.new_last_7_days), approved: n(data.approved_last_7_days) };
  }

  function statsHtml(m) {
    return `<div class="pl-stat"><span>${esc(m.label)}</span><b id="plStatTotal">${esc(m.total)}</b></div>` +
      `<div class="pl-stat"><span>Submitted in the last 7 days</span><b id="plStatSubmitted">${esc(m.submitted)}</b></div>` +
      `<div class="pl-stat"><span>Approved in the last 7 days</span><b id="plStatApproved">${esc(m.approved)}</b></div>`;
  }

  /** The detail panel before a lead is opened, with the note about the search company: { note } (null hides it) */
  function emptyHtml(m) {
    return `<div class="planning-empty">` +
      `<div id="planningProfileNote" class="planning-empty__note${m.note ? "" : " hidden"}" role="note">${esc(m.note || "")}</div>` +
      `<h3>Pick an application</h3>` +
      `<p>Each lead shows where it is in planning and why it scores the way it does, and names the applicant or agent where the council publishes one.</p>` +
      `<p class="planning-empty__note">Planning registers do not publish contract values, so none is shown or estimated.</p></div>`;
  }

  // ── Results ─────────────────────────────────────────────────────────────
  function showListMessage(m) {
    view.listShown = false;
    drawMessage(byId("planningResults"), m);
    byId("planningPager").classList.add("hidden");
  }

  /** What a failed search or lead says, as a message model (without `error`) */
  async function errorModel(res) {
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (res.status === 402) {
      return { text: `You need ${data.required ?? view.creditCost ?? 1} credit${data.required === 1 ? "" : "s"} for a filtered search and have ${data.balance ?? 0}. Clearing the filters shows the ranked list for free.` };
    }
    if (res.status === 403 && data.code === "PLAN_REQUIRED") {
      return { text: `Planning leads is part of the ${data.required_plan ?? ""} plan and above. You are on ${data.current_plan ?? ""}.`,
        action: typeof window.openPricingModal === "function" ? "upgrade" : null };
    }
    if (res.status === 429) return { text: "Too many searches in a short time. Wait a moment and try again." };
    if (res.status === 400) return { text: data.error || "That search could not be run." };
    return { text: `Planning leads could not be loaded (error ${res.status}). `, action: "retry" };
  }

  /* A list heading from a planning description: the legal preamble and long bracketed notes go, and it is
     cut at a word. The full wording stays in the tooltip and on the lead itself. */
  function leadHeadline(text, max = 110) {
    let t = String(text || "").replace(/\s+/g, " ").trim();
    t = t.replace(/\s*\((?:[^()]|\([^()]*\)){40,}\)/g, "");
    let prefix = "";
    const reserved = t.match(/^(?:approval of |application for (?:the )?(?:approval of )?)?reserved matters(?: application)?(?: (?:following|pursuant to) (?:the )?(?:outline )?(?:planning )?(?:application|permission|consent)(?: ref(?:erence)?\.?:?)?(?: [A-Z0-9][A-Z0-9\/.\-]*\d[A-Z0-9\/.\-]*)?)?[\s,:\-]*/i);
    if (reserved) { prefix = "Reserved matters: "; t = t.slice(reserved[0].length); }
    // "following Application CB/23/01719/VOC", left over after "Reserved matters"
    t = t.replace(/^(?:following|pursuant to) (?:the )?(?:outline )?(?:planning )?(?:application|permission|consent)(?: ref(?:erence)?\.?:?)? [A-Z0-9][A-Z0-9\/.\-]*\d[A-Z0-9\/.\-]*[\s,:\-]*/i, "");
    t = t.replace(/^(?:an? )?(?:(?:full|outline|hybrid|detailed) )?(?:planning )?application (?:is made )?(?:for|to) (?:the )?/i, "");
    t = t.replace(/^the proposed development (?:would |will )?(?:comprises?|consists?) (?:of )?/i, "");
    t = t.replace(/^(?:for|of|relating to) (?:the )?/i, "").trim();
    if (!t) return String(text || "").trim().slice(0, max);
    t = t.charAt(0).toUpperCase() + t.slice(1);
    if (t.length > max) t = t.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[\s,;:.\-]+$/, "") + "…";
    return prefix + t;
  }

  // The list as plain data: listHtml (below) and the React view (frontend/src/screens/Planning.tsx) draw the same markup from it.
  function listModel(rows, selectedId) {
    return {
      rows: (rows || []).map((row) => ({
        id: String(row.id ?? ""),
        active: row.id === selectedId,
        score: String(row.lead_score ?? "–"),
        scoreCls: scoreClass(row.lead_score),
        tags: tagsModel(row),
        desc: String(row.description || ""),
        head: String(leadHeadline(row.description) || row.address || "No description published"),
        addr: row.address && row.description ? String(row.address) : "",
        meta: [
          row.authority,
          fmtDate(row.start_date) && `Submitted ${fmtDate(row.start_date)}`,
          row.n_dwellings ? `${fmtInt(row.n_dwellings)} dwellings` : null,
        ].filter(Boolean).map(String),
        party: String(leadParty(row) || ""),
      })),
    };
  }

  function listHtml(m) {
    return m.rows.map((r) => `
        <button type="button" class="planning-lead${r.active ? " is-active" : ""}" data-id="${esc(r.id)}" aria-pressed="${r.active}">
          <span class="planning-lead__top">
            <span class="${r.scoreCls}" title="Lead score out of 100">${esc(r.score)}</span>
            ${tagsHtml(r.tags)}
          </span>
          <span class="planning-lead__desc" title="${esc(r.desc)}">${esc(r.head)}</span>
          ${r.addr ? `<span class="planning-lead__addr">${esc(r.addr)}</span>` : ""}
          <span class="planning-lead__meta">${r.meta.map((x) => `<span>${esc(x)}</span>`).join("")}</span>
          ${r.party ? `<span class="planning-lead__agent">${esc(r.party)}</span>` : ""}
        </button>`).join("");
  }

  // React keeps the rows (and the focused one) when only the open lead changes; the old page redraws them.
  function drawList() {
    const list = byId("planningResults");
    const m = listModel(view.rows, view.selectedId);
    if (!window.TFDraw || !window.TFDraw("planningList", list, m)) list.innerHTML = listHtml(m);
  }

  function renderResults() {
    const list = byId("planningResults");
    setCount({ text: view.total === 0
      ? "No matching applications"
      : `${fmtInt(view.total)} application${view.total === 1 ? "" : "s"}` });

    if (!view.rows.length) {
      showListMessage({ text: "No applications match these filters. Try a wider date range, another nation, or clear the filters." });
      return;
    }

    view.listShown = true;
    drawList();

    const pager = byId("planningPager");
    pager.classList.toggle("hidden", view.pages <= 1);
    byId("planningPageLabel").textContent = `Page ${fmtInt(view.page)} of ${fmtInt(view.pages)}`;
    byId("btnPlanningPrev").disabled = view.page <= 1;
    byId("btnPlanningNext").disabled = view.page >= view.pages;
  }

  async function search(page = 1) {
    syncChips();
    const params = buildParams(page);
    const filtered = isFilteredSearch(params);
    syncUrl();

    // The summary banner ("X schemes across the UK...") used to come only from the unfiltered
    // /api/planning/stats call made once at load (loadStats()) and just got hidden whenever a
    // filter narrowed the list below, rather than show a stale UK-wide figure. /api/planning/stats
    // now takes the same filters /api/planning/search does, so refresh it with the current filters
    // (or restore the unfiltered banner once they're cleared) instead of hiding it. Not awaited --
    // this is a secondary figure and shouldn't delay the actual results rendering below.
    updateLeadsBanner(filtered, params);

    // A filtered search charges a credit the instant it runs (see _is_free_request in
    // planning_bp.py) -- previously with no warning before that happened, so credits could
    // disappear without the user realising a keyword/filter (rather than browsing/paging) was
    // what triggered it. Ask once per Planning Leads session, not on every filter tweak after
    // that -- re-confirming each time would be far more annoying than it's worth.
    if (page === 1 && filtered && view.creditCost > 0 && !view.creditsWarningShown) {
      view.creditsWarningShown = true; // set before awaiting so a second search fired while this
                                        // dialog is still open doesn't stack another one
      const proceed = await window.showConfirm(
        `Filtered searches cost ${view.creditCost} credit${view.creditCost === 1 ? "" : "s"} each. ` +
        `Browsing the unfiltered list and paging through it stays free.`,
        "This search will use credits",
        { okText: "Search anyway", cancelText: "Clear filters instead", danger: false }
      );
      if (!proceed) {
        view.creditsWarningShown = false; // they didn't actually search yet -- ask again next time
        byId("planningFilterBar").reset();
        return search(1);
      }
    }

    view.searchController?.abort();
    const controller = new AbortController();
    view.searchController = controller;

    const list = byId("planningResults");
    list.setAttribute("aria-busy", "true");
    setCount({ busy: true });

    try {
      const res = await fetch(`/api/planning/search?${params}`, { signal: controller.signal });
      if (controller !== view.searchController) return;
      if (!res.ok) {
        setCount({ text: "" });
        showListMessage({ ...(await errorModel(res)), error: true });
        return;
      }
      const data = await res.json();
      if (controller !== view.searchController) return;
      Object.assign(view, { rows: data.results, total: data.total, page: data.page, pages: data.pages });
      renderResults();
      // the lead open in the detail panel is not in a new list: clear it rather than show a scheme the search does not contain (PN2)
      if (page === 1 && view.selectedId && !view.rows.some((r) => r.id === view.selectedId)) clearDetail();
      list.scrollTop = 0;
      if (view.mode === "map" && page === 1) loadMap();
      if (page === 1 && filtered && view.creditCost > 0 && typeof window.refreshCredits === "function") {
        window.refreshCredits();
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      setCount({ text: "" });
      showListMessage({ text: "Could not reach TenderFlow. Check your connection. ", action: "retry", error: true });
    } finally {
      if (controller === view.searchController) list.removeAttribute("aria-busy");
    }
  }

  // ── Detail ──────────────────────────────────────────────────────────────
  // [label, value] pairs with a value; an empty one is left out (as the old fact() did)
  function facts(pairs) {
    return pairs.filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]);
  }

  const CAP_LABEL = { minor_works: "Minor works cap", paperwork: "Paperwork cap", consultation: "Consultation / screening cap" };

  /* The open lead as plain data. ui holds what the page changes after drawing: tracked and trackBusy (the Track lead
     button), findBusy and findNote (Find the applicant). detailHtml and the React view draw the same markup from it. */
  function detailModel(app, ui) {
    ui = ui || {};
    const b = app.lead_score_breakdown || {};
    const description = String(app.description || "No description published");
    const location = [app.address, app.postcode && !String(app.address || "").includes(app.postcode) ? app.postcode : null]
      .filter(Boolean).join(", ");
    const people = facts([
      ["Agent", app.agent_company],
      ["Agent contact", app.agent_name],
      ["Agent address", app.agent_address],
      ["Applicant", app.applicant_company
        ? app.applicant_company + (app.applicant_source === "description" ? " (named in the application's description)" : "")
        : app.applicant_name || (app.agent_company || app.agent_name ? "Not published: only the agent is named" : "")],
      ["Case officer", app.case_officer],
    ]);
    const cap = Number(b.cap) || 0;
    return {
      id: String(app.id ?? ""),
      title: description,
      score: String(app.lead_score ?? "–"),
      scoreCls: scoreClass(app.lead_score),
      tags: tagsModel(app),
      links: [
        [safeUrl(app.detail_url), "View on council portal", true],
        [safeUrl(app.docs_url), "Documents", false],
        [safeUrl(app.planit_url), "PlanIt record", false],
      ].filter(([href]) => href).map(([href, label, primary]) => ({ href, label, primary })),
      tracked: Boolean(ui.tracked),
      trackBusy: Boolean(ui.trackBusy),
      trackNote: ui.tracked ? TRACK_NOTE : "",
      // Proposals run to hundreds of words. The heading is clamped to three lines; when it would be cut, the full text follows as ordinary body copy.
      proposal: description.length > 220 ? description : "",
      scheme: facts([
        ["Location", location],
        ["Planning authority", app.authority],
        ["Nation", app.country],
        ["Ward", app.ward_name],
        ["Dwellings", fmtInt(app.n_dwellings)],
        ["Council reference", app.uid],
        ["Planning Portal reference", app.planning_portal_id],
        ["Decision", app.decision],
      ]),
      timeline: facts([
        ["Submitted", fmtDate(app.start_date)],
        ["Consultation ends", fmtDate(app.consultation_end_date)],
        ["Target decision", fmtDate(app.target_decision_date)],
        ["Decided", fmtDate(app.decided_date)],
      ]),
      people,
      askApplicant: !(app.applicant_company || app.applicant_name),
      findBusy: Boolean(ui.findBusy),
      findNote: ui.findNote == null ? "Asks the council's own page who the applicant is. Many councils show only the agent." : String(ui.findNote),
      leadScore: String(app.lead_score ?? ""),
      scoreRows: SCORE_PARTS.map(([key, label, max]) => {
        const pts = Number(b[key]) || 0;
        return { label, pts, pct: Math.max(0, Math.min(100, (pts / max) * 100)) };
      }),
      cap: cap ? { label: CAP_LABEL[app.low_value_reason] || "Capped at 100", pts: cap } : null,
      nearby: (app.nearby || []).map((n) => ({
        id: String(n.id ?? ""),
        dist: (n.distance_km / 1.609344).toFixed(1),
        desc: String(n.description || "No description"),
      })),
    };
  }

  function factsHtml(list) {
    return list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
  }

  function scoreHtml(m) {
    const rows = m.scoreRows.map((r) => `
        <div class="planning-score-row">
          <span class="planning-score-row__label">${esc(r.label)}</span>
          <span class="planning-score-row__bar" aria-hidden="true"><span class="planning-score-row__fill" style="width:${r.pct}%"></span></span>
          <span class="planning-score-row__pts">${r.pts}</span>
        </div>`);
    if (m.cap) {
      rows.push(`
        <div class="planning-score-row planning-score-row--cap">
          <span class="planning-score-row__label">${esc(m.cap.label)}</span>
          <span></span>
          <span class="planning-score-row__pts">${m.cap.pts}</span>
        </div>`);
    }
    return `
      <section class="planning-section">
        <h4>Lead score: ${esc(m.leadScore)} / 100</h4>
        <div class="planning-score-rows">${rows.join("")}</div>
        <p class="planning-score-note">A ranking, not a value estimate. Larger, approved, early-stage and recent schemes rank higher. Householder-scale works and follow-up paperwork such as discharge of conditions are capped at 30; screening, scoping and Habitats Regulations consultations at 25.</p>
      </section>`;
  }

  function detailHtml(m) {
    const links = m.links.map((l) =>
      `<a class="planning-link${l.primary ? " planning-link--primary" : ""}" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`
    ).join("");
    const nearby = m.nearby.map((n) => `
      <li><button type="button" data-id="${esc(n.id)}">
        <span class="planning-nearby__dist">${esc(n.dist)} mi</span>
        <span class="planning-nearby__desc">${esc(n.desc)}</span>
      </button></li>`).join("");
    return `
      <h3 class="planning-detail__title">${esc(m.title)}</h3>
      <div class="planning-detail__tags">
        <span class="${m.scoreCls}" title="Lead score out of 100">${esc(m.score)}</span>
        ${tagsHtml(m.tags)}
      </div>
      <div class="planning-detail__actions">${links}<button type="button" class="planning-link" data-planning-action="track" data-id="${esc(m.id)}" aria-pressed="${m.tracked}"${m.trackBusy ? " disabled" : ""}>${m.tracked ? "Tracking ✓ (stop)" : "Track lead"}</button></div>
      <p class="planning-track-note${m.tracked ? "" : " hidden"}" id="planningTrackNote">${esc(m.trackNote)}</p>
      ${m.proposal ? `<section class="planning-section"><h4>Proposal</h4><p class="planning-proposal">${esc(m.proposal)}</p></section>` : ""}

      <section class="planning-section">
        <h4>Scheme</h4>
        <dl class="planning-facts">${factsHtml(m.scheme)}</dl>
      </section>

      <section class="planning-section">
        <h4>Timeline</h4>
        <dl class="planning-facts">${factsHtml(m.timeline)}</dl>
      </section>

      ${m.people.length ? `<section class="planning-section"><h4>Who is involved</h4><dl class="planning-facts">${factsHtml(m.people)}</dl>${
        m.askApplicant ? `<p class="planning-track-note"><button type="button" class="planning-link" data-planning-action="find-applicant" data-id="${esc(m.id)}"${m.findBusy ? " disabled" : ""}>Find the applicant</button> <span id="planningFindNote">${esc(m.findNote)}</span></p>` : ""}</section>` : ""}
      ${scoreHtml(m)}
      ${m.nearby.length ? `<section class="planning-section"><h4>Other schemes within 1.2 mi</h4><ul class="planning-nearby">${nearby}</ul></section>` : ""}

      <p class="planning-source">Source: UK PlanIt, from the council's public planning register. Planning registers do not publish contract values, so none is shown or estimated. Check the council portal before relying on any detail.</p>`;
  }

  /* Draws the open lead (view.detail) with its current ui state. React redraws only what changed, so a focused button keeps
     its focus. Without React a new lead is written as HTML, and a ui change (patch) updates just those buttons and notes. */
  function drawDetail(patch) {
    const panel = byId("planningDetail");
    if (!view.detail) return;
    const m = detailModel(view.detail, view.detailUi);
    if (window.TFDraw && window.TFDraw("planningDetail", panel, m)) return;
    if (!patch) { panel.innerHTML = detailHtml(m); return; }
    const track = panel.querySelector('[data-planning-action="track"]');
    if (track) {
      track.textContent = m.tracked ? "Tracking ✓ (stop)" : "Track lead";
      track.setAttribute("aria-pressed", String(m.tracked));
      track.disabled = m.trackBusy;
    }
    const note = byId("planningTrackNote");
    if (note) { note.textContent = m.trackNote; note.classList.toggle("hidden", !m.tracked); }
    const find = panel.querySelector('[data-planning-action="find-applicant"]');
    if (find) find.disabled = m.findBusy;
    const findNote = byId("planningFindNote");
    if (findNote) findNote.textContent = m.findNote;
  }

  function renderDetail(app) {
    view.detail = app;
    view.emptyShown = false;
    view.detailUi = {};
    drawDetail();
    byId("planningDetail").scrollTop = 0;
  }

  // a change to the open lead's buttons or notes (id: only if that lead is still the one open)
  function setDetailUi(id, patch) {
    if (!view.detail || String(view.detail.id) !== String(id) || view.selectedId !== id) return;
    Object.assign(view.detailUi, patch);
    drawDetail(true);
  }

  // ── Track lead: into Pipeline, with an alert at each later stage (re-test 3 PN3) ─────────────────
  // Asks the server to read the council's own page for the applicant (one request); a company found is kept, so it is asked once.
  async function findApplicant(btn) {
    if (!btn || btn.disabled) return;
    const id = btn.dataset.id;
    const failed = "Could not look this up just now. Open the council's record from the link above.";
    setDetailUi(id, { findBusy: true, findNote: "Asking the council's page…" });
    try {
      const res = await fetch(`/api/planning/application/${id.split("/").map(encodeURIComponent).join("/")}/find-applicant`, { method: "POST" });
      const data = res.ok ? await res.json() : null;
      if (!data) { setDetailUi(id, { findBusy: false, findNote: failed }); return; }
      if (data.applicant) {
        setDetailUi(id, { findNote: "" });
        if (view.selectedId === id) showDetail(id);
      } else {
        setDetailUi(id, { findNote: data.reason || "No applicant is published." });
      }
    } catch (err) {
      setDetailUi(id, { findBusy: false, findNote: failed });
    }
  }

  const trackPath = (id) => `/api/planning/track/${id.split("/").map(encodeURIComponent).join("/")}`;
  const TRACK_NOTE = "In your Pipeline. You will be alerted when it is decided, when its conditions are discharged and when work starts on site (the last two are read from other applications at the same address, as the register has no field for them).";

  async function loadTrackState(id) {
    try {
      const res = await fetch(trackPath(id));
      if (res.ok && view.selectedId === id) setDetailUi(id, { tracked: Boolean((await res.json()).tracked) });
    } catch (_) { /* the button still works */ }
  }

  async function toggleTrack(btn) {
    const id = btn.dataset.id;
    const on = btn.getAttribute("aria-pressed") !== "true";
    setDetailUi(id, { trackBusy: true });
    try {
      const res = await fetch(trackPath(id), { method: on ? "POST" : "DELETE" });
      if (res.ok) {
        setDetailUi(id, { tracked: on });
        if (on) window.showToast?.("Added to your Pipeline. You will be alerted at each stage.");
        else window.showToast?.("Removed from your Pipeline.");
        if (typeof window.loadPipeline === "function") window.loadPipeline();
      } else {
        window.showToast?.(messageText(await errorModel(res)) || "Could not track this lead.");
      }
    } catch (_) {
      window.showToast?.("Could not reach TenderFlow. Check your connection.");
    } finally {
      setDetailUi(id, { trackBusy: false });
    }
  }

  // The search and the open lead are in the address (/planning?q=care+home&lead=<id>), so a reload or a shared link returns to them.
  function syncUrl() {
    try {
      if (!(location.pathname === "/planning" || location.pathname === "/planning/") || byId("planningLeadsModal")?.classList.contains("hidden")) return;
      const q = (byId("planningFilterBar")?.elements.q.value || "").trim();
      const u = new URLSearchParams();
      if (q) u.set("q", q);
      if (view.selectedId) u.set("lead", view.selectedId);
      const qs = u.toString();
      history.replaceState(null, "", "/planning" + (qs ? "?" + qs : ""));
    } catch (_) { /* no history */ }
  }

  function clearDetail() {
    view.selectedId = null;
    view.detail = null;
    syncUrl();
    view.detailController?.abort();
    const panel = byId("planningDetail");
    view.emptyShown = true;
    panel.removeAttribute("aria-busy");
    profileNote();
  }

  async function showDetail(id) {
    view.selectedId = id;
    syncUrl();
    const list = byId("planningResults");
    if (!(view.listShown && window.TFDraw && window.TFDraw("planningList", list, listModel(view.rows, id)))) {
      list.querySelectorAll(".planning-lead").forEach((el) => {
        const active = el.dataset.id === id;
        el.classList.toggle("is-active", active);
        el.setAttribute("aria-pressed", String(active));
      });
    }

    view.detailController?.abort();
    const controller = new AbortController();
    view.detailController = controller;
    const panel = byId("planningDetail");
    panel.setAttribute("aria-busy", "true");

    try {
      // Encode each segment but keep the slashes: PlanIt ids look like "Leeds/26/01234/FU".
      const path = id.split("/").map(encodeURIComponent).join("/");
      const res = await fetch(`/api/planning/application/${path}`, { signal: controller.signal });
      if (controller !== view.detailController) return;
      if (!res.ok) {
        view.detail = null;
        view.emptyShown = false;
        drawMessage(panel, res.status === 404
          ? { text: "This application is no longer available.", error: true }
          : { ...(await errorModel(res)), error: true });
        return;
      }
      renderDetail(await res.json());
      loadTrackState(id);
      // On narrow screens the detail panel sits below the list; bring it into view.
      if (window.matchMedia("(max-width: 760px)").matches) panel.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (err) {
      if (err.name !== "AbortError") {
        view.detail = null;
        view.emptyShown = false;
        drawMessage(panel, { text: "Could not load this application. Check your connection.", error: true });
      }
    } finally {
      if (controller === view.detailController) panel.removeAttribute("aria-busy");
    }
  }

  // ── Map ─────────────────────────────────────────────────────────────────
  // Pins come from /api/planning/map: the same filters as the list, capped at the server's
  // max_points, optionally limited to the visible box ("Search this area").
  const mapState = { leaflet: null, layer: null, controller: null, moving: false, radiusCircle: null };

  function scoreBand(score) {
    return score >= 75 ? "high" : score >= 45 ? "mid" : "low";
  }

  function pinIcon(point) {
    const size = point.app_size === "Large" ? 22 : 15;
    return L.divIcon({
      className: `planning-pin planning-pin--${scoreBand(point.lead_score)}`,
      html: '<span class="planning-pin__dot"></span>',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }

  function popupHtml(point) {
    const meta = [point.authority, point.agent_company].filter(Boolean).map(esc).join(" · ");
    return `
      <div class="planning-popup">
        <div class="planning-popup__top"><span class="${scoreClass(point.lead_score)}" title="Lead score out of 100">${esc(point.lead_score ?? "–")}</span>${tags(point)}</div>
        <div class="planning-popup__desc">${esc(point.description || point.address || "No description published")}</div>
        <div class="planning-popup__meta">${esc(point.address || "")}${meta ? `<br>${meta}` : ""}</div>
        <button type="button" class="planning-popup__open" data-map-open="${esc(point.id)}">Open details</button>
      </div>`;
  }

  function setMapStatus(text) {
    byId("planningMapStatus").textContent = text || "";
  }

  function ensureMap() {
    if (mapState.leaflet) return true;
    // the map library loads after the page: the map is drawn once it is in
    if (typeof L === "undefined" && window.tfWhenLeaflet && window.tfWhenLeaflet(() => { if (view.mode === "map") setMode("map"); })) {
      setMapStatus("Loading the map…");
      return false;
    }
    if (typeof L === "undefined") {
      setMapStatus("The map library failed to load. Check your connection and reload the page.");
      return false;
    }
    // Framed to the UK (not a Europe-wide view) so the map always opens where the data
    // actually is -- matters most here because, unlike the Buyer/Supplier maps, there can be a
    // visible gap between this initial paint and loadMap()'s fitBounds() resolving (network
    // latency, or a load that errors/aborts before it fits).
    //
    // A fixed center+zoom was tried here first, but planningMapCard's actual size varies with
    // the browser window (and Windows display scaling), and a wide window showed as much
    // Scandinavia as the earlier fitBounds() attempt did -- a fixed zoom number only suits the
    // one aspect ratio it was picked for. fitBounds() itself was the very first thing tried and
    // was ruled out for a different reason: Leaflet's default zoomSnap (1) rounds the computed
    // zoom *down* to the nearest whole level to guarantee the box still fits, and for the
    // UK+IE box's aspect ratio that rounding alone lost almost a full zoom level (opened on
    // France/Germany/Scandinavia too). zoomSnap: 0.25 removes that rounding penalty, and
    // dropping Shetland from the default box (a small, remote archipelago ~2° further north
    // than mainland Scotland, that stretches the box's height far more than its width) keeps
    // the box's own aspect ratio closer to a typical wide container, so fitBounds can zoom in
    // further before it runs out of the box's shorter dimension. Confirmed across three
    // container shapes (this session's ~700px-wide card, an earlier ~600px-wide one, and a
    // deliberately extra-wide 900px one): the UK is the clear, dominant focus in all three,
    // with only a sliver of the nearest coastline beyond it -- real applications are never
    // limited to this box, since loadMap()'s own fitBounds() to the actual pins (below) takes
    // over the moment data loads, Shetland included if that's where the results are.
    const leaflet = L.map("planningMap", { scrollWheelZoom: true, minZoom: 5, zoomSnap: 0.25 })
      .fitBounds([[49.85, -7.8], [59.4, 2.0]]);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(leaflet);
    mapState.layer = typeof L.markerClusterGroup === "function"
      ? L.markerClusterGroup({ maxClusterRadius: 40, showCoverageOnHover: false })
      : L.layerGroup();
    mapState.layer.addTo(leaflet);
    // After the user pans or zooms, offer to re-query for what is now on screen.
    leaflet.on("moveend", () => {
      if (mapState.moving || view.mode !== "map") return;
      byId("btnPlanningSearchArea").classList.remove("hidden");
    });
    leaflet.getContainer().addEventListener("click", (event) => {
      const id = event.target.closest("[data-map-open]")?.dataset.mapOpen;
      if (!id) return;
      setMode("list");
      showDetail(id);
    });
    mapState.leaflet = leaflet;
    return true;
  }

  function mapParams(useBounds) {
    const params = buildParams(1);
    ["page", "per_page", "sort"].forEach((key) => params.delete(key));
    if (useBounds) {
      const b = mapState.leaflet.getBounds();
      params.set("south", b.getSouth().toFixed(5));
      params.set("west", b.getWest().toFixed(5));
      params.set("north", b.getNorth().toFixed(5));
      params.set("east", b.getEast().toFixed(5));
    }
    return params;
  }

  async function loadMap({ useBounds = false } = {}) {
    if (!ensureMap()) return;
    mapState.controller?.abort();
    const controller = new AbortController();
    mapState.controller = controller;
    byId("btnPlanningSearchArea").classList.add("hidden");
    setMapStatus("Loading map…");
    try {
      const res = await fetch(`/api/planning/map?${mapParams(useBounds)}`, { signal: controller.signal });
      if (controller !== mapState.controller) return;
      if (!res.ok) {
        setMapStatus(messageText(await errorModel(res)));
        return;
      }
      const data = await res.json();
      if (controller !== mapState.controller) return;

      mapState.layer.clearLayers();
      const latlngs = [];
      for (const point of data.points) {
        const label = `${point.lead_score ?? "–"} score: ${point.address || point.description || point.id}`;
        const marker = L.marker([point.latitude, point.longitude], {
          icon: pinIcon(point), keyboard: true, title: label, alt: label, riseOnHover: true,
        });
        // Pan far enough that the popup clears the status pill and "Search this area" button.
        marker.bindPopup(popupHtml(point), { maxWidth: 280, autoPanPaddingTopLeft: [10, 96], autoPanPaddingBottomRight: [10, 10] });
        mapState.layer.addLayer(marker);
        latlngs.push([point.latitude, point.longitude]);
      }

      if (!data.points.length) {
        setMapStatus(useBounds
          ? "No applications with a location in this area. Zoom out or move the map."
          : "No applications with a location match these filters.");
      } else if (data.capped) {
        setMapStatus(`Showing the top ${fmtInt(data.shown)} of ${fmtInt(data.total_with_location)} with a location. Zoom in and press “Search this area” to see more.`);
      } else {
        setMapStatus(`${fmtInt(data.total_with_location)} application${data.total_with_location === 1 ? "" : "s"} with a location`);
      }

      // Draw the "measure from" radius as a circle, same idea as the Buyer/Supplier maps' own
      // search-area overlay, so it's visible which pins are actually inside the filter vs. just
      // near it.
      if (mapState.radiusCircle) {
        mapState.leaflet.removeLayer(mapState.radiusCircle);
        mapState.radiusCircle = null;
      }
      const distance = resolveDistanceFilter();
      if (distance) {
        mapState.radiusCircle = L.circle([distance.lat, distance.lng], {
          radius: distance.radiusKm * 1000, // km -> metres
          color: "#2563eb",
          weight: 1.5,
          fillColor: "#2563eb",
          fillOpacity: 0.06,
        }).addTo(mapState.leaflet);
      }

      // A fresh filter search fits the pins (and the radius circle, so it's never cut off);
      // "Search this area" keeps the view where the user put it.
      if (!useBounds && latlngs.length) {
        const fitTo = mapState.radiusCircle
          ? L.latLngBounds(latlngs).extend(mapState.radiusCircle.getBounds())
          : L.latLngBounds(latlngs);
        mapState.moving = true;
        mapState.leaflet.once("moveend", () => { mapState.moving = false; });
        mapState.leaflet.fitBounds(fitTo, { padding: [30, 30], maxZoom: 13 });
        if (mapState.leaflet.getZoom() < 6) {
          mapState.leaflet.setZoom(6);
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") setMapStatus("Could not load the map. Check your connection and try again.");
    }
  }

  function setMode(mode) {
    view.mode = mode;
    const isMap = mode === "map";
    byId("planningMapCard").classList.toggle("hidden", !isMap);
    document.querySelector(".planning-workspace")?.classList.toggle("is-map-mode", isMap);
    byId("planningDetail").classList.toggle("hidden", isMap);
    for (const [id, m] of [["btnPlanningViewList", "list"], ["btnPlanningViewMap", "map"]]) {
      const btn = byId(id);
      btn.classList.toggle("is-active", m === mode);
      btn.setAttribute("aria-pressed", String(m === mode));
    }
    if (isMap) {
      if (!ensureMap()) return;
      // Leaflet measures its box once; it was hidden until now, so ensureMap()'s own fitBounds
      // (called the instant the box became visible, before the browser has reflowed) computed
      // its zoom against a stale/zero-size box -- opening zoomed out to Europe instead of the
      // UK. invalidateSize() alone only fixes tile rendering for the corrected size; it doesn't
      // redo that fit, so re-run the same UK-framing fitBounds once the box has a real size.
      setTimeout(() => {
        mapState.leaflet.invalidateSize();
        mapState.leaflet.fitBounds([[49.85, -7.8], [59.4, 2.0]]);
      }, 0);
      loadMap();
    }
  }

  // ── Setup ───────────────────────────────────────────────────────────────
  // Live test 14 Dec: the three tiles above the list fetched their own figures (major and medium schemes only, never
  // filtered) while this line counted applications as the list does, so they disagreed (36,122 vs 72,596). Both now
  // show the one answer, for the same filters as the list.
  function renderStatTiles(data) {
    const box = byId("planningStats");
    if (!box) return;
    const m = statsModel(data);
    if (!window.TFDraw || !window.TFDraw("planningStats", box, m)) box.innerHTML = statsHtml(m);
    box.classList.remove("is-empty");
  }

  let bannerSeq = 0;   // only the newest request draws: an earlier UK-wide answer must not overwrite a filtered one
  function renderLeadsBannerText(data, scopeLabel) {
    renderStatTiles(data);
    if (!data.total) return;
    const updated = data.last_updated ? ` · updated ${fmtDate(data.last_updated)}` : "";
    byId("planningLeadsSub").textContent =
      `${fmtInt(data.total)} major and medium ${data.includes_low_value ? "applications" : "schemes"} ${scopeLabel} · ${fmtInt(data.new_last_7_days)} submitted and ${fmtInt(data.approved_last_7_days)} approved in the last 7 days${updated}`;
    byId("planningLeadsSub").classList.remove("hidden");
  }

  // A plain "country=England" (or a handful of nations) reads naturally as "in England"; any
  // other filter combination (keyword, authority, dwellings, dates...) falls back to a generic
  // label rather than trying to describe every possible combination.
  function leadsBannerScopeLabel(params) {
    const nonCountryKeys = [...params.keys()].filter((k) => !["page", "per_page", "sort", "country", "include_low_value"].includes(k));
    const countries = params.getAll("country");
    if (nonCountryKeys.length === 0 && countries.length > 0) {
      return `in ${countries.join(" and ")}`;
    }
    return "matching your filters";
  }

  async function loadStats(includeLowValue = true, draw = true) {
    const seq = draw ? ++bannerSeq : 0;
    try {
      const res = await fetch(`/api/planning/stats${includeLowValue ? "?include_low_value=1" : ""}`);
      if (!res.ok) return;
      const data = await res.json();
      view.creditCost = data.credit_cost_per_search;
      updateCreditNote();
      if (draw && seq === bannerSeq) renderLeadsBannerText(data, "across the UK");
    } catch { /* the subheading keeps its default text */ }
  }

  // Keeps the summary banner in sync with the same filters the results list below uses --
  // called on every search() rather than only hidden under a filter, so it shows a real,
  // correctly-scoped figure (e.g. "8,422 ... in England") instead of going blank.
  async function updateLeadsBanner(filtered, params) {
    if (!filtered) {
      loadStats(params.has("include_low_value"));
      return;
    }
    const seq = ++bannerSeq;
    try {
      const res = await fetch(`/api/planning/stats?${params}`);
      if (!res.ok) return;
      const data = await res.json();
      if (seq === bannerSeq) renderLeadsBannerText(data, leadsBannerScopeLabel(params));
    } catch { /* leave whatever the banner last showed */ }
  }

  async function loadAuthorities() {
    try {
      const res = await fetch("/api/planning/authorities");
      if (!res.ok) return;
      const { authorities } = await res.json();
      byId("dlPlanningAuthorities").innerHTML = authorities
        .map((a) => `<option value="${esc(a.authority)}">${esc(a.country || "")}</option>`)
        .join("");
    } catch { /* typing a council name still works without suggestions */ }
  }

  function bind() {
    const form = byId("planningFilterBar");

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      search(1);
    });
    // Dropdowns, the dwellings slider (on release) and date presets apply at once.
    form.addEventListener("change", (event) => {
      if (event.target.matches("select, input[type=range], input[type=radio]")) search(1);
    });
    form.addEventListener("input", (event) => {
      if (event.target.matches("input[type=range]")) syncChips();
    });

    byId("btnPlanningClear").addEventListener("click", () => {
      form.reset();
      search(1);
    });

    byId("btnPlanningViewList").addEventListener("click", () => setMode("list"));
    byId("btnPlanningViewMap").addEventListener("click", () => setMode("map"));
    byId("btnPlanningSearchArea").addEventListener("click", () => loadMap({ useBounds: true }));

    byId("btnPlanningPrev").addEventListener("click", () => search(view.page - 1));
    byId("btnPlanningNext").addEventListener("click", () => search(view.page + 1));

    byId("planningResults").addEventListener("click", (event) => {
      const lead = event.target.closest(".planning-lead");
      if (lead) showDetail(lead.dataset.id);
    });
    byId("planningDetail").addEventListener("click", (event) => {
      const nearby = event.target.closest(".planning-nearby button");
      if (nearby) showDetail(nearby.dataset.id);
    });

    document.getElementById("planningLeadsModal").addEventListener("click", (event) => {
      const action = event.target.closest("[data-planning-action]")?.dataset.planningAction;
      if (action === "retry") search(view.page || 1);
      if (action === "track") toggleTrack(event.target.closest("[data-planning-action]"));
      if (action === "find-applicant") findApplicant(event.target.closest("[data-planning-action]"));
      if (action === "upgrade") window.openPricingModal?.();
    });

    byId("planningLeadsClose").addEventListener("click", closePlanningLeads);
    byId("btnPlanningLeads")?.addEventListener("click", openPlanningLeads);

    bindDistanceFilter(form);
  }

  // ── DISTANCE FILTER (mirrors Buyer/Supplier Intelligence's location picker;
  //    UK_BUYER_CITY_COORDS / resolveCustomBuyerLocation are defined in app.js, which loads
  //    before this file and shares its top-level scope) ──────────────────────
  function bindDistanceFilter(form) {
    const rngRadius = byId("rngPlanningRadiusFilter");
    const lblRadius = byId("lblPlanningRadiusVal");
    const btnGps = byId("btnPlanningUseBrowserLocation");
    const selCity = byId("selPlanningLocationCity");
    const txtCustom = byId("txtPlanningLocationCustom");
    const lblStatus = byId("lblPlanningLocationStatus");
    const hidLat = form.elements.lat;
    const hidLng = form.elements.lng;
    const hidRadius = form.elements.radius_km;

    if (rngRadius) {
      rngRadius.addEventListener("input", () => {
        const val = parseFloat(rngRadius.value || "0"); // slider is in miles
        hidRadius.value = val > 0 ? window.milesToKm(val) : 0; // radius_km stays in km for the API
        if (lblRadius) lblRadius.textContent = val > 0 ? `${val} mi` : "Any distance";
      });
    }

    if (btnGps) {
      btnGps.addEventListener("click", () => {
        tfRequestGpsLocation(btnGps, lblStatus, (pos) => {
          const lat = pos.coords.latitude, lon = pos.coords.longitude;
          hidLat.value = lat;
          hidLng.value = lon;
          if (lblStatus) tfLocationNote(lblStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${lat.toFixed(2)}, ${lon.toFixed(2)})` });

          let gpsOpt = selCity?.querySelector("option[value='gps']");
          if (!gpsOpt && selCity) {
            gpsOpt = document.createElement("option");
            gpsOpt.value = "gps";
            gpsOpt.textContent = "📍 Current GPS Location";
            selCity.insertBefore(gpsOpt, selCity.firstChild);
          }
          if (selCity) selCity.value = "gps";
          if (txtCustom) txtCustom.classList.add("hidden");

          if (rngRadius && parseFloat(rngRadius.value) === 0) {
            rngRadius.value = "25";
            hidRadius.value = window.milesToKm(25);
            if (lblRadius) lblRadius.textContent = "25 mi";
          }

          window.showToast?.("Location updated from your GPS!", "success");
          search(1);
        });
      });
    }

    if (selCity) {
      selCity.addEventListener("change", (event) => {
        const val = selCity.value;
        if (val === "custom") {
          if (txtCustom) {
            txtCustom.classList.remove("hidden");
            txtCustom.focus();
          }
          if (lblStatus) tfLocationNote(lblStatus, "Enter a UK postcode or city name below");
          event.stopPropagation(); // don't search yet -- wait for the postcode/city text
        } else if (val === "gps") {
          if (txtCustom) txtCustom.classList.add("hidden");
          if (lblStatus) tfLocationNote(lblStatus, { text: "📍 Active: ", strong: "Your GPS", after: ` (${parseFloat(hidLat.value).toFixed(2)}, ${parseFloat(hidLng.value).toFixed(2)})` });
        } else if (val === "pin") {
          if (txtCustom) txtCustom.classList.add("hidden");
          const name = (selCity.selectedOptions[0]?.textContent || "").replace("📌", "").trim() || "your pin";
          if (lblStatus) tfLocationNote(lblStatus, { text: "📌 Measuring distance from ", strong: name, after: ` (${parseFloat(hidLat.value).toFixed(2)}, ${parseFloat(hidLng.value).toFixed(2)})` });
        } else {
          if (txtCustom) txtCustom.classList.add("hidden");
          const preset = UK_BUYER_CITY_COORDS[val.toLowerCase()] || UK_BUYER_CITY_COORDS["london"];
          hidLat.value = preset.lat;
          hidLng.value = preset.lon;
          if (lblStatus) tfLocationNote(lblStatus, { text: "Measuring distance from ", strong: preset.name });
        }
      });
    }

    if (txtCustom) {
      const handleCustomLocation = async () => {
        const txt = txtCustom.value.trim();
        if (!txt) return;
        if (lblStatus) tfLocationNote(lblStatus, "Looking up location…");
        const found = await window.resolveLocationAsync(txt);
        if (found) {
          hidLat.value = found.lat;
          hidLng.value = found.lon;
          if (lblStatus) tfLocationNote(lblStatus, { text: "📍 Centered on ", strong: found.name, after: found.name === txt ? "" : ` (${txt})` });
          search(1);
        } else if (lblStatus) {
          tfLocationNote(lblStatus, `⚠️ Couldn’t find “${txt}”. Enter a UK postcode (e.g. CM9 5ED) or a city name.`);
        }
      };
      txtCustom.addEventListener("change", handleCustomLocation);
      txtCustom.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleCustomLocation();
        }
      });
    }
  }

  // Planning leads are schemes that will need builders and trades. For a company whose profile mentions none of that, say who the
  // list is for instead of ranking housing schemes as if they were its leads (re-test P5); for one that does, name the trades.
  const BUILD_WORDS = /\b(construction|building|builder|civil|groundwork|scaffold|roofing|plumbing|electrical|mechanical|m&e|drainage|surfacing|driveway|paving|landscap|fit[- ]?out|joinery|plastering|demolition|facilities management|architectural|surveyor|civil engineering|structural engineering|property developer|housing developer|housebuilder)\w*/gi;
  // "developer" in a software profile is not a property developer (re-test 3 PN1): only building words count, and an IT profile is
  // pointed at the schemes that really need it.
  const IT_WORDS = /\b(software|cloud|cyber|digital|data|analytics|saas|it services|technology)\b/i;
  /** The note in the empty panel: how these leads relate to the search company (null with no company) */
  function profileNoteText(meta) {
    if (!meta) return null;
    const text = `${meta._text || ""} ${meta._name || ""}`;
    const found = [...new Set((text.match(BUILD_WORDS) || []).map((w) => w.toLowerCase()))].slice(0, 4);
    return found.length
      ? `Matched to your profile (${meta._name || "selected profile"}): your services mention ${found.join(", ")}, so large schemes here are likely to need them.`
      : `These leads suit construction, trades and property services. Your profile (${meta._name || "selected profile"}) does not mention any, so treat this list as market context, not as leads for your business.${IT_WORDS.test(text) ? " For an IT business the useful schemes are those that need technology: try a search for “data centre”." : ""}`;
  }

  // Draws the empty panel (only while no lead is open), with the note for the company in use now
  function profileNote() {
    const panel = byId("planningDetail");
    if (!panel || !view.emptyShown) return;
    let meta = null;
    try { meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null; } catch (_) { meta = null; }
    const m = { note: profileNoteText(meta) };
    if (!window.TFDraw || !window.TFDraw("planningEmpty", panel, m)) panel.innerHTML = emptyHtml(m);
  }

  // The section has its own address and title (re-test P7: it stayed on "/" and "Tender search").
  const PLANNING_TITLE = "Planning leads · TenderFlow";
  let prevTitle = "";
  function openPlanningLeads() {
    byId("planningLeadsModal")?.classList.remove("hidden");
    if (document.title !== PLANNING_TITLE) prevTitle = document.title;
    document.title = PLANNING_TITLE;
    profileNote();
    // ?q= and ?lead= come back from the address (read before it is rewritten below)
    const fromUrl = new URLSearchParams(location.search);
    try { if (location.pathname !== "/planning") history.replaceState(null, "", "/planning" + location.search); } catch (_) { /* no history */ }
    if (view.initialised) return;
    view.initialised = true;
    const q = fromUrl.get("q");
    if (q) byId("planningFilterBar").elements.q.value = q;
    loadStats(true, false);   // the credit cost; search() draws the figures for the filters in use
    loadAuthorities();
    search(1);
    if (fromUrl.get("lead")) showDetail(fromUrl.get("lead"));
  }

  function closePlanningLeads() {
    byId("planningLeadsModal")?.classList.add("hidden");
    if (prevTitle) document.title = prevTitle;
    try { if (location.pathname === "/planning") history.replaceState(null, "", "/"); } catch (_) { /* no history */ }
    view.creditsWarningShown = false; // ask again fresh next time they open Planning Leads
  }

  window.openPlanningLeads = openPlanningLeads;
  window.closePlanningLeads = closePlanningLeads;
  // the pure model and view functions, for the tests (frontend/test/planning.test.tsx)
  window.TFPlanningView = { listModel, listHtml, detailModel, detailHtml, tagsModel, leadHeadline, messageHtml, countHtml, statsModel, statsHtml,
    emptyHtml, profileNoteText };

  // React's file arrives after the first draw: draw the list and the open lead again with it
  window.addEventListener("tf:react-screens", () => {
    if (view.listShown) drawList();
    if (view.detail) drawDetail(false);
  });

  function init() {
    if (!byId("planningLeadsModal")) return;
    bind();
    // A link to /planning opens the section; this script may load after the page's load event, so check readyState.
    if (location.pathname === "/planning") {
      const open = () => setTimeout(() => (byId("btnPlanningLeads") || { click: openPlanningLeads }).click(), 400);
      if (document.readyState === "complete") open(); else window.addEventListener("load", open);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
