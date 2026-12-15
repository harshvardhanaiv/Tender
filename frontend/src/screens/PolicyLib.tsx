// The policy templates window (Generate a policy, its form and the written policy), the certificate guides (Get a
// certificate) and the Answer Bank starter packs, Phase 3 step 11. Draws exactly the markup of windowHtml() in
// web/policy-lib.js from the same model ({nonce, title, view}); the old code's one click listener on the window reads
// every button.
import { Fragment, type ReactNode } from "react";
import { KeptSelect } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v));
const credits = (n: number) => (n > 0 ? `${n} ${n === 1 ? "credit" : "credits"}` : "free");
const WRITING = "Writing… this can take up to a minute";

/** items joined by a separator, as the HTML view joins its strings */
function joined(items: ReactNode[], sep: string) {
  return items.map((x, i) => <Fragment key={i}>{i ? sep : null}{x}</Fragment>);
}

function TemplateCards({ templates }: { templates: any[] }) {
  return <>{(templates || []).map((t, i) => (
    <button key={i} type="button" className="pl-card" data-pl-pick={str(t.key)}><strong>{str(t.title)}</strong><span className="pl-hint">{str(t.summary)}</span></button>
  ))}</>;
}

function Form({ t, opts }: { t: any; opts: any }) {
  const months: number[] = opts.reviewMonths || [12];
  const def = months.includes(opts.defaultReview) ? String(opts.defaultReview) : undefined; // none chosen: the first shows
  return (
    <>
      <button type="button" className="pl-back" data-pl-back="">← All policies</button>
      <h3>{str(t.title)}</h3><p className="pl-hint">{str(t.summary)}</p>
      <p className="pl-hint">Written for <strong>{str(opts.company || "your default company profile")}</strong> from its profile and the facts below. Anything it cannot know is left as a [bracketed] gap for you to fill. It is a starting point, not legal advice.</p>
      {(t.facts || []).map((f: any, i: number) => (
        <label key={i} className="pl-field">{str(f.label)}<input type="text" className="pl-input" data-pl-fact={str(f.key)} maxLength={400} placeholder={str(f.hint || "")} /></label>
      ))}
      <label className="pl-field">Approved by (name and job title)<input type="text" className="pl-input" data-pl-approved="" maxLength={120} placeholder="Leave blank to fill in later" /></label>
      <label className="pl-field">Review again in <select className="pl-input" data-pl-review="" defaultValue={def}>
        {months.map((m) => <option key={m} value={String(m)}>{m === 12 ? "1 year" : m + " months"}</option>)}
      </select></label>
      <div className="pl-actions"><button type="button" className="btn btn--primary" data-pl-write={str(t.key)} disabled={!!opts.busy}>{opts.busy ? WRITING : "Write policy: " + credits(opts.cost)}</button></div>
      {opts.error ? <p className="pl-error" role="alert">{str(opts.error)}</p> : null}
    </>
  );
}

function Result({ r }: { r: any }) {
  const d = r.document || {};
  const c = r.content || {};
  const gaps: string[] = c.gaps || [];
  return (
    <>
      <div className="pl-done"><strong>Saved to your Documents</strong>{` as ${str(d.filename)}${d.company_name ? " (" + str(d.company_name) + ")" : ""}. You will be reminded to review it by ${str(d.expiry_date)}.`}</div>
      <div className="pl-actions"><a className="btn btn--primary" href={str(d.download_url)} target="_blank" rel="noopener noreferrer">Download Word file</a><button type="button" className="btn" data-pl-back="">Write another</button></div>
      {gaps.length ? <div className="pl-gaps"><strong>Fill these in before you use it:</strong><ul>{gaps.map((g, i) => <li key={i}>{str(g)}</li>)}</ul></div> : null}
      <div className="pl-preview">{(c.sections || []).map((s: any, i: number) => (
        <section key={i} className="pl-sec"><h4>{str(s.heading)}</h4>{(s.paragraphs || []).map((p: string, j: number) => <p key={j}>{str(p)}</p>)}
          {(s.bullets || []).length ? <ul>{s.bullets.map((b: string, j: number) => <li key={j}>{str(b)}</li>)}</ul> : null}</section>
      ))}</div>
    </>
  );
}

function PackPreview({ p }: { p: any }) {
  const qs: any[] = p.questions || [];
  if (!qs.length) return null;
  const groups: { category: any; items: any[] }[] = [];
  qs.forEach((q) => {
    let g = groups.find((x) => x.category === q.category);
    if (!g) groups.push((g = { category: q.category, items: [] }));
    g.items.push(q.question);
  });
  return (
    <details className="pl-preview"><summary>{`Preview the ${qs.length} questions`}</summary>
      {groups.map((g, i) => <div key={i} className="pl-preview__group"><strong>{str(g.category)}</strong><ul>{g.items.map((x, j) => <li key={j}>{str(x)}</li>)}</ul></div>)}
    </details>
  );
}

function Packs({ packs, busyKey }: { packs: any[]; busyKey: string | null }) {
  return (
    <>
      {(packs || []).map((p, i) => (
        <div key={str(p.key) || i} className="pl-pack">
          <div><strong>{str(p.title)}</strong> <span className="pl-hint">{`${str(p.count)} answers`}</span><div className="pl-hint">{str(p.summary)}</div><PackPreview p={p} /></div>
          <button type="button" className="btn btn--primary" data-pl-pack={str(p.key)} disabled={busyKey != null && busyKey === p.key}>Add to my Answer Bank</button>
        </div>
      ))}
      <p className="pl-hint">Free. Each answer is an editable starting point with [bracketed] gaps for facts only you know. Questions you already have are left alone.</p>
    </>
  );
}

