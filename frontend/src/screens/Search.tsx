// Tender search: the results table body (#resultsBody), the result cards (#resultsCards), the pager (#paginationBar) and
// the possible duplicates (#possibleDuplicates). Each draws exactly the markup of resultsListHtml() / paginationHtml() in
// js/app/18-results-render.js and possibleDuplicatesHtml() in js/app/17-result-rows.js, from the same models
// (resultsListModel, paginationModel, possibleDuplicatesModel).
// Clicks are handled by the old code, once per list (wireResultsList, wirePagination): a row is found by its place in the
// list, buyer and supplier links by data-open-buyer / data-open-supplier / data-find-suppliers.

import { css } from "../format";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));
const noop = () => {};

type Days = { cls: string; title: string; text: string };
type Watch = { key: string; on: boolean };
type Track = { key: string; stage: string; label: string; color: string };
type Source = { code: string; label: string };
type Chip = { red: boolean; tip: string; text: string } | null;
type Distance = { unknown: boolean; why: string; text: string } | null;
type FitBar = { kind: "off" | "none" } | { kind: "bar"; score: number; color: string; star: string; label: string; tip: string };
type FitBadge = { band: string; deep: boolean; score: number | string; tip: string } | null;
type Corrects = { id: string; url: string } | null;
type Title = { href: string; error: boolean; text: string };
type Select = { checked: boolean; label: string };

// ── small pieces shared by rows, cards and the details panel ───────────────────────────────────────────────────
export function DaysBadge({ d }: { d: Days }) {
  return <span className={"days-badge " + s(d.cls)} title={s(d.title)}>{s(d.text)}</span>;
}

function WatchBtn({ w }: { w: Watch }) {
  return (
    <button className={"watchlist-btn" + (w.on ? " watchlist-btn--active" : "")} data-key={s(w.key)} title={w.on ? "Remove from watchlist" : "Add to watchlist"}>
      {w.on ? "★" : "☆"}
    </button>
  );
}

function TrackBtn({ t }: { t: Track }) {
  return t.stage
    ? <button className={"track-btn track-btn--active " + s(t.color)} data-key={s(t.key)} title="Change stage or remove">{s(t.label)}</button>
    : <button className="track-btn" data-key={s(t.key)} title="Track this tender">＋ Track</button>;
}

function SourceBadge({ b }: { b: Source }) {
  return (
    <div className="col-source-container">
      <span className={"source-badge-icon source-badge-icon--" + s(b.code).toLowerCase()}>{s(b.code)}</span>
      <span className="source-badge-text">{s(b.label)}</span>
    </div>
  );
}

function AlertChip({ c }: { c: Chip }) {
  if (!c) return null;
  return <span className={"deep-alert-chip" + (c.red ? " deep-alert-chip--red" : "")} title={s(c.tip)}>{"⚠ " + s(c.text)}</span>;
}

function DistanceBadge({ d }: { d: Distance }) {
  if (!d) return null;
  return <span className={"distance-badge" + (d.unknown ? " distance-badge--unknown" : "")} title={s(d.why)}>{"📍 " + s(d.text)}</span>;
}

const ValueUnstated = () => <span className="distance-badge distance-badge--unknown">Value not stated</span>;
const Edited = () => (
  <span className="distance-badge distance-badge--unknown" title="Find a Tender shows the date of the latest edit. Open the notice to see whether the edit added or moved a date.">
    Edited after deadline: check notice for new dates
  </span>
);
const FromDescription = () => <>{" "}<span className="value-from-desc" title="The notice gives no value; this figure is from its description">(from description)</span></>;

export function VatNote({ vat }: { vat: string }) {
  if (vat === "excl") return <>{" "}<span className="value-vat" title="The notice gives this figure without VAT">excl. VAT</span></>;
  if (vat === "incl") return <>{" "}<span className="value-vat value-vat--incl" title="The notice gives this figure with VAT included">incl. VAT</span></>;
  return null;
}

function FitBarView({ f }: { f: FitBar }) {
  if (f.kind !== "bar") return f.kind === "off" ? <span className="fit-bar-empty" title="Select a profile to calculate fit score">—</span> : <span className="fit-bar-empty">—</span>;
  return (
    <div className="fit-bar-cell" title={s(f.tip)}>
      <span className={"fit-bar-score " + s(f.color) + "-text"} style={css("font-weight:700;")}>{s(f.star) + s(f.score)}</span>
      <span className="fit-bar-label">{s(f.label)}</span>
      <div className="fit-bar-track">
        <div className={"fit-bar-fill " + s(f.color)} style={css(`width: ${f.score}%`)}></div>
      </div>
    </div>
  );
}

