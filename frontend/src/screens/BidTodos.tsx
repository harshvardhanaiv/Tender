// The "Things to confirm" card in the Bid response page (#bidTodoCard, under the readiness card), Phase 3 step 9: each
// gap left in the draft once, with a box to type or correct its value, Put in draft / Confirm and Show in draft; the first
// 20 rows show and the rest fold; Confirm all from past bids. Draws exactly the markup of bidTodosHtml() in
// js/app/31-bid-checks.js from the same model (bidTodosModel). Page-wide listeners in the old code handle typing (kept as
// drafts) and every button, reading row data-i from the card's _items.
import { css } from "../format";
import { KeptInput } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
function Row({ r }: { r: any }) {
  return (
    <li className="bid-todo" data-i={r.i}>
      <div className="bid-todo__head">
        <span className={`bid-todo__kind bid-todo__kind--${r.kind}`}>{r.label}</span>
        <span className="bid-todo__hint">{r.hint}</span>
      </div>
      <div className="bid-todo__meta">In: {r.where}{r.places ? ` · ${r.places} places` : ""}</div>
      <div className="bid-todo__act">
        <KeptInput type="text" className="bid-todo__in" value={r.text} placeholder={r.placeholder} aria-label={`Value for ${r.hint}`} />
        <button type="button" className="btn btn--small bid-todo__put">{r.put}</button>
        <button type="button" className="btn btn--small bid-todo__go">Show in draft</button>
      </div>
    </li>
  );
}

export function BidTodos(m: any) {
  // keyed by the gap itself: when one is put in the draft and drops off, the boxes below keep what was typed in them
  const rows = (m.rows as any[]).map((r) => <Row key={r.tag} r={r} />);
  return (
    <>
      <div style={css("font-weight:700;")}>Things to confirm <span className="bid-todo__count" id="bidTodoCount">{m.count ? `${m.count} left` : "all done"}</span></div>
      <div className="bid-step-meta">
        {m.count
          ? `${m.summary}. Each fact is listed once: type or check it and put it in the draft, and it fills every place it is asked and drops off this list. Free, nothing is charged.`
          : "No gaps are left in the draft. Re-check the readiness score before you submit."}
      </div>
      {m.past > 1 ? <button type="button" className="btn btn--small" id="btnTodoConfirmPast" style={css("margin:6px 0;")}>Confirm all {m.past} from past bids</button> : null}
      {m.count ? (
        rows.length > m.shown ? (
          <>
            <ul className="bid-todo-list">{rows.slice(0, m.shown)}</ul>
            <details className="bid-todo-more">
              <summary>Show {rows.length - m.shown} more</summary>
              <ul className="bid-todo-list">{rows.slice(m.shown)}</ul>
            </details>
          </>
        ) : <ul className="bid-todo-list">{rows}</ul>
      ) : null}
    </>
  );
}
