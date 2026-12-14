// Growth Studio's Social, Calls and Inbox panes and the lists in the services picker. Each draws exactly the markup of
// socialPaneHtml() / callsPaneHtml() in web/growth-channels.js, inboxPaneHtml() in web/growth-inbox.js and listHtml() /
// cpvHtml() in web/growth-services.js, from the same models (socialView, callsView, inboxView, listModel, cpvModel).
// Those files handle every click, change and keystroke (they listen on the pane) and redraw from the model.
//
// What the user types is never controlled by React: each box, select, tick box and radio is drawn with its value when it
// first appears, and drawn afresh only when the controller puts a value into it from outside (the form's nonce changes:
// a new form, a starter idea, a number found on a notice). So typing, and the redraw after each key, never touch the box.

import { Fragment, useRef, type ReactNode } from "react";
import { Badge, Empty, ErrorNote, Loading, Note } from "./Growth";
import { ConnectBoxView, EmailConnect, OpenConnections, type ConnectBox } from "./GrowthBuilder";

const s = (v: unknown) => (v == null ? "" : String(v));
const noop = () => {};
type Tone = { text: string; tone: string };
type Attrs = Record<string, unknown>;

/** The value a box had when it was drawn; later values are the user's business (the parent changes the key to start again) */
function useFirst<T>(v: T): T {
  return useRef(v).current;
}

function TextBox({ value, ...attrs }: { value: string } & Attrs) {
  return <input {...attrs} defaultValue={useFirst(value)} />;
}

function TextArea({ value, ...attrs }: { value: string } & Attrs) {
  return <textarea {...attrs} defaultValue={useFirst(value)} />;
}

function Tick({ on, ...attrs }: { on: boolean } & Attrs) {
  return <input {...attrs} defaultChecked={useFirst(on)} />;
}

function Pick({ value, children, ...attrs }: { value: string; children: ReactNode } & Attrs) {
  return <select {...attrs} defaultValue={useFirst(value)}>{children}</select>;
}

// ── shared ──────────────────────────────────────────────────────────────────────────────────────
type Notice = null | { mail: true } | { title: string; text: string; ready: boolean };

function NoticeView({ n }: { n: Notice }) {
  if (!n) return null;
  if ("mail" in n) return <EmailConnect />;
  return (
    <section className="gs-card gs-conn-card" aria-label={s(n.title)}>
      <div className="gs-conn-card__txt">
        <div className="gs-card__title">{s(n.title)}</div>
        <p className="gs-hint gs-hint--warn">{s(n.text)}</p>
      </div>
      <div className="gs-actions gs-actions--tight">
        {n.ready
          ? <OpenConnections which="outreach" label="Open Connections" primary tip="Open Connections on this page to connect it." />
          : <OpenConnections which="outreach" label="Connect Outreach" primary tip="Sign in to Outreach, or create an account, in a window on this page." />}
        <button type="button" className="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again what is connected.">Refresh accounts</button>
      </div>
    </section>
  );
}

type Gate = { kind: "loading" } | { kind: "off"; notice: Notice; problem: string; box: ConnectBox | null };

function GateView({ g }: { g: Gate }) {
  if (g.kind === "loading") return <Loading text="Checking Outreach…" />;
  return <><NoticeView n={g.notice} /><Note tone="bad">{s(g.problem)}</Note>{g.box ? <ConnectBoxView b={g.box} /> : null}</>;
}

type Info = { live: boolean; credits: string | null; channels: string; text: string; box: ConnectBox };

function InfoBar({ i }: { i: Info }) {
  return (
    <>
      <p className="gs-hint gs-hint--block">
        {i.live ? <Badge tone="warn">Live key</Badge> : <Badge tone="good">Test mode</Badge>}
        {" Connected" + (i.credits != null ? " · " + i.credits + " credits in Outreach" : "") + "."}
        {i.channels ? <>{" Social channels: "}<strong>{s(i.channels)}</strong>{"."}</> : null}
        {s(i.text)}
      </p>
      <ConnectBoxView b={i.box} />
    </>
  );
}

const StatusBadge = ({ b }: { b: Tone }) => <Badge tone={b.tone}>{s(b.text)}</Badge>;

// ── social ──────────────────────────────────────────────────────────────────────────────────────
type Company = { kind: "loading" } | { kind: "none"; hint: string } | {
  kind: "pick"; noneOn: boolean; options: { value: string; label: string; on: boolean }[];
  brief: { name: string; where: string; about: string; website: string } | null; hints: string[]; nonce: number;
};

function CompanyView({ c }: { c: Company }) {
  if (c.kind === "loading") return <div className="gs-sp-company"><div className="gs-label">Post as</div><p className="gs-hint">Loading your companies…</p></div>;
  if (c.kind === "none") {
    return (
      <div className="gs-sp-company">
        <div className="gs-label">Post as</div>
        <p className="gs-hint gs-hint--warn">{s(c.hint)}</p>
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-open-profiles">Set up your company</button>
        <p className="gs-hint">You can still write a general post below.</p>
      </div>
    );
  }
  const on = c.options.find((o) => o.on);
  const b = c.brief;
  return (
    <div className="gs-sp-company">
      <label className="gs-label" htmlFor="gsChCompany">Post as</label>
      <Pick key={"company:" + c.nonce} value={on ? on.value : ""} id="gsChCompany" className="gs-select gs-select--sm" data-field="ch-company">
        <option value="">No company (a general post)</option>
        {c.options.map((o, i) => <option key={i} value={s(o.value)}>{s(o.label)}</option>)}
      </Pick>
      {b ? (
        <>
          <details className="gs-notes">
            <summary>{"What Outreach is told about " + b.name}</summary>
            <p className="gs-hint">The AI writes as this company and may only use these facts. Edit them in your company profile.</p>
            <ul className="gs-ch-answers">
              <li><strong>Name:</strong>{" " + b.name}</li>
              {b.where ? <li><strong>Based in:</strong>{" " + b.where}</li> : null}
              {b.about ? <li><strong>What it does:</strong>{" " + b.about}</li> : null}
              {b.website ? <li><strong>Website:</strong>{" " + b.website}</li> : null}
            </ul>
            <button type="button" className="gs-btn gs-btn--sm" data-action="ch-open-profiles">Open Company profiles</button>
          </details>
          {c.hints.map((h, i) => <p key={i} className="gs-hint gs-hint--warn">{s(h)}</p>)}
        </>
      ) : <p className="gs-hint">Nothing about a company is sent, so the post is general.</p>}
    </div>
  );
}

