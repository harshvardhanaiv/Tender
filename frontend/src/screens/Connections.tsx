// Connected apps (Phase 3 step 2): the body of the Connections window, drawn by React.
//
// The window frame, the state ("model") and every action (sign in, connect, test an email account, ...) stay in
// web/connections.js, which listens on the window for clicks, typing and form submits by their data-cx / data-cxm marks.
// This file only draws the model, with exactly the markup of connectionsHtml() there (test/connections.test.tsx compares
// the two for every state the old tests draw), so the controller, the CSS and the old tests keep working unchanged.
// When React is not there, connections.js draws the same page from its own HTML strings.
import { Fragment, type ReactNode } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = Record<string, any>;

const plural = (n: number, one: string, many?: string) => `${n} ${n === 1 ? one : many || one + "s"}`;
const CHANNEL: Rec = { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", x: "X", twitter: "X" };
const channelName = (c: unknown) => CHANNEL[String(c || "").toLowerCase()] || String(c || "").replace(/^./, (m) => m.toUpperCase());

export function outreachState(m: Rec | null | undefined): string {
  if (!m || m.status === "idle" || (m.status === "loading" && !m.info)) return "loading";
  if (m.status === "error" && !m.info) return "error";
  const info = m.info || {};
  if (info.ready) return "ok";
  if (info.source === "disconnected") return "off";
  return info.configured || info.source === "own" ? "attention" : "none";
}

const PILL: Record<string, [string, string]> = { ok: ["Connected", "good"], none: ["Not connected", "muted"], off: ["Disconnected", "muted"], attention: ["Needs attention", "warn"], loading: ["Checking…", "muted"], error: ["Could not check", "warn"] };

const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`cx-pill cx-pill--${tone}`}>{children}</span>;
const Warn = ({ children }: { children: ReactNode }) => <p className="cx-warn" role="alert">{children}</p>;
const Sub = ({ children }: { children: ReactNode }) => <p className="cx-sub">{children}</p>;
const Flush = ({ children }: { children: ReactNode }) => <div className="cx-actions cx-actions--flush">{children}</div>;

function Via({ info }: { info: Rec }): ReactNode {
  const hint = info.key_hint ? <> (<code>{info.key_hint}</code>)</> : null;
  if (info.source === "own" && info.via === "partner") return <>Connected to your Outreach account{hint}.</>;
  if (info.source === "own") return <>Connected with your own Outreach key{hint}.</>;
  if (info.source === "shared") return "Connected through your organisation's Outreach key.";
  return null;
}
const hasVia = (info: Rec) => info.source === "own" || info.source === "shared";

const MODE_LABEL: Rec = { signin: "Sign in", signup: "Create account", key: "Use a key" };
const MODE_TITLE: Rec = { signin: "Sign in with your Outreach account", signup: "Create an Outreach account", key: "Connect with an API key" };
const MODE_HELP: Rec = { signin: "Already use Outreach? Enter the email and password you use there.", signup: "New to Outreach? We create the account for your company.", key: "For advanced use: paste a key from your Outreach account." };

function modesFor(info: Rec): string[] {
  const out: string[] = [];
  if (info.partner_enabled) out.push("signin");
  if (info.partner_signup) out.push("signup");
  if (info.can_store_key !== false) out.push("key");
  return out;
}

// A label and its box. Boxes are not controlled by React: connections.js reads what is typed from its input events, as
// before, and the forms below get a new key when they are sent, so a sent password is wiped at once.
const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <><label className="cx-label cx-label--field" htmlFor={id}>{label}</label>{children}</>
);

