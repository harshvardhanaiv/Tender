// History window: the list of saved runs (by day, then tender, then kind of output) and the Recently viewed list.
// Draws exactly the markup of historyListHtml() / recentViewsHtml() in web/js/app/38-history.js, which still loads the
// runs, filters them and wires the Open / Download / Delete / runs buttons on the drawn rows.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { serverDate } from "../format";
export type Run = { id: number | string; type?: string; company?: string; tender_title?: string; created_at: string;
  source?: string; resource_id?: string; doc_count?: number };
export type Group = { latest: Run; runs: Run[] };

const str = (v: unknown) => (v == null ? "" : String(v));
const TYPE_ROW: Record<string, [string, string]> = { proposal: ["Proposal", "Bid proposal draft"], analysis: ["Analysis", "Tender analysis"],
  summary: ["Summary", "Tender summary"], deep: ["Deep", "Deep analysis"] };
const dayStart = (d: string | number | Date) => { const x = serverDate(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
const titleKey = (s: unknown) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const timeOf = (iso: string) => serverDate(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

type Tender = { title: string; companies: Set<string>; rows: Group[] };
/** Runs grouped by day (newest first, as they come) and, within a day, by tender */
export function historyDays(groups: Group[], now: number) {
  const todayMs = dayStart(new Date(now));
  const dayLabel = (iso: string) => {
    const diff = Math.round((todayMs - dayStart(iso)) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    return serverDate(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: diff > 300 ? "numeric" : undefined });
  };
  const days = new Map<string, { label: string; tenders: Map<string, Tender> }>();
  for (const group of groups) {
    const item = group.latest;
    const dk = String(dayStart(item.created_at));
    if (!days.has(dk)) days.set(dk, { label: dayLabel(item.created_at), tenders: new Map() });
    const tk = item.source && item.resource_id ? `${item.source}|${item.resource_id}` : "t|" + titleKey(item.tender_title);
    const day = days.get(dk)!;
    if (!day.tenders.has(tk)) day.tenders.set(tk, { title: item.tender_title || "Untitled", companies: new Set(), rows: [] });
    const tender = day.tenders.get(tk)!;
    if (item.company) tender.companies.add(item.company);
    tender.rows.push(group);
  }
  return days;
}

function Row({ group }: { group: Group }) {
  const item = group.latest;
  const earlier = group.runs.slice(1);
  const [badge, label] = TYPE_ROW[item.type as string] || [item.type || "Item", "Saved result"];
  const id = str(item.id);
  return (
    <div className="hs-row" data-id={id}>
      <span className={`hs-badge hs-badge--${str(item.type || "other")}`}>{badge}</span>
      <div className="hs-row__main">
        <div className="hs-row__title">
          {label + (item.company || item.doc_count ? " " : "")}
          {item.company ? <span className="hs-row__company" title="Made for this company">{`· ${item.company}`}</span> : null}
          {item.company && item.doc_count ? " " : null}
          {item.doc_count ? <span className="hs-row__docs" title="Documents this run read">{`📄 ${item.doc_count} document${item.doc_count === 1 ? "" : "s"}`}</span> : null}
        </div>
        <div className="hs-row__time">
          {timeOf(item.created_at) + (earlier.length ? " " : "")}
          {earlier.length ? <><button type="button" className="history-card__runs" data-runs-toggle={id} aria-expanded="false">{`${group.runs.length} runs`}</button></> : null}
        </div>
        {earlier.length ? (
          <div className="history-card__earlier hidden" data-runs-for={id}>
            {earlier.map((r, i) => (
              <div key={i} className="history-card__earlier-row">
                <span>{serverDate(r.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>{" "}
                <button type="button" className="btn-history-view" data-id={str(r.id)}>Open</button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div className="hs-row__act">
        <button type="button" className="btn-history-view" data-id={id}>Open</button>
        <button type="button" className="btn-history-download" data-id={id} data-type={str(item.type)} data-title={item.tender_title || "history"}>Download</button>
        <button type="button" className="btn-history-delete" data-id={id} title="Delete this history record" aria-label="Delete">Delete</button>
      </div>
    </div>
  );
}

export function HistoryList({ groups, now }: { groups: Group[]; now: number }) {
  const days = [...historyDays(groups, now).entries()];
  return (
    <>
      {days.map(([dk, day]) => (
        <div key={dk} className="hs-day">
          <div className="hs-day__label">{day.label}</div>
          {[...day.tenders.entries()].map(([tk, tender]) => {
            const n = tender.rows.length;
            const who = tender.companies.size ? ` ${[...tender.companies].join(", ")}.` : "";
            return (
              <section key={tk} className="hs-card">
                <h4 className="hs-card__title" title={tender.title}>{tender.title}</h4>
                <p className="hs-card__sub">{`${n === 1 ? "One output." : n + " outputs combined."}${who}`}</p>
                {tender.rows.map((g, i) => <Row key={i} group={g} />)}
              </section>
            );
          })}
        </div>
      ))}
    </>
  );
}

type View = { kind: "tender" | "buyer" | "supplier"; title?: string; sub?: string; views?: number };
const KIND: Record<string, [string, string]> = { tender: ["📄", "Tender"], buyer: ["🏛️", "Buyer"], supplier: ["🏢", "Supplier"] };

/** Recently viewed (tenders, buyers, suppliers opened in this browser); ago[i] is the "5 min ago" of items[i] */
export function RecentViews({ items, ago }: { items: View[]; ago: string[] }) {
  return (
    <>
      <div className="rv-bar"><span>Kept in this browser only.</span> <button type="button" className="rv-clear" id="rvClear">Clear</button></div>
      {items.map((e, i) => (
        <div key={i} className="history-card rv-card" data-rv={i} tabIndex={0} role="button" style={{ cursor: "pointer" }}>
          <div className="history-card__icon-wrapper icon--summary" aria-hidden="true">{KIND[e.kind][0]}</div>
          <div className="history-card__info">
            <h4 className="history-card__title" title={str(e.title)}>{str(e.title)}</h4>
            <div className="history-card__meta">
              <span className="history-card__badge badge--summary">{KIND[e.kind][1]}</span>
              {e.sub ? <span>{e.sub}</span> : null}
              <span className="history-card__date">{`🕘 ${str(ago[i])}${(e.views || 0) > 1 ? ` · viewed ${e.views}×` : ""}`}</span>
            </div>
          </div>
          <div className="history-card__actions"><button type="button" className="btn-history-view" tabIndex={-1}>Open</button></div>
        </div>
      ))}
    </>
  );
}

/** The list's loading and error line (historyStateHtml() in 38-history.js) */
export function HistoryState({ kind, text }: { kind: string; text?: string }) {
  return kind === "loading"
    ? <div style={{ textAlign: "center", padding: "20px", color: "var(--muted)" }}>⏳ Loading history...</div>
    : <div style={{ textAlign: "center", color: "#b91c1c", padding: "20px" }}>{"Error: " + str(text)}</div>;
}

/** The message when nothing is listed (historyEmptyHtml()) */
export function HistoryEmpty({ icon, text }: { icon: string; text: string }) {
  return <><span style={{ fontSize: "36px", display: "block", marginBottom: "10px" }}>{icon}</span>{str(text)}</>;
}
