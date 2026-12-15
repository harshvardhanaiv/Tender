// The buyer workspace's other pages (buyer-workspace.html): the dashboard, followed categories, My organisation, the
// side drawer (Insights, Company profile, Similar suppliers) and the card shown when a page cannot load.
// web/buyer-workspace.js builds each model (dashboardModel, watchlistModel, settingsModel, orgResultsModel, the drawer
// models, errorModel) and draws it here through TFDraw, or with its *ViewHtml() views when React is not loaded; both draw
// the same HTML. Clicks go to the page's own listener on document (data-action); the search boxes keep the old code's
// own listeners, so the pages that have one are drawn afresh each time (as the old innerHTML did).
import { AwardLine, Picker, Skeleton, ValueCell, type Award } from "./BuyerRadar";
import { keepOut } from "./foreign";
import type { ReactNode } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Named = { name: string; sub: string };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="bw-drawer__section"><h3>{title}</h3>{children}</section>;
}

function NamedList({ rows }: { rows: Named[] }) {
  return <ul className="bw-detail-list">{rows.map((s, i) => <li key={i}>{s.name}<span className="bw-sub">{s.sub}</span></li>)}</ul>;
}

function Awards({ awards }: { awards: Award[] }) {
  return <ul className="bw-detail-list">{awards.map((a, i) => <AwardLine key={i} a={a} />)}</ul>;
}

function InsightFacts({ m }: { m: any }) {
  return (
    <>
      {m.stats ? (
        <div className="bw-drawer__stats">
          {m.stats.map((s: any) => (
            <div className="bw-stat" key={s.label}>
              <div className="bw-stat__label">{s.label}</div>
              <div className="bw-stat__value bw-stat__value--sm">{s.value == null ? <span className="bw-faint">Not published</span> : s.value}</div>
              {s.sub && <div className="bw-stat__hint">{s.sub}</div>}
            </div>
          ))}
        </div>
      ) : (
        <div className="bw-note bw-note--info">The full buyer profile could not be loaded, so only this category’s figures are shown.</div>
      )}
      <Section title={m.category}>
        <p className="bw-hint" style={{ margin: "0 0 6px" }}>{m.summary}</p>
        <Awards awards={m.awards} />
        {m.more && <p className="bw-hint">{m.more}</p>}
      </Section>
      {m.suppliers && <Section title="Main suppliers"><NamedList rows={m.suppliers} /></Section>}
      {m.sectors && <Section title="Frequent sectors"><NamedList rows={m.sectors} /></Section>}
      {m.history && <Section title="Recent award history (all categories)"><Awards awards={m.history} /></Section>}
    </>
  );
}

function InsightNarrative({ m }: { m: any }) {
  const head = "AI insight";
  if (m.kind === "wait") return <Section title={head}><div className="bw-insight bw-insight--wait" role="status">Writing a summary from the figures in this panel…</div></Section>;
  if (m.kind === "text") {
    return (
      <Section title={head}>
        <div className="bw-insight">
          <p>{m.narrative}</p>
          <p className="bw-hint" style={{ margin: "8px 0 0" }}>Written by {m.provider} from published award notices only. Check the figures against the contracts listed here.</p>
          {m.basis.length > 0 && (
            <details className="bw-insight__basis"><summary>Facts it was given</summary><ul>{m.basis.map((f: string, i: number) => <li key={i}>{f}</li>)}</ul></details>
          )}
        </div>
      </Section>
    );
  }
  if (m.kind === "thin") return <Section title={head}><div className="bw-note bw-note--info" style={{ margin: 0 }}>{m.message}</div></Section>;
  return <Section title={head}><p className="bw-hint" style={{ margin: 0 }}>{m.message} The figures above are unaffected.</p></Section>;
}

function ProfileButton({ p }: { p: { id: string; name: string } | null }) {
  if (!p) return null;
  return <button className="bw-link bw-link-btn" type="button" data-action="company-profile" data-supplier-id={p.id} data-name={p.name}>Company profile</button>;
}

