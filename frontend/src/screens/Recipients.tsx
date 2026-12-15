// Settings › notification recipients (#emailRecipientsList, Phase 3 step 12). Draws exactly the markup of
// recipientsHtml(recipientsModel()) in web/js/app/47-pricing-notifications.js; renderEmailRecipientsList() there wires the
// code boxes (auto-advance, paste), Verify, Resend and Remove after each draw (drawn afresh each time).
import { css } from "../format";

const s = (v: unknown) => (v == null ? "" : String(v));
type Row = { email: string; status: "verified" | "bounced" | "expired" | "unverified"; reason: string };

const PILL = "padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; display:inline-flex; align-items:center; gap:4px;";
function Badge({ r }: { r: Row }) {
  if (r.status === "verified") return <span style={css("background:#dcfce7; color:#15803d; border:1px solid #bbf7d0; " + PILL)}>✓ Verified</span>;
  if (r.status === "bounced") return <span style={css("background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; " + PILL)} title={s(r.reason)}>⛔ Undeliverable</span>;
  if (r.status === "expired") return <span style={css("background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; " + PILL)}>⚠ Code Expired</span>;
  return <span style={css("background:#fef3c7; color:#b45309; border:1px solid #fde68a; " + PILL)}>⌛ Unverified</span>;
}

function CodePanel({ r }: { r: Row }) {
  const email = s(r.email);
  const box = (i: number) => (
    <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={1} className="otp-digit-input" data-box={String(i)} autoComplete={i ? undefined : "one-time-code"} />
  );
  return (
    <div className="otp-verification-panel" data-email={email} style={css("margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:6px;")}>
      <div style={css("font-size:11px; color:var(--muted); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px;")}>
        <span>Enter the <strong>4-digit code</strong> sent to your email:</span>
        {r.status === "bounced" ? <span style={css("color:#ef4444; font-weight:600;")}>Address rejected (550 5.1.1)</span>
          : r.status === "expired" ? <span style={css("color:#ef4444; font-weight:600;")}>Code expired — request a new one</span>
            : <span style={css("color:#b45309;")}>Valid for 10 minutes</span>}
      </div>
      <div style={css("display:flex; align-items:center; gap:8px; flex-wrap:wrap;")}>
        <div className="otp-box-row" data-email={email}>{box(0)}{box(1)}{box(2)}{box(3)}</div>
        <button type="button" className="btn btn--primary btn-submit-otp" data-email={email} style={css("font-size:11px; padding:6px 14px; height:36px; font-weight:600;")}>Verify Code</button>
        <button type="button" className="btn btn--secondary btn-resend-email-code" data-email={email} style={css("font-size:11px; padding:6px 12px; height:36px;")}>Resend</button>
      </div>
      <div className="otp-feedback" data-email={email} style={css("font-size:11.5px; font-weight:500; display:none;")}></div>
    </div>
  );
}

export function Recipients({ rows }: { rows: Row[] }) {
  if (!rows || !rows.length) {
    return <div style={css("font-size:12px; color:var(--muted); font-style:italic; padding:6px 0;")}>No notification recipients configured.</div>;
  }
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} className={r.status === "verified" ? "recipient-card" : r.status === "bounced" ? "recipient-card recipient-card--bounced" : "recipient-card recipient-card--unverified"}>
          <div style={css("display:flex; align-items:center; justify-content:space-between; gap:10px;")}>
            <div style={css("display:flex; align-items:center; gap:8px; overflow:hidden;")}>
              <span style={css("font-size:12.5px; font-weight:600; color:var(--text); text-overflow:ellipsis; overflow:hidden; white-space:nowrap;")}>{s(r.email)}</span>
              <Badge r={r} />
            </div>
            <div style={css("display:flex; align-items:center; gap:6px; flex-shrink:0;")}>
              <button type="button" className="btn btn--ghost btn-delete-recipient" data-email={s(r.email)} style={css("font-size:11px; padding:4px 8px; height:auto; color:#ef4444;")}
                title="Remove recipient">🗑️ Remove</button>
            </div>
          </div>
          {r.status === "verified" ? null : <CodePanel r={r} />}
        </div>
      ))}
    </>
  );
}
