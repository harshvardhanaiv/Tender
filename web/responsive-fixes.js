/* Small page behaviours that go with responsive-fixes.css:
   - a Filters button that opens / closes the filter chips on a phone;
   - accessible names for icon buttons and form fields that had none (QA: 7 buttons, 15 fields),
     and a page heading. Names are taken from the control's own title, placeholder or id. */
(function () {
  "use strict";

  function humanise(text) {
    return String(text || "")
      .replace(/^(btn|chk|txt|sel|chip|rm|lbl|inp)(?=[A-Z_-])/, "")
      .replace(/[_-]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^./, (c) => c.toUpperCase());
  }

  // ids that a <label for="..."> points at. Built once per pass: looking each control up with its own
  // querySelector was O(controls x labels) and cost ~400 ms of start-up on a mid-range laptop.
  function labelledIds() {
    const ids = new Set();
    document.querySelectorAll("label[for]").forEach((l) => ids.add(l.htmlFor));
    return ids;
  }

  function hasName(el, ids) {
    if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return true;
    if (el.id && ids.has(el.id)) return true;
    if (el.closest("label")) return true;
    if (el.tagName === "BUTTON" && el.textContent.trim()) return true;
    return false;
  }

  function nameFor(el) {
    return el.getAttribute("title") || el.getAttribute("placeholder") || humanise(el.id || el.getAttribute("name") || String(el.className || "").split(" ")[0]);
  }

  const CONTROLS = "button, input:not([type=hidden]), select, textarea";
  const done = new WeakSet(); // controls already named; never looked at again

  function labelControls(roots) {
    const ids = labelledIds();
    const one = (el) => {
      if (done.has(el)) return;
      if (hasName(el, ids)) { done.add(el); return; }
      const name = nameFor(el);
      if (name) { el.setAttribute("aria-label", name); done.add(el); }
    };
    for (const root of roots || [document]) {
      if (root.nodeType !== 1 && root !== document) continue;
      // new content inside a control (a button whose text became an icon) means looking at it again
      const host = root.parentElement && root.parentElement.closest(CONTROLS);
      if (host) { done.delete(host); one(host); }
      if (root.matches && root.matches(CONTROLS)) one(root);
      root.querySelectorAll(CONTROLS).forEach(one);
    }
  }

  const idle = window.requestIdleCallback ? (fn) => window.requestIdleCallback(fn, { timeout: 2000 }) : (fn) => setTimeout(fn, 200);

  function addHeading() {
    if (document.querySelector("h1")) return;
    const main = document.getElementById("mainContent") || document.querySelector("main") || document.body;
    const h1 = document.createElement("h1");
    h1.className = "sr-only";
    h1.textContent = "TenderFlow: public tender search";
    main.insertBefore(h1, main.firstChild);
  }

  function addFiltersButton() {
    const bar = document.getElementById("focusPillBar");
    if (!bar || document.getElementById("btnMobileFilters")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btnMobileFilters";
    btn.className = "tf-mobile-filters-btn";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "focusPillBar");
    btn.textContent = "Filters";
    btn.addEventListener("click", () => {
      const open = bar.classList.toggle("is-open");
      btn.setAttribute("aria-expanded", String(open));
    });
    const keyword = bar.querySelector(".tf-keyword");
    if (keyword && keyword.nextSibling) bar.insertBefore(btn, keyword.nextSibling);
    else bar.appendChild(btn);
  }

  // S14: Planning leads and Supplier intelligence filled a phone's first screens with their filters
  function addPageFiltersButton(barId) {
    const bar = document.getElementById(barId);
    if (!bar || bar.querySelector(".tf-mobile-filters-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tf-mobile-filters-btn";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", barId);
    btn.textContent = "Filters";
    btn.addEventListener("click", () => btn.setAttribute("aria-expanded", String(bar.classList.toggle("is-open"))));
    bar.insertBefore(btn, bar.firstElementChild ? bar.firstElementChild.nextSibling : null);
  }

  function init() {
    addHeading();
    ["planningFilterBar", "supplierFilterBar"].forEach(addPageFiltersButton);
    addFiltersButton();
    // the first pass waits for a quiet moment, so it never holds up the first screen
    idle(() => labelControls());
    // content drawn later (dialogs, result rows, popovers): label only what was added
    let timer = null;
    let added = [];
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) added.push(n);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const roots = added.filter((n) => n.isConnected);
        added = [];
        if (roots.length) labelControls(roots);
      }, 400);
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
