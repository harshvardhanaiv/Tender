// Growth Studio's campaign builder: draws exactly the markup of builderPaneHtml() in web/growth-view.js from builderView().
// growth-studio.js handles every click, change and keystroke (it listens on the whole window) and redraws from the model.
//
// What the user types is never controlled by React: each box, select and tick box is drawn with its value once, and drawn
// afresh only when that value changes on the server (or the controller asks for it with resetNonce), so typing is never
// interrupted and the controller reads what is in the box, as before. The message editor's content is filled by
// GrowthView.fillRich from data-html, and again only when the message is replaced from outside (draftVersion).

import { Fragment, useRef } from "react";
import { keepOut } from "./foreign";
import { Badge, Empty, ErrorNote, Loading, Note } from "./Growth";
import { WatchButton, type Watch } from "./Intelligence";

const s = (v: unknown) => (v == null ? "" : String(v));
/** The key of a box drawn with a value: a new box (with the new value) only when the value or the nonce changes */
const k = (value: unknown, nonce: number) => s(value) + "\u0000" + nonce;

export function OpenConnections({ which, label, primary, tip }: { which: string; label: string; primary: boolean; tip: string }) {
  return <button type="button" className={"gs-btn gs-btn--sm" + (primary ? " gs-btn--primary" : "")} data-open-connections={which} data-tip={tip}>{label}</button>;
}

export function EmailConnect() {
  return (
    <section className="gs-card gs-conn-card" aria-label="Email is not connected">
      <div className="gs-conn-card__txt">
        <div className="gs-card__title">Email is not connected</div>
        <p className="gs-hint gs-hint--warn">No email account is set up yet, so nothing can be sent. Add your own email account (Gmail, Outlook or any SMTP login) or connect Outreach. The window opens on this page.</p>
      </div>
      <div className="gs-actions gs-actions--tight">
        <OpenConnections which="mail" label="＋ Add an email account" primary tip="Open Connections on this page to add your own email account (Gmail, Outlook or any other provider)." />
        <OpenConnections which="outreach" label="Connect Outreach" primary={false} tip="Sign in to Outreach, or create an account, in a window on this page." />
        <button type="button" className="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask again which email accounts you have.">Refresh accounts</button>
      </div>
    </section>
  );
}

type Opt = { value: string; label: string; on: boolean; off?: boolean };

/** A select drawn with its choice once (not controlled): growth-studio.js reads the new choice from it */
function Choice({ opts, nonce, ...attrs }: { opts: Opt[]; nonce: number } & Record<string, unknown>) {
  const on = opts.find((o) => o.on && !o.off);
  return (
    <select key={k(on ? on.value : "\u0001", nonce)} {...attrs} defaultValue={on ? on.value : undefined}>
      {opts.map((o, i) => <option key={i} value={s(o.value)} disabled={o.off || undefined}>{s(o.label)}</option>)}
    </select>
  );
}

// ── one buyer ───────────────────────────────────────────────────────────────────────────────────
type Lookup = { kind: "looking" } | { kind: "suggest"; from: string; email: string; id: string; link: string }
  | { kind: "personal" | "notfound" | "none"; link: string };

function Manual({ link }: { link: string }) {
  return link
    ? <>{" "}<a className="gs-link" href={s(link)} target="_blank" rel="noreferrer noopener">Check the notice ↗</a></>
    : <>{" Look on the buyer's website for a procurement inbox."}</>;
}

function LookupNote({ l }: { l: Lookup }) {
  if (l.kind === "looking") return <div className="gs-hint">Looking for the buyer's contact…</div>;
  if (l.kind === "suggest") {
    return (
      <div className="gs-hint">
        {s(l.from) + " names a contact: "}<b>{s(l.email)}</b>{" (a named person, not a shared inbox). "}
        <button type="button" className="gs-btn gs-btn--sm" data-action="use-suggestion" data-id={s(l.id)} data-email={s(l.email)}>Use this address</button>
        {" or type a role inbox yourself."}<Manual link={l.link} />
      </div>
    );
  }
  if (l.kind === "personal") return <div className="gs-hint">{"Only a named person's address is published. Add a role inbox yourself."}<Manual link={l.link} /></div>;
  if (l.kind === "notfound") return <div className="gs-hint">{"No public inbox found."}<Manual link={l.link} /></div>;
  return l.link
    ? <div className="gs-hint">{"No address yet. "}<a className="gs-link" href={s(l.link)} target="_blank" rel="noreferrer noopener">Find the contact on the notice ↗</a></div>
    : <div className="gs-hint">No address yet. Look on the buyer's website or the notice for a procurement inbox.</div>;
}

