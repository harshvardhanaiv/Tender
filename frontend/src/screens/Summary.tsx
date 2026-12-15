// The tender workspace's Summary (#modalBody, inside its own .ws-summary-view box). Draws exactly the markup of
// summaryViewHtml() / summaryPromptViewHtml() in js/app/23-analysis-summary.js from the same model (summaryViewModel).
// The old code still loads the Summary, adds its notes and banners around this box (markSummaryCompany, the workspace's
// notice banner) and fills the scoring card (#svSummaryScoring, ScoringView.section in web/scoring-view.js, shared with
// Bid response and Deep analysis): React draws the card's box and leaves what is inside to the old code.
import { css } from "../format";
import { keepOut } from "./foreign";
import { DeadlineBanner } from "./TenderDetails";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

export function Summary(m: any) {
  const facts: any[] = m.facts || [];
  const lists: any[] = m.lists || [];
  return (
    <>
      {m.note ? <div className="notice notice--info" style={css("margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px")}>{s(m.note)}</div> : null}
      {m.deadline ? <DeadlineBanner m={m.deadline} /> : null}
      <div className="ws-overview">
        <div className="ws-overview__grid">
          {facts.map((f, i) => (
            <div className="ws-kv" key={i}><div className="ws-kv__k">{s(f.k)}</div><div className="ws-kv__v">{s(f.v)}</div></div>
          ))}
        </div>
        <p className="ws-overview__summary">{s(m.overview)}</p>
      </div>
      {m.scoring ? <div id="svSummaryScoring" ref={keepOut} /> : null}
      {lists.map((l, i) => (
        <div className="analysis-section ws-section" key={i}>
          <h3>{s(l.title)} <span className="ws-count">{(l.items || []).length}</span></h3>
          <ul className="analysis-list">{(l.items || []).map((it: unknown, j: number) => <li key={j}>{s(it)}</li>)}</ul>
        </div>
      ))}
    </>
  );
}

/** No Summary yet: the Run button (the old code adds its click listener) */
export function SummaryPrompt(m: any) {
  return (
    <div className="ws-run-prompt" style={css("text-align:center;padding:28px 12px")}>
      <p style={css("margin:0 0 12px;color:#475569")}>No Summary has been made for this tender yet. Nothing is charged until you press Run.</p>
      <button type="button" className="btn btn--summary" id="btnRunSummaryNow">{`📋 Run Summary (${s(m.cost)} credits)`}</button>
    </div>
  );
}
