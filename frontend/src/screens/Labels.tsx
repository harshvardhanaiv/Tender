// Small parts of finished screens that the old code still drew itself (Phase 3 step 10): the My Profile Save button's
// label, the turning icon of the GPS buttons and Sync more awards, the Supplier intelligence expand icon, and the admin
// user table. Each draws exactly the markup of its old view: profileSaveLabelHtml(), busyIconHtml(), expandIconHtml() and
// adminUsersHtml() in web/js/app/40-profile-settings.js. The old code keeps the buttons' states,
// classes and clicks.

import { Fragment } from "react";

const s = (v: unknown) => (v == null ? "" : String(v));
const SVG = { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export function ProfileSaveLabel({ kind }: { kind: string }) {
  if (kind === "saving") {
    return (
      <><svg className="spin-icon" {...SVG} strokeWidth="2.5"><circle cx="12" cy="12" r="10" strokeOpacity="0.25" stroke="currentColor" strokeWidth="3"></circle>
        <path d="M12 2 a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3"></path></svg>{" Saving..."}</>
    );
  }
  if (kind === "saved") return <><svg {...SVG} strokeWidth="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>{" Profile Saved"}</>;
  return (
    <><svg {...SVG} strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>{" Save changes"}</>
  );
}

export function BusyIcon({ busy, rest }: { busy: boolean; rest?: string }) {
  return busy ? <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span> : <>{s(rest)}</>;
}

export function ExpandIcon({ expanded }: { expanded: boolean }) {
  const paths = expanded ? ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M10 14l-7 7"] : ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"];
  return <svg {...SVG} strokeWidth="2.2">{paths.map((d) => <path key={d} d={d}></path>)}</svg>;
}

type AdminRow = { name: string; email: string; plan: string; balance: unknown; username: string; role: string; self: boolean };
/** The rows; the role box starts on the person's role (a fresh draw each time the list is loaded or searched) */
export function AdminUsers({ rows }: { rows: AdminRow[] }) {
  if (!rows.length) return <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: "20px" }}>No users found</td></tr>;
  return (
    <>
      {rows.map((r, i) => (
        <tr key={i}>
          <td><strong>{s(r.name)}</strong></td>
          <td>{s(r.email)}</td>
          <td><span className="plan-badge">{s(r.plan)}</span></td>
          <td>{s(r.balance) + " cr"}</td>
          <td>
            <select className="admin-role-select" data-username={s(r.username)} disabled={r.self || undefined} title={r.self ? "You cannot change your own role" : undefined}
              defaultValue={["member", "viewer", "admin"].includes(r.role) ? r.role : undefined}>
              <option value="member">Member</option><option value="viewer">Viewer</option><option value="admin">Admin</option>
            </select>
          </td>
          <td><button className="btn-adjust-credits" data-username={s(r.username)}>+/- Credits</button></td>
        </tr>
      ))}
    </>
  );
}

// ── Phase 3 step 12: pipelineUndoHtml() (06-pipeline-tracking.js), bidLabelHtml() (28-bid-modal.js),
// pipelineExpandIconHtml() (22-search-controls.js) and langFlagHtml() (44-shell-language.js) ──

/** The "Removed … from your pipeline" notice; showPipelineUndo() wires Undo after each draw (drawn afresh). */
export function PipelineUndo({ title }: { title: string }) {
  return (
    <>
      <span>Removed{title ? <>{" "}<strong>{s(title)}</strong></> : null} from your pipeline</span>
      <button type="button" className="pipeline-undo-toast__btn">Undo</button>
    </>
  );
}

/** The inside of the bid footer's Pause/Resume and Stop buttons */
export function BidLabel({ kind }: { kind: "pause" | "resume" | "stop" }) {
  if (kind === "stop") return <><span className="stop-sq">⏹</span> Stop Generation</>;
  return <><span className="pause-icon">{kind === "resume" ? "▶" : "⏸"}</span> {kind === "resume" ? "Resume" : "Pause"}</>;
}

/** The pipeline's full-screen button icon: pipelineExpandIconHtml() in 22-search-controls.js */
export function PipelineExpandIcon({ expanded }: { expanded: boolean }) {
  const d = expanded ? ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M3 21l7-7"] : ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"];
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      {d.map((p) => <path key={p} d={p}></path>)}
    </svg>
  );
}

