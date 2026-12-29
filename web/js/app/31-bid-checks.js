// The portal a tender's documents live on, from its source or links (fix plan M15: give the user the steps).
const _PORTAL_STEPS = [
  [/procontract|proactis/i, "ProContract", "Sign in at procontract.due-north.com, open the opportunity{ref}, download every file on the Documents tab, then open Messages / Clarifications and save each message (or the Q&A log) as PDF."],
  [/in-?tend/i, "In-Tend", "Sign in to the buyer's In-Tend site, open the tender{ref}, download the Tender Documents, then export the Correspondence / Clarifications."],
  [/delta|delta-esourcing/i, "Delta eSourcing", "Sign in at delta-esourcing.com, open the response{ref}, download the documents, then save the Messages and Clarifications."],
  [/atamis/i, "Atamis", "Register your company on the buyer's Atamis portal (free) and sign in, open the opportunity{ref}, download every document (questions, specification, price schedule, terms), then export the clarification Q&A / messages."],
  [/bravo|jaggaer|bravosolution/i, "Jaggaer / Bravo", "Sign in to the buyer's Jaggaer portal, open the opportunity{ref}, download the attachments and export the Messages."],
];

function bidPortalSteps(row, extraText) {
  // extraText: the portal named in the full notice or in the uploaded documents (a search row's description is
  // shortened, so "Atamis" was missed and no steps were shown).
  const hay = [row && row.source, row && row.source_label, row && row.url, row && row.link, row && row.notice_url,
               row && row.documents_url, row && row.description, row && row.submission_url, row && row.portal,
               extraText].filter(Boolean).join(" ");
  const hit = _PORTAL_STEPS.find(([re]) => re.test(hay));
  if (!hit) return null;
  // The portal's own reference: a DN number written anywhere, or the row's id only when the row is from that
  // portal (a Find a Tender id is not a ProContract reference).
  const dn = hay.match(/\bDN\d{5,7}\b/i);
  const own = hit[0].test(String((row && (row.source || "")) + " " + String((row && row.source_label) || "")));
  const ref = dn ? dn[0].toUpperCase() : (own ? String((row && (row.portal_reference || row.reference || row.resource_id)) || "").trim() : "");
  const refTxt = ref ? ` (reference ${ref})` : "";
  return { portal: hit[1], steps: hit[2].replace("{ref}", refTxt) };
}

// What a full buyer pack usually holds, ticked against the uploaded file names.
const _EXPECTED_DOCS = [
  ["Invitation / instructions (ITT, EOI or RFQ document)", /\bitt\b|invitation|instruction|\beoi\b|expression|\brfq\b|\brfp\b|tender doc|doc(?:ument)?\s*(?:no\.?\s*)?1\b/i],
  // N7: a combined brief / ITT / RFI holds the instructions, questions, specification and fee requirements in one
  // file, so one file name can tick several boxes. A spreadsheet is a price schedule or Q&A, not just a "spec".
  ["Questionnaire or response template", /question|template|response|\bsq\b|method statement|doc(?:ument)?\s*(?:no\.?\s*)?4\b|\bbrief\b|\bitt\b|\brfi\b|\brfq\b|\brfp\b|invitation/i],
  ["Specification / scope", /spec|scope|requirement|brief|heads of terms|terms of reference|\btor\b|volume\s*3|\bitt\b|\brfq\b/i],
  ["Pricing schedule or commercial terms", /pric|cost|commercial|financ|rate card|heads of terms|\bfee|\bbrief\b|\bboq\b|bill of quantit|terms of reference|\btor\b|volume\s*3|\bxlsx?\b/i],
  ["Updates, addenda and clarification answers", /clarif|q\s*&\s*a|q and a|\bq\s*a\b|questions? and answers|\brfi\b|update|addend|message|amend|corrig/i],
];

// A speculative / prior-information / market-engagement notice is not a tender: nothing can be submitted yet. Mirrors
// tender_app/notice_kind.py; the server's answer (fit check, bid plan) wins once it has come back.
const _noticeKindCache = {};
const _PM_CORE = /speculative notice|not a call for competition|pre-?market (?:engagement|consultation)|preliminary market (?:engagement|consultation)/i;
const _PM_EVENT = /market engagement (?:event|exercise)|market (?:briefing|engagement) (?:session|event)|invitation to attend a (?:briefing|market)/i;
const _PM_PIN = /prior information notice|planned procurement notice|\(PIN\)|notice type:?\s*PIN\b/i;
const _PM_LIVE_TYPE = /(?<!without )call for competition|reducing time limits|tender notice|contract notice|award notice|contract award|contract details|\bUK[4-7]\b|\bF0[2367]\b/i;
const _PM_PAST = /(?:was|were|has been|have been|had been)\s+(?:held|carried out|undertaken|completed)|previous(?:ly)?|earlier|last year/i;
const _PM_HARD_LIVE = /submission deadline:\s*\d|tenders? (?:must|should) be (?:submitted|returned)|closing date:\s*\d|deadline for (?:the )?(?:receipt|submission) of tenders?/i;
const _PM_SOFT_LIVE = /invitation to tender|\bITT\b|call for competition(?! is not)/i;
function setNoticeKind(row, kind) {
  try { if (row && kind) _noticeKindCache[rowKey(row)] = kind; } catch (e) { /* the text check still works */ }
}
function isPreMarketNotice(row) {
  if (!row) return false;
  let known = null;
  try { known = _noticeKindCache[rowKey(row)]; } catch (e) { known = null; }
  if (known) return known === "pre_market";
  const head = [row.title, row.procedure, row.notice_type, row.notice_status].filter(Boolean).join(" ").slice(0, 2000);
  const body = String(row.description || "").slice(0, 12000);
  const blob = head + " " + body;
  if (!blob.trim() || _PM_HARD_LIVE.test(blob) || _PM_LIVE_TYPE.test(head)) return false;
  const soft = _PM_SOFT_LIVE.test(blob);
  if (_PM_CORE.test(head) || _PM_PIN.test(head)) return true;
  for (const pat of [_PM_CORE, _PM_EVENT]) {
    const m = pat.exec(body);
    if (m) {
      const near = body.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120);
      if (m.index < 600 && !_PM_PAST.test(near)) return true;
      return !soft && !_PM_PAST.test(near);
    }
  }
  if (_PM_PIN.test(body.slice(0, 400))) return !soft;
  return false;
}
// The banner shown on the tender page when the notice is not open for bids: { compact, emails } (up to 3 registration
// addresses found in the notice). The workspace makes its box (.ws-extra--notice) and draws the insides with React
// (NoticeBanner in frontend/src/screens/Labels.tsx) or noticeBannerInnerHtml().
function preMarketBannerModel(row, compact) {
  const text = [row && row.description, row && row.title].filter(Boolean).join(" ");
  const emails = Array.from(new Set((text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []))).slice(0, 3);
  return { compact: !!compact, emails };
}
function noticeBannerInnerHtml(m) {
  const how = m.emails.length ? ` Register by emailing ${m.emails.map(esc).join(" and ")}.` : "";
  return `<strong>Notice, not open for bids</strong>
    <p class="ws-extra__p">This is a pre-market notice: there are no tender documents and nothing to submit yet.${m.compact ? "" : ` What to do: register for the briefing if you want to attend,${how ? "" : " by the route the notice gives,"} raise your questions there, and watch for the tender itself.`}${m.compact ? "" : how}</p>`;
}
function preMarketBannerHtml(row, compact, view) {
  return `<div class="ws-extra ws-extra--notice" data-notice="pre_market" data-view="${view || ""}">${noticeBannerInnerHtml(preMarketBannerModel(row, compact))}</div>`;
}

