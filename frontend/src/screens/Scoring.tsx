// The Summary's "How bids are scored" card (#svSummaryScoring, Phase 3 step 12). Draws exactly the markup of
// ScoringView.sectionViewHtml() in web/scoring-view.js from the same ScoringView.sectionModel(); the Bid response's advice
// and the tender details still use the HTML version. "Check where … is strongest and weakest" (data-sv-fit) is the old
// code's listener; scoring-view.js places the score's tooltip on hover.
/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

type Badge = { score: number; tone: string; large: boolean; id: string; lines: string[] } | null;

export function ScoreBadge({ b }: { b: Badge }) {
  if (!b) return null;
  return (
    <span className={`sv-score sv-score--${s(b.tone)}${b.large ? " sv-score--large" : ""}`} tabIndex={0} role="button" aria-describedby={s(b.id)}>
      <span className="sv-score__n">{s(b.score)}</span><span className="sv-score__of">/100</span><span className="sv-score__i" aria-hidden="true">ⓘ</span>
      <span className="sv-tip" role="tooltip" id={s(b.id)}>
        <strong>{`How ${s(b.score)}/100 was worked out`}</strong>
        {(b.lines || []).map((l, i) => <span key={i} className="sv-tip__l">{s(l)}</span>)}
      </span>
    </span>
  );
}

function Action({ a }: { a: any }) {
  if (!a) return null;
  if (a.kind === "fit") {
    return (
      <div style={{ marginTop: "10px" }}>
        <button type="button" className="btn btn--small" data-sv-fit="1">{`Check where ${a.company ? s(a.company) + " is" : "you are"} strongest and weakest (free)`}</button>
      </div>
    );
  }
  return <p className="sv-note">{s(a.text)}</p>;
}

function Bar({ b }: { b: { w: number; e: number | null } }) {
  return (
    <span className="sv-bar" aria-hidden="true">
      <span className="sv-bar__w" style={{ width: `${b.w}%` }}></span>
      {b.e == null ? null : <span className="sv-bar__e" style={{ width: `${b.e}%` }}></span>}
    </span>
  );
}

const Mark = () => <span className="sv-sub__mark" aria-hidden="true">↳</span>;

function Row({ r, rated }: { r: any; rated: boolean }) {
  if (r.type === "parent") {
    return (
      <tr className="sv-parent">
        <td><div className="sv-crit">{s(r.crit)}</div><div className="sv-ev">{s(r.kids)}</div></td>
        <td className="sv-num">{s(r.weight)}</td>
        {rated ? <><td></td><td className="sv-num">{s(r.marks)}</td></> : <td>{s(r.area)}</td>}
      </tr>
    );
  }
  if (r.type === "info") {
    return (
      <tr className="sv-sub sv-sub--info">
        <td><div className="sv-crit"><Mark />{s(r.crit)}</div></td>
        <td className="sv-num">{s(r.weight)}{r.inParent ? <div className="sv-ev">{s(r.inParent)}</div> : null}</td>
        {rated ? <td colSpan={2} className="sv-ev">{s(r.partOf)}</td> : <td>{s(r.area)}</td>}
      </tr>
    );
  }
  return (
    <tr className={s(r.cls)}>
      <td><div className="sv-crit">{r.sub ? <Mark /> : null}{s(r.crit)}</div>{r.evidence ? <div className="sv-ev">{s(r.evidence)}</div> : null}</td>
      <td className="sv-num">{s(r.weight)}{r.inParent ? <div className="sv-ev">{s(r.inParent)}</div> : null}</td>
      {rated ? <><td><span className={`sv-pill sv-pill--${s(r.rating)}`}>{s(r.ratingLabel)}</span></td><td className="sv-num">{s(r.marks)}</td></>
        : <td>{s(r.area)}</td>}
    </tr>
  );
}

function SwItem({ x }: { x: any }) {
  return <li><strong>{s(x.crit)}</strong><span className="sv-muted">{`\u00a0(${s(x.share)} of the marks)`}</span>{": " + s(x.text)}</li>;
}

/** ScoringView.sectionViewHtml(m) */
export function ScoringCard({ m }: { m: any }) {
  if (!m) return null;
  const head = <div className="sv-head"><h3 className="sv-title">{s(m.title)}</h3><ScoreBadge b={m.badge} /></div>;
  if (m.empty != null) return <div className="sv-card">{head}<p className="sv-note">{s(m.empty)}</p><Action a={m.action} /></div>;
  const rated = !!m.rated;
  const rows: any[] = m.rows || [];
  return (
    <div className="sv-card">
      {head}
      {m.split ? <p className="sv-split">{s(m.split)}</p> : null}
      {m.groups ? (
        <div className="sv-groups">
          {m.groups.map((g: any, i: number) => (
            <div key={i} className="sv-group">
              <div className="sv-group__top"><span className="sv-group__name">{s(g.name)}</span><span className="sv-group__pct">{s(g.pct)}</span></div>
              <Bar b={g.bar} />
              {g.sub ? <div className="sv-group__sub">{s(g.sub)}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
      <table className="sv-table">
        <thead><tr><th>Criterion</th><th>Weight</th>{rated ? <><th>Your evidence</th><th>Likely marks</th></> : <th>Area</th>}</tr></thead>
        <tbody>{rows.map((r, i) => <Row key={i} r={r} rated={rated} />)}</tbody>
      </table>
      {m.sw ? (
        <div className="sv-sw">
          <div className="sv-sw__col sv-sw__col--good"><div className="sv-sw__t">Strongest</div>
            {m.sw.strongest.length ? <ul>{m.sw.strongest.map((x: any, i: number) => <SwItem key={i} x={x} />)}</ul>
              : <p className="sv-muted">No criterion has evidence in your company data yet.</p>}</div>
          <div className="sv-sw__col sv-sw__col--bad"><div className="sv-sw__t">Weakest (most marks at risk)</div>
            {m.sw.weakest.length ? <ul>{m.sw.weakest.map((x: any, i: number) => <SwItem key={i} x={x} />)}</ul>
              : <p className="sv-muted">Nothing: every criterion has strong evidence.</p>}</div>
        </div>
      ) : null}
      {m.comp ? (
        <div className={`sv-comp sv-comp--${s(m.comp.cls)}`}>
          <div className="sv-comp__t">{s(m.comp.title)}</div><p>{s(m.comp.msg)}</p>
          {m.comp.items.length ? <ul>{m.comp.items.map((x: any, i: number) => (
            <li key={i}>{`${s(x.mark)} ${s(x.text)}`}{x.note ? <>{" "}<span className="sv-muted">{`(${s(x.note)})`}</span></> : null}</li>
          ))}</ul> : null}
        </div>
      ) : null}
      <p className="sv-note">{s(m.foot)}</p>
      <Action a={m.action} />
    </div>
  );
}
