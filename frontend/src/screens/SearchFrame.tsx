// Tender search, around the results list: the table header (#resultsHead, #resultsColgroup), the loading rows or cards
// (#resultsBody / #resultsCards while a search has found nothing yet), the line above the results (#resultsTotal) and the
// bars that say what a filter hides (#unstatedHiddenHint, #valueHiddenHint, #distanceHiddenHint). Each draws exactly the
// markup of the old view from the same model: tableHeadHtml() / tableColsHtml() (js/app/15-row-fields-table.js),
// searchWaitHtml() and resultsTotalHtml() (12-results-status.js), hiddenHintHtml() (26-date-status-filters.js).
// Clicks are the old code's page-wide listeners: sorting, ticking all and dragging a column's handle (15, 18), the term
// chips and the Show buttons (12, 17).

import { css } from "../format";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

// ── the table header ─────────────────────────────────────────────────────────────────────────────────────────────
type Col = {
  id: string; cls: string; key: string; sortable: boolean; sorted: boolean; label: string; text: string;
  colWidth: string; thWidth: string; thId: string; resizer: boolean; resizing: boolean; tip: string;
};
type Head = { cols: Col[] };

/** tableColsHtml() */
export function TableCols({ cols }: Head) {
  return <>{cols.map((c) => <col key={c.key + ":" + c.id} className={s(c.cls)} style={{ width: s(c.colWidth) }} />)}</>;
}

function HeadInner({ c }: { c: Col }) {
  if (c.id === "select") {
    // uncontrolled: updateResultSelectionUI() ticks it (and half-ticks it) itself, as the old header's box
    return <input type="checkbox" id="chkSelectAllResults" title={s(c.tip)} aria-label="Select all tenders in this list" />;
  }
  if (c.id === "watchlist") return null;
  if (c.id === "fit") return <span className="fit-sort-label">{s(c.text)}</span>;
  if (c.sortable) return <span className="sort-label">{s(c.text)}</span>;
  return <span>{s(c.text)}</span>;
}

/** tableHeadHtml(): one row of header cells. The cells stay while the header is redrawn, so a drag keeps its handle. */
export function TableHead({ cols }: Head) {
  return (
    <tr>
      {cols.map((c) => {
        const style = (c.sortable ? "cursor:pointer;" : "") + (c.thWidth ? `width:${c.thWidth}` : "");
        return (
          <th key={c.key + ":" + c.id} className={c.cls + (c.sortable ? " th--sortable" : "") + (c.sorted ? " th--sorted" : "")} data-col={s(c.id)}
            style={style ? css(style) : undefined} title={c.sortable ? `Click to sort by ${s(c.label)}` : undefined} id={c.thId || undefined}>
            <HeadInner c={c} />
            {c.resizer ? <div className={"col-resizer" + (c.resizing ? " is-resizing" : "")} /> : null}
          </th>
        );
      })}
    </tr>
  );
}

// ── the loading rows ─────────────────────────────────────────────────────────────────────────────────────────────
type Note = { still: boolean; advice: string[] };
type Wait = { card: boolean; note: Note; skeletons: boolean };

/** loadingNoteViewHtml(); null when there is nothing to say */
function WaitNote({ n }: { n: Note }) {
  if (!n.still && !n.advice.length) return null;
  return (
    <>
      {n.still ? <p role="status"><strong>Still searching…</strong>{" No matching tender has arrived yet. The list fills as each portal answers."}</p> : null}
      {n.advice.map((a, i) => <p key={i} className="results-advice" role="note">{s(a)}</p>)}
    </>
  );
}

const hasNote = (n: Note) => n.still || n.advice.length > 0;
const SKEL_CARDS = [0, 1, 2, 3, 4, 5];
const SKEL_ROWS = [0, 1, 2, 3, 4, 5, 6, 7];
const SKEL_CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** searchWaitHtml(): grey rows (or cards) and what to say while a search has found nothing yet */
export function SearchWait({ card, note, skeletons }: Wait) {
  if (card) {
    return (
      <>
        {hasNote(note) ? <div className="search-wait"><WaitNote n={note} /></div> : null}
        {skeletons ? SKEL_CARDS.map((i) => (
          <div key={i} className="skel-card">
            <div className="skel-line skel-line--badge" />
            <div className="skel-line skel-line--title" />
            <div className="skel-line skel-line--meta" />
          </div>
        )) : null}
      </>
    );
  }
  return (
    <>
      {hasNote(note) ? <tr className="search-wait-row"><td colSpan={13}><div className="search-wait"><WaitNote n={note} /></div></td></tr> : null}
      {skeletons ? SKEL_ROWS.map((i) => <tr key={i} className="skel-row">{SKEL_CELLS.map((j) => <td key={j}><div className="skel-line" /></td>)}</tr>) : null}
    </>
  );
}

