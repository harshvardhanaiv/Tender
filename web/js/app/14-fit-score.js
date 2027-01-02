// ── Fit Score (Phase 2) ───────────────────────────────────────────────────
// Tier 1: instant, rules-based "quick fit". Tier 2: AI "deep fit" on open.

const NACE_KEYWORDS = {
  A: ["agriculture", "farming", "forestry", "fishing", "crop", "livestock"],
  B: ["mining", "quarrying", "extraction", "mineral"],
  C: ["manufacturing", "production", "fabrication", "assembly", "factory"],
  D: ["electricity", "gas", "steam", "energy", "power", "utility"],
  E: ["water", "sewerage", "waste", "recycling", "remediation"],
  F: ["construction", "building", "civil engineering", "refurbishment", "works", "demolition"],
  G: ["wholesale", "retail", "trade", "supply of goods", "distribution"],
  H: ["transport", "logistics", "haulage", "freight", "storage", "warehousing"],
  I: ["accommodation", "catering", "food service", "hospitality", "hotel"],
  J: ["software", "ict", "it ", "information", "communication", "digital", "data", "cyber", "telecom", "technology"],
  K: ["financial", "insurance", "banking", "investment"],
  L: ["real estate", "property", "letting"],
  M: ["consultancy", "consulting", "professional services", "legal", "accounting", "engineering", "architecture", "research", "scientific", "technical", "advisory", "analysis"],
  N: ["administrative", "support services", "facilities", "cleaning", "security", "recruitment", "staffing"],
  O: ["public administration", "defence", "government"],
  P: ["education", "training", "school", "learning", "teaching"],
  Q: ["health", "social work", "care", "medical", "nursing", "wellbeing"],
  R: ["arts", "entertainment", "recreation", "culture", "sport"],
  S: ["repair", "other service", "membership"],
  T: ["household"],
  U: ["extraterritorial"],
};

const SOURCE_COUNTRY = {
  etenders_ie: "IE",
  etenders_ni: "GB",
  sell2wales: "GB",
  pcs: "GB",
  find_tender: "GB",
  contracts_finder: "GB",
};

const ENTERPRISE_TURNOVER_GUIDE = {
  micro: 2,    // ~€M practical ceiling for comfortable delivery
  small: 10,
  medium: 50,
  large: 1000,
};

const STOPWORDS = new Set(
  ("the a an and or of for to in on with by from provision services service supply "
    + "contract tender framework agreement public sector ltd limited plc and/or our "
    + "we are is will be this that these those new solution solutions management system "
    + "systems business development support project projects delivery deliver provider "
    + "provide contractor client customer requirement requirements capability capabilities "
    + "experience team teams process processes partner partners industry industries "
    + "company profile context customize core past performance information description "
    + "details general standards quality work works").split(/\s+/)
);

function getActiveProfile() {
  if (!state.activeProfileId) return null;
  return (
    state.companyProfiles.find((p) => String(p.id) === String(state.activeProfileId)) || null
  );
}

function getActiveProfileMeta() {
  const p = getActiveProfile();
  if (!p) return null;
  let meta = {};
  try { meta = JSON.parse(p.meta_json || "{}"); } catch { meta = {}; }
  return { ...meta, _text: p.profile_text || "", _name: p.name || "" };
}

// Words that say nothing about what a company does. On live (28 Dec) a roofing job was a "Good fit · 100" for a data analytics
// company because its description shared "january", "through", "user" and "ease" with the company profile.
const FIT_GENERIC = new Set(("january february march april june july august september october november december active dual through "
  + "programme programmes program programs green park market markets internal external ensure seek seeks looking able must should "
  + "where when while there here they them than then only over between during before after about against because being been have "
  + "does make made take please open total main part parts area areas community local national regional site sites place people "
  + "person staff member members work working worked required require requires range type level order note notes date dates week "
  + "month months day days year years new start current future previous interest apply application applications available access "
  + "complete completed full free good best sector sectors specialist specialists specialising specialised developed development "
  + "platform platforms serving among presence handle related without self features grade tools sizes "
  + "group groups council councils authority authorities client clients customer customers public private north south east west "
  + "team teams quality standard standards approach operates operating based across every users user organisation organisations "
  + "existing integrated integration mission core also email website telephone phone").split(" "));
