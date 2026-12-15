// Funding's AI tools window (#fundingAiModal): the title, the seven tool tabs and the open tool's pane (Run offer, saved
// result with its Copy / Download / Edit / Attach buttons, the editor, the user's edited version). Draws exactly the markup
// of modalHtml() in web/funding-ai.js from the same arguments. funding-ai.js keeps the state, runs the tools and handles
// every click and change on the window by the same data-fai-* marks. The boxes (question status and answer, project cost,
// evidence ticks, the editor) are not controlled by React: each is drawn with its kept value when the pane is drawn afresh
// (`nonce` changes), and redrawn without a new nonce while the user types, so only the progress lines and the sums change.
import { Fragment, type ReactNode } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type R = Record<string, any>;

const s = (v: unknown) => (v == null ? "" : String(v));

const TOOLS: [string, string, string][] = [
  ["eligibility", "Am I eligible?", "Compares the grant's conditions with your company profile."],
  ["summary", "Summary", "What the grant pays for, who can apply, key dates and what is most likely to rule you out."],
  ["draft", "Application draft", "A first draft from your profile and Answer Bank. Anything it cannot evidence is left as a gap for you to fill."],
  ["analysis", "Deep analysis", "Funder priorities, your strengths and weaknesses, competition, risks and a go or no-go view."],
  ["questions", "Questions for the funder", "What the call leaves unclear (match funding, eligible costs, state aid, deadlines), as questions you can send. Track which you asked and what they answered."],
  ["budget", "Budget and match", "What the grant pays for and its funding rate, then work out your grant and the match you need from your project cost."],
  ["evidence", "Evidence checklist", "The documents the funder is likely to ask for, ticked off against the files in your Documents."],
];
const DEFAULT_COSTS: R = { eligibility: 1, summary: 2, draft: 6, analysis: 5, questions: 2, budget: 2, evidence: 2 };
const QSTATUS: [string, string][] = [["todo", "To ask"], ["asked", "Asked"], ["answered", "Answered"]];
const VERDICT: R = {
  eligible: ["Eligible", "good"], probably: ["Probably eligible", "good"], unclear: ["Unclear", "warn"],
  unlikely: ["Unlikely", "bad"], not_eligible: ["Not eligible", "bad"],
};
const STATUS: R = { met: ["Met", "good"], unclear: ["Unclear", "warn"], not_met: ["Not met", "bad"] };
const RECOMMENDATION: R = { go: ["Go: apply", "good"], maybe: ["Maybe: needs a closer look", "warn"], no_go: ["No-go: not worth applying", "bad"] };
const STAGE: R = { application: "To apply", award: "If awarded", claim: "To claim" };
const EDITABLE = ["eligibility", "summary", "draft", "analysis"];

const keyOf = (text: unknown) => String(text || "").slice(0, 80);
const gbp = (n: number) => "£" + Math.round(n).toLocaleString("en-GB");

function Pill({ pair }: { pair: [string, string] }) {
  return <span className={"fai-pill fai-pill--" + pair[1]}>{s(pair[0])}</span>;
}

function List({ items }: { items: unknown }) {
  const a = items as unknown[] | null | undefined;
  return a && a.length ? <ul className="fai-list">{a.map((t, i) => <li key={i}>{s(t)}</li>)}</ul> : null;
}

const hasList = (items: unknown) => !!(items && (items as unknown[]).length);

function Block({ title, show, children }: { title: string; show: unknown; children: ReactNode }) {
  return show ? <section className="fai-block"><h4>{title}</h4>{children}</section> : null;
}

/** block(title, list(items)) */
function ListBlock({ title, items }: { title: string; items: unknown }) {
  return <Block title={title} show={hasList(items)}><List items={items} /></Block>;
}

/** block(title, para(text)) */
function ParaBlock({ title, text }: { title: string; text: unknown }) {
  return <Block title={title} show={text}><p>{s(text)}</p></Block>;
}

