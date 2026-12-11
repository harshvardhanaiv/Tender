// Key people and CVs, under the company profile form. Draws exactly the markup of bodyHtml() in web/key-people.js,
// which keeps the list, reads the form and handles every click by the kp* ids and data-kp-* marks.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Q = { name?: string; number?: string; expires?: string; status?: string };
type Person = { id?: number | string; name?: string; role?: string; years_experience?: number | string | null; summary?: string;
  qualifications?: Q[]; has_cv?: boolean; cv_filename?: string };
export interface KeyPeopleProps { pid?: string; people: Person[]; editing?: Person | null; msg?: string; now: number }

const str = (v: unknown) => (v == null ? "" : String(v));

export function statusOf(expires: string | undefined, now: number): string {
  if (!expires) return "";
  const d = new Date(expires + "T23:59:59");
  if (isNaN(d as any)) return "";
  const days = (d.getTime() - now) / 86400000;
  return days < 0 ? "expired" : days <= 60 ? "expiring" : "valid";
}
function fmt(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d as any) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function QualChip({ q, now }: { q: Q; now: number }) {
  const st = q.status || statusOf(q.expires, now);
  const when = q.expires ? (st === "expired" ? ` · expired ${fmt(q.expires)}` : ` · to ${fmt(q.expires)}`) : "";
  return <span className={"kp-q" + (st ? " kp-q--" + st : "")} title={q.number ? "No. " + q.number : ""}>{`${str(q.name)}${when}`}</span>;
}

function PersonCard({ p, now }: { p: Person; now: number }) {
  const quals = p.qualifications || [];
  return (
    <div className="kp-person" data-kp-id={str(p.id)}>
      <div className="kp-person__head">
        <div>
          <div className="kp-person__name">{str(p.name)}</div>
          <div className="kp-person__role">{[p.role, p.years_experience != null ? p.years_experience + " years' experience" : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="kp-person__btns">
          <button type="button" className="btn btn--small" data-kp-edit={str(p.id)}>Edit</button>
          <button type="button" className="btn btn--small" data-kp-del={str(p.id)}>Remove</button>
        </div>
      </div>
      {quals.length ? <div className="kp-quals">{quals.map((q, i) => <QualChip key={i} q={q} now={now} />)}</div> : null}
      <div className="kp-cv">{p.has_cv ? <>CV: <a href={`/api/people/${str(p.id)}/cv`}>{str(p.cv_filename)}</a></> : "No CV uploaded"}</div>
    </div>
  );
}

function QRow({ q }: { q: Q }) {
  return (
    <div className="kp-qrow">
      <input type="text" data-kq="name" maxLength={160} placeholder="e.g. 18th Edition BS 7671, CSCS Gold, NPORS 360 Excavator" defaultValue={q.name || ""} aria-label="Qualification or licence" />
      <input type="text" data-kq="number" maxLength={80} placeholder="Card / reg. no." defaultValue={q.number || ""} aria-label="Card or registration number" />
      <input type="date" data-kq="expires" defaultValue={q.expires || ""} aria-label="Expiry date" title="Expiry date (leave empty if it does not expire)" />
      <button type="button" data-kq-del="" aria-label="Remove this qualification">×</button>
    </div>
  );
}

function Form({ p, msg }: { p: Person; msg: string }) {
  const quals = p.qualifications && p.qualifications.length ? p.qualifications : [{}];
  return (
    <div className="kp-form" id="kpForm">
      <div className="kp-row">
        <label>Name *<input type="text" id="kpName" maxLength={120} defaultValue={p.name || ""} placeholder="e.g. Sam Hughes" /></label>
        <label>Role on contracts<input type="text" id="kpRole" maxLength={160} defaultValue={p.role || ""} placeholder="e.g. Technical Manager, Electrical Engineer" /></label>
        <label>Years' experience<input type="number" id="kpYears" min="0" max="70" defaultValue={p.years_experience != null ? str(p.years_experience) : ""} /></label>
      </div>
      <label>Summary for bids<textarea id="kpSummary" rows={3} maxLength={3000} placeholder="What they have delivered, for whom, and what they would do on this contract" defaultValue={p.summary || ""} /></label>
      <div>
        <div style={{ fontSize: "12px", fontWeight: 600, color: "#334155", marginBottom: "4px" }}>Qualifications, licences and cards <span style={{ fontWeight: 400, color: "#64748b" }}>(with expiry dates, so a bid never claims an expired one)</span></div>
        <div id="kpQuals" style={{ display: "grid", gap: "6px" }}>{quals.map((q, i) => <QRow key={i} q={q} />)}</div>
        <button type="button" className="btn btn--small" id="kpAddQual" style={{ marginTop: "6px" }}>+ Add qualification</button>
      </div>
      <label>{"CV (PDF or Word, up to 5 MB) "}{p.has_cv ? <><span style={{ fontWeight: 400 }}>current: <a href={`/api/people/${str(p.id)}/cv`}>{str(p.cv_filename)}</a> · <a href="#" id="kpCvRemove">remove</a></span>{" "}</> : null}
        <input type="file" id="kpCv" accept=".pdf,.doc,.docx,.txt,.rtf" /></label>
      <div className="kp-msg" style={{ marginTop: "-4px" }}>When you add a CV, it is read and the role, summary and qualifications it lists are filled in for you to check.</div>
      <div className="kp-actions">
        <button type="button" className="btn btn--primary btn--small" id="kpSave">{p.id ? "Save changes" : "Add person"}</button>
        <button type="button" className="btn btn--small" id="kpCancel">Cancel</button>
        <span className={"kp-msg" + (/^Could|^Enter|^Upload|over 5/.test(msg) ? " kp-msg--err" : "")} id="kpMsg">{msg}</span>
      </div>
    </div>
  );
}

export function KeyPeople({ pid, people, editing, msg, now }: KeyPeopleProps) {
  const m = str(msg);
  if (!pid) return <p className="kp-intro">Save the profile first, then add the people who would deliver this company's contracts.</p>;
  const editingNew = editing && !editing.id;
  const rows = people.map((p) => editing && editing.id === p.id
    ? <Form key={"f" + str(p.id)} p={editing} msg={m} />
    : <PersonCard key={"p" + str(p.id)} p={p} now={now} />);
  return (
    <>
      <p className="kp-intro">{`The people who would deliver this company's contracts: technical manager, engineers, supervisors,
      operatives with licences. Bids name only these people, give the tender's required roles to the right person, and warn
      you when a role has no one or a card has expired. They belong to this company only.`}</p>
      <div className="kp-list">{rows.length ? rows : editingNew ? null : <div className="kp-empty">No key people yet.</div>}</div>
      {editingNew ? <Form key="fnew" p={editing} msg={m} /> : editing ? null : <button type="button" className="btn btn--small" id="kpAdd" style={{ marginTop: "8px" }}>+ Add person</button>}
    </>
  );
}