type Chooser = { src: string; problem: string; fileField: string; clearAction: string };

function ChooserView({ c }: { c: Chooser }) {
  return (
    <div className="gs-sp-own">
      {c.src ? <img className="gs-sp-thumb" src={c.src} alt="The picture you chose" /> : null}
      <label className="gs-btn gs-btn--sm gs-sp-file">
        {c.src ? "Choose another" : "Choose a picture"}
        <input type="file" accept="image/png,image/jpeg,image/webp" data-field={s(c.fileField)} className="gs-sp-file__input" />
      </label>
      {c.src ? <>{" "}<button type="button" className="gs-btn gs-btn--sm" data-action={s(c.clearAction)}>Remove</button></> : null}
      <p className="gs-hint">PNG, JPG or WebP up to 8 MB. A large picture is scaled down before it is sent. Use only pictures you have the right to post.</p>
      {c.problem ? <p className="gs-hint gs-hint--warn" role="alert">{s(c.problem)}</p> : null}
    </div>
  );
}

const STARTERS: [string, string][] = [
  ["", "Start from an idea…"], ["about", "Introduce our company"], ["win", "A contract we won"],
  ["insight", "A public-sector buying insight"], ["service", "A new service or capability"], ["event", "An event or open day"],
];

type Composer = {
  company: Company; how: "ai" | "mine"; caption: string; polish: boolean; prompt: string; channels: { value: string; label: string; on: boolean }[];
  reported: boolean; publishAt: string; picture: "ai" | "mine" | "none"; pictureNote: string; chooser: Chooser | null; error: string; ready: boolean;
  button: string; nonce: number;
};

function Radio({ field, value, on, text, nonce }: { field: string; value: string; on: boolean; text: string; nonce: number }) {
  return (
    <label className="gs-seg__opt">
      <Tick key={field + ":" + nonce} on={on} type="radio" name={field} data-field={field} value={value} />{" " + text}
    </label>
  );
}

