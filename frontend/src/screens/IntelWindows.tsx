// Buyer and Supplier intelligence windows: the body of the invite window (#subInviteBody-wrap: who to invite, the
// invitation form, the Registered / Not registered tabs and the list) and the AI Summary window's content
// (#supplierSummaryContent). Each draws exactly the markup of subInviteShellHtml() / subInviteNoteHtml() and
// supplierSummaryHtml() in js/app/41-profile-page.js from the same plain model. The old code keeps the state and handles
// every click and change (data-tab, data-draft, .sub-invite__pick, #subInviteAll, data-copy-summary, data-bdx-toggle).
import { Fragment } from "react";
import { css } from "../format";
import { ContactItemView, NoticeLink, type ContactItem } from "./IntelProfiles";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));
const noop = () => {};

// ── Invite subcontractors / suppliers ──

type InviteRow = { id: string; checked: boolean; name: string; sme: boolean; vcse: boolean; meta: string; email: string; site: string };
type Invite = {
  buyer: boolean; name: string; tab: string; chips: { code: string; description: string }[]; company: string; subject: string;
  totals: Record<string, number>; rows: InviteRow[]; empty: string; more: string; count: string;
};

function InviteTab({ m, k, label }: { m: Invite; k: string; label: string }) {
  const on = m.tab === k;
  return (
    <button type="button" role="tab" className={"buyer-tab-btn" + (on ? " active" : "")} data-tab={k} aria-selected={on ? "true" : "false"} tabIndex={on ? 0 : -1}>
      {label + " (" + s(m.totals[k]) + ")"}
    </button>
  );
}

/** subInviteShellHtml(): drawn afresh when a window opens (a new nonce); the same nonce redraws the list, the tabs and the
 *  counts and leaves the boxes (and what was typed in them) alone. The row ticks follow the model (the old code draws again
 *  straight after a change), the "Select all" box is the reader's. */
export function SubInvite({ m }: { m: Invite }) {
  return (
    <>
      <div className="sub-invite__intro">{(m.buyer ? "Suppliers that have won contracts from" : "Suppliers that have won work in the same sectors as") + " "}<strong>{s(m.name)}</strong>:</div>
      <div className="sub-invite__chips">
        {m.chips.map((x, i) => <span key={i} className="sub-invite__chip" title={"CPV division " + s(x.code)}>{s(x.code) + (x.description ? " · " + s(x.description) : "")}</span>)}
      </div>
      <details className="sub-invite__compose" open={!m.company}>
        <summary>Your invitation: company, subject and message (tap to edit)</summary>
        <div className="sub-invite__grid">
          <label>Your company<input type="text" id="subInviteCompany" className="input" maxLength={120} defaultValue={s(m.company)} autoComplete="organization" /></label>
          <label>{"What you are inviting them to "}<input type="text" id="subInviteOpp" className="input" maxLength={160} placeholder="e.g. the Ministry of Defence hull maintenance contract" /></label>
          <label className="sub-invite__wide">Subject<input type="text" id="subInviteSubject" className="input" maxLength={160} defaultValue={s(m.subject)} /></label>
          <label className="sub-invite__wide">{"Message "}<span className="sub-invite__hint">{"{name} is replaced with each supplier's name"}</span>
            <textarea id="subInviteBody" className="input" rows={9} maxLength={3000}></textarea></label>
        </div>
      </details>
      <div id="subInviteTabs" className="tf-tabs buyer-tabs" role="tablist" aria-label="Registered or not registered">
        <InviteTab m={m} k="registered" label="Registered" />
        <InviteTab m={m} k="unregistered" label="Not registered" />
      </div>
      <p className="sub-invite__note">Registered means a Companies House number is on record. Not registered covers sole traders, charities, overseas firms and suppliers whose number we could not confirm.</p>
      <div className="sub-invite__bar">
        <label className="sub-invite__all"><input type="checkbox" id="subInviteAll" />{" Select all with an email"}</label>
        <span id="subInviteCount" aria-live="polite">{s(m.count)}</span>
        <span id="subInviteMore" className="sub-invite__more">{s(m.more)}</span>
      </div>
      <ul id="subInviteList" className="sub-invite__list">
        {m.rows.length ? m.rows.map((r) => (
          <li key={r.id} className="sub-invite__row">
            <input type="checkbox" className="sub-invite__pick" data-id={s(r.id)} checked={r.checked} onChange={noop} aria-label={"Select " + s(r.name)} />
            <div className="sub-invite__who">
              <div className="sub-invite__name">{s(r.name) + " "}{r.sme ? <span className="sub-invite__pill">SME</span> : null}{r.vcse ? <span className="sub-invite__pill">VCSE</span> : null}</div>
              <div className="sub-invite__meta">{s(r.meta)}</div>
              <div className="sub-invite__meta">
                {r.email ? <a href={"mailto:" + s(r.email)}>{s(r.email)}</a> : <span className="sub-invite__none">No email on record</span>}
                {r.site ? <>{" · "}<a href={s(r.site)} target="_blank" rel="noopener noreferrer">website ↗</a></> : null}
              </div>
            </div>
            <button type="button" className="btn btn--secondary btn--small" data-draft={s(r.id)} disabled={!r.email}
              title={r.email ? "Open an email draft to this supplier in your email app" : "No email address on record for this supplier"}>Draft email</button>
          </li>
        )) : <li className="sub-invite__empty">{s(m.empty)}</li>}
      </ul>
    </>
  );
}

