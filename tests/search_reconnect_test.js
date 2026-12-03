"use strict";
/* Run: node tests/search_reconnect_test.js
   "Lost contact with the server, so this search stopped" appeared after four quick failures, about 10 seconds. The page
   now keeps asking for a minute and a half. Cuts the real pollSearchProgress() out of web/app.js and runs it against a
   fake clock. */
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
const limit = lines.find((l) => l.startsWith("const POLL_GIVE_UP_MS"));

function makeEnv(serverBackAtMs) {
  const clock = { now: 0, timer: null };
  const line = { textContent: "" };
  const log = { asked: 0, status: [], toasts: 0 };
  const state = { jobId: "j1", searchPhase: "loading", searchPaused: false, pollTimer: null, rows: [{}, {}, {}] };
  const ctx = vm.createContext({
    state, Date: { now: () => clock.now }, _searchGeneration: 1,
    setTimeout: (fn, ms) => { clock.timer = { fn, at: clock.now + ms }; return 1; },
    stopSearchPoll: () => { clock.timer = null; },
    loadPage: async () => { log.asked += 1; if (clock.now < serverBackAtMs) throw new Error("HTTP 502"); state.searchPhase = "complete"; },
    $: () => line, document: { body: { classList: { remove() {} } } },
    updateStopButton() {}, updateSearchProgressUI() {}, updateActiveSearchKeywordBadge() {},
    setStatus: (m) => log.status.push(m), _showToast: () => { log.toasts += 1; },
  });
  vm.runInContext(`var _pollRunning = null, _lastSettledRowCount = 0;\n${limit}\n${cut("async function pollSearchProgress(")}\nthis.poll = pollSearchProgress; this.settled = () => _lastSettledRowCount;`, ctx);
  const run = async () => {
    await ctx.poll();
    while (clock.timer) {
      const { fn, at } = clock.timer;
      clock.timer = null;
      clock.now = at;
      fn();
      await new Promise((r) => setImmediate(r));
    }
  };
  return { ctx, clock, line, log, state, run };
}

const tests = [];
const test = (n, f) => tests.push([n, f]);

test("a server that is back within a minute does not end the search", async () => {
  const env = makeEnv(55000);
  await env.run();
  assert.equal(env.state.searchPhase, "complete");
  assert.equal(env.log.toasts, 0, env.log.status.join(" | "));
  assert.match(env.line.textContent, /Reconnecting/);
  assert.equal(env.ctx.settled(), 3, "the rows on screen are protected from a smaller first answer");
});

test("one that stays away is reported after about a minute and a half, not after ten seconds", async () => {
  const env = makeEnv(Infinity);
  await env.run();
  assert.equal(env.state.searchPhase, "stopped");
  assert.equal(env.log.toasts, 1);
  assert.match(env.log.status.join(" "), /Lost contact with the server/);
  assert.ok(env.clock.now >= 90000 && env.clock.now <= 120000, String(env.clock.now));
  assert.ok(env.log.asked <= 12, `asked ${env.log.asked} times`);
});

(async () => {
  let failed = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log(`ok    ${n}`); } catch (e) { failed += 1; console.log(`FAIL  ${n}`); console.log(e.stack || e); }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
