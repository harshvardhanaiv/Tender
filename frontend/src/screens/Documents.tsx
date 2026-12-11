// Documents page: the filter chips and the list of uploaded documents (validity bar, status, actions). Draws exactly the
// markup of docChipsHtml() / userDocsListHtml() in js/app/43-user-documents.js, which still loads the documents, works out
// what to show and wires the buttons after each draw.

type Chips = { chips: { value: string; label: string; count: number; on: boolean }[] };

export function DocChips({ chips }: Chips) {
  return (
    <>
      {chips.map((c, i) => (
        <button key={i} type="button" className={"pg-chip" + (c.on ? " is-on" : "")} data-value={c.value}>
          {c.label} <span>{c.count}</span>
        </button>
      ))}
    </>
  );
}

type Exp = { cls: string; pct: number; note: string; title: string; label: string };
type Row = { id: string; filename: string; url: string; desc: string; dup: boolean; badge: string; exp: Exp };
type List = { others: number; rows?: undefined } | { rows: Row[] };

const s = (v: unknown) => (v == null ? "" : String(v));
const ICON = { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8",
  strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export function UserDocs(v: List) {
  if (!v.rows) {
    const n = v.others;
    return n
      ? <div className="profile-doc-empty">{`No documents for this company. ${n} other document${n === 1 ? "" : "s"} ${n === 1 ? "is" : "are"} under `}<strong>All Documents</strong>.</div>
      : <div className="profile-doc-empty">No documents uploaded yet. Add files to help tailor bid proposals. Files attached to Answer Bank answers stay with those answers and are not listed here.</div>;
  }
  return (
    <>
      {v.rows.map((r, i) => (
        <div key={i} className="profile-doc-row dc-row">
          <div className="dc-icon" aria-hidden="true"><svg {...ICON}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg></div>
          <div className="dc-main">
            <a className="profile-doc-row__name" href={s(r.url)} target="_blank" title="Click to download">{s(r.filename)}</a>
            <div className="dc-desc">{`${s(r.desc)} `}{r.dup ? <span className="dc-dup" title="This file is already listed above. Delete one copy.">Duplicate</span> : null}</div>
          </div>
          <span className="dc-badge">{s(r.badge)}</span>
          <div className="dc-expiry doc-dates-prompt" title={s(r.exp.title)}>
            <div className="dc-bar"><i className={`dc-bar--${s(r.exp.cls)}`} style={{ width: `${Number(r.exp.pct) || 0}%` }} /></div>
            <span>{s(r.exp.note)}</span>
          </div>
          <span className={`dc-status dc-status--${s(r.exp.cls)}`}>{s(r.exp.label)}</span>
          <div className="dc-actions">
            <button type="button" className="btn-doc-edit-dates" title="Set issue and expiry dates">Dates</button>
            <button type="button" className="profile-doc-row__preview" title="Preview document">View</button>
            <a href={s(r.url)} target="_blank" title="Download document">Download</a>
            <button type="button" className="profile-doc-row__delete dc-del" data-id={s(r.id)} title="Delete document">Delete</button>
          </div>
        </div>
      ))}
    </>
  );
}
