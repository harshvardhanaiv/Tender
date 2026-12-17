// The tender workspace's header (.ws-bar, Phase 3 step 12): back button, the tender's title, its chips (company, buyer,
// portal, deadline) and the four tabs. Draws exactly the markup of wsBarHtml() in web/js/app/49-tender-workspace.js from
// the same model; buildBar() there adds the Back, tab and hover listeners after each draw (drawn afresh each time).
/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));

type Tab = { view: string; label: string; selected: boolean; title: string };
type Bar = { crumb: string; title: string; company: string; buyer: string; source: string; deadline: any; tabs: Tab[] };

function Deadline({ d }: { d: any }) {
  if (d.kind === "notice") return <span className="ws-chip ws-chip--notice" title="A pre-market notice: nothing can be submitted yet">Notice · not open for bids</span>;
  if (d.kind === "when") {
    return (
      <>
        <span className="ws-chip ws-chip--when" title={d.title ? s(d.title) : undefined}>{"Closes " + s(d.text)}</span>
        {d.entered ? (
          <span className="ws-chip ws-chip--dlnote">
            {"From the tender documents · you entered " + s(d.entered)}{" "}
            <button type="button" className="ws-chip__btn" data-ws-use-entered="" title="Use the date you entered for this tender everywhere">{"Use " + s(d.entered)}</button>
          </span>
        ) : null}
      </>
    );
  }
  return <span className="ws-chip">No deadline stated</span>;
}

export function WsBar(m: Bar) {
  return (
    <>
      <div className="ws-bar__top">
        <button type="button" className="ws-bar__back" data-ws-back="">← Back to results</button>
        <span className="ws-bar__crumb">{"Tender search / " + s(m.crumb)}</span>
      </div>
      <h1 className="ws-bar__title">{s(m.title)}</h1>
      <div className="ws-bar__chips">
        {m.company ? (
          <span className="ws-chip ws-chip--company" data-ws-company=""
            title="Every tab of this tender (Summary, Clarifications, Bid response) is worked on as this company. Change it in the company box of the Bid response tab.">
            {"Bidding as: "}<strong>{s(m.company)}</strong>
          </span>
        ) : null}
        {m.buyer ? <span className="ws-chip">{s(m.buyer)}</span> : null}
        {m.source ? <span className="ws-chip">{s(m.source)}</span> : null}
        <Deadline d={m.deadline || { kind: "none" }} />
      </div>
      <div className="ws-tabs" role="tablist" aria-label="Tender views">
        {(m.tabs || []).map((t) => (
          <button key={t.view} type="button" className="ws-tab" role="tab" data-ws-view={s(t.view)} aria-selected={!!t.selected} title={s(t.title)}>{s(t.label)}</button>
        ))}
      </div>
    </>
  );
}
