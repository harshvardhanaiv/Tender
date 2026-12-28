// how a buyer or supplier name is shown (web/name-format.js); stored names and search keys are untouched
function displayName(name) { return typeof NameFormat !== "undefined" ? NameFormat.display(name) : String(name ?? ""); }

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
// A value handed to a function in an inline handler: onclick="fn(${jsArg(name)})". It becomes a quoted script string
// escaped for the attribute, so a name with an apostrophe or a quote ("St John's College") still runs. '${esc(name)}'
// did not: the browser turns &#39; back into ' before the handler runs, which ended the string early.
function jsArg(v) {
  return esc(JSON.stringify(String(v ?? "")));
}
function escapeHtml(s) {
  return esc(s);
}

// Builds a shareable URL that deep-links straight into a buyer's or supplier's profile
// (read by the "open" param handler in initAll()). In-app cross-navigation links call
// openBuyerProfileDrawer/openSupplierIntelligenceForTender directly instead of following
// this href, so switching profiles stays in the current tab; the href itself remains as
// a copyable/shareable link and a plain-navigation fallback.
function buyerDeepLinkUrl(authorityName) {
  return `${location.origin}${location.pathname}?open=buyer&name=${encodeURIComponent(authorityName || "")}`;
}
function supplierDeepLinkUrl(supplierName) {
  return `${location.origin}${location.pathname}?open=supplier&q=${encodeURIComponent(supplierName || "")}`;
}

// Custom Alert/Confirm Modals
// A dialog's message as plain text lines ({ lines }), drawn with a line break between them; React draws it in the built
// app (DialogText in frontend/src/screens/Dialogs.tsx). web/pricing.js draws its own dialogs the same way.
function dialogTextHtml(v) {
  return v.lines.map(esc).join("<br>");
}
function drawDialogText(el, message) {
  const v = { lines: String(message ?? "").split("\n") };
  if (!window.TFDraw || !window.TFDraw("dialogText", el, v)) el.innerHTML = dialogTextHtml(v);
}
// The in-page prompt's card: { title, message, value }. React draws it in the built app (PromptCard, same file).
function promptCardHtml(v) {
  return `
      <div class="modal modal--dialog">
        <div class="modal__header modal__header--dialog"><h2 class="modal__title">${esc(v.title)}</h2></div>
        <div class="modal__body modal__body--dialog">
          <label for="tfPromptInput" style="display:block;margin-bottom:8px">${esc(v.message)}</label>
          <input id="tfPromptInput" class="input" type="text" style="width:100%" value="${esc(v.value)}" />
        </div>
        <div class="modal__actions-row" style="margin-top:16px;justify-content:flex-end;gap:8px;width:100%">
          <button type="button" data-act="cancel" class="btn btn--dialog btn--secondary" style="min-width:80px">Cancel</button>
          <button type="button" data-act="ok" class="btn btn--dialog btn--primary" style="min-width:80px">OK</button>
        </div>
      </div>`;
}

window.showAlert = function (message, title = "Alert") {
  return new Promise((resolve) => {
    const modal = document.getElementById("customAlertModal");
    const titleEl = document.getElementById("customAlertTitle");
    const msgEl = document.getElementById("customAlertMessage");
    const btnOk = document.getElementById("btnCustomAlertOk");

    if (!modal || !msgEl || !btnOk) {
      window.alert(message);
      resolve();
      return;
    }

    if (titleEl) titleEl.innerText = title;
    drawDialogText(msgEl, message);

    modal.classList.remove("hidden");

    const cleanup = () => {
      modal.classList.add("hidden");
      btnOk.removeEventListener("click", onOk);
      document.removeEventListener("keydown", onKey);
    };

    const onOk = () => {
      cleanup();
      resolve();
    };

    const onKey = (e) => {
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        onOk();
      }
    };

    btnOk.addEventListener("click", onOk);
    document.addEventListener("keydown", onKey);
  });
};

