/* Drop-a-pin location picker and "remember my last location" for the three distance panels
   (Supplier Intelligence, Buyer Intelligence, Planning). Each panel keeps its own select / postcode box / GPS button;
   this file adds a "Pin on map" button beside the GPS one and remembers whatever place the reader last chose, so the next
   search (and the next visit) starts from it until they change or clear it.

   How it learns the place without touching the panels' own handlers: every panel rewrites its status line when the place
   changes, and the panel keeps the coordinates in a state object (Supplier, Buyer) or in hidden lat/lng fields (Planning).
   The status line is watched; the coordinates are read from there. */
(function (root) {
  "use strict";
  var LONDON = { lat: 51.5074, lon: -0.1278, label: "London" };
  var PANELS = [
    { name: "supplier", state: function () { return root._supplierFilterState; }, sel: "selSupplierLocationCity", txt: "txtSupplierLocationCustom", lbl: "lblSupplierLocationStatus", gps: "btnSupplierUseBrowserLocation", radius: "rngSupplierRadiusFilter" },
    { name: "buyer", state: function () { return root._buyerFilterState; }, sel: "selBuyerLocationCity", txt: "txtBuyerLocationCustom", lbl: "lblLocationStatus", gps: "btnUseBrowserLocation", radius: "rngRadiusFilter" },
    { name: "planning", form: "planningFilterBar", sel: "selPlanningLocationCity", txt: "txtPlanningLocationCustom", lbl: "lblPlanningLocationStatus", gps: "btnPlanningUseBrowserLocation", radius: "rngPlanningRadiusFilter" }
  ];
  var keyFn = function () { return "tf_last_location"; };
  var clearBtns = [];   // every panel's ✕, shown together while a place is remembered
  var touched = {};     // panel name -> the reader changed that panel's place themselves (only then is the place remembered)
  var quietUntil = 0;   // after ✕, the panels rewrite their own status lines; none of that is the reader choosing a place

  function valid(loc) {
    return !!loc && isFinite(loc.lat) && isFinite(loc.lon) && Math.abs(loc.lat) <= 90 && Math.abs(loc.lon) <= 180 && String(loc.label || "").length > 0;
  }
  function recall() {
    try { var v = JSON.parse(localStorage.getItem(keyFn()) || "null"); return valid(v) ? v : null; } catch (e) { return null; }
  }
  function remember(loc) {
    if (!valid(loc)) return false;
    try { localStorage.setItem(keyFn(), JSON.stringify({ lat: +loc.lat, lon: +loc.lon, label: String(loc.label).slice(0, 120) })); return true; } catch (e) { return false; }
  }
  function forget() { try { localStorage.removeItem(keyFn()); } catch (e) { /* storage blocked */ } }
  // The ✕ beside each pin shows while a place is remembered (also called once the user's own storage key is known).
  function syncClears() { var on = !!recall(); clearBtns.forEach(function (b) { b.classList.toggle("hidden", !on); }); }
  function configure(opts) { if (opts && opts.storageKey) { keyFn = opts.storageKey; syncClears(); } }

  function byId(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(loc) { return Number(loc.lat).toFixed(2) + ", " + Number(loc.lon).toFixed(2); }

  function read(p) {
    if (p.form) {
      var f = byId(p.form); if (!f || !f.elements.lat) return null;
      return { lat: parseFloat(f.elements.lat.value), lon: parseFloat(f.elements.lng.value) };
    }
    var st = p.state(); return st ? { lat: st.userLat, lon: st.userLon, label: st.locationLabel } : null;
  }
  function write(p, loc) {
    if (p.form) {
      var f = byId(p.form); if (!f || !f.elements.lat) return false;
      f.elements.lat.value = loc.lat; f.elements.lng.value = loc.lon; return true;
    }
    var st = p.state(); if (!st) return false;
    st.userLat = loc.lat; st.userLon = loc.lon; st.locationLabel = loc.label; return true;
  }

  // The panel's status line, drawn by tfLocationNote() in app.js (React when it is there)
  function note(lbl, m) {
    if (!lbl) return;
    if (typeof root.tfLocationNote === "function") return root.tfLocationNote(lbl, m);
    lbl.innerHTML = esc(m.text) + (m.strong ? "<strong>" + esc(m.strong) + "</strong>" + esc(m.after || "") : "");
  }

  function setPinOption(p, loc) {
    var sel = byId(p.sel), lbl = byId(p.lbl), txt = byId(p.txt);
    if (sel) {
      var opt = sel.querySelector("option[value='pin']");
      if (!opt) { opt = document.createElement("option"); opt.value = "pin"; sel.insertBefore(opt, sel.firstChild); }
      opt.textContent = "📌 " + loc.label;
      sel.value = "pin";
    }
    if (txt) txt.classList.add("hidden");
    note(lbl, { text: "📌 Measuring distance from ", strong: loc.label, after: " (" + fmt(loc) + ")" });
  }

  // Put a place into a panel. refresh=true re-runs the panel's search the way its own distance slider does.
  function apply(p, loc, refresh, radiusMiles) {
    if (!write(p, loc)) return;
    setPinOption(p, loc);
    var r = byId(p.radius);
    if (refresh && r) {
      // the distance picked on the map (0 = any); with none given, "Any distance" becomes 25 miles so the place is not ignored
      var want = radiusMiles != null ? radiusMiles : (parseFloat(r.value) === 0 ? 25 : parseFloat(r.value));
      if (parseFloat(r.value) !== want) { r.value = String(want); r.dispatchEvent(new Event("input", { bubbles: true })); }
      r.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  function applyEverywhere(loc, except) {
    PANELS.forEach(function (p) { if (p !== except) { try { apply(p, loc, false); } catch (e) { /* panel not on this page */ } } });
  }

  // ── the map ───────────────────────────────────────────────────────────────────────────────
  // The dialog's box ({ step, max }: the distance slider's step and top, in miles). React draws it in the built app
  // (PinBox in frontend/src/screens/LocationNote.tsx), leaving the map's box to Leaflet; openPicker() wires it.
  function pinBoxHtml(v) {
    var step = v.step, maxMiles = v.max;
    return '<div class="tf-pin-modal__box" role="dialog" aria-modal="true" aria-label="Pin a location">' +
      '<div class="tf-pin-modal__head"><b>Pin your location</b><button type="button" class="tf-pin-modal__x" aria-label="Close">×</button></div>' +
      '<div class="tf-pin-modal__search"><input type="text" class="input" placeholder="Find a postcode or town, or click the map to drop a pin" aria-label="Find a postcode or town">' +
      '<button type="button" class="btn btn--secondary tf-pin-find">Find</button></div>' +
      '<div class="tf-pin-modal__radius"><label>Distance <b class="tf-pin-miles"></b></label><input type="range" class="tf-pin-range" min="' + step + '" max="' + maxMiles + '" step="' + step + '" aria-label="Distance from the pin in miles"><label class="tf-pin-any"><input type="checkbox" class="tf-pin-anyd"> Any distance</label></div>' +
      '<div class="tf-pin-modal__map" tabindex="-1"></div>' +
      '<div class="tf-pin-modal__foot"><span class="tf-pin-modal__hint">Click anywhere to drop a pin. Drag it to adjust.</span>' +
      '<button type="button" class="btn btn--secondary tf-pin-cancel">Cancel</button><button type="button" class="btn btn--primary tf-pin-use" disabled>Use this location</button></div></div>';
  }
  function openPicker(start, done, opts) {
    opts = opts || {};
    var maxMiles = opts.maxMiles > 0 ? opts.maxMiles : 100;
    var step = opts.stepMiles > 0 ? opts.stepMiles : 1;
    var miles = opts.radiusMiles > 0 ? Math.min(opts.radiusMiles, maxMiles) : Math.min(25, maxMiles);
    miles = Math.max(step, Math.min(maxMiles, Math.round(miles / step) * step));
    if (!root.L && root.tfWhenLeaflet && root.tfWhenLeaflet(function () { openPicker(start, done, opts); })) return;
    if (!root.L) { if (root.showToast) root.showToast("The map is still loading. Try again in a moment.", "error"); return; }
    var from = valid(start) ? start : LONDON;
    var chosen = null;
    var wrap = document.createElement("div");
    wrap.className = "tf-pin-modal";
    var box = { step: step, max: maxMiles };
    if (!(typeof root.TFDraw === "function" && root.TFDraw("pinBox", wrap, box))) wrap.innerHTML = pinBoxHtml(box);
    document.body.appendChild(wrap);
    var map = root.L.map(wrap.querySelector(".tf-pin-modal__map")).setView([from.lat, from.lon], valid(start) ? 11 : 6);
    root.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
    var marker = null, circle = null, use = wrap.querySelector(".tf-pin-use"), hint = wrap.querySelector(".tf-pin-modal__hint");
    var range = wrap.querySelector(".tf-pin-range"), milesEl = wrap.querySelector(".tf-pin-miles"), anyD = wrap.querySelector(".tf-pin-anyd");
    range.value = miles; anyD.checked = false;   // a pin with no distance would do nothing, so the picker starts at the last distance (25 mi if there was none)
    function drawCircle() {
      var any = anyD.checked;
      range.disabled = any;
      milesEl.textContent = any ? "any" : miles + " mi";
      if (circle) { circle.remove(); circle = null; }
      if (!any && chosen && root.L.circle) {
        circle = root.L.circle([chosen.lat, chosen.lon], { radius: miles * 1609.344, color: "#2563eb", weight: 1.5, fillOpacity: 0.08 }).addTo(map);
        try { map.fitBounds(circle.getBounds(), { maxZoom: 13, padding: [20, 20] }); } catch (e) { /* the map has no size yet */ }
      }
    }
    range.addEventListener("input", function () { miles = parseInt(range.value, 10) || step; if (circle) circle.setRadius(miles * 1609.344); milesEl.textContent = miles + " mi"; });
    range.addEventListener("change", drawCircle);
    anyD.addEventListener("change", drawCircle);
    function drop(lat, lon, label) {
      chosen = { lat: lat, lon: lon, label: label || "Pinned location" };
      if (!marker) {
        marker = root.L.marker([lat, lon], { draggable: true }).addTo(map);
        marker.on("dragend", function () { var ll = marker.getLatLng(); drop(ll.lat, ll.lng); });
      } else marker.setLatLng([lat, lon]);
      use.disabled = false;
      hint.textContent = "📌 " + chosen.label + " (" + fmt(chosen) + ")";
      if (circle) circle.setLatLng([lat, lon]); else drawCircle();
    }
    if (valid(start)) drop(start.lat, start.lon, start.label);
    map.on("click", function (e) { drop(e.latlng.lat, e.latlng.lng); });
    function close() { try { map.remove(); } catch (e) { /* already gone */ } wrap.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    function find() {
      var q = wrap.querySelector("input").value.trim();
      if (!q || typeof root.resolveLocationAsync !== "function") return;
      hint.textContent = "Looking up…";
      root.resolveLocationAsync(q).then(function (f) {
        if (!f) { hint.textContent = "Could not find “" + q + "”. Click the map instead."; return; }
        map.setView([f.lat, f.lon], 12);
        drop(f.lat, f.lon, f.name || q);
      });
    }
    wrap.querySelector(".tf-pin-find").addEventListener("click", find);
    wrap.querySelector("input").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); find(); } });
    wrap.querySelector(".tf-pin-cancel").addEventListener("click", close);
    wrap.querySelector(".tf-pin-modal__x").addEventListener("click", close);
    wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) close(); });
    use.addEventListener("click", function () {
      var c = chosen; close();
      if (c) { c.radiusMiles = anyD.checked ? 0 : miles; if (done) done(c); }
    });
    setTimeout(function () { map.invalidateSize(); }, 50);
  }

  // ── wiring ───────────────────────────────────────────────────────────────────────────────
  function bind(p) {
    var gps = byId(p.gps), lbl = byId(p.lbl), sel = byId(p.sel);
    if (!gps || !lbl || !sel || gps.dataset.pinBound) return;
    gps.dataset.pinBound = "1";
    var pin = document.createElement("button");
    pin.type = "button"; pin.className = "btn btn--secondary btn--icon tf-pin-btn"; pin.title = "Drop a pin on the map"; pin.setAttribute("aria-label", "Drop a pin on the map");
    pin.textContent = "📌";
    gps.insertAdjacentElement("afterend", pin);
    var clear = document.createElement("button");
    clear.type = "button"; clear.className = "btn btn--secondary btn--icon tf-pin-clear hidden"; clear.title = "Forget my saved location"; clear.setAttribute("aria-label", "Forget my saved location"); clear.textContent = "✕";
    pin.insertAdjacentElement("afterend", clear);
    clearBtns.push(clear);
    function showClear() { syncClears(); }
    // the place is only remembered when the reader changed it in this panel (a city, a postcode, GPS), not when the page or
    // another panel wrote it
    function mark() { touched[p.name] = true; }
    sel.addEventListener("change", mark);
    var txtEl = byId(p.txt);
    if (txtEl) { txtEl.addEventListener("change", mark); txtEl.addEventListener("keydown", function (e) { if (e.key === "Enter") mark(); }); }
    gps.addEventListener("click", mark);

    pin.addEventListener("click", function () {
      var cur = read(p), r = byId(p.radius);
      var startAt = valid(Object.assign({ label: "x" }, cur)) ? { lat: cur.lat, lon: cur.lon, label: (cur && cur.label) || "Current location" } : recall();
      openPicker(startAt, function (loc) {
        remember(loc); touched[p.name] = true; apply(p, loc, true, loc.radiusMiles); applyEverywhere(loc, p); showClear();
        if (root.showToast) root.showToast("Location saved. Searches start from here until you change or clear it.", "success");
      }, { radiusMiles: r ? parseFloat(r.value) : 25, maxMiles: r ? parseFloat(r.max) : 100, stepMiles: r && parseFloat(r.step) > 0 ? parseFloat(r.step) : 1 });
    });
    clear.addEventListener("click", function () {
      touched = {}; quietUntil = Date.now() + 2000;
      forget(); showClear();
      var london = Object.assign({}, LONDON);
      PANELS.forEach(function (q) {
        var s = byId(q.sel); if (!s) return;
        write(q, london);
        var o = s.querySelector("option[value='pin']"); if (o) o.remove();
        note(byId(q.lbl), { text: "Measuring distance from London" });
        s.value = s.querySelector("option[value='London']") ? "London" : s.value;
      });
      var r = byId(p.radius); if (r) r.dispatchEvent(new Event("change", { bubbles: true }));
      if (root.showToast) root.showToast("Saved location cleared.", "success");
    });

    // Learn the place from the panel's own status line.
    var timer = null;
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (Date.now() < quietUntil || !touched[p.name]) return;   // the page, another panel or ✕ wrote it: not a choice
        var v = sel.value;
        if (v === "custom" || v === "pin") return;       // still typing, or the place is already remembered
        if (v === "profile") { forget(); showClear(); return; }   // went back to the profile default
        var loc = read(p); var label = (loc && loc.label) || (v === "pin" ? "" : sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : "");
        var txt = byId(p.txt);
        if (v === "gps") label = "Your GPS location";
        else if (txt && !txt.classList.contains("hidden") && txt.value.trim()) label = txt.value.trim();
        if (loc && remember({ lat: loc.lat, lon: loc.lon, label: label || "Saved location" })) { applyEverywhere(recall(), p); showClear(); }
      }, 400);
    }).observe(lbl, { childList: true, characterData: true, subtree: true });
    showClear();
  }

  function init() {
    var saved = recall();
    PANELS.forEach(function (p) {
      try { bind(p); if (saved && byId(p.sel)) apply(p, saved, false); } catch (e) { /* a panel that is not on this page */ }
    });
    syncClears();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  }
  root.TFLocation = { configure: configure, recall: recall, remember: remember, forget: forget, valid: valid, openPicker: openPicker, init: init, pinBoxHtml: pinBoxHtml };
  if (typeof module !== "undefined" && module.exports) module.exports = root.TFLocation;
})(typeof window !== "undefined" ? window : globalThis);