function Eligibility({ r }: { r: R }) {
  const crits: R[] = r.criteria || [];
  return (
    <>
      <div className="fai-verdict"><Pill pair={VERDICT[r.verdict] || VERDICT.unclear} />{" "}<span>{s(r.headline)}</span></div>
      <Block title="Each condition" show={crits.length}>
        <ul className="fai-crits">
          {crits.map((c, i) => (
            <li key={i} className="fai-crit">
              <div><Pill pair={STATUS[c.status] || STATUS.unclear} />{" "}<strong>{s(c.criterion)}</strong></div>
              {c.evidence ? <div className="fai-hint">{s(c.evidence)}</div> : null}
            </li>
          ))}
        </ul>
      </Block>
      <ListBlock title="Still needed to be sure" items={r.missing} />
      <ListBlock title="Next steps" items={r.next_steps} />
    </>
  );
}

function Summary({ r }: { r: R }) {
  return (
    <>
      <ParaBlock title="In short" text={r.overview} />
      <ListBlock title="What it funds" items={r.funds} />
      <ListBlock title="Who can apply" items={r.who_can_apply} />
      <ParaBlock title="Award" text={r.award} />
      <ListBlock title="Key dates" items={r.key_dates} />
      <ListBlock title="Most likely to rule you out" items={r.deal_breakers} />
      <ListBlock title="How to apply" items={r.how_to_apply} />
    </>
  );
}

function Draft({ r }: { r: R }) {
  return (
    <>
      <p className="fai-hint">A starting point, not a finished application. Check every statement is true for your organisation before you use it.</p>
      {(r.sections || []).map((x: R, i: number) => (
        <section key={i} className="fai-block">
          <h4>{s(x.heading)}</h4>
          <div className="fai-draft">{s(x.text).split("\n").flatMap((p, j) => (j ? [<br key={"b" + j} />, p] : [p]))}</div>
          {x.gaps && x.gaps.length ? <div className="fai-gaps"><strong>You need to add:</strong><List items={x.gaps} /></div> : null}
        </section>
      ))}
      <ListBlock title="Everything still missing" items={r.gaps} />
    </>
  );
}
function Analysis({ r }: { r: R }) {
  return (
    <>
      <div className="fai-verdict"><Pill pair={RECOMMENDATION[r.recommendation] || RECOMMENDATION.maybe} />{" "}<span>{s(r.reason)}</span></div>
      <ListBlock title="What the funder wants" items={r.funder_priorities} />
      <ListBlock title="Where you fit" items={r.strengths} />
      <ListBlock title="Where you do not fit yet" items={r.weaknesses} />
      <ParaBlock title="Competition" text={r.competition} />
      <ListBlock title="What an assessor will look for" items={r.assessment_hints} />
      <ListBlock title="Risks" items={r.risks} />
      <ListBlock title="Next steps" items={r.next_steps} />
    </>
  );
}

