// The tender workspace's Clarifications result (#modalBody, inside its own .ws-clar-view box). Draws exactly the markup of
// clarViewHtml() at the end of js/app/24-clarifications.js from the same model (clarViewModel).
// The old code still loads the run and handles every click and change (delegated on the page: ticking, the status, the
// wording, the answer, the output tabs, copying, Mark as sent, the buyer's log); after each saved change, and when the
// email and portal text arrive, it draws this again from the run (clarRedraw). Cards are keyed by their ref, so a card
// the reader opened stays open, and a box being typed in keeps its text and focus.
// The copy buttons are the old code's inside (keepOut): copyWithFeedback() writes "✓ Copied" into them for two seconds.
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { css } from "../format";
import { keepOut } from "./foreign";
import { DeadlineBanner } from "./TenderDetails";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));
const CLAR_STATUS: [string, string][] = [["draft", "Not sent"], ["sent", "Sent"], ["answered", "Answered"]];
const H3_MUTED = "margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted);";
const SMALL_BTN = "padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;";

// A box the reader types in: React gives it its first value, then sets a new value only when the run's value changes
// (a saved answer, an imported log), and never while the reader is in it.
function useKept<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(value: string) {
  const ref = useRef<T>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    const el = ref.current;
    if (el && document.activeElement !== el) el.value = value;
  }, [value]);
  return ref;
}
function KeptText({ value, ...rest }: { value: string } & Record<string, any>) {
  const ref = useKept<HTMLTextAreaElement>(value);
  return <textarea ref={ref} defaultValue={value} {...rest} />;
}
function KeptInput({ value, ...rest }: { value: string } & Record<string, any>) {
  const ref = useKept<HTMLInputElement>(value);
  return <input ref={ref} defaultValue={value} {...rest} />;
}
function KeptSelect({ value, children, ...rest }: { value: string; children: ReactNode } & Record<string, any>) {
  const ref = useKept<HTMLSelectElement>(value);
  return <select ref={ref} defaultValue={value} {...rest}>{children}</select>;
}
// The tick: the old code sends the change and the run comes back with it
function KeptTick({ checked, ...rest }: { checked: boolean } & Record<string, any>) {
  const ref = useRef<HTMLInputElement>(null);
  const last = useRef(checked);
  useEffect(() => {
    if (last.current === checked) return;
    last.current = checked;
    if (ref.current) ref.current.checked = checked;
  }, [checked]);
  return <input ref={ref} type="checkbox" defaultChecked={checked} {...rest} />;
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return <details className="ws-fold"><summary>{title}</summary><div className="ws-fold__body">{children}</div></details>;
}

// ── the top ──────────────────────────────────────────────────────────────────────────────────────────────────────────
function Overview({ o }: { o: any }) {
  return (
    <div className="ws-overview">
      <div className="ws-overview__stats">
        {(o.stats || []).map((x: any, i: number) => (
          <span key={i} className={"ws-stat" + (x.cls ? " " + x.cls : "")}>{x.strong ? <strong>{s(x.strong)}</strong> : null}{s(x.text)}</span>
        ))}
      </div>
      {o.window ? <ClarWindow w={o.window} /> : null}
      {(o.clashes || []).map((t: string, i: number) => <p key={i} className="ws-overview__note">{"⚠️ " + s(t)}</p>)}
      {o.summary ? <p className="ws-overview__summary">{s(o.summary)}</p> : null}
      {o.packs ? <p className="ws-overview__meta">{`Checked with the ${s(o.packs)} question pack${o.packCount > 1 ? "s" : ""}`}</p> : null}
    </div>
  );
}

