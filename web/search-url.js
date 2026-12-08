/* The Tender search state that lives in the address (re-test 3 T6): /?q=roofing&mode=awards&portals=find_tender,pcs&scope=title.
   The notice-type "mode" defaults to Opportunities (T4), so it is only written when it is something else; the same goes for
   "all portals" and the default keyword scope. A reload or a shared link returns to the same search. */
(function (root) {
  "use strict";
  const MODES = { opportunities: "opportunities", awards: "awards", awarded: "awards", all: "all" };
  const SCOPES = ["title", "supplier", "buyer"];

  // state: { q, statusFilter, keywordScope }; portals: array of selected portal ids, or null for all; validPortals: ids that exist.
  // explicitAll: write portals=all when every portal is selected, so a shared link never depends on the reader's saved portals.
  function toParams(state, portals, explicitAll) {
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.statusFilter && state.statusFilter !== "opportunities" && state.statusFilter !== "none") p.set("mode", state.statusFilter);
    if (portals && portals.length) p.set("portals", portals.join(","));
    else if (explicitAll && state.q) p.set("portals", "all");
    if (state.keywordScope && SCOPES.includes(state.keywordScope)) p.set("scope", state.keywordScope);
    return p;
  }

  function fromSearch(search, validPortals) {
    const p = new URLSearchParams(search || "");
    const out = { mode: "opportunities", portals: null, scope: null };
    const mode = MODES[(p.get("mode") || "").toLowerCase()];
    if (mode) out.mode = mode;
    const ids = (p.get("portals") || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.length === 1 && ids[0].toLowerCase() === "all") out.all = true;
    const known = validPortals ? ids.filter((id) => validPortals.includes(id)) : ids;
    if (known.length) out.portals = known;
    const scope = (p.get("scope") || "").toLowerCase();
    if (SCOPES.includes(scope)) out.scope = scope;
    return out;
  }

  /* The filters that decide what a search shows (client re-test 4 Dec, C3: a shared link showed a different search).
     f: { counties: [names], days: "60" | "all" | ..., valueMin, valueMax, valueUnstated, miles, from, distanceUnknown,
     distancePartly, company }. Only what differs from the defaults is written. */
  const FILTER_KEYS = ["counties", "days", "vmin", "vmax", "vnone", "within", "from", "dunknown", "dpartly", "company"];
  function filtersToParams(f, p) {
    p = p || new URLSearchParams();
    if (f.counties && f.counties.length) p.set("counties", f.counties.join("|"));
    if (f.days && f.days !== "all" && f.days !== "custom") p.set("days", String(f.days));
    if (f.valueMin != null) p.set("vmin", String(f.valueMin));
    if (f.valueMax != null) p.set("vmax", String(f.valueMax));
    if ((f.valueMin != null || f.valueMax != null) && f.valueUnstated === false) p.set("vnone", "0");
    if (f.miles > 0 && f.from) {
      p.set("within", String(f.miles));
      p.set("from", f.from);
      if (f.distanceUnknown) p.set("dunknown", "1");
      if (f.distancePartly) p.set("dpartly", "1");
    }
    if (f.company) p.set("company", String(f.company));
    return p;
  }

  function filtersFromSearch(search) {
    const p = new URLSearchParams(search || "");
    const num = (k) => { const v = Number(p.get(k)); return p.has(k) && p.get(k) !== "" && isFinite(v) && v >= 0 ? v : null; };
    const out = {};
    const counties = (p.get("counties") || "").split("|").map((c) => c.trim()).filter(Boolean);
    if (counties.length) out.counties = counties;
    const days = (p.get("days") || "").trim();
    if (/^\d{1,4}$/.test(days)) out.days = days;
    if (num("vmin") != null) out.valueMin = num("vmin");
    if (num("vmax") != null) out.valueMax = num("vmax");
    if (p.get("vnone") === "0") out.valueUnstated = false;
    const miles = num("within");
    const from = (p.get("from") || "").trim().slice(0, 80);
    if (miles > 0 && from) {
      out.miles = miles;
      out.from = from;
      out.distanceUnknown = p.get("dunknown") === "1";
      out.distancePartly = p.get("dpartly") === "1";
    }
    const company = (p.get("company") || "").trim();
    if (/^\d{1,12}$/.test(company)) out.company = company;
    return out;
  }

  // A link that says what to search or how to filter it (TF-R3, F2/C.3): opening one uses exactly its filters, and what
  // the reader picked on an earlier visit is kept for a plain visit to the search page. A link with only filters
  // (?days=60&counties=Kent) counts too.
  function isLink(search) {
    const p = new URLSearchParams(search || "");
    return ["q", "mode", "portals", "scope", ...FILTER_KEYS].some((k) => p.has(k) && p.get(k) !== "");
  }

  // The counties a link asks for: [] when it names none (all of the UK, not the reader's last counties).
  // null: not a link, so the reader's own counties stand.
  function linkCounties(search) {
    if (!isLink(search)) return null;
    return filtersFromSearch(search).counties || [];
  }

  const api = { toParams, fromSearch, filtersToParams, filtersFromSearch, linkCounties, isLink, FILTER_KEYS };
  root.SearchUrl = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
