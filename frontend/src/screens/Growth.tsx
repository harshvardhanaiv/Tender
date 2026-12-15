// Growth Studio: the Signals, Campaigns and Performance panes and the connection chips beside the tabs. Each draws exactly
// the markup of signalsPaneHtml(), campaignsPaneHtml(), performancePaneHtml() and connHtml() in web/growth-view.js from
// the same model (signalsView, campaignsView, performanceView, connView). Clicks and changes are handled by
// growth-studio.js, which listens on the whole window and reads data-action, data-key, data-id and data-field.

import { Fragment, type ReactNode } from "react";

const s = (v: unknown) => (v == null ? "" : String(v));
const noop = () => {};

export function Badge({ tone, children }: { tone?: string; children: ReactNode }) {
  return <span className={"gs-badge" + (tone ? " gs-badge--" + tone : "")}>{children}</span>;
}

export function Note({ tone, children }: { tone?: string; children: ReactNode }) {
  return <div className={"gs-note" + (tone ? " gs-note--" + tone : "")}>{children}</div>;
}

export function Loading({ text }: { text: string }) {
  return <div className="gs-loading" role="status">{s(text || "Loading…")}</div>;
}

export function ErrorNote({ message, retry }: { message: string; retry: string }) {
  return <Note tone="bad">{s(message) + " "}<button type="button" className="gs-link" data-action={s(retry)}>Try again</button></Note>;
}

type Chip = { preset: string; label: string; title: string };

function Chips({ chips }: { chips: Chip[] }) {
  if (!chips || !chips.length) return null;
  return (
    <div className="gs-chips" aria-label="Suggested categories">
      <span className="gs-chips__label">Suggested from your profile:</span>
      {chips.map((c, i) => <button key={i} type="button" className="gs-chip" data-action="pick-category" data-preset={s(c.preset)} title={s(c.title)}>{s(c.label)}</button>)}
    </div>
  );
}

export function Empty({ title, text, chips }: { title: string; text?: string; chips?: Chip[] }) {
  return <div className="gs-empty"><strong>{s(title)}</strong>{text ? <p>{s(text)}</p> : null}{chips ? <Chips chips={chips} /> : null}</div>;
}

// ── signals ─────────────────────────────────────────────────────────────────────────────────────
const ICONS: Record<string, ReactNode> = {
  renewal: <svg className="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>,
  development: <svg className="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M6 21V11l6-4 6 4v10M10 21v-5h4v5" /></svg>,
  engagement: <svg className="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z" /><path d="M16 9a4 4 0 0 1 0 6" /></svg>,
  funding: <svg className="gs-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 7v10M9.5 9.5C9.5 8.5 10.7 8 12 8s2.5.6 2.5 1.6c0 2.3-5 1.3-5 3.8 0 1 1.2 1.6 2.5 1.6s2.5-.6 2.5-1.6" /></svg>,
};

type Part = { limit: boolean; label: string; note: string; pct: number; pts: string };
type Contracts = { key: string; open: boolean; label: string; lines: { title: string; meta: string }[]; more: string } | null;
type Card = {
  key: string; type: string; icon: string; typeLabel: string; tone: string; selected: boolean; dismissed: boolean; optedOut: boolean;
  campaign: { id: string; text: string; title: string } | null; targetable: boolean; buyer: string; authority: string; services: string[];
  band: string; fit: string; fitOpen: boolean; headline: string; detail: string; parts: Part[] | null; contracts: Contracts;
  why: string | null; links: { label: string; url: string }[]; cta: string;
};

function Parts({ list }: { list: Part[] }) {
  return (
    <ul className="gs-parts">
      {list.map((p, i) => p.limit ? (
        <li key={i} className="gs-parts__limit"><span className="gs-parts__label">{s(p.label)}</span><span className="gs-parts__note">{s(p.note)}</span></li>
      ) : (
        <li key={i}>
          <span className="gs-parts__label">{s(p.label)}</span>
          <span className="gs-parts__bar" aria-hidden="true"><i style={{ width: p.pct + "%" }} /></span>
          <span className="gs-parts__pts">{s(p.pts)}</span>
          <span className="gs-parts__note">{s(p.note)}</span>
        </li>
      ))}
    </ul>
  );
}

function ContractsBlock({ m }: { m: Contracts }) {
  if (!m) return null;
  return (
    <div className="gs-contracts">
      <button type="button" className="gs-link" data-action="toggle-more" data-key={s(m.key)} aria-expanded={m.open ? "true" : "false"}>{s(m.label)}</button>
      {m.open ? (
        <>
          <ul>{m.lines.map((c, i) => <li key={i} className="gs-contract"><span className="gs-contract__title">{s(c.title)}</span><span className="gs-contract__meta">{s(c.meta)}</span></li>)}</ul>
          {m.more ? <p className="gs-hint">{s(m.more)}</p> : null}
        </>
      ) : null}
    </div>
  );
}

