// Market Radar in the buyer workspace (buyer-workspace.html). web/buyer-workspace.js builds each model (radarHeaderModel,
// radarResultsModel, radarPanelModel) and draws it here through TFDraw("bwRadarHeader" | "bwRadarResults" |
// "bwRadarPanel"), or with its *ViewHtml() views when React is not loaded; both draw the same HTML. Clicks, changes
// and typing go to the page's own listeners on document (data-action, the element ids), as before.
import { Fragment } from "react";
import { keepOut } from "./foreign";
import { KeptInput, KeptSelect, KeptTick } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Value = { text: string; ceiling: boolean } | null;
export type Award = { title: string; link: string | null; supplier: string; value: Value; meta: string };

const CEILING_HINT = "A framework value is a ceiling shared by every supplier appointed, not what one buyer spent";
const ROUTE_HINT = "How the contract was awarded, as stated in the notice";

export function Skeleton({ rows }: { rows: number }) {
  return <div aria-hidden="true">{Array.from({ length: rows }, (_, i) => <span key={i} className="bw-skel bw-skel--tall"></span>)}</div>;
}

export function ValueCell({ v }: { v: Value }) {
  if (!v) return <span className="bw-faint">Value not published</span>;
  if (!v.ceiling) return <>{v.text}</>;
  return <>{v.text}{" "}<span className="bw-badge bw-badge--warn" title={CEILING_HINT}>Framework ceiling</span></>;
}

export function AwardLine({ a }: { a: Award }) {
  return (
    <li>
      {a.link ? <a className="bw-link" href={a.link} target="_blank" rel="noopener noreferrer">{a.title}</a> : a.title}
      <span className="bw-sub">{a.supplier} · <ValueCell v={a.value} />{a.meta ? ` · ${a.meta}` : null}</span>
    </li>
  );
}

export function PeerAwards({ m }: { m: { awards: Award[]; more: string | null } }) {
  return (
    <>
      <ul className="bw-detail-list">{m.awards.map((a, i) => <AwardLine key={i} a={a} />)}</ul>
      {m.more && <p className="bw-hint">{m.more}</p>}
    </>
  );
}

function PeerDetail({ d }: { d: any }) {
  if (!d) return null;
  if (d.kind === "loading") return <Skeleton rows={2} />;
  if (d.kind === "error") return <div className="bw-note bw-note--bad">{d.message}</div>;
  return <PeerAwards m={d} />;
}

function PeerRow({ p }: { p: any }) {
  return (
    <>
      <tr className="bw-peer" data-key={p.key}>
        <td className="bw-cell-main" data-label="Buyer">
          <span className="bw-name">{p.buyer}</span>
          {p.isMe && <>{" "}<span className="bw-badge bw-badge--accent">Your organisation</span></>}
          {" "}<span className="bw-sub">{p.typeLabel}</span>
        </td>
        <td className="num" data-label="Awards">{p.awards}{p.frameworks && <span className="bw-sub">{p.frameworks}</span>}</td>
        <td data-label="Main supplier">
          {p.supplier ? p.supplier : <span className="bw-faint">–</span>}
          {p.similarKey && <button className="bw-btn bw-btn--sm bw-row-btn" type="button" data-action="similar-suppliers" data-supplier={p.similarKey}>View similar suppliers</button>}
          {p.profile && <button className="bw-btn bw-btn--sm bw-row-btn" type="button" data-action="company-profile" data-supplier-id={p.profile.id} data-name={p.profile.name}>Company profile</button>}
        </td>
        <td data-label="Latest contract">
          {p.title ? p.title : <span className="bw-faint">Title not published</span>}{" "}
          <span className="bw-sub"><ValueCell v={p.value} />{p.date ? ` · ${p.date}` : null}</span>
        </td>
        <td data-label="Route"><span className="bw-badge" title={ROUTE_HINT}>{p.route}</span></td>
        <td className="num">
          <div className="bw-row-actions">
            <button className="bw-link" type="button" data-action="peer-toggle" data-key={p.key} aria-expanded={p.open}>{p.open ? "Hide" : "Contracts"}</button>
            {p.insights && <button className="bw-btn bw-btn--sm" type="button" data-action="peer-insights" data-key={p.key} title="Opens the buyer's figures and writes a short AI summary of them">Insights (AI)</button>}
          </div>
        </td>
      </tr>
      <tr className={"bw-detail" + (p.open ? "" : " hidden")} data-detail={p.key}>
        <td colSpan={6}><div className="bw-detail__body"><PeerDetail d={p.detail} /></div></td>
      </tr>
    </>
  );
}