function FitBadgeView({ f }: { f: FitBadge }) {
  if (!f) return null;
  const dot = f.band === "strong" ? "🟢" : f.band === "possible" ? "🟡" : "🔴";
  return (
    <span className={`fit-badge fit-badge--${s(f.band)} ${f.deep ? "fit-badge--deep" : "fit-badge--quick"}`} title={s(f.tip)}>
      <span className="fit-badge__dot">{dot}</span>
      <span className="fit-badge__score">{s(f.score) + (f.deep ? "★" : "")}</span>
    </span>
  );
}

function CorrectsLink({ c }: { c: NonNullable<Corrects> }) {
  return <a className="corrects-link" href={s(c.url)} target="_blank" rel="noreferrer noopener" title="The notice this corrigendum changes">{"Corrects " + s(c.id)}</a>;
}

const PortalIssue = () => <span className="portal-error-badge" title="Original source portal site error — not TenderFlow">⚠️ Portal Issue</span>;
const NotAvailable = () => <span className="td--not-available">Not available</span>;

function SelectBox({ x }: { x: Select }) {
  // follows the state: the old code redraws the list straight after a tick changes it
  return <input type="checkbox" className="result-select" checked={x.checked} onChange={noop} title="Tick to include in Export" aria-label={s(x.label)} />;
}

function MatchBadge({ match }: { match: string }) {
  if (!match) return null;
  return <span className="matched-field-badge" title={"Matched via " + s(match)}>{"Matched: " + s(match)}</span>;
}

// ── table rows ─────────────────────────────────────────────────────────────────────────────────────────────────
function TitleCell({ m }: { m: any }) {
  const t: Title = m.title;
  return (
    <td className="col-title td--title">
      <a href={s(t.href)} className="link">{t.error ? <PortalIssue /> : null}{s(t.text)}</a>
      <MatchBadge match={m.match} />
      <AlertChip c={m.alert} />
      <DistanceBadge d={m.distance} />
      {m.valueUnstated ? <ValueUnstated /> : null}
      {m.edited ? <Edited /> : null}
    </td>
  );
}

const PRIVATE_TIP = "This notice is placed by a contractor, not a public buyer, so there is no public contract history to show.";

function SupplierScopeBuyer({ b }: { b: any }) {
  if (b.kind === "chain") {
    return (
      <div className="col-authority__wrap">
        <span className="auth-name-text">{s(b.display)}</span>
        <div className="col-authority__links"><span className="btn-intel-badge btn-intel-badge--private" title={PRIVATE_TIP}>{s(b.chain)}</span></div>
      </div>
    );
  }
  if (b.kind === "link") {
    return (
      <div className="col-authority__wrap">
        <span className="auth-name-link" title={"Open Buyer Profile for " + s(b.name)} data-open-buyer={s(b.name)}>{s(b.display)}</span>
        <div className="col-authority__links">
          <button type="button" className="btn-intel-badge btn-intel-badge--buyer" title={"View Buyer Profile for " + s(b.name)} data-open-buyer={s(b.name)}> Buyer intel </button>
        </div>
      </div>
    );
  }
  return <NotAvailable />;
}

function FindSuppliers({ auth, title, cls, children }: { auth: string; title: string; cls?: string; children: string }) {
  return (
    <button type="button" className={(cls || "") + "btn-intel-badge btn-intel-badge--supplier-find"} title={"Find suppliers who win with " + s(auth)}
      data-find-suppliers={s(auth)} data-tender-title={s(title)}>{children}</button>
  );
}

