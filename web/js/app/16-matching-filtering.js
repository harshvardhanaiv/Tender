// ── Word-level matching ──────────────────────────────────────────────────────────────────────
// "software development" must find "Development of a software platform", and a row that contains neither
// word (a portal's loose fuzzy hit, e.g. a boiler contract) must not be shown. A comma separates
// alternatives ("software, dashboard" = software OR dashboard); within one alternative every word must appear.
const QUERY_STOPWORDS = new Set(["and", "the", "for", "of", "in", "to", "a", "an", "with", "on", "services", "service"]);

function queryWordStem(w) {
  return w.length > 5 ? w.replace(/(ing|ed|es|s)$/, "") : w.replace(/s$/, "");
}

// Returns [[stem, ...], ...]: one array of word stems per comma-separated alternative.
// "software OR cloud NOT legacy -hardware": OR (upper case or "|") is the comma alternative, NOT word / -word excludes.
function splitQueryOperators(query) {
  const raw = String(query || "");
  const excludes = [];
  const text = raw
    .replace(/(^|\s)(?:NOT\s+|-)("[^"]+"|[^\s,;]+)/g, (m, lead, term) => { excludes.push(term.replace(/"/g, "").toLowerCase()); return lead; })
    .replace(/\s+OR\s+/g, ", ");
  return { text, excludes: excludes.filter(Boolean) };
}

// "M&E", "R&D", "A&E", "O&M": letters joined by "&" are one word. Split apart they were "m" and "e", too short to search for,
// so an "M&E" search matched nothing on the page while the server counted every notice with words starting m and e
// (3 Dec 2026). Applied to the search and to the row text alike, so "m&e", "M & E" and "m&amp;e" all become "mx26xe".
function joinAbbrev(text) {
  const t = String(text || "");
  if (!t.includes("&")) return t; // no "&", nothing to join: skips the costly expression on almost every row (TF-R2, F6)
  return t.replace(/(^|[^a-z0-9])([a-z0-9]{1,2})\s*(?:&amp;|&#0*38;|&)\s*([a-z0-9]{1,2})(?=$|[^a-z0-9])/g, "$1$2x26x$3");
}

// The page re-checks every row against the same search on every poll (TF-R2, F6: 96 shown of several thousand rows froze the
// page for ~45 s). What depends only on the search, or only on a notice's own text, is worked out once and remembered.
var _MATCH_MEMO = { alts: new Map(), ops: new Map(), stemRx: new Map(), text: new Map() };
function _memo(map, key, make, max = 500) {
  if (!map) return make();
  if (map.has(key)) return map.get(key);
  const v = make();
  if (map.size >= max) map.clear();
  map.set(key, v);
  return v;
}

function queryAlternatives(query) {
  return _memo(_MATCH_MEMO && _MATCH_MEMO.alts, String(query || ""), () => _queryAlternatives(query));
}

function _queryAlternatives(query) {
  return joinAbbrev(splitQueryOperators(query).text.toLowerCase())
    .split(/[,;|]+/)
    .map((part) => {
      const all = part.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
      const kept = all.filter((w) => !QUERY_STOPWORDS.has(w));
      // A term made only of ignored words ("services" in "construction, services, analytics") is still what the reader
      // asked for: it is matched as typed. It was dropped, so its rows were removed from the list while the term chip
      // counted them as "+2,193 hidden" with no filter on (live, 9 Dec). "of" / "and" on their own stay ignored.
      if (!kept.length && all.some((w) => w.length >= 4)) return all.filter((w) => w.length >= 3).map(queryWordStem);
      return kept.map(queryWordStem);
    })
    .filter((words) => words.length);
}

// A search word's stem inside the row text. A short stem ("car" for "cars") must be a whole word with an ordinary ending, otherwise it is
// found inside "cardio", "care", "carpet" and "Scarborough" (Re-test 6: "cars" listed a cardio contract). Longer stems still match inside a word.
function stemInText(hay, w) {
  if (w.length > 4) return hay.includes(w);
  if (!hay.includes(w)) return false;
  const rx = _memo(_MATCH_MEMO && _MATCH_MEMO.stemRx, w, () => new RegExp("(^|[^a-z0-9])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(s|es|ed|ing|er|ers)?($|[^a-z0-9])"));
  return rx.test(hay);
}

// A one-word search as typed. When its stem is short ("roofing" -> "roof") it must start a word, "re" allowed ("reroofing"):
// a plain "contains" found it inside "Future-Proofing" and listed a sports notice as a title match (UX test 28 Dec).
function textHasQuery(text, q) {
  if (!text.includes(q)) return false;
  if (/[^a-z0-9]/.test(q) || queryWordStem(q).length > 4) return true;
  return new RegExp("(^|[^a-z0-9])(re)?" + q).test(text);
}

function rowSearchText(row) {
  if (!row) return "";
  // A poll brings fresh row objects for the same notices: remembered by the notice and its text, not by the object
  const d = String(row.description || "");
  const key = `${row.source || ""}|${row.resource_id || row.id || ""}|${row.title || row.tender_title || row.name || ""}|${d.length}:${d.slice(0, 40)}:${d.slice(-40)}|${row.contracting_authority || ""}|${row.supplier_name || ""}|${row.awarded_supplier || ""}`;
  return _memo(_MATCH_MEMO && _MATCH_MEMO.text, key, () => _rowSearchText(row), 20000);
}

function _rowSearchText(row) {
  const parts = [
    row.title, row.tender_title, row.name, row.description, row.abstract, row.procurement_description,
    row.summary, row.scope, row.contracting_authority, row.authority_name, row.buyer, row.cpv_description,
    row.cpv_codes_text, row.supplier_name, row.awarded_supplier,
  ];
  return joinAbbrev(parts.map((f) => extractTextFromField(f)).join(" ").toLowerCase());
}

// Release 7: a title word one letter away from a search word counts as a title match ("Matthewsgreen" finds the buyer's own
// "Mathewsgreen"). Only words of 6+ letters, so short words are never guessed.
function oneEditApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const d = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i);
    return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
  }
  const [sh, lg] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < sh.length && sh[i] === lg[i]) i++;
  return sh.slice(i) === lg.slice(i + 1);
}

