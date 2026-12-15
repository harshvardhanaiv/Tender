// The internal bid plan in the Bid response page (Phase 3 step 9). Four parts, each drawn from the old code's model:
//   BidPlan       #bidModalBody: the frame round the tracker, the reading line, the error line or the ask for tender
//                 documents (bidPlanModel / bidPlanViewHtml in js/app/28-bid-modal.js). The two tracker boxes inside are
//                 left to the old code (keepOut), which draws the next two parts into them.
//   BidPlanTop    #bidPlanTrackTop: done count, bar, Delegate button and who has a link (bptTopModel / bptTopHtml).
//   BidPlanItems  #bidPlanTrack: the sections and their items (BidPlanTracker.listModel / listHtml in bid-plan-tracker.js,
//                 which plan.html, the delegate's page, still draws as HTML).
//   BptDelegate   the Delegate window (bptDelegateModel / bptDelegateHtml).
// The old code handles every tick and button with one listener per box (BidPlanTracker.wire, bindBptTop, a page-wide
// click for the frame's two buttons) and draws again after each change; the open edit box and note box are in the model.
import { Fragment, useLayoutEffect, useRef } from "react";
import { css } from "../format";
import { keepOut } from "./foreign";
import { KeptText } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
const MUTED = css("color:var(--muted,#64748b);");

// A tick that shows the model's value after every draw. The old code draws again once the server has answered, so a
// tick that did not save goes back, as the old full redraw did.
function ModelTick({ checked, ...rest }: { checked: boolean } & Record<string, any>) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (ref.current) ref.current.checked = checked; });
  return <input ref={ref} type="checkbox" defaultChecked={checked} {...rest} />;
}