function AllScopeBuyer({ m }: { m: any }) {
  const b = m.buyer;
  let inner = null;
  if (b.kind === "chain") {
    inner = (
      <>
        <div><span className="auth-name-text">{s(b.display)}</span></div>
        <div className="col-authority__links"><span className="btn-intel-badge btn-intel-badge--private" title={PRIVATE_TIP}>{s(b.chain)}</span></div>
      </>
    );
  } else if (b.kind === "link") {
    const sup = b.supplier;
    inner = (
      <>
        <div><span className="auth-name-link" title={"Open Buyer Intelligence for " + s(b.name)} data-open-buyer={s(b.name)}>{` ${s(b.display)} `}</span></div>
        <div className="col-authority__links">
          <button type="button" className="btn-intel-badge btn-intel-badge--buyer" title={"View Buyer Intelligence profile & contract history for " + s(b.name)} data-open-buyer={s(b.name)}> Buyer intel </button>
          {sup.name
            ? <button type="button" className="btn-intel-badge btn-intel-badge--supplier" title={"View Supplier Intelligence & BD Playbook for " + s(sup.name)} data-open-supplier={s(sup.name)}>{` Awarded to ${s(sup.display)} `}</button>
            : <FindSuppliers auth={sup.find} title={sup.title}> Supplier intel </FindSuppliers>}
        </div>
      </>
    );
  } else if (b.kind === "supOnly") {
    inner = (
      <div className="col-authority__links">
        <span className="td--not-available">Authority not listed</span>
        <button type="button" className="btn-intel-badge btn-intel-badge--supplier" title={"View Supplier Intelligence for " + s(b.supplier.name)} data-open-supplier={s(b.supplier.name)}>{` Awarded to ${s(b.supplier.display)} `}</button>
      </div>
    );
  } else {
    inner = <NotAvailable />;
  }
  return (
    <div className="col-authority__wrap">
      {inner}
      {m.place ? <div className="td--place" title={s(m.place.title)}>{s(m.place.text)}</div> : <div className="td--place">📍 Location not stated</div>}
    </div>
  );
}

// as valueCellClass() in web/js/app/15-row-fields-table.js
const valueCls = (text: unknown) => "col-value td--value" + (/^\S{15,}$/.test(String(text || "")) ? " td--value-long" : "");
const NaCell = ({ cls, text }: { cls: string; text: string }) => <td className={cls}>{text === "Not available" ? <NotAvailable /> : s(text)}</td>;

function rowClass(m: any, prefix: string, base?: string): string | undefined {
  const c = [base, m.critical && prefix + "--critical", m.active && prefix + "--active", m.watchlist && prefix + "--watchlist", m.selected && prefix + "--selected"].filter(Boolean).join(" ");
  return c || undefined;
}

function ResultRow({ m }: { m: any }) {
  const scoped = m.scope === "supplier" || m.scope === "buyer";
  return (
    <tr className={rowClass(m, "tr")} data-match-group-row={m.group || undefined} style={m.hidden ? { display: "none" } : undefined}>
      <td className="col-select td--select"><SelectBox x={m.select} /></td>
      <td className="col-watchlist td--watchlist"><WatchBtn w={m.watch} /></td>
      <td className="col-source"><SourceBadge b={m.source} /></td>
      {scoped ? (
        <>
          <TitleCell m={m} />
          {m.scope === "supplier"
            ? <td className="col-authority td--authority"><SupplierScopeBuyer b={m.buyer} /></td>
            : <td className="col-supplier td--supplier-cell">{m.supplier.name
              ? <div className="col-authority__wrap"><button type="button" className="btn-intel-badge btn-intel-badge--supplier" title={"View Supplier Intelligence & BD Playbook for " + s(m.supplier.name)} data-open-supplier={s(m.supplier.name)}>{` ${s(m.supplier.name)} `}</button></div>
              : <FindSuppliers auth={m.supplier.find} title={m.supplier.title}> Search suppliers </FindSuppliers>}</td>}
          <NaCell cls={valueCls(m.cells[0])} text={m.cells[0]} />
          <NaCell cls="col-duration td--duration" text={m.cells[1]} />
          <NaCell cls="col-award-date td--award-date" text={m.cells[2]} />
          <NaCell cls="col-procurement-route td--procurement-route" text={m.cells[3]} />
        </>
      ) : (
        <>
          <td className="col-fit"><FitBarView f={m.fit} /></td>
          <TitleCell m={m} />
          <td className="col-authority td--authority"><AllScopeBuyer m={m} /></td>
          <td className={valueCls(m.value.text)}>{s(m.value.text)}{m.value.fromDesc ? <FromDescription /> : null}{m.value.vat ? <VatNote vat={m.value.vat} /> : null}</td>
          <td className="col-procedure td--procedure">{s(m.procedure)}</td>
          <td className="col-published td--published">{s(m.published)}{m.edited ? <div className="td--deadline-raw">last updated</div> : null}</td>
          <td className="col-days td--days"><DaysBadge d={m.days} />{m.deadline ? <div className="td--deadline-raw">{s(m.deadline)}</div> : null}</td>
          <td className="col-status td--status">{s(m.status)}{m.corrects ? <div className="td--corrects"><CorrectsLink c={m.corrects} /></div> : null}</td>
        </>
      )}
      <td className="col-track td--track"><TrackBtn t={m.track} /></td>
    </tr>
  );
}