const NO_CHANNEL = "Not stated in the notice or the documents: check the ITT's communications section.";
function ClarWindow({ w }: { w: any }) {
  return (
    <div className={"clar-window clar-window--" + s(w.status)}>
      <div>{(w.when || []).map((p: any, i: number) => (p.b != null ? <strong key={i}>{s(p.b)}</strong> : <Fragment key={i}>{s(p.t)}</Fragment>))}</div>
      <div>
        {"Send to: " + (w.noChannel ? NO_CHANNEL : s(w.where))}
        {w.source ? <>{" "}<span className="clar-src" title={s(w.source.title)}>{`(${s(w.source.short)})`}</span></> : null}
        {w.addressee ? " · Addressed to " + s(w.addressee) : null}
      </div>
      {w.conflict ? <div className="clar-window__conflict">{s(w.conflict)}</div> : null}
      {w.channelConflict ? <div className="clar-window__conflict">⚠ The notice and the documents name different places to send questions: the documents' one is used.</div> : null}
    </div>
  );
}

// ── documents ────────────────────────────────────────────────────────────────────────────────────────────────────────
function DocBadge({ d }: { d: any }) {
  if (d.kind === "pack") return <div className="analysis-doc-badge analysis-pack"><TenderPack p={d.pack} /></div>;
  if (d.kind === "docs") {
    const files: any[] = d.files || [];
    return (
      <div className="analysis-doc-badge">
        {"📋 Analysis based on "}<strong>{s(d.count)}</strong>{` tender document${d.plural ? "s" : ""}${s(d.origin)}`}
        {files.length ? <>{":"}<div className="file-list" style={css("margin-top:6px")}>
          {files.map((f, i) => <span key={i} className="file-chip" title={s(f.name)}>{"📄 " + s(f.short) + (f.uploaded ? " (uploaded)" : "")}</span>)}
        </div></> : null}
      </div>
    );
  }
  if (d.kind === "custom") return <div className="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender text was found for this custom tender — paste it or upload the documents and run again</div>;
  return <div className="analysis-doc-badge analysis-doc-badge--none">ℹ️ No tender documents found on portal — analysis based on tender description</div>;
}

function TenderPack({ p }: { p: any }) {
  const links: any[] = p.links || [];
  const docs: any[] = p.docs || [];
  return (
    <>
      {p.label ? <div className="pack-label">{s(p.label)}</div> : null}
      {p.message ? <div className="pack-message">{s(p.message)}</div> : null}
      {p.cutNote ? <div className="pack-message">{s(p.cutNote)}</div> : null}
      {links.length ? <div className="pack-links">{links.map((l, i) => <Fragment key={i}>{i ? " · " : null}<a href={s(l.url)} target="_blank" rel="noopener noreferrer">{s(l.text)}</a></Fragment>)}</div> : null}
      {docs.length ? <><div className="pack-heading">📋 Documents read</div><ul className="pack-docs">
        {docs.map((d, i) => <li key={i} className={"pack-doc" + (d.unread ? " pack-doc--unread" : "")} title={s(d.name)}>{s(d.short)}{d.details ? <>{" "}<span>{"— " + s(d.details)}</span></> : null}</li>)}
      </ul></> : null}
    </>
  );
}

function DocsCheck({ d }: { d: any }) {
  const read: any[] = d.read || [];
  const missing: any[] = d.missing || [];
  return (
    <div className={"analysis-section clar-docs" + (missing.length ? " clar-docs--partial" : "")}>
      <h3>{missing.length ? "Missing documents: upload them to complete the analysis" : "Documents"}</h3>
      {read.length && !missing.length ? <><p className="clar-docs__label">{`Documents read (${read.length})`}</p><ul className="clar-docs__list">
        {read.map((n, i) => <li key={i} title={s(n.name)}>{"📄 " + s(n.short)}</li>)}
      </ul></> : null}
      {missing.length ? <>
        <p className="clar-docs__label">{`Referenced but not uploaded (${missing.length})`}</p>
        <ul className="clar-docs__list">{missing.map((x, i) => (
          <li key={i} className="clar-docs__missing">
            <span>{"⚠️ "}<strong>{s(x.name)}</strong>{x.cite ? <>{" "}<span className="clar-docs__cite">{`(referred to in ${s(x.cite)})`}</span></> : null}</span>
            <button type="button" className="btn btn--small" data-clar-upload={s(x.name)}>Upload</button>
          </li>
        ))}</ul>
        <p className="clar-docs__note">These are referred to in the documents you uploaded. Download them from the buyer's portal and upload them here, then re-run for a complete analysis. They are not asked for in the questions below. If one is not on the portal, ask the buyer in section A.</p>
      </> : null}
      {d.held ? <Held h={d.held} /> : null}
      {d.note ? <p className="clar-docs__note">{s(d.note)}</p> : null}
    </div>
  );
}
function Held({ h }: { h: any }) {
  return (
    <details className="ws-fold clar-held">
      <summary>{`${h.count} question${h.count === 1 ? "" : "s"} held back until you read the missing documents`}</summary>
      {(h.docs || []).map((x: any, i: number) => (
        <Fragment key={i}>
          <p className="clar-docs__label">{s(x.short) + " may answer:"}</p>
          <ul className="clar-docs__list">{(x.questions || []).map((q: string, j: number) => <li key={j}>{s(q)}</li>)}</ul>
        </Fragment>
      ))}
      <p className="clar-docs__note">Upload the document and re-run: anything it leaves open is then asked.</p>
    </details>
  );
}

function Instructions({ i }: { i: any }) {
  return (
    <div className="clarification-instructions">
      <h3 style={css("margin-top: 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 10px;")}>How &amp; Where to Submit Clarification Questions</h3>
      <div className="instructions-grid">
        <div className="instruction-card"><div className="instruction-card__title">📬 Where to Submit</div><div className="instruction-card__content">{s(i.where)}</div></div>
        <div className="instruction-card"><div className="instruction-card__title">🛠️ How to Submit</div><div className="instruction-card__content">{s(i.how)}</div></div>
      </div>
    </div>
  );
}

function Coverage({ c }: { c: any }) {
  return (
    <div className="analysis-section">
      <h3>{"What was checked "}<span className="clar-packs">{`· Sections covered ${c.done}/${c.total}`}</span></h3>
      {c.packs ? <p className="clar-packs">{`Checked against the ${s(c.packs)} question pack${c.packCount > 1 ? "s" : ""}.`}</p> : null}
      <div className="clar-cov-grid">
        {(c.cells || []).map((x: any, i: number) => (
          <div key={i} className={"clar-cov clar-cov--" + s(x.cls)} title={x.title ? s(x.title) : undefined}>
            <strong>{(x.letter ? s(x.letter) + ". " : "") + s(x.heading)}</strong><span>{s(x.what)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function FactSheet({ rows }: { rows: any[] }) {
  return (
    <div className="fact-sheet">
      <p className="clar-src">⚠ marks where the sources disagree</p>
      <table className="fact-sheet__table"><tbody>
        {rows.map((f, i) => (
          <tr key={i} className={f.conflict ? "fact--conflict" : ""}>
            <th>{s(f.label) + (f.conflict ? " ⚠" : "")}</th>
            <td>{(f.values || []).map((v: any, j: number) => <div key={j}>{s(v.shown) + " "}<span className="clar-src" title={s(v.source)}>{`(${s(v.short)})`}</span></div>)}</td>
          </tr>
        ))}
      </tbody></table>
    </div>
  );
}

const CHECK_TONE: Record<string, [string, string]> = {
  ok: ["background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0;", "🟢"],
  bad: ["background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;", "🔴"],
  mid: ["background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;", "🟡"],
};
function Checklist({ list }: { list: any[] }) {
  return (
    <div className="analysis-section">
      <h3>📋 Tender Validation Checklist</h3>
      <div style={css("display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; margin-top: 8px;")}>
        {list.map((c, i) => {
          const [style, icon] = CHECK_TONE[c.tone] || CHECK_TONE.mid;
          return (
            <div key={i} style={css(`padding: 8px 12px; border-radius: 6px; font-size: 11.5px; ${style} display: flex; justify-content: space-between; align-items: center;`)}>
              <strong style={css("font-weight: 700;")}>{s(c.key)}</strong>
              <span style={css("font-size: 10.5px; font-weight: 600;")}>{icon + " " + s(c.val)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Dropped({ list }: { list: any[] }) {
  if (!list || !list.length) return null;
  return (
    <details className="clar-dropped">
      <summary>{`Not sent (${list.length}): no source in the documents, or outside this tender's sector`}</summary>
      <ul>{list.map((d, i) => <li key={i}>{s(d.question) + " "}<span className="muted">{`(${s(d.reason)})`}</span></li>)}</ul>
    </details>
  );
}

// ── the questions: a table for runs before Batch C4 ───────────────────────────────────────────────────────────────
const PRIO_STYLE: Record<string, string> = {
  critical: "background: #fef2f2; color: #991b1b; border: 1px solid #fca5a5;",
  high: "background: #fff7ed; color: #c2410c; border: 1px solid #ffedd5;",
  low: "background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;",
  medium: "background: #fef3c7; color: #92400e; border: 1px solid #fde68a;",
};
function QuestionTable({ t }: { t: any }) {
  const n = t.dropped;
  return (
    <div className="analysis-section">
      <h3>{`${t.assumptions ? "Questions, kept as assumptions" : "Clarification Questions"} (${t.count})`}</h3>
      {n ? <p className="clar-answered-note">{`${s(n)} question${n === 1 ? " was" : "s were"} dropped because the ${t.againstDocs ? "tender pack" : "notice"} already answers ${n === 1 ? "it" : "them"}: see "Already answered in the documents" below.`}</p> : null}
      <div style={css("overflow-x: auto;")}>
        <table className="clarification-table">
          <thead><tr>
            <th style={css("width: 40px; text-align: center;")}>No.</th>
            <th style={css("width: 85px; text-align: center;")}>Priority</th>
            <th style={css("width: 140px;")}>{s(t.heading)}</th>
            <th style={css("width: 140px;")}>Reference</th>
            <th>Issue / Gap Identified</th>
            <th>Clarification Question</th>
            <th style={css("width: 160px;")}>Business Rationale / Impact</th>
          </tr></thead>
          <tbody>
            {(t.rows || []).map((q: any, i: number) => (
              <tr key={i}>
                <td style={css("font-weight: 700; text-align: center;")}>{s(q.ref)}{q.sendFirst ? <div className="clar-send-first" title="One of the ten that matter most">Send first</div> : null}</td>
                <td style={css("text-align: center;")}>
                  <span style={css("display:inline-block;padding:2px 6px;border-radius:4px;font-size:9.5px;font-weight:800;text-transform:uppercase;" + (PRIO_STYLE[q.tone] || PRIO_STYLE.medium))}>{s(q.priority)}</span>
                </td>
                <td>
                  <span className="category-badge">{s(q.category)}</span>
                  {q.sub ? <div style={css("font-size: 9.5px; color: #64748b; font-style: italic;")}>{s(q.sub)}</div> : null}
                  {q.agent ? <div style={css("font-size: 9px; color: #475569; font-weight: 600; margin-top: 2px;")}>{"👤 " + s(q.agent)}</div> : null}
                </td>
                <td style={css("font-style: italic; color: #475569;")}>{s(q.reference)}</td>
                <td>{q.contra ? <><span className="clar-contra">Contradiction</span>{" "}</> : null}{s(q.issue)}{q.quote ? <div className="clar-quote">{"“" + s(q.quote) + "”"}</div> : null}</td>
                <td style={css("font-weight: 600; color: #1e3a8a;")}>
                  {s(q.question)}
                  {q.check ? <div className="clar-check" title={s(q.original)}>Reworded: the pack partly answers this</div> : null}
                  {q.assume ? <div className="clar-assume">{"Assumption: " + s(q.assume)}</div> : null}
                </td>
                <td style={css("font-size: 11px; color: #334155;")}>{s(q.rationale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dropped list={t.droppedList} />
    </div>
  );
}

// ── the questions: editable cards (Batch C4) ──────────────────────────────────────────────────────────────────────
function Card({ c, editable }: { c: any; editable: boolean }) {
  const ed = !editable;
  return (
    <details className={"clar-card clar-card--" + s(c.status) + (c.off ? " clar-card--off" : "")} data-ref={s(c.ref)}>
      <summary>
        <KeptTick className="clar-inc" data-ref={s(c.ref)} checked={!c.off} disabled={ed} title="Include in the email and the log" aria-label={"Include " + s(c.ref)} />
        <strong className="clar-card__ref">{s(c.ref)}</strong>
        <span className={"clar-prio clar-prio--" + s(c.prio)} title="How much the answer affects your bid">{s(c.prioLabel)}</span>
        {c.sendFirst ? <span className="clar-send-first" title="One of the most important questions: send it even if time is short">Send first</span> : null}
        {c.contra ? <span className="clar-contra">Contradiction</span> : null}
        <span className="clar-card__q">{s(c.question)}</span>
        <span className={"clar-status clar-status--" + s(c.pill && c.pill.status)}>{s(c.pill && c.pill.text)}</span>
        <span className="clar-card__chev" aria-hidden="true">▾</span>
      </summary>
      <div className="clar-card__body">
        <div className="clar-card__why">
          <div className="clar-card__h">Why we ask this</div>
          <div className="clar-card__src">{"📄 " + s(c.reference)}{c.link ? <>{" "}<a href={s(c.link)} target="_blank" rel="noopener">Open the notice and documents ↗</a></> : null}</div>
          {c.quote ? <blockquote className="clar-card__quote">{"“" + s(c.quote) + "”"}</blockquote> : null}
          {c.issue ? <div><strong>The gap:</strong>{" " + s(c.issue)}</div> : null}
          {c.why ? <div><strong>Why it matters:</strong>{" " + s(c.why)}</div> : null}
          {c.assume ? <div><strong>If the buyer does not answer, we assume:</strong>{" " + s(c.assume)}</div> : null}
          {c.check ? <div className="clar-check" title={s(c.original)}>Reworded: the documents partly answer this</div> : null}
        </div>
        <label className="clar-card__label"><span>{"The question sent to the buyer "}<span className="muted">(you can edit it)</span></span>
          <KeptText className="clar-edit" data-ref={s(c.ref)} rows={3} disabled={ed} value={s(c.question)} /></label>
        <div className="clar-card__track">
          <label>{"Status "}
            <KeptSelect className="clar-status-sel" data-ref={s(c.ref)} disabled={ed} value={s(c.status)}>
              {CLAR_STATUS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </KeptSelect></label>
          <span className="muted clar-card__sent">{s(c.sent)}</span>
        </div>
        <label className="clar-card__label"><span>{"Buyer's answer "}<span className="muted">(paste it when it arrives: the question becomes Answered and the answer is used in the Bid response)</span></span>
          <KeptText className="clar-answer" data-ref={s(c.ref)} rows={2} disabled={ed} placeholder="Paste the buyer's answer" value={s(c.answer)} /></label>
        <label className="clar-card__label"><span>{"What this changes in our bid "}<span className="muted">(optional)</span></span>
          <KeptInput type="text" className="clar-impact" data-ref={s(c.ref)} disabled={ed} placeholder="e.g. price 140 properties, not 120" value={s(c.impact)} /></label>
      </div>
    </details>
  );
}

function Cards({ m }: { m: any }) {
  const n = m.dropped;
  const dis = !m.editable;
  return (
    <div className="analysis-section clar-cards" id="clarCards">
      <h3 className="clar-step"><span className="clar-step__n">1</span>{" " + (m.assumptions ? "Questions, kept as assumptions" : "Check the questions") + " "}<span className="clar-step__count">{s(m.count)}</span></h3>
      <p className="clar-step__help">{"These are the points the tender documents leave unclear. "}<strong>Tick</strong>{" the ones to send. "}<strong>Click a question</strong>{" to see why it is asked, change the wording, or add the buyer's answer later."}</p>
      <p className="clar-legend"><span className="clar-prio clar-prio--critical">Critical</span>{" "}<span className="clar-prio clar-prio--high">High</span>{" "}<span className="clar-prio clar-prio--medium">Medium</span>{" how much the answer affects your bid · "}<span className="clar-send-first">Send first</span>{" the most important ones"}</p>
      {n ? <p className="clar-answered-note">{`${s(n)} question${n === 1 ? " was" : "s were"} left out because the ${m.againstDocs ? "tender documents" : "notice"} already answer${n === 1 ? "s" : ""} ${n === 1 ? "it" : "them"}: see "Already answered or asked" under More details.`}</p> : null}
      {m.closing ? <p className="clar-answered-note">Less than 48 hours left: only the "Send first" questions are ticked.</p> : null}
      {m.editable ? null : <p className="clar-answered-note">This run was not saved, so the cards cannot be edited. Run the analysis again to track the questions.</p>}
      <div className="clar-cards__bar">
        <button type="button" className="btn btn--small" data-clar-all="all" disabled={dis}>☑ Tick all</button>
        <button type="button" className="btn btn--small" data-clar-all="first" disabled={dis}>Tick "Send first" only</button>
        <button type="button" className="btn btn--small" data-clar-expand="1">Open all</button>
      </div>
      {(m.groups || []).map((g: any, i: number) => (
        <div key={i + ":" + s(g.title)} className="clar-group"><h4>{s(g.title)}</h4>{(g.cards || []).map((c: any) => <Card key={s(c.ref)} c={c} editable={!!m.editable} />)}</div>
      ))}
      <Dropped list={m.droppedList} />
    </div>
  );
}

// ── steps 2 and 3: send the questions, add the answers ─────────────────────────────────────────────────────────────
function Outputs({ m }: { m: any }) {
  const o = m.o || {};
  const dis = !m.editable;
  const tab = (k: string) => "clar-out__tab" + (m.tab === k ? " is-active" : "");
  const pane = (k: string) => "clar-out__pane" + (m.tab === k ? "" : " hidden");
  const counts = o.counts;
  const portal: string[] | null = o.portal;
  return (
    <>
      <div className="analysis-section clar-out" id="clarOutputs">
        <h3 className="clar-step"><span className="clar-step__n">2</span> Send the questions to the buyer</h3>
        <p className="clar-step__help">{"Use the way the tender asks for questions: by email, or as a message on the buyer's portal. Only the "}<strong>ticked</strong>{" questions that have "}<strong>not been sent yet</strong>{" are included."}</p>
        <p className="clar-out__counts" id="clarOutCounts">{counts ? <>
          <span className="clar-count clar-count--todo"><strong>{s(counts.ticked)}</strong> to send</span>
          <span className="clar-count"><strong>{s(counts.sent)}</strong> sent</span>
          <span className="clar-count clar-count--ok"><strong>{s(counts.answered)}</strong> answered</span>
        </> : null}</p>
        <div className="clar-out__tabs" role="tablist">
          <button type="button" className={tab("email")} role="tab" data-clar-tab="email">✉️ By email</button>
          <button type="button" className={tab("portal")} role="tab" data-clar-tab="portal">🌐 Portal message</button>
          <button type="button" className={tab("log")} role="tab" data-clar-tab="log">📊 Excel log</button>
        </div>
        <div className={pane("email")} data-clar-pane="email">
          <ol className="clar-out__how">
            <li>{"Click "}<strong>Open in email app</strong>{", or copy the address, subject and message into a new email."}</li>
            <li>{"Send it, then click "}<strong>Mark as sent</strong>{" so the same questions are not sent twice."}</li>
          </ol>
          <div className={"clar-mail" + (o.mailOff ? " clar-mail--off" : "")} id="clarMail">
            <div className="clar-mail__row"><span className="clar-mail__label">To</span><span className="clar-mail__val" id="clarMailTo">{s(o.to)}</span>
              <button ref={keepOut} type="button" className="btn btn--small" data-clar-copy="to" disabled={!!o.toOff}>📋 Copy</button></div>
            <div className="clar-mail__row"><span className="clar-mail__label">Subject</span><span className="clar-mail__val" id="clarMailSubject">{s(o.subject)}</span>
              <button ref={keepOut} type="button" className="btn btn--small" data-clar-copy="subject" disabled={!!o.subjectOff}>📋 Copy</button></div>
            <div className="clar-mail__row clar-mail__row--body"><span className="clar-mail__label">Message</span>
              <button ref={keepOut} type="button" className="btn btn--small" id="btnClarCopyEmail" data-clar-copy="body" disabled={!!o.bodyOff}>📋 Copy message</button></div>
            <div className="draft-box clar-mail__body" id="clarEmailBox">{s(o.body)}</div>
          </div>
          <div className="clar-out__actions">
            <a className={"btn btn--small btn--primary" + (o.mailtoHidden ? " hidden" : "")} id="btnClarMailto" href={s(o.mailto)} target="_blank" rel="noopener">✉️ Open in email app</a>
            <button type="button" className="btn btn--small" id="btnClarMarkSent" disabled={dis}>✔ Mark as sent</button>
          </div>
        </div>
        <div className={pane("portal")} data-clar-pane="portal">
          <ol className="clar-out__how">
            <li>Open the tender on the buyer's portal and find its messages or clarifications area.</li>
            <li>Copy each message below and paste it in. Long lists are split to fit the portal; the question numbers stay the same.</li>
            <li>{"Then click "}<strong>Mark as sent</strong>.</li>
          </ol>
          <div className="clar-out__actions"><label>{"Characters allowed per portal message "}<input type="number" id="clarPortalLimit" min="300" step="100" defaultValue="2000" /></label>
            <button type="button" className="btn btn--small" data-clar-mark-sent="" disabled={dis}>✔ Mark as sent</button></div>
          <div id="clarPortalBox">{portal ? (portal.length ? portal.map((msg, i) => (
            <div key={i} className="clar-portal-msg">
              <div className="clar-out__actions"><strong>{`Message ${i + 1} of ${portal.length}`}</strong>{" "}<span className="muted">{`${msg.length} characters`}</span>
                <button ref={keepOut} type="button" className="btn btn--small" data-clar-copy-portal={String(i)}>{`📋 Copy message ${i + 1}`}</button></div>
              <div className="draft-box">{msg}</div>
            </div>
          )) : <p className="muted">Nothing to send: every ticked question has been sent already.</p>) : null}</div>
        </div>
        <div className={pane("log")} data-clar-pane="log">
          <p className="clar-step__help">A spreadsheet of the ticked questions, to share with your bid team and keep track. It has the question details filled in, and empty columns for the buyer's answer, the date answered and the impact on your bid.</p>
          {m.logUrl ? <a className="btn btn--small btn--primary" href={s(m.logUrl)}>📥 Download Excel log</a> : <p className="muted">Run the analysis again to download the log.</p>}
        </div>
      </div>
      <div className="analysis-section clar-out" id="clarAnswersStep">
        <h3 className="clar-step"><span className="clar-step__n">3</span> Add the buyer's answers</h3>
        <p className="clar-step__help">{"When the buyer replies, add the answers here. They are matched to your questions, which change to "}<strong>Answered</strong>{", and are used when the Bid response is written."}</p>
        <div className="clar-answers-ways">
          <div><strong>One answer at a time</strong><p>Open a question above and paste the answer into "Buyer's answer".</p></div>
          <div><strong>The buyer's whole log</strong><p>Upload the clarification log the buyer published (Excel, CSV, PDF or Word).</p>
            <input type="file" id="clarImportFile" accept=".xlsx,.xlsm,.csv,.pdf,.docx,.txt" disabled={dis} /></div>
        </div>
        <div id="clarImportResult" className="clar-packs">{s(m.importMsg)}</div>
      </div>
    </>
  );
}

function Draft({ text }: { text: string }) {
  return (
    <div className="analysis-section">
      <div style={css("display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;")}>
        <h3 style={css(H3_MUTED)}>Final Recommended Clarification Document</h3>
        <div style={css("display: flex; gap: 8px;")}>
          <button ref={keepOut} id="btnCopyQuestionnaire" className="btn btn--small" style={css(SMALL_BTN)}>📋 Copy Draft</button>
          <button id="btnDownloadQuestionnaire" className="btn btn--small" style={css(SMALL_BTN)}>📥 Download (.docx)</button>
        </div>
      </div>
      <div className="draft-box" id="draftBox">{text}</div>
    </div>
  );
}

// ── more details ───────────────────────────────────────────────────────────────────────────────────────────────────
function Priority({ p }: { p: any }) {
  const item = (kind: string, badge: string, label: string, color: string, extra = "") => (q: string, i: number) => (
    <div key={kind + i} className={"priority-item priority-item--" + kind}>
      <span className={"risk-badge risk-badge--" + badge} style={css("margin-top: 0;" + extra)}>{label}</span>
      <div style={css(`font-weight: 600; color: ${color}; font-size: 12px; line-height: 1.4;`)}>{s(q)}</div>
    </div>
  );
  return (
    <div className="analysis-section">
      <h3>Priority Questions Overview</h3>
      <div className="priority-list">
        {(p.critical || []).map(item("critical", "high", "Critical", "#991b1b"))}
        {(p.high || []).map(item("high", "medium", "High", "#9a3412"))}
        {(p.medium || []).map(item("medium", "low", "Medium", "#44403c", " background: #e2e8f0; color: #475569;"))}
      </div>
    </div>
  );
}

function Avoid({ list }: { list: any[] }) {
  return (
    <div className="analysis-section">
      <h3>{`Questions to avoid (already answered) (${list.length}): not sent`}</h3>
      <div className="avoid-box">
        {list.map((q, i) => (
          <div key={i} className="avoid-item">
            <div style={css("font-weight: 600; color: #64748b; text-decoration: line-through; font-size: 12px;")}>{s(q.question)}</div>
            <div style={css("font-size: 11px; margin-top: 6px; color: #0f766e; background: #f0fdfa; border: 1px solid #ccfbf1; padding: 6px 10px; border-radius: 6px; line-height: 1.4;")}>
              <strong>Answered in:</strong>{" " + s(q.answeredIn)}<br />
              {q.published ? <><strong>Asked by another bidder:</strong>{" " + s(q.published)}<br /></> : null}
              <strong>Answer:</strong>{" " + s(q.answer) + " "}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Published({ p }: { p: any }) {
  const pairs: any[] = p.pairs || [];
  return (
    <details className="analysis-section published-qa">
      <summary><h3 style={css("display:inline")}>{`Already asked by other bidders (${pairs.length})`}</h3>{" "}
        <span className="clar-src">{`from ${s(p.docs)}: not asked again; the answers are used`}</span></summary>
      <div className="avoid-box">{pairs.map((x, i) => (
        <div key={i} className="avoid-item">
          <div style={css("font-weight:600;font-size:12px")}>{`Q${s(x.n)}. ${s(x.question)}`}</div>
          <div style={css("font-size:12px;margin-top:4px;color:#334155")}><strong>Answer:</strong>{" " + s(x.answer)}</div>
        </div>
      ))}</div>
    </details>
  );
}

function NoLog({ n }: { n: any }) {
  return (
    <div className="analysis-doc-badge analysis-doc-badge--none">
      {"ℹ️ No published clarification log was found" + (n.hasPortal
        ? ` on Find a Tender. Questions other bidders asked are usually in the ${s(n.portal)} message area: download them and add them here`
        : ". If the buyer has published answers to other bidders' questions, upload or paste the log") + " so they are not asked again."}
    </div>
  );
}

function More({ x }: { x: any }) {
  const answered = (x.avoid || []).length || x.published || x.noLog;
  return (
    <div className="ws-more">
      <h3 className="ws-more__title">More details</h3>
      <Fold title={`Documents read${x.docTotal ? ` (${x.docTotal})` : ""}`}><DocBadge d={x.docs} />{x.docsCheck ? <DocsCheck d={x.docsCheck} /> : null}</Fold>
      {x.facts ? <Fold title="Fact sheet: what the documents state"><FactSheet rows={x.facts} /></Fold> : null}
      {x.instructions ? <Fold title="How and where to send questions"><Instructions i={x.instructions} /></Fold> : null}
      {x.coverage ? <Fold title="Sections checked"><Coverage c={x.coverage} /></Fold> : null}
      {x.priority ? <Fold title="Priority overview"><Priority p={x.priority} /></Fold> : null}
      {answered ? <Fold title="Already answered or asked">
        {(x.avoid || []).length ? <Avoid list={x.avoid} /> : null}
        {x.published ? <Published p={x.published} /> : x.noLog ? <NoLog n={x.noLog} /> : null}
      </Fold> : null}
    </div>
  );
}

export function Clarifications(m: any) {
  const a = m.assumptions;
  const sendParts = <>{m.outputs ? <Outputs m={m.outputs} /> : null}{m.draft ? <Draft text={s(m.draft)} /> : null}</>;
  return (
    <>
      {m.deadline ? <DeadlineBanner m={m.deadline} /> : null}
      <Overview o={m.overview || {}} />
      {m.docsCheckTop ? <DocsCheck d={m.docsCheckTop} /> : null}
      {m.checklist ? <Checklist list={m.checklist} /> : null}
      {m.cards ? <Cards m={m.cards} /> : null}
      {m.table ? <QuestionTable t={m.table} /> : null}
      {a ? (
        <div className="analysis-section">
          <div style={css("display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;")}>
            <h3 style={css(H3_MUTED)}>Tender assumptions</h3>
            <button ref={keepOut} type="button" id="btnCopyAssumptions" className="btn btn--small" style={css(SMALL_BTN)}>📋 Copy assumptions</button>
          </div>
          {a.draft ? <div className="draft-box" id="assumptionsBox">{s(a.draft)}</div>
            : <p className="clar-answered-note">No assumptions could be written for this run. Run the analysis again to get them.</p>}
          <details className="clar-email-anyway"><summary>Show the clarification email anyway</summary>{sendParts}</details>
        </div>
      ) : sendParts}
      {m.more ? <More x={m.more} /> : null}
    </>
  );
}