function CompanyPick({ opts }: { opts: { value: string; label: string; selected: boolean }[] | null }) {
  if (!opts) return null;
  const sel = opts.find((o) => o.selected) || opts[0];
  return (
    <label className="pl-company"><span>Add the answers for</span>
      <KeptSelect value={sel ? sel.value : ""} data-pl-company="">{opts.map((o, i) => <option key={i} value={o.value}>{o.label}</option>)}</KeptSelect>
    </label>
  );
}

function GuideCards({ guides }: { guides: any[] }) {
  return <>{(guides || []).map((g, i) => (
    <button key={i} type="button" className="pl-card" data-pl-guide={str(g.key)}><strong>{str(g.title)}</strong><span className="pl-hint">{str(g.short)}</span>
      <span className="pl-tags"><span className="pl-tag">{str(g.level)}</span>{(g.have || []).length ? <span className="pl-tag pl-tag--have">In your Documents</span> : null}</span></button>
  ))}</>;
}

const List = ({ items }: { items: string[] }) => (items && items.length ? <ul>{items.map((x, i) => <li key={i}>{str(x)}</li>)}</ul> : null);

function Guide({ g, note, titles }: { g: any; note: string; titles: Record<string, string> }) {
  const have: string[] = g.have || [];
  const pols = (g.policies || []).filter((k: string) => titles && titles[k])
    .map((k: string) => <button key={k} type="button" className="btn" data-pl-policy={k}>{`Write: ${titles[k]}`}</button>);
  const links = (g.links || []).map((l: any, i: number) => <a key={i} href={str(l.url)} target="_blank" rel="noopener noreferrer">{`${str(l.label)} ↗`}</a>);
  return (
    <>
      <button type="button" className="pl-back" data-pl-back-certs="">← All certificates</button><h3>{str(g.title)}</h3>
      {have.length ? <div className="pl-done">{`Looks like you already have this in Documents: ${have.map(str).join(", ")}. Check it is in date.`}</div> : null}
      <p>{str(g.what)}</p><p className="pl-hint"><strong>Why tenders ask:</strong>{" " + str(g.why)}</p>
      <div className="pl-facts"><div><span className="pl-hint">Who issues it</span>{str(g.issuer)}</div><div><span className="pl-hint">How long</span>{str(g.time)}</div>
        <div><span className="pl-hint">Roughly what it costs</span>{str(g.cost)}</div><div><span className="pl-hint">Renewal</span>{str(g.renewal)}</div></div>
      <h4>Steps</h4><ol className="pl-steps">{(g.steps || []).map((s: any, i: number) => <li key={i}><strong>{str(s.title)}</strong><div className="pl-hint">{str(s.detail)}</div></li>)}</ol>
      <h4>Have ready</h4><List items={g.needs} /><h4>Common mistakes</h4><List items={g.pitfalls} />
      {pols.length ? <><h4>Help with the preparation</h4><p className="pl-hint">TenderFlow can write these for you from your company profile:</p><div className="pl-actions">{joined(pols, " ")}</div></> : null}
      <p className="pl-hint">When you have it, upload the certificate in <strong>My Documents</strong> and add its expiry date so you are reminded to renew.</p>
      {links.length ? <p className="pl-hint">{joined(links, " · ")}</p> : null}
      <p className="pl-hint">{str(note || "")}</p>
    </>
  );
}

function Body({ v }: { v: any }) {
  switch (v.kind) {
    case "loading": return <p className="pl-hint">Loading…</p>;
    case "error": return <p className="pl-error" role="alert">{str(v.message)}</p>;
    case "list": return <><p className="pl-hint">Pick a policy. It is written for your company from its profile, saved into Documents with a review date, and can be downloaded as a Word file.</p><div className="pl-cards"><TemplateCards templates={v.templates} /></div></>;
    case "certs": return <><p className="pl-hint">Step-by-step help to get the certificates and evidence tenders ask for. Free.</p><div className="pl-cards"><GuideCards guides={v.guides} /></div></>;
    case "form": return <Form t={v.template} opts={v.opts} />;
    case "result": return <Result r={v.result} />;
    case "guide": return <Guide g={v.guide} note={v.note} titles={v.titles} />;
    case "starters": return (
      <><p className="pl-hint">Standard tender questions with an editable first answer, to add to your Answer Bank in one click.</p>
        <CompanyPick opts={v.company} /><Packs packs={v.packs} busyKey={v.busyKey} /><div id="plNote" className="pl-note" role="status">{str(v.note || "")}</div></>
    );
    default: return null;
  }
}

export function PolicyLib({ m }: { m: { nonce: number; title: string; view: any } }) {
  return (
    <div className="profile-modal pl-page" role="document">
      <div className="profile-header"><div className="profile-header__left"><h2 className="profile-header__title" id="plTitle" tabIndex={-1}>{str(m.title)}</h2></div>
        <button type="button" className="profile-header__close" data-pl-close="" aria-label="Close">×</button></div>
      <div className="pl-body" id="plBody">{m.view ? <Body v={m.view} /> : null}</div>
    </div>
  );
}
