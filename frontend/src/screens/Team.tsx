// Team workspace panel (team.js): the set-up steps, the tabs, the shared pipeline, comments, tasks and members.
// Each part draws exactly the markup of the matching pure view in web/team.js (noTeamHtml, inviteStepHtml, tabsHtml,
// pipelineHtml, commentsHtml, tasksHtml, membersHtml); team.js still loads the team and adds its listeners to the
// drawn elements after each draw.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { keepOut } from "./foreign";
const str = (v: unknown) => (v == null ? "" : String(v));
const STAGES = ["watching", "bidding", "submitted", "won", "lost"];
const ROLES = ["owner", "admin", "member", "viewer"];
const ROLE_HELP: Record<string, string> = { owner: "Everything, including deleting the team", admin: "Manage members and anyone's items", member: "Share tenders, comment, update stage, add tasks", viewer: "Read only" };
const cap = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);

export function initials(u: unknown): string {
  const p = String(u || "?").split("@")[0].split(/[._\- ]+/).filter(Boolean);
  return ((p[0] || "?").charAt(0) + (p[1] ? p[1].charAt(0) : (p[0] || "").charAt(1))).toUpperCase();
}

/** "2026-12-23" as "23 Dec 2026" (team.js dueText) */
function dueText(ymd: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(ymd));
  return m ? `${+m[3]} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1]} ${m[1]}` : str(ymd || "—");
}

/** "2026-12-23T12:20" as "23 Dec 2026, 12:20" (team.js timeText) */
export function timeText(at: unknown): string {
  const m = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(str(at));
  return at ? dueText(at) + (m && m[1] !== "00:00" ? ", " + m[1] : "") : "";
}
/** A shared tender that was not sent in before its last day went by (team.js deadlinePassed) */
const deadlinePassed = (it: Item) => !/^(submitted|won|lost)$/.test(str(it.stage || "")) && !!overdue({ due: it.submission_deadline } as Task);

/** How late a task is, or null (team.js overdue) */
function overdue(t: Task): { days: number; text: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(t.due));
  if (!m || t.done) return null;
  const d = new Date();
  const days = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 864e5);
  return days > 0 ? { days, text: `${days}${days === 1 ? " day overdue" : " days overdue"}` } : null;
}
/** Late tasks first, then the server's order (team.js overdueFirst) */
const overdueFirst = (tasks: Task[]) => tasks.map((t, i) => ({ t, i, d: overdue(t)?.days || 0 })).sort((a, b) => b.d - a.d || a.i - b.i).map((x) => x.t);

type Invite = { id: number | string; invited_by?: string; team?: string; role?: string };
/** Invitations waiting for someone not in a team (team-roles.js invitesHtml) */
export function Invites({ list }: { list: Invite[] }) {
  return <>{list.map((i, n) => (
    <div key={n} className="tr-inv">
      <div><b>{str(i.invited_by)}</b> invited you to <b>{str(i.team)}</b> as <b>{str(i.role)}</b>.</div>
      <button type="button" className="tm-btn tm-btn--p" data-inv-ok={str(i.id)}>Join team</button>
      <button type="button" className="tm-btn" data-inv-no={str(i.id)}>Decline</button>
    </div>
  ))}</>;
}

function Steps({ n }: { n: number }) {
  return (
    <div className="tm-steps">
      <span className={"tm-step" + (n === 1 ? " is-on" : "")}><i>1</i>Name your team</span>
      <span>→</span>
      <span className={"tm-step" + (n === 2 ? " is-on" : "")}><i>2</i>Invite colleagues</span>
    </div>
  );
}