// Sector words found in almost every notice
const FIT_VAGUE_SECTOR = new Set(["it", "information", "communication", "works", "support services", "research", "technical", "analysis", "government", "care"]);

// A word without its ending, so "roofing", "roofer" and "roofs" are one word. Used on both sides, so it need not be a real word.
function fitStem(word) {
  let w = word.replace(/ies$/, "y");
  for (const end of [/s$/, /(ing|er|ed)$/, /(ing|er|ed)$/, /e$/]) {
    const cut = w.replace(end, "");
    if (cut.length >= 4) w = cut;
  }
  return w;
}
function fitWords(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
}
// The text as " stem stem stem ", so a word or a phrase is only found whole ("ease" is not in "please" or "lease")
function fitHaystack(text) {
  return ` ${fitWords(text).map(fitStem).join(" ")} `;
}

// The company's own words: stem -> { word, main }. main: a word of its sector or name, or one its description uses twice (any, when it is short).
let _profileWords = { of: "", words: new Map() };
function profileKeywords(meta) {
  const id = JSON.stringify([meta._name, meta._text, meta.business_type, meta.city, meta.county]);
  if (_profileWords.of === id) return _profileWords.words;
  // people, addresses and references are not what the company sells
  const text = String(meta._text || "")
    .replace(/\b(key personnel|personnel|contact|reference|tel|telephone|phone|email|address|registered office|turnover)\b\s*[:\-]?[^.\n]*/gi, " ")
    .replace(/\S+@\S+|https?:\/\/\S+|www\.\S+/gi, " ")
    // "building AI applications" is not the building trade
    .replace(/\bbuilding\s+(?=(?:[\w-]+\s+){0,2}(?:ai|software|apps?|applications?|websites?|web|mobile|digital|data|cloud|platforms?|tools|saas|dashboards?|chatbots?)\b)/gi, " ");
  // "build" is what the company does only in the building trade: "We build AI applications" made a software company a
  // possible fit (59) for "Building Cleaning Services" (2 Jan)
  const builds = meta.business_type === "F" || /\b(construct\w*|building|builders?|housebuild\w*|refurb\w*|civil engineering|(design|build) (and|&) (design|build) contractors?)\b/i.test(`${meta._name || ""} ${text}`);
  const lists = [STOPWORDS, FIT_GENERIC];
  if (typeof PHRASE_JUNK !== "undefined") lists.push(PHRASE_JUNK, NOT_SOLD_WORDS);
  const places = new Set(fitWords([meta.city, meta.county, meta.cov_city, meta.cov_region].join(" ")));
  const name = fitWords(meta._name);
  const words = new Map(), seen = new Map();
  for (const w of [...name, ...fitWords(text)]) {
    if (w.length < 4 || /\d/.test(w) || places.has(w) || lists.some((l) => l.has(w))) continue;
    if (!builds && /^buil(ds?|t)$/.test(w)) continue;
    const stem = fitStem(w), n = (seen.get(stem) || 0) + 1;
    seen.set(stem, n);
    words.set(stem, { word: words.get(stem)?.word || w, main: n >= 2 || name.includes(w) });
  }
  // a short description names each trade once: all of it counts
  if (words.size <= 15) for (const w of words.values()) w.main = true;
  for (const kw of NACE_KEYWORDS[meta.business_type] || []) {
    const clean = kw.trim();
    if (!FIT_VAGUE_SECTOR.has(clean)) words.set(fitWords(clean).map(fitStem).join(" "), { word: clean, main: true });
  }
  _profileWords = { of: id, words };
  return words;
}

