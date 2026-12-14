/* Growth Studio "Inbox": the replies to emails sent through Outreach, read in TenderFlow. Pure view functions first (no
   DOM, no fetch; tests/growth_inbox_test.js runs them in Node), then a small controller that mounts them into
   #gsPaneInbox. Every value from the server goes through esc(); email text is shown as plain text, never as markup.
   Nothing is sent from here: "Reply by email" opens the user's own mail program. */
(function (root) {
  "use strict";

  const V = typeof module !== "undefined" && module.exports ? require("./growth-view.js") : root.GrowthView;
  if (!V) return;
  const { esc } = V;

  const FILTERS = [["replies", "Replies"], ["sent", "Sent"], ["bounced", "Bounced"], ["all", "All"]];
  const STATUS = { replied: ["Replied", "good"], sent: ["Sent", "muted"], bounced: ["Bounced", "bad"], failed: ["Failed", "bad"] };
  const EMPTY = {
    replies: ["No replies yet", "Replies to the emails you send through Outreach appear here. A reply also marks that buyer as replied in your campaign."],
    sent: ["Nothing sent yet", "Emails you send through Outreach from Growth Studio appear here."],
    bounced: ["No bounced emails", "An address that could not be delivered to would be listed here."],
    all: ["Nothing here yet", "Emails you send through Outreach appear here, with what became of each."],
  };

  // A mail link only for something that is plainly one address (nothing that could add a header or a second recipient).
  function mailtoHref(address, subject) {
    const a = String(address || "").trim();
    if (!/^[^\s@<>"?&#%,;]+@[^\s@<>"?&#%,;]+\.[^\s@<>"?&#%,;]+$/.test(a) || a.length > 254) return null;
    const s = String(subject || "").trim();
    return "mailto:" + a + (s ? "?subject=" + encodeURIComponent(/^re:/i.test(s) ? s : "Re: " + s) : "");
  }

  // The email accounts emails can go out from: the user's own account (set up in Connections) and the mailboxes Outreach reports.
  // Adding or changing the own account opens the Connections window on this page; Outreach's mailboxes belong to the user's
  // Outreach account and are only listed here. The card shows the list and the panel checks again when Connections is closed.
  /* Each part is a plain model (accountsModel, filterModel, detailModel, rowModel, inboxView) drawn by the *Html functions
     here or by frontend/src/screens/GrowthChannels.tsx, which draws the same markup. Models hold plain text; only the
     *Html functions escape. */
  function accountsModel(info) {
    const i = info || {};
    const mine = Array.isArray(i.mail_accounts) ? i.mail_accounts : i.mail_account ? [i.mail_account] : [];
    const boxes = ((i.wallet && Array.isArray(i.wallet.mailboxes)) ? i.wallet.mailboxes : []).filter((b) => b && b.email);
    return {
      own: mine.map((a) => ({ email: String(a.from_email == null ? "" : a.from_email), isDefault: mine.length > 1 && !!a.is_default, verified: !!a.verified,
        sent: String(a.sent_today || 0), cap: a.daily_cap == null ? "" : String(a.daily_cap) })),
      boxes: boxes.map((b) => ({ email: String(b.email), ok: b.can_send !== false,
        status: b.status && !/^(ok|active|connected)$/i.test(String(b.status)) ? String(b.status).replace(/_/g, " ") : "" })),
      mine: mine.length > 0,
    };
  }

  function accountsHtml(c) {
    const ownRows = c.own.map((a) =>
      `<li class="gs-in-acc__row"><span class="gs-in-acc__email">${esc(a.email)}</span> ${V.badge("Your email account", "accent")}${a.isDefault ? " " + V.badge("Default", "muted") : ""} ${a.verified ? V.badge("Can send", "good") : V.badge("Not checked yet", "warn")} <span class="gs-hint">${esc(a.sent)} of ${esc(a.cap)} sent in the last 24 hours</span></li>`).join("");
    const rows = ownRows + c.boxes.map((b) =>
      `<li class="gs-in-acc__row"><span class="gs-in-acc__email">${esc(b.email)}</span> ${V.badge("Outreach", "muted")} ${b.ok ? V.badge("Can send", "good") : V.badge("Cannot send yet", "warn")}${b.status ? ` <span class="gs-hint">(${esc(b.status)})</span>` : ""}</li>`).join("");
    const have = !!rows;
    const add = V.openConnections("mail", c.mine ? "Email account settings" : "＋ Add an email account", !have,
      c.mine ? "Open Connections to add another email account, change one, send a test email or disconnect it." : "Open Connections on this page to add your own email account (Gmail, Outlook or any other provider).");
    return (
      `<div class="gs-card gs-in-accounts"><div class="gs-in-accounts__head"><div class="gs-card__title">Email accounts</div>` +
      `<div class="gs-actions gs-actions--tight">${add}<button type="button" class="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again which email accounts you have.">Refresh accounts</button></div></div>` +
      (have
        ? `<ul class="gs-in-acc">${rows}</ul><p class="gs-hint">Emails from Growth Studio go out from one of these accounts. Replies to an email sent from your own account arrive in that mailbox; replies to Outreach emails come back to this inbox.</p>`
        : `<p class="gs-hint gs-hint--warn">No email account is set up yet, so nothing can be sent. Add your own email account (Gmail, Outlook or any SMTP login) and Growth Studio sends from it. The window opens on this page.</p>`) +
      `</div>`
    );
  }

  function accountsCard(info) {
    return accountsHtml(accountsModel(info));
  }

  function filterModel(m) {
    return { filter: m.filter, q: String(m.q || ""), loading: !!m.loading };
  }

  function filterHtml(f) {
    const pills = FILTERS.map(([v, l]) => `<button type="button" class="gs-btn gs-btn--sm${f.filter === v ? " gs-btn--primary" : ""}" data-action="in-filter" data-filter="${v}" aria-pressed="${f.filter === v}">${esc(l)}</button>`).join("");
    return (
      `<div class="gs-toolbar gs-in-toolbar"><div class="gs-actions gs-in-pills">${pills}</div>` +
      `<label class="gs-inline">Search <input type="search" class="gs-input gs-input--sm" data-field="in-q" maxlength="100" value="${esc(f.q)}" placeholder="address or subject"></label>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="in-search">Search</button>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="in-refresh"${f.loading ? " disabled" : ""}>${f.loading ? "Checking…" : "Refresh"}</button></div>`
    );
  }

  function filterBar(m) {
    return filterHtml(filterModel(m));
  }

  // d: the message as the server gave it, null while it loads, or {error}
  function detailModel(d) {
    if (!d) return { kind: "loading" };
    if (d.error) return { kind: "error", message: String(d.error) };
    const msg = d.message || {};
    const replies = (msg.replies || []).map((r) => ({ from: r.from ? String(r.from) : "", at: r.at ? V.fmtDate(r.at) || "" : null, subject: r.subject ? String(r.subject) : "", text: r.text ? String(r.text) : "" }));
    const canMark = !!(d.target_id && d.campaign && d.campaign.id);
    const status = String(d.target_status || "");
    return {
      kind: "message",
      optOut: d.opt_out_hint ? String(d.buyer || "this buyer") : null,
      replies,
      replyPending: !replies.length && msg.status === "replied",
      bounce: msg.bounce_reason ? String(msg.bounce_reason) : "",
      noReply: !replies.length && msg.status !== "replied" && !msg.bounce_reason,
      original: msg.original ? String(msg.original) : "",
      href: mailtoHref(d.reply_to, msg.subject) || "",
      target: canMark ? String(d.target_id) : "",
      campaign: canMark ? String(d.campaign.id) : "",
      meeting: canMark && (status === "sent" || status === "replied"),
      optOutButton: canMark && status !== "opted_out",
      optedOut: status === "opted_out",
      id: msg.id ? String(msg.id) : "",
    };
  }

  function detailViewHtml(v) {
    if (v.kind === "loading") return `<div class="gs-in-detail">${V.loading("Opening…")}</div>`;
    if (v.kind === "error") return `<div class="gs-in-detail">${V.note(esc(v.message), "bad")}</div>`;
    const replies = v.replies.map((r) =>
      `<div class="gs-in-reply"><div class="gs-hint">${r.from ? `<strong>${esc(r.from)}</strong>` : "Reply"}${r.at != null ? " · " + esc(r.at) : ""}${r.subject ? " · " + esc(r.subject) : ""}</div>` +
      (r.text ? `<p class="gs-ch-caption">${esc(r.text)}</p>` : `<p class="gs-hint">The reply has no text.</p>`) + `</div>`).join("");
    return (
      `<div class="gs-in-detail">` +
      (v.optOut != null ? V.note(`This reply looks like a request to stop. Add ${esc(v.optOut)} to your do-not-contact list so they are not emailed again.`, "warn") : "") +
      (replies || (v.replyPending ? `<p class="gs-hint">Outreach has marked this as replied but has not given the reply text yet. Press Refresh in a moment.</p>` : "")) +
      (v.bounce ? V.note(`Bounced: ${esc(v.bounce)}`, "bad") : "") +
      (v.noReply ? `<p class="gs-hint">No reply yet.</p>` : "") +
      (v.original ? `<details class="gs-notes"><summary>The email you sent</summary><p class="gs-ch-caption">${esc(v.original)}</p></details>` : "") +
      `<div class="gs-actions">` +
      (v.href ? `<a class="gs-btn gs-btn--primary gs-btn--sm" href="${esc(v.href)}">Reply by email</a>` : "") +
      (v.meeting ? `<button type="button" class="gs-btn gs-btn--sm" data-action="in-meeting" data-target="${esc(v.target)}" data-campaign="${esc(v.campaign)}">Meeting booked</button>` : "") +
      (v.optOutButton ? `<button type="button" class="gs-btn gs-btn--sm" data-action="in-optout" data-target="${esc(v.target)}" data-campaign="${esc(v.campaign)}">Add to do-not-contact</button>` : "") +
      (v.optedOut ? V.badge("On your do-not-contact list", "muted") : "") +
      (v.id ? `<button type="button" class="gs-btn gs-btn--sm gs-btn--danger" data-action="in-delete" data-id="${esc(v.id)}">Delete</button>` : "") +
      `</div></div>`
    );
  }

  function detailHtml(d) {
    return detailViewHtml(detailModel(d));
  }

  // open: false (closed), true (opening) or the message
  function rowModel(m, open) {
    const st = STATUS[m.status] || [String(m.status || "unknown").replace(/_/g, " "), "muted"];
    return {
      id: String(m.id == null ? "" : m.id), unread: !!m.unread, who: String(m.buyer || m.to || "Unknown"), to: m.buyer && m.to ? String(m.to) : "",
      subject: String(m.subject || "(no subject)"), campaign: m.campaign_name ? String(m.campaign_name) : "",
      status: { text: st[0], tone: st[1] }, when: V.fmtDate(m.replied_at || m.sent_at) || "",
      open: !!open, detail: open ? detailModel(open === true ? null : open) : null,
    };
  }

  function rowViewHtml(r) {
    return (
      `<li class="gs-in-item${r.unread ? " is-unread" : ""}" data-message="${esc(r.id)}">` +
      `<div class="gs-in-line">` +
      `<button type="button" class="gs-in-row" data-action="in-open" data-id="${esc(r.id)}" aria-expanded="${r.open ? "true" : "false"}">` +
      `<span class="gs-in-dot" aria-hidden="true"></span><span class="gs-in-who"><strong>${esc(r.who)}</strong>${r.to ? ` <span class="gs-hint">${esc(r.to)}</span>` : ""}</span>` +
      `<span class="gs-in-subject">${esc(r.subject)}${r.campaign ? ` <span class="gs-hint">· ${esc(r.campaign)}</span>` : ""}</span>` +
      `<span class="gs-in-meta">${V.badge(esc(r.status.text), r.status.tone)}${r.unread ? " " + V.badge("New", "accent") : ""} <span class="gs-hint">${esc(r.when)}</span></span></button>` +
      `<button type="button" class="gs-in-del" data-action="in-delete" data-id="${esc(r.id)}" aria-label="Delete this email from your inbox" title="Delete">Delete</button></div>` +
      (r.detail ? detailViewHtml(r.detail) : "") +
      `</li>`
    );
  }

  function rowHtml(m, open) {
    return rowViewHtml(rowModel(m, open));
  }

  function inboxView(m) {
    if (!m || m.status === "idle" || (m.status === "loading" && !m.info)) return { kind: "loading" };
    const info = m.info || {};
    const notice = V.channelNoticeModel("mail", m);
    if (!info.ready) {
      return { kind: "off", notice, problem: String(info.problem || m.error || "Outreach is not available."), accounts: notice ? null : accountsModel(info), box: V.connectBoxModel(info, { mail: false }) };
    }
    const items = m.items || [];
    let list;
    if (m.loading && !items.length) list = { kind: "loading" };
    else if (m.error && !items.length) list = { kind: "error", message: String(m.error) };
    else if (!items.length) list = { kind: "empty", title: EMPTY[m.filter][0], text: EMPTY[m.filter][1] };
    else list = { kind: "items", rows: items.map((x) => rowModel(x, m.openId === x.id ? (m.details || {})[x.id] || true : false)) };
    const marked = m.marked && m.marked.length ? m.marked.map(String) : [];
    return {
      kind: "ok",
      accounts: accountsModel(info),
      bar: filterModel(m),
      marked: marked.length ? `${marked.join(", ")} replied. ${marked.length === 1 ? "That buyer is" : "Those buyers are"} now marked as replied in ${marked.length === 1 ? "its" : "their"} campaign.` : "",
      list,
      error: m.error && items.length ? String(m.error) : "",
      more: m.nextCursor ? { busy: !!m.loadingMore } : null,
    };
  }

  function inboxPaneHtml(v) {
    if (v.kind === "loading") return V.loading("Checking Outreach…");
    if (v.kind === "off") return V.channelNoticeHtml(v.notice) + V.note(esc(v.problem), "bad") + (v.accounts ? accountsHtml(v.accounts) : "") + V.connectBoxHtml(v.box);
    const l = v.list;
    const list = l.kind === "loading" ? V.loading("Reading your emails from Outreach…")
      : l.kind === "error" ? V.errorBox(l.message, "in-refresh")
      : l.kind === "empty" ? V.empty(l.title, esc(l.text))
      : `<ul class="gs-in-list">${l.rows.map(rowViewHtml).join("")}</ul>`;
    return (
      accountsHtml(v.accounts) +
      filterHtml(v.bar) +
      (v.marked ? V.note(esc(v.marked), "info") : "") +
      list +
      (v.error ? `<p class="gs-hint gs-hint--warn">${esc(v.error)}</p>` : "") +
      (v.more ? `<div class="gs-actions"><button type="button" class="gs-btn gs-btn--sm" data-action="in-more"${v.more.busy ? " disabled" : ""}>${v.more.busy ? "Loading…" : "Look further back"}</button></div>` : "") +
      `<p class="gs-hint">Shows the emails you sent through Outreach and the replies to them. Outreach holds the full conversation; answer from your own mail program with Reply by email. Delete removes an email from this list only: Outreach keeps its own record and the email stays sent.</p>`
    );
  }

  function inboxPane(m) {
    return inboxPaneHtml(inboxView(m));
  }

  const api = { FILTERS, mailtoHref, accountsCard, filterBar, detailHtml, rowHtml, inboxPane,
    // models and the views that draw them (frontend/src/screens/GrowthChannels.tsx draws the same markup from the same models)
    accountsModel, accountsHtml, filterModel, filterHtml, detailModel, detailViewHtml, rowModel, rowViewHtml, inboxView, inboxPaneHtml };
  root.GrowthInbox = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // ── controller (browser only) ─────────────────────────────────────────────────────────────────
  if (typeof document === "undefined") return;

  const byId = (id) => document.getElementById(id);
  const model = { status: "idle", info: null, error: null, filter: "replies", q: "", items: [], nextCursor: null, loading: false, loadingMore: false,
    openId: null, details: {}, marked: [], opened: false, open: false };

  async function fetchJson(method, url, body) {
    let res;
    try {
      res = await fetch(url, { method, credentials: "same-origin", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error(res.status === 429 && !(data && data.error) ? "You are going too fast. Wait a moment and try again." : (data && data.error) || `Something went wrong (${res.status}).`);
    return data;
  }

  function toast(message, error) {
    const el = byId("gsToast");
    if (!el) return;
    el.className = "gs-toast is-on" + (error ? " is-error" : "");
    el.innerHTML = `<span>${esc(message)}</span>`;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("is-on"), error ? 7000 : 3500);
  }
  const confirmIt = async (message) => (typeof root.showConfirm === "function" ? root.showConfirm(message) : root.confirm(message));

  function updateTabCount() {
    const el = byId("gsCountInbox");
    if (!el) return;
    const n = model.items.filter((x) => x.unread).length;
    el.textContent = n ? String(n) : "";
  }

  function render() {
    const pane = byId("gsPaneInbox");
    if (!pane) return;
    const active = document.activeElement;
    const field = active && pane.contains(active) ? active.getAttribute("data-field") : null;
    const caret = field && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
    // React draws the pane in the built app (window.TFDraw) and keeps the search box as it is; otherwise the HTML here,
    // after which the box with the focus is found again and the caret put back
    const v = inboxView(model);
    if (root.TFDraw && root.TFDraw("gsInbox", pane, v)) { updateTabCount(); return; }
    pane.innerHTML = inboxPaneHtml(v);
    if (field) {
      const again = pane.querySelector(`[data-field="${field}"]`);
      if (again) {
        again.focus();
        if (caret && again.setSelectionRange) try { again.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text field */ }
      }
    }
    updateTabCount();
  }

  async function loadStatus() {
    model.status = "loading";
    render();
    try {
      model.info = await fetchJson("GET", "/api/growth/outreach/status");
      model.status = "ok";
    } catch (e) {
      model.status = "error";
      model.error = e.message;
      model.info = { ready: false, problem: e.message };
    }
    render();
    if (model.info && model.info.ready) await load(false);
  }

  async function load(more) {
    if (model.loading || model.loadingMore) return;
    if (more) model.loadingMore = true; else { model.loading = true; model.nextCursor = null; }
    model.error = null;
    render();
    try {
      const qs = `?filter=${encodeURIComponent(model.filter)}` + (model.q ? `&q=${encodeURIComponent(model.q)}` : "") + (more && model.nextCursor ? `&cursor=${encodeURIComponent(model.nextCursor)}` : "");
      const res = await fetchJson("GET", "/api/growth/inbox" + qs);
      model.items = more ? model.items.concat(res.items) : res.items;
      model.nextCursor = res.next_cursor || null;
      model.marked = res.marked || [];
    } catch (e) {
      model.error = e.message;
    }
    model.loading = false;
    model.loadingMore = false;
    render();
  }

  async function openMessage(id) {
    if (model.openId === id) { model.openId = null; render(); return; }
    model.openId = id;
    render();
    if (!model.details[id]) {
      try {
        model.details[id] = await fetchJson("GET", `/api/growth/inbox/${encodeURIComponent(id)}`);
        const row = model.items.find((x) => x.id === id);
        if (row) row.unread = false;
        if (model.details[id].target_status && row) row.buyer = row.buyer || model.details[id].buyer;
      } catch (e) {
        model.details[id] = { error: e.message };
      }
    }
    render();
  }

  async function setBuyerStatus(campaign, target, status, ask) {
    if (ask && !(await confirmIt(ask))) return;
    try {
      await fetchJson("PATCH", `/api/growth/campaigns/${encodeURIComponent(campaign)}/targets/${encodeURIComponent(target)}`, { status });
      const d = model.details[model.openId];
      if (d) d.target_status = status;
      toast(status === "opted_out" ? "Added to your do-not-contact list." : "Marked as meeting booked.");
    } catch (e) {
      toast(e.message, true);
    }
    render();
  }

  // Delete hides the email from this user's list (Outreach cannot erase a sent email); the toast offers Undo.
  async function deleteMessage(id) {
    const row = model.items.find((x) => x.id === id);
    const what = row && row.status === "replied" ? "this reply and the email it answers" : "this email";
    if (!(await confirmIt(`Delete ${what} from your inbox? It stays sent: Outreach keeps its own record. You can undo straight after.`))) return;
    await fetchJson("DELETE", `/api/growth/inbox/${encodeURIComponent(id)}`);
    model.items = model.items.filter((x) => x.id !== id);
    delete model.details[id];
    if (model.openId === id) model.openId = null;
    model.lastDeleted = id;
    render();
    undoToast("Deleted from your inbox.");
  }
  async function undoDelete() {
    const id = model.lastDeleted;
    if (!id) return;
    model.lastDeleted = null;
    try {
      await fetchJson("POST", `/api/growth/inbox/${encodeURIComponent(id)}/restore`, {});
      toast("Brought back.");
      await load(false);
    } catch (e) {
      toast(e.message, true);
    }
  }
  function undoToast(message) {
    const el = byId("gsToast");
    if (!el) return;
    el.className = "gs-toast is-on";
    el.innerHTML = `<span>${esc(message)}</span> <button type="button" class="gs-btn gs-btn--sm" data-action="in-undo">Undo</button>`;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { el.classList.remove("is-on"); model.lastDeleted = null; }, 9000);
  }
  function onToastClick(event) {
    const b = event.target.closest && event.target.closest('#gsToast [data-action="in-undo"]');
    if (b) undoDelete();
  }

  function onClick(event) {
    const a = event.target.closest("[data-action]");
    const pane = byId("gsPaneInbox");
    if (!a || !pane || !pane.contains(a)) return;
    const act = a.getAttribute("data-action");
    const run = (p) => p.catch((e) => toast((e && e.message) || "Something went wrong.", true));
    if (act === "in-filter") { model.filter = a.dataset.filter; model.openId = null; run(load(false)); }
    else if (act === "in-search" || act === "in-refresh") { model.details = {}; run(load(false)); }
    else if (act === "in-more") run(load(true));
    else if (act === "in-open") run(openMessage(a.dataset.id));
    else if (act === "in-delete") run(deleteMessage(a.dataset.id));
    else if (act === "in-optout") run(setBuyerStatus(a.dataset.campaign, a.dataset.target, "opted_out", "Add this buyer to your do-not-contact list? They will not be emailed again from Growth Studio."));
    else if (act === "in-meeting") run(setBuyerStatus(a.dataset.campaign, a.dataset.target, "meeting", null));
    else if (act === "outreach-check") run(loadStatus());
  }

  function onInput(event) {
    if (event.target.getAttribute && event.target.getAttribute("data-field") === "in-q") model.q = event.target.value.trim();
  }

  function onKeydown(event) {
    if (event.key === "Enter" && event.target.getAttribute && event.target.getAttribute("data-field") === "in-q") {
      event.preventDefault();
      model.details = {};
      load(false);
    }
  }

  // Called by growth-studio.js when the tab is shown / hidden.
  api.open = function () {
    model.open = true;
    if (!model.opened) {
      model.opened = true;
      const pane = byId("gsPaneInbox");
      if (pane) {
        pane.addEventListener("click", onClick);
        pane.addEventListener("input", onInput);
        pane.addEventListener("keydown", onKeydown);
      }
      document.addEventListener("click", onToastClick);
      loadStatus();
    } else if (model.info && model.info.ready) {
      model.details = {};
      load(false);
    }
  };
  api.close = function () { model.open = false; };
  // React's file has arrived: draw the pane with it
  root.addEventListener("tf:react-screens", () => { if (model.opened) render(); });
  // The Connections window was closed after a change: ask again now if this tab is showing, else the next time it is shown
  document.addEventListener("connections:changed", () => {
    if (!model.opened) return;
    if (model.open) loadStatus(); else model.opened = false;
  });
})(typeof window !== "undefined" ? window : globalThis);