function PeersTable({ rows }: { rows: any[] }) {
  if (!rows.length) return <div className="bw-empty"><strong>No buyers match</strong>Try a wider authority type or time window.</div>;
  return (
    <div className="bw-table-wrap">
      <table className="bw-table bw-table--stack">
        <thead><tr><th>Buyer</th><th className="num">Awards</th><th>Main supplier</th><th>Latest contract</th><th>Route</th><th></th></tr></thead>
        <tbody>{rows.map((p) => <PeerRow key={p.key} p={p} />)}</tbody>
      </table>
    </div>
  );
}

function Pager({ m }: { m: { total: string; page: number; pages: number } }) {
  if (m.pages <= 1) return <div className="bw-pager"><span>{m.total}</span></div>;
  return (
    <div className="bw-pager">
      <span>{m.total} · page {m.page} of {m.pages}</span>{" "}
      <span className="bw-actions" style={{ margin: 0 }}>
        <button className="bw-btn bw-btn--sm" data-action="peers-page" data-page={m.page - 1} disabled={m.page <= 1}>Previous</button>{" "}
        <button className="bw-btn bw-btn--sm" data-action="peers-page" data-page={m.page + 1} disabled={m.page >= m.pages}>Next</button>
      </span>
    </div>
  );
}

const PEER_SORTS = [["recent", "Most recent award"], ["awards", "Most awards"], ["value", "Highest contract value"], ["name", "Name"]];

