// Message center: the 🔔 button in the top bar and its panel. Lists notifications and alerts from /api/messages
// (tracked tenders closing soon, credits running low or expiring, new matches for saved searches, buyer answers that
// change a requirement, changes on tracked tenders, team tasks, bid plan updates from delegates).
// The app supplies how to open things (window.TFMessageCenter.open = {tender, bidplan, credits, ...}); anything it
// does not supply falls back to clicking the page's own button.
(function (root) {
  "use strict";
  const POLL_MS = 120000;
  const ICON = { deadline: "⏰", credits: "⚡", matches: "🔎", clarification: "❓", tender_change: "⚠️", plan: "🗂️", task: "✅", system: "📣" };
  const KIND_LABEL = { deadline: "Deadline", credits: "Credits", matches: "New matches", clarification: "Buyer answer",
    tender_change: "Tender change", plan: "Bid plan", task: "Team task", system: "Notice" };
  let messages = [];
  let filter = "all";
  let timer = null;
  let loading = false;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function ago(iso, now) {
    if (!iso) return "";
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    const s = Math.max(0, ((now == null ? Date.now() : now) - t) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
    return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  function injectCss() {
    if (document.getElementById("mcCss")) return;
    const st = document.createElement("style");
    st.id = "mcCss";
    st.textContent = `
.mc-btn{position:relative;gap:6px}
@media (max-width:760px){.mc-btn__label{display:none}.mc-btn__badge{position:absolute;top:-5px;right:-6px;margin:0}}
.mc-btn__badge{position:static;margin-left:2px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#dc2626;color:#fff !important;font-size:11px;font-weight:700;line-height:18px;text-align:center;box-shadow:0 0 0 2px #fff}
.mc-btn__badge[hidden]{display:none}
body.tf-shell .tf-masthead .topbar-btn .mc-btn__badge,.mc-btn .mc-btn__badge{color:#fff !important;background:#dc2626 !important}
.mc-panel{position:fixed;top:64px;right:16px;width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 84px);display:flex;flex-direction:column;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 18px 48px rgba(15,23,42,.22);z-index:2147482000;overflow:hidden}
.mc-panel[hidden]{display:none}
.mc-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e2e8f0}
.mc-head h2{margin:0;font-size:15px;flex:1}
.mc-head button{background:none;border:0;cursor:pointer;color:#475569;font-size:12.5px;padding:4px 6px;border-radius:6px}
.mc-head button:hover{background:#f1f5f9}
.mc-tabs{display:flex;gap:4px;padding:8px 14px 0;flex-wrap:wrap}
.mc-tab{border:1px solid #e2e8f0;background:#fff;border-radius:999px;padding:3px 10px;font-size:12px;cursor:pointer;color:#334155}
.mc-tab.is-on{background:#0f172a;color:#fff;border-color:#0f172a}
.mc-list{overflow:auto;padding:8px 8px 12px}
.mc-item{position:relative;display:flex;gap:10px;padding:10px 30px 10px 10px;border-radius:10px;border:1px solid transparent;margin-bottom:4px}
.mc-item:hover{background:#f8fafc}
.mc-item--unread{background:#f0f7ff;border-color:#dbeafe}
.mc-item__icon{font-size:18px;line-height:22px;width:24px;text-align:center;flex:none}
.mc-item__main{flex:1;min-width:0}
.mc-item__title{font-weight:600;font-size:13.5px;line-height:1.35}
.mc-item__body{font-size:12.5px;color:#475569;margin-top:2px;white-space:pre-line;overflow-wrap:anywhere}
.mc-item__meta{display:flex;gap:8px;align-items:center;margin-top:6px;font-size:11.5px;color:#64748b;flex-wrap:wrap}
.mc-sev{display:inline-block;width:8px;height:8px;border-radius:50%;background:#94a3b8}
.mc-sev--red{background:#dc2626}.mc-sev--warn{background:#f59e0b}.mc-sev--info{background:#3b82f6}
.mc-act{border:1px solid #cbd5e1;background:#fff;border-radius:6px;padding:2px 8px;font-size:12px;cursor:pointer;color:#0f172a}
.mc-act:hover{background:#f1f5f9}
.mc-x{position:absolute;top:6px;right:4px;background:none;border:0;cursor:pointer;color:var(--mute,#64748b);font-size:16px;line-height:1;padding:0 4px}
.mc-x:hover{color:#0f172a}
.mc-empty{padding:28px 16px;text-align:center;color:#64748b;font-size:13px}
[data-theme="dark"] .mc-panel{background:#0f172a;color:#e2e8f0;border-color:#334155}
[data-theme="dark"] .mc-item--unread{background:#172554;border-color:#1e3a8a}
[data-theme="dark"] .mc-item:hover{background:#1e293b}
[data-theme="dark"] .mc-item__body{color:#cbd5e1}
[data-theme="dark"] .mc-act,[data-theme="dark"] .mc-tab{background:#1e293b;color:#e2e8f0;border-color:#334155}
@media (max-width:640px){.mc-panel{top:56px;right:6px;left:6px;width:auto;max-height:calc(100vh - 70px)}}`;
    document.head.appendChild(st);
  }

  function btn() { return document.getElementById("btnMessageCenter"); }
  function panel() { return document.getElementById("messageCenterPanel"); }

  function setBadge() {
    const b = document.getElementById("messageCenterBadge");
    const n = messages.filter((m) => !m.read).length;
    if (b) {
      b.textContent = n > 99 ? "99+" : String(n);
      b.hidden = n === 0;
    }
    const el = btn();
    if (el) el.setAttribute("aria-label", n ? `Message center, ${n} unread` : "Message center");
  }

  function visible() {
    return visibleOf(messages, filter);
  }

  // Pure view (tests and frontend/src/screens/MessageCenter.tsx, which draws the same markup): st = {messages, filter, loading, now}
  function visibleOf(msgs, f) {
    if (f === "unread") return msgs.filter((m) => !m.read);
    if (f === "all") return msgs;
    return msgs.filter((m) => m.kind === f);
  }

  function panelHtml(st) {
    const msgs = st.messages || [];
    const kinds = Array.from(new Set(msgs.map((m) => m.kind)));
    const unread = msgs.filter((m) => !m.read).length;
    const tab = (k, label) => `<button type="button" class="mc-tab${st.filter === k ? " is-on" : ""}" data-mc-filter="${esc(k)}">${esc(label)}</button>`;
    const list = visibleOf(msgs, st.filter);
    return `<div class="mc-head"><h2>Message center</h2>
        ${unread ? `<button type="button" data-mc-allread="1">Mark all read</button>` : ""}
        <button type="button" data-mc-refresh="1" title="Check again">↻</button>
        <button type="button" data-mc-close="1" aria-label="Close" style="font-size:18px">×</button></div>
      <div class="mc-tabs">${tab("all", `All (${msgs.length})`)}${tab("unread", `Unread (${unread})`)}${kinds.length > 1 ? kinds.map((k) => tab(k, KIND_LABEL[k] || k)).join("") : ""}</div>
      <div class="mc-list" role="list">${list.length ? list.map((m) => item(m, st.now)).join("") : `<div class="mc-empty">${st.loading ? "Loading…" : st.filter === "unread" ? "Nothing unread." : "No messages. Deadlines, credit alerts, new matches and updates from your team will show here."}</div>`}</div>`;
  }

  function render() {
    const p = panel();
    if (!p || p.hidden) return;
    const st = { messages, filter, loading, now: Date.now() };
    if (!root.TFDraw || !root.TFDraw("messages", p, st)) p.innerHTML = panelHtml(st);
  }

  function item(m, now) {
    const act = m.action && m.action.label ? `<button type="button" class="mc-act" data-mc-act="${esc(m.key)}">${esc(m.action.label)}</button>` : "";
    return `<div class="mc-item${m.read ? "" : " mc-item--unread"}" role="listitem" data-mc-key="${esc(m.key)}">
      <div class="mc-item__icon" aria-hidden="true">${ICON[m.kind] || "📣"}</div>
      <div class="mc-item__main">
        <div class="mc-item__title">${esc(m.title)}</div>
        ${m.body ? `<div class="mc-item__body">${esc(m.body)}</div>` : ""}
        <div class="mc-item__meta"><span class="mc-sev mc-sev--${esc(m.severity)}" aria-hidden="true"></span>${esc(KIND_LABEL[m.kind] || "")}${m.when && m.when.includes("T") ? " · " + esc(ago(m.when, now)) : ""}
          ${act}${m.read ? "" : `<button type="button" class="mc-act" data-mc-read="${esc(m.key)}">Mark read</button>`}
          <button type="button" class="mc-x" data-mc-dismiss="${esc(m.key)}" title="Dismiss" aria-label="Dismiss">×</button></div>
      </div></div>`;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const r = await fetch("/api/messages", { cache: "no-store" });
      if (r.status === 401) return;
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok && Array.isArray(d.messages)) {
        messages = d.messages;
        setBadge();
      }
    } catch (e) { /* the badge just stays as it was */ }
    finally {
      loading = false;
      render();
    }
  }

  async function post(path, body) {
    try {
      await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (e) { /* next refresh shows the real state */ }
  }

  function markRead(keys) {
    const ks = keys.filter((k) => messages.some((m) => m.key === k && !m.read));
    if (!ks.length) return;
    messages.forEach((m) => { if (ks.includes(m.key)) m.read = true; });
    setBadge();
    render();
    post("/api/messages/read", { keys: ks });
  }

  function dismiss(key) {
    messages = messages.filter((m) => m.key !== key);
    setBadge();
    render();
    post("/api/messages/dismiss", { keys: [key] });
  }

  function clickId(id) {
    const el = document.getElementById(id);
    if (el) { el.click(); return true; }
    return false;
  }

  function runAction(m) {
    const a = m.action || {};
    const hooks = (window.TFMessageCenter && window.TFMessageCenter.open) || {};
    close();
    if (typeof hooks[a.type] === "function") {
      try { hooks[a.type](a, m); return; } catch (e) { /* fall back below */ }
    }
    if (a.type === "credits") clickId("btnCredits");
    else if (a.type === "saved_searches") clickId("btnManageSavedSearches");
    else if (a.type === "team") clickId("btnTeam");
    else clickId("btnDashboard");
  }

  function open() {
    const p = panel();
    if (!p) return;
    p.hidden = false;
    btn() && btn().setAttribute("aria-expanded", "true");
    render();
    refresh();
  }

  function close() {
    const p = panel();
    if (!p) return;
    p.hidden = true;
    btn() && btn().setAttribute("aria-expanded", "false");
  }

  function onClick(e) {
    const t = e.target;
    if (t.closest("#btnMessageCenter")) {
      e.preventDefault();
      panel() && panel().hidden ? open() : close();
      return;
    }
    const p = panel();
    if (!p || p.hidden) return;
    if (!t.closest("#messageCenterPanel")) {
      close();
      return;
    }
    const f = t.closest("[data-mc-filter]");
    if (f) { filter = f.getAttribute("data-mc-filter"); render(); return; }
    if (t.closest("[data-mc-close]")) { close(); return; }
    if (t.closest("[data-mc-refresh]")) { refresh(); return; }
    if (t.closest("[data-mc-allread]")) {
      messages.forEach((m) => { m.read = true; });
      setBadge();
      render();
      post("/api/messages/read", { all: true });
      return;
    }
    const rd = t.closest("[data-mc-read]");
    if (rd) { markRead([rd.getAttribute("data-mc-read")]); return; }
    const ds = t.closest("[data-mc-dismiss]");
    if (ds) { dismiss(ds.getAttribute("data-mc-dismiss")); return; }
    const ac = t.closest("[data-mc-act]");
    if (ac) {
      const m = messages.find((x) => x.key === ac.getAttribute("data-mc-act"));
      if (m) { markRead([m.key]); runAction(m); }
    }
  }

  function start() {
    injectCss();
    if (!btn() || !panel()) return;
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel() && !panel().hidden) close(); });
    refresh();
    if (!timer) timer = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }

  if (typeof module === "object" && module.exports) module.exports = { panelHtml, ago, ICON, KIND_LABEL };
  if (typeof document === "undefined") return;
  if (root.addEventListener) root.addEventListener("tf:react-screens", render);
  const api = window.TFMessageCenter || {};
  api.refresh = refresh;
  api.openPanel = open;
  api.closePanel = close;
  api.open = api.open || {};
  api._state = () => ({ messages, filter });
  window.TFMessageCenter = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : globalThis);
