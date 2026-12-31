// Billing & credits (src/billing/plans.ts and src/screens/Billing.tsx)
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import {
  allowanceMeter, bestPackId, chosenPackId, defaultPackId, expiryText, normPlan, pendingText, planButton, planFeatures, planLabel, FALLBACK_CATALOG,
  type Account,
} from "../src/billing/plans";
import { Billing, MonthlyAllowance, type BillingHost } from "../src/screens/Billing";

const subs = FALLBACK_CATALOG.subscriptions!;
const solo = subs[0], teams = subs[1];
const acct = (o: Partial<Account> = {}): Account => ({ balance: 120, plan: "free", pendingChange: null, periodEnd: "", proposalCost: 10, ...o });

test("plan names: internal keys never reach the screen", () => {
  assert.equal(normPlan("Teams"), "advance");
  assert.equal(normPlan("pro"), "advance");
  assert.equal(normPlan("solo"), "standard");
  assert.equal(normPlan(null), "free");
  assert.equal(planLabel("advance"), "Teams");
  assert.equal(planLabel("standard"), "Solo");
  assert.equal(planLabel(""), "Free");
});

test("plan buttons follow the account", () => {
  assert.deepEqual(planButton(solo, acct()), { label: "Subscribe", disabled: false, action: "checkout", change: "" });
  assert.equal(planButton(solo, acct({ plan: "standard" })).label, "Current plan");
  assert.equal(planButton(solo, acct({ plan: "standard" })).disabled, true);
  assert.deepEqual(planButton(teams, acct({ plan: "solo" })), { label: "Switch to Teams", disabled: false, action: "checkout", change: "" });
  assert.equal(planButton(solo, acct({ plan: "teams" })).change, "downgrade");
  // a change is waiting: the current plan can be kept, the next plan shows when it starts
  const pending = acct({ plan: "advance", pendingChange: { plan: "standard", date: "2026-12-31" } });
  assert.deepEqual(planButton(teams, pending), { label: "Keep Teams", disabled: false, action: "checkout", change: "keep" });
  assert.deepEqual(planButton(solo, pending), { label: "Starts 31 December 2026", disabled: true, action: "none", change: "" });
  assert.equal(pendingText(pending), "Your plan changes to Solo on 31 December 2026. You keep Teams until then.");
  assert.equal(pendingText(acct()), "");
});

test("what a plan's credits buy comes from the live proposal cost", () => {
  assert.ok(planFeatures(solo, 10).includes("One bid proposal costs 10 credits, so about 50 a month"));
  assert.ok(!planFeatures(solo, 0).some((f) => f.startsWith("One bid proposal")));
  assert.equal(planFeatures(teams, 10)[0], "1500 credits/month");
});

test("packs: best value and the one chosen at first", () => {
  const packs = FALLBACK_CATALOG.packs!;
  assert.equal(bestPackId(packs), "pack_500");
  assert.equal(bestPackId(packs.slice(0, 1)), null);
  assert.equal(defaultPackId(packs), "pack_150");
  assert.equal(defaultPackId(packs.slice(0, 1)), "pack_50");
  assert.equal(defaultPackId([]), null);
});

test("a pack the customer picked stays chosen when the screen is drawn again", () => {
  const packs = FALLBACK_CATALOG.packs!;
  assert.equal(chosenPackId(packs, "pack_50"), "pack_50");
  assert.equal(chosenPackId(packs, null), "pack_150", "nothing picked yet: the usual first choice");
  assert.equal(chosenPackId(packs, "pack_gone"), "pack_150", "a pack that is no longer sold is never kept");
  assert.equal(chosenPackId([], "pack_50"), null);
});

const monthly = (o = {}) => ({ received: 500, left: 250, added_on: "2026-12-12", current: true, ...o });

test("allowance meter: what is left of the plan's credits added last, whatever the balance", () => {
  assert.deepEqual(allowanceMeter(acct({ plan: "standard", balance: 900, monthlyAllowance: monthly() }), subs),
    { label: "Remaining of monthly allowance", text: "250 of 500", percent: 50, note: "" });
  // an upgrade in the middle of the month: both parts
  assert.equal(allowanceMeter(acct({ plan: "advance", balance: 5000, monthlyAllowance: monthly({ received: 1500, left: 1420 }) }), subs)!.text, "1,420 of 1,500");
  assert.equal(allowanceMeter(acct({ plan: "standard", balance: 40, monthlyAllowance: monthly({ left: 0 }) }), subs)!.text, "0 of 500");
  assert.equal(allowanceMeter(acct({ plan: "standard", balance: 40, monthlyAllowance: monthly({ left: 0 }) }), subs)!.percent, 2);
});