function PeersPanel({ m }: { m: any }) {
  return (
    <>
      <div className="bw-toolbar">
        <KeptInput value={m.search} className="bw-input" type="search" id="peerSearch" placeholder="Find a buyer by name" aria-label="Find a buyer by name" />
        <label className="bw-muted" htmlFor="peerSort" style={{ fontSize: 13 }}>Sort by</label>
        <KeptSelect value={m.sort} className="bw-select" id="peerSort" aria-label="Sort buyers">
          {PEER_SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </KeptSelect>
      </div>
      <div id="peersBody" style={m.body.busy ? { opacity: 0.55 } : undefined}>
        <PeersTable rows={m.body.rows} />
        <Pager m={m.body.pager} />
      </div>
      <p className="bw-hint">One row per buyer, with spelling variants of a council's name merged. “Contracts” lists that buyer's awards in this category. Framework and call-off values are shared ceilings and are never counted as spend.</p>
    </>
  );
}

function SuppliersPanel({ m }: { m: any }) {
  if (m.empty) return <div className="bw-empty"><strong>No suppliers found</strong>There are no named suppliers in this view.</div>;
  return (
    <>
      <div className="bw-card">
        <h2 className="bw-card__title">Adoption: how many different buyers use each supplier</h2>
        <p className="bw-card__sub">{m.total} in this view; the {m.topCount} used by the most buyers.</p>
        {m.bars.map((s: any, i: number) => (
          <div className="bw-bar" key={i}>
            <div className="bw-bar__label" title={s.name}>{s.name}</div>
            <div className="bw-bar__track"><div className="bw-bar__fill" style={{ width: s.width }}></div></div>
            <div className="bw-bar__val">{s.value}</div>
          </div>
        ))}
      </div>
      <div className="bw-card">
        <h2 className="bw-card__title">Full comparison</h2>
        <div className="bw-table-wrap">
          <table className="bw-table bw-table--stack">
            <thead><tr>
              <th>Supplier</th><th className="num">Buyers</th><th className="num">Contracts</th><th className="num">Frameworks</th>
              <th className="num">Total value</th><th className="num">Avg contract</th><th className="num">Avg term</th>
              {m.hasRepeat && <th className="num" title="Share of this supplier's buyers that awarded them more than one contract in this category (shown from 3 buyers)">Repeat business</th>}
              {m.hasPriceBand && <th>Price band</th>}
            </tr></thead>
            <tbody>
              {m.rows.map((s: any, i: number) => (
                <tr key={i}>
                  <td className="bw-cell-main" data-label="Supplier"><span className="bw-name">{s.name}</span>{s.latest && <span className="bw-sub">{s.latest}</span>}</td>
                  <td className="num" data-label="Buyers">{s.buyers}</td>
                  <td className="num" data-label="Contracts">{s.contracts}</td>
                  <td className="num" data-label="Frameworks">{s.frameworks}</td>
                  <td className="num" data-label="Total value">{s.total}</td>
                  <td className="num" data-label="Average contract">{s.avg}{s.valued && <span className="bw-sub">{s.valued}</span>}</td>
                  <td className="num" data-label="Average term">{s.term}</td>
                  {m.hasRepeat && <td className="num" data-label="Repeat business">{s.repeat}</td>}
                  {m.hasPriceBand && <td data-label="Price band">{s.band
                    ? <span className="bw-badge bw-badge--info" title="Relative to the other suppliers in this category (tertiles of average contract value)">{s.band}</span>
                    : <span className="bw-faint">–</span>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="bw-hint">Totals and averages use only direct contracts with a published value. “Repeat business” is the share of a supplier's buyers who awarded them more than one contract here. Price band compares suppliers within this category; it is not an absolute price tier. There are no ratings: award notices do not contain any.</p>
      </div>
    </>
  );
}

function CostPanel({ m }: { m: any }) {
  const seg = (
    <div className="bw-seg" role="group" aria-label="Value basis">
      <button type="button" data-action="cost-basis" data-basis="annual" aria-pressed={m.annual} disabled={!m.hasAnnual}>Annual value</button>
      <button type="button" data-action="cost-basis" data-basis="total" aria-pressed={!m.annual}>Total contract value</button>
    </div>
  );
  if (m.empty) {
    return (
      <div className="bw-card">
        <div className="bw-head__row"><h2 className="bw-card__title">Typical contract values</h2>{seg}</div>
        <div className="bw-empty"><strong>Not enough published values</strong>Fewer than 5 direct contracts in this view state a value, so no range is shown. Try a wider time window or all public bodies.</div>
      </div>
    );
  }
  const left = [`${m.frameworks} framework or call-off awards (shared ceilings) and ${m.noValue} awards without a value are left out.`
    + (m.outliers ? ` The typical range also excludes ${m.outliers} of £250m or more.` : "")];
  return (
    <>
      <div className="bw-card">
        <div className="bw-head__row"><h2 className="bw-card__title">{m.annual ? "Typical annual value" : "Typical total contract value"}</h2>{seg}</div>
        <p className="bw-card__sub">{m.annual
          ? "Notice value divided by the stated contract term, for contracts that publish start and end dates."
          : "The total value published in the award notice, whatever the term."}</p>
        {m.rows.map((r: any, i: number) => (
          <div className="bw-range" key={i}>
            <div className="bw-range__head"><b>{r.label}</b><span>{r.head}</span></div>
            {r.kind === "dots" ? (
              <>
                <div className="bw-range__track" role="img" aria-label={r.aria}>
                  {r.dots.map((d: any, j: number) => <div key={j} className={"bw-range__dot" + (d.mid ? " bw-range__dot--mid" : "")} title={d.title} style={{ left: d.left }}></div>)}
                </div>
                <div className="bw-range__foot">Too few contracts for a range: the dots are the smallest, typical and largest.</div>
              </>
            ) : (
              <>
                <div className="bw-range__track" role="img" aria-label={r.aria}>
                  <div className="bw-range__fill" style={{ left: r.fill.left, width: r.fill.width }}></div>
                  <div className="bw-range__mid" style={{ left: r.mid }}></div>
                </div>
                <div className="bw-range__foot">{r.foot}</div>
              </>
            )}
          </div>
        ))}
        <div className="bw-axis" aria-hidden="true">{m.axis.map((t: any, i: number) => <span key={i} style={{ left: t.left }}>{t.text}</span>)}</div>
        <div className="bw-legend"><span>■ Bar: the middle 80% of contracts (10th to 90th percentile)</span><span>▍ Marker: median</span><span>Log scale</span></div>
      </div>
      <div className="bw-card">
        <h2 className="bw-card__title">What this does not tell you</h2>
        <p className="bw-card__sub" style={{ margin: 0 }}>
          {"Award notices publish one total value. They do not split licence or service charges from support, maintenance, implementation or data migration, so none of those are shown here. "}
          {left[0]}
          {" Ask shortlisted suppliers for a worked total cost of ownership as part of your own process."}
        </p>
      </div>
    </>
  );
}

export function Kpis({ m }: { m: any }) {
  const tile = (label: string, value: string, hint: string) => (
    <div className="bw-stat"><div className="bw-stat__label">{label}</div><div className="bw-stat__value">{value}</div><div className="bw-stat__hint">{hint}</div></div>
  );
  return (
    <div className="bw-grid bw-grid--4">
      {tile("Awards", m.awards, `${m.frameworks} frameworks or call-offs`)}
      {tile("Buyers", m.buyers, "distinct public bodies")}
      {tile("Suppliers", m.suppliers, "named in the notices")}
      {tile("Published value", m.value, m.coverage)}
    </div>
  );
}

/** The open tab: Peer benchmarking, Supplier comparison or Cost benchmark */
export function RadarPanel({ m }: { m: any }) {
  if (m.tab === "suppliers") return <SuppliersPanel m={m.suppliers} />;
  if (m.tab === "cost") return <CostPanel m={m.cost} />;
  return <div className="bw-card"><PeersPanel m={m.peers} /></div>;
}

function Select({ m }: { m: any }) {
  return (
    <label className="bw-filters__field">
      <span>{m.label}</span>
      <KeptSelect value={m.value} className="bw-select" id={m.id}>
        {m.options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </KeptSelect>
    </label>
  );
}

const RADAR_TABS = [["peers", "Peer benchmarking"], ["suppliers", "Supplier comparison"], ["cost", "Cost benchmark"]];

/** The filters, figures and tab buttons of one category; #radarPanel is drawn by RadarPanel */
export function RadarResults({ m }: { m: any }) {
  return (
    <>
      <div className="bw-filters">
        <div className="bw-filters__field">
          <span>Category</span>
          <span className="bw-cat-pill"><span title={m.category}>{m.category}</span><button type="button" data-action="radar-clear" aria-label="Clear category">×</button></span>
        </div>
        <Select m={m.authority} />
        <Select m={m.window} />
        <label className="bw-filters__check"><KeptTick checked={m.direct} id="fScope" />{" Direct contracts only"}</label>
        <span className="bw-filters__grow"></span>
        <button type="button" className="bw-btn" data-action="radar-plan">Plan a market engagement</button>
        <button type="button" className="bw-btn bw-follow" data-action="radar-follow" aria-pressed={m.followed}>{m.followed ? "★ Following" : "☆ Follow category"}</button>
      </div>
      {m.org && <p className="bw-hint" style={{ margin: "-8px 0 14px" }}>Showing buyers of the same type as {m.org.name} ({m.org.type}). Choose “All public bodies” to see everyone.</p>}
      {m.truncated && <div className="bw-note bw-note--warn">This category is very broad, so only the most recent 60,000 awards are analysed. Narrow it with a CPV code or search words for a complete picture.</div>}
      <Kpis m={m.kpi} />
      {m.empty ? (
        <div className="bw-card"><div className="bw-empty"><strong>No awards found</strong>Nothing in the published award notices matches this category, authority type and time window. Try a wider window, “All public bodies”, or different words.</div></div>
      ) : (
        <>
          <div className="bw-tabs" role="tablist" aria-label="Market Radar views">
            {RADAR_TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" className="bw-tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={m.tab === id}
                tabIndex={m.tab === id ? 0 : -1} data-action="radar-tab" data-tab={id}>{label}</button>
            ))}
          </div>
          {/* the old code draws the panel into this element (RadarPanel through TFDraw, or its HTML) */}
          <div id="radarPanel" role="tabpanel" aria-labelledby={`tab-${m.tab}`} ref={keepOut}></div>
          <p className="bw-hint" style={{ marginTop: 18 }}>{m.note}</p>
        </>
      )}
    </>
  );
}

/** The category search box: bindPicker() in the old code fills the suggestion list and moves through it */
export function Picker({ id, placeholder }: { id: string; placeholder: string }) {
  return (
    <div className="bw-picker" data-picker={id}>
      <svg className="bw-picker__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input className="bw-input bw-picker__input" type="search" role="combobox" aria-expanded="false" aria-controls={`${id}-list`} aria-autocomplete="list"
        autoComplete="off" placeholder={placeholder} aria-label="Search for a category or CPV code" ref={keepOut} />
      <ul className="bw-suggest hidden" id={`${id}-list`} role="listbox" ref={keepOut}></ul>
    </div>
  );
}

/** Market Radar's page: heading, the category picker and the chips; #radarResults is drawn by RadarResults */
export function RadarHeader({ m }: { m: { hasCategory: boolean; chips: { spec: string; label: string; star: boolean }[] } }) {
  return (
    <div className="bw-page">
      <div className="bw-head">
        <h1>Market Radar</h1>
        <p>Research a category before you write the specification: who else has bought it, from whom, how, and for roughly what. Built from published contract award notices.</p>
      </div>
      <div className="bw-card">
        <h2 className="bw-card__title">What are you researching?</h2>
        <p className="bw-card__sub">Pick a category, or search for one: “CRM system”, “grounds maintenance”, or a CPV code such as 50720000.</p>
        <Picker id="radarPicker" placeholder="Search a category or CPV code…" />
        <details className="bw-chipwall" open={!m.hasCategory}>
          <summary className="bw-link">{m.hasCategory ? "Show all categories" : "Popular categories"}</summary>
          <div className="bw-chips" style={{ marginTop: 12 }}>
            {m.chips.map((c) => <button key={c.spec} type="button" className="bw-chip" data-action="radar-pick" data-spec={c.spec}>{c.star ? "★ " : ""}{c.label}</button>)}
          </div>
        </details>
      </div>
      <div id="radarResults" ref={keepOut}></div>
    </div>
  );
}

// ── Phase 3 step 12 ──────────────────────────────────────────────────────────────────────────────────────────────────
type SuggestRow = { head: string | null; id: string; index: number; selected: boolean; label: string; meta: string };
/** The suggestions under a category box (the picker's <ul>): suggestViewHtml(suggestModel()) in buyer-workspace.js.
 *  bindPicker() there handles the keys and the mouse (data-index). */
export function Suggestions({ m }: { m: { empty: string | null; rows: SuggestRow[] } }) {
  if (m.empty != null) return <li className="bw-suggest__empty">{m.empty}</li>;
  return (
    <>
      {m.rows.map((r) => (
        <Fragment key={r.index}>
          {r.head != null ? <li className="bw-suggest__group" role="presentation">{r.head}</li> : null}
          <li className="bw-suggest__item" role="option" id={r.id} data-index={r.index} aria-selected={r.selected}>
            <span>{r.label}</span><span className="bw-suggest__meta">{r.meta}</span>
          </li>
        </Fragment>
      ))}
    </>
  );
}

/** Market Radar's results box while it loads or when it failed: radarStateViewHtml() */
export function RadarState({ m }: { m: { kind: "loading" } | { kind: "error"; message: string } }) {
  if (m.kind === "error") {
    return (
      <div className="bw-card">
        <div className="bw-empty">
          <strong>That did not load</strong>{m.message}
          <div className="bw-actions" style={{ justifyContent: "center" }}><button className="bw-btn" data-action="retry">Try again</button></div>
        </div>
      </div>
    );
  }
  return <div className="bw-card"><Skeleton rows={5} /></div>;
}

/** The note above the engagement pages when the account is not a verified public body */
export function VerifyNote({ m }: { m: { message: string } }) {
  return <><strong>Planning an engagement needs a verified public-body account.</strong>{" " + m.message}</>;
}
