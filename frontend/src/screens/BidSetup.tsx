// The lists inside the Bid response setup steps, each drawing exactly the markup of its HTML view in the old code from
// the same model:
//   BidFiles      #bidFileList, step 6's attached buyer documents   bidFileChipsModel / bidFileChipsHtml (34-bid-uploads-brand.js)
//   WillUse       #bidWillUse, step 5's "Will use:" list            willUseModel / willUseHtml (34-bid-uploads-brand.js)
//   BrandKitCard  #bidBrandKitInfo, step 4's kit card              brandKitCardModel / brandKitCardHtml (34-bid-uploads-brand.js)
//   BidUserDocs   #bidUserDocsChecklist, step 2's My Documents      bidUserDocsModel / bidUserDocsHtml (42-bid-documents.js)
//   Readiness     #bidReadinessOut, the readiness and sign-off card readinessModel / readinessHtml (28-bid-modal.js)
//   PastPanel     #bidStyleOut and the preview's two past-bid tabs  pastPanelModel / pastPanelHtml (28-bid-modal.js)
// The old code reads the ticks from the boxes and handles every click (page-wide or list-wide listeners), then draws
// these again.
import { Fragment } from "react";
import { css } from "../format";
import { KeptTick } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function BidFiles({ files }: { files: any[] }) {
  return (
    <>
      {files.map((f) => (
        <div key={f.index} className="file-chip">
          {f.name} <span className="remove-bid-file" data-index={f.index} style={css("margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;")}>×</span>
        </div>
      ))}
    </>
  );
}

function Outcome({ b }: { b: any }) {
  return <span className={`bid-badge ${b.k}`}>{b.label}</span>;
}

export function WillUse(m: any) {
  if (m.off) return null;
  if (!m.bids.length) return <div className="bid-step-meta">No past bids for this company yet, so the standard style is used. Choose &quot;Upload a new winning bid&quot;.</div>;
  return (
    <>
      <div className="bid-step-meta">Will use:</div>
      {(m.bids as any[]).map((b, i) => (
        <div key={i} className="bid-libitem"><div className="t">{b.title}<span>{b.line}</span></div><Outcome b={b.outcome} /></div>
      ))}
    </>
  );
}

export function BrandKitCard(m: any) {
  if (!m.kit) return null;
  return (
    <>
      <div className="bid-logo" style={css(`--brand:${m.color};`)}>{m.logo ? <img src={m.logo} alt="" /> : m.initials}</div>
      <div style={css("min-width:0;")}>
        <div style={css("font-weight:600;")}>{m.company || "Your"} brand kit</div>
        <div className="bid-step-meta">{m.what}</div>
        <div className="bid-swatches" aria-hidden="true">
          <i style={css(`background:${m.color};`)} /><i style={css(`background:${m.color}22;`)} /><i style={css("background:#fff;")} />
        </div>
      </div>
    </>
  );
}

function Badge({ b }: { b: any }) {
  return <span className={b.cls} title={b.title}>{b.text}</span>;
}