function ConnectForm({ info, form }: { info: Rec; form: Rec | null | undefined }) {
  const f = form || {};
  const modes = modesFor(info);
  const mode = modes.includes(f.mode) ? f.mode : modes[0] || "key";
  const busy = !!f.busy;
  const shared = info.shared_available
    ? <button type="button" className="cx-btn" data-cx="use-shared" disabled={busy} data-tip="Use the Outreach connection your organisation set up, instead of an account or key of your own.">Use my organisation's connection</button>
    : null;
  if (!modes.length) {
    return (
      <form className="cx-form" data-cx="connect-form" autoComplete="off">
        <p className="cx-warn">{`Connecting Outreach isn't available on your plan yet. You can still build campaigns and export the list to send from your own email${info.shared_available ? ", or use your organisation's connection" : ""}.`}</p>
        {shared && <Flush>{shared}</Flush>}
      </form>
    );
  }
  const email = (cur: boolean) => <input id="cxEmail" className="cx-input" type="email" name="outreach_email" data-cx="email" autoComplete={cur ? "username" : "email"} maxLength={254} defaultValue={f.email || ""} />;
  const pass = (cur: boolean) => <input id="cxPass" className="cx-input" type="password" name="outreach_password" data-cx="password" autoComplete={cur ? "current-password" : "new-password"} maxLength={200} defaultValue="" />;
  const needVersion = info.partner_consent_version === false && (mode === "signin" || mode === "signup");
  let fields: ReactNode;
  let submit: string;
  if (mode === "signin") {
    fields = <>
      <Field id="cxEmail" label="Outreach email">{email(true)}</Field>
      <Field id="cxPass" label="Password">{pass(true)}</Field>
      <Sub>Your password goes straight to Outreach over a secure connection. TenderFlow does not keep it.</Sub>
      <label className="cx-check"><input type="checkbox" data-cx="consent" defaultChecked={!!f.consent} /> I agree to connect my Outreach account to TenderFlow, so it can send email, post and make calls for me. I can disconnect at any time.</label>
      <p className="cx-sub cx-google">Signed up to Outreach with Google? Signing in from another app asks for an email and password, not a Google button. Choose "Forgot your password?" once to set a password for the same email, then sign in.</p>
      <p className="cx-sub"><button type="button" className="cx-link" data-cx="forgot" disabled={busy}>Forgot your password?</button> · <button type="button" className="cx-link" data-cx="resend" disabled={busy}>Send the confirmation email again</button></p>
    </>;
    submit = busy ? "Signing in…" : "Sign in";
  } else if (mode === "signup") {
    fields = <>
      <Field id="cxCompany" label="Company"><input id="cxCompany" className="cx-input" data-cx="company" autoComplete="organization" maxLength={120} defaultValue={f.company || ""} /></Field>
      <Field id="cxName" label="Your name"><input id="cxName" className="cx-input" data-cx="name" autoComplete="name" maxLength={120} defaultValue={f.name || ""} /></Field>
      <Field id="cxEmail" label="Email">{email(false)}</Field>
      <Field id="cxPass" label="Choose a password (8 or more characters)">{pass(false)}</Field>
      <label className="cx-check"><input type="checkbox" data-cx="consent" defaultChecked={!!f.consent} /> I agree that an Outreach account is created for my company, and that Outreach's terms and privacy notice apply to it.</label>
      <Sub>Your password goes straight to Outreach over a secure connection. TenderFlow does not keep it. Outreach may email you to confirm your address.</Sub>
    </>;
    submit = busy ? "Creating…" : "Create account";
  } else {
    fields = <>
      <label className="cx-label" htmlFor="cxKey">Your Outreach API key</label>
      <input id="cxKey" className="cx-input" type="password" name="outreach_key" data-cx="key" autoComplete="off" spellCheck={false} maxLength={200} placeholder="sk_test_…" defaultValue={f.key || ""} />
      <Sub>Copy it from the Keys page of your Outreach account. TenderFlow checks it with Outreach, keeps it encrypted and never shows it again.</Sub>
    </>;
    submit = busy ? "Connecting…" : "Connect";
  }
  return (
    // A new key per mode and when the form is sent or answered: the boxes are filled again from the model (a sent password
    // or key is gone from it), as when the old code drew the form again. Typing alone keeps the same boxes.
    <form key={`${mode}|${busy ? 1 : 0}`} className="cx-form" data-cx="connect-form" data-mode={mode} autoComplete="off">
      {modes.length > 1 && (
        <div className="cx-modes" role="tablist" aria-label="How to connect">
          {modes.map((k) => <button key={k} type="button" role="tab" className={`cx-mode${k === mode ? " is-active" : ""}`} data-cx="mode" data-mode={k} aria-selected={k === mode}>{MODE_LABEL[k]}</button>)}
        </div>
      )}
      <div className="cx-tabpanel cx-formbox" role="tabpanel" data-mode-pane={mode}>
        <div className="cx-chname">{MODE_TITLE[mode]}</div><Sub>{MODE_HELP[mode]}</Sub>
        {f.notice && <p className="cx-note" role="status">{f.notice}</p>}
        {fields}
        {f.error && <Warn>{f.error}</Warn>}
        {needVersion && <Warn>Signing in to Outreach isn't available just now. Try pasting an API key instead, or export your campaign list and send it yourself.</Warn>}
        <Flush><button type="submit" className="cx-btn cx-btn--primary" data-cx="connect" disabled={busy || needVersion}>{submit}</button>{shared}</Flush>
      </div>
    </form>
  );
}

const embedOn = (m: Rec | null | undefined) => !!(m && m.embed && m.embed.config && m.embed.config.enabled);

function outreachParts(m: Rec | null | undefined, hideForm: boolean) {
  const state = outreachState(m);
  const info = (m && m.info) || {};
  const [pillText, tone] = PILL[state];
  const busy = !!(m && m.busy);
  const formFor = () => (hideForm ? null : <ConnectForm info={info} form={m && m.form} />);
  const disconnect = <button type="button" className="cx-btn cx-btn--danger" data-cx="disconnect" disabled={busy} data-tip="Forget your Outreach connection in TenderFlow. Nothing already sent or posted is affected, and you can connect again any time.">{busy ? "Disconnecting…" : "Disconnect"}</button>;
  // "ok" is drawn by the hub itself (step 1 done), so it has no body here
  let body: ReactNode = null;
  let actions: ReactNode = null;
  if (state === "loading") body = <p className="cx-sub" role="status">Asking Outreach…</p>;
  else if (state === "error") {
    body = <Warn>{(m && m.error) || "Could not reach the server."}</Warn>;
    actions = <button type="button" className="cx-btn" data-action="outreach-check">Try again</button>;
  } else if (state === "none") {
    body = <><Sub>Connect Outreach to send email, post to social media and make calls from Growth Studio.</Sub>{formFor()}</>;
  } else if (state === "off") {
    body = <><Sub>You disconnected Outreach. Growth Studio will not send, post or call until you connect it again.</Sub>{formFor()}</>;
  } else if (state === "attention") {
    body = <><Warn>{info.problem || "Outreach did not accept the connection."}</Warn>{formFor()}</>;
    actions = <><button type="button" className="cx-btn" data-action="outreach-check">Check again</button>{disconnect}</>;
  }
  return { state, tone, pillText, body, actions };
}

// ── the user's own email account ─────────────────────────────────────────────────────────────────────────────────────────
export const accountsOf = (info: Rec | null | undefined): Rec[] => (info && Array.isArray(info.accounts) ? info.accounts : info && info.account ? [info.account] : []);
const MAX_MAIL_ACCOUNTS = 5;

function mailState(m: Rec | null | undefined): string {
  if (!m || m.status === "idle" || (m.status === "loading" && !m.info)) return "loading";
  if (m.status === "error" && !m.info) return "error";
  const info = m.info || {};
  if (accountsOf(info).length) return "ok";
  return info.available === false ? "unavailable" : "none";
}

const MAIL_PILL: Record<string, [string, string]> = { loading: ["Checking…", "muted"], error: ["Could not check", "warn"], unavailable: ["Not available", "muted"], none: ["Not set up", "muted"], ok: ["Connected", "good"] };
const ports = [465, 587, 25, 2525];

function MailForm({ info, f, editing }: { info: Rec; f: Rec; editing: boolean }) {
  const presets: Rec[] = info.presets || [];
  const preset = presets.find((p) => p.id === f.provider) || {};
  const busy = !!f.busy;
  const val = (k: string) => (f[k] == null ? "" : String(f[k]));
  const input = (id: string, key: string, label: string, attrs: Rec = {}) =>
    <Field id={id} label={label}><input id={id} className="cx-input" data-cxm={key} {...attrs} defaultValue={val(key)} /></Field>;
  const select = (id: string, key: string, label: string, options: [unknown, string][]) =>
    <Field id={id} label={label}><select id={id} className="cx-input" data-cxm={key} defaultValue={options.some(([v]) => String(f[key]) === String(v)) ? String(f[key]) : undefined}>
      {options.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}</select></Field>;
  const others = accountsOf(info).length;
  return (
    // a new key when the provider or the account changes: the boxes are filled again from the form, as the old redraw did
    <form key={`${f.provider}|${f.editId ?? ""}|${busy ? 1 : 0}`} className="cx-form" data-cx="mail-form" autoComplete="off">
      {f.notice && <p className="cx-note" role="status">{f.notice}</p>}
      {editing && f.from_email && <p className="cx-line">Changing <span className="cx-mail">{f.from_email}</span></p>}
      {!editing && others > 0 && <p className="cx-line">Add another address to send from. It has its own daily limit.</p>}
      {select("cxmProvider", "provider", "Email provider", presets.map((p) => [p.id, p.label]))}
      {preset.help && <Sub>{preset.help}</Sub>}
      {input("cxmName", "from_name", "Your name (shown to the buyer)", { autoComplete: "name", maxLength: 120 })}
      {input("cxmFrom", "from_email", "Send from this email address", { type: "email", autoComplete: "email", maxLength: 254 })}
      {input("cxmUser", "username", "Login (usually the same address)", { name: "mail_login", autoComplete: "section-smtp username", autoCapitalize: "off", spellCheck: false, maxLength: 254 })}
      <Field id="cxmPass" label={editing ? "Password (leave blank to keep the saved one)" : "Password or app password"}>
        <input id="cxmPass" className="cx-input" type="password" name="mail_password" data-cxm="password" autoComplete="new-password" maxLength={200} defaultValue="" />
      </Field>
      {input("cxmHost", "host", "Mail server", { autoComplete: "off", maxLength: 253, placeholder: "smtp.yourcompany.com" })}
      <div className="cx-row">
        <div className="cx-cell">{select("cxmPort", "port", "Port", ports.map((p) => [p, String(p)]))}</div>
        <div className="cx-cell">{select("cxmSecurity", "security", "Security", [["ssl", "SSL/TLS"], ["starttls", "STARTTLS"]])}</div>
        <div className="cx-cell">{input("cxmCap", "daily_cap", "Most emails a day", { type: "number", min: "1", max: "500", inputMode: "numeric" })}</div>
      </div>
      {input("cxmReply", "reply_to", "Replies go to (optional, if different)", { type: "email", autoComplete: "off", maxLength: 254 })}
      <Sub>TenderFlow checks the login with your mail server before it keeps anything.</Sub>
      {f.error && <Warn>{f.error}</Warn>}
      <Flush>
        <button type="submit" className="cx-btn cx-btn--primary" data-cx="mail-save" disabled={busy}>{busy ? "Checking the login…" : editing ? "Save changes" : "Connect email account"}</button>
        {accountsOf(info).length > 0 && <button type="button" className="cx-btn" data-cx="mail-cancel" disabled={busy}>Cancel</button>}
      </Flush>
    </form>
  );
}

function AccountBlock({ a, many, mm, locked }: { a: Rec; many: boolean; mm: Rec; locked: boolean }) {
  const busyNow = mm.busy || null;
  const mine = busyNow && (mm.busyId == null || mm.busyId === a.id) ? busyNow : null;
  const id = a.id != null ? { "data-id": String(a.id) } : {};
  const off = !!busyNow;
  const who = a.from_name ? `${a.from_name} <${a.from_email}>` : a.from_email;
  return (
    <div className="cx-acct">
      <p className="cx-line"><span className="cx-mail">{who}</span> {a.verified ? <Pill tone="good">Login checked</Pill> : <Pill tone="warn">Not checked</Pill>}
        {many && a.is_default && <> <Pill tone="muted">Default</Pill></>}</p>
      <p className="cx-line cx-sub">{`Sends through ${a.host} (port ${a.port}) · ${a.sent_today || 0} of ${a.daily_cap} sent in the last 24 hours.`}</p>
      {a.last_error && <Warn>{`The last send failed: ${a.last_error}`}</Warn>}
      <Flush>
        <button type="button" className="cx-btn" data-cx="mail-test" disabled={off} {...id} data-tip="Send a short test email from this account to itself, to check that it lands.">{mine === "test" ? "Sending…" : "Send test email"}</button>
        {!locked && <button type="button" className="cx-btn" data-cx="mail-edit" disabled={off} {...id} data-tip="Change the server, the address, the daily limit or the password.">Edit</button>}
        {many && !a.is_default && <button type="button" className="cx-btn" data-cx="mail-default" disabled={off} {...id} data-tip="Use this address when you do not choose one under Send from.">{mine === "default" ? "Saving…" : "Make default"}</button>}
        <button type="button" className="cx-btn cx-btn--danger" data-cx="mail-delete" disabled={off} {...id} data-tip="Forget this email account in TenderFlow. Emails already sent are not affected.">{mine === "delete" ? "Disconnecting…" : "Disconnect"}</button>
      </Flush>
    </div>
  );
}

function mailParts(m: Rec | null | undefined, locked: boolean) {
  const mm = m || {};
  const state = mailState(m);
  const info = mm.info || {};
  const list = accountsOf(info);
  const many = list.length > 1;
  const failing = list.some((x) => x.last_error);
  let body: ReactNode;
  let actions: ReactNode = null;
  if (state === "loading") body = <p className="cx-sub" role="status">Checking…</p>;
  else if (state === "error") {
    body = <Warn>{mm.error || "Could not reach the server."}</Warn>;
    actions = <button type="button" className="cx-btn" data-cx="mail-reload">Try again</button>;
  } else if (state === "unavailable") {
    body = <Sub>Connecting an email account isn't available yet. Export your campaign list and send it from your own mailbox in the meantime.</Sub>;
  } else if (state === "none") {
    body = locked ? null : <><Sub>Send Growth Studio email from your own address. Outreach does not need to have a mailbox for this.</Sub><MailForm info={info} f={mm.form || {}} editing={false} /></>;
  } else if (mm.form && !locked) {
    body = <MailForm info={info} f={mm.form} editing={mm.form.editId != null} />;
  } else {
    const max = info.max_accounts || MAX_MAIL_ACCOUNTS;
    const a = list[0];
    body = <>
      {mm.notice && <p className="cx-note" role="status">{mm.notice}</p>}
      {mm.error && <Warn>{mm.error}</Warn>}
      {list.map((x, i) => <AccountBlock key={x.id ?? i} a={x} many={many} mm={mm} locked={locked} />)}
      {locked ? null : list.length < max
        ? <Flush><button type="button" className="cx-btn" data-cx="mail-add" disabled={!!mm.busy} data-tip="Connect another address to send from. Each has its own daily limit.">＋ Add another email account</button></Flush>
        : <Sub>{`That is the most email accounts you can connect (${max}). Disconnect one to add another.`}</Sub>}
      {many
        ? <p className="cx-sub cx-hint">Choose the address under Send from when you send mail in Growth Studio. When you do not choose, the default one is used. Replies arrive in the mailbox an email was sent from.</p>
        : <p className="cx-sub cx-hint">Choose this address under Send from when you send mail in Growth Studio. Replies arrive in this mailbox{a.reply_to ? ` (replies are asked to go to ${a.reply_to})` : ""}.</p>}
    </>;
  }
  return { body, actions };
}

// ── the hub ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Channel = { id: string; name: string; needed?: boolean; unlock: string };
const CHANNELS: Channel[] = [
  { id: "email", name: "Email", needed: true, unlock: "Send campaign emails and read replies." },
  { id: "calls", name: "Calls", unlock: "Run call steps in campaigns and log the outcome." },
  { id: "social", name: "Social", unlock: "Schedule and publish company posts after you approve them." },
];
const OTHER_APPS = [["Calendar", "Add a booking link to messages and spot booked meetings."], ["CRM", "Copy contacts, activity and deals to your CRM."]];

type ChStatus = { on: boolean; text: string; attention?: boolean };

export function channelStatus(c: Channel, m: Rec | null | undefined): ChStatus {
  const info = (m && m.info) || {};
  const w = info.wallet || {};
  const out = outreachState(m) === "ok";
  if (c.id === "email") {
    const mm = (m && m.mail) || {};
    const mine = mailState(mm) === "ok" ? accountsOf(mm.info) : [];
    if (mine.length) return { on: true, text: mine.length > 1 ? `${mine[0].from_email} +${mine.length - 1} more` : mine[0].from_email, attention: mine.some((x) => x.last_error) };
    const boxes = (Array.isArray(w.mailboxes) ? w.mailboxes : []).filter((x: Rec) => x && x.email);
    if (out && boxes.length) return { on: true, text: "Outreach mailbox" };
  } else if (c.id === "calls") {
    const ready = w.phone_status && Number.isFinite(w.phone_status.active) ? w.phone_status.active : w.phone_numbers;
    if (out && Number.isFinite(ready) && ready > 0) return { on: true, text: `Outreach · ${plural(ready, "number")}` };
    if (out && w.phone_status && (w.phone_status.pending > 0 || w.phone_status.verification_pending > 0)) return { on: false, text: "Number being checked" };
  } else if (c.id === "social") {
    const sc = m && m.social;
    if (out && sc && sc.supported) {
      const all: Rec[] = sc.channels || [];
      const sick = all.some((x) => x.status !== "connected");
      if (all.length) return { on: true, text: `Outreach · ${Array.from(new Set(all.map((x) => x.label))).join(", ")}`, attention: sick };
    }
    const social = (Array.isArray(w.social_channels) ? w.social_channels : []).filter(Boolean);
    if (out && social.length) return { on: true, text: `Outreach · ${social.map(channelName).join(", ")}` };
  }
  return { on: false, text: "Not connected" };
}

const ChanPill = ({ st }: { st: ChStatus }) => st.on
  ? <Pill tone={st.attention ? "warn" : "good"}>{st.attention ? "Needs attention" : "Connected"}</Pill>
  : <Pill tone="muted">Not connected</Pill>;

const NETWORKS = ["LinkedIn", "Facebook", "Instagram", "X"];

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <li className={`cx-step${done ? " is-done" : ""}`}>
      <span className="cx-step__n" aria-hidden="true">{done ? <i className="ti ti-check"></i> : n}</span>
      <div className="cx-step__body"><div className="cx-step__title">{title}{done && <> <Pill tone="good">Done</Pill></>}</div>{children}</div>
    </li>
  );
}

