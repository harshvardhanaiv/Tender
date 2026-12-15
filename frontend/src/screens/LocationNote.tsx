// The status line under the Buyer, Supplier and Planning distance filters ("Measuring distance from <b>Leeds</b>",
// "📍 Active: <b>Your GPS</b> (51.50, -0.13)", the amber GPS warning, the blue "Requesting GPS permission").
// Draws exactly the markup of locationNoteHtml() in web/js/app/41-profile-page.js from the same model; every writer goes
// through tfLocationNote(el, model) there.

import { keepOut } from "./foreign";
const s = (v: unknown) => (v == null ? "" : String(v));
const TONE: Record<string, string> = { warn: "#d97706", busy: "var(--primary,#2563eb)" };

export type LocationNoteModel = { text?: string; strong?: string; after?: string; tone?: string };

export function LocationNote({ text, strong, after, tone }: LocationNoteModel) {
  const body = strong ? <>{s(text)}<strong>{s(strong)}</strong>{s(after)}</> : <>{s(text)}</>;
  return tone && TONE[tone] ? <span style={{ color: TONE[tone] }}>{body}</span> : body;
}

/** The "Pin your location" dialog's box (Phase 3 step 12): pinBoxHtml() in web/location-pin.js. openPicker() there wires
 *  the buttons, the slider and the search; Leaflet owns the map's box, so React leaves its insides alone. */
export function PinBox({ step, max }: { step: number; max: number }) {
  return (
    <div className="tf-pin-modal__box" role="dialog" aria-modal="true" aria-label="Pin a location">
      <div className="tf-pin-modal__head"><b>Pin your location</b><button type="button" className="tf-pin-modal__x" aria-label="Close">×</button></div>
      <div className="tf-pin-modal__search">
        <input type="text" className="input" placeholder="Find a postcode or town, or click the map to drop a pin" aria-label="Find a postcode or town" />
        <button type="button" className="btn btn--secondary tf-pin-find">Find</button>
      </div>
      <div className="tf-pin-modal__radius">
        <label>Distance <b className="tf-pin-miles"></b></label>
        <input type="range" className="tf-pin-range" min={s(step)} max={s(max)} step={s(step)} aria-label="Distance from the pin in miles" />
        <label className="tf-pin-any"><input type="checkbox" className="tf-pin-anyd" /> Any distance</label>
      </div>
      <div className="tf-pin-modal__map" tabIndex={-1} ref={keepOut}></div>
      <div className="tf-pin-modal__foot">
        <span className="tf-pin-modal__hint">Click anywhere to drop a pin. Drag it to adjust.</span>
        <button type="button" className="btn btn--secondary tf-pin-cancel">Cancel</button>
        <button type="button" className="btn btn--primary tf-pin-use" disabled>Use this location</button>
      </div>
    </div>
  );
}