// options: { okText, cancelText, danger } — all optional, defaulting to the classic
// destructive-confirm look ("OK" / "Cancel", red OK button) so existing callers are unaffected.
window.showConfirm = function (message, title = "Confirm", options = {}) {
  const { okText = "OK", cancelText = "Cancel", danger = true } = options;
  return new Promise((resolve) => {
    const modal = document.getElementById("customConfirmModal");
    const titleEl = document.getElementById("customConfirmTitle");
    const msgEl = document.getElementById("customConfirmMessage");
    const btnOk = document.getElementById("btnCustomConfirmOk");
    const btnCancel = document.getElementById("btnCustomConfirmCancel");

    if (!modal || !msgEl || !btnOk || !btnCancel) {
      const res = window.confirm(message);
      resolve(res);
      return;
    }

    if (titleEl) titleEl.innerText = title;
    // options.html: a dialog with structure (the "do not bid" advice with its score and reasons, HTML made by its caller);
    // the text stays the fallback
    if (options.html) {
      msgEl.innerHTML = options.html;   // React draws this box afresh the next time it has plain text
    } else {
      drawDialogText(msgEl, message);
    }
    btnOk.textContent = okText;
    btnCancel.textContent = cancelText;
    btnOk.style.backgroundColor = "";
    btnOk.classList.toggle("btn--danger", !!danger);   // red only for deleting; anything else is the main colour (theme.css, pages.css)
    btnOk.classList.toggle("btn--primary", !danger);

    modal.classList.remove("hidden");

    const cleanup = () => {
      modal.classList.add("hidden");
      btnOk.removeEventListener("click", onOk);
      btnCancel.removeEventListener("click", onCancel);
      document.removeEventListener("keydown", onKey);
    };

    const onOk = () => {
      cleanup();
      resolve(true);
    };

    const onCancel = () => {
      cleanup();
      resolve(false);
    };

    const onKey = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        onOk();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };

    btnOk.addEventListener("click", onOk);
    btnCancel.addEventListener("click", onCancel);
    document.addEventListener("keydown", onKey);
  });
};

// In-page replacement for window.prompt (which blocks the whole tab and can't be styled or
// driven by tests). Resolves with the entered string, or null if cancelled.
window.showPrompt = function (message, defaultValue = "", title = "Enter a value") {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.zIndex = "20000";
    const v = { title: String(title ?? ""), message: String(message ?? ""), value: String(defaultValue ?? "") };
    if (!window.TFDraw || !window.TFDraw("promptCard", overlay, v)) overlay.innerHTML = promptCardHtml(v);
    document.body.appendChild(overlay);
    const input = overlay.querySelector("#tfPromptInput");
    const finish = (value) => {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Enter") { e.preventDefault(); finish(input.value); }
      else if (e.key === "Escape") { e.preventDefault(); finish(null); }
    };
    overlay.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "ok") finish(input.value);
      else if (act === "cancel" || e.target === overlay) finish(null);
    });
    document.addEventListener("keydown", onKey);
    input.focus();
    input.select();
  });
};

function formatDeadline(row) {
  return esc(row.submission_deadline || "—");
}

function formatDaysLeft(row) {
  return daysLeftHtml(daysLeftModel(row));
}

// The days-left badge as data: { cls, title, text } (drawn by daysLeftHtml here and by React's DaysBadge)
function daysLeftHtml(m) {
  return `<span class="days-badge ${m.cls}" title="${esc(m.title)}">${esc(m.text)}</span>`;
}