const CH_PILL: Record<string, [string, string]> = { connected: ["Connected", "good"], needs_reauth: ["Needs reconnecting", "warn"], error: ["Problem", "warn"] };

function SocialList({ sc }: { sc: Rec }) {
  const connectBtn = (p: Rec, label: string) => (
    <button type="button" className="cx-btn cx-btn--sm" data-cx="social-connect" data-provider={p.provider} disabled={!!sc.busy}
      data-tip={`Opens ${p.label} in a small window so you can approve the connection. You never type a password here.`}>{sc.busy === p.provider ? "Opening…" : label}</button>
  );
  return (
    <>
      <ul className="cx-list">
        {(sc.providers || []).map((p: Rec, pi: number) => {
          const mine = (sc.channels || []).filter((c: Rec) => c.provider === p.provider);
          if (!mine.length) {
            return <li key={pi}><span className="cx-mail">{p.label}</span>{" "}{p.available
              ? <><Pill tone="muted">Not connected</Pill> {connectBtn(p, "Connect " + p.label)}</>
              : <><Pill tone="muted">Not available yet</Pill> <span className="cx-sub">{`Outreach has not switched ${p.label} on.`}</span></>}</li>;
          }
          return <Fragment key={pi}>{mine.map((c: Rec, ci: number) => {
            const [text, tone] = CH_PILL[c.status] || CH_PILL.error;
            return <li key={ci}><span className="cx-mail">{p.label}{c.name ? ` · ${c.name}` : ""}</span> <Pill tone={tone}>{text}</Pill>{" "}
              {c.status !== "connected" && p.available ? <>{connectBtn(p, "Reconnect")} </> : null}
              <button type="button" className="cx-btn cx-btn--sm" data-cx="social-disconnect" data-id={String(c.id)} disabled={!!sc.busy} data-tip="Stop TenderFlow posting to this account. You can connect it again later.">Disconnect</button></li>;
          })}</Fragment>;
        })}
      </ul>
      {sc.notice && <p className="cx-line" role="status">{sc.notice}</p>}
      {sc.error && <p className="cx-line cx-line--bad" role="alert">{sc.error}</p>}
      <Flush><button type="button" className="cx-btn" data-cx="social-reload" disabled={sc.status === "loading"}>{sc.status === "loading" ? "Checking…" : "Check again"}</button></Flush>
      <Sub>You sign in on the network's own page, so TenderFlow never sees your password. Posts still wait for your approval before they go live.</Sub>
    </>
  );
}