/** The flag beside the language picker (inline SVG: Windows shows flag emoji as letters) */
export function LangFlag({ lang }: { lang: string }) {
  if (lang === "fr") {
    return (
      <svg viewBox="0 0 3 2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect width="1" height="2" fill="#0055A4" /><rect width="1" height="2" x="1" fill="#FFFFFF" /><rect width="1" height="2" x="2" fill="#EF4135" />
      </svg>
    );
  }
  if (lang === "nl") {
    return (
      <svg viewBox="0 0 3 2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect width="3" height="2" fill="#21468B" /><rect width="3" height="1.333" fill="#FFFFFF" /><rect width="3" height="0.667" fill="#AE1C28" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 60 30" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="60" height="30" fill="#00247D" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#CF142B" strokeWidth="2" />
      <path d="M30,0 V30 M0,15 H60" stroke="#FFFFFF" strokeWidth="10" />
      <path d="M30,0 V30 M0,15 H60" stroke="#CF142B" strokeWidth="6" />
    </svg>
  );
}

// ── Phase 3 step 12, last pieces: GettingStarted = viewHtml() in web/getting-started.js, TourText = tourTextHtml()
// (49-tender-workspace.js), PillCount = pillCountHtml() (19-pipeline-dashboard.js), SummaryStale = summaryStaleHtml()
// (24-clarifications.js), FileChips = fileChipsHtml() (23-analysis-summary.js), BidPrices = bidPricesHtml() (31-bid-checks.js) ──

type GsStep = { key: string; title: string; hint: string; done: boolean };
/** The "Get started" card on Tender search; getting-started.js wires × and the steps after each draw (drawn afresh) */
export function GettingStarted({ n, total, pct, steps }: { n: number; total: number; pct: number; steps: GsStep[] }) {
  return (
    <>
      <div className="gs__top">
        <b>Get started</b><span>{`${n} of ${total} done`}</span>
        <div className="gs__bar"><i style={{ width: `${pct}%` }}></i></div>
        <button type="button" className="gs__x" aria-label="Hide getting started" title="Hide">×</button>
      </div>
      <div className="gs__list">
        {steps.map((st) => (
          <button key={st.key} type="button" className={"gs__step" + (st.done ? " is-done" : "")} data-step={s(st.key)} disabled={st.done}>
            <span className="gs__tick">{st.done ? "✓" : ""}</span><span><b>{s(st.title)}</b><small>{s(st.hint)}</small></span>
          </button>
        ))}
      </div>
    </>
  );
}

/** A walkthrough tour step's text */
export function TourText({ parts }: { parts: { text: string; tag: string }[] }) {
  return <>{parts.map((p, i) => (p.tag === "em" ? <em key={i}>{s(p.text)}</em> : p.tag === "strong" ? <strong key={i}>{s(p.text)}</strong> : s(p.text)))}</>;
}

/** The inside of a pipeline filter pill */
export function PillCount({ label, count }: { label: string; count: string }) {
  return <>{s(label)} <span className="pill__count">{s(count)}</span></>;
}

/** The note above a Summary made for another company; markSummaryCompany() wires the button (drawn afresh) */
export function SummaryStale({ other, now, cost }: { other: string; now: string; cost: string }) {
  return (
    <>
      This Summary was made for <strong>{s(other)}</strong>. This tender is now bid as <strong>{s(now)}</strong>, so nothing below is for {s(now)}.{" "}
      <button type="button" className="btn btn--small btn--summary" data-summary-rerun="">{`Run Summary for ${s(now)}${cost ? ` (${s(cost)})` : ""}`}</button>
    </>
  );
}

/** The files added to the workspace's upload box; renderUploadedFiles() wires each × (drawn afresh) */
export function FileChips({ names }: { names: string[] }) {
  return (
    <>
      {names.map((name, i) => (
        <div key={i} className="file-chip">
          {s(name)} <span className="remove-file" data-index={String(i)} style={{ marginLeft: "6px", cursor: "pointer", fontWeight: "bold", color: "#b91c1c" }}>×</span>
        </div>
      ))}
    </>
  );
}

type PriceRow = { label: string; aria: string; qty: string; key: string; value: string };
/** The bid's "Your prices" card; the boxes start on the saved prices, applyBidPrices() reads them (drawn afresh) */
export function BidPrices({ blocks, text }: { blocks: { sheet: string; rows: PriceRow[] }[]; text: string }) {
  return (
    <>
      <div style={{ fontWeight: 700 }}>Your prices</div>
      <div className="bid-step-meta">The buyer's price schedule is in this draft with every unit price left for you. Type your prices, or paste lines such as "Laptop 14in: 650", then put them in the draft. TenderFlow never makes up a price. Free, and kept for this bid.</div>
      {blocks.map((b, bi) => (
        <Fragment key={bi}>
          <div className="bid-step-meta" style={{ marginTop: "8px", fontWeight: 600 }}>{s(b.sheet)}</div>
          <div className="bid-tblwrap">
            <table className="bid-plan bid-prices">
              <thead><tr><th>Line item</th><th>Qty</th><th>Your unit price (GBP)</th></tr></thead>
              <tbody>
                {b.rows.map((r) => (
                  <tr key={r.key}>
                    <td>{s(r.label)}</td><td className="n">{s(r.qty)}</td>
                    <td><input type="text" inputMode="decimal" className="bid-price-in" data-k={s(r.key)} defaultValue={s(r.value)} placeholder="0.00" aria-label={`Unit price for ${s(r.aria)}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fragment>
      ))}
      <textarea id="bidPriceText" rows={3} style={{ width: "100%", boxSizing: "border-box", marginTop: "8px", font: "inherit", fontSize: "13px" }}
        placeholder="Or paste: item name: price (one per line)" defaultValue={s(text)}></textarea>
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", marginTop: "8px" }}>
        <button type="button" id="btnApplyBidPrices" className="btn btn--small">Put prices in the draft</button>
        <span id="bidPricesStatus" className="bid-step-meta" role="status"></span>
      </div>
    </>
  );
}

// ── The workspace's extra blocks (49-tender-workspace.js enhanceView): the page makes each box and React draws its
// insides. NoticeBanner = noticeBannerInnerHtml() (31-bid-checks.js), WsFacts = wsFactsInnerHtml(), WsAsk = wsAskInnerHtml(),
// WsKpis = wsKpisInnerHtml(). The Copy button and the step ticks are handled by page-wide listeners. ──

/** "Notice, not open for bids" */
export function NoticeBanner({ compact, emails }: { compact: boolean; emails: string[] }) {
  const how = emails.length ? ` Register by emailing ${emails.map(s).join(" and ")}.` : "";
  const todo = compact ? "" : ` What to do: register for the briefing if you want to attend,${how ? "" : " by the route the notice gives,"} raise your questions there, and watch for the tender itself.`;
  return (
    <>
      <strong>Notice, not open for bids</strong>{" "}
      <p className="ws-extra__p">{`This is a pre-market notice: there are no tender documents and nothing to submit yet.${todo}${compact ? "" : how}`}</p>
    </>
  );
}

/** The Summary page's Key facts card, before a Summary is run */
export function WsFacts({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <>
      <h3 className="ws-extra__h">Key facts</h3>
      <div className="ws-facts">
        {rows.map((r, i) => <div key={i} className="ws-fact"><span className="ws-fact__k">{s(r.label)}</span><span className="ws-fact__v">{s(r.value)}</span></div>)}
      </div>
    </>
  );
}

/** "Ask the buyer": a box, or folded under the Clarifications results (the box itself is a <details> then) */
export function WsAsk({ fold, draft }: { fold: boolean; draft: string }) {
  const inner = (
    <>
      <p className="ws-extra__p">Write your question here, copy it, and send it through the buyer's portal message area. TenderFlow does not send messages to buyers.</p>{" "}
      <textarea className="ws-ask__text" rows={6} aria-label="Question for the buyer" defaultValue={s(draft)}></textarea>{" "}
      <button type="button" className="btn btn--secondary ws-ask__copy">Copy question</button> <span className="ws-ask__done" aria-live="polite"></span>
    </>
  );
  return fold ? <><summary>Write your own question to the buyer</summary><div className="ws-fold__body">{inner}</div></> : <><h3 className="ws-extra__h">Ask the buyer</h3>{inner}</>;
}

/** Deep analysis: steps found, done, left */
export function WsKpis({ total, done }: { total: number; done: number }) {
  return (
    <>
      <div className="ws-kpi"><b>{total}</b><span>steps found</span></div>{" "}
      <div className="ws-kpi"><b className="ws-kpi__done">{done}</b><span>done</span></div>
      <div className="ws-kpi"><b className="ws-kpi__left">{total - done}</b><span>left</span></div>
    </>
  );
}
