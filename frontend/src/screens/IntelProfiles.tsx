// Buyer and Supplier profiles: the supplier profile panel (#supplierDetailPanel) and the lists in the buyer drawer. Each
// draws exactly the markup of the matching *Html() function in js/app/41-profile-page.js (supplierPanelHtml, grantsHtml,
// buyerOppsHtml, buyerTopSuppliersHtml, buyerSectorsHtml, buyerRenewalsHtml, buyerHistoryHtml) from the same plain model.
// Clicks are handled by the old code: one listener on the page reads data-sd-action, data-authority-name,
// data-supplier-name and data-open-notice.
import { Fragment, type ReactNode } from "react";
import { css } from "../format";
import { keepOut } from "./foreign";
import { WatchButton, type Watch } from "./Intelligence";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));
const BLANK = { target: "_blank", rel: "noopener noreferrer" } as const;

// ── Shared pieces ──

export type ContactItem =
  | { t: "pending"; id: string }
  | { t: "muted"; text: string; title: string }
  | { t: "search"; href: string }
  | { t: "a"; href: string; text: string; more: string[]; site: boolean; blank: boolean };

/** contactItemHtml() */
export function ContactItemView({ it, underline = false }: { it: ContactItem; underline?: boolean }) {
  if (it.t === "pending") return <button type="button" className="fai-link" data-find-contacts={s(it.id)} title="Looks the company up on Companies House and its own website. Runs only when you ask.">Find contact details</button>;
  if (it.t === "muted") return <span style={css("color:var(--muted,#94a3b8); font-weight:normal;")} title={s(it.title)}>{s(it.text)}</span>;
  if (it.t === "search") return <a href={s(it.href)} {...BLANK} style={css("color:var(--primary, #2563eb); font-size:11px; text-decoration:underline;")} title="Not found automatically: search for it">🔍 Find Website ↗</a>;
  return (
    <>
      <a href={s(it.href)} {...(it.blank ? BLANK : {})} style={css(`color:var(--primary, #2563eb); font-weight:700;${underline ? " text-decoration:underline;" : ""}`)}>{s(it.text)}</a>
      {it.more.length ? <>{" "}<span style={css("color:var(--muted,#94a3b8); font-size:10px;")} title={it.more.join(", ")}>{`+${it.more.length}`}</span></> : null}
      {it.site ? <>{" "}<span style={css("color:var(--muted,#94a3b8); font-size:10px; font-weight:600;")} title="Found on the company's own website">· from website</span></> : null}
    </>
  );
}

type Charity = { number: string; url: string; income: string | null; yearEnd: string; site: { href: string; text: string } | null;
  email: string; phone: string; about: string } | null;

/** charityHtml() */
export function CharityLine({ m }: { m: Charity }) {
  if (!m) return null;
  const parts: ReactNode[] = [];
  if (m.site) parts.push(<a href={s(m.site.href)} {...BLANK}>{s(m.site.text)}</a>);
  if (m.email) parts.push(s(m.email));
  if (m.phone) parts.push(s(m.phone));
  return (
    <div className="charity-line" style={css("font-size:11.5px; color:var(--muted,#475569); margin-top:6px;")}>
      {"🎗️ "}<strong>Registered charity</strong>{" "}
      {m.url ? <a href={s(m.url)} {...BLANK} style={css("color:var(--primary,#2563eb); font-weight:700; text-decoration:underline;")}>{`#${s(m.number)} ↗`}</a> : `#${s(m.number)}`}
      {m.income != null ? <>{" · latest income "}<strong>{s(m.income)}</strong>{m.yearEnd ? ` (year to ${s(m.yearEnd)})` : ""}</> : null}
      {parts.length ? <div>{"Contact on the register: "}{parts.map((p, i) => <Fragment key={i}>{i ? " · " : ""}{p}</Fragment>)}</div> : null}
      {m.about ? <div style={css("margin-top:4px;")}>{s(m.about)}</div> : null}
    </div>
  );
}

type Grants = { mode: string; headline: string; top: string; more: string;
  rows: { funder: string; supplier: string; url: string; title: string; value: string; programme: string; when: string; status: string }[] } | null;