// One set of fit bands for the whole app (the AI deep score is asked for the same ones): 80+ strong, 50-79 possible, below 50 weak.
// The pipeline, the badges and the list used to disagree (70/40 in some places), so one score showed two colours.
function fitBandFor(score) {
  return score >= 80 ? "strong" : score >= 50 ? "possible" : "weak";
}

// The details page scores a copy of the row, so a result is known by its key: comparing the objects took "roofing is in
// the title" away as soon as the tender was opened, and its score fell from 45 to 25 (UX test 28 Dec).
function isSearchResult(row) {
  const rows = state.rows || [];
  if (rows.includes(row)) return true;
  const key = rowKey(row);
  return rows.some((r) => rowKey(r) === key);
}

// Whether a result of the current search has all the words of one search term in its title. null when there is nothing to
// judge: no search, a buyer or supplier search, or a tender that is not one of the results (pipeline, saved).
function searchInTitle(row) {
  const query = String(state.searchedQ || "").trim();
  if (!query || state.keywordScope === "supplier" || state.keywordScope === "buyer") return null;
  if (!isSearchResult(row)) return null;
  const alternatives = queryAlternatives(query).filter((words) => words.length);
  if (!alternatives.length) return null;
  const title = String(row.title || row.tender_title || row.name || "").toLowerCase();
  const originals = queryOriginalWords(query);
  return alternatives.some((words, i) => words.every((w, j) => titleHasSearchWord(title, w, (originals[i] || [])[j]) || fuzzyTitleWords(title, [w])));
}

// The words of each alternative as typed (lower case), in the same order as queryAlternatives' stems
function queryOriginalWords(query) {
  return joinAbbrev(splitQueryOperators(query).text.toLowerCase())
    .split(/[,;|]+/)
    .map((part) => part.split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !QUERY_STOPWORDS.has(w)))
    .filter((words) => words.length);
}

