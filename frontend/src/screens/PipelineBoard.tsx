// Pipeline board (the Pipeline page body): alerts banner, tenders with no company, stats, the deadlines / high-fit
// accordion and the stage columns. Draws exactly the markup of pipelineBoardHtml() in js/app/19-pipeline-dashboard.js
// from the same model (pipelineBoardModel()); the old code reads the state, and wires drag and drop and the buttons.
/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v));
const STAGES = ["watching", "bidding", "submitted", "won", "lost"];
const STAGE_LABEL: Record<string, string> = { watching: "Watching", bidding: "Bidding", submitted: "Submitted", won: "Won", lost: "Lost" };

type Ent = { kind: string; key: string; name: string; display: string; from: string };
type Group = { latest: { message: string }; all: { message: string }[] };
type Card = { key: string; stage: string; title: string; auth: string; notes: string; nocompany: boolean; source: string; company: string;
  addedFrom: string; fit: { score: number; band: string; ai: boolean; label: string } | null;
  days: { left: number; closed: string } | null; dlNote?: string; prog: { done: number; total: number } | null; alerts: Group[] | null;
  companySelect: { cur: string; names: string[] } | null };
export type BoardModel = any;

function CompanyOptions({ names, none }: { names: string[]; none?: string }) {
  return <><option value="">{none || "No company"}</option>{names.map((n, i) => <option key={i} value={n}>{n}</option>)}</>;
}

function Banner({ b }: { b: any }) {
  return (
    <details className="deep-alert-banner" id="deepAlertBanner" open={b.open || undefined}>
      <summary style={{ fontWeight: 700, cursor: "pointer" }}>{`Must not miss: ${b.count} alert${b.count === 1 ? "" : "s"} on tenders you are tracking`}</summary>
      <div style={{ marginTop: "6px" }}>{b.rows.map((r: any, i: number) => (
        <div key={i} style={{ display: "flex", gap: "8px", alignItems: "flex-start", marginBottom: "4px" }}>
          <span>⚠</span>
          <div style={{ flex: 1 }}>
            <button type="button" className="dash-profile-link" data-deep-alert-open={str(r.key)} style={{ fontWeight: 700 }}>{str(r.title)}</button>
            <div style={{ fontSize: "12px" }}>{str(r.message)}</div>
            {r.history ? (
              <details style={{ fontSize: "11.5px", marginTop: "2px" }}>
                <summary style={{ cursor: "pointer" }}>{`Changed ${r.history.length} times: see every change`}</summary>
                {r.history.map((x: string, j: number) => <div key={j}>{str(x)}</div>)}
              </details>
            ) : null}
          </div>
          {r.ids ? <button type="button" className="btn" style={{ fontSize: "11px", padding: "1px 8px" }} data-deep-alert-dismiss={r.ids}>Dismiss</button> : null}
        </div>
      ))}</div>
    </details>
  );
}

function NoCompany({ nc }: { nc: any }) {
  const n = nc.items.length;
  return (
    <div className="dash-nocompany" role="note">
      <div className="dash-nocompany__head">
        <span>⚠ <strong>{n}</strong>{` tracked tender${n === 1 ? " has" : "s have"} no company set.`}</span>
        {" "}<span className="dash-nocompany__hint">{`${nc.many ? "Pick a company for each tender below, or tick several and set them together." : "Pick the company below."} Cards without a company are outlined on the board.`}</span>
      </div>
      <ul className="dash-nocompany__list">{nc.items.map((i: any, k: number) => (
        <li key={k} className="dash-nocompany__row">
          <label className="dash-nocompany__tick"><input type="checkbox" data-nocompany-tick="" value={str(i.key)} defaultChecked aria-label={`Tick ${str(i.title)}`} /></label>
          {" "}<button type="button" className="dash-nocompany__title" data-nocompany-goto={str(i.key)} title="Show this tender's card">{str(i.title) + (i.buyer ? " " : "")}{i.buyer ? <span className="dash-nocompany__buyer">{`· ${i.buyer}`}</span> : null}</button>
          {" "}<select className="dash-nocompany__pick" data-nocompany-one={str(i.key)} aria-label={`Company for ${str(i.title)}`}><CompanyOptions names={nc.names} none="Choose a company" /></select>
        </li>
      ))}</ul>
      <div className="dash-nocompany__bulk">
        {n > 1 ? <label><input type="checkbox" data-nocompany-all="" defaultChecked /> All</label> : null}
        {" "}<label><span>Set ticked (<span data-nocompany-count="">{n}</span>) to</span> <select id="pipelineNoCompanyPick" className="tf-chip tf-chip--select"><CompanyOptions names={nc.names} none="Choose a company" /></select></label>
        {" "}<button type="button" className="btn btn--small btn--secondary" data-set-no-company="">Apply to ticked</button>
      </div>
    </div>
  );
}

