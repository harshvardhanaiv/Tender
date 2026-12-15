// The tender workspace's waiting, error and placeholder states (Phase 3 step 12). Each draws exactly the markup of its
// old view from the same plain model:
//  - the loading shimmer with its message and timer (#modalBody): wsLoadingHtml() in js/app/23-analysis-summary.js,
//    used by the Summary, a running clarification analysis, a re-run from History and the Deep analysis crawl
//  - the error line and the "Click Run…" placeholder: wsErrorHtml() / wsPlaceholderHtml() in the same file
//  - the documents line above a clarification run (#docStatusRow): docStatusHtml() in the same file
//  - a failed clarification analysis's red box: analyseFailureHtml() in js/app/31-bid-checks.js
// The old code draws a loading view again on each tick of its timer; "Run in Background" (data-ws-background) and
// "Retry Analysis" (#btnRetryAnalysis) are the old code's listeners.
import { TenderPack } from "./Clarifications";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

type Step = { text: string; done: boolean };
type Loading = { lines: number; layout: "column" | "center"; textId: string; text: string; steps: Step[] | null;
  timerId: string; timer: string; background: boolean };

function Steps({ steps }: { steps: Step[] }) {
  return <>{steps.map((st, i) => st.done
    ? <div key={i} style={{ color: "#166534" }}>{"✓ " + s(st.text)}</div>
    : <div key={i} className="blink-cursor">{`⏳ ${s(st.text)}…`}</div>)}</>;
}

export function WsLoading(v: Loading) {
  const lines = Array.from({ length: Number(v.lines) || 0 }, (_, i) => <div key={i} className="shimmer-line"></div>);
  const timer = `Time elapsed: ${s(v.timer)}s`;
  if (v.layout === "center") {
    return (
      <div className="analysis-loading">
        <div className="shimmer-container">{lines}</div>
        <div style={{ marginTop: "15px", textAlign: "center" }}>
          {v.steps ? <span id={s(v.textId)}><Steps steps={v.steps} /></span> : <span id={s(v.textId)} className="blink-cursor">{s(v.text)}</span>}
          <div id={s(v.timerId)} style={{ fontSize: "12px", fontWeight: 600, color: "var(--primary)", marginTop: "6px" }}>{timer}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="analysis-loading">
      <div className="shimmer-container">{lines}</div>
      <div style={{ marginTop: "15px", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
        <span id={s(v.textId)} className="blink-cursor">{s(v.text)}</span>
        <span id={s(v.timerId)} style={{ fontSize: "12px", fontWeight: 600, color: "var(--primary)" }}>{timer}</span>
        {v.background ? <button type="button" className="btn btn--small" data-ws-background="1" style={{ marginTop: "10px" }}>Run in Background</button> : null}
      </div>
    </div>
  );
}

export function WsError({ message }: { message: string }) {
  return <p style={{ color: "#b91c1c", padding: "10px 0" }}>{"Error: " + s(message)}</p>;
}

export function WsPlaceholder({ text }: { text: string }) {
  return <p className="modal-placeholder">{s(text)}</p>;
}

type DocStatusV = { kind: "loading" | "none"; text: string } | { kind: "found"; text: string; names: string[] } | { kind: "pack"; pack: any };
export function DocStatus(v: DocStatusV) {
  if (v.kind === "pack") return <TenderPack p={v.pack} />;
  if (v.kind === "loading") return <span className="doc-status-loading">{s(v.text)}</span>;
  if (v.kind === "none") return <span className="doc-status-none">{s(v.text)}</span>;
  const names: string[] = (v as any).names || [];
  return (
    <>
      <span className="doc-status-found">{s(v.text)}</span>
      {names.length ? <div className="file-list" style={{ marginTop: "6px" }}>{names.map((n, i) => <span key={i} className="file-chip">{"📄 " + s(n)}</span>)}</div> : null}
    </>
  );
}

type Failure = { msg: string; hint: string; retry: boolean; kept: boolean };
export function AnalyseFailure({ msg, hint, retry, kept }: Failure) {
  return (
    <div style={{ background: "#fef2f2", border: "1px solid #fca5a5", padding: "16px", borderRadius: "8px", marginTop: "10px" }}>
      <p style={{ color: "#b91c1c", margin: "0 0 6px 0", fontWeight: 600, fontSize: "14px", lineHeight: 1.5 }}>{s(msg)}</p>
      {hint ? <p style={{ color: "#7f1d1d", margin: "0 0 12px 0", fontSize: "13px", lineHeight: 1.5 }}>{s(hint)}</p> : null}
      {retry ? (
        <button id="btnRetryAnalysis" className="btn btn--primary"
          style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px", padding: "6px 14px" }}>🔄 Retry Analysis</button>
      ) : null}
      {kept ? <p style={{ margin: "8px 0 0", fontSize: "13px", color: "#7f1d1d" }}>Your last result is kept below.</p> : null}
    </div>
  );
}
