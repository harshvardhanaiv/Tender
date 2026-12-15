// Tender search: the tender details panel (#details) and the enlarged window that shows the same (#expandDetails).
// Draws exactly the markup of detailsPanelHtml() in js/app/18-results-render.js from the same model (detailsPanelModel):
// the top (detailsHeroViewHtml), the deadline-passed banner (deadlineBannerViewHtml), the fit panel (fitPanelViewHtml),
// the track panel (trackPanelViewHtml) and the notice (noticeDetailsViewHtml, or snippetDetailsViewHtml when the portal
// gave no details).
// Clicks are handled by the old code's page-wide listeners: data-open-buyer / data-open-supplier / data-find-suppliers,
// data-run-deep-fit, data-edit-deadline, and the track panel's data-track-stage / data-view-pipeline / data-untrack.
// The notes box is the old code's too (it saves what is typed): React only sets what it starts with.

import { Fragment, useRef, type ReactNode } from "react";
import { css } from "../format";
import { DaysBadge, VatNote } from "./Search";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

// ── the top ────────────────────────────────────────────────────────────────────────────────────────────────────
function Hero({ m }: { m: any }) {
  const linked = m.linked;
  return (
    <div className="td-hero">
      {m.chip ? <span className="td-hero__chip">{s(m.chip)}</span> : null}
      <h3 className="td-hero__title">{s(m.title)}</h3>
      {m.auth != null ? <div className="td-hero__auth">{s(m.auth)}</div> : null}
      {linked ? (
        <div className="td-hero__auth" style={css("font-size:12px")}>
          {linked.newer ? `⚠️ Deadline on ${s(linked.newer.label)}: ${s(linked.newer.date)} (later than this notice). ` : ""}
          {"Also listed on "}
          {(linked.items as any[]).map((l, i) => (
            <Fragment key={i}>
              {i ? ", " : ""}
              {l.url ? <a href={s(l.url)} target="_blank" rel="noopener">{s(l.label)}</a> : s(l.label)}
            </Fragment>
          ))}
          {"."}
        </div>
      ) : null}
      <div className="td-hero__cards">
        <div className="td-hero__card">
          <small>TIMING</small><b>{s(m.timing)}</b>
          {m.editDeadline
            ? <button type="button" className="td-hero__edit" data-edit-deadline="" title="Correct the deadline of this tender: the date you enter is used everywhere from now on">Change deadline</button>
            : null}
        </div>
        <div className="td-hero__card"><small>FIT</small><b>{s(m.fit)}</b></div>
      </div>
    </div>
  );
}

export function DeadlineBanner({ m }: { m: any }) {
  return (
    <div className="deadline-passed-banner" style={css("background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; color: #991b1b; padding: 10px 12px; border-radius: 8px; margin-bottom: 14px; box-shadow: 0 2px 6px rgba(239,68,68,0.06);")}>
      <div style={css("display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;")}>
        <div style={css("display: flex; align-items: center; gap: 6px; font-weight: 800; font-size: 12px; color: #b91c1c; text-transform: uppercase; letter-spacing: 0.3px;")}>
          <span style={css("font-size: 15px; line-height: 1;")}>⚠️</span>
          <span>Deadline Passed</span>
        </div>
        <span style={css("background: #ef4444; color: #fff; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px; text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap;")}>Closed</span>
      </div>
      <div style={css("font-size: 11.5px; color: #7f1d1d; line-height: 1.4;")}>
        {" Official Deadline: "}<strong>{s(m.date)}</strong>{". Submissions may no longer be accepted. "}
      </div>
    </div>
  );
}

// ── the fit panel ──────────────────────────────────────────────────────────────────────────────────────────────
function FitLeft({ m }: { m: any }) {
  if (m.left === "deep") {
    return (
      <div className={"fit-card fit-card--deep fit-card--" + s(m.deep.band)}>
        <div className="fit-card__score-block">
          <div className="fit-card__score-row">
            <span className="fit-card__num">{s(m.deep.score)}</span>
            <span className="fit-card__den">/100</span>
          </div>
          <div className="fit-card__band-label">{s(m.deep.label)}</div>
        </div>
        <div className="fit-card__info-block">
          <div className="fit-card__title">★ AI deep score</div>
          <div className="fit-card__desc">Full spec analysis · 1 credit used</div>
        </div>
      </div>
    );
  }
  if (m.left === "loading") {
    return (
      <div className="fit-card fit-card--deep fit-card--loading">
        <div className="fit-card__score-block">
          <div className="fit-card__spinner"></div>
        </div>
        <div className="fit-card__info-block">
          <div className="fit-card__title" id="fitDeepLoading">✨ Calculating AI deep score…</div>
          <div className="fit-card__desc">Using advanced LLM analysis · 1 credit</div>
        </div>
      </div>
    );
  }
  if (m.left === "closed") {
    return (
      <div className="fit-card fit-card--deep">
        <div className="fit-card__info-block">
          <div className="fit-card__title">AI deep score</div>
          <div className="fit-card__desc">Not available: this notice is closed or awarded · no credit used</div>
        </div>
      </div>
    );
  }
  return (
    <div className="fit-card fit-card--deep">
      <div className="fit-card__info-block">
        <div className="fit-card__title">AI deep score</div>
        <button type="button" className="btn btn-sm" data-run-deep-fit="1">Run AI deep score · 1 credit</button>
      </div>
    </div>
  );
}

