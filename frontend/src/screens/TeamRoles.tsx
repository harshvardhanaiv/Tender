// Team roles tabs (team-roles.js): Roles, Members (with roles on) and Activity. Each part draws exactly the markup of
// the matching pure view in web/team-roles.js (rolesHtml, membersRolesHtml, activityHtml); team-roles.js still loads
// the data, keeps the picked role, tab and unsaved ticks, opens the dialogs and adds its listeners after each draw.
import { Fragment } from "react";
import { keepOut } from "./foreign";
import { initials, timeText } from "./Team";

/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v));
const plural = (n: number, one: string, many: string) => `${n}${n === 1 ? one : many}`;

interface Role { id: number; name: string; description?: string; locked?: boolean; hidden?: boolean; system_key?: string | null; permissions: string[]; people: number }
interface Member { username: string; role_id?: number; role_name?: string; system_key?: string | null; custom?: boolean; credits_month?: number }
interface Perm { key: string; label: string; group: string; credits?: boolean }

/** The roles a person can be given (team-roles.js roleOptions); hidden roles only when they are the one picked */
function choosable(roles: Role[], sel: number | null | undefined) {
  return roles.filter((r) => !r.locked && (!r.hidden || r.id === sel));
}
function RoleOptions({ roles, sel }: { roles: Role[]; sel?: number | null }) {
  return <>{choosable(roles, sel).map((r) => <option key={r.id} value={str(r.id)}>{str(r.name)}</option>)}</>;
}
/** A select's default only when one of its options has that value, as `selected` on an option did */
const pick = (roles: Role[], sel: number | null | undefined) => (choosable(roles, sel).some((r) => r.id === sel) ? str(sel) : undefined);

function Who({ m, me, inline }: { m: Member; me?: string; inline?: boolean }) {
  const self = m.username === me;
  return <b>{String(m.username).split("@")[0]}{self ? <>{" "}<span style={inline ? { display: "inline", fontWeight: 400 } : { fontWeight: 400 }}>(You)</span></> : null}</b>;
}
const Custom = ({ on }: { on?: boolean }) => (on ? <span className="tr-tag tr-tag--custom" title="Has their own permission changes">Custom</span> : null);

// ── Roles tab ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface RolesView {
  roles: Role[]; sel?: number | null; tab: string; canRoles?: boolean; canAssign?: boolean; members: Member[]; me?: string;
  myRoleId?: number | null; isOwner?: boolean; catalogue: Perm[]; groups: string[]; perms: string[]; draft: string[];
}

function PeoplePane({ role, v }: { role: Role; v: RolesView }) {
  const people = v.members.filter((m) => m.role_id === role.id);
  const others = v.members.filter((m) => m.role_id !== role.id && m.system_key !== "owner" && m.username !== v.me);
  return (
    <>
      {people.length ? people.map((m, n) => {
        const self = m.username === v.me, locked = m.system_key === "owner";
        return (
          <div key={n} className="tr-pp">
            <span className="tm-av" aria-hidden="true">{initials(m.username)}</span>
            <div className="tm-mem__who"><Who m={m} me={v.me} /><span>{str(m.username)}</span></div>
            <Custom on={m.custom} />
            {v.canAssign && !self && !locked
              ? <select className="tm-sel" data-move={str(m.username)} aria-label={`Move ${str(m.username)} to role`}>
                  <option value="">Move to role…</option><RoleOptions roles={v.roles.filter((r) => r.id !== role.id)} />
                </select>
              : null}
          </div>
        );
      }) : <p className="tm-muted">Nobody has this role yet.</p>}
      {v.canAssign && !role.locked && others.length ? <>
        <div className="tm-row" style={{ margin: "14px 0 0" }}>
          <select id="trAddWho" className="tm-sel" style={{ flex: "1 1 240px" }}>
            <option value="">Add people to this role…</option>
            {others.map((m, n) => <option key={n} value={str(m.username)}>{`${str(m.username)} (now ${str(m.role_name)})`}</option>)}
          </select>
          <button type="button" id="trAddGo" className="tm-btn tm-btn--p">Add to role</button>
        </div>
        <div id="trErr" className="tm-err"></div>
        <p className="tm-muted" style={{ margin: "4px 0 0" }}>To bring in someone new, invite them from Members.</p>
      </> : <div id="trErr" className="tm-err"></div>}
    </>
  );
}