export function TeamStart({ invites }: { invites: Invite[] }) {
  return (
    <>
      <Invites list={invites} />
      <Steps n={1} />
      <div className="tm-split">
        <div className="tm-split__l">
          <div className="tm-hero"><h3>Bid together, in one place</h3><p>Set up a team workspace in under a minute. Everyone sees the same tenders, who is doing what, and what has been said.</p></div>
          <div className="tm-tiles">
            <div className="tm-tile"><div className="tm-ico">☰</div><div><b>Shared pipeline</b><span>One list of the tenders your team is tracking.</span></div></div>
            <div className="tm-tile"><div className="tm-ico">✓</div><div><b>Tasks with owners</b><span>Assign work with a due date.</span></div></div>
            <div className="tm-tile"><div className="tm-ico">✉</div><div><b>Comments on each tender</b><span>Keep notes on the tender, not in email.</span></div></div>
          </div>
        </div>
        <div className="tm-split__r tm-big">
          <label htmlFor="tmName">What is your team called?</label>
          <div className="tm-chips">{["Bid team", "Tender response team", "Sales and bids"].map((n) => <button key={n} type="button" className="tm-chip" data-name={n}>{n}</button>)}</div>
          <div className="tm-row"><input id="tmName" className="tm-in" maxLength={80} placeholder="Type a name, e.g. Bid team" autoComplete="off" /></div>
          <button id="tmCreate" className="tm-btn tm-btn--p" type="button" style={{ width: "100%", justifyContent: "center" }}>Create team</button>
          <div id="tmErr" className="tm-err"></div>
          <p className="tm-muted" style={{ margin: 0 }}>You become the owner. Next you can invite colleagues by their sign-in email; they need a TenderFlow account first.</p>
        </div>
      </div>
    </>
  );
}

const INVITE_ROLES = [["member", "Member", "Shares tenders, comments, updates stages and adds tasks. Right for most colleagues."],
  ["viewer", "Viewer", "Can look but not change anything. Good for managers or partners."],
  ["admin", "Admin", "Everything a member can do, plus managing the team's members."]];

export function TeamInvite({ added }: { added: string[] }) {
  return (
    <>
      <Steps n={2} />
      <div className="tm-split">
        <div className="tm-split__l">
          <div className="tm-hero"><h3>Invite your colleagues</h3><p>Add the people who will work on tenders with you. You can skip this and do it later from the Members tab.</p></div>
          <div className="tm-added" style={{ margin: 0 }}>
            {added.length ? added.map((a, i) => <div key={i}>{`✓ ${a} added`}</div>)
              : <div style={{ background: "none", color: "var(--muted,#64748b)", padding: 0 }}>Nobody added yet.</div>}
          </div>
        </div>
        <div className="tm-split__r tm-big">
          <label htmlFor="mbEmail">Their sign-in email</label>
          <div className="tm-row"><input id="mbEmail" className="tm-in" type="email" placeholder="name@company.com" autoComplete="off" /></div>
          <label>What can they do?</label>
          <div className="tm-seg" role="radiogroup" aria-label="What can they do?">
            {INVITE_ROLES.map((r, i) => <button key={r[0]} type="button" role="radio" aria-checked={i === 0 ? "true" : "false"} className={i === 0 ? "is-on" : ""} data-r={r[0]}>{r[1]}</button>)}
          </div>
          <p id="mbHelp" className="tm-muted" style={{ margin: "8px 0 12px" }}>{INVITE_ROLES[0][2]}</p>
          <div className="tm-row" style={{ margin: 0 }}>
            <button id="mbAdd" className="tm-btn tm-btn--p" type="button">Add colleague</button>
            <button id="mbDone" className="tm-btn" type="button">{added.length ? "Finish" : "Skip for now"}</button>
          </div>
          <div id="tmErr" className="tm-err"></div>
        </div>
      </div>
    </>
  );
}

export function TeamTabs({ tabs, tab }: { tabs: [string, string][]; tab: string }) {
  return <>{tabs.map((t) => <button key={t[0]} type="button" className={"tm-tab" + (tab === t[0] ? " is-on" : "")} data-tab={t[0]}>{t[1]}</button>)}</>;
}

type Member = { username: string; role?: string };
function MemberOptions({ members, sel, withNone }: { members: Member[]; sel?: string | null; withNone?: boolean }) {
  return (
    <>
      {withNone ? <option value="">Unassigned</option> : null}
      {members.map((m, i) => <option key={i} value={str(m.username)}>{str(m.username)}</option>)}
    </>
  );
}
/** the option a <select> of MemberOptions starts on, when one is marked (otherwise the browser takes the first) */
function memberValue(members: Member[], sel: string | null | undefined) {
  return members.some((m) => m.username === sel) ? str(sel) : undefined;
}

