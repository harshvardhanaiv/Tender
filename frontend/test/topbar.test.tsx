// The top bar's avatar initial and credit balance (src/screens/Topbar.tsx) draw exactly what topbarValueHtml() draws.
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TopbarValue } from "../src/screens/Topbar";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

const V = fromAppJs(["topbarValueHtml"]);

test("the avatar initial and the credit balance, loaded or loading", () => {
  for (const v of [{ kind: "avatar", text: null }, { kind: "credits", text: null }, { kind: "avatar", text: "H" }, { kind: "credits", text: "1,250" }, { kind: "avatar", text: "<" }])
    sameHtml(renderToStaticMarkup(<TopbarValue {...v} />), V.topbarValueHtml(v), v.kind + " " + v.text);
});