function PermsPane({ role, v, editable, mine }: { role: Role; v: RolesView; editable: boolean; mine: boolean }) {
  const on = new Set(v.draft), mineSet = new Set(v.perms);
  return (
    <>
      {role.locked ? <p className="tm-muted">The Owner role is locked: the owner always has every permission.</p>
        : mine ? <p className="tm-muted">This is your own role, so you can't change it. Ask the owner.</p>
        : !editable ? <p className="tm-muted">You can see this role's permissions; only people allowed to manage roles can change them.</p> : null}
      {v.groups.map((g, n) => {
        const items = v.catalogue.filter((c) => c.group === g);
        return (
          <div key={n} className="tr-grp">
            <div className="tr-grp__h"><span>{str(g)}</span>{editable ? <label><input type="checkbox" data-grp={str(g)} defaultChecked={items.every((c) => on.has(c.key))} /> Select all</label> : null}</div>
            {items.map((c, i) => (
              <label key={i} className="tr-perm">
                <input type="checkbox" data-perm={str(c.key)} defaultChecked={on.has(c.key)} disabled={!editable || (!v.isOwner && !mineSet.has(c.key) && !on.has(c.key))} />
                <span>{str(c.label)}</span>{c.credits ? <em className="tr-cr" style={{ fontStyle: "normal" }}>uses credits</em> : null}
              </label>
            ))}
          </div>
        );
      })}
      {editable ? <>
        <div className="tr-save"><span id="trChanges" className="tm-muted"></span><button type="button" id="trReset" className="tm-btn">Undo changes</button><button type="button" id="trSave" className="tm-btn tm-btn--p">Save permissions</button></div>
        <div id="trErr" className="tm-err"></div>
      </> : null}
    </>
  );
}

function RoleMain({ role, v }: { role: Role; v: RolesView }) {
  const mine = role.id === v.myRoleId && !v.isOwner;
  return (
    <>
      <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 0 }}><h3>{str(role.name)}</h3><div className="tr-desc">{str(role.description || (role.locked ? "Always has every permission." : ""))}</div></div>
        {v.canRoles && !role.locked ? <>
          <button type="button" className="tm-btn" id="trEdit">Rename</button>
          <button type="button" className="tm-btn" id="trHide">{role.hidden ? "Show" : "Hide"}</button>
          {!role.system_key ? <button type="button" className="tm-btn" id="trDel" style={{ color: "#b91c1c" }}>Delete</button> : null}
        </> : null}
      </div>
      <div className="tr-sub">
        <button type="button" data-sub="people" className={v.tab === "people" ? "is-on" : ""}>{`People (${role.people})`}</button>
        <button type="button" data-sub="perms" className={v.tab === "perms" ? "is-on" : ""}>{`Permissions (${role.locked ? "all" : role.permissions.length})`}</button>
      </div>
      {v.tab === "perms" ? <PermsPane role={role} v={v} editable={!!v.canRoles && !role.locked && !mine} mine={mine} /> : <PeoplePane role={role} v={v} />}
    </>
  );
}

export function TeamRoles(v: RolesView) {
  const role = v.roles.filter((r) => r.id === v.sel)[0];
  return (
    <div className="tr-wrap">
      <div>
        <div className="tr-list">{v.roles.map((r) => (
          <button key={r.id} type="button" className={"tr-role" + (r.id === v.sel ? " is-on" : "")} data-role={str(r.id)}>
            <span className="tr-role__t"><b>{str(r.name)}</b>
              <small>{`${r.locked ? "All permissions" : plural(r.permissions.length, " permission", " permissions")} · ${plural(r.people, " person", " people")}`}</small></span>
            {r.locked ? <span className="tr-tag tr-tag--lock">Locked</span> : r.hidden ? <span className="tr-tag">Hidden</span> : null}
          </button>
        ))}</div>
        {v.canRoles ? <button type="button" id="trNew" className="tm-btn tm-btn--p" style={{ width: "100%", justifyContent: "center", marginTop: "10px" }}>+ New role</button> : null}
        <p className="tm-muted" style={{ margin: "10px 2px 0" }}>{v.canRoles ? "Tick what each role can do. People get their role's permissions; you can also change single permissions for one person in Members." : "Only people allowed to manage roles can change them."}</p>
      </div>
      <div className="tr-main">{role ? <RoleMain role={role} v={v} /> : <p className="tm-muted">No roles yet.</p>}</div>
    </div>
  );
}