// A search word in a title. A word typed with "-ing" or "-ed" must keep an ending there: "heating" is in "Heating
// upgrades" and "Water heater", not in "Heat and Humidity Risk Management" (client re-test E5: that scored 100 on heating).
function titleHasSearchWord(title, stem, original) {
  if (!original || original === stem || !/(ing|ed)$/.test(original)) return stemInText(title, stem);
  const rx = new RegExp("(^|[^a-z0-9])" + stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(ing|ings|ed|er|ers)($|[^a-z0-9])");
  return rx.test(title);
}

function computeQuickFit(row, meta) {
  if (!meta) return null;
  const reasons = [];
  const gaps = [];

  const cpvText = `${row.cpv_codes || ""} ${row.cpv_codes_text || ""} ${row.cpv_description || ""}`;
  const hay = fitHaystack(`${row.title || ""} ${row.description || ""} ${row.contracting_authority || ""} ${cpvText}`);
  const titleHay = fitHaystack(row.title || row.tender_title || row.name);

  // 1) Sector / capability keyword & CPV overlap (0–45)
  const kws = profileKeywords(meta);
  let hits = 0, titleHits = 0, mainHits = 0;
  const matched = [];
  for (const [stem, kw] of kws) {
    if (!hay.includes(` ${stem} `)) continue;
    hits++;
    if (kw.main) mainHits++;
    if (kw.main && titleHay.includes(` ${stem} `)) { titleHits++; matched.unshift(kw.word); }
    else matched.push(kw.word);
  }
  const profileCpvs = String(meta.cpv_codes || meta.cpv || "")
    .split(/[\s,;]+/)
    .map(c => c.replace(/\D/g, "").replace(/0+$/, ""))
    .filter(c => c.length >= 2);
  const rowCpvCodes = cpvText.match(/\b\d{4,8}\b/g) || [];
  let cpvHits = 0;
  for (const pc of profileCpvs) {
    if (rowCpvCodes.some(rc => rc.startsWith(pc) || pc.startsWith(rc.replace(/0+$/, "")))) {
      cpvHits++;
    }
  }
  let kwScore = 0;
  if (kws.size > 0) {
    kwScore = Math.min(45, hits * 6 + cpvHits * 12);
  } else if (cpvHits > 0) {
    kwScore = Math.min(45, cpvHits * 15);
  }
  // the title names what is being bought: the company's own trade in it counts for more than a word further down
  if (titleHits) kwScore = Math.min(45, kwScore + titleHits * 20);
  if (cpvHits >= 1) reasons.push("Matches your CPV sector codes");
  if (hits >= 1) reasons.push(`Matches your focus: ${matched.slice(0, 4).join(", ")}`);
  else if (cpvHits === 0) gaps.push("No obvious sector/keyword or CPV overlap with your profile");

  // 2) Geography (0–20)
  let geoScore = 10;
  const tenderCountry = SOURCE_COUNTRY[row.source] || "";
  const cov = (meta.cov_country || "").toUpperCase();
  const home = (meta.country || "").toUpperCase();
  if (cov === "WORLDWIDE" || cov === "EU") {
    geoScore = 20;
    reasons.push("Within your stated market coverage");
  } else if (tenderCountry && (cov === tenderCountry || home === tenderCountry)) {
    geoScore = 20;
    reasons.push(`In your home/coverage region (${tenderCountry})`);
  } else if (tenderCountry && (home || cov)) {
    geoScore = 6;
    gaps.push(`Outside your usual region (${tenderCountry})`);
  }

  // 3) Value vs capacity (0–20)
  let valScore = 12;
  const val = parseValueNum(row);
  const turnover = parseFloat(meta.turnover || "");
  const cap = !isNaN(turnover) && turnover > 0
    ? turnover * 1_000_000
    : (ENTERPRISE_TURNOVER_GUIDE[meta.enterprise_type] || 0) * 1_000_000;
  if (val <= 0) {
    valScore = 12; // unknown value — neutral
  } else if (cap > 0) {
    const ratio = val / cap;
    if (ratio <= 0.75) { valScore = 20; reasons.push("Contract value within your capacity"); }
    else if (ratio <= 1.5) { valScore = 12; }
    else { valScore = 4; gaps.push("Contract value is large vs your turnover"); }
  }

  // 4) Deadline feasibility (0–15)
  let dlScore = 10;
  const days = row.days_until_deadline;
  const urgency = row.deadline_urgency || "unknown";
  if (urgency === "past" || (typeof days === "number" && days < 0)) {
    dlScore = 0;
    gaps.push("Submission deadline has passed");
  } else if (typeof days === "number") {
    if (days >= 14) { dlScore = 15; }
    else if (days >= 5) { dlScore = 11; }
    else { dlScore = 6; gaps.push(`Tight deadline (${days} day${days === 1 ? "" : "s"} left)`); }
  }

  // 5) The search itself (R2.2): the title says what is being bought. A result that only mentions the searched words further
  // down ("General Office Supplies" on a heating search) stays below 50, whatever else it shares with the profile.
  const inTitle = searchInTitle(row);
  let titleScore = 0;
  if (inTitle === true) { titleScore = 10; reasons.unshift("Your search words are in the title"); }

  let score = Math.round(kwScore + geoScore + valScore + dlScore + titleScore);
  if (inTitle === false && cpvHits === 0) {
    score = Math.min(score, 45);
    gaps.unshift("Your search words are not in the title");
  }
  // nothing in common with the profile at all: weak
  if ((kws.size > 0 || profileCpvs.length > 0) && hits === 0 && cpvHits === 0) {
    score = Math.min(score, inTitle === true ? 45 : 25);
  }
  // Shared words in the description only, none of the company's trade in the title and no CPV match: never a good fit
  else if (kws.size > 0 && titleHits === 0 && cpvHits === 0) {
    score = Math.min(score, mainHits >= 2 ? 65 : 45);
    gaps.push("The title does not name your kind of work");
  }
  score = Math.max(0, Math.min(100, score));
  const band = fitBandFor(score);
  return { score, band, reasons: reasons.slice(0, 4), gaps: gaps.slice(0, 4), tier: "quick" };
}

// The words for a fit band, the same on every page (28 Dec, S1): one tender read 38 in the Pipeline and 82 in the bid check.
function fitWord(band) {
  return band === "strong" ? "Good fit" : band === "possible" ? "Possible" : "Poor fit";
}

// AI scores are kept for each company and tender, so the score that was paid for is the one every page shows. The account has
// them all (loadSavedFits); this browser's copy is there at once after a reload.
const AI_FIT_KEY = "tf_ai_fit", AI_FIT_MAX = 300;
let _aiFit = null; // { user, map } as read from the browser
function aiFitStore() {
  const user = state.username || "";
  if (!_aiFit || _aiFit.user !== user) _aiFit = { user, map: lsGet(AI_FIT_KEY, null) || {} };
  return _aiFit.map;
}
function saveAiFit(key, profileId, fit) {
  if (!key || !profileId || !fit || !Number.isFinite(Number(fit.score))) return;
  const map = aiFitStore();
  const before = map[`${profileId}|${key}`];
  // the bid check's score takes the place of the fit check's: keep what that one said, so the page can say why it changed
  // (a copy without reasons and actions is a bid check's from before "basis" was kept: its number was not the fit check's)
  const was = fit.basis !== "bid" || !before ? null : before.basis === "bid" ? before.was
    : (before.reasons || []).length || (before.suggestions || []).length ? before.score : null;
  map[`${profileId}|${key}`] = { ...fit, ...(fit.basis === "bid" ? { was: was ?? fit.was ?? null } : {}), tier: "deep", at: Date.now() };
  const keys = Object.keys(map);
  if (keys.length > AI_FIT_MAX) keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0)).slice(0, keys.length - AI_FIT_MAX).forEach((k) => delete map[k]);
  lsSet(AI_FIT_KEY, map);
  if (String(profileId) === String(state.activeProfileId || "")) state.fitCache[key] = { ...(state.fitCache[key] || {}), deep: map[`${profileId}|${key}`] };
}
// The account's own scores into this browser's copy: the newer one of a pair stays; one made before the company profile was
// changed goes. Returns whether anything changed.
function mergeSavedFits(map, scores) {
  let changed = false;
  for (const s of scores || []) {
    const id = `${s.profile_id}|${s.key}`, mine = map[id];
    if (mine && (mine.at || 0) >= s.at) continue;
    if (s.stale) { if (mine) { delete map[id]; changed = true; } continue; }
    if (!Number.isFinite(Number(s.score))) continue;
    map[id] = { score: Number(s.score), band: s.band, reasons: s.reasons || [], gaps: s.gaps || [], suggestions: s.suggestions || [], summary: s.summary || "", ...(s.basis ? { basis: s.basis, was: s.was ?? null } : {}), tier: "deep", at: s.at };
    changed = true;
  }
  return changed;
}
let _savedFitsFor = null;   // the user whose scores were asked for
async function loadSavedFits() {
  const user = state.username || "";
  if (!user || _savedFitsFor === user) return;
  _savedFitsFor = user;
  try {
    const res = await fetch("/api/fit-scores");
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if ((state.username || "") !== user) return;
    const map = aiFitStore();
    if (!mergeSavedFits(map, data.scores)) return;
    lsSet(AI_FIT_KEY, map);
    state.fitCache = {};
    renderRows();
    if (typeof renderPipelineBoard === "function") renderPipelineBoard();
  } catch { _savedFitsFor = null; /* this browser's own copy is shown; asked again the next time the companies load */ }
}
// "72 became 25": said wherever the bid check's score is shown in place of the fit check's
function fitReplacedText(score, was) {
  if (was == null || Number(was) === Number(score)) return "";
  return `The AI fit check gave ${was} before. That compared the notice with your company as a whole; the bid check rates your evidence for each thing the buyer asks for, so ${score} is now the score shown for this tender.`;
}
// The AI score of a tender for the company chosen now, or null
function aiFitOf(key) {
  const cached = state.fitCache[key];
  if (cached?.deep) return cached.deep;
  if (!state.activeProfileId) return null;
  const kept = aiFitStore()[`${state.activeProfileId}|${key}`];
  if (!kept) return null;
  state.fitCache[key] = { ...(cached || {}), deep: kept };
  return kept;
}

