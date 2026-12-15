// The internal bid plan (src/screens/BidPlan.tsx) draws exactly what the old code draws from the same model: the frame
// and its reading / error lines (bidPlanViewHtml in web/js/app/28-bid-modal.js), the bar with the delegates
// (bptTopHtml), the sections and items (BidPlanTracker.listHtml in web/bid-plan-tracker.js, in every mode: owner,
// delegate, a section being edited, a note box open) and the Delegate window (bptDelegateHtml). Text must not become
// markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidPlan, BidPlanItems, BidPlanTop, BptDelegate } from "../src/screens/BidPlan";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const T: any = require(path.join(here, "..", "..", "web", "bid-plan-tracker.js"));
const FNS = ["esc", "renderBidPlan", "bidPlanModel", "bidPlanViewHtml", "_bptLabel", "bptTopModel", "bptTopHtml", "bptDelegateModel", "bptDelegateHtml"];
const grab = (re: RegExp, n: string) => {
  const m = joined.match(re);
  if (!m) throw new Error(`no ${n} in app.js`);
  return m[1];
};
const fn = (n: string) => {
  const long = new RegExp(`\\n(function ${n}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\})\\n`);
  return grab(long.test(joined) ? long : new RegExp(`\\n(function ${n}\\([^)]*\\) \\{.*\\})\\n`), n);
};
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function("T", `var window = { BidPlanTracker: T }; var _bpt = null;\n${FNS.map(fn).join("\n")}
return { setBpt: (b) => { _bpt = b; }, renderBidPlan, bidPlanModel, bidPlanViewHtml, bptTopModel, bptTopHtml, bptDelegateModel, bptDelegateHtml };`)(T);
const EVIL = `<img src=x onerror="alert(1)"> & "quotes"`;

const PLAN = {
  title: "Roads " + EVIL, buyer: "Kent & Co", reference: "R1", warnings: ["Check " + EVIL], documents_read: ["ITT.pdf", EVIL],
  steps: ["Register on the portal", "Gather the forms, certificates, insurance and references", EVIL],
  files: [{ name: "Method " + EVIL, kind: "technical", mandatory: true, who: "Ops", rules: ["Max 4 pages", EVIL] }, { name: "Price", kind: "zzz", mandatory: false, who: "", rules: [] }],
  dates: [{ date: "2026-12-01", event: "Clarifications close", action: true, passed: true, note: EVIL }, { date: "2027-01-10", event: "Deadline", action: true }, { date: "x", event: "y" }],
  requirements: { mandatory: [{ requirement: "ISO 9001", evidence: "Cert", if_missed: "Fail" }, { requirement: EVIL }],
    scoring: [{ criterion: "Quality", weight: 60, type: "technical" }, { criterion: "Price", weight: null }], buyer_rulings: [{ topic: "TUPE", ruling: EVIL }, { ruling: "No variants" }], excluded: ["Subcontracting", EVIL] },
};
const ids = T.sections(PLAN, {}).map((s: any) => s.items.map((i: any) => i.id));
const STATE = {
  items: { [ids[0][0]]: { done: true, by: "sam", at: "2026-12-10T09:00:00Z", note: EVIL, note_by: "sam " + EVIL }, [ids[1][0]]: { note: "ask Jo" }, [ids[2][1]]: { done: true } },
  sections: { rulings: ["Edited line", EVIL], custom: ["Our own"] },
};
const DELS = [{ token: "t<1>", name: "Jo & Co", email: "jo@x", role: "edit", items: [ids[0][0], "section:dates"], last_seen: "2026-12-10T09:00:00Z", notify_owner: true, link: 'https://x/plan.html?t=1&a="b"' },
  { token: "t2", email: "a@b", items: [ids[1][0]], link: "l" }, { token: "t3", name: "", email: EVIL, items: [], role: "contribute" }];

test("the frame, the reading line, the error line and the ask for documents", () => {
  const plans = [PLAN, { notice_kind: "pre_market", steps: ["Register"], dates: [{ date: "1", event: "x", action: true, passed: true }] }, { empty: true }, {}];
  for (const p of plans) for (const saved of [true, false]) {
    const m = V.bidPlanModel(p, saved);
    sameHtml(renderToStaticMarkup(<BidPlan {...m} />), V.bidPlanViewHtml(m), "frame", { space: true });
    assert.equal(V.bidPlanViewHtml(m), V.renderBidPlan(Object.assign({}, p, { _saved: saved })), "the frame is what renderBidPlan drew");
  }
  for (const m of [{ kind: "loading" }, { kind: "needsDocs" }, { kind: "error", message: EVIL }]) {
    sameHtml(renderToStaticMarkup(<BidPlan {...m} />), V.bidPlanViewHtml(m), m.kind, { space: true });
  }
  assert.ok(!renderToStaticMarkup(<BidPlan {...V.bidPlanModel(PLAN, true)} />).includes("<img"));
});

test("the bar with the delegates", () => {
  for (const key of ["k", ""]) for (const delegates of [[], DELS]) for (const state of [{}, STATE]) {
    V.setBpt({ key, plan: PLAN, state, delegates });
    const m = V.bptTopModel();
    sameHtml(renderToStaticMarkup(<BidPlanTop {...m} />), V.bptTopHtml(m), "top", { space: true });
  }
});

test("the sections and items, in every mode", () => {
  const modes = [{ canEdit: true, canTick: true, owner: true }, { canEdit: false, canTick: true, owner: false, highlight: [ids[0][0], "section:files"] }, {}];
  const docs = T.docsOnFileText([{ filename: EVIL + ".pdf", expiry_date: "2026-01-01" }], "M & A", null, new Date(2026, 11, 15));
  let n = 0;
  for (const plan of [PLAN, { notice_kind: "pre_market", steps: ["Register"] }, { steps: [] }]) for (const state of [{}, STATE]) for (const mode of modes)
    for (const ui of [{}, { editing: "rulings" }, { editing: "custom" }, { editing: "files" }, { note: ids[0][0] }]) {
      const opts = Object.assign({ plan, state, delegates: DELS, extra: (i: any, s: string) => (s === "steps" && T.GATHER_STEP.test(i.text) ? { ondocs: docs } : null) }, mode);
      const m = T.listModel(opts, ui);
      sameHtml(renderToStaticMarkup(<BidPlanItems {...m} />), T.listHtml(m), "items", { space: true });
      n++;
    }
  assert.equal(n, 90);
  const html = renderToStaticMarkup(<BidPlanItems {...T.listModel({ plan: PLAN, state: STATE, canTick: true }, {})} />);
  assert.ok(!html.includes("<img") && html.includes("bpt-ondocs") === false);
});

test("the Delegate window", () => {
  V.setBpt({ key: "k", plan: PLAN, state: {}, delegates: [] });
  const secs = T.sections(PLAN, {});
  for (const members of [[], [{ username: "sam" }, { username: EVIL }]]) for (const what of [null, { items: [ids[0][0]], title: "" }, { items: ["section:steps"], title: EVIL }]) {
    const m = V.bptDelegateModel(what, members, secs);
    sameHtml(renderToStaticMarkup(<BptDelegate {...m} />), V.bptDelegateHtml(m), "delegate", { space: true });
  }
});
