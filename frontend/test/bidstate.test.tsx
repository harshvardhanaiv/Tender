// The panel under the Bid response setup steps (src/screens/BidState.tsx) draws exactly what bidStateViewHtml() in
// web/js/app/28-bid-modal.js draws from the same model: the card before a run, every progress stage running or paused,
// and the error line (rate limit or not), with text that must not become markup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BidState } from "../src/screens/BidState";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");
const FNS = ["esc", "bidPlaceholderModel", "bidProgressModel", "bidErrorModel", "bidStateViewHtml", "renderBidModalPlaceholder"];
const CONSTS = ["BID_STAGES", "BID_STAGE_LOOK", "BID_ERROR_LOOK", "BID_PAUSE_HTML"];
const grab = (re: RegExp, n: string) => {
  const m = joined.match(re);
  if (!m) throw new Error(`no ${n} in app.js`);
  return m[1];
};
// a function over several lines, or one on a single line
const fn = (n: string) => {
  const long = new RegExp(`\\n(function ${n}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\})\\n`);
  return grab(long.test(joined) ? long : new RegExp(`\\n(function ${n}\\([^)]*\\) \\{.*\\})\\n`), n);
};
const src = FNS.map(fn)
  .concat(CONSTS.map((n) => grab(new RegExp(`\\n(const ${n} = [\\s\\S]*?;)\\n`), n))).join("\n");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const V: any = new Function(`${src}\nreturn { bidPlaceholderModel, bidProgressModel, bidErrorModel, bidStateViewHtml, renderBidModalPlaceholder };`)();
const EVIL = `<img src=x onerror="alert(1)"> & "quotes"`;
const same = (m: any, label: string) => sameHtml(renderToStaticMarkup(<BidState {...m} />), V.bidStateViewHtml(m), label, { space: true });

test("the card before a run", () => {
  same(V.bidPlaceholderModel(), "placeholder");
  assert.equal(V.renderBidModalPlaceholder(), V.bidStateViewHtml(V.bidPlaceholderModel()));
});

test("each progress stage, running and paused", () => {
  for (let stage = 0; stage <= 6; stage++) for (const isPaused of [false, true]) {
    const m = V.bidProgressModel({ id: "proposal-src:1", stage, isPaused, elapsedSeconds: 12.345, message: EVIL });
    same(m, `stage ${stage} paused ${isPaused}`);
    assert.equal(m.timer, `Time elapsed: 12.3s${isPaused ? " (Paused)" : ""}`);
    assert.equal(m.stages.filter((s: any) => s.look.mark === "✓").length, Math.max(0, Math.min(5, stage - 1)));
  }
  const m = V.bidProgressModel({ id: 7, stage: 3, isPaused: true, elapsedSeconds: 0, message: "x" });
  assert.equal(m.taskId, "7");
  assert.equal(m.message, "Generation paused. Click Resume to continue.");
  assert.equal(m.stages[2].look.item, "progress-stage-item stage--paused");
});

test("the error line, a rate limit and a plain error", () => {
  same(V.bidErrorModel("Too many requests, try later"), "rate");
  same(V.bidErrorModel(EVIL), "error");
  same(V.bidErrorModel(undefined), "empty");
  assert.equal(V.bidErrorModel("Rate limit hit").title, "Rate limited by DeepSeek");
});

test("text never becomes markup", () => {
  const html = renderToStaticMarkup(<BidState {...V.bidProgressModel({ id: EVIL, stage: 2, elapsedSeconds: 1, message: EVIL })} />)
    + renderToStaticMarkup(<BidState {...V.bidErrorModel(EVIL)} />);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(V.bidStateViewHtml(V.bidErrorModel(EVIL)) + V.bidStateViewHtml(V.bidProgressModel({ id: EVIL, stage: 1, elapsedSeconds: 0, message: EVIL })), /<img/);
});