// ── Members tab (roles on) ──────────────────────────────────────────────────────────────────────────────────────
interface Invite { id: number | string; email?: string; role?: string; expired?: boolean; expires_at?: string }
export interface RoleMembersView { members: Member[]; me?: string; roles: Role[]; invites: Invite[]; canAdd?: boolean; canAssign?: boolean; roleName?: string; isOwner?: boolean }

export function TeamRoleMembers(v: RoleMembersView) {
  const memberRole = (v.roles.filter((r) => r.system_key === "member")[0] || ({} as Role)).id;
  return (
    <div className="tm-two">
      {v.canAdd ? (
        <div className="tm-pane">
          <div className="tm-pane__h">Invite people</div>
          <p className="tm-muted" style={{ margin: 0 }}>They get an email. Someone without a TenderFlow account can sign up with that email and join.</p>
          <input id="mbEmail" className="tm-in" type="email" placeholder="name@company.com" autoComplete="off" aria-label="Their email" style={{ flex: "none" }} />
          <select id="mbRole" className="tm-sel" aria-label="Role" defaultValue={pick(v.roles, memberRole)}><RoleOptions roles={v.roles} sel={memberRole} /></select>
          <button id="mbInvite" className="tm-btn tm-btn--p" type="button" style={{ justifyContent: "center" }}>Send invitation</button>
          <div id="tmErr" className="tm-err"></div>
          {v.invites.length ? <>
            <div className="tm-pane__h" style={{ marginTop: "6px" }}>Waiting to join <span className="tm-pill">{v.invites.length}</span></div>
            {v.invites.map((i, n) => (
              <div key={n} className="tr-pp">
                <div className="tm-mem__who"><b style={{ fontSize: "14px" }}>{str(i.email)}</b><span>{str(i.role) + (i.expired ? " · expired" : " · expires " + String(i.expires_at).slice(0, 10))}</span></div>
                <button type="button" className="tm-btn" data-resend={str(i.id)}>Resend</button><button type="button" className="tm-btn" data-cancel={str(i.id)}>Cancel</button>
              </div>
            ))}
          </> : null}
        </div>
      ) : (
        <div className="tm-pane"><div className="tm-pane__h">Invite people</div><p className="tm-muted" style={{ margin: 0 }}>Your role doesn't allow inviting people. Ask the team owner or an admin.</p></div>
      )}
      <div className="tm-pane">
        <div className="tm-pane__h">Team members <span className="tm-pill">{v.members.length}</span></div>
        <div className="tm-mems">{v.members.map((m, n) => {
          const self = m.username === v.me, owner = m.system_key === "owner";
          return (
            <div key={n} className="tm-mem tr-memx">
              <span className="tm-av" aria-hidden="true">{initials(m.username)}</span>
              <div className="tm-mem__who"><Who m={m} me={v.me} inline /><span>{`${str(m.username)} · ${m.credits_month || 0} credits this month`}</span></div>
              <div className="tr-mem-ctl">
                <Custom on={m.custom} />
                {v.canAssign && !self && !owner
                  ? <select className="tm-sel" data-mrole={str(m.username)} aria-label={`Role for ${str(m.username)}`} defaultValue={pick(v.roles, m.role_id)}><RoleOptions roles={v.roles} sel={m.role_id} /></select>
                  : <span className="tm-badge" style={{ textTransform: "none" }}>{str(m.role_name)}</span>}
                {(v.canAssign && !owner) || self ? <button className="tm-btn" type="button" data-mperm={str(m.username)}>Permissions</button> : null}
                {!owner && (v.canAdd || self) ? <button className="tm-btn" type="button" data-kick={str(m.username)}>{self ? "Leave" : "Remove"}</button> : null}
              </div>
            </div>
          );
        })}</div>
        <div className="tm-info"><b>{"Your role: " + str(v.roleName)}</b>Roles decide what each person can do; open Roles to change them. "Custom" means the person has their own changes on top of their role.</div>
        {v.isOwner ? <button id="mbDel" className="tm-btn" type="button" style={{ color: "#b91c1c", alignSelf: "flex-start" }}>Delete this team</button> : null}
      </div>
    </div>
  );
}

