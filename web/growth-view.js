/* Growth Studio: everything that turns data into HTML or into request arguments, as pure functions.
   No DOM, no fetch, no state, so tests/growth_view_test.js can run it in Node and growth-studio.js can
   stay a thin controller. Every value that came from a public notice or from the user goes through esc().
   Loaded before growth-studio.js; exposes window.GrowthView (and module.exports for the tests). */
(function (root) {
  "use strict";

  // ── formatting ────────────────────────────────────────────────────────────────────────────────
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Links come from ~400 council systems and from buyers: only ever link http(s).
  function safeUrl(value) {
    if (!value) return null;
    try {
      const url = new URL(String(value));
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch (err) {
      return null;
    }
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    if (!m) return null;
    const month = MONTHS[Number(m[2]) - 1];
    return month ? `${Number(m[3])} ${month} ${m[1]}` : null;
  }

  function fmtMoney(n) {
    if (n == null || !isFinite(n)) return null;
    return "£" + Math.round(n).toLocaleString("en-GB");
  }

  function fmtMoneyShort(n) {
    if (n == null || !isFinite(n)) return null;
    const abs = Math.abs(n);
    if (abs >= 1e6) return "£" + (n / 1e6).toFixed(abs >= 1e7 ? 0 : 2).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") + "m";
    if (abs >= 1e4) return "£" + Math.round(n / 1e3) + "k";
    return fmtMoney(n);
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many || one + "s"}`;
  }

  function inDays(days) {
    if (days == null) return "";
    if (days <= 0) return "today";
    if (days === 1) return "tomorrow";
    return `in ${days} days`;
  }

  // The server stores UTC without a zone; read it as UTC so "2 days ago" is the same everywhere.
  function parseServerTime(iso) {
    if (!iso) return null;
    const text = String(iso);
    const t = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : text + "Z");
    return Number.isNaN(t) ? null : t;
  }

  function timeAgo(iso, now) {
    const t = parseServerTime(iso);
    if (t == null) return "Never";
    const minutes = Math.max(0, Math.round(((now == null ? Date.now() : now) - t) / 60000));
    if (minutes < 2) return "Just now";
    if (minutes < 60) return `${minutes} minutes ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return plural(hours, "hour") + " ago";
    const days = Math.round(hours / 24);
    if (days < 60) return plural(days, "day") + " ago";
    return plural(Math.round(days / 30), "month") + " ago";
  }

  function fitBand(score) {
    return score >= 75 ? "high" : score >= 50 ? "mid" : "low";
  }

  function filenameFromDisposition(header, fallback) {
    const m = /filename="?([^";]+)"?/i.exec(String(header || ""));
    return m ? m[1] : fallback;
  }

  // Splice text into a field's value at the caret (or over the selection).
  function insertAt(value, start, end, text) {
    const s = Math.max(0, Math.min(start == null ? value.length : start, value.length));
    const e = Math.max(s, Math.min(end == null ? s : end, value.length));
    return { value: value.slice(0, s) + text + value.slice(e), caret: s + text.length };
  }

  // ── request arguments ─────────────────────────────────────────────────────────────────────────
  const DEFAULT_TYPES = ["renewal", "development", "engagement"];

  function hasCategory(f) {
    return Boolean(f && (f.preset || f.cpv || f.q));
  }

  function defaultFilters(options) {
    return { types: DEFAULT_TYPES.slice(), days: (options && options.default_days) || 180, authority: "all", where: "", frameworks: true };
  }

  // The JSON the API takes for filters (PUT targeting, POST campaigns).
  function filtersBody(f) {
    const out = {};
    if (f.preset) out.preset = f.preset;
    else {
      if (f.cpv) out.cpv = f.cpv;
      if (f.q) out.q = f.q;
    }
    out.types = (f.types && f.types.length ? f.types : DEFAULT_TYPES).slice();
    out.days = Number(f.days) || 180;
    out.authority = f.authority || "all";
    out.where = f.where || "";
    out.frameworks = f.frameworks !== false;
    if (Number(f.min_fit) > 0) out.min_fit = Number(f.min_fit);
    return out;
  }

  // The same filters as a query string (GET signals).
  function signalsQuery(f, profileId, showDismissed) {
    const body = filtersBody(f);
    const p = new URLSearchParams();
    ["preset", "cpv", "q"].forEach((k) => body[k] && p.set(k, body[k]));
    p.set("types", body.types.join(","));
    p.set("days", String(body.days));
    if (body.authority !== "all") p.set("authority", body.authority);
    if (body.where) p.set("where", body.where);
    p.set("frameworks", body.frameworks ? "1" : "0");
    if (body.min_fit) p.set("min_fit", String(body.min_fit));
    if (profileId) p.set("profile_id", String(profileId));
    if (showDismissed) p.set("show_dismissed", "1");
    return p.toString();
  }

  // Which signals "Start campaign" on one card means: the ticked ones when that card is ticked, else just it.
  function campaignKeys(clicked, selected) {
    return selected.indexOf(clicked) >= 0 && selected.length ? selected.slice() : [clicked];
  }

  // ── building blocks ───────────────────────────────────────────────────────────────────────────
  const ICONS = {
    renewal: '<svg class="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
    development: '<svg class="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M6 21V11l6-4 6 4v10M10 21v-5h4v5"/></svg>',
    engagement: '<svg class="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg>',
    funding: '<svg class="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5C9.5 8.5 10.7 8 12 8s2.5.6 2.5 1.6c0 2.3-5 1.3-5 3.8 0 1 1.2 1.6 2.5 1.6s2.5-.6 2.5-1.6"/></svg>',
  };
  const TYPES = {
    renewal: { label: "Contract renewal", tone: "warn", cta: "Start campaign" },
    development: { label: "New development", tone: "good", cta: "Start campaign" },
    engagement: { label: "Market engagement open", tone: "info", cta: "Respond to engagement" },
    funding: { label: "Recently funded", tone: "good", cta: "Start campaign" },
  };
  const TARGET_STATUS = {
    not_sent: "Not sent",
    sent: "Sent",
    replied: "Replied",
    meeting: "Meeting booked",
    opted_out: "Opted out: never contact",
  };
  const CAMPAIGN_STATUS = { draft: "Draft", active: "Active", paused: "Paused", completed: "Completed" };
  const CAMPAIGN_TONE = { draft: "muted", active: "good", paused: "warn", completed: "info" };

  function badge(text, tone, extra) {
    return `<span class="gs-badge${tone ? " gs-badge--" + tone : ""}"${extra || ""}>${text}</span>`;
  }

  function note(html, tone) {
    return `<div class="gs-note${tone ? " gs-note--" + tone : ""}">${html}</div>`;
  }

  function empty(title, text, actions) {
    return `<div class="gs-empty"><strong>${esc(title)}</strong>${text ? `<p>${text}</p>` : ""}${actions || ""}</div>`;
  }

  function loading(text) {
    return `<div class="gs-loading" role="status">${esc(text || "Loading…")}</div>`;
  }

  function errorBox(message, retryAction) {
    return note(
      `${esc(message || "Something went wrong.")} ${retryAction ? `<button type="button" class="gs-link" data-action="${esc(retryAction)}">Try again</button>` : ""}`,
      "bad"
    );
  }

  // ── signals ───────────────────────────────────────────────────────────────────────────────────
  /* Each pane is a plain model (signalsView, campaignsView, performanceView, connView) drawn by the *Html functions here or
     by frontend/src/screens/Growth.tsx, which draws the same markup. Models hold plain text; only the *Html functions escape. */
  function emptyHtml(e) {
    return `<div class="gs-empty"><strong>${esc(e.title)}</strong>${e.text ? `<p>${esc(e.text)}</p>` : ""}${e.chips && e.chips.length ? chipsHtml(e.chips) : ""}</div>`;
  }

  function errorHtml(v) {
    return note(`${esc(v.message)} <button type="button" class="gs-link" data-action="${esc(v.retry)}">Try again</button>`, "bad");
  }

  function partsModel(parts) {
    return (parts || []).map((p) => p.max
      ? { limit: false, label: String(p.label == null ? "" : p.label), note: String(p.note == null ? "" : p.note), pct: Math.round((100 * p.points) / p.max), pts: `${p.points}/${p.max}` }
      // a limit on the score (wrong trade, far above the firm's size, nobody to approach), not a part of it
      : { limit: true, label: String(p.label == null ? "" : p.label), note: String(p.note == null ? "" : p.note), pct: 0, pts: "" });
  }

  function partsHtml(list) {
    return (
      '<ul class="gs-parts">' +
      list.map((p) => p.limit
        ? `<li class="gs-parts__limit"><span class="gs-parts__label">${esc(p.label)}</span><span class="gs-parts__note">${esc(p.note)}</span></li>`
        : `<li><span class="gs-parts__label">${esc(p.label)}</span>` +
          `<span class="gs-parts__bar" aria-hidden="true"><i style="width:${p.pct}%"></i></span>` +
          `<span class="gs-parts__pts">${esc(p.pts)}</span>` +
          `<span class="gs-parts__note">${esc(p.note)}</span></li>`).join("") +
      "</ul>"
    );
  }

  function fitParts(parts) {
    return partsHtml(partsModel(parts));
  }

  function contractModel(c) {
    const bits = [];
    bits.push(`${c.framework ? "Framework · " : ""}ends ${fmtDate(c.ends) || ""}${c.days_left != null ? ` (${inDays(c.days_left)})` : ""}`);
    if (c.suppliers && c.suppliers.length) {
      const extra = (c.supplier_count || c.suppliers.length) - c.suppliers.length;
      bits.push(`${c.framework ? "Appointed" : "Incumbent"}: ${c.suppliers.slice(0, 3).join(", ")}${extra > 0 ? ` +${extra}` : ""}`);
    }
    if (c.value != null) bits.push(`${fmtMoney(c.value) || ""}${c.annual_value ? ` (about ${fmtMoney(c.annual_value) || ""} a year)` : ""}`);
    return { title: String(c.title == null ? "" : c.title), meta: bits.join(" · ") };
  }

  function contractLine(c) {
    const m = contractModel(c);
    return `<li class="gs-contract"><span class="gs-contract__title">${esc(m.title)}</span><span class="gs-contract__meta">${esc(m.meta)}</span></li>`;
  }

  function contractsModel(s, open) {
    const list = s.contracts || [];
    const total = list.length + (s.more_contracts || 0);
    if (total <= 1) return null;
    return {
      key: String(s.key), open: !!open, label: `${open ? "Hide" : "Show"} all ${total} contracts`, lines: open ? list.map(contractModel) : [],
      more: open && s.more_contracts ? `${plural(s.more_contracts, "more contract")} not shown: narrow the filters to see them.` : "",
    };
  }

  function contractsHtml(m) {
    if (!m) return "";
    return (
      `<div class="gs-contracts"><button type="button" class="gs-link" data-action="toggle-more" data-key="${esc(m.key)}" aria-expanded="${m.open}">${esc(m.label)}</button>` +
      (m.open ? `<ul>${m.lines.map((c) => `<li class="gs-contract"><span class="gs-contract__title">${esc(c.title)}</span><span class="gs-contract__meta">${esc(c.meta)}</span></li>`).join("")}</ul>${m.more ? `<p class="gs-hint">${esc(m.more)}</p>` : ""}` : "") +
      "</div>"
    );
  }

  function contractsBlock(s, open) {
    return contractsHtml(contractsModel(s, open));
  }

  function linksModel(links) {
    return (links || []).map((l) => ({ label: String(l.label == null ? "" : l.label), url: safeUrl(l.url) })).filter((l) => l.url);
  }

  function linksHtml(list) {
    return list.length ? `<span class="gs-signal__links">${list.map((l) => `<a class="gs-link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`).join("")}</span>` : "";
  }

  function signalCardModel(s, ctx) {
    const t = TYPES[s.type] || TYPES.renewal;
    const target = s.target || {};
    const state = s.state || {};
    const key = String(s.key == null ? "" : s.key);
    const fitOpen = ctx.expanded.indexOf("fit:" + s.key) >= 0;
    // one tag per card: the most recent campaign, with "+N" when the signal is in others too
    const inCampaigns = (state.campaigns || []).filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
    const more = inCampaigns.length - 1;
    return {
      key, type: String(s.type == null ? "" : s.type), icon: ICONS[s.type] ? String(s.type) : "", typeLabel: t.label, tone: t.tone,
      selected: ctx.selected.indexOf(s.key) >= 0, dismissed: !!state.dismissed, optedOut: !!state.opted_out,
      campaign: inCampaigns.length ? {
        id: String(inCampaigns[0].id), text: `Buyer already in: ${inCampaigns[0].name == null ? "" : inCampaigns[0].name}${more ? " +" + more : ""}`,
        title: `${more ? "Also in " + more + " other campaign" + (more > 1 ? "s" : "") + ". " : ""}Open this campaign`,
      } : null,
      targetable: !!target.targetable, buyer: String(s.buyer == null ? "" : s.buyer), authority: s.authority ? String(s.authority) : "",
      services: (s.services || []).map(String), band: String(s.band || fitBand(s.fit)), fit: String(s.fit == null ? "" : s.fit), fitOpen,
      headline: String(s.headline == null ? "" : s.headline), detail: s.detail ? String(s.detail) : "", parts: fitOpen ? partsModel(s.fit_parts) : null,
      contracts: contractsModel(s, ctx.expanded.indexOf("more:" + s.key) >= 0), why: target.targetable ? null : String(target.reason || ""),
      links: linksModel(s.links), cta: target.targetable ? t.cta : "",
    };
  }

  function badgeHtml(text, tone) {
    return badge(esc(text), tone);
  }

  function signalCardHtml(c) {
    const chips = [badge(`${c.icon ? ICONS[c.icon] : ""}${esc(c.typeLabel)}`, c.tone)];
    if (c.optedOut) chips.push(badge("Do not contact", "bad"));
    if (c.dismissed) chips.push(badge("Dismissed", "muted"));
    if (c.campaign) chips.push(`<button type="button" class="gs-badge gs-badge--accent gs-badge--link" data-action="open-campaign" data-id="${esc(c.campaign.id)}" title="${esc(c.campaign.title)}">${esc(c.campaign.text)}</button>`);
    const select = c.targetable
      ? `<label class="gs-signal__select"><input type="checkbox" data-action="toggle-select" data-key="${esc(c.key)}"${c.selected ? " checked" : ""}><span class="visually-hidden">Select ${esc(c.buyer)}</span></label>`
      : `<span class="gs-signal__select gs-signal__select--off" aria-hidden="true"></span>`;
    const cta = c.cta ? `<button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="start-campaign" data-key="${esc(c.key)}">${esc(c.cta)} →</button>` : "";
    const restore = c.dismissed
      ? `<button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="restore" data-key="${esc(c.key)}">Restore</button>`
      : `<button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="dismiss" data-key="${esc(c.key)}">Dismiss</button>`;
    return (
      `<article class="gs-signal gs-signal--${esc(c.type)}${c.selected ? " is-selected" : ""}${c.dismissed ? " is-dismissed" : ""}" data-key="${esc(c.key)}">` +
      `<div class="gs-signal__top">${select}<div class="gs-signal__meta"><div class="gs-signal__chips">${chips.join("")}</div>` +
      (c.services.length ? `<div class="gs-signal__services" title="The services you chose that this buyer's contracts fall under">${c.services.map((n) => `<span class="gs-badge">${esc(n)}</span>`).join(" ")}</div>` : "") +
      `<div class="gs-signal__buyer">${esc(c.buyer)}</div>${c.authority ? `<div class="gs-signal__authority">${esc(c.authority)}</div>` : ""}</div>` +
      `<button type="button" class="gs-fit gs-fit--${esc(c.band)}" data-action="toggle-fit" data-key="${esc(c.key)}" aria-expanded="${c.fitOpen}" title="Why this score?">Fit <b>${esc(c.fit)}%</b></button></div>` +
      `<h3 class="gs-signal__headline">${esc(c.headline)}</h3>` +
      (c.detail ? `<p class="gs-signal__detail">${esc(c.detail)}</p>` : "") +
      (c.parts ? `<div class="gs-signal__fit">${partsHtml(c.parts)}</div>` : "") +
      contractsHtml(c.contracts) +
      (c.why != null ? `<p class="gs-signal__why">${esc(c.why)}</p>` : "") +
      `<div class="gs-signal__foot">${linksHtml(c.links)}<span class="gs-signal__actions">${restore}${cta}</span></div>` +
      "</article>"
    );
  }

  function signalCard(s, ctx) {
    return signalCardHtml(signalCardModel(s, ctx));
  }

  // "26 renewals · 25 of 400 new developments": a type that was cut says how much of it you are looking at.
  function countsLine(data) {
    const c = data.counts || {};
    const s = data.shown_by_type || {};
    const bit = (type, one, many) => {
      const n = c[type] || 0;
      if (!n) return null;
      const shown = s[type] == null ? n : s[type];
      return shown < n ? `${shown} of ${n} ${n === 1 ? one : many}` : plural(n, one, many);
    };
    const hidden = data.below_min_fit && data.filters && data.filters.min_fit
      ? `${plural(data.below_min_fit, "signal")} hidden below ${data.filters.min_fit}% fit` : null;
    return [bit("renewal", "renewal", "renewals"), bit("development", "new development", "new developments"), bit("engagement", "market engagement", "market engagements"), bit("funding", "recently funded company", "recently funded companies"), hidden]
      .filter(Boolean)
      .join(" · ");
  }

  function chipsModel(suggestions) {
    return (suggestions || []).map((s) => ({ preset: String(s.preset == null ? "" : s.preset), label: String(s.label == null ? "" : s.label), title: `Matches: ${(s.matches || []).join(", ")}` }));
  }

  function chipsHtml(list) {
    if (!list.length) return "";
    return (
      '<div class="gs-chips" aria-label="Suggested categories"><span class="gs-chips__label">Suggested from your profile:</span>' +
      list.map((s) => `<button type="button" class="gs-chip" data-action="pick-category" data-preset="${esc(s.preset)}" title="${esc(s.title)}">${esc(s.label)}</button>`).join("") +
      "</div>"
    );
  }

  function suggestionChips(suggestions) {
    return chipsHtml(chipsModel(suggestions));
  }

  // The bar over the signals once some are ticked; null when none are.
  function selectionModel(m) {
    const n = (m.selected || []).length;
    if (!n) return null;
    return { n, open: (m.campaigns || []).filter((c) => c.status !== "completed").map((c) => ({ id: String(c.id), name: String(c.name == null ? "" : c.name) })) };
  }

  function selectionHtml(b) {
    if (!b) return "";
    return (
      `<div class="gs-selbar" role="region" aria-label="Selected signals"><span><b>${b.n}</b> selected</span>` +
      `<button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="create-from-selection">Create campaign</button>` +
      (b.open.length
        ? `<select class="gs-select gs-select--sm" id="gsAddTo" aria-label="Add the selected signals to an existing campaign"><option value="">Add to an existing campaign…</option>${b.open
            .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
            .join("")}</select>`
        : "") +
      `<button type="button" class="gs-link" data-action="clear-selection">Clear selection</button></div>`
    );
  }

  function selectionBar(m) {
    return selectionHtml(selectionModel(m));
  }

  /* The Signals pane as a model. kind: "empty" (no category yet), "loading", "error" or "list". m.retryAction names the
     Try again button's action (reload-signals unless the page itself failed to open). */
  function signalsView(m) {
    const f = m.filters || {};
    if (!hasCategory(f)) {
      return {
        kind: "empty", title: "Choose a category to see signals",
        text: "Signals are contracts about to end, planning approvals and market engagements in the category you sell into. Pick one above" +
          (m.suggestions && m.suggestions.length ? ", or start from a suggestion." : "."),
        chips: chipsModel(m.suggestions),
      };
    }
    if (m.status === "loading" && !m.data) return { kind: "loading", text: "Finding signals…" };
    if (m.status === "error") return { kind: "error", message: String(m.error || "Something went wrong."), retry: m.retryAction || "reload-signals" };
    const d = m.data;
    if (!d) return { kind: "loading", text: "Finding signals…" };
    const ctx = { selected: m.selected || [], expanded: m.expanded || [] };
    const notes = [];
    if (d.notes && d.notes.development && (f.types || []).indexOf("development") >= 0) notes.push({ tone: "info", text: String(d.notes.development) });
    if (d.notes && d.notes.funding && (f.types || []).indexOf("funding") >= 0) notes.push({ tone: "info", text: String(d.notes.funding) });
    if (d.notes && d.notes.truncated) notes.push({ tone: "warn", text: String(d.notes.truncated) });
    return {
      kind: "list", refreshing: m.status === "loading",
      summary: d.total ? `${plural(d.total, "signal")}: ${countsLine(d)}` : "No signals",
      dismissed: d.counts && d.counts.dismissed ? { pressed: Boolean(m.showDismissed), label: `${m.showDismissed ? "Hide" : "Show"} ${d.counts.dismissed} dismissed` } : null,
      capped: d.total > d.shown ? `The best ${m.maxPerType || 25} of each type are shown. Narrow the filters to see others.` : "",
      selbar: selectionModel(m), notes,
      none: d.signals.length ? null : {
        title: "No signals match these filters",
        text: "Try a longer time window, a wider signal type, or clear the place filter. Contracts only appear when their award notice gives an end date.",
        chips: chipsModel(m.suggestions),
      },
      cards: d.signals.map((s) => signalCardModel(s, ctx)),
      readNotes: ["fit", "renewal", "values", "where"].filter((k) => d.notes && d.notes[k]).map((k) => String(d.notes[k])),
    };
  }

  function signalsPaneHtml(v) {
    if (v.kind === "empty") return emptyHtml(v);
    if (v.kind === "loading") return loading(v.text);
    if (v.kind === "error") return errorHtml(v);
    const parts = [];
    if (v.refreshing) parts.push('<div class="gs-refresh" role="status">Updating…</div>');
    parts.push(
      `<div class="gs-summary"><span class="gs-summary__count" aria-live="polite">${esc(v.summary)}</span>` +
        (v.dismissed ? `<button type="button" class="gs-link" data-action="toggle-dismissed" aria-pressed="${v.dismissed.pressed}">${esc(v.dismissed.label)}</button>` : "") +
        "</div>"
    );
    if (v.capped) parts.push(`<p class="gs-hint gs-hint--block">${esc(v.capped)}</p>`);
    parts.push('<div id="gsSelBar">' + selectionHtml(v.selbar) + "</div>");
    v.notes.forEach((n) => parts.push(note(esc(n.text), n.tone)));
    if (v.none) parts.push(emptyHtml(v.none));
    else parts.push(`<div class="gs-list">${v.cards.map(signalCardHtml).join("")}</div>`);
    if (v.readNotes.length) {
      parts.push(`<details class="gs-notes"><summary>How to read these signals</summary><ul>${v.readNotes.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`);
    }
    return parts.join("");
  }

  function signalsPane(m) {
    return signalsPaneHtml(signalsView(m));
  }

  // ── campaigns ─────────────────────────────────────────────────────────────────────────────────
  function funnelText(counts) {
    const c = counts || {};
    return `${c.sent || 0} sent · ${c.replied || 0} replied · ${c.meetings || 0} ${(c.meetings || 0) === 1 ? "meeting" : "meetings"}`;
  }

  function dncModel(list, open) {
    if (!list || !list.length) return null;
    return { open: !!open, list: list.map((s) => ({ key: String(s.key == null ? "" : s.key), name: String(s.name || s.key || ""), date: fmtDate(s.created_at) || "" })) };
  }

  function dncHtml(d) {
    if (!d) return "";
    return (
      `<details class="gs-notes gs-dnc"${d.open ? " open" : ""}><summary>Do-not-contact list (${d.list.length})</summary>` +
      `<p class="gs-hint">These buyers asked not to be contacted. They are left out of every export and cannot be added to a campaign.</p><ul class="gs-dnc__list">` +
      d.list.map((s) => `<li><span>${esc(s.name)}</span><span class="gs-hint">${esc(s.date)}</span>` +
        `<button type="button" class="gs-link" data-action="remove-suppression" data-key="${esc(s.key)}">Remove</button></li>`).join("") +
      "</ul></details>"
    );
  }

  function suppressionsBlock(list, open) {
    return dncHtml(dncModel(list, open));
  }

  /* The Campaigns pane as a model. kind: "loading", "error" or "list" (rows empty: the "No campaigns yet" box). */
  function campaignsView(m) {
    if (m.status === "loading" && !m.list) return { kind: "loading", text: "Loading campaigns…" };
    if (m.status === "error") return { kind: "error", message: String(m.error || "Something went wrong."), retry: "reload-campaigns" };
    const list = m.list || [];
    const n = list.length ? Number(m.duplicateDrafts) || 0 : 0;
    return {
      kind: "list",
      tidy: n ? { text: `${n} of these ${n === 1 ? "is a copy" : "are copies"} of an earlier draft that nothing was sent from.`, button: `Remove the ${n === 1 ? "copy" : "copies"}` } : null,
      rows: list.map((c) => ({
        id: String(c.id), name: String(c.name == null ? "" : c.name), hint: `${c.category_label || ""}${c.profile_name ? ` · ${c.profile_name}` : ""}`,
        status: String(CAMPAIGN_STATUS[c.status] || c.status || ""), tone: CAMPAIGN_TONE[c.status] || "", channel: String(c.channel_label || c.channel || ""),
        targets: String((c.counts || {}).targets || 0), funnel: funnelText(c.counts), ago: timeAgo(c.last_activity_at || c.created_at),
      })),
      dnc: dncModel(m.suppressions, m.suppressionsOpen),
    };
  }

  const NO_CAMPAIGNS = {
    title: "No campaigns yet",
    text: "Start one from a signal: tick the buyers you want to approach and choose Create campaign. You export the list and send it from your own mail or Mailchimp, or send it through Outreach.",
  };

  function campaignsPaneHtml(v) {
    if (v.kind === "loading") return loading(v.text);
    if (v.kind === "error") return errorHtml(v);
    if (!v.rows.length) return emptyHtml(NO_CAMPAIGNS) + dncHtml(v.dnc);
    const tidy = v.tidy
      ? `<div class="gs-hint" style="margin:0 0 8px">${esc(v.tidy.text)} <button type="button" class="gs-link" data-action="tidy-drafts">${esc(v.tidy.button)}</button></div>`
      : "";
    return (
      tidy +
      '<div class="gs-card"><div class="gs-tablewrap"><table class="gs-table"><thead><tr><th>Campaign</th><th>Status</th><th>Channel</th><th class="gs-num">Buyers</th><th>Funnel</th><th>Last activity</th><th><span class="visually-hidden">Open</span></th></tr></thead><tbody>' +
      v.rows.map((c) =>
        `<tr><td><button type="button" class="gs-link gs-link--strong" data-action="open-campaign" data-id="${esc(c.id)}">${esc(c.name)}</button>` +
        `<div class="gs-hint">${esc(c.hint)}</div></td>` +
        `<td>${badge(esc(c.status), c.tone)}</td>` +
        `<td>${esc(c.channel)}</td><td class="gs-num">${esc(c.targets)}</td>` +
        `<td class="gs-mono">${esc(c.funnel)}</td><td>${esc(c.ago)}</td>` +
        `<td><button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="open-campaign" data-id="${esc(c.id)}">Open →</button></td></tr>`).join("") +
      "</tbody></table></div></div>" +
      dncHtml(v.dnc)
    );
  }

  function campaignsPane(m) {
    return campaignsPaneHtml(campaignsView(m));
  }

  // ── campaign builder ──────────────────────────────────────────────────────────────────────────
  function statusOptions(current) {
    return Object.keys(TARGET_STATUS)
      .map((k) => `<option value="${k}"${k === current ? " selected" : ""}>${esc(TARGET_STATUS[k])}</option>`)
      .join("");
  }

  /* The campaign builder is a plain model too (builderView), drawn by builderPaneHtml here or by Growth.tsx. Models hold plain
     text: where a line mixes text with bold or code, the model holds the pieces. */

  // The server looks the buyer's published inbox up (the notice, then the buyer's website) and fills the box. This
  // only says where that stands. The notice link stays as the manual fallback when nothing was published.
  function lookupModel(t) {
    if (t._lookup === "looking") return { kind: "looking" };
    const link = (t.links || []).map((l) => safeUrl(l && l.url)).find(Boolean) || "";
    if (t._lookup === "personal_only") {
      const sg = t._suggest;
      const from = sg && sg.source === "website" ? "the buyer's website" : "the notice";
      return sg && sg.email
        ? { kind: "suggest", from: from[0].toUpperCase() + from.slice(1), email: String(sg.email), id: String(t.id), link }
        : { kind: "personal", link };
    }
    if (t._lookup === "not_found") return { kind: "notfound", link };
    return { kind: "none", link };
  }

  function lookupHtml(l) {
    if (l.kind === "looking") return `<div class="gs-hint">Looking for the buyer's contact…</div>`;
    const manual = l.link
      ? ` <a class="gs-link" href="${esc(l.link)}" target="_blank" rel="noreferrer noopener">Check the notice ↗</a>`
      : " Look on the buyer's website for a procurement inbox.";
    if (l.kind === "suggest") {
      return `<div class="gs-hint">${esc(l.from)} names a contact: <b>${esc(l.email)}</b> (a named person, not a shared inbox). ` +
        `<button type="button" class="gs-btn gs-btn--sm" data-action="use-suggestion" data-id="${esc(l.id)}" data-email="${esc(l.email)}">Use this address</button> ` +
        `or type a role inbox yourself.${manual}</div>`;
    }
    if (l.kind === "personal") return `<div class="gs-hint">Only a named person's address is published. Add a role inbox yourself.${manual}</div>`;
    if (l.kind === "notfound") return `<div class="gs-hint">No public inbox found.${manual}</div>`;
    return l.link
      ? `<div class="gs-hint">No address yet. <a class="gs-link" href="${esc(l.link)}" target="_blank" rel="noreferrer noopener">Find the contact on the notice ↗</a></div>`
      : `<div class="gs-hint">No address yet. Look on the buyer's website or the notice for a procurement inbox.</div>`;
  }

  function noticeLink(t) {
    return lookupHtml(lookupModel(t));
  }

  // Where an address that the server filled in came from, so the user can check it.
  function foundModel(t) {
    const f = t.contact_found;
    if (!f || !t.contact_email) return null;
    return { url: safeUrl(f.url) || "", where: f.source === "notice" ? "the notice" : "the buyer's website" };
  }

  function foundHtml(f) {
    if (!f) return "";
    return `<div class="gs-hint">Found on ${f.url ? `<a class="gs-link" href="${esc(f.url)}" target="_blank" rel="noreferrer noopener">${f.where} ↗</a>` : f.where}. Check it before you send.</div>`;
  }

  function foundNote(t) {
    return foundHtml(foundModel(t));
  }

  // The global watchlist button (web/watchlist.js); absent when that script is not loaded (the Node tests).
  function watchModel(t) {
    return typeof window !== "undefined" && window.TFWatch && window.TFWatch.buttonModel ? window.TFWatch.buttonModel("buyer", t.buyer_name, t.buyer_name, "growth_studio") : null;
  }

  function watchButton(t) {
    const w = watchModel(t);
    return w ? " " + window.TFWatch.modelHtml(w) : "";
  }

  // One buyer: who and why on the left, the address in the middle, status and Remove on the right.
  // opts: previewing (the row whose message is in the preview), hidden (filtered out of the list), kind (ready / needs / off).
  function targetModel(t, opts) {
    const o = opts || {};
    return {
      id: String(t.id), kind: String(o.kind || ""), hidden: !!o.hidden, off: !t.included || !!t.opted_out, previewing: !!o.previewing,
      included: !!t.included, optedOut: !!t.opted_out, buyer: String(t.buyer_name == null ? "" : t.buyer_name), watch: watchModel(t),
      signalLabel: String(t.signal_label == null ? "" : t.signal_label), tone: (TYPES[t.signal_type] || {}).tone || "", headline: String(t.headline || ""),
      email: String(t.contact_email || ""), personal: !!t.personal_email, found: foundModel(t),
      lookup: !t.contact_email && !t.opted_out ? lookupModel(t) : null, status: String(t.status == null ? "" : t.status),
    };
  }

  function targetHtml(r) {
    return (
      `<div class="gs-target${r.off ? " is-off" : ""}${r.previewing ? " is-previewing" : ""}" data-id="${esc(r.id)}" data-kind="${esc(r.kind)}"${r.hidden ? " hidden" : ""}>` +
      `<input type="checkbox" class="gs-target__on" data-action="target-include" data-id="${esc(r.id)}"${r.included ? " checked" : ""}${r.optedOut ? " disabled" : ""} aria-label="Include ${esc(r.buyer)} in this campaign">` +
      `<div class="gs-target__main">` +
      `<div class="gs-target__info" data-action="preview-buyer" data-id="${esc(r.id)}" title="Show the message this buyer receives"><span class="gs-target__who"><b>${esc(r.buyer)}</b>${r.watch ? " " + window.TFWatch.modelHtml(r.watch) : ""}${r.optedOut ? " " + badge("Do not contact", "bad") : ""}</span>` +
      `<div class="gs-target__sig">${badge(esc(r.signalLabel), r.tone)} <span>${esc(r.headline)}</span></div></div>` +
      `<div class="gs-target__email">` +
      `<input type="email" class="gs-input gs-input--sm" data-field="contact_email" data-id="${esc(r.id)}" value="${esc(r.email)}" placeholder="procurement@…" autocomplete="off" aria-label="Contact email for ${esc(r.buyer)}">` +
      (r.personal ? `<div class="gs-hint gs-hint--warn">Looks like a named person's address. Use a role-based inbox such as procurement@ where you can.</div>` : "") +
      foundHtml(r.found) +
      (r.lookup ? lookupHtml(r.lookup) : "") +
      `</div>` +
      `<span class="gs-target__ctl"><select class="gs-select gs-select--sm" data-field="status" data-id="${esc(r.id)}" aria-label="Status for ${esc(r.buyer)}">${statusOptions(r.status)}</select>` +
      `<button type="button" class="gs-icon-btn" data-action="remove-target" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.buyer)} from this campaign" title="Remove">×</button></span>` +
      `</div></div>`
    );
  }

  function targetRow(t, opts) {
    return targetHtml(targetModel(t, opts));
  }

  function warningsModel(warnings) {
    return (warnings || []).map((w) => String(w && w.text != null ? w.text : ""));
  }

  function warningsListHtml(list) {
    return list.length ? `<ul class="gs-warnings">${list.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : "";
  }

  function warningsHtml(warnings) {
    return warningsListHtml(warningsModel(warnings));
  }

  /* The preview of the message for one buyer. kind: "none" (no buyer to show), "loading", "error" (the preview could not be
     made) or "mail". error is the message of a failed preview request (only the controller sets it). */
  function previewModel(p, targets, selectedId, error) {
    const choices = (targets || []).filter((t) => !t.opted_out);
    if (!choices.length) return { kind: "none" };
    if (error) return { kind: "error", message: String(error) };
    const at = Math.max(0, choices.findIndex((t) => t.id === selectedId));
    const head = { choices: choices.map((t) => ({ id: String(t.id), name: String(t.buyer_name == null ? "" : t.buyer_name), on: t.id === selectedId })), at: at + 1, n: choices.length };
    if (!p) return { kind: "loading", head };
    const issues = [];
    if (p.missing && p.missing.length) issues.push(`This buyer has no value for ${p.missing.map((n) => "{{" + n + "}}").join(", ")}, so that part will be blank.`);
    if (p.unknown && p.unknown.length) issues.push(`Not a merge field: ${p.unknown.map((n) => "{{" + n + "}}").join(", ")}.`);
    return {
      kind: "mail", head, to: String(p.to || ""), targetId: String(p.target_id == null ? "" : p.target_id), subject: String(p.subject == null ? "" : p.subject),
      files: (p.attachments || []).map((f) => String(f.name == null ? "" : f.name)).join(", "), html: String(p.html || ""), body: String(p.body == null ? "" : p.body), issues,
    };
  }

  function previewHeadHtml(h) {
    const picker = `<select id="gsPreviewTarget" class="gs-select gs-select--sm" aria-label="Preview the message for">${h.choices
      .map((t) => `<option value="${esc(t.id)}"${t.on ? " selected" : ""}>${esc(t.name)}</option>`)
      .join("")}</select>`;
    const pager = `<span class="gs-pager"><span class="gs-hint">${h.at} of ${h.n}</span>` +
      `<button type="button" class="gs-icon-btn" data-action="preview-step" data-dir="-1" aria-label="Previous buyer"${h.n < 2 ? " disabled" : ""}>‹</button>` +
      `<button type="button" class="gs-icon-btn" data-action="preview-step" data-dir="1" aria-label="Next buyer"${h.n < 2 ? " disabled" : ""}>›</button></span>`;
    return `<div class="gs-preview__head"><span>Preview for</span>${picker}${pager}</div>`;
  }

  function previewViewHtml(v) {
    if (v.kind === "none") return '<p class="gs-hint">Add a buyer to see the message as they will read it.</p>';
    if (v.kind === "error") return `<p class="gs-hint gs-hint--warn">${esc(v.message)}</p>`;
    if (v.kind === "loading") return previewHeadHtml(v.head) + loading("Preparing the preview…");
    return (
      previewHeadHtml(v.head) +
      // has-rich is set here when there is a formatted version (fillRich would add it anyway), so the drawing is final
      `<div class="gs-mail${v.html ? " has-rich" : ""}"><div class="gs-mail__hd">` +
      `<div class="gs-preview__to"><span class="gs-mail__k">To</span><span>${v.to ? esc(v.to) : `<i>no email address yet</i> <button type="button" class="gs-link" data-action="focus-email" data-id="${esc(v.targetId)}">Add one</button>`}</span></div>` +
      `<div class="gs-preview__subject"><span class="gs-mail__k">Subject</span><span><b>${esc(v.subject)}</b></span></div>` +
      (v.files ? `<div class="gs-preview__files"><span class="gs-mail__k">Files</span><span>${esc(v.files)}</span></div>` : "") +
      `</div>` +
      (v.html ? `<div class="gs-preview__rich" data-rich="${esc(v.html)}"></div>` : "") +
      `<pre class="gs-preview__body">${esc(v.body)}</pre></div>` +
      (v.issues.length ? `<ul class="gs-warnings">${v.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "")
    );
  }

  function previewHtml(p, targets, selectedId) {
    return previewViewHtml(previewModel(p, targets, selectedId));
  }

  function mergeModel(fields, types) {
    const want = new Set(types && types.length ? types : DEFAULT_TYPES);
    return (fields || []).filter((f) => (f.types || []).some((t) => want.has(t))).map((f) => ({ name: String(f.name == null ? "" : f.name), label: String(f.label == null ? "" : f.label) }));
  }

  function mergeHtml(list) {
    return list.map((f) => `<button type="button" class="gs-chip gs-chip--code" data-action="insert-field" data-name="${esc(f.name)}" title="${esc(f.label)}">{{${esc(f.name)}}}</button>`).join("");
  }

  function mergeChips(fields, types) {
    return mergeHtml(mergeModel(fields, types));
  }

  // ── a formatted message: the editor's toolbar, what is allowed in it, and the files that travel with it ──
  const RICH_TAGS = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "S", "A", "UL", "OL", "LI", "H2", "H3", "BLOCKQUOTE", "HR"]);
  const RICH_ALIAS = { DIV: "P", H1: "H2", H4: "H3", H5: "H3", H6: "H3", STRIKE: "S", DEL: "S" };
  const RICH_SKIP = new Set(["SCRIPT", "STYLE", "HEAD", "TITLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "SVG", "MATH"]);

  // The same allow-list the server applies (tender_app/email_rich.py), applied again before anything is shown: only these tags, no
  // attributes except a web or mail address on a link. Without a browser (the Node tests) it falls back to the text alone.
  function safeHtml(html) {
    const src = String(html == null ? "" : html);
    if (typeof DOMParser === "undefined" || typeof document === "undefined") return esc(src.replace(/<[^>]*>/g, ""));
    const doc = new DOMParser().parseFromString("<body>" + src, "text/html");
    const out = document.createElement("div");
    const walk = (from, into) => {
      from.childNodes.forEach((n) => {
        if (n.nodeType === 3) return void into.appendChild(document.createTextNode(n.nodeValue));
        if (n.nodeType !== 1 || RICH_SKIP.has(n.tagName)) return;
        const tag = RICH_ALIAS[n.tagName] || n.tagName;
        if (!RICH_TAGS.has(tag)) return void walk(n, into);
        if (tag === "A") {
          const href = (n.getAttribute("href") || "").trim();
          if (!/^(https?:\/\/|mailto:)[^\s<>"']+$/i.test(href)) return void walk(n, into);
          const a = document.createElement("a");
          a.setAttribute("href", href);
          a.setAttribute("target", "_blank");
          a.setAttribute("rel", "noopener noreferrer");
          walk(n, a);
          return void into.appendChild(a);
        }
        const el = document.createElement(tag.toLowerCase());
        if (tag !== "BR" && tag !== "HR") walk(n, el);
        into.appendChild(el);
      });
    };
    walk(doc.body, out);
    return out.innerHTML;
  }

  // A message written as plain text, as paragraphs for the editor.
  function textToHtml(text) {
    return String(text == null ? "" : text)
      .replace(/\r\n?/g, "\n")
      .trim()
      .split(/\n\s*\n/)
      .filter((p) => p.trim())
      .map((p) => "<p>" + esc(p.replace(/^\n+|\n+$/g, "")).replace(/\n/g, "<br>") + "</p>")
      .join("");
  }

  // Fill the editor and the formatted previews, which carry their HTML in an attribute so the markup here never holds any.
  function fillRich(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-html]").forEach((el) => {
      el.innerHTML = safeHtml(el.getAttribute("data-html"));
      el.removeAttribute("data-html");
    });
    root.querySelectorAll("[data-rich]").forEach((el) => {
      el.innerHTML = safeHtml(el.getAttribute("data-rich"));
      el.removeAttribute("data-rich");
      if (el.parentNode && el.parentNode.classList) el.parentNode.classList.add("has-rich");
    });
  }

  function richToolbar() {
    const b = (cmd, label, tip, extra) =>
      `<button type="button" class="gs-btn gs-btn--sm gs-rich__btn" data-action="rich-cmd" data-cmd="${cmd}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"${extra || ""}>${label}</button>`;
    return (
      `<div class="gs-richbar" role="toolbar" aria-label="Format the message">` +
      b("bold", "<b>B</b>", "Make the selected text bold.") + b("italic", "<i>I</i>", "Make the selected text italic.") + b("underline", "<u>U</u>", "Underline the selected text.") +
      b("ul", "• List", "Turn the selected lines into a bulleted list.") + b("ol", "1. List", "Turn the selected lines into a numbered list.") +
      b("link", "Link", "Turn the selected text into a link to a web or email address.") + b("clear", "Clear", "Remove the formatting from the selected text.") +
      `</div>`
    );
  }

  const fileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace(/\.0$/, "") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

  // Files that go with every email of the campaign. They are sent from the user's own email account only.
  function attachModel(files) {
    const list = Array.isArray(files) ? files : [];
    return {
      hint: list.length ? plural(list.length, "file") + " attached" : "Up to 10 files, 10 MB together. Sent from your own email account.",
      files: list.map((f) => ({ id: String(f.id == null ? "" : f.id), name: String(f.name == null ? "" : f.name), size: fileSize(f.size || 0) })),
    };
  }

  function attachHtml(a) {
    return (
      `<div class="gs-attach"><div class="gs-attach__row"><button type="button" class="gs-btn gs-btn--sm" data-action="attach-files">Attach files</button>` +
      `<input type="file" id="gsAttachInput" class="visually-hidden" multiple tabindex="-1" aria-label="Choose files to attach">` +
      `<span class="gs-hint">${esc(a.hint)}</span></div>` +
      (a.files.length
        ? `<ul class="gs-attach__list">${a.files.map((f) =>
            `<li class="gs-attach__item"><span class="gs-attach__name">${esc(f.name)}</span> <span class="gs-hint">${esc(f.size)}</span>` +
            `<button type="button" class="gs-icon-btn" data-action="remove-attachment" data-id="${esc(f.id)}" aria-label="Remove ${esc(f.name)}" title="Remove">×</button></li>`).join("")}</ul>`
        : "") +
      `</div>`
    );
  }

  function attachmentsBlock(files) {
    return attachHtml(attachModel(files));
  }

  // Which company the campaign speaks for (its name, contact and signature). Only offered when the user has company profiles.
  // options: [value, label, selected]; null when there is nothing to choose.
  function companyModel(c, profiles) {
    const list = Array.isArray(profiles) ? profiles.filter((p) => p && p.id != null) : [];
    if (!list.length) return null;
    const known = list.some((p) => p.id === c.profile_id);
    const options = [];
    if (c.profile_id == null || !known) options.push({ value: "", label: String(c.profile_name || "No company"), on: true });
    list.forEach((p) => options.push({ value: String(p.id), label: String(p.name == null ? "" : p.name), on: p.id === c.profile_id }));
    return { options };
  }

  function companyHtml(m) {
    if (!m) return "";
    return `<label class="gs-inline">Company <select class="gs-select gs-select--sm" data-field="campaign-profile">${m.options
      .map((o) => `<option value="${esc(o.value)}"${o.on ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`;
  }

  function companySelect(c, profiles) {
    return companyHtml(companyModel(c, profiles));
  }

  // Shown at the top of the builder when no email can be sent yet: the same way to connect as the Inbox tab offers.
  function emailConnectShown(o) {
    const info = o && o.info;
    if (!info || (o.status !== "ok" && o.status !== "error")) return false;
    return !(info.ready || ownAccount(info));
  }

  function emailConnectHtml() {
    return (
      `<section class="gs-card gs-conn-card" aria-label="Email is not connected"><div class="gs-conn-card__txt"><div class="gs-card__title">Email is not connected</div>` +
      `<p class="gs-hint gs-hint--warn">No email account is set up yet, so nothing can be sent. Add your own email account (Gmail, Outlook or any SMTP login) or connect Outreach. The window opens on this page.</p></div>` +
      `<div class="gs-actions gs-actions--tight">${openConnections("mail", "＋ Add an email account", true, "Open Connections on this page to add your own email account (Gmail, Outlook or any other provider).")}` +
      `${openConnections("outreach", "Connect Outreach", false, "Sign in to Outreach, or create an account, in a window on this page.")}` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again which email accounts you have.">Refresh accounts</button></div></section>`
    );
  }

  function emailConnectNotice(o) {
    return emailConnectShown(o) ? emailConnectHtml() : "";
  }

  // The same box for the Social, Calls and Inbox tabs (kind "social" | "calls" | "mail"). Shown while that channel cannot be used.
  // Outreach not connected: a connect button; connected but no number / social account yet: the Connections button.
  // The model: null (nothing to show), {mail: true} (the email box above) or {title, text, ready}.
  function channelNoticeModel(kind, o) {
    if (kind === "mail") return emailConnectShown(o) ? { mail: true } : null;
    const info = o && o.info;
    if (!info || (o.status !== "ok" && o.status !== "error")) return null;
    const w = info.wallet || {};
    let title, text;
    if (kind === "calls") {
      const phones = w.phone_status && Number.isFinite(w.phone_status.active) ? w.phone_status.active : Number(w.phone_numbers) || 0;
      if (info.ready && phones > 0) return null;
      title = "Calls are not connected";
      text = info.ready
        ? "Your Outreach account has no phone number yet, so the AI has no line to call from. Phone numbers belong to the Outreach account: once it has one, open Connections and press Refresh."
        : "Outreach is not connected, so no calls can be made. Connect Outreach, then add a phone number to it. The window opens on this page.";
    } else {
      const nets = (Array.isArray(w.social_channels) ? w.social_channels : []).filter(Boolean);
      if (info.ready && nets.length) return null;
      title = "Social is not connected";
      text = info.ready
        ? "No social account is connected yet, so posts cannot be published. Open Connections to connect LinkedIn, Facebook, Instagram, X or Threads."
        : "Outreach is not connected, so nothing can be posted. Connect Outreach, then connect your social accounts. The window opens on this page.";
    }
    return { title, text, ready: !!info.ready };
  }

  function channelNoticeHtml(n) {
    if (!n) return "";
    if (n.mail) return emailConnectHtml();
    return (
      `<section class="gs-card gs-conn-card" aria-label="${esc(n.title)}"><div class="gs-conn-card__txt"><div class="gs-card__title">${esc(n.title)}</div>` +
      `<p class="gs-hint gs-hint--warn">${esc(n.text)}</p></div>` +
      `<div class="gs-actions gs-actions--tight">${n.ready
        ? openConnections("outreach", "Open Connections", true, "Open Connections on this page to connect it.")
        : openConnections("outreach", "Connect Outreach", true, "Sign in to Outreach, or create an account, in a window on this page.")}` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again what is connected.">Refresh accounts</button></div></section>`
    );
  }

  function channelConnectNotice(kind, o) {
    return channelNoticeHtml(channelNoticeModel(kind, o));
  }

  // The chips to the right of the Growth Studio tabs: what is connected (and to what) and what is not. Each opens Connections.
  function connView(conn) {
    const info = conn && conn.info;
    if (!info) return { checking: !!(conn && conn.status === "loading"), items: [] };
    const w = info.wallet || {};
    const own = ownAccounts(info);
    const boxes = (Array.isArray(w.mailboxes) ? w.mailboxes : []).filter((b) => b && b.email);
    const phones = w.phone_status && Number.isFinite(w.phone_status.active) ? w.phone_status.active : Number(w.phone_numbers) || 0;
    const nets = (Array.isArray(w.social_channels) ? w.social_channels : []).filter(Boolean).map((n) => String(n).replace(/^./, (c) => c.toUpperCase()));
    const items = [
      ["Email", "mail", own.length ? own[0].from_email : boxes.length ? boxes[0].email : ""],
      ["Calls", "outreach", info.ready && phones > 0 ? plural(phones, "number") : ""],
      ["Social", "outreach", info.ready && nets.length ? nets.join(", ") : ""],
    ];
    return {
      checking: false,
      items: items.map(([name, which, detail]) => {
        const on = !!detail;
        return { name, which, on, detail: on ? String(detail) : "not connected",
          tip: on ? `${name} is connected. Open Connections to change it.` : `${name} is not connected. Open Connections to connect it.` };
      }),
    };
  }

  function connHtml(v) {
    if (v.checking) return `<span class="gs-hint">Checking connections…</span>`;
    return v.items.map((c) =>
      `<button type="button" class="gs-conn gs-conn--${c.on ? "on" : "off"}" data-open-connections="${c.which}" data-tip="${esc(c.tip)}">` +
      `<i class="gs-dot${c.on ? " gs-dot--on" : ""}" aria-hidden="true"></i> <b>${c.name}</b> <span>${esc(c.detail)}</span></button>`).join("");
  }

  // The chips to the right of the Growth Studio tabs: what is connected (and to what) and what is not. Each opens Connections.
  function connectionChips(conn) {
    return connHtml(connView(conn));
  }

  // The three buyer filters above the list: all of them, the ones ready to send, the ones still missing an address.
  function buyerKind(t) {
    return t.opted_out || !t.included ? "off" : t.contact_email ? "ready" : "needs";
  }

  /* The campaign builder as a model. kind: "loading", "error", "none" (no campaign open) or "open". Besides the builder state
     (status, error, detail, draft, dirty, preview, previewTarget, warnings, drafting, options, aiNote, outreach, profiles,
     filterCategory, rightTab, buyerFilter) m may carry previewError (the preview could not be made), mcText (the Mailchimp text
     to select by hand), draftVersion (bumped when the message is replaced from outside the editor: React then reloads it) and
     resetNonce (bumped when the controls must be put back to what the server has: React then draws them afresh). */
  function builderView(m) {
    if (m.status === "loading" && !m.detail) return { kind: "loading", text: "Opening the campaign…" };
    if (m.status === "error") return { kind: "error", message: String(m.error || "Something went wrong."), retry: "back-to-campaigns" };
    const d = m.detail;
    if (!d) return { kind: "none", title: "No campaign open", text: "Open one from the Campaigns tab, or start one from a signal." };
    const c = d.campaign;
    const draft = m.draft || { subject: c.subject, body: c.body, html: c.body_html || "" };
    const types = Array.from(new Set(d.targets.map((t) => t.signal_type)));
    const channels = (m.options && m.options.channels) || [{ id: c.channel, label: c.channel_label }];
    const cost = m.options && m.options.credit_cost_draft;
    const eligible = d.eligible;
    const unsigned = !(d.sender && (d.sender.company_name || d.sender.sender_name));
    const live = d.targets.filter((t) => t.included && !t.opted_out);
    const missing = live.filter((t) => !t.contact_email).length;
    const buyersOk = live.length > 0 && !missing;
    const msgOk = !m.dirty;
    const allOk = buyersOk && msgOk;
    const files = (d.attachments || []).length;
    const firstTodo = [buyersOk, msgOk, allOk, allOk].findIndex((x) => !x); // the step the reader should do next
    const step = (n, target, label, sub, ok) => ({ n, target, label, sub, ok, current: n - 1 === firstTodo });

    // who it goes from and whether there is a way to send (the Send button is in the header, and in the Sending card)
    const o = m.outreach;
    const oinfo = o && o.info;
    const canSend = !!(oinfo && (oinfo.ready || ownAccount(oinfo)));
    let from = null;
    let send = null;
    if (canSend) {
      const choice = senderChoice(oinfo, o.mailbox);
      const own = isOwnChoice(choice) ? accountForChoice(oinfo, choice) : null;
      const boxes = (oinfo.wallet && Array.isArray(oinfo.wallet.mailboxes) ? oinfo.wallet.mailboxes : []).filter((b) => b && b.email);
      const picked = own ? own.from_email : (boxes.find((b) => String(b.id || b.email) === choice) || boxes[0] || {}).email;
      const filesOk = !files || !!own; // Outreach cannot carry attached files
      const sendable = live.length - missing;
      const ready = sendable > 0 && msgOk && filesOk && !o.pushing;
      const why = !live.length ? "Tick at least one buyer." : !sendable ? "No buyer has an email address yet." : !msgOk ? "Save the message first."
        : !filesOk ? "Attached files can only be sent from your own email account." : "";
      const keyMode = own ? "" : oinfo.mode === "live" ? " · Live key" : " · Test mode";
      from = picked ? `Sending from ${picked}${keyMode}` : null;
      send = { why: ready || !why ? "" : why, ready, label: o.pushing ? "Sending…" : sendable > 0 ? `Send ${plural(sendable, "email")}` : "Send mail" };
    }

    // The builder shows the campaign that is open. Changing the category filter does not change it: say so, and offer Signals.
    const other = m.filterCategory && c.category_label && m.filterCategory !== c.category_label;
    // A campaign made while several categories were selected is named "A + B + C": the filter may be one of them
    const parts = String(c.category_label || "").split(" + ").map((x) => x.trim()).filter(Boolean);
    const within = other && parts.length > 1 && parts.includes(m.filterCategory);
    const notice = within
      ? `This campaign was made with ${parts.length} categories selected (${c.category_label}), so its buyers come from all of them. ` +
        `The category filter only changes the Signals list, never a campaign that is already open. To email only ${m.filterCategory} buyers, choose them in Signals and start a new campaign.`
      : other
        ? `This campaign is for ${c.category_label}. Your filter is ${m.filterCategory}, which does not change a campaign that is already open.`
        : "";

    const kinds = d.targets.map(buyerKind);
    const bf = ["ready", "needs"].includes(m.buyerFilter) ? m.buyerFilter : "all";
    return {
      kind: "open", campaignId: String(c.id), connect: emailConnectShown(m.outreach), nonce: Number(m.resetNonce) || 0,
      head: {
        name: String(c.name == null ? "" : c.name), active: c.status === "active", statusLabel: String(CAMPAIGN_STATUS[c.status] || c.status || ""),
        sub: `${c.channel_label || "Email"} campaign${c.profile_name ? " · " + c.profile_name : ""}`, from, send, eligible: !!eligible,
        channels: channels.map((ch) => ({ id: String(ch.id == null ? "" : ch.id), label: String(ch.label == null ? "" : ch.label), on: ch.id === c.channel })),
        company: companyModel(c, m.profiles),
        statuses: Object.keys(CAMPAIGN_STATUS).map((k) => ({ id: k, label: CAMPAIGN_STATUS[k], on: k === c.status })),
        mcText: m.mcText == null ? null : String(m.mcText),
        steps: [
          step(1, "gsBuyersCard", "Buyers", `${live.length - missing} of ${live.length} ready`, buyersOk),
          step(2, "gsMessageCard", "Message", msgOk ? "Saved" : "Unsaved changes", msgOk),
          step(3, "gsPreviewCard", "Preview", live.length ? "Check each buyer" : "No buyers yet", allOk),
          step(4, "gsSendCard", "Send", allOk ? `${live.length - missing} ready to send` : "Not ready yet", allOk),
        ],
        missing: missing ? `⚠ ${missing} selected ${missing === 1 ? "buyer has" : "buyers have"} no email address and will be left out.` : "",
      },
      notice: notice ? { text: notice, button: `Choose ${m.filterCategory} buyers in Signals` } : null,
      buyers: {
        hint: `${eligible} of ${d.targets.length} will be exported${live.length ? ` · ${live.length - missing} ready` : ""}. Untick a buyer to leave them out. Add a published, role-based inbox for each, then record what happens after you send.`,
        eligible: !!eligible,
        chips: [["all", "All", d.targets.length], ["ready", "Ready", kinds.filter((k) => k === "ready").length], ["needs", "Needs address", kinds.filter((k) => k === "needs").length]]
          .map(([id, label, n]) => ({ id, label, n, on: bf === id })),
        rows: d.targets.map((t, i) => targetModel(t, { previewing: t.id === m.previewTarget, hidden: bf !== "all" && kinds[i] !== bf, kind: kinds[i] })),
        statuses: Object.keys(TARGET_STATUS).map((k) => ({ id: k, label: TARGET_STATUS[k] })),
      },
      message: {
        dirty: !!m.dirty, subject: String(draft.subject == null ? "" : draft.subject), html: String(draft.html || textToHtml(draft.body)), body: String(draft.body == null ? "" : draft.body),
        version: Number(m.draftVersion) || 0, attach: attachModel(d.attachments), unsigned,
        fields: mergeModel(m.options && m.options.merge_fields, types), drafting: !!m.drafting, cost: cost ? `${cost} ${cost === 1 ? "credit" : "credits"}` : "",
        aiNote: String(m.aiNote || ""), warnings: warningsModel(m.warnings || d.warnings),
      },
      preview: previewModel(m.preview, d.targets, m.previewTarget, m.previewError),
      tab: m.rightTab === "message" ? "message" : "preview",
      outreach: outreachModel(m.outreach, eligible, m.dirty, missing, files),
    };
  }

  const ACT = (cls) => `<button type="button" class="gs-btn gs-btn--sm" data-action="goto-signals">${cls}</button>`;

  function builderPaneHtml(v) {
    if (v.kind === "loading") return loading(v.text);
    if (v.kind === "error") return errorHtml(v);
    if (v.kind === "none") return emptyHtml(v);
    const h = v.head;
    const steps =
      `<nav class="gs-steps" aria-label="Campaign steps">` +
      h.steps.map((s) =>
        `<button type="button" class="gs-step ${s.ok ? "is-done" : "is-todo"}${s.current ? " is-current" : ""}" data-action="goto-step" data-target="${s.target}"><span class="gs-step__dot">${s.ok ? "✓" : s.n}</span>` +
        `<span class="gs-step__txt"><b>${s.label}</b><small>${esc(s.sub)}</small></span></button>`).join("") +
      `</nav>`;
    const exportMenu =
      `<details class="gs-menu"><summary class="gs-btn" data-tip="Download the list or copy the message to use in your own mail tool.">Export</summary><div class="gs-menu__list">` +
      `<button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="export" data-format="csv"${h.eligible ? "" : " disabled"}>Export CSV</button>` +
      `<button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="export" data-format="mailchimp"${h.eligible ? "" : " disabled"}>Mailchimp audience (CSV)</button>` +
      `<button type="button" class="gs-btn gs-btn--ghost gs-btn--sm" data-action="copy-mailchimp">Copy message for Mailchimp</button></div></details>`;
    // the channel, company and status of the campaign, and Delete, behind one ⋯ menu so the header stays quiet
    const moreMenu =
      `<details class="gs-menu gs-menu--settings"><summary class="gs-btn gs-btn--ghost" aria-label="Campaign settings" data-tip="Channel, company and status of this campaign, and Delete.">⋯</summary><div class="gs-menu__list gs-menu__list--form">` +
      `<label class="gs-inline">Channel <select class="gs-select gs-select--sm" data-field="campaign-channel">${h.channels
        .map((ch) => `<option value="${esc(ch.id)}"${ch.on ? " selected" : ""}>${esc(ch.label)}</option>`).join("")}</select></label>` +
      companyHtml(h.company) +
      `<label class="gs-inline">Status <select class="gs-select gs-select--sm" data-field="campaign-status">${h.statuses
        .map((k) => `<option value="${k.id}"${k.on ? " selected" : ""}>${esc(k.label)}</option>`).join("")}</select></label>` +
      `<button type="button" class="gs-btn gs-btn--ghost gs-btn--danger gs-btn--sm" data-action="delete-campaign">Delete campaign</button></div></details>`;
    const sendBtn = h.send
      ? `<div class="gs-bhead__go">${h.send.why ? `<span class="gs-hint">${esc(h.send.why)}</span>` : ""}` +
        `<button type="button" class="gs-btn gs-btn--gold" data-action="outreach-send"${h.send.ready ? "" : " disabled"}>${esc(h.send.label)}</button></div>`
      : "";
    const head =
      `<section class="gs-card gs-bhead" aria-label="Campaign"><div class="gs-bhead__top"><div class="gs-bhead__who">` +
      `<div class="gs-bhead__name"><label class="visually-hidden" for="gsCampaignName">Campaign name</label>` +
      `<input id="gsCampaignName" class="gs-input gs-input--title" data-field="campaign-name" value="${esc(h.name)}" maxlength="120">` +
      `<span class="gs-badge gs-badge--${h.active ? "good" : "muted"}">${esc(h.statusLabel)}</span></div>` +
      `<div class="gs-bhead__sub"><span>${esc(h.sub)}</span>${h.from ? `<span class="gs-bhead__from"><i class="gs-dot gs-dot--on" aria-hidden="true"></i> ${esc(h.from)}</span>` : ""}</div></div>` +
      `<div class="gs-bhead__act">${exportMenu}${moreMenu}${sendBtn}</div></div>` +
      `<div id="gsMcBox">${h.mcText == null ? "" : mailchimpBox(h.mcText)}</div>${steps}${h.missing ? `<p class="gs-bhead__warn" role="status">${esc(h.missing)}</p>` : ""}</section>`;
    const notice = v.notice ? `<div class="gs-hint gs-hint--warn gs-builder__notice">${esc(v.notice.text)} ${ACT(esc(v.notice.button))}</div>` : "";

    const bu = v.buyers;
    const buyers =
      `<section class="gs-card gs-card--buyers" id="gsBuyersCard" aria-label="Buyers in this campaign"><div class="gs-buyers__head"><div><div class="gs-card__title">Buyers</div>` +
      `<p class="gs-hint">${esc(bu.hint)}</p></div>` +
      `<div class="gs-actions gs-actions--flush"><button type="button" class="gs-btn gs-btn--sm" data-action="mark-sent"${bu.eligible ? "" : " disabled"}>Mark all as sent</button>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="goto-signals">Add buyers from Signals</button></div></div>` +
      (bu.rows.length
        ? `<div class="gs-chipbar" role="group" aria-label="Show buyers">${bu.chips.map((x) => `<button type="button" class="gs-chipbtn${x.on ? " is-on" : ""}" data-action="buyer-filter" data-filter="${x.id}" aria-pressed="${x.on}">${x.label} <span>${x.n}</span></button>`).join("")}</div>` +
          `<div class="gs-targets gs-targets--scroll">${bu.rows.map(targetHtml).join("")}</div>`
        : emptyHtml({ title: "No buyers left", text: "Add buyers from the Signals tab." })) +
      `</section>`;

    // the message editor, and the preview of it for one buyer, as two tabs of one card
    const ms = v.message;
    const message =
      `<section class="gs-card" id="gsMessageCard" aria-label="Message"><div class="gs-card__title">Message${ms.dirty ? ' <span class="gs-badge gs-badge--warn">Unsaved changes</span>' : ""}</div>` +
      `<label class="gs-label" for="gsSubject">Subject</label><input id="gsSubject" class="gs-input" data-field="subject" maxlength="200" value="${esc(ms.subject)}">` +
      `<span class="gs-label" id="gsBodyLabel">Message</span>` + richToolbar() +
      `<div id="gsBodyRich" class="gs-rich" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="gsBodyLabel" data-field="body-rich" data-html="${esc(ms.html)}"></div>` +
      // the plain-text twin of the message: what the page falls back on, and what the checks read, when the editor cannot run
      `<textarea id="gsBody" class="gs-textarea" data-field="body" aria-labelledby="gsBodyLabel" rows="13" maxlength="6000" hidden>${esc(ms.body)}</textarea>` +
      attachHtml(ms.attach) +
      (ms.unsigned ? `<p class="gs-hint gs-hint--warn">Your company profile has no company or contact name, so this message is not signed. Add them under Company profiles, or type them in above.</p>` : "") +
      `<div class="gs-actions gs-msgtools"><details class="gs-menu gs-menu--fields"><summary class="gs-btn gs-btn--sm" data-tip="Put a merge field into the message at the cursor.">Insert field ▾</summary>` +
      `<div class="gs-chips gs-menu__list" aria-label="Insert a merge field">${mergeHtml(ms.fields)}</div></details>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="draft-template">Draft from template</button>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="draft-ai"${ms.drafting ? " disabled" : ""}>${ms.drafting ? "Writing…" : "Write with AI"}${ms.cost ? ` <span class="gs-hint">${ms.cost}</span>` : ""}</button>` +
      `<span class="gs-spacer"></span>` +
      `<button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="save-message"${ms.dirty ? "" : " disabled"}>Save message</button></div>` +
      `<input id="gsAiNote" class="gs-input gs-input--sm gs-ainote" maxlength="500" value="${esc(ms.aiNote)}" placeholder="Optional: what should the AI mention? e.g. 24-hour call-out, a local team" aria-label="Anything the AI should mention">` +
      `<div id="gsWarnings">${warningsListHtml(ms.warnings)}</div></section>`;
    const preview =
      `<section class="gs-card gs-card--preview" id="gsPreviewCard" aria-label="Preview"><div class="gs-card__title">Preview <span class="gs-hint">What this buyer receives</span></div>` +
      `<div class="gs-preview" id="gsPreview" aria-live="polite">${previewViewHtml(v.preview)}</div></section>`;
    const tabBtn = (id, label) => `<button type="button" role="tab" class="gs-tabbtn${v.tab === id ? " is-on" : ""}" data-action="builder-tab" data-tab="${id}" aria-selected="${v.tab === id}">${label}</button>`;
    const side =
      `<section class="gs-card gs-card--tabs"><div class="gs-tabbar" role="tablist" aria-label="Preview or message">${tabBtn("preview", "Preview")}${tabBtn("message", "Message" + (ms.dirty ? " •" : ""))}</div>` +
      `<div class="gs-tabpanel" data-panel="preview" role="tabpanel"${v.tab === "preview" ? "" : " hidden"}>${preview}</div>` +
      `<div class="gs-tabpanel" data-panel="message" role="tabpanel"${v.tab === "message" ? "" : " hidden"}>${message}</div></section>`;
    const sending =
      `<section class="gs-card gs-card--send" id="gsSendCard" aria-label="Send">` +
      outreachHtml(v.outreach) +
      `<details class="gs-guidance"><summary>Sending guidance</summary>` +
      note(esc(GUIDANCE), "info") +
      `</details></section>`;
    return (v.connect ? emailConnectHtml() : "") + head + notice + `<div class="gs-grid gs-grid--builder"><div class="gs-col">${buyers}</div><aside class="gs-col gs-col--side">${side}${sending}</aside></div>`;
  }

  const GUIDANCE = "Send only to published, role-based public sector inboxes (such as procurement@), keep a clear way to opt out in every message, and never add a named person's address you found elsewhere. This is guidance, not legal advice. Export the list and send it from your own mail or Mailchimp, or use Send mail to send through Outreach or your own email account; either way, record replies here.";

  function builderPane(m) {
    return builderPaneHtml(builderView(m));
  }

  // ── Send mail through Outreach (one email campaign per buyer, made and approved so Outreach sends it) ──
  function draftRowModel(d) {
    const approval = String(d.approval || "").toLowerCase();
    const sentOut = d.outreach_id && (approval === "approved" || approval === "sent_now");
    return {
      buyer: String(d.buyer == null ? "" : d.buyer), smtp: d.mode === "smtp", ref: String(d.outreach_id || ""),
      state: !d.outreach_id ? { text: "Not sent", tone: "warn" } : sentOut ? { text: String(d.status || "Sent"), tone: "good" } : { text: "Made, not sent", tone: "warn" },
      approval: String(approval === "sent_now" ? "Sent at once" : d.approval || "–"),
      sent: d.sent == null ? "–" : String(d.sent), replies: d.replies == null ? "–" : String(d.replies), error: d.error ? String(d.error) : "",
    };
  }

  function draftRowHtml(r) {
    return (
      `<tr><td>${esc(r.buyer)}</td><td>${r.smtp ? "Your email account" : `<code>${esc(r.ref)}</code>`}</td><td>${badge(esc(r.state.text), r.state.tone)}</td>` +
      `<td>${esc(r.approval)}</td><td class="gs-num">${esc(r.sent)}</td>` +
      `<td class="gs-num">${esc(r.replies)}</td></tr>` +
      (r.error ? `<tr><td colspan="6" class="gs-hint gs-hint--warn">${esc(r.error)}</td></tr>` : "")
    );
  }

  function outreachDraftRow(d) {
    return draftRowHtml(draftRowModel(d));
  }

  // One line of a result: text, perhaps with one bold part ({cls, pre, strong, post}).
  function resultModel(r) {
    if (!r) return [];
    const lines = [];
    const line = (pre, strong, post, cls) => lines.push({ cls: cls || "", pre, strong: strong == null ? null : String(strong), post: post || "" });
    if (r.sent && r.sent.length && r.mode === "smtp") {
      line(`${plural(r.sent.length, "email")} sent from `, r.mailbox || "your email account", ". Replies come back to that mailbox.");
    } else if (r.sent && r.sent.length) {
      const m = r.mode === "live" ? "live" : "test";
      if (r.route === "single") {
        if (r.sent[0].from) line(`1 email sent now through Outreach (${m} mode) from `, r.sent[0].from, ". A single email goes out straight away.");
        else line(`1 email sent now through Outreach (${m} mode). A single email goes out straight away.`);
      } else line(`${plural(r.sent.length, "email")} handed to Outreach to send (${m} mode). Campaigns send inside Outreach's sending hours, so they can take a while.`);
    }
    // the reason for each failure is shown against its buyer in the table below, so it is not repeated here
    if (r.failed && r.failed.length) line(`${plural(r.failed.length, "email")} could not be sent. The reason is shown against ${r.failed.length === 1 ? "the buyer" : "each buyer"} below.`);
    (r.warnings || []).forEach((w) => line(String(w), null, "", "gs-hint gs-hint--warn"));
    if (r.stopped && !(r.failed || []).some((f) => f.reason === r.stopped)) line(`Stopped: ${r.stopped}`);
    if (r.deferred) line(`${plural(r.deferred, "buyer")} still to send. Choose Send mail again.`);
    (r.skipped || []).forEach((s) => line(`${s.buyer} was left out: ${s.reason}`, null, "", "gs-hint"));
    return lines;
  }

  function lineHtml(l) {
    return `<li${l.cls ? ` class="${l.cls}"` : ""}>${esc(l.pre)}${l.strong != null ? `<strong>${esc(l.strong)}</strong>` : ""}${esc(l.post)}</li>`;
  }

  function resultHtml(lines) {
    return lines.length ? `<ul class="gs-warnings gs-outreach__result">${lines.map(lineHtml).join("")}</ul>` : "";
  }

  function outreachResult(r) {
    return resultHtml(resultModel(r));
  }

  // The user's own email accounts whose login has been checked (Connections, "Email account"): the default first. A server that
  // lists only `mail_account` has the one.
  const ownAccounts = (info) => {
    const list = info && Array.isArray(info.mail_accounts) ? info.mail_accounts : info && info.mail_account ? [info.mail_account] : [];
    return list.filter((a) => a && a.verified);
  };
  // The account Send from picks when nothing else is chosen.
  const ownAccount = (info) => {
    const list = ownAccounts(info);
    return list.find((a) => a.is_default) || list[0] || null;
  };
  // A "Send from" value that means one of the user's own accounts: "smtp" (the default one) or "smtp:<id>".
  const isOwnChoice = (choice) => choice === "smtp" || /^smtp:\d+$/.test(String(choice));
  // The account a "Send from" value stands for (null when it is gone or not checked).
  function accountForChoice(info, choice) {
    if (choice === "smtp") return ownAccount(info);
    const m = /^smtp:(\d+)$/.exec(String(choice));
    return m ? ownAccounts(info).find((a) => String(a.id) === m[1]) || null : null;
  }
  // The value for one account. With only one account it stays "smtp", so a choice remembered by this browser keeps working.
  const ownChoice = (info, account) => (ownAccounts(info).length > 1 && account.id != null ? `smtp:${account.id}` : "smtp");

  // What an email goes out through: "smtp" / "smtp:<id>" (one of the user's own email accounts) or "" / a mailbox reference
  // (Outreach). `selected` is what the user picked; with no pick the default own account is used when there is one. Only a choice
  // that can be used is returned: an account that is gone gives way to the default, or to Outreach when there is none.
  function senderChoice(info, selected) {
    const own = ownAccount(info);
    const meantOwn = /^smtp(:|$)/.test(String(selected)); // also a value that names no account: never passed on as an Outreach mailbox
    const pick = meantOwn ? accountForChoice(info, selected) || own : null;
    if (!(info && info.ready)) return own ? ownChoice(info, pick || own) : "";
    if (meantOwn || selected == null) return pick || own ? ownChoice(info, pick || own) : "";
    return String(selected);
  }

  // "Connect Outreach" and "Add an email account" open the Connections window on this page (web/connections.js), where the user
  // signs in to Outreach or sets up an email account. Nothing opens in another tab. When the window is closed after a change
  // the panel that is showing checks again by itself. opts.mail === false leaves the email account button out (social, calls).
  function openConnections(which, label, primary, tip) {
    return `<button type="button" class="gs-btn gs-btn--sm${primary ? " gs-btn--primary" : ""}" data-open-connections="${which}" data-tip="${esc(tip)}">${esc(label)}</button>`;
  }

  // {ready} when Outreach is connected (a Connections button), else {ready:false, own, mail}: Connect Outreach, Add an email account
  // (mail and no own account yet) and Check again.
  function connectBoxModel(info, opts) {
    const i = info || {};
    const withMail = !(opts && opts.mail === false);
    if (i.ready) return { ready: true, own: false, mail: withMail };
    return { ready: false, own: !!(withMail && ownAccount(i)), mail: withMail };
  }

  function connectBoxHtml(b) {
    if (b.ready) {
      return `<div class="gs-actions gs-outreach__connect">${openConnections("outreach", "Connections", false, "Open Connections to see or change your Outreach connection and your email account.")}</div>`;
    }
    return (
      `<div class="gs-actions gs-outreach__connect">` +
      openConnections("outreach", "Connect Outreach", !b.own, "Sign in to Outreach, or create an account, in a window on this page.") +
      (b.mail && !b.own ? openConnections("mail", "Add an email account", false, "Send from your own email account instead of Outreach. You set it up in a window on this page.") : "") +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask Outreach again whether you are connected.">Check again</button>` +
      `</div>` +
      `<p class="gs-hint">${b.mail ? "Sign in to Outreach, or add your own email account, in the Connections window." : "Sign in to Outreach in the Connections window."} It opens on this page; nothing opens in another tab.</p>`
    );
  }

  function outreachConnectBox(info, opts) {
    return connectBoxHtml(connectBoxModel(info, opts));
  }

  // "Sending from a@b.example": the mailbox(es) Outreach says are connected (read from its balance answer). null: none.
  function mailboxModel(wallet) {
    const boxes = (wallet && Array.isArray(wallet.mailboxes) ? wallet.mailboxes : []).filter((m) => m && m.email);
    if (!boxes.length) return null;
    const blocked = boxes.filter((m) => m.can_send === false);
    return { names: boxes.map((m) => String(m.email)).join(", "), blocked: blocked.map((m) => String(m.email)).join(", "), several: boxes.length > 1 };
  }

  function mailboxHtml(b) {
    if (!b) return "";
    return (
      ` Sending from <strong>${esc(b.names)}</strong>.` +
      (b.blocked ? ` <span class="gs-hint--warn">${esc(b.blocked)} cannot send yet. Finish its setup in your Outreach account (warm-up or connection test).</span>` : "") +
      (b.several ? ` Pick one below, or let Outreach choose.` : "")
    );
  }

  function outreachMailboxLine(wallet) {
    return mailboxHtml(mailboxModel(wallet));
  }

  // "Send from": the user's own email account and/or the mailboxes Outreach has. Shown when there is more than one thing to
  // choose; the chosen value is posted with Send mail ("smtp" is the own account). null: nothing to choose.
  function pickerModel(info, selected0, disabled) {
    const accounts = ownAccounts(info);
    const selected = isOwnChoice(selected0) ? senderChoice(info, selected0) : selected0; // "smtp" means the default when there are several
    const wallet = info && info.ready ? info.wallet : null;
    const boxes = (wallet && Array.isArray(wallet.mailboxes) ? wallet.mailboxes : []).filter((m) => m && m.email);
    const ref = (m) => (m.id ? String(m.id) : String(m.email));
    // Outreach looks a mailbox up by id: one it reports without an id cannot be chosen (it would be refused)
    const noId = (m) => !m.id && !(wallet && wallet.select_by_address);
    const opts = [];
    const opt = (value, text, off) => opts.push({ value: String(value), text: String(text), off: !!off, on: value === selected && !off });
    accounts.forEach((a) => opt(ownChoice(info, a), `${a.from_email} (your email account${accounts.length > 1 && a.is_default ? ", default" : ""})`, false));
    if (info && info.ready) {
      if (boxes.length >= 2) {
        opt("", "Let Outreach choose", false);
        boxes.forEach((m) => {
          const off = m.can_send === false || noId(m);
          const note = m.can_send === false ? " (cannot send yet)" : noId(m) ? " (Outreach gives no id for this mailbox)" : "";
          opt(ref(m), `${m.email}${note}`, off);
        });
      } else {
        opt("", boxes.length ? `${boxes[0].email} (through Outreach)` : "Through Outreach", false);
      }
    }
    if (opts.length < 2) return null;
    return { disabled: !!disabled, options: opts, noIdNote: boxes.length >= 2 && boxes.some(noId) };
  }

  function pickerHtml(p) {
    if (!p) return "";
    return (
      `<label class="gs-inline gs-outreach__from">Send from ` +
      `<select data-field="outreach-mailbox"${p.disabled ? " disabled" : ""}>${p.options
        .map((o) => `<option value="${esc(o.value)}"${o.on ? " selected" : ""}${o.off ? " disabled" : ""}>${esc(o.text)}</option>`).join("")}</select></label>` +
      (p.noIdNote ? `<p class="gs-hint">Outreach does not give an id for some mailboxes yet, so only "Let Outreach choose" works for them. It sends from its default mailbox.</p>` : "")
    );
  }

  function senderPicker(info, selected0, disabled) {
    return pickerHtml(pickerModel(info, selected0, disabled));
  }

  // What Outreach's own record of a sent email says about the mailbox (read by Refresh status): the id to use for
  // choosing that mailbox, or the field names it does report when there is none.
  function seenModel(seen) {
    return (Array.isArray(seen) ? seen : []).filter((s) => s && (s.mailbox || s.mailbox_id || (s.fields || []).length)).map((s) => ({
      buyer: String(s.buyer == null ? "" : s.buyer), mailbox: String(s.mailbox || "a mailbox"), id: s.mailbox_id ? String(s.mailbox_id) : "",
      fields: (s.fields || []).join(", ") || "none",
    }));
  }

  function seenHtml(list) {
    if (!list.length) return "";
    return (
      `<ul class="gs-warnings gs-outreach__seen">` +
      list.map((s) => s.id
        ? `<li>Outreach says the email to ${esc(s.buyer)} went from <strong>${esc(s.mailbox)}</strong>, mailbox id <code>${esc(s.id)}</code>.</li>`
        : `<li class="gs-hint">The email to ${esc(s.buyer)} went from <strong>${esc(s.mailbox)}</strong>. Outreach's record has no mailbox id (fields: ${esc(s.fields)}).</li>`
      ).join("") +
      `</ul>`
    );
  }

  function outreachSeenNote(seen) {
    return seenHtml(seenModel(seen));
  }

  /* The Send card as a model. kind: "checking", "connect" (no way to send yet) or "ready". */
  function outreachModel(o, eligible, dirty, noEmail, files) {
    if (!o || o.status === "idle" || (o.status === "loading" && !o.info)) return { kind: "checking" };
    const info = o.info || {};
    const own = ownAccount(info);
    const table = (o.drafts || []).map(draftRowModel);
    if (!info.ready && !own) {
      return { kind: "connect", problem: String(info.problem || o.error || "Outreach is not available."), connect: connectBoxModel(info), table };
    }
    const choice = senderChoice(info, o.mailbox);
    const sender = isOwnChoice(choice) ? accountForChoice(info, choice) : null; // the own account chosen to send from
    const viaOwn = !!sender;
    const cap = viaOwn ? Math.min(sender.daily_cap || 25, info.max_per_push || 25) : info.max_per_push || 25;
    const drafts = o.drafts || [];
    return {
      kind: "ready",
      status: viaOwn
        ? { own: true, from: String(sender.from_email), today: String(sender.sent_today || 0), cap: String(sender.daily_cap == null ? "" : sender.daily_cap), replyTo: String(sender.reply_to || sender.from_email) }
        : { own: false, live: info.mode === "live", credits: info.wallet && info.wallet.credits != null ? String(info.wallet.credits) : null, mailboxes: mailboxModel(info.wallet) },
      noMailbox: !!(info.ready && !viaOwn && !own && !((info.wallet && info.wallet.mailboxes) || []).length),
      picker: pickerModel(info, choice, o.pushing), personal: !!o.personal,
      canPush: eligible > 0 && !dirty && !o.pushing && (!files || viaOwn), pushing: !!o.pushing,
      canRefresh: drafts.some((d) => d.outreach_id && d.mode !== "smtp") && !o.refreshing, refreshing: !!o.refreshing,
      connect: connectBoxModel(info), dirty: !!dirty, filesWarn: !!(files && !viaOwn), noEmail: noEmail ? plural(noEmail, "buyer") + (noEmail === 1 ? " has" : " have") : "",
      how: viaOwn
        ? `Each buyer gets their own email, filled in for them and sent from ${sender.from_email} (up to ${cap} at a time, within your daily limit). A buyer is never emailed twice.`
        : `Each buyer gets their own email, filled in for them and sent from your connected Outreach mailbox (up to ${cap} at a time). A buyer is never emailed twice, and Outreach's daily limits and warm-up decide when each one actually goes.`,
      result: resultModel(o.last), seen: seenModel(o.seen), table,
    };
  }

  const OUTREACH_LIVE = "Live key: Send mail emails the buyers from your connected Outreach mailbox. One buyer is sent straight away; several are sent as a campaign inside Outreach's sending hours.";
  const OUTREACH_TEST = "Test key: Outreach pretends everything, charges nothing and sends nothing real.";

  function tableHtml(rows) {
    return rows.length
      ? `<div class="gs-tablewrap"><table class="gs-table gs-table--outreach"><thead><tr><th>Buyer</th><th>Sent through</th><th>State</th><th>Approval</th><th class="gs-num">Sent</th><th class="gs-num">Replies</th></tr></thead><tbody>${rows.map(draftRowHtml).join("")}</tbody></table></div>`
      : "";
  }

  function outreachHtml(v) {
    const head = `<div class="gs-card__title gs-card__title--sub">Send to buyers</div>`;
    if (v.kind === "checking") return head + `<p class="gs-hint" id="gsOutreach">Checking how you can send…</p>`;
    if (v.kind === "connect") return head + `<div id="gsOutreach"><p class="gs-hint gs-hint--warn">${esc(v.problem)}</p>${connectBoxHtml(v.connect)}${tableHtml(v.table)}</div>`;
    const s = v.status;
    const status = s.own
      ? `${badge("Your email account", "good")} Sending from <strong>${esc(s.from)}</strong>. ${esc(s.today)} of ${esc(s.cap)} sent in the last 24 hours. ` +
        `Replies go to ${esc(s.replyTo)}, so read them there.`
      : `${s.live ? badge("Live key", "warn") : badge("Test mode", "good")} Connected${s.credits != null ? ` · ${esc(s.credits)} credits in Outreach` : ""}.${mailboxHtml(s.mailboxes)} ` +
        (s.live ? OUTREACH_LIVE : OUTREACH_TEST);
    return (
      head +
      `<div id="gsOutreach"><p class="gs-hint">${status}</p>` +
      (v.noMailbox ? `<p class="gs-hint gs-hint--warn">Your Outreach account has no email account yet, so Outreach has nothing to send from. Add your own email account in Connections to send from it.</p>` : "") +
      pickerHtml(v.picker) +
      `<label class="gs-inline"><input type="checkbox" data-field="outreach-personal"${v.personal ? " checked" : ""}> Include addresses that look like a named person's</label>` +
      `<div class="gs-actions"><button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="outreach-send"${v.canPush ? "" : " disabled"}>${v.pushing ? "Sending…" : "Send mail"}</button>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="outreach-refresh"${v.canRefresh ? "" : " disabled"}>${v.refreshing ? "Checking…" : "Refresh status"}</button>` +
      `</div>` +
      connectBoxHtml(v.connect) +
      (v.dirty ? `<p class="gs-hint gs-hint--warn">Save the message first: the saved message is what gets sent.</p>` : "") +
      (v.filesWarn ? `<p class="gs-hint gs-hint--warn">This message has attached files, and Outreach cannot carry files. Choose your own email account under Send from, or remove the files.</p>` : "") +
      (v.noEmail
        ? `<p class="gs-hint gs-hint--warn">${esc(v.noEmail)} no email address yet and will be left out. ` +
          `<button type="button" class="gs-link" data-action="focus-email">Add addresses</button> in the Buyers table above.</p>`
        : "") +
      `<p class="gs-hint">${esc(v.how)}</p>` +
      resultHtml(v.result) +
      seenHtml(v.seen) +
      tableHtml(v.table) +
      `</div>`
    );
  }

  function outreachPanel(o, eligible, dirty, noEmail, files) {
    return outreachHtml(outreachModel(o, eligible, dirty, noEmail, files));
  }

  // ── performance ───────────────────────────────────────────────────────────────────────────────
  function funnelModel(funnel) {
    const max = Math.max.apply(null, (funnel || []).map((f) => f.value).concat([1]));
    return (funnel || []).map((f) => ({ label: String(f.label == null ? "" : f.label), value: String(f.value == null ? "" : f.value), pct: f.value ? Math.max(3, Math.round((100 * f.value) / max)) : 0 }));
  }

  function funnelHtml(list) {
    return (
      '<div class="gs-funnel">' +
      list.map((f) => `<div class="gs-funnel__row"><span class="gs-funnel__label">${esc(f.label)}</span><span class="gs-funnel__track"><i style="width:${f.pct}%"></i></span><span class="gs-funnel__value">${esc(f.value)}</span></div>`).join("") +
      "</div>"
    );
  }

  function funnelBars(funnel) {
    return funnelHtml(funnelModel(funnel));
  }

  function stat(label, value, hint) {
    return `<div class="gs-stat"><div class="gs-stat__label">${esc(label)}</div><div class="gs-stat__value">${value}</div>${hint ? `<div class="gs-stat__hint">${esc(hint)}</div>` : ""}</div>`;
  }

  const PERF_WINDOWS = [["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"], ["all", "All time"]];

  /* The Performance pane as a model. kind: "loading", "error" or "report" (rows empty: "Nothing to report yet"). */
  function performanceView(m) {
    if (m.status === "loading" && !m.data) return { kind: "loading", text: "Loading results…" };
    if (m.status === "error") return { kind: "error", message: String(m.error || "Something went wrong."), retry: "reload-performance" };
    const d = m.data;
    if (!d) return { kind: "loading", text: "Loading results…" };
    const t = d.tiles || {};
    const str = (v) => String(v == null ? "" : v);
    return {
      kind: "report", window: str(d.window),
      stats: d.campaigns.length ? [
        { label: "Campaigns run", value: str(t.campaigns_run), hint: plural(t.sent, "message") + " recorded as sent" },
        { label: "Buyers reached", value: str(t.buyers_reached), hint: "" },
        { label: "Reply rate", value: t.reply_rate == null ? "–" : Math.round(t.reply_rate * 100) + "%", hint: t.sent ? `${t.replied} of ${t.sent} replied` : "No messages sent yet" },
        { label: "Pipeline value influenced", value: t.pipeline_value == null ? "–" : str(fmtMoneyShort(t.pipeline_value)),
          hint: `${plural(t.tenders_tracked, "tender")} tracked${t.tenders_tracked ? `, ${t.tenders_with_value} with a value` : ""}` },
      ] : [],
      funnel: funnelModel(d.funnel),
      rows: d.campaigns.map((c) => ({
        id: str(c.id), name: str(c.name), sent: str(c.sent), replied: str(c.replied), meetings: str(c.meetings),
        tag: c.tenders ? { text: plural(c.tenders, "tender"), tone: "good" } : { text: c.sent ? "None yet" : "Not sent", tone: "muted" },
      })),
      notes: d.notes ? Object.keys(d.notes).map((k) => str(d.notes[k])) : null,
    };
  }

  function performancePaneHtml(v) {
    if (v.kind === "loading") return loading(v.text);
    if (v.kind === "error") return errorHtml(v);
    const picker = `<div class="gs-toolbar"><label class="gs-inline">Show <select class="gs-select gs-select--sm" data-field="performance-days" aria-label="Time window">${PERF_WINDOWS
      .map(([val, l]) => `<option value="${val}"${val === v.window ? " selected" : ""}>${l}</option>`)
      .join("")}</select></label></div>`;
    if (!v.rows.length) {
      return picker + emptyHtml({ title: "Nothing to report yet", text: "Results appear once you have a campaign and record messages as sent. Replies, meetings and Pipeline tenders build the picture from there." });
    }
    return (
      picker +
      `<div class="gs-stats">${v.stats.map((s) => stat(s.label, esc(s.value), s.hint)).join("")}</div>` +
      `<div class="gs-card"><div class="gs-card__title">Response funnel</div>${funnelHtml(v.funnel)}</div>` +
      `<div class="gs-card"><div class="gs-card__title">Campaign → Pipeline outcomes</div><div class="gs-tablewrap"><table class="gs-table"><thead><tr><th>Campaign</th><th class="gs-num">Sent</th><th class="gs-num">Replied</th><th class="gs-num">Meetings</th><th>Tracked in Pipeline</th></tr></thead><tbody>` +
      v.rows.map((c) =>
        `<tr><td><button type="button" class="gs-link gs-link--strong" data-action="open-campaign" data-id="${esc(c.id)}">${esc(c.name)}</button></td>` +
        `<td class="gs-num">${esc(c.sent)}</td><td class="gs-num">${esc(c.replied)}</td><td class="gs-num">${esc(c.meetings)}</td>` +
        `<td>${badge(esc(c.tag.text), c.tag.tone)}</td></tr>`).join("") +
      "</tbody></table></div></div>" +
      (v.notes ? `<details class="gs-notes"><summary>How these figures are worked out</summary><ul>${v.notes.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>` : "")
    );
  }

  function performancePane(m) {
    return performancePaneHtml(performanceView(m));
  }

  // The notice at the foot of Growth Studio (#gsToast): { message, button } with button null, { kind: "link", label }
  // (the action named in the notice) or { kind: "undo" } (Inbox, after a delete). The callers keep its classes and timer.
  function toastHtml(v) {
    const b = v.button;
    return `<span>${esc(v.message)}</span>` + (!b ? "" : b.kind === "undo"
      ? ` <button type="button" class="gs-btn gs-btn--sm" data-action="in-undo">Undo</button>`
      : `<button type="button" class="gs-link" data-toast-action>${esc(b.label)}</button>`);
  }
  function drawToast(el, v) {
    if (!root.TFDraw || !root.TFDraw("gsToast", el, v)) el.innerHTML = toastHtml(v);
  }

  // Shown when the browser will not let the page copy: the text is there to select by hand.
  function mailchimpBox(text) {
    return (
      `<label class="gs-label" for="gsMcText">Message with Mailchimp merge tags: select all and copy</label>` +
      `<textarea id="gsMcText" class="gs-textarea gs-textarea--short" readonly rows="8">${esc(text)}</textarea>` +
      `<p class="gs-hint">Paste it into your Mailchimp campaign. Import the audience CSV first so the *|TAGS|* match its columns.</p>`
    );
  }

  const api = {
    esc, safeUrl, fmtDate, fmtMoney, fmtMoneyShort, plural, inDays, parseServerTime, timeAgo, fitBand, filenameFromDisposition, insertAt,
    hasCategory, defaultFilters, filtersBody, signalsQuery, campaignKeys, safeHtml, textToHtml, fillRich, richToolbar, attachmentsBlock, companySelect,
    signalCard, signalsPane, selectionBar, campaignsPane, builderPane, connectionChips, emailConnectNotice, channelConnectNotice,previewHtml, warningsHtml, mailchimpBox, toastHtml, drawToast, targetRow, mergeChips, performancePane,
    badge, note, empty, loading, errorBox,
    outreachPanel, outreachConnectBox, openConnections, outreachMailboxLine, senderPicker, senderChoice, ownAccount, ownAccounts, isOwnChoice, accountForChoice, outreachSeenNote, outreachDraftRow, outreachResult,
    suppressionsBlock, fitParts, funnelBars, countsLine, TYPES, TARGET_STATUS, CAMPAIGN_STATUS,
    // models and the views that draw them (frontend/src/screens/Growth.tsx draws the same markup from the same models)
    signalsView, signalsPaneHtml, selectionModel, selectionHtml, campaignsView, campaignsPaneHtml, performanceView, performancePaneHtml, connView, connHtml,
    builderView, builderPaneHtml, previewModel, previewViewHtml, warningsModel, warningsListHtml,
    channelNoticeModel, channelNoticeHtml, connectBoxModel, connectBoxHtml,
  };
  root.GrowthView = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
