/* "Within N miles" in Tender search. The server says where each result is (/api/tender-locations: points, how they
   were found, and for an area how far it reaches); this file measures them against the reader's own place, so changing
   the limit needs no new search. A notice whose place is not known is "unknown", never "out"; app.js hides those, and areas
   that only partly reach the limit, unless the reader ticks them back in (R2.4). */
(function (root) {
  "use strict";
  const KM_PER_MILE = 1.609344;
  const BATCH = 400;

  function distanceKm(aLat, aLon, bLat, bLon) {
    const rad = Math.PI / 180;
    const dLat = (bLat - aLat) * rad;
    const dLon = (bLon - aLon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

  /* where: the server's answer for one row (null/undefined when unknown). origin: {lat, lon}.
     Returns {state: "in" | "out" | "unknown", miles, approx, basis}. */
  function evaluate(where, origin, miles) {
    if (!where || !Array.isArray(where.points) || !where.points.length || !origin) return { state: "unknown" };
    let nearest = Infinity;
    let reach = Infinity;
    let farthest = 0;
    for (const [lat, lon, slack, box] of where.points) {
      const d = distanceKm(origin.lat, origin.lon, lat, lon);
      nearest = Math.min(nearest, d);
      // a whole region comes as a box [south, west, north, east]: a circle that covers it reaches far beyond its edges
      reach = Math.min(reach, box ? distanceKm(origin.lat, origin.lon, clamp(origin.lat, box[0], box[2]), clamp(origin.lon, box[1], box[3])) : d - (slack || 0));
      if (box) for (const [la, lo] of [[box[0], box[1]], [box[0], box[3]], [box[2], box[1]], [box[2], box[3]]]) farthest = Math.max(farthest, distanceKm(origin.lat, origin.lon, la, lo));
    }
    const limit = miles * KM_PER_MILE;
    return {
      // kept because the area reaches inside the limit, although its centre is beyond it. A notice that names only a
      // whole region ("UKJ", the South East) is partly in range unless all of the region is inside the limit: its centre
      // says nothing about where the work is (client re-test C1: Thanet and Rother were "about 35 mi").
      partly: reach <= limit && (where.region ? farthest > limit : nearest > limit),
      region: !!where.region,
      state: reach <= miles * KM_PER_MILE ? "in" : "out",
      miles: Math.round(nearest / KM_PER_MILE),
      approx: !!where.approx,
      basis: where.basis || "",
    };
  }

  function label(ev) {
    if (!ev || ev.state === "unknown") return "Distance unknown";
    if (ev.partly && ev.region) return `Partly in range: ${ev.basis || "the notice names only a whole region"}`;
    if (ev.partly) return `Partly in range: centre ${ev.miles} mi${ev.basis ? ` (${ev.basis})` : ""}`;
    if (ev.region) return ev.basis ? `In range: ${ev.basis}` : "In range";
    const miles = ev.miles < 1 ? "under 1 mi" : `${ev.approx ? "about " : ""}${ev.miles} mi`;
    return ev.basis ? `${miles} (${ev.basis})` : miles;
  }

  const rowKey = (row) => `${row.source || ""}|${row.resource_id || row.ocid || row.title || ""}`;

  /* Remembers each row's place and asks for the ones not seen yet. `post(rows)` resolves to {key: where}; `done()` runs
     after an answer arrives. A request that fails is asked again no sooner than `retryMs` later. */
  function createLocator(post, done, retryMs = 15000) {
    const known = new Map();
    let busy = false;
    let failedAt = 0;
    function want(rows) {
      if (busy || (failedAt && Date.now() - failedAt < retryMs)) return false;
      const ask = [];
      const seen = new Set();
      for (const row of rows) {
        const key = rowKey(row);
        if (known.has(key) || seen.has(key)) continue;
        seen.add(key);
        ask.push({ key, source: row.source || "", title: row.title || "", location: row.location || "",
          contracting_authority: row.contracting_authority || "", postcode: row.buyer_postcode || row.postcode || "" });
        if (ask.length >= BATCH) break;
      }
      if (!ask.length) return false;
      busy = true;
      Promise.resolve()
        .then(() => post(ask))
        .then((answers) => {
          ask.forEach((a) => known.set(a.key, (answers && answers[a.key]) || null));
          failedAt = 0;
        })
        .catch(() => { failedAt = Date.now(); })
        .then(() => { busy = false; if (!failedAt) done(); });
      return true;
    }
    return {
      want,
      get: (row) => known.get(rowKey(row)),
      asked: (row) => known.has(rowKey(row)),
    };
  }

  const api = { KM_PER_MILE, distanceKm, evaluate, label, rowKey, createLocator };
  root.TenderDistance = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