// The score of a tender: the AI score once there is one, else the keyword match
function getRowFit(row) {
  return aiFitOf(rowKey(row)) || getQuickFit(row);
}

function getQuickFit(row) {
  const key = rowKey(row);
  const cached = state.fitCache[key];
  const asked = state.searchedQ || "";
  if (cached?.quick && (cached.quickFor || "") === asked) return cached.quick;
  const meta = getActiveProfileMeta();
  if (!meta) return null;
  const quick = computeQuickFit(row, meta);
  // The first score of a search is kept (the list, its order and the details page all show the same number), so it is
  // only kept once the row is one of the results: before that the title could not be judged.
  // A tracked tender opened from the Pipeline is kept as well, so its card shows the number its details show.
  if (asked && !isSearchResult(row)) {
    if (state.pipeline?.[key]) state.fitCache[key] = { ...(state.fitCache[key] || {}), quick, quickFor: null };
    return quick;
  }
  state.fitCache[key] = { ...(state.fitCache[key] || {}), quick, quickFor: asked };
  return quick;
}

function fitBarHtml(fit, key) {
  return fitBarViewHtml(fitBarModel(fit, key));
}

// The fit bar in the results table as data: { kind: "off" | "none" } or { kind: "bar", score, color, star, tip }
function fitBarModel(fit, key) {
  if (!fitActive()) return { kind: "off" };
  if (!fit) return { kind: "none" };

  const score = fit.score || 0;
  const band = fit.band || fitBandFor(score);

  let colorClass = "fit-bar--weak";
  if (band === "strong") colorClass = "fit-bar--strong";
  else if (band === "possible") colorClass = "fit-bar--possible";

  const isDeep = fit.tier === "deep";
  const labelPrefix = isDeep ? "AI fit check" : "Keyword match (rough guide)";
  const star = isDeep ? "★ " : "";

  const reasons = (fit.reasons || []).map(r => '+ ' + r).join('\n');
  const gaps = (fit.gaps || []).map(g => '– ' + g).join('\n');
  // The keyword match is free, and made from whatever text we have for this tender — the
  // search-results list only carries a short summary, so this number can (and often does)
  // move once you open the tender and the full description is matched instead. Said here
  // so that change reads as "more data arrived," not as the score being unstable.
  const dataNote = isDeep ? "" : "\n\n(Based on the summary shown in this list — opening the tender re-checks this against its full description.)";
  const tip = `${fitWord(band)} · ${labelPrefix}: ${score}/100\n${reasons ? '\nReasons:\n' + reasons : ''}${gaps ? '\nGaps:\n' + gaps : ''}${dataNote}`;
  return { kind: "bar", score, color: colorClass, star, label: fitWord(band), tip };
}

