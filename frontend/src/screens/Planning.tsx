// Planning leads: the list of applications (#planningResults) and the open lead (#planningDetail). Each draws exactly the
// markup of listHtml() / detailHtml() in web/planning.js from the same plain model (listModel / detailModel).
// Clicks are handled by planning.js: listeners on #planningResults and #planningDetail read data-id and data-planning-action.

const s = (v: unknown) => (v == null ? "" : String(v));

type Tag = { cls: string; text: string; title?: string };

function Tags({ tags }: { tags: Tag[] }) {
  return <>{tags.map((t, i) => <span key={i} className={s(t.cls)} title={t.title ? s(t.title) : undefined}>{s(t.text)}</span>)}</>;
}

type Row = { id: string; active: boolean; score: string; scoreCls: string; tags: Tag[]; desc: string; head: string;
  addr: string; meta: string[]; party: string };

/** listHtml(): rows keyed by id, so choosing a lead redraws only its highlight and the focused row keeps focus */
export function PlanningList({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows.map((r) => (
        <button key={r.id} type="button" className={"planning-lead" + (r.active ? " is-active" : "")} data-id={s(r.id)} aria-pressed={r.active ? "true" : "false"}>
          <span className="planning-lead__top">
            <span className={s(r.scoreCls)} title="Lead score out of 100">{s(r.score)}</span>
            <Tags tags={r.tags} />
          </span>
          <span className="planning-lead__desc" title={s(r.desc)}>{s(r.head)}</span>
          {r.addr ? <span className="planning-lead__addr">{s(r.addr)}</span> : null}
          <span className="planning-lead__meta">{r.meta.map((x, i) => <span key={i}>{s(x)}</span>)}</span>
          {r.party ? <span className="planning-lead__agent">{s(r.party)}</span> : null}
        </button>
      ))}
    </>
  );
}

type Fact = [string, string];

function Facts({ list }: { list: Fact[] }) {
  return <dl className="planning-facts">{list.map(([k, v], i) => <div key={i}><dt>{s(k)}</dt><dd>{s(v)}</dd></div>)}</dl>;
}

type Detail = {
  id: string; title: string; score: string; scoreCls: string; tags: Tag[];
  links: { href: string; label: string; primary: boolean }[];
  tracked: boolean; trackBusy: boolean; trackNote: string; proposal: string;
  scheme: Fact[]; timeline: Fact[]; people: Fact[];
  askApplicant: boolean; findBusy: boolean; findNote: string;
  leadScore: string; scoreRows: { label: string; pts: number; pct: number }[]; cap: { label: string; pts: number } | null;
  nearby: { id: string; dist: string; desc: string }[];
};

/** detailHtml() */
export function PlanningDetail(m: Detail) {
  return (
    <>
      <h3 className="planning-detail__title">{s(m.title)}</h3>
      <div className="planning-detail__tags">
        <span className={s(m.scoreCls)} title="Lead score out of 100">{s(m.score)}</span>
        <Tags tags={m.tags} />
      </div>
      <div className="planning-detail__actions">
        {m.links.map((l, i) => (
          <a key={i} className={"planning-link" + (l.primary ? " planning-link--primary" : "")} href={s(l.href)} target="_blank" rel="noopener noreferrer">{s(l.label) + " ↗"}</a>
        ))}
        <button type="button" className="planning-link" data-planning-action="track" data-id={s(m.id)} aria-pressed={m.tracked ? "true" : "false"} disabled={m.trackBusy}>
          {m.tracked ? "Tracking ✓ (stop)" : "Track lead"}
        </button>
      </div>
      <p className={"planning-track-note" + (m.tracked ? "" : " hidden")} id="planningTrackNote">{s(m.trackNote)}</p>
      {m.proposal ? <section className="planning-section"><h4>Proposal</h4><p className="planning-proposal">{s(m.proposal)}</p></section> : null}

      <section className="planning-section">
        <h4>Scheme</h4>
        <Facts list={m.scheme} />
      </section>

      <section className="planning-section">
        <h4>Timeline</h4>
        <Facts list={m.timeline} />
      </section>

      {m.people.length ? (
        <section className="planning-section">
          <h4>Who is involved</h4>
          <Facts list={m.people} />
          {m.askApplicant ? (
            <p className="planning-track-note">
              <button type="button" className="planning-link" data-planning-action="find-applicant" data-id={s(m.id)} disabled={m.findBusy}>Find the applicant</button>
              {" "}
              <span id="planningFindNote">{s(m.findNote)}</span>
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="planning-section">
        <h4>{`Lead score: ${s(m.leadScore)} / 100`}</h4>
        <div className="planning-score-rows">
          {m.scoreRows.map((r, i) => (
            <div key={i} className="planning-score-row">
              <span className="planning-score-row__label">{s(r.label)}</span>
              <span className="planning-score-row__bar" aria-hidden="true"><span className="planning-score-row__fill" style={{ width: `${r.pct}%` }} /></span>
              <span className="planning-score-row__pts">{s(r.pts)}</span>
            </div>
          ))}
          {m.cap ? (
            <div className="planning-score-row planning-score-row--cap">
              <span className="planning-score-row__label">{s(m.cap.label)}</span>
              <span />
              <span className="planning-score-row__pts">{s(m.cap.pts)}</span>
            </div>
          ) : null}
        </div>
        <p className="planning-score-note">A ranking, not a value estimate. Larger, approved, early-stage and recent schemes rank higher. Householder-scale works and follow-up paperwork such as discharge of conditions are capped at 30; screening, scoping and Habitats Regulations consultations at 25.</p>
      </section>

      {m.nearby.length ? (
        <section className="planning-section">
          <h4>Other schemes within 1.2 mi</h4>
          <ul className="planning-nearby">
            {m.nearby.map((n, i) => (
              <li key={i}>
                <button type="button" data-id={s(n.id)}>
                  <span className="planning-nearby__dist">{`${s(n.dist)} mi`}</span>
                  <span className="planning-nearby__desc">{s(n.desc)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="planning-source">Source: UK PlanIt, from the council's public planning register. Planning registers do not publish contract values, so none is shown or estimated. Check the council portal before relying on any detail.</p>
    </>
  );
}
