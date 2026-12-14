/* Growth Studio "Social" and "Calls" tabs. Social: write a post with Outreach's AI on the left; on the right, the post as
   Outreach made it (picture, caption, how it reads per channel), its schedule, and the approval choices. Calls: have
   Outreach's AI phone one buyer, with the call history alongside. Pure view functions first (no DOM, no fetch;
   tests/growth_channels_test.js runs them in Node), then a small controller that mounts them into #gsPaneSocial and
   #gsPaneCalls. Every value from the server or the user goes through esc(). Nothing here publishes or dials by itself:
   a post is only approved, and a call only placed, by the button for it, after a confirmation, and the server refuses
   anything that breaks the rules (see tender_app/outreach_channels.py). */
(function (root) {
  "use strict";

  const V = typeof module !== "undefined" && module.exports ? require("./growth-view.js") : root.GrowthView;
  if (!V) return;
  const { esc, plural } = V;

  // ── what the words mean ───────────────────────────────────────────────────────────────────────
  const POST_STATUS = {
    writing: ["Being written", "info"], needs_approval: ["Ready to approve", "warn"], pending_approval: ["Ready to approve", "warn"],
    awaiting_approval: ["Ready to approve", "warn"], draft: ["Ready to approve", "warn"], ready: ["Ready to approve", "warn"],
    approved: ["Approved", "good"], scheduled: ["Scheduled", "good"], published: ["Published", "good"],
    rejected: ["Rejected", "muted"], cancelled: ["Cancelled", "muted"], canceled: ["Cancelled", "muted"], failed: ["Failed", "bad"], expired: ["Expired", "muted"],
  };
  const FINAL_POST = ["published", "rejected", "cancelled", "canceled", "failed", "expired"];
  const CALL_STATUS = {
    queued: ["Starting", "info"], ringing: ["Ringing", "info"], in_progress: ["In progress", "info"], "in-progress": ["In progress", "info"],
    answered: ["In progress", "info"], completed: ["Completed", "good"], no_answer: ["No answer", "muted"], busy: ["Busy", "muted"],
    voicemail: ["Voicemail", "muted"], failed: ["Failed", "bad"], ended: ["Ended", "muted"], cancelled: ["Cancelled", "muted"],
  };
  const LIVE_CALL = ["queued", "ringing", "in_progress", "in-progress", "answered", "dialing", "connecting"];
  const DEFAULT_CHANNELS = ["linkedin", "facebook", "instagram", "x"];
  const CHANNEL_LABEL = { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", x: "X", twitter: "X" };
  const REWRITE = [["text", "The text"], ["picture", "The picture"], ["both", "Text and picture"]];

  const STARTERS = [
    ["", "Start from an idea…"],
    ["about", "Introduce our company"],
    ["win", "A contract we won"],
    ["insight", "A public-sector buying insight"],
    ["service", "A new service or capability"],
    ["event", "An event or open day"],
  ];
  const STARTER_TEXT = {
    about: "Introduce [company] to public-sector buyers: what we do, who we help and how to get in touch.",
    win: "Announce that we have been awarded a contract by [buyer] to deliver [service]. Keep it factual and modest, and thank the team and the buyer.",
    insight: "Share one practical insight about winning public-sector contracts in [sector] in the UK, in plain language, ending with an invitation to get in touch.",
    service: "Introduce our new [service] for public-sector buyers: who it helps, the problem it solves, and how to find out more.",
    event: "Invite local public-sector buyers and partners to [event] on [date] at [place], and say what they will get from coming.",
  };

  const label = (map, key, fallback) => (map[String(key || "").toLowerCase()] || [fallback || String(key || "Unknown").replace(/_/g, " "), "muted"]);
  const badge = (pair) => V.badge(esc(pair[0]), pair[1]);
  const httpsLink = (url, text) => {
    const u = V.safeUrl(url);
    return u && /^https:/i.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : "";
  };
  const chLabel = (c) => CHANNEL_LABEL[c] || String(c || "").replace(/^./, (m) => m.toUpperCase());

  // ── times: Outreach gives UTC, the user thinks in local time ──────────────────────────────────
  function toLocalInput(iso) {
    const d = new Date(iso || "");
    if (!iso || Number.isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function whenText(iso) {
    const d = new Date(iso || "");
    return !iso || Number.isNaN(d.getTime()) ? null : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function publishIso(local) {
    if (!local) return undefined;
    const t = new Date(local);
    return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
  }

  // ── validity (the same rules the server applies; the server is the one that enforces them) ───
  const MAX_DRAFT = 1500; // the caption a user writes is also the prompt of the new post (see och.MAX_DRAFT_CAPTION)
  const MAX_EDIT = 3000;
  const MAX_PICTURE_MB = 8; // Outreach's own limit; a larger picture is shrunk in the browser before it is sent
  const PICTURE_EDGE = 1600;
  const PICTURE_KEEP = 700 * 1024; // a picture this small is sent as it is
  const howOf = (f) => (f && f.how === "mine" ? "mine" : "ai");
  const pictureKindOf = (f) => (f && f.pictureKind) || (f && f.pictureOn === false ? "none" : "ai");
  const draftText = (f) => String((howOf(f) === "mine" ? f.caption : f.prompt) || "").trim();
  function postReady(f) {
    if (!f || f.busy || !(f.channels || []).length) return false;
    if (pictureKindOf(f) === "mine" && !f.pictureData) return false;
    return draftText(f).length >= (howOf(f) === "mine" ? 3 : 10);
  }
  // A picture's size after it is scaled down to fit `max` pixels on its longer side (never scaled up).
  function fitSize(w, h, max) {
    const k = Math.min(1, max / Math.max(w || 1, h || 1));
    return [Math.max(1, Math.round((w || 1) * k)), Math.max(1, Math.round((h || 1) * k))];
  }
  // The caption box on a post differs from what the post has now, and is long enough to save.
  function captionChanged(post, edit) {
    if (!edit || edit.caption == null) return false;
    const t = String(edit.caption).trim();
    return t.length >= 3 && t !== String((post && post.caption) || "").trim();
  }
  function callReady(f) {
    return !!f && !!String(f.buyer || "").trim() && !!String(f.number || "").trim() && (!!String(f.goal || "").trim() || !!f.scriptId)
      && f.business === true && f.tps === true && !f.busy;
  }
  function postBody(f) {
    const body = { channels: f.channels.slice(), attempt: f.attempt, profile_id: f.profileId || null };
    if (howOf(f) === "mine") {
      body.caption = String(f.caption || "").trim();
      if (f.polish) body.polish = true; // the AI improves the caption instead of using it as written
    } else {
      body.prompt = String(f.prompt || "").trim();
    }
    const when = publishIso(f.publishAt);
    if (when) body.publish_at = when;
    // the user's own picture is not part of the new post: it is set on the post by hand once Outreach has opened it
    body.picture = pictureKindOf(f) === "ai" ? { mode: "ai", instruction: String(f.pictureNote || "").trim() || undefined } : { mode: "none" };
    return body;
  }
  function callBody(f) {
    return {
      buyer: String(f.buyer || "").trim(), number: String(f.number || "").trim(), goal: String(f.goal || "").trim(),
      script_id: f.scriptId || undefined, instructions: String(f.instructions || "").trim() || undefined,
      questions: String(f.questionsText || "").split("\n").map((q) => q.trim()).filter(Boolean),
      business_line: f.business === true, tps_checked: f.tps === true, confirm: true, attempt: f.attempt,
    };
  }
  // The time field differs from the one the post already has: it can be saved, or used to approve at a new time.
  function timeChanged(post, edit) {
    return !!edit && !!edit.time && edit.time !== toLocalInput(post && post.publish_at);
  }

  // ── the strip above both tabs ─────────────────────────────────────────────────────────────────
  /* Each part is a plain model (socialView, callsView and the *Model functions they use) drawn by the *Html functions here
     or by frontend/src/screens/GrowthChannels.tsx, which draws the same markup. Models hold plain text; only the *Html
     functions escape. A form's `nonce` changes when the controller puts a value into a box from outside (a new form, a
     starter idea, a number found on a notice), so React draws that box again; while the user types, the box is left alone. */
  function infoModel(m, which) {
    const info = m.info || {};
    const chans = (info.wallet && info.wallet.social_channels) || [];
    return {
      live: info.mode === "live",
      credits: info.wallet && info.wallet.credits != null ? String(info.wallet.credits) : null,
      channels: which === "social" && chans.length ? chans.map(chLabel).join(", ") : "",
      text: which === "social"
        ? (info.mode === "live" ? " Live key: approving a post publishes it." : " Test key: Outreach pretends everything. Nothing is published and nothing is charged.")
        : (info.mode === "live" ? " Live key: a call really rings the buyer." : " Test key: Outreach pretends everything. Nobody is phoned and nothing is charged."),
      box: V.connectBoxModel(info, { mail: false }),
    };
  }

  function infoHtml(i) {
    return (
      `<p class="gs-hint gs-hint--block">${i.live ? V.badge("Live key", "warn") : V.badge("Test mode", "good")} Connected${i.credits != null ? ` · ${esc(i.credits)} credits in Outreach` : ""}.` +
      (i.channels ? ` Social channels: <strong>${esc(i.channels)}</strong>.` : "") +
      i.text + `</p>` + V.connectBoxHtml(i.box)
    );
  }

  function infoBar(m, which) {
    return infoHtml(infoModel(m, which));
  }

  // null when Outreach is ready; else what the tab shows instead
  function gateModel(m, which) {
    if (!m || m.status === "idle" || (m.status === "loading" && !m.info)) return { kind: "loading" };
    const info = m.info || {};
    if (!info.ready) {
      const notice = V.channelNoticeModel(which, m);
      return { kind: "off", notice, problem: String(info.problem || m.error || "Outreach is not available."), box: notice ? null : V.connectBoxModel(info, { mail: false }) };
    }
    return null;
  }

  function gateHtml(g) {
    if (g.kind === "loading") return V.loading("Checking Outreach…");
    return V.channelNoticeHtml(g.notice) + V.note(esc(g.problem), "bad") + (g.box ? V.connectBoxHtml(g.box) : "");
  }

  function gate(m, which) {
    const g = gateModel(m, which);
    return g ? gateHtml(g) : null;
  }

  const pair = (p) => ({ text: p[0], tone: p[1] });
  const badgeOf = (b) => V.badge(esc(b.text), b.tone);

  // ── social: the post list ─────────────────────────────────────────────────────────────────────
  function postItemModel(p, selected) {
    const text = String(p.caption || p.prompt || "").replace(/\s+/g, " ");
    return {
      id: String(p.id == null ? "" : p.id), selected: !!selected, status: pair(label(POST_STATUS, p.status)),
      channels: (p.channels || []).map(chLabel).join(", ") || "No channel", when: whenText(p.publish_at) || "",
      text: text.slice(0, 110) + (text.length > 110 ? "…" : ""),
    };
  }

  function postItemHtml(r) {
    return (
      `<li class="gs-ch-item gs-sp-item${r.selected ? " is-selected" : ""}" data-post="${esc(r.id)}">` +
      `<button type="button" class="gs-sp-pick" data-action="ch-post-select" data-id="${esc(r.id)}" aria-pressed="${r.selected ? "true" : "false"}">` +
      `<span class="gs-sp-pick__head">${badgeOf(r.status)} <strong>${esc(r.channels)}</strong>${r.when ? ` <span class="gs-hint">· ${esc(r.when)}</span>` : ""}</span>` +
      `<span class="gs-sp-pick__text">${esc(r.text)}</span></button></li>`
    );
  }

  function postListItem(p, selected) {
    return postItemHtml(postItemModel(p, selected));
  }

  // "Post as": the user's company profiles from TenderFlow, and exactly what the AI is told about the chosen one.
  function companyModel(m) {
    const s = m.social || {};
    const co = s.company || {};
    const f = s.form || {};
    const profiles = co.profiles || [];
    if (co.status !== "ok") return { kind: "loading" };
    if (!profiles.length) return { kind: "none", hint: String((co.hints || [])[0] || "No company is set up yet.") };
    const b = co.brief;
    const chosen = !!(f.profileId && b);
    return {
      kind: "pick",
      noneOn: !f.profileId,
      options: profiles.map((p) => ({ value: String(p.id == null ? "" : p.id), label: String(p.name == null ? "" : p.name) + (p.is_default ? " (default)" : ""), on: String(f.profileId) === String(p.id) })),
      brief: chosen ? { name: String(b.name == null ? "" : b.name), where: b.where ? String(b.where) : "", about: b.about ? String(b.about) : "", website: b.website ? String(b.website) : "" } : null,
      hints: chosen ? (co.hints || []).map(String) : [],
      nonce: f.nonce || 0,
    };
  }

  function companyHtml(c) {
    if (c.kind === "loading") return `<div class="gs-sp-company"><div class="gs-label">Post as</div><p class="gs-hint">Loading your companies…</p></div>`;
    if (c.kind === "none") {
      return (
        `<div class="gs-sp-company"><div class="gs-label">Post as</div>` +
        `<p class="gs-hint gs-hint--warn">${esc(c.hint)}</p>` +
        `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-open-profiles">Set up your company</button>` +
        `<p class="gs-hint">You can still write a general post below.</p></div>`
      );
    }
    const opts = c.options.map((o) => `<option value="${esc(o.value)}"${o.on ? " selected" : ""}>${esc(o.label)}</option>`).join("");
    const b = c.brief;
    return (
      `<div class="gs-sp-company"><label class="gs-label" for="gsChCompany">Post as</label>` +
      `<select id="gsChCompany" class="gs-select gs-select--sm" data-field="ch-company"><option value=""${c.noneOn ? " selected" : ""}>No company (a general post)</option>${opts}</select>` +
      (b
        ? `<details class="gs-notes"><summary>What Outreach is told about ${esc(b.name)}</summary>` +
          `<p class="gs-hint">The AI writes as this company and may only use these facts. Edit them in your company profile.</p>` +
          `<ul class="gs-ch-answers"><li><strong>Name:</strong> ${esc(b.name)}</li>` +
          (b.where ? `<li><strong>Based in:</strong> ${esc(b.where)}</li>` : "") +
          (b.about ? `<li><strong>What it does:</strong> ${esc(b.about)}</li>` : "") +
          (b.website ? `<li><strong>Website:</strong> ${esc(b.website)}</li>` : "") + `</ul>` +
          `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-open-profiles">Open Company profiles</button></details>` +
          c.hints.map((h) => `<p class="gs-hint gs-hint--warn">${esc(h)}</p>`).join("")
        : `<p class="gs-hint">Nothing about a company is sent, so the post is general.</p>`) +
      `</div>`
    );
  }

  function companyField(m) {
    return companyHtml(companyModel(m));
  }

  // Choosing a picture of one's own: the file box, a thumbnail of the one chosen, and why a file was refused.
  function chooserModel(data, problem, fileField, clearAction) {
    const src = typeof data === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data) ? data : "";
    return { src, problem: problem ? String(problem) : "", fileField, clearAction };
  }

  function chooserHtml(c) {
    return (
      `<div class="gs-sp-own">` +
      (c.src ? `<img class="gs-sp-thumb" src="${c.src}" alt="The picture you chose">` : "") +
      `<label class="gs-btn gs-btn--sm gs-sp-file">${c.src ? "Choose another" : "Choose a picture"}<input type="file" accept="image/png,image/jpeg,image/webp" data-field="${c.fileField}" class="gs-sp-file__input"></label>` +
      (c.src ? ` <button type="button" class="gs-btn gs-btn--sm" data-action="${c.clearAction}">Remove</button>` : "") +
      `<p class="gs-hint">PNG, JPG or WebP up to ${MAX_PICTURE_MB} MB. A large picture is scaled down before it is sent. Use only pictures you have the right to post.</p>` +
      (c.problem ? `<p class="gs-hint gs-hint--warn" role="alert">${esc(c.problem)}</p>` : "") +
      `</div>`
    );
  }

  function pictureChooser(data, problem, fileField, clearAction) {
    return chooserHtml(chooserModel(data, problem, fileField, clearAction));
  }

  function composerModel(m) {
    const s = m.social || {};
    const f = s.form || {};
    const reported = ((m.info && m.info.wallet && m.info.wallet.social_channels) || []).filter(Boolean);
    const how = howOf(f);
    const kind = pictureKindOf(f);
    return {
      company: companyModel(m),
      how,
      caption: String(f.caption || ""),
      polish: !!f.polish,
      prompt: String(f.prompt || ""),
      channels: (reported.length ? reported : DEFAULT_CHANNELS).map((c) => ({ value: String(c), label: chLabel(c), on: (f.channels || []).indexOf(c) >= 0 })),
      reported: reported.length > 0,
      publishAt: String(f.publishAt || ""),
      picture: kind,
      pictureNote: String(f.pictureNote || ""),
      chooser: kind === "mine" ? chooserModel(f.pictureData, f.pictureError, "ch-picture-file", "ch-picture-clear") : null,
      error: f.error ? String(f.error) : "",
      ready: postReady(f),
      button: f.busy ? (how === "mine" ? "Working…" : "Writing…") : how === "mine" ? (f.polish ? "Polish and create the post" : "Create the post") : "Write the post",
      nonce: f.nonce || 0,
    };
  }

  function composerHtml(c) {
    const checks = c.channels.map((x) => `<label class="gs-pick"><input type="checkbox" data-field="ch-channel" value="${esc(x.value)}"${x.on ? " checked" : ""}> ${esc(x.label)}</label>`).join("");
    const radio = (field, value, checked, text) =>
      `<label class="gs-seg__opt"><input type="radio" name="${field}" data-field="${field}" value="${value}"${checked ? " checked" : ""}> ${text}</label>`;
    const writing = c.how === "mine"
      ? `<label class="gs-label" for="gsChCaption">Your caption</label>` +
        `<textarea id="gsChCaption" class="gs-textarea gs-textarea--mid" data-field="ch-caption" maxlength="${MAX_DRAFT}" rows="5" placeholder="Write the caption exactly as it should read">${esc(c.caption)}</textarea>` +
        `<p class="gs-hint"><span id="gsChCount">${c.caption.length}</span> / ${MAX_DRAFT.toLocaleString("en-GB")} characters. X allows 280; LinkedIn and Facebook allow far more.</p>` +
        `<label class="gs-inline"><input type="checkbox" data-field="ch-polish"${c.polish ? " checked" : ""}> Let the AI polish it (same meaning and facts, nothing added)</label>` +
        `<p class="gs-hint">${c.polish ? "Outreach's AI improves your wording and you read the result before approving. You can still edit it by hand on the preview."
          : "Your words are used as written: once Outreach has opened the post, your caption is set on it by hand."}</p>`
      : `<label class="gs-label" for="gsChStarter">Idea</label>` +
        `<select id="gsChStarter" class="gs-select gs-select--sm" data-field="ch-starter">${STARTERS.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>` +
        `<label class="gs-label" for="gsChPrompt">What should the post say?</label>` +
        `<textarea id="gsChPrompt" class="gs-textarea gs-textarea--mid" data-field="ch-prompt" maxlength="1500" rows="4" placeholder="e.g. Announce our new Leeds office opening on 1 November">${esc(c.prompt)}</textarea>`;
    const picture =
      `<div class="gs-label">Picture</div><div class="gs-seg" role="radiogroup" aria-label="Picture">` +
      radio("ch-picture-kind", "ai", c.picture === "ai", "AI picture") + radio("ch-picture-kind", "mine", c.picture === "mine", "My own picture") + radio("ch-picture-kind", "none", c.picture === "none", "No picture") + `</div>` +
      (c.picture === "ai" ? `<label class="gs-label" for="gsChPic">Picture idea (optional)</label><input id="gsChPic" class="gs-input gs-input--sm" data-field="ch-picture-note" maxlength="300" value="${esc(c.pictureNote)}" placeholder="e.g. A bright modern office">` : "") +
      (c.chooser ? chooserHtml(c.chooser) : "");
    return (
      `<div class="gs-card" id="gsChSocial"><div class="gs-card__title">New post</div>` +
      companyHtml(c.company) +
      `<div class="gs-label">How do you want to write it?</div><div class="gs-seg" role="radiogroup" aria-label="How to write the post">` +
      radio("ch-how", "ai", c.how === "ai", "Let the AI write it") + radio("ch-how", "mine", c.how === "mine", "I'll write the caption") + `</div>` +
      `<p class="gs-hint gs-hint--block">${c.how === "mine" ? "Write the caption yourself. " : "Describe the post and Outreach's AI writes the caption. "}<strong>Nothing is published until you read the preview and approve it.</strong> Do not include a buyer's or a customer's confidential details.</p>` +
      writing +
      `<div class="gs-label">Post to</div><div class="gs-picks">${checks}</div>` +
      (c.reported ? "" : `<p class="gs-hint">Outreach did not list your connected channels, so the usual ones are shown. Outreach refuses one that is not connected.</p>`) +
      `<div class="gs-ch-row"><label class="gs-inline">Publish at <input type="datetime-local" class="gs-input gs-input--sm" data-field="ch-publish" value="${esc(c.publishAt)}"></label></div>` +
      picture +
      `<p class="gs-hint">You can leave the time empty and set it on the preview. A time needs to be at least 5 minutes ahead so there is time to approve.</p>` +
      (c.error ? `<p class="gs-hint gs-hint--warn" role="alert">${esc(c.error)}</p>` : "") +
      `<div class="gs-actions"><button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-create"${c.ready ? "" : " disabled"}>${c.button}</button></div>` +
      `</div>`
    );
  }

  function socialComposer(m) {
    return composerHtml(composerModel(m));
  }

  function historyModel(m) {
    const s = m.social || {};
    const posts = s.posts || [];
    const sel = selectedPost(s);
    return {
      refreshing: !!s.refreshing,
      loading: s.status === "loading" && !posts.length,
      items: posts.map((p) => postItemModel(p, sel && String(sel.id) === String(p.id))),
      none: !posts.length && s.status === "ok",
    };
  }

  function historyHtml(h) {
    return (
      `<div class="gs-card"><div class="gs-card__title">Your posts</div>` +
      `<div class="gs-actions gs-actions--tight"><button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-refresh"${h.refreshing ? " disabled" : ""}>${h.refreshing ? "Checking…" : "Refresh"}</button></div>` +
      (h.loading ? V.loading("Loading posts…") : "") +
      (h.items.length ? `<ul class="gs-ch-list">${h.items.map(postItemHtml).join("")}</ul>` : h.none ? `<p class="gs-hint">No posts yet.</p>` : "") +
      `</div>`
    );
  }

  function socialHistory(m) {
    return historyHtml(historyModel(m));
  }

  function selectedPost(s) {
    const posts = (s && s.posts) || [];
    return posts.find((p) => String(p.id) === String(s.selectedId)) || posts[0] || null;
  }

  // ── social: the preview, schedule and approval panel (right-hand side) ────────────────────────
  function scheduleModel(p, edit) {
    return {
      kind: "time", id: String(p.id == null ? "" : p.id), when: whenText(p.publish_at) || "", live: p.mode === "live",
      time: String((edit && edit.time) || ""), canChange: timeChanged(p, edit) && !edit.busy, busy: !!(edit && edit.busy === "time"), nonce: (edit && edit.nonce) || 0,
    };
  }

  function scheduleHtml(t) {
    return (
      `<div class="gs-sp-section"><div class="gs-label">Schedule</div>` +
      `<p class="gs-sp-when">${t.when ? `Goes out <strong>${esc(t.when)}</strong>` : "No publish time set."}${t.live ? "" : ` <span class="gs-hint">(test mode: nothing really goes out)</span>`}</p>` +
      `<div class="gs-ch-row"><label class="gs-inline">Publish at <input type="datetime-local" class="gs-input gs-input--sm" data-field="ch-edit-time" value="${esc(t.time)}"></label>` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-time" data-id="${esc(t.id)}"${t.canChange ? "" : " disabled"}>${t.busy ? "Saving…" : "Change time"}</button></div>` +
      `<p class="gs-hint">Changing the time sends the post back for approval, so you approve it again at the new time. Approval closes at the publish time.</p>` +
      `</div>`
    );
  }

  // Edit the caption by hand, or replace the picture with the user's own. Not while the AI is still writing: it would overwrite the change.
  function handModel(p, edit, status) {
    if (status === "writing") return { kind: "edit-wait" };
    const busy = edit && edit.busy;
    const text = edit && edit.caption != null ? String(edit.caption) : String(p.caption || "");
    const over = text.length > MAX_EDIT;
    return {
      kind: "edit", id: String(p.id == null ? "" : p.id), text, length: text.length.toLocaleString("en-GB"),
      canSave: captionChanged(p, edit) && !busy && !over, savingCaption: busy === "caption",
      chooser: chooserModel(edit && edit.pictureData, edit && edit.pictureError, "ch-edit-picture-file", "ch-edit-picture-clear"),
      usePicture: !!(edit && edit.pictureData), busy: !!busy, sendingPicture: busy === "picture", nonce: (edit && edit.nonce) || 0,
    };
  }

  function handViewHtml(h) {
    if (h.kind === "edit-wait") {
      return `<div class="gs-sp-section"><div class="gs-label">Edit by hand</div><p class="gs-hint">You can change the caption or use your own picture once Outreach has finished writing. Press Refresh in a moment.</p></div>`;
    }
    return (
      `<div class="gs-sp-section"><div class="gs-label">Edit by hand</div>` +
      `<label class="gs-label gs-label--sub" for="gsChEditCaption">Caption</label>` +
      `<textarea id="gsChEditCaption" class="gs-textarea gs-textarea--mid" data-field="ch-edit-caption" maxlength="${MAX_EDIT}" rows="5">${esc(h.text)}</textarea>` +
      `<div class="gs-ch-row"><button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-caption" data-id="${esc(h.id)}"${h.canSave ? "" : " disabled"}>${h.savingCaption ? "Saving…" : "Save my caption"}</button>` +
      `<span class="gs-hint">${h.length} / ${MAX_EDIT.toLocaleString("en-GB")}</span></div>` +
      `<div class="gs-label gs-label--sub">Picture</div>` +
      chooserHtml(h.chooser) +
      (h.usePicture ? `<div class="gs-ch-row"><button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-picture" data-id="${esc(h.id)}"${h.busy ? " disabled" : ""}>${h.sendingPicture ? "Sending…" : "Use this picture"}</button></div>` : "") +
      `<p class="gs-hint">A change you make by hand sends the post back for approval. You read it again, then approve.</p></div>`
    );
  }

  function handBlock(p, edit, status) {
    return handViewHtml(handModel(p, edit, status));
  }

  function rewriteModel(p, edit) {
    return {
      kind: "ai", id: String(p.id == null ? "" : p.id), choice: (edit && edit.kind) || "text", note: String((edit && edit.note) || ""),
      busy: !!(edit && edit.busy), asking: !!(edit && edit.busy === "rewrite"), nonce: (edit && edit.nonce) || 0,
    };
  }

  function rewriteHtml(r) {
    return (
      `<div class="gs-sp-section"><div class="gs-label">Or ask the AI to improve it</div>` +
      `<div class="gs-ch-row"><select class="gs-select gs-select--sm" data-field="ch-rewrite-kind" aria-label="What to write again">${REWRITE.map(([v, l]) => `<option value="${v}"${r.choice === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>` +
      `<input class="gs-input gs-input--sm" data-field="ch-rewrite-note" maxlength="300" value="${esc(r.note)}" placeholder="e.g. Shorter and friendlier">` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-rewrite" data-id="${esc(r.id)}"${r.busy ? " disabled" : ""}>${r.asking ? "Asking…" : "Write again"}</button></div>` +
      `<p class="gs-hint">Outreach writes a new version and the post comes back for approval. It never publishes by itself.</p></div>`
    );
  }

  function approvalModel(p, edit, status) {
    const writing = status === "writing";
    const done = status === "approved" || status === "scheduled";
    return { kind: "approve", id: String(p.id == null ? "" : p.id), writing, done, changed: timeChanged(p, edit), when: whenText(p.publish_at) || "" };
  }

  function approvalHtml(a) {
    return (
      `<div class="gs-sp-section"><div class="gs-label">Approval</div>` +
      (a.done ? `<p class="gs-hint">Approved${a.when ? `. Outreach publishes it ${esc(a.when)}` : ""}. You can still cancel it before then.</p>` : "") +
      (!a.done && a.when ? `<p class="gs-sp-when">Will be published <strong>${esc(a.when)}</strong> once you approve. Change it under Schedule.</p>` : "") +
      (a.writing ? `<p class="gs-hint">Approving is possible once Outreach has finished writing. Press Refresh in a moment.</p>` : "") +
      `<div class="gs-actions">` +
      (!a.done && !a.writing ? `<button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-decide" data-id="${esc(a.id)}" data-decision="approve">Approve and publish</button>` : "") +
      (!a.done && !a.writing && a.changed ? `<button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-decide" data-id="${esc(a.id)}" data-decision="approve" data-newtime="1">Approve for the new time</button>` : "") +
      (!a.done && !a.writing ? `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-decide" data-id="${esc(a.id)}" data-decision="reject">Reject</button>` : "") +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-post-decide" data-id="${esc(a.id)}" data-decision="cancel">Cancel post</button></div>` +
      `<p class="gs-hint">Approving is the only thing that publishes a post, and you are asked to confirm first.</p></div>`
    );
  }

  // What can be done with a post that is still open, one choice at a time, so each is easy to find under the caption.
  const PANELS = [["approve", "Approve"], ["edit", "Edit"], ["ai", "Improve with AI"], ["time", "Schedule"]];
  const panelOf = (s) => (PANELS.some((x) => x[0] === (s && s.panel)) ? s.panel : "approve");
  function panelTabs(panel) {
    return (
      `<div class="gs-sp-tabs" role="tablist" aria-label="What to do with this post">` +
      PANELS.map(([k, l]) => `<button type="button" role="tab" class="gs-sp-tab${k === panel ? " is-active" : ""}" data-action="ch-panel" data-panel="${k}" aria-selected="${k === panel ? "true" : "false"}">${esc(l)}</button>`).join("") +
      `</div>`
    );
  }
  function panelModel(panel, p, edit, status) {
    if (panel === "edit") return handModel(p, edit, status);
    if (panel === "ai") return rewriteModel(p, edit);
    if (panel === "time") return scheduleModel(p, edit);
    return approvalModel(p, edit, status);
  }
  function panelHtml(b) {
    if (b.kind === "edit" || b.kind === "edit-wait") return handViewHtml(b);
    if (b.kind === "ai") return rewriteHtml(b);
    if (b.kind === "time") return scheduleHtml(b);
    return approvalHtml(b);
  }

  // A finished post (published, rejected, cancelled, failed, expired) cannot change; its words can start a new one.
  function finishedModel(p, status) {
    const name = label(POST_STATUS, status)[0];
    return { id: String(p.id == null ? "" : p.id), title: name, state: String(name || status).toLowerCase(), reuse: !!(p.caption || p.prompt) };
  }

  function finishedHtml(f) {
    return (
      `<div class="gs-sp-section"><div class="gs-label">${esc(f.title)}</div>` +
      `<p class="gs-hint">This post is ${esc(f.state)}. Nothing more can be done with it.</p>` +
      (f.reuse ? `<p class="gs-hint">To edit this wording or have the AI improve it, start a new post from it.</p>` +
        `<div class="gs-actions"><button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-reuse" data-id="${esc(f.id)}">Start a new post from this</button></div>` : "") +
      `</div>`
    );
  }

  function finishedBlock(p, status) {
    return finishedHtml(finishedModel(p, status));
  }

  function previewModel(m) {
    const s = m.social || {};
    const p = selectedPost(s);
    if (!p) return null;
    const status = String(p.status || "").toLowerCase();
    const final = FINAL_POST.indexOf(status) >= 0;
    const src = V.safeUrl(p.image_url);
    const panel = panelOf(s);
    const idea = String(p.prompt || "");
    return {
      id: String(p.id == null ? "" : p.id),
      status: pair(label(POST_STATUS, status)),
      channels: (p.channels || []).map(chLabel).join(", ") || "No channel",
      company: p.company_name ? String(p.company_name) : "",
      image: src && /^https:/i.test(src) ? src : "",
      noImage: status === "writing" ? "The AI is writing the post and drawing the picture…" : "No picture for this post.",
      caption: p.caption ? String(p.caption) : "",
      noCaption: status === "writing" ? "The caption appears here when Outreach has written it. Press Refresh." : "No caption yet.",
      variants: (p.variants || []).filter((v) => v && v.text).map((v) => ({ channel: chLabel(v.channel), text: String(v.text) })),
      links: [[p.preview_url, "Open Outreach's full preview"], [p.published_url, "See the live post"]]
        .map(([u, text]) => { const url = V.safeUrl(u); return url && /^https:/i.test(url) ? { url, text } : null; }).filter(Boolean),
      error: p.error ? String(p.error) : "",
      finished: final ? finishedModel(p, status) : null,
      panel,
      body: final ? null : panelModel(panel, p, s.edit, status),
      editError: s.edit && s.edit.error ? String(s.edit.error) : "",
      idea: idea.slice(0, 160) + (idea.length > 160 ? "…" : ""),
    };
  }

  function previewHtml(v) {
    if (!v) {
      return (
        `<div class="gs-card gs-sp-preview"><div class="gs-card__title">Preview</div>` +
        `<div class="gs-sp-image gs-sp-image--empty">Your post appears here with its picture, caption and schedule, so you can read it, change it and approve it.</div></div>`
      );
    }
    const links = v.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.text)}</a>`).join(" · ");
    return (
      `<div class="gs-card gs-sp-preview" data-preview="${esc(v.id)}">` +
      `<div class="gs-card__title">Preview</div>` +
      `<div class="gs-ch-item__head">${badgeOf(v.status)} <strong>${esc(v.channels)}</strong>${v.company ? ` <span class="gs-hint">· as ${esc(v.company)}</span>` : ""}</div>` +
      (v.image
        ? `<div class="gs-sp-image"><img src="${esc(v.image)}" alt="The picture Outreach made for this post" loading="lazy" referrerpolicy="no-referrer"></div>`
        : `<div class="gs-sp-image gs-sp-image--empty">${v.noImage}</div>`) +
      (v.caption ? `<div class="gs-sp-caption"><p class="gs-ch-caption">${esc(v.caption)}</p></div>` : `<p class="gs-hint">${v.noCaption}</p>`) +
      (v.variants.length ? `<details class="gs-notes"><summary>How it reads on each channel</summary>${v.variants.map((x) => `<div class="gs-sp-variant"><strong>${esc(x.channel)}</strong><p class="gs-ch-caption">${esc(x.text)}</p></div>`).join("")}</details>` : "") +
      (links ? `<p class="gs-hint">${links}</p>` : "") +
      (v.error ? `<p class="gs-hint gs-hint--warn">${esc(v.error)}</p>` : "") +
      (v.finished ? finishedHtml(v.finished) : panelTabs(v.panel) + `<div class="gs-sp-panel" role="tabpanel" id="gsChPanel">${panelHtml(v.body)}</div>`) +
      (v.editError ? `<p class="gs-hint gs-hint--warn" role="alert">${esc(v.editError)}</p>` : "") +
      `<p class="gs-hint">Your idea: ${esc(v.idea)}</p>` +
      `</div>`
    );
  }

  function socialPreview(m) {
    return previewHtml(previewModel(m));
  }

  function socialView(m) {
    const g = gateModel(m, "social");
    if (g) return g;
    return { kind: "social", notice: V.channelNoticeModel("social", m), info: infoModel(m, "social"), composer: composerModel(m), history: historyModel(m), preview: previewModel(m) };
  }

  function socialPaneHtml(v) {
    if (v.kind !== "social") return gateHtml(v);
    return (
      V.channelNoticeHtml(v.notice) + infoHtml(v.info) +
      `<div class="gs-sp-grid"><div class="gs-sp-left">${composerHtml(v.composer)}${historyHtml(v.history)}</div><div class="gs-sp-right">${previewHtml(v.preview)}</div></div>`
    );
  }

  function socialPane(m) {
    return socialPaneHtml(socialView(m));
  }

  // ── calls ─────────────────────────────────────────────────────────────────────────────────────
  function answersModel(d) {
    if (!d) return null;
    return {
      answers: (d.answers || []).map((a) => ({ key: String(a.key).replace(/_/g, " "), answer: String(a.answer == null ? "" : a.answer) })),
      talk: (d.transcript || []).map((t) => ({ who: String(t.who || ""), text: String(t.text == null ? "" : t.text) })),
      recording: !!d.has_recording,
    };
  }

  function answersViewHtml(a) {
    if (!a) return "";
    const answers = a.answers.map((x) => `<li><strong>${esc(x.key)}:</strong> ${esc(x.answer)}</li>`).join("");
    const talk = a.talk.map((t) => `<li><em>${esc(t.who)}</em> ${esc(t.text)}</li>`).join("");
    if (!answers && !talk) return `<p class="gs-hint">No answers or transcript yet.</p>`;
    return (
      (answers ? `<div class="gs-label">Answers</div><ul class="gs-ch-answers">${answers}</ul>` : "") +
      (talk ? `<details class="gs-notes"><summary>Transcript</summary><ul class="gs-ch-answers">${talk}</ul></details>` : "") +
      (a.recording ? `<p class="gs-hint">A recording is available in Outreach.</p>` : "")
    );
  }

  function answersHtml(d) {
    return answersViewHtml(answersModel(d));
  }

  function callModel(c, detail) {
    const status = String(c.status || "").toLowerCase();
    return {
      id: String(c.id == null ? "" : c.id), status: pair(label(CALL_STATUS, status)), buyer: String(c.buyer_name == null ? "" : c.buyer_name),
      line: (c.number_masked ? String(c.number_masked) : "") +
        (c.duration_seconds != null ? ` · ${Math.floor(c.duration_seconds / 60)}m ${String(c.duration_seconds % 60).padStart(2, "0")}s` : "") +
        (c.mode === "live" ? "" : " · test mode"),
      outcome: c.outcome ? String(c.outcome).replace(/_/g, " ") : "", meeting: !!c.meeting_booked,
      goal: c.goal ? String(c.goal).slice(0, 160) : "", error: c.error ? String(c.error) : "",
      answers: answersModel(detail), live: LIVE_CALL.indexOf(status) >= 0, detail: !!detail,
    };
  }

  function callViewHtml(r) {
    return (
      `<li class="gs-ch-item" data-call="${esc(r.id)}">` +
      `<div class="gs-ch-item__head">${badgeOf(r.status)} <strong>${esc(r.buyer)}</strong><span class="gs-hint"> · ${esc(r.line)}</span></div>` +
      (r.outcome ? `<p class="gs-hint">Outcome: ${esc(r.outcome)}${r.meeting ? " " + V.badge("Meeting booked", "good") : ""}</p>` : "") +
      (r.goal ? `<p class="gs-hint">Goal: ${esc(r.goal)}</p>` : "") +
      (r.error ? `<p class="gs-hint gs-hint--warn">${esc(r.error)}</p>` : "") +
      answersViewHtml(r.answers) +
      `<div class="gs-actions">` +
      (r.live ? `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-call-end" data-id="${esc(r.id)}">End call</button>` : "") +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-call-details" data-id="${esc(r.id)}">${r.detail ? "Reload details" : "What was said"}</button></div>` +
      `</li>`
    );
  }

  function callRow(c, detail) {
    return callViewHtml(callModel(c, detail));
  }

  function callFormModel(m) {
    const c = m.calls || {};
    const f = c.form || {};
    return {
      noPhone: (m.info && m.info.wallet ? m.info.wallet.phone_numbers : null) === 0,
      buyer: String(f.buyer || ""), lookupOff: !!f.lookupBusy || String(f.buyer || "").trim().length < 3, lookupBusy: !!f.lookupBusy, lookupNote: f.lookupNote ? String(f.lookupNote) : "",
      number: String(f.number || ""), goal: String(f.goal || ""),
      scripts: (c.scripts || []).map((x) => ({ value: String(x.id == null ? "" : x.id), label: String(x.name == null ? "" : x.name), on: f.scriptId === x.id })),
      questions: String(f.questionsText || ""), instructions: String(f.instructions || ""), business: !!f.business, tps: !!f.tps,
      error: f.error ? String(f.error) : "", ready: callReady(f), busy: !!f.busy, cap: String((m.info && m.info.call_cap) || 20), nonce: f.nonce || 0,
    };
  }

  function callFormHtml(f) {
    return (
      `<div class="gs-card" id="gsChCalls"><div class="gs-card__title">New call</div>` +
      `<p class="gs-hint gs-hint--block">Outreach's AI phones <strong>one</strong> number when you press Call. In the UK a marketing call may go to an organisation, not to an individual (most mobiles and sole traders), and never to a number on the TPS or CTPS. Only landlines starting 01, 02 or 03 are accepted here.</p>` +
      (f.noPhone ? `<p class="gs-hint gs-hint--warn">Your Outreach account has no phone number yet, so the AI has no line to call from. Phone numbers belong to the Outreach account: once it has one, open Connections and press Refresh.</p>` : "") +
      `<label class="gs-label" for="gsChBuyer">Buyer</label>` +
      `<div class="gs-ch-row"><input id="gsChBuyer" class="gs-input gs-input--sm" data-field="ch-buyer" maxlength="120" autocomplete="off" value="${esc(f.buyer)}" placeholder="e.g. Leeds City Council">` +
      `<button type="button" class="gs-btn gs-btn--sm" data-action="ch-lookup"${f.lookupOff ? " disabled" : ""}>${f.lookupBusy ? "Looking…" : "Find the number on its notices"}</button></div>` +
      (f.lookupNote ? `<p class="gs-hint">${esc(f.lookupNote)}</p>` : "") +
      `<label class="gs-label" for="gsChNumber">Phone number</label>` +
      `<input id="gsChNumber" class="gs-input gs-input--sm" data-field="ch-number" maxlength="25" autocomplete="off" inputmode="tel" value="${esc(f.number)}" placeholder="e.g. 0113 496 0000">` +
      `<label class="gs-label" for="gsChGoal">What is the call for?</label>` +
      `<textarea id="gsChGoal" class="gs-textarea gs-textarea--mid" data-field="ch-goal" maxlength="400" rows="2" placeholder="e.g. Ask who handles gas servicing and when the contract is next reviewed">${esc(f.goal)}</textarea>` +
      (f.scripts.length
        ? `<label class="gs-label" for="gsChScript">Or use a saved script</label><select id="gsChScript" class="gs-select gs-select--sm" data-field="ch-script"><option value="">No saved script</option>${f.scripts.map((s) => `<option value="${esc(s.value)}"${s.on ? " selected" : ""}>${esc(s.label)}</option>`).join("")}</select>`
        : "") +
      `<label class="gs-label" for="gsChQuestions">Questions to ask (one per line, optional)</label>` +
      `<textarea id="gsChQuestions" class="gs-textarea gs-textarea--mid" data-field="ch-questions" rows="3" placeholder="How many sites do you manage?">${esc(f.questions)}</textarea>` +
      `<label class="gs-label" for="gsChInstr">How should it sound? (optional)</label>` +
      `<input id="gsChInstr" class="gs-input gs-input--sm" data-field="ch-instructions" maxlength="1000" value="${esc(f.instructions)}" placeholder="e.g. Be brief and friendly. Do not talk about pricing.">` +
      `<div class="gs-ch-consent"><label class="gs-inline"><input type="checkbox" data-field="ch-business"${f.business ? " checked" : ""}> This is an organisation's line, not an individual's</label>` +
      `<label class="gs-inline"><input type="checkbox" data-field="ch-tps"${f.tps ? " checked" : ""}> I have checked this number against the TPS / CTPS</label></div>` +
      (f.error ? `<p class="gs-hint gs-hint--warn" role="alert">${esc(f.error)}</p>` : "") +
      `<div class="gs-actions"><button type="button" class="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-call-make"${f.ready ? "" : " disabled"}>${f.busy ? "Calling…" : "Call now"}</button></div>` +
      `<p class="gs-hint">Limited to ${esc(f.cap)} calls a day. The same number is not called twice in 24 hours unless nobody answered.</p>` +
      `</div>`
    );
  }

  function callForm(m) {
    return callFormHtml(callFormModel(m));
  }

  function callHistoryModel(m) {
    const c = m.calls || {};
    const calls = c.list || [];
    return {
      refreshing: !!c.refreshing, loading: c.status === "loading" && !calls.length,
      rows: calls.map((x) => callModel(x, (c.details || {})[x.id])), none: !calls.length && c.status === "ok",
    };
  }

  function callHistoryHtml(h) {
    return (
      `<div class="gs-card"><div class="gs-card__title">Your calls</div>` +
      `<div class="gs-actions gs-actions--tight"><button type="button" class="gs-btn gs-btn--sm" data-action="ch-call-refresh"${h.refreshing ? " disabled" : ""}>${h.refreshing ? "Checking…" : "Refresh"}</button></div>` +
      (h.loading ? V.loading("Loading calls…") : "") +
      (h.rows.length ? `<ul class="gs-ch-list">${h.rows.map(callViewHtml).join("")}</ul>` : h.none ? `<p class="gs-hint">No calls yet. The outcome, answers and a transcript appear here after each call.</p>` : "") +
      `</div>`
    );
  }

  function callHistory(m) {
    return callHistoryHtml(callHistoryModel(m));
  }

  function callsView(m) {
    const g = gateModel(m, "calls");
    if (g) return g;
    return { kind: "calls", notice: V.channelNoticeModel("calls", m), info: infoModel(m, "calls"), form: callFormModel(m), history: callHistoryModel(m) };
  }

  function callsPaneHtml(v) {
    if (v.kind !== "calls") return gateHtml(v);
    return V.channelNoticeHtml(v.notice) + infoHtml(v.info) + `<div class="gs-ch-grid">${callFormHtml(v.form)}${callHistoryHtml(v.history)}</div>`;
  }

  function callsPane(m) {
    return callsPaneHtml(callsView(m));
  }

  const api = {
    POST_STATUS, CALL_STATUS, STARTER_TEXT, postReady, callReady, publishIso, postBody, callBody, toLocalInput, whenText, timeChanged, selectedPost,
    PANELS, panelOf, panelTabs, finishedBlock, howOf, pictureKindOf, fitSize, captionChanged, pictureChooser, handBlock,
    postListItem, companyField, socialComposer, socialHistory, socialPreview, socialPane, answersHtml, callRow, callForm, callHistory, callsPane, plural,
    // models and the views that draw them (frontend/src/screens/GrowthChannels.tsx draws the same markup from the same models)
    socialView, socialPaneHtml, callsView, callsPaneHtml,
  };
  root.GrowthChannels = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // ── controller (browser only) ─────────────────────────────────────────────────────────────────
  if (typeof document === "undefined") return;

  const byId = (id) => document.getElementById(id);
  const newAttempt = () => {
    const a = new Uint8Array(8);
    (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(a) : a.forEach((_, i) => (a[i] = Math.floor(Math.random() * 256)));
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  // A form's nonce changes whenever a value is put into its boxes from outside, so React draws those boxes again (see socialView)
  let seq = 0;
  const freshPostForm = () => ({ nonce: ++seq, how: "ai", prompt: "", caption: "", polish: false, profileId: null, channels: [], publishAt: "", pictureKind: "ai", pictureNote: "",
    pictureData: null, pictureError: null, attempt: newAttempt(), busy: false, error: null });
  const freshCallForm = () => ({ nonce: ++seq, buyer: "", number: "", goal: "", scriptId: "", instructions: "", questionsText: "", business: false, tps: false,
    attempt: newAttempt(), busy: false, error: null, lookupBusy: false, lookupNote: "" });
  const freshEdit = (post) => ({ nonce: ++seq, time: post ? toLocalInput(post.publish_at) : "", kind: "text", note: "", caption: null, pictureData: null, pictureError: null, busy: false, error: null });

  const model = {
    status: "idle", info: null, error: null, opened: false, open: { social: false, calls: false },
    social: { status: "idle", posts: [], form: freshPostForm(), refreshing: false, selectedId: null, edit: freshEdit(null), pending: {}, applying: false,
      company: { status: "idle", profiles: [], brief: null, hints: [] } },
    calls: { status: "idle", list: [], form: freshCallForm(), refreshing: false, scripts: [], details: {} },
  };
  let pollTimer = null;

  async function api2(method, url, body) {
    let res;
    try {
      res = await fetch(url, { method, credentials: "same-origin", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      const err = new Error("Could not reach the server. Check your connection and try again.");
      err.status = 0;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const err = new Error(res.status === 429 && !(data && data.error) ? "You are going too fast. Wait a moment and try again." : (data && data.error) || `Something went wrong (${res.status}).`);
      err.status = res.status;
      throw err;
    }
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

  async function confirmIt(message) {
    return typeof root.showConfirm === "function" ? root.showConfirm(message) : root.confirm(message);
  }

  // React draws the panes in the built app (window.TFDraw); otherwise the HTML here. React keeps the box being typed in;
  // the HTML is written afresh, so the box with the focus is found again and the caret put back.
  function render() {
    const panes = [["gsPaneSocial", "gsSocial", socialView, socialPaneHtml], ["gsPaneCalls", "gsCalls", callsView, callsPaneHtml]];
    const active = document.activeElement;
    for (const [id, name, view, html] of panes) {
      const pane = byId(id);
      if (!pane) continue;
      const mine = active && pane.contains(active);
      const field = mine ? active.getAttribute("data-field") : null;
      const start = field && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
      const v = view(model);
      if (root.TFDraw && root.TFDraw(name, pane, v)) {
        if (mine && !pane.contains(active) && field) {
          const again = pane.querySelector(`[data-field="${field}"]`);
          if (again && again.tagName !== "SELECT") again.focus();
        }
        continue;
      }
      pane.innerHTML = html(v);
      if (field) {
        const again = pane.querySelector(`[data-field="${field}"]`);
        if (again && again.tagName !== "SELECT") {
          again.focus();
          if (start && again.setSelectionRange) try { again.setSelectionRange(start[0], start[1]); } catch (e) { /* not a text field */ }
        }
      }
    }
  }

  // Typing must not rebuild the form (it would lose the caret): only the buttons that depend on it are kept in step.
  // React redraws only what changed and leaves the boxes alone, so with React the whole pane is simply drawn again.
  const drawnByReact = () => ["gsPaneSocial", "gsPaneCalls"].some((id) => { const p = byId(id); return p && p.dataset.react; });
  function syncButtons() {
    if (drawnByReact()) { render(); return; }
    const q = (sel) => document.querySelector(sel);
    const a = q('#gsPaneSocial [data-action="ch-post-create"]');
    const b = q('#gsPaneCalls [data-action="ch-call-make"]');
    const c = q('#gsPaneCalls [data-action="ch-lookup"]');
    const t = q('#gsPaneSocial [data-action="ch-post-time"]');
    const cap = q('#gsPaneSocial [data-action="ch-post-caption"]');
    const count = q("#gsChCount");
    if (count) count.textContent = String(model.social.form.caption.length);
    if (cap) {
      const e = model.social.edit;
      cap.disabled = !captionChanged(selectedPost(model.social), e) || !!e.busy || String(e.caption).length > MAX_EDIT;
    }
    if (a) a.disabled = !postReady(model.social.form);
    if (b) b.disabled = !callReady(model.calls.form);
    if (c) c.disabled = model.calls.form.lookupBusy || model.calls.form.buyer.trim().length < 3;
    if (t) t.disabled = !timeChanged(selectedPost(model.social), model.social.edit) || !!model.social.edit.busy;
  }

  async function loadStatus() {
    model.status = "loading";
    render();
    try {
      model.info = await api2("GET", "/api/growth/outreach/status");
      model.status = "ok";
    } catch (e) {
      model.status = "error";
      model.error = e.message;
      model.info = { ready: false, problem: e.message };
    }
    render();
    if (model.info && model.info.ready) {
      await Promise.all([loadPosts(false), loadCalls(false), loadScripts(), loadCompany(null)]);
    }
  }

  // The user's companies from TenderFlow. With no id the answer picks the one Growth Studio uses (else the default).
  async function loadCompany(id) {
    const co = model.social.company;
    try {
      const res = await api2("GET", "/api/growth/social/company" + (id ? `?profile_id=${encodeURIComponent(id)}` : ""));
      co.profiles = res.profiles || [];
      co.brief = res.brief || null;
      co.hints = res.hints || [];
      co.status = "ok";
      if (id === null && !model.social.form.companyTouched) model.social.form.profileId = res.profile_id || null;
    } catch (e) {
      co.status = "ok";
      co.hints = [e.message];
    }
    render();
  }

  function select(id) {
    model.social.selectedId = id;
    model.social.panel = "approve";
    model.social.edit = freshEdit(selectedPost(model.social));
  }

  // A finished post cannot change, but its words can start a new one: they go into the "I'll write the caption" box.
  function reusePost(id) {
    const post = model.social.posts.find((p) => String(p.id) === String(id));
    if (!post) return;
    const f = model.social.form;
    f.how = "mine";
    f.caption = String(post.caption || post.prompt || "").slice(0, MAX_DRAFT);
    f.polish = false;
    f.channels = (post.channels || []).slice();
    f.error = null;
    f.nonce = ++seq;
    render();
    const box = byId("gsChCaption");
    if (box) {
      if (box.scrollIntoView) box.scrollIntoView({ block: "center", behavior: "smooth" });
      box.focus();
    }
    toast("The wording is in the caption box. Edit it, or tick \"Let the AI polish it\", then create the post.");
  }

  async function loadPosts(refresh) {
    const s = model.social;
    s.status = s.status === "ok" ? "ok" : "loading";
    s.refreshing = !!refresh;
    render();
    try {
      const res = await api2("GET", "/api/growth/social/posts" + (refresh ? "?refresh=1" : ""));
      s.posts = res.posts || [];
      s.status = "ok";
      const was = s.edit && s.edit.time;
      if (!selectedPost(s) || String(selectedPost(s).id) !== String(s.selectedId)) select(s.posts[0] ? s.posts[0].id : null);
      else if (!was) {
        const time = toLocalInput(selectedPost(s).publish_at);
        if (time) s.edit = Object.assign(s.edit, { time, nonce: ++seq }); // the post's time goes into the box
      }
      if (res.stopped) toast(res.stopped, true);
    } catch (e) {
      s.status = "ok";
      toast(e.message, true);
    }
    s.refreshing = false;
    render();
    await applyPending();
    schedulePoll();
  }

  // The user's own caption and picture are set on a new post by hand, but only once Outreach has finished writing it
  // (an edit made while the AI is writing would be overwritten). Done here, each time the posts are looked at.
  async function applyPending() {
    const s = model.social;
    if (s.applying) return;
    s.applying = true;
    try {
      for (const id of Object.keys(s.pending)) {
        const post = s.posts.find((p) => String(p.id) === id);
        if (!post) { delete s.pending[id]; continue; }
        const st = String(post.status || "").toLowerCase();
        if (st === "writing") continue;
        const job = s.pending[id];
        delete s.pending[id];
        if (FINAL_POST.indexOf(st) >= 0) continue;
        const body = {};
        if (job.caption) body.caption = job.caption;
        if (job.pictureData) body.picture_data = job.pictureData;
        if (!Object.keys(body).length) continue;
        const ok = await changePost(id, body, "hand", "Your own " + (body.caption && body.picture_data ? "caption and picture are" : body.caption ? "caption is" : "picture is") + " on the post. Read the preview, then approve it.");
        if (!ok && String(s.selectedId) === id) {
          // keep what the user wrote, so it can be sent again with the buttons on the preview
          s.edit.caption = job.caption || s.edit.caption;
          s.edit.pictureData = job.pictureData || s.edit.pictureData;
          s.edit.nonce = ++seq;
          render();
        }
      }
    } finally {
      s.applying = false;
    }
  }

  async function loadCalls(refresh) {
    const c = model.calls;
    c.status = c.status === "ok" ? "ok" : "loading";
    c.refreshing = !!refresh;
    render();
    try {
      const res = await api2("GET", "/api/growth/voice/calls" + (refresh ? "?refresh=1" : ""));
      c.list = res.calls || [];
      c.status = "ok";
      if (res.stopped) toast(res.stopped, true);
    } catch (e) {
      c.status = "ok";
      toast(e.message, true);
    }
    c.refreshing = false;
    render();
    schedulePoll();
  }

  async function loadScripts() {
    try {
      model.calls.scripts = (await api2("GET", "/api/growth/voice/scripts")).scripts || [];
      render();
    } catch (e) { /* the saved-script choice simply is not offered */ }
  }

  // While a post is being written or a call is in progress, look again every few seconds (a tab must be open).
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!model.open.social && !model.open.calls) return;
    const writing = model.open.social && model.social.posts.some((p) => String(p.status).toLowerCase() === "writing");
    const live = model.open.calls && model.calls.list.some((c) => LIVE_CALL.indexOf(String(c.status).toLowerCase()) >= 0);
    if (!writing && !live) return;
    pollTimer = setTimeout(async () => {
      if (writing && model.open.social) await loadPosts(true);
      if (live && model.open.calls) await loadCalls(true);
    }, 7000);
  }

  function replacePost(post) {
    const s = model.social;
    const i = s.posts.findIndex((p) => String(p.id) === String(post.id));
    if (i >= 0) s.posts[i] = post;
    else s.posts.unshift(post);
    if (String(s.selectedId) === String(post.id)) s.edit = Object.assign(freshEdit(post), { kind: s.edit.kind, note: s.edit.note });
  }

  async function createPost() {
    const f = model.social.form;
    if (!postReady(f)) return;
    f.busy = true;
    f.error = null;
    render();
    try {
      const res = await api2("POST", "/api/growth/social/posts", postBody(f));
      model.social.posts.unshift(res.post);
      select(res.post.id);
      // what is set by hand once Outreach has written the post: the caption as written (unless the AI polishes it) and the user's own picture
      const job = { caption: howOf(f) === "mine" && !f.polish ? String(f.caption || "").trim() : "", pictureData: pictureKindOf(f) === "mine" ? f.pictureData : null };
      if (job.caption || job.pictureData) model.social.pending[res.post.id] = job;
      model.social.form = Object.assign(freshPostForm(), { channels: f.channels.slice(), profileId: f.profileId, companyTouched: f.companyTouched, how: f.how });
      toast(job.caption || job.pictureData ? "Outreach is opening the post. Your own " + (job.caption ? "caption" : "picture") + " is added as soon as it is ready; then read it and approve it."
        : "Outreach is writing the post. The preview appears on the right; read it, then approve it.");
    } catch (e) {
      f.busy = false;
      f.error = e.message;
      f.attempt = newAttempt(); // a new try is a new request, not a replay of this refusal
    }
    render();
    await applyPending();
    schedulePoll();
  }

  async function decidePost(id, decision, withNewTime) {
    const post = model.social.posts.find((p) => String(p.id) === String(id));
    if (!post) return;
    const edit = model.social.edit;
    const newIso = withNewTime ? publishIso(edit.time) : undefined;
    const whenLabel = newIso ? whenText(newIso) : whenText(post.publish_at);
    const channels = (post.channels || []).map(chLabel).join(" and ") || "your channels";
    if (decision === "approve" && !(await confirmIt(`Publish this post to ${channels}${whenLabel ? " on " + whenLabel : ""}? Once approved it goes live.`))) return;
    if (decision === "cancel" && !(await confirmIt("Cancel this post? It will not be published."))) return;
    edit.error = null;
    try {
      const res = await api2("POST", `/api/growth/social/posts/${encodeURIComponent(id)}/decision`, {
        decision, confirm: decision === "approve" ? true : undefined, publish_at: newIso, attempt: newAttempt() });
      replacePost(res.post);
      toast(decision === "approve" ? "Approved. Outreach will publish it." : decision === "reject" ? "Post rejected." : "Post cancelled.");
    } catch (e) {
      edit.error = e.message;
      toast(e.message, true);
      loadPosts(true);
    }
    render();
  }

  async function changePost(id, body, busyKind, doneMessage) {
    const edit = model.social.edit;
    edit.busy = busyKind;
    edit.error = null;
    render();
    try {
      const res = await api2("PATCH", `/api/growth/social/posts/${encodeURIComponent(id)}`, Object.assign({ attempt: newAttempt() }, body));
      replacePost(res.post);
      model.social.edit.busy = false;
      toast(doneMessage);
      render();
      schedulePoll();
      return true;
    } catch (e) {
      model.social.edit.busy = false;
      model.social.edit.error = e.message;
      toast(e.message, true);
    }
    render();
    schedulePoll();
    return false;
  }

  // ── a picture of the user's own ───────────────────────────────────────────────────────────────
  const readDataUrl = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("That picture could not be read. Try another file."));
    r.readAsDataURL(file);
  });
  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That picture could not be opened. Try another file."));
    img.src = src;
  });
  // The chosen file as a data URL. A big one is scaled down (and saved as JPEG) so it travels quickly and is never refused for size.
  async function pictureFromFile(file) {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) throw new Error("Use a PNG, JPG or WebP picture.");
    if (file.size > MAX_PICTURE_MB * 1024 * 1024) throw new Error(`That picture is over ${MAX_PICTURE_MB} MB. Pick a smaller one.`);
    const url = await readDataUrl(file);
    const img = await loadImage(url);
    const [w, h] = fitSize(img.naturalWidth, img.naturalHeight, PICTURE_EDGE);
    if (file.size <= PICTURE_KEEP && w === img.naturalWidth && h === img.naturalHeight) return url;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // JPEG has no transparency
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.85);
  }
  async function choosePicture(input, target, dataKey, errorKey) {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    target[errorKey] = null;
    try {
      target[dataKey] = await pictureFromFile(file);
    } catch (e) {
      target[errorKey] = e.message;
    }
    render();
    syncButtons();
  }

  async function lookupNumber() {
    const f = model.calls.form;
    f.lookupBusy = true;
    f.lookupNote = "";
    render();
    try {
      const res = await api2("GET", "/api/growth/voice/lookup?buyer=" + encodeURIComponent(f.buyer.trim()));
      if (!res.found) f.lookupNote = "No phone number is published on the notices we hold for this buyer. Type one in.";
      else if (res.number) { f.number = res.phone; f.nonce = ++seq; f.lookupNote = `Found on a notice: ${res.phone}. Check it is still right before you call.`; }
      else f.lookupNote = `A notice lists ${res.phone}, but it cannot be called from here: ${res.problem}`;
    } catch (e) {
      f.lookupNote = e.message;
    }
    f.lookupBusy = false;
    render();
  }

  async function makeCall() {
    const f = model.calls.form;
    if (!callReady(f)) return;
    if (!(await confirmIt(`Phone ${f.buyer.trim()} on ${f.number.trim()} now? The AI will ring the number straight away.`))) return;
    f.busy = true;
    f.error = null;
    render();
    try {
      const res = await api2("POST", "/api/growth/voice/calls", callBody(f));
      model.calls.list.unshift(res.call);
      model.calls.form = Object.assign(freshCallForm(), { scriptId: f.scriptId });
      toast("The call has started. Outreach will report what happens.");
    } catch (e) {
      f.busy = false;
      f.error = e.message;
      f.attempt = newAttempt();
    }
    render();
    schedulePoll();
  }

  async function endCall(id) {
    try {
      const res = await api2("DELETE", `/api/growth/voice/calls/${encodeURIComponent(id)}`);
      const i = model.calls.list.findIndex((c) => String(c.id) === String(id));
      if (i >= 0) model.calls.list[i] = res.call;
      toast("Call ended.");
    } catch (e) {
      toast(e.message, true);
    }
    render();
  }

  async function callDetails(id) {
    try {
      model.calls.details[id] = (await api2("GET", `/api/growth/voice/calls/${encodeURIComponent(id)}`)).call;
    } catch (e) {
      toast(e.message, true);
    }
    render();
  }

  function inChannelPane(node) {
    return !!node && !!node.closest && !!node.closest("#gsPaneSocial, #gsPaneCalls");
  }

  function onClick(event) {
    const a = event.target.closest("[data-action]");
    if (!a || !inChannelPane(a)) return;
    const act = a.getAttribute("data-action");
    const run = (p) => p.catch((e) => toast((e && e.message) || "Something went wrong.", true));
    const edit = model.social.edit;
    if (act === "ch-post-create") run(createPost());
    else if (act === "ch-post-refresh") run(loadPosts(true));
    else if (act === "ch-post-select") { select(a.dataset.id); render(); }
    else if (act === "ch-panel") { model.social.panel = a.dataset.panel; render(); }
    else if (act === "ch-post-reuse") reusePost(a.dataset.id);
    else if (act === "ch-post-decide") run(decidePost(a.dataset.id, a.dataset.decision, a.dataset.newtime === "1"));
    else if (act === "ch-post-time") run(changePost(a.dataset.id, { publish_at: publishIso(edit.time) }, "time", "Time changed. Read the preview and approve the post again."));
    else if (act === "ch-post-rewrite") run(changePost(a.dataset.id, { regenerate: edit.kind || "text", instruction: edit.note || undefined }, "rewrite", "Outreach is writing it again. Read the new version, then approve it."));
    else if (act === "ch-post-caption") run(changePost(a.dataset.id, { caption: String(edit.caption || "").trim() }, "caption", "Your caption is saved. Read the preview, then approve the post."));
    else if (act === "ch-post-picture") run(changePost(a.dataset.id, { picture_data: edit.pictureData }, "picture", "Your picture is on the post. Read the preview, then approve it."));
    else if (act === "ch-picture-clear") { model.social.form.pictureData = null; model.social.form.pictureError = null; render(); }
    else if (act === "ch-edit-picture-clear") { edit.pictureData = null; edit.pictureError = null; render(); }
    else if (act === "ch-call-make") run(makeCall());
    else if (act === "ch-call-refresh") run(loadCalls(true));
    else if (act === "ch-call-end") run(endCall(a.dataset.id));
    else if (act === "ch-call-details") run(callDetails(a.dataset.id));
    else if (act === "ch-lookup") run(lookupNumber());
    else if (act === "ch-open-profiles") {
      // Company profiles is its own screen: close Growth Studio so it is not left underneath
      if (typeof root.closeGrowthStudio === "function") root.closeGrowthStudio();
      const btn = byId("btnDropdownCompanyProfiles");
      if (btn) btn.click();
    }
    else if (act === "outreach-check") run(loadStatus());
  }

  function onInput(event) {
    const t = event.target;
    const field = t.getAttribute && t.getAttribute("data-field");
    if (!field || !field.startsWith("ch-")) return;
    const s = model.social.form;
    const c = model.calls.form;
    const e = model.social.edit;
    if (field === "ch-prompt") s.prompt = t.value;
    else if (field === "ch-caption") s.caption = t.value;
    else if (field === "ch-edit-caption") e.caption = t.value;
    else if (field === "ch-publish") s.publishAt = t.value;
    else if (field === "ch-picture-note") s.pictureNote = t.value;
    else if (field === "ch-edit-time") e.time = t.value;
    else if (field === "ch-rewrite-note") e.note = t.value;
    else if (field === "ch-buyer") { c.buyer = t.value; c.lookupNote = ""; }
    else if (field === "ch-number") c.number = t.value;
    else if (field === "ch-goal") c.goal = t.value;
    else if (field === "ch-questions") c.questionsText = t.value;
    else if (field === "ch-instructions") c.instructions = t.value;
    else return;
    syncButtons();
  }

  function onChange(event) {
    const t = event.target;
    const field = t.getAttribute && t.getAttribute("data-field");
    if (!field || !field.startsWith("ch-")) return;
    const s = model.social.form;
    const c = model.calls.form;
    const e = model.social.edit;
    if (field === "ch-starter") {
      if (t.value && STARTER_TEXT[t.value]) {
        const co = model.social.company.brief;
        s.prompt = STARTER_TEXT[t.value].replace("[company]", s.profileId && co ? co.name : "our company");
      }
      s.nonce = ++seq; // the idea goes into the box, and the list shows "Start from an idea…" again
      render();
      return;
    }
    if (field === "ch-company") {
      s.companyTouched = true;
      s.profileId = t.value ? Number(t.value) : null;
      model.social.company.brief = null;
      render();
      if (s.profileId) loadCompany(s.profileId);
      return;
    }
    if (field === "ch-how") { s.how = t.value === "mine" ? "mine" : "ai"; render(); return; }
    if (field === "ch-polish") { s.polish = t.checked; render(); return; }
    if (field === "ch-picture-kind") { s.pictureKind = ["ai", "mine", "none"].indexOf(t.value) >= 0 ? t.value : "ai"; s.pictureError = null; render(); return; }
    if (field === "ch-picture-file") { choosePicture(t, s, "pictureData", "pictureError"); return; }
    if (field === "ch-edit-picture-file") { choosePicture(t, e, "pictureData", "pictureError"); return; }
    if (field === "ch-edit-time") { e.time = t.value; render(); return; } // the "Approve for the new time" button depends on it
    if (field === "ch-rewrite-kind") { e.kind = t.value; return; }
    if (field === "ch-channel") {
      s.channels = t.checked ? s.channels.concat(t.value).filter((v, i, a) => a.indexOf(v) === i) : s.channels.filter((v) => v !== t.value);
    } else if (field === "ch-script") c.scriptId = t.value;
    else if (field === "ch-business") c.business = t.checked;
    else if (field === "ch-tps") c.tps = t.checked;
    else return;
    syncButtons();
  }

  // Called by growth-studio.js when a tab is shown ("social" or "calls") and when any other tab is shown.
  api.open = function (which) {
    model.open.social = which === "social";
    model.open.calls = which === "calls";
    if (!model.opened) {
      model.opened = true;
      for (const id of ["gsPaneSocial", "gsPaneCalls"]) {
        const pane = byId(id);
        if (!pane) continue;
        pane.addEventListener("click", onClick);
        pane.addEventListener("input", onInput);
        pane.addEventListener("change", onChange);
      }
      loadStatus();
    } else {
      render();
      if (which === "social") loadPosts(false);
      else loadCalls(false);
    }
  };
  // React's file has arrived: draw the panes with it
  root.addEventListener("tf:react-screens", () => { if (model.opened) render(); });
  // The Connections window was closed after a change: ask again now if social or calls is showing, else the next time it is shown
  document.addEventListener("connections:changed", () => {
    if (!model.opened) return;
    if (model.open.social || model.open.calls) loadStatus(); else model.opened = false;
  });
  api.close = function () {
    model.open.social = false;
    model.open.calls = false;
    clearTimeout(pollTimer);
  };
})(typeof window !== "undefined" ? window : globalThis);
