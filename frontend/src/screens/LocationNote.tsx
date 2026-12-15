// The status line under the Buyer, Supplier and Planning distance filters ("Measuring distance from <b>Leeds</b>",
// "📍 Active: <b>Your GPS</b> (51.50, -0.13)", the amber GPS warning, the blue "Requesting GPS permission").
// Draws exactly the markup of locationNoteHtml() in web/js/app/41-profile-page.js from the same model; every writer goes
// through tfLocationNote(el, model) there.

const s = (v: unknown) => (v == null ? "" : String(v));
const TONE: Record<string, string> = { warn: "#d97706", busy: "var(--primary,#2563eb)" };

export type LocationNoteModel = { text?: string; strong?: string; after?: string; tone?: string };

export function LocationNote({ text, strong, after, tone }: LocationNoteModel) {
  const body = strong ? <>{s(text)}<strong>{s(strong)}</strong>{s(after)}</> : <>{s(text)}</>;
  return tone && TONE[tone] ? <span style={{ color: TONE[tone] }}>{body}</span> : body;
}