function daysLeftModel(row) {
  let days = row.days_until_deadline;
  let urgency = row.deadline_urgency || "unknown";
  const deadline = row.submission_deadline || "";
  // The stored count was worked out when the search ran; a result kept from yesterday must count from today (N2)
  // A deadline the server could not read ("12-Nov-26") is counted here
  if ((days == null || urgency === "unknown") && deadline) {
    const m = String(deadline).match(/\b(\d{1,2})[-\s]([A-Za-z]{3,9})\.?[-\s,]+(\d{2}|\d{4})\b/);
    const mi = m ? ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].slice(0, 3).toLowerCase()) : -1;
    if (m && mi >= 0) {
      const y = parseInt(m[3], 10) < 100 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
      const dl = _calendarDate(y, mi + 1, parseInt(m[1], 10));
      if (dl) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        days = Math.round((dl.getTime() - today.getTime()) / 86400000);
        urgency = days < 0 ? "past" : days <= 10 ? "critical" : days <= 30 ? "soon" : "normal";
      }
    }
  }
  if (days == null || urgency === "unknown") {
    // Any other date the app can read ("2026-12-03T14:00", "03/12/2026 14:00", or the row's deadline_date): a row
    // restored from cache has no stored count, and showed "No deadline" next to its real closing date (pilot).
    const dl2 = parseDate(String(deadline).trim()) || parseDate(String(deadline).split(/[ T,]/)[0]) || parseDate(row.deadline_date);
    if (dl2) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      days = Math.round((dl2.getTime() - today.getTime()) / 86400000);
      urgency = days < 0 ? "past" : days <= 10 ? "critical" : days <= 30 ? "soon" : "normal";
    }
  }
  if (days != null && urgency !== "unknown") {
    const dl = parseDate(String(deadline).split(" ")[0]);
    if (dl) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      days = Math.round((dl.getTime() - today.getTime()) / 86400000);
      if (days < 0) urgency = "past";
    }
  }

  if (days == null || urgency === "unknown") {
    const pubDate = parseDate(row.date_published);
    const pubYear = pubDate ? pubDate.getFullYear() : null;
    const pubText = pubYear && pubYear < new Date().getFullYear() ? ` (published ${pubYear})` : "";
    // A framework or agreement that is still active has no closing date by nature: say so instead of "No deadline" (re-test 4)
    const isOpenFramework = /framework|dynamic purchasing|agreement/i.test(`${row.title || ""} ${row.notice_type || ""} ${row.procedure || ""}`)
      && /^(active|open)$/i.test(String(row.status || "").trim());
    return { cls: "days-badge--unknown", title: (deadline || "No deadline stated") + pubText,
      text: isOpenFramework ? "Open framework, no deadline published" : (/^(closed|expired|awarded|complete[d]?|cancelled)$/i.test(String(row.status || "").trim()) ? "Closed" : "No deadline") };
  }
  if (urgency === "past") {
    return { cls: "days-badge--past", title: `Deadline: ${deadline}`, text: "Closed" };
  }

  // S9: "3322 days" is not a deadline to work to. Only a dynamic system or a qualification list is known to take new members
  // at any time; for any other long-running notice the date is given.
  if (days > 730) {
    const anyTime = /dynamic (purchasing|market)|\bDPS\b|qualification (system|list)|approved list/i.test(`${row.title || ""} ${row.notice_type || ""} ${row.procedure || ""}`);
    const end = parseDate(String(deadline).split(/[ T,]/)[0]) || parseDate(row.deadline_date);
    return { cls: "days-badge--list", title: `Open until ${deadline}${anyTime ? "" : ". Check with the buyer whether new suppliers can still join"}`,
      text: anyTime ? "Open list – join any time" : `Open until ${end ? end.getFullYear() : "later"}` };
  }

  const label = days === 0 ? "Today" : days === 1 ? "1 day" : `${days} days`;
  const cls = urgency === "critical" ? "days-badge--critical"
    : urgency === "soon" ? "days-badge--soon"
      : "days-badge--normal";
  return { cls, title: `Deadline: ${deadline}`, text: label };
}

// A calendar date built from year / month / day, or null when the combination does not exist. `new Date(2026, 24, 3)`
// and `new Date(2026, 1, 30)` do not fail, they roll over into another month, which used to turn "03/25/2026" into
// January 2028 and "31/04/2026" into 1 May without a word (D05).
function _calendarDate(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}

function parseDate(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (!s || s === "—" || s.toLowerCase() === "tbc" || s.toLowerCase() === "n/a") return null;

  // ISO: YYYY-MM-DD (a time part is ignored); a day that does not exist is not a date
  let match = s.match(/^(\d{4})-(\d{2})-(\d{2})(?![\d])/);
  if (match) return _calendarDate(parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10));

  // YYYY/MM/DD and YYYYMMDD
  match = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?![\d])/) || s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return _calendarDate(parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10));

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (and a two-digit year). Day first, as the portals publish; only when that
  // is not a real date (a month of 25) is it read as MM/DD/YYYY, so "03/25/2026" is 25 March and "31/04/2026" is not a date.
  match = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?![\d])/);
  if (match) {
    const a = parseInt(match[1], 10), b = parseInt(match[2], 10);
    let y = parseInt(match[3], 10);
    if (match[3].length === 2) y += 2000;
    return _calendarDate(y, b, a) || _calendarDate(y, a, b);
  }

  // "26-Jan-27" (Public Contracts Scotland)
  match = s.match(/^(\d{1,2})[- ]([a-z]{3})[a-z]*[- ](\d{4}|\d{2})(?![\d:])/i);
  if (match) {
    const mon = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(match[2].toLowerCase());
    if (mon >= 0 && mon % 3 === 0) return _calendarDate((match[3].length === 2 ? 2000 : 0) + parseInt(match[3], 10), mon / 3 + 1, parseInt(match[1], 10));
  }

  // "5th March 2026" -> "5 March 2026" for the standard parser
  const plain = s.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1");

  // Fallback to standard Date parsing, only for text that looks like a date: Chrome reads "Deadline Time:" or "Lot 2" as a day in
  // some year, which put tenders with no deadline under "due in 7 days" (Re-test 5 PL2). A year and a month name are required.
  if (!/\b(?:19|20)\d{2}\b/.test(plain) || !/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(plain)) return null;
  // the time of day goes first: "14 July 2025, 12:00PM" is not a string Date accepts, "14 July 2025" is
  const d = new Date(plain.replace(/[,\s]+\d{1,2}:\d{2}.*$/, ""));
  return isNaN(d.getTime()) ? null : d;
}