type Item = { tender_key: string; title?: string; contracting_authority?: string; source?: string; added_by?: string; submission_deadline?: string;
  stage?: string; assignee?: string; comment_count?: number };
export interface PipelineView { hidden?: boolean; items: Item[]; members: Member[]; me?: string; open: Record<string, boolean>;
  canShare?: boolean; canUpdate?: boolean; canRemoveAny?: boolean }

export function TeamPipeline(v: PipelineView) {
  if (v.hidden) return <div className="tm-empty"><b>The team pipeline is not shared with your role</b>Ask the team owner or an admin if you need to see it.</div>;
  return (
    <>
      {v.canShare ? <>
        <div className="tm-row">
          <select id="tmMine" className="tm-sel" style={{ flex: "1 1 260px" }}><option value="">Share a tender from my pipeline…</option></select>
          <button id="tmShare" className="tm-btn tm-btn--p" type="button">Share with team</button>
        </div>
        <div id="tmErr" className="tm-err"></div>
      </> : null}
      {!v.items.length
        ? <div className="tm-empty"><b>No tenders shared yet</b>Track a tender in your own Pipeline, then pick it in the box above and press “Share with team”. Your colleagues will see it here.</div>
        : (
          <table className="tm-tbl">
            <thead><tr><th>Tender</th><th>Deadline</th><th>Stage</th><th>Owner</th><th></th></tr></thead>
            <tbody>{v.items.map((it, i) => {
              const k = str(it.tender_key);
              const stage = STAGES.includes(it.stage as string) ? it.stage : undefined;
              return [
                <tr key={"r" + i}>
                  <td><b>{str(it.title || it.tender_key)}</b><div className="tm-muted">{`${str(it.contracting_authority || "")}${it.source ? " · " + it.source : ""} · shared by ${str(it.added_by)}`}</div></td>
                  <td>{timeText(it.submission_deadline) || "—"}{deadlinePassed(it) ? <div className="tm-late">Deadline passed</div> : null}</td>
                  <td><select className="tm-sel" data-stage={k} disabled={!v.canUpdate} defaultValue={stage}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select></td>
                  <td><select className="tm-sel" data-assign={k} disabled={!v.canUpdate} defaultValue={memberValue(v.members, it.assignee)}><MemberOptions members={v.members} sel={it.assignee} withNone /></select></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="tm-btn" type="button" data-cm={k}>{`Comments (${it.comment_count || 0})`}</button>
                    {(v.canRemoveAny || (it.added_by === v.me && v.canShare)) ? <>{" "}<button className="tm-btn" type="button" data-rm={k} title="Remove from team">✕</button></> : null}
                  </td>
                </tr>,
                v.open[it.tender_key] ? <tr key={"c" + i}><td colSpan={5}><div className="tm-cm" data-cmbox={k}><span className="tm-muted">Loading…</span></div></td></tr> : null,
              ];
            })}</tbody>
          </table>
        )}
    </>
  );
}

type Comment = { username?: string; created_at?: string; body?: string };
export function TeamComments({ comments, canComment }: { comments: Comment[]; canComment?: boolean }) {
  return (
    <>
      {comments.length ? comments.map((c, i) => (
        <p key={i}><b>{str(c.username)}</b> <span className="tm-muted">{timeText(c.created_at)}</span><br />{str(c.body)}</p>
      )) : <p className="tm-muted">No comments yet.</p>}
      {canComment ? (
        <div className="tm-row" style={{ margin: "6px 0 0" }}>
          <input className="tm-in" maxLength={1000} placeholder="Add a comment" data-cmin="" />
          <button className="tm-btn tm-btn--p" type="button" data-cmgo="">Post</button>
        </div>
      ) : null}
    </>
  );
}