// ── cards ──────────────────────────────────────────────────────────────────────────────────────────────────────
const PLACE_STYLE = "padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;";

function MetaLabel({ name }: { name: string }) {
  return <span className="result-card__meta-label">{name}</span>;
}

function CardMeta({ b }: { b: any }) {
  switch (b.kind) {
    case "buyer": return <button type="button" className="result-card__meta-item btn-intel-badge btn-intel-badge--buyer" title={"View Buyer Profile for " + s(b.name)} data-open-buyer={s(b.name)}>{s(b.display)}</button>;
    case "buyerArea": return <span className="result-card__meta-item badge" style={css(PLACE_STYLE)} title="The notice does not state where the work is; this is the buyer's area">{`📍 ${s(b.place)} (buyer's area)`}</span>;
    case "placeFrom": return <span className="result-card__meta-item badge" style={css(PLACE_STYLE)} title={"The notice does not state where the work is; this comes from its " + s(b.from)}>{`📍 ${s(b.place)} (${s(b.from)})`}</span>;
    case "place": return <span className="result-card__meta-item result-card__meta-item--place" title={"Notice location: " + s(b.location)}>{"📍 " + s(b.label)}</span>;
    case "unstated": return <span className="result-card__meta-item badge badge--unstated-location" style={css("background:#fff7ed; color:#c2410c; border:1px solid #ffedd5; " + PLACE_STYLE)} title="Notice does not state a specific UK county or region">📍 Location not stated</span>;
    case "distance": return <DistanceBadge d={b.badge} />;
    case "valueUnstated": return <ValueUnstated />;
    case "supplier": return <button type="button" className="result-card__meta-item btn-intel-badge btn-intel-badge--supplier" title={"View Supplier Intelligence for " + s(b.name)} data-open-supplier={s(b.name)}>{"Awarded to " + s(b.display)}</button>;
    case "findSuppliers": return <FindSuppliers cls="result-card__meta-item " auth={b.auth} title={b.title}>Supplier intel</FindSuppliers>;
    case "value": return <span className="result-card__meta-item" title="Estimated value"><MetaLabel name="Value" />{" " + s(b.text)}{b.fromDesc ? <FromDescription /> : null}</span>;
    case "procedure": return <span className="result-card__meta-item" title="Procedure"><MetaLabel name="Procedure" />{" " + s(b.text)}</span>;
    case "date": return <span className="result-card__meta-item" title={s(b.name)}><MetaLabel name={s(b.name)} />{" " + s(b.date)}</span>;
    case "edited": return <Edited />;
    case "status": return <span className="result-card__meta-item" title="Status"><MetaLabel name="Status" />{" " + s(b.text)}{b.corrects ? <>{" · "}<CorrectsLink c={b.corrects} /></> : null}</span>;
    default: return null;
  }
}

function ResultCard({ m }: { m: any }) {
  const t: Title = m.title;
  return (
    <article className={rowClass(m, "result-card", "result-card")} data-match-group-row={m.group || undefined} style={m.hidden ? { display: "none" } : undefined}>
      <div className="result-card__top">
        <SelectBox x={m.select} />
        <button className={"watchlist-btn result-card__watchlist-btn" + (m.watchlist ? " watchlist-btn--active" : "")} title={m.watchlist ? "Remove from watchlist" : "Add to watchlist"}>{m.watchlist ? "★" : "☆"}</button>
        <SourceBadge b={m.source} />
        {m.fit ? <span className="result-card__fit"><FitBadgeView f={m.fit.badge} />{m.fit.label ? <span className="fit-bar-label">{m.fit.label}</span> : null}</span> : null}
        <div className="result-card__spacer"></div>
        <div className="result-card__days"><DaysBadge d={m.days} /></div>
      </div>
      <a href={s(t.href)} className="result-card__title link">{t.error ? <PortalIssue /> : null}{s(t.text)}<MatchBadge match={m.match} /></a>
      <div className="result-card__meta">{m.meta.map((b: any, i: number) => <CardMeta key={i} b={b} />)}</div>
      <div className="result-card__track"><TrackBtn t={m.track} /></div>
    </article>
  );
}

