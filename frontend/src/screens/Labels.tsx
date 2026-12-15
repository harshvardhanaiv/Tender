// Small parts of finished screens that the old code still drew itself (Phase 3 step 10): the My Profile Save button's
// label, the turning icon of the GPS buttons and Sync more awards, the Supplier intelligence expand icon, and the admin
// user table. Each draws exactly the markup of its old view: profileSaveLabelHtml(), busyIconHtml(), expandIconHtml() and
// adminUsersHtml() in web/js/app/40-profile-settings.js. The old code keeps the buttons' states,
// classes and clicks.

const s = (v: unknown) => (v == null ? "" : String(v));
const SVG = { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export function ProfileSaveLabel({ kind }: { kind: string }) {
  if (kind === "saving") {
    return (
      <><svg className="spin-icon" {...SVG} strokeWidth="2.5"><circle cx="12" cy="12" r="10" strokeOpacity="0.25" stroke="currentColor" strokeWidth="3"></circle>
        <path d="M12 2 a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3"></path></svg>{" Saving..."}</>
    );
  }
  if (kind === "saved") return <><svg {...SVG} strokeWidth="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>{" Profile Saved"}</>;
  return (
    <><svg {...SVG} strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>{" Save changes"}</>
  );
}

export function BusyIcon({ busy, rest }: { busy: boolean; rest?: string }) {
  return busy ? <span style={{ display: "inline-block", animation: "spin 1s linear infinite" }}>⏳</span> : <>{s(rest)}</>;
}

export function ExpandIcon({ expanded }: { expanded: boolean }) {
  const paths = expanded ? ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M10 14l-7 7"] : ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"];
  return <svg {...SVG} strokeWidth="2.2">{paths.map((d) => <path key={d} d={d}></path>)}</svg>;
}

type AdminRow = { name: string; email: string; plan: string; balance: unknown; username: string; role: string; self: boolean };
/** The rows; the role box starts on the person's role (a fresh draw each time the list is loaded or searched) */
export function AdminUsers({ rows }: { rows: AdminRow[] }) {
  if (!rows.length) return <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: "20px" }}>No users found</td></tr>;
  return (
    <>
      {rows.map((r, i) => (
        <tr key={i}>
          <td><strong>{s(r.name)}</strong></td>
          <td>{s(r.email)}</td>
          <td><span className="plan-badge">{s(r.plan)}</span></td>
          <td>{s(r.balance) + " cr"}</td>
          <td>
            <select className="admin-role-select" data-username={s(r.username)} disabled={r.self || undefined} title={r.self ? "You cannot change your own role" : undefined}
              defaultValue={["member", "viewer", "admin"].includes(r.role) ? r.role : undefined}>
              <option value="member">Member</option><option value="viewer">Viewer</option><option value="admin">Admin</option>
            </select>
          </td>
          <td><button className="btn-adjust-credits" data-username={s(r.username)}>+/- Credits</button></td>
        </tr>
      ))}
    </>
  );
}