test("allowance meter: a full balance does not hide that no monthly credits came in (31 Dec)", () => {
  const late = allowanceMeter(acct({ plan: "advance", balance: 5093, monthlyAllowance: monthly({ received: 1500, left: 0, added_on: "2026-08-21", current: false }) }), subs)!;
  assert.deepEqual(late, { label: "Monthly allowance", text: "1,500 credits", percent: null, note: "Monthly credits were last added on 21 August 2026." });
  const html = renderToStaticMarkup(<MonthlyAllowance meter={late} />);
  assert.match(html, /last added on 21 August 2026/);
  assert.doesNotMatch(html, /bl-meter__bar|1,500 of 1,500/);
  assert.equal(allowanceMeter(acct({ plan: "advance", balance: 5093, monthlyAllowance: null }), subs)!.note, "No monthly credits have been added yet.");
  assert.match(renderToStaticMarkup(<MonthlyAllowance meter={allowanceMeter(acct({ plan: "standard", monthlyAllowance: monthly() }), subs)!} />), /250 of 500.*width:50%/);
});

test("allowance meter: nothing on the free plan or before the account is read", () => {
  assert.equal(allowanceMeter(acct({ plan: "free", monthlyAllowance: monthly() }), subs), null);
  assert.equal(allowanceMeter(acct({ plan: "standard", balance: null, monthlyAllowance: monthly() }), subs), null);
  assert.equal(allowanceMeter(acct({ plan: "standard", balance: 900 }), subs), null);
});

test("the credits that run out first are named with their date", () => {
  assert.equal(expiryText(acct({ nextExpiry: { amount: 5069, expires_at: "2027-01-19 09:30:00" } })), "5,069 credits expire on 19 January 2027");
  assert.equal(expiryText(acct({ nextExpiry: { amount: 1, expires_at: "2027-01-19 09:30:00" } })), "1 credit expires on 19 January 2027");
  for (const none of [undefined, null, { amount: 0, expires_at: "2027-01-19" }, { amount: 50, expires_at: "" }]) assert.equal(expiryText(acct({ nextExpiry: none })), "");
  const html = (o: Partial<Account>) => renderToStaticMarkup(<Billing host={host(acct(o))} loadCatalog={never} history={null} />);
  assert.match(html({ nextExpiry: { amount: 50, expires_at: "2027-01-19 09:30:00" } }), /id="pricingModalNextExpiry"[^>]*>50 credits expire on 19 January 2027</);
  assert.doesNotMatch(html({}), /pricingModalNextExpiry/);
});

const host = (account: Account): BillingHost => ({ account, confirm: async () => true, alert: () => {}, go: () => {} });
const never = () => new Promise<never>(() => {});

test("the screen keeps the ids and classes the page's CSS and tests use", () => {
  const html = renderToStaticMarkup(<Billing host={host(acct({ plan: "standard", balance: 250, pendingChange: { plan: "free", date: "2027-01-05" } }))} loadCatalog={never} history={<p>history</p>} />);
  for (const id of ["pricingModalBalanceAmt", "pricingModalPlanName", "pricingModalPending", "pricingModalPlanGrid", "pricingModalPackGrid", "btnBuySelectedPack", "pricingModalHistory"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /id="pricingModalBalanceAmt"[^>]*>250</);
  assert.match(html, /id="pricingModalPlanName"[^>]*>Solo</);
  assert.match(html, /You keep Solo until then/);
  // while the catalog loads: two placeholder cards and a Buy button that cannot be pressed yet
  assert.equal((html.match(/bl-skel/g) || []).length, 2);
  assert.match(html, /<button[^>]*id="btnBuySelectedPack"[^>]*disabled/);
  assert.match(html, /data-i18n="bl_plan"/);
});

test("free plan: no allowance meter and no pending note", () => {
  const html = renderToStaticMarkup(<Billing host={host(acct({ balance: null }))} loadCatalog={never} history={null} />);
  assert.doesNotMatch(html, /pricingModalMeter/);
  assert.doesNotMatch(html, /pricingModalPending/);
  assert.match(html, /id="pricingModalBalanceAmt"[^>]*>—</);
  assert.match(html, /Credits expire 90 days/);
});