/** subInviteNoteHtml(): loading, a message, or an error */
export function SubInviteNote({ kind, text }: { kind: string; text: string }) {
  const bad = kind === "error";
  return <div className={"sub-invite__loading" + (bad ? " sub-invite__status--bad" : "")} role={bad ? "alert" : undefined}>{s(text)}</div>;
}

// ── AI Summary ──

type Summary = {
  loading?: boolean; error?: string;
  name: string; chips: string[]; stats: [string, string][]; raw: string; overview: string; analysis: string; registration: string;
  email: ContactItem; phone: ContactItem; website: ContactItem; address: string; bullets: { t: string; b: boolean }[][];
  authorities: { name: string; line: string }[]; awards: { title: string; line: string; notice: any }[];
};

function Section({ title, tint = false, children }: { title: string; tint?: boolean; children: React.ReactNode }) {
  return (
    <section className={"bdx-card bdx-sec" + (tint ? " bdx-card--tint" : "")}>
      <div className="bdx-sec-head"><h3>{title}</h3><button type="button" className="bdx-toggle" data-bdx-toggle="">Hide</button></div>
      <div className="bdx-sec-body">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="bdx-row"><span>{s(label)}</span><strong>{children}</strong></div>;
}

/** supplierSummaryHtml(): the loading box, the error, or the summary */
export function SupplierSummary(m: Summary) {
  if (m.loading) {
    return (
      <div style={css("padding: 40px; text-align: center; color: var(--muted, #64748b);")}>
        <svg className="spin-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
          <path d="M12 2 a10 10 0 0 1 10 10"></path>
        </svg>
        <div style={css("font-size: 13px; margin-top: 10px; font-weight: 600;")}>Extracting executive intelligence &amp; contract details...</div>
      </div>
    );
  }
  if (m.error != null) return <div style={css("padding: 24px; text-align: center; color: #ef4444; font-size: 13px;")}>{"Failed to load executive summary: " + s(m.error)}</div>;
  return (
    <>
      <div className="bdx-card">
        <div style={css("display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;")}>
          <h3 className="bdx-title" style={css("margin:0 0 14px;")}>{s(m.name)}</h3>
          <button type="button" className="bdx-btn bdx-btn--dark" data-copy-summary="">Copy summary text</button>
        </div>
        <div className="bdx-chips">{m.chips.map((c, i) => <span key={i} className="bdx-chip">{s(c)}</span>)}</div>
        <div className="bdx-stats">{m.stats.map(([v, l], i) => <div key={i} className="bdx-stat"><b>{s(v)}</b><span>{s(l)}</span></div>)}</div>
        <div id="rawSummaryText" style={css("display:none;")}>{s(m.raw)}</div>
      </div>
      {m.overview ? <Section title="Company executive overview"><p className="bdx-text">{s(m.overview)}</p></Section> : null}
      {m.analysis ? <Section title="Contract win analysis and procurement strategy" tint><p className="bdx-text">{s(m.analysis)}</p></Section> : null}
      <Section title="Essential supplier information">
        <Row label="Registration">{s(m.registration)}</Row>
        <Row label="Email"><ContactItemView it={m.email} /></Row>
        <Row label="Phone"><ContactItemView it={m.phone} /></Row>
        <Row label="Website"><ContactItemView it={m.website} /></Row>
        <Row label="Registered address">{s(m.address)}</Row>
      </Section>
      {m.bullets.length ? (
        <Section title="Key executive takeaways">
          {m.bullets.map((b, i) => (
            <p key={i} className="bdx-text" style={css("margin-bottom:10px;")}>
              {b.map((r, j) => (r.b ? <strong key={j}>{s(r.t)}</strong> : <Fragment key={j}>{s(r.t)}</Fragment>))}
            </p>
          ))}
        </Section>
      ) : null}
      <Section title="Primary contracting clients">
        {m.authorities.length ? m.authorities.map((x, i) => <Row key={i} label={x.name}>{s(x.line)}</Row>) : <p className="bdx-text">No specific authority history</p>}
      </Section>
      <Section title={"Extracted contract award highlights (" + m.awards.length + ")"}>
        {m.awards.length ? m.awards.map((a, i) => (
          <div key={i} className="bdx-award">
            <strong>{s(a.title)}</strong><small>{s(a.line)}</small>
            {a.notice ? <div style={css("margin-top:6px;")}><NoticeLink n={a.notice} /></div> : null}
          </div>
        )) : <p className="bdx-text">No contract awards recorded</p>}
      </Section>
    </>
  );
}