// ── the line above the results ───────────────────────────────────────────────────────────────────────────────────
type Count = { n: string; one: boolean } | null;
type Term = { term: string; count: string; hidden: string; tip: string; active: boolean };
type Total = {
  none?: boolean; main: string; sub: string; index: string; pendingNew: Count; partial: Count; unchecked: Count;
  hidden: { n: string; what: string; why: string } | null; loose: { what: string; press: string } | null;
  terms: Term[] | null; profileNote: { name: string } | null; advice: string[]; leftOut: string | null;
  tidy?: { fillers: string; places: string; inFilter: boolean; only?: string; manyFillers?: boolean; manyPlaces?: boolean } | null;
};

const NEW_TIP = "Found by the portals since your saved results were stored. They are held back so the list does not move while you read it.";
const PARTIAL_TIP = "These notices contain some, not all, of your words. They are listed after the full matches.";
const UNCHECKED_TIP = "The portal returned these for your search but shows only a title, so we cannot confirm your words are in them. They are listed last; open one to check.";
const LOOSE_TIP = "Notices a portal returned for your search that do not contain all of your words";

/** profileSearchNoteViewHtml() */
function ProfileNote({ p }: { p: { name: string } }) {
  return (
    <span className="results-profile-note" title={`These keywords were taken from the ${s(p.name)} company profile`}>
      {`Suggested keywords based on ${s(p.name)} company profile`}
    </span>
  );
}

function TermChip({ c }: { c: Term }) {
  return (
    <button type="button" className={"term-chip" + (c.active ? " is-active" : "")} data-term={s(c.term)} aria-pressed={c.active ? "true" : "false"} title={s(c.tip)}>
      <span>{s(c.term)}</span>{" "}<b>{s(c.count)}</b>
      {c.hidden ? <small className="term-chip__hidden">{`+${s(c.hidden)} hidden`}</small> : null}
    </button>
  );
}

/** resultsTotalHtml(): nothing when there is nothing to count */
export function ResultsTotal(m: Total) {
  if (m.none) return null;
  const n = m.pendingNew, p = m.partial, u = m.unchecked;
  const note = m.profileNote ? <ProfileNote p={m.profileNote} /> : null;
  return (
    <>
      <div className="results-total__main">{s(m.main)}</div>
      <div className="results-total__sub">
        {s(m.sub)}
        {m.index ? <>{" · "}<span className="results-total__hint">{s(m.index)}</span></> : null}
        {n ? <>{" · "}<span className="results-total__hint results-total__note" title={NEW_TIP}>{`${s(n.n)} new result${n.one ? "" : "s"} found`}<button type="button" className="results-total__btn" data-show-new="1">Show</button></span></> : null}
        {p ? <>{" · "}<span className="results-total__hint" title={PARTIAL_TIP}>{`${s(p.n)} partial match${p.one ? "" : "es"}, listed last`}</span></> : null}
        {u ? <>{" · "}<span className="results-total__hint" title={UNCHECKED_TIP}>{`${s(u.n)} unconfirmed (title only), listed last`}</span></> : null}
        {m.hidden ? <>{" · "}<span className="results-total__hint results-total__note" title={s(m.hidden.why)}>{`${s(m.hidden.n)} ${s(m.hidden.what)} not shown`}<button type="button" className="results-total__btn" data-show-all-status="1">Show all</button></span></> : null}
        {m.loose ? <>{" · "}<span className="results-total__hint results-total__note" title={LOOSE_TIP}>{s(m.loose.what)}<button type="button" className="results-total__btn" data-toggle-loose="1">{s(m.loose.press)}</button></span></> : null}
      </div>
      {m.terms
        ? <div className="results-terms" role="group" aria-label="Filter by search term">{m.terms.map((c) => <TermChip key={c.term} c={c} />)}{note}</div>
        : note}
      {m.advice.map((a, i) => <div key={i} className="results-advice" role="note">{s(a)}</div>)}
      {m.tidy && m.tidy.fillers ? <div className="results-advice" role="note">{`Not searched: ${s(m.tidy.fillers)}, ${m.tidy.manyFillers ? "filler words rather than keywords" : "a filler word rather than a keyword"}.`}</div> : null}
      {m.tidy && m.tidy.places && m.tidy.only
        ? <div className="results-advice" role="note">
            {`${s(m.tidy.places)} was read as a place: showing ${s(m.tidy.only)} only, for this search.`}
            {" "}<button type="button" className="results-total__btn" data-tidy="all">Show all areas</button>
            {" "}<button type="button" className="results-total__btn" data-tidy="keep">Search it as words</button>
          </div>
        : m.tidy && m.tidy.places
        ? <div className="results-advice" role="note">
            {`${s(m.tidy.places)} ${m.tidy.inFilter ? (m.tidy.manyPlaces ? "are already in your County filter" : "is already in your County filter")
              : (m.tidy.manyPlaces ? "look like places" : "looks like a place")}, so ${m.tidy.manyPlaces ? "they were" : "it was"} not searched as ${m.tidy.manyPlaces ? "keywords" : "a keyword"}.`}
            {m.tidy.inFilter ? null : <>{" "}<button type="button" className="results-total__btn" data-tidy="county">Move to County filter</button></>}
            {" "}<button type="button" className="results-total__btn" data-tidy="keep">Search it as words</button>
          </div>
        : null}
      {m.leftOut != null ? <div className="results-advice" role="note">{`Up to 5 terms are searched at once. Left out: ${s(m.leftOut)}. Search those separately.`}</div> : null}
    </>
  );
}

