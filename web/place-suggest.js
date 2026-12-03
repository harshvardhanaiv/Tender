/* Suggestions while a town or county is typed in a "Measure from" box: a list under the box, picked with a click or the
   arrow keys and Enter. Picking fills the box and fires its usual "change", so each page measures as it did before. */
(function (root) {
  "use strict";
  const WAIT_MS = 150;
  const picked = new Map(); // "chelmsford, essex" -> {lat, lon, name}, so the page need not look a suggestion up again

  /* The place a suggestion offered earlier names, or null. */
  function known(text) {
    return picked.get(String(text || "").trim().toLowerCase()) || null;
  }

  function worthAsking(text) {
    const q = String(text || "").trim();
    return q.length >= 2 && !/\d/.test(q); // a postcode is typed in full
  }

  function attach(input, ask) {
    if (!input || input.dataset.suggest) return null;
    input.dataset.suggest = "1";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    const list = document.createElement("ul");
    list.className = "tf-suggest hidden";
    list.id = `${input.id}Suggest`;
    list.setAttribute("role", "listbox");
    input.setAttribute("aria-controls", list.id);
    input.insertAdjacentElement("afterend", list);

    let places = [];
    let at = -1;
    let timer = null;
    let turn = 0;

    function close() {
      clearTimeout(timer);
      turn += 1;
      places = [];
      at = -1;
      list.textContent = "";
      list.classList.add("hidden");
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }

    function mark(i) {
      at = i;
      [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === at)));
      if (at >= 0) input.setAttribute("aria-activedescendant", list.children[at].id);
    }

    function choose(i) {
      const place = places[i];
      if (!place) return;
      input.value = place.label;
      close();
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function show(found) {
      places = found;
      at = -1;
      list.textContent = "";
      found.forEach((p, i) => {
        picked.set(p.label.toLowerCase(), { lat: p.lat, lon: p.lon, name: p.label });
        const li = document.createElement("li");
        li.id = `${list.id}-${i}`;
        li.className = "tf-suggest__item";
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        li.textContent = p.label;
        // mousedown, and kept from the box: a blur would fire "change" on the half-typed word first
        li.addEventListener("mousedown", (e) => e.preventDefault());
        li.addEventListener("click", (e) => { e.stopPropagation(); choose(i); });
        list.appendChild(li);
      });
      list.classList.toggle("hidden", !found.length);
      input.setAttribute("aria-expanded", String(found.length > 0));
    }

    input.addEventListener("input", () => {
      const q = input.value.trim();
      close();
      if (!worthAsking(q)) return;
      const mine = turn;
      timer = setTimeout(async () => {
        let found = [];
        try { found = await ask(q); } catch (e) { return; } // no suggestions: the typed text still works
        if (mine === turn && input.value.trim() === q) show(found || []);
      }, WAIT_MS);
    });

    // capture: before the page's own Enter handling on the same box
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && at < 0) { close(); return; }
      if (list.classList.contains("hidden")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        mark(at < 0 && step < 0 ? places.length - 1 : (at + step + places.length) % places.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        choose(at);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // closes the list, not the filter it sits in
        close();
      }
    }, true);

    input.addEventListener("blur", close);
    return { close, choose };
  }

  function askServer(q) {
    return fetch(`/api/place-suggest?q=${encodeURIComponent(q)}`, { credentials: "same-origin" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => d.places || []);
  }

  const api = { attach, known, worthAsking };
  root.PlaceSuggest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined") {
    ["rmDistanceFrom", "txtSupplierLocationCustom", "txtBuyerLocationCustom", "txtPlanningLocationCustom"]
      .forEach((id) => attach(document.getElementById(id), askServer));
  }
})(typeof window !== "undefined" ? window : globalThis);
