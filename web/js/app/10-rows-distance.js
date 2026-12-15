initPortalPicker();

const SOURCE_FROM_URL = [
  ["etenders.gov.ie", "etenders_ie"],
  ["etendersni.gov.uk", "etenders_ni"],
  ["sell2wales.gov.wales", "sell2wales"],
  ["publiccontractsscotland.gov.uk", "pcs"],
  ["find-tender.service.gov.uk", "find_tender"],
  ["contractsfinder.service.gov.uk", "contracts_finder"],
];

function normalizeRow(row) {
  let source = row.source;
  const detailUrl = String(row.detail_url || "").toLowerCase();
  if (!source && detailUrl) {
    for (const [host, id] of SOURCE_FROM_URL) {
      if (detailUrl.includes(host)) {
        source = id;
        break;
      }
    }
  }
  if (!source && state.scope && state.scope !== "all") {
    source = state.scope;
  }
  // One name per portal, however old the row (a saved "Find a Tender" row next to a live "Find a Tender (UK)" one, TF-R1)
  const source_label =
    (source ? SOURCES_LABEL[source] : "") || row.source_label || source || "Unknown";
  return { ...row, source, source_label };
}

// TF-R1 (F1): a copy of a notice that names no place ("Location not specified", as Find a Tender's live rows do) never
// replaces the place already known for it (County Hall, Maidstone), so a finished live check cannot hide it.
function keepKnownPlaces(incoming, known) {
  if (!known || !known.length || typeof SearchCache === "undefined" || typeof isLocationUnstated !== "function") return incoming;
  const byId = new Map();
  for (const r of known) {
    if (r && !isLocationUnstated(r)) byId.set(SearchCache.rowIdentity(r), r);
  }
  if (!byId.size) return incoming;
  return incoming.map((r) => {
    if (!r || !isLocationUnstated(r)) return r;
    const old = byId.get(SearchCache.rowIdentity(r));
    if (!old) return r;
    const out = { ...r, location: old.location, region: old.region || r.region, location_not_stated: false };
    for (const k of ["location_source", "place", "buyer_locality", "buyer_postcode", "buyer_region_code"]) {
      if (old[k] && (k === "place" || k === "location_source" || !r[k])) out[k] = old[k];
    }
    return out;
  });
}

function rowKey(row) {
  const source = row.source || "etenders_ie";
  const rid = String(row.resource_id || row.ocid || row.title || "").trim();
  return rid ? `${source}:${rid}` : "";
}

function tenderPermalink(row) {
  if (!row) return "/";
  const source = encodeURIComponent(row.source || "etenders_ie");
  const id = encodeURIComponent(row.resource_id || row.ocid || row.id || "");
  const title = encodeURIComponent((row.title || "").trim());
  if (!id) return "/";
  return `/?source=${source}&id=${id}${title ? `&title=${title}` : ""}`;
}

// Every county name: what "All Counties" means. An empty list used to be saved by the county Clear button; the server read it
// as "all" but the page's own filter as "none", and every UK tender disappeared (10 Dec live test D.3).
function allCountyNames() {
  return typeof UK_COUNTIES !== "undefined" && Array.isArray(UK_COUNTIES) ? UK_COUNTIES.map((c) => (typeof c === "object" ? c.name : c)) : [];
}

// The search on screen was asked of some portals and counties. A filter change that only narrows them filters what is there;
// one that widens them (a portal, country or county it never asked about) runs it again, or the new choice showed nothing new
// while the chip said "All portals" (10 Dec live test D.4).
var _widenTimer = null;
function rerunIfSearchWidened() {
  if (!(state.q || "").trim() || !state._searchedWith || state._applyingFilters) return;
  clearTimeout(_widenTimer);
  _widenTimer = setTimeout(() => {
    const was = state._searchedWith;
    if (!was || !(state.q || "").trim()) return;
    const scopeNow = getScopeValue();
    const portals = (sc) => (sc === "all" ? null : new Set(sc.split(",")));
    const before = portals(was.scope), now = portals(scopeNow);
    const morePortals = before !== null && (now === null || [...now].some((id) => !before.has(id)));
    const cBefore = was.counties, cNow = activeCountySelection();
    const moreCounties = cBefore.length > 0 && (cNow.length === 0 || cNow.some((c) => !cBefore.includes(c)));
    if (morePortals || moreCounties) search();
  }, 700);
}