function fuzzyTitleWords(title, words) {
  const tw = String(title || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  return words.some((w) => w.length >= 6 && tw.some((t) => t.length >= 5 && oneEditApart(w, t)
    && !(t.length === w.length + 1 && t.endsWith(w))));   // "proofing" is a word of its own, not "roofing" mistyped
}

// "all" when some alternative has every word in the row, "some" when only some of the words appear, else "none".
function wordMatchLevel(row, query, titleOnly) {
  const alts = queryAlternatives(query);
  if (!alts.length) return "none";
  const hay = titleOnly ? joinAbbrev(String(row.title || row.tender_title || row.name || "").toLowerCase()) : rowSearchText(row);
  const { excludes } = splitQueryOperators(query);
  if (excludes.length && excludes.some((x) => hay.includes(x))) return "none";
  const titleHay = joinAbbrev(String(row.title || row.tender_title || row.name || "").toLowerCase());
  let some = false;
  for (const words of alts) {
    const hits = words.filter((w) => stemInText(hay, w));
    if (hits.length === words.length) {
      if (!row._match_reason) row._match_reason = words.every((w) => stemInText(titleHay, w) || fuzzyTitleWords(titleHay, [w])) ? "title" : "scope text";
      return "all";
    }
    if (hits.length) some = true;
  }
  return some ? "some" : "none";
}

// A searched word used in another sense (live retest 16 Dec: "cleaning" listed an energy project in Cambodia for its "clean
// energy"). The word followed by one of these does not count, unless that next word was searched too. Kept the same as
// OTHER_SENSE in tender_app/tender_index.py, which judges the stored notices the same way.
const OTHER_SENSE = {
  clean: ["energy", "air", "power", "growth", "heat", "heating", "hydrogen", "fuel", "fuels", "tech", "technology",
          "technologies", "transport", "vehicle", "vehicles", "electricity", "cooking", "water", "economy",
          "investment", "investments", "industry", "industries", "steel", "skies", "slate", "sheet", "break",
          "bill", "audit", "data"],
};
// The opening of a description, where it says what the work is. Live retest 17 Dec, 7.2: at 1,200 characters a short
// description counted whole, so "carrying out routine day to day cleaning" (Bristol Tennis Court Operator) and "leaving the
// site clean" (Installation of New Footpath) listed both under "cleaning". Deeper down one mention counts in a listed
// lot ("Lot 4: window cleaning").
const ABOUT_LEAD_CHARS = 200;
const ABOUT_LOT_RX = /\blots?\s*\d+[a-z]?\b[^.\n]{0,60}$/;

function _wordRx(w, others) {
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const body = w.length > 4 ? esc + "(?!ly(?![a-z]))[a-z]*" : esc + "(?:s|es|ed|ing|er|ers)?(?=$|[^a-z0-9])";
  const not = others.length ? "(?!\\s+(?:" + others.join("|") + ")(?![a-z]))" : "";
  return new RegExp("(^|[^a-z0-9])" + body + not, "g");
}

// Is the notice about the search, or does its description only mention it in passing? For one comma term, every word is
// in the title, the buyer or the CPV text, or opens the description, or is in it twice or more. A row that shows no form
// of a word at all is not judged here (the portal matched text the row does not carry). The same rule as is_about() on
// the server, which already filters the stored notices; this one covers the rows the portals return live.
function _phraseIn(text, words) {
  const parts = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[a-z]*");
  return new RegExp("\\b" + parts.join("[^a-z0-9]+") + "\\b").test(text);
}

function aboutSearch(row, query) {
  const alts = queryAlternatives(query);
  if (!alts.length) return true;
  const head = joinAbbrev([row.title, row.tender_title, row.name, row.contracting_authority, row.authority_name, row.buyer,
    row.cpv_description, row.cpv_codes_text].map((f) => extractTextFromField(f)).join(" ").toLowerCase());
  const desc = joinAbbrev([row.description, row.abstract, row.procurement_description, row.summary, row.scope]
    .map((f) => extractTextFromField(f)).join(" ").toLowerCase());
  let judged = false;
  for (const words of alts) {
    let strong = false;
    for (const w of words) {
      const others = (OTHER_SENSE[w] || []).filter((n) => !words.includes(n) && !words.includes(queryWordStem(n)));
      // any mention, in another sense too ("clean energy", "cleanly"), shows the word is there, so the row is judged
      if (new RegExp("[^a-z0-9]" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(" " + head + " " + desc)) judged = true;
      const inHead = _wordRx(w, others).test(head);
      const found = [...desc.matchAll(_wordRx(w, others))];
      if (!inHead && !found.length) continue;   // not on the row at all: the portal matched text it does not carry
      if (inHead || found.length >= 2 || (found.length === 1 && (found[0].index < ABOUT_LEAD_CHARS
        || ABOUT_LOT_RX.test(desc.slice(Math.max(0, found[0].index - 80), found[0].index))))) strong = true;
    }
    // One of the words shown is in its title, buyer or lead (or twice in the text), or the words come together as the phrase
    // searched. A "clean energy" search keeps "Power Purchase Agreement" (energy in the title, "clean energy" further down) in
    // the main list, where requiring every word in the title or lead had sent it to the weaker matches (live retest of #152).
    if ((strong || (words.length > 1 && _phraseIn(head + " " + desc, words)))) return true;
  }
  return !judged;
}

// Do the words of one phrase stand together in the text, in any order ("development of 40 residential units" for
// "residential development")? Words are stems, so "developments" counts.
function wordsTogether(text, words) {
  if (!words.every((w) => text.includes(w))) return false;   // cheap first test: most rows stop here
  const at = words.map(() => -1);
  const tokens = text.match(/[a-z0-9]+/g) || [];
  for (let i = 0; i < tokens.length; i++) {
    let hit = false;
    for (let j = 0; j < words.length; j++) {
      if (words[j].length > 4 ? tokens[i].startsWith(words[j]) : stemInText(tokens[i], words[j])) { at[j] = i; hit = true; }
    }
    if (hit && at.every((p) => p >= 0) && Math.max(...at) - Math.min(...at) <= 7) return true;
  }
  return false;
}

// "Find tenders for <company>" picked these words itself, so a tender is listed only when it is about one of them: a phrase
// counts when its words stand together, not when one of them turns up somewhere ("OpenText Support (Development, ...)" was
// listed for "estate development", client report 29 Dec). A title-only row the portal found for a one-word trade keeps the
// portal's say-so. The rest stay one click away, with the weaker matches.
function fitsProfileSearch(row, terms) {
  const mine = Array.isArray(row.matched_terms) ? row.matched_terms : terms;
  const titleOnly = extractTextFromField(row.description || row.abstract || row.summary || row.scope).length <= 40;
  const text = rowSearchText(row);
  return terms.some((term) => {
    const words = queryAlternatives(term)[0] || [];
    if (words.length > 1) return wordsTogether(text, words);
    return words.length === 1 && (stemInText(text, words[0]) || (titleOnly && mine.includes(term)));
  });
}

// Does this row belong to one term of a comma search? The server lists the terms it found in
// `matched_terms`; otherwise the row's own text decides.
function rowHasTerm(row, term) {
  if (Array.isArray(row.matched_terms) && row.matched_terms.includes(term)) return true;
  let words = (queryAlternatives(term)[0]) || [];
  // a term made only of ignored words ("services") still has to count the rows that contain it
  if (!words.length) words = String(term || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2).map(queryWordStem);
  if (!words.length) return false;
  const hay = rowSearchText(row);
  return words.every((w) => stemInText(hay, w));
}

// One poll draws the list several times over (the total, the table, the "hidden by" counts): each row is checked against the
// search once per task, then the answer and its reason are reused (TF-R2, F6).
var _keywordMemo = null;
var _countyMemo = null;
function matchRowToKeyword(row, query, scope = "all") {
  if (!row || typeof row !== "object") return _matchRowToKeyword(row, query, scope);
  if (!_keywordMemo) {
    _keywordMemo = new WeakMap();
    setTimeout(() => { _keywordMemo = null; }, 0);
  }
  const k = `${query}\u0001${scope}\u0001${state.keywordScope || ""}`;
  let mine = _keywordMemo.get(row);
  if (!mine) { mine = new Map(); _keywordMemo.set(row, mine); }
  const hit = mine.get(k);
  if (hit) { row._match_reason = hit.reason; return hit.ok; }
  const ok = _matchRowToKeyword(row, query, scope);
  mine.set(k, { ok, reason: row._match_reason });
  return ok;
}

function _matchRowToKeyword(row, query, scope = "all") {
  if (!row) return false;
  row._match_reason = null;

  const parsed = parseKeywordQuery(query, scope || state.keywordScope || "all");
  const q = parsed.query.toLowerCase();
  if (!q || q === "all" || q === "*") return true;

  const effectiveScope = parsed.scope;

  // 1. Check Title
  const checkTitle = () => {
    const title = (row.title || row.tender_title || row.name || "").toLowerCase();
    if (textHasQuery(title, q)) {
      if (!row._match_reason) row._match_reason = "title";
      return true;
    }
    if (q.length >= 6 && !/\s/.test(q) && fuzzyTitleWords(title, [q])) {
      if (!row._match_reason) row._match_reason = "title";
      return true;
    }
    return false;
  };

  // 2. Check Supplier / Winning Company Name & Subcontractors
  const checkSupplier = () => {
    const supplierFields = [
      row.supplier_name,
      row.awarded_supplier,
      row.awarded_to,
      row.winner,
      row.winning_bidder,
      row.contractor,
      row.company_name,
      row.supplier,
      row.suppliers,
      row.awards
    ];
    for (const f of supplierFields) {
      const text = extractTextFromField(f).toLowerCase();
      if (text && text.includes(q)) {
        if (!row._match_reason) row._match_reason = "supplier name";
        return true;
      }
    }
    const subFields = [
      row.subcontractor,
      row.subcontractors,
      row.framework_members,
      row.framework_suppliers,
      row.consortium_members
    ];
    for (const f of subFields) {
      const text = extractTextFromField(f).toLowerCase();
      if (text && text.includes(q)) {
        if (!row._match_reason) row._match_reason = "subcontractor";
        return true;
      }
    }
    return false;
  };

  // 3. Check Contracting Authority / Buyer Name
  const checkBuyer = () => {
    const authFields = [
      row.contracting_authority,
      row.authority_name,
      row.authority,
      row.buyer,
      row.buyer_name,
      row.published_by,
      row.customer_name
    ];
    for (const f of authFields) {
      const text = extractTextFromField(f).toLowerCase();
      if (text && text.includes(q)) {
        if (!row._match_reason) row._match_reason = "authority";
        return true;
      }
    }
    return false;
  };

  // 4. Check Full Description / Scope Text
  const checkScope = () => {
    const descFields = [
      row.description,
      row.abstract,
      row.procurement_description,
      row.summary,
      row.scope,
      row.full_text,
      row.lots_breakdown,
      row.details
    ];
    for (const f of descFields) {
      const text = extractTextFromField(f).toLowerCase();
      if (text && textHasQuery(text, q)) {
        if (!row._match_reason) row._match_reason = "scope text";
        return true;
      }
    }
    return false;
  };

  if (effectiveScope === "title") {
    return checkTitle() || wordMatchLevel(row, q, true) === "all";
  }
  if (effectiveScope === "supplier") {
    return checkSupplier();
  }
  if (effectiveScope === "buyer") {
    return checkBuyer();
  }

  // Default: "all" fields in priority order
  if (checkTitle()) return true;
  if (checkSupplier()) return true;
  if (checkBuyer()) return true;
  if (checkScope()) return true;
  // Not the exact phrase anywhere: accept a row that has every word of the search.
  if (wordMatchLevel(row, q, false) === "all") return true;

  return false;
}

// The results total, the table and the portal line each ask for the filtered list while one poll is drawn (TF-R2, F6: the page
// froze on big result sets). The most recent answer is reused for the same rows and the same settings, within the same task only:
// a caller that changes a filter to count what it hides gets a fresh answer, and so does the call that puts the filter back.
var _filteredMemo = null; // var: the page asks for the list before this line has run
function _filterStateKey() {
  const bits = [];
  for (const k of Object.keys(state)) {
    if (k === "rows" || k === "meta") continue;
    const v = state[k];
    if (v == null || typeof v !== "object") { if (typeof v !== "function") bits.push(k + "=" + String(v)); }
    else if (Array.isArray(v) && v.length < 300 && v.every((x) => x == null || typeof x !== "object")) bits.push(k + "=[" + v.join("|") + "]");
  }
  try { if (_selectedPortals) bits.push("portals=" + [..._selectedPortals].join("|")); } catch (_) { /* not set up yet */ }
  return bits.join("\n");
}
// Filtering also leaves labels on each row (why it matched, loose or partial match, distance). Every answer keeps a copy of
// them, and an answer reused after a different one puts its own back, so each call leaves the rows exactly as working the list
// out again would.
const _ROW_FLAGS = ["_match_reason", "_distance", "_loose", "_partial", "_unchecked"];
function filteredAndSortedRows() {
  const key = _filterStateKey();
  const rows = state.rows || [];
  let m = _filteredMemo;
  if (!m || m.rows !== state.rows || m.n !== rows.length) {
    if (!m) setTimeout(() => { _filteredMemo = null; }, 0);
    m = _filteredMemo = { rows: state.rows, n: rows.length, entries: new Map(), applied: null };
  }
  const hit = m.entries.get(key);
  if (hit) {
    if (m.applied !== key) {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], f = hit.flags[i];
        if (r && f) for (let j = 0; j < _ROW_FLAGS.length; j++) r[_ROW_FLAGS[j]] = f[j];
      }
      m.applied = key;
    }
    return hit.out.slice();
  }
  const out = _filteredAndSortedRows();
  const flags = rows.map((r) => (r && typeof r === "object" ? _ROW_FLAGS.map((k) => r[k]) : null));
  if (m.entries.size >= 8) m.entries.clear();
  m.entries.set(key, { out, flags });
  m.applied = key;
  return out.slice();
}