const EMBED_SCREEN: Rec = { email: "mail", calls: "voice", social: "social" };
const EMBED_TEXT: Record<string, [string, string]> = {
  mail: ["Open Outreach Mail here", "Outreach's own Mail screen (your mailboxes and email accounts, and the mail it sends and receives) opens in a window over TenderFlow."],
  voice: ["Open Outreach Voice here", "Outreach's own Voice screen (call list, conversations, meetings) opens in a window over TenderFlow."],
  social: ["Open Outreach Social here", "Outreach's own Social screen (post calendar, approvals, accounts) opens in a window over TenderFlow, so you can link your accounts without leaving."],
};

function EmbedPanel({ id, m }: { id: string; m: Rec | null | undefined }) {
  const e = m && m.embed;
  const screen = EMBED_SCREEN[id];
  if (!screen || !e || !e.config || !e.config.enabled) return null;
  const [label, text] = EMBED_TEXT[screen];
  return (
    <div className="cx-embed">
      <p className="cx-line"><strong>Set up without leaving TenderFlow.</strong>{` ${text} The first time, you sign in to Outreach (or create an account) in that window: TenderFlow never sees your password.`}</p>
      <Flush><button type="button" className="cx-btn cx-btn--primary" data-cx="embed-open" data-screen={screen} disabled={!!e.busy}>{e.busy === screen ? "Opening…" : label}</button></Flush>
      {e.config.mode === "test" && <Sub>Test mode: nothing real is connected, sent or charged.</Sub>}
      {e.error && <p className="cx-line cx-line--bad" role="alert">{e.error}</p>}
    </div>
  );
}