/** grantsHtml(): a supplier's grants, or a funder's grants on the buyer drawer */
export function GrantsPanel({ m }: { m: Grants }) {
  if (!m) return null;
  return (
    <div className="grants-panel" style={css("background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px; margin-top:20px;")}>
      <h4 style={css("margin:0 0 4px; font-size:14px; font-weight:700;")}>{"🔬 Grant funding "}<span style={css("font-weight:600; color:var(--muted,#64748b);")}>{s(m.headline)}</span></h4>
      <div style={css("font-size:11px; color:var(--muted,#64748b);")}>{`Innovate UK grants from UKRI Gateway to Research. Grants are not contracts and are not counted in the contract totals${m.mode === "supplier" ? " or the date filter" : ""}.`}</div>
      {m.top ? <div style={css("font-size:11.5px; margin:8px 0 4px;")}><strong>Largest recipients:</strong>{` ${s(m.top)}`}</div> : null}
      {m.rows.map((x, i) => (
        <div key={i} style={css("padding:10px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;")}>
          <div style={css("display:flex; justify-content:space-between; gap:12px; align-items:flex-start;")}>
            <div style={css("font-weight:700; line-height:1.3;")}>{x.url ? <a href={s(x.url)} {...BLANK}>{`${s(x.title)} ↗`}</a> : s(x.title)}</div>
            <div style={css("font-weight:800; color:#059669; white-space:nowrap;")}>{s(x.value)}</div>
          </div>
          <div style={css("color:var(--muted,#64748b); margin-top:3px; display:flex; gap:10px; flex-wrap:wrap;")}>
            <span>{m.mode === "supplier"
              ? <a href="#" data-authority-name={s(x.funder)} title={`Open the buyer profile for ${s(x.funder)}`}>{s(x.funder)}</a>
              : <strong>{s(x.supplier)}</strong>}</span>
            <span>{s(x.programme)}</span><span>{s(x.when)}</span>{x.status ? <span>{s(x.status)}</span> : null}
          </div>
        </div>
      ))}
      {m.more ? <div style={css("font-size:11px; color:var(--muted,#64748b); margin-top:8px;")}>{s(m.more)}</div> : null}
    </div>
  );
}

type Notice = { url: string; title: string; summary: boolean } | null;
/** supplierNoticeHtml() */
export function NoticeLink({ n }: { n: Notice }) {
  if (!n) return null;
  const style = n.summary
    ? "color: #2563eb; font-weight: 700; font-size: 11px; text-decoration: underline; cursor: pointer;"
    : "font-size: 11px; color: var(--primary, #2563eb); font-weight: 700; text-decoration: underline; cursor: pointer;";
  return <a href={s(n.url)} data-open-notice={s(n.title)} {...BLANK} style={css(style)}>{n.summary ? "View Official Award Notice ↗" : "View Notice ↗"}</a>;
}

// ── Supplier profile panel ──

const BTN = "display:inline-flex; align-items:center; gap:7px; padding:9px 18px; color:#fff; border:none; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer; transition:all 0.18s ease; white-space:nowrap;";
const SMALL_NOTE = css("opacity:.75;font-weight:500");
const MUTED_LABEL = "var(--muted, #64748b)";
const TEXT = "var(--text, #0f172a)";
const BOX = css("background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px;");
const H4 = css("margin:0 0 12px; font-size:14px; font-weight:700; color:var(--text, #0f172a);");

function Badge({ title, colors, children }: { title: string; colors: string; children: ReactNode }) {
  return <div title={title} style={css(`font-size:10px; color:${colors}; padding:1px 5px; border-radius:4px; font-weight:700; margin-top:3px; display:inline-block;`)}>{children}</div>;
}

function Kpi({ label, value, note, cls = "", style, labelColor = MUTED_LABEL, color = TEXT, noteColor = MUTED_LABEL, noteBold = false }:
  { label: string; value: string; note: string; cls?: string; style?: string; labelColor?: string; color?: string; noteColor?: string; noteBold?: boolean }) {
  return (
    <div className={"supplier-kpi-card" + (cls ? " " + cls : "")} style={style ? css(style) : undefined}>
      <div style={css(`font-size:11px; font-weight:700; text-transform:uppercase; color:${labelColor}; letter-spacing:0.05em;`)}>{label}</div>
      <div style={css(`font-size:24px; font-weight:800; color:${color}; margin-top:4px;`)}>{s(value)}</div>
      <div style={css(`font-size:11px; color:${noteColor}; margin-top:2px;${noteBold ? " font-weight:600;" : ""}`)}>{s(note)}</div>
    </div>
  );
}

