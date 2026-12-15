// The buyer workspace's Market engagement pages (buyer-workspace.html, #/engagements): the list of plans, a plan's
// five steps (scope, suppliers, notice, responses, hand-over) and the New engagement and Delete dialogs.
// web/buyer-engagement.js builds each model (listModel, detailModel, newModel) and draws it here through TFDraw, or with
// its *ViewHtml() views when React is not loaded; both draw the same HTML. Clicks, changes and typing go to that file's
// own listeners on document (data-action, data-scope, data-supplier), which read the boxes; each draw is a fresh one
// (as the old innerHTML was), so the boxes start from the model's values.
import { Skeleton } from "./BuyerRadar";
import { keepOut } from "./foreign";
import type { ReactElement } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Badge = { label: string; cls: string };
type Opt = { value: string; label: string };

function StatusBadge({ b }: { b: Badge }) {
  return <span className={`bw-badge ${b.cls}`}>{b.label}</span>;
}

function MiniSteps({ m }: { m: string[] }) {
  return <div className="bw-mini-steps" aria-hidden="true">{m.map((cls, i) => <i key={i} className={cls}></i>)}</div>;
}

function PlanCard({ m }: { m: any }) {
  return (
    <a className="bw-card bw-plan" href={`#/engagements/${m.id}`}>
      <div className="bw-plan__top"><h2 className="bw-plan__title">{m.title}</h2><StatusBadge b={m.badge} /></div>
      <div className="bw-plan__meta">
        <span>{m.category}</span>{" "}
        {m.value != null && <><span>{m.value}</span>{" "}</>}
        <span>{m.suppliers}</span>{" "}
        <span>{m.updated}</span>
      </div>
      <MiniSteps m={m.steps} />
      <div className="bw-hint">{m.next}</div>
    </a>
  );
}

const NEW_BUTTON = <button className="bw-btn bw-btn--primary" data-action="eng-new">New market engagement</button>;

/** The list of plans, or its loading state */
export function EngagementList({ m }: { m: any }) {
  if (m.kind === "loading") return <div className="bw-page"><div className="bw-head"><h1>Market engagement</h1></div><Skeleton rows={3} /></div>;
  return (
    <div className="bw-page">
      <div className="bw-head"><div className="bw-head__row">
        <div>
          <h1>Market engagement</h1>
          <p>Talk to the market before you write the specification. Plan a preliminary market engagement, choose who to approach from who actually wins this work, draft the notice, and keep a fair, auditable record.</p>
        </div>
        {NEW_BUTTON}
      </div></div>
      <div className="bw-note bw-note--info">TenderFlow drafts your notice and keeps the record. It does not publish to Find a Tender or email suppliers: you publish the notice yourself, then record the link here.</div>
      {m.plans.length ? m.plans.map((p: any) => <PlanCard key={p.id} m={p} />) : (
        <div className="bw-card"><div className="bw-empty">
          <strong>No engagements yet</strong>Start one when you are planning a new purchase or a re-procurement. You can begin from a contract that is ending soon on your dashboard.{" "}
          <div className="bw-actions" style={{ justifyContent: "center" }}>{NEW_BUTTON}</div>
        </div></div>
      )}
    </div>
  );
}

