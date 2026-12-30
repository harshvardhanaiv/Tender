/* "My profile" page furniture (section nav, AI provider cards, unsaved note) and the "Bid on custom tender" 3-step page.
   The profile keeps every control it had; this file only adds navigation around them. The custom tender page collects the
   details and files, then hands over to the existing bid assistant through window.startCustomBid (app.js). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const isHidden = (el) => !el || el.classList.contains("hidden");

  // ── My profile ─────────────────────────────────────────────────────────────────────────────────
  function initProfile() {
    const modal = $("profileModal");
    const body = modal && modal.querySelector(".profile-body");
    if (!modal || !body || body.querySelector(".pf-nav")) return;

    const nav = document.createElement("nav");
    nav.className = "pf-nav";
    nav.setAttribute("aria-label", "Profile sections");
    body.insertBefore(nav, body.firstChild);

    const sections = () => Array.from(body.querySelectorAll(":scope > [data-pf-nav]")).filter((s) => s.offsetParent !== null || s.style.display !== "none");
    function buildNav() {
      nav.textContent = "";
      sections().forEach((s) => {
        const a = document.createElement("a");
        a.textContent = s.getAttribute("data-pf-nav");
        a.setAttribute("role", "button");
        a.tabIndex = 0;
        const go = () => s.scrollIntoView({ behavior: "smooth", block: "start" });
        a.addEventListener("click", go);
        a.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
        a._section = s;
        nav.appendChild(a);
      });
      spy();
    }
    function spy() {
      const top = body.getBoundingClientRect().top + 60;
      let current = null;
      Array.from(nav.children).forEach((a) => { if (a._section.getBoundingClientRect().top <= top) current = a; });
      current = current || nav.firstElementChild;
      Array.from(nav.children).forEach((a) => a.classList.toggle("is-active", a === current));
    }
    body.addEventListener("scroll", spy, { passive: true });

    // AI provider cards, driven by the select (which stays the source of truth for the existing save logic)
    const sel = $("aiProviderSelect");
    let cards = null;
    function buildCards() {
      if (!sel) return;
      if (!cards) {
        cards = document.createElement("div");
        cards.className = "pf-ai";
        sel.parentElement.parentElement.insertBefore(cards, sel.parentElement);
        sel.addEventListener("change", paintCards);
      }
      cards.textContent = "";
      Array.from(sel.options).forEach((o) => {
        const m = /^(.*?)\s*\((.*)\)\s*$/.exec(o.textContent.trim());
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.value = o.value;
        const name = document.createElement("b"); name.textContent = m ? m[1] : o.textContent.trim();
        const sub = document.createElement("small"); sub.textContent = m ? m[2] : "";
        b.append(name, sub);
        b.addEventListener("click", () => { sel.value = o.value; sel.dispatchEvent(new Event("change", { bubbles: true })); paintCards(); });
        cards.appendChild(b);
      });
      paintCards();
    }
    function paintCards() {
      if (!cards) return;
      Array.from(cards.children).forEach((b) => b.classList.toggle("is-on", b.dataset.value === sel.value));
    }

    // "Unsaved changes will be lost" shows while the Save button is live
    const save = $("btnSaveProfileGlobal"), note = $("profileUnsavedNote");
    if (save && note) {
      const sync = () => note.classList.toggle("hidden", save.disabled);
      new MutationObserver(sync).observe(save, { attributes: true, attributeFilter: ["disabled"] });
      sync();
    }

    const refresh = () => { if (!isHidden(modal)) { buildNav(); buildCards(); } };
    new MutationObserver(refresh).observe(modal, { attributes: true, attributeFilter: ["class"] });
    refresh();
    // sections that appear later (admin, outreach) change the list
    // (only the sections themselves count: the nav and cards toggle classes of their own)
    new MutationObserver((muts) => {
      if (isHidden(modal) || !muts.some((m) => m.target.hasAttribute && m.target.hasAttribute("data-pf-nav"))) return;
      const labels = sections().map((s) => s.getAttribute("data-pf-nav")).join("|");
      if (labels !== Array.from(nav.children).map((a) => a.textContent).join("|")) buildNav();
    }).observe(body, { attributes: true, subtree: true, attributeFilter: ["class", "style"] });
  }

  // ── Bid on custom tender ───────────────────────────────────────────────────────────────────────
  const MAX_FILE = 5 * 1024 * 1024;
  const ct = { step: 1, files: [] };
  const CT_FILE_TYPES = ["pdf", "doc", "docx", "xls", "xlsx", "txt", "csv", "md"];

  // "£85k", "85,000" or "1.5m" as a plain number of pounds; "" when the box is empty; null when it cannot be read.
  // (UX test 28 Dec: the number box dropped the letters, so "£85k" was saved as £85.)
  function parsePounds(text) {
    const s = String(text || "").trim().toLowerCase().replace(/^(?:£|gbp)\s*/, "").replace(/\s*(?:gbp|pounds?)$/, "").trim();
    if (!s) return "";
    const m = s.match(/^(\d{1,3}(?:[, ]\d{3})+|\d+)(\.\d+)?\s*(k|thousand|m|mn|mil|million|bn|billion)?$/);
    // "85.000" without a letter may mean 85 or 85,000: ask rather than guess
    if (!m || (m[2] && m[2].length > 3 && !m[3])) return null;
    const unit = !m[3] ? 1 : /^(k|t)/.test(m[3]) ? 1e3 : /^b/.test(m[3]) ? 1e9 : 1e6;
    return Math.round(Number(m[1].replace(/[, ]/g, "") + (m[2] || "")) * unit * 100) / 100;
  }

  // Why a file cannot be used, or "" when it can. Dropped files skip the file picker's own type list.
  function tenderFileProblem(name, size) {
    const ext = (/\.([^.]+)$/.exec(name) || [])[1];
    if (!CT_FILE_TYPES.includes(String(ext || "").toLowerCase())) return `${name} was not added: use PDF, Word, Excel or text files.`;
    if (!size) return `${name} was not added: the file is empty.`;
    if (size > MAX_FILE) return `${name} was not added: it is larger than 5 MB.`;
    return "";
  }

  function initCustomTender() {
    const modal = $("customTenderModal");
    if (!modal) return;
    const q = (s) => modal.querySelector(s);
    const qa = (s) => Array.from(modal.querySelectorAll(s));
    const err = $("ctError");
    const fileErr = $("ctFileError");

    function showError(msg) { err.textContent = msg || ""; err.hidden = !msg; }
    function showFileErrors(list) { fileErr.textContent = list.join(" "); fileErr.hidden = !list.length; }
    function deadlinePassed() {
      const v = $("ctInDeadline").value, now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      return !!v && v < today;
    }
    // a hint, not a stop: a late or practice bid is still allowed
    function deadlineHint() { $("ctDeadlineHint").hidden = !deadlinePassed(); }
    function detailsOk() {
      if (!$("ctInTitle").value.trim()) { showError("Add a tender title to continue."); $("ctInTitle").focus(); return false; }
      if ($("ctInDeadline").validity.badInput) { showError("Enter the full submission deadline (day, month and year), or clear it."); $("ctInDeadline").focus(); return false; }
      if (parsePounds($("ctInValue").value) === null) { showError("Enter the value as an amount in pounds, for example 85000, 85,000 or 85k."); $("ctInValue").focus(); return false; }
      showError("");
      return true;
    }
    function fmtDate(v) {
      if (!v) return "Not set";
      const [y, m, d] = v.split("-");
      return d && m && y ? `${d}/${m}/${y}` : v;
    }
    function review() {
      const val = parsePounds($("ctInValue").value);
      const company = $("ctProfileField").hidden ? "" : $("ctInProfile").selectedOptions[0]?.textContent;
      const rows = [
        ...(company ? [["Bidding as", company]] : []),
        ["Tender title", $("ctInTitle").value.trim()],
        ["Buyer", $("ctInBuyer").value.trim() || "Not set"],
        ["Submission deadline", fmtDate($("ctInDeadline").value) + (deadlinePassed() ? " (this date has passed)" : "")],
        ["Estimated value", val ? "£" + val.toLocaleString("en-GB") : "Not set"],
        ["Link to notice", $("ctInLink").value.trim() || "Not set"],
        ["Documents", ct.files.length ? ct.files.map((f) => f.filename).join(", ") : ($("ctInText").value.trim() ? "Pasted details" : "None added")],
      ];
      const dl = $("ctReview");
      dl.textContent = "";
      rows.forEach(([k, v]) => { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); });
    }
    function go(step) {
      if (step > 1 && !detailsOk()) step = 1;
      ct.step = step;
      qa("[data-ct-panel]").forEach((p) => p.classList.toggle("is-active", Number(p.dataset.ctPanel) === step));
      qa("[data-ct-step]").forEach((b) => {
        const n = Number(b.dataset.ctStep);
        b.classList.toggle("is-active", n === step);
        b.classList.toggle("is-done", n < step);
      });
      if (step === 3) review();
    }
    qa("[data-ct-step]").forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.ctStep))));
    qa("[data-ct-next]").forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.ctNext))));
    modal.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input") && ct.step === 1) { e.preventDefault(); go(2); } });

    function renderFiles() {
      const ul = $("ctFileList");
      ul.textContent = "";
      ct.files.forEach((f, i) => {
        const li = document.createElement("li");
        const name = document.createElement("span"); name.textContent = f.filename;
        const rm = document.createElement("button"); rm.type = "button"; rm.textContent = "Remove"; rm.setAttribute("aria-label", "Remove " + f.filename);
        rm.addEventListener("click", () => { ct.files.splice(i, 1); renderFiles(); });
        li.append(name, rm);
        ul.appendChild(li);
      });
    }
    function addFiles(list) {
      const problems = [];
      showFileErrors(problems);
      const refuse = (msg) => { problems.push(msg); showFileErrors(problems); };
      Array.from(list || []).forEach((file) => {
        const problem = tenderFileProblem(file.name, file.size);
        if (problem) { refuse(problem); return; }
        if (ct.files.some((f) => f.filename === file.name)) return;
        const reader = new FileReader();
        reader.onload = (e) => {
          let bin = "";
          const bytes = new Uint8Array(e.target.result);
          if (/\.pdf$/i.test(file.name) && !String.fromCharCode.apply(null, bytes.subarray(0, 1024)).includes("%PDF")) {
            refuse(`${file.name} was not added: it is not a readable PDF.`);
            return;
          }
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          ct.files.push({ filename: file.name, content: btoa(bin) });
          renderFiles();
        };
        reader.readAsArrayBuffer(file);
      });
    }
    $("ctFiles").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
    const drop = $("ctDrop");
    ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
    drop.addEventListener("drop", (e) => addFiles(e.dataTransfer && e.dataTransfer.files));

    function close() { modal.classList.add("hidden"); }
    // Which company is bidding, asked up front: the bid assistant otherwise opens as the default company
    function fillProfiles() {
      const info = typeof window.bidProfileChoices === "function" ? window.bidProfileChoices() : null;
      const sel = $("ctInProfile");
      sel.textContent = "";
      ((info && info.profiles) || []).forEach((p) => {
        const o = document.createElement("option");
        o.value = String(p.id);
        o.textContent = p.is_default ? `${p.name} (Default)` : p.name;
        sel.appendChild(o);
      });
      if (info && info.selected) sel.value = String(info.selected);
      // shown whenever there is a company, so it is always plain who is bidding (R3.3); with one there is nothing to choose
      $("ctProfileField").hidden = sel.options.length < 1;
      sel.disabled = sel.options.length < 2;
    }
    function open() {
      ["ctInTitle", "ctInBuyer", "ctInDeadline", "ctInValue", "ctInLink", "ctInText"].forEach((id) => { $(id).value = ""; });
      $("ctInPipeline").checked = true;
      fillProfiles();
      ct.files = [];
      renderFiles();
      showError("");
      showFileErrors([]);
      deadlineHint();
      go(1);
      modal.classList.remove("hidden");
      setTimeout(() => $("ctInTitle").focus(), 50);
    }
    ["input", "change"].forEach((ev) => $("ctInDeadline").addEventListener(ev, deadlineHint));
    $("ctCancel").addEventListener("click", close);
    // Esc closes this form and nothing else. Another page (Team, Connections) can be open underneath with an Esc of its own, so
    // this hears the key first; something drawn over the form (a message, a list, the support panel) keeps Esc for itself.
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || isHidden(modal) || !isOnTop()) return;
      if (document.querySelector(".tf-popover:not(.hidden), #supportPanel:not([hidden]), #messageCenterPanel:not([hidden])")) return;
      if (document.activeElement && document.activeElement.getAttribute("aria-expanded") === "true") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }, true);
    function isOnTop() { const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2); return !el || modal.contains(el); }
    // a sidebar click leaves this page
    document.querySelectorAll(".tf-nav").forEach((n) => n.addEventListener("click", close, true));

    $("ctStart").addEventListener("click", () => {
      if (!detailsOk()) { go(1); return; }
      const details = {
        title: $("ctInTitle").value.trim(), buyer: $("ctInBuyer").value.trim(), deadline: $("ctInDeadline").value,
        value: String(parsePounds($("ctInValue").value)), link: $("ctInLink").value.trim(), text: $("ctInText").value.trim(),
        files: ct.files.slice(), addToPipeline: $("ctInPipeline").checked,
        profileId: $("ctProfileField").hidden ? "" : $("ctInProfile").value,
      };
      close();
      if (typeof window.startCustomBid === "function") window.startCustomBid(details);
    });
    window.openCustomTenderPage = open;
  }

  // "Upload document" in the Documents header uses the same file picker as the drop strip
  function initDocuments() {
    const btn = $("btnDocsUploadTop");
    if (btn) btn.addEventListener("click", () => { const z = $("profileUploadZone"); if (z) z.click(); });
  }

  // ── Chip filters: a select shown as a row of chips. The select stays the source of truth (every existing handler and the
  // "Clear all" reset keep working); a click sets it and fires its change event, and the chips repaint when it changes. ──
  function shortLabel(text) {
    return String(text).replace(/^All UK nations$/, "All UK").replace(/^Any (size|decision)$/, "Any").replace(/\s+schemes$/i, "");
  }
  function chipify(selectId, label, opts) {
    const sel = $(selectId);
    if (!sel || sel._pgChips) return;
    const options = Array.from(sel.options);
    if (options.length < 2) return;
    const wrap = document.createElement("div");
    wrap.className = "pg-chipset" + (opts && opts.segmented ? " pg-chipset--seg" : "");
    if (label) {
      const l = document.createElement("div");
      l.className = "pg-chipset__label";
      l.textContent = label;
      wrap.appendChild(l);
    }
    const row = document.createElement("div");
    row.className = "pg-chips";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label || sel.getAttribute("aria-label") || "Filter");
    wrap.appendChild(row);
    options.forEach((o) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pg-chipbtn";
      b.dataset.v = o.value;
      b.textContent = opts && opts.short ? shortLabel(o.textContent.trim()) : o.textContent.trim();
      b.addEventListener("click", () => {
        if (sel.value === o.value) return;
        sel.value = o.value;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        paint();
      });
      row.appendChild(b);
    });
    function paint() {
      row.querySelectorAll(".pg-chipbtn").forEach((b) => {
        const on = b.dataset.v === sel.value;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-pressed", String(on));
      });
    }
    sel.parentNode.insertBefore(wrap, sel.nextSibling);
    sel.classList.add("pg-chip-src");
    sel.addEventListener("change", paint);
    sel._pgChips = true;
    paint();
    // a script that resets the select (Clear all, a saved search) does not fire change: repaint while the page is open
    setInterval(() => { if (!document.hidden && (sel.offsetParent !== null || wrap.offsetParent !== null)) paint(); }, 600);  // paused in a background tab
  }

  // ── Planning leads: the three figures above the list ──
  function initPlanning() {
    chipify("selPlanningCountry", "Nation", { short: true });
    chipify("selPlanningSize", "Size", { short: true, segmented: true });
    chipify("selPlanningState", "Decision", { short: true });
    chipify("selPlanningType", "Scheme type", { short: true });
    // The three figures are drawn by planning.js with the header line, from the same answer (live test 14 Dec).
  }

  // ── Buyer intelligence: the buyer-type select as chips ──
  function initBuyer() {
    chipify("selBuyerTypeFilter", "", {});
    // The spend / distance / signal filters and Clear all sit on the right of the tab row (same line as Map view).
    // The elements are moved, not copied, so their ids and handlers keep working.
    const bar = $("buyerFilterBar");
    const tabs = document.querySelector("#buyerIntelligenceModal .buyer-tabs");
    if (!bar || !tabs || tabs.querySelector(".buyer-tabs__filters")) return;
    const box = document.createElement("div");
    box.className = "buyer-tabs__filters";
    Array.from(bar.children).filter((el) => el.matches(".tf-chip-wrap, .tf-clearall")).forEach((el) => box.appendChild(el));
    if (box.children.length) tabs.appendChild(box);
  }

  // ── Supplier intelligence: the List / Map switch sits at the right of the filter card ──
  function initSupplier() {
    const bar = $("supplierFilterBar");
    const tabs = document.querySelector("#supplierIntelligenceModal .buyer-tabs");
    if (!bar || !tabs || bar.contains(tabs)) return;
    tabs.classList.add("sp-viewswitch");
    bar.appendChild(tabs);
  }

  // ── Pipeline: the search box sits at the right of the page header ──
  function initPipeline() {
    const head = document.querySelector("#dashboardModal .modal__header--dashboard");
    const body = $("dashboardBody");
    const bar = $("pipelineFilterBar");
    if (!head || !body || !bar) return;
    const search = bar.querySelector(".tf-search");
    if (search && !head.contains(search)) head.insertBefore(search, head.querySelector(".dashboard-header-right") || null);
    // The type chips and the portal filter sit under the figures, above the board. The board is redrawn from scratch, which
    // drops anything placed inside it, so the bar is put back after every redraw (the same element, so its handlers stay).
    function place() {
      if (body.contains(bar)) return;
      const stats = body.querySelector(".dash-stats");
      if (stats) stats.after(bar); else body.prepend(bar);
    }
    new MutationObserver(place).observe(body, { childList: true });
    place();
  }

  // ── App shell: brand into the side panel, an account card at its foot, a breadcrumb in the top bar ──
  function initShell() {
    const rail = document.querySelector(".tf-rail");
    const mast = document.querySelector(".tf-masthead");
    if (!rail || !mast || rail.querySelector(".tf-brand")) return;
    const brand = mast.querySelector(".tf-brand");
    if (brand) rail.insertBefore(brand, rail.firstChild);

    const crumb = document.createElement("div");
    crumb.className = "tf-crumb";
    crumb.id = "tfCrumb";
    mast.insertBefore(crumb, mast.querySelector(".tf-masthead__right"));

    const text = (id) => { const el = $(id); return el ? el.textContent.trim() : ""; };
    function refresh() {
      let parts = null;
      const open = Array.from(document.querySelectorAll(".modal-overlay:not(.hidden)")).reverse().find((m) => m.querySelector(".pg-crumb"));
      if (open) {
        const c = open.querySelector(".pg-crumb");
        parts = [c.querySelector("span") && c.querySelector("span").textContent, c.querySelector("b") && c.querySelector("b").textContent];
      } else {
        const nav = document.querySelector(".tf-nav.is-active");
        if (nav) {
          let g = nav.previousElementSibling;
          while (g && !g.classList.contains("tf-rail__group")) g = g.previousElementSibling;
          parts = [g ? g.textContent.trim() : "Find work", (nav.getAttribute("title") || nav.textContent || "").replace(/\s*[★☆].*$/, "").trim()];
        }
      }
      if (parts && parts[1]) {
        const key = parts[0] + "|" + parts[1];
        if (crumb.dataset.k !== key) {
          crumb.dataset.k = key;
          crumb.textContent = "";
          const b = document.createElement("b"); b.textContent = parts[1];
          if (parts[0]) {   // the section and its slash are one piece: a narrow bar drops both and keeps the page name
            const a = document.createElement("span"); a.textContent = parts[0];
            const sep = document.createElement("i"); sep.textContent = "/";
            a.appendChild(sep);
            crumb.appendChild(a);
          }
          crumb.appendChild(b);
          crumb.title = parts.filter(Boolean).join(" / ");
        }
      }
    }
    refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, 500);  // paused in a background tab
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }

  // ── Tender search: the Table / Cards switch joins the result count row, so the table gets the height ──
  function initResults() {
    const head = document.querySelector(".card--main .tf-cardhead");
    const toggle = document.querySelector(".card--main .view-toggle");
    if (head && toggle && !head.contains(toggle)) {
      toggle.classList.add("pg-viewtoggle-inline");
      head.appendChild(toggle);
    }
    // the Export button sits just before the Table / Cards switch
    const exp = document.querySelector(".card--main .results-export");
    if (head && toggle && exp && exp.nextElementSibling !== toggle) head.insertBefore(exp, toggle);
    // and Full screen just after it
    const full = document.getElementById("btnResultsFullscreen");
    if (head && toggle && full && toggle.nextElementSibling !== full) toggle.after(full);
    // The portal chips share the search progress row instead of taking a row of their own above the table
    const tabs = document.querySelector(".card--main .tf-tabs");
    const portals = document.getElementById("portalSummary");
    if (tabs && portals && !tabs.contains(portals)) tabs.insertBefore(portals, tabs.firstChild);
  }

  function init() { initResults(); initShell(); initPipeline(); initSupplier(); initProfile(); initCustomTender(); initDocuments(); initPlanning(); initBuyer(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