function SignalCard({ c }: { c: Card }) {
  return (
    <article className={"gs-signal gs-signal--" + s(c.type) + (c.selected ? " is-selected" : "") + (c.dismissed ? " is-dismissed" : "")} data-key={s(c.key)}>
      <div className="gs-signal__top">
        {c.targetable ? (
          <label className="gs-signal__select">
            {/* growth-studio.js keeps the selection; it redraws with the new checked state straight after the change */}
            <input type="checkbox" data-action="toggle-select" data-key={s(c.key)} checked={c.selected} onChange={noop} />
            <span className="visually-hidden">{"Select " + s(c.buyer)}</span>
          </label>
        ) : <span className="gs-signal__select gs-signal__select--off" aria-hidden="true" />}
        <div className="gs-signal__meta">
          <div className="gs-signal__chips">
            <Badge tone={c.tone}>{c.icon ? ICONS[c.icon] : null}{s(c.typeLabel)}</Badge>
            {c.optedOut ? <Badge tone="bad">Do not contact</Badge> : null}
            {c.dismissed ? <Badge tone="muted">Dismissed</Badge> : null}
            {c.campaign ? (
              <button type="button" className="gs-badge gs-badge--accent gs-badge--link" data-action="open-campaign" data-id={s(c.campaign.id)} title={s(c.campaign.title)}>{s(c.campaign.text)}</button>
            ) : null}
          </div>
          {c.services.length ? (
            <div className="gs-signal__services" title="The services you chose that this buyer's contracts fall under">
              {c.services.map((n, i) => <Fragment key={i}>{i ? " " : null}<span className="gs-badge">{s(n)}</span></Fragment>)}
            </div>
          ) : null}
          <div className="gs-signal__buyer">{s(c.buyer)}</div>
          {c.authority ? <div className="gs-signal__authority">{s(c.authority)}</div> : null}
        </div>
        <button type="button" className={"gs-fit gs-fit--" + s(c.band)} data-action="toggle-fit" data-key={s(c.key)} aria-expanded={c.fitOpen ? "true" : "false"} title="Why this score?">
          {"Fit "}<b>{s(c.fit) + "%"}</b>
        </button>
      </div>
      <h3 className="gs-signal__headline">{s(c.headline)}</h3>
      {c.detail ? <p className="gs-signal__detail">{s(c.detail)}</p> : null}
      {c.parts ? <div className="gs-signal__fit"><Parts list={c.parts} /></div> : null}
      <ContractsBlock m={c.contracts} />
      {c.why != null ? <p className="gs-signal__why">{s(c.why)}</p> : null}
      <div className="gs-signal__foot">
        {c.links.length ? (
          <span className="gs-signal__links">
            {c.links.map((l, i) => <a key={i} className="gs-link" href={s(l.url)} target="_blank" rel="noopener noreferrer">{s(l.label) + " ↗"}</a>)}
          </span>
        ) : null}
        <span className="gs-signal__actions">
          {c.dismissed
            ? <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="restore" data-key={s(c.key)}>Restore</button>
            : <button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="dismiss" data-key={s(c.key)}>Dismiss</button>}
          {c.cta ? <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="start-campaign" data-key={s(c.key)}>{s(c.cta) + " →"}</button> : null}
        </span>
      </div>
    </article>
  );
}

type SelBar = { n: number; open: { id: string; name: string }[] } | null;

/** selectionHtml(): the bar over the signals once some are ticked */
export function SelectionBar({ b }: { b: SelBar }) {
  if (!b) return null;
  return (
    <div className="gs-selbar" role="region" aria-label="Selected signals">
      <span><b>{b.n}</b>{" selected"}</span>
      <button type="button" className="gs-btn gs-btn--primary gs-btn--sm" data-action="create-from-selection">Create campaign</button>
      {b.open.length ? (
        <select className="gs-select gs-select--sm" id="gsAddTo" aria-label="Add the selected signals to an existing campaign">
          <option value="">Add to an existing campaign…</option>
          {b.open.map((c) => <option key={c.id} value={s(c.id)}>{s(c.name)}</option>)}
        </select>
      ) : null}
      <button type="button" className="gs-link" data-action="clear-selection">Clear selection</button>
    </div>
  );
}

type SignalsV =
  | { kind: "empty"; title: string; text: string; chips: Chip[] }
  | { kind: "loading"; text: string }
  | { kind: "error"; message: string; retry: string }
  | { kind: "list"; refreshing: boolean; summary: string; dismissed: { pressed: boolean; label: string } | null; capped: string; selbar: SelBar;
      notes: { tone: string; text: string }[]; none: { title: string; text: string; chips: Chip[] } | null; cards: Card[]; readNotes: string[] };