// ── Activity tab ────────────────────────────────────────────────────────────────────────────────────────────────
const ACTION: Record<string, string> = {
  "team.created": "created the team", "member.added": "added", "member.removed": "removed", "member.left": "left the team",
  "member.role": "changed the role of", "member.permissions": "changed the permissions of", "role.created": "created the role",
  "role.changed": "changed the role", "role.deleted": "deleted the role", "invite.sent": "invited", "invite.resent": "resent the invitation to",
  "invite.cancelled": "cancelled the invitation to", "invite.accepted": "joined the team", "invite.declined": "declined the invitation",
  "supplier.added": "added the supplier", "supplier.deleted": "deleted the supplier", "supplier.status": "changed the status of",
  "supplier.do_not_contact": "changed \"do not contact\" for", "supplier.doc_added": "added a document for", "supplier.doc_renewed": "renewed a document for",
  "supplier.doc_removed": "removed a document from", "supplier.rated": "rated", "supplier.rating_removed": "removed a rating of",
  "supplier.ai_called": "used the AI agent to call", "suppliers.imported": "imported", "suppliers.emailed": "emailed",
  "rfq.created": "created the quote request", "rfq.sent": "sent the quote request", "rfq.deleted": "deleted the quote request",
  "rfq.closed": "closed the quote request", "rfq.open": "reopened the quote request",
  "rfq.auto_remind": "changed the automatic reminder for", "rfq.auto_reminded": "sent the automatic reminder for",
  "rfq.chosen": "chose a quote for", "rfq.unchosen": "took back the chosen quote for", "rfq.used_in_bid": "used the chosen quote in the bid for",
};
interface Act { at?: string; actor?: string; action: string; target?: string; detail?: string }
// the same words as team-roles.js (actionText, actTarget, actDetail)
const actionText = (a: string) => ACTION[a] || str(a).replace(/[._]/g, " ");
const actTarget = (a: Act) => (/^supplier\./.test(a.action) && /^\d+$/.test(str(a.target)) ? "a supplier" : str(a.target));
const ADDED: Record<string, string> = { manual: "Added by hand", intel: "From Supplier intelligence", import: "From a CSV file", csv: "From a CSV file", intelligence: "From Supplier intelligence" };
function actDetail(a: Act): string {
  const d = str(a.detail);
  if (a.action === "supplier.added") return ADDED[d] || d;
  if (a.action === "supplier.do_not_contact") return d === "on" ? "Do not contact: on" : "Do not contact: off";
  return d;
}
export interface ActivityView { members: Member[]; actUser?: string; activity: Act[] }

export function TeamActivity({ members, actUser, activity }: ActivityView) {
  const picked = members.some((m) => m.username === actUser) ? actUser : undefined;
  return (
    <>
      <div className="tm-row">
        <select id="actWho" className="tm-sel" defaultValue={picked}>
          <option value="">Everyone</option>
          {members.map((m, n) => <option key={n} value={str(m.username)}>{str(m.username)}</option>)}
        </select>
      </div>
      {activity.length ? (
        <table className="tm-tbl tr-act">
          <thead><tr><th>When (UTC)</th><th>What happened</th></tr></thead>
          <tbody>{activity.map((a, n) => {
            const self = /^(invite\.accepted|member\.left|team\.created|invite\.declined)$/.test(a.action);
            return (
              <tr key={n}>
                <td className="tm-muted" style={{ whiteSpace: "nowrap" }}>{timeText(a.at)}</td>
                <td><b>{str(a.actor)}</b>{" " + actionText(a.action)}{self ? null : <>{" "}<b>{actTarget(a)}</b></>}{a.detail ? <div className="tm-muted">{actDetail(a)}</div> : null}</td>
              </tr>
            );
          })}</tbody>
        </table>
      ) : <div className="tm-empty"><b>Nothing yet</b>Changes to roles, permissions, people and invitations are listed here.</div>}
    </>
  );
}

