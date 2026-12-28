// Billing & credits → Credit history, the first screen drawn by React. Same table, same wording and the same API
// (/api/billing/history) as the version in app.js, which stays as the fallback.
import { useEffect, useState } from "react";
import { formatCredits, formatWhen } from "../format";

export type CreditRow = { created_at: string; item?: string; tender?: string; delta: number | string; balance_after: number | string };

type Load = { kind: "loading" } | { kind: "error" } | { kind: "ok"; rows: CreditRow[] };

const line = "1px solid var(--pg-line,#e5e7eb)";
const cell = { padding: "6px 8px" } as const;
const head = { padding: "8px" } as const;

export function CreditHistory({ fetchRows = fetchCreditHistory }: { fetchRows?: () => Promise<CreditRow[]> }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    fetchRows().then((rows) => live && setLoad({ kind: "ok", rows }), () => live && setLoad({ kind: "error" }));
    return () => { live = false; };
  }, [fetchRows]);

  // every state carries data-react, so a new account with no history is still known to be drawn by React
  if (load.kind === "loading") return <p className="bl-sub" data-react="credit-history">Loading…</p>;
  if (load.kind === "error") return <p className="bl-sub" data-react="credit-history">Credit history could not be loaded.</p>;
  if (!load.rows.length) return <p className="bl-sub" data-react="credit-history">No charges or top-ups yet.</p>;
  return (
    <div style={{ maxHeight: 320, overflow: "auto", border: line, borderRadius: 8 }} data-react="credit-history">
      <table className="bl-history__t" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left", position: "sticky", top: 0, background: "var(--pg-paper,#fff)" }}>
            <th style={head}>Date</th><th style={head}>Item</th><th style={head}>For</th>
            <th style={{ ...head, textAlign: "right" }}>Credits</th><th style={{ ...head, textAlign: "right" }}>Balance after</th>
          </tr>
        </thead>
        <tbody>
          {load.rows.map((x, i) => {
            const n = Number(x.delta) || 0;
            return (
              <tr key={i} style={{ borderTop: line }}>
                <td style={{ ...cell, whiteSpace: "nowrap" }}>{formatWhen(x.created_at)}</td>
                <td style={cell}>{x.item || ""}</td>
                <td style={{ ...cell, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={x.tender || ""}>{x.tender || (n < 0 ? "Not recorded" : "—")}</td>
                <td style={{ ...cell, textAlign: "right", fontWeight: 600, color: n < 0 ? "#b91c1c" : "#15803d" }}>{formatCredits(n)}</td>
                <td style={{ ...cell, textAlign: "right" }}>{(Number(x.balance_after) || 0).toLocaleString()}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export async function fetchCreditHistory(): Promise<CreditRow[]> {
  const r = await fetch("/api/billing/history?limit=200", { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  return (d && d.history) || [];
}
