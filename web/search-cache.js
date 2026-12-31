/* TenderFlow Tender Search: results kept in the browser so a search you have run before shows at once.

   Entries are keyed by search terms, portal scope and county selection (the server filters by county, so rows
   cached for one county choice are not valid for another). A comma-separated search ("software, dashboard") is
   stored whole AND per term, so "software, cyber" can be assembled from earlier "software" and "cyber" searches.
   The cache lives in memory (read synchronously by the search) and is mirrored to IndexedDB so it survives a
   reload. The pure helpers have no DOM or storage and run in Node (tests/search_cache_test.js). */
(function (root) {
  "use strict";

  const MAX_TERMS = 5;
  const MAX_ENTRIES = 20;
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const DB_NAME = "tf_search_cache";
  const STORE = "entries";
  const PREFIX = /^(?:supplier|winner|contractor|buyer|authority|title):\s*/i;

  /* Invisible formatting characters (word joiner U+2060, zero-width space, bidi marks, soft hyphen) removed. Text pasted
     from WhatsApp or Word carries them; they are not whitespace, so trim() kept them and the portals were sent
     "\u2060residential refurbishment". Same as clean_text in tender_app/search_terms.py. */
  const INVISIBLE = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
  function cleanText(text) {
    return String(text == null ? "" : text).replace(INVISIBLE, "");
  }

  /* Same rule as tender_app/search_terms.py: commas separate terms; words with no comma stay together. */
  function splitTerms(query, limit = MAX_TERMS) {
    const text = cleanText(query).trim().replace(PREFIX, "");
    const out = [];
    for (const part of text.split(/[,;]+/)) {
      const term = part.trim().replace(/\s+/g, " ").toLowerCase();
      if (term && term !== "all" && !out.includes(term)) out.push(term);
      if (out.length >= limit) break;
    }
    return out;
  }

  /* The search box takes at most MAX_TERMS comma-separated searches. `text` is the search with anything past the
     fifth term removed (unchanged when it fits); `dropped` lists what was removed, as typed. */
  function capQuery(query) {
    const raw = cleanText(query);
    const seen = new Set();
    const kept = [];
    const dropped = [];
    raw.split(/[,;]+/).forEach((part, i) => {
      const typed = part.trim();
      const term = (i ? typed : typed.replace(PREFIX, "")).replace(/\s+/g, " ").toLowerCase();
      if (!term) return;
      if (term !== "all" && !seen.has(term)) {
        if (seen.size >= MAX_TERMS) { dropped.push(typed); return; }
        seen.add(term);
      }
      kept.push(typed);
    });
    return { text: dropped.length ? kept.join(", ") : raw, dropped };
  }

  function countTerms(query) { return splitTerms(query, Infinity).length; }

  const MAX_PHRASE_WORDS = 6;

  /* Plain warnings about a typed search that will not do what it looks like: more phrases than are searched, or a
     long run of words with no commas (every word has to be in the same notice, so it finds nothing). */
  function queryAdvice(query) {
    const terms = splitTerms(query, Infinity);
    const out = [];
    if (terms.length > MAX_TERMS) {
      const dropped = terms.length - MAX_TERMS;
      out.push(`Only the first ${MAX_TERMS} phrases are searched: ${dropped} more ${dropped === 1 ? "was" : "were"} left out. Run the rest as a separate search.`);
    }
    const long = terms.slice(0, MAX_TERMS).filter((t) => t.split(" ").length > MAX_PHRASE_WORDS);
    if (long.length) {
      const first = long[0].split(" ").slice(0, 5).join(" ");
      out.push(`"${first}…" is one long phrase, so a notice needs all its words. Use short phrases separated by commas (up to ${MAX_TERMS}), and set the area with the county filter.`);
    }
    return out;
  }

  /* A list pasted from an email or document: one phrase per line, bullets removed. A single line is returned only when
     it carried invisible characters (then without them); anything else is left alone (null). */
  function pastedList(text) {
    const raw = String(text == null ? "" : text);
    const clean = cleanText(raw);
    const lines = clean.split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[•·*▪◦‣-]|\d+[.)])\s*/, "").replace(/[,;.\s]+$/, "").trim())
      .filter(Boolean);
    if (lines.length > 1) return lines.join(", ");
    return clean !== raw ? clean : null;
  }

  const FILTER_NAMES = { value: "value range", date: "date range", status: "Opportunities / Awarded tab", fit: "AI match score", county: "county selection", distance: "distance limit" };
  const FILTER_BUTTONS = { value: "Remove the value range", date: "Show any date", status: "Show open and awarded", fit: "Show any match score", distance: "Remove the distance limit" };

  /* The text for "results are in, the filters hide all of them". `hidden` = {total, filters:[{key,count}], noValue}. */
  function hiddenMessage(hidden, searching) {
    const n = hidden.total;
    const title = `${n.toLocaleString("en-GB")} result${n === 1 ? "" : "s"} found${searching ? " so far" : ""}, all hidden by your filters`;
    const names = hidden.filters.map((f) => FILTER_NAMES[f.key]);
    let msg = `Active filters: ${names.join(", ")}.`;
    if (hidden.filters.some((f) => f.key === "value") && hidden.noValue > 0) {
      msg += ` ${hidden.noValue.toLocaleString("en-GB")} of the notices state no value and are hidden. Tick “Include notices that state no value” under the value filter to keep them.`;
    }
    if (searching) msg += " The search is still running.";
    const actions = hidden.filters.filter((f) => f.count > 0 && FILTER_BUTTONS[f.key])
      .map((f) => ({ key: f.key, label: `${FILTER_BUTTONS[f.key]} (${f.count.toLocaleString("en-GB")})` }));
    if (!actions.length && hidden.filters.some((f) => FILTER_BUTTONS[f.key])) {
      actions.push({ key: "all", label: "Remove these filters" });
    }
    return { title, msg, actions };
  }

  function entryKey(scope, countiesKey, terms) {
    return `${scope || "all"}|${countiesKey || ""}|${[...terms].sort().join(",")}`;
  }

  function rowIdentity(row) {
    if (!row) return "";
    // A Find a Tender notice is saved under its OCDS id and arrives live under its notice number: both name the number
    // (in the id or the address), so the two copies are one row, not two (TF-R1)
    if (row.source === "find_tender") {
      const m = `${row.resource_id || ""} ${row.detail_url || row.url || ""}`.match(/(?:^|[^0-9])(\d{6}-\d{4})(?![0-9])/);
      if (m) return `find_tender:${m[1]}`;
    }
    return String(row.tender_key || row.resource_id || row.detail_url || row.url || "")
      || `${row.source || ""}|${String(row.title || "").toLowerCase()}|${String(row.contracting_authority || "").toLowerCase()}`;
  }

  /* Union of several row lists, each row once; a row found by more of the lists comes first. */
  function mergeRows(lists) {
    const byId = new Map();
    const hits = new Map();
    lists.forEach((rows) => {
      (rows || []).forEach((row) => {
        const id = rowIdentity(row);
        if (!id) return;
        if (!byId.has(id)) byId.set(id, row);
        hits.set(id, (hits.get(id) || 0) + 1);
      });
    });
    return [...byId.keys()]
      .map((id, i) => ({ id, i }))
      .sort((a, b) => (hits.get(b.id) - hits.get(a.id)) || (a.i - b.i))
      .map((x) => byId.get(x.id));
  }

  const memory = new Map(); // key -> { key, at, rows, total, terms }
  let db = null;

  function lookupIn(map, query, scope, countiesKey, now, maxAgeMs) {
    const terms = splitTerms(query);
    if (!terms.length) return null;
    const fresh = (e) => e && now - e.at <= maxAgeMs && Array.isArray(e.rows) && e.rows.length;
    const exact = map.get(entryKey(scope, countiesKey, terms));
    if (fresh(exact)) return { rows: exact.rows, at: exact.at, total: exact.total, assembled: false };
    if (terms.length > 1) {
      const parts = terms.map((t) => map.get(entryKey(scope, countiesKey, [t])));
      if (parts.every(fresh)) {
        const rows = mergeRows(parts.map((p) => p.rows));
        return { rows, at: Math.min(...parts.map((p) => p.at)), total: rows.length, assembled: true };
      }
    }
    return null;
  }

  function lookup(query, scope, countiesKey, opts) {
    const o = opts || {};
    return lookupIn(memory, query, scope, countiesKey, o.now == null ? Date.now() : o.now, o.maxAgeMs == null ? MAX_AGE_MS : o.maxAgeMs);
  }

  function prune(map) {
    if (map.size <= MAX_ENTRIES) return [];
    const old = [...map.values()].sort((a, b) => a.at - b.at).slice(0, map.size - MAX_ENTRIES);
    old.forEach((e) => map.delete(e.key));
    return old.map((e) => e.key);
  }

  /* Remember a finished search (and, for a comma search, each term's own rows). Returns the entries written. */
  function storeIn(map, query, scope, countiesKey, rows, total, now) {
    const terms = splitTerms(query);
    if (!terms.length || !Array.isArray(rows) || !rows.length) return [];
    const written = [];
    const put = (ts, rs, tot) => {
      const key = entryKey(scope, countiesKey, ts);
      const entry = { key, at: now, rows: rs, total: tot == null ? rs.length : tot, terms: ts };
      map.set(key, entry);
      written.push(entry);
    };
    put(terms, rows, total);
    if (terms.length > 1) {
      terms.forEach((t) => {
        const own = rows.filter((r) => Array.isArray(r.matched_terms) && r.matched_terms.includes(t));
        // a word's own finished search is the better copy: only fill a gap or replace a smaller one
        const prev = map.get(entryKey(scope, countiesKey, [t]));
        if (own.length && !(prev && Array.isArray(prev.rows) && prev.rows.length >= own.length)) put([t], own, own.length);
      });
    }
    return written;
  }

  function store(query, scope, countiesKey, rows, total) {
    const written = storeIn(memory, query, scope, countiesKey, rows, total, Date.now());
    const dropped = prune(memory);
    persist(written, dropped);
    return written.length;
  }

  // ── IndexedDB mirror (best effort: the page works without it) ──
  function openDb() {
    return new Promise((resolve) => {
      try {
        if (!root.indexedDB) return resolve(null);
        const req = root.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  function persist(written, dropped) {
    if (!db) return;
    try {
      const tx = db.transaction(STORE, "readwrite");
      const os = tx.objectStore(STORE);
      (dropped || []).forEach((k) => os.delete(k));
      (written || []).forEach((e) => os.put(e));
    } catch (e) { /* ignore */ }
  }

  async function init() {
    db = await openDb();
    if (!db) return;
    try {
      await new Promise((resolve) => {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        req.onsuccess = () => {
          (req.result || []).forEach((e) => { if (e && e.key && !memory.has(e.key)) memory.set(e.key, e); });
          resolve();
        };
        req.onerror = () => resolve();
      });
    } catch (e) { /* ignore */ }
  }

  function clear() {
    memory.clear();
    try { if (db) db.transaction(STORE, "readwrite").objectStore(STORE).clear(); } catch (e) { /* ignore */ }
  }

  /* The saved/recent chips ticked together become one comma search. The scope is kept only when every chip
     shares it; otherwise "all" (a title search and a supplier search cannot be one query). */
  function combineChips(chips) {
    const terms = [];
    const scopes = new Set();
    (chips || []).forEach((c) => {
      scopes.add(c.scope || "all");
      splitTerms(c.q).forEach((t) => { if (!terms.includes(t) && terms.length < MAX_TERMS) terms.push(t); });
    });
    return { q: terms.join(", "), scope: scopes.size === 1 ? [...scopes][0] : "all", terms, mixedScopes: scopes.size > 1 };
  }

  /* For the term chips above the results: how many of `rows` each term accounts for. */
  function termCounts(rows, terms, matches) {
    return terms.map((term) => ({ term, count: (rows || []).filter((r) => matches(r, term)).length }));
  }

  /* v5 D4: a comma term made only of filler words ("include", "etc", "and") is not searched for, and a term made only of
     county names ("essex kent suffolk") is a place, not a keyword: it belongs in the County filter. `places` is the
     county list (UK_COUNTIES names). Returns { text, fillers, places: [term], counties: [name] }. When nothing would be
     left to search, the query is kept as typed. `keep` lists terms the reader chose to search as words anyway. */
  const FILLER_WORDS = new Set([
    "include", "includes", "including", "incl", "inc", "etc", "also", "plus", "other", "others", "misc", "various", "e.g", "eg",
    "and", "or", "the", "for", "with", "of", "in", "to", "a", "an", "on", "at", "by", "from", "any", "all", "some", "such", "as", "like",
  ]);
  // county names that are also everyday words: on their own they stay keywords ("cork flooring")
  const PLACE_WORDS_TOO = new Set(["cork", "clare", "down", "kerry", "highland", "angus", "moray"]);
  // Words that only introduce a list: inside a phrase they are dropped. Joining words ("and", "of", "for") stay there, as
  // they are part of the phrase ("supply of energy", "health and safety").
  const LIST_WORDS = new Set(["include", "includes", "including", "incl", "etc", "also", "plus", "misc", "various", "e.g", "eg"]);
  const PLACE_LEAD_IN = new Set(["in", "across", "around", "near", "within", "throughout", "and", "&"]);
  // The towns of each county, so "cleaning in reading" is read as Berkshire (the same list as tender_app/place_suggest.py)
  const COUNTY_TOWNS = {
    "essex": "chelmsford, colchester, southend, basildon, brentwood, leigh-on-sea, braintree, harlow, maldon, clacton-on-sea, billericay, witham, harwich, thurrock",
    "kent": "maidstone, canterbury, dover, ashford, tunbridge wells, dartford, gravesend, medway, margate, folkestone, sevenoaks",
    "hertfordshire": "watford, st albans, stevenage, hemel hempstead, welwyn garden city, hertford, bishop's stortford",
    "suffolk": "ipswich, bury st edmunds, lowestoft, sudbury, felixstowe",
    "norfolk": "norwich, great yarmouth, king's lynn, thetford",
    "cambridgeshire": "cambridge, peterborough, huntingdon, ely",
    "bedfordshire": "bedford, luton, dunstable",
    "buckinghamshire": "milton keynes, aylesbury, high wycombe",
    "berkshire": "reading, slough, maidenhead, bracknell, wokingham, newbury, windsor",
    "surrey": "guildford, woking, epsom, redhill, camberley",
    "hampshire": "southampton, portsmouth, basingstoke, winchester, andover, fareham",
    "west sussex": "crawley, worthing, chichester, horsham",
    "east sussex": "brighton, eastbourne, hastings, lewes",
    "oxfordshire": "oxford, banbury, abingdon",
    "northamptonshire": "northampton, kettering, corby, wellingborough",
    "leicestershire": "leicester, loughborough, hinckley",
    "warwickshire": "warwick, rugby, nuneaton, stratford-upon-avon",
    "derbyshire": "derby, chesterfield",
    "nottinghamshire": "nottingham, mansfield, newark",
    "lincolnshire": "lincoln, grantham, boston, skegness",
    "staffordshire": "stoke-on-trent, stafford, lichfield, tamworth",
    "shropshire": "shrewsbury, telford",
    "worcestershire": "worcester, redditch, kidderminster",
    "gloucestershire": "gloucester, cheltenham, stroud",
    "somerset": "bath, taunton, yeovil, frome, weston-super-mare",
    "wiltshire": "swindon, salisbury, chippenham",
    "dorset": "bournemouth, poole, weymouth, dorchester",
    "devon": "exeter, plymouth, torbay, barnstaple",
    "cornwall": "truro, penzance, st austell",
    "cheshire": "chester, crewe, macclesfield, warrington",
    "lancashire": "preston, blackburn, blackpool, burnley, lancaster",
    "cumbria": "carlisle, kendal, barrow-in-furness",
    "greater manchester": "manchester, salford, bolton, stockport, wigan, oldham, rochdale, bury",
    "merseyside": "liverpool, southport, st helens",
    "west yorkshire": "leeds, bradford, wakefield, huddersfield, halifax",
    "south yorkshire": "sheffield, doncaster, rotherham, barnsley",
    "north yorkshire": "york, harrogate, scarborough",
    "east riding of yorkshire": "hull, beverley, bridlington",
    "tyne and wear": "newcastle upon tyne, sunderland, gateshead",
    "durham": "darlington, hartlepool, chester-le-street",
    "west midlands": "birmingham, coventry, wolverhampton, walsall, dudley, solihull",
  };
  // Someone who does the work, for the work: tenders say "cleaning", hardly ever "cleaner" (the same list as tender_app/place_query.py)
  const WORK_OF = {
    electrician: "electrical", electricians: "electrical", carpenter: "carpentry", carpenters: "carpentry", joiner: "joinery",
    joiners: "joinery", glazier: "glazing", glaziers: "glazing", architect: "architectural", architects: "architectural",
    solicitor: "legal", solicitors: "legal", accountant: "accountancy", accountants: "accountancy", caterer: "catering",
    caterers: "catering", plasterer: "plastering", plasterers: "plastering", surveyor: "surveying", surveyors: "surveying",
    decorator: "decorating", decorators: "decorating", roofer: "roofing", roofers: "roofing", builder: "building", builders:
    "building", plumber: "plumbing", plumbers: "plumbing", cleaner: "cleaning", cleaners: "cleaning", painter: "painting",
    painters: "painting", gardener: "grounds maintenance", gardeners: "grounds maintenance", landscaper: "landscaping",
    landscapers: "landscaping", scaffolder: "scaffolding", scaffolders: "scaffolding",
  };
  const PLACE_AFTER = new Set(["in", "across", "around", "near", "within", "throughout"]);
  // What follows the last "in" / "near" when it is a town or a nation: { at, place, counties }, or null. Only there: "reading
  // books" and "software in education" are not places.
  function placeAfterIn(tokens, low, places, aliases) {
    let at = tokens.length - 1;
    while (at > 0 && !PLACE_AFTER.has(low(tokens[at]))) at--;
    if (at < 1) return null;
    const tail = tokens.slice(at + 1);
    if (tail.length > 1 && low(tail[0]) === "the") tail.shift();
    const name = tail.map(low).join(" ");
    if (!name) return null;
    const known = (c) => (places || []).map((p) => String(p && p.name ? p.name : p)).find((p) => p.toLowerCase() === c.toLowerCase());
    let counties = (places || []).filter((p) => p && p.region && p.region.toLowerCase() === name && name !== "england").map((p) => p.name);
    if (!counties.length) {
      const byTown = Object.keys(COUNTY_TOWNS).find((c) => COUNTY_TOWNS[c].split(", ").some((t) => t.replace(/[^a-z0-9. ]/g, "") === name));
      const byAlias = byTown ? "" : Object.keys(aliases || {}).find((c) => (aliases[c] || []).some((t) => t.replace(/[^a-z0-9. ]/g, "") === name));
      const county = known(byTown || byAlias || "");
      if (county) counties = [county];
    }
    return counties.length ? { at, place: tail.join(" "), counties } : null;
  }
  function tidyPhrase(typed, byWords, keep, places, aliases) {
    let tokens = typed.split(/\s+/).filter(Boolean);
    const low = (t) => t.toLowerCase().replace(/[^a-z0-9.&]/g, "");
    const fillers = [];
    if (tokens.length > 1) {
      const rest = tokens.filter((t) => {
        const w = low(t);
        if (!LIST_WORDS.has(w) || keep.has(w)) return true;
        if (!fillers.includes(w)) fillers.push(w);
        return false;
      });
      if (rest.length) tokens = rest; else fillers.length = 0;
    }
    // county names at the end, read backwards, longest name first; "and" between two names is skipped
    const plainAt = [];
    tokens.forEach((t, i) => { const w = low(t); if (w && w !== "and" && w !== "&") plainAt.push(i); });
    const found = [];
    let end = plainAt.length;
    while (end > 0) {
      const hit = byWords.find((n) => n.words.length <= end && n.words.every((w, k) => low(tokens[plainAt[end - n.words.length + k]]) === w));
      if (!hit) break;
      found.unshift(hit);
      end -= hit.words.length;
    }
    let cut = found.length && end > 0 ? plainAt[end] : -1;
    const ambiguous = found.length === 1 && found[0].words.length === 1 && PLACE_WORDS_TOO.has(found[0].words[0]);
    // "in reading", "in West Berkshire", "in Cork": all of what follows "in" is the place
    const after = placeAfterIn(tokens, low, places, aliases)
      || (ambiguous && cut > 1 && PLACE_AFTER.has(low(tokens[cut - 1])) ? { at: cut - 1, place: tokens.slice(cut).join(" "), counties: [found[0].name] } : null);
    if (after) {
      if (keep.has(after.place.toLowerCase())) return { text: tokens.join(" "), fillers, place: "", counties: [] };
      return { text: tokens.slice(0, after.at).join(" "), fillers, place: after.place, counties: after.counties, after: true };
    }
    if (cut > 0 && !ambiguous) {
      const place = tokens.slice(cut).join(" ");
      if (!keep.has(place.toLowerCase())) {
        let stop = cut;
        while (stop > 1 && PLACE_LEAD_IN.has(low(tokens[stop - 1]))) stop--;
        return { text: tokens.slice(0, stop).join(" "), fillers, place, counties: found.map((f) => f.name), after: stop < cut && PLACE_AFTER.has(low(tokens[stop])) };
      }
    }
    return { text: tokens.join(" "), fillers, place: "", counties: [] };
  }
  // `after` is true when a place followed "in" or "near": the reader asked for that place, so the search can be limited to it.
  // aliases: { county: [its towns and councils] } (window.COUNTY_ALIASES).
  function tidyQuery(query, places, keep, aliases) {
    const raw = cleanText(query);
    const names = (places || []).map((n) => String(n && n.name ? n.name : n || "")).filter(Boolean);
    const byWords = names.map((n) => ({ name: n, words: n.toLowerCase().replace(/&/g, " and ").split(/[^a-z]+/).filter((w) => w && w !== "and") }))
      .filter((n) => n.words.length).sort((a, b) => b.words.length - a.words.length);
    const kept = [];
    const fillers = [];
    const placeTerms = [];
    const counties = [];
    let after = false;
    const kept_ = new Set((keep || []).map((t) => String(t).trim().toLowerCase()));
    raw.split(/[,;]+/).forEach((part, i) => {
      const typed = part.trim();
      if (!typed) return;
      const bare = (i ? typed : typed.replace(PREFIX, "")).toLowerCase();
      if (bare !== typed.toLowerCase() || kept_.has(bare)) { kept.push(typed); return; }   // a supplier:/buyer: search stays as typed
      const words = bare.split(/[^a-z0-9.&]+/).filter(Boolean);
      if (words.length && words.every((w) => FILLER_WORDS.has(w))) { fillers.push(typed); return; }
      const found = [];
      let at = 0;
      const plain = words.filter((w) => w !== "and" && w !== "&");
      while (at < plain.length) {
        const hit = byWords.find((n) => n.words.every((w, k) => plain[at + k] === w));
        if (!hit) break;
        found.push(hit);
        at += hit.words.length;
      }
      const ambiguous = found.length === 1 && found[0].words.length === 1 && PLACE_WORDS_TOO.has(found[0].words[0]);
      if (plain.length && at === plain.length && !ambiguous) {
        placeTerms.push(typed);
        found.forEach((f) => { if (!counties.includes(f.name)) counties.push(f.name); });
        return;
      }
      // Typed without commas ("cleaning include schools", "cleaning essex kent suffolk"): list words such as "include"
      // are dropped from inside the phrase, and county names at its end are split off (local re-test 2.1, 2.2, 2.5)
      const inner = tidyPhrase(typed, byWords, kept_, places, aliases);
      if (inner.after) after = true;
      inner.fillers.forEach((f) => { if (!fillers.includes(f)) fillers.push(f); });
      if (inner.place) {
        placeTerms.push(inner.place);
        inner.counties.forEach((c) => { if (!counties.includes(c)) counties.push(c); });
      }
      kept.push(inner.text);
    });
    if (!kept.length || (!fillers.length && !placeTerms.length)) return { text: raw, fillers: [], places: [], counties: [] };
    const out = { text: kept.join(", "), fillers, places: placeTerms, counties };
    if (after) {
      out.after = true;
      const work = kept.length === 1 && WORK_OF[kept[0].toLowerCase()];
      if (work) out.text = `${kept[0]}, ${work}`;   // both are searched, each with its own count
    }
    return out;
  }

  const api = {
    tidyQuery, FILLER_WORDS, COUNTY_TOWNS, WORK_OF,
    MAX_TERMS, cleanText, capQuery, countTerms, splitTerms, queryAdvice, pastedList, hiddenMessage, entryKey, rowIdentity, mergeRows, lookup, store, init, clear, combineChips, termCounts,
    _lookupIn: lookupIn, _storeIn: storeIn, MAX_AGE_MS, MAX_ENTRIES,
  };
  root.SearchCache = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  // resolves once the saved results are read back from storage (a reload's search waits for it)
  api.ready = typeof document !== "undefined" ? init() : Promise.resolve();
})(typeof window !== "undefined" ? window : globalThis);