// The "Before we write your bid" box (fix plan M15): expected documents, portal steps, deadline, past bids, cost.
function bidPreflight(row, uploads, pastedText, wbTitles, confirmedRecently, costs, closed, publicDocs, fitCheck, roles, extra) {
  const ex = extra || {};
  const facts = ex.facts || {};
  // A file with almost no text is a saved notice or a note, not the buyer's specification or price schedule: its
  // name ticks nothing (pilot: a 2 KB notice text ticked "Specification" and "Pricing schedule").
  const thin = new Set(facts.thin || []);
  // N7: boxes a file covers by its CONTENT (from /api/classify-bid-docs); file names alone still tick them too.
  const byContent = new Set(roles || []);
  // A public document is shown by its file name and ticked against its title and file name together.
  const pub = (publicDocs || []).map(d => String(d.filename || d.title || "").trim()).filter(Boolean);
  const pubMatch = (publicDocs || []).map(d => `${d.title || ""} ${d.filename || ""}`.trim()).filter(Boolean);
  // "EEF_product_team_rfp_-_oct.pdf": underscores and dashes separate words in file names.
  const names = (uploads || []).filter(f => !thin.has(String(f.filename || ""))).map(f => String(f.filename || ""))
    .concat(pubMatch).map(n => n.replace(/[_\-.]+/g, " "));
  const custom = row && row.source === "custom";
  const warnings = [];
  const info = [];
  if (fitCheck && fitCheck.verdict) {
    const fit = fitCheck.fit_score != null ? ` (fit ${fitCheck.fit_score}/100)` : "";
    const gaps = (fitCheck.capability_gaps || []).slice(0, 3);
    // Two sentences of the reasoning are enough here; the full advice is on the draft's card.
    // sentences end at ". " before a capital, not at the point in "£6.5m" (8 Dec re-test: "...and a £6.")
    const brief = (String(fitCheck.summary || "").split(/(?<=[.!?])\s+(?=[A-Z"'(])/).slice(0, 2).join(" ").trim());
    const line = `Fit check from the notice, before any credits: ${fitCheck.verdict}${fit}. ${brief}`
      + (gaps.length ? ` Not shown in your profile: ${gaps.join("; ")}.` : "")
      + " The full check runs again on the documents while drafting.";
    (fitCheck.verdict === "Bid" ? info : warnings).unshift(line);
    if (fitCheck.notice_kind === "pre_market") {
      warnings.unshift("This is a notice, not a tender: there is nothing to submit yet. The only thing it asks is usually to register for a briefing. The draft will be a short registration response, and clarification questions are left for the briefing.");
    }
  } else if (ex.deep && Number.isFinite(Number(ex.deep.score))) {
    // The notice check did not come back, but this tender already has an AI fit check: show that fit line.
    const sc = Number(ex.deep.score);
    const why = String(ex.deep.summary || ex.deep.verdict || ex.deep.reason || "").trim();
    (sc >= 60 ? info : warnings).unshift(`Fit from your AI fit check: ${sc}/100.${why ? " " + why.slice(0, 260) : ""} The full check runs again on the documents while drafting.`);
  }
  (ex.stepsOff || []).forEach(w => warnings.push(w));
  // R1: a heavily weighted financial question needs the bidder's own numbers. Ask before credits are spent.
  const finWeight = Number(facts.financial_question_weight || 0);
  if ((finWeight >= 25 || ex.needsFinancials) && !facts.has_financial_file) {
    warnings.push(`${finWeight >= 25 ? `A question worth about ${finWeight}% of the marks is financial` : "A heavily weighted question is financial"}. Upload your financial model or P&L (.xlsx or .csv) with the buyer documents before you generate: the answer is then built from your figures. Without it, every figure of yours is left as [NEEDS INPUT].`);
  }
  if (pub.length && !(uploads || []).length) {
    info.push(`We found ${pub.length} public document${pub.length === 1 ? "" : "s"} on the notice and will read ${pub.length === 1 ? "it" : "them"}: ${pub.slice(0, 6).join(", ")}${pub.length > 6 ? ", ..." : ""}. Anything behind a portal login (questionnaire, updates, clarification answers) still needs uploading.`);
  } else if (!names.length && !pastedText && !custom) {
    warnings.push("No buyer documents are attached, so this bid would be built from the public notice only. Portals keep the questionnaire, updates and clarification answers behind your supplier login.");
  }
  if (!custom) {
    const lines = _EXPECTED_DOCS.map(([label, re], i) => `${(byContent.has(i) || names.some(n => re.test(n))) ? "✓" : "☐"} ${label}`);
    const missing = lines.filter(l => l.startsWith("☐")).length;
    if (missing) info.push("Buyer documents we expect:\n   " + lines.join("\n   "));
    const portal = bidPortalSteps(row, [fitCheck && fitCheck.portal_hint, facts.portal].filter(Boolean).join(" "));
    if (portal && missing) info.push(`How to get them from ${portal.portal}: ${portal.steps}`);
  } else if (!fitCheck || !fitCheck.verdict) {
    info.push("This is a tender you uploaded or pasted, so there is no notice to check it against. The fit check runs on the documents while drafting.");
  }
  const _newerDl = row && row.newer_deadline_elsewhere && row.newer_deadline_elsewhere.date;
  const dl = String(_newerDl || (row && row.submission_deadline) || "").trim();
  const hasDate = dl && dl !== "—" && !/^(unknown|not stated|n\/a)$/i.test(dl);
  if (closed) {
    // R1: no "The stored deadline (unknown) has passed" when the notice gives no date.
    warnings.push(hasDate
      ? `The stored deadline (${noticeDate(dl)}) has passed. If the buyer extended it, upload the update so the bid uses the new date.`
      : "We could not read a submission deadline for this tender from the notice, so we cannot tell if it is still open. Upload the buyer's documents: the bid takes the deadline from them, and the bid writer's note shows the date it used.");
  } else if (hasDate && !custom) {
    // The zone is known once a draft (or the tender panel) has read the buyer's documents: say it instead of "no time zone".
    const _zone = typeof recalledDeadlineZone === "function" ? recalledDeadlineZone(row) : "";
    info.push(_zone
      ? `Deadline we will use: ${_zone}${_newerDl ? " (the later date published on the buyer's portal)" : ""}. A later date in the documents you upload replaces it.`
      : `Deadline we will use: ${noticeDate(dl)} (${_newerDl ? "the later date published on the buyer's portal" : "from the notice"}, which gives no time zone). A later date in the documents you upload replaces it. The draft shows the deadline with the buyer's time zone and the UK time - check it matches your portal.`);
  }
  const hasClarFile = byContent.has(4) || names.some(n => _EXPECTED_DOCS[4][1].test(n));
  if (!hasClarFile && !confirmedRecently && !custom) {
    warnings.push("Clarification answers: buyers publish clarification answers, updates and deadline changes inside your portal account, where we cannot see them. If there are any, export them (or print to PDF) and add them too.");
  }
  // Release 11: three lines on how this bid will be styled, before any credits are spent.
  {
    const el = id => (typeof document !== "undefined" ? document.getElementById(id) : null);
    const brandOn = el("bidBrandingOn"), anon = el("bidAnonymiseAnswers");
    const brandLine = anon && anon.checked ? "off in answers (the buyer asks for anonymised answers; logo on the cover only)"
      : (brandOn && brandOn.checked && !brandOn.disabled ? "on (your brand kit)" : "off" + (brandOn && brandOn.disabled ? " (no brand kit yet: add one in Company profiles)" : ""));
    const _c5 = el("bidStepCheck5");
    const pastOn = (_c5 ? _c5.checked : Boolean(wbTitles && wbTitles.length)) && (el("bidPastBidsMode")?.value || "auto") !== "off";
    const pastLine = !pastOn ? "off" : (wbTitles && wbTitles.length ? wbTitles.join(", ")
      : ((el("bidPastBidsMode")?.value || "auto") === "auto" ? "TenderFlow will choose the closest bids (won ones count most)" : "none ticked, standard style"));
    // Release 12: "n paragraphs reused, m facts to confirm" from the answer plan, when it has been read.
    const _sd = typeof _lastStyleData !== "undefined" ? _lastStyleData : null;
    const _plan = (_sd && Array.isArray(_sd.plan)) ? _sd.plan : [];
    const _reused = _plan.filter(r => r && r.reusable);
    const _facts = _reused.reduce((n, r) => n + (Number(r.reusable.facts_to_confirm) || 0), 0);
    const reuseLine = !pastOn || !_plan.length ? ""
      : (_reused.length ? `\n   Reused: ${_reused.length} paragraph${_reused.length === 1 ? "" : "s"} (${_reused.map(r => String(r.number)).slice(0, 6).join(", ")}), ${_facts} fact${_facts === 1 ? "" : "s"} to confirm`
        : "\n   Reused: no past answer matches these questions, so only the style is used");
    info.push(`This bid will be written with:\n   Branding: ${brandLine}\n   Past bids: ${pastLine}${reuseLine}${pastOn ? "\n   Reused wording: every old figure, date or name comes back as [CONFIRM: ... - from a past bid]" : ""}`);
  }
  // A custom tender always gets the box: it is the only place the credit cost is confirmed on that route.
  const show = warnings.length > 0 || ((wbTitles || []).length > 0) || (!confirmedRecently && info.length > 0)
    || Boolean(fitCheck && fitCheck.verdict && !confirmedRecently) || (custom && !confirmedRecently);
  const cost = costs && costs.proposal ? costs.proposal : "credits";
  const dlCost = costs && costs.download ? `; each download afterwards uses ${costs.download}` : "";
  // A No-bid verdict or a notice with nothing to submit: say so first and make "Generate" a deliberate choice.
  const noBid = Boolean(fitCheck && fitCheck.verdict === "No-bid");
  const preMarket = Boolean(fitCheck && fitCheck.notice_kind === "pre_market");
  const message = (noBid ? "The fit check advises NOT to bid for this.\n\n" : "") + (fitCheck && fitCheck.replaced ? fitCheck.replaced + "\n\n" : "") + "Before we write your bid:\n\n"
    + [...warnings, ...info].map(w => "• " + w).join("\n\n")
    + (noBid ? `\n\nGenerate anyway? This uses ${cost}${dlCost}, and the advice stays: do not bid unless you add a partner.`
              : `\n\nGenerate now? This uses ${cost}${dlCost}.`);
  // Issue 1.6: the advice with its score (hover for how it was worked out) and the reasons, then the usual notes.
  let html = "";
  const SV = typeof window !== "undefined" ? window.ScoringView : null;
  if (fitCheck && fitCheck.verdict && fitCheck.verdict !== "Bid" && SV) {
    const fitLine = (l) => /^Fit check from the notice/.test(l);
    html = SV.adviceHtml(fitCheck)
      + `<div style="font-weight:700;margin:10px 0 4px">Before we write your bid:</div>`
      + [...warnings, ...info].filter(w => !fitLine(w)).map(w => `<p style="margin:0 0 8px">• ${esc(w).replace(/\n/g, "<br>")}</p>`).join("")
      + `<p style="margin:10px 0 0;font-weight:600">${noBid ? `Generate anyway? This uses ${esc(cost)}${esc(dlCost)}, and the advice stays: do not bid unless you add a partner.` : `Generate now? This uses ${esc(cost)}${esc(dlCost)}.`}</p>`;
  }
  return { show: show || noBid || preMarket, warnings, info, message, html, noBid, preMarket };
}

// Fresh portal details refresh the row, but never with a stand-in or an empty value: when Contracts Finder did not
// answer, the server's stand-in ("Contracts Finder Notice #ocds-...", "UK Contracts Finder public notice #...") replaced
// the real title and description, and the bid was written for the placeholder.
// TF-R4 F3: the server's stand-in titles when a portal did not answer ("Find a Tender Notice #ocds-...").
const STAND_IN_TITLE = /^(?:Find a Tender Notice|Contracts Finder Notice|ProContract Opportunity|Tender) #\S+$/i;
function isStandInTitle(t) {
  return !String(t || "").trim() || STAND_IN_TITLE.test(String(t).trim());
}

// A notice's details for the panel: a stand-in (the portal did not answer) never replaces what the row already has, so the
// panel and Bid response keep "Domestic Heating Service" instead of "Find a Tender Notice #ocds-h6vhtk-07cbb8".
function detailsOverRow(row, data) {
  if (!data || typeof data !== "object") return {};
  const out = { ...data };
  if (data._stub) {
    for (const k of ["title", "description", "procedure", "procurement_type", "detail_url"]) {
      if (row && row[k] && String(row[k]).trim()) delete out[k];
    }
  }
  if (isStandInTitle(out.title) && row && !isStandInTitle(row.title)) delete out.title;
  return out;
}

function mergeFreshTenderDetails(row, fresh) {
  if (!fresh || typeof fresh !== "object" || fresh._stub || fresh.error) return row;
  const out = { ...row };
  for (const [k, v] of Object.entries(fresh)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && (!v.trim() || /^(not available|n\/a|—|-)$/i.test(v.trim()))) continue;
    if (Array.isArray(v) && !v.length) continue;
    out[k] = v;
  }
  return out;
}

// Public documents listed on the notice (fix plan A2). Waits at most 8 s; on any failure the box falls back to
// asking for documents.
async function fetchPublicTenderDocs(row) {
  const source = row && row.source, rid = row && row.resource_id;
  if (!source || !rid) return [];
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 8000) : null;
  try {
    const link = row.detail_url || row.url || row.link || "";
    const qs = link ? `?detail_url=${encodeURIComponent(link)}` : "";
    const res = await fetch(`/api/tender-docs/${encodeURIComponent(source)}/${encodeURIComponent(rid)}${qs}`, ctl ? { signal: ctl.signal } : {});
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data && data.docs) ? data.docs : [];
  } catch (e) {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Bid / no-bid from the notice and profile before credits are spent (fix plan M16). Free, cached for a day per
// tender and profile; any failure or a 25 s wait just leaves it out of the box.
async function fetchBidCheck(row, profileId, text, opts) {
  if (!row || !profileId) return null;
  const body = String(text || "").slice(0, 12000);
  const key = bidCheckKey(row, profileId, text);
  // 11 Dec ("always 38/100"): the server is always asked. It reuses its own answer only while the company's profile,
  // Answer Bank and documents on file are unchanged, so a newly uploaded policy or certificate is counted. The copy kept
  // here is only for when the server cannot answer.
  const saved = lsGet(key, null);
  const fallback = saved && saved.at && Date.now() - saved.at < 24 * 3600 * 1000 && saved.decision ? saved.decision : null;
  fetchBidCheck.lastError = "";
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), (opts && opts.timeoutMs) || 25000) : null;
  try {
    const res = await fetch("/api/bid-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tender: row, profile_id: profileId, ...(body ? { text: body } : {}) }),
      ...(ctl ? { signal: ctl.signal } : {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      fetchBidCheck.lastError = (data && data.error) || (res.status === 429 ? "Too many fit checks this hour. Try again later." : `The server answered ${res.status}.`);
      return fallback;
    }
    if (data && !data.decision) fetchBidCheck.lastError = data.note || "The check gave no result.";
    if (data && data.decision) {
      lsSet(key, { at: Date.now(), decision: data.decision });
      // the Summary shows the newest check too, not one from before the documents changed
      if (body) lsSet(bidCheckKey(row, profileId, ""), { at: Date.now(), decision: data.decision });
      setNoticeKind(row, data.decision.notice_kind);
      const d = data.decision;   // the newest AI check is the score every page shows (S1)
      if (d.fit_score != null && typeof saveAiFit === "function") {
        saveAiFit(rowKey(row), profileId, { basis: "bid", score: Number(d.fit_score), band: fitBandFor(Number(d.fit_score)), reasons: [], gaps: (d.capability_gaps || []).slice(0, 6), suggestions: [], summary: d.summary || "" });
        const kept = aiFitStore()[`${profileId}|${rowKey(row)}`];
        d.replaced = fitReplacedText(Number(d.fit_score), kept && kept.was);
      }
    }
    return (data && data.decision) || null;
  } catch (e) {
    fetchBidCheck.lastError = e && e.name === "AbortError" ? "The check took too long." : "The server could not be reached.";
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Before a tab spends credits (clarification analysis, AI briefing): if the free fit check says No-bid, ask first.
// Any failure, no profile or no verdict just lets the action go ahead; it never blocks on its own error.
async function confirmFitBeforeSpend(row, what, profileId) {
  try {
    // Batch C5: the company shown on the screen (the bidding company), not the search profile
    const pid = String(profileId != null ? profileId
      : ((typeof getActiveProfile === "function" && getActiveProfile()?.id) || $("bidCompanyProfileSelect")?.value || ""));
    if (!row || !pid) return true;
    const fit = await fetchBidCheck(row, pid, "");
    if (!fit || fit.verdict !== "No-bid") return true;
    const score = fit.fit_score != null ? ` (fit ${fit.fit_score}/100)` : "";
    const brief = (String(fit.summary || "").match(/[^.!?]+[.!?]+/g) || [String(fit.summary || "")]).slice(0, 2).join("").trim();
    const note = fit.notice_kind === "pre_market" ? " This is also a notice, not a tender: nothing can be submitted yet." : "";
    const who = (state.companyProfiles || []).find(p => String(p.id) === pid)?.name;
    const msg = "The fit check" + (who ? ` for ${who}` : "") + " advises NOT to bid" + score + ". " + brief + note + "\n\n" + what + " uses credits. Run it anyway?";
    const html = window.ScoringView
      ? window.ScoringView.adviceHtml(fit) + (who ? `<p style="margin:6px 0 0;font-size:12px;color:#475569">Checked for ${esc(who)}.</p>` : "")
        + (note ? `<p style="margin:6px 0 0">${esc(note.trim())}</p>` : "") + `<p style="margin:10px 0 0;font-weight:600">${esc(what)} uses credits. Run it anyway?</p>`
      : "";
    return window.showConfirm
      ? await window.showConfirm(msg, "Advice: do not bid", { okText: "Run anyway", cancelText: "Don't run", danger: true, html })
      : window.confirm(msg);
  } catch (e) {
    return true;
  }
}

// N7: which expected documents the uploaded files cover, judged by their content. Any failure just means "by name only".
async function classifyBidUploads(uploads) {
  return (await classifyBidUploadsFull(uploads)).roles;
}

// The same call, with what else the files show: a heavily weighted financial question, whether a financial file is
// attached, files too short to be a buyer document, the portal they name and an excerpt for a custom tender's fit check.
// v5 N8: files the server already keeps for this tender go by name only (it reads them there), and the answer for the
// same files is remembered for the visit, so a second Generate does not wait again.
const _classifyMemo = new Map();
async function classifyBidUploadsFull(uploads) {
  const files = (uploads || []).filter(f => f && f.content).slice(0, 12);
  if (!files.length) return { roles: [], facts: {} };
  const key = _bidRow ? rowKey(_bidRow) : "";
  const stored = key && state._bidUploadsStored && state._bidUploadsStored.key === key ? state._bidUploadsStored.map : null;
  const sig = key + "|" + files.map(f => `${f.filename}:${String(f.content).length}`).join("|");
  if (_classifyMemo.has(sig)) return _classifyMemo.get(sig);
  try {
    const res = await fetch("/api/classify-bid-docs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tender_key: key,
        files: files.map(f => (stored && stored.get(f.filename) === String(f.content).length
          ? { filename: f.filename } : { filename: f.filename, content: f.content })),
      }),
    });
    if (!res.ok) return { roles: [], facts: {} };
    const data = await res.json();
    const list = (data && data.files) || [];
    const out = {
      roles: [].concat(...list.map(f => f.roles || [])),
      facts: {
        financial_question_weight: data.financial_question_weight || 0,
        has_financial_file: Boolean(data.has_financial_file),
        thin: list.filter(f => f.thin).map(f => String(f.filename || "")),
        portal: data.portal || "",
        excerpt: data.excerpt || "",
        weighting: data.weighting || "",
      },
    };
    if (_classifyMemo.size > 20) _classifyMemo.clear();
    _classifyMemo.set(sig, out);
    return out;
  } catch (e) {
    return { roles: [], facts: {} };
  }
}

// N5: the notice carries no time zone, but the buyer's documents do. After a draft is made, the deadline with its zone
// (and UK time) is remembered per tender and shown in the details panel.
// Colchester review 2.1: one tender deadline. A custom tender's runs return the date the documents give
// ({value: "2026-12-18 12:00", source: "documents", form}); it replaces the form's date on every open copy of the row,
// the Pipeline card and the page header, so no view shows another date.
// A date typed on the form ("2026-12-15") as the user typed it: no "23:59" the user never entered
function enteredDate(v) {
  const t = String(v || "").trim();
  // round 2: the form keeps "2026-12-15 23:59" for a date typed without a time; 23:59 is not what the user entered
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]23:59(?::\d{2})?)?$/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return typeof noticeDate === "function" ? noticeDate(t) : t;
}
// v5 D3: is the date in use (from the documents) on another day than the one entered? The same day at another time is not
// a clash: a date entered without a time is kept as 23:59, and the documents give the hour (local re-test 8.4).
function deadlineOtherDay(entered, inUse) {
  const day = (v) => {
    const t = String(v || "").trim();
    const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = typeof parseDate === "function" ? parseDate(t) : null;
    return d && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : t;
  };
  return !!entered && day(entered) !== day(inUse);
}
function applyKeptDeadline(row, dl) {
  if (!row || !dl || !dl.value || !["documents", "form", "user"].includes(dl.source)) return;
  const key = rowKey(row);
  // the date the user chose ("Use 30 Jan 2027", "Change deadline") is not replaced by a reading kept in an older saved
  // Summary or analysis (local re-test 8.3)
  const item0 = state.pipeline && state.pipeline[key];
  if (dl.source !== "user" && (row.deadline_source === "user" || (item0 && item0.deadline_source === "user"))) return;
  const set = r => {
    if (!r || rowKey(r) !== key) return;
    r.submission_deadline = dl.value;
    if (dl.source === "documents") { r.deadline_source = "documents"; if (dl.form) r.form_deadline = dl.form; }
    else if (dl.source === "user") { r.deadline_source = "user"; delete r.form_deadline; }  // "Change deadline" (T6): kept over later runs
    else { delete r.deadline_source; delete r.form_deadline; }
  };
  set(row);
  [window._detailRow, typeof _analyseRow !== "undefined" ? _analyseRow : null, typeof _bidRow !== "undefined" ? _bidRow : null,
   window._deepPageRow, typeof _deepRow !== "undefined" ? _deepRow : null].forEach(set);
  const item = state.pipeline && state.pipeline[key];
  if (item) {
    // the Pipeline card says where its date came from (v5 D3)
    const src = dl.source === "documents" ? "documents" : dl.source === "user" ? "user" : "";
    const form = dl.source === "documents" ? (dl.form || item.form_deadline || "") : "";
    if (item.submission_deadline !== dl.value || (item.deadline_source || "") !== src || (item.form_deadline || "") !== form) {
      item.submission_deadline = dl.value;
      if (src) item.deadline_source = src; else delete item.deadline_source;
      if (form) item.form_deadline = form; else delete item.form_deadline;
      if (typeof renderPipelineBoard === "function") renderPipelineBoard();
    }
  }
  if (window._detailRow && rowKey(window._detailRow) === key) refreshDetailsHero(window._detailRow);
  if ($("modalTitle")) $("modalTitle").textContent = $("modalTitle").textContent; // redraws the page header
}
function rememberDeadlineZone(row, proposal) {
  if (proposal && proposal.tender_deadline) applyKeptDeadline(row, proposal.tender_deadline);
  try {
    // a draft's own reading of the deadline is not remembered when the documents' kept date is another day
    const kept = proposal && proposal.tender_deadline && proposal.tender_deadline.source === "documents" ? String(proposal.tender_deadline.value || "") : "";
    const shownDay = proposal && /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(proposal.deadline_display || ""));
    if (kept && shownDay && kept.slice(0, 10) !== `${shownDay[3]}-${shownDay[2]}-${shownDay[1]}`) {
      lsSet("tf_deadline_zone_" + String(rowKey(row)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 100), "");
      return;
    }
    if (row && proposal && proposal.deadline_display) lsSet("tf_deadline_zone_" + String(rowKey(row)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 100), proposal.deadline_display);
  } catch (e) { /* optional */ }
}
function recalledDeadlineZone(row) {
  try { return lsGet("tf_deadline_zone_" + String(rowKey(row)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 100), "") || ""; } catch (e) { return ""; }
}