// ── what a filter hides ──────────────────────────────────────────────────────────────────────────────────────────
type Hint = { kind: "unstated" | "value" | "distance"; m: any };
const them = (h: { one: boolean }) => (h.one ? "it" : "them");

/** hiddenHintHtml() */
export function HiddenHint({ kind, m }: Hint) {
  if (kind === "unstated") {
    return (
      <>
        <span><strong>{s(m.n)}</strong>{` notice${m.one ? "" : "s"} with no location stated ${m.one ? "is" : "are"} hidden by your county filter`}</span>
        <button type="button" className="btn btn--small btn--secondary">{`Show ${them(m)}`}</button>
      </>
    );
  }
  if (kind === "value") {
    return (
      <>
        <span><strong>{s(m.n)}</strong>{` more tender${m.one ? "" : "s"} above your maximum value`}</span>
        <button type="button" className="btn btn--small btn--secondary" data-relax-filter="valuemax">{`Show ${them(m)}`}</button>
      </>
    );
  }
  const unknown = m.unknown ? (
    <>
      <span><strong>{s(m.unknown.n)}</strong>{" with no known place"}</span>
      <button type="button" className="btn btn--small btn--secondary" data-relax-filter="distance-unknown">{`Show ${them(m.unknown)}`}</button>
    </>
  ) : null;
  const partly = m.partly ? (
    <>
      <span><strong>{s(m.partly.n)}</strong>{" only partly in range (the area's centre is further away)"}</span>
      <button type="button" className="btn btn--small btn--secondary" data-relax-filter="distance-partly">{`Show ${them(m.partly)}`}</button>
    </>
  ) : null;
  return <><span>Hidden by the distance limit:</span>{" "}{unknown}{unknown && partly ? " " : null}{partly}</>;
}

// ── the search progress line (#searchProgressText), searchLineHtml() in 21-search-run.js ─────────────────────────
type Detail = { waiting: string[]; failed: string[]; done: string[]; tip: string } | null;
type Line = { kind: string; shown?: string; failed?: string[]; late?: boolean; text?: string; label?: string; detail?: any; stillOut?: string;
  slow?: boolean; left?: number; saved?: string; done?: number; all?: number; wait?: string };

function LineDetail({ d }: { d: Detail }) {
  if (!d) return null;
  const parts = [];
  if (d.waiting.length) parts.push(<span key="w" className="sp-wait" title="Still working">{"⏳ " + d.waiting.map(s).join(", ")}</span>);
  if (d.failed.length) parts.push(<span key="f" className="sp-fail" title="No answer">{"No answer: " + d.failed.map(s).join(", ")}</span>);
  if (d.done.length) parts.push(<span key="d" className="sp-done" title="Answered">{"✓ " + d.done.map(s).join(", ")}</span>);
  return <span className="sp-sources" title={s(d.tip)}>{parts.flatMap((p, i) => (i ? [" · ", p] : [p]))}</span>;
}

export function SearchLine(v: Line) {
  if (v.kind === "finished") return <>{"✓ Search finished — " + s(v.shown) + " found. No full answer from " + (v.failed || []).map(s).join(", ") + "." + (v.late ? " Late answers will be added as they arrive." : "")}</>;
  if (v.kind === "complete") return <>{"✓ " + s(v.text)}</>;
  if (v.kind === "stopped" || v.kind === "paused") return <><span className={"search-progress-state search-progress-state--" + v.kind}>{s(v.label)}</span>{" — " + s(v.detail)}</>;
  if (v.kind === "background") {
    return (
      <span title={s(v.stillOut)}><strong>Results ready to use</strong>{" — " + (v.slow
        ? s(v.stillOut) + " is still being searched (it takes 2–3 minutes); its tenders are added when it answers"
        : "still checking " + v.left + " portal" + (v.left === 1 ? "" : "s")) + (v.saved ? " (showing " + s(v.saved) + ")" : "")}</span>
    );
  }
  return <><span className="search-progress-spinner"></span>{" Searching portals: " + v.done + " of " + v.all + " finished" + s(v.wait) + "..."}<LineDetail d={v.detail} /></>;
}