function Questions({ r, state }: { r: R; state: R }) {
  const kept: R = (state && state.q) || {};
  const qs: R[] = r.questions || [];
  const done = qs.filter((q) => (kept[keyOf(q.question)] || {}).status === "answered").length;
  return (
    <>
      <div className="fai-bar">
        <span className="fai-hint" id="faiQProgress">{done + " of " + qs.length + " answered"}</span>
        <button type="button" className="btn" data-fai-copy="questions">Copy all questions</button>
      </div>
      {qs.length ? (
        <ul className="fai-qs">
          {qs.map((q, i) => {
            const k = keyOf(q.question);
            const cur: R = kept[k] || {};
            return (
              <li key={i + ":" + k} className="fai-q" data-fai-q={k}>
                <div className="fai-q__top"><strong>{s(q.question)}</strong>{" "}<span className="fai-pill">{s(q.topic)}</span></div>
                {q.why ? <div className="fai-hint">{s(q.why)}</div> : null}
                <div className="fai-q__track">
                  <label>{"Status "}
                    <select data-fai-qstatus="" defaultValue={cur.status || "todo"}>
                      {QSTATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <input type="text" className="fai-input" data-fai-qnote="" maxLength={400} placeholder="What the funder answered" defaultValue={s(cur.note || "")} aria-label="Funder's answer" />
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="fai-hint">The grant text answers the usual questions. Nothing to ask.</p>}
    </>
  );
}

/** budgetCalc() in funding-ai.js: what the grant pays and what the applicant has to find */
function budgetCalc(grant: R, r: R, cost: unknown) {
  const total = Number(cost);
  if (!Number.isFinite(total) || total <= 0) return null;
  const rate = r && r.funding_rate_percent ? r.funding_rate_percent / 100 : null;
  const wanted = rate ? total * rate : total;
  const cap = grant && grant.max_award != null ? grant.max_award : null;
  const floor = grant && grant.min_award != null ? grant.min_award : null;
  const grantAmount = cap != null ? Math.min(wanted, cap) : wanted;
  const notes: string[] = [];
  if (cap != null && wanted > cap) notes.push(`The grant is capped at ${gbp(cap)} per project, so the cap sets the grant, not the funding rate.`);
  if (floor != null && grantAmount < floor) notes.push(`The smallest award is ${gbp(floor)}: a project this size is below it.`);
  if (!rate) notes.push("The call states no funding rate, so this assumes the grant could pay all of your cost up to the cap. Ask the funder.");
  return { total, grant: grantAmount, match: total - grantAmount, share: Math.round((grantAmount / total) * 100), notes };
}

/** calcHtml(grant, result, cost): the inside of #faiCalc */
export function FundingAiCalc({ grant, r, cost }: { grant: R; r: R; cost: unknown }) {
  const c = budgetCalc(grant, r, cost);
  if (!c) return <p className="fai-hint">Enter your total project cost to see the grant and the match you need.</p>;
  return (
    <>
      <div className="fai-calc">
        <div><span className="fai-hint">Grant</span><strong>{gbp(c.grant)}</strong><span className="fai-hint">{c.share + "% of cost"}</span></div>
        <div><span className="fai-hint">You find</span><strong>{gbp(c.match)}</strong><span className="fai-hint">{(100 - c.share) + "% of cost"}</span></div>
      </div>
      <List items={c.notes} />
    </>
  );
}

function Budget({ r, state, grant }: { r: R; state: R; grant: R }) {
  const cost = (state && state.cost) || "";
  const rate = r.funding_rate_percent ? `The grant pays ${r.funding_rate_percent}% of project cost. ${s(r.rate_note)}` : r.rate_note || "Not stated";
  return (
    <>
      <ParaBlock title="Funding rate" text={rate} />
      <section className="fai-block">
        <h4>Your numbers</h4>
        <label className="fai-field">{"Total project cost (£) "}
          <input type="number" min="0" step="100" className="fai-input" data-fai-cost="" defaultValue={s(cost)} placeholder="e.g. 80000" />
        </label>
        <div id="faiCalc"><FundingAiCalc grant={grant} r={r} cost={cost} /></div>
      </section>
      <ParaBlock title="Match funding" text={r.match_required} />
      <ListBlock title="Costs it pays for" items={r.eligible_costs} />
      <ListBlock title="Costs it does not pay for" items={r.ineligible_costs} />
      <ParaBlock title="State aid and subsidy control" text={r.state_aid} />
      <ListBlock title="Other conditions" items={r.other_conditions} />
    </>
  );
}

function Evidence({ r, state }: { r: R; state: R }) {
  const have: R = (state && state.have) || {};
  const items: R[] = r.items || [];
  const ready = items.filter((i) => have[keyOf(i.item)] || (i.documents && i.documents.some((d: R) => !d.expired))).length;
  return (
    <>
      <div className="fai-bar"><span className="fai-hint" id="faiEvProgress">{ready + " of " + items.length + " ready"}</span></div>
      {items.length ? (
        <ul className="fai-evs">
          {items.map((i, n) => {
            const k = keyOf(i.item);
            const docs: R[] = i.documents || [];
            return (
              <li key={n + ":" + k} className="fai-ev">
                <label><input type="checkbox" data-fai-have={k} defaultChecked={!!have[k]} />{" "}<strong>{s(i.item)}</strong></label>{" "}
                <span className="fai-pill">{s(STAGE[i.stage] || STAGE.application)}</span>
                {i.required ? null : <>{" "}<span className="fai-hint">likely</span></>}
                {i.why ? <div className="fai-hint">{s(i.why)}</div> : null}
                {docs.length ? (
                  <div className="fai-hint">{"In your Documents: "}
                    {docs.map((d, j) => (
                      <Fragment key={j}>
                        {j ? " " : null}
                        <span className={"fai-doc" + (d.expired ? " is-expired" : "")}>{s(d.filename) + (d.expired ? " (expired " + s(d.expiry_date) + ")" : "")}</span>
                      </Fragment>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="fai-hint">No documents are named in the call.</p>}
    </>
  );
}

/** resultHtml(kind, result, state, grant) */
export function FundingAiResult({ kind, result, state, grant }: { kind: string; result: R; state: R; grant: R }) {
  const r = result || {}, st = state || {}, g = grant || {};
  switch (kind) {
    case "eligibility": return <Eligibility r={r} />;
    case "summary": return <Summary r={r} />;
    case "draft": return <Draft r={r} />;
    case "analysis": return <Analysis r={r} />;
    case "questions": return <Questions r={r} state={st} />;
    case "budget": return <Budget r={r} state={st} grant={g} />;
    case "evidence": return <Evidence r={r} state={st} />;
    default: return null;
  }
}

const editedOf = (st: R) => (st && st.state && typeof st.state.edited === "string" && st.state.edited.trim() && !st.showAi ? st.state.edited : "");

function Edited({ text }: { text: string }) {
  const lines = String(text).split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <>
      {lines.map((l, i) => l.startsWith("## ") ? <h4 key={i} className="fai-edited__h">{l.slice(3)}</h4>
        : l.startsWith("- ") ? <p key={i} className="fai-edited__li">{"• " + l.slice(2)}</p> : <p key={i}>{l}</p>)}
    </>
  );
}

function Body({ kind, st, grant, text }: { kind: string; st: R; grant: R; text: string }) {
  if (st.editing) {
    return (
      <div className="fai-editor">
        <label className="fai-hint" htmlFor="faiEditArea">Edit the text. A line starting with "## " is a heading and "- " is a bullet.</label>
        <textarea id="faiEditArea" className="fai-input fai-editor__area" rows={18} maxLength={19000} defaultValue={text} />
        <div className="fai-actions">
          <button type="button" className="btn btn--primary" data-fai-act="save-edit">Save my version</button>
          <button type="button" className="btn" data-fai-act="cancel-edit">Cancel</button>
          {editedOf({ ...st, editing: false, showAi: false }) ? <button type="button" className="btn" data-fai-act="reset-edit">Go back to the AI version</button> : null}
        </div>
      </div>
    );
  }
  const mine = editedOf(st);
  if (mine) {
    return (
      <>
        <p className="fai-hint">{"Your edited version. "}<button type="button" className="fai-link" data-fai-act="show-ai">Show the AI version</button></p>
        <div className="fai-edited"><Edited text={mine} /></div>
      </>
    );
  }
  return (
    <>
      {(st.state || {}).edited && st.showAi
        ? <p className="fai-hint">{"The AI version. "}<button type="button" className="fai-link" data-fai-act="show-mine">Back to my edited version</button></p> : null}
      <FundingAiResult kind={kind} result={st.result} state={st.state} grant={grant} />
    </>
  );
}

type PaneProps = { kind: string; st: R | null | undefined; costs: R | null | undefined; grant: R; note?: string; editText?: string };

/** paneHtml(kind, state, costs, grant): the inside of #fundingAiBody. `editText` is toText()'s text for the editor (funding-ai.js
 *  works it out), `note` what the last Copy / Download / Attach / Save said (drawn into #faiActNote) */
export function FundingAiPane({ kind, st, costs, grant, note, editText }: PaneProps) {
  const tool = TOOLS.find((t) => t[0] === kind) || [kind, kind, ""];
  const cost = (costs || DEFAULT_COSTS)[kind];
  const price = cost > 0 ? `${cost} ${cost === 1 ? "credit" : "credits"}` : "free";
  if (!st || st.status === "loading") {
    return <p className="fai-hint" role="status">{st && st.running ? "Working on it. This can take up to a minute…" : "Checking for a saved result…"}</p>;
  }
  if (st.status === "error") {
    return (
      <>
        <p className="fai-error" role="alert">{s(st.error)}</p>
        <button type="button" className="btn btn--primary" data-fai-run={kind}>{"Try again (" + price + ")"}</button>
      </>
    );
  }
  if (st.status === "done") {
    const saved = st.cached ? "Saved result" + (st.savedAt ? " from " + String(st.savedAt).slice(0, 10) : "") + ". " : "";
    const tail = saved + "AI can be wrong: check anything important with the funder.";
    return (
      <>
        <div className="fai-bar">
          <span className="fai-hint">
            {st.profile && st.profile.name ? <>{"Based on your profile "}<strong>{s(st.profile.name)}</strong>{". " + tail}</> : tail}
          </span>
          <button type="button" className="btn" data-fai-run={kind} data-fai-refresh="1">{"Run again (" + price + ")"}</button>
        </div>
        <div className="fai-actions" role="group" aria-label="Use this result">
          <button type="button" className="btn" data-fai-act="copy">Copy</button>
          <button type="button" className="btn" data-fai-act="docx">Download .docx</button>
          {kind === "draft" ? <button type="button" className="btn" data-fai-act="bank" title="Keep each section in your Answer Bank so you can reuse it in other applications">Save to Answer Bank</button> : null}
          {EDITABLE.includes(kind) && !st.editing ? <button type="button" className="btn" data-fai-act="edit">Edit</button> : null}
          <button type="button" className="btn" data-fai-act="attach" title="Keep this as a Word file in your Documents">Attach to Documents</button>
          <span className="fai-hint" id="faiActNote" role="status">{s(note)}</span>
        </div>
        <Body kind={kind} st={st} grant={grant} text={s(editText)} />
      </>
    );
  }
  const blocked = grant && grant.fit && grant.fit.verdict === "unlikely" && cost > 0;
  const runAnyway = blocked && kind !== "eligibility";
  return (
    <>
      <p>{tool[2]}</p>
      {blocked ? (
        <p className="fai-warn" role="alert">
          <strong>Unlikely to qualify.</strong>
          {" " + s(grant.fit.blocker || "A condition of this grant does not match your company profile.").replace(/[.:;,\s]+$/, "") + ". The AI will work from the same facts, so check the full criteria with the funder before spending credits."}
        </p>
      ) : null}
      <button type="button" className="btn btn--primary" data-fai-run={kind}>{(runAnyway ? "Run anyway" : "Run") + ": " + price}</button>
    </>
  );
}

export type FundingAiProps = { grant: R; active: string; states: R; costs: R; note?: string; editText?: string; nonce?: number };

/** modalHtml(grant, active, states, costs): the whole window */
export function FundingAi({ grant, active, states, costs, note, editText }: FundingAiProps) {
  const g = grant || {};
  return (
    <div className="profile-modal funding-ai-page" role="document">
      <div className="profile-header">
        <div className="profile-header__left">
          <div className="profile-header__title-row">
            <h2 className="profile-header__title" id="fundingAiTitle" tabIndex={-1}>{s(g.name)}</h2>
            <span className="profile-header__scope">AI tools</span>
          </div>
          <span className="profile-header__sub">{s(g.funder || "")}</span>
        </div>
        <button type="button" className="profile-header__close" data-fai-close="" aria-label="Close">×</button>
      </div>
      <div className="fai-tabs" role="tablist" aria-label="AI tools">
        {TOOLS.map(([key, label]) => (
          <button key={key} type="button" role="tab" className={"fai-tab" + (key === active ? " is-active" : "")} data-fai-tab={key} aria-selected={key === active ? "true" : "false"}>{label}</button>
        ))}
      </div>
      <div className="fai-body" id="fundingAiBody">
        <FundingAiPane kind={active} st={(states || {})[active]} costs={costs} grant={g} note={note} editText={editText} />
      </div>
    </div>
  );
}