function EmbedLogin({ m }: { m: Rec | null | undefined }) {
  const e = m && m.embed;
  if (!e || !e.config || !e.config.enabled) return null;
  return (
    <div className="cx-embed">
      <p className="cx-line"><strong>Sign in or create your Outreach account in Outreach's own screen.</strong> It opens over TenderFlow, and TenderFlow never sees your password. Once you are signed in, set up email, calls and social in the tabs below.</p>
      <Flush><button type="button" className="cx-btn cx-btn--primary" data-cx="embed-open" data-screen="mail" disabled={!!e.busy}>{e.busy === "mail" ? "Opening…" : "Sign in with Outreach here"}</button></Flush>
      {e.error && !e.busy && <p className="cx-line cx-line--bad" role="alert">{e.error}</p>}
    </div>
  );
}

const NUM_PILL: Record<string, [string, string]> = { active: ["Ready to call", "good"], pending: ["Being checked", "warn"], rejected: ["Not approved", "warn"] };

function NumbersList({ nm }: { nm: Rec }) {
  const busy = !!nm.busy;
  const has = (nm.numbers || []).length > 0;
  return (
    <>
      {has
        ? <ul className="cx-list">{nm.numbers.map((n: Rec, i: number) => {
          const [text, tone] = NUM_PILL[n.status] || NUM_PILL.pending;
          return <li key={i}><span className="cx-mail">{n.number}</span> <Pill tone={tone}>{text}</Pill>
            {n.status === "rejected" && n.reason && <> <span className="cx-sub">{n.reason}</span></>}{" "}
            <button type="button" className="cx-btn cx-btn--sm" data-cx="number-release" data-id={String(n.id)} disabled={busy} data-tip="Give this number back to Outreach. Calls can no longer go out from it.">Release</button></li>;
        })}</ul>
        : <p className="cx-line">No phone number in your Outreach account yet.</p>}
      {nm.notice && <p className="cx-line" role="status">{nm.notice}</p>}
      {nm.error && <p className="cx-line cx-line--bad" role="alert">{nm.error}</p>}
      <Flush>
        <button type="button" className={`cx-btn${has ? "" : " cx-btn--primary"}`} data-cx="number-connect" disabled={busy}
          data-tip="Opens Outreach in a small window to choose a UK number and upload your business documents. You never type a card or document detail here.">{nm.busy === "connect" ? "Opening…" : has ? "＋ Add another number" : "＋ Get a phone number"}</button>
        <button type="button" className="cx-btn" data-cx="number-reload" disabled={nm.status === "loading"}>{nm.status === "loading" ? "Checking…" : "Check again"}</button>
      </Flush>
      <Sub>Outreach's AI makes the calls from that number, to UK landlines only. On Outreach's page choose the type Local and pick a number starting 01, 02 or 03: mobile numbers are not supported here. A number costs 5 Voice credits to set up, then 1 a month. UK rules mean Outreach checks who will use it (company certificate or photo ID, plus a utility bill under 3 months old): this usually takes up to 3 days, and the number shows Ready to call once approved.</Sub>
    </>
  );
}

