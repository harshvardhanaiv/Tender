"use strict";
/* Run: node tests/search_late_results_test.js
   A search said "finished" with 629 tenders while the server went on to hold 1,179: portals that ran past their time
   answered after the page had stopped asking. Cuts the real followLateResults() / askForLateResults() out of web/app.js
   and runs them against a fake clock. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const lines = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n").split("\n");
function cut(first) {
  const start = lines.findIndex((l) => l.startsWith(first));
  assert.ok(start >= 0, `app.js has no line starting ${first}`);
  let end = start;
  while (!/^}/.test(lines[end])) end += 1;
  return lines.slice(start, end + 1).join("\n");
}
const consts = lines.filter((l) => /^const LATE_(ASK_EVERY|FOLLOW)_MS/.test(l)).join("\n");

function makeEnv(answer) {
  const clock = { now: 1000, timer: null };
  const state = { jobId: "j1", searchPhase: "complete", searchPaused: false, pollTimer: null, lateUntil: 0, meta: { late_pending: ["etenders_ie"] } };
  const log = { asked: 0 };
  const ctx = vm.createContext({
    state, Date: { now: () => clock.now }, _searchGeneration: 1,
    setTimeout: (fn, ms) => { clock.timer = { fn, at: clock.now + ms }; return 1; },
    _pollInTurn: async () => { log.asked += 1; answer(state, log, ctx); },
  });
  vm.runInContext(`${consts}\n${cut("function followLateResults(")}\n${cut("async function askForLateResults(")}\nthis.follow = followLateResults;`, ctx);
  const run = async () => {
    ctx.follow();
    while (clock.timer) {
      const { fn, at } = clock.timer;
      clock.timer = null;
      clock.now = at;
      await fn();
    }
  };
  return { ctx, clock, state, log, run };
}

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("the page keeps asking until no portal is still out", async () => {
  const env = makeEnv((state, log, ctx) => {
    if (log.asked === 3) state.meta = { late_pending: [] };
    ctx.follow(); // what loadPage does after a finished answer
  });
  await env.run();
  assert.equal(env.log.asked, 3);
  assert.equal(env.state.lateUntil, 0);
});

test("a portal that never answers is given up on after about eight minutes", async () => {
  const env = makeEnv((state, log, ctx) => ctx.follow());
  await env.run();
  const waited = env.clock.now - 1000;
  assert.ok(waited >= 7.5 * 60000 && waited <= 8.5 * 60000, String(waited));
  assert.ok(env.log.asked <= 33, `asked ${env.log.asked} times`);
});

test("an unanswered request does not end the wait", async () => {
  const env = makeEnv((state, log, ctx) => {
    if (log.asked === 1) throw new Error("HTTP 502");
    state.meta = { late_pending: [] };
    ctx.follow();
  });
  await env.run();
  assert.equal(env.log.asked, 2);
});

test("nothing is asked when every portal answered, and a new search ends the wait", async () => {
  const done = makeEnv(() => {});
  done.state.meta = { late_pending: [] };
  await done.run();
  assert.equal(done.log.asked, 0);
  const replaced = makeEnv(() => {});
  replaced.ctx.follow();
  replaced.state.searchPhase = "loading";
  await replaced.clock.timer.fn();
  assert.equal(replaced.log.asked, 0);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