export function BidPlan(m: any) {
  if (m.kind === "loading") {
    return <div style={css("padding:24px;text-align:center;color:var(--muted,#64748b);")}>Reading the tender documents to build your plan. This takes up to a minute.</div>;
  }
  if (m.kind === "needsDocs") {
    return (
      <div style={css("padding:18px 20px;border:1px solid #f1d9a8;background:#fdf6e6;border-radius:12px;")}>
        <div style={css("font-weight:700;margin-bottom:4px;")}>Add the tender documents to build the plan</div>
        <div style={css("color:#5b6785;margin-bottom:12px;")}>The portal notice for this tender is too short to plan from, and no documents could be fetched automatically. Upload the ITT or instructions (PDF, Word, Excel, TXT), or paste the text, then click Bid plan again.</div>
        <button type="button" id="btnPlanAddDocs" className="btn btn--small" style={css("background:#c58a1b;color:#1b1303;border:0;font-weight:700;")}>Add tender documents</button>
      </div>
    );
  }
  if (m.kind === "error") return <div style={css("padding:16px;color:#991b1b;")}>{m.message} You can still generate the bid.</div>;
  return (
    <div className="bid-plan" style={css("padding:14px 4px;font-size:13px;line-height:1.5;")}>
      <div style={css("display:flex;justify-content:space-between;gap:8px;align-items:baseline;flex-wrap:wrap;")}>
        <h3 style={css("margin:0;font-size:15px;")}>🗺 Bid plan</h3>
        <span style={css("font-size:11.5px;color:var(--muted,#64748b);")}>
          Internal. Not part of the submission.
          {m.saved ? <>{" "}<button type="button" className="bpt-btn" id="btnBidPlanRebuild" title="Read the tender documents again and rebuild the plan. Ticks and notes stay with items that are unchanged.">↻ Rebuild from documents</button></> : null}
        </span>
      </div>
      {m.head ? <div style={css("color:var(--muted,#64748b);margin-top:2px;")}>{m.head}</div> : null}
      {m.warnings.length ? (
        <div style={css("margin-top:10px;padding:8px 12px;border-radius:8px;background:#fef3c7;color:#78350f;")}>
          <ul style={css("margin:0 0 0 16px;padding:0;")}>{(m.warnings as string[]).map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      ) : null}
      {m.preMarket ? (
        <div style={css("margin-top:10px;padding:8px 12px;border-radius:8px;background:#e0f2fe;color:#075985;")}>
          <strong>Notice, not open for bids.</strong> Nothing can be submitted yet, so there are no files to prepare.
        </div>
      ) : null}
      <div id="bidPlanTrackTop" ref={keepOut} />
      <div id="bidPlanTrack" ref={keepOut} />
      {m.flagNote ? <div style={css("font-size:11.5px;color:var(--muted,#64748b);margin-top:4px;")}>⚑ = you have to do something by this date.</div> : null}
      {m.empty ? <p>The documents did not state what to submit. Upload the buyer's invitation to tender or instructions and run the plan again.</p> : null}
      {m.read ? <div style={css("margin-top:14px;font-size:11.5px;color:var(--muted,#64748b);")}>Read: {m.read}</div> : null}
    </div>
  );
}

export function BidPlanTop(m: any) {
  return (
    <>
      <div className="bpt-top">
        <span><strong>{m.done} of {m.total}</strong> done</span>
        <span className="bpt-bar" aria-hidden="true"><i style={{ width: `${m.pct}%` }} /></span>
        {m.can
          ? <button type="button" className="bpt-btn bpt-btn--primary" id="btnBptDelegate">👤 Delegate…</button>
          : <span className="bpt-hint">Ticks and notes are kept once the plan belongs to a tender.</span>}
      </div>
      {m.delegates.length ? (
        <div className="bpt-dels" aria-label="Delegates">
          {(m.delegates as any[]).map((d) => (
            <div key={d.token} className="bpt-del" data-token={d.token}>
              <span>
                <strong>{d.name || d.email}</strong>{d.name ? <>{" "}<span className="bpt-hint">{d.email}</span></> : null}
                {` · ${d.edit ? "can edit" : "can tick and add notes"} · ${d.parts} part${d.parts === 1 ? "" : "s"} · `}
                <span className="bpt-hint">{d.seen ? `opened ${d.seen}` : "not opened yet"}</span>
              </span>
              <span className="bpt-sec__tools">
                <label className="bpt-hint" title="Email me when they tick an item or add a note"><ModelTick checked={d.notify} data-bpt-notify="" /> Email me updates</label>
                <button type="button" className="bpt-btn" data-bpt-copy={d.link}>Copy link</button>
                <button type="button" className="bpt-btn" data-bpt-remind="1">Email reminder</button>
                <button type="button" className="bpt-btn" data-bpt-remove="1">Remove</button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

// An item's text, from the kind of line it is (the same markup as the item's html in bid-plan-tracker.js)
function ItemText({ v }: { v: any }) {
  switch (v.kind) {
    case "file":
      return (
        <>
          {/* inline: the spaces between the name, the pill and who show */}
          <strong>{v.icon} {v.name}</strong>{" "}
          <span className={v.mandatory ? "bpt-pill is-req" : "bpt-pill"}>{v.mandatory ? "Required" : "Scored or optional"}</span>{" "}
          {v.who ? <span style={MUTED}>{v.who}</span> : null}
          {v.rules.length ? <ul className="bpt-rules">{(v.rules as string[]).map((r, i) => <li key={i}>{r}</li>)}</ul> : null}
        </>
      );
    case "date":
      return (
        <>
          <strong>{v.date}</strong>{` ${v.event}${v.flag ? " ⚑" : ""}`}
          {v.note ? <>{" "}<span style={MUTED}>({v.note})</span></> : null}
          {v.passed ? <>{" "}<em>(passed)</em></> : null}
        </>
      );
    case "req":
      return (
        <>
          {v.requirement}
          {v.evidence ? <>{" "}<span style={MUTED}>Proof: {v.evidence}.</span></> : null}
          {v.ifMissed ? <>{" "}<strong>If missed: {v.ifMissed}.</strong></> : null}
        </>
      );
    case "ruling":
      return <>{v.topic ? <><strong>{v.topic}:</strong>{" "}</> : null}{v.ruling}</>;
    default:
      return <>{v.text}</>;
  }
}

function Item({ i }: { i: any }) {
  const cls = "bpt-item" + (i.done ? " is-done" : "") + (i.faded ? " is-faded" : "") + (i.mine ? " is-mine" : "");
  return (
    <li className={cls} data-id={i.id}>
      <label className="bpt-check"><ModelTick checked={i.done} data-bpt-done={i.id} disabled={!i.canTick} aria-label="Done" /></label>
      <div className="bpt-body">
        <div className="bpt-text"><ItemText v={i.view} /></div>
        {i.ondocs ? <div className="bpt-ondocs">{i.ondocs}</div> : null}
        <div className="bpt-meta">
          {i.by ? <span>✓ {i.by}{i.at ? ` · ${i.at}` : ""}</span> : null}
          {i.who ? <span className="bpt-who">👤 {i.who}</span> : null}
          {i.canTick ? <button type="button" className="bpt-link" data-bpt-note={i.id}>{i.note ? "Edit note" : "+ Note"}</button> : null}
          {i.owner ? <button type="button" className="bpt-link" data-bpt-delegate={i.id}>Delegate</button> : null}
        </div>
        {i.note ? <div className="bpt-note">📝 {i.note}{i.noteBy ? <>{" "}<span style={MUTED}>— {i.noteBy}</span></> : null}</div> : null}
        <div className="bpt-noteedit" hidden={!i.noteOpen}>
          <KeptText rows={2} maxLength={2000} aria-label="Note" value={i.note} />
          <div className="bpt-row">
            <button type="button" className="bpt-btn bpt-btn--primary" data-bpt-note-save={i.id}>Save note</button>
            <button type="button" className="bpt-btn" data-bpt-note-cancel="1">Cancel</button>
          </div>
        </div>
      </div>
    </li>
  );
}

function Section({ s }: { s: any }) {
  const head = (
    <div className="bpt-sec__head">
      <h4>{s.title} <span className="bpt-count">{s.done}/{s.count}</span>{s.edited ? <>{" "}<span className="bpt-pill">Edited</span></> : null}</h4>
      <span className="bpt-sec__tools">
        {s.who ? <span className="bpt-who">👤 {s.who}</span> : null}
        {s.editButton ? <button type="button" className="bpt-btn" data-bpt-edit={s.key}>✎ Edit</button> : null}
        {s.delegateButton ? <button type="button" className="bpt-btn" data-bpt-delegate-sec={s.key}>Delegate section</button> : null}
      </span>
    </div>
  );
  const cls = s.mine ? "bpt-sec is-mine" : "bpt-sec";
  if (s.editing) {
    return (
      <section className={cls} data-sec={s.key}>
        {head}
        {/* keyed by its text: a saved or reset section opens with what is now in it */}
        <KeptText key={s.editText} className="bpt-editbox" rows={s.rows} aria-label={`${s.title}, one item per line`} value={s.editText} />
        <div className="bpt-hint">One item per line. Ticks and notes stay with lines you do not change.</div>
        <div className="bpt-row">
          <button type="button" className="bpt-btn bpt-btn--primary" data-bpt-save={s.key}>Save section</button>
          <button type="button" className="bpt-btn" data-bpt-cancel="1">Cancel</button>
          {s.resetButton ? <button type="button" className="bpt-btn" data-bpt-reset={s.key}>Back to the plan's text</button> : null}
        </div>
      </section>
    );
  }
  return (
    <section className={cls} data-sec={s.key}>
      {head}
      {s.items.length
        ? <ul className="bpt-list">{(s.items as any[]).map((i) => <Item key={i.id} i={i} />)}</ul>
        : <div className="bpt-hint">Nothing in this section.</div>}
    </section>
  );
}

export function BidPlanItems(m: any) {
  return (
    <>
      {(m.sections as any[]).map((s) => <Fragment key={s.key + (s.editing ? ":edit" : "")}><Section s={s} /></Fragment>)}
      {m.addOwn ? <div className="bpt-row"><button type="button" className="bpt-btn" data-bpt-edit="custom">+ Add our own checklist</button></div> : null}
    </>
  );
}

export function BptDelegate(m: any) {
  return (
    <div className="bpt-dlg__box" role="dialog" aria-modal="true" aria-labelledby="bptDlgTitle">
      <h3 id="bptDlgTitle">Delegate {m.pickSections ? "part of the bid plan" : `this ${m.kind}`}</h3>
      {m.pickSections ? (
        <>
          <div className="bpt-hint">Pick the sections they should work on.</div>
          {(m.sections as any[]).map((s) => (
            <label key={s.key} className="bpt-opt"><input type="checkbox" data-sec={s.key} /> {s.title} <span className="bpt-hint">({s.count})</span></label>
          ))}
        </>
      ) : <div style={css("padding:6px 8px;background:var(--surface-2,#f8fafc);border-radius:8px;")}>{m.label}</div>}
      {m.members.length ? (
        <label>Team member{" "}
          <select id="bptWho">
            <option value="">Someone else (enter their email)</option>
            {(m.members as string[]).map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
      ) : null}
      <label>Email<input type="email" id="bptEmail" placeholder="name@company.co.uk" autoComplete="off" /></label>
      <label>Name <span className="bpt-hint">(optional)</span><input type="text" id="bptName" maxLength={80} autoComplete="off" /></label>
      <label>What they can do</label>
      <label className="bpt-opt"><input type="radio" name="bptRole" value="contribute" defaultChecked /> Contribute: tick items and add notes</label>
      <label className="bpt-opt"><input type="radio" name="bptRole" value="edit" /> Edit: also change the text of any section</label>
      <label>Message <span className="bpt-hint">(optional, goes in the email)</span><textarea id="bptMsg" rows={3} maxLength={1500} placeholder="e.g. Please get the insurance certificates by Friday." /></label>
      <label className="bpt-opt"><input type="checkbox" id="bptSend" defaultChecked /> Email them the invitation now</label>
      <label className="bpt-opt"><input type="checkbox" id="bptNotify" defaultChecked /> Email me when they tick an item or add a note</label>
      <div className="bpt-hint">They get a private link to this plan. No account is needed; you can remove the link at any time.</div>
      <div id="bptDlgErr" className="bpt-hint" style={css("color:#b91c1c;")} role="alert" />
      <div className="bpt-row" style={css("justify-content:flex-end;margin-top:12px;")}>
        <button type="button" className="bpt-btn" data-x="1">Cancel</button>
        <button type="button" className="bpt-btn bpt-btn--primary" id="bptDlgGo">Delegate</button>
      </div>
    </div>
  );
}