function _filteredAndSortedRows() {
  let rows = state.rows;

  // If a single tender was loaded directly from an email link or deep link, always display it
  if (state.isDirectTenderView || (state.rows.length === 1 && state.directTenderKey)) {
    return [...state.rows];
  }

  // Filter by keyword search (title, supplier, subcontractor, framework, authority, scope/description)
  const qStr = (state.q || "").trim();
  const parsedKeyword = parseKeywordQuery(qStr, state.keywordScope || "all");
  if (parsedKeyword.query && parsedKeyword.query.toLowerCase() !== "all" && parsedKeyword.query !== "*") {
    const profileTerms = parsedKeyword.scope === "all" && typeof profileSearchFor === "function" && profileSearchFor(qStr)
      ? (typeof SearchCache !== "undefined" ? SearchCache.splitTerms(parsedKeyword.query) : [parsedKeyword.query]) : null;
    const listed = (row) => {
      row._loose = false;
      row._partial = false;
      row._unchecked = false;
      // the server judged a stored notice a passing mention ("Installation of New Footpath" for "cleaning"): it is listed with
      // the weaker matches rather than dropped, so it can still be found (live retest of #152)
      if (parsedKeyword.scope === "all" && row.passing_mention) {
        if (!state.showLooseMatches) return false;
        row._loose = true;
        return true;
      }
      if (matchRowToKeyword(row, parsedKeyword.query, parsedKeyword.scope)) {
        // found only in the description, and only in passing: listed with the loose matches (live retest 16 Dec, 8.1)
        if (parsedKeyword.scope === "all" && row._match_reason === "scope text" && !aboutSearch(row, parsedKeyword.query)) {
          if (!state.showLooseMatches) return false;
          row._loose = true;
        }
        return true;
      }
      // The portal returned this row for the search itself, so it is a hit even though the word is not in the fields shown
      // (all-fields searches only: a title / supplier / buyer search is exactly about those fields).
      // A single-word search keeps every portal hit; with several words a hit must contain at least one of
      // them, otherwise it is a loose fuzzy result (a "software development" search returning a boiler contract).
      if (parsedKeyword.scope === "all" && row._portal_hit) {
        // A comma search is judged term by term, exactly as that term would be on its own: the terms this row
        // was found for (or all of them when the row does not say) decide, so "services, housing" keeps every
        // row a plain "services" search keeps.
        const allTerms = typeof SearchCache !== "undefined" ? SearchCache.splitTerms(parsedKeyword.query) : [parsedKeyword.query];
        const mine = Array.isArray(row.matched_terms) ? allTerms.filter((t) => row.matched_terms.includes(t)) : [];
        const relevant = mine.length ? mine : allTerms;
        const wordCount = (t) => queryAlternatives(t).reduce((n, w) => n + w.length, 0);
        const multi = relevant.every((t) => wordCount(t) > 1);
        if (multi) {
          const level = relevant.map((t) => wordMatchLevel(row, t, false))
            .reduce((best, l) => (l === "all" || best === "all" ? "all" : (l === "some" || best === "some" ? "some" : "none")), "none");
          // title-only portals (no description on the row) may have matched on text we cannot see, so a partial
          // word match is tolerated there; a row with a description that lacks the words is simply off-topic.
          // GCA agreements are searched on their full agreement page, while the row carries only the short summary from the
          // list: a several-word search it returns ("clean energy" → Vehicle Charging Infrastructure, local re-test 3.4) is
          // treated like a title-only portal's, listed last as unconfirmed rather than hidden.
          const fullTextPortal = /^gca/.test(String(row.source || ""));
          const hasDesc = !fullTextPortal && extractTextFromField(row.description || row.abstract || row.summary || row.scope).length > 40;
          // A row with some of the words is a partial match: it stays in the list, ranked after the full matches
          // (Re-test 4 TN2: 37 of 38 open tenders sat behind "weaker matches"). Only a row with none of them is collapsed.
          if (level === "some" && hasDesc) row._partial = true;
          else if (level === "none" && !hasDesc) {
            // A title-only portal (Public Contracts Scotland, Find a Tender lists) matched this on notice text the table does not show
            // ("Making Data Count for NHS" for "business intelligence", Re-test 5 TN2): it stays in the list, ranked after the others.
            row._partial = true;
            row._unchecked = true;   // counted apart from the partial matches: nothing on the row shows why the portal returned it
          } else if (level === "none") {
            if (!state.showLooseMatches) return false;
            row._loose = true;   // its own description lacks the words: shown only when asked for, after the real matches
          }
        } else if (relevant.every((t) => wordMatchLevel(row, t, false) === "none")) {
          if (extractTextFromField(row.description || row.abstract || row.summary || row.scope).length <= 40) {
            // a one-word search: a title-only row that shows no sign of the word is the portal's say-so, so it is listed last and counted as unconfirmed
            row._partial = true;
            row._unchecked = true;
          } else {
            // its own description lacks the word ("Installation of New Footpath" for "cleaning", live retest 16 Dec, 8.1):
            // shown only with the loose matches, as a several-word search already does
            if (!state.showLooseMatches) return false;
            row._loose = true;
          }
        }
        row._match_reason = "portal";
        return true;
      }
      return false;
    };
    rows = rows.filter((row) => {
      if (!listed(row)) return false;
      if (profileTerms && !row._loose && !fitsProfileSearch(row, profileTerms)) {
        if (!state.showLooseMatches) return false;
        row._loose = true;
      }
      return true;
    });
  } else {
    for (const r of rows) {
      if (r) r._match_reason = null;
    }
  }

  // One term of a comma search picked from the chips above the results
  if (state.termFilter && queryAlternatives(parsedKeyword.query).length > 1) {
    rows = rows.filter((row) => rowHasTerm(row, state.termFilter));
  }

  // Filter by active selected portals / countries
  let activePortalSet = null;
  if (_selectedPortals && _selectedPortals.size > 0) {
    activePortalSet = new Set(_selectedPortals);
  }
  if (state.managedCountries && state.managedCountries.length > 0) {
    const validCountryPortals = new Set(
      PORTALS.filter(p => state.managedCountries.includes(p.country)).map(p => p.id)
    );
    if (activePortalSet) {
      activePortalSet = new Set([...activePortalSet].filter(id => validCountryPortals.has(id)));
    } else {
      activePortalSet = validCountryPortals;
    }
  }

  const allowedByCounty = countyAllowedPortals();
  if (allowedByCounty) {
    activePortalSet = new Set([...(activePortalSet || PORTALS.map(p => p.id))].filter(id => allowedByCounty.has(id)));
  }
  if (activePortalSet) {
    rows = rows.filter((row) => row.source && activePortalSet.has(row.source));
  } else if (state.sourceFilter && state.sourceFilter !== "all") {
    rows = rows.filter((row) => row.source === state.sourceFilter);
  }

  // Filter by UK / Ireland Counties
  if (activeCountySelection().length > 0 && typeof matchRowToCounties === "function") {
    const picked = activeCountySelection();
    const pickedKey = picked.join("|");
    if (!_countyMemo) {
      _countyMemo = new WeakMap();
      setTimeout(() => { _countyMemo = null; }, 0);
    }
    const memo = _countyMemo;
    rows = rows.filter((row) => {
      // checked once per row per task, however often the list is drawn (TF-R2, F6)
      const was = row && typeof row === "object" ? memo.get(row) : null;
      if (was && was.key === pickedKey) return was.ok;
      const ok = matchRowToCounties(row, picked);
      if (row && typeof row === "object") memo.set(row, { key: pickedKey, ok });
      return ok;
    });
  }

  // Within N miles of the reader's own place.
  if (typeof distanceFilterOn === "function" && distanceFilterOn()) {
    const hidden = { unknown: 0, partly: 0 };
    rows = rows.filter((row) => {
      row._distance = TenderDistance.evaluate(tenderLocator.get(row), state.distanceOrigin, state.distanceMiles);
      if (row._distance.state === "out") return false;
      if (state.distanceIncludeUnknown === false && row._distance.state === "unknown" && tenderLocator.asked(row)) {
        hidden.unknown += 1;
        return false;
      }
      if (state.distanceStrict && row._distance.partly) {
        hidden.partly += 1;
        return false;
      }
      return true;
    });
    state.distanceHidden = hidden;
  } else {
    state.distanceHidden = null;
    for (const r of rows) {
      if (r && r._distance) delete r._distance;
    }
  }

  // Filter out location not stated when toggle is enabled
  const beforeUnstated = rows.length;
  if (state.hideLocationNotStated && activeCountySelection().length > 0) {
    // A notice the county filter placed by its buyer (Kent County Council) is shown, whatever its own location says (TF-R1)
    const counties = activeCountySelection();
    rows = rows.filter((row) => (typeof placedByBuyer === "function" && placedByBuyer(row, counties))
      || (!row.location_not_stated && (typeof isLocationUnstated !== "function" || !isLocationUnstated(row))));
  }
  state.unstatedHidden = beforeUnstated - rows.length;
  renderUnstatedHiddenHint(state.unstatedHidden);

  // Filter by estimated value range
  if (state.valueMin != null || state.valueMax != null) {
    rows = rows.filter((row) => {
      const n = parseValueNum(row);
      if (n === -1) return state.valueIncludeUnstated !== false;
      if (state.valueMin != null && n < state.valueMin) return false;
      if (state.valueMax != null && n > state.valueMax) return false;
      return true;
    });
  }

  // Release 7: say so when the Opportunities tab hides closed matches, as Matthewsgreen (closed 8 Nov) was hidden.

  // Filter by status (Opportunities vs Awards)
  if (state.statusFilter !== "all") {
    rows = rows.filter(row => {
      const isClosed = isClosedTender(row);
      if (state.statusFilter === "opportunities") {
        return !isClosed;
      } else if (state.statusFilter === "awards") {
        return isClosed && !isOnlyPastDeadline(row);
      }
      return true;
    });
  }

  if (state.dateFilterPreset !== "all") {
    rows = rows.filter(row => {
      if (state.dateFilterPreset === "custom") {
        if (state.dateFilterValueMin === null || state.dateFilterValueMax === null) return true;
        const dateStr = state.dateFilterType === "published"
          ? row.date_published
          : (row.deadline_date || row.submission_deadline);
        const parsed = parseDate(dateStr);
        if (!parsed) return true;
        const rowDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
        const dMin = new Date(state.dateFilterValueMin);
        const filterDayMin = new Date(dMin.getFullYear(), dMin.getMonth(), dMin.getDate()).getTime();
        const dMax = new Date(state.dateFilterValueMax);
        const filterDayMax = new Date(dMax.getFullYear(), dMax.getMonth(), dMax.getDate()).getTime();
        return rowDay >= filterDayMin && rowDay <= filterDayMax;
      } else {
        const limitDays = parseInt(state.dateFilterPreset);
        if (isNaN(limitDays)) return true;

        if (state.dateFilterType === "deadline") {
          const days = row.days_until_deadline;
          // Submission deadline within next N days
          return days !== null && days >= 0 && days <= limitDays;
        } else {
          // Date published within last N days
          const parsed = parseDate(row.date_published);
          if (!parsed) return false;
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const parsedDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
          const diffTime = today.getTime() - parsedDay.getTime();
          const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
          return diffDays >= 0 && diffDays <= limitDays;
        }
      }
    });
  }

  // Filter by minimum fit score (only when a profile is active)
  if (state.fitMin != null && fitActive()) {
    rows = rows.filter((row) => {
      const fit = getRowFit(row);
      return fit && fit.score >= state.fitMin;
    });
  }

  const shouldGroup = shouldGroupMatchRoles(rows, parsedKeyword.scope, parsedKeyword.query);
  const copy = [...rows];
  copy.sort((a, b) => {
    if (!!a._loose !== !!b._loose) return a._loose ? 1 : -1;
    if (!!a._partial !== !!b._partial) return a._partial ? 1 : -1;
    if (shouldGroup) {
      const roleA = getRowMatchRole(a);
      const roleB = getRowMatchRole(b);
      const orderA = roleA ? MATCH_ROLES[roleA].order : MATCH_ORDER_NONE;
      const orderB = roleB ? MATCH_ROLES[roleB].order : MATCH_ORDER_NONE;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
    }

    // Starring ("Watching") intentionally has no effect on sort order here -- it used to
    // unconditionally pin watched rows to the top regardless of the active column sort, which
    // meant e.g. sorting by Title (asc or desc) never actually reordered a starred row.
    if ((state.sort === "fit_deep_desc" || state.sort === "fit_deep_asc") && fitActive()) {
      const da = getRowFit(a)?.score ?? -1;
      const db = getRowFit(b)?.score ?? -1;
      if (da === -1 || db === -1) return (da === -1) - (db === -1);   // unscored rows last either way
      return state.sort === "fit_deep_asc" ? da - db : db - da;
    }
    if (state.sort === "value_asc" || state.sort === "value_desc") {
      const av = parseValueNum(a);
      const bv = parseValueNum(b);
      if (av === -1 && bv === -1) return 0;
      if (av === -1) return 1;
      if (bv === -1) return -1;
      return state.sort === "value_asc" ? av - bv : bv - av;
    }
    if (state.sort === "award_date_desc" || state.sort === "award_date_asc") {
      const parseDt = (r) => {
        const raw = getAwardDate(r);
        if (!raw || raw === "Not available") return -1;
        const d = parseDate(raw) || new Date(raw);
        const t = d ? d.getTime() : -1;
        return isNaN(t) ? -1 : t;
      };
      const da = parseDt(a);
      const db = parseDt(b);
      if (da === -1 && db === -1) return 0;
      if (da === -1) return 1;
      if (db === -1) return -1;
      return state.sort === "award_date_asc" ? da - db : db - da;
    }
    if (state.sort === "duration_asc" || state.sort === "duration_desc") {
      const parseDurDays = (r) => {
        const d = getContractDuration(r);
        if (!d || d === "Not available") return -1;
        const mY = d.match(/(\d+(?:\.\d+)?)\s*year/i);
        if (mY) return Math.round(parseFloat(mY[1]) * 365);
        const mM = d.match(/(\d+(?:\.\d+)?)\s*month/i);
        if (mM) return Math.round(parseFloat(mM[1]) * 30);
        const mD = d.match(/(\d+(?:\.\d+)?)\s*day/i);
        if (mD) return Math.round(parseFloat(mD[1]));
        return -1;
      };
      const da = parseDurDays(a);
      const db = parseDurDays(b);
      if (da === -1 && db === -1) return 0;
      if (da === -1) return 1;
      if (db === -1) return -1;
      return state.sort === "duration_asc" ? da - db : db - da;
    }
    if (state.sort === "title_asc" || state.sort === "title_desc") {
      const ta = (a.title || "").toLowerCase();
      const tb = (b.title || "").toLowerCase();
      return state.sort === "title_asc" ? ta.localeCompare(tb) : tb.localeCompare(ta);
    }
    if (state.sort === "supplier_asc" || state.sort === "supplier_desc") {
      const sa = getAwardedSupplier(a).toLowerCase();
      const sb = getAwardedSupplier(b).toLowerCase();
      if (sa === "not available" && sb === "not available") return 0;
      if (sa === "not available") return 1;
      if (sb === "not available") return -1;
      return state.sort === "supplier_asc" ? sa.localeCompare(sb) : sb.localeCompare(sa);
    }
    if (state.sort === "authority_asc" || state.sort === "authority_desc") {
      const aa = getBuyerAuthority(a).toLowerCase();
      const ab = getBuyerAuthority(b).toLowerCase();
      if (aa === "not available" && ab === "not available") return 0;
      if (aa === "not available") return 1;
      if (ab === "not available") return -1;
      return state.sort === "authority_asc" ? aa.localeCompare(ab) : ab.localeCompare(aa);
    }
    if (state.sort === "days_asc" || state.sort === "days_desc") {
      const da = deadlineSortTime(a), db = deadlineSortTime(b), now = Date.now();
      // open tenders first, then those that have closed, then those with no date, whichever way it is sorted
      const group = (x) => (x === null ? 2 : x < now ? 1 : 0);
      if (group(da) !== group(db)) return group(da) - group(db);
      if (da === null) return 0;
      return state.sort === "days_asc" ? da - db : db - da;
    }
    if (state.sort === "published_asc" || state.sort === "published_desc") {
      const da = parseDate(a.date_published)?.getTime() ?? -1;
      const db = parseDate(b.date_published)?.getTime() ?? -1;
      if (da === -1 && db === -1) return 0;
      if (da === -1) return 1;
      if (db === -1) return -1;
      return state.sort === "published_asc" ? da - db : db - da;
    }
    if (!state.sort) {
      // Default order: newest tender first (rows with no date last); equal dates keep the API order
      const da = parseDate(a.date_published || a.award_date)?.getTime() ?? -1;
      const db = parseDate(b.date_published || b.award_date)?.getTime() ?? -1;
      if (da !== db) {
        if (da === -1) return 1;
        if (db === -1) return -1;
        return db - da;
      }
    }
    return 0; // Stable sort: preserves original API result order
  });
  return copy;
}