function isDeadlinePassed(row) {
  if (!row) return false;
  if (row.deadline_urgency === "past") return true;
  if (row.days_until_deadline != null && row.days_until_deadline < 0) return true;

  const dlStr = row.submission_deadline || row.deadline_date || row.deadline;
  if (!dlStr || dlStr === "—" || dlStr.toLowerCase() === "tbc" || dlStr.toLowerCase() === "n/a") return false;

  const d = parseDate(dlStr);
  if (d) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return d < today;
  }

  return false;
}

function getDeadlinePassedBannerHtml(row) {
  const m = deadlineBannerModel(row);
  return m ? deadlineBannerViewHtml(m) : "";
}

// Drawn by deadlineBannerViewHtml() and by React (TenderDetails.tsx)
function deadlineBannerModel(row) {
  if (!isDeadlinePassed(row)) return null;
  return { date: String(row?.submission_deadline || row?.deadline_date || row?.deadline || "Closed") };
}

function deadlineBannerViewHtml(m) {
  return `
    <div class="deadline-passed-banner" style="background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; color: #991b1b; padding: 10px 12px; border-radius: 8px; margin-bottom: 14px; box-shadow: 0 2px 6px rgba(239,68,68,0.06);">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
        <div style="display: flex; align-items: center; gap: 6px; font-weight: 800; font-size: 12px; color: #b91c1c; text-transform: uppercase; letter-spacing: 0.3px;">
          <span style="font-size: 15px; line-height: 1;">⚠️</span>
          <span>Deadline Passed</span>
        </div>
        <span style="background: #ef4444; color: #fff; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px; text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap;">Closed</span>
      </div>
      <div style="font-size: 11.5px; color: #7f1d1d; line-height: 1.4;">
        Official Deadline: <strong>${esc(m.date)}</strong>. Submissions may no longer be accepted.
      </div>
    </div>
  `;
}

// The currency a portal quotes in, for a value that arrives as bare digits ("100,000" from Contracts Finder).
const CURRENCY_BY_SOURCE = {
  etenders_ie: "€", boamp: "€", bund: "€", eu_ted: "€",
  find_tender: "£", contracts_finder: "£", etenders_ni: "£", pcs: "£", sell2wales: "£", procontract: "£", yortender: "£", nepo_open: "£", gca_agreements: "£",
  custom: "£",   // the form asks for pounds
  sam_gov: "$", canadabuys: "$",
};

// One format for every portal: currency symbol, thousands separators, no pence ("£6,699,997.00" from ProContract
// and a bare "100,000" from Contracts Finder both used to be shown as they came). Anything with words in it
// ("TBC", "£1m - £2m") is left exactly as published.
function formatValue(v, source) {
  let s = String(v).trim();
  // A value stored as a float prints as "1.13411e+06 GBP" or "2e+09 GBP": write the number out (pilot, 13 Nov)
  const sci = s.match(/^([£€$]?)\s*(\d+(?:\.\d+)?e[+-]?\d+)\s*(GBP|EUR|USD)?$/i);
  if (sci && isFinite(Number(sci[2]))) s = (sci[1] || "") + String(Math.round(Number(sci[2]))) + (sci[3] ? " " + sci[3] : "");
  // Public Contracts Scotland quotes "200 000.00 GBP": the code becomes the symbol (re-test 4 T7)
  const withCode = s.match(/^([\d][\d.,\s]*?)\s*(GBP|EUR|USD)$/i);
  if (withCode) s = ({ GBP: "£", EUR: "€", USD: "$" })[withCode[2].toUpperCase()] + withCode[1].trim();
  const withSymbol = s.match(/^([£€$])\s*([\d.,\s]+)$/);
  if (!withSymbol && /[^\d.,\s]/.test(s)) return s;
  const n = parseFloat((withSymbol ? withSymbol[2] : s).replace(/[,\s]/g, ""));
  if (isNaN(n)) return s;
  // "£1" is a portal's placeholder for "no value published" (closed Chemonics notices), not a contract value.
  if (n > 0 && n <= 1) return "Not stated";
  const prefix = withSymbol ? withSymbol[1] : (CURRENCY_BY_SOURCE[source] || "");
  return prefix + n.toLocaleString("en-GB", { maximumFractionDigits: 0 });
}

