// My Profile › Email (Outreach), Phase 3 step 11: the status line (#eoStatus), the result box under the buttons
// (#eoResult) and the send history (#eoHistory). Draws exactly the markup of statusViewHtml(), partsViewHtml() and
// historyViewHtml() in web/email-outreach.js from the same models; the form around them is fixed HTML and the old code
// handles its buttons. The Connections button is read by connections.js's page-wide listener.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type EoStatusModel = { kind: "checking" | "denied" | "notReady" | "ready"; problem?: string; hint?: string; configured?: boolean;
  hints?: string[]; live?: boolean; rest?: string };
export type EoPart = { cls: string; text: string | null; list?: string[] };
export type EoHistoryModel = { rows: { email: string; how: string; label: string; error: string; when: string }[] };

function Connect({ configured }: { configured: boolean }) {
  return (
    <p className="eo-hint"><button type="button" className="eo-link" data-open-connections={configured ? "mail" : "outreach"}>{configured ? "Connections" : "Connect Outreach"}</button>
      {configured ? null : " · sign in to Outreach, or add your own email account, in a window on this page."}</p>
  );
}

const Hints = ({ hints }: { hints: string[] }) => <ul className="eo-list">{hints.map((h, i) => <li key={i}>{h}</li>)}</ul>;

export function EoStatus({ m }: { m: EoStatusModel }) {
  if (m.kind === "checking") return <p className="eo-hint">Checking Outreach…</p>;
  if (m.kind === "denied") return <p className="eo-hint">{m.problem}</p>;
  const hints = m.hints || [];
  if (m.kind === "notReady") {
    return (
      <>
        <p className="eo-hint eo-hint--warn">{m.problem}</p>
        {m.hint ? <p className="eo-hint">{m.hint}</p> : null}
        <Connect configured={!!m.configured} />
        {hints.length ? <Hints hints={hints} /> : null}
      </>
    );
  }
  return (
    <>
      <p className="eo-hint" id="eoReady">{"Connected. "}{m.live
        ? <><strong>Live mode</strong>: emails really go out.</>
        : <><strong>Test mode</strong>: Outreach pretends everything and sends nothing real.</>}{m.rest}</p>
      <Connect configured={!!m.configured} />
      {hints.length ? <details className="eo-details"><summary>Before the first send</summary><Hints hints={hints} /></details> : null}
    </>
  );
}

export function EoParts({ parts }: { parts: EoPart[] }) {
  return <>{parts.map((p, i) => (
    <PartBlock key={i} p={p} />
  ))}</>;
}

function PartBlock({ p }: { p: EoPart }) {
  return (
    <>
      {p.text != null ? <p className={p.cls}>{p.text}</p> : null}
      {p.list ? <ul className="eo-list">{p.list.map((x, j) => <li key={j}>{x}</li>)}</ul> : null}
    </>
  );
}

export function EoHistory({ m }: { m: EoHistoryModel }) {
  if (!m.rows.length) return <p className="eo-hint">Nothing sent yet.</p>;
  return (
    <table className="eo-table"><thead><tr><th>To</th><th>How</th><th>Status</th><th>When</th></tr></thead>
      <tbody>{m.rows.map((s, i) => (
        <tr key={i}><td>{s.email}</td><td>{s.how}</td><td>{s.label}{s.error ? <>{" "}<span className="eo-hint">{`(${s.error})`}</span></> : null}</td><td>{s.when}</td></tr>
      ))}</tbody>
    </table>
  );
}