type Task = { id: number | string; title?: string; assignee?: string; due?: string; done?: boolean; tender_key?: string; rfq_id?: number | string };
export function TeamTasks({ tasks, items, members, me, canManage }: { tasks: Task[]; items: Item[]; members: Member[]; me?: string; canManage?: boolean }) {
  return (
    <>
      {canManage ? <>
        <div className="tm-row tm-row--one">
          <input id="tkTitle" className="tm-in" maxLength={200} placeholder="New task, e.g. Draft the method statement" />
          <select id="tkWho" className="tm-sel" defaultValue={memberValue(members, me)}><MemberOptions members={members} sel={me} withNone /></select>
          <input id="tkDue" className="tm-in" type="date" style={{ flex: "0 0 150px" }} />
          <select id="tkFor" className="tm-sel">
            <option value="">No tender</option>
            {items.map((i, n) => <option key={n} value={str(i.tender_key)}>{(i.title || i.tender_key).slice(0, 50)}</option>)}
          </select>
          <button id="tkAdd" className="tm-btn tm-btn--p" type="button">Add task</button>
        </div>
        <div id="tmErr" className="tm-err"></div>
      </> : null}
      {!tasks.length
        ? <div className="tm-empty"><b>No tasks yet</b>Type what needs doing above, choose who does it and a due date, then press “Add task”.</div>
        : (
          <table className="tm-tbl">
            <thead><tr><th></th><th>Task</th><th>Assigned to</th><th>Due</th><th></th></tr></thead>
            <tbody>{overdueFirst(tasks).map((t) => {
              const tender = items.filter((i) => i.tender_key === t.tender_key)[0];
              const late = overdue(t);
              return (
                <tr key={str(t.id)}>
                  <td><input type="checkbox" data-done={str(t.id)} defaultChecked={!!t.done} disabled={!canManage} aria-label="Done" /></td>
                  <td style={t.done ? { textDecoration: "line-through", color: "#64748b" } : undefined}>{str(t.title)}{tender ? <div className="tm-muted">{str(tender.title)}</div> : null}{t.rfq_id ? <div><button type="button" className="tm-btn tm-btn--link" data-tkrfq={str(t.rfq_id)}>Open the quote request</button></div> : null}</td>
                  <td>{str(t.assignee || "—")}</td>
                  <td>{dueText(t.due)}{late ? <div className="tm-late">{late.text}</div> : null}</td>
                  <td>{canManage ? <button className="tm-btn" type="button" data-tkrm={str(t.id)}>✕</button> : null}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
    </>
  );
}

export function TeamMembers({ members, me, isAdmin, owner }: { members: Member[]; me?: string; isAdmin?: boolean; owner?: boolean }) {
  const rows = members.map((m, n) => {
    const self = m.username === me;
    return (
      <div key={n} className="tm-mem">
        <span className="tm-av" aria-hidden="true">{initials(m.username)}</span>
        <div className="tm-mem__who"><b>{String(m.username).split("@")[0]}{self ? <>{" "}<span style={{ display: "inline", fontWeight: 400 }}>(You)</span></> : null}</b><span>{str(m.username)}</span></div>
        {isAdmin && m.role !== "owner" && !self
          ? <select className="tm-sel" data-role={str(m.username)} aria-label={`Role for ${str(m.username)}`} defaultValue={ROLES.includes(m.role as string) && m.role !== "owner" ? m.role : undefined}>
              {ROLES.filter((r) => r !== "owner").map((r) => <option key={r} value={r}>{cap(r)}</option>)}
            </select>
          : <span className="tm-badge">{str(m.role)}</span>}
        {m.role !== "owner" && (isAdmin || self) ? <button className="tm-btn" type="button" data-kick={str(m.username)}>{self ? "Leave" : "Remove"}</button> : null}
      </div>
    );
  });
  return (
    <div className="tm-two">
      {isAdmin ? (
        <div className="tm-pane">
          <div className="tm-pane__h">Add a colleague</div>
          <p className="tm-muted" style={{ margin: 0 }}>Type their TenderFlow sign-in email, then choose what they can do.</p>
          <div className="tm-seg" role="radiogroup" aria-label="What can they do?">
            {["member", "viewer", "admin"].map((r, i) => <button key={r} type="button" role="radio" aria-checked={i === 0 ? "true" : "false"} className={i === 0 ? "is-on" : ""} data-r={r}>{cap(r)}</button>)}
          </div>
          <p id="mbHelp" className="tm-muted" style={{ margin: 0 }}>{ROLE_HELP.member}</p>
          <input id="mbEmail" className="tm-in" type="email" placeholder="name@company.com" autoComplete="off" aria-label="Their sign-in email" style={{ flex: "none" }} />
          <button id="mbAdd" className="tm-btn tm-btn--p" type="button" style={{ justifyContent: "center" }}>Add to team</button>
          <div id="tmErr" className="tm-err"></div>
          <div className="tm-muted">They need a TenderFlow account first.</div>
        </div>
      ) : (
        <div className="tm-pane"><div className="tm-pane__h">Add a colleague</div><p className="tm-muted" style={{ margin: 0 }}>Only the team owner and admins can add people. Ask one of them if someone needs access.</p></div>
      )}
      <div className="tm-pane">
        <div className="tm-pane__h">Team members <span className="tm-pill">{`${members.length}${members.length === 1 ? " member" : " members"}`}</span></div>
        <div className="tm-mems">{rows}</div>
        <div className="tm-info"><b>Role summary</b>{ROLES.map((r) => <div key={r}><b style={{ display: "inline", color: "inherit", textTransform: "capitalize" }}>{r + ":"}</b>{` ${ROLE_HELP[r]}`}</div>)}</div>
        {owner ? <button id="mbDel" className="tm-btn" type="button" style={{ color: "#b91c1c", alignSelf: "flex-start" }}>Delete this team</button> : null}
      </div>
    </div>
  );
}

// ── The panel's frame, the confirm box, the loading / error line and the Integrations page (team.js frameHtml, askHtml,
// noteHtml, integrationsHtml) ──

const svg = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const ICON = {
  copy: <svg {...svg}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>,
  check: <svg {...svg}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  download: <svg {...svg}><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></svg>,
  calAdd: <svg {...svg}><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4.5M9.75 15.25h4.5" /></svg>,
  users: <svg {...svg}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2" /></svg>,
  refresh: <svg {...svg}><path d="M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4" /></svg>,
};

/** The Team / Integrations panel around its tabs and body, which team.js fills (so React leaves their insides alone) */
export function TeamFrame({ title, sub, page }: { title: string; sub: string; page: boolean }) {
  return (
    <div className="tm-box" role={page ? "region" : "dialog"} aria-modal={page ? undefined : "true"} aria-label={str(title)}>
      <div className="tm-head">
        <span className="tm-hicon">{title === "Integrations" ? ICON.calAdd : ICON.users}</span>
        <div className="tm-htext"><h2>{str(title)}</h2><small>{str(sub)}</small></div>
        <span className="tm-saved" role="status" aria-live="polite" ref={keepOut}></span>
        <button className="tm-x" type="button" aria-label="Close">×</button>
      </div>
      <div className="tm-tabs" hidden ref={keepOut}></div>
      <div className="tm-body" ref={keepOut}></div>
      <div className="tm-foot"><button className="tm-btn" type="button" data-close="">Close</button></div>
    </div>
  );
}

/** The in-panel confirm() (with okLabel) or alert() */
export function TeamAsk({ title, message, okLabel, danger }: { title: string; message: string; okLabel: string; danger: boolean }) {
  return (
    <div className="tm-dlg__box" role="alertdialog" aria-modal="true" aria-label={str(title)}>
      <h3>{str(title)}</h3><p>{str(message)}</p>
      <div className="tm-row" style={{ justifyContent: "flex-end", margin: 0 }}>
        <button type="button" className="tm-btn" data-no="">{okLabel ? "Cancel" : "OK"}</button>
        {okLabel ? <button type="button" className={"tm-btn tm-btn--p" + (danger ? " tm-btn--danger" : "")} data-yes="">{str(okLabel)}</button> : null}
      </div>
    </div>
  );
}

export function TeamNote({ kind, text }: { kind: string; text: string }) {
  return <p className={kind === "error" ? "tm-err" : "tm-muted"}>{str(text)}</p>;
}

type Integrations = { cal: string; webcal: string; google: string; hook: string; menu: boolean; copied: boolean; copyNote: string; msg: { text: string; bad: boolean } | null };
/** The Integrations page: drawn afresh when the page opens (a new nonce); the same nonce redraws only what changed, so the
 *  webhook address being typed stays */
export function TeamIntegrations({ v }: { v: Integrations }) {
  return (
    <>
      <div className="tm-card">
        <h3>Calendar: tender deadlines</h3>
        <p className="tm-muted">Every tender in your pipeline with a deadline, as calendar events. Subscribe once in Google Calendar, Outlook or Apple Calendar (add by URL) and it stays up to date.</p>
        {v.cal ? (
          <>
            <div className="tm-linkbox">
              <code id="icUrl">{v.cal}</code>
              <button id="icCopy" className="tm-ibtn" type="button" title="Copy link" aria-label="Copy link">{v.copied ? ICON.check : ICON.copy}</button>
              <a className="tm-ibtn" href="/api/calendar/deadlines.ics" download="" title="Download .ics file (one-off)" aria-label="Download .ics file">{ICON.download}</a>
              <div className="tm-menuwrap">
                <button id="icAdd" className="tm-ibtn tm-ibtn--p" type="button" title="Add to calendar" aria-label="Add to calendar" aria-haspopup="true" aria-expanded={v.menu ? "true" : "false"}>{ICON.calAdd}</button>
                <div id="icMenu" className="tm-menu" hidden={!v.menu}>
                  <a href={v.google} target="_blank" rel="noopener">Google Calendar</a>
                  <a href={v.webcal}>Outlook or Apple Calendar</a>
                </div>
              </div>
            </div>
            <div id="icCopied" className="tm-ok" style={{ minHeight: "20px" }}>{str(v.copyNote)}</div>
            <div className="tm-row" style={{ margin: 0 }}><button id="icMake" className="tm-btn tm-btn--link" type="button">{ICON.refresh}{" Create a new link"}</button></div>
          </>
        ) : (
          <div className="tm-row">
            <button id="icMake" className="tm-btn tm-btn--p" type="button">Create subscription link</button>
            <a className="tm-btn" href="/api/calendar/deadlines.ics" download="">{ICON.download}{" Download .ics once"}</a>
          </div>
        )}
        <div className="tm-muted">Anyone with the link can see these tender titles and deadlines, so keep it private. Creating a new link stops the old one working.</div>
      </div>
      <div className="tm-card">
        <h3>Export</h3>
        <p className="tm-muted">Your pipeline as a spreadsheet, or laid out for a CRM import.</p>
        <div className="tm-row">
          <a className="tm-btn" href="/api/export/pipeline.csv">Pipeline (CSV)</a><a className="tm-btn" href="/api/export/pipeline.csv?crm=hubspot">For HubSpot</a>
          <a className="tm-btn" href="/api/export/pipeline.csv?crm=salesforce">For Salesforce</a><a className="tm-btn" href="/api/export/pipeline.csv?crm=pipedrive">For Pipedrive</a>
          <a className="tm-btn" href="/api/export/team.csv">Team pipeline (CSV)</a>
        </div>
      </div>
      <div className="tm-card">
        <h3>CRM webhook</h3>
        <p className="tm-muted">Send your pipeline to any tool that accepts a webhook (Zapier, Make, n8n, or your CRM's own). We POST JSON to the address below when you press Send. https addresses only.</p>
        <div className="tm-row"><input id="icHook" className="tm-in" type="url" placeholder="https://hooks.example.com/…" defaultValue={str(v.hook)} /><button id="icSave" className="tm-btn" type="button">Save</button></div>
        <div className="tm-row"><button id="icTest" className="tm-btn" type="button">Send a test</button><button id="icSend" className="tm-btn tm-btn--p" type="button">Send my pipeline</button></div>
        <div id="icMsg" className={v.msg ? (v.msg.bad ? "tm-err" : "tm-ok") : "tm-muted"}>{v.msg ? str(v.msg.text) : ""}</div>
      </div>
    </>
  );
}
