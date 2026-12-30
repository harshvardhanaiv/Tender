/* TenderFlow Tender Search: what each portal did in the current search, and the words for it.

   The server describes every portal of a search in `meta.portal_results` (status ok / empty / error /
   timeout / stopped / running / pending, with its row count, reason and timing). Everything the page
   says about progress and outcome is worked out here from that one list, so the progress line, the
   per-portal summary, the results header and the empty state can never disagree with each other (Round
   27: the progress line named a portal that had already delivered, the search finished without a word
   about the portal that returned nothing, and the header counted portals that were selected, not
   portals that answered).

   Pure functions only, no DOM and no page state, so they run in Node (tests/search_status_test.js). */
(function (root) {
  "use strict";

  const WAITING = new Set(["pending", "running"]);
  const FAILED = new Set(["error", "timeout"]);

  function fmtInt(n) { return Number(n || 0).toLocaleString("en-GB"); }
  function plural(n, one, many) { return `${fmtInt(n)} ${n === 1 ? one : (many || one + "s")}`; }
  function defaultEsc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* The portals of the search, in the order the server lists them, each with a status. `meta` is the
     response's meta; `labelOf(id)` names a portal the server gave no label for. When the server sent no
     portal_results (an older response, a saved search) the same statuses are worked out from the
     per-portal progress, errors and counts it did send. */
  function portalList(meta, labelOf) {
    const label = labelOf || ((id) => id);
    meta = meta || {};
    const results = meta.portal_results;
    if (results && typeof results === "object" && Object.keys(results).length) {
      return Object.keys(results).map((id) => {
        const r = results[id] || {};
        return {
          id,
          label: r.label || label(id),
          status: r.status || "pending",
          count: r.count || 0,
          shown: r.shown == null ? null : r.shown,
          stored: r.stored || 0,
          storedAt: r.storedAt || null,
          hiddenByCounty: r.hidden_by_county || 0,
          droppedInvalid: r.dropped_invalid || 0,
          droppedDuplicate: r.dropped_duplicate || 0,
          durationMs: r.durationMs == null ? null : r.durationMs,
          message: r.message || null,
          partial: Boolean(r.partial),
          available: r.available == null ? null : r.available,
          late: Boolean(r.late),
          savedAt: r.savedAt || null,
          updated: Boolean(r.updated),
        };
      });
    }
    const progress = meta.source_progress || {};
    const errors = meta.errors || {};
    const counts = meta.source_counts || {};
    return Object.keys(progress).map((id) => {
      const state = progress[id];
      const count = counts[id] || 0;
      const message = errors[id] ? String(errors[id]) : null;
      let status;
      if (state === "pending") status = "pending";
      else if (state === "loading" || state === "first_page" || state === "fetching_all") status = "running";
      else if (state === "timeout") status = "timeout";
      else if (state === "stopped") status = "stopped";
      else if (state === "error") status = count ? "ok" : "error";
      else status = count ? "ok" : (message ? "error" : "empty");
      return {
        id, label: label(id), status, count, shown: count, stored: 0, hiddenByCounty: 0, durationMs: null,
        message, partial: Boolean(count && message), available: null, late: false,
      };
    });
  }

  /* "N of M finished" and the portals still being waited for. */
  function progress(list) {
    const waiting = list.filter((p) => WAITING.has(p.status));
    return { total: list.length, settled: list.length - waiting.length, waiting };
  }

  /* " — waiting on Find a Tender" / " — waiting on A and B" / " — waiting on 3 portals" (or ""). */
  function waitingNote(list, esc) {
    const e = esc || defaultEsc;
    const waiting = progress(list).waiting;
    if (!waiting.length) return "";
    if (waiting.length <= 2) return ` — waiting on ${waiting.map((p) => e(p.label)).join(" and ")}`;
    return ` — waiting on ${waiting.length} portals`;
  }

  /* The portals that did not give an answer (failed or timed out) once the search is over. */
  function failedPortals(list) {
    return list.filter((p) => FAILED.has(p.status));
  }

  /* The results header's second line. Once the search is over it counts the portals that answered, not
     the portals that were selected: "2 of 3 portals answered in 1 country". */
  function headerSub(list, selectedCount, countriesCount, searching) {
    const total = list.length || selectedCount;
    let n = total;
    let text;
    if (list.length && !searching) {
      // A portal that failed but whose saved notices are in the list still has an answer (Re-test 5 TN4): counted, and said to be from saved copies.
      const fromSaved = list.filter((p) => FAILED.has(p.status) && p.stored > 0).length;
      n = list.filter((p) => p.status === "ok" || p.status === "empty").length + fromSaved;
      text = n < total ? `${n} of ${plural(total, "portal")} answered` : `Across ${plural(total, "portal")}`;
      if (fromSaved) text += ` (${fromSaved} from saved copies)`;
    } else {
      text = `Across ${plural(total, "portal")}`;
    }
    return `${text} in ${countriesCount} countr${countriesCount === 1 ? "y" : "ies"}`;
  }

  /* The results header's first line. `shown` is what is left after the page's own filters. The number
     loaded before those filters is not shown (it read as a second, unexplained total).
     There is no "sample" line: a portal holding more notices than were fetched is in that portal's chip tooltip. */
  function resultsHeadline(shown, searching) {
    // Until the first portal answers, "0 tenders" reads as "nothing found" (Re-test 7)
    if (searching && !shown) return { main: "Searching…" };
    return { main: plural(shown, "tender") };
  }

  /* How the numbers on the page add up, from the server's own count identity (`meta.reconciliation.total`):
     fetched - unreadable - duplicates + saved earlier - hidden by the county filter = sent to the page, and the
     page's other filters (date, value, ...) then leave `pageShown`. "" when the server sent no identity.
     "Saved earlier" is a row on screen that this search did not return again, so it can fall when a retry
     returns more live rows (a row the portal now returns counts as fetched, not as saved). */
  function reconciliationText(rec, pageShown) {
    const t = rec && rec.total;
    if (!t || t.fetched == null) return "";
    const parts = [`${fmtInt(t.fetched)} fetched`];
    if (t.dropped_invalid > 0) parts.push(`− ${fmtInt(t.dropped_invalid)} unreadable`);
    if (t.dropped_duplicate > 0) parts.push(`− ${fmtInt(t.dropped_duplicate)} duplicate${t.dropped_duplicate === 1 ? "" : "s"}`);
    if (t.saved_added > 0) parts.push(`+ ${fmtInt(t.saved_added)} saved earlier`);
    if (t.hidden_by_county > 0) parts.push(`− ${fmtInt(t.hidden_by_county)} hidden by the county filter`);
    let text = `${parts.join(" ")} = ${fmtInt(t.shown)} sent to the page`;
    if (pageShown != null && pageShown < t.shown) text += `; your other filters leave ${fmtInt(pageShown)}`;
    if (t.balanced === false) text += " (these counts do not add up: please report this search)";
    return text;
  }

  /* A notice published by a contractor looking for sub-contractors ("Balfour Beatty Civil Engineering Limited") is a
     private supply-chain opportunity, not a public buyer: it has no award history to show under "Buyer intel". Only a
     company-style name that also reads as a contractor counts, and anything that reads as a public body or a utility
     never does, so a real buyer is not hidden behind the label. Returns the label, or "". */
  const COMPANY_NAME = /\b(ltd|limited|plc|llp|l\.l\.p)\.?$/i;
  const CONTRACTOR_WORDS = /\b(construction|civil engineering|contractors?|building (services|contractors)|developments?|homes|interiors|groundworks)\b|balfour beatty|kier|morgan sindall|laing o.?rourke|bam (construct|nuttall)|skanska|willmott dixon|galliford|costain|vinci|mace\b/i;
  const PUBLIC_WORDS = /\b(council|nhs|trust|university|college|school|academy|police|fire|authority|borough|department|ministry|government|agency|commission|board|hospital|housing association|network rail|national highways|environment agency|national grid|water|energy|electricity|gas|transport for)\b/i;
  function supplyChainLabel(authority) {
    const name = String(authority || "").trim();
    if (!name || !COMPANY_NAME.test(name) || PUBLIC_WORDS.test(name) || !CONTRACTOR_WORDS.test(name)) return "";
    return "Private / supply-chain opportunity";
  }

  /* A short reason for the chip; the full message is shown underneath. */
  function shortReason(message) {
    const m = String(message || "");
    if (/429|rate.?limit/i.test(m)) return "rate-limited";
    if (/captcha/i.test(m)) return "captcha";
    if (/switched off by its owner/i.test(m)) return "switched off for now";
    if (/not set up on this site/i.test(m)) return "not set up yet";
    if (/did not respond|timed? ?out|did not answer/i.test(m)) return "no answer";
    if (/refused the request/i.test(m)) return "refused";
    if (/something went wrong|error page|could not (be )?read/i.test(m)) return "error page";
    return "failed";
  }

  function seconds(ms) { return ms == null ? "" : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`; }

  /* "14:05" today, "3 Dec 14:05" before, for the time saved results were read from the portal. */
  function savedLabel(savedAt, now) {
    if (!savedAt) return "";
    const at = new Date(savedAt * 1000);
    const clock = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return at.toDateString() === new Date(now || Date.now()).toDateString()
      ? clock : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${clock}`;
  }

  /* One quiet line once a search is over: how long each portal took. */
  /* The model is the plain text of each portal's part ("Find a Tender 3.2 s"); the view escapes it. */
  function timesModel(list) {
    return list.filter((p) => p.durationMs != null && p.status !== "running" && p.status !== "pending")
      .map((p) => `${p.label} ${p.durationMs < 100 ? "saved" : seconds(p.durationMs)}${p.updated ? " · Updated" : ""}`);
  }
  function timesViewHtml(bits, esc) {
    const e = esc || defaultEsc;
    return bits.length ? `<div class="portal-summary__times">${bits.map((b) => e(b)).join(" &nbsp;|&nbsp; ")}</div>` : "";
  }
  function timesHtml(list, esc) { return timesViewHtml(timesModel(list), esc); }

  /* What the table shows of this portal, when the page has counted it (TF-R2, F7: one count). `inTable` is how many of the
     portal's tenders are in the table, `hiddenByFilters` how many more the search found that the filters hide; together they
     make the "N results found" the page shows. */
  function tableText(p) {
    const hidden = p.hiddenByFilters || 0;
    return `${fmtInt(p.inTable)} shown${hidden > 0 ? ` · ${fmtInt(hidden)} hidden by filters` : ""}`;
  }

  function chipText(p) {
    const bits = [];
    const counted = p.inTable != null;
    switch (p.status) {
      case "ok":
        if (counted) {
          bits.push(tableText(p));
          if (p.available && p.available > p.count) bits.push(`read ${fmtInt(p.count)} of ${fmtInt(p.available)}`);
        } else bits.push(p.available && p.available > p.count ? `${fmtInt(p.count)} of ${fmtInt(p.available)}` : fmtInt(p.count));
        if (p.partial && /results are from/i.test(String(p.message || ""))) bits.push(p.savedAt ? `saved copy from ${savedLabel(p.savedAt)} (portal did not answer)` : "saved copy (portal did not answer)");
        else if (p.partial) bits.push("incomplete");
        break;
      case "empty":
        // Live test 23 Dec: eTenders NI found 14 tenders, all already listed from saved results, and said "no results"
        if (p.droppedDuplicate > 0) bits.push(`${fmtInt(p.droppedDuplicate)} found, all already listed`);
        else if (p.stored > 0) bits.push("nothing new");
        else bits.push("0 · no results");
        break;
      case "timeout": {
        // Live test 22 Dec: Find a Tender said "timed out" while its message said it was still reading and adding rows
        const late = /still reading/i.test(String(p.message || "")) ? "still reading in the background" : "timed out";
        bits.push(counted && (p.inTable || p.hiddenByFilters) ? `${tableText(p)} · ${late}`
          : p.count ? `${fmtInt(p.count)} shown · ${late}` : late);
        if (p.savedAt) bits.push(`saved results from ${savedLabel(p.savedAt)}`);
        break;
      }
      case "error":
        bits.push(shortReason(p.message));
        if (p.savedAt && p.count > 0) bits.push(`saved results from ${savedLabel(p.savedAt)}`);
        break;
      case "stopped": bits.push("stopped"); break;
      case "running":
        if (counted && (p.inTable || p.hiddenByFilters)) bits.push(`${tableText(p)} · ${p.savedAt ? "checking…" : "searching…"}`);
        else if (p.savedAt) bits.push(`saved results from ${savedLabel(p.savedAt)} · checking…`);
        else bits.push(p.count > 0 && !counted ? `${fmtInt(p.count)} shown · refreshing…` : "searching…");
        break;
      default: bits.push("waiting");
    }
    // every saved result says from when (client feedback R1.2): the newest time one of them was read
    if (p.stored > 0) bits.push(`+${fmtInt(p.stored)} saved earlier${p.storedAt ? `, last read ${savedLabel(p.storedAt)}` : ""}`);
    if (p.updated) bits.push("Updated");
    return bits.join(" · ");
  }

  function chipTitle(p) {
    const lines = [p.label];
    if (p.message) lines.push(p.message);
    if (p.durationMs != null) lines.push(`${seconds(p.durationMs)}${p.status === "running" ? " so far" : ""}`);
    if (p.available) lines.push(`${fmtInt(p.available)} notices match on the portal`);
    if (p.late) lines.push("answered after the time limit");
    if (p.stored > 0) lines.push(`${fmtInt(p.stored)} of the rows shown were saved by earlier searches`);
    if (p.hiddenByCounty > 0) lines.push(`${fmtInt(p.hiddenByCounty)} hidden by the county filter`);
    if (p.droppedDuplicate > 0) lines.push(`${fmtInt(p.droppedDuplicate)} duplicate${p.droppedDuplicate === 1 ? "" : "s"} removed`);
    if (p.droppedInvalid > 0) lines.push(`${fmtInt(p.droppedInvalid)} unreadable row${p.droppedInvalid === 1 ? "" : "s"} dropped`);
    return lines.join("\n");
  }

  const ICON = { ok: "✓", empty: "○", error: "⚠", timeout: "⏱", stopped: "⏹", running: "◐", pending: "○" };

  /* "<b>Name</b> did not respond in time" when the portal's own message already starts with its name
     (the server words them that way), otherwise "<b>Name</b>: message". */
  function reasonModel(p) {
    let message = String(p.message);
    // the list is not empty: say what is in it, so "try again" does not read as "nothing here" (Re-test 6)
    if (p.stored > 0 && /429|rate.?limit/i.test(message)) {
      message = message.replace(/\s*Try again in a (minute|few moments)\.?$/i, "")
        + ` ${p.count > 0 ? `${fmtInt(p.count)} live result${p.count === 1 ? "" : "s"} and ` : ""}${fmtInt(p.stored)} saved from earlier searches are shown; press Retry for the full live list.`;
    }
    const name = String(p.label).replace(/\s*\([^)]*\)\s*$/, "");
    if (name && message.toLowerCase().startsWith(name.toLowerCase())) {
      return { name: message.slice(0, name.length), sep: "", rest: message.slice(name.length) };
    }
    return { name: p.label, sep: ": ", rest: message };
  }
  /* The reason as HTML: the portal's name in bold. Its tooltip is the same line without the bold. */
  function reasonLineHtml(r, e) { return `<b>${e(r.name)}</b>${r.sep}${e(r.rest)}`; }

  /* Portals that may answer an automated search with a bot check (YORtender does to some networks, not to the live server): the page to search by hand. */
  const OWN_SITE = { yortender: "https://yortender.eu-supply.com/ctm/Supplier/PublicTenders?B=YORTENDER" };

  /* A portal that needs the reader's attention: it failed, timed out, was stopped, or answered only in part. */
  function needsAttention(p) {
    return FAILED.has(p.status) || p.status === "stopped" || (p.status === "ok" && p.partial);
  }

  /* One portal's chip as a plain model (Phase 3 step 8, filters: React draws the same from it, frontend SearchFilters.tsx) */
  function chipModel(p) {
    // Find a Tender cut short (rate limit part-way through its pages) can be asked again; the rows it gave stay.
    const cutShort = p.id === "find_tender" && p.status === "ok" && p.partial;
    const action = FAILED.has(p.status) || cutShort ? "retry"
      : p.status === "stopped" ? "resume"
        : WAITING.has(p.status) ? "pause" : "";
    // A portal that refuses automated searches can still be searched by hand: link to its own search page.
    const site = FAILED.has(p.status) && OWN_SITE[p.id] ? OWN_SITE[p.id] : "";
    // a portal limiting requests (HTTP 429) refuses a Retry pressed straight away: the button says to wait (local re-test 11)
    // "still reading" first: a 429 that ran out the time says "no need to press Retry", and the tooltip said to press it (PR #155 retest 6.5)
    const retryTip = action !== "retry" ? ""
      // Find a Tender reads on after its time limit and adds what it finds by itself (live re-test 12.1)
      : /still reading/i.test(String(p.message || ""))
        ? `${p.label} is still reading and adds what it finds here by itself. Press Retry only if nothing arrives in a few minutes.`
        : /429|rate.?limit|limiting requests/i.test(String(p.message || ""))
          ? `${p.label} is limiting requests (HTTP 429). Wait a minute before you press Retry, or it refuses again.` : "";
    return { id: p.id, status: p.status, label: p.label, title: chipTitle(p), icon: ICON[p.status] || "○", text: chipText(p), action, site, retryTip };
  }
  function chipViewHtml(c, e) {
    const action = c.action === "retry"
      ? `<button type="button" class="portal-summary__action" data-portal-action="retry" data-portal="${e(c.id)}"${c.retryTip ? ` title="${e(c.retryTip)}"` : ""}>Retry</button>`
      : c.action === "resume"
        ? `<button type="button" class="portal-summary__action" data-portal-action="resume" data-portal="${e(c.id)}" title="Search ${e(c.label)} again">Resume</button>`
        : c.action === "pause"
          ? `<button type="button" class="portal-summary__action portal-summary__action--pause" data-portal-action="pause" data-portal="${e(c.id)}" title="Pause ${e(c.label)}; the other portals carry on">Pause</button>`
          : "";
    const site = c.site ? `<a class="portal-summary__action" href="${e(c.site)}" target="_blank" rel="noopener noreferrer">Open site</a>` : "";
    return `<span class="portal-summary__chip portal-summary__chip--${e(c.status)}" data-portal="${e(c.id)}" title="${e(c.title)}">`
      + `<span class="portal-summary__icon" aria-hidden="true">${c.icon}</span>`
      + `<span class="portal-summary__name">${e(c.label)}</span>`
      + `<span class="portal-summary__text">${e(c.text)}</span>${action}${site}</span>`;
  }
  function chipHtml(p, e) { return chipViewHtml(chipModel(p), e); }

  /* The order the portal chips are shown in: still searching first, then the ones to act on (Retry, Resume, or
     answered only in part), and the ones that finished last. Within each group the search's own order is kept. */
  function chipRank(p) {
    if (WAITING.has(p.status)) return 0;
    if (needsAttention(p)) return 1;
    return 2;
  }
  function byChipRank(list) {
    return list.map((p, i) => [p, i]).sort((a, b) => chipRank(a[0]) - chipRank(b[0]) || a[1] - b[1]).map(([p]) => p);
  }

  /* While the search runs: every portal in it, from the moment Search is pressed, each saying whether it is still
     searching or what it returned (with Pause on the ones still searching), in the order of byChipRank. */
  function liveModel(list) { return byChipRank(list).map(chipModel); }
  function liveViewHtml(chips, esc) {
    const e = esc || defaultEsc;
    if (!chips.length) return "";
    return `<div class="portal-summary__chips portal-summary__chips--live">${chips.map((c) => chipViewHtml(c, e)).join("")}</div>`;
  }
  function liveHtml(list, esc) { return liveViewHtml(liveModel(list), esc); }

  /* The portals of a search the server has not answered about yet: all of them are being searched. */
  function startingList(ids, labelOf) {
    const label = labelOf || ((id) => id);
    return ids.map((id) => ({ id, label: label(id), status: "running", count: 0, stored: 0, message: null, partial: false }));
  }

  /* One quiet line for the portals that are incomplete; opening it shows a chip per portal and the reason for each.
     Portals that answered normally get no chip: a row of green ticks read as filters that had been applied. Returns ""
     when there is nothing to show. Failed, timed-out and cut-short Find a Tender portals get a Retry button; stopped
     ones a Resume button. The server has already tried again by itself before a portal gets here. `opts.open` opens
     the line (nothing else is on screen). */
  function summaryModel(list, opts) {
    const shown = byChipRank(list.filter(needsAttention));
    if (!shown.length) return null;
    // Stacked chips and reasons took more than half of the results card and read as an error screen, so they fold into
    // one line that opens on click. The summary is redrawn on every poll, so whether it is open is remembered here.
    return {
      open: !!(foldOpen || (opts && opts.open)),
      count: plural(shown.length, "portal"),
      names: shown.map((p) => p.label).join(", "),
      chips: shown.map(chipModel),
      reasons: shown.filter((p) => (FAILED.has(p.status) || (p.status === "ok" && p.partial)) && p.message).map(reasonModel),
    };
  }
  function summaryViewHtml(m, esc) {
    const e = esc || defaultEsc;
    if (!m) return "";
    const reasons = m.reasons.map((r) => { const line = reasonLineHtml(r, e); return `<div class="portal-summary__reason" title="${line.replace(/<[^>]+>/g, "")}">${line}</div>`; }).join("");
    const body = `<div class="portal-summary__chips">${m.chips.map((c) => chipViewHtml(c, e)).join("")}</div>${reasons}`;
    return `<details class="portal-summary__fold"${m.open ? " open" : ""}>`
      + `<summary><span class="portal-summary__icon" aria-hidden="true">ⓘ</span> ${m.count} incomplete`
      + `<span class="portal-summary__names">${e(m.names)}</span></summary>${body}</details>`;
  }
  function summaryHtml(list, esc, opts) { return summaryViewHtml(summaryModel(list, opts), esc); }

  /* What the portal line under the search box shows (#portalSummaryChips): while the search runs every portal's chip,
     after it the fold of incomplete portals and how long each took. `empty` when there is nothing to show. */
  function portalSummaryModel(list, opts) {
    const live = !!(opts && opts.live);
    const m = live ? { live, chips: liveModel(list), summary: null, times: [] }
      : { live, chips: [], summary: summaryModel(list, opts), times: timesModel(list) };
    m.empty = live ? !m.chips.length : !m.summary && !m.times.length;
    return m;
  }
  function portalSummaryHtml(m, esc) {
    return m.live ? liveViewHtml(m.chips, esc) : summaryViewHtml(m.summary, esc) + timesViewHtml(m.times, esc);
  }

  let foldOpen = false;
  // "toggle" does not bubble, so it is caught in the capture phase.
  if (typeof document !== "undefined") {
    document.addEventListener("toggle", (event) => {
      const el = event.target;
      if (el && el.classList && el.classList.contains("portal-summary__fold")) foldOpen = el.open;
    }, true);
  }

  /* The line under the chips about rows the county filter removed, so a portal that answered but lost
     every row to the filter is not mistaken for one that returned nothing. */
  function countyNoteHtml(countyFilter, selectedCounties, labelOf, esc) {
    const e = esc || defaultEsc;
    const label = labelOf || ((id) => id);
    if (!countyFilter || !(countyFilter.hidden_total > 0) || !(selectedCounties > 0)) return "";
    const breakdown = Object.entries(countyFilter.hidden_by_source || {})
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${e(label(id))} ${fmtInt(n)}`)
      .join(" · ");
    const n = countyFilter.hidden_total;
    return `<strong>${fmtInt(n)} result${n === 1 ? "" : "s"} hidden by your county filter</strong> (${breakdown}). `
      + `A notice is kept only when it names a place in your ${countyFilter.counties} selected ${countyFilter.counties === 1 ? "county" : "counties"}; `
      + "widen or clear the County filter to see the rest.";
  }

  /* What to say when the list is empty. `ctx`: { searching, hasQuery, query, rowsFromServer (rows before the
     page's own filters), hiddenByCounty (rows the county filter removed) }. Returns { icon, title, msg } (msg may
     contain the escaped query) or null to leave the page's own wording. */
  function emptyState(list, ctx, esc) {
    const e = esc || defaultEsc;
    if (ctx.searching || !ctx.hasQuery || !list.length) return null;
    if (ctx.rowsFromServer > 0) return null; // rows exist but the page's filters hide them: its own wording fits
    const failed = failedPortals(list);
    const names = (items) => items.map((p) => e(p.label)).join(", ");
    const query = e(ctx.query);
    const hidden = ctx.hiddenByCounty > 0
      ? ` ${plural(ctx.hiddenByCounty, "result")} ${ctx.hiddenByCounty === 1 ? "was" : "were"} hidden by your county filter.` : "";
    if (failed.length) {
      const all = failed.length === list.length;
      return {
        icon: "⚠️",
        title: all ? (list.length === 1 ? `${failed[0].label} did not answer` : "No portal answered") : `${plural(failed.length, "portal")} did not answer`,
        msg: `${names(failed)} did not answer for “${query}”, so “no results” would be wrong. Use Retry above.${hidden}`,
      };
    }
    const answered = list.filter((p) => p.status === "ok" || p.status === "empty");
    if (!answered.length) return null;
    return {
      icon: "📭",
      title: "No tenders found",
      msg: list.length === 1
        ? `${e(list[0].label)} returned 0 results for “${query}”.${hidden} Try a broader keyword.`
        : `${names(answered)} returned 0 results for “${query}”.${hidden} Try a broader keyword or a different portal.`,
    };
  }

  /* A chip's Retry / Pause / Resume shows its effect at once (live retest 6.4: nothing changed for 13-35 s, until the next
     poll). `overrides` is { id: { status, message, from, at } } kept by the page from the click; each one is dropped once
     the server says that status, says anything other than what it said at the click, or after 30 s. Returns the list to
     show and the ids whose override is used up. */
  const OVERRIDE_MS = 30000;
  function withPortalOverrides(list, overrides, now) {
    const done = [];
    if (!overrides || !Object.keys(overrides).length) return { list, done };
    const out = list.map((p) => {
      const o = overrides[p.id];
      if (!o) return p;
      // a finished portal that answered again (a retry that failed again at once) has a new duration
      const again = !WAITING.has(o.from) && o.fromMs !== undefined && p.durationMs !== o.fromMs;
      if (p.status === o.status || p.status !== o.from || again || now - o.at > OVERRIDE_MS) { done.push(p.id); return p; }
      return { ...p, status: o.status, message: o.message || null, partial: false, late: false, durationMs: null };
    });
    Object.keys(overrides).forEach((id) => { if (!list.some((p) => p.id === id)) done.push(id); });
    return { list: out, done };
  }

  const api = { withPortalOverrides, portalSummaryModel, portalSummaryHtml, portalList, progress, waitingNote, failedPortals, headerSub, resultsHeadline, reconciliationText, supplyChainLabel, shortReason, chipText, summaryHtml, liveHtml, startingList, timesHtml, savedLabel, countyNoteHtml, emptyState, fmtInt, plural };
  root.SearchStatus = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