const ProfilePrompt = () => <button type="button" className="dash-profile-link" id="dashBtnCreateProfile">Set up a company profile to get fit scores</button>;

function Stats({ m }: { m: any }) {
  const st = m.stats;
  if (m.entityOnly) {
    return (
      <div className="dash-stats">
        <div className="dash-stat"><span className="dash-stat__num">{st.entity.n}</span><span className="dash-stat__label">{`Watched ${m.kind === "buyer" ? "buyers" : "suppliers"}`}</span></div>
        <div className="dash-stat"><span className="dash-stat__num">{st.entity.week}</span><span className="dash-stat__label">Added in 7 days</span></div>
        <div className="dash-stat"><span className="dash-stat__num">{st.entity.sources}</span><span className="dash-stat__label">Sources</span></div>
        <div className="dash-stat"><span className="dash-stat__num">{st.entity.notes}</span><span className="dash-stat__label">With notes</span></div>
      </div>
    );
  }
  return (
    <div className="dash-stats">
      <div className="dash-stat"><span className="dash-stat__num">{st.tracked}</span><span className="dash-stat__label">Tracked tenders</span></div>
      {st.watched != null ? <div className="dash-stat" title="Buyers and suppliers you watch; they sit in the Watching column with your tenders"><span className="dash-stat__num">{st.watched}</span><span className="dash-stat__label">Watched buyers &amp; suppliers</span></div> : null}
      <div className="dash-stat dash-stat--urgent"><span className="dash-stat__num">{st.urgent7}</span><span className="dash-stat__label">Deadline ≤7 days</span></div>
      <div className="dash-stat"><span className="dash-stat__num">{st.bidding}</span><span className="dash-stat__label">Bidding</span></div>
      <div className="dash-stat dash-stat--fit"><span className="dash-stat__num">{st.highFit}</span><span className="dash-stat__label">Good fit (80+)</span>{m.profilePrompt ? <ProfilePrompt /> : null}</div>
    </div>
  );
}

function ListItem({ k, lead, title, meta }: { k: string; lead: React.ReactNode; title: string; meta: string }) {
  return (
    <button type="button" className="dash-list__item" data-key={str(k)}>
      {lead}{" "}
      <span className="dash-list__info"><span className="dash-list__title">{str(title)}</span>{" "}<span className="dash-list__meta">{str(meta)}</span></span>
    </button>
  );
}

function Part({ p }: { p: any }) {
  if (p.recent) {
    return <div className="dash-list">{p.recent.map((w: Ent, i: number) => (
      <button key={i} type="button" className="dash-list__item" data-open-watched="1" data-kind={str(w.kind)} data-key={str(w.key)} data-name={str(w.name)}>
        <span className="dash-list__info"><span className="dash-list__title">{str(w.display)}</span><span className="dash-list__meta">{`+ ${str(w.from)}`}</span></span>
      </button>
    ))}</div>;
  }
  if (p.urgent) {
    return <div className="dash-list">{p.urgent.map((it: any, i: number) => (
      <ListItem key={i} k={it.key} title={it.title} meta={it.meta} lead={<span className={`dash-list__days ${it.days <= 7 ? "dash-list__days--urgent" : ""}`}>{`${it.days}d`}</span>} />
    ))}</div>;
  }
  return (
    <>
      <div className="dash-acc__note">{`Showing ${p.highFit.length} of ${p.total}` + (p.total > 5 ? " " : "")}{p.total > 5 ? <button type="button" className="dash-profile-link" id="dashToggleHighFit">{p.showAll ? "Show top 5" : `Show all ${p.total}`}</button> : null}</div>
      <div className="dash-list">{p.highFit.map((it: any, i: number) => (
        <ListItem key={i} k={it.key} title={it.title} meta={it.meta} lead={<span className={`fit-badge fit-badge--${it.band}`}>{it.score}</span>} />
      ))}</div>
    </>
  );
}

