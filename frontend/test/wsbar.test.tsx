// The tender workspace's header (WsBar in src/screens/WsBar.tsx) draws exactly what wsBarHtml() in
// web/js/app/49-tender-workspace.js draws from the same model.
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WsBar } from "../src/screens/WsBar";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["wsBarHtml"]);
const evil = `<img src=x onerror="alert(1)">'&"`;
const draw = (el: any) => renderToStaticMarkup(<div>{el}</div>);
const wrap = (html: string) => `<div>${html}</div>`;
const tabs = (sel: string) => [["summary", "Summary"], ["clarifications", "Clarifications"], ["bid", "Bid response"], ["analysis", "Deep analysis"]]
  .map(([view, label]) => ({ view, label, selected: view === sel, title: `Opening the page is free; ${evil}` }));
const bar = (o: any) => Object.assign({ crumb: "Grounds maintenance", title: "Grounds maintenance", company: "AIVHUB LTD", buyer: "Thanet District Council",
  source: "Find a Tender", deadline: { kind: "when", text: "22 Jan 2027, 12:00", title: "From the tender summary" }, tabs: tabs("summary") }, o);

test("the workspace header is drawn exactly as wsBarHtml() draws it", () => {
  const BARS = [
    bar({}),
    bar({ company: "", buyer: "", source: "", deadline: { kind: "none" }, title: "Tender", crumb: "", tabs: tabs("bid") }),
    bar({ deadline: { kind: "notice" }, tabs: tabs("analysis") }),
    bar({ crumb: evil, title: evil, company: evil, buyer: evil, source: evil, deadline: { kind: "when", text: evil, title: evil } }),
    bar({ deadline: { kind: "when", text: "1 Feb 2027", title: "" }, tabs: tabs("clarifications") }),
  ];
  for (const [i, m] of BARS.entries()) sameHtml(draw(<WsBar {...m} />), wrap(V.wsBarHtml(m)), `bar ${i}`, { space: true });
});
