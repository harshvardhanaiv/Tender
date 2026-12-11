// Message center panel (the 🔔 button). Draws exactly the markup of panelHtml() in web/message-center.js, which keeps
// the list, polls /api/messages and handles every click by the data-mc-* marks.
const ICON: Record<string, string> = { deadline: "⏰", credits: "⚡", matches: "🔎", clarification: "❓", tender_change: "⚠️", plan: "🗂️", task: "✅", system: "📣" };
const KIND_LABEL: Record<string, string> = { deadline: "Deadline", credits: "Credits", matches: "New matches", clarification: "Buyer answer",
  tender_change: "Tender change", plan: "Bid plan", task: "Team task", system: "Notice" };

export interface Message {
  key: string;
  kind: string;
  title?: string;
  body?: string;
  severity?: string;
  when?: string;
  read?: boolean;
  action?: { label?: string; type?: string } | null;
}
export interface MessageCenterProps { messages?: Message[]; filter: string; loading?: boolean; now: number }

const str = (v: unknown) => (v == null ? "" : String(v));

/** "just now", "5 min ago", "3 h ago", "2 d ago", then "4 Dec" */
export function ago(iso: string | undefined, now: number): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function visibleOf(msgs: Message[], f: string) {
  if (f === "unread") return msgs.filter((m) => !m.read);
  if (f === "all") return msgs;
  return msgs.filter((m) => m.kind === f);
}

function Item({ m, now }: { m: Message; now: number }) {
  const when = m.when && m.when.includes("T") ? " · " + ago(m.when, now) : "";
  return (
    <div className={"mc-item" + (m.read ? "" : " mc-item--unread")} role="listitem" data-mc-key={str(m.key)}>
      <div className="mc-item__icon" aria-hidden="true">{ICON[m.kind] || "📣"}</div>
      <div className="mc-item__main">
        <div className="mc-item__title">{str(m.title)}</div>
        {m.body ? <div className="mc-item__body">{str(m.body)}</div> : null}
        <div className="mc-item__meta">
          <span className={`mc-sev mc-sev--${str(m.severity)}`} aria-hidden="true"></span>
          {`${KIND_LABEL[m.kind] || ""}${when} `}
          {m.action && m.action.label ? <button type="button" className="mc-act" data-mc-act={str(m.key)}>{str(m.action.label)}</button> : null}
          {m.read ? null : <button type="button" className="mc-act" data-mc-read={str(m.key)}>Mark read</button>}
          <button type="button" className="mc-x" data-mc-dismiss={str(m.key)} title="Dismiss" aria-label="Dismiss">×</button>
        </div>
      </div>
    </div>
  );
}

export function MessageCenter({ messages, filter, loading, now }: MessageCenterProps) {
  const msgs = messages || [];
  const kinds = Array.from(new Set(msgs.map((m) => m.kind)));
  const unread = msgs.filter((m) => !m.read).length;
  const list = visibleOf(msgs, filter);
  const tab = (k: string, label: string) => (
    <button key={k} type="button" className={"mc-tab" + (filter === k ? " is-on" : "")} data-mc-filter={str(k)}>{label}</button>
  );
  return (
    <>
      <div className="mc-head">
        <h2>Message center</h2>
        {unread ? <button type="button" data-mc-allread="1">Mark all read</button> : null}
        <button type="button" data-mc-refresh="1" title="Check again">↻</button>
        <button type="button" data-mc-close="1" aria-label="Close" style={{ fontSize: "18px" }}>×</button>
      </div>
      <div className="mc-tabs">
        {tab("all", `All (${msgs.length})`)}
        {tab("unread", `Unread (${unread})`)}
        {kinds.length > 1 ? kinds.map((k) => tab(k, KIND_LABEL[k] || k)) : null}
      </div>
      <div className="mc-list" role="list">
        {list.length ? list.map((m, i) => <Item key={str(m.key) + "|" + i} m={m} now={now} />) : (
          <div className="mc-empty">{loading ? "Loading…" : filter === "unread" ? "Nothing unread." : "No messages. Deadlines, credit alerts, new matches and updates from your team will show here."}</div>
        )}
      </div>
    </>
  );
}