// N3: technical offer (no prices) and commercial offer (the buyer's price schedule) as separate files in one zip.
async function downloadSubmissionPack() {
  if (!_bidRow || !_lastProposal?.bid_response) return;
  const btn = $("btnDownloadSubmissionPack");
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "Building pack..."; }
  try {
    const r = _lastProposal.bid_response;
    const title = _bidRow.title || "Tender";
    const res = await fetch("/api/download-submission-pack", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...brandExportFields(),
        title, authority: _lastProposal.buyer_name || _bidRow.contracting_authority || "",
        company_name: _lastProposal.bid_company || _lastProposal.company || _bidRow.company || "",
        price_schedules: _lastProposal.price_schedules || [],
        ...bidPricesPayload(),
        buyer_workbooks: _lastProposal.buyer_workbooks || [],
        buyer_templates: _lastProposal.buyer_templates || [],
        terms: { payment_terms: _lastProposal.dissection?.payment_terms || "", excluded_suppliers_or_products: _lastProposal.dissection?.excluded_suppliers_or_products || [] },
        dissection_rulings: {
          clarification_rulings: _lastProposal.dissection?.clarification_rulings || [],
          published_clarifications: _lastProposal.dissection?.published_clarifications || []
        },
        bid_response: {
          cover_letter: { content: applyPlaceholders(r.cover_letter?.content || "") },
          itt_question_responses: (r.itt_question_responses || []).map(q => ({ question_number: q.question_number || "", response: applyPlaceholders(q.response || "") })),
          ...Object.fromEntries(["executive_summary", "understanding_of_requirements", "technical_methodology", "relevant_experience",
            "team_and_personnel", "quality_and_compliance", "social_value", "declarations"].map(k => [k, { content: applyPlaceholders(r[k]?.content || "") }]))
        }
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error((err && err.error) || `HTTP ${res.status}`);
    }
    refreshCredits();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${title.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_submission_pack.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    showToastError("Failed to download the submission pack: " + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// "Add documents first" opens the upload step instead of just closing the box (fix plan M15).
function openBidUploadStep() {
  const card = document.getElementById("bidStepCard4");
  if (!card) return;
  if (card.classList.contains("is-collapsed") && typeof window.toggleBidStep === "function") window.toggleBidStep(4);
  card.scrollIntoView({ behavior: "smooth", block: "center" });
}

// M8: the financial answer comes with a spreadsheet model; outcomes come from its formulas, not from the draft.
const _FIN_Q_RE = /financ|business plan|budget|income|cost|cash ?flow|viab|sustainab|pric|revenue|profit/i;
function hasFinancialQuestion(r) {
  return ((r && r.itt_question_responses) || []).some(q => _FIN_Q_RE.test(String((q && q.question_text) || "")));
}

async function downloadFinancialModel() {
  const btn = $("btnDownloadFinancialModel");
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "Building model..."; }
  try {
    const res = await fetch("/api/download-financial-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: (_bidRow && _bidRow.title) || "Tender",
        company_name: (_lastProposal && (_lastProposal.bid_company || _lastProposal.company)) || "",
        bid_response: (_lastProposal && _lastProposal.bid_response) || {},
        dissection: (_lastProposal && _lastProposal.dissection) || {},
      }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = String((_bidRow && _bidRow.title) || "tender").replace(/[^A-Za-z0-9]+/g, "_").slice(0, 50) + "_financial_model.xlsx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    await showAlert("The financial model could not be built: " + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// No capitals for names (spec section 6, rule 9): "SIR ROGER MANWOOD'S SCHOOL" -> "Sir Roger Manwood's School".
// Text already in mixed case is left alone; known acronyms stay in capitals.
const _KEEP_UPPER = new Set(["NHS", "UK", "DC", "CC", "BC", "MBC", "CIC", "PLC", "LLP", "ICB", "PSDS", "ASHP", "HVAC", "CDM", "ITT",
  "ICT", "IT", "EV", "LED", "PV", "II", "III", "IV", "NEC", "JCT", "CCS", "TFL", "MOD", "DWP", "HMRC"]);
function tidyName(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length < 4 || letters.replace(/[^A-Z]/g, "").length / letters.length < 0.8) return t;
  const small = new Set(["and", "of", "the", "for", "in", "on", "at", "to"]);
  return t.split(" ").map((w, i) => {
    const core = w.replace(/[^A-Za-z]/g, "").toUpperCase();
    if (_KEEP_UPPER.has(core) || /^[A-Z]*\d[\dA-Z/-]*$/.test(w)) return w;
    if (core === "LTD") return w.replace("LTD", "Ltd");
    const low = w.toLowerCase();
    if (i && small.has(low)) return low;
    return low.replace(/^([^a-z]*)([a-z])/, (m, a, b) => a + b.toUpperCase());
  }).join(" ");
}

// Batch C5: the clarification run says what it costs, and a failed run says plainly that nothing was charged.
// N8 (9 Dec evening): Thanet's Re-run said 6 credits and took 3, the price of a run on the notice alone. The button now
// says what the run will be charged: a re-run of a notice-only result costs the notice price; a first run gives both.
function analyseRunLabel(rerun) {
  const full = creditCostText("analyse"), notice = creditCostText("analyse_notice");
  const last = state.lastAnalysis;
  const noticeOnly = rerun && last && last.notice_only && !(state.uploadedFiles || []).length;
  let cost = noticeOnly && notice ? notice : full;
  if (!rerun && notice && notice !== full) cost = `${full}; ${notice.replace(/ credits?$/, "")} if notice only`;
  return (rerun ? "🔄 Re-run Clarification Analysis" : "🔍 Run Clarification Analysis") + (cost ? ` (${cost})` : "");
}

function analyseCostTitle() {
  const full = creditCostText("analyse"), notice = creditCostText("analyse_notice");
  if (!full) return "";
  return `${full}` + (notice && notice !== full ? `; ${notice} if only the notice can be read` : "")
    + ". Not charged if the run fails, or when an earlier run of the same tender is shown again.";
}

// Colchester review 6.1: every button that spends credits says how many, whatever text it is given later
// (the Summary and Bid response buttons are relabelled in many places: "Generating…", "Re-run Summary" ...).
const COSTED_BUTTONS = { btnSummary: "summary", btnReRunSummary: "summary", btnRunBidAssistant: "proposal", btnReRunBidAssistant: "proposal" };
// "Generate bid – 10 credits" (S8); the text alone while the prices are not known
function withCost(text, kind) {
  const cost = creditCostText(kind);
  return cost ? `${text} – ${cost}` : text;
}
function labelCostedButton(b) {
  const cost = creditCostText(COSTED_BUTTONS[b.id]);
  const text = b.textContent || "";
  if (!cost || /credit|\(free\)/.test(text) || /Generating|Checking|…|\.\.\./.test(text) || !text.trim()) return;
  // N10 (9 Dec evening): each Word or PDF download of the bid costs extra: said in the button's tip and in the dialog
  const dl = COSTED_BUTTONS[b.id] === "proposal" ? creditCostText("download").replace(/ credits?$/, "") : "";
  b.textContent = withCost(text.trim(), COSTED_BUTTONS[b.id]);
  b.title = `Uses ${cost}${dl ? `, and ${creditCostText("download")} for each Word or PDF download` : ""}. Not charged if the run fails, or when a saved result is shown again.`;
}
function watchCostedButtons() {
  Object.keys(COSTED_BUTTONS).forEach(id => {
    const b = $(id);
    if (!b) return;
    labelCostedButton(b);
    if (b.dataset.costWatch) return;
    b.dataset.costWatch = "1";
    new MutationObserver(() => labelCostedButton(b)).observe(b, { childList: true, characterData: true, subtree: true });
  });
}

function refreshAnalyseButtons() {
  try { watchCostedButtons(); } catch (e) { /* labels only */ }
  const run = $("btnRunAnalysis"), re = $("btnReRunAnalysis");
  if (run && !run.disabled) run.textContent = analyseRunLabel();
  if (re && !re.disabled && /Re-run (Clarification )?Analysis/.test(re.textContent)) re.textContent = analyseRunLabel(true);
  [run, re].forEach(b => { if (b) b.title = analyseCostTitle(); });
}

function analyseError(data, status) {
  const d = data || {};
  if (d.code === "INSUFFICIENT_CREDITS") {
    return Object.assign(new Error(`This analysis needs ${d.required} credits and you have ${d.balance}.`),
      { hint: "Top up under Billing & credits, then run it again. No credits were used.", kind: "credits" });
  }
  if (status === 403 && d.code === "ROLE_FORBIDDEN") {
    return Object.assign(new Error("Your role can view analyses but not run them."), { hint: "Ask an admin of your team to run it, or to change your role.", kind: "role" });
  }
  return Object.assign(new Error(d.error || "The analysis couldn't finish. No credits were used."), { hint: d.hint || "", kind: "failed" });
}

function analyseErrorModel(task) {
  let msg = String(task.error || "");
  let hint = String(task.errorHint || "");
  // a network failure or an old server's raw error: still plain English
  if (!task.errorKind) {
    const offline = /Failed to fetch|NetworkError|Load failed/i.test(msg);
    hint = offline ? "The connection to TenderFlow was lost. Check your connection and try again; a run that finished is in History."
      : "Please try again; if it keeps happening, tell us the tender's name.";
    msg = offline ? "The analysis couldn't finish." : "The analysis couldn't finish. No credits were used.";
  }
  return { msg, hint };
}
function analyseErrorHtml(task) {
  const { msg, hint } = analyseErrorModel(task);
  return `<p style="color:#b91c1c;margin:0 0 6px 0;font-weight:600;font-size:14px;line-height:1.5;">${esc(msg)}</p>
    ${hint ? `<p style="color:#7f1d1d;margin:0 0 12px 0;font-size:13px;line-height:1.5;">${esc(hint)}</p>` : ""}`;
}
// The red box of a failed analysis: { msg, hint, retry, kept }. retry adds "Retry Analysis" (#btnRetryAnalysis, whose
// listener the caller adds); kept says the last good result is shown below. React draws it in the built app
// (AnalyseFailure in src/screens/WsStates.tsx).
function analyseFailureHtml(v) {
  return `<div style="background:#fef2f2;border:1px solid #fca5a5;padding:16px;border-radius:8px;margin-top:10px;">`
    + `<p style="color:#b91c1c;margin:0 0 6px 0;font-weight:600;font-size:14px;line-height:1.5;">${esc(v.msg)}</p>`
    + (v.hint ? `<p style="color:#7f1d1d;margin:0 0 12px 0;font-size:13px;line-height:1.5;">${esc(v.hint)}</p>` : "")
    + (v.retry ? `<button id="btnRetryAnalysis" class="btn btn--primary" style="display:inline-flex;align-items:center;gap:6px;font-size:13px;padding:6px 14px;">🔄 Retry Analysis</button>` : "")
    + (v.kept ? `<p style="margin:8px 0 0;font-size:13px;color:#7f1d1d;">Your last result is kept below.</p>` : "")
    + `</div>`;
}
function drawAnalyseFailure(el, v) {
  if (!el) return;
  if (!window.TFDraw || !window.TFDraw("analyseFailure", el, v)) el.innerHTML = analyseFailureHtml(v);
}

// Every bid download is charged (fix plan R6: 521 -> 518 with no warning), so each button says what it costs.
function creditCostText(kind) {
  const n = Number(((state.creditCosts || {})[kind]));
  return Number.isFinite(n) && n > 0 ? `${n} credit${n === 1 ? "" : "s"}` : "";
}

function labelChargedDownloads() {
  const cost = creditCostText("download");
  if (!cost) return;
  ["btnDownloadCoveringLetter", "btnDownloadFullProposal", "btnDownloadDraftBoth", "btnDownloadFullProposalHeader", "btnDownloadProposalPdf", "btnFinalExport", "btnDownloadSubmissionPack", "btnDownloadFullProposalS1",
   "btnDownloadFullProposalS2", "btnDownloadFullProposalS4", "btnDownloadDissection", "btnDownloadChecklist",
   "btnDownloadClarifications"].forEach(id => {
    const b = $(id);
    if (!b || b.dataset.costLabelled) return;
    b.dataset.costLabelled = "1";
    b.textContent = `${b.textContent.trim()} · ${cost}`;
    b.title = `Each download uses ${cost}.`;
  });
}

// Release 11: text reused from a past bid sits in a dashed box, and each [CONFIRM: value - from a past bid] fact can be
// clicked to confirm it. Confirming writes the value back into the draft, saves it and updates the readiness score.
const _PAST_FACT = /^\[CONFIRM:\s*(.+?)\s*-\s*from a past bid\]$/i;
// With a root (the preview page), the box ends with a source line, as in the prototype. Returns how many facts were found.
function markReusedParagraphs(root, source) {
  const body = root || $("bidModalBody");
  if (!body) return 0;
  let n = 0;
  body.querySelectorAll(".placeholder-highlight").forEach(sp => {
    if (!_PAST_FACT.test((sp.textContent || "").trim())) return;
    n++;
    sp.classList.add("past-fact");
    sp.setAttribute("role", "button");
    sp.tabIndex = 0;
    sp.title = "From a past bid. Click to confirm it is right for this bid.";
    const block = sp.closest("p, li, td") || sp.parentElement;
    if (!block || block === body) return;
    if (root) {
      // the page shows the short tag, as the prototype does; the full tag is kept for the click
      const full = (sp.textContent || "").trim();
      sp.dataset.tag = full;
      sp.textContent = `[CONFIRM: ${_PAST_FACT.exec(full)[1]}]`;
      if (block.classList.contains("bid-reuse")) return;
      block.classList.add("bid-reuse");
      const src = document.createElement("span");
      src.className = "bid-reuse__src";
      src.style.display = "block";
      src.textContent = (source || "Reused from a past bid.") + " Click each highlighted fact to confirm it.";
      block.appendChild(src);
      return;
    }
    if (!block.classList.contains("reused-para")) {
      block.classList.add("reused-para");
      if (!block.querySelector(":scope > .reused-para__label")) {
        const lab = document.createElement("div");
        lab.className = "reused-para__label";
        lab.textContent = "Reused from a past bid: check each highlighted fact";
        block.prepend(lab);
      }
    }
  });
  return n;
}
function confirmPastFact(tag) {
  const m = _PAST_FACT.exec(String(tag || "").trim());
  const r = _lastProposal && _lastProposal.bid_response;
  if (!m || !r) return 0;
  let n = 0;
  const swap = t => (typeof t === "string" && t.includes(tag)) ? (n++, t.split(tag).join(m[1])) : t;
  Object.keys(r).forEach(k => { if (r[k] && typeof r[k] === "object" && typeof r[k].content === "string") r[k].content = swap(r[k].content); });
  (r.itt_question_responses || []).forEach(q => { if (q) q.response = swap(q.response); });
  return n;
}
document.addEventListener("click", async (e) => {
  const sp = e.target && e.target.closest ? e.target.closest("#bidModalBody .past-fact, #bidPreviewBody .past-fact") : null;
  if (!sp) return;
  const tag = sp.dataset.tag || (sp.textContent || "").trim();
  if (!confirmPastFact(tag)) return;
  showBidResult(_lastProposal, _bidRow);
  try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (err) { /* kept on screen */ }
  if ($("bidReadinessCard")?.open) loadReadiness(false);
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const sp = e.target && e.target.closest ? e.target.closest("#bidModal .past-fact") : null;
  if (sp) { e.preventDefault(); sp.click(); }
});

// Release 12: "Your prices". Chemonics' commercial section had 60 "[NEEDS INPUT: unit price]" rows and nowhere to give a
// price. TenderFlow never invents one: the bidder types their unit prices (or pastes "item: price" lines) and the draft's
// price table, its line totals and the commercial workbook are filled from them. Free; kept per bid.
function _pricesKey(row) { try { return "tf_prices_" + String(rowKey(row || _bidRow)).replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 120); } catch (e) { return ""; } }
function loadBidPrices(row) {
  try { const v = JSON.parse(localStorage.getItem(_pricesKey(row)) || "null"); return v && typeof v === "object" ? v : { prices: {}, text: "" }; }
  catch (e) { return { prices: {}, text: "" }; }
}
function saveBidPrices(v, fromServer) {
  try { localStorage.setItem(_pricesKey(), JSON.stringify(v)); } catch (e) { /* private window */ }
  if (!fromServer) pushBidUiState({ prices: v });
}
function bidPricesPayload(row) { const v = loadBidPrices(row); return { prices: v.prices || {}, price_text: v.text || "" }; }
const _PRICE_COL_RE = /unit\s*price|price|rate|total|amount/i;
const _QTY_COL_RE = /\b(qty|quantity|units?)\b/i;
// The "Your prices" card: { blocks: [{ sheet, rows: [{ label, qty, key, value }] }], text } from the buyer's price
// schedules (at most 3, 30 lines each) and the prices saved for this bid. React draws it in the built app (BidPrices in
// Labels.tsx); renderBidPricesCard() wires the button after each draw, and applyBidPrices() reads the boxes.
function bidPricesModel(sch, saved) {
  return {
    blocks: sch.map((s, si) => {
      const header = (s.header || []).map(String);
      const q = header.findIndex(h => _QTY_COL_RE.test(h));
      const labelCols = header.map((h, i) => i).filter(i => !_PRICE_COL_RE.test(header[i])).slice(0, 3).filter(i => i !== q);
      const rows = (s.rows || []).map((r, ri) => [r, ri]).filter(([r]) => (r || []).some(c => String(c || "").trim())).slice(0, 30);
      return {
        sheet: String(s.sheet || "Price schedule"),
        rows: rows.map(([r, ri]) => {
          const label = labelCols.map(i => String(r[i] || "").trim()).filter(Boolean).join(" - ");
          const k = `${si}:${ri}`;
          return { label: label || "Line " + (ri + 1), aria: label || "line " + (ri + 1), qty: q >= 0 ? String(r[q] || "") : "", key: k,
            value: String(saved.prices && saved.prices[k] != null ? saved.prices[k] : "") };
        }),
      };
    }),
    text: String(saved.text || ""),
  };
}

function bidPricesHtml(m) {
  const blocks = m.blocks.map((b) => {
    const body = b.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${esc(r.qty)}</td>
        <td><input type="text" inputmode="decimal" class="bid-price-in" data-k="${esc(r.key)}" value="${esc(r.value)}" placeholder="0.00" aria-label="Unit price for ${esc(r.aria)}" /></td></tr>`).join("");
    return `<div class="bid-step-meta" style="margin-top:8px;font-weight:600;">${esc(b.sheet)}</div>
      <div class="bid-tblwrap"><table class="bid-plan bid-prices"><thead><tr><th>Line item</th><th>Qty</th><th>Your unit price (GBP)</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }).join("");
  return `<div style="font-weight:700;">Your prices</div>
    <div class="bid-step-meta">The buyer's price schedule is in this draft with every unit price left for you. Type your prices, or paste lines such as "Laptop 14in: 650", then put them in the draft. TenderFlow never makes up a price. Free, and kept for this bid.</div>
    ${blocks}
    <textarea id="bidPriceText" rows="3" style="width:100%;box-sizing:border-box;margin-top:8px;font:inherit;font-size:13px;" placeholder="Or paste: item name: price (one per line)">${esc(m.text)}</textarea>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px;">
      <button type="button" id="btnApplyBidPrices" class="btn btn--small">Put prices in the draft</button>
      <span id="bidPricesStatus" class="bid-step-meta" role="status"></span></div>`;
}

function renderBidPricesCard() {
  const old = $("bidPricesCard");
  const sch = (_lastProposal && Array.isArray(_lastProposal.price_schedules)) ? _lastProposal.price_schedules.slice(0, 3) : [];
  if (!sch.length || !$("bidModalBody")) { if (old) old.remove(); return; }
  const m = bidPricesModel(sch, loadBidPrices());
  let card = old;
  if (!card) {
    card = document.createElement("div");
    card.id = "bidPricesCard";
    card.className = "bid-step-card bid-prices-card";
    card.style.cssText = "padding:14px 16px;margin:12px 0;";
    const anchor = $("bidReadinessCard");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
    else $("bidModalBody").appendChild(card);
  }
  if (!window.TFDraw || !window.TFDraw("bidPrices", card, m)) card.innerHTML = bidPricesHtml(m);
  $("btnApplyBidPrices")?.addEventListener("click", applyBidPrices);
}
// Team suppliers phase 4 (22 Dec 2026), "Use in bid": the quotes the team chose in Team › Suppliers › Quote requests on
// requests linked to this tender. "Add to draft" puts the supplier's price (and any priced lines) at the end of Pricing
// notes and names them in Team and personnel, then saves the draft as "Put prices in the draft" does. The words come from
// the server (team_rfq.bid_texts), from the chosen quote only. Nothing is sent to anyone.
let _supQuotes = { key: "", at: 0, data: null };
function bidHasText(content, text) { return Boolean(text) && String(content || "").indexOf(text) >= 0; }
function addSupplierQuoteToBid(r, texts) {
  if (!r || !texts || !texts.pricing) return false;
  const join = (old, add) => (String(old || "").trim() ? String(old).replace(/\s+$/, "") + "\n\n" : "") + add;
  let changed = false;
  if (!bidHasText(r.pricing_notes?.content, texts.mark)) {
    r.pricing_notes = Object.assign({}, r.pricing_notes || {}, { content: join(r.pricing_notes?.content, texts.pricing) });
    changed = true;
  }
  if (texts.team && !bidHasText(r.team_and_personnel?.content, texts.team)) {
    r.team_and_personnel = Object.assign({}, r.team_and_personnel || {}, { content: join(r.team_and_personnel?.content, texts.team) });
    changed = true;
  }
  return changed;
}
function bidSupplierQuotesHtml(d, r) {
  const chosen = (d.chosen || []).map((c, i) => {
    const inDraft = bidHasText(r?.pricing_notes?.content, c.texts?.mark);
    return `<li style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--line,#eef2f7);">
      <span style="flex:1 1 260px;"><b>${esc(c.supplier)}</b> ${esc(c.total_text)} ${esc(c.vat_label || "")}
        <span class="bid-step-meta" style="display:block;">${esc(c.title)}${c.lead_time ? " · lead time " + esc(c.lead_time) : ""}</span></span>
      ${inDraft ? '<span class="bid-step-meta" style="color:#166534;">✓ In the draft</span>'
        : `<button type="button" class="btn btn--small" data-supq="${i}">Add to draft</button>`}</li>`;
  }).join("");
  const open = (d.open || []).map(o => `<li class="bid-step-meta">${esc(o.title)}: ${esc(o.status_label)}${o.deadline ? ", replies due " + esc(o.deadline) : ""}</li>`).join("");
  return `<div style="font-weight:700;">Supplier quotes</div>
    <div class="bid-step-meta">Prices your team chose in Team › Suppliers › Quote requests for this tender. "Add to draft" puts the price in Pricing notes and names the supplier in Team and personnel. Nothing is sent to anyone.</div>
    ${chosen ? `<ul style="list-style:none;margin:6px 0 0;padding:0;">${chosen}</ul>` : '<div class="bid-step-meta" style="margin-top:6px;">No quote is chosen yet.</div>'}
    ${open ? `<div class="bid-step-meta" style="margin-top:8px;font-weight:600;">Still waiting for quotes</div><ul style="margin:2px 0 0;padding-left:18px;">${open}</ul>` : ""}
    <span id="bidSupQStatus" class="bid-step-meta" role="status"></span>`;
}
async function renderBidSupplierQuotesCard(force) {
  const key = _bidRow ? rowKey(_bidRow) : "";
  const old = $("bidSupQCard");
  if (!key || !$("bidModalBody") || !(_lastProposal && _lastProposal.bid_response)) { if (old) old.remove(); return; }
  if (force || _supQuotes.key !== key || Date.now() - _supQuotes.at > 30000) {
    try {
      // the title lets a tender of one's own opened from History (no id, so a key made from its title) find its requests
      const res = await fetch("/api/bid-supplier-quotes?tender_key=" + encodeURIComponent(key) + "&title=" + encodeURIComponent(_bidRow.title || ""));
      const d = await res.json().catch(() => ({}));
      _supQuotes = { key, at: Date.now(), data: res.ok && d.ok ? d : null };
    } catch (e) { _supQuotes = { key, at: Date.now(), data: null }; }
    if (!_bidRow || rowKey(_bidRow) !== key) return;   // another tender opened meanwhile
  }
  const d = _supQuotes.data;
  const card0 = $("bidSupQCard");
  if (!d || (!(d.chosen || []).length && !(d.open || []).length)) { if (card0) card0.remove(); return; }
  let card = card0;
  if (!card) {
    card = document.createElement("div");
    card.id = "bidSupQCard";
    card.className = "bid-step-card";
    card.style.cssText = "padding:14px 16px;margin:12px 0;";
    const anchor = $("bidPricesCard") || $("bidReadinessCard");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
    else $("bidModalBody").appendChild(card);
  }
  card.innerHTML = bidSupplierQuotesHtml(d, _lastProposal.bid_response);
  card.querySelectorAll("[data-supq]").forEach(btn => btn.addEventListener("click", () => useSupplierQuote(d.chosen[+btn.dataset.supq], d.can_record)));
}
async function useSupplierQuote(item, canRecord) {
  const r = _lastProposal && _lastProposal.bid_response;
  if (!r || !item) return;
  if (!addSupplierQuoteToBid(r, item.texts)) { const st = $("bidSupQStatus"); if (st) st.textContent = "That price is already in the draft."; return; }
  try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (e) { /* kept on screen */ }
  try {
    await fetch(`/api/team/rfqs/${encodeURIComponent(item.rfq_id)}/used-in-bid`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  } catch (e) { /* the note on the request is a nicety */ }
  showBidResult(_lastProposal, _bidRow);
  const st = $("bidSupQStatus");
  if (st) st.textContent = `${item.supplier}'s price is in Pricing notes, and they are named in Team and personnel. Check the wording before you submit.`;
}

// Release 13: "Things to confirm". Every [NEEDS INPUT], [CONFIRM] and other bracketed gap in the draft, in one list. Each row
// has a box to type (or correct) the value, a button that puts it in the draft, and a button that jumps to it. Resolved
// items drop off the list, so what is left is what stands between the draft and the buyer. The same pattern as the
// server's QA gate and Appendix C, so the count matches the document.
const _TODO_RE = /\[(?!\d+\])(?![xX ]\])(?:(?:NEEDS INPUT|CONFIRM)\b[^\[\]\n]{0,2000}|[^\[\]\n]{2,240})\](?!\()/g;
function _todoSections(r) {
  const out = [];
  if (!r || typeof r !== "object") return out;
  Object.keys(r).forEach(k => {
    const v = r[k];
    if (v && typeof v === "object" && typeof v.content === "string") out.push({ label: k.replace(/_/g, " ").replace(/^./, c => c.toUpperCase()), text: v.content });
  });
  (r.itt_question_responses || []).forEach(q => {
    if (q && typeof q.response === "string") out.push({ label: `Question ${q.question_number || ""}`.trim(), text: q.response });
  });
  return out;
}
// S7: the statements every tender asks for (no collusion, no conflict of interest, the offer stays valid ...). Anything that
// names a certificate, insurance, a partner, a person, a new date or a choice is not one of them: it has to be checked by hand.
function isStandardDeclaration(text) {
  const s = String(text || "");
  if (/certificat|accredit|\bISO\b|insur|partner|sub-?contract|\bname|whether|revised|new date|check|clarification|not stated|partially|except|turnover|£|TUPE/i.test(s)) return false;
  return /exclusion ground|collu|conflicts? of interest|inducement|brib|corrupt|canvass|complete and accurate|accurate and complete|true and (accurate|correct)|authority to (submit|sign|bind)|authori[sz]ed to (submit|sign)|(tender|offer|bid)[^.]{0,30}(remains?|is) valid|terms and conditions|modern slavery|insolven|bankrupt|submitted in (en\b|english)|submitted electronically|eligible to bid/i.test(s);
}
function collectBidTodos(p) {
  const r = p && p.bid_response;
  const byTag = new Map();
  _todoSections(r).forEach(sec => {
    (String(sec.text).match(_TODO_RE) || []).forEach(tag => {
      let it = byTag.get(tag);
      if (!it) {
        const past = /^\[CONFIRM:\s*(.+?)\s*-\s*from a past bid\]$/i.exec(tag);
        const conf = /^\[CONFIRM\s*:?\s*(.*?)\]$/i.exec(tag);
        const need = /^\[NEEDS INPUT\s*:?\s*(.*?)\]$/i.exec(tag);
        const kind = past ? "past" : conf ? (isStandardDeclaration(conf[1]) ? "declare" : "confirm") : need ? "input" : "other";
        const value = past ? past[1] : conf ? conf[1] : "";
        const hint = past ? past[1] : conf ? conf[1] : need ? need[1] : tag.replace(/^\[|\]$/g, "");
        it = { tag, kind, value, hint: hint || tag.replace(/^\[|\]$/g, ""), sections: [], count: 0 };
        byTag.set(tag, it);
      }
      it.count++;
      if (!it.sections.includes(sec.label)) it.sections.push(sec.label);
    });
  });
  const order = { input: 0, confirm: 1, past: 2, other: 3, declare: 4 };
  return [...byTag.values()].sort((a, b) => order[a.kind] - order[b.kind]);
}
function resolveBidTodoText(p, tag, value) {
  const r = p && p.bid_response;
  const v = String(value == null ? "" : value).replace(/\s*\n\s*/g, " ").replace(/\|/g, "/").trim();
  if (!r || !tag || !v) return 0;
  let n = 0;
  const swap = t => (typeof t === "string" && t.includes(tag)) ? (n += t.split(tag).length - 1, t.split(tag).join(v)) : t;
  Object.keys(r).forEach(k => { if (r[k] && typeof r[k] === "object" && typeof r[k].content === "string") r[k].content = swap(r[k].content); });
  (r.itt_question_responses || []).forEach(q => { if (q) q.response = swap(q.response); });
  return n;
}
const _TODO_KIND = { input: "Needs input", confirm: "Confirm", past: "From a past bid", other: "Check", declare: "Standard declaration" };
function _todoPillText(items) {
  const n = items.length, need = items.filter(it => it.kind === "input").length;
  return n ? `⚠ ${n} to confirm${need ? ` · ${need} need${need === 1 ? "s" : ""} your input` : ""}` : "✓ Nothing to confirm";
}
function _scrollToTodoCard() {
  const c = $("bidTodoCard");
  if (!c) return;
  c.scrollIntoView({ behavior: "smooth", block: "start" });
  const old = c.style.boxShadow; c.style.boxShadow = "0 0 0 3px #f59e0b";
  setTimeout(() => { c.style.boxShadow = old; }, 2200);
}
// What the user typed on this bid's page (prices, values in the list) is kept on the server per bid, so it follows them to
// another browser. Browser storage stays as the fast copy. The server copy is read once per bid; a write is debounced.
let _todoDrafts = {}, _uiStateFor = "", _uiPushTimer = null;
function _uiKey() { try { return _bidRow ? String(rowKey(_bidRow)) : ""; } catch (e) { return ""; } }
let _uiPending = {};
function pushBidUiState(part) {
  const key = _uiKey();
  if (!key) return;
  clearTimeout(_uiPushTimer);
  _uiPending = Object.assign(_uiPending, part);   // parts sent close together are merged, none is dropped
  _uiPushTimer = setTimeout(() => {
    const send = _uiPending; _uiPending = {};
    fetch("/api/bid-ui-state", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bid_key: key, state: send }) }).catch(() => { /* the browser copy still holds it */ });
  }, 600);
}
async function ensureBidUiState() {
  const key = _uiKey();
  if (!key || _uiStateFor === key) return;
  _uiStateFor = key;
  _todoDrafts = {};
  try {
    const res = await fetch("/api/bid-ui-state?bid_key=" + encodeURIComponent(key));
    const data = await res.json().catch(() => ({}));
    const st = (res.ok && data.ok && data.state) || {};
    let changed = false;
    if (st.prices && Object.keys(st.prices.prices || {}).length + String(st.prices.text || "").length > 0) {
      saveBidPrices({ prices: st.prices.prices || {}, text: st.prices.text || "" }, true);
      changed = true;
    } else {
      const local = loadBidPrices();
      if (Object.keys(local.prices || {}).length || (local.text || "").trim()) pushBidUiState({ prices: local });
    }
    if (st.todo_drafts && Object.keys(st.todo_drafts).length) { _todoDrafts = Object.assign({}, st.todo_drafts); changed = true; }
    if (changed && _uiKey() === key) { renderBidPricesCard(); renderBidTodosCard(); }
  } catch (e) { /* the page works from this browser's copy */ }
}
// The "Things to confirm" card's insides as data: each fact once, with what is typed in its box (drafts, by tag). The
// first 20 rows show and the rest fold (8 Dec re-test: 268 rows in one list); values carried over from past bids can be
// confirmed in one go. bidTodosHtml draws it; React too (frontend/src/screens/BidTodos.tsx). Page-wide listeners below
// handle typing, Put in draft / Confirm, Show in draft and Confirm all, reading row i from the card's _items.
const BID_TODOS_SHOWN = 20;
// S7: "31 things to confirm" was mostly routine statements. Three groups: what only the user can supply, what to check, and
// the standard declarations, which can be confirmed together after reading them.
function bidTodosModel(items, drafts) {
  drafts = drafts || {};
  const row = (it, i) => ({
    i, tag: String(it.tag), kind: it.kind, label: _TODO_KIND[it.kind], hint: String(it.hint),
    where: it.sections.join(", "), places: it.count > 1 ? it.count : 0,
    text: String(drafts[it.tag] != null ? drafts[it.tag] : it.value),
    placeholder: it.kind === "input" ? "Enter response" : "Correct it here if needed",
    put: it.value ? "Confirm" : "Put in draft",
  });
  const rows = items.map(row);
  const s = (n) => (n === 1 ? "" : "s");
  const groups = [
    ["input", (r) => r.kind === "input", (n) => `${n} need${n === 1 ? "s" : ""} your input`],
    ["check", (r) => ["confirm", "past", "other"].includes(r.kind), (n) => `${n} to check`],
    ["declare", (r) => r.kind === "declare", (n) => `${n} standard declaration${s(n)}`],
  ].map(([id, is, title]) => { const own = rows.filter(is); return { id, title: title(own.length), rows: own }; }).filter((g) => g.rows.length);
  groups.forEach((g, i) => { g.open = i === 0; });   // the first group that has something is open, the others are one click away
  return {
    count: items.length,
    past: items.filter(it => it.kind === "past" && it.value).length,
    declare: items.filter(it => it.kind === "declare" && it.value).length,
    shown: BID_TODOS_SHOWN,
    groups,
  };
}
function bidTodosHtml(m) {
  const rowHtml = r => `<li class="bid-todo" data-i="${r.i}">
      <div class="bid-todo__head"><span class="bid-todo__kind bid-todo__kind--${r.kind}">${r.label}</span>
        <span class="bid-todo__hint">${esc(r.hint)}</span></div>
      <div class="bid-todo__meta">In: ${esc(r.where)}${r.places ? ` · ${r.places} places` : ""}</div>
      <div class="bid-todo__act">
        <input type="text" class="bid-todo__in" value="${esc(r.text)}" placeholder="${r.placeholder}" aria-label="Value for ${esc(r.hint)}" />
        <button type="button" class="btn btn--small bid-todo__put">${r.put}</button>
        <button type="button" class="btn btn--small bid-todo__go">Show in draft</button>
      </div></li>`;
  const listHtml = rows => rows.length > m.shown
    ? `<ul class="bid-todo-list">${rows.slice(0, m.shown).map(rowHtml).join("")}</ul><details class="bid-todo-more"><summary>Show ${rows.length - m.shown} more</summary><ul class="bid-todo-list">${rows.slice(m.shown).map(rowHtml).join("")}</ul></details>`
    : `<ul class="bid-todo-list">${rows.map(rowHtml).join("")}</ul>`;
  const allBtn = g => g.id === "check" && m.past > 1 ? `<button type="button" class="btn btn--small" id="btnTodoConfirmPast" style="margin:6px 0;">Confirm all ${m.past} from past bids</button>`
    : g.id === "declare" && m.declare > 1 ? `<button type="button" class="btn btn--small" id="btnTodoConfirmDeclarations" style="margin:6px 0;">Confirm all ${m.declare} declarations</button>` : "";
  return `<div style="font-weight:700;">Things to confirm <span class="bid-todo__count" id="bidTodoCount">${m.count ? `${m.count} left` : "all done"}</span></div>
    <div class="bid-step-meta">${m.count ? "Each fact is listed once: type or check it and put it in the draft, and it fills every place it is asked and drops off this list. Free, nothing is charged." : "No gaps are left in the draft. Re-check the readiness score before you submit."}</div>
    ${m.groups.map(g => `<details class="bid-todo-group" data-group="${g.id}"${g.open ? " open" : ""}><summary>${g.title}</summary>${allBtn(g)}${listHtml(g.rows)}</details>`).join("")}`;
}
function renderBidTodosCard() {
  const old = $("bidTodoCard");
  const items = _lastProposal ? collectBidTodos(_lastProposal) : [];
  if (!_lastProposal || !_lastProposal.bid_response || !$("bidModalBody")) { if (old) old.remove(); return; }
  const m = bidTodosModel(items, _todoDrafts);
  let card = old;
  if (!card) {
    card = document.createElement("div");
    card.id = "bidTodoCard";
    card.className = "bid-step-card bid-todo-card";
    card.style.cssText = "padding:14px 16px;margin:12px 0;";
    const anchor = $("bidReadinessCard");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor.nextSibling);
    else $("bidModalBody").appendChild(card);
  }
  if (!(typeof window.TFDraw === "function" && window.TFDraw("bidTodos", card, m))) card.innerHTML = bidTodosHtml(m);
  card._items = items;
  const pill = $("bidTodoPill");
  if (pill) pill.textContent = _todoPillText(items);
}
function _showTodoInDraft(tag) {
  document.querySelector('.bid-tab-btn[data-tab="tab-response"]')?.click();
  const body = $("bidModalBody");
  const hit = body && [...body.querySelectorAll(".placeholder-highlight")].find(s => ((s.dataset && s.dataset.tag) || s.textContent || "").trim() === tag || (s.textContent || "").trim() === tag);
  if (!hit) return false;
  hit.scrollIntoView({ block: "center", behavior: "smooth" });
  hit.classList.add("bid-todo-flash");
  setTimeout(() => hit.classList.remove("bid-todo-flash"), 2200);
  return true;
}
document.addEventListener("input", (e) => {
  const inp = e.target && e.target.closest ? e.target.closest("#bidTodoCard .bid-todo__in") : null;
  const li = inp && inp.closest(".bid-todo"), card = $("bidTodoCard");
  const it = li && card && card._items && card._items[Number(li.dataset.i)];
  if (!it) return;
  if (inp.value.trim() && inp.value.trim() !== it.value) _todoDrafts[it.tag] = inp.value; else delete _todoDrafts[it.tag];
  pushBidUiState({ todo_drafts: _todoDrafts });
});
document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#bidTodoPill")) _scrollToTodoCard(); });
document.addEventListener("click", async (e) => {
  if (!(e.target && e.target.closest && e.target.closest("#btnTodoConfirmPast"))) return;
  const card = $("bidTodoCard");
  const past = ((card && card._items) || []).filter(it => it.kind === "past" && it.value);
  let n = 0;
  past.forEach(it => { n += resolveBidTodoText(_lastProposal, it.tag, _todoDrafts[it.tag] != null ? _todoDrafts[it.tag] : it.value); delete _todoDrafts[it.tag]; });
  if (!n) return;
  pushBidUiState({ todo_drafts: _todoDrafts });
  showBidResult(_lastProposal, _bidRow);
  try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (err) { /* kept on screen */ }
  if ($("bidReadinessCard")?.open) loadReadiness(false);
  _showToast(`${past.length} values from past bids confirmed`, "success");
});
// S7: the standard declarations together. They are statements the company makes to the buyer, so they are listed once more to
// be read before they go in; one that is not true is corrected or left open in its own row.
document.addEventListener("click", async (e) => {
  if (!(e.target && e.target.closest && e.target.closest("#btnTodoConfirmDeclarations"))) return;
  const card = $("bidTodoCard");
  const all = ((card && card._items) || []).filter(it => it.kind === "declare" && it.value);
  const text = it => String(_todoDrafts[it.tag] != null ? _todoDrafts[it.tag] : it.value);
  if (!all.length) return;
  const ok = await window.showConfirm(`Your company declares each of these to the buyer. Read them, and confirm only if every one is true:\n\n${all.map(it => "• " + text(it)).join("\n")}`,
    "Confirm the standard declarations", { okText: `All ${all.length} are true`, cancelText: "Not yet", danger: false });
  if (!ok || !_lastProposal) return;
  let n = 0;
  all.forEach(it => { n += resolveBidTodoText(_lastProposal, it.tag, text(it)); delete _todoDrafts[it.tag]; });
  if (!n) return;
  pushBidUiState({ todo_drafts: _todoDrafts });
  showBidResult(_lastProposal, _bidRow);
  try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (err) { /* kept on screen */ }
  if ($("bidReadinessCard")?.open) loadReadiness(false);
  _showToast(`${all.length} declarations confirmed`, "success");
});
document.addEventListener("click", async (e) => {
  const btn = e.target && e.target.closest ? e.target.closest("#bidTodoCard .bid-todo__put, #bidTodoCard .bid-todo__go") : null;
  if (!btn) return;
  const li = btn.closest(".bid-todo"), card = $("bidTodoCard");
  const it = card && card._items && card._items[Number(li && li.dataset.i)];
  if (!it) return;
  if (btn.classList.contains("bid-todo__go")) { _showTodoInDraft(it.tag); return; }
  const val = (li.querySelector(".bid-todo__in")?.value || "").trim();
  if (!val) { li.querySelector(".bid-todo__in")?.focus(); return; }
  if (!resolveBidTodoText(_lastProposal, it.tag, val)) return;
  delete _todoDrafts[it.tag]; pushBidUiState({ todo_drafts: _todoDrafts });
  showBidResult(_lastProposal, _bidRow);
  try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (err) { /* kept on screen */ }
  if ($("bidReadinessCard")?.open) loadReadiness(false);
});
async function applyBidPrices() {
  const btn = $("btnApplyBidPrices"), st = $("bidPricesStatus");
  const prices = {};
  document.querySelectorAll("#bidPricesCard .bid-price-in").forEach(inp => { const v = String(inp.value || "").trim(); if (v) prices[inp.dataset.k] = v; });
  const text = $("bidPriceText")?.value || "";
  saveBidPrices({ prices, text });
  const r = _lastProposal && _lastProposal.bid_response;
  if (!r) return;
  if (btn) btn.disabled = true;
  if (st) st.textContent = "Putting your prices in…";
  try {
    const res = await fetch("/api/bid-apply-prices", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price_schedules: _lastProposal.price_schedules || [], pricing_notes: r.pricing_notes?.content || "", prices, price_text: text }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "The prices could not be applied.");
    r.pricing_notes = Object.assign({}, r.pricing_notes || {}, { content: data.pricing_notes });
    try { if (_bidRow) await saveProposalToServer(_lastProposal, rowKey(_bidRow)); } catch (e) { /* kept on screen */ }
    showBidResult(_lastProposal, _bidRow);
    const st2 = $("bidPricesStatus");
    if (st2) st2.textContent = `${data.priced} of ${data.rows} line items priced and in the draft${data.priced < data.rows ? "; the rest still show [NEEDS INPUT]" : ""}.`;
  } catch (e) {
    if (st) st.textContent = e.message || "The prices could not be applied.";
  } finally { const b = $("btnApplyBidPrices"); if (b) b.disabled = false; }
}

