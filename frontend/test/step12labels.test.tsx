// Phase 3 step 12 small pieces draw exactly what their old views draw: the pin dialog's box (pinBoxHtml in
// web/location-pin.js), the pipeline Undo notice, the bid footer labels, the full-screen icon and the language flag.
import { test } from "node:test";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidLabel, LangFlag, PipelineExpandIcon, PipelineUndo } from "../src/screens/Labels";
import { PinBox } from "../src/screens/LocationNote";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const PIN: any = require(path.join(here, "..", "..", "web", "location-pin.js"));
const V = fromAppJs(["pipelineUndoHtml", "bidLabelHtml", "pipelineExpandIconHtml", "langFlagHtml"],
  'const BID_PAUSE_HTML = (paused) => `<span class="pause-icon">${paused ? "▶" : "⏸"}</span> ${paused ? "Resume" : "Pause"}`;');
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("the pin dialog's box is drawn exactly as pinBoxHtml() draws it", () => {
  for (const v of [{ step: 1, max: 100 }, { step: 5, max: 50 }]) sameHtml(draw(<PinBox {...v} />), wrap(PIN.pinBoxHtml(v)), `pin ${v.step}`, { space: true });
});

test("the pipeline notice, bid labels, full-screen icon and flags are drawn as before", () => {
  for (const title of ["", "Grounds maintenance 2027", evil]) sameHtml(draw(<PipelineUndo title={title} />), wrap(V.pipelineUndoHtml({ title })), "undo");
  for (const kind of ["pause", "resume", "stop"] as const) sameHtml(draw(<BidLabel kind={kind} />), wrap(V.bidLabelHtml(kind)), kind);
  for (const expanded of [true, false]) sameHtml(draw(<PipelineExpandIcon expanded={expanded} />), wrap(V.pipelineExpandIconHtml(expanded)), "icon", { space: true });
  for (const lang of ["en", "fr", "nl", "de"]) sameHtml(draw(<LangFlag lang={lang} />), wrap(V.langFlagHtml(lang)), lang);
});
