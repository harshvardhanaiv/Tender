/* The new look (docs/SCREENS_REDESIGN_PLAN.md, phases 1 and 2): the frame around every page.
   Off unless <html> has the class "tf-new", which the switch at the top of index.html sets (/?look=new, /?look=old).
   The buttons of the old top bar are MOVED here, not copied: each keeps its id and its own handler, so Messages, Support,
   credits, language and the account menu work as they always did. The look itself is in new-look.css. */
(function () {
  "use strict";

  // The label of a menu item in the new look: element id -> translation key (web/translations.js)
  const LABELS = {
    navSearch: "look_find_tenders", btnBuyerIntelligence: "pill_buyers", btnSupplierIntelligence: "pill_suppliers",
    btnAnswerBank: "look_answers", btnDropdownCompanyProfiles: "look_companies",
  };
  const GROUPS = { group_market_intelligence: "look_market", group_bid_content: "look_library" };

  // The companies offered in the switcher. snap is window.tfCompany (02-cache-and-state.js).
  function companyChoices(snap) {
    const s = snap || {};
    return (s.profiles || []).filter((p) => p && p.id && p.id !== "undefined" && p.name)
      .map((p) => ({ id: String(p.id), name: p.name, on: String(p.id) === String(s.activeId || "") }));
  }
  // Two letters for the narrow menu: "Harbour Vale Facilities" -> "HV"
  function initials(name) {
    const w = String(name || "").trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
    return ((w[0] || "").charAt(0) + (w[1] || "").charAt(0)).toUpperCase();
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { companyChoices, initials, LABELS, GROUPS };
  if (typeof document === "undefined" || !document.documentElement.classList.contains("tf-new")) return;

  const byId = (id) => document.getElementById(id);
  const PHONE = window.matchMedia("(max-width: 640px)");

  function tr(key, vars) {
    const all = window.I18N_TRANSLATIONS || {};
    let out = (all[document.documentElement.lang] || {})[key] || (all.en || {})[key] || key;
    Object.entries(vars || {}).forEach(([k, v]) => { out = out.split("{" + k + "}").join(String(v)); });
    return out;
  }
  function make(tag, cls, key) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (tag === "button") el.type = "button";
    if (key) { el.setAttribute("data-i18n", key); el.textContent = tr(key); }
    return el;
  }
  function relabel(span, key) {
    if (!span) return;
    span.setAttribute("data-i18n", key);
    span.textContent = tr(key);
  }

  // ── The company switcher: one place to choose the company, on every page ──────────────────────────────────────────
  let sw, swBtn, swList;
  function pillText() {   // 50-results-export-misc.js decides whose page this is; the switcher shows the same words
    const pill = byId("tfCompanyPill");
    if (!pill || pill.hidden) return null;
    const part = (c) => (pill.querySelector(c) || {}).textContent || "";
    return { k: part(".tf-company-pill__k"), v: part(".tf-company-pill__v"), bid: pill.classList.contains("tf-company-pill--bid") };
  }
  function paintSwitcher() {
    const p = pillText();
    const name = p ? p.v : tr("look_choose_company");
    const set = (sel, text) => { const el = swBtn.querySelector(sel); if (el.textContent !== text) el.textContent = text; };
    set(".tfn-co__k", p ? p.k : "");
    set(".tfn-co__v", name);
    set(".tfn-co__av", p ? initials(p.v) : "+");
    swBtn.title = name;
    swBtn.setAttribute("aria-label", (p ? p.k + " " : "") + name + ". " + tr("look_choose_company"));
  }
  function closeSwitcher(focusBack) {
    if (swList.hidden) return;
    swList.hidden = true;
    swBtn.setAttribute("aria-expanded", "false");
    if (focusBack) swBtn.focus();
  }
  function openSwitcher() {
    const p = pillText();
    swList.textContent = "";
    if (p && p.bid) {
      const note = make("p", "tfn-co__note");
      note.textContent = tr("look_bid_note", { name: p.v });
      swList.appendChild(note);
    }
    companyChoices(window.tfCompany).forEach((c) => {
      const b = make("button", "tfn-co__item");
      b.textContent = c.name;
      b.dataset.company = c.id;
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String(c.on));
      swList.appendChild(b);
    });
    const manage = make("button", "tfn-co__item tfn-co__item--manage", "look_manage_companies");
    manage.dataset.manage = "1";
    manage.setAttribute("role", "menuitem");
    swList.appendChild(manage);
    swList.hidden = false;
    const r = swBtn.getBoundingClientRect();
    swList.style.left = Math.max(8, Math.round(r.left)) + "px";
    swList.style.top = Math.round(r.bottom + 4) + "px";
    swBtn.setAttribute("aria-expanded", "true");
    (swList.querySelector('[aria-checked="true"]') || swList.querySelector("button")).focus();
  }
  function chooseCompany(id) {
    const p = pillText();
    if (typeof window.handleCompanyProfileSelectionChange === "function") window.handleCompanyProfileSelectionChange(id);
    if (p && p.bid) return;   // an open bid keeps the company it was started for
    if (typeof window.setWorkCompany === "function") window.setWorkCompany(id);
    // the open page's own picker follows, as if it had been used there
    document.querySelectorAll(".modal-overlay:not(.hidden) select, .cx-overlay:not(.hidden) select").forEach((s) => {
      if (!/company|profile/i.test(s.id + " " + (s.getAttribute("aria-label") || ""))) return;
      if (!s.getClientRects().length || s.value === id || !Array.from(s.options).some((o) => o.value === id)) return;
      s.value = id;
      s.dispatchEvent(new Event("change", { bubbles: true }));
    });
    if (typeof window.updateCompanyPill === "function") window.updateCompanyPill();
  }
  function buildSwitcher() {
    sw = make("div", "tfn-co");
    swBtn = make("button", "tfn-co__btn");
    swBtn.id = "tfnCompany";
    swBtn.setAttribute("aria-haspopup", "menu");
    swBtn.setAttribute("aria-expanded", "false");
    swBtn.innerHTML = '<span class="tfn-co__av" aria-hidden="true"></span><span class="tfn-co__text"><span class="tfn-co__k"></span><span class="tfn-co__v"></span></span>' +
      '<svg class="tfn-co__car" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    swList = make("div", "tfn-co__list");
    swList.id = "tfnCompanyList";
    swList.setAttribute("role", "menu");   // shell.js lets Escape through to something open over a page only when it is a menu or dialog
    swList.setAttribute("aria-label", tr("look_choose_company"));
    swList.hidden = true;
    swBtn.setAttribute("aria-controls", swList.id);
    sw.appendChild(swBtn);
    document.body.appendChild(swList);
    swBtn.addEventListener("click", (e) => { e.stopPropagation(); if (swList.hidden) openSwitcher(); else closeSwitcher(); });
    swList.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      closeSwitcher(true);
      if (b.dataset.manage) byId("btnDropdownCompanyProfiles")?.click();
      else chooseCompany(b.dataset.company);
    });
    swList.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const all = Array.from(swList.querySelectorAll("button"));
      all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
    });
    document.addEventListener("click", (e) => { if (!swList.contains(e.target)) closeSwitcher(); });
    // before the pages' own Escape handlers, so Escape closes this list and not the page under it
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || swList.hidden) return;
      e.stopImmediatePropagation();
      closeSwitcher(true);
    }, true);
    const pill = byId("tfCompanyPill");
    if (pill) new MutationObserver(paintSwitcher).observe(pill, { attributes: true, childList: true, characterData: true, subtree: true });
    window.addEventListener("tf:company", () => setTimeout(() => { if (typeof window.updateCompanyPill === "function") window.updateCompanyPill(); }, 0));
    window.addEventListener("resize", () => closeSwitcher());
    paintSwitcher();
  }

  // ── The account menu: name beside the picture; language and the way back to the old look inside ───────────────────
  function buildAccount(foot) {
    const wrap = byId("profileDropdownWrap"), btn = byId("btnProfileDropdown"), menu = byId("profileDropdownMenu");
    if (!wrap || !btn || !menu) return;
    const name = make("span", "tfn-user__name");
    btn.appendChild(name);
    const source = byId("dropdownProfileName");
    const paint = () => { const v = (source ? source.textContent : "").trim(); name.textContent = /^Loading/.test(v) ? "" : v; };
    if (source) new MutationObserver(paint).observe(source, { childList: true, characterData: true, subtree: true });
    paint();

    const langs = byId("langDropdownMenu");
    const last = byId("btnLogout");
    const sep = last && last.previousElementSibling;
    if (langs && sep) {
      const row = make("div", "tfn-lang");
      row.appendChild(make("span", "tfn-lang__t", "look_language"));
      langs.classList.add("tfn-lang__list");
      row.appendChild(langs);
      menu.insertBefore(row, sep);
      const mark = () => langs.querySelectorAll("[data-lang]").forEach((b) => {
        if (b.dataset.lang === (document.documentElement.lang || "en")) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      });
      window.addEventListener("tf:lang", mark);
      mark();
    }
    const old = make("button", "topbar-dropdown__item", "look_old");
    old.id = "tfnOldLook";
    old.setAttribute("role", "menuitem");
    old.addEventListener("click", () => { location.href = "/?look=old"; });
    if (sep) menu.insertBefore(old, sep); else menu.appendChild(old);
    foot.appendChild(wrap);
  }

  function init() {
    const rail = document.querySelector(".tf-rail"), list = document.querySelector(".tf-rail__list"), mast = document.querySelector(".tf-masthead");
    if (!rail || !list || !mast || byId("tfnFoot")) return;

    const brand = document.querySelector(".tf-brand");
    if (brand) {
      rail.insertBefore(brand, rail.firstChild);
      const fold = byId("btnRailCollapse");
      if (fold) brand.appendChild(fold);
    }
    buildSwitcher();

    Object.entries(LABELS).forEach(([id, key]) => {
      const b = byId(id), span = b && b.querySelector(":scope > span[data-i18n]");
      relabel(span, key);
      if (b) { b.setAttribute("data-i18n-title", key); b.title = tr(key); }
    });
    Object.entries(GROUPS).forEach(([from, key]) => relabel(list.querySelector(`.tf-rail__group-text[data-i18n="${from}"]`), key));
    const tab = document.querySelector('#tfTabbar [data-tab-nav="navSearch"]');
    if (tab) tab.title = tr("look_find_tenders");
    // each page is headed by the name the menu gives it
    Object.entries({ "#tenderSearchHead .pg-title": "look_find_tenders", "#buyerIntelTitle": "pill_buyers", "#supplierIntelTitle": "pill_suppliers", "#abModalTitle": "look_answers" })
      .forEach(([sel, key]) => relabel(document.querySelector(sel), key));

    // The foot of the menu, where the top bar's buttons live now
    const foot = make("div", "tfn-foot");
    foot.id = "tfnFoot";
    const label = (id, sel, key) => { const b = byId(id); if (b) { relabel(b.querySelector(sel), key); foot.appendChild(b); } return b; };
    const bell = label("btnMessageCenter", ".mc-btn__label", "look_messages");
    const conn = byId("btnConnectionsNav");
    if (conn) foot.appendChild(conn);
    label("btnSupport", ".sw-btn__label", "look_help");
    const credits = byId("btnCredits");
    if (credits) foot.appendChild(credits);
    buildAccount(foot);
    rail.appendChild(foot);

    // these two were laid out from the top bar, which is hidden now
    const panel = byId("messageCenterPanel");
    if (panel) document.body.appendChild(panel);
    const head = byId("tenderSearchHead"), own = byId("btnUploadCustomTender");
    if (head && own) { own.setAttribute("data-i18n", "look_add_tender"); own.textContent = tr("look_add_tender"); head.appendChild(own); }

    // A phone keeps one slim bar with the company and Messages; everywhere else both are in the menu
    const place = () => {
      if (PHONE.matches) { mast.insertBefore(sw, mast.firstChild); if (bell) mast.appendChild(bell); }
      else { rail.insertBefore(sw, brand ? brand.nextSibling : rail.firstChild); if (bell) foot.insertBefore(bell, foot.firstChild); }
      closeSwitcher();
    };
    PHONE.addEventListener("change", place);
    place();
    // On a phone the menu closes when something in its foot is chosen (03-preferences.js does this for the pages only)
    foot.addEventListener("click", (e) => {
      if (e.target.closest("#btnMessageCenter, #btnSupport, #btnCredits, #profileDropdownMenu .topbar-dropdown__item")) document.body.classList.remove("tf-rail-open");
    });
    window.addEventListener("tf:lang", paintSwitcher);

    // ?look=new has done its work: take it out of the address
    try {
      const u = new URL(location.href);
      if (u.searchParams.has("look")) { u.searchParams.delete("look"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
    } catch (e) { /* the address stays as it is */ }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