function fitBarViewHtml(m) {
  if (m.kind === "off") return `<span class="fit-bar-empty" title="Select a profile to calculate fit score">—</span>`;
  if (m.kind === "none") return `<span class="fit-bar-empty">—</span>`;
  return `
    <div class="fit-bar-cell" title="${esc(m.tip)}">
      <span class="fit-bar-score ${m.color}-text" style="font-weight:700;">${m.star}${m.score}</span>
      <span class="fit-bar-label">${esc(m.label)}</span>
      <div class="fit-bar-track">
        <div class="fit-bar-fill ${m.color}" style="width: ${m.score}%"></div>
      </div>
    </div>
  `;
}

function fitBadgeHtml(fit) {
  return fitBadgeViewHtml(fitBadgeModel(fit));
}

// A fit badge as data: null, or { band, deep, score, tip }
function fitBadgeModel(fit) {
  if (!fit) return null;
  const tip = [
    `${fitWord(fit.band)} — ${fit.score}/100 (${fit.tier === "deep" ? "AI fit check" : "keyword match, a rough guide"})`,
    ...(fit.reasons || []).map((r) => `+ ${r}`),
    ...(fit.gaps || []).map((g) => `– ${g}`),
  ].join("\n");
  // as the text the old badge printed (a score saved without a band read "fit-badge--undefined")
  return { band: String(fit.band), deep: fit.tier === "deep", score: String(fit.score), tip };
}

