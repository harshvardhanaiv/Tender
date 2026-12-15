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

// ── BD Playbook ──

type ListM = { kind: string; text?: string; items?: string[] };
type Playbook = {
  loading?: boolean; error?: string;
  md: string; json: string; name: string; chNum: string; chUrl: string; region: string; email: ContactItem; phone: ContactItem; website: ContactItem;
  linkedinCompany: string; linkedinPeople: string; contract: string; contractValue: string; authority: string; score: number; ring: number; ringColor: string;
  exec: string; whoText: string; filings: [string, string][]; signals: string[];
  battle: { title: string; scope: string; authority: string; value: string; dates: string; route: string; competition: string }[];
  whyText: string; risks: string[];
  contacts: { role: string; name: string; conf: string; resp: string; color: string; bg: string; url: string; title: string }[]; tip: string;
  waysFallback: string; ways: { title: string; badge: string; bg: string; color: string; service: string; rationale: string }[];
  email1: { subject: string; body: string } | null; email2: { subject: string; body: string } | null;
  linkedin: { note: string; follow: string } | null; call: { opening: string; questions: string[] | null; voicemail: string } | null; agenda: string[] | null;
  objections: { title: string; ctx: string; win: string }[] | null; objectionsList: ListM | null;
  cadence: { day: string; channel: string; action: string }[] | null; cadenceList: ListM | null;
  inconsistencies: string[]; verified: string[]; inferences: string[]; links: { url: string; title: string }[];
};

const CARD = "background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 1px 3px rgba(0,0,0,0.02);";

function H4({ mb, text, color = "#4c1d95" }: { mb: number; text: string; color?: string }) {
  return <h4 style={css(`margin:0 0 ${mb}px; font-size:15px; font-weight:800; color:${color}; display:flex; align-items:center; gap:8px;`)}><span>{text}</span></h4>;
}
function Items({ items, style }: { items: string[]; style?: string }) {
  return <>{items.map((x, i) => <li key={i} style={style ? css(style) : undefined}>{s(x)}</li>)}</>;
}
function PbList({ l }: { l: ListM }) {
  if (l.kind === "list") return <ul style={css("margin:0 0 0 18px; padding:0; font-size:12.5px; color:#334155; line-height:1.55;")}><Items items={l.items || []} /></ul>;
  if (l.kind === "none") return <div style={css("font-size:12.5px; color:#64748b; font-style:italic;")}>{s(l.text)}</div>;
  if (l.kind === "text") return <div style={css("font-size:12.5px; color:#334155; line-height:1.5;")}>{s(l.text)}</div>;
  return <div style={css("font-size:12.5px; color:#334155;")}>{s(l.text)}</div>;
}
function ScriptHead({ color, title, id, bg, label }: { color: string; title: string; id: string; bg: string; label: string }) {
  return (
    <div style={css("display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;")}>
      <div style={css(`font-size:13px; font-weight:800; color:${color}; display:flex; align-items:center; gap:6px;`)}><span>{title}</span></div>
      <button type="button" className="btn" style={css(`background:${bg}; color:#fff; font-size:11px; padding:5px 12px; font-weight:700; border-radius:6px; border:none; cursor:pointer;`)} data-bdx-copy={id}>{label}</button>
    </div>
  );
}
function PbEmail({ e, id, color, bg, title, label }: { e: { subject: string; body: string }; id: string; color: string; bg: string; title: string; label: string }) {
  return (
    <div style={css("background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:16px;")}>
      <ScriptHead color={color} title={title} id={id} bg={bg} label={label} />
      <div id={id} style={css("font-size:12.5px; line-height:1.6; color:#1e293b; white-space:pre-wrap; background:#ffffff; padding:14px; border-radius:8px; border:1px solid #e2e8f0; font-family:sans-serif;")}>
        <strong>{s(e.subject)}</strong>{"\n\n" + s(e.body)}
      </div>
    </div>
  );
}
const Stack = ({ children }: { children: React.ReactNode }) => <div style={css("display:flex; flex-direction:column; gap:20px;")}>{children}</div>;
const Th = ({ pad, text, extra = "" }: { pad: string; text: string; extra?: string }) => <th style={css(`padding:${pad};${extra}`)}>{text}</th>;
const ListBox = ({ box, head, headStyle, ul, children }: { box: string; head: string; headStyle: string; ul: string; children: React.ReactNode }) => (
  <div style={css(box)}><div style={css(headStyle)}>{head}</div><ul style={css(ul)}>{children}</ul></div>
);

