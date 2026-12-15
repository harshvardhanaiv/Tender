// The app's own dialogs (Phase 3 step 12). Each draws exactly the markup of its old view from the same model:
//  - a dialog's message (#customAlertMessage, #customConfirmMessage, also on pricing.html): dialogTextHtml() in
//    web/js/app/13-format-dialogs.js, plain text lines with a line break between them. A confirm whose caller gives
//    its own HTML (the "do not bid" advice) is still written by the old code.
//  - the in-page prompt's card: promptCardHtml() in the same file; showPrompt() reads the box and handles the buttons.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment } from "react";

const s = (v: unknown) => (v == null ? "" : String(v));

export function DialogText({ lines }: { lines: string[] }) {
  return <>{(lines || []).map((l, i) => <Fragment key={i}>{i ? <br /> : null}{s(l)}</Fragment>)}</>;
}

export function PromptCard({ title, message, value }: { title: string; message: string; value: string }) {
  return (
    <div className="modal modal--dialog">
      <div className="modal__header modal__header--dialog"><h2 className="modal__title">{s(title)}</h2></div>
      <div className="modal__body modal__body--dialog">
        <label htmlFor="tfPromptInput" style={{ display: "block", marginBottom: "8px" }}>{s(message)}</label>
        <input id="tfPromptInput" className="input" type="text" style={{ width: "100%" }} defaultValue={s(value)} />
      </div>
      <div className="modal__actions-row" style={{ marginTop: "16px", justifyContent: "flex-end", gap: "8px", width: "100%" }}>
        <button type="button" data-act="cancel" className="btn btn--dialog btn--secondary" style={{ minWidth: "80px" }}>Cancel</button>
        <button type="button" data-act="ok" className="btn btn--dialog btn--primary" style={{ minWidth: "80px" }}>OK</button>
      </div>
    </div>
  );
}
