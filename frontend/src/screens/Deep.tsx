// The tender workspace's Deep analysis (#modalBody, inside its own .ws-deep-view box): the prompt before a crawl
// (DeepPrompt) and the crawl result (Deep). Draws exactly the markup of deepPromptViewHtml() / deepViewHtml() at the end
// of js/app/25-deep-analysis.js from the same models (deepPromptModel, deepViewModel).
// The old code loads everything and handles every click and change (delegated on the page: the tabs, the ticks, the AI
// briefing, drafting a form's answers, the questions to the buyer, Re-scan and the downloads); it keeps what changed in
// _deepUi and draws this again (deepRedraw). Boxes the reader types in keep their text and focus (kept.tsx); the pasted
// form questions are never set by the model, so a file read into one stays.
import { Fragment, type ReactNode } from "react";
import { css } from "../format";
import { KeptText, KeptTick } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
const TABS: [string, string][] = [["overview", "Overview"], ["dates", "Dates & asks"], ["docs", "Documents & pages"], ["text", "Everything read"], ["clar", "Questions to buyer"]];
const SMALL_BTN = "font-size:11px;padding:2px 8px";
const AI_BOX = "border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:12px 14px;margin-bottom:16px";
const UL = "margin:0;padding-left:18px";

function Link({ url, text }: { url: string; text?: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" style={css("word-break:break-all")}>{text || url}</a>;
}
// a found-in name, linked to where it was found when there is a link
function SrcLink({ name, url }: { name: string; url: string }) {
  return url ? <Link url={url} text={name} /> : <>{name}</>;
}
function Sec({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <div className="analysis-section ws-section"><h3>{title}</h3>{children}</div>;
}

// ── before a crawl ───────────────────────────────────────────────────────────────────────────────────────────────────
export function DeepPrompt(m: any) {
  return (
    <div style={css("padding:6px 0")}>
      <p style={css("margin:0 0 8px")}>Reads the notice, its linked pages and documents, and lists the deadlines, forms and requirements it finds. This can take a minute or more.</p>
      <p style={css("margin:0 0 14px;font-size:13px;color:#64748b")}>The crawl itself uses no credits. The optional AI briefing afterwards shows its cost before it runs.</p>
      {m.closed ? <p style={css("margin:0 0 14px;font-size:13px;color:#b45309")}>This notice is closed or awarded, so there is nothing left to bid on and deep analysis is switched off.</p> : null}
      <button type="button" className="btn btn--summary" id="btnDeepConfirmRun" disabled={Boolean(m.closed)}>🔬 Run deep analysis</button>
    </div>
  );
}

// ── the AI briefing box ──────────────────────────────────────────────────────────────────────────────────────────────
function BriefingTick({ x, children }: { x: any; children: ReactNode }) {
  return (
    <li style={css("list-style:none;margin-left:-18px;margin-bottom:6px;display:flex;gap:8px;align-items:flex-start")}>
      <KeptTick className="deep-check" data-label={x.label} checked={Boolean(x.done)} style={css("margin-top:3px")} />{" "}
      <div>{children}</div>
    </li>
  );
}
function List({ items, children }: { items: any[]; children: (x: any, i: number) => ReactNode }) {
  return items.length ? <ul style={css(UL)}>{items.map(children)}</ul> : <span style={css("color:#64748b")}>Not stated</span>;
}
function Src({ s }: { s: string }) {
  return s ? <>{" "}<span style={css("color:var(--mute,#64748b);font-size:11px")}>({s})</span></> : null;
}
function BSec({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <div style={css("margin-bottom:12px")}><div style={css("font-weight:700;font-size:13px;color:#1e293b;margin-bottom:4px")}>{title}</div>{children}</div>;
}

function Briefing({ b }: { b: any }) {
  const [value, duration, payment, extension] = b.commercial;
  const count = b.count;
  return (
    <div style={css("border:1px solid #bae6fd;background:#f0f9ff;border-radius:10px;padding:14px;margin-bottom:16px")}>
      <div style={css("font-weight:700;color:#0369a1;margin-bottom:8px")}>🧠 AI briefing: nothing to miss</div>
      <p style={css("margin:0 0 12px;line-height:1.5")}>{b.headline}</p>
      <BSec title={<>✅ How to respond, in order <span id="deepChecklistCount" style={css("font-weight:600;font-size:12px;margin-left:6px" + (count ? ";color:" + count.color : ""))}>{count ? count.text : ""}</span></>}>
        <List items={b.steps}>{(x, i) => (
          <BriefingTick key={i} x={x}>
            <strong>{x.step}</strong>{x.deadline ? <>{" · "}<span style={css("color:#b45309")}>{x.deadline}</span></> : null}<br />{x.detail}
            {x.url ? <>{" "}<Link url={x.url} /></> : null}<Src s={x.source} />
          </BriefingTick>
        )}</List>
      </BSec>
      <BSec title="⚠️ Must not miss">
        <List items={b.mustNotMiss}>{(x, i) => <li key={i} style={css("margin-bottom:3px")}><strong>{x.item}</strong>: {x.why}<Src s={x.source} /></li>}</List>
      </BSec>
      <BSec title="⏰ Deadlines">
        <List items={b.deadlines}>{(x, i) => <li key={i}><strong>{x.when}</strong> {x.what}<Src s={x.source} /></li>}</List>
      </BSec>
      <BSec title="🔒 Mandatory requirements"><List items={b.mandatory}>{(x, i) => <li key={i}>{x}</li>}</List></BSec>
      <BSec title="📎 Documents to submit"><List items={b.docs}>{(x, i) => <BriefingTick key={i} x={x}>{x.label}</BriefingTick>}</List></BSec>
      <BSec title="🎯 Evaluation criteria"><List items={b.evaluation}>{(x, i) => <li key={i}>{x}</li>}</List></BSec>
      <BSec title="📦 Scope"><div>{b.scope}</div></BSec>
      <BSec title="💷 Commercial"><div>Value: {value} · Duration: {duration} · Payment: {payment} · Extension: {extension}</div></BSec>
      {b.changes.length ? <BSec title="🔄 Changes between notice versions"><List items={b.changes}>{(x, i) => <li key={i}>{x}</li>}</List></BSec> : null}
      {b.risks.length ? <BSec title="❓ Risks and ambiguities"><List items={b.risks}>{(x, i) => <li key={i}>{x}</li>}</List></BSec> : null}
      {b.contacts.length ? <BSec title="☎️ Contacts"><List items={b.contacts}>{(x, i) => <li key={i}>{x.who} {x.how}</li>}</List></BSec> : null}
      {b.coverage.length ? (
        <div style={css("border-top:1px dashed #94a3b8;padding-top:8px;margin-top:8px")}>
          <div style={css("font-weight:700;font-size:12px;color:#b45309")}>Not covered by this analysis</div>
          <ul style={css("margin:4px 0 0;padding-left:18px;font-size:12px;color:#92400e")}>{b.coverage.map((c: string, i: number) => <li key={i}>{c}</li>)}</ul>
        </div>
      ) : null}
      <div style={css("font-size:11px;color:#64748b;margin-top:8px")}>AI summary of the crawled text. Check dates and instructions against the buyer&apos;s notice before relying on them. Saved for you.{" "}
        <button type="button" className="btn" style={css(SMALL_BTN + ";margin-left:6px")} data-deep-run-ai="1">Re-run ({b.cost} credits)</button>
      </div>
    </div>
  );
}

function AiBox({ ai }: { ai: any }) {
  if (!ai) return null;
  if (ai.state === "run") {
    return (
      <div style={css(AI_BOX)}>
        <button type="button" className="btn btn--summary" data-deep-run-ai="1">🧠 Run AI briefing ({ai.cost} credits)</button>{" "}
        <span style={css("font-size:12px;color:#475569;margin-left:8px")}>The crawl results below are free. The briefing lists every step, deadline and requirement.</span>
      </div>
    );
  }
  if (ai.state === "loading") return <div style={css(AI_BOX)}><span className="blink-cursor">🧠 AI is reading everything that was crawled…</span></div>;
  if (ai.state === "error") {
    return (
      <p style={css("color:#b91c1c;font-size:13px;margin-bottom:12px")}>AI briefing unavailable: {ai.error}. The crawl results below are still complete.{" "}
        <button type="button" className="btn" style={css(SMALL_BTN)} data-deep-run-ai="1">Try again</button>
      </p>
    );
  }
  return <Briefing b={ai.briefing} />;
}

// ── a response form ──────────────────────────────────────────────────────────────────────────────────────────────────
function FormOut({ o }: { o: any }) {
  if (!o) return null;
  if (!o.answers) return o.busy ? <span className="blink-cursor">{o.msg}</span> : <span style={css("color:#b91c1c")}>{o.msg}</span>;
  const act = (name: string, i: number, label: string) => <a href="#" data-deep-act={name} data-form={o.fi} data-i={i}>{label}</a>;
  return (
    <>
      <div style={css("font-size:12px;color:#92400e;margin-bottom:6px")}>Drafts only. Nothing was submitted. Edit any answer below (your edits are saved), fill the ones marked &quot;needs your input&quot;, then paste into the form.</div>
      {o.answers.map((a: any, i: number) => (
        <div key={i} style={css(`border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${a.needs ? "#fffbeb" : "#fff"}`)}>
          <div style={css("font-weight:600")}>{i + 1}. {a.question}</div>
          {a.options ? <div style={css("font-size:11px;color:#64748b")}>Options: {a.options}</div> : null}
          {a.needs ? <div style={css("color:#b45309;margin-top:3px")}>⚠️ Needs your input: {a.note}</div> : null}
          <KeptText className="deep-ans" data-form={o.fi} data-i={i} rows={3} style={css("width:100%;margin-top:4px;font-size:13px")} value={a.answer} />
          <div style={css("font-size:11px;color:var(--mute,#64748b);margin-top:2px")}>
            {a.source ? "Based on: " + a.source + " · " : ""}{act("copy", i, a.copy)} · {act("redraft", i, a.redraft)} · {act("bank", i, a.bank)}
          </div>
        </div>
      ))}
      <button type="button" className="btn" data-deep-act="copyall" data-form={o.fi} data-i="0">{o.copyAll}</button>
    </>
  );
}

function Form({ f, fi, cost }: { f: any; fi: number; cost: number }) {
  return (
    <div style={css("margin-bottom:10px")}>
      <div><Link url={f.url} text={f.label} />{f.unreachable ? <>{" "}<span style={css("color:#b91c1c")}>(link did not open)</span></> : null}</div>
      <label style={css("font-size:12px;display:inline-flex;gap:6px;align-items:center;margin-top:3px")}>
        <KeptTick className="deep-check" data-form-tick="1" data-label={f.tick} checked={Boolean(f.done)} /> I have submitted this form
      </label>
      {f.context ? <div style={css("font-size:12px;color:#475569;margin-top:3px")}>…{f.context}…</div> : null}
      <div style={css("font-size:11px;color:#64748b;margin-top:2px")}>Found in: {f.foundIn}</div>
      <div style={css("margin-top:8px")}>
        {f.readable
          ? <div style={css("font-size:12px;color:#166534")}>Read {f.questions} questions from this form.</div>
          : <>
            <div style={css("font-size:12px;color:#92400e")}>{f.reason} Open the form, copy its questions and paste them here:</div>
            <textarea id={`deepFormPaste${fi}`} rows={4} style={css("width:100%;margin-top:4px;font-size:12px")} placeholder="Paste the form's questions here" />
            <div style={css("font-size:12px;color:#475569;margin-top:2px")}>Or upload the questionnaire (Word, PDF, Excel or text): <input type="file" data-deep-file={fi} accept=".docx,.doc,.pdf,.txt,.xlsx" /></div>
          </>}
        <button type="button" className="btn btn--summary" style={css("margin-top:6px")} data-deep-draft={fi} disabled={Boolean(f.busy)}>✍️ Draft answers with AI ({cost} credits)</button>
        <div id={`deepFormOut${fi}`} style={css("margin-top:8px;font-size:13px")}><FormOut o={f.out} /></div>
      </div>
    </div>
  );
}

// ── the tabs ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function Overview({ r, ready }: { r: any; ready: any }) {
  return (
    <>
      <div className="ws-overview">
        <div className="ws-overview__stats">
          {r.chips.map((c: any, i: number) => <span key={i} className={c.cls}>{c.pre}{c.b != null ? <strong>{c.b}</strong> : null}{c.post || ""}</span>)}
        </div>
        {r.stripNote ? <p className="ws-overview__meta">Red and amber items lose a bid if they are missed.</p> : null}
      </div>
      <div className="deep-ready" id="deepReadyBar" hidden={!(ready && ready.total)}>
        <div style={css("font-size:12px;font-weight:700;margin-bottom:4px")}>Ready to submit: <span id="deepReadyText">{ready ? `${ready.done} of ${ready.total} steps done` : ""}</span></div>
        <div className="deep-ready__track"><div className="deep-ready__fill" id="deepReadyFill" style={ready ? { width: `${ready.pct}%`, background: ready.color } : undefined} /></div>
      </div>
      {r.conflicts.map((c: any, i: number) => (
        <div key={i} style={css("border:1px solid #fdba74;background:#fff7ed;border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:13px;color:#9a3412")}>
          <strong>⚠ The {c.clar ? "clarification" : "submission"} date is given as more than one value.</strong> Confirm the right one with the buyer:{" "}
          <ul style={css("margin:4px 0 0;padding-left:18px")}>
            {c.dates.map((x: any, j: number) => (
              <li key={j}>{x.date} {x.url ? <Link url={x.url} text={x.foundIn} /> : <span style={css("color:var(--mute,#64748b)")}>({x.foundIn})</span>}</li>
            ))}
          </ul>
        </div>
      ))}
      {r.forms.length ? (
        <div style={css("border:1px solid #fca5a5;background:#fef2f2;border-radius:10px;padding:12px 14px;margin-bottom:16px")}>
          <div style={css("font-weight:700;color:#b91c1c;margin-bottom:6px")}>⚠️ Action required: {r.forms.length === 1 ? "a response form must be submitted" : r.forms.length + " response forms found"}</div>
          {r.forms.map((f: any, fi: number) => <Form key={fi} f={f} fi={fi} cost={r.formCost} />)}
        </div>
      ) : (
        <div style={css("border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:10px 14px;margin-bottom:16px;color:#166534")}>
          {" No online response form was found in the notice, its linked pages or its documents. Check the buyer's portal before bidding."}
        </div>
      )}
      {r.portals.length ? (
        <Sec title="🔗 Portals and external systems">
          {r.portals.map((p: any, i: number) => (
            <div key={i} style={css("margin-bottom:6px")}><Link url={p.url} text={p.label} /><div style={css("font-size:11px;color:#64748b")}>Found in: {p.foundIn}</div></div>
          ))}
        </Sec>
      ) : null}
    </>
  );
}

function Dates({ r }: { r: any }) {
  return (
    <>
      {r.ics ? (
        <div style={css("margin-bottom:10px")}>
          <button type="button" className="btn" data-deep-ics="1">📅 Add dates to my calendar (.ics)</button>{" "}
          <span style={css("font-size:12px;color:#64748b;margin-left:6px")}>With reminders 3 days and 1 day before.</span>
        </div>
      ) : null}
      {r.deadlines.length ? (
        <Sec title="⏰ Dates and deadlines">
          <ul style={css(UL)}>
            {r.deadlines.map((x: any, i: number) => (
              <li key={i} style={css("margin-bottom:4px")}>
                <strong>{x.date}</strong>{x.tag ? <>{" "}<span style={css("font-size:11px;background:#e2e8f0;border-radius:4px;padding:0 5px")}>{x.tag}</span></> : null}{" "}
                <span style={css("color:#64748b;font-size:12px")}>…{x.context}…</span>{" "}
                <span style={css("font-size:11px")}>(<SrcLink name={x.foundIn} url={x.url} />)</span>
              </li>
            ))}
          </ul>
        </Sec>
      ) : null}
      {r.instructions.length ? (
        <Sec title="📌 What the buyer asks bidders to do">
          <ul style={css(UL)}>
            {r.instructions.map((x: any, i: number) => (
              <li key={i} style={css("margin-bottom:4px")}>{x.text}{" "}<span style={css("color:var(--mute,#64748b);font-size:11px")}>(<SrcLink name={x.foundIn} url={x.url} />)</span></li>
            ))}
          </ul>
        </Sec>
      ) : null}
      {r.emails.length ? (
        <Sec title="✉️ Contact emails">
          {r.emails.map((e: string, i: number) => <Fragment key={i}>{i ? " · " : ""}<a href={`mailto:${e}`}>{e}</a></Fragment>)}
        </Sec>
      ) : null}
    </>
  );
}

function Docs({ r }: { r: any }) {
  return (
    <>
      {r.docs.length || r.unread.length ? (
        <Sec title={`📎 Documents (${r.docsRead} read)`}>
          {r.docs.map((x: any, i: number) => (
            <div key={"d" + i} style={css("margin-bottom:8px")}>
              {x.url ? <Link url={x.url} text={x.title} /> : " " + x.title}{" "}
              <span style={css("font-size:11px;color:#64748b")}> · {x.status}{x.chars ? ` · ${x.chars} characters` : ""}</span>
              {x.excerpt ? <div style={css("font-size:12px;color:#475569;margin-top:2px")}>{x.excerpt}…</div> : null}
            </div>
          ))}
          {r.unread.map((x: any, i: number) => (
            <div key={"u" + i} style={css("margin-bottom:6px")}><Link url={x.url} text={x.title} />{" "}<span style={css("font-size:11px;color:#b45309")}>· not read</span></div>
          ))}
        </Sec>
      ) : null}
      {r.pages.length ? (
        <Sec title={`📄 Pages crawled (${r.pages.length})`}>
          <ul style={css(UL)}>
            {r.pages.map((p: any, i: number) => (
              <li key={i} style={css("margin-bottom:3px")}><Link url={p.url} text={p.title} />{" "}<span style={css("font-size:11px;color:#64748b")}>· {p.status} · {p.chars} characters</span></li>
            ))}
          </ul>
        </Sec>
      ) : null}
      {r.otherLinks.length ? (
        <details className="ws-fold">
          <summary>Other links found ({r.otherLinks.length})</summary>
          <ul className="ws-fold__body" style={css("margin:6px 0 0;padding-left:32px")}>{r.otherLinks.map((l: any, i: number) => <li key={i}><Link url={l.url} text={l.label} /></li>)}</ul>
        </details>
      ) : null}
      {r.notes.map((n: string, i: number) => <p key={i} style={css("font-size:12px;color:#b45309")}>{n}</p>)}
    </>
  );
}

function Everything({ r }: { r: any }) {
  if (!r.fullText) return <p style={css("color:#64748b")}>No text was read.</p>;
  return (
    <>
      <div style={css("font-weight:600;font-size:13px;margin-bottom:6px")}>Everything that was read ({r.textChars} characters)</div>
      <pre style={css("white-space:pre-wrap;font-size:12px;max-height:60vh;overflow:auto;background:#f8fafc;padding:10px;border-radius:8px")}>{r.fullText}</pre>
    </>
  );
}

// the questions logged to the buyer; null while they load
function Questions({ items }: { items: any[] | null }) {
  if (!items) return <span style={css("color:#64748b")}>Loading…</span>;
  return (
    <>
      <p style={css("font-size:12px;color:#64748b;margin:0 0 8px")}>Send your questions through the buyer&apos;s portal, then log them here. When an answer changes what the bid must contain, tick the box: it stays on your Pipeline until you confirm the bid is updated.</p>
      {items.length ? items.map((c: any) => (
        <div key={c.id} style={css(`border:1px solid ${c.flag ? "#f59e0b" : "#e2e8f0"};border-radius:8px;padding:8px 10px;margin-bottom:8px;background:${c.flag ? "#fffbeb" : "#fff"}`)}>
          <div style={css("display:flex;gap:8px;justify-content:space-between")}>
            <div><strong>Q:</strong> {c.question}{" "}<span style={css("font-size:11px;color:var(--mute,#64748b)")}>asked {c.askedAt}</span></div>
            <a href="#" data-clar-del={c.id} style={css("font-size:11px;color:#b91c1c")}>Delete</a>
          </div>
          <KeptText data-clar-answer={c.id} rows={2} style={css("width:100%;margin-top:4px;font-size:13px")} placeholder="Paste the buyer's answer when it arrives" value={c.answer} />
          <div style={css("font-size:12px;margin-top:3px;display:flex;gap:12px;flex-wrap:wrap;align-items:center")}>
            <span style={css(`color:${c.answered ? "#166534" : "#b45309"}`)}>{c.answered ? "Answered " + c.answeredAt : "Waiting for the buyer"}</span>
            <label><KeptTick data-clar-change={c.id} checked={Boolean(c.changes)} /> This answer changes a requirement</label>
            {c.flag ? <a href="#" data-clar-ack={c.id}>I have updated my bid</a> : null}
          </div>
        </div>
      )) : <p style={css("color:#64748b")}>No questions logged yet.</p>}
      <KeptText id="deepClarNew" rows={2} style={css("width:100%;font-size:13px")} placeholder="Question you sent (or will send) to the buyer" value="" />
      <button type="button" className="btn btn--summary" style={css("margin-top:4px")} data-clar-add="1">Log question</button>
    </>
  );
}

// ── the result ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function Deep(m: any) {
  const r = m.result;
  const panels: Record<string, ReactNode> = {
    overview: <Overview r={r} ready={m.ready} />,
    dates: <Dates r={r} />,
    docs: <Docs r={r} />,
    text: <Everything r={r} />,
    clar: <div id="deepClarBox"><Questions items={m.clar} /></div>,
  };
  return (
    <>
      <div id="deepAiBox"><AiBox ai={m.ai} /></div>
      {m.savedAt ? (
        <div className="notice notice--info" style={css("margin:0 0 10px;padding:8px 12px;border-radius:8px;background:#eff6ff;color:#1e3a8a;font-size:13px")}>
          Saved deep analysis from {m.savedAt}, kept in History. Use Refresh to crawl the tender again.
        </div>
      ) : null}
      <div className="deep-tabs" role="tablist">
        {TABS.map(([n, label]) => (
          <button key={n} type="button" role="tab" className={"deep-tab" + (n === m.tab ? " is-active" : "")} data-deep-tab={n}>{label}</button>
        ))}
      </div>
      {TABS.map(([n]) => <div key={n} className="deep-tabpanel" data-deeptab={n} hidden={n !== m.tab}>{panels[n]}</div>)}
      <div style={css("font-size:11px;color:#64748b;margin-top:8px")}>
        Crawled in {r.elapsed}s{r.cached ? " (saved result)" : ""} ·{" "}
        <button type="button" id="btnDeepRefresh" className="btn" style={css(SMALL_BTN)}>Re-scan</button>{" "}
        <button type="button" className="btn" style={css(SMALL_BTN)} data-deep-export="word">Download Word</button>{" "}
        <button type="button" className="btn" style={css(SMALL_BTN)} data-deep-export="pdf">Print / save as PDF</button>
      </div>
    </>
  );
}
