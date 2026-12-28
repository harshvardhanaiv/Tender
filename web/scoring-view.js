// Scoring criteria view, shared by the Summary tab, the Bid response tab and the "do not bid" advice.
//  - section(): the buyer's scoring criteria with their weights, grouped (Technical, Commercial, Sustainability...),
//    and, once the fit check has rated the company's evidence, where the bidder is strongest and weakest and the
//    pass/fail (compliance) position.
//  - badge(): "38/100" with a hover / focus explanation of how the score was worked out.
//  - reasons(): plain reasons behind a "do not bid" advice.
// Pure functions plus HTML strings; module.exports for the node tests.
(function (root) {
  "use strict";
  const RATING = { strong: 1, partial: 0.5, none: 0 };
  const RATING_LABEL = { strong: "Strong evidence", partial: "Partial evidence", none: "No evidence" };
  const CATS = [
    ["Commercial / price", /\b(price|pricing|cost|costs|commercial|financ\w*|value for money|rates?|fees?|tariff)\b/i],
    ["Sustainability & social value", /\b(social value|sustainab\w*|environment\w*|carbon|net.?zero|climate|green|community benefit|ethical|modern slavery|equality|diversity)\b/i],
    ["Experience", /\b(experience|case stud\w*|track record|references?|previous|past performance|similar contracts?|capabilit\w* statement)\b/i],
  ];
  const DEFAULT_CAT = "Technical & quality";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function num(v) {
    if (v == null || v === "") return null;
    const m = String(v).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function category(c) {
    const given = String(c.category || "").trim();
    if (given && !/^other$/i.test(given)) {
      for (const [name, re] of CATS) if (re.test(given)) return name;
      if (/technical|quality|method|delivery/i.test(given)) return DEFAULT_CAT;
      return given.slice(0, 40);
    }
    const text = `${c.type || ""} ${c.criterion || ""}`;
    for (const [name, re] of CATS) if (re.test(text)) return name;
    return DEFAULT_CAT;
  }

  const key = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const near = (a, b) => { const x = key(a), y = key(b); return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x)); };

  // One shape from the fit check ({criterion, weight, rating, evidence}), the Summary ({criterion, weight, category,
  // parent, weight_in_parent}) and the bid dissection ({criterion, weighting_percent, type, sub_criteria: ["Methodology (20%)"]}).
  function normalise(list) {
    const out = [];
    (Array.isArray(list) ? list : []).filter((c) => c && String(c.criterion || c.name || "").trim()).forEach((c) => {
      const rating = String(c.rating || "").toLowerCase();
      const row = {
        criterion: String(c.criterion || c.name).trim(),
        weight: num(c.weight != null ? c.weight : c.weighting_percent != null ? c.weighting_percent : c.weighting),
        weightInParent: num(c.weight_in_parent),
        parent: String(c.parent || "").trim(),
        rating: rating in RATING ? rating : null,
        evidence: String(c.evidence || "").trim(),
        type: String(c.type || "").trim(),
        category: String(c.category || "").trim(),
      };
      if (near(row.parent, row.criterion)) row.parent = "";
      out.push(row);
      // the dissection lists sub-criteria as text: "Methodology (20%)", "Mobilisation - 10%", "Team"
      (Array.isArray(c.sub_criteria) ? c.sub_criteria : []).forEach((sc) => {
        const t = String(typeof sc === "object" && sc ? (sc.criterion || sc.name || "") : sc || "").trim();
        if (!t) return;
        const m = t.match(/(\d+(?:\.\d+)?)\s*%/);
        const name = t.replace(/[\s:(–-]*\d+(?:\.\d+)?\s*%\)?\s*$/, "").replace(/\s*\(\s*\)$/, "").trim() || t;
        out.push({ criterion: name, weight: m ? Number(m[1]) : (typeof sc === "object" && sc ? num(sc.weight) : null), weightInParent: null,
                   parent: row.criterion, rating: null, evidence: "", type: row.type, category: row.category, fromText: true });
      });
    });
    return structure(out);
  }

  // Criteria with sub-criteria: the sub-criteria are what is marked, the main criterion is their total. Each sub-criterion
  // gets its weight as a share of the total marks and of its main criterion; the main criterion's weight is kept for the
  // heading. Returns the rows to score (sub-criteria and criteria without any), each sub-criterion carrying .parentRow.
  function structure(rows) {
    const parents = new Map();
    rows.forEach((r) => {
      if (!r.parent) return;
      let p = rows.find((x) => !x.parent && near(x.criterion, r.parent));
      if (!p) {   // a main criterion named only by its sub-criteria
        p = parents.get(key(r.parent)) || { criterion: r.parent, weight: null, parent: "", rating: null, evidence: "", type: "", category: "", virtual: true };
      }
      parents.set(key(p.criterion), p);
      r.parentRow = p;
    });
    parents.forEach((p) => {
      const kids = rows.filter((r) => r.parentRow === p);
      p.children = kids;
      p.group = category(p);
      // sub-weights given as shares of the main criterion (they add up to 100 while the main criterion is worth less)
      const stated = kids.filter((k) => k.weight != null);
      const sum = stated.reduce((a, k) => a + k.weight, 0);
      if (p.weight != null && p.weight < 99 && stated.length === kids.length && kids.length > 1 && Math.abs(sum - 100) <= 1
          && Math.abs(sum - p.weight) > 1) {
        kids.forEach((k) => { k.weightInParent = k.weight; k.weight = (p.weight * k.weight) / 100; });
      }
      kids.forEach((k) => {
        if (k.weight == null && k.weightInParent != null && p.weight != null) k.weight = (p.weight * k.weightInParent) / 100;
        if (k.weightInParent == null && k.weight != null && p.weight != null && p.weight > 0) k.weightInParent = (100 * k.weight) / p.weight;
      });
      if (p.weight == null && kids.every((k) => k.weight != null)) p.weight = kids.reduce((a, k) => a + k.weight, 0);
      // sub-criteria without weights share what their main criterion is worth (shown as approximate)
      const open = kids.filter((k) => k.weight == null);
      if (open.length && p.weight != null) {
        const left = p.weight - kids.reduce((a, k) => a + (k.weight || 0), 0);
        if (left > 0) open.forEach((k) => { k.weight = left / open.length; k.weightInParent = (100 * k.weight) / p.weight; k.approx = true; });
      }
    });
    const isParent = (r) => [...parents.values()].includes(r);
    const leaves = [];
    rows.forEach((r) => {
      if (r.parentRow) return;
      if (isParent(r)) leaves.push(...r.children);
      else leaves.push(r);
    });
    parents.forEach((p) => { if (p.virtual) p.children.forEach((k) => { if (!leaves.includes(k)) leaves.push(k); }); });
    leaves.forEach((r) => {
      // a sub-criterion with no area of its own belongs to its main criterion's area (Social value: Local jobs)
      r.group = r.parentRow && !r.category && !CATS.some(([, re]) => re.test(r.criterion)) ? r.parentRow.group : category(r);
    });
    return leaves;
  }

  // The fit score as the server works it out (tender_app/bid_decision.py normalise_decision): each criterion's rating
  // (strong 1, partial 0.5, none 0) weighted by its share of the marks; equal shares when no weights are given.
  function breakdown(list) {
    const rows = normalise(list);
    const total = rows.reduce((s, r) => s + (r.weight || 0), 0);
    rows.forEach((r) => { r.share = total > 0 ? (100 * (r.weight || 0)) / total : rows.length ? 100 / rows.length : 0; });
    const rated = rows.filter((r) => r.rating);
    rows.forEach((r) => {
      r.earned = r.rating ? r.share * RATING[r.rating] : null;
      r.lost = r.rating ? r.share - r.earned : null;
    });
    const score = rated.length && rated.length === rows.length ? Math.round(rows.reduce((s, r) => s + r.earned, 0)) : null;
    const groups = [];
    rows.forEach((r) => {
      let g = groups.find((x) => x.name === r.group);
      if (!g) { g = { name: r.group, share: 0, weight: 0, earned: 0, rated: 0, rows: [] }; groups.push(g); }
      g.share += r.share;
      g.weight += r.weight || 0;
      g.rows.push(r);
      if (r.rating) { g.earned += r.earned; g.rated += 1; }
    });
    groups.sort((a, b) => b.share - a.share);
    const strongest = rated.filter((r) => RATING[r.rating] > 0)
      .sort((a, b) => RATING[b.rating] - RATING[a.rating] || b.share - a.share).slice(0, 3);
    const weakest = rated.filter((r) => RATING[r.rating] < 1).sort((a, b) => b.lost - a.lost || a.criterion.localeCompare(b.criterion)).slice(0, 3);
    return { rows, groups, weighted: total > 0, statedTotal: total, rated: rated.length, score, strongest, weakest };
  }

  function compliance(mandatory) {
    const list = (Array.isArray(mandatory) ? mandatory : []).filter((m) => m && m.requirement);
    const by = (s) => list.filter((m) => String(m.status || "").toLowerCase() === s);
    return { total: list.length, met: by("met"), unclear: by("not evidenced"), notMet: by("not met") };
  }

  const pct = (n) => (n == null ? "—" : (Math.round(n * 10) / 10).toString().replace(/\.0$/, "") + "%");
  const pts = (n) => (n == null ? "—" : String(Math.round(n * 10) / 10).replace(/\.0$/, ""));

  // Plain reasons for the advice, most decisive first.
  function reasons(d) {
    if (!d) return [];
    const out = [];
    const c = compliance(d.mandatory);
    c.notMet.forEach((m) => out.push(`Pass/fail requirement not met: ${m.requirement}${m.note ? ` (${m.note})` : ""}. A fail here usually excludes the bid before it is scored.`));
    const b = breakdown(d.criteria);
    b.rows.filter((r) => r.rating === "none").sort((x, y) => y.share - x.share).slice(0, 4)
      .forEach((r) => out.push(`No evidence for "${r.criterion}"${b.weighted ? ` (${pct(r.share)} of the marks)` : b.rows.length > 1 ? ` (one of ${b.rows.length} things asked for; the buyer gives no marks)` : ""}${r.evidence && !/^none/i.test(r.evidence) ? `: ${r.evidence}` : ""}.`));
    if (c.unclear.length) {
      out.push(`${c.unclear.length} pass/fail requirement${c.unclear.length === 1 ? " is" : "s are"} not shown in your company data: ${c.unclear.slice(0, 3).map((m) => m.requirement).join("; ")}${c.unclear.length > 3 ? "; …" : ""}.`);
    }
    (Array.isArray(d.capability_gaps) ? d.capability_gaps : []).slice(0, 3).forEach((g) => out.push(`Gap: ${g}`));
    (Array.isArray(d.adjusted_because) ? d.adjusted_because : []).forEach((a) => out.push(`Advice changed to ${d.verdict} because ${a}.`));
    if (d.tender_closed) out.push("The submission deadline has passed.");
    if (!out.length && d.summary) out.push(String(d.summary));
    return Array.from(new Set(out)).slice(0, 8);
  }

  // How the score was worked out, line by line (the hover text).
  function explain(d) {
    if (!d) return [];
    const b = breakdown(d.criteria);
    const lines = [];
    if (!b.rows.length) {
      lines.push("The fit check found no scored criteria to rate, so the advice rests on the requirements and gaps below.");
    } else {
      lines.push(`Each of the buyer's scored criteria is rated on the evidence in your company data: strong counts in full, partial counts half, none counts zero, weighted by ${b.weighted ? "the buyer's marks" : "equal shares (the buyer gives no weights)"}.`);
      b.rows.slice(0, 10).forEach((r) => lines.push(`${r.criterion} (${pct(r.share)}): ${r.rating || "not rated"} → ${pts(r.earned)} of ${pts(r.share)}`));
      if (b.rows.length > 10) lines.push(`…and ${b.rows.length - 10} more`);
    }
    const c = compliance(d.mandatory);
    if (c.total) lines.push(`Pass/fail: ${c.met.length} met, ${c.unclear.length} not shown, ${c.notMet.length} not met.`);
    lines.push("As a guide: 65 or more = bid, 35 to 64 = bid with a partner, under 35 = do not bid. From 45 it is a bid when you prove a good part of the work and no main part is missing. A pass/fail requirement not met, or a main requirement with no evidence, is never a plain bid.");
    return lines;
  }

  function scoreOf(d) {
    if (!d) return null;
    if (d.fit_score != null && Number.isFinite(Number(d.fit_score))) return Math.round(Number(d.fit_score));
    return breakdown(d.criteria).score;
  }

  function tone(score, verdict) {
    if (verdict === "No-bid" || (score != null && score < 35)) return "low";
    if (verdict === "Bid with partner" || (score != null && score < 65)) return "mid";
    return "high";
  }

  // "38/100" with the explanation on hover, focus or tap: { score, tone, large, id, lines }, or null without a score
  function badgeModel(d, opts) {
    const s = scoreOf(d);
    if (s == null) return null;
    const o = opts || {};
    return { score: s, tone: tone(s, d.verdict), large: !!o.large, id: "svTip" + Math.random().toString(36).slice(2, 8), lines: explain(d) };
  }
  function badgeHtml(m) {
    if (!m) return "";
    const s = m.score;
    return `<span class="sv-score sv-score--${m.tone}${m.large ? " sv-score--large" : ""}" tabindex="0" role="button" aria-describedby="${m.id}">`
      + `<span class="sv-score__n">${s}</span><span class="sv-score__of">/100</span><span class="sv-score__i" aria-hidden="true">ⓘ</span>`
      + `<span class="sv-tip" role="tooltip" id="${m.id}"><strong>How ${s}/100 was worked out</strong>${m.lines.map((l) => `<span class="sv-tip__l">${esc(l)}</span>`).join("")}</span></span>`;
  }
  function badge(d, opts) {
    return badgeHtml(badgeModel(d, opts));
  }

  // The full "Do not bid" explanation (dialogs and cards): verdict, score, reasons, then the workings.
  const tight = (h) => h.replace(/>\s+</g, "><").replace(/\n\s*/g, " ");

  function adviceHtml(d) {
    return tight(adviceHtmlRaw(d));
  }
  function adviceHtmlRaw(d) {
    if (!d || !d.verdict) return "";
    const why = reasons(d);
    const lines = explain(d);
    const t = tone(scoreOf(d), d.verdict);
    return `<div class="sv-advice sv-advice--${t}">
      <div class="sv-advice__head"><span class="sv-advice__verdict">${d.verdict === "No-bid" ? "Advice: do not bid" : "Advice: " + esc(d.verdict)}</span>${badge(d, { large: true })}</div>
      ${d.replaced ? `<p style="margin:6px 0 0;font-size:12.5px">${esc(d.replaced)}</p>` : ""}
      ${why.length ? `<div class="sv-advice__why"><strong>Why</strong><ul>${why.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>` : ""}
      ${lines.length ? `<details class="sv-advice__how"><summary>How the score was worked out</summary><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></details>` : ""}
    </div>`;
  }

  // A share bar: { w, e } (e null when the marks are not rated)
  function barModel(share, earned) {
    const w = Math.max(0, Math.min(100, share));
    return { w, e: earned == null ? null : Math.max(0, Math.min(w, earned)) };
  }
  function barHtml(m) {
    return `<span class="sv-bar" aria-hidden="true"><span class="sv-bar__w" style="width:${m.w}%"></span>${m.e == null ? "" : `<span class="sv-bar__e" style="width:${m.e}%"></span>`}</span>`;
  }

  // The scoring criteria section as a plain model (drawn by sectionViewHtml() here, or by React: ScoringCard in
  // frontend/src/screens/Scoring.tsx). opts: {criteria, decision, split, title, emptyNote, unratedNote, action}, where
  // action is { kind: "fit", company } (the free fit check button) or { kind: "note", text }. Null when there is nothing
  // to show.
  function sectionModel(opts) {
    const o = opts || {};
    const d = o.decision || null;
    const useDecision = d && Array.isArray(d.criteria) && d.criteria.length;
    let src = useDecision ? d.criteria : o.criteria;
    // the Summary's structure (main criteria and their sub-criteria with weights), for the headings and sub-rows
    const plan = Array.isArray(o.criteria) && o.criteria.length ? normalise(o.criteria) : [];
    const planParents = [];
    plan.forEach((r) => { if (r.parentRow && !planParents.includes(r.parentRow)) planParents.push(r.parentRow); });
    if (useDecision && plan.length) {
      // the fit check gives no categories or parents: take the Summary's for the same criterion
      src = src.map((c) => {
        const hit = plan.find((r) => near(r.criterion, c.criterion));
        if (!hit) return c;
        const add = {};
        if (!c.category && (hit.category || hit.group)) add.category = hit.category || hit.group;
        if (!c.parent && hit.parentRow) { add.parent = hit.parentRow.criterion; if (hit.weightInParent != null) add.weight_in_parent = hit.weightInParent; }
        return Object.assign({}, c, add);
      });
    }
    const b = breakdown(src);
    // a main criterion missing from the fit check's own list takes its weight from the Summary
    b.rows.forEach((r) => {
      if (r.parentRow && r.parentRow.virtual) {
        const pp = planParents.find((p) => near(p.criterion, r.parentRow.criterion));
        if (pp && pp.weight != null && r.parentRow.weight == null) r.parentRow.weight = pp.weight;
      }
    });
    if (!b.rows.length && !o.emptyNote) return null;
    const a = o.action;
    const action = a && a.kind === "fit" ? { kind: "fit", company: String(a.company || "") }
      : a && a.kind === "note" ? { kind: "note", text: String(a.text || "") } : null;
    const m = { title: String(o.title || "Scoring criteria"), badge: useDecision ? badgeModel(d) : null, action, empty: null,
      split: "", groups: null, rated: false, rows: [], sw: null, comp: null, foot: "" };
    if (!b.rows.length) { m.empty = String(o.emptyNote); return m; }
    const rated = b.rated > 0;
    m.rated = rated;
    const statedNote = b.weighted
      ? (Math.abs(b.statedTotal - 100) > 1 ? ` The weights given add up to ${pts(b.statedTotal)}, so they are shown as shares of 100.` : "")
      : " The documents give no weights, so each criterion is shown as an equal share.";
    m.split = o.split ? String(o.split) : "";
    if (b.groups.length > 1 || !rated) {
      m.groups = b.groups.map((g) => ({ name: String(g.name), pct: b.weighted || b.rows.length > 1 ? pct(g.share) : "",
        bar: barModel(g.share, g.rated === g.rows.length && rated ? g.earned : null),
        sub: rated && g.rated === g.rows.length ? `likely ${pts(g.earned)} of ${pts(g.share)} marks` : "" }));
    }
    const leafRow = (r) => ({ type: "leaf", cls: `${r.rating ? "sv-r--" + r.rating : ""}${r.parentRow ? " sv-sub" : ""}`, sub: !!r.parentRow,
      crit: r.criterion, evidence: r.evidence && rated ? r.evidence : "",
      weight: r.weight != null ? (r.approx ? "≈ " : "") + pct(r.weight) : b.weighted ? "not stated" : pct(r.share),
      inParent: r.parentRow && r.weightInParent != null ? `${r.approx ? "≈ " : ""}${pct(r.weightInParent)} of ${r.parentRow.criterion}` : "",
      rating: rated ? String(r.rating || "none") : "", ratingLabel: rated ? RATING_LABEL[r.rating] || "Not rated" : "",
      marks: rated ? `${pts(r.earned)} / ${pts(r.share)}` : "", area: rated ? "" : String(r.group) });
    const headRow = (p, kids) => {
      const share = kids.reduce((x, k) => x + (k.share || 0), 0);
      const allRated = rated && kids.every((k) => k.rating);
      const earned = kids.reduce((x, k) => x + (k.earned || 0), 0);
      return { type: "parent", crit: p.criterion, kids: `${kids.length} sub-criteri${kids.length === 1 ? "on" : "a"}`,
        weight: p.weight != null ? pct(p.weight) : "not stated", marks: rated && allRated ? `${pts(earned)} / ${pts(share)}` : "",
        area: rated ? "" : String(p.group || category(p)) };
    };
    // sub-criteria the Summary lists under a criterion the fit check rated as a whole: shown for their weights, not rated
    const infoRows = (r) => {
      if (r.parentRow) return [];
      const pp = planParents.find((p) => near(p.criterion, r.criterion));
      if (!pp || !pp.children || !pp.children.length) return [];
      return pp.children.map((k) => ({ type: "info", crit: k.criterion,
        weight: k.weight != null ? (k.approx ? "≈ " : "") + pct(k.weight) : "not stated",
        inParent: k.weightInParent != null ? `${k.approx ? "≈ " : ""}${pct(k.weightInParent)} of ${r.criterion}` : "",
        partOf: rated ? `part of ${r.criterion}` : "", area: rated ? "" : String(k.group) }));
    };
    const done = new Set();
    // in the buyer's order, as the Summary lists the criteria
    const at = (r) => { const i = plan.findIndex((x) => near(x.criterion, r.criterion)); return i < 0 ? 999 : i; };
    const ordered = plan.length ? b.rows.map((r, i) => [r, i]).sort((x, y) => at(x[0]) - at(y[0]) || x[1] - y[1]).map((x) => x[0]) : b.rows;
    ordered.forEach((r) => {
      if (r.parentRow) {
        if (done.has(r.parentRow)) return;
        done.add(r.parentRow);
        const kids = ordered.filter((x) => x.parentRow === r.parentRow);
        m.rows.push(headRow(r.parentRow, kids), ...kids.map(leafRow));
      } else {
        m.rows.push(leafRow(r), ...infoRows(r));
      }
    });
    const hasSubs = b.rows.some((r) => r.parentRow) || planParents.length;
    const subNote = hasSubs ? " Sub-criteria (↳) show their share of the total marks and, below it, their share of the main criterion." : "";
    const approxNote = m.rows.some((r) => r.weight.includes("≈") || (r.inParent || "").includes("≈"))
      ? " ≈ marks a sub-criterion whose weight is not stated: its main criterion's weight is shared equally." : "";
    if (rated) {
      const li = (r, good) => ({ crit: r.criterion, share: pct(r.share) + (b.weighted ? " of the marks" : ", an equal share"), text: good
        ? (r.rating === "strong" ? "you can show direct evidence, so expect most of these marks" : "related evidence only; add a case study to lift it")
        : (r.rating === "none" ? `nothing in your data, so up to ${pts(r.lost)} marks are at risk` : `partial evidence, about ${pts(r.lost)} marks at risk`) });
      m.sw = { strongest: b.strongest.map((r) => li(r, true)), weakest: b.weakest.map((r) => li(r, false)) };
    }
    if (useDecision) {
      const c = compliance(d.mandatory);
      if (c.total) {
        const all = c.met.length === c.total;
        const cls = c.notMet.length ? "bad" : all ? "good" : "warn";
        const msg = c.notMet.length
          ? `${c.notMet.length} not met: a fail on a pass/fail requirement usually excludes the bid before any marks are given.`
          : all ? "All met: you clear the compliance gate, so every mark above is open to you."
            : `${c.unclear.length} not shown in your company data. Add the evidence (certificate, policy, insurance) to Company profiles, or the bid may fail at this gate.`;
        const item = (mark) => (x) => ({ mark, text: String(x.requirement), note: x.note ? String(x.note) : "" });
        m.comp = { cls, title: `Compliance (pass/fail): ${c.met.length} of ${c.total} met`, msg,
          items: [...c.notMet.map(item("✗")), ...c.unclear.map(item("?"))] };
      }
    }
    m.foot = rated
      ? `Likely marks are an estimate from the evidence in your company data, not the buyer's marking. They show where to spend your writing time.${statedNote}${subNote}${approxNote}`
      : `${o.unratedNote || "Weights as the buyer's documents give them."}${statedNote}${subNote}${approxNote}`;
    return m;
  }

  function sectionActionHtml(a) {
    if (!a) return "";
    if (a.kind === "fit") {
      return `<div style="margin-top:10px"><button type="button" class="btn btn--small" data-sv-fit="1">Check where ${a.company ? esc(a.company) + " is" : "you are"} strongest and weakest (free)</button></div>`;
    }
    return `<p class="sv-note">${esc(a.text)}</p>`;
  }

  function sectionViewHtml(m) {
    if (!m) return "";
    const head = `<div class="sv-head"><h3 class="sv-title">${esc(m.title)}</h3>${badgeHtml(m.badge)}</div>`;
    if (m.empty != null) return `<div class="sv-card">${head}<p class="sv-note">${esc(m.empty)}</p>${sectionActionHtml(m.action)}</div>`;
    const rated = m.rated;
    const split = m.split ? `<p class="sv-split">${esc(m.split)}</p>` : "";
    const groups = m.groups ? `<div class="sv-groups">${m.groups.map((g) => `<div class="sv-group">
        <div class="sv-group__top"><span class="sv-group__name">${esc(g.name)}</span><span class="sv-group__pct">${g.pct}</span></div>
        ${barHtml(g.bar)}
        ${g.sub ? `<div class="sv-group__sub">${g.sub}</div>` : ""}</div>`).join("")}</div>` : "";
    const third = (r) => rated ? "" : `<td>${esc(r.area)}</td>`;
    const rowHtml = (r) => {
      if (r.type === "parent") {
        return `<tr class="sv-parent"><td><div class="sv-crit">${esc(r.crit)}</div><div class="sv-ev">${r.kids}</div></td>
        <td class="sv-num">${r.weight}</td>
        ${rated ? `<td></td><td class="sv-num">${r.marks}</td>` : third(r)}</tr>`;
      }
      if (r.type === "info") {
        return `<tr class="sv-sub sv-sub--info"><td><div class="sv-crit"><span class="sv-sub__mark" aria-hidden="true">↳</span>${esc(r.crit)}</div></td>
        <td class="sv-num">${r.weight}${r.inParent ? `<div class="sv-ev">${esc(r.inParent)}</div>` : ""}</td>
        ${rated ? `<td colspan="2" class="sv-ev">${esc(r.partOf)}</td>` : third(r)}</tr>`;
      }
      return `<tr class="${r.cls}"><td><div class="sv-crit">${r.sub ? '<span class="sv-sub__mark" aria-hidden="true">↳</span>' : ""}${esc(r.crit)}</div>${r.evidence ? `<div class="sv-ev">${esc(r.evidence)}</div>` : ""}</td>
        <td class="sv-num">${r.weight}${r.inParent ? `<div class="sv-ev">${esc(r.inParent)}</div>` : ""}</td>
        ${rated ? `<td><span class="sv-pill sv-pill--${esc(r.rating)}">${esc(r.ratingLabel)}</span></td><td class="sv-num">${r.marks}</td>` : third(r)}</tr>`;
    };
    const table = `<table class="sv-table"><thead><tr><th>Criterion</th><th>Weight</th>${rated ? "<th>Your evidence</th><th>Likely marks</th>" : "<th>Area</th>"}</tr></thead><tbody>
      ${m.rows.map(rowHtml).join("")}</tbody></table>`;
    let sw = "";
    if (m.sw) {
      const li = (x) => `<li><strong>${esc(x.crit)}</strong><span class="sv-muted">&nbsp;(${x.share})</span>: ${x.text}</li>`;
      sw = `<div class="sv-sw">
        <div class="sv-sw__col sv-sw__col--good"><div class="sv-sw__t">Strongest</div>${m.sw.strongest.length ? `<ul>${m.sw.strongest.map(li).join("")}</ul>` : `<p class="sv-muted">No criterion has evidence in your company data yet.</p>`}</div>
        <div class="sv-sw__col sv-sw__col--bad"><div class="sv-sw__t">Weakest (most marks at risk)</div>${m.sw.weakest.length ? `<ul>${m.sw.weakest.map(li).join("")}</ul>` : `<p class="sv-muted">Nothing: every criterion has strong evidence.</p>`}</div></div>`;
    }
    const comp = m.comp ? `<div class="sv-comp sv-comp--${m.comp.cls}"><div class="sv-comp__t">${m.comp.title}</div><p>${esc(m.comp.msg)}</p>
          ${m.comp.items.length ? `<ul>${m.comp.items.map((x) => `<li>${x.mark} ${esc(x.text)}${x.note ? ` <span class="sv-muted">(${esc(x.note)})</span>` : ""}</li>`).join("")}</ul>` : ""}</div>` : "";
    const foot = `<p class="sv-note">${esc(m.foot)}</p>`;
    return tight(`<div class="sv-card">${head}${split}${groups}${table}${sw}${comp}${foot}${sectionActionHtml(m.action)}</div>`);
  }

  // The scoring criteria section as HTML (the Bid response's advice and the details panel keep using it)
  function section(opts) {
    return sectionViewHtml(sectionModel(opts));
  }

  const CSS = `
.sv-card{border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin:0 0 16px;background:#fff}
.sv-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.sv-title{margin:0;font-size:15px;flex:1}
.sv-split{margin:0 0 8px;font-size:13px;font-weight:600;color:#334155}
.sv-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:8px 0 12px}
.sv-group{border:1px solid #eef2f7;border-radius:10px;padding:8px 10px;background:#f8fafc}
.sv-group__top{display:flex;justify-content:space-between;gap:6px;font-size:12.5px;font-weight:600}
.sv-group__pct{font-variant-numeric:tabular-nums;font-size:15px;font-weight:700}
.sv-group__sub{font-size:11.5px;color:#475569;margin-top:4px}
.sv-bar{position:relative;display:block;height:8px;border-radius:4px;background:#e2e8f0;margin-top:6px;overflow:hidden}
.sv-bar__w{position:absolute;inset:0 auto 0 0;background:#cbd5e1}
.sv-bar__e{position:absolute;inset:0 auto 0 0;background:#16a34a}
.sv-table{width:100%;border-collapse:collapse;font-size:12.5px}
.sv-table th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;border-bottom:1px solid #e2e8f0;padding:6px}
.sv-table td{border-bottom:1px solid #f1f5f9;padding:7px 6px;vertical-align:top}
.sv-num{white-space:nowrap;font-variant-numeric:tabular-nums}
.sv-crit{font-weight:600}
.sv-parent td{background:#f8fafc;border-top:1px solid #e2e8f0}
.sv-parent .sv-crit{font-weight:700}
.sv-sub .sv-crit{font-weight:500;padding-left:14px;position:relative}
.sv-sub__mark{position:absolute;left:0;color:var(--mute,#64748b)}
.sv-sub--info td{color:#475569}
.sv-ev{color:#64748b;font-size:11.5px;margin-top:2px}
.sv-pill{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11.5px;font-weight:600;white-space:nowrap}
.sv-pill--strong{background:#dcfce7;color:#166534}.sv-pill--partial{background:#fef3c7;color:#92400e}.sv-pill--none{background:#fee2e2;color:#991b1b}
.sv-sw{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.sv-sw__col{border-radius:10px;padding:8px 12px;font-size:12.5px}
.sv-sw__col ul{margin:4px 0 0;padding-left:18px}
.sv-sw__col--good{background:#f0fdf4;border:1px solid #bbf7d0}
.sv-sw__col--bad{background:#fef2f2;border:1px solid #fecaca}
.sv-sw__t{font-weight:700;font-size:12.5px}
.sv-comp{margin-top:12px;border-radius:10px;padding:8px 12px;font-size:12.5px}
.sv-comp p{margin:2px 0}
.sv-comp ul{margin:4px 0 0;padding-left:18px;list-style:none}
.sv-comp__t{font-weight:700}
.sv-comp--good{background:#f0fdf4;border:1px solid #bbf7d0}
.sv-comp--warn{background:#fffbeb;border:1px solid #fde68a}
.sv-comp--bad{background:#fef2f2;border:1px solid #fecaca}
.sv-muted{color:#64748b}
.sv-note{font-size:11.5px;color:#64748b;margin:10px 0 0}
.sv-score{position:relative;display:inline-flex;align-items:baseline;gap:1px;border-radius:999px;padding:2px 9px;font-weight:700;font-size:13px;cursor:help;outline-offset:2px;white-space:nowrap}
.sv-score--large{font-size:17px;padding:3px 12px}
.sv-score__of{font-size:.75em;opacity:.75}
.sv-score__i{font-size:.75em;margin-left:4px;opacity:.7}
.sv-score--low{background:#fee2e2;color:#991b1b}.sv-score--mid{background:#fef3c7;color:#92400e}.sv-score--high{background:#dcfce7;color:#166534}
.sv-tip{display:none;position:absolute;z-index:2147483600;top:calc(100% + 6px);left:0;width:min(360px,80vw);background:#0f172a;color:#f8fafc;border-radius:8px;padding:10px 12px;font-size:12px;font-weight:400;line-height:1.45;white-space:normal;text-align:left;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.sv-tip strong{display:block;margin-bottom:4px;font-size:12.5px}
.sv-tip__l{display:block;margin-top:3px}
.sv-score:hover .sv-tip,.sv-score:focus .sv-tip,.sv-score:focus-within .sv-tip{display:block}
.sv-advice{border-radius:10px;padding:10px 12px;margin:0 0 12px;text-align:left}
.sv-advice--low{background:#fef2f2;border:1px solid #fecaca}
.sv-advice--mid{background:#fffbeb;border:1px solid #fde68a}
.sv-advice--high{background:#f0fdf4;border:1px solid #bbf7d0}
.sv-advice__head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sv-advice__verdict{font-weight:800;font-size:15px}
.sv-advice--low .sv-advice__verdict{color:#991b1b}
.sv-advice__why{margin-top:8px;font-size:13px}
.sv-advice__why ul,.sv-advice__how ul{margin:4px 0 0;padding-left:18px}
.sv-advice__why li{margin-bottom:3px}
.sv-advice__how{margin-top:6px;font-size:12px}
.sv-advice__how summary{cursor:pointer;font-weight:600}
@media (max-width:640px){.sv-sw{grid-template-columns:1fr}.sv-table th:nth-child(2),.sv-table td:nth-child(2){display:none}}
[data-theme="dark"] .sv-card{background:#0f172a;border-color:#334155}
[data-theme="dark"] .sv-group{background:#1e293b;border-color:#334155}`;

  function placeTip(e) {
    const sc = e.target && e.target.closest && e.target.closest(".sv-score");
    if (!sc) return;
    const tip = sc.querySelector(".sv-tip");
    if (!tip) return;
    const r = sc.getBoundingClientRect();
    const w = Math.min(360, window.innerWidth - 16);
    tip.style.position = "fixed";
    tip.style.width = w + "px";
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    tip.style.top = (r.bottom + 6) + "px";
    requestAnimationFrame(() => {
      const h = tip.offsetHeight;
      if (r.bottom + 6 + h > window.innerHeight - 8 && r.top - 6 - h > 8) tip.style.top = (r.top - 6 - h) + "px";
    });
  }

  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("svCss")) return;
    const st = document.createElement("style");
    st.id = "svCss";
    st.textContent = CSS;
    document.head.appendChild(st);
    document.addEventListener("mouseover", placeTip);
    document.addEventListener("focusin", placeTip);
  }

  const api = { normalise, structure, category, breakdown, compliance, reasons, explain, scoreOf, badge, badgeModel, badgeHtml, adviceHtml,
    section, sectionModel, sectionViewHtml, injectCss, esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) {
    root.ScoringView = api;
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", injectCss);
      else injectCss();
    }
  }
})(typeof window !== "undefined" ? window : null);
