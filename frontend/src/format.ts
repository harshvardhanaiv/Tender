/** A server time ("2026-12-10 09:30:00", stored in UTC when it has no zone) as a local date and time */
export function formatWhen(t: unknown): string {
  const s = String(t ?? "");
  const d = new Date(s.replace(" ", "T") + (/[zZ+]/.test(s.slice(10)) ? "" : "Z"));
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const formatCredits = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString();