/** The bar that says an invitation is waiting (team-roles.js inviteBarHtml) */
export function TeamInviteBar() {
  return (
    <>
      <span>You have an invitation to join a team.</span>
      <button type="button" style={{ border: 0, borderRadius: "8px", padding: "8px 14px", font: "inherit", fontWeight: 700, cursor: "pointer" }}>Open Team</button>
      <button type="button" aria-label="Close" style={{ border: 0, background: "none", color: "#fff", fontSize: "20px", cursor: "pointer" }}>×</button>
    </>
  );
}

type PermItem = { key: string; label: string; credits: boolean; has: string; editable: boolean; st: string; fromRole: boolean; canAllow: boolean; allowed: boolean };
type Field = { t: string; label?: string; key?: string; max?: number; placeholder?: string; value?: string; text?: string; options?: { value: string; text: string; selected?: boolean }[];
  sum?: string; groups?: { name: string; items: PermItem[] }[] };

/** One person's permissions in the form dialog (team-roles.js permsFieldHtml): Use role / Allow / Remove per permission */
function PermsField({ f }: { f: Field }) {
  return (
    <>
      <p className="tm-muted" style={{ margin: "0 0 10px" }} data-sum="">{str(f.sum)}</p>
      {(f.groups || []).map((g, i) => (
        <div key={i} className="tr-grp">
          <div className="tr-grp__h"><span>{str(g.name)}</span></div>
          {g.items.map((c) => (
            <div key={c.key} className="tr-perm">
              <span>{str(c.label)}{c.credits ? <>{" "}<em className="tr-cr" style={{ fontStyle: "normal" }}>uses credits</em></> : null}</span>
              <span className="tr-has">{str(c.has)}</span>
              {c.editable ? (
                <span className="tr-tri" data-k={str(c.key)}>
                  <button type="button" data-v="role" className={c.st === "role" ? "is-on" : ""}>Use role</button>
                  {c.fromRole ? null : <button type="button" data-v="grant" className={c.st === "grant" ? "is-on" : ""} disabled={!c.canAllow} title={c.canAllow ? undefined : "You don't have this permission yourself"}>Allow</button>}
                  {c.fromRole ? <button type="button" data-v="deny" className={"is-deny" + (c.st === "deny" ? " is-on" : "")}>Remove</button> : null}
                </span>
              ) : <span className="tr-has">{c.allowed ? "✓ Allowed" : "Not allowed"}</span>}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
/** A small form dialog in the Team panel (team-roles.js formHtml): name and description, or the role people move to.
 *  The boxes are the reader's; the old code reads them and writes the error line. */
export function TeamForm({ title, fields, okLabel, boxClass }: { title: string; fields: Field[]; okLabel: string; boxClass?: string }) {
  const field = (f: Field, i: number) => {
    if (f.t === "p") return <p key={i}>{str(f.text)}</p>;
    if (f.t === "perms") return <PermsField key={i} f={f} />;
    const data = { ["data-" + f.key]: "" };
    const ctl = f.t === "select" ? (
      <select className="tm-sel" {...data} style={f.label ? { width: "100%", marginTop: "6px" } : { width: "100%" }}
        defaultValue={(f.options || []).find((o) => o.selected)?.value}>
        {(f.options || []).map((o, n) => <option key={n} value={str(o.value)}>{str(o.text)}</option>)}
      </select>
    ) : (
      <input className="tm-in" {...data} maxLength={f.max} style={{ width: "100%", marginTop: "6px" }} placeholder={f.placeholder || undefined} defaultValue={f.value ?? undefined} />
    );
    return f.label ? <label key={i} style={{ display: "block", fontWeight: 600, fontSize: "14px", margin: "0 0 6px" }}>{str(f.label)}{ctl}</label> : <Fragment key={i}>{ctl}</Fragment>;
  };
  return (
    <div className={"tm-dlg__box" + (boxClass ? " " + boxClass : "")} role="dialog" aria-modal="true" aria-label={str(title)}>
      <h3>{str(title)}</h3>
      {fields.map(field)}
      <div className="tm-err" data-err="" ref={keepOut}></div>
      <div className="tm-row" style={{ justifyContent: "flex-end", margin: "10px 0 0" }}>
        <button type="button" className="tm-btn" data-no="">Cancel</button>
        <button type="button" className="tm-btn tm-btn--p" data-yes="">{str(okLabel)}</button>
      </div>
    </div>
  );
}
