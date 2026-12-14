/* Growth Studio: state, requests and events for the Growth Studio section of the app shell.
   All markup comes from growth-view.js (pure functions, tested in Node); this file only decides when to
   fetch, what to keep, and what to do with a click. It talks to /api/growth/* only. The global fetch wrapper
   in app.js adds the CSRF token to every non-GET call and shows the credits dialog on a 402. */
(function () {
  "use strict";

  const V = window.GrowthView;
  if (!V) return; // growth-view.js did not load: leave the rest of the app alone

  const byId = (id) => document.getElementById(id);
  const TABS = { signals: "gsTabSignals", campaigns: "gsTabCampaigns", builder: "gsTabBuilder", social: "gsTabSocial", calls: "gsTabCalls", inbox: "gsTabInbox", performance: "gsTabPerformance" };
  const TYPE_CHOICES = { renewal: "Contract renewals", development: "New developments", engagement: "Market engagements", funding: "Recently funded companies" };
  const STALE_MS = 5 * 60 * 1000;
  const PANES = { signals: "gsPaneSignals", campaigns: "gsPaneCampaigns", builder: "gsPaneBuilder", performance: "gsPanePerformance", social: "gsPaneSocial", calls: "gsPaneCalls", inbox: "gsPaneInbox" };

  function freshBuilder() {
    return {
      status: "idle", id: null, detail: null, draft: null, dirty: false, preview: null, previewTarget: null, previewSeq: 0,
      warnings: null, drafting: false, error: null, lastField: "body", aiNote: "",
      previewError: null, // why the last preview failed, shown in its place until one succeeds
      mcText: null, // the Mailchimp message shown for copying by hand when the browser would not copy it
      // React draws a box with what the user typed only once: draftVersion is bumped when the message is replaced from outside
      // (opened, saved, redrafted), resetNonce when every box must show the server's values again (a change was refused)
      draftVersion: 0, resetNonce: 0,
      rightTab: "preview", buyerFilter: "all", // which tab of the side card is open, and the All / Ready / Needs address filter
      lookups: {}, // target id -> "looking" | "found" | "not_found" | "personal_only": buyer contact lookups
      suggest: {}, // target id -> {email, source, url}: a named person's address the notice gives, offered but never filled in
      outreach: {
        status: "idle", info: null, drafts: null, last: null, pushing: false, refreshing: false, personal: false, error: null,
      },
    };
  }

  const state = {
    conn: { status: "idle", info: null }, // what is connected (Email, Calls, Social), shown beside the tabs
    ready: false,
    starting: false,
    options: null,
    profiles: [],
    profileId: null,
    filters: null,
    categoryLabel: "",
    customOpen: false,
    suggestions: [],
    tab: "signals",
    signals: { status: "idle", data: null, error: null, selected: [], expanded: [], showDismissed: false, controller: null, at: 0 },
    campaigns: { status: "idle", list: null, error: null, suppressions: [], suppressionsOpen: false },
    builder: freshBuilder(),
    performance: { status: "idle", data: null, error: null, days: "365" },
  };

  // ── requests ──────────────────────────────────────────────────────────────────────────────────
  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function api(method, url, body, signal) {
    const init = { method, headers: {}, credentials: "same-origin" };
    if (body instanceof FormData) {
      init.body = body; // files: the browser sets the multipart type itself
    } else if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (signal) init.signal = signal;
    let res;
    try {
      res = await fetch(url, init);
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
    }
    let data = null;
    try {
      data = await res.json();
    } catch (err) {
      /* not JSON */
    }
    if (!res.ok) {
      const message = res.status === 429 ? "You are going too fast. Wait a moment and try again." : (data && data.error) || `Something went wrong (${res.status}).`;
      throw new ApiError(res.status, message);
    }
    return data;
  }

  // Run a handler; show what went wrong instead of leaving a silent failure. A 402 already opened the credits dialog.
  async function run(fn) {
    try {
      await fn();
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (err && err.status === 402) return;
      toast((err && err.message) || "Something went wrong.", { error: true });
    }
  }

  function debounce(fn, ms) {
    let timer;
    const wrapped = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
    wrapped.flush = (...args) => {
      clearTimeout(timer);
      fn(...args);
    };
    return wrapped;
  }

  async function confirmDialog(message) {
    if (typeof window.showConfirm === "function") return window.showConfirm(message);
    return window.confirm(message);
  }

  // ── small UI services ─────────────────────────────────────────────────────────────────────────
  let toastTimer;
  function toast(message, opts) {
    const el = byId("gsToast");
    if (!el) return;
    const o = opts || {};
    el.className = "gs-toast is-on" + (o.error ? " is-error" : "");
    el.innerHTML = `<span>${V.esc(message)}</span>` + (o.action ? `<button type="button" class="gs-link" data-toast-action>${V.esc(o.action.label)}</button>` : "");
    el.querySelector("[data-toast-action]")?.addEventListener("click", () => {
      el.classList.remove("is-on");
      o.action.run();
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), o.error ? 7000 : o.action ? 8000 : 3500);
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        /* ignore */
      }
      area.remove();
      return ok;
    }
  }

  // Re-rendering replaces the focused element: put focus back on its twin so keyboard users keep their place.
  function selectorFor(el) {
    if (!el || !el.dataset) return null;
    const pairs = [["action", "data-action"], ["key", "data-key"], ["id", "data-id"], ["field", "data-field"], ["format", "data-format"], ["name", "data-name"]];
    const quote = (v) => (window.CSS && CSS.escape ? CSS.escape(String(v)) : String(v).replace(/["\\]/g, "\\$&"));
    const parts = pairs.filter(([k]) => el.dataset[k] != null).map(([k, attr]) => `[${attr}="${quote(el.dataset[k])}"]`);
    return parts.length && (el.dataset.action || el.dataset.field) ? parts.join("") : null;
  }

  function keepFocus(render) {
    const host = byId("growthStudioModal");
    const active = document.activeElement;
    const selector = active && host && host.contains(active) ? selectorFor(active) : null;
    render();
    if (selector) host.querySelector(selector)?.focus();
  }

  // ── rendering ─────────────────────────────────────────────────────────────────────────────────
  // Draws a pane's model through React (frontend/src/screens/Growth.tsx) once it has loaded, else as the same HTML.
  // True if React drew it.
  function paint(name, el, model, html) {
    if (!el) return false;
    if (window.TFDraw && window.TFDraw(name, el, model)) return true;
    el.innerHTML = html(model);
    return false;
  }

  function signalsModel() {
    const s = state.signals;
    return {
      filters: state.filters, status: s.status, error: s.error, data: s.data, selected: s.selected, expanded: s.expanded,
      showDismissed: s.showDismissed, suggestions: state.suggestions, campaigns: state.campaigns.list,
      maxPerType: state.options && state.options.max_per_type,
    };
  }

  function renderSignals() {
    keepFocus(() => {
      paint("gsSignals", byId(PANES.signals), V.signalsView(signalsModel()), V.signalsPaneHtml);
    });
    updateTabCounts();
  }

  function renderCampaigns() {
    const c = state.campaigns;
    keepFocus(() => {
      paint("gsCampaigns", byId(PANES.campaigns), V.campaignsView({
        status: c.status, error: c.error, list: c.list, suppressions: c.suppressions, suppressionsOpen: c.suppressionsOpen,
        duplicateDrafts: c.duplicateDrafts,
      }), V.campaignsPaneHtml);
    });
    updateTabCounts();
  }

  // The client-only state of a contact lookup rides on each target for the view to read.
  function withLookup(t) {
    t._lookup = state.builder.lookups[t.id];
    t._suggest = (state.builder.suggest || {})[t.id];
    return t;
  }

  function renderBuilder() {
    const b = state.builder;
    if (b.detail && b.detail.targets) b.detail.targets.forEach(withLookup);
    const editor = byId("gsBodyRich");
    const typing = editor && document.activeElement === editor;
    keepFocus(() => {
      paint("gsBuilder", byId(PANES.builder), V.builderView({
        status: b.status, error: b.error, detail: b.detail, draft: b.draft, dirty: b.dirty, preview: b.preview, previewTarget: b.previewTarget,
        warnings: b.warnings, drafting: b.drafting, options: state.options, aiNote: b.aiNote, outreach: b.outreach, profiles: state.profiles, filterCategory: state.categoryLabel,
        rightTab: b.rightTab, buyerFilter: b.buyerFilter, previewError: b.previewError, mcText: b.mcText, draftVersion: b.draftVersion, resetNonce: b.resetNonce,
      }), V.builderPaneHtml);
      V.fillRich(byId(PANES.builder));
    });
    // the editor was replaced while the user was in it: put the cursor back at the end (React keeps it unless the message was replaced)
    if (typing && byId("gsBodyRich") !== editor) caretToEnd(byId("gsBodyRich"));
  }

  // True if React draws the builder: a change is then shown by drawing the model again, else by patching the HTML in place.
  function reactBuilder() {
    const pane = byId(PANES.builder);
    return !!(window.TFDraw && pane && pane.dataset.react === "gsBuilder");
  }

  // The connection chips to the right of the tabs (Email, Calls, Social: connected or not)
  function renderConn() {
    const el = byId("gsConnStatus");
    paint("gsConn", el, V.connView(state.conn), V.connHtml);
  }

  async function loadConn() {
    const c = state.conn;
    if (c.status === "loading") return;
    c.status = "loading";
    renderConn();
    try {
      c.info = await api("GET", "/api/growth/outreach/status");
    } catch (err) {
      c.info = { ready: false, problem: err.message };
    }
    c.status = "ok";
    renderConn();
  }

  function renderPerformance() {
    const p = state.performance;
    keepFocus(() => {
      paint("gsPerformance", byId(PANES.performance), V.performanceView({ status: p.status, error: p.error, data: p.data }), V.performancePaneHtml);
    });
  }

  function renderAll() {
    renderSignals();
    renderCampaigns();
    renderBuilder();
    renderPerformance();
  }

  function updateTabCounts() {
    const set = (id, n) => {
      const el = byId(id);
      if (el) el.textContent = n ? String(n) : "";
    };
    set("gsCountSignals", state.signals.data ? state.signals.data.total : 0);
    set("gsCountCampaigns", state.campaigns.list ? state.campaigns.list.length : 0);
  }

  // ── the filter bar ────────────────────────────────────────────────────────────────────────────
  function optionsHtml(items, selected) {
    return items
      .map(([value, label]) => `<option value="${V.esc(value)}"${String(value) === String(selected) ? " selected" : ""}>${V.esc(label)}</option>`)
      .join("");
  }

  function typesValue(types) {
    if (!types || types.length === 0 || types.length === 3) return "all";
    return types.length === 1 ? types[0] : "mix";
  }

  function syncFilterBar() {
    const f = state.filters || V.defaultFilters(state.options);
    const o = state.options || { presets: [], authority_types: [], day_choices: [], signal_types: [] };
    const customActive = Boolean(f.cpv || f.q);
    // the same company name saved twice is listed once (the chosen or default one wins)
    const seenNames = new Map();
    state.profiles.forEach((p) => {
      const k = String(p.name || "").trim().toLowerCase();
      const kept = seenNames.get(k);
      if (!kept || p.id === state.profileId || (p.is_default && kept.id !== state.profileId)) seenNames.set(k, p);
    });
    const uniqueProfiles = state.profiles.filter((p) => seenNames.get(String(p.name || "").trim().toLowerCase()) === p);
    const profileItems = uniqueProfiles.length ? uniqueProfiles.map((p) => [p.id, p.name + (p.is_default ? " (default)" : "")]) : [["", "No company profile yet"]];
    byId("gsProfile").innerHTML = optionsHtml(profileItems, state.profileId);
    byId("gsProfile").disabled = uniqueProfiles.length < 2;
    if (services) services.render();
    byId("gsMinFit").innerHTML = optionsHtml((o.fit_choices || [0, 50, 60, 75, 90]).map((n) => [n, n ? `Fit ${n}%+` : "Any fit"]), Number(f.min_fit) || 0);
    const tv = typesValue(f.types);
    const typeItems = [["all", "All signal types"], ...o.signal_types.map((t) => [t.id, TYPE_CHOICES[t.id] || t.label])];
    if (tv === "mix") typeItems.push(["mix", (f.types || []).map((t) => (V.TYPES[t] || {}).label || t).join(" + ")]);
    byId("gsTypes").innerHTML = optionsHtml(typeItems, tv);
    byId("gsDays").innerHTML = optionsHtml(o.day_choices.map((d) => [d, `${d}-day window`]), f.days);
    byId("gsAuthority").innerHTML = optionsHtml(o.authority_types.map((a) => [a.id, a.label]), f.authority || "all");
    byId("gsFrameworks").checked = f.frameworks !== false;
    const where = byId("gsWhere");
    if (document.activeElement !== where) where.value = f.where || "";
    byId("gsCustomCpv").value = f.cpv || "";
    byId("gsCustomQ").value = f.q || "";
    byId("gsCustomBar").classList.toggle("hidden", !(customActive || state.customOpen));
    const nonDefault = (f.authority && f.authority !== "all") || f.frameworks === false;
    byId("chipGsMore").classList.toggle("is-set", Boolean(nonDefault));
  }

  const saveTargeting = debounce(() => {
    if (!V.hasCategory(state.filters)) return;
    api("PUT", "/api/growth/targeting", { profile_id: state.profileId || null, filters: V.filtersBody(state.filters) })
      .then((res) => {
        if (res && res.category) state.categoryLabel = res.category.label || state.categoryLabel;
      })
      .catch(() => {});
  }, 700);

  function filtersChanged(immediately) {
    state.signals.selected = [];
    syncFilterBar();
    saveTargeting();
    if (immediately) loadSignals();
    else scheduleLoad();
  }

  const scheduleLoad = debounce(() => loadSignals(), 300);

  async function changeProfile(value) {
    const id = value ? Number(value) : null;
    state.profileId = id;
    state.signals.selected = [];
    state.signals.data = null;
    await run(async () => {
      const ctx = await api("GET", "/api/growth/context" + (id ? `?profile_id=${id}` : ""));
      state.suggestions = ctx.suggestions || [];
      if (ctx.filters) {
        state.filters = ctx.filters;
        state.categoryLabel = (ctx.category && ctx.category.label) || "";
      }
      syncFilterBar();
      saveTargeting.flush();
      loadSignals();
      // Looking at a campaign that nobody has been emailed from yet: it follows the company chosen at the top, so the email changes with it
      const d = state.tab === "builder" && state.builder.detail;
      if (d && ctx.profile_id && d.campaign.profile_id !== ctx.profile_id && !d.targets.some((t) => t.sent_at)) await changeCampaignProfile(String(ctx.profile_id));
    });
  }

  let services = null;

  // The services picker (web/growth-services.js) writes the chosen ids into the filters as a comma-separated preset.
  function setServices(preset) {
    const f = state.filters;
    state.customOpen = false;
    delete f.cpv;
    delete f.q;
    if (preset) f.preset = preset;
    else delete f.preset;
    state.categoryLabel = "";
    if (!preset) state.signals.data = null;
    filtersChanged(false);
  }

  function changeCategory(value) {
    const f = state.filters;
    if (value === "__custom") {
      state.customOpen = true;
      syncFilterBar();
      byId("gsCustomCpv").focus();
      return;
    }
    state.customOpen = false;
    delete f.cpv;
    delete f.q;
    if (value) f.preset = value;
    else delete f.preset;
    state.categoryLabel = "";
    state.signals.data = value ? state.signals.data : null;
    filtersChanged(true);
  }

  function applyCustomCategory() {
    const f = state.filters;
    const cpv = byId("gsCustomCpv").value.trim();
    const q = byId("gsCustomQ").value.trim();
    if (!cpv && !q) {
      toast("Enter a CPV code, some words from the contract title, or both.", { error: true });
      return;
    }
    delete f.preset;
    if (cpv) f.cpv = cpv;
    else delete f.cpv;
    if (q) f.q = q;
    else delete f.q;
    state.customOpen = false;
    state.categoryLabel = "";
    filtersChanged(true);
  }

  function resetFilters() {
    const keep = state.filters || {};
    const fresh = V.defaultFilters(state.options);
    ["preset", "cpv", "q"].forEach((k) => keep[k] && (fresh[k] = keep[k]));
    state.filters = fresh;
    byId("gsWhere").value = "";
    filtersChanged(true);
  }

  // ── signals ───────────────────────────────────────────────────────────────────────────────────
  async function loadSignals() {
    const s = state.signals;
    if (!V.hasCategory(state.filters)) {
      s.status = "idle";
      s.data = null;
      renderSignals();
      return;
    }
    if (s.controller) s.controller.abort();
    const controller = new AbortController();
    s.controller = controller;
    s.status = "loading";
    renderSignals();
    try {
      const data = await api("GET", "/api/growth/signals?" + V.signalsQuery(state.filters, state.profileId, s.showDismissed), undefined, controller.signal);
      if (s.controller !== controller) return;
      s.data = data;
      s.at = Date.now();
      s.status = "ok";
      s.error = null;
      if (data.filters && data.filters.category) state.categoryLabel = data.filters.category.label;
      s.selected = s.selected.filter((key) => data.signals.some((x) => x.key === key));
      syncFilterBar();
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (s.controller !== controller) return;
      s.status = "error";
      s.error = (err && err.message) || "Could not load signals.";
    }
    renderSignals();
  }

  function updateSelectionUi() {
    // React redraws the whole pane from the model: only the ticked card and the bar change, and focus stays on the box
    if (window.TFDraw && byId(PANES.signals) && window.TFDraw("gsSignals", byId(PANES.signals), V.signalsView(signalsModel()))) return;
    const bar = byId("gsSelBar");
    if (bar) bar.innerHTML = V.selectionBar({ selected: state.signals.selected, campaigns: state.campaigns.list });
    document.querySelectorAll("#gsPaneSignals .gs-signal").forEach((card) => card.classList.toggle("is-selected", state.signals.selected.indexOf(card.dataset.key) >= 0));
  }

  function toggleIn(list, value) {
    const i = list.indexOf(value);
    if (i >= 0) list.splice(i, 1);
    else list.push(value);
  }

  async function setDismissed(key, dismissed) {
    await api("PUT", "/api/growth/signals/state", { key, dismissed, profile_id: state.profileId || null });
    await loadSignals();
    if (dismissed) toast("Dismissed. It will stay out of your list.", { action: { label: "Undo", run: () => run(() => setDismissed(key, false)) } });
  }

  // ── campaigns ─────────────────────────────────────────────────────────────────────────────────
  async function loadCampaigns() {
    const c = state.campaigns;
    c.status = c.list ? "ok" : "loading";
    if (!c.list) renderCampaigns();
    try {
      const [list, sup] = await Promise.all([api("GET", "/api/growth/campaigns"), api("GET", "/api/growth/suppressions")]);
      c.list = list.campaigns;
      c.duplicateDrafts = list.duplicate_drafts || 0;
      c.suppressions = sup.suppressions;
      c.status = "ok";
      c.error = null;
    } catch (err) {
      c.status = "error";
      c.error = err.message;
    }
    renderCampaigns();
    if (state.signals.selected.length) updateSelectionUi();
  }

  // "Start campaign" adds to the newest unsent draft for the same company, so clicking it on several signals builds one campaign.
  // It only creates a new one when there is no such draft (the limit on campaigns stays far away).
  async function startCampaign(keys) {
    if (!state.campaigns.list) {
      try { state.campaigns.list = (await api("GET", "/api/growth/campaigns")).campaigns; } catch (e) { state.campaigns.list = null; }
    }
    const pid = state.profileId || null;
    const draft = (state.campaigns.list || []).find((c) => c.status === "draft" && (c.profile_id || null) === pid && !(c.counts && c.counts.sent));
    if (draft) {
      const res = await api("POST", `/api/growth/campaigns/${draft.id}/targets`, { keys, filters: V.filtersBody(state.filters), profile_id: pid });
      state.signals.selected = [];
      state.campaigns.list = null;
      openFromDetail(res);
      toast(skippedText(res.skipped, `${V.plural(res.added, "buyer")} added to "${draft.name}".`));
      loadSignals();
      return;
    }
    const res = await api("POST", "/api/growth/campaigns", { keys, filters: V.filtersBody(state.filters), profile_id: pid });
    state.signals.selected = [];
    state.campaigns.list = null;
    openFromDetail(res);
    toast(skippedText(res.skipped, "Campaign created. Review the message, then export the list."));
    loadSignals();
  }

  function skippedText(skipped, ok) {
    if (!skipped || !skipped.length) return ok;
    const why = Array.from(new Set(skipped.map((s) => s.reason))).join(" ");
    return `${ok} ${skipped.length} could not be added. ${why}`;
  }

  async function addToCampaign(id) {
    if (!id) return;
    const res = await api("POST", `/api/growth/campaigns/${id}/targets`, { keys: state.signals.selected, filters: V.filtersBody(state.filters), profile_id: state.profileId || null });
    state.signals.selected = [];
    openFromDetail(res);
    toast(skippedText(res.skipped, `${V.plural(res.added, "buyer")} added.`));
    loadSignals();
  }

  function pickPreviewTarget(detail, wanted) {
    const choices = detail.targets.filter((t) => !t.opted_out);
    return (choices.find((t) => t.id === wanted) || choices.find((t) => t.included) || choices[0] || {}).id || null;
  }

  function openFromDetail(detail) {
    const b = (state.builder = freshBuilder());
    b.id = detail.campaign.id;
    applyDetail(detail, true);
    setTab("builder");
  }

  function applyDetail(detail, reset) {
    const b = state.builder;
    b.detail = detail;
    b.id = detail.campaign.id;
    b.status = "ok";
    if (reset || !b.dirty || !b.draft) {
      b.draft = { subject: detail.campaign.subject, body: detail.campaign.body, html: detail.campaign.body_html || "" };
      b.draftVersion++;
      b.dirty = false;
    }
    b.previewTarget = pickPreviewTarget(detail, b.previewTarget);
    b.warnings = null;
    renderBuilder();
    refreshPreview();
    loadOutreach();
    queueContactLookups();
  }

  // Addresses typed but not yet saved survive a re-render triggered by a lookup finishing: what the user typed wins.
  function keepTypedEmails(render) {
    const typed = {};
    document.querySelectorAll('#gsPaneBuilder input[data-field="contact_email"]').forEach((i) => { if (i.value) typed[i.dataset.id] = i.value; });
    render();
    Object.keys(typed).forEach((tid) => {
      const input = document.querySelector(`#gsPaneBuilder input[data-field="contact_email"][data-id="${tid}"]`);
      if (input) input.value = typed[tid];
    });
  }

  // Ask the server for the contact inbox of every buyer that has none, two at a time, once per buyer per campaign.
  // A found address is saved by the server and shown with where it came from; nothing is sent to anyone.
  async function queueContactLookups() {
    const b = state.builder;
    const id = b.id;
    const todo = ((b.detail && b.detail.targets) || []).filter((t) => !t.contact_email && !t.opted_out && !(t.id in b.lookups));
    if (!id || !todo.length) return;
    todo.forEach((t) => { b.lookups[t.id] = "looking"; });
    renderBuilder();
    const queue = todo.slice();
    const worker = async () => {
      while (queue.length) {
        const t = queue.shift();
        if (state.builder !== b || b.id !== id) return; // another campaign was opened meanwhile
        try {
          const res = await api("POST", `/api/growth/campaigns/${id}/targets/${t.id}/find-contact`, {});
          if (state.builder !== b) return;
          const outcome = (res.find_contact || {}).status;
          if (outcome === "personal_only" && (res.find_contact || {}).suggestion) b.suggest[t.id] = res.find_contact.suggestion;
          b.lookups[t.id] = outcome === "found" ? "found" : outcome === "personal_only" ? "personal_only" : outcome === "already" ? "found" : "not_found";
          keepTypedEmails(() => {
            if (outcome === "found") applyDetail(res, false);
            else { b.detail = res; renderBuilder(); }
          });
        } catch (err) {
          b.lookups[t.id] = "not_found"; // a failed lookup leaves the manual route in place
          keepTypedEmails(renderBuilder);
        }
      }
    };
    await Promise.all([worker(), worker()]);
  }

  // Whether Outreach is connected and which buyers of this campaign it has already been given (read only).
  async function loadOutreach(force) {
    const o = state.builder.outreach;
    const id = state.builder.id;
    if (!id || o.status === "loading" || (o.status === "ok" && !force)) return;
    o.status = "loading";
    try {
      const [info, drafts] = await Promise.all([
        api("GET", "/api/growth/outreach/status"),
        api("GET", `/api/growth/campaigns/${id}/outreach`),
      ]);
      if (state.builder.outreach !== o) return; // another campaign was opened meanwhile
      o.info = info;
      if (o.mailbox == null) {
        // what this browser used last, if it can still be used; else the user's own email account when they have one
        let saved = null;
        try { saved = localStorage.getItem("tf_outreach_mailbox"); } catch (e) { saved = null; }
        const own = !!V.ownAccount(info);
        const list = (info.wallet && info.wallet.mailboxes) || [];
        if (V.isOwnChoice(saved) && own) o.mailbox = V.senderChoice(info, saved); // an account that is gone gives way to the default
        else if (saved && list.some((m) => String(m.id || m.email) === saved && m.can_send !== false)) o.mailbox = saved;
        else if (saved === "" && info.ready) o.mailbox = "";
        else o.mailbox = own ? V.senderChoice(info, null) : "";
      }
      o.drafts = drafts.drafts;
      o.status = "ok";
      state.conn.info = info; // the chips beside the tabs read the same answer
      state.conn.status = "ok";
      renderConn();
      o.error = null;
    } catch (err) {
      if (state.builder.outreach !== o) return;
      o.status = "error";
      o.error = err.message;
      o.info = { ready: false, problem: err.message };
    }
    renderBuilder();
  }

  async function openCampaign(id) {
    const b = state.builder;
    if (b.dirty && b.id !== id && !(await confirmDialog("Discard the unsaved changes to the message you were editing?"))) return;
    if (b.id !== id) state.builder = freshBuilder();
    state.builder.id = id;
    state.builder.status = "loading";
    state.builder.error = null;
    setTab("builder");
    renderBuilder();
    try {
      applyDetail(await api("GET", `/api/growth/campaigns/${id}`), b.id !== id || !b.dirty);
    } catch (err) {
      state.builder.status = "error";
      state.builder.error = err.message;
      renderBuilder();
    }
  }

  function showBuilderTab(tab) {
    const b = state.builder;
    b.rightTab = tab === "message" ? "message" : "preview";
    if (reactBuilder()) renderBuilder();
    else {
      document.querySelectorAll("#gsPaneBuilder .gs-tabbtn").forEach((x) => {
        x.classList.toggle("is-on", x.dataset.tab === b.rightTab);
        x.setAttribute("aria-selected", String(x.dataset.tab === b.rightTab));
      });
      document.querySelectorAll("#gsPaneBuilder .gs-tabpanel").forEach((p) => { p.hidden = p.dataset.panel !== b.rightTab; });
    }
    if (b.rightTab === "preview") refreshPreview();
  }

  function setPreviewTarget(id) {
    const b = state.builder;
    b.previewTarget = id;
    if (reactBuilder()) renderBuilder();
    else {
      document.querySelectorAll("#gsPaneBuilder .gs-target").forEach((row) => row.classList.toggle("is-previewing", Number(row.dataset.id) === id));
      const sel = byId("gsPreviewTarget");
      if (sel) sel.value = String(id);
    }
    refreshPreview.flush();
  }

  const refreshPreview = debounce(async () => {
    const b = state.builder;
    if (!b.detail || !b.detail.targets.some((t) => !t.opted_out) || !byId("gsPreview")) return;
    const seq = ++b.previewSeq;
    try {
      const p = await api("POST", `/api/growth/campaigns/${b.id}/preview`, { target_id: b.previewTarget, subject: b.draft.subject, ...bodyFields(b.draft) });
      if (seq !== b.previewSeq || !byId("gsPreview")) return;
      b.preview = p;
      b.previewTarget = p.target_id;
      b.warnings = p.warnings;
      b.previewError = null;
      if (reactBuilder()) return renderBuilder();
      byId("gsPreview").innerHTML = V.previewHtml(p, b.detail.targets, b.previewTarget);
      V.fillRich(byId("gsPreview"));
      byId("gsWarnings").innerHTML = V.warningsHtml(p.warnings);
    } catch (err) {
      if (seq !== b.previewSeq || !byId("gsPreview")) return;
      b.previewError = err.message;
      if (reactBuilder()) renderBuilder();
      else byId("gsPreview").innerHTML = `<p class="gs-hint gs-hint--warn">${V.esc(err.message)}</p>`;
    }
  }, 350);

  // What the message is sent to the server as: the formatted version once the editor has been used, else the plain text.
  function bodyFields(draft) {
    return draft.html ? { body_html: draft.html } : { body: draft.body };
  }

  function caretToEnd(el) {
    if (!el) return;
    el.focus();
    const sel = window.getSelection && window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // The editor changed (typing, a toolbar button, a paste, an inserted field): keep the draft, its plain-text twin and the preview in step.
  function richChanged() {
    const el = byId("gsBodyRich");
    if (!el) return;
    const b = state.builder;
    b.draft.html = el.innerHTML;
    b.draft.body = (el.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    b.lastField = "body";
    markDirty();
    refreshPreview();
  }

  const RICH_COMMANDS = { bold: "bold", italic: "italic", underline: "underline", ul: "insertUnorderedList", ol: "insertOrderedList", clear: "removeFormat" };

  function richCommand(cmd) {
    const el = byId("gsBodyRich");
    if (!el) return;
    el.focus();
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch (err) {
      /* an older browser keeps its default */
    }
    if (cmd === "link") {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return toast("Select the text to turn into a link first.", { error: true });
      const url = (window.prompt("Link address (https://… or an email address)", "https://") || "").trim();
      if (!url) return;
      const href = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url) ? "mailto:" + url : url;
      if (!/^(https?:\/\/|mailto:)[^\s<>"']+$/i.test(href)) return toast("A link must start with https:// or http://, or be an email address.", { error: true });
      document.execCommand("createLink", false, href);
    } else if (RICH_COMMANDS[cmd]) {
      document.execCommand(RICH_COMMANDS[cmd], false, null);
      if (cmd === "clear") document.execCommand("unlink", false, null);
    }
    richChanged();
  }

  // Pasted text keeps its bold, lists and links but nothing else (no fonts, colours or page styles from Word or a web page).
  function onPaste(event) {
    const t = event.target;
    if (!t || t.id !== "gsBodyRich") return;
    const data = event.clipboardData;
    if (!data) return;
    event.preventDefault();
    const html = data.getData("text/html");
    if (html) document.execCommand("insertHTML", false, V.safeHtml(html));
    else document.execCommand("insertText", false, data.getData("text/plain"));
    richChanged();
  }

  async function uploadFiles(files) {
    const b = state.builder;
    const list = Array.from(files || []);
    if (!list.length || !b.id) return;
    const form = new FormData();
    list.forEach((f) => form.append("files", f, f.name));
    const res = await api("POST", `/api/growth/campaigns/${b.id}/attachments`, form);
    applyDetail(res, false);
    const added = res.attachments.length;
    if ((res.rejected || []).length) toast(res.rejected.join(" "), { error: true });
    else toast(`${V.plural(list.length, "file")} attached. ${added} in all.`);
  }

  function markDirty() {
    const b = state.builder;
    if (b.dirty) return;
    b.dirty = true;
    if (reactBuilder()) return renderBuilder();
    const save = document.querySelector('#gsPaneBuilder [data-action="save-message"]');
    if (save) save.disabled = false;
    const title = document.querySelector('#gsPaneBuilder .gs-card[aria-label="Message"] .gs-card__title');
    if (title && !title.querySelector(".gs-badge")) title.insertAdjacentHTML("beforeend", ' <span class="gs-badge gs-badge--warn">Unsaved changes</span>');
  }

  async function saveMessage() {
    const b = state.builder;
    const res = await api("PATCH", `/api/growth/campaigns/${b.id}`, { subject: b.draft.subject, ...bodyFields(b.draft) });
    b.dirty = false;
    applyDetail(res, true);
    toast("Message saved.");
  }

  async function patchTarget(id, fields) {
    const b = state.builder;
    try {
      applyDetail(await api("PATCH", `/api/growth/campaigns/${b.id}/targets/${id}`, fields), false);
    } catch (err) {
      b.resetNonce++;
      renderBuilder(); // put the control back to what the server has
      throw err;
    }
  }

  // A change that nothing else on the page depends on (an email, the name, the channel) is saved and
  // remembered without re-rendering: replacing the page between a field losing focus and the click that
  // caused it would swallow that click (type an email, press Export).
  async function patchQuietly(fields, targetId) {
    const b = state.builder;
    const url = targetId ? `/api/growth/campaigns/${b.id}/targets/${targetId}` : `/api/growth/campaigns/${b.id}`;
    try {
      const res = await api("PATCH", url, fields);
      b.detail = res;
      const target = targetId && res.targets.find((t) => t.id === targetId);
      const row = target && document.querySelector(`#gsPaneBuilder .gs-target[data-id="${targetId}"]`);
      if (reactBuilder()) renderBuilder();
      else if (row && target) row.outerHTML = V.targetRow(withLookup(target));
      refreshPreview();
    } catch (err) {
      b.resetNonce++;
      renderBuilder(); // put the control back to what the server has
      throw err;
    }
  }

  // The company this campaign speaks for. {{company_name}}, {{sender_name}} and the preview follow it at once; text that was
  // already written (a template or AI draft names the company in plain words) only changes if the user lets it be redrafted.
  async function changeCampaignProfile(value) {
    const b = state.builder;
    let res;
    try {
      res = await api("PATCH", `/api/growth/campaigns/${b.id}`, { profile_id: value ? Number(value) : null });
    } catch (err) {
      b.resetNonce++;
      renderBuilder(); // put the control back to what the server has
      throw err;
    }
    state.campaigns.list = null;
    applyDetail(res, false);
    const name = res.campaign.profile_name || "this company";
    toast(`This campaign now speaks for ${name}.`);
    if (await confirmDialog(`Write the message again for ${name}? The text now in the editor is replaced. If you keep it, only merge fields such as {{company_name}} change.`)) {
      await draft("template");
    }
  }

  async function draft(mode) {
    const b = state.builder;
    if (b.dirty && !(await confirmDialog("Replace the message in the editor with a new draft? Your unsaved edits will be lost."))) return;
    if (mode === "ai") {
      const cost = state.options.credit_cost_draft;
      if (cost > 0 && !(await confirmDialog(`Writing a draft with AI uses ${cost} ${cost === 1 ? "credit" : "credits"}. You are not charged if it fails. Continue?`))) return;
      b.drafting = true;
      renderBuilder();
    }
    try {
      const body = { mode };
      if (mode === "ai" && b.aiNote.trim()) body.instructions = b.aiNote.trim();
      const res = await api("POST", `/api/growth/campaigns/${b.id}/draft`, body);
      b.draft = { subject: res.subject, body: res.body, html: "" };
      b.draftVersion++;
      b.dirty = false;
      markDirty();
      toast(mode === "ai" ? "AI draft ready. Read it, edit it and save it: nothing is saved until you do." : "Template draft ready. Edit it and save it.");
    } finally {
      b.drafting = false;
      renderBuilder();
      refreshPreview();
    }
  }

  async function exportFile(format) {
    const b = state.builder;
    if (b.dirty) await saveMessage(); // exports use the saved message
    const res = await fetch(`/api/growth/campaigns/${b.id}/export?format=${encodeURIComponent(format)}`, { method: "GET", credentials: "same-origin" });
    if (!res.ok) {
      let message = `The export failed (${res.status}).`;
      try {
        message = (await res.json()).error || message;
      } catch (err) {
        /* not JSON */
      }
      throw new ApiError(res.status, message);
    }
    download(await res.blob(), V.filenameFromDisposition(res.headers.get("Content-Disposition"), `growth-${format}.csv`));
    toast(format === "csv" ? "CSV downloaded." : "Mailchimp audience downloaded. Import it as an audience, then paste the message.");
  }

  async function copyMailchimp() {
    const b = state.builder;
    if (b.dirty) await saveMessage();
    const res = await fetch(`/api/growth/campaigns/${b.id}/export?format=mailchimp-message`, { method: "GET", credentials: "same-origin" });
    if (!res.ok) {
      let message = `Could not prepare the message (${res.status}).`;
      try {
        message = (await res.json()).error || message;
      } catch (err) {
        /* not JSON */
      }
      throw new ApiError(res.status, message);
    }
    const text = await res.text();
    if (await copyText(text)) {
      toast("Copied. Paste it into your Mailchimp campaign: the merge tags match the audience columns.");
      return;
    }
    b.mcText = text;
    const box = byId("gsMcBox");
    if (reactBuilder()) renderBuilder();
    else if (box) box.innerHTML = V.mailchimpBox(text);
    const area = byId("gsMcText");
    if (area) {
      area.focus();
      area.select();
    }
    toast("The browser would not copy it for you. The text is selected below: press Ctrl+C (Cmd+C on a Mac).");
  }

  // ── performance ───────────────────────────────────────────────────────────────────────────────
  async function loadPerformance() {
    const p = state.performance;
    p.status = p.data ? "ok" : "loading";
    if (!p.data) renderPerformance();
    try {
      p.data = await api("GET", `/api/growth/performance?days=${encodeURIComponent(p.days)}`);
      p.status = "ok";
      p.error = null;
    } catch (err) {
      p.status = "error";
      p.error = err.message;
    }
    renderPerformance();
  }

  // ── tabs ──────────────────────────────────────────────────────────────────────────────────────
  function setTab(tab) {
    state.tab = tab;
    Object.keys(TABS).forEach((t) => {
      const on = t === tab;
      byId(PANES[t]).classList.toggle("hidden", !on);
      const btn = byId(TABS[t]);
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    if (tab === "builder") renderBuilder(); // the filter may have changed since it was last drawn
    if (tab === "signals" && !state.signals.data && V.hasCategory(state.filters)) loadSignals();
    if (tab === "campaigns") loadCampaigns();
    if (tab === "performance") loadPerformance();
    // Social, Calls and Inbox have their own modules (growth-channels.js, growth-inbox.js): each loads when its tab opens
    if (window.GrowthChannels) {
      if (tab === "social" || tab === "calls") window.GrowthChannels.open(tab);
      else window.GrowthChannels.close();
    }
    if (window.GrowthInbox) {
      if (tab === "inbox") window.GrowthInbox.open();
      else window.GrowthInbox.close();
    }
  }

  // ── events ────────────────────────────────────────────────────────────────────────────────────
  const CLICK = {
    tab: (a) => setTab(a.dataset.tab),
    "toggle-fit": (a) => {
      toggleIn(state.signals.expanded, "fit:" + a.dataset.key);
      renderSignals();
    },
    "toggle-more": (a) => {
      toggleIn(state.signals.expanded, "more:" + a.dataset.key);
      renderSignals();
    },
    "toggle-dismissed": () => {
      state.signals.showDismissed = !state.signals.showDismissed;
      loadSignals();
    },
    "pick-category": (a) => {
      state.filters.preset = a.dataset.preset;
      delete state.filters.cpv;
      delete state.filters.q;
      filtersChanged(true);
    },
    "start-campaign": (a) => run(() => startCampaign(V.campaignKeys(a.dataset.key, state.signals.selected))),
    "create-from-selection": () => run(() => startCampaign(state.signals.selected.slice())),
    "clear-selection": () => {
      state.signals.selected = [];
      renderSignals();
    },
    dismiss: (a) => run(() => setDismissed(a.dataset.key, true)),
    restore: (a) => run(() => setDismissed(a.dataset.key, false)),
    "open-campaign": (a) => run(() => openCampaign(Number(a.dataset.id))),
    "reload-signals": () => loadSignals(),
    "reload-campaigns": () => {
      state.campaigns.list = null;
      loadCampaigns();
    },
    "reload-performance": () => loadPerformance(),
    "back-to-campaigns": () => setTab("campaigns"),
    "goto-signals": () => setTab("signals"),
    "apply-custom": () => applyCustomCategory(),
    "reset-filters": () => resetFilters(),
    "tidy-drafts": () =>
      run(async () => {
        const n = state.campaigns.duplicateDrafts || 0;
        if (!(await confirmDialog(`Remove ${n} duplicate draft${n === 1 ? "" : "s"}? Each is a copy of an earlier draft that nothing has been sent from. The earliest of each set is kept.`))) return;
        const res = await api("POST", "/api/growth/campaigns/tidy-drafts");
        state.campaigns.list = null;
        await loadCampaigns();
        toast(`${res.removed} duplicate draft${res.removed === 1 ? "" : "s"} removed.`);
      }),
    "remove-suppression": (a) =>
      run(async () => {
        if (!(await confirmDialog("Remove this buyer from your do-not-contact list? Only do this if they have told you they are happy to hear from you."))) return;
        await api("DELETE", `/api/growth/suppressions?key=${encodeURIComponent(a.dataset.key)}`);
        state.campaigns.list = null;
        await loadCampaigns();
        loadSignals();
      }),
    "remove-target": (a) =>
      run(async () => {
        if (!(await confirmDialog("Remove this buyer from the campaign?"))) return;
        applyDetail(await api("DELETE", `/api/growth/campaigns/${state.builder.id}/targets/${a.dataset.id}`), false);
        loadSignals();
      }),
    "mark-sent": () =>
      run(async () => {
        if (!(await confirmDialog("Record that you have sent the message to every included buyer who has not been contacted yet?"))) return;
        const res = await api("POST", `/api/growth/campaigns/${state.builder.id}/mark-sent`, {});
        applyDetail(res, false);
        toast(`${V.plural(res.marked, "buyer")} marked as sent.`);
      }),
    // "Add one" in the preview, "Add addresses" in the Outreach panel: take the reader to the address box
    "focus-email": (a) => {
      const sel = a.dataset.id
        ? `input[data-field="contact_email"][data-id="${a.dataset.id}"]`
        : null;
      let input = sel ? document.querySelector(sel) : null;
      if (!input) {
        input = Array.from(document.querySelectorAll('#gsPaneBuilder input[data-field="contact_email"]')).find((i) => !i.value);
      }
      if (!input) return;
      input.scrollIntoView({ block: "center", behavior: "smooth" });
      input.focus();
    },
    // the four steps above the builder: take the reader to that part of the page
    "goto-step": (a) => {
      // the message and the preview are two tabs of one card: open the one the step is about
      if (a.dataset.target === "gsMessageCard") showBuilderTab("message");
      else if (a.dataset.target === "gsPreviewCard") showBuilderTab("preview");
      const el = byId(a.dataset.target);
      if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
    },
    "builder-tab": (a) => showBuilderTab(a.dataset.tab),
    // All / Ready / Needs address above the buyers: hide rows in place, so nothing typed in an address box is lost
    "buyer-filter": (a) => {
      const b = state.builder;
      b.buyerFilter = a.dataset.filter;
      if (reactBuilder()) return renderBuilder();
      document.querySelectorAll("#gsPaneBuilder .gs-chipbtn").forEach((x) => {
        x.classList.toggle("is-on", x.dataset.filter === b.buyerFilter);
        x.setAttribute("aria-pressed", String(x.dataset.filter === b.buyerFilter));
      });
      document.querySelectorAll("#gsPaneBuilder .gs-target").forEach((row) => {
        row.hidden = b.buyerFilter !== "all" && row.dataset.kind !== b.buyerFilter;
      });
    },
    // the message each buyer receives: click a buyer, or step with the arrows
    "preview-buyer": (a) => {
      showBuilderTab("preview");
      setPreviewTarget(Number(a.dataset.id));
    },
    "preview-step": (a) => {
      const b = state.builder;
      const ids = (b.detail ? b.detail.targets : []).filter((t) => !t.opted_out).map((t) => t.id);
      if (ids.length < 2) return;
      const at = Math.max(0, ids.indexOf(b.previewTarget));
      setPreviewTarget(ids[(at + Number(a.dataset.dir) + ids.length) % ids.length]);
    },
    // a named person's address from the notice, accepted by the user: saved like one they typed
    "use-suggestion": (a) => run(() => patchQuietly({ contact_email: a.dataset.email }, Number(a.dataset.id))),
    "outreach-send": () =>
      run(async () => {
        const b = state.builder;
        const o = b.outreach;
        const n = b.detail ? b.detail.eligible : 0;
        const choice = V.senderChoice(o.info, o.mailbox);
        const own = V.isOwnChoice(choice) ? V.accountForChoice(o.info, choice) : null;
        const picked = choice && !own && o.info && o.info.wallet && (o.info.wallet.mailboxes || []).find((m) => String(m.id || m.email) === choice);
        const via = own ? `from ${own.from_email}` : picked ? `from ${picked.email}` : "from your connected Outreach mailbox";
        if (!(await confirmDialog(`Send this email now to up to ${V.plural(n, "buyer")}, ${via}? Real emails will go out and this cannot be undone.`))) return;
        o.pushing = true;
        renderBuilder();
        try {
          const res = await api("POST", `/api/growth/campaigns/${b.id}/outreach`, { allow_personal: !!o.personal, mailbox: choice || undefined });
          o.last = res;
          o.drafts = res.drafts;
          toast(res.sent.length ? `${V.plural(res.sent.length, "email")} ${res.mode === "smtp" ? "sent from your mailbox." : "handed to Outreach to send."}` : "Nothing was sent.", { error: !res.sent.length });
          if (res.mode === "smtp") {
            o.status = "idle"; // read the count of emails sent today again
            loadOutreach(true);
          }
          if (res.sent.length) {
            // the buyers are now recorded as sent: show that in the Buyers table and refresh the campaign list
            state.campaigns.list = null;
            applyDetail(await api("GET", `/api/growth/campaigns/${b.id}`), false);
          }
        } finally {
          o.pushing = false;
          renderBuilder();
        }
      }),
    "outreach-check": () =>
      run(async () => {
        const o = state.builder.outreach;
        o.status = "idle"; // read the connection and the drafts again
        await loadOutreach(true);
        const info = o.info || {};
        toast(info.ready ? "Outreach is connected." : info.problem || "Outreach is not connected yet.", { error: !info.ready });
      }),
    "outreach-refresh": () =>
      run(async () => {
        const o = state.builder.outreach;
        o.refreshing = true;
        renderBuilder();
        try {
          const res = await api("GET", `/api/growth/campaigns/${state.builder.id}/outreach?refresh=1`);
          o.drafts = res.drafts;
          o.seen = res.messages || [];
          if (res.stopped) toast(res.stopped, { error: true });
        } finally {
          o.refreshing = false;
          renderBuilder();
        }
      }),
    "save-message": () => run(saveMessage),
    "draft-template": () => run(() => draft("template")),
    "draft-ai": () => run(() => draft("ai")),
    export: (a) => run(() => exportFile(a.dataset.format)),
    "copy-mailchimp": () => run(copyMailchimp),
    "delete-campaign": () =>
      run(async () => {
        if (!(await confirmDialog("Delete this campaign and its results? This cannot be undone."))) return;
        await api("DELETE", `/api/growth/campaigns/${state.builder.id}`);
        state.builder = freshBuilder();
        state.campaigns.list = null;
        renderBuilder();
        setTab("campaigns");
        toast("Campaign deleted.");
        loadSignals();
      }),
    "rich-cmd": (a) => richCommand(a.dataset.cmd),
    "attach-files": () => byId("gsAttachInput")?.click(),
    "remove-attachment": (a) =>
      run(async () => {
        applyDetail(await api("DELETE", `/api/growth/campaigns/${state.builder.id}/attachments/${a.dataset.id}`), false);
        toast("File removed.");
      }),
    "insert-field": (a) => {
      const rich = state.builder.lastField !== "subject" && byId("gsBodyRich");
      if (rich) {
        // into the formatted editor at the cursor
        rich.focus();
        if (!rich.contains(window.getSelection().anchorNode)) caretToEnd(rich);
        document.execCommand("insertText", false, "{{" + a.dataset.name + "}}");
        return richChanged();
      }
      const field = byId(state.builder.lastField === "subject" ? "gsSubject" : "gsBody");
      if (!field) return;
      const out = V.insertAt(field.value, field.selectionStart, field.selectionEnd, "{{" + a.dataset.name + "}}");
      field.value = out.value;
      field.focus();
      field.setSelectionRange(out.caret, out.caret);
      state.builder.draft[state.builder.lastField === "subject" ? "subject" : "body"] = out.value;
      markDirty();
      refreshPreview();
    },
  };

  function onClick(event) {
    // the small menus (Export, ⋯, Insert field) close after a choice or a click anywhere else, but not on their own button
    const own = event.target.closest("details.gs-menu > summary");
    document.querySelectorAll("#gsPaneBuilder details.gs-menu[open]").forEach((d) => {
      if (!own || own.parentNode !== d) d.open = false;
    });
    const a = event.target.closest("[data-action]");
    if (!a || a.disabled || a.tagName === "INPUT" || a.tagName === "SELECT") return;
    const handler = CLICK[a.dataset.action];
    if (handler) handler(a);
  }

  function onChange(event) {
    const t = event.target;
    const f = state.filters;
    switch (t.id) {
      case "gsProfile":
        return void changeProfile(t.value);
      case "gsMinFit":
        f.min_fit = Number(t.value) || 0;
        if (!f.min_fit) delete f.min_fit;
        return filtersChanged(true);
      case "gsTypes":
        f.types = t.value === "all" ? V.defaultFilters().types : t.value === "mix" ? f.types : [t.value];
        return filtersChanged(true);
      case "gsDays":
        f.days = Number(t.value);
        return filtersChanged(true);
      case "gsAuthority":
        f.authority = t.value;
        return filtersChanged(true);
      case "gsFrameworks":
        f.frameworks = t.checked;
        return filtersChanged(true);
      case "gsAddTo":
        return void run(() => addToCampaign(t.value));
      case "gsPreviewTarget":
        return setPreviewTarget(Number(t.value)); // the buyer's row is marked too
      case "gsAttachInput": {
        const chosen = Array.from(t.files || []);
        t.value = ""; // the same file can be chosen again
        return void run(() => uploadFiles(chosen));
      }
      default:
    }
    const d = t.dataset || {};
    if (d.action === "toggle-select") {
      toggleIn(state.signals.selected, d.key);
      if (state.signals.selected.length && !state.campaigns.list) run(loadCampaigns);
      return updateSelectionUi();
    }
    if (d.field === "outreach-personal") {
      state.builder.outreach.personal = t.checked;
      return;
    }
    if (d.field === "outreach-mailbox") {
      state.builder.outreach.mailbox = t.value;
      try { localStorage.setItem("tf_outreach_mailbox", t.value); } catch (e) { /* a remembered choice is only a convenience */ }
      return;
    }
    if (d.action === "target-include") return void run(() => patchTarget(Number(d.id), { included: t.checked }));
    if (d.field === "contact_email") return void run(() => patchQuietly({ contact_email: t.value.trim() }, Number(d.id)));
    if (d.field === "status") {
      const id = Number(d.id);
      return void run(async () => {
        if (t.value === "opted_out" && !(await confirmDialog("Add this buyer to your do-not-contact list? They will be left out of every export and cannot be added to a future campaign."))) {
          return renderBuilder();
        }
        await patchTarget(id, { status: t.value });
      });
    }
    if (d.field === "campaign-name") return void run(() => patchQuietly({ name: t.value }));
    if (d.field === "campaign-channel") return void run(() => patchQuietly({ channel: t.value }));
    if (d.field === "campaign-profile") return void run(() => changeCampaignProfile(t.value));
    if (d.field === "campaign-status") return void run(() => patchQuietly({ status: t.value }));
    if (d.field === "performance-days") {
      state.performance.days = t.value;
      return void loadPerformance();
    }
  }

  const applyWhere = debounce(() => {
    const value = byId("gsWhere").value.replace(/\s+/g, " ").trim();
    if (value.length === 1) return; // the server wants two characters or none
    if (value === (state.filters.where || "")) return;
    state.filters.where = value;
    filtersChanged(true);
  }, 450);

  function onInput(event) {
    const t = event.target;
    if (t.id === "gsWhere") return applyWhere();
    if (t.id === "gsAiNote") {
      state.builder.aiNote = t.value;
      return;
    }
    const field = t.dataset && t.dataset.field;
    if (field === "body-rich") return richChanged();
    if (field === "subject" || field === "body") {
      state.builder.draft[field] = t.value;
      state.builder.lastField = field;
      markDirty();
      refreshPreview();
    }
  }

  function onFocusIn(event) {
    const field = event.target.dataset && event.target.dataset.field;
    if (field === "subject" || field === "body") state.builder.lastField = field;
    if (field === "body-rich") state.builder.lastField = "body";
  }

  function onKeydown(event) {
    const t = event.target;
    if (event.key === "Enter" && t.id === "gsWhere") {
      event.preventDefault();
      applyWhere.flush();
      return;
    }
    if (event.key === "Enter" && (t.id === "gsCustomCpv" || t.id === "gsCustomQ")) {
      event.preventDefault();
      applyCustomCategory();
      return;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && t.getAttribute && t.getAttribute("role") === "tab") {
      const tabs = Object.keys(TABS).filter((k) => !byId(TABS[k]).hidden);
      const next = tabs[(tabs.indexOf(t.dataset.tab) + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      setTab(next);
      byId(TABS[next]).focus();
    }
  }

  // ── start-up ──────────────────────────────────────────────────────────────────────────────────
  async function start() {
    if (state.ready || state.starting) return;
    state.starting = true;
    paint("gsSignals", byId(PANES.signals), { kind: "loading", text: "Opening Growth Studio…" }, V.signalsPaneHtml);
    try {
      const [options, ctx] = await Promise.all([api("GET", "/api/growth/options"), api("GET", "/api/growth/context")]);
      state.options = options;
      state.profiles = ctx.profiles;
      state.profileId = ctx.profile_id;
      state.suggestions = ctx.suggestions || [];
      state.categoryLabel = (ctx.category && ctx.category.label) || "";
      state.filters = ctx.filters || V.defaultFilters(options);
      if (!V.hasCategory(state.filters) && state.suggestions.length) state.filters.preset = state.suggestions[0].preset;
      state.ready = true;
      if (!services && window.GrowthServices) {
        services = window.GrowthServices.init({
          api, toast, confirm: confirmDialog, options: () => state.options || { presets: [] }, filters: () => state.filters || {}, setPreset: setServices,
          openCustom: () => { state.customOpen = true; syncFilterBar(); byId("gsCustomCpv").focus(); },
        });
      }
      syncFilterBar();
      renderAll();
      setTab("signals");
      if (V.hasCategory(state.filters) && !ctx.filters) saveTargeting();
    } catch (err) {
      if (window.console) console.error("Growth Studio start failed", err);
      paint("gsSignals", byId(PANES.signals), { kind: "error", message: err.message || "Could not open Growth Studio.", retry: "retry-start" }, V.signalsPaneHtml);
    } finally {
      state.starting = false;
    }
  }

  function openGrowthStudio() {
    byId("growthStudioModal")?.classList.remove("hidden");
    loadConn();
    if (state.ready) {
      // Back again: signals older than a few minutes are re-read, the other tabs always are.
      if (state.tab === "signals") {
        if (Date.now() - state.signals.at > STALE_MS) loadSignals();
      } else if (state.tab !== "builder") setTab(state.tab);
    } else run(start);
    byId("growthStudioTitle")?.focus({ preventScroll: true });
  }

  function closeGrowthStudio() {
    byId("growthStudioModal")?.classList.add("hidden");
    if (window.GrowthChannels) window.GrowthChannels.close(); // stop looking for call / post updates while it is closed
    if (window.GrowthInbox) window.GrowthInbox.close();
  }

  window.openGrowthStudio = openGrowthStudio;
  window.closeGrowthStudio = closeGrowthStudio;

  // React's file arrived after the panes were drawn as HTML: draw them again through it
  window.addEventListener("tf:react-screens", () => {
    if (!state.ready) return;
    renderSignals();
    renderCampaigns();
    renderPerformance();
    renderBuilder();
    if (state.conn.status !== "idle") renderConn();
  });

  function bind() {
    const host = byId("growthStudioModal");
    if (!host || host.dataset.bound) return;
    host.dataset.bound = "1";
    CLICK["retry-start"] = () => {
      state.ready = false;
      run(start);
    };
    if (!byId("gsToast")) host.querySelector(".growth-page")?.insertAdjacentHTML("beforeend", '<div id="gsToast" class="gs-toast" role="status" aria-live="polite"></div>');
    host.addEventListener("submit", (event) => event.preventDefault()); // the filter bar applies as you go
    host.addEventListener("click", onClick);
    host.addEventListener("change", onChange);
    host.addEventListener("input", onInput);
    host.addEventListener("paste", onPaste);
    host.addEventListener("keydown", onKeydown);
    host.addEventListener("focusin", onFocusIn);
    host.addEventListener("toggle", (event) => {
      if (event.target.classList && event.target.classList.contains("gs-dnc")) state.campaigns.suppressionsOpen = event.target.open;
    }, true);
    byId("growthStudioClose")?.addEventListener("click", closeGrowthStudio);
    byId("btnGrowthStudio")?.addEventListener("click", openGrowthStudio);
  }

  // The Connections window (web/connections.js) was closed after a change: how emails can be sent may be different now.
  document.addEventListener("connections:changed", () => {
    loadConn();
    const o = state.builder.outreach;
    o.status = "idle";
    o.mailbox = null; // the sender is chosen afresh (the user's own email account when there is one)
    if (state.builder.id && !byId("growthStudioModal")?.classList.contains("hidden") && state.tab === "builder") run(() => loadOutreach(true));
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