function RatingCard({ m }: { m: any }) {
  const head = <div className="bw-stat__label">{m.label}</div>;
  if (!m.ok) {
    return (
      <div className="bw-stat">
        {head}
        <div className="bw-stat__value bw-stat__value--sm bw-faint">–</div>
        <div className="bw-stat__hint">{m.note}</div>
        {m.why && <div className="bw-stat__hint">{m.why}</div>}
      </div>
    );
  }
  return (
    <div className="bw-stat">
      {head}
      <div className="bw-stat__value">{m.rating}{" "}<small>/ 5</small></div>
      <div className="bw-stat__hint">{m.count}{m.link && <>{" "}<a className="bw-link" href={m.link} target="_blank" rel="noopener noreferrer">View</a></>}</div>
    </div>
  );
}

function CompanyNumber({ n }: { n: { text: string; link: string | null } }) {
  return n.link ? <a className="bw-link" href={n.link} target="_blank" rel="noopener noreferrer">{n.text}</a> : <>{n.text}</>;
}

function PlainList({ rows }: { rows: Named[] }) {
  return <ul className="bw-plainlist">{rows.map((r, i) => <li key={i}><span className="bw-name">{r.name}</span><span className="bw-sub">{r.sub}</span></li>)}</ul>;
}

function CompanyProfile({ m }: { m: any }) {
  const h = m.house;
  let house: ReactNode;
  if (h.kind === "uncertain") {
    house = (
      <div className="bw-empty">
        <strong>Companies House: match uncertain</strong>
        No registration number is held for {h.supplier}, and the closest registered name, {h.name} (<CompanyNumber n={h.number} />{h.status ? `, ${h.status}` : null}), is not the same name. It may be a different company, so its details are not shown.
      </div>
    );
  } else if (h.kind === "none") {
    house = <div className="bw-empty"><strong>Companies House</strong>{h.note}</div>;
  } else {
    house = (
      <>
        <div className="bw-table-wrap">
          <table className="bw-table">
            <tbody>
              <tr><th scope="row">Company</th><td>{h.name} (<CompanyNumber n={h.number} />)</td></tr>
              {h.facts.map(([k, v]: [string, string]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
            </tbody>
          </table>
        </div>
        {h.byName && <p className="bw-hint">Matched to Companies House by name (high confidence), as no registration number is held.</p>}
        <h3 className="bw-drawer__sub">Latest filings</h3>
        {h.filings == null ? <p className="bw-hint">Filing history unavailable right now.</p>
          : h.filings.length ? <PlainList rows={h.filings} /> : <p className="bw-hint">No filings returned.</p>}
        <h3 className="bw-drawer__sub">Owners (persons with significant control)</h3>
        {h.owners == null ? <p className="bw-hint">Owners unavailable right now.</p>
          : h.owners.length ? <><PlainList rows={h.owners} />{h.ceased && <p className="bw-hint">{h.ceased}</p>}</>
          : <p className="bw-hint">No persons with significant control are registered.</p>}
      </>
    );
  }
  return (
    <>
      <div className="bw-grid bw-grid--1"><RatingCard m={m.google} /></div>
      {house}
      <p className="bw-hint">Sources: Companies House and Google Places. Shown as published, not verified by TenderFlow.</p>
    </>
  );
}

function SimilarSuppliers({ m }: { m: any }) {
  if (!m.rows.length) {
    return (
      <>
        <p className="bw-hint">{m.basis}</p>
        <div className="bw-empty"><strong>No similar suppliers found</strong>Even with all public bodies and wider CPV codes, no other supplier in {m.cat} has awards under the same kind of work.</div>
      </>
    );
  }
  return (
    <>
      {m.widened && <div className="bw-note" role="status">Few similar suppliers matched your current filters, so this list uses {m.widened}.</div>}
      <p className="bw-hint" style={{ marginTop: 0 }}>{m.basis}</p>
      <div className="bw-table-wrap">
        <table className="bw-table bw-table--stack">
          <thead><tr><th>Supplier</th><th className="num" title="Awards under the shared CPV classes">Awards</th><th className="num" title="Published value of those awards, framework ceilings excluded">Value</th><th className="num">Buyers</th></tr></thead>
          <tbody>
            {m.rows.map((r: any, i: number) => (
              <tr key={i}>
                <td className="bw-cell-main" data-label="Supplier"><span className="bw-name">{r.name}</span>{r.cpv && <span className="bw-sub">{r.cpv}</span>}<ProfileButton p={r.profile} /></td>
                <td className="num" data-label="Awards">{r.awards}{r.of && <span className="bw-sub">{r.of}</span>}</td>
                <td className="num" data-label="Value">{r.value ? r.value : <span className="bw-faint">–</span>}</td>
                <td className="num" data-label="Buyers">{r.buyers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="bw-hint">{m.shown}Values are published notice values, not invoiced spend.</p>
    </>
  );
}

function NotAwardedList({ g }: { g: any }) {
  return (
    <>
      <ul className="bw-plainlist">
        {g.rows.map((r: any, i: number) => <li key={i}><span className="bw-name">{r.name}</span>{r.sub && <span className="bw-sub">{r.sub}</span>}<ProfileButton p={r.profile} /></li>)}
      </ul>
      {g.more && (g.more.button
        ? <p className="bw-hint">{g.more.text}{" "}<button type="button" className="bw-link bw-link-btn" style={{ display: "inline" }} data-action="not-awarded-more">Show more</button></p>
        : <p className="bw-hint">{g.more.text}</p>)}
    </>
  );
}

function NotAwarded({ m }: { m: any }) {
  const el = m.elsewhere, rg = m.registered;
  return (
    <>
      <p className="bw-hint" style={{ marginTop: 0 }}>Suppliers with no award in {m.cat}. Both lists come from the supplier register and the published notices.</p>
      <h3 className="bw-drawer__sub" style={{ marginTop: 6 }}>Awarded elsewhere, none in this category</h3>
      <p className="bw-hint" style={{ marginTop: 0 }}>Have notices under related CPV groups{m.groups}, so they work nearby.</p>
      {el.kind === "nogroups" ? <p className="bw-hint">This category is defined by search words only, so there is no CPV group to look under.</p>
        : el.kind === "list" ? <NotAwardedList g={el} /> : <p className="bw-hint">No other supplier has notices under the related CPV groups.</p>}
      <h3 className="bw-drawer__sub">Registered, no awards anywhere</h3>
      <p className="bw-hint" style={{ marginTop: 0 }}>Matched to this category by words in the company name only ({m.terms}), so a name can mislead.</p>
      {rg.kind === "noterms" ? <p className="bw-hint">No words in this category to match company names on.</p>
        : rg.kind === "list" ? <NotAwardedList g={rg} /> : <p className="bw-hint">No registered supplier without awards has these words in its name.</p>}
    </>
  );
}

const SIMILAR_TABS = [["awarded", "Awarded"], ["notawarded", "Not awarded"]];

/** The side drawer's body */
export function Drawer({ m }: { m: any }) {
  if (m.kind === "loading") return <Skeleton rows={3} />;
  if (m.kind === "error") return <div className="bw-note bw-note--bad">{m.message}</div>;
  if (m.kind === "insights") return <><InsightFacts m={m.facts} /><InsightNarrative m={m.narrative} /></>;
  if (m.kind === "profile") return <CompanyProfile m={m.profile} />;
  const inner = m.inner;
  return (
    <>
      <div className="bw-tabs" role="tablist" aria-label="Supplier groups">
        {SIMILAR_TABS.map(([id, label]) => <button key={id} type="button" role="tab" className="bw-tab" data-action="similar-tab" data-tab={id} aria-selected={m.tab === id}>{label}</button>)}
      </div>
      <div role="tabpanel">
        {inner.kind === "awarded" ? <SimilarSuppliers m={inner.list} /> : inner.kind === "notawarded" ? <NotAwarded m={inner.list} /> : <Drawer m={inner} />}
      </div>
    </>
  );
}

function GettingStarted({ m }: { m: any }) {
  return (
    <section className="bw-gs" aria-label="Getting started">
      <div className="bw-gs__top">
        <h2>Get started</h2><span>{m.done} of {m.total} done</span>
        <div className="bw-gs__bar" role="progressbar" aria-valuemin={0} aria-valuemax={m.total} aria-valuenow={m.done}><i style={{ width: m.width }}></i></div>
        <button type="button" className="bw-gs__x" data-action="gs-hide" aria-label="Hide getting started" title="Hide">×</button>
      </div>
      <ol className="bw-gs__list">
        {m.steps.map((x: any) => (
          <li key={x.key} className={"bw-gs__step" + (x.done ? " is-done" : "") + (x.next ? " is-next" : "")}>
            <a {...(x.done ? { tabIndex: -1, "aria-disabled": "true" } : { href: x.href })}>
              <span className="bw-gs__tick">{x.done ? "✓" : x.number}</span><span><b>{x.title}</b><small>{x.hint}</small></span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RenewalsTable({ rows }: { rows: any[] }) {
  return (
    <div className="bw-table-wrap">
      <table className="bw-table bw-table--stack">
        <thead><tr><th>Contract</th><th className="num">Value</th><th>Ends</th><th>Route</th><th></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="bw-cell-main" data-label="Contract">
                <span className="bw-name">{r.link ? <a className="bw-link" href={r.link} target="_blank" rel="noopener noreferrer">{r.title}</a> : r.title}</span>
                <span className="bw-sub">{r.supplier}</span>
              </td>
              <td className="num" data-label="Value"><ValueCell v={r.value} /></td>
              <td data-label="Ends">{r.ends}<span className="bw-sub">{r.days}</span></td>
              <td data-label="Route"><span className="bw-badge">{r.route}</span></td>
              <td className="num">
                <button className="bw-btn bw-btn--sm" type="button" data-action="plan-from" data-title={r.plan.title} data-cpv={r.plan.cpv} data-value={r.plan.value}
                  data-term={r.plan.term} data-incumbent={r.plan.incumbent}>Plan engagement</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActivityTable({ rows }: { rows: any[] }) {
  return (
    <div className="bw-table-wrap">
      <table className="bw-table bw-table--stack">
        <thead><tr><th>Buyer</th><th>Category</th><th>Supplier</th><th className="num">Value</th><th>Awarded</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="bw-cell-main" data-label="Buyer"><span className="bw-name">{r.buyer}</span><span className="bw-sub">{r.title}</span></td>
              <td data-label="Category">{r.category ? <a className="bw-link" href={r.category.href}>{r.category.label}</a> : "–"}</td>
              <td data-label="Supplier">{r.supplier}</td>
              <td className="num" data-label="Value"><ValueCell v={r.value} /></td>
              <td data-label="Awarded">{r.signed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ s }: { s: any }) {
  const inner = <><div className="bw-stat__label">{s.label}</div><div className="bw-stat__value">{s.value}</div><div className="bw-stat__hint">{s.hint}</div></>;
  return s.href ? <a href={s.href} className="bw-stat bw-stat--link">{inner}</a> : <div className="bw-stat">{inner}</div>;
}

export function Dashboard({ m }: { m: any }) {
  const head = <div className="bw-head"><h1>Dashboard</h1><p>{m.intro}</p></div>;
  if (m.loading) return <div className="bw-page">{head}<Skeleton rows={4} /></div>;
  return (
    <div className="bw-page">
      {head}
      {m.gs && <GettingStarted m={m.gs} />}
      {m.chooseOrg && (
        <div className="bw-note bw-note--info">
          <strong>Choose your organisation.</strong>{" It lets TenderFlow show the contracts you have ending soon and compare you with similar buyers. "}
          <a className="bw-link" href="#/settings">Choose it now</a>
        </div>
      )}
      <div className="bw-grid bw-grid--4">{m.stats.map((s: any) => <Stat key={s.label} s={s} />)}</div>
      {m.renewals && (
        <div className="bw-card">
          <h2 className="bw-card__title">Contracts ending in the next 6 months</h2>
          <p className="bw-card__sub">Your own awards that publish an end date. Planning market engagement early gives you time to shape the next specification.</p>
          {m.renewals.rows.length ? <RenewalsTable rows={m.renewals.rows} /> : <div className="bw-empty">None of your published awards end in the next six months.</div>}
          {m.renewals.more && <p className="bw-hint">{m.renewals.more}</p>}
        </div>
      )}
      {m.activity && (
        <div className="bw-card">
          <h2 className="bw-card__title">Recent awards by peers in your followed categories</h2>
          <p className="bw-card__sub">Buyers of the same type as you, awarded in the last six months.</p>
          {m.activity.rows.length ? <ActivityTable rows={m.activity.rows} /> : <div className="bw-empty">{m.activity.empty}</div>}
        </div>
      )}
      <div className="bw-card bw-card--soft">
        <div className="bw-head__row">
          <div>
            <h2 className="bw-card__title">Planning a new purchase?</h2>
            <p className="bw-card__sub" style={{ margin: 0 }}>See which buyers like you have bought it, from whom, and for roughly what, before you write the spec.</p>
          </div>
          <a className="bw-btn bw-btn--primary" href="#/radar">Open Market Radar</a>
        </div>
      </div>
      {m.recent.length > 0 && (
        <div className="bw-card">
          <h2 className="bw-card__title">Recent engagements</h2>
          <ul className="bw-detail-list">
            {m.recent.map((e: any) => (
              <li key={e.id}>
                <a className="bw-link" href={`#/engagements/${e.id}`}>{e.title}</a>{" "}<span className="bw-badge">{e.status}</span>{" "}<span className="bw-faint">{e.updated}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const ROW = { display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" } as const;

export function Watchlist({ m }: { m: any }) {
  return (
    <div className="bw-page">
      <div className="bw-head">
        <h1>Followed categories</h1>
        <p>Categories you follow feed the peer activity on your dashboard. You can follow up to 12.</p>
      </div>
      <div className="bw-card"><h2 className="bw-card__title">Follow a category</h2><Picker id="watchPicker" placeholder="Search a category or CPV code…" /></div>
      <div className="bw-card">
        <h2 className="bw-card__title">You follow {m.count}</h2>
        {m.items.length ? (
          <ul className="bw-detail-list">
            {m.items.map((c: any) => (
              <li key={c.key} style={ROW}>
                <a className="bw-link" href={c.href}>{c.label}</a>
                <button className="bw-btn bw-btn--sm" data-action="unfollow" data-key={c.key}>Stop following</button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="bw-empty"><strong>Nothing followed yet</strong>Search above, or follow a category from Market Radar.</div>
        )}
      </div>
    </div>
  );
}

export function Settings({ m }: { m: any }) {
  return (
    <div className="bw-page">
      <div className="bw-head">
        <h1>My organisation</h1>
        <p>Tell TenderFlow which buyer you work for. It is used to find the buyers you are compared with, list your own contracts that are ending, and fill in new engagements.</p>
      </div>
      <div className="bw-card">
        <h2 className="bw-card__title">Current organisation</h2>
        {m.org ? (
          <>
            <p style={{ margin: "0 0 4px" }}><b>{m.org.name}</b></p>
            <p className="bw-card__sub" style={{ margin: 0 }}>{m.org.sub}</p>
            <div className="bw-actions"><button className="bw-btn bw-btn--sm" data-action="org-clear">Clear</button></div>
          </>
        ) : <p className="bw-card__sub" style={{ margin: 0 }}>None chosen yet.</p>}
      </div>
      <div className="bw-card">
        <h2 className="bw-card__title">Find your organisation</h2>
        <p className="bw-card__sub">Search by name, for example “Camden” or “Leeds City Council”.</p>
        <input className="bw-input" id="orgSearch" type="search" placeholder="Start typing a buyer's name" autoComplete="off" aria-label="Search for your organisation" />
        {/* the old code draws the matches into this element (OrgResults through TFDraw, or its HTML) */}
        <div id="orgResults" style={{ marginTop: 12 }} ref={keepOut}></div>
      </div>
      <p className="bw-hint">Your organisation is stored with your account and is not shown to other users. Peer comparisons use published award notices only.</p>
    </div>
  );
}

export function OrgResults({ m }: { m: any }) {
  if (m.kind === "blank") return null;
  if (m.kind === "error") return <div className="bw-note bw-note--bad">{m.message}</div>;
  if (m.kind === "none") return <div className="bw-empty">No buyers match that name.</div>;
  return (
    <ul className="bw-detail-list">
      {m.rows.map((o: any, i: number) => (
        <li key={i} style={ROW}>
          <span><b>{o.name}</b>{" "}<span className="bw-sub">{o.sub}</span></span>
          <button className="bw-btn bw-btn--sm bw-btn--primary" data-action="org-use" data-name={o.raw}>Use this organisation</button>
        </li>
      ))}
    </ul>
  );
}

/** The card that takes the page when it cannot be shown */
export function ErrorCard({ m }: { m: { title: string; message: string; retry: boolean } }) {
  return (
    <div className="bw-page">
      <div className="bw-card">
        <div className="bw-empty">
          <strong>{m.title}</strong>{m.message}{m.retry && " "}
          {m.retry && <div className="bw-actions" style={{ justifyContent: "center" }}><button className="bw-btn" data-action="retry">Try again</button></div>}
        </div>
      </div>
    </div>
  );
}