// The county filter only applies once the reader has narrowed the selection. With every county ticked (the saved default)
// it excluded nothing the reader had chosen, yet it still dropped notices that name no listed county ("N results hidden by
// your county filter") with no filter visible anywhere. All counties selected means no county filter.
function activeCountySelection() {
  const selected = Array.isArray(state.selectedUkCounties) ? state.selectedUkCounties : [];
  if (!selected.length || typeof UK_COUNTIES === "undefined" || !Array.isArray(UK_COUNTIES) || !UK_COUNTIES.length) return selected;
  const every = UK_COUNTIES.every((c) => selected.includes(typeof c === "object" ? c.name : c));
  return every ? [] : selected;
}

// ── Distance ("within N miles") ──────────────────────────────────────────────────────────────────
// var, not const: the page draws its first list before this line of the script has run
var tenderLocator = typeof TenderDistance !== "undefined"
  ? TenderDistance.createLocator(
      (rows) => fetch("/api/tender-locations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows }) })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then((d) => d.locations || {}),
      () => redrawForDistance())
  : null;

function distanceFilterOn() {
  return !!(tenderLocator && state.distanceMiles > 0 && state.distanceOrigin);
}

function distanceBadgeHtml(row) {
  return distanceBadgeViewHtml(distanceBadgeModel(row));
}

// The distance badge as data: null, or { unknown, why, text }
function distanceBadgeModel(row) {
  if (!row || !row._distance) return null;
  const waiting = !tenderLocator.asked(row);
  const text = waiting ? "Checking distance…" : TenderDistance.label(row._distance);
  const unknown = row._distance.state === "unknown";
  const why = unknown
    ? "Nothing in this notice says where the work is, so it is not hidden by your distance limit"
    : "Measured in a straight line from your starting place";
  return { unknown, why, text };
}

function distanceBadgeViewHtml(m) {
  if (!m) return "";
  return `<span class="distance-badge${m.unknown ? " distance-badge--unknown" : ""}" title="${esc(m.why)}">📍 ${esc(m.text)}</span>`;
}

function redrawForDistance() {
  renderRows();
  updateResultsTotal();
  if (typeof updateRightmoveResultsCount === "function") updateRightmoveResultsCount();
}

function setDistanceStatus(text) {
  if ($("rmDistanceStatus")) $("rmDistanceStatus").textContent = text || "";
}

// Reads the two controls and applies them. The place is looked up only when its text has changed.
var _distanceAsk;
async function applyDistanceControls() {
  const ask = (_distanceAsk = (_distanceAsk || 0) + 1);
  const miles = parseFloat($("rmDistanceMiles")?.value || "0") || 0;
  const text = ($("rmDistanceFrom")?.value || "").trim();
  let origin = null;
  if (miles > 0 && !text) {
    setDistanceStatus("Enter the postcode or town to measure from.");
  } else if (miles > 0) {
    if (state.distanceOrigin && state.distanceOrigin.label === text) {
      origin = state.distanceOrigin;
    } else {
      setDistanceStatus("Looking up that place…");
      const found = await resolveLocationAsync(text);
      if (ask !== _distanceAsk) return; // a newer choice was made while this one was being looked up
      if (found) origin = { lat: found.lat, lon: found.lon, label: text };
      else setDistanceStatus(`"${text}" was not found. Try a full postcode or a town. No distance limit is applied.`);
    }
  }
  if (origin) {
    if (state.distanceFromManual) lsSet(LS_DISTANCE_FROM, text);
    const unknownNote = (state.distanceIncludeUnknown ? " Notices with no known place stay in the list." : " Notices with no known place are hidden.")
      // "So are areas…" read as if those stayed in too, after "stay in the list" (10 Dec live test D.6)
      + (state.distanceStrict ? " Areas that only partly reach the limit are hidden." : " Areas that partly reach the limit stay in.");
    setDistanceStatus(`Within ${miles} miles of ${text}${distanceFromWhose(text)}, in a straight line.${unknownNote}`);
  } else if (!(miles > 0)) {
    setDistanceStatus(text ? `Measuring from ${text}${distanceFromWhose(text)}. Now choose a distance under Within.` : "");
  }
  state.distanceMiles = origin ? miles : 0;
  state.distanceOrigin = origin || (text ? state.distanceOrigin : null) || null;
  state.currentPage = 1;
  redrawForDistance();
}

var LS_DISTANCE_FROM = "tf_distance_from";

function profilePostcode() {
  const meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null;
  return String((meta && meta.postcode) || "").trim();
}

// Says whose postcode is being measured from (R2.3), or that the chosen company has none to offer
function distanceFromWhose(text) {
  const meta = typeof getActiveProfileMeta === "function" ? getActiveProfileMeta() : null;
  if (!meta || !meta._name) return "";
  const pc = String(meta.postcode || "").trim();
  if (!pc) return state.distanceFromManual ? "" : ` (${meta._name} has no postcode in its company profile)`;
  return pc.toLowerCase() === String(text || "").trim().toLowerCase() ? ` (from ${meta._name})` : "";
}

// The starting place: the active "Bidding as" company's postcode, unless the reader typed another place
function prefillDistanceFrom() {
  const box = $("rmDistanceFrom");
  if (!box || state.distanceFromManual) return;
  const pc = profilePostcode();
  box.value = pc || box.value.trim() || lsGet(LS_DISTANCE_FROM, "");
  if (state.distanceMiles > 0) return;
  if (box.value) setDistanceStatus(`Measuring from ${box.value}${distanceFromWhose(box.value)}. Now choose a distance under Within.`);
  else if (distanceFromWhose("")) setDistanceStatus(`Type a postcode or town${distanceFromWhose("")}.`);
}

function initDistanceFilter() {
  $("chipDistance")?.addEventListener("click", prefillDistanceFrom);
  $("rmDistanceMiles")?.addEventListener("change", () => { prefillDistanceFrom(); applyDistanceControls(); });
  $("rmDistanceFrom")?.addEventListener("input", () => {
    state.distanceFromManual = Boolean(($("rmDistanceFrom")?.value || "").trim());
  });
  $("rmDistanceFrom")?.addEventListener("change", () => {
    state.distanceFromManual = Boolean(($("rmDistanceFrom")?.value || "").trim());
    applyDistanceControls();
  });
  $("rmDistanceIncludeUnknown")?.addEventListener("change", (e) => {
    state.distanceIncludeUnknown = !!e.target.checked;
    applyDistanceControls();
  });
  $("rmDistanceStrict")?.addEventListener("change", (e) => {
    state.distanceStrict = !!e.target.checked;
    state.currentPage = 1;
    redrawForDistance();
  });
}

function resetDistanceFilter() {
  _distanceAsk = (_distanceAsk || 0) + 1;
  state.distanceMiles = 0;
  state.distanceIncludeUnknown = false;
  state.distanceStrict = true;
  state.distanceFromManual = false;
  if ($("rmDistanceMiles")) $("rmDistanceMiles").value = "0";
  if ($("rmDistanceIncludeUnknown")) $("rmDistanceIncludeUnknown").checked = false;
  if ($("rmDistanceStrict")) $("rmDistanceStrict").checked = true;
  setDistanceStatus("");
}

function hasActiveFilters() {
  return (
    distanceFilterOn() ||
    state.dateFilterPreset !== "all" ||
    state.statusFilter !== "all" ||
    (state.sourceFilter && state.sourceFilter !== "all") ||
    state.valueMin != null ||
    state.valueMax != null ||
    (state.fitMin != null && fitActive()) ||
    activeCountySelection().length > 0
  );
}

function sourceBadgeClass(source) {
  const map = {
    pcs: "source-badge--pcs",
    sell2wales: "source-badge--wales",
    etenders_ni: "source-badge--ni",
    etenders_ie: "source-badge--ie",
    find_tender: "source-badge--ft",
  };
  return map[source] || "";
}

function updateDeadlineAlert() {
  // Disabled as per user request to remove deadline alert banner
}