function FitPanel({ m }: { m: any }) {
  if (m.off) {
    return (
      <div className="fit-panel fit-panel--no-profile" id="fitPanel">
        <div className="fit-panel__no-profile-msg">
          <span className="fit-panel__no-profile-icon">💡</span>
          <span><strong>Select a company profile</strong> to see how well this tender fits your business capabilities.</span>
        </div>
      </div>
    );
  }
  const good: string[] = m.good || [];
  const advisory: any[] = m.advisory || [];
  return (
    <div className="fit-panel-opt-c" id="fitPanel">
      <div className="fit-cards-row">
        <FitLeft m={m} />
        <div className="fit-cards-separator"></div>
        <div className={"fit-card fit-card--quick fit-card--" + s(m.quick.band)}>
          <div className="fit-card__score-block">
            <div className="fit-card__score-row">
              <span className="fit-card__num">{s(m.quick.score)}</span>
            </div>
            <div className="fit-card__band-label">Quick fit</div>
          </div>
          <div className="fit-card__info-block">
            <div className="fit-card__title">Keyword match</div>
            <div className="fit-card__desc">Fast estimate · no credit</div>
          </div>
        </div>
      </div>
      {m.left === "deep" && m.banner ? (
        m.banner.warning ? (
          <div className="fit-explain-banner fit-explain-banner--warning">
            <span className="fit-explain-banner__icon">⚠️</span>
            <span className="fit-explain-banner__text">{`Quick score was high because keywords matched, but the AI deep score found critical gaps — ${s(m.banner.gaps)}. The AI deep score is more reliable.`}</span>
          </div>
        ) : (
          <div className="fit-explain-banner fit-explain-banner--info">
            <span className="fit-explain-banner__icon">💡</span>
            <span className="fit-explain-banner__text">The AI deep score performs a full-specification analysis and is more reliable than the quick keyword estimate.</span>
          </div>
        )
      ) : null}
      {good.length ? (
        <div className="fit-panel__section">
          <div className="fit-panel__section-title">Strengths</div>
          <ul className="fit-panel__list">{good.map((r, i) => <li key={i} className="fit-reason fit-reason--good">{s(r)}</li>)}</ul>
        </div>
      ) : null}
      {advisory.length ? (
        <div className="fit-panel__section">
          <div className="fit-panel__section-title">Advisory</div>
          <ul className="fit-panel__list">
            {advisory.map((a, i) => (
              <Fragment key={i}>
                <li className="fit-reason fit-reason--gap">{s(a.gap)}</li>
                {a.suggestion != null ? <li className="fit-reason fit-reason--suggestion fit-reason--nested">{s(a.suggestion)}</li> : null}
              </Fragment>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

// ── the track panel ────────────────────────────────────────────────────────────────────────────────────────────
// The notes box keeps what the user typed while the panel is drawn again (a stage changed); a newly opened tender (a new
// nonce) starts it from the saved notes, as the old HTML did each time.
function Notes({ value }: { value: string }) {
  const first = useRef(value).current;
  return <textarea className="track-panel__notes" id="trackNotes" placeholder="Add notes…" rows={2} defaultValue={first} />;
}

function TrackPanel({ m, nonce }: { m: any; nonce: unknown }) {
  return (
    <div className="track-panel" id="trackPanel">
      <div className="track-panel__head">
        <span className="track-panel__label">{s(m.label)}</span>
        <div style={css("display:flex;align-items:center;gap:6px;")}>
          <button type="button" className="track-panel__view-pipeline" data-view-pipeline={s(m.key)} title="View in Pipeline board">📊 View in pipeline</button>
          {m.stage ? <button className="track-panel__remove" data-untrack={s(m.key)}>Remove</button> : null}
        </div>
      </div>
      <div className="track-panel__stages">
        {(m.stages as any[]).map((x) => (
          <button key={s(x.stage)} className={"stage-btn " + s(x.color) + (x.active ? " stage-btn--active" : "")} data-track-stage={s(x.stage)}>{s(x.label)}</button>
        ))}
      </div>
      {m.stage ? <Notes key={"notes:" + s(m.key) + ":" + s(nonce)} value={s(m.notes)} /> : null}
    </div>
  );
}

// ── the notice ─────────────────────────────────────────────────────────────────────────────────────────────────
function PortalErrorBanner({ m }: { m: any }) {
  return (
    <div className="portal-error-banner" role="alert">
      <div className="portal-error-banner__header">
        <span className="portal-error-banner__icon">🌐 ⚠️</span>
        <div>
          <div className="portal-error-banner__title">Source Portal Website Error</div>
          <div className="portal-error-banner__subtitle">
            {" The original portal site ("}<strong>{s(m.portal)}</strong>{") returned an error page when fetching this tender notice. "}
          </div>
        </div>
      </div>
      <div className="portal-error-banner__body">
        <p><strong>Please Note:</strong>{" This issue is on the official external website ("}<em>{s(m.portal)}</em>{"), "}<u>not inside TenderFlow</u>{"."}</p>
        <p><strong>Portal Response:</strong>{` "${s(m.title)}"`}</p>
      </div>
      {m.url ? (
        <div className="portal-error-banner__url-box">
          <div className="portal-error-banner__url-label">Direct Notice Web Page URL:</div>
          <div className="portal-error-banner__url-row">
            <a href={s(m.url)} target="_blank" rel="noreferrer" className="btn btn--portal-link"> 🔗 Open Original Portal Page ↗ </a>
          </div>
          <div className="portal-error-banner__url-text">{s(m.url)}</div>
        </div>
      ) : (
        <div className="portal-error-banner__no-url" style={css("font-size:12px;color:#991b1b;font-style:italic;")}>No direct portal link was provided by the source feed.</div>
      )}
    </div>
  );
}

function Item({ k, children, vAttrs }: { k: string; children?: ReactNode; vAttrs?: Record<string, unknown> }) {
  return (
    <div className="item">
      <div className="k">{k}</div>
      <div className="v" {...vAttrs}>{children}</div>
    </div>
  );
}

const FLEX = css("display:flex; align-items:center; gap:8px; flex-wrap:wrap;");

function BuyerButton({ name }: { name: string }) {
  return <button type="button" className="btn-intel-badge btn-intel-badge--buyer" data-open-buyer={name} title="View Buyer Profile & Win History"> 🏛️ View Buyer Profile </button>;
}

function SupplierButton({ name }: { name: string }) {
  return <button type="button" className="btn-intel-badge btn-intel-badge--supplier" data-open-supplier={name} title="View Supplier Intelligence & BD Playbook"> 🏆 View Supplier Playbook </button>;
}

function Snippet({ m }: { m: any }) {
  return (
    <>
      {m.banner ? <PortalErrorBanner m={m.banner} /> : null}
      <div className="kv">
        <Item k="Source">{s(m.source)}</Item>
        <Item k="Location">{m.place ? s(m.place) : "Not stated in the notice"}</Item>
        {m.auth ? (
          <div className="item">
            <div className="k">Contracting Authority</div>
            <div className="v" style={FLEX}>
              <span style={css("font-weight:600;")}>{s(m.auth)}</span>
              <BuyerButton name={s(m.auth)} />
            </div>
          </div>
        ) : null}
        {m.supplier ? (
          <div className="item">
            <div className="k">Awarded Supplier</div>
            <div className="v" style={FLEX}>
              <span style={css("color:#d97706; font-weight:700;")}>{"🏆 " + s(m.supplier)}</span>
              <SupplierButton name={s(m.supplier)} />
            </div>
          </div>
        ) : m.auth ? (
          <div className="item">
            <div className="k">Supplier Intelligence</div>
            <div className="v">
              <button type="button" className="btn-intel-badge btn-intel-badge--supplier-find" data-find-suppliers={s(m.auth)} data-tender-title={s(m.findTitle)} title={"Search suppliers who win with " + s(m.auth)}> 🏆 Search Competitors & Suppliers in this Domain </button>
            </div>
          </div>
        ) : null}
        {m.match ? <Item k="Search Match"><span className="matched-field-badge" style={css("margin-left:0;")}>{"Matched: " + s(m.match)}</span></Item> : null}
        {m.error ? (
          <Item k="Description">
            <span className="portal-error-text-summary">
              {"⚠️ Original notice page returned error parameters. "}
              {m.error.url ? <a href={s(m.error.url)} target="_blank" rel="noreferrer">{`Open on ${s(m.error.site)} ↗`}</a> : null}
            </span>
          </Item>
        ) : <Item k="Description">{s(m.desc)}</Item>}
        {m.notice ? <Item k="Notice"><a href={s(m.notice)} target="_blank" rel="noreferrer">Open official tender notice ↗</a></Item> : null}
      </div>
    </>
  );
}

function NoticeValue({ it }: { it: any }) {
  return (
    <>
      {s(it.text)}
      {it.vat ? <VatNote vat={s(it.vat)} /> : it.vatUnstated ? <>{" "}<span className="value-vat" title="The notice does not say whether VAT is included">VAT not stated</span></> : null}
      {it.gross ? <div className="value-vat-alt">{`${s(it.gross.text)} including VAT${it.gross.listed ? " (the figure in the results list)" : ""}`}</div> : null}
    </>
  );
}

function NoticeItem({ it }: { it: any }) {
  switch (it.kind) {
    case "portalError":
      return (
        <>
          <div className="portal-error-text-summary">
            {" ⚠️ "}<strong>Original Portal Error:</strong>{" The source website returned error page parameters. "}
            {it.url ? <a href={s(it.url)} target="_blank" rel="noreferrer" style={css("margin-left:4px;font-weight:600;")}>{`View on ${s(it.site)} ↗`}</a> : null}
          </div>
          <details className="portal-error-raw-toggle" style={css("margin-top:6px;")}>
            <summary style={css("cursor:pointer;font-size:12px;color:var(--muted);")}>View raw scraped page response</summary>
            <div style={css("margin-top:6px;font-size:11.5px;max-height:120px;overflow-y:auto;background:var(--bg-muted);padding:8px;border-radius:4px;white-space:pre-wrap;color:var(--text-muted);")}>{s(it.raw)}</div>
          </details>
        </>
      );
    case "value": return <NoticeValue it={it} />;
    case "buyer":
      return (
        <div style={FLEX}>
          <span style={css("font-weight:600;")}>{s(it.name)}</span>
          <BuyerButton name={s(it.name)} />
        </div>
      );
    case "supplier":
      return (
        <div style={FLEX}>
          <span style={css("font-weight:700; color:#d97706;")}>{"🏆 " + s(it.name)}</span>
          <SupplierButton name={s(it.name)} />
        </div>
      );
    case "link": return <a href={s(it.url)} target="_blank" rel="noreferrer">{s(it.url)}</a>;
    default: return <>{s(it.text)}</>;
  }
}

function Notice({ m }: { m: any }) {
  return (
    <>
      {m.banner ? <PortalErrorBanner m={m.banner} /> : null}
      <div className="kv">
        {m.source ? <Item k="Source">{s(m.source)}</Item> : null}
        <Item k="Days Left">
          <DaysBadge d={m.days} />
          {m.deadline ? <span className="detail-deadline-raw">{" — " + s(m.deadline)}</span> : null}
        </Item>
        <Item k="Location" vAttrs={m.placeTitle != null ? { title: s(m.placeTitle) } : undefined}>{m.place ? s(m.place) : "Not stated in the notice"}</Item>
        {(m.items as any[]).map((it, i) => <Item key={i} k={s(it.label)}><NoticeItem it={it} /></Item>)}
        {m.fallback ? (
          <>
            <Item k="Notice Title">{s(m.fallback.title)}</Item>
            <Item k="Portal">{s(m.fallback.portal)}</Item>
            {m.fallback.url ? <Item k="Official Notice"><a href={s(m.fallback.url)} target="_blank" rel="noreferrer">Open official tender notice ↗</a></Item> : null}
            <Item k="Status">Open Opportunity</Item>
          </>
        ) : null}
      </div>
    </>
  );
}

function Loading() {
  return (
    <>
      <div className="detail-loading">
        <div className="detail-loading__spinner"></div>
        <div className="detail-loading__text">Fetching tender details…</div>
      </div>
      <div className="detail-skel">
        <div className="skel-line skel-line--title" style={css("width:85%;height:14px;margin-bottom:18px")}></div>
        <div className="skel-line" style={css("width:40%;margin-bottom:10px")}></div>
        <div className="skel-line" style={css("width:60%;margin-bottom:10px")}></div>
        <div className="skel-line" style={css("width:50%;margin-bottom:10px")}></div>
        <div className="skel-line" style={css("width:70%;margin-bottom:10px")}></div>
        <div className="skel-line" style={css("width:45%;margin-bottom:10px")}></div>
      </div>
    </>
  );
}

/** The whole details panel, from detailsPanelModel() */
export function TenderDetails(m: any) {
  if (m.loading) return <Loading />;
  return (
    <>
      {m.hero ? <Hero m={m.hero} /> : null}
      {m.fetching ? (
        <div className="detail-loading detail-loading--inline">
          <div className="detail-loading__spinner"></div>
          <div className="detail-loading__text">Fetching the full notice…</div>
        </div>
      ) : null}
      {m.deadline ? <DeadlineBanner m={m.deadline} /> : null}
      {m.fit ? <FitPanel m={m.fit} /> : null}
      {m.track ? <TrackPanel m={m.track} nonce={m.nonce} /> : null}
      {m.notice ? <Notice m={m.notice} /> : <Snippet m={m.snippet || {}} />}
    </>
  );
}