function ChannelBody({ c, m }: { c: Channel; m: Rec | null | undefined }) {
  const out = outreachState(m) === "ok";
  const info = (m && m.info) || {};
  const w = info.wallet || {};
  const checking = !!m && m.status === "loading";
  const checkBtn = <button type="button" className="cx-btn" data-action="outreach-check" disabled={checking}>{checking ? "Checking…" : "Check again"}</button>;
  if (c.id === "email") {
    const p = mailParts(m && m.mail, embedOn(m));
    const boxes = (Array.isArray(w.mailboxes) ? w.mailboxes : []).filter((x: Rec) => x && x.email);
    return <>
      {p.body}
      {p.actions && <div className="cx-actions">{p.actions}</div>}
      {out && <p className="cx-sub cx-hint">{boxes.length
        ? `Outreach is connected, so Growth Studio can also send through its mailbox${boxes.length > 1 ? "es" : ""}: ${boxes.map((b: Rec) => b.email).join(", ")}.`
        : "Your Outreach account has no mailbox, so email goes out from your own account."}</p>}
    </>;
  }
  if (!out) return <Sub>Available once you have signed in to Outreach (step 1).</Sub>;
  if (c.id === "calls" && m && m.numbers && m.numbers.supported) return <NumbersList nm={m.numbers} />;
  if (c.id === "calls") {
    const phones = Number.isFinite(w.phone_numbers) ? w.phone_numbers : 0;
    return <>
      <p className="cx-line">{phones > 0 ? plural(phones, "phone number") + " in your Outreach account." : "No phone number in your Outreach account yet."}</p>
      <Flush>
        <button type="button" className={`cx-btn${phones > 0 ? "" : " cx-btn--primary"}`} data-cx="open-outreach" data-path="/voice/numbers"
          data-tip={`Opens Outreach's Phone numbers page in a small window so you can ${phones > 0 ? "add another" : "get a"} phone number. Come back here and press Check again.`}>{`＋ ${phones > 0 ? "Add another number" : "Add phone number"} in Outreach`}</button>
        {checkBtn}
      </Flush>
      <Sub>Outreach's AI makes the calls from that number, to UK landlines only. To get one: choose a number on Outreach (5 Voice credits to set up, then 1 a month), upload your business documents there (UK rules; they check within about 3 days), then press Check again.</Sub>
    </>;
  }
  const sc = m && m.social && m.social.supported ? m.social : null;
  if (sc) return <SocialList sc={sc} />;
  const social = (Array.isArray(w.social_channels) ? w.social_channels : []).filter(Boolean);
  const have = (net: string) => social.some((s: unknown) => channelName(s) === net);
  return <>
    <ul className="cx-list">{NETWORKS.map((n) => <li key={n}><span className="cx-mail">{n}</span>{" "}
      {have(n) ? <Pill tone="good">Linked</Pill> : <><Pill tone="muted">Not linked</Pill> <button type="button" className="cx-btn cx-btn--sm" data-cx="connect-social" data-network={n} data-tip={`Opens Outreach in a small window so you can approve ${n}. Come back here when you are done.`}>{`Connect ${n}`}</button></>}</li>)}</ul>
    <Flush>{checkBtn}</Flush>
    <Sub>Social accounts linked to your Outreach account show here.</Sub>
  </>;
}

