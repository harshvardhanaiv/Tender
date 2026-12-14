/** A server time ("2026-12-10 09:30:00", stored in UTC when it has no zone) as a local date and time */
export function serverDate(t: unknown): Date {
  if (t instanceof Date || typeof t === "number") return new Date(t);
  const s = String(t ?? "").trim().replace(" ", "T");
  return new Date(/^\d{4}-\d{2}-\d{2}T/.test(s) && !/([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s + "Z" : s);
}

export function formatWhen(t: unknown): string {
  const s = String(t ?? "");
  const d = serverDate(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const formatCredits = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString();

/** An inline style written as CSS text ("font-size:10px; color:var(--muted)") as a React style object, so a screen can
 *  keep the old template's styles word for word. Each distinct text is turned into an object once. */
const cssCache = new Map<string, Record<string, string>>();
export function css(text: string): Record<string, string> {
  let o = cssCache.get(text);
  if (!o) {
    o = {};
    for (const rule of text.split(";")) {
      const i = rule.indexOf(":");
      if (i < 0) continue;
      const name = rule.slice(0, i).trim();
      o[name.startsWith("--") ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = rule.slice(i + 1).trim();
    }
    cssCache.set(text, o);
  }
  return o;
}