function Category({ m }: { m: any }) {
  const chosen = m.custom ? "__custom" : m.options.find((o: any) => o.selected)?.value;
  return (
    <>
      <label className="bw-label" htmlFor={m.id}>Category</label>
      <select className="bw-select" id={m.id} data-category-select="" disabled={m.disabled} defaultValue={chosen}>
        {m.options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value="__custom">Something else…</option>
      </select>
      <div id={`${m.id}Wrap`} className={m.custom ? "" : "hidden"}>
        <input className="bw-input" id={`${m.id}Custom`} style={{ marginTop: 8 }} placeholder="A CPV code such as 50720000, or words such as “tree surgery”"
          defaultValue={m.custom} aria-label="CPV code or search words" disabled={m.disabled} />
      </div>
    </>
  );
}

/** The New market engagement dialog (drawn into #bwModalBox); #engNewError is filled by the old code */
export function NewEngagement({ m }: { m: any }) {
  return (
    <>
      <h2 id="bwModalTitle">New market engagement</h2>
      <p className="bw-card__sub">Start with the basics. You can change everything later.{m.incumbent != null && ` Filled in from the current contract with ${m.incumbent}; check the value and term.`}</p>
      <div id="engNewError" ref={keepOut}></div>
      <label className="bw-label" htmlFor="engTitle">Title</label>
      <input className="bw-input" id="engTitle" maxLength={200} placeholder="For example: Responsive repairs and gas servicing, 2027 framework" defaultValue={m.title} />
      <Category m={m.category} />
      <div className="bw-field-row">
        <div>
          <label className="bw-label" htmlFor="engValue">Estimated value (£)</label>
          <input className="bw-input" id="engValue" type="number" min="0" step="1000" defaultValue={m.value} placeholder="e.g. 2,100,000" aria-describedby="engValueHint" />
          <span className="bw-hint" id="engValueHint">In pounds, for the whole term.</span>
        </div>
        <div><label className="bw-label" htmlFor="engTerm">Term (years)</label><input className="bw-input" id="engTerm" type="number" min="0.5" max="30" step="0.5" defaultValue={m.term} placeholder="4" /></div>
      </div>
      <label className="bw-label" htmlFor="engType">How will you engage?</label>
      <select className="bw-select" id="engType">{m.types.map((t: Opt) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
      <div className="bw-actions bw-actions--end"><button className="bw-btn" data-action="modal-close">Cancel</button><button className="bw-btn bw-btn--primary" data-action="eng-create">Create plan</button></div>
    </>
  );
}

/** The Delete this engagement? dialog */
export function DeleteEngagement() {
  return (
    <>
      <h2 id="bwModalTitle">Delete this engagement?</h2>
      <p className="bw-card__sub">The plan, supplier list and record will be removed. This cannot be undone. Download the hand-over pack first if you want to keep them.</p>
      <div className="bw-actions bw-actions--end"><button className="bw-btn" data-action="modal-close">Keep it</button><button className="bw-btn bw-btn--danger" data-action="eng-confirm-delete">Delete</button></div>
    </>
  );
}

function Field({ id, label, scope, value, disabled, ...rest }: { id: string; label: string; scope: string; value: string; disabled: boolean } & Record<string, any>) {
  return <div><label className="bw-label" htmlFor={id}>{label}</label><input className="bw-input" id={id} data-scope={scope} defaultValue={value} disabled={disabled} {...rest} /></div>;
}

function Scope({ m }: { m: any }) {
  const d = m.disabled, v = m.v;
  return (
    <>
      <div className="bw-field-row">
        <Field id="sTitle" label="Title" scope="title" maxLength={200} value={v.title} disabled={d} />
        <Field id="sOrg" label="Contracting authority" scope="organisation" maxLength={200} value={v.organisation} disabled={d} />
      </div>
      <div style={{ marginTop: 6 }}><Category m={m.category} /></div>
      <p className="bw-hint">Current category: <b>{m.categoryLabel}</b> · <a className="bw-link" href={m.radarHref}>Research it in Market Radar</a></p>
      <div className="bw-field-row">
        <Field id="sValue" label="Estimated value (£)" scope="est_value" type="number" min="0" step="1000" value={v.est_value} disabled={d} />
        <Field id="sTerm" label="Term (years)" scope="term_years" type="number" min="0.5" max="30" step="0.5" value={v.term_years} disabled={d} />
      </div>
      <label className="bw-label" htmlFor="sType">How will you engage?</label>
      <select className="bw-select" id="sType" data-scope="engagement_type" disabled={d} defaultValue={m.types.some((t: Opt) => t.value === m.type) ? m.type : undefined}>
        {m.types.map((t: Opt) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <label className="bw-label" htmlFor="sObjectives">What do you want to learn from the market?</label>
      <textarea className="bw-textarea" id="sObjectives" data-scope="objectives" maxLength={4000} disabled={d} defaultValue={v.objectives}
        placeholder="For example: how suppliers would structure lots, realistic mobilisation times, price drivers, and risks in our draft requirements." />
      <div className={`bw-field-row ${m.needsDay ? "" : "hidden"}`} id="dayRow">
        <Field id="sDayAt" label="Supplier day: date and time" scope="supplier_day_at" maxLength={120} placeholder="20 November 2026, 10:00" value={v.supplier_day_at} disabled={d} />
        <Field id="sDayPlace" label="Supplier day: place or link" scope="supplier_day_place" maxLength={200} value={v.supplier_day_place} disabled={d} />
      </div>
      <div className="bw-field-row">
        <Field id="sDeadline" label="Response deadline" scope="response_deadline" type="date" value={v.response_deadline} disabled={d} />
        <div></div>
      </div>
      <div className="bw-field-row">
        <Field id="sContact" label="Contact name" scope="contact_name" maxLength={120} value={v.contact_name} disabled={d} />
        <Field id="sEmail" label="Contact email" scope="contact_email" type="email" maxLength={200} value={v.contact_email} disabled={d} />
      </div>
      {!d && <div className="bw-actions"><button className="bw-btn bw-btn--primary" data-action="eng-save-scope">Save scope</button></div>}
    </>
  );
}

function Suppliers({ m }: { m: any }) {
  const d = m.disabled;
  return (
    <>
      <p className="bw-card__sub">Start from the suppliers that have actually won this kind of work, then add anyone else you know. Include everyone you will approach, and give them the same information.</p>
      <div className="bw-toolbar">
        <button className="bw-btn bw-btn--primary" data-action="eng-match" disabled={d}>Find suppliers from award history</button>
        <label className="bw-filters__check" style={{ padding: 0 }}><input type="checkbox" id="smallerFirst" /> Smaller suppliers first</label>
        <select className="bw-select" id="matchWindow" aria-label="Award history to use" defaultValue="5y">
          <option value="3y">last 3 years</option><option value="5y">last 5 years</option><option value="all">all time</option>
        </select>
      </div>
      <p className="bw-hint" style={{ margin: "-4px 0 12px" }}>“Smaller suppliers first” orders by typical contract size, a proxy for SME participation: award notices do not say whether a supplier is an SME.</p>
      <div className="bw-toolbar">
        <input className="bw-input" id="manualSupplier" maxLength={200} placeholder="Add a supplier by name" aria-label="Supplier name" disabled={d} />
        <button className="bw-btn" data-action="eng-add-supplier" disabled={d}>Add</button>
      </div>
      {m.rows.length ? (
        <>
          <div className="bw-table-wrap"><table className="bw-table bw-table--stack">
            <thead><tr><th>Include</th><th>Supplier</th><th></th></tr></thead>
            <tbody>
              {m.rows.map((r: any) => (
                <tr key={r.id}>
                  <td data-label="Include"><input type="checkbox" data-supplier={r.id} data-field="included" defaultChecked={r.included} disabled={d} aria-label={`Include ${r.name}`} /></td>
                  <td className="bw-cell-main" data-label="Supplier">
                    <span className="bw-name">{r.name}</span>
                    {r.manual && <>{" "}<span className="bw-badge">Added by you</span></>}
                    {r.size != null && <>{" "}<span className="bw-badge bw-badge--info" title="Typical contract size is only a proxy: notices do not say whether a supplier is an SME">{r.size}</span></>}
                    {r.sub != null && <>{" "}<span className="bw-sub">{r.sub}</span></>}
                  </td>
                  <td className="num"><button className="bw-link" data-action="eng-remove-supplier" data-id={r.id} disabled={d}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="bw-hint">{m.count}</p>
        </>
      ) : <div className="bw-empty">No suppliers yet. Use “Find suppliers from award history” or add one by name.</div>}
    </>
  );
}

function Notice({ m }: { m: any }) {
  const d = m.disabled;
  return (
    <>
      <p className="bw-card__sub">A draft you can edit, built from your scope. Check it against current Procurement Act 2023 guidance and your own notice template before you use it.</p>
      {m.missing.length > 0 && <div className="bw-note bw-note--warn"><strong>Still to fill in:</strong> {m.missing.join(", ")}. Add them in step 1, then regenerate.</div>}
      <label className="bw-label" htmlFor="noticeText">Notice text</label>
      <textarea className="bw-textarea bw-textarea--tall" id="noticeText" disabled={d} placeholder="Choose “Generate draft” to build the notice from your scope." defaultValue={m.text} />
      <div className="bw-actions">
        <button className="bw-btn bw-btn--primary" data-action="eng-save-notice" disabled={d}>Save draft</button>{" "}
        <button className="bw-btn" data-action="eng-regenerate" disabled={d}>{m.text ? "Regenerate from scope" : "Generate draft"}</button>{" "}
        <button className="bw-btn" data-action="eng-copy-notice">Copy</button><button className="bw-btn" data-action="eng-download-notice">Download .txt</button>
      </div>
      <h3 className="bw-card__title" style={{ marginTop: 20 }}>Publishing</h3>
      {m.published ? (
        <div className="bw-note bw-note--info">Marked as published {m.publishedAt}{m.url && <>: <a className="bw-link" href={m.url.href} target="_blank" rel="noopener noreferrer">{m.url.text}</a></>}.</div>
      ) : (
        <>
          <div className="bw-note">TenderFlow does not publish notices. Copy the text above into Find a Tender (or your own e-notification route), then record it here. Save the draft first.</div>
          <div className="bw-toolbar">
            <input className="bw-input" id="publishUrl" style={{ width: 380 }} placeholder="Link to the published notice (optional)" aria-label="Link to the published notice" />
            <button className="bw-btn bw-btn--primary" data-action="eng-publish">Mark as published</button>
          </div>
        </>
      )}
    </>
  );
}

function Responses({ m }: { m: any }) {
  const d = m.disabled;
  return (
    <>
      <p className="bw-card__sub">Record who you approached and what came back. Every status change is written to the record below, which doubles as your audit trail. Individual responses stay confidential to you.</p>
      {m.rows.length ? (
        <div className="bw-table-wrap"><table className="bw-table bw-table--stack">
          <thead><tr><th>Supplier</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            {m.rows.map((r: any) => (
              <tr key={r.id}>
                <td className="bw-cell-main" data-label="Supplier"><span className="bw-name">{r.name}</span></td>
                <td data-label="Status">
                  <select className="bw-select" data-supplier={r.id} data-field="status" aria-label={`Status for ${r.name}`} disabled={d}
                    defaultValue={m.statuses.some((o: Opt) => o.value === r.status) ? r.status : undefined}>
                    {m.statuses.map((o: Opt) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </td>
                <td data-label="Note"><input className="bw-input" data-supplier={r.id} data-field="note" maxLength={1000} defaultValue={r.note} placeholder="What was said or sent" aria-label={`Note for ${r.name}`} disabled={d} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <div className="bw-empty">Choose suppliers in step 2 first.</div>}
      <h3 className="bw-card__title" style={{ marginTop: 20 }}>Engagement record</h3>
      {!d && (
        <div className="bw-toolbar">
          <input className="bw-input" id="logNote" style={{ width: 420 }} maxLength={500} placeholder="Add a note to the record" aria-label="Note for the record" />
          <button className="bw-btn" data-action="eng-add-note">Add note</button>
        </div>
      )}
      <ul className="bw-log">{m.log.map((e: any, i: number) => <li key={i}><time>{e.at}</time><span>{e.message}</span></li>)}</ul>
      {m.closable && (
        <>
          <div className="bw-actions"><button className="bw-btn" data-action="eng-close">Close the engagement</button></div>
          <p className="bw-hint">Close it once the response deadline has passed and you have what you need.</p>
        </>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="bw-stat"><div className="bw-stat__label">{label}</div><div className="bw-stat__value">{value}</div></div>;
}

function Handover({ m }: { m: any }) {
  return (
    <>
      <p className="bw-card__sub">When you are ready to write the tender, take the scope, supplier list and record with you.</p>
      <div className="bw-grid bw-grid--3"><Stat label="Suppliers engaged" value={m.engaged} /><Stat label="Responded" value={m.responded} /><Stat label="Record entries" value={m.entries} /></div>
      <div className="bw-actions">
        <button className="bw-btn bw-btn--primary" data-action="eng-handoff">Download hand-over pack (.md)</button>{" "}
        {m.can && <button className="bw-btn" data-action="eng-convert">Mark as handed over to the tender</button>}
      </div>
      {m.locked ? <div className="bw-note bw-note--info">Handed over {m.convertedAt}. This engagement is now read-only.</div>
        : !m.can && <p className="bw-hint">You can hand over once the notice has been published.</p>}
      <ul className="bw-detail-list" style={{ marginTop: 12 }}>
        <li>Reflect what you learned in the specification, lots and procurement route.</li>
        <li>Make sure anything shared with suppliers during the engagement is available to every bidder.</li>
        <li>Record why you did or did not act on what you heard.</li>
      </ul>
    </>
  );
}

const STEPS: Record<string, (p: { m: any }) => ReactElement> = { scope: Scope, suppliers: Suppliers, notice: Notice, responses: Responses, handover: Handover };

function Stepper({ m }: { m: any }) {
  const Body = STEPS[m.body.kind];
  return (
    <div className="bw-wiz">
      <ol className="bw-steps bw-steps--side" aria-label="Steps">
        {m.rail.map((s: any) => (
          <li key={s.n} className={`bw-step bw-step--${s.state}${s.current ? " bw-step--current" : ""}`}>
            <div className="bw-step__rail"><span className="bw-step__dot" aria-hidden="true">{s.state === "done" ? "✓" : s.n}</span><span className="bw-step__line"></span></div>
            <div className="bw-step__body">
              <button className="bw-stepper__head" type="button" data-action="eng-step" data-step={s.n} aria-expanded={s.current} aria-controls={`step-${s.n}`} aria-current={s.current ? "step" : undefined}>
                <span>{s.title}</span><small>{s.summary}</small>
              </button>
            </div>
          </li>
        ))}
      </ol>
      <section className="bw-wiz__main" id={`step-${m.n}`} aria-label={m.title}>
        <h2 className="bw-wiz__title">{m.title}</h2>
        <Body m={m.body} />
        <div className="bw-wiz__nav">
          {m.back != null ? <button className="bw-btn" type="button" data-action="eng-step" data-step={m.back}>Back</button> : <span></span>}
          {m.next && <button className="bw-btn bw-btn--primary" type="button" data-action="eng-step" data-step={m.next.n}>{m.next.label}</button>}
        </div>
      </section>
    </div>
  );
}

/** One plan's page, or its loading state */
export function EngagementDetail({ m }: { m: any }) {
  if (m.kind === "loading") return <div className="bw-page"><Skeleton rows={5} /></div>;
  return (
    <div className="bw-page">
      <p style={{ margin: "0 0 10px" }}><a className="bw-link" href="#/engagements">← All engagements</a></p>
      <div className="bw-head"><div className="bw-head__row"><div>
        <h1>{m.title} <StatusBadge b={m.badge} /></h1>
        <p>{m.sub}</p>
      </div></div></div>
      <div className="bw-card"><Stepper m={m.stepper} /></div>
      {!m.locked && <div className="bw-actions"><button className="bw-btn bw-btn--danger bw-btn--sm" data-action="eng-delete">Delete this engagement</button></div>}
    </div>
  );
}

/** The New market engagement dialog's error line (#engNewError): badNoteViewHtml() in buyer-engagement.js */
export function BadNote({ m }: { m: { text: string } }) {
  return m.text ? <div className="bw-note bw-note--bad">{m.text}</div> : null;
}