function ComposerView({ c }: { c: Composer }) {
  const n = c.nonce;
  return (
    <div className="gs-card" id="gsChSocial">
      <div className="gs-card__title">New post</div>
      <CompanyView c={c.company} />
      <div className="gs-label">How do you want to write it?</div>
      <div className="gs-seg" role="radiogroup" aria-label="How to write the post">
        <Radio field="ch-how" value="ai" on={c.how === "ai"} text="Let the AI write it" nonce={n} />
        <Radio field="ch-how" value="mine" on={c.how === "mine"} text="I'll write the caption" nonce={n} />
      </div>
      <p className="gs-hint gs-hint--block">
        {c.how === "mine" ? "Write the caption yourself. " : "Describe the post and Outreach's AI writes the caption. "}
        <strong>Nothing is published until you read the preview and approve it.</strong>
        {" Do not include a buyer's or a customer's confidential details."}
      </p>
      {c.how === "mine" ? (
        <>
          <label className="gs-label" htmlFor="gsChCaption">Your caption</label>
          <TextArea key={"caption:" + n} value={c.caption} id="gsChCaption" className="gs-textarea gs-textarea--mid" data-field="ch-caption" maxLength={1500} rows={5}
            placeholder="Write the caption exactly as it should read" />
          <p className="gs-hint"><span id="gsChCount">{c.caption.length}</span>{" / 1,500 characters. X allows 280; LinkedIn and Facebook allow far more."}</p>
          <label className="gs-inline"><Tick key={"polish:" + n} on={c.polish} type="checkbox" data-field="ch-polish" />{" Let the AI polish it (same meaning and facts, nothing added)"}</label>
          <p className="gs-hint">
            {c.polish ? "Outreach's AI improves your wording and you read the result before approving. You can still edit it by hand on the preview."
              : "Your words are used as written: once Outreach has opened the post, your caption is set on it by hand."}
          </p>
        </>
      ) : (
        <>
          <label className="gs-label" htmlFor="gsChStarter">Idea</label>
          {/* shows "Start from an idea…" again after each pick (the controller changes the nonce) */}
          <select key={"starter:" + n} id="gsChStarter" className="gs-select gs-select--sm" data-field="ch-starter">
            {STARTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <label className="gs-label" htmlFor="gsChPrompt">What should the post say?</label>
          <TextArea key={"prompt:" + n} value={c.prompt} id="gsChPrompt" className="gs-textarea gs-textarea--mid" data-field="ch-prompt" maxLength={1500} rows={4}
            placeholder="e.g. Announce our new Leeds office opening on 1 November" />
        </>
      )}
      <div className="gs-label">Post to</div>
      <div className="gs-picks">
        {c.channels.map((x) => (
          <label key={x.value} className="gs-pick"><Tick key={"ch:" + n} on={x.on} type="checkbox" data-field="ch-channel" value={s(x.value)} />{" " + x.label}</label>
        ))}
      </div>
      {c.reported ? null : <p className="gs-hint">Outreach did not list your connected channels, so the usual ones are shown. Outreach refuses one that is not connected.</p>}
      <div className="gs-ch-row">
        <label className="gs-inline">{"Publish at "}<TextBox key={"publish:" + n} value={c.publishAt} type="datetime-local" className="gs-input gs-input--sm" data-field="ch-publish" /></label>
      </div>
      <div className="gs-label">Picture</div>
      <div className="gs-seg" role="radiogroup" aria-label="Picture">
        <Radio field="ch-picture-kind" value="ai" on={c.picture === "ai"} text="AI picture" nonce={n} />
        <Radio field="ch-picture-kind" value="mine" on={c.picture === "mine"} text="My own picture" nonce={n} />
        <Radio field="ch-picture-kind" value="none" on={c.picture === "none"} text="No picture" nonce={n} />
      </div>
      {c.picture === "ai" ? (
        <>
          <label className="gs-label" htmlFor="gsChPic">Picture idea (optional)</label>
          <TextBox key={"pic:" + n} value={c.pictureNote} id="gsChPic" className="gs-input gs-input--sm" data-field="ch-picture-note" maxLength={300} placeholder="e.g. A bright modern office" />
        </>
      ) : null}
      {c.chooser ? <ChooserView c={c.chooser} /> : null}
      <p className="gs-hint">You can leave the time empty and set it on the preview. A time needs to be at least 5 minutes ahead so there is time to approve.</p>
      {c.error ? <p className="gs-hint gs-hint--warn" role="alert">{s(c.error)}</p> : null}
      <div className="gs-actions">
        <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-create" disabled={!c.ready}>{s(c.button)}</button>
      </div>
    </div>
  );
}

type PostItem = { id: string; selected: boolean; status: Tone; channels: string; when: string; text: string };
type History = { refreshing: boolean; loading: boolean; items: PostItem[]; none: boolean };

function HistoryView({ h }: { h: History }) {
  return (
    <div className="gs-card">
      <div className="gs-card__title">Your posts</div>
      <div className="gs-actions gs-actions--tight">
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-refresh" disabled={h.refreshing}>{h.refreshing ? "Checking…" : "Refresh"}</button>
      </div>
      {h.loading ? <Loading text="Loading posts…" /> : null}
      {h.items.length ? (
        <ul className="gs-ch-list">
          {h.items.map((r) => (
            <li key={r.id} className={"gs-ch-item gs-sp-item" + (r.selected ? " is-selected" : "")} data-post={s(r.id)}>
              <button type="button" className="gs-sp-pick" data-action="ch-post-select" data-id={s(r.id)} aria-pressed={r.selected ? "true" : "false"}>
                <span className="gs-sp-pick__head">
                  <StatusBadge b={r.status} />{" "}<strong>{s(r.channels)}</strong>{r.when ? <>{" "}<span className="gs-hint">{"· " + r.when}</span></> : null}
                </span>
                <span className="gs-sp-pick__text">{s(r.text)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : h.none ? <p className="gs-hint">No posts yet.</p> : null}
    </div>
  );
}

type Panel =
  | { kind: "edit-wait" }
  | { kind: "edit"; id: string; text: string; length: string; canSave: boolean; savingCaption: boolean; chooser: Chooser; usePicture: boolean; busy: boolean; sendingPicture: boolean; nonce: number }
  | { kind: "ai"; id: string; choice: string; note: string; busy: boolean; asking: boolean; nonce: number }
  | { kind: "time"; id: string; when: string; live: boolean; time: string; canChange: boolean; busy: boolean; nonce: number }
  | { kind: "approve"; id: string; writing: boolean; done: boolean; changed: boolean; when: string };

const REWRITE: [string, string][] = [["text", "The text"], ["picture", "The picture"], ["both", "Text and picture"]];

function PanelView({ b }: { b: Panel }) {
  if (b.kind === "edit-wait") {
    return (
      <div className="gs-sp-section">
        <div className="gs-label">Edit by hand</div>
        <p className="gs-hint">You can change the caption or use your own picture once Outreach has finished writing. Press Refresh in a moment.</p>
      </div>
    );
  }
  if (b.kind === "edit") {
    return (
      <div className="gs-sp-section">
        <div className="gs-label">Edit by hand</div>
        <label className="gs-label gs-label--sub" htmlFor="gsChEditCaption">Caption</label>
        <TextArea key={"edit:" + b.nonce} value={b.text} id="gsChEditCaption" className="gs-textarea gs-textarea--mid" data-field="ch-edit-caption" maxLength={3000} rows={5} />
        <div className="gs-ch-row">
          <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-caption" data-id={s(b.id)} disabled={!b.canSave}>{b.savingCaption ? "Saving…" : "Save my caption"}</button>
          <span className="gs-hint">{b.length + " / 3,000"}</span>
        </div>
        <div className="gs-label gs-label--sub">Picture</div>
        <ChooserView c={b.chooser} />
        {b.usePicture ? (
          <div className="gs-ch-row">
            <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-picture" data-id={s(b.id)} disabled={b.busy}>{b.sendingPicture ? "Sending…" : "Use this picture"}</button>
          </div>
        ) : null}
        <p className="gs-hint">A change you make by hand sends the post back for approval. You read it again, then approve.</p>
      </div>
    );
  }
  if (b.kind === "ai") {
    return (
      <div className="gs-sp-section">
        <div className="gs-label">Or ask the AI to improve it</div>
        <div className="gs-ch-row">
          <Pick key={"kind:" + b.nonce} value={b.choice} className="gs-select gs-select--sm" data-field="ch-rewrite-kind" aria-label="What to write again">
            {REWRITE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Pick>
          <TextBox key={"note:" + b.nonce} value={b.note} className="gs-input gs-input--sm" data-field="ch-rewrite-note" maxLength={300} placeholder="e.g. Shorter and friendlier" />
          <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-rewrite" data-id={s(b.id)} disabled={b.busy}>{b.asking ? "Asking…" : "Write again"}</button>
        </div>
        <p className="gs-hint">Outreach writes a new version and the post comes back for approval. It never publishes by itself.</p>
      </div>
    );
  }
  if (b.kind === "time") {
    return (
      <div className="gs-sp-section">
        <div className="gs-label">Schedule</div>
        <p className="gs-sp-when">
          {b.when ? <>{"Goes out "}<strong>{s(b.when)}</strong></> : "No publish time set."}
          {b.live ? null : <>{" "}<span className="gs-hint">(test mode: nothing really goes out)</span></>}
        </p>
        <div className="gs-ch-row">
          <label className="gs-inline">{"Publish at "}<TextBox key={"time:" + b.nonce} value={b.time} type="datetime-local" className="gs-input gs-input--sm" data-field="ch-edit-time" /></label>
          <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-time" data-id={s(b.id)} disabled={!b.canChange}>{b.busy ? "Saving…" : "Change time"}</button>
        </div>
        <p className="gs-hint">Changing the time sends the post back for approval, so you approve it again at the new time. Approval closes at the publish time.</p>
      </div>
    );
  }
  const open = !b.done && !b.writing;
  return (
    <div className="gs-sp-section">
      <div className="gs-label">Approval</div>
      {b.done ? <p className="gs-hint">{"Approved" + (b.when ? ". Outreach publishes it " + b.when : "") + ". You can still cancel it before then."}</p> : null}
      {!b.done && b.when ? <p className="gs-sp-when">{"Will be published "}<strong>{s(b.when)}</strong>{" once you approve. Change it under Schedule."}</p> : null}
      {b.writing ? <p className="gs-hint">Approving is possible once Outreach has finished writing. Press Refresh in a moment.</p> : null}
      <div className="gs-actions">
        {open ? <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-decide" data-id={s(b.id)} data-decision="approve">Approve and publish</button> : null}
        {open && b.changed ? <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-decide" data-id={s(b.id)} data-decision="approve" data-newtime="1">Approve for the new time</button> : null}
        {open ? <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-decide" data-id={s(b.id)} data-decision="reject">Reject</button> : null}
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-post-decide" data-id={s(b.id)} data-decision="cancel">Cancel post</button>
      </div>
      <p className="gs-hint">Approving is the only thing that publishes a post, and you are asked to confirm first.</p>
    </div>
  );
}

const PANELS: [string, string][] = [["approve", "Approve"], ["edit", "Edit"], ["ai", "Improve with AI"], ["time", "Schedule"]];

type Finished = { id: string; title: string; state: string; reuse: boolean };
type PreviewV = null | {
  id: string; status: Tone; channels: string; company: string; image: string; noImage: string; caption: string; noCaption: string;
  variants: { channel: string; text: string }[]; links: { url: string; text: string }[]; error: string; finished: Finished | null;
  panel: string; body: Panel | null; editError: string; idea: string;
};

function PreviewView({ v }: { v: PreviewV }) {
  if (!v) {
    return (
      <div className="gs-card gs-sp-preview">
        <div className="gs-card__title">Preview</div>
        <div className="gs-sp-image gs-sp-image--empty">Your post appears here with its picture, caption and schedule, so you can read it, change it and approve it.</div>
      </div>
    );
  }
  const f = v.finished;
  return (
    <div className="gs-card gs-sp-preview" data-preview={s(v.id)}>
      <div className="gs-card__title">Preview</div>
      <div className="gs-ch-item__head">
        <StatusBadge b={v.status} />{" "}<strong>{s(v.channels)}</strong>{v.company ? <>{" "}<span className="gs-hint">{"· as " + v.company}</span></> : null}
      </div>
      {v.image
        ? <div className="gs-sp-image"><img src={s(v.image)} alt="The picture Outreach made for this post" loading="lazy" referrerPolicy="no-referrer" /></div>
        : <div className="gs-sp-image gs-sp-image--empty">{s(v.noImage)}</div>}
      {v.caption ? <div className="gs-sp-caption"><p className="gs-ch-caption">{s(v.caption)}</p></div> : <p className="gs-hint">{s(v.noCaption)}</p>}
      {v.variants.length ? (
        <details className="gs-notes">
          <summary>How it reads on each channel</summary>
          {v.variants.map((x, i) => <div key={i} className="gs-sp-variant"><strong>{s(x.channel)}</strong><p className="gs-ch-caption">{s(x.text)}</p></div>)}
        </details>
      ) : null}
      {v.links.length ? (
        <p className="gs-hint">
          {v.links.map((l, i) => <Fragment key={i}>{i ? " · " : null}<a href={s(l.url)} target="_blank" rel="noopener noreferrer">{s(l.text)}</a></Fragment>)}
        </p>
      ) : null}
      {v.error ? <p className="gs-hint gs-hint--warn">{s(v.error)}</p> : null}
      {f ? (
        <div className="gs-sp-section">
          <div className="gs-label">{s(f.title)}</div>
          <p className="gs-hint">{"This post is " + f.state + ". Nothing more can be done with it."}</p>
          {f.reuse ? (
            <>
              <p className="gs-hint">To edit this wording or have the AI improve it, start a new post from it.</p>
              <div className="gs-actions"><button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-post-reuse" data-id={s(f.id)}>Start a new post from this</button></div>
            </>
          ) : null}
        </div>
      ) : (
        <>
          <div className="gs-sp-tabs" role="tablist" aria-label="What to do with this post">
            {PANELS.map(([k, l]) => (
              <button key={k} type="button" role="tab" className={"gs-sp-tab" + (k === v.panel ? " is-active" : "")} data-action="ch-panel" data-panel={k}
                aria-selected={k === v.panel ? "true" : "false"}>{l}</button>
            ))}
          </div>
          <div className="gs-sp-panel" role="tabpanel" id="gsChPanel">{v.body ? <PanelView b={v.body} /> : null}</div>
        </>
      )}
      {v.editError ? <p className="gs-hint gs-hint--warn" role="alert">{s(v.editError)}</p> : null}
      <p className="gs-hint">{"Your idea: " + v.idea}</p>
    </div>
  );
}

type SocialV = Gate | { kind: "social"; notice: Notice; info: Info; composer: Composer; history: History; preview: PreviewV };

/** socialPaneHtml(): the whole Social tab */
export function SocialPane(v: SocialV) {
  if (v.kind !== "social") return <GateView g={v} />;
  return (
    <>
      <NoticeView n={v.notice} />
      <InfoBar i={v.info} />
      <div className="gs-sp-grid">
        <div className="gs-sp-left"><ComposerView c={v.composer} /><HistoryView h={v.history} /></div>
        <div className="gs-sp-right"><PreviewView v={v.preview} /></div>
      </div>
    </>
  );
}

// ── calls ───────────────────────────────────────────────────────────────────────────────────────
type Answers = null | { answers: { key: string; answer: string }[]; talk: { who: string; text: string }[]; recording: boolean };

function AnswersView({ a }: { a: Answers }) {
  if (!a) return null;
  if (!a.answers.length && !a.talk.length) return <p className="gs-hint">No answers or transcript yet.</p>;
  return (
    <>
      {a.answers.length ? (
        <>
          <div className="gs-label">Answers</div>
          <ul className="gs-ch-answers">{a.answers.map((x, i) => <li key={i}><strong>{s(x.key) + ":"}</strong>{" " + x.answer}</li>)}</ul>
        </>
      ) : null}
      {a.talk.length ? (
        <details className="gs-notes">
          <summary>Transcript</summary>
          <ul className="gs-ch-answers">{a.talk.map((t, i) => <li key={i}><em>{s(t.who)}</em>{" " + t.text}</li>)}</ul>
        </details>
      ) : null}
      {a.recording ? <p className="gs-hint">A recording is available in Outreach.</p> : null}
    </>
  );
}

type CallRow = { id: string; status: Tone; buyer: string; line: string; outcome: string; meeting: boolean; goal: string; error: string; answers: Answers; live: boolean; detail: boolean };

function CallRowView({ r }: { r: CallRow }) {
  return (
    <li className="gs-ch-item" data-call={s(r.id)}>
      <div className="gs-ch-item__head"><StatusBadge b={r.status} />{" "}<strong>{s(r.buyer)}</strong><span className="gs-hint">{" · " + r.line}</span></div>
      {r.outcome ? <p className="gs-hint">{"Outcome: " + r.outcome}{r.meeting ? <>{" "}<Badge tone="good">Meeting booked</Badge></> : null}</p> : null}
      {r.goal ? <p className="gs-hint">{"Goal: " + r.goal}</p> : null}
      {r.error ? <p className="gs-hint gs-hint--warn">{s(r.error)}</p> : null}
      <AnswersView a={r.answers} />
      <div className="gs-actions">
        {r.live ? <button type="button" className="gs-btn gs-btn--sm" data-action="ch-call-end" data-id={s(r.id)}>End call</button> : null}
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-call-details" data-id={s(r.id)}>{r.detail ? "Reload details" : "What was said"}</button>
      </div>
    </li>
  );
}

type CallForm = {
  noPhone: boolean; buyer: string; lookupOff: boolean; lookupBusy: boolean; lookupNote: string; number: string; goal: string;
  scripts: { value: string; label: string; on: boolean }[]; questions: string; instructions: string; business: boolean; tps: boolean;
  error: string; ready: boolean; busy: boolean; cap: string; nonce: number;
};

function CallFormView({ f }: { f: CallForm }) {
  const n = f.nonce;
  const script = f.scripts.find((x) => x.on);
  return (
    <div className="gs-card" id="gsChCalls">
      <div className="gs-card__title">New call</div>
      <p className="gs-hint gs-hint--block">
        {"Outreach's AI phones "}<strong>one</strong>
        {" number when you press Call. In the UK a marketing call may go to an organisation, not to an individual (most mobiles and sole traders), and never to a number on the TPS or CTPS. Only landlines starting 01, 02 or 03 are accepted here."}
      </p>
      {f.noPhone ? <p className="gs-hint gs-hint--warn">Your Outreach account has no phone number yet, so the AI has no line to call from. Phone numbers belong to the Outreach account: once it has one, open Connections and press Refresh.</p> : null}
      <label className="gs-label" htmlFor="gsChBuyer">Buyer</label>
      <div className="gs-ch-row">
        <TextBox key={"buyer:" + n} value={f.buyer} id="gsChBuyer" className="gs-input gs-input--sm" data-field="ch-buyer" maxLength={120} autoComplete="off" placeholder="e.g. Leeds City Council" />
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-lookup" disabled={f.lookupOff}>{f.lookupBusy ? "Looking…" : "Find the number on its notices"}</button>
      </div>
      {f.lookupNote ? <p className="gs-hint">{s(f.lookupNote)}</p> : null}
      <label className="gs-label" htmlFor="gsChNumber">Phone number</label>
      <TextBox key={"number:" + n} value={f.number} id="gsChNumber" className="gs-input gs-input--sm" data-field="ch-number" maxLength={25} autoComplete="off" inputMode="tel" placeholder="e.g. 0113 496 0000" />
      <label className="gs-label" htmlFor="gsChGoal">What is the call for?</label>
      <TextArea key={"goal:" + n} value={f.goal} id="gsChGoal" className="gs-textarea gs-textarea--mid" data-field="ch-goal" maxLength={400} rows={2}
        placeholder="e.g. Ask who handles gas servicing and when the contract is next reviewed" />
      {f.scripts.length ? (
        <>
          <label className="gs-label" htmlFor="gsChScript">Or use a saved script</label>
          <Pick key={"script:" + n} value={script ? script.value : ""} id="gsChScript" className="gs-select gs-select--sm" data-field="ch-script">
            <option value="">No saved script</option>
            {f.scripts.map((x, i) => <option key={i} value={s(x.value)}>{s(x.label)}</option>)}
          </Pick>
        </>
      ) : null}
      <label className="gs-label" htmlFor="gsChQuestions">Questions to ask (one per line, optional)</label>
      <TextArea key={"questions:" + n} value={f.questions} id="gsChQuestions" className="gs-textarea gs-textarea--mid" data-field="ch-questions" rows={3} placeholder="How many sites do you manage?" />
      <label className="gs-label" htmlFor="gsChInstr">How should it sound? (optional)</label>
      <TextBox key={"instr:" + n} value={f.instructions} id="gsChInstr" className="gs-input gs-input--sm" data-field="ch-instructions" maxLength={1000}
        placeholder="e.g. Be brief and friendly. Do not talk about pricing." />
      <div className="gs-ch-consent">
        <label className="gs-inline"><Tick key={"business:" + n} on={f.business} type="checkbox" data-field="ch-business" />{" This is an organisation's line, not an individual's"}</label>
        <label className="gs-inline"><Tick key={"tps:" + n} on={f.tps} type="checkbox" data-field="ch-tps" />{" I have checked this number against the TPS / CTPS"}</label>
      </div>
      {f.error ? <p className="gs-hint gs-hint--warn" role="alert">{s(f.error)}</p> : null}
      <div className="gs-actions">
        <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="ch-call-make" disabled={!f.ready}>{f.busy ? "Calling…" : "Call now"}</button>
      </div>
      <p className="gs-hint">{"Limited to " + f.cap + " calls a day. The same number is not called twice in 24 hours unless nobody answered."}</p>
    </div>
  );
}

type CallHistory = { refreshing: boolean; loading: boolean; rows: CallRow[]; none: boolean };

function CallHistoryView({ h }: { h: CallHistory }) {
  return (
    <div className="gs-card">
      <div className="gs-card__title">Your calls</div>
      <div className="gs-actions gs-actions--tight">
        <button type="button" className="gs-btn gs-btn--sm" data-action="ch-call-refresh" disabled={h.refreshing}>{h.refreshing ? "Checking…" : "Refresh"}</button>
      </div>
      {h.loading ? <Loading text="Loading calls…" /> : null}
      {h.rows.length
        ? <ul className="gs-ch-list">{h.rows.map((r) => <CallRowView key={r.id} r={r} />)}</ul>
        : h.none ? <p className="gs-hint">No calls yet. The outcome, answers and a transcript appear here after each call.</p> : null}
    </div>
  );
}

type CallsV = Gate | { kind: "calls"; notice: Notice; info: Info; form: CallForm; history: CallHistory };

/** callsPaneHtml(): the whole Calls tab */
export function CallsPane(v: CallsV) {
  if (v.kind !== "calls") return <GateView g={v} />;
  return (
    <>
      <NoticeView n={v.notice} />
      <InfoBar i={v.info} />
      <div className="gs-ch-grid"><CallFormView f={v.form} /><CallHistoryView h={v.history} /></div>
    </>
  );
}

// ── inbox ───────────────────────────────────────────────────────────────────────────────────────
type Accounts = {
  own: { email: string; isDefault: boolean; verified: boolean; sent: string; cap: string }[];
  boxes: { email: string; ok: boolean; status: string }[]; mine: boolean;
};

function AccountsView({ c }: { c: Accounts }) {
  const have = c.own.length > 0 || c.boxes.length > 0;
  return (
    <div className="gs-card gs-in-accounts">
      <div className="gs-in-accounts__head">
        <div className="gs-card__title">Email accounts</div>
        <div className="gs-actions gs-actions--tight">
          <OpenConnections which="mail" label={c.mine ? "Email account settings" : "＋ Add an email account"} primary={!have}
            tip={c.mine ? "Open Connections to add another email account, change one, send a test email or disconnect it." : "Open Connections on this page to add your own email account (Gmail, Outlook or any other provider)."} />
          <button type="button" className="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again which email accounts you have.">Refresh accounts</button>
        </div>
      </div>
      {have ? (
        <>
          <ul className="gs-in-acc">
            {c.own.map((a, i) => (
              <li key={"o" + i} className="gs-in-acc__row">
                <span className="gs-in-acc__email">{s(a.email)}</span>{" "}<Badge tone="accent">Your email account</Badge>
                {a.isDefault ? <>{" "}<Badge tone="muted">Default</Badge></> : null}{" "}
                {a.verified ? <Badge tone="good">Can send</Badge> : <Badge tone="warn">Not checked yet</Badge>}{" "}
                <span className="gs-hint">{a.sent + " of " + a.cap + " sent in the last 24 hours"}</span>
              </li>
            ))}
            {c.boxes.map((b, i) => (
              <li key={"b" + i} className="gs-in-acc__row">
                <span className="gs-in-acc__email">{s(b.email)}</span>{" "}<Badge tone="muted">Outreach</Badge>{" "}
                {b.ok ? <Badge tone="good">Can send</Badge> : <Badge tone="warn">Cannot send yet</Badge>}
                {b.status ? <>{" "}<span className="gs-hint">{"(" + b.status + ")"}</span></> : null}
              </li>
            ))}
          </ul>
          <p className="gs-hint">Emails from Growth Studio go out from one of these accounts. Replies to an email sent from your own account arrive in that mailbox; replies to Outreach emails come back to this inbox.</p>
        </>
      ) : (
        <p className="gs-hint gs-hint--warn">No email account is set up yet, so nothing can be sent. Add your own email account (Gmail, Outlook or any SMTP login) and Growth Studio sends from it. The window opens on this page.</p>
      )}
    </div>
  );
}

const FILTERS: [string, string][] = [["replies", "Replies"], ["sent", "Sent"], ["bounced", "Bounced"], ["all", "All"]];

function InboxBar({ f }: { f: { filter: string; q: string; loading: boolean } }) {
  return (
    <div className="gs-toolbar gs-in-toolbar">
      <div className="gs-actions gs-in-pills">
        {FILTERS.map(([v, l]) => (
          <button key={v} type="button" className={"gs-btn gs-btn--sm" + (f.filter === v ? " gs-btn--primary" : "")} data-action="in-filter" data-filter={v}
            aria-pressed={f.filter === v ? "true" : "false"}>{l}</button>
        ))}
      </div>
      {/* the box keeps what is typed; inbox.js reads it as the user types, so the value drawn only matters the first time */}
      <label className="gs-inline">{"Search "}<TextBox value={f.q} type="search" className="gs-input gs-input--sm" data-field="in-q" maxLength={100} placeholder="address or subject" /></label>
      <button type="button" className="gs-btn gs-btn--sm" data-action="in-search">Search</button>
      <button type="button" className="gs-btn gs-btn--sm" data-action="in-refresh" disabled={f.loading}>{f.loading ? "Checking…" : "Refresh"}</button>
    </div>
  );
}

type Detail = { kind: "loading" } | { kind: "error"; message: string } | {
  kind: "message"; optOut: string | null; replies: { from: string; at: string | null; subject: string; text: string }[]; replyPending: boolean; bounce: string;
  noReply: boolean; original: string; href: string; target: string; campaign: string; meeting: boolean; optOutButton: boolean; optedOut: boolean; id: string;
};

function DetailView({ d }: { d: Detail }) {
  if (d.kind === "loading") return <div className="gs-in-detail"><Loading text="Opening…" /></div>;
  if (d.kind === "error") return <div className="gs-in-detail"><Note tone="bad">{s(d.message)}</Note></div>;
  return (
    <div className="gs-in-detail">
      {d.optOut != null ? <Note tone="warn">{"This reply looks like a request to stop. Add " + d.optOut + " to your do-not-contact list so they are not emailed again."}</Note> : null}
      {d.replies.map((r, i) => (
        <div key={i} className="gs-in-reply">
          <div className="gs-hint">{r.from ? <strong>{s(r.from)}</strong> : "Reply"}{(r.at != null ? " · " + r.at : "") + (r.subject ? " · " + r.subject : "")}</div>
          {r.text ? <p className="gs-ch-caption">{s(r.text)}</p> : <p className="gs-hint">The reply has no text.</p>}
        </div>
      ))}
      {d.replyPending ? <p className="gs-hint">Outreach has marked this as replied but has not given the reply text yet. Press Refresh in a moment.</p> : null}
      {d.bounce ? <Note tone="bad">{"Bounced: " + d.bounce}</Note> : null}
      {d.noReply ? <p className="gs-hint">No reply yet.</p> : null}
      {d.original ? <details className="gs-notes"><summary>The email you sent</summary><p className="gs-ch-caption">{s(d.original)}</p></details> : null}
      <div className="gs-actions">
        {d.href ? <a className="gs-btn gs-btn--primary gs-btn--sm" href={s(d.href)}>Reply by email</a> : null}
        {d.meeting ? <button type="button" className="gs-btn gs-btn--sm" data-action="in-meeting" data-target={s(d.target)} data-campaign={s(d.campaign)}>Meeting booked</button> : null}
        {d.optOutButton ? <button type="button" className="gs-btn gs-btn--sm" data-action="in-optout" data-target={s(d.target)} data-campaign={s(d.campaign)}>Add to do-not-contact</button> : null}
        {d.optedOut ? <Badge tone="muted">On your do-not-contact list</Badge> : null}
        {d.id ? <button type="button" className="gs-btn gs-btn--sm gs-btn--danger" data-action="in-delete" data-id={s(d.id)}>Delete</button> : null}
      </div>
    </div>
  );
}

type InboxRow = { id: string; unread: boolean; who: string; to: string; subject: string; campaign: string; status: Tone; when: string; open: boolean; detail: Detail | null };

function InboxRowView({ r }: { r: InboxRow }) {
  return (
    <li className={"gs-in-item" + (r.unread ? " is-unread" : "")} data-message={s(r.id)}>
      <div className="gs-in-line">
        <button type="button" className="gs-in-row" data-action="in-open" data-id={s(r.id)} aria-expanded={r.open ? "true" : "false"}>
          <span className="gs-in-dot" aria-hidden="true" />
          <span className="gs-in-who"><strong>{s(r.who)}</strong>{r.to ? <>{" "}<span className="gs-hint">{s(r.to)}</span></> : null}</span>
          <span className="gs-in-subject">{s(r.subject)}{r.campaign ? <>{" "}<span className="gs-hint">{"· " + r.campaign}</span></> : null}</span>
          <span className="gs-in-meta">
            <StatusBadge b={r.status} />{r.unread ? <>{" "}<Badge tone="accent">New</Badge></> : null}{" "}<span className="gs-hint">{s(r.when)}</span>
          </span>
        </button>
        <button type="button" className="gs-in-del" data-action="in-delete" data-id={s(r.id)} aria-label="Delete this email from your inbox" title="Delete">Delete</button>
      </div>
      {r.detail ? <DetailView d={r.detail} /> : null}
    </li>
  );
}

type InboxList = { kind: "loading" } | { kind: "error"; message: string } | { kind: "empty"; title: string; text: string } | { kind: "items"; rows: InboxRow[] };
type InboxV = { kind: "loading" } | { kind: "off"; notice: Notice; problem: string; accounts: Accounts | null; box: ConnectBox } | {
  kind: "ok"; accounts: Accounts; bar: { filter: string; q: string; loading: boolean }; marked: string; list: InboxList; error: string; more: { busy: boolean } | null;
};

/** inboxPaneHtml(): the whole Inbox tab */
export function InboxPane(v: InboxV) {
  if (v.kind === "loading") return <Loading text="Checking Outreach…" />;
  if (v.kind === "off") {
    return <><NoticeView n={v.notice} /><Note tone="bad">{s(v.problem)}</Note>{v.accounts ? <AccountsView c={v.accounts} /> : null}<ConnectBoxView b={v.box} /></>;
  }
  const l = v.list;
  return (
    <>
      <AccountsView c={v.accounts} />
      <InboxBar f={v.bar} />
      {v.marked ? <Note tone="info">{s(v.marked)}</Note> : null}
      {l.kind === "loading" ? <Loading text="Reading your emails from Outreach…" />
        : l.kind === "error" ? <ErrorNote message={l.message} retry="in-refresh" />
        : l.kind === "empty" ? <Empty title={l.title} text={l.text} />
        : <ul className="gs-in-list">{l.rows.map((r) => <InboxRowView key={r.id} r={r} />)}</ul>}
      {v.error ? <p className="gs-hint gs-hint--warn">{s(v.error)}</p> : null}
      {v.more ? (
        <div className="gs-actions">
          <button type="button" className="gs-btn gs-btn--sm" data-action="in-more" disabled={v.more.busy}>{v.more.busy ? "Loading…" : "Look further back"}</button>
        </div>
      ) : null}
      <p className="gs-hint">Shows the emails you sent through Outreach and the replies to them. Outreach holds the full conversation; answer from your own mail program with Reply by email. Delete removes an email from this list only: Outreach keeps its own record and the email stays sent.</p>
    </>
  );
}

// ── the services picker ─────────────────────────────────────────────────────────────────────────
type SvcGroup = { group: string; items: { id: string; label: string; hint: string; on: boolean; mine: boolean; waiting: boolean }[] };

/** listHtml(): the services to tick, by group. The tick box follows the model: growth-services.js redraws straight after a change */
export function ServicesList({ groups }: { groups: SvcGroup[] }) {
  if (!groups.length) return <div className="gs-hint">No service matches. Try the CPV search below or add your own.</div>;
  return (
    <>
      {groups.map((g) => (
        <div key={g.group} className="gs-svc__group">
          <div className="gs-svc__ghead">{s(g.group)}</div>
          {g.items.map((it) => (
            <label key={it.id} className="gs-svc__row" title={s(it.hint)}>
              <input type="checkbox" data-svc={s(it.id)} checked={it.on} onChange={noop} />{" "}<span>{s(it.label)}</span>
              {it.mine ? <button type="button" className="gs-svc__del" data-del={s(it.id)} aria-label={"Remove " + it.label} title="Remove this service">×</button> : null}
              {it.waiting ? <em className="gs-svc__tag">awaiting approval</em> : null}
            </label>
          ))}
        </div>
      ))}
    </>
  );
}

/** cpvHtml(): what the contracts data offers for the words typed (nothing until 3 characters are typed) */
export function ServicesCpv({ rows, searching }: { rows: { label: string; cpv: string; awards: string }[] | null; searching?: boolean }) {
  if (!rows) return null;
  if (searching) return <div className="gs-hint">Searching the contracts data…</div>;
  if (!rows.length) return <div className="gs-hint">No CPV description matches those words.</div>;
  return (
    <>
      <div className="gs-svc__ghead">From the contracts data (any CPV branch)</div>
      {rows.map((r, i) => (
        <div key={i} className="gs-svc__row">
          <span>{s(r.label) + " "}<em className="gs-svc__tag">{"CPV " + r.cpv + " · " + r.awards + " awards"}</em></span>
          <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-addcpv={s(r.cpv)} data-name={s(r.label)}>Add</button>
        </div>
      ))}
    </>
  );
}