// The branding switch beside the downloads mirrors the step-4 switch (one setting, saved per bid).
function refreshBidBrandChip() {
  const chip = $("bidBrandChip");
  if (!chip || typeof bidBrandChipHtml !== "function") return;
  chip.innerHTML = bidBrandChipHtml();
  $("bidBrandChipOn")?.addEventListener("change", ev => {
    const on = $("bidBrandingOn");
    if (!on || on.disabled) return;
    on.checked = ev.target.checked;
    on.dispatchEvent(new Event("change", { bubbles: true }));
  });
  $("bidBrandChipEdit")?.addEventListener("click", ev => { ev.preventDefault(); openBrandKitEditor(); });
}
function wireBidBrandChip() { refreshBidBrandChip(); }
$("bidBrandingOn")?.addEventListener("change", () => {
  const c = $("bidBrandChipOn");
  if (c) c.checked = Boolean($("bidBrandingOn")?.checked);
});
// Opens the bidding company's profile with its brand kit open and in view.
function openBrandKitEditor() {
  if (typeof openCpEditForCurrentBidProfile !== "function") return;
  openCpEditForCurrentBidProfile();
  let tries = 0;
  const show = () => {
    const card = $("cpBrandKitCard"), modal = $("cpModal");
    const visible = card && card.offsetParent !== null && (!modal || getComputedStyle(modal).display !== "none");
    if (visible) { card.open = true; card.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    if (++tries < 20) setTimeout(show, 150);
  };
  setTimeout(show, 150);
}

function wireBidResultButtons() {
  markReusedParagraphs();
  try { renderBidPreview(); } catch (e) { /* preview is optional */ }
  ensureBidUiState();   // resets this bid's typed values at once, then reads the server copy
  try { renderBidPricesCard(); } catch (e) { /* the prices card is optional */ }
  renderBidSupplierQuotesCard().catch(() => { /* the supplier quotes card is optional */ });
  try { renderBidTodosCard(); } catch (e) { /* the to-do list is optional */ }
  // The buttons, tabs, ticks and placeholder boxes are handled by page-wide listeners (30-bid-proposal.js)
  wireBidBrandChip();
  labelChargedDownloads();

  // Reset gantt state for this proposal so stale phases from a previous tender don't block a fresh fetch
  _ganttPhases = [];
  _ganttUnit = 'weeks';
  _ganttSvgStr = '';
  _ganttTotalUnits = null;
  _ganttDurationStr = '';
  _ganttSubmissionDeadline = '';

  // Restore panels if data already exists in _lastProposal
  const savedGantt = _lastProposal?.gantt || {};
  const savedPhases = savedGantt.phases;
  const hasNewFormat = savedGantt.total_units != null; // pre-fix cache lacks total_units

  if (savedPhases && savedPhases.length > 0 && hasNewFormat) {
    // Valid cached phases with new format — enforce sequential ordering then render
    _ganttPhases = savedPhases;
    _ganttUnit = savedGantt.unit || 'weeks';
    _ganttTotalUnits = savedGantt.total_units || null;
    _ganttDurationStr = savedGantt.contract_duration_str || '';
    _ganttSubmissionDeadline = savedGantt.submission_deadline || '';
    // Re-enforce sequential ordering in case of old data
    let pos = 1;
    _ganttPhases.forEach(p => { p.start = pos; p.duration = Math.max(1, p.duration || 1); pos += p.duration; });
    const title = _bidRow ? (_bidRow.title || 'Project Delivery Timeline') : 'Project Delivery Timeline';
    _ganttSvgStr = _buildGanttSvg(_ganttUnit, _ganttPhases, title);
    _renderGanttPanel(_ganttUnit, _ganttPhases, _ganttSvgStr);
  }
  // Opening a saved or finished proposal must not call the AI (History: "Open one to load its saved result"):
  // the timeline and the methodology diagram are built only from their own buttons, which show the cost.
  _methodologyData = null;
  _methError = null;

}

