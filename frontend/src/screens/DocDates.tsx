// Company documents (Phase 3 step 12): the expiry alerts above a documents list and the "Document Dates & Metadata"
// window. Each draws exactly the markup of its old view from the same model: docAlertsHtml(docAlertsModel()) and
// docDatesHtml() in web/js/app/36-profile-documents.js. The old code sets the banner's level class on its box, adds the
// listeners after each draw (drawn afresh each time) and reads and fills the two date boxes.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { css } from "../format";

const s = (v: unknown) => (v == null ? "" : String(v));

type Part = { text: string; strong: boolean };
type Alert = { level: string; icon: string; parts: Part[]; company: string; id: string; type: string; profile: string };

export function DocAlerts(m: { level: string; items: Alert[] } | null) {
  if (!m || !m.items) return null;
  return (
    <>
      <div className="doc-alert-header">
        <span className="doc-alert-title">{`🔔 Document Expiry Alerts (${m.items.length})`}</span>
        <button type="button" className="doc-alert-dismiss">×</button>
      </div>
      <div className="doc-alert-list">
        {m.items.map((a, i) => (
          <div key={i} className={`doc-alert-item doc-alert-item--${s(a.level)}`}>
            <span className="doc-alert-icon">{s(a.icon)}</span>
            <span className="doc-alert-text">
              {a.parts.map((p, j) => (p.strong ? <strong key={j}>{s(p.text)}</strong> : s(p.text)))}
              {a.company ? <>{" "}<span className="doc-alert-company">{"· " + s(a.company)}</span></> : null}
            </span>
            <button type="button" className="btn-alert-edit-dates" data-id={s(a.id)} data-type={s(a.type)} data-profile={s(a.profile)}>📅 Update Dates</button>
          </div>
        ))}
      </div>
    </>
  );
}

const LABEL = "display:block; font-size:12px; font-weight:600; color:var(--text, #334155); margin-bottom:5px;";
const INPUT = "width:100%; padding:8px 10px; border:1px solid var(--border, #cbd5e1); border-radius:6px; font-size:13px; box-sizing:border-box; background:var(--surface, #fff); color:var(--text, #0f172a);";

export function DocDates({ filename, issue, expiry }: { filename: string; issue: string; expiry: string }) {
  return (
    <div className="modal-card" style={css("max-width: 420px; padding: 22px; border-radius: 12px; background: var(--surface, #fff); border: 1px solid var(--border, #cbd5e1); box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04);")}>
      <div style={css("display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;")}>
        <h3 style={css("margin:0; font-size:15px; font-weight:700; color:var(--text, #0f172a); display:flex; align-items:center; gap:6px;")}>
          <span>📅</span> Document Dates & Metadata{" "}
        </h3>
        <button type="button" className="btn-close-modal" style={css("background:none; border:none; cursor:pointer; font-size:20px; color:var(--muted, #64748b); padding:0 4px;")}>×</button>
      </div>
      <div style={css("font-size:12px; color:var(--muted, #64748b); margin-bottom:16px; padding:8px 12px; background:var(--surface-2, #f8fafc); border-radius:6px; word-break:break-all; border:1px solid var(--border, #e2e8f0);")}>
        {" "}📄 <strong>{s(filename)}</strong>
      </div>
      <form id="docDatesForm">
        <div style={css("margin-bottom: 14px;")}>
          <label style={css(LABEL)}>Issue Date</label>
          <input type="date" id="docIssueDateInput" defaultValue={s(issue)} style={css(INPUT)} />
        </div>
        <div style={css("margin-bottom: 18px;")}>
          <label style={css(LABEL)}>Expiry Date</label>
          <input type="date" id="docExpiryDateInput" defaultValue={s(expiry)} style={css(INPUT)} />
        </div>
        <div style={css("display:flex; justify-content:space-between; align-items:center; gap:8px;")}>
          <button type="button" className="btn-auto-detect" style={css("padding:6px 12px; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; font-size:11.5px; font-weight:600; color:var(--primary, #2563eb); cursor:pointer;")}
            title="Scan document text for issue & expiry dates">✨ Auto-Detect from File</button>
          <div style={css("display:flex; gap:8px;")}>
            <button type="button" className="btn-cancel" style={css("padding:7px 14px; border-radius:6px; border:1px solid var(--border, #cbd5e1); background:var(--surface-2, #f1f5f9); font-size:12.5px; font-weight:500; cursor:pointer;")}>Cancel</button>
            <button type="submit" className="btn-save" style={css("padding:7px 16px; border-radius:6px; border:none; background:linear-gradient(135deg, #2563eb, #1d4ed8); color:#fff; font-size:12.5px; font-weight:600; cursor:pointer; box-shadow:0 2px 4px rgba(37,99,235,0.2);")}>Save Dates</button>
          </div>
        </div>
      </form>
    </div>
  );
}