export function BidUserDocs(m: any) {
  if (m.kind === "noProfile") {
    return (
      <div style={css("color:var(--muted); font-size:12.5px; padding:12px; text-align:center; border: 1px dashed var(--border); border-radius: 8px; background: var(--surface-2);")}>
        ⚠️ Please select a Bidding Company Profile above to view, preview, or upload company-specific documents.
      </div>
    );
  }
  if (m.kind === "empty") {
    return (
      <div style={css("color:var(--muted); font-size:12px; padding:12px; text-align:center; border: 1px dashed var(--border); border-radius: 8px;")}>
        No documents found for this profile. Click &quot;＋ Add Document&quot; to upload files.
      </div>
    );
  }
  return (
    <>
      {(m.docs as any[]).map((d) => (
        // a new load is a new list, so a cleared selection is not kept from the boxes drawn before
        <div key={`${m.load}:${d.id}`} className="bid-user-doc-item">
          <div className="bid-user-doc-main">
            <div className="bid-user-doc-header">
              <KeptTick checked={d.checked} id={`user-doc-${d.id}`} className="bid-user-doc-checkbox" data-id={d.id} data-filename={d.filename} />
              <label htmlFor={`user-doc-${d.id}`} className="bid-user-doc-title-group" title={d.filename}>
                <span className="bid-user-doc-icon">📄</span>
                <span className="bid-user-doc-number">{d.num}.</span>
                <span className="bid-user-doc-filename">{d.filename}</span>
                <span className="bid-user-doc-size">({d.size})</span>
              </label>
              <div className="bid-user-doc-actions">
                <button type="button" className="btn-doc-action btn-doc-icon-btn btn-doc-dates" data-id={d.id} title="Set Issue & Expiry Dates">📅</button>
                <button type="button" className="btn-doc-action btn-doc-icon-btn btn-doc-preview" data-id={d.id} title="Preview Document">👁️</button>
                <a href={`/api/company-profiles/${m.profileId}/documents/${d.id}/download`} target="_blank" className="btn-doc-action btn-doc-icon-btn btn-doc-download" title="Download Document">⬇️</a>
                <button type="button" className="btn-doc-action btn-doc-icon-btn btn-doc-delete" data-id={d.id} data-filename={d.filename} title="Delete Document">🗑️</button>
              </div>
            </div>
            <div className="bid-user-doc-subrow">
              {d.meta.length ? (
                <span className="bid-user-doc-meta-text">
                  {(d.meta as string[]).map((t, i) => (
                    <Fragment key={i}>{i ? <span className="meta-dot"> • </span> : null}{t}</Fragment>
                  ))}
                </span>
              ) : null}
              {d.badge ? <span className="bid-user-doc-badge-wrap"><Badge b={d.badge} /></span> : null}
              {d.why ? <span className="bid-user-doc-why">{d.why}</span> : null}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

export function Readiness(m: any) {
  if (m.note != null) return <>{m.note}</>;
  return (
    <>
      {m.limited ? (
        <div style={css("font-weight:600;")}>{m.label}</div>
      ) : (
        <>
          <div style={css("font-size:22px;font-weight:700;")}>{m.score}<span style={css("font-size:13px;font-weight:400;")}> / 100 readiness</span></div>
          <div style={css("color:var(--text-muted);margin-bottom:6px;")}>A readiness check, not a prediction of the evaluators&apos; marks.</div>
        </>
      )}
      <h4 style={css("margin:10px 0 4px;")}>To do, most marks first</h4>
      {m.items.length ? (
        <ul style={css("margin:0;padding-left:18px;")}>
          {(m.items as any[]).map((i, n) => (
            <li key={n} style={css("margin:3px 0;")}>
              <b style={css(`color:${i.color};`)}>{i.sev}</b> {i.text}
              {i.goto ? <> <a href="#" className="rd-goto" data-goto={i.goto} style={css("font-size:12px;")}>Go to {i.goto}</a></> : null}
              {i.fix ? <> <button type="button" className="btn btn--small rd-fix" data-fix={i.fix}>Regenerate this</button></> : null}
            </li>
          ))}
        </ul>
      ) : <div>Nothing open.</div>}
      <h4 style={css("margin:10px 0 4px;")}>Sign-off before the final export</h4>
      {(m.signoff as any[]).map((s) => (
        <label key={s.key} style={css("display:block;margin:4px 0;")}>
          <KeptTick checked={s.ticked} data-signoff={s.key} /> {s.text}
          {s.ticked ? <> <span style={css("color:var(--text-muted);")}>({s.by}, {s.at})</span></> : null}
        </label>
      ))}
      <div style={css("margin-top:6px;color:var(--text-muted);")}>{m.ready ? "Ready for the final export." : "The final export unlocks when nothing is open and every box above is ticked."}</div>
    </>
  );
}

const MAX70 = css("margin:0;max-width:70ch;");
function Learned({ m }: { m: any }) {
  if (!m.learned) {
    return (
      <div className="bid-preview__empty">
        {m.off ? "Learning from past bids is switched off for this bid."
          : "Choose or upload a past bid in step 5 to see what TenderFlow learns from it. A bid needs some answer text to learn from."}
      </div>
    );
  }
  return (
    <>
      <p className="bid-pv-muted">Learned from {m.count} bid{m.count === 1 ? "" : "s"}: {m.titles}.</p>
      {m.advice ? (
        <p className="bid-pv-warn" role="note" style={css("margin:6px 0 10px;padding:8px 10px;border-radius:6px;background:#fef3c7;color:#78350f;font-size:12.5px;max-width:70ch;")}>{m.advice}</p>
      ) : null}
      <div className="bid-stats">
        {(m.stats as any[]).map((x, i) => <div key={i} className="bid-stat"><strong>{x.value}</strong><span>{x.label}</span></div>)}
      </div>
      <h3 className="bid-pv-h">Style brief added to the drafting prompt</h3>
      <p style={MAX70}>{m.brief}</p>
      <h3 className="bid-pv-h">Fact guard</h3>
      <p style={MAX70}>
        Money, percentages, dates, years, accreditations, counts and other organisations&apos; names from old bids come back as <span className="bid-cf">[CONFIRM]</span>. The old buyer&apos;s name becomes &quot;[the buyer]&quot;.
      </p>
    </>
  );
}

function Plan({ m }: { m: any }) {
  if (!m.rows.length) return <div className="bid-preview__empty">Build the Bid plan first so TenderFlow has the buyer&apos;s questions, then open this tab again.</div>;
  return (
    <>
      {m.bySections ? (
        <div className="bid-pv-warn" role="alert">
          <b>We found no numbered questions - check the documents.</b> If the buyer&apos;s questionnaire is a separate file, upload it in step 6 before you spend credits.
        </div>
      ) : null}
      <p className="bid-pv-muted">
        {m.bySections ? "The buyer's documents list no questions, so this is the plan for the sections TenderFlow will write. Upload the questionnaire in step 6 if there is one." : "The buyer's questions and order stay exactly as issued."}{" "}
        {m.learned ? "Sub-headings follow the learned style." : "Standard sub-headings, because no past bid is in use."}
      </p>
      <div className="bid-tblwrap">
        <table className="bid-plan">
          <thead><tr><th>{m.bySections ? "#" : "Q"}</th><th>{m.bySections ? "Section" : "Question"}</th><th>Weight</th><th>Words</th><th>Sub-headings</th><th>Reusable text</th></tr></thead>
          <tbody>
            {(m.rows as any[]).map((r, i) => (
              <tr key={i}>
                <td className="n">{r.number}</td><td>{r.question}</td><td className="n">{r.weight}</td>
                <td className="n">{r.words}{r.limit ? <small style={css("display:block;color:var(--muted,#64748b)")}>limit {r.limit}</small> : null}</td>
                <td>{r.subheadings}</td>
                <td>{r.reuse ? <><span className="bid-badge won">1 paragraph</span><small>{r.reuse}</small></> : <span className="bid-pv-muted">-</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function PastPanel(m: any) {
  if (m.part === "note") return m.plain ? <>{m.note}</> : <div className="bid-preview__empty">{m.note}</div>;
  if (m.part === "learned") return <Learned m={m.learned} />;
  if (m.part === "plan") return <Plan m={m.plan} />;
  return (
    <>
      <Learned m={m.learned} />
      <h4 style={css("margin:12px 0 4px;")}>Answer plan</h4>
      <Plan m={m.plan} />
    </>
  );
}