type Row = {
  id: string; kind: string; hidden: boolean; off: boolean; previewing: boolean; included: boolean; optedOut: boolean; buyer: string; watch: Watch | null;
  signalLabel: string; tone: string; headline: string; email: string; personal: boolean; found: { url: string; where: string } | null; lookup: Lookup | null; status: string;
};

function Target({ r, statuses, nonce }: { r: Row; statuses: { id: string; label: string }[]; nonce: number }) {
  return (
    <div className={"gs-target" + (r.off ? " is-off" : "") + (r.previewing ? " is-previewing" : "")} data-id={s(r.id)} data-kind={s(r.kind)} hidden={r.hidden}>
      <input key={k(r.included, nonce)} type="checkbox" className="gs-target__on" data-action="target-include" data-id={s(r.id)} defaultChecked={r.included} disabled={r.optedOut}
        aria-label={"Include " + s(r.buyer) + " in this campaign"} />
      <div className="gs-target__main">
        <div className="gs-target__info" data-action="preview-buyer" data-id={s(r.id)} title="Show the message this buyer receives">
          <span className="gs-target__who">
            <b>{s(r.buyer)}</b>
            {r.watch ? <>{" "}<WatchButton w={r.watch} label={false} /></> : null}
            {r.optedOut ? <>{" "}<Badge tone="bad">Do not contact</Badge></> : null}
          </span>
          <div className="gs-target__sig"><Badge tone={r.tone}>{s(r.signalLabel)}</Badge>{" "}<span>{s(r.headline)}</span></div>
        </div>
        <div className="gs-target__email">
          <input key={k(r.email, nonce)} type="email" className="gs-input gs-input--sm" data-field="contact_email" data-id={s(r.id)} defaultValue={r.email}
            placeholder="procurement@…" autoComplete="off" aria-label={"Contact email for " + s(r.buyer)} />
          {r.personal ? <div className="gs-hint gs-hint--warn">Looks like a named person's address. Use a role-based inbox such as procurement@ where you can.</div> : null}
          {r.found ? (
            <div className="gs-hint">
              {"Found on "}{r.found.url ? <a className="gs-link" href={s(r.found.url)} target="_blank" rel="noreferrer noopener">{s(r.found.where) + " ↗"}</a> : s(r.found.where)}
              {". Check it before you send."}
            </div>
          ) : null}
          {r.lookup ? <LookupNote l={r.lookup} /> : null}
        </div>
        <span className="gs-target__ctl">
          <Choice nonce={nonce} opts={statuses.map((x) => ({ value: x.id, label: x.label, on: x.id === r.status }))}
            className="gs-select gs-select--sm" data-field="status" data-id={s(r.id)} aria-label={"Status for " + s(r.buyer)} />
          <button type="button" className="gs-icon-btn" data-action="remove-target" data-id={s(r.id)} aria-label={"Remove " + s(r.buyer) + " from this campaign"} title="Remove">×</button>
        </span>
      </div>
    </div>
  );
}

// ── the preview ─────────────────────────────────────────────────────────────────────────────────
type PreviewHead = { choices: { id: string; name: string; on: boolean }[]; at: number; n: number };
type Preview = { kind: "none" } | { kind: "error"; message: string } | { kind: "loading"; head: PreviewHead }
  | { kind: "mail"; head: PreviewHead; to: string; targetId: string; subject: string; files: string; html: string; body: string; issues: string[] };

function PreviewHeadBar({ h, nonce }: { h: PreviewHead; nonce: number }) {
  return (
    <div className="gs-preview__head">
      <span>Preview for</span>
      <Choice nonce={nonce} opts={h.choices.map((c) => ({ value: c.id, label: c.name, on: c.on }))} id="gsPreviewTarget" className="gs-select gs-select--sm" aria-label="Preview the message for" />
      <span className="gs-pager">
        <span className="gs-hint">{h.at + " of " + h.n}</span>
        <button type="button" className="gs-icon-btn" data-action="preview-step" data-dir="-1" aria-label="Previous buyer" disabled={h.n < 2}>‹</button>
        <button type="button" className="gs-icon-btn" data-action="preview-step" data-dir="1" aria-label="Next buyer" disabled={h.n < 2}>›</button>
      </span>
    </div>
  );
}

/** previewViewHtml(): the inside of #gsPreview */
export function PreviewBody({ v, nonce }: { v: Preview; nonce: number }) {
  if (v.kind === "none") return <p className="gs-hint">Add a buyer to see the message as they will read it.</p>;
  if (v.kind === "error") return <p className="gs-hint gs-hint--warn">{s(v.message)}</p>;
  if (v.kind === "loading") return <><PreviewHeadBar h={v.head} nonce={nonce} /><Loading text="Preparing the preview…" /></>;
  return (
    <>
      <PreviewHeadBar h={v.head} nonce={nonce} />
      <div className={"gs-mail" + (v.html ? " has-rich" : "")}>
        <div className="gs-mail__hd">
          <div className="gs-preview__to">
            <span className="gs-mail__k">To</span>
            <span>{v.to ? s(v.to) : <><i>no email address yet</i>{" "}<button type="button" className="gs-link" data-action="focus-email" data-id={s(v.targetId)}>Add one</button></>}</span>
          </div>
          <div className="gs-preview__subject"><span className="gs-mail__k">Subject</span><span><b>{s(v.subject)}</b></span></div>
          {v.files ? <div className="gs-preview__files"><span className="gs-mail__k">Files</span><span>{s(v.files)}</span></div> : null}
        </div>
        {/* filled by GrowthView.fillRich from data-rich; a new message is a new element */}
        {v.html ? <div key={v.html} ref={keepOut} className="gs-preview__rich" data-rich={s(v.html)} /> : null}
        <pre className="gs-preview__body">{s(v.body)}</pre>
      </div>
      {v.issues.length ? <ul className="gs-warnings">{v.issues.map((t, i) => <li key={i}>{s(t)}</li>)}</ul> : null}
    </>
  );
}

// ── the Send card ───────────────────────────────────────────────────────────────────────────────
export type ConnectBox = { ready: boolean; own: boolean; mail: boolean };

export function ConnectBoxView({ b }: { b: ConnectBox }) {
  if (b.ready) {
    return <div className="gs-actions gs-outreach__connect"><OpenConnections which="outreach" label="Connections" primary={false} tip="Open Connections to see or change your Outreach connection and your email account." /></div>;
  }
  return (
    <>
      <div className="gs-actions gs-outreach__connect">
        <OpenConnections which="outreach" label="Connect Outreach" primary={!b.own} tip="Sign in to Outreach, or create an account, in a window on this page." />
        {b.mail && !b.own ? <OpenConnections which="mail" label="Add an email account" primary={false} tip="Send from your own email account instead of Outreach. You set it up in a window on this page." /> : null}
        <button type="button" className="gs-btn gs-btn--sm" data-action="outreach-check" data-tip="Ask Outreach again whether you are connected.">Check again</button>
      </div>
      <p className="gs-hint">{(b.mail ? "Sign in to Outreach, or add your own email account, in the Connections window." : "Sign in to Outreach in the Connections window.") + " It opens on this page; nothing opens in another tab."}</p>
    </>
  );
}

type DraftRow = { buyer: string; smtp: boolean; ref: string; state: { text: string; tone: string }; approval: string; sent: string; replies: string; error: string };

function DraftTable({ rows }: { rows: DraftRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="gs-tablewrap">
      <table className="gs-table gs-table--outreach">
        <thead><tr><th>Buyer</th><th>Sent through</th><th>State</th><th>Approval</th><th className="gs-num">Sent</th><th className="gs-num">Replies</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <Fragment key={i}>
              <tr>
                <td>{s(r.buyer)}</td>
                <td>{r.smtp ? "Your email account" : <code>{s(r.ref)}</code>}</td>
                <td><Badge tone={r.state.tone}>{s(r.state.text)}</Badge></td>
                <td>{s(r.approval)}</td>
                <td className="gs-num">{s(r.sent)}</td>
                <td className="gs-num">{s(r.replies)}</td>
              </tr>
              {r.error ? <tr><td colSpan={6} className="gs-hint gs-hint--warn">{s(r.error)}</td></tr> : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Line = { cls: string; pre: string; strong: string | null; post: string };
type Mailboxes = { names: string; blocked: string; several: boolean } | null;
type Picker = { disabled: boolean; options: { value: string; text: string; off: boolean; on: boolean }[]; noIdNote: boolean } | null;
type Outreach = { kind: "checking" } | { kind: "connect"; problem: string; connect: ConnectBox; table: DraftRow[] } | {
  kind: "ready";
  status: { own: true; from: string; today: string; cap: string; replyTo: string } | { own: false; live: boolean; credits: string | null; mailboxes: Mailboxes };
  noMailbox: boolean; picker: Picker; personal: boolean; canPush: boolean; pushing: boolean; canRefresh: boolean; refreshing: boolean; connect: ConnectBox;
  dirty: boolean; filesWarn: boolean; noEmail: string; how: string; result: Line[];
  seen: { buyer: string; mailbox: string; id: string; fields: string }[]; table: DraftRow[];
};

function OutreachView({ v, nonce }: { v: Outreach; nonce: number }) {
  const head = <div className="gs-card__title gs-card__title--sub">Send to buyers</div>;
  if (v.kind === "checking") return <>{head}<p className="gs-hint" id="gsOutreach">Checking how you can send…</p></>;
  if (v.kind === "connect") {
    return <>{head}<div id="gsOutreach"><p className="gs-hint gs-hint--warn">{s(v.problem)}</p><ConnectBoxView b={v.connect} /><DraftTable rows={v.table} /></div></>;
  }
  const st = v.status;
  const status = st.own ? (
    <>
      <Badge tone="good">Your email account</Badge>{" Sending from "}<strong>{s(st.from)}</strong>
      {". " + s(st.today) + " of " + s(st.cap) + " sent in the last 24 hours. Replies go to " + s(st.replyTo) + ", so read them there."}
    </>
  ) : (
    <>
      {st.live ? <Badge tone="warn">Live key</Badge> : <Badge tone="good">Test mode</Badge>}
      {" Connected" + (st.credits != null ? " · " + s(st.credits) + " credits in Outreach" : "") + "."}
      {st.mailboxes ? (
        <>
          {" Sending from "}<strong>{s(st.mailboxes.names)}</strong>{"."}
          {st.mailboxes.blocked ? <>{" "}<span className="gs-hint--warn">{s(st.mailboxes.blocked) + " cannot send yet. Finish its setup in your Outreach account (warm-up or connection test)."}</span></> : null}
          {st.mailboxes.several ? " Pick one below, or let Outreach choose." : null}
        </>
      ) : null}
      {" " + (st.live
        ? "Live key: Send mail emails the buyers from your connected Outreach mailbox. One buyer is sent straight away; several are sent as a campaign inside Outreach's sending hours."
        : "Test key: Outreach pretends everything, charges nothing and sends nothing real.")}
    </>
  );
  const p = v.picker;
  return (
    <>
      {head}
      <div id="gsOutreach">
        <p className="gs-hint">{status}</p>
        {v.noMailbox ? <p className="gs-hint gs-hint--warn">Your Outreach account has no email account yet, so Outreach has nothing to send from. Add your own email account in Connections to send from it.</p> : null}
        {p ? (
          <>
            <label className="gs-inline gs-outreach__from">
              {"Send from "}
              <Choice nonce={nonce} opts={p.options.map((o) => ({ value: o.value, label: o.text, on: o.on, off: o.off }))} data-field="outreach-mailbox" disabled={p.disabled} />
            </label>
            {p.noIdNote ? <p className="gs-hint">Outreach does not give an id for some mailboxes yet, so only "Let Outreach choose" works for them. It sends from its default mailbox.</p> : null}
          </>
        ) : null}
        <label className="gs-inline"><input key={k(v.personal, nonce)} type="checkbox" data-field="outreach-personal" defaultChecked={v.personal} />{" Include addresses that look like a named person's"}</label>
        <div className="gs-actions">
          <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="outreach-send" disabled={!v.canPush}>{v.pushing ? "Sending…" : "Send mail"}</button>
          <button type="button" className="gs-btn gs-btn--sm" data-action="outreach-refresh" disabled={!v.canRefresh}>{v.refreshing ? "Checking…" : "Refresh status"}</button>
        </div>
        <ConnectBoxView b={v.connect} />
        {v.dirty ? <p className="gs-hint gs-hint--warn">Save the message first: the saved message is what gets sent.</p> : null}
        {v.filesWarn ? <p className="gs-hint gs-hint--warn">This message has attached files, and Outreach cannot carry files. Choose your own email account under Send from, or remove the files.</p> : null}
        {v.noEmail ? (
          <p className="gs-hint gs-hint--warn">
            {s(v.noEmail) + " no email address yet and will be left out. "}<button type="button" className="gs-link" data-action="focus-email">Add addresses</button>{" in the Buyers table above."}
          </p>
        ) : null}
        <p className="gs-hint">{s(v.how)}</p>
        {v.result.length ? (
          <ul className="gs-warnings gs-outreach__result">
            {v.result.map((l, i) => <li key={i} className={l.cls || undefined}>{s(l.pre)}{l.strong != null ? <strong>{s(l.strong)}</strong> : null}{s(l.post)}</li>)}
          </ul>
        ) : null}
        {v.seen.length ? (
          <ul className="gs-warnings gs-outreach__seen">
            {v.seen.map((x, i) => x.id
              ? <li key={i}>{"Outreach says the email to " + s(x.buyer) + " went from "}<strong>{s(x.mailbox)}</strong>{", mailbox id "}<code>{s(x.id)}</code>{"."}</li>
              : <li key={i} className="gs-hint">{"The email to " + s(x.buyer) + " went from "}<strong>{s(x.mailbox)}</strong>{". Outreach's record has no mailbox id (fields: " + s(x.fields) + ")."}</li>)}
          </ul>
        ) : null}
        <DraftTable rows={v.table} />
      </div>
    </>
  );
}

// ── the message ─────────────────────────────────────────────────────────────────────────────────
const RICH_BUTTONS: [string, React.ReactNode, string][] = [
  ["bold", <b>B</b>, "Make the selected text bold."], ["italic", <i>I</i>, "Make the selected text italic."], ["underline", <u>U</u>, "Underline the selected text."],
  ["ul", "• List", "Turn the selected lines into a bulleted list."], ["ol", "1. List", "Turn the selected lines into a numbered list."],
  ["link", "Link", "Turn the selected text into a link to a web or email address."], ["clear", "Clear", "Remove the formatting from the selected text."],
];

/** The message editor: data-html is the message it opened with, read once by GrowthView.fillRich. What is typed afterwards
 *  stays in the element: React gives it a new message only as a new editor (a new draftVersion, so a new key). */
function RichEditor({ html }: { html: string }) {
  const first = useRef(html);
  return (
    <div ref={keepOut} id="gsBodyRich" className="gs-rich" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
      aria-labelledby="gsBodyLabel" data-field="body-rich" data-html={first.current} />
  );
}

const GUIDANCE = "Send only to published, role-based public sector inboxes (such as procurement@), keep a clear way to opt out in every message, and never add a named person's address you found elsewhere. This is guidance, not legal advice. Export the list and send it from your own mail or Mailchimp, or use Send mail to send through Outreach or your own email account; either way, record replies here.";

type Step = { n: number; target: string; label: string; sub: string; ok: boolean; current: boolean };
type BuilderOpen = {
  kind: "open"; campaignId: string; connect: boolean; nonce: number;
  head: { name: string; active: boolean; statusLabel: string; sub: string; from: string | null; send: { why: string; ready: boolean; label: string } | null; eligible: boolean;
    channels: { id: string; label: string; on: boolean }[]; company: { options: Opt[] } | null; statuses: { id: string; label: string; on: boolean }[];
    mcText: string | null; steps: Step[]; missing: string };
  notice: { text: string; button: string } | null;
  buyers: { hint: string; eligible: boolean; chips: { id: string; label: string; n: number; on: boolean }[]; rows: Row[]; statuses: { id: string; label: string }[] };
  message: { dirty: boolean; subject: string; html: string; body: string; version: number; attach: { hint: string; files: { id: string; name: string; size: string }[] };
    unsigned: boolean; fields: { name: string; label: string }[]; drafting: boolean; cost: string; aiNote: string; warnings: string[] };
  preview: Preview; tab: "preview" | "message"; outreach: Outreach;
};
type BuilderV = { kind: "loading"; text: string } | { kind: "error"; message: string; retry: string } | { kind: "none"; title: string; text: string } | BuilderOpen;

/** builderPaneHtml() */
export function BuilderPane(v: BuilderV) {
  if (v.kind === "loading") return <Loading text={v.text} />;
  if (v.kind === "error") return <ErrorNote message={v.message} retry={v.retry} />;
  if (v.kind === "none") return <Empty title={v.title} text={v.text} />;
  const { head: h, message: ms, nonce } = v;
  return (
    <>
      {v.connect ? <EmailConnect /> : null}
      <section className="gs-card gs-bhead" aria-label="Campaign">
        <div className="gs-bhead__top">
          <div className="gs-bhead__who">
            <div className="gs-bhead__name">
              <label className="visually-hidden" htmlFor="gsCampaignName">Campaign name</label>
              <input key={k(h.name, nonce)} id="gsCampaignName" className="gs-input gs-input--title" data-field="campaign-name" defaultValue={h.name} maxLength={120} />
              <span className={"gs-badge gs-badge--" + (h.active ? "good" : "muted")}>{s(h.statusLabel)}</span>
            </div>
            <div className="gs-bhead__sub">
              <span>{s(h.sub)}</span>
              {h.from ? <span className="gs-bhead__from"><i className="gs-dot gs-dot--on" aria-hidden="true" />{" " + s(h.from)}</span> : null}
            </div>
          </div>
          <div className="gs-bhead__act">
            <details className="gs-menu">
              <summary className="gs-btn" data-tip="Download the list or copy the message to use in your own mail tool.">Export</summary>
              <div className="gs-menu__list">
                <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="export" data-format="csv" disabled={!h.eligible}>Export CSV</button>
                <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="export" data-format="mailchimp" disabled={!h.eligible}>Mailchimp audience (CSV)</button>
                <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="copy-mailchimp">Copy message for Mailchimp</button>
              </div>
            </details>
            <details className="gs-menu gs-menu--settings">
              <summary className="gs-btn gs-btn--ghost" aria-label="Campaign settings" data-tip="Channel, company and status of this campaign, and Delete.">⋯</summary>
              <div className="gs-menu__list gs-menu__list--form">
                <label className="gs-inline">{"Channel "}<Choice nonce={nonce} opts={h.channels.map((c) => ({ value: c.id, label: c.label, on: c.on }))} className="gs-select gs-select--sm" data-field="campaign-channel" /></label>
                {h.company ? <label className="gs-inline">{"Company "}<Choice nonce={nonce} opts={h.company.options} className="gs-select gs-select--sm" data-field="campaign-profile" /></label> : null}
                <label className="gs-inline">{"Status "}<Choice nonce={nonce} opts={h.statuses.map((c) => ({ value: c.id, label: c.label, on: c.on }))} className="gs-select gs-select--sm" data-field="campaign-status" /></label>
                <button type="button" className="gs-btn gs-btn--ghost gs-btn--danger gs-btn--sm" data-action="delete-campaign">Delete campaign</button>
              </div>
            </details>
            {h.send ? (
              <div className="gs-bhead__go">
                {h.send.why ? <span className="gs-hint">{s(h.send.why)}</span> : null}
                <button type="button" className="gs-btn gs-btn--gold" data-action="outreach-send" disabled={!h.send.ready}>{s(h.send.label)}</button>
              </div>
            ) : null}
          </div>
        </div>
        <div id="gsMcBox">
          {h.mcText != null ? (
            <>
              <label className="gs-label" htmlFor="gsMcText">Message with Mailchimp merge tags: select all and copy</label>
              <textarea key={h.mcText} id="gsMcText" className="gs-textarea gs-textarea--short" readOnly rows={8} defaultValue={h.mcText} />
              <p className="gs-hint">Paste it into your Mailchimp campaign. Import the audience CSV first so the *|TAGS|* match its columns.</p>
            </>
          ) : null}
        </div>
        <nav className="gs-steps" aria-label="Campaign steps">
          {h.steps.map((st) => (
            <button key={st.n} type="button" className={"gs-step " + (st.ok ? "is-done" : "is-todo") + (st.current ? " is-current" : "")} data-action="goto-step" data-target={st.target}>
              <span className="gs-step__dot">{st.ok ? "✓" : st.n}</span>
              <span className="gs-step__txt"><b>{st.label}</b><small>{s(st.sub)}</small></span>
            </button>
          ))}
        </nav>
        {h.missing ? <p className="gs-bhead__warn" role="status">{s(h.missing)}</p> : null}
      </section>
      {v.notice ? (
        <div className="gs-hint gs-hint--warn gs-builder__notice">{s(v.notice.text) + " "}<button type="button" className="gs-btn gs-btn--sm" data-action="goto-signals">{s(v.notice.button)}</button></div>
      ) : null}
      <div className="gs-grid gs-grid--builder">
        <div className="gs-col">
          <section className="gs-card gs-card--buyers" id="gsBuyersCard" aria-label="Buyers in this campaign">
            <div className="gs-buyers__head">
              <div><div className="gs-card__title">Buyers</div><p className="gs-hint">{s(v.buyers.hint)}</p></div>
              <div className="gs-actions gs-actions--flush">
                <button type="button" className="gs-btn gs-btn--sm" data-action="mark-sent" disabled={!v.buyers.eligible}>Mark all as sent</button>
                <button type="button" className="gs-btn gs-btn--sm" data-action="goto-signals">Add buyers from Signals</button>
              </div>
            </div>
            {v.buyers.rows.length ? (
              <>
                <div className="gs-chipbar" role="group" aria-label="Show buyers">
                  {v.buyers.chips.map((c) => (
                    <button key={c.id} type="button" className={"gs-chipbtn" + (c.on ? " is-on" : "")} data-action="buyer-filter" data-filter={c.id} aria-pressed={c.on ? "true" : "false"}>
                      {c.label + " "}<span>{c.n}</span>
                    </button>
                  ))}
                </div>
                <div className="gs-targets gs-targets--scroll">{v.buyers.rows.map((r) => <Target key={r.id} r={r} statuses={v.buyers.statuses} nonce={nonce} />)}</div>
              </>
            ) : <Empty title="No buyers left" text="Add buyers from the Signals tab." />}
          </section>
        </div>
        <aside className="gs-col gs-col--side">
          <section className="gs-card gs-card--tabs">
            <div className="gs-tabbar" role="tablist" aria-label="Preview or message">
              <button type="button" role="tab" className={"gs-tabbtn" + (v.tab === "preview" ? " is-on" : "")} data-action="builder-tab" data-tab="preview" aria-selected={v.tab === "preview" ? "true" : "false"}>Preview</button>
              <button type="button" role="tab" className={"gs-tabbtn" + (v.tab === "message" ? " is-on" : "")} data-action="builder-tab" data-tab="message" aria-selected={v.tab === "message" ? "true" : "false"}>{"Message" + (ms.dirty ? " •" : "")}</button>
            </div>
            <div className="gs-tabpanel" data-panel="preview" role="tabpanel" hidden={v.tab !== "preview"}>
              <section className="gs-card gs-card--preview" id="gsPreviewCard" aria-label="Preview">
                <div className="gs-card__title">{"Preview "}<span className="gs-hint">What this buyer receives</span></div>
                <div className="gs-preview" id="gsPreview" aria-live="polite"><PreviewBody v={v.preview} nonce={nonce} /></div>
              </section>
            </div>
            <div className="gs-tabpanel" data-panel="message" role="tabpanel" hidden={v.tab !== "message"}>
              <section className="gs-card" id="gsMessageCard" aria-label="Message">
                <div className="gs-card__title">{"Message"}{ms.dirty ? <>{" "}<span className="gs-badge gs-badge--warn">Unsaved changes</span></> : null}</div>
                <label className="gs-label" htmlFor="gsSubject">Subject</label>
                <input key={k(ms.version, nonce)} id="gsSubject" className="gs-input" data-field="subject" maxLength={200} defaultValue={ms.subject} />
                <span className="gs-label" id="gsBodyLabel">Message</span>
                <div className="gs-richbar" role="toolbar" aria-label="Format the message">
                  {RICH_BUTTONS.map(([cmd, label, tip]) => (
                    <button key={cmd} type="button" className="gs-btn gs-btn--sm gs-rich__btn" data-action="rich-cmd" data-cmd={cmd} data-tip={tip} aria-label={tip}>{label}</button>
                  ))}
                </div>
                <RichEditor key={k(ms.version, nonce)} html={ms.html} />
                {/* the plain-text twin of the message: what the page falls back on, and what the checks read, when the editor cannot run */}
                <textarea key={k(ms.version, nonce) + "b"} id="gsBody" className="gs-textarea" data-field="body" aria-labelledby="gsBodyLabel" rows={13} maxLength={6000} hidden defaultValue={ms.body} />
                <div className="gs-attach">
                  <div className="gs-attach__row">
                    <button type="button" className="gs-btn gs-btn--sm" data-action="attach-files">Attach files</button>
                    <input type="file" id="gsAttachInput" className="visually-hidden" multiple tabIndex={-1} aria-label="Choose files to attach" />
                    <span className="gs-hint">{s(ms.attach.hint)}</span>
                  </div>
                  {ms.attach.files.length ? (
                    <ul className="gs-attach__list">
                      {ms.attach.files.map((f) => (
                        <li key={f.id} className="gs-attach__item">
                          <span className="gs-attach__name">{s(f.name)}</span>{" "}<span className="gs-hint">{s(f.size)}</span>
                          <button type="button" className="gs-icon-btn" data-action="remove-attachment" data-id={s(f.id)} aria-label={"Remove " + s(f.name)} title="Remove">×</button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {ms.unsigned ? <p className="gs-hint gs-hint--warn">Your company profile has no company or contact name, so this message is not signed. Add them under Company profiles, or type them in above.</p> : null}
                <div className="gs-actions gs-msgtools">
                  <details className="gs-menu gs-menu--fields">
                    <summary className="gs-btn gs-btn--sm" data-tip="Put a merge field into the message at the cursor.">Insert field ▾</summary>
                    <div className="gs-chips gs-menu__list" aria-label="Insert a merge field">
                      {ms.fields.map((f, i) => <button key={i} type="button" className="gs-chip gs-chip--code" data-action="insert-field" data-name={s(f.name)} title={s(f.label)}>{"{{" + s(f.name) + "}}"}</button>)}
                    </div>
                  </details>
                  <button type="button" className="gs-btn gs-btn--sm" data-action="draft-template">Draft from template</button>
                  <button type="button" className="gs-btn gs-btn--sm" data-action="draft-ai" disabled={ms.drafting}>
                    {ms.drafting ? "Writing…" : "Write with AI"}{ms.cost ? <>{" "}<span className="gs-hint">{s(ms.cost)}</span></> : null}
                  </button>
                  <span className="gs-spacer" />
                  <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="save-message" disabled={!ms.dirty}>Save message</button>
                </div>
                <input key={"n" + nonce} id="gsAiNote" className="gs-input gs-input--sm gs-ainote" maxLength={500} defaultValue={ms.aiNote}
                  placeholder="Optional: what should the AI mention? e.g. 24-hour call-out, a local team" aria-label="Anything the AI should mention" />
                <div id="gsWarnings">{ms.warnings.length ? <ul className="gs-warnings">{ms.warnings.map((w, i) => <li key={i}>{s(w)}</li>)}</ul> : null}</div>
              </section>
            </div>
          </section>
          <section className="gs-card gs-card--send" id="gsSendCard" aria-label="Send">
            <OutreachView v={v.outreach} nonce={nonce} />
            <details className="gs-guidance"><summary>Sending guidance</summary><Note tone="info">{GUIDANCE}</Note></details>
          </section>
        </aside>
      </div>
    </>
  );
}