function fitBadgeViewHtml(m) {
  if (!m) return "";
  const dot = m.band === "strong" ? "🟢" : m.band === "possible" ? "🟡" : "🔴";
  const tierMark = m.deep ? "★" : "";
  const tierClass = m.deep ? "fit-badge--deep" : "fit-badge--quick";
  return `<span class="fit-badge fit-badge--${m.band} ${tierClass}" title="${esc(m.tip)}">`
    + `<span class="fit-badge__dot">${dot}</span>`
    + `<span class="fit-badge__score">${m.score}${tierMark}</span></span>`;
}

function fitActive() {
  return Boolean(state.activeProfileId && getActiveProfile());
}

// The portal's own status ("Active") is not updated when the deadline passes, so a closed notice read
// "Active" next to a "Closed" badge. An open-looking status on a tender past its deadline reads "Closed".
function statusLabel(row) {
  const status = String((row && row.status) || "");
  // A corrigendum amends an earlier notice; the portal files it as plain "Active", which read as a new opportunity.
  if (/corrigend|change notice/i.test(String((row && row.notice_type) || "")) && /^(active|open|live|)$/i.test(status.trim())) return "Corrigendum";
  if (/^(active|open|live)$/i.test(status.trim()) && isClosedTender(row)) return "Closed";
  return status;
}

// The notice a Find a Tender corrigendum changes: { id, url } when the row names one, else null. Only a notice page
// on find-tender.service.gov.uk is ever linked, whatever the row says.
function correctsNotice(row) {
  const id = String((row && row.corrects_notice_id) || "").trim();
  if (!/^\d{6}-\d{4}$/.test(id)) return null;
  return { id, url: `https://www.find-tender.service.gov.uk/Notice/${id}` };
}

function correctsLinkHtml(row) {
  const c = correctsNotice(row);
  if (!c) return "";
  return `<a class="corrects-link" href="${esc(c.url)}" target="_blank" rel="noreferrer noopener" title="The notice this corrigendum changes" onclick="event.stopPropagation()">Corrects ${esc(c.id)}</a>`;
}

// A notice that is closed only because its deadline passed (status still Active/Open, no award data) is an
// expired opportunity, not an award - the Awarded tab used to list these too (88 of 230 on a live search).
function isOnlyPastDeadline(row) {
  if (!row) return false;
  const status = String(row.status || "").toLowerCase().trim();
  const stillOpenStatus = !status || /^(active|open|live|published|current|tender|opportunity)$/.test(status);
  if (!stillOpenStatus) return false;
  if (row.award_date || row.contract_award_date || row.awarded_supplier || row.supplier_name || row.winner) return false;
  if (String(row.notice_type || "").toLowerCase().includes("award")) return false;
  return true;
}