export function Hub({ m, view }: { m: Rec | null | undefined; view?: string | null }) {
  const tab = CHANNELS.some((c) => c.id === view) ? view! : "email";
  const info = (m && m.info) || {};
  const state = outreachState(m);
  const out = state === "ok";
  const [pillText, tone] = PILL[state];
  const statuses = CHANNELS.map((c) => [c, channelStatus(c, m)] as const);
  const done = statuses.filter(([, st]) => st.on).length;
  const emailOn = statuses[0][1].on;
  const busy = !!(m && m.busy);
  const loading = !!m && m.status === "loading";

  const cur = CHANNELS.find((c) => c.id === tab)!;
  const curSt = statuses.find(([c]) => c.id === tab)![1];
  const social = statuses[2][1].on;
  const calls = statuses[1][1].on;
  const go = done > 0 || social || calls;

  let s1: ReactNode;
  if (out) {
    s1 = <Step n={1} done title="Sign in to Outreach">
      <p className="cx-sub">{hasVia(info) ? <Via info={info} /> : "Connected."}</p>
      {m!.error && <Warn>{m!.error}</Warn>}
      {info.mode === "test" && <p className="cx-line cx-line--note" role="note"><strong>Test mode.</strong> Your Outreach key is a test key, so nothing real is sent, posted or connected. Connect only pretends, to let you try the window. A live key connects and lists your real accounts.</p>}
    </Step>;
  } else {
    const p = outreachParts(m, embedOn(m));
    s1 = <Step n={1} done={false} title="Sign in to Outreach">{p.body}{p.actions && <Flush>{p.actions}</Flush>}<EmbedLogin m={m} /></Step>;
  }

  return (
    <div className="cx-hub">
      <div className="cx-hub__list">
        <div className="cx-progress">
          <div className="cx-progress__top"><strong>{`Outreach: ${done} of ${CHANNELS.length} channels set up`}</strong>
            <span className="cx-sub">{emailOn ? (done === CHANNELS.length ? "Everything you can connect is connected." : "Email is ready. Calls and social are optional.") : "Set up email first so campaigns can be sent."}</span></div>
          <div className="cx-bar"><i style={{ width: `${Math.round((done / CHANNELS.length) * 100)}%` }}></i></div>
        </div>
        <section className="cx-ocard" data-card="outreach" aria-label="Outreach">
          <div className="cx-ocard__head"><span className="cx-ico" aria-hidden="true"><i className="ti ti-send"></i></span>
            <div className="cx-ocard__txt"><div className="cx-ocard__row"><span className="cx-name">Outreach</span><Pill tone={tone}>{pillText}</Pill></div>
              <div className="cx-sub">{out ? "Email, calls and social posts, all in one connection." : "One sign-in covers email, AI calls and social posts."}</div></div></div>
          <div className="cx-chips">{statuses.map(([c, st]) => <span key={c.id} className="cx-chip"><span className={`cx-dot${st.on ? " is-on" : ""}`} aria-hidden="true">●</span>{` ${c.name}`}</span>)}</div>
        </section>
        <div className="cx-label">Other apps</div>
        <ul className="cx-other">{OTHER_APPS.map(([name, text]) => <li key={name}><div><div className="cx-mail">{name}</div><div className="cx-sub">{text}</div></div><Pill tone="muted">Coming soon</Pill></li>)}</ul>
      </div>
      <div className="cx-hub__detail">
        <div className="cx-mainhead">
          <div><div className="cx-mainhead__t"><h3 className="cx-pane__title" tabIndex={-1}>Outreach</h3> <Pill tone={tone}>{pillText}</Pill></div>
            <Sub>One sign-in powers campaign emails, call steps and social posts.</Sub></div>
          {out && <div className="cx-mainhead__act">
            <button type="button" className="cx-btn" data-action="outreach-check" disabled={loading}>{loading ? "Checking…" : "Refresh"}</button>
            <button type="button" className="cx-btn" data-cx="disconnect" disabled={busy} data-tip="Forget your Outreach connection in TenderFlow. Nothing already sent or posted is affected, and you can connect again any time.">{busy ? "Disconnecting…" : "Disconnect"}</button>
          </div>}
        </div>
        <ol className="cx-steps">
          {s1}
          <Step n={2} done={done === CHANNELS.length} title="Choose how Outreach reaches people">
            <Sub>Set up each channel below. Only email is needed to send.</Sub>
            <div className="cx-tabs" role="tablist" aria-label="Channels">
              {statuses.map(([c, st]) => <button key={c.id} type="button" role="tab" className={`cx-tab${c.id === tab ? " is-on" : ""}`} data-cx="row" data-view={c.id} aria-selected={c.id === tab}>{c.name} <ChanPill st={st} /></button>)}
            </div>
            <div className="cx-tabpanel" role="tabpanel" data-pane={tab}>
              <div className="cx-chhead"><div><div className="cx-chname">{cur.name} <span className={`cx-flag${cur.needed ? " cx-flag--need" : ""}`}>{cur.needed ? "Needed to send" : "Optional"}</span></div><Sub>{cur.unlock}</Sub></div><ChanPill st={curSt} /></div>
              <div className="cx-chbody"><EmbedPanel id={cur.id} m={m} /><ChannelBody c={cur} m={m} /></div>
            </div>
          </Step>
          <Step n={3} done={false} title="Use Outreach in Growth Studio">
            <Sub>Build a campaign with email, call and social steps, check the preview, then approve it to go out.</Sub>
            {go && <Flush>
              {done > 0 && <button type="button" className="cx-btn cx-btn--primary" data-cx="open-growth" data-tab="home">Open Growth Studio</button>}
              {social && <button type="button" className="cx-btn" data-cx="open-growth" data-tab="social">Open Social</button>}
              {calls && <button type="button" className="cx-btn" data-cx="open-growth" data-tab="calls">Open Calls</button>}
            </Flush>}
          </Step>
        </ol>
      </div>
    </div>
  );
}

/** The whole body of the Connections window (connectionsHtml() in connections.js) */
export function Connections({ m, view }: { m: Rec | null | undefined; view?: string | null }) {
  return (
    <>
      <div className="cx-head"><div><h2 id="connectionsTitle" className="cx-title" tabIndex={-1}>Connections</h2>
        <Sub>Connect or disconnect the apps TenderFlow works with, without leaving this page.</Sub></div>
        <button type="button" className="cx-x" data-cx="close" aria-label="Close connections">×</button></div>
      <div className="pg-switch" role="group" aria-label="Connections"><button type="button" className="is-on" aria-pressed="true">Apps and accounts</button><button type="button" aria-pressed="false" data-goto-nav="btnIntegrations">Calendar, export and CRM</button></div>
      <Hub m={m} view={view} />
      <p className="cx-foot"><i className="ti ti-lock" aria-hidden="true"></i> Your key and your password are kept encrypted and are never shown again, not even to you.</p>
    </>
  );
}