function updateSortHeader() {
  const thead = $("resultsHead");
  if (!thead) return;
  if (tableHeaderIsReact()) { drawTableHeader(); return; }

  const activeScope = getActiveTableScope();
  const ths = thead.querySelectorAll("th.th--sortable");
  ths.forEach((th) => {
    const colId = th.getAttribute("data-col");
    const labelSpan = th.querySelector(".sort-label") || th.querySelector(".fit-sort-label");
    if (!labelSpan) return;

    const baseLabel = colId === "fit" ? t("th_ai_fit")
      : colId === "value" ? (activeScope === "all" ? t("th_value") : "Contract Value")
      : colId === "award_date" ? "Award Date"
      : colId === "duration" ? "Contract Duration"
      : colId === "title" ? t("th_title")
      : colId === "supplier" ? "Awarded Supplier"
      : colId === "authority" ? (activeScope === "all" ? t("th_authority") : "Buyer / Authority")
      : colId === "published" ? t("th_published")
      : labelSpan.textContent.replace(/[↑↓↕]/g, "").trim();
    const cleanLabel = String(baseLabel).replace(/\s*[↑↓↕]+\s*$/g, "").trim(); // translations carry their own "↕"

    let arrow = " ↕";
    let isSorted = false;

    if (colId === "fit") {
      isSorted = state.sort === "fit_deep_desc" || state.sort === "fit_deep_asc";
      arrow = state.sort === "fit_deep_asc" ? " ↑" : isSorted ? " ↓" : " ↕";
    } else if (state.sort === `${colId}_asc`) {
      isSorted = true;
      arrow = " ↑";
    } else if (state.sort === `${colId}_desc`) {
      isSorted = true;
      arrow = " ↓";
    }

    labelSpan.textContent = cleanLabel + arrow;
    th.classList.toggle("th--sorted", isSorted);
  });
}

