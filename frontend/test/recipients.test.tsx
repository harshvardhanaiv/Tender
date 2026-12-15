// Settings › notification recipients (Recipients in src/screens/Recipients.tsx) draws exactly what
// recipientsHtml(recipientsModel()) in web/js/app/47-pricing-notifications.js draws.
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Recipients } from "../src/screens/Recipients";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["recipientsModel", "recipientsHtml"]);
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;

test("the recipients list is drawn exactly as recipientsHtml() draws it", () => {
  const LISTS = [
    [],
    [{ email: "ops@example.test", verified: true, primary: true }],
    [{ email: "new@example.test" }, { email: "old@example.test", is_expired: true }, { email: evil, hard_bounced: true, bounce_reason: evil },
      { email: "x@example.test", hard_bounced: true, is_expired: true }, { email: "y@example.test", verified: true, hard_bounced: true }],
  ];
  for (const [i, list] of LISTS.entries()) {
    const m = V.recipientsModel(list);
    sameHtml(draw(<Recipients {...m} />), wrap(V.recipientsHtml(m)), `list ${i}`, { space: true });
  }
});
