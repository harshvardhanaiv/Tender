// The panel under the Bid response setup steps (#bidModalBody, inside its own .bid-state-view box) before a draft is
// shown: the card shown before a run, the progress stages while the draft is written, and the error line. Draws exactly
// the markup of bidStateViewHtml() in js/app/28-bid-modal.js from the same model (bidPlaceholderModel,
// bidProgressModel, bidErrorModel). The old code handles the buttons (a page-wide listener reads data-bid-task) and draws
// this again on every progress tick.
import { css } from "../format";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ERROR_LOOK: Record<string, { bg: string; border: string; title: string; text: string }> = {
  rate: { bg: "#fffbeb", border: "#fde68a", title: "#92400e", text: "#78350f" },
  error: { bg: "#fef2f2", border: "#fecaca", title: "#b91c1c", text: "#b91c1c" },
};

function Progress({ m }: { m: any }) {
  return (
    <>
      <div className="progress-stages-list">
        <h3 style={css("margin: 0 0 15px; font-size: 14px; font-weight: 700; color: #1e3a8a; display: flex; align-items: center; gap: 8px;")}>⚙️ Generating Bid Proposal</h3>
        {(m.stages as any[]).map((s, i) => (
          <div key={i} className={s.look.item}><span className={s.look.icon}>{s.look.mark}</span><span>{s.label}</span></div>
        ))}
        <div id="bidLoadingTimer" style={css("font-size: 13px; font-weight: 600; color: var(--primary); text-align: center; margin-top: 15px; border-top: 1px dashed var(--border); padding-top: 12px; display: flex; flex-direction: column; align-items: center; gap: 8px;")}>
          <span id="bidLoadingTimerText">{m.timer}</span>
          <div style={css("display: flex; gap: 8px; margin-top: 5px;")}>
            <button type="button" className="btn btn--small" data-bid-task="background">Run in Background</button>
            <button type="button" className={m.paused ? "bid-btn-pause is-paused" : "bid-btn-pause"} data-bid-task="pause" data-task-id={m.taskId}>
              <span className="pause-icon">{m.paused ? "▶" : "⏸"}</span> {m.paused ? "Resume" : "Pause"}
            </button>
            <button type="button" className="bid-btn-stop" data-bid-task="stop" data-task-id={m.taskId}><span className="stop-sq">⏹</span> Stop Generation</button>
          </div>
        </div>
      </div>
      <div className="shimmer-container" style={css("max-width: 480px;")}>
        <div className="shimmer-line" /><div className="shimmer-line" /><div className="shimmer-line" />
      </div>
      <p id="bidLoadingMsg" className="muted blink-cursor" style={css("text-align: center; font-size: 12px; margin-top: 10px;")}>{m.message}</p>
    </>
  );
}

function ErrorLine({ m }: { m: any }) {
  const c = ERROR_LOOK[m.rate ? "rate" : "error"];
  return (
    <div style={css(`margin:16px 0;padding:12px 16px;background:${c.bg};border:1px solid ${c.border};border-radius:10px;display:flex;align-items:flex-start;gap:10px;`)}>
      <span style={css("font-size:20px;flex-shrink:0;")}>{m.icon}</span>
      <div>
        <div style={css(`font-weight:700;color:${c.title};font-size:13px;margin-bottom:2px;`)}>{m.title}</div>
        <div style={css(`color:${c.text};font-size:12px;`)}>{m.message}</div>
      </div>
    </div>
  );
}

function Placeholder() {
  return (
    <div className="bid-modal-placeholder-card" style={css("padding: 24px; text-align: center; background: var(--surface-2, #f8fafc); border: 1px dashed var(--border, #cbd5e1); border-radius: 12px; margin-top: 12px;")}>
      <div style={css("font-size: 32px; margin-bottom: 8px;")}>📝</div>
      <div style={css("font-size: 12.5px; color: var(--muted, #64748b); max-width: 480px; margin: 0 auto; line-height: 1.5;")}>
        Click <strong>Generate Bid Response</strong> to compile the checklist and draft proposal covering letter.
      </div>
    </div>
  );
}

export function BidState(m: any) {
  if (m.kind === "progress") return <Progress m={m} />;
  if (m.kind === "error") return <ErrorLine m={m} />;
  return <Placeholder />;
}