function Action({ act, id, sid, title, style, children }: { act: string; id: string; sid: string; title: string; style: string; children: ReactNode }) {
  return <button type="button" id={id} className={`sd-action sd-action--${act}`} data-sd-action={act} data-supplier-id={sid} title={title} style={css(style)}>{children}</button>;
}

const BADGE_AMBER = "#92400e; background:#fffbeb; border:1px solid #fde68a";
const BADGE_BLUE = "#1e40af; background:#eff6ff; border:1px solid #bfdbfe";

export function SupplierPanel(m: any) {
  const k = m.kpi;
  const c = m.contacts;
  return (
    <>
      {m.alsoAs.length ? <div className="supplier-also-as" style={css("font-size:12px; color:var(--muted,#64748b); padding:8px 12px 0;")}>{`Also published as: ${m.alsoAs.join(" · ")}`}</div> : null}
      <div style={css("background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:12px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.04); margin-bottom:20px;")}>
        <div style={css("display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap;")}>
          <div>
            <div style={css("display:flex; align-items:center; gap:8px; flex-wrap:wrap;")}>
              <h2 style={css("margin:0; font-size:1.35rem; font-weight:800; color:var(--text, #0f172a);")}>{s(m.name)}{m.watch ? <>{" "}<WatchButton w={m.watch as Watch} /></> : null}</h2>
              {m.sme === "sme" ? <span className="badge-sme" title="🌱 Small & Medium Enterprise (SME): Business verified with <250 employees and turnover ≤ €50M.">🌱 SME Verified</span>
                : m.sme === "unclassified" ? <span className="badge-unclassified" style={css("background:#f1f5f9;color:#64748b;border:1px solid #cbd5e1;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;")} title="❓ Unclassified: Size criteria pending verification against Companies House">❓ Size Unclassified</span>
                  : <span className="badge-non-sme" title="🏢 Non-SME Enterprise: Large corporation with ≥250 employees or turnover > €50M.">🏢 Non-SME Enterprise</span>}
              {m.vcse ? <span className="badge-vcse" title="🤝 Voluntary, Community & Social Enterprise (VCSE): Non-profit organisation, registered charity, or social enterprise.">🤝 VCSE Sector</span> : null}
              {m.dateRange
                ? <span style={css("background:#eff6ff; color:#1e40af; border:1px solid #bfdbfe; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:700;")}>{`📅 Date Filter: ${s(m.dateRange.label)} (showing awards signed since ${s(m.dateRange.since)})`}</span>
                : <span style={css("background:var(--surface-2,#f1f5f9); color:var(--muted,#64748b); border:1px solid var(--border,#cbd5e1); padding:2px 8px; border-radius:6px; font-size:11px; font-weight:600;")}>📅 Date Filter: All Time</span>}
            </div>
            <div style={css("font-size:12px; color:var(--muted, #64748b); margin-top:8px; display:flex; align-items:center; gap:14px; flex-wrap:wrap;")}>
              <span>{"🏢 "}<strong>Companies House:</strong>{" "}{m.ch
                ? (m.ch.url ? <a href={s(m.ch.url)} {...BLANK} style={css("color:var(--primary, #2563eb); font-weight:700; text-decoration:underline;")}>{`#${s(m.ch.number)} ↗`}</a> : `#${s(m.ch.number)}`)
                : <span style={css("color:var(--muted,#94a3b8);")}>Not available</span>}</span>
              <span>{"📍 "}<strong>Region:</strong>{` ${s(m.region)}`}</span>
              <span>{"📧 "}<strong>Email:</strong>{" "}<ContactItemView it={c.email} /></span>
              <span>{"📞 "}<strong>Phone:</strong>{" "}<ContactItemView it={c.phone} /></span>
              <span>{"🌐 "}<strong>Website:</strong>{" "}<ContactItemView it={c.website} /></span>
              <span>{"💼 "}<strong>LinkedIn:</strong>{" "}<a href={s(c.linkedinUrl)} {...BLANK} style={css("color:#0a66c2; font-weight:700; text-decoration:underline;")}>{`${c.linkedinExact ? "Company page" : "Search Company"} ↗`}</a></span>
            </div>
            {m.address ? <div style={css("font-size:11.5px; color:var(--muted, #475569); margin-top:6px;")}>{"🏠 "}<strong>Registered Address:</strong>{` ${s(m.address)}`}</div> : null}
            <CharityLine m={m.charity} />
          </div>
          <div className="supplier-detail-actions" style={css("display:flex; gap:8px; align-items:flex-start; flex-wrap:wrap; min-width:0; max-width:100%;")}>
            <Action act="playbook" id="btnGenerateBDPlaybook" sid={s(m.id)} title="Generate strategic Business Development Playbook (uses 3 credits)"
              style={BTN + " background:linear-gradient(135deg,#7c3aed,#9333ea); box-shadow:0 2px 8px rgba(147,51,234,0.35);"}>
              {" ✨ Generate BD Playbook "}<small style={SMALL_NOTE}>· 3 credits</small>
            </Action>
            <Action act="summary" id="btnSupplierSummary" sid={s(m.id)} title="Extract structured executive summary and key contract insights (uses 1 credit)"
              style={BTN + " background:linear-gradient(135deg,#4f46e5,#6366f1); box-shadow:0 2px 8px rgba(99,102,241,0.35);"}>
              {" ⚡ AI Summary "}<small style={SMALL_NOTE}>· 1 credit</small>
            </Action>
            <Action act="download" id="btnDownloadSupplierDocx" sid={s(m.id)} title="Download complete supplier intelligence report as Word document"
              style={BTN + " background:linear-gradient(135deg,#1e3a8a,#2563eb); box-shadow:0 2px 8px rgba(37,99,235,0.3);"}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
              {" Download Report (.docx) "}<small style={SMALL_NOTE}>· no credits</small>
            </Action>
            <Action act="invite" id="btnInviteSubcontractors" sid={s(m.id)} title="Show suppliers that have won similar work, registered and not registered, and draft an invitation to take part as a subcontractor"
              style={BTN + " background:linear-gradient(135deg,#047857,#059669); box-shadow:0 2px 8px rgba(5,150,105,0.35);"}>
              {" 🤝 Invite subcontractors "}
            </Action>
          </div>
        </div>
        {m.nonComp ? (
          <div style={css("margin-top:12px; padding:10px 14px; background:#fffbe8; border:1px solid #fde68a; border-radius:8px; font-size:12px; color:#92400e; display:flex; align-items:center; gap:8px;")}>
            <span style={css("font-size:16px;")}>⚠️</span>
            <div><strong>Non-Competitive Win Intelligence:</strong>{" This supplier has won "}<strong>{s(m.nonComp.count)}</strong>{" of "}<strong>{s(m.nonComp.known)}</strong>
              {` contracts with a stated route without open competition (${s(m.nonComp.ratio)}%).${m.nonComp.unknown ? ` ${s(m.nonComp.unknown)} more do not state a route.` : ""}`}</div>
          </div>
        ) : null}
        <div ref={keepOut} id="supplierGroupBox" data-supplier-id={s(m.id)} />
      </div>

      <div style={css("display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:14px; margin-bottom:24px;")}>
        <Kpi label="Contracts won" value={k.won} note={`Not counting framework places · ${s(k.valued)} have a value of their own`} />
        <Kpi label="Value won" value={k.value} note={`Sum of those ${s(k.valued)} contracts. A call-off that carries its framework's value is left out`} cls="supplier-kpi-card--accent" color="#059669" />
        <Kpi label="Average contract value" value={k.avg} note={`Average of the ${s(k.valued)} contracts with a value`} />
        {k.fw ? <Kpi label="Framework places" value={k.fw.places} note={`Largest ceiling ${s(k.fw.ceiling)}, shared with the other suppliers on it. Not added to value won`}
          style="background:#f8fafc; border:1px solid #bfdbfe;" labelColor="#1e40af" color="#1d4ed8" noteColor="#3b82f6" noteBold /> : null}
        <Kpi label="Won without open competition" value={k.ratio} note={k.routes} cls={k.nonComp ? "supplier-kpi-card--warning" : ""} color={k.nonComp ? "#b45309" : TEXT} />
      </div>

      <div style={css("display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:20px; margin-bottom:24px;")}>
        <div style={BOX}>
          <h4 style={H4}>🏛️ Incumbent Authorities Won From</h4>
          {m.authorities.length ? m.authorities.map((a: any, i: number) => (
            <div key={i} style={css("padding:10px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;")}>
              <div style={css("display:flex; justify-content:space-between; align-items:flex-start; gap:8px;")}>
                <div style={css("font-weight:700; font-size:12.5px;")}>{"🏛️ "}<a className="sd-auth-link" href={s(a.href)} data-authority-name={s(a.name)} title={`Open Buyer Profile for ${s(a.name)}`} style={css("color:var(--text, #0f172a); text-decoration:none;")}>{`${s(a.name)} `}<span style={css("font-size:10px; opacity:.7;")}>↗</span></a></div>
                <div style={css("text-align:right; flex-shrink:0;")}>
                  <span style={css("font-weight:800; color:var(--primary, #2563eb);")}>{`${s(a.count)} won`}</span>
                  <span style={css("color:#059669; font-weight:700; font-size:11.5px; margin-left:6px;")}>{`(${s(a.value)})`}</span>
                </div>
              </div>
              <div style={css("font-size:11px; color:var(--muted, #64748b); margin-top:3px; display:flex; gap:10px; flex-wrap:wrap;")}>
                <span>{"Avg contract size: "}<strong>{s(a.avg)}</strong></span>
              </div>
            </div>
          )) : <div style={css("font-size:12px; color:var(--muted, #64748b);")}>No authority stats available</div>}
        </div>

        <div style={BOX}>
          <h4 style={H4}>🏷️ Primary Sectors &amp; CPV Codes</h4>
          {m.cpv.length ? m.cpv.map((x: any, i: number) => (
            <div key={i} style={css("display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;")}>
              <div>
                <span style={css("font-weight:700; color:var(--text, #0f172a); font-family:monospace;")}>{`[${s(x.code)}]`}</span>
                <span style={css("color:var(--muted, #64748b); margin-left:4px;")}>{s(x.desc)}</span>
              </div>
              <span style={css("font-weight:700; color:var(--text, #0f172a);")}>{s(x.awards)}</span>
            </div>
          )) : <div style={css("font-size:12px; color:var(--muted, #64748b);")}>No CPV stats available</div>}
        </div>
      </div>

      <div style={css("background:var(--surface,#ffffff); border:1px solid var(--border,#e2e8f0); border-radius:10px; padding:16px; overflow:hidden;")}>
        <h4 style={css("margin:0 0 14px; font-size:14px; font-weight:700; color:var(--text, #0f172a);")}>{`📜 Individual Contract Award Notices History (${m.awards.length})`}</h4>
        <div style={css("overflow-x:auto;")}>
          <table style={css("width:100%; border-collapse:collapse; text-align:left;")}>
            <thead>
              <tr style={css("border-bottom:2px solid var(--border,#e2e8f0); font-size:11px; text-transform:uppercase; color:var(--muted, #64748b); letter-spacing:0.05em;")}>
                <th style={css("padding:10px 12px;")}>Tender Title &amp; Details</th>
                <th style={css("padding:10px 12px;")}>Value</th>
                <th style={css("padding:10px 12px;")}>Date Signed</th>
                <th style={css("padding:10px 12px;")}>Procurement Route</th>
              </tr>
            </thead>
            <tbody>
              {m.awards.length ? m.awards.map((a: any, i: number) => <AwardRow key={i} a={a} sid={s(m.id)} />)
                : <tr><td colSpan={4} style={css("padding:16px; text-align:center; color:var(--muted);")}>No contract award notices recorded for this date filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <GrantsPanel m={m.grants} />
    </>
  );
}

function AwardRow({ a, sid }: { a: any; sid: string }) {
  const r = a.route;
  return (
    <tr style={css("border-bottom:1px solid var(--border,#e2e8f0); font-size:12px;")}>
      <td style={css("padding:12px;")}>
        <div style={css("font-weight:700; color:var(--text, #0f172a); font-size:13px; line-height:1.3;")}>{s(a.title)}</div>
        <div style={css("font-size:11px; color:var(--muted, #64748b); margin-top:4px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;")}>
          <span>{"🏛️ "}<strong>{s(a.authority)}</strong></span>
          <span>·</span>
          <span>{"📍 Source: "}<strong>{s(a.source)}</strong></span>
          {a.noticeType ? <span style={css("margin-left:8px; background:var(--surface-2,#f1f5f9); padding:1px 5px; border-radius:4px; border:1px solid var(--border,#cbd5e1); font-size:10px;")}>{`📋 ${s(a.noticeType)}`}</span> : null}
        </div>
        <div style={css("font-size:11px; color:var(--muted, #475569); margin-top:4px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;")}>
          {a.cpv ? <span style={css("margin-right:8px;")}>{"🏷️ "}<strong>{`CPV ${s(a.cpv.code)}`}</strong>{` ${s(a.cpv.desc)}`}</span> : null}
          {a.duration ? <span>{"⏱️ "}<strong>Duration:</strong>{` ${s(a.duration)}`}</span> : null}
        </div>
      </td>
      <td style={css("padding:12px; font-weight:800; color:#059669; font-size:13px; white-space:nowrap; vertical-align:top;")}>
        {a.ceilingCopy
          ? <><span style={css("color:var(--muted, #64748b); font-weight:700;")}>Not published</span><Badge title={s(a.note)} colors={BADGE_AMBER}>Shared value, not counted</Badge></>
          : ` ${s(a.value)} `}
        {a.overCeiling ? <Badge title={s(a.note)} colors={BADGE_AMBER}>Not counted: too large to trust</Badge> : null}
        {a.framework ? <Badge title={s(a.note)} colors={BADGE_BLUE}>🏛️ Framework Ceiling (Shared)</Badge> : null}
      </td>
      <td style={css("padding:12px; white-space:nowrap; color:var(--muted, #64748b); vertical-align:top; font-weight:600;")}>{` ${s(a.date)} `}</td>
      <td style={css("padding:12px; vertical-align:top;")}>
        {r.kind === "unknown" ? <span className="badge-proc-open" style={css("opacity:.75")}>{s(r.label)}</span>
          : r.kind === "open" ? <span className="badge-proc-open">{s(r.label)}</span> : <span className="badge-proc-direct">{`⚠️ ${s(r.label)}`}</span>}
        {a.notice ? <div style={css("margin-top:6px;")}><NoticeLink n={a.notice} /></div> : null}
        <button type="button" className="sd-action" data-sd-action="playbook" data-supplier-id={sid} data-award-id={s(a.id)} title="Generate BD Playbook for this specific contract win"
          style={css("margin-top:6px; display:inline-flex; align-items:center; gap:5px; padding:4px 10px; background:linear-gradient(135deg,#7c3aed,#9333ea); color:#fff; border:none; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;")}>
          {" ✨ BD Playbook "}
        </button>
      </td>
    </tr>
  );
}

// ── Buyer drawer lists ──

const BD_EMPTY = css("font-size:11px; color:var(--muted);");
const BD_CARD = "background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:6px; padding:8px 10px; font-size:11px; display:flex; justify-content:space-between;";
const SMALL_MUTED = css("font-size:10px; color:var(--muted);");

export function BuyerOpps({ rows }: { rows: any[] }) {
  if (!rows.length) return <div style={BD_EMPTY}>No open tenders from this buyer found in TenderFlow right now. Run a tender search to surface more.</div>;
  return (
    <>
      {rows.map((o, i) => (
        <div key={i} style={css(BD_CARD + " align-items:center; gap:10px;")}>
          <div style={css("min-width:0;")}>
            <a href={s(o.href)} data-opp-idx={s(o.idx)} title="Open this tender in TenderFlow" style={css("font-weight:700; color:var(--primary,#2563eb); text-decoration:none;")}>{s(o.title)}</a>
            <div style={SMALL_MUTED}>{`${s(o.source)}${o.value ? ` · ${s(o.value)}` : ""}`}</div>
          </div>
          <div style={css("text-align:right; flex-shrink:0;")}>
            <div style={css(`font-size:10px; font-weight:700; color:${o.color};`)}>{s(o.deadline)}</div>
            {o.notice ? <a href={s(o.notice)} {...BLANK} style={SMALL_MUTED}>Source notice ↗</a> : null}
          </div>
        </div>
      ))}
    </>
  );
}

export function BuyerTopSuppliers({ rows }: { rows: any[] }) {
  if (!rows.length) return <tr><td colSpan={3} style={css("padding:10px; text-align:center; color:var(--muted);")}>No supplier details recorded yet.</td></tr>;
  return (
    <>
      {rows.map((r, i) => (
        <tr key={i} style={css("border-bottom:1px solid var(--border,#e2e8f0);")}>
          <td style={css("padding:6px 10px; font-weight:600;")}>
            <a className="bd-sup-link" href={s(r.href)} data-supplier-name={s(r.name)} title={`Open Supplier Profile for ${s(r.name)}`} style={css("color:var(--text); text-decoration:none;")}>{`${s(r.name)} `}<span style={css("font-size:10px; opacity:.7;")}>↗</span></a>
          </td>
          <td style={css("padding:6px 10px; text-align:center; color:var(--muted);")}>{s(r.won)}</td>
          <td style={css("padding:6px 10px; text-align:right; font-weight:700; color:var(--primary);")}>
            {r.spend.ceiling ? <span style={css("font-weight:400; color:var(--muted); font-size:11px;")} title="Shared framework ceiling — not this supplier's own spend">{s(r.spend.text)}</span> : s(r.spend.text)}
          </td>
        </tr>
      ))}
    </>
  );
}

export function BuyerSectors({ rows }: { rows: any[] }) {
  if (!rows.length) return <div style={BD_EMPTY}>No CPV sector data available.</div>;
  return (
    <>
      {rows.map((c, i) => (
        <div key={i} style={css("display:flex; flex-direction:column; gap:2px; font-size:11px;")}>
          <div style={css("display:flex; justify-content:space-between; font-weight:600;")}>
            <span>{s(c.label)}</span>
            <span style={css("color:var(--muted);")}>{s(c.count)}</span>
          </div>
          <div style={css("background:var(--surface-2,#f1f5f9); height:5px; border-radius:3px; overflow:hidden;")}>
            <div style={css(`background:var(--primary,#2563eb); width:${c.pct}%; height:100%; border-radius:3px;`)} />
          </div>
        </div>
      ))}
    </>
  );
}

export function BuyerRenewals({ rows }: { rows: any[] }) {
  if (!rows.length) return <div style={BD_EMPTY}>No upcoming contract expirations tracked.</div>;
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} style={css(BD_CARD + " align-items:center;")}>
          <div>
            <div style={css("font-weight:700; color:var(--text);")}>{r.url
              ? <a href={s(r.url)} {...BLANK} title="View the original contract notice" style={css("color:var(--primary,#2563eb); text-decoration:none;")}>{`${s(r.title)} ↗`}</a> : s(r.title)}</div>
            <div style={SMALL_MUTED}>{"Incumbent: "}<strong>{s(r.supplier)}</strong></div>
          </div>
          <div style={css("text-align:right;")}>
            <div style={css("font-weight:700; color:var(--primary);")}>{s(r.value)}</div>
            <div style={css("font-size:10px; color:#d97706; font-weight:700;")}>{s(r.ends)}</div>
          </div>
        </div>
      ))}
    </>
  );
}

export function BuyerHistory({ rows }: { rows: any[] }) {
  if (!rows.length) return <div style={BD_EMPTY}>No past contracts recorded for this buyer yet.</div>;
  return (
    <>
      {rows.map((h, i) => (
        <div key={i} style={css(BD_CARD + " gap:10px;")}>
          <div><div style={css("font-weight:700; color:var(--text);")}>{h.url
            ? <a href={s(h.url)} {...BLANK} style={css("color:var(--primary,#2563eb); text-decoration:none;")}>{`${s(h.title)} ↗`}</a> : s(h.title)}</div>
          <div style={SMALL_MUTED}>{s(h.line)}</div></div>
          <div style={css("font-weight:700; color:var(--primary); white-space:nowrap;")}>{s(h.value)}</div>
        </div>
      ))}
    </>
  );
}

/** The grants panel drawn on its own (the buyer drawer's slot); draw() needs a component that takes the model as props */
export function GrantsSlot(m: any) {
  return <GrantsPanel m={m && m.headline ? m : null} />;
}