/** signalsPaneHtml(): cards keyed by signal, so ticking one or opening its fit redraws only that card and focus stays put */
export function SignalsPane(v: SignalsV) {
  if (v.kind === "empty") return <Empty title={v.title} text={v.text} chips={v.chips} />;
  if (v.kind === "loading") return <Loading text={v.text} />;
  if (v.kind === "error") return <ErrorNote message={v.message} retry={v.retry} />;
  return (
    <>
      {v.refreshing ? <div className="gs-refresh" role="status">Updating…</div> : null}
      <div className="gs-summary">
        <span className="gs-summary__count" aria-live="polite">{s(v.summary)}</span>
        {v.dismissed ? <button type="button" className="gs-link" data-action="toggle-dismissed" aria-pressed={v.dismissed.pressed ? "true" : "false"}>{s(v.dismissed.label)}</button> : null}
      </div>
      {v.capped ? <p className="gs-hint gs-hint--block">{s(v.capped)}</p> : null}
      <div id="gsSelBar"><SelectionBar b={v.selbar} /></div>
      {v.notes.map((n, i) => <Note key={i} tone={n.tone}>{s(n.text)}</Note>)}
      {v.none ? <Empty title={v.none.title} text={v.none.text} chips={v.none.chips} /> : (
        <div className="gs-list">{v.cards.map((c) => <SignalCard key={c.key} c={c} />)}</div>
      )}
      {v.readNotes.length ? (
        <details className="gs-notes"><summary>How to read these signals</summary><ul>{v.readNotes.map((t, i) => <li key={i}>{s(t)}</li>)}</ul></details>
      ) : null}
    </>
  );
}

// ── campaigns ───────────────────────────────────────────────────────────────────────────────────
type Dnc = { open: boolean; list: { key: string; name: string; date: string }[] } | null;

function DoNotContact({ d }: { d: Dnc }) {
  if (!d) return null;
  return (
    <details className="gs-notes gs-dnc" open={d.open}>
      <summary>{"Do-not-contact list (" + d.list.length + ")"}</summary>
      <p className="gs-hint">These buyers asked not to be contacted. They are left out of every export and cannot be added to a campaign.</p>
      <ul className="gs-dnc__list">
        {d.list.map((x, i) => (
          <li key={i}><span>{s(x.name)}</span><span className="gs-hint">{s(x.date)}</span><button type="button" className="gs-link" data-action="remove-suppression" data-key={s(x.key)}>Remove</button></li>
        ))}
      </ul>
    </details>
  );
}

type CampaignsV =
  | { kind: "loading"; text: string }
  | { kind: "error"; message: string; retry: string }
  | { kind: "list"; tidy: { text: string; button: string } | null; dnc: Dnc;
      rows: { id: string; name: string; hint: string; status: string; tone: string; channel: string; targets: string; funnel: string; ago: string }[] };