// ── the list ───────────────────────────────────────────────────────────────────────────────────────────────────
type Group = { role: string; icon: string; label: string; count: number; collapsed: boolean };

function GroupHeader({ g, cols, card }: { g: Group; cols: number; card: boolean }) {
  const inner = (
    <>
      <span className={"match-group-chevron " + (g.collapsed ? "collapsed" : "")} data-match-group-chevron={s(g.role)}>▼</span>
      <span>{`${s(g.icon)} ${s(g.label)}`}</span>
      <span className="match-group-count">{s(g.count)}</span>
    </>
  );
  return card
    ? <div className="match-group-header-card" data-match-group-header={s(g.role)}>{inner}</div>
    : <tr className="match-group-header-row" data-match-group-header={s(g.role)}><td colSpan={cols}><div className="match-group-header-content">{inner}</div></td></tr>;
}

const QS_LABEL = css("font-size:12.5px;font-weight:600");

function EmptyState({ e }: { e: any }) {
  const g = e.suggest;
  return (
    <div className="empty-state">
      <div className="empty-state__icon">{s(e.icon)}</div>
      <div className="empty-state__title">{s(e.title)}</div>
      <div className="empty-state__msg">{s(e.msg)}</div>
      {e.actions.length ? (
        <div style={css("margin-top:14px")}>{e.actions.map((a: any, i: number) => (
          <button key={i} type="button" className="btn btn--sm" style={css("margin:0 4px 6px")} data-relax-filter={s(a.key)}>{s(a.label)}</button>
        ))}</div>
      ) : null}
      {g ? (
        <>
          {g.cta ? (
            <>
              <button type="button" className="btn btn--primary" style={css("margin:16px 0 4px;padding:10px 22px;font-size:14px")} data-suggested-search={s(g.cta.terms)} data-profile-name={s(g.name)}>{s(g.cta.label)}</button>
              <div style={css("font-size:12px;color:var(--muted,#64748b)")}>{s(g.cta.note)}</div>
            </>
          ) : null}
          <div className="empty-state__suggest" style={css("margin-top:16px")}>
            <div style={css("font-size:12px;color:var(--muted,#64748b);margin-bottom:8px")}>{s(g.intro)}</div>
            {g.words.map((w: string, i: number) => (
              <button key={i} type="button" className="btn btn--sm" style={css("margin:0 4px 4px 0")} data-suggested-search={s(w)} data-profile-name={s(g.name)}>{s(w)}</button>
            ))}
          </div>
        </>
      ) : null}
      {e.form ? (
        <form id="qsForm" className="qs" style={css("margin:18px auto 0;max-width:420px;text-align:left;display:grid;gap:10px")}>
          <label style={QS_LABEL}>{"Company name "}
            <input id="qsName" className="input" style={css("width:100%;margin-top:4px")} maxLength={100} placeholder="e.g. Acme Facilities Ltd" autoComplete="organization" required /></label>
          <label style={QS_LABEL}>{"What do you sell? "}
            <textarea id="qsSell" className="input" style={css("width:100%;margin-top:4px;min-height:64px")} maxLength={600} placeholder="e.g. commercial cleaning, grounds maintenance, security guarding" required></textarea></label>
          <label style={QS_LABEL}>{"Where do you work? "}
            <select id="qsWhere" className="input" style={css("width:100%;margin-top:4px")}>
              <option value="">Anywhere in the UK</option>
              <option>England</option><option>Scotland</option><option>Wales</option><option>Northern Ireland</option><option>Ireland</option>
            </select></label>
          <button type="submit" id="qsGo" className="btn btn--primary" style={css("padding:10px 22px;font-size:14px")}>Show me matching tenders</button>
          <div id="qsErr" style={css("font-size:12px;color:#b91c1c")} role="alert"></div>
          <button type="button" id="btnEmptyStateCreateProfile" className="btn btn--sm" style={css("justify-self:start;background:none;border:0;color:var(--muted,#64748b);text-decoration:underline;padding:0")}>Or fill in the full company profile</button>
        </form>
      ) : null}
    </div>
  );
}

