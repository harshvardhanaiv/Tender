"use strict";
/* Run: node tests/monthly_allowance_test.js
   31 Dec 2026: Billing's monthly allowance follows the plan's credits added last, not the balance. The page's own version, used
   when the React part does not load; the React one is tested in frontend/test/billing.test.tsx. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8").replace(/\r\n/g, "\n");
const fn = (src, name) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}", a) + 2); };

const page = read("js/app/47-pricing-notifications.js"), account = read("js/app/04-account-credits.js"), html = read("index.html");
const ctx = vm.createContext({});
vm.runInContext(fn(account, "billingDay") + "\n" + fn(page, "monthlyAllowanceView"), ctx);
const view = (...a) => { const v = ctx.monthlyAllowanceView(...a); return v && JSON.parse(JSON.stringify(v)); };
const last = (o = {}) => ({ received: 1500, left: 1420, added_on: "2026-12-12", current: true, ...o });

assert.equal(view(1500, 5093, last()).text, "1,420 of 1,500");
assert.equal(view(1500, 5093, last({ left: 750 })).percent, 50);
assert.deepEqual(view(1500, 5093, last({ added_on: "2026-08-21", left: 0, current: false })),
  { label: "Monthly allowance", text: "1,500 credits", percent: null, note: "Monthly credits were last added on 21 August 2026." });
assert.equal(view(1500, 5093, null).note, "No monthly credits have been added yet.");
for (const none of [[0, 100, last()], [1500, null, last()], [1500, 100, undefined]]) assert.equal(view(...none), null);

// the screen gets what the account says, and every element the fallback fills is on the page
assert.match(account, /state\.monthlyAllowance = data\.monthly_allowance;/);
assert.match(page, /monthlyAllowance: state\.monthlyAllowance,/);
for (const id of ["Meter", "MeterLabel", "MeterText", "MeterFill", "MeterNote"]) assert.ok(html.includes(`id="pricingModal${id}"`), id);
console.log("monthly allowance: ok");