/** bdPlaybookHtml(): the loading box, the error, or the playbook (hero, tabs and the four panels). The old code switches
 *  the tabs and handles Draft outreach email, the Copy buttons and Download (data-bdx-*). */
export function BdPlaybook(m: Playbook) {
  if (m.loading) {
    return (
      <div style={css("padding: 50px 20px; text-align: center; color: #64748b;")}>
        <svg className="spin-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2.5"><circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle><path d="M12 2 a10 10 0 0 1 10 10"></path></svg>
        <div style={css("font-size: 15px; margin-top: 14px; font-weight: 700; color: #4c1d95;")}>Generating BD Playbook...</div>
        <div style={css("font-size: 12px; color: #64748b; margin-top: 6px;")}>Analyzing won contract scope, decision makers, pain points, cold emails, scripts &amp; objection handling...</div>
      </div>
    );
  }
  if (m.error != null) return <div style={css("padding: 24px; text-align: center; color: #ef4444; font-size: 13px;")}>{"Failed to generate BD Playbook: " + s(m.error)}</div>;
  const tabs = [["1. Executive summary", "exec"], ["2. Why now", "why"], ["3. Who to contact", "who"], ["4. Outreach angle", "angle"]];
  const tile = (label: string, inner: React.ReactNode) => <div className="bdx-contact"><span>{label}</span>{inner}</div>;
  const blank = { target: "_blank", rel: "noopener noreferrer" };
  return (
    <>
      <div className="bdx-card">
        <div className="bdx-hero">
          <div style={css("min-width:0;")}>
            <div className="bdx-eyebrow">Target prospect account</div>
            <h2 className="bdx-title">{s(m.name)}</h2>
            <div className="bdx-chips">
              {m.chNum ? <span className="bdx-chip">{m.chUrl ? <a href={m.chUrl} {...blank}>{"Reg #" + m.chNum}</a> : "Reg #" + m.chNum}</span> : null}
              <span className="bdx-chip">{s(m.region)}</span>
            </div>
            <div className="bdx-contacts">
              {tile("Email", <ContactItemView it={m.email} underline />)}
              {tile("Phone", <ContactItemView it={m.phone} underline />)}
              {tile("Website", <ContactItemView it={m.website} underline />)}
              {tile("LinkedIn", <><a href={s(m.linkedinCompany)} {...blank}>Company</a>{" / "}<a href={s(m.linkedinPeople)} {...blank}>Find people</a></>)}
            </div>
            <div className="bdx-facts">
              <div>{"Won contract: "}<strong>{s(m.contract)}</strong>{" (" + s(m.contractValue) + ")"}</div>
              <div>{"Authority: "}<strong>{s(m.authority)}</strong></div>
            </div>
          </div>
          <div className="bdx-side">
            <div className="bdx-ring" style={css(`--p:${m.ring}; --c:${m.ringColor};`)}><div className="bdx-ring__in"><b>{m.score}</b><small>out of 100</small></div></div>
            <div className="bdx-side__label">Sales priority</div>
            <button type="button" className="bdx-btn bdx-btn--primary" data-bdx-draft="">Draft outreach email</button>
            <button type="button" className="bdx-btn" data-bdx-download="markdown" title="Download full playbook as Markdown file (.md)">Download playbook (.md)</button>
          </div>
        </div>
        <div id="rawFullPlaybookText" style={css("display:none;")}>{s(m.json)}</div>
        <div id="rawMarkdownPlaybookText" style={css("display:none;")}>{s(m.md)}</div>
      </div>

      <div className="bdx-tabs" role="tablist">
        {tabs.map(([label, key], i) => <button key={key} type="button" role="tab" className="bdx-tab" data-bdx-tab={key} aria-selected={i === 0 ? "true" : "false"}>{label}</button>)}
      </div>

      <div className="bdx-panel is-active" data-bdx-panel="exec">
        <Stack>
          <div style={css("background:linear-gradient(135deg, #ffffff, #faf5ff); border:1px solid #e9d5ff; border-left:5px solid #7c3aed; border-radius:12px; padding:20px; box-shadow:0 2px 5px rgba(0,0,0,0.02);")}>
            <H4 mb={10} text="🎯 1. Executive Summary: Live Opportunity Driver" />
            <p style={css("margin:0; font-size:13.5px; line-height:1.65; color:#1e1b4b; font-weight:500;")}>{s(m.exec)}</p>
          </div>
          <div style={css(CARD)}>
            <H4 mb={12} text={"🏢 2. Who Is " + s(m.name)} />
            <p style={css("margin:0 0 14px; font-size:13px; line-height:1.6; color:#334155;")}>{s(m.whoText)}</p>
            <div style={css("background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px; margin-bottom:14px; display:flex; gap:16px; flex-wrap:wrap; font-size:12px;")}>
              {m.filings.map(([k, v]) => <div key={k}><strong>{k}</strong>{" " + s(v)}</div>)}
            </div>
            {m.signals.length ? (
              <ListBox box="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:14px;" head="⚡ Real Unforced Operational Signals (Genuine Need):"
                headStyle="font-size:12px; font-weight:800; color:#92400e; margin-bottom:6px;" ul="margin:0 0 0 18px; padding:0; font-size:12.5px; color:#78350f; line-height:1.55;">
                <Items items={m.signals} />
              </ListBox>
            ) : null}
          </div>
          <div style={css(CARD)}>
            <H4 mb={14} text="📜 3. Won Contract Battlecard" />
            <div style={css("overflow-x:auto; border-radius:10px; border:1px solid #e2e8f0; background:#ffffff;")}>
              <table style={css("width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;")}>
                <thead><tr style={css("background:#f1f5f9; border-bottom:2px solid #cbd5e1; color:#334155; font-weight:800; font-size:11px; text-transform:uppercase; letter-spacing:0.04em;")}>
                  {["Contract Scope & Title", "Authority", "Value", "Timeline & Dates", "Procurement Route", "Competition Level"].map((h) => <Th key={h} pad="10px 14px" text={h} />)}
                </tr></thead>
                <tbody>
                  {m.battle.map((c, i) => (
                    <tr key={i} style={css(`border-bottom:1px solid #f1f5f9; background:${i % 2 === 0 ? "#ffffff" : "#fafafa"};`)}>
                      <td style={css("padding:12px 14px; font-weight:700; color:#0f172a; max-width:260px;")}>
                        <div>{s(c.title)}</div>
                        {c.scope ? <div style={css("font-size:11.5px; font-weight:normal; color:#64748b; margin-top:4px; line-height:1.4;")}>{s(c.scope)}</div> : null}
                      </td>
                      <td style={css("padding:12px 14px; color:#334155; font-weight:600;")}>{s(c.authority)}</td>
                      <td style={css("padding:12px 14px; font-weight:800; color:#059669; font-family:monospace; font-size:13px;")}>{s(c.value)}</td>
                      <td style={css("padding:12px 14px; color:#475569; font-size:12px;")}>{s(c.dates)}</td>
                      <td style={css("padding:12px 14px; color:#475569;")}><span style={css("background:#e0f2fe; color:#0369a1; padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700;")}>{s(c.route)}</span></td>
                      <td style={css("padding:12px 14px; color:#64748b; font-size:11.5px; line-height:1.4;")}>{s(c.competition)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Stack>
      </div>

      <div className="bdx-panel" data-bdx-panel="why">
        <Stack>
          <div style={css(CARD)}>
            <H4 mb={12} text="⏳ 4. Why Now: Macro Context & Delivery Risks" />
            <p style={css("margin:0 0 14px; font-size:13px; line-height:1.6; color:#334155;")}>{s(m.whyText)}</p>
            {m.risks.length ? (
              <ListBox box="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:14px;" head="⚠️ Primary Operational Delivery Risks:"
                headStyle="font-size:12px; font-weight:800; color:#991b1b; margin-bottom:6px;" ul="margin:0 0 0 18px; padding:0; font-size:12.5px; color:#7f1d1d; line-height:1.55;">
                <Items items={m.risks} />
              </ListBox>
            ) : null}
          </div>
        </Stack>
      </div>

      <div className="bdx-panel" data-bdx-panel="who">
        <Stack>
          <div style={css(CARD)}>
            <H4 mb={14} text="👤 Target Decision Makers & Buyer Personas" />
            <div style={css("overflow-x:auto; margin-bottom:16px;")}>
              <table style={css("width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;")}>
                <thead><tr style={css("background:#f8fafc; border-bottom:1px solid #e2e8f0; color:#475569; font-weight:800; font-size:11px; text-transform:uppercase;")}>
                  <Th pad="8px 12px" text="Target Role" /><Th pad="8px 12px" text="Name / Designation" /><Th pad="8px 12px" text="Confidence Rating" />
                  <Th pad="8px 12px" text="Why They Own Delivery / Budget" /><Th pad="8px 12px" text="LinkedIn Action" extra=" text-align:center;" />
                </tr></thead>
                <tbody>
                  {m.contacts.length ? m.contacts.map((c, i) => (
                    <tr key={i} style={css("border-bottom:1px solid #f1f5f9;")}>
                      <td style={css("padding:10px 12px; font-weight:700; color:#0f172a;")}>{s(c.role)}</td>
                      <td style={css("padding:10px 12px; color:#334155;")}>{s(c.name)}</td>
                      <td style={css("padding:10px 12px;")}><span style={css(`background:${c.bg}; color:${c.color}; padding:3px 8px; border-radius:12px; font-size:10.5px; font-weight:800;`)}>{s(c.conf)}</span></td>
                      <td style={css("padding:10px 12px; color:#475569; line-height:1.4;")}>{s(c.resp)}</td>
                      <td style={css("padding:10px 12px; text-align:center; white-space:nowrap;")}>
                        <a href={s(c.url)} {...blank} style={css("display:inline-flex; align-items:center; gap:5px; padding:4px 9px; background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; border-radius:6px; font-size:11px; font-weight:700; text-decoration:none;")} title={s(c.title)}>
                          <span>💼</span>{" Find on LinkedIn ↗"}
                        </a>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={5} style={css("padding:12px; color:#64748b;")}>No contacts structured.</td></tr>}
                </tbody>
              </table>
            </div>
            <div style={css("background:#eff6ff; border-left:4px solid #3b82f6; border-radius:0 8px 8px 0; padding:12px 16px; font-size:12.5px; color:#1e40af; line-height:1.5;")}>
              <strong>💡 Tip to Pinpoint the Actual Bid/Delivery Owner:</strong>{" " + s(m.tip)}
            </div>
          </div>
          {m.waysFallback ? (
            <div style={css("background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:18px;")}>
              <h4 style={css("margin:0 0 8px; font-size:14px; font-weight:800; color:#4c1d95;")}>🚀 Recommended Sales Opportunity</h4>
              <div style={css("font-size:13px; line-height:1.6; color:#334155;")}>{s(m.waysFallback)}</div>
            </div>
          ) : (
            <div style={css(CARD)}>
              <div style={css("display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px;")}>
                <h4 style={css("margin:0; font-size:15px; font-weight:800; color:#4c1d95; display:flex; align-items:center; gap:8px;")}><span>🎯 Ways In: Honest Differentiated Angles</span></h4>
                <span style={css("background:#fef3c7; color:#92400e; border:1px solid #fde68a; padding:4px 10px; border-radius:12px; font-size:11px; font-weight:800;")}>👉 Sales Directive: Select ONE or TWO angles below; do NOT pitch all at once</span>
              </div>
              <div style={css("display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:14px;")}>
                {m.ways.map((w, i) => (
                  <div key={i} style={css("background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:16px; display:flex; flex-direction:column; justify-content:space-between; position:relative;")}>
                    <div>
                      <div style={css("display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:8px;")}>
                        <div style={css("font-size:13.5px; font-weight:800; color:#0f172a;")}>{s(w.title)}</div>
                        <span style={css(`background:${w.bg}; color:${w.color}; font-size:10px; font-weight:800; padding:2px 8px; border-radius:10px; white-space:nowrap;`)}>{s(w.badge)}</span>
                      </div>
                      <div style={css("display:inline-block; background:#e0e7ff; color:#3730a3; font-size:11px; font-weight:700; padding:2px 8px; border-radius:6px; margin-bottom:10px;")}>{s(w.service)}</div>
                      <p style={css("margin:0; font-size:12.5px; line-height:1.55; color:#334155;")}>{s(w.rationale)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Stack>
      </div>

      <div className="bdx-panel" data-bdx-panel="angle">
        <Stack>
          <div style={css("background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:20px; box-shadow:0 2px 6px rgba(0,0,0,0.03);")}>
            <H4 mb={16} text="💬 Complete Sales Scripts & Conversation Suite" color="#1e3a8a" />
            <div style={css("display:grid; grid-template-columns:1fr; gap:18px;")}>
              {m.email1 ? <PbEmail e={m.email1} id="emailV1ContentText" color="#1e3a8a" bg="#2563eb" title="✉️ Cold Email Option 1 (Delivery Risk Focus)" label="Copy Email 1" /> : null}
              {m.email2 ? <PbEmail e={m.email2} id="emailV2ContentText" color="#0369a1" bg="#0284c7" title="✉️ Cold Email Option 2 (Capacity & Acceleration Focus)" label="Copy Email 2" /> : null}
              {m.linkedin ? (
                <div style={css("background:#f0f9ff; border:1px solid #bae6fd; border-radius:10px; padding:16px;")}>
                  <ScriptHead color="#0369a1" title="💼 LinkedIn Connection Note (<300 chars) & Follow-up" id="lnNoteText" bg="#0284c7" label="Copy LinkedIn Note" />
                  <div id="lnNoteText" style={css("font-size:12.5px; line-height:1.6; color:#0c4a6e; white-space:pre-wrap; background:#ffffff; padding:12px; border-radius:8px; border:1px solid #bae6fd; margin-bottom:10px;")}>{s(m.linkedin.note)}</div>
                  {m.linkedin.follow ? (
                    <>
                      <div style={css("font-size:12px; font-weight:700; color:#0369a1; margin-bottom:6px;")}>Follow-up Message (After Connection Accepted):</div>
                      <div style={css("font-size:12.5px; line-height:1.6; color:#0c4a6e; white-space:pre-wrap; background:#ffffff; padding:12px; border-radius:8px; border:1px solid #bae6fd;")}>{s(m.linkedin.follow)}</div>
                    </>
                  ) : null}
                </div>
              ) : null}
              {m.call ? (
                <div style={css("background:#faf5ff; border:1px solid #e9d5ff; border-radius:10px; padding:16px;")}>
                  <ScriptHead color="#6b21a8" title="📞 Cold Call Opener & Voicemail Script" id="coldCallText" bg="#7c3aed" label="Copy Phone Script" />
                  <div id="coldCallText" style={css("font-size:12.5px; line-height:1.6; color:#3b0764; background:#ffffff; padding:14px; border-radius:8px; border:1px solid #e9d5ff;")}>
                    <strong>Direct Opener:</strong>
                    <div style={css("margin:4px 0 12px; white-space:pre-wrap;")}>{s(m.call.opening)}</div>
                    {m.call.questions ? <><strong>Key Discovery Questions (Open-Ended):</strong><ul style={css("margin:6px 0 12px 18px; padding:0;")}><Items items={m.call.questions} style="margin-bottom:4px;" /></ul></> : null}
                    {m.call.voicemail ? <><strong>Crisp 25-Second Voicemail Script:</strong><div style={css("margin-top:4px; font-style:italic; background:#f5f3ff; padding:10px; border-radius:6px; border-left:3px solid #7c3aed;")}>{s(m.call.voicemail)}</div></> : null}
                  </div>
                </div>
              ) : null}
              {m.agenda ? (
                <div style={css("background:#f0fdf4; border:1px solid #bbf7d0; border-radius:10px; padding:16px;")}>
                  <div style={css("font-size:13px; font-weight:800; color:#166534; margin-bottom:8px;")}>🗓️ Proposed 20-Minute Introductory Discovery Agenda</div>
                  <ol style={css("margin:0 0 0 20px; padding:0; font-size:12.5px; color:#14532d; line-height:1.6;")}><Items items={m.agenda} style="margin-bottom:4px;" /></ol>
                </div>
              ) : null}
            </div>
          </div>
          {m.objections ? (
            <div style={css(CARD)}>
              <H4 mb={14} text="🛡️ Objection Handling Table (Prospect-Specific Context)" />
              <div style={css("overflow-x:auto;")}>
                <table style={css("width:100%; border-collapse:collapse; font-size:12.5px; text-align:left;")}>
                  <thead><tr style={css("background:#f8fafc; border-bottom:1px solid #cbd5e1; color:#475569; font-weight:800; font-size:11px; text-transform:uppercase;")}>
                    <Th pad="10px 14px" text="Plausible Objection" extra=" width:28%;" /><Th pad="10px 14px" text="Likely Internal Context" extra=" width:32%;" /><Th pad="10px 14px" text="Winning Conversational Pivot" extra=" width:40%;" />
                  </tr></thead>
                  <tbody>
                    {m.objections.map((o, i) => (
                      <tr key={i} style={css("border-bottom:1px solid #f1f5f9; vertical-align:top;")}>
                        <td style={css("padding:12px 14px; font-weight:800; color:#991b1b; line-height:1.4;")}>{s(o.title)}</td>
                        <td style={css("padding:12px 14px; color:#475569; line-height:1.5;")}>{s(o.ctx)}</td>
                        <td style={css("padding:12px 14px; color:#065f46; background:#f0fdf4; font-weight:600; line-height:1.5; border-radius:6px;")}>{s(o.win)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div style={css("background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; padding:18px;")}>
              <h4 style={css("margin:0 0 8px; font-size:14px; font-weight:800; color:#4c1d95;")}>🛡️ Objection Handling Guide</h4>
              <div>{m.objectionsList ? <PbList l={m.objectionsList} /> : null}</div>
            </div>
          )}
          <div style={css(CARD)}>
            <H4 mb={14} text="📅 Multi-Channel Day-by-Day Cadence Plan" />
            <div style={css("display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:12px;")}>
              {m.cadence ? m.cadence.map((c, i) => (
                <div key={i} style={css("background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px;")}>
                  <div style={css("display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;")}>
                    <strong style={css("color:#7c3aed; font-size:12px;")}>{s(c.day)}</strong>
                    <span style={css("background:#ede9fe; color:#6d28d9; padding:2px 6px; border-radius:10px; font-size:10px; font-weight:800;")}>{s(c.channel)}</span>
                  </div>
                  <div style={css("font-size:12px; color:#334155; line-height:1.4;")}>{s(c.action)}</div>
                </div>
              )) : m.cadenceList ? <PbList l={m.cadenceList} /> : null}
            </div>
          </div>
          <div style={css(CARD)}>
            <H4 mb={14} text="📌 Traceable Sources & Verification Ledger" />
            {m.inconsistencies.length ? (
              <ListBox box="background:#fff1f2; border:1px solid #fecdd3; border-radius:8px; padding:14px; margin-bottom:16px;" head="⚠️ Internal Source Data Discrepancy Note:"
                headStyle="font-size:12px; font-weight:800; color:#be123c; margin-bottom:6px;" ul="margin:0 0 0 18px; padding:0; font-size:12px; color:#9f1239; line-height:1.5;">
                <Items items={m.inconsistencies} />
              </ListBox>
            ) : null}
            <div style={css("display:grid; grid-template-columns:1fr 1fr; gap:16px;")}>
              <ListBox box="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:14px;" head="✅ Verified Facts (Named Sources)"
                headStyle="font-size:12px; font-weight:800; color:#166534; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;" ul="margin:0 0 0 18px; padding:0; font-size:12px; color:#14532d; line-height:1.55;">
                {m.verified.length ? <Items items={m.verified} style="margin-bottom:4px;" /> : <li>Company registration &amp; award dates verified against public registers.</li>}
              </ListBox>
              <ListBox box="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:14px;" head="🔍 Strategic Inferences (Hypotheses)"
                headStyle="font-size:12px; font-weight:800; color:#475569; margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;" ul="margin:0 0 0 18px; padding:0; font-size:12px; color:#334155; line-height:1.55;">
                {m.inferences.length ? <Items items={m.inferences} style="margin-bottom:4px;" /> : <li>Capacity constraints inferred from win volume.</li>}
              </ListBox>
            </div>
            {m.links.length ? (
              <div style={css("margin-top:14px; padding-top:12px; border-top:1px dashed #e2e8f0; display:flex; gap:12px; flex-wrap:wrap; align-items:center;")}>
                <span style={css("font-size:11px; font-weight:700; color:#64748b;")}>🔗 Linked Verification Sources:</span>
                {m.links.map((l, i) => <a key={i} href={s(l.url)} {...blank} style={css("font-size:11.5px; color:#2563eb; text-decoration:underline; font-weight:600;")}>{s(l.title)}</a>)}
              </div>
            ) : null}
          </div>
        </Stack>
      </div>
    </>
  );
}
