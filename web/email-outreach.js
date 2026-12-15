/* Email (Outreach): the settings panel that sends email through Outreach by Aivhub.
   View functions are pure (no DOM, no fetch) so tests/email_outreach_view_test.js can run them in Node; the small
   controller at the bottom wires them to the page. The Outreach key is on the server only: this file only ever
   sees the masked hint the server sends ("sk_test_…"). Exposes window.EmailOutreach (and module.exports for tests). */
(function (root) {
  "use strict";

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // "email, first name, company" per line (a comma or a tab between them); a bare address is fine.
  function parseRecipients(text) {
    const out = [];
    String(text || "").split(/\r?\n/).forEach((line) => {
      const parts = line.split(/[,\t;]/).map((p) => p.trim());
      if (!parts[0]) return;
      const rec = { email: parts[0] };
      if (parts[1]) rec.first_name = parts[1];
      if (parts.length > 2 && parts.slice(2).join(", ").trim()) rec.company = parts.slice(2).filter(Boolean).join(", ");
      out.push(rec);
    });
    return out;
  }

  // "Connect Outreach": opens the Connections window on this page (web/connections.js), where the user signs in to Outreach or
  // creates an account. Nothing opens in another tab or window.
  function connectHtml(configured) {
    return `<p class="eo-hint"><button type="button" class="eo-link" data-open-connections="${configured ? "mail" : "outreach"}">${configured ? "Connections" : "Connect Outreach"}</button>` +
      (configured ? "" : ` &middot; sign in to Outreach, or add your own email account, in a window on this page.`) + `</p>`;
  }

  // The status line as plain data: checking, denied (may not send), notReady, or ready with the pieces of its line
  function statusModel(info) {
    if (!info) return { kind: "checking" };
    if (!info.can_send) return { kind: "denied", problem: String(info.problem || "You do not have permission to send email through Outreach.") };
    const hints = (info.setup_hints || []).map((h) => String(h == null ? "" : h));
    const configured = !!info.configured;
    if (!info.ready) return { kind: "notReady", problem: String(info.problem || "Outreach is not available."), hint: info.hint ? String(info.hint) : "", configured, hints };
    const u = info.usage || {};
    const w = info.wallet || {};
    const str = (v) => String(v == null ? "" : v);
    const credits = w.credits != null ? ` · ${str(w.credits)} credits` : "";
    const boxes = w.connected && typeof w.connected === "object" && !Array.isArray(w.connected) && w.connected.mailboxes != null
      ? ` · ${str(w.connected.mailboxes)} mailbox${Number(w.connected.mailboxes) === 1 ? "" : "es"} connected` : "";
    const named = (Array.isArray(w.mailboxes) ? w.mailboxes : []).filter((m) => m && m.email).map((m) => str(m.email));
    const from = named.length ? ` · sending from ${named.join(", ")}` : "";
    const today = u.daily_cap != null ? ` · ${str(u.sent_today)} of ${str(u.daily_cap)} single sends used today` : "";
    // the text after the mode: the key's masked hint, then credits, mailboxes, senders and today's use
    return { kind: "ready", live: info.mode === "live", rest: ` Key ${str(info.key_hint || "")}${credits}${boxes}${from}${today}.`, configured, hints };
  }

  function statusViewHtml(m) {
    if (m.kind === "checking") return `<p class="eo-hint">Checking Outreach…</p>`;
    if (m.kind === "denied") return `<p class="eo-hint">${esc(m.problem)}</p>`;
    const hints = m.hints.map((h) => `<li>${esc(h)}</li>`).join("");
    if (m.kind === "notReady") {
      return `<p class="eo-hint eo-hint--warn">${esc(m.problem)}</p>` +
        (m.hint ? `<p class="eo-hint">${esc(m.hint)}</p>` : "") +
        connectHtml(m.configured) +
        (hints ? `<ul class="eo-list">${hints}</ul>` : "");
    }
    const mode = m.live
      ? `<strong>Live mode</strong>: emails really go out.`
      : `<strong>Test mode</strong>: Outreach pretends everything and sends nothing real.`;
    return `<p class="eo-hint" id="eoReady">Connected. ${mode}${esc(m.rest)}</p>` +
      connectHtml(m.configured) +
      (hints ? `<details class="eo-details"><summary>Before the first send</summary><ul class="eo-list">${hints}</ul></details>` : "");
  }

  const statusHtml = (info) => statusViewHtml(statusModel(info));

  // The result box (#eoResult) is a list of parts: a line (eo-ok, eo-warn or eo-hint), each with an optional list under it
  const part = (cls, text, list) => (list ? { cls, text, list } : { cls, text });
  const reasons = (items, key = "email") => items.map((i) => `${i[key] || "(no address)"}: ${i.reason == null ? "" : i.reason}`);
  const s0 = (v) => String(v == null ? "" : v);

  function partsViewHtml(parts) {
    return parts.map((p) => (p.text != null ? `<p class="${p.cls}">${esc(p.text)}</p>` : "") +
      (p.list ? `<ul class="eo-list">${p.list.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "")).join("");
  }

  // What happened to a send, in the user's words. A campaign is never described as "sent".
  function resultModel(r) {
    if (!r) return [];
    const parts = [];
    const sent = r.sent || [];
    if (sent.length) parts.push(part("eo-ok", `${plural(sent.length, "email")} sent now.`));
    (r.campaigns || []).forEach((c) => {
      parts.push(part("eo-ok", `${plural(c.recipients, "recipient")} approved in one campaign${c.resumed ? " (the earlier campaign was approved)" : ""}. ` +
        `Outreach sends it inside its sending window (09:00 to 17:00 UK by default) and after mailbox warm-up, so it is not instant.`));
    });
    const limited = r.daily_limited || [];
    if (limited.length) parts.push(part("eo-warn", `${plural(limited.length, "email")} not sent: daily limit reached. Nothing was queued; send them tomorrow.`, limited.map((i) => s0(i.email))));
    const failed = r.failed || [];
    if (failed.length) parts.push(part("eo-warn", `Not sent (${failed.length}):`, failed.map((f) => `${s0(f.email)} (${s0(f.step || "send")}): ${s0(f.reason)}`)));
    if (r.stopped) parts.push(part("eo-warn", `Stopped: ${r.stopped}`));
    if (r.hint) parts.push(part("eo-hint", s0(r.hint)));
    const deferred = r.deferred || [];
    if (deferred.length) parts.push(part("eo-warn", `${plural(deferred.length, "recipient")} not attempted, so they can be sent again:`, reasons(deferred)));
    const skipped = r.skipped || [];
    if (skipped.length) parts.push(part("eo-hint", `Skipped (${skipped.length}):`, reasons(skipped)));
    return parts.length ? parts : [part("eo-hint", "Nothing was sent.")];
  }

  function previewModel(p) {
    if (!p) return [];
    const lines = [];
    if ((p.single || []).length) lines.push(`${plural(p.single.length, "email")} sent now, one at a time.`);
    (p.campaigns || []).forEach((c) => lines.push(`One campaign for ${plural(c.recipients.length, "recipient")}, approved so it sends in the sending window.`));
    (p.resume || []).forEach((c) => lines.push(`An earlier campaign for ${plural(c.recipients.length, "recipient")} was made but never approved; it will be approved.`));
    if ((p.daily_limited || []).length) lines.push(`${plural(p.daily_limited.length, "email")} will not be sent: daily limit reached.`);
    if (!lines.length) lines.push("Nothing would be sent.");
    const parts = [part("eo-hint", "If you press Send:", lines)];
    if ((p.skipped || []).length) parts.push(part("eo-hint", `Skipped (${p.skipped.length}):`, reasons(p.skipped)));
    return parts;
  }

  // A failed request: its message, and the addresses it skipped (a list with no line of its own)
  function errorModel(message, skipped) {
    const parts = [part("eo-warn", s0(message))];
    if (skipped && skipped.length) parts.push({ cls: "", text: null, list: reasons(skipped) });
    return parts;
  }

  const resultHtml = (r) => partsViewHtml(resultModel(r));
  const previewHtml = (p) => partsViewHtml(previewModel(p));

  function historyModel(sends) {
    if (!sends || !sends.length) return { rows: [] };
    return { rows: sends.map((s) => ({ email: s0(s.email), how: s.mode === "campaign" ? "Campaign" : "Single", label: s0(s.label), error: s.error ? s0(s.error) : "",
      when: s0(s.sent_at || s.created_at || "").replace("T", " ").slice(0, 16) })) };
  }

  function historyViewHtml(m) {
    if (!m.rows.length) return `<p class="eo-hint">Nothing sent yet.</p>`;
    const rows = m.rows.map((s) =>
      `<tr><td>${esc(s.email)}</td><td>${s.how}</td>` +
      `<td>${esc(s.label)}${s.error ? ` <span class="eo-hint">(${esc(s.error)})</span>` : ""}</td>` +
      `<td>${esc(s.when)}</td></tr>`).join("");
    return `<table class="eo-table"><thead><tr><th>To</th><th>How</th><th>Status</th><th>When</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  const historyHtml = (sends) => historyViewHtml(historyModel(sends));

  const api = { esc, parseRecipients, statusHtml, resultHtml, previewHtml, historyHtml, statusModel, statusViewHtml, resultModel, previewModel,
    errorModel, partsViewHtml, historyModel, historyViewHtml };
  root.EmailOutreach = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // ── controller (browser only) ────────────────────────────────────────────────────────────────
  if (typeof document === "undefined") return;

  async function request(method, url, body) {
    const init = { method, credentials: "same-origin", headers: {} };
    if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(url, init); } catch (err) { throw new Error("Could not reach the server. Check your connection and try again."); }
    let data = null;
    try { data = await res.json(); } catch (err) { /* not JSON */ }
    if (!res.ok) {
      const e = new Error(res.status === 429 ? "You are going too fast. Wait a moment and try again." : (data && data.error) || `Something went wrong (${res.status}).`);
      e.data = data;
      throw e;
    }
    return data;
  }

  function init() {
    const section = document.getElementById("emailOutreachSection");
    if (!section) return;
    const $ = (id) => document.getElementById(id);
    const busy = (b) => ["eoPreview", "eoSend", "eoRefresh"].forEach((id) => { const el = $(id); if (el) el.disabled = b; });
    const readForm = () => ({ subject: $("eoSubject").value, body: $("eoBody").value, recipients: parseRecipients($("eoRecipients").value) });
    // The status line, the result box and the history are drawn from plain models, by React (EmailOutreach.tsx) or as HTML
    const draw = (name, el, m, html) => { if (!el) return; if (!(window.TFDraw && window.TFDraw(name, el, m))) el.innerHTML = html(m); };
    const last = {};  // what each part last showed, drawn again by React once its screens file has loaded
    const drawStatus = (info) => { last.status = info; draw("eoStatus", $("eoStatus"), statusModel(info), statusViewHtml); };
    const drawParts = (parts) => { last.parts = parts; draw("eoParts", $("eoResult"), { parts }, (m) => partsViewHtml(m.parts)); };
    const drawHistory = (sends) => { last.sends = sends; draw("eoHistory", $("eoHistory"), historyModel(sends), historyViewHtml); };
    window.addEventListener("tf:react-screens", () => {
      if ("status" in last) drawStatus(last.status);
      if ("parts" in last) drawParts(last.parts);
      if ("sends" in last) drawHistory(last.sends);
    });
    const line = (cls, text) => [{ cls, text }];

    async function loadHistory() {
      try { drawHistory((await request("GET", "/api/email/outreach/sends")).sends); } catch (err) { /* keep what is shown */ }
    }
    async function loadStatus() {
      try {
        const info = await request("GET", "/api/email/outreach/status");
        drawStatus(info);
        section.style.display = info.can_send ? "" : "none";
        if (info.can_send) loadHistory();
      } catch (err) { section.style.display = "none"; }
    }
    async function act(kind) {
      const form = readForm();
      if (kind !== "refresh" && !form.recipients.length) { drawParts(line("eo-warn", "Add at least one recipient.")); return; }
      busy(true);
      drawParts(line("eo-hint", kind === "refresh" ? "Checking Outreach…" : "Working…"));
      try {
        if (kind === "refresh") {
          const r = await request("POST", "/api/email/outreach/refresh", {});
          drawParts(r.stopped ? line("eo-warn", String(r.stopped)) : line("eo-ok", `Checked ${r.checked == null ? "" : r.checked}, updated ${r.updated == null ? "" : r.updated}.`));
          drawHistory(r.sends);
        } else if (kind === "preview") {
          drawParts(previewModel(await request("POST", "/api/email/outreach/send", Object.assign(form, { dry_run: true }))));
        } else {
          const r = await request("POST", "/api/email/outreach/send", form);
          drawParts(resultModel(r));
          loadHistory();
          loadStatus();
        }
      } catch (err) {
        const skipped = err.data && err.data.skipped;
        drawParts(errorModel(err.message, skipped));
      } finally { busy(false); }
    }
    $("eoPreview").addEventListener("click", () => act("preview"));
    $("eoSend").addEventListener("click", () => act("send"));
    $("eoRefresh").addEventListener("click", () => act("refresh"));
    // the Connections window was closed after a change: the user may have connected, so look again
    document.addEventListener("connections:changed", () => loadStatus());
    loadStatus();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof window !== "undefined" ? window : globalThis);
