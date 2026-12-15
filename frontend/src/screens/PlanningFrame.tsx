// Planning leads around the list and the open lead: the message in the list or the detail panel (no results, an error,
// the plan needed, with its Try again / See plans button), the count line above the list (with the spinner while a
// search runs), the three figure tiles and the empty "Pick an application" panel with its note about the search company.
// Each draws exactly the markup of messageHtml(), countHtml(), statsHtml() and emptyHtml() in web/planning.js from the
// same plain model. planning.js handles the buttons (data-planning-action) with its own listeners.

const s = (v: unknown) => (v == null ? "" : String(v));
const ACTION_LABEL: Record<string, string> = { retry: "Try again", upgrade: "See plans" };

/** messageHtml(): { text, error, action } */
export function PlanningMessage({ text, error, action }: { text: string; error?: boolean; action?: string | null }) {
  const label = action ? ACTION_LABEL[action] : "";
  return (
    <div className={"planning-alert" + (error ? " planning-alert--error" : "")}>
      {s(text)}
      {label ? <div><button type="button" className="tf-chip" data-planning-action={action as string}>{label}</button></div> : null}
    </div>
  );
}

/** countHtml(): the spinner and "Searching…" while a search runs, else the count */
export function PlanningCount({ busy, text }: { busy?: boolean; text?: string }) {
  if (!busy) return <>{s(text)}</>;
  return (
    <>
      <svg className="spin-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ verticalAlign: "-2px", marginRight: "5px" }}>
        <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
        <path d="M12 2 a10 10 0 0 1 10 10"></path>
      </svg>
      Searching…
    </>
  );
}

/** statsHtml(): the three figure tiles, keeping the ids the page and the tests read */
export function PlanningStats({ label, total, submitted, approved }: { label: string; total: string; submitted: string; approved: string }) {
  return (
    <>
      <div className="pl-stat"><span>{s(label)}</span><b id="plStatTotal">{s(total)}</b></div>
      <div className="pl-stat"><span>Submitted in the last 7 days</span><b id="plStatSubmitted">{s(submitted)}</b></div>
      <div className="pl-stat"><span>Approved in the last 7 days</span><b id="plStatApproved">{s(approved)}</b></div>
    </>
  );
}

/** emptyHtml(): the detail panel before a lead is opened; the note is hidden when there is no search company */
export function PlanningEmpty({ note }: { note: string | null }) {
  return (
    <div className="planning-empty">
      <div id="planningProfileNote" className={"planning-empty__note" + (note ? "" : " hidden")} role="note">{s(note || "")}</div>
      <h3>Pick an application</h3>
      <p>Each lead shows where it is in planning and why it scores the way it does, and names the applicant or agent where the council publishes one.</p>
      <p className="planning-empty__note">Planning registers do not publish contract values, so none is shown or estimated.</p>
    </div>
  );
}