function AlertStrip({ groups }: { groups: Group[] }) {
  const times = (g: Group) => (g.all.length > 1 ? <>{" "}<span className="deep-alert-strip__n">{`changed ${g.all.length} times`}</span></> : null);
  const top = groups[0];
  return (
    <details className="deep-alert-strip">
      <summary title="Click to see what changed">⚠ <span className="deep-alert-strip__t">{str(top.latest.message)}</span>{times(top)}
        {groups.length > 1 ? <>{" "}<span className="deep-alert-strip__n">{`+${groups.length - 1} other change${groups.length === 2 ? "" : "s"}`}</span></> : null}</summary>
      <div className="deep-alert-strip__all">{groups.map((g, i) => (
        <div key={i}><strong>{str(g.latest.message)}</strong>{times(g)}
          {g.all.length > 1 ? (
            <details className="deep-alert-strip__history"><summary>{`Earlier changes (${g.all.length - 1})`}</summary>
              {g.all.slice(0, -1).reverse().map((a, j) => <div key={j}>{str(a.message)}</div>)}</details>
          ) : null}
        </div>
      ))}</div>
    </details>
  );
}

function TenderCard({ c }: { c: Card }) {
  const sel = c.companySelect;
  return (
    <div className={"dash-card" + (c.nocompany ? " dash-card--nocompany" : "")} data-key={str(c.key)} data-stage={str(c.stage)} draggable="true">
      <div className="dash-card__top" style={{ display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
        {c.source ? <span className="dash-card__source" title={`Portal: ${c.source}`} style={{ fontSize: "9.5px", fontWeight: 600, color: "var(--muted)", background: "var(--surface-2,#f1f5f9)", padding: "1px 5px", borderRadius: "4px", border: "1px solid var(--border,#e2e8f0)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "110px" }}>{c.source}</span> : null}
        {c.company ? <span className="dash-card__company" title={`Tracked for ${c.company}`}>{c.company}</span> : null}
        {c.addedFrom ? <span className="dash-card__from" title="Where you added this lead">{`+ ${c.addedFrom}`}</span> : null}
        {c.fit ? <span className={`fit-badge fit-badge--${c.fit.band}`} title={`${c.fit.ai ? "AI fit check" : "Keyword match (rough guide)"}: ${c.fit.score}/100`}>{`${str(c.fit.label)} ${c.fit.ai ? "★ " : ""}${c.fit.score}`}</span> : null}
        {c.days ? <span className={`dash-card__days ${c.days.left <= 7 ? "dash-card__days--urgent" : ""}`}>{c.days.left >= 0 ? (c.days.left === 0 ? "Due today" : c.days.left + "d left") : "Closed " + c.days.closed}</span> : null}
        {c.dlNote ? <span className="dash-card__dlnote" title={c.dlNote}>{c.dlNote}</span> : null}
        {c.prog ? <span className={"deep-prog-chip" + (c.prog.done >= c.prog.total ? " deep-prog-chip--full" : "")} title="Response steps ticked off in Deep analysis">{`✔ ${c.prog.done}/${c.prog.total}`}</span> : null}
        <button className="dash-card__remove dash-card__remove--top" data-key={str(c.key)} title="Remove from pipeline" aria-label="Remove from pipeline">✕</button>
      </div>
      <div className="dash-card__title"><button type="button" className="dash-card__open" data-key={str(c.key)} title="Open this tender">{str(c.title)}</button></div>
      {c.auth ? <div className="dash-card__auth">{c.auth}</div> : null}
      {c.notes ? <div className="dash-card__notes">{c.notes}</div> : null}
      {c.alerts ? <AlertStrip groups={c.alerts} /> : null}
      <div className="dash-card__actions">
        <select className="dash-card__stage-select" data-key={str(c.key)} title="Change stage" aria-label="Change stage" defaultValue={STAGES.includes(c.stage) ? c.stage : undefined}>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        {sel ? <>{" "}<select className={"dash-card__company-select" + (sel.cur ? "" : " is-empty")} data-key={str(c.key)} title={sel.cur ? `Tracked for ${sel.cur}. Change the company` : "Set the company this tender is tracked for"} aria-label="Company" defaultValue={sel.names.includes(sel.cur) ? sel.cur : undefined}><CompanyOptions names={sel.names} /></select></> : null}
        {" "}<button className="btn btn--xs dash-card__view" data-key={str(c.key)} title="Open tender">View</button>
      </div>
    </div>
  );
}

function EntityCard({ w }: { w: Ent }) {
  const isBuyer = w.kind === "buyer";
  return (
    <div className="dash-card dash-card--entity" data-kind={str(w.kind)} data-key={str(w.key)}>
      <div className="dash-card__top" style={{ display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
        <span className={`dash-card__kind dash-card__kind--${str(w.kind)}`}>{isBuyer ? "🏛️ Buyer" : "🏢 Supplier"}</span>
        <span className="dash-card__from" title="Where you added it">{`+ ${str(w.from)}`}</span>
        <button className="dash-card__remove dash-card__remove--top" data-unwatch="1" data-kind={str(w.kind)} data-key={str(w.key)} aria-label={`Remove ${str(w.name)} from the watchlist`} title="Remove from watchlist">×</button>
      </div>
      <div className="dash-card__title">{str(w.display)}</div>
      <div className="dash-card__actions"><button type="button" className="btn btn--xs" data-open-watched="1" data-kind={str(w.kind)} data-key={str(w.key)} data-name={str(w.name)} title={`Open ${isBuyer ? "Buyer" : "Supplier"} Intelligence`}>View</button></div>
    </div>
  );
}

/** "Needs attention" (pipelineNeedsView) */
function Needs({ n }: { n: any }) {
  return (
    <section className="dash-needs" aria-label="Needs attention">
      <div className="dash-needs__head"><h3>Needs attention</h3><span className="dash-acc__count">{n.total}</span>{n.total > 5 ? <button type="button" className="dash-profile-link" data-needs-all="">{n.showAll ? "Show fewer" : `Show all ${n.total}`}</button> : null}</div>
      <ul>{n.rows.map((r: any, i: number) => (
        <li key={i}><button type="button" className="dash-needs__row" data-needs-open={str(r.open)} data-key={str(r.key)}><span className={`dash-needs__when dash-needs__when--${r.tone}`}>{r.when}</span><span className="dash-needs__what">{r.what}</span><span className="dash-needs__title">{str(r.title)}</span></button></li>
      ))}</ul>
    </section>
  );
}

export function PipelineBoard(m: BoardModel) {
  if (m.empty) {
    const e = m.empty;
    if (e.search || e.kind !== "all") {
      return (
        <div className="dashboard-empty">
          <div className="dashboard-empty__icon">🔍</div>
          <div className="dashboard-empty__title">{e.kind === "buyer" ? "No watched buyers" : e.kind === "supplier" ? "No watched suppliers" : "No matching tenders found"}</div>
          <div className="dashboard-empty__msg">Try refining your search keyword.</div>
        </div>
      );
    }
    return (
      <div className="dashboard-empty">
        <div className="dashboard-empty__icon">📋</div>
        <div className="dashboard-empty__title">No tenders tracked yet</div>
        <div className="dashboard-empty__msg">Search for tenders and use <strong>+ Track</strong> to build your pipeline.</div>
        {e.profilePrompt ? <ProfilePrompt /> : null}
      </div>
    );
  }
  const parts = m.acc.parts;
  return (
    <>
      {!m.entityOnly && m.banner ? <Banner b={m.banner} /> : null}
      {!m.entityOnly && m.noCompany ? <NoCompany nc={m.noCompany} /> : null}
      {m.needs ? <Needs n={m.needs} /> : null}
      <Stats m={m} />
      {parts.length ? (
        <div className="dash-section dash-acc-wrap">
          <details className="dash-acc" data-acc="all" open={m.acc.open || undefined}>
            <summary className="dash-acc__head">{parts.map((p: any) => <span key={p.id} className="dash-acc__part">{`${p.title} `}<span className="dash-acc__count">{p.count}</span></span>)}</summary>
            <div className="dash-acc__body dash-acc__cols">{parts.map((p: any) => <div key={p.id} className="dash-acc__col"><div className="dash-acc__coltitle">{p.title}</div><Part p={p} /></div>)}</div>
          </details>
        </div>
      ) : null}
      <div className="dash-section"><div className="dash-section__title">{"Pipeline board" + (m.watched ? " " : "")}{m.watched ? <span className="dash-acc__count" title="Watched buyers and suppliers are in the Watching column">{`${m.watched} watched`}</span> : null}</div></div>
      <div className={"dash-kanban" + (m.entityOnly ? " dash-kanban--single" : "")}>{m.cols.map((col: any) => {
        const empty = !col.cards.length && !col.entities.length;
        return (
          <div key={col.stage} className="dash-col" data-stage={str(col.stage)}>
            <div className={`dash-col__head ${str(col.color)}`}><span>{col.label}</span><span className="dash-col__count" title={col.countTitle || undefined}>{col.count}</span></div>
            <div className="dash-col__body">
              {col.cards.map((c: Card, i: number) => <TenderCard key={"c" + i} c={c} />)}
              {col.entities.map((w: Ent, i: number) => <EntityCard key={"e" + i} w={w} />)}
              {empty ? <div className="dash-col__empty">{col.lapsed.length ? "No open tenders" : "No tenders"}</div> : null}
              {col.lapsed.length ? (
                <details className="dash-col__lapsed"><summary>{`Deadline passed (${col.lapsed.length})`}</summary>{col.lapsed.map((c: Card, i: number) => <TenderCard key={i} c={c} />)}</details>
              ) : null}
            </div>
          </div>
        );
      })}</div>
    </>
  );
}