/** campaignsPaneHtml() */
export function CampaignsPane(v: CampaignsV) {
  if (v.kind === "loading") return <Loading text={v.text} />;
  if (v.kind === "error") return <ErrorNote message={v.message} retry={v.retry} />;
  if (!v.rows.length) {
    return (
      <>
        <Empty title="No campaigns yet" text="Start one from a signal: tick the buyers you want to approach and choose Create campaign. You export the list and send it from your own mail or Mailchimp, or send it through Outreach." />
        <DoNotContact d={v.dnc} />
      </>
    );
  }
  return (
    <>
      {v.tidy ? (
        <div className="gs-hint" style={{ margin: "0 0 8px" }}>{s(v.tidy.text) + " "}<button type="button" className="gs-link" data-action="tidy-drafts">{s(v.tidy.button)}</button></div>
      ) : null}
      <div className="gs-card">
        <div className="gs-tablewrap">
          <table className="gs-table">
            <thead><tr><th>Campaign</th><th>Status</th><th>Channel</th><th className="gs-num">Buyers</th><th>Funnel</th><th>Last activity</th><th><span className="visually-hidden">Open</span></th></tr></thead>
            <tbody>
              {v.rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <button type="button" className="gs-link gs-link--strong" data-action="open-campaign" data-id={s(c.id)}>{s(c.name)}</button>
                    <div className="gs-hint">{s(c.hint)}</div>
                  </td>
                  <td><Badge tone={c.tone}>{s(c.status)}</Badge></td>
                  <td>{s(c.channel)}</td>
                  <td className="gs-num">{s(c.targets)}</td>
                  <td className="gs-mono">{s(c.funnel)}</td>
                  <td>{s(c.ago)}</td>
                  <td><button type="button" className="gs-btn gs-btn--ghost gs-btn--sm" data-action="open-campaign" data-id={s(c.id)}>Open →</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <DoNotContact d={v.dnc} />
    </>
  );
}

// ── performance ─────────────────────────────────────────────────────────────────────────────────
const WINDOWS: [string, string][] = [["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"], ["all", "All time"]];

type PerformanceV =
  | { kind: "loading"; text: string }
  | { kind: "error"; message: string; retry: string }
  | { kind: "report"; window: string; stats: { label: string; value: string; hint: string }[]; funnel: { label: string; value: string; pct: number }[];
      rows: { id: string; name: string; sent: string; replied: string; meetings: string; tag: { text: string; tone: string } }[]; notes: string[] | null };

/** performancePaneHtml(); the window picker is not controlled, so growth-studio.js reads the choice from it as before */
export function PerformancePane(v: PerformanceV) {
  if (v.kind === "loading") return <Loading text={v.text} />;
  if (v.kind === "error") return <ErrorNote message={v.message} retry={v.retry} />;
  const picker = (
    <div className="gs-toolbar">
      <label className="gs-inline">
        {"Show "}
        <select className="gs-select gs-select--sm" data-field="performance-days" aria-label="Time window" defaultValue={WINDOWS.some(([w]) => w === v.window) ? v.window : undefined}>
          {WINDOWS.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
        </select>
      </label>
    </div>
  );
  if (!v.rows.length) {
    return <>{picker}<Empty title="Nothing to report yet" text="Results appear once you have a campaign and record messages as sent. Replies, meetings and Pipeline tenders build the picture from there." /></>;
  }
  return (
    <>
      {picker}
      <div className="gs-stats">
        {v.stats.map((x, i) => (
          <div key={i} className="gs-stat">
            <div className="gs-stat__label">{s(x.label)}</div>
            <div className="gs-stat__value">{s(x.value)}</div>
            {x.hint ? <div className="gs-stat__hint">{s(x.hint)}</div> : null}
          </div>
        ))}
      </div>
      <div className="gs-card">
        <div className="gs-card__title">Response funnel</div>
        <div className="gs-funnel">
          {v.funnel.map((f, i) => (
            <div key={i} className="gs-funnel__row">
              <span className="gs-funnel__label">{s(f.label)}</span>
              <span className="gs-funnel__track"><i style={{ width: f.pct + "%" }} /></span>
              <span className="gs-funnel__value">{s(f.value)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="gs-card">
        <div className="gs-card__title">Campaign → Pipeline outcomes</div>
        <div className="gs-tablewrap">
          <table className="gs-table">
            <thead><tr><th>Campaign</th><th className="gs-num">Sent</th><th className="gs-num">Replied</th><th className="gs-num">Meetings</th><th>Tracked in Pipeline</th></tr></thead>
            <tbody>
              {v.rows.map((c) => (
                <tr key={c.id}>
                  <td><button type="button" className="gs-link gs-link--strong" data-action="open-campaign" data-id={s(c.id)}>{s(c.name)}</button></td>
                  <td className="gs-num">{s(c.sent)}</td>
                  <td className="gs-num">{s(c.replied)}</td>
                  <td className="gs-num">{s(c.meetings)}</td>
                  <td><Badge tone={c.tag.tone}>{s(c.tag.text)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {v.notes ? <details className="gs-notes"><summary>How these figures are worked out</summary><ul>{v.notes.map((t, i) => <li key={i}>{s(t)}</li>)}</ul></details> : null}
    </>
  );
}

// ── connection chips ────────────────────────────────────────────────────────────────────────────
type ConnV = { checking: boolean; items: { name: string; which: string; on: boolean; detail: string; tip: string }[] };

/** connHtml(): what is connected, beside the tabs; each chip opens Connections */
export function ConnChips(v: ConnV) {
  if (v.checking) return <span className="gs-hint">Checking connections…</span>;
  return (
    <>
      {v.items.map((c) => (
        <button key={c.name} type="button" className={"gs-conn gs-conn--" + (c.on ? "on" : "off")} data-open-connections={s(c.which)} data-tip={s(c.tip)}>
          <i className={"gs-dot" + (c.on ? " gs-dot--on" : "")} aria-hidden="true" />{" "}<b>{s(c.name)}</b>{" "}<span>{s(c.detail)}</span>
        </button>
      ))}
    </>
  );
}

/** The notice at the foot of Growth Studio (#gsToast), toastHtml() in growth-view.js: the message and, at times, one button */
export function GrowthToast({ message, button }: { message: string; button: { kind: string; label?: string } | null }) {
  return (
    <>
      <span>{String(message == null ? "" : message)}</span>
      {!button ? null : button.kind === "undo"
        ? <>{" "}<button type="button" className="gs-btn gs-btn--sm" data-action="in-undo">Undo</button></>
        : <button type="button" className="gs-link" data-toast-action="">{String(button.label == null ? "" : button.label)}</button>}
    </>
  );
}
