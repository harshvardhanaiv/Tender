// The app's own dialogs (src/screens/Dialogs.tsx) draw exactly what dialogTextHtml() / promptCardHtml() in
// web/js/app/13-format-dialogs.js draw, and what the old showAlert() / showConfirm() wrote.
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DialogText, PromptCard } from "../src/screens/Dialogs";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["dialogTextHtml", "promptCardHtml"]);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("a dialog's message is drawn as the old esc(message) with <br> for each line break", () => {
  for (const message of ["Saved.", "Before we write your bid:\n\n• one\n• two", evil + "\n" + evil, "", "\n"]) {
    const v = { lines: message.split("\n") };
    sameHtml(draw(<DialogText {...v} />), wrap(V.dialogTextHtml(v)), "text");
    sameHtml(draw(<DialogText {...v} />), wrap(esc(message).replace(/\n/g, "<br>")), "as before");
  }
});

test("the prompt's card is drawn exactly as promptCardHtml() draws it", () => {
  for (const v of [{ title: "Rename", message: "Rename saved search:", value: "cleaning" }, { title: evil, message: evil, value: evil }]) {
    sameHtml(draw(<PromptCard {...v} />), wrap(V.promptCardHtml(v)), "prompt", { space: true });
  }
});