// One date format in the results table: "29 Oct 2026" whether the portal sends 2026-10-29 or 29/10/2026 (re-test T7).
function tableDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const d = typeof parseDate === "function" ? parseDate(raw) : null;
  return d && !isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : raw;
}

// A date anywhere in the app as "30 Oct 2026", keeping a time of day when the portal gave one ("30 Oct 2026 12:00"); anything that is
// not a date is returned as it came (re-test 3 T7: cards and the detail panel showed the portal's own format).
function noticeDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const m = /^(\S+)\s+(\d{1,2}:\d{2})(?::\d{2})?\b/.exec(raw);
  const day = tableDate(m ? m[1] : raw);
  return m && day !== m[1] ? `${day} ${m[2]}` : (m ? raw : day);
}

// Parse a value string to a number for sorting; returns -1 for blanks (sink to bottom).
// A row a value range is keeping although it states no value: it says so, so it is not read as being inside the range.
function valueUnstatedInRange(row) {
  return (state.valueMin != null || state.valueMax != null) && parseValueNum(row) === -1;
}
function valueUnstatedBadgeHtml() {
  return `<span class="distance-badge distance-badge--unknown">Value not stated</span>`;
}

// Find a Tender's result list dates a notice by its latest edit, not its first publication. A date after the deadline on
// a notice that is not an award or a correction therefore means "edited since", and the edit may have set new dates.
function editedAfterDeadline(row) {
  if (!row || row.source !== "find_tender") return false;
  if (/award|contract details|terminat|corrigend|change|modification/i.test(`${row.status || ""} ${String(row.notice_type || "").replace(/^UK\d+:\s*/i, "")}`)) return false;
  const day = (v) => parseDate(String(v || "").trim().split(/[ T]/)[0]);
  const published = day(row.date_published);
  const deadline = day(row.submission_deadline);
  return !!(published && deadline && published > deadline);
}
function editedAfterDeadlineBadgeHtml() {
  return `<span class="distance-badge distance-badge--unknown" title="Find a Tender shows the date of the latest edit. Open the notice to see whether the edit added or moved a date.">Edited after deadline: check notice for new dates</span>`;
}
function deadlineName(row) {
  return /engagement/i.test(String((row && row.notice_type) || "")) ? "Engagement deadline" : "Deadline";
}

function parseValueNum(row) {
  const raw = String(row.estimated_value_eur || row.estimated_value || "").trim();
  if (!raw) return -1;
  // the first amount written: "£1,000 - £5,000" is 1,000 (not the digits of both run together), "£1.5m" is 1,500,000,
  // Scotland's "200 000.00 GBP" is 200,000, a saved notice's "1.5e+06 GBP" is 1,500,000 and "250000GBP" is 250,000
  const sci = /\d+(?:\.\d+)?e[+-]?\d+/i.exec(raw);
  let n;
  if (sci) n = Number(sci[0]);
  else {
    const m = /(\d{1,3}(?:[,\s]\d{3})+|\d+)(\.\d+)?(?:\s*(bn|billion|m|million|k|thousand)(?![a-z]))?/i.exec(raw);
    if (!m) return -1;
    const unit = (m[3] || "").toLowerCase();
    n = parseFloat(m[1].replace(/[,\s]/g, "") + (m[2] || "")) * (unit.startsWith("b") ? 1e9 : unit.startsWith("m") ? 1e6 : unit ? 1e3 : 1);
  }
  // 0 and "£1" are a portal's placeholders for "no value published": the table says "Not stated", so the filter must too
  return isNaN(n) || n <= 1 ? -1 : n;
}