/** Unique React keys for the rows: a tender's key, or with a count when the same tender is listed twice */
function rowKeys(items: any[]): string[] {
  const seen = new Map<string, number>();
  return items.map((it) => {
    const k = it.group ? "group:" + it.group.role : "row:" + s(it.row.key);
    const n = seen.get(k) || 0;
    seen.set(k, n + 1);
    return n ? `${k}#${n}` : k;
  });
}

type List = { view: string; cols: number; items: any[]; empty: any };

/** resultsListHtml() for the table body. No fresh key: ticking a row or opening it redraws only what changed. */
export function SearchRows({ cols, items, empty }: List) {
  if (empty) return <tr><td colSpan={cols}><EmptyState e={empty} /></td></tr>;
  const keys = rowKeys(items);
  return <>{items.map((it, i) => it.group ? <GroupHeader key={keys[i]} g={it.group} cols={cols} card={false} /> : <ResultRow key={keys[i]} m={it.row} />)}</>;
}

/** resultsListHtml() for the cards */
export function SearchCards({ items, empty }: List) {
  if (empty) return <EmptyState e={empty} />;
  const keys = rowKeys(items);
  return <>{items.map((it, i) => it.group ? <GroupHeader key={keys[i]} g={it.group} cols={0} card /> : <ResultCard key={keys[i]} m={it.row} />)}</>;
}

type Pager = { total: string; start: string; end: string; totalPages: number; cur: number; size: string; pages: number[] };

/** paginationHtml() */
export function SearchPager(m: Pager) {
  return (
    <>
      <div className="pg-info">{" Showing "}<strong>{`${s(m.start)}–${s(m.end)}`}</strong>{" of "}<strong>{s(m.total)}</strong>{" tenders "}</div>
      <div className="pg-controls">
        <div className="pg-size-wrap">
          <label htmlFor="pgPageSizeSelect" className="pg-label">Per page:</label>
          <select key={"size:" + m.size} id="pgPageSizeSelect" className="pg-select" defaultValue={m.size}>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="all">All</option>
          </select>
        </div>
        <div className="pg-nav">
          <button type="button" className="pg-nav-btn" id="pgFirst" disabled={m.cur <= 1} title="First page">« First</button>
          <button type="button" className="pg-nav-btn" id="pgPrev" disabled={m.cur <= 1} title="Previous page">‹ Prev</button>
          <div className="pg-numbers">{m.pages.map((p, i) => p === 0
            ? <span key={"dots" + i} className="pg-dots">…</span>
            : <button key={p} type="button" className={"pg-btn" + (p === m.cur ? " pg-btn--active" : "")} data-page={p}>{s(p)}</button>)}</div>
          <button type="button" className="pg-nav-btn" id="pgNext" disabled={m.cur >= m.totalPages} title="Next page">Next ›</button>
          <button type="button" className="pg-nav-btn" id="pgLast" disabled={m.cur >= m.totalPages} title="Last page">Last »</button>
        </div>
        <div className="pg-jump-wrap">
          <span className="pg-label">Page</span>
          {/* drawn again when the page changes, so the box shows the page the list is on */}
          <input key={`jump:${m.cur}:${m.totalPages}`} type="number" id="pgJumpInput" className="pg-jump-input" min="1" max={s(m.totalPages)} defaultValue={s(m.cur)} />
          <span className="pg-label">{"of " + s(m.totalPages)}</span>
        </div>
      </div>
    </>
  );
}

type Dup = { title: string; url: string; meta: string; twin: { title: string; portal: string; why: string } };

/** possibleDuplicatesHtml(): the inside of the <details> */
export function SearchDups({ items }: { items: Dup[] }) {
  return (
    <>
      <summary>{`${items.length} possible duplicate${items.length === 1 ? "" : "s"} on other portals (not counted in the results)`}</summary>
      <ul>{items.map((r, i) => (
        <li key={i}>
          {r.url ? <a href={s(r.url)} target="_blank" rel="noopener">{s(r.title)}</a> : s(r.title)}
          {" "}<span className="possible-dups__meta">{s(r.meta)}</span>
          <div className="possible-dups__why">{`Maybe the same as “${s(r.twin.title)}” on ${s(r.twin.portal)}: ${s(r.twin.why)}`}</div>
        </li>
      ))}</ul>
    </>
  );
}