// True when the notice reports a result, not an invitation to bid: its type or title says "award".
function isAwardNotice(row) {
  if (!row) return false;
  if (/award/i.test(String(row.notice_type || ""))) return true;
  return /^\s*(contract\s+)?award(ed)?\s+(of|notice)\b/i.test(String(row.title || ""));
}

function isClosedTender(row) {
  if (!row) return false;

  // The same tender on another portal has a later, still open deadline (an extension Find a Tender never got):
  // the row is not closed (fix plan A1).
  const newer = row.newer_deadline_elsewhere;
  if (newer && newer.date) {
    const m = String(newer.date).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (m && new Date(+m[3], +m[2] - 1, +m[1], 23, 59) >= new Date()) return false;
  }

  // Explicit past urgency tag
  const urgency = String(row.deadline_urgency || "").toLowerCase();
  if (urgency === "past" || urgency === "closed" || urgency === "expired") return true;

  // Days until deadline: negative number means deadline passed
  const days = row.days_until_deadline;
  if (typeof days === "number" && days < 0) return true;

  // Check if deadline date has passed via date parsing
  if (typeof isDeadlinePassed === "function" && isDeadlinePassed(row)) {
    return true;
  }

  // "25-Sep-26": the day / month-name form the days-left badge already reads. Such rows showed "Closed" in that
  // column and were still listed under Opportunities (pilot, 13 Nov).
  const named = String(row.submission_deadline || "").match(/\b(\d{1,2})[-\s]([A-Za-z]{3,9})\.?[-\s,]+(\d{2}|\d{4})\b/);
  if (named) {
    const mi = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(named[2].slice(0, 3).toLowerCase());
    const yy = parseInt(named[3], 10) < 100 ? 2000 + parseInt(named[3], 10) : parseInt(named[3], 10);
    const end = mi >= 0 ? _calendarDate(yy, mi + 1, parseInt(named[1], 10)) : null;
    if (end) {
      end.setHours(23, 59, 59, 0);
      if (end.getTime() < Date.now()) return true;
    }
  }

  // Comprehensive status string matching for closed/awarded tenders
  const status = String(row.status || "").toLowerCase().trim();
  if (
    status.includes("closed") ||
    status.includes("award") ||
    status.includes("complete") ||
    status.includes("cancel") ||
    status.includes("past") ||
    status.includes("archive") ||
    status.includes("expire") ||
    status.includes("terminate") ||
    status.includes("conclude") ||
    status.includes("ended") ||
    status.includes("decision") ||
    status.includes("finish") ||
    status.includes("result") ||
    status.includes("evaluate") ||
    status.includes("evaluation") ||
    status.includes("history") ||
    status.includes("historical") ||
    status.includes("unsuccessful")
  ) {
    return true;
  }

  // An award notice is never open, whatever its status field says: Public Contracts Scotland files "03 Contract
  // Award Notice" and "Quick Quote Award" notices with no status and no deadline, and they filled Opportunities.
  if (isAwardNotice(row)) return true;

  // A notice with no deadline that was published over a year ago cannot still be open for bids (Find a
  // Tender 2021-2022 notices were listed under Opportunities as "Active" with "No deadline").
  // A "deadline" that is a scraped field label ("Notice Type:" from a PCS page) is no deadline. Other text such as
  // BOAMP's "Voir avis officiel" still means the portal publishes the date elsewhere, so that stays as it was.
  const sd = String(row.submission_deadline || "").trim();
  const hasRealDeadline = typeof days === "number" || !!parseDate(sd) || !!parseDate(row.deadline_date)
    || (!!sd && !/:\s*$/.test(sd)) || !!row.deadline_date;
  if (!hasRealDeadline) {
    // With no deadline and no open-looking status there is nothing to bid on.
    if (!/^(active|open|live|established)$/.test(status)) return true;
    const pub = typeof parseDate === "function" ? parseDate(row.date_published) : null;
    if (pub && Date.now() - pub.getTime() > 365 * 86400000) return true;
  }

  return false;
}

