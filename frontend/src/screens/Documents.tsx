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
          <input type="checkbox" className="dc-pick" data-id={s(r.id)} aria-label={"Select " + s(r.filename)} />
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
            <button type="button" className="dc-move" title="Move to another company">Move to company</button>
            <button type="button" className="profile-doc-row__delete dc-del" data-id={s(r.id)} title="Delete document">Delete</button>
          </div>
        </div>
      ))}
    </>
  );
}

// ── The bid window's past bids and Add Document button, the preview window, the list's loading / error line and the
// upload zone (winningBidsHtml, addDocButtonHtml, docPreviewHtml, docsStateHtml, uploadZoneHtml) ──

type Bid = { id: string; checked: boolean; title: string; tip: string; line: string; uploaded: string; lost: boolean; outcome: string };
/** The past bids to choose from (step 5): the ticks are the reader's, read by the old code, which adds one listener */
export function WinningBids({ rows }: { rows: Bid[] }) {
  return (
    <>
      {rows.map((r) => (
        <label key={r.id} className="bid-libitem" title={s(r.tip)}>
          <input type="checkbox" id={"winning-bid-" + r.id} className="bid-winning-bid-checkbox" data-id={s(r.id)} defaultChecked={r.checked} />
          <div className="t">{s(r.title)}<span>{(r.line ? r.line + " · " : "") + "uploaded " + s(r.uploaded) + (r.lost ? " · tone and layout only, no reusable text" : "")}</span></div>
          <span className={"bid-badge " + r.outcome}>{r.outcome === "won" ? "Won" : r.outcome === "lost" ? "Lost" : "Outcome pending"}</span>
          <button type="button" className="bid-lib-del btn-winning-bid-delete" data-del={s(r.id)} title="Delete from my library" aria-label={"Delete " + s(r.title) + " from my library"}>🗑️</button>
        </label>
      ))}
    </>
  );
}

export function AddDocButton({ busy }: { busy: boolean }) {
  return busy
    ? <><span className="fit-card__spinner" style={{ width: "10px", height: "10px", borderWidth: "1.5px", marginRight: "4px", display: "inline-block", verticalAlign: "middle" }}></span>Uploading…</>
    : <>＋ Add Document</>;
}

export function DocPreview({ kind, text, url }: { kind: string; text?: string; url?: string }) {
  if (kind === "loading") {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100px" }}>
        <span className="fit-card__spinner" style={{ width: "24px", height: "24px", borderWidth: "2.5px" }}></span>
        <span style={{ marginLeft: "8px", fontSize: "13px", color: "var(--muted)" }}>Extracting content…</span>
      </div>
    );
  }
  if (kind === "empty") return <em style={{ color: "var(--muted)" }}>No readable text could be extracted from this file. It may be empty or in an unsupported format.</em>;
  if (kind === "pdf") return <iframe src={s(url)} style={{ width: "100%", height: "550px", border: "none", borderRadius: "6px", background: "#fff" }}></iframe>;
  if (kind === "error") return <div style={{ color: "#b91c1c", fontWeight: 600 }}>{"Error: " + s(text)}</div>;
  return <>{s(text)}</>;
}

export function DocsState({ kind, text }: { kind: string; text?: string }) {
  return kind === "loading"
    ? <div className="profile-doc-loading"><span className="fit-card__spinner" style={{ marginRight: "8px", verticalAlign: "middle" }}></span>Loading documents…</div>
    : <div className="profile-doc-error">{"Error: " + s(text)}</div>;
}

/** The drop target with its file box (the old code binds the box after each draw), or the file being uploaded */
export function UploadZone({ uploading }: { uploading: string | null }) {
  if (uploading != null) {
    return (
      <div className="cp-upload-loading">
        <div className="fit-card__spinner" style={{ marginBottom: "12px", width: "28px", height: "28px", borderWidth: "3px" }}></div>
        <div style={{ fontWeight: 600, fontSize: "13px" }}>{"Uploading " + uploading + "…"}</div>
        <div style={{ color: "var(--muted)", fontSize: "11px", marginTop: "4px" }}>Please do not close this window</div>
      </div>
    );
  }
  return (
    <>
      <span className="profile-upload-zone__icon">📤</span>
      <div className="profile-upload-zone__text">Drag &amp; drop files here or <span className="profile-upload-zone__link">browse</span></div>
      <div className="profile-upload-zone__sub">Supports PDF, Word, TXT, Excel, ZIP up to 500MB</div>
      <input type="file" id="profileFileInput" style={{ display: "none" }} multiple />
    </>
  );
}
