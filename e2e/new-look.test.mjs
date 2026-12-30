// The new look (web/new-look.js, web/new-look.css) in a real browser. Same settings as main-flows.test.mjs (see README.md).
// Nothing is saved: every request that is not a GET is answered here instead of by the app.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const BASE = (process.env.BASE_URL || "http://localhost:8092").replace(/\/$/, "");
let browser;
const errors = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(width, height, look = "new") {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const saved = [];
  await ctx.route("**/api/**", (r) => {
    if (r.request().method() === "GET") return r.continue();
    saved.push(new URL(r.request().url()).pathname);
    return r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  // the support portal is another system: a stand-in, so the test does not depend on it
  await ctx.route("**/api/support/context", (r) => r.fulfill({ json: { ok: true, enabled: true, mode: "embed", host: BASE } }));
  await ctx.route("**/api/support/embed-token", (r) => r.fulfill({ json: { ok: true, url: BASE + "/favicon.svg", expires_in: 900 } }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + "/api/auth/bypass");
  await page.goto(BASE + "/" + (look ? "?look=" + look : ""));
  await page.waitForFunction(() => typeof window.handleCompanyProfileSelectionChange === "function" && window.tfCompany?.profiles?.length, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.getElementById("walkthroughOverlay")?.remove());
  return { page, saved, ctx };
}
const inView = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
}, sel);

test("without the switch the old look is untouched", async () => {
  const { page, ctx } = await open(1366, 820, "");
  assert.deepEqual(await page.evaluate(() => [document.documentElement.classList.contains("tf-new"), !!document.getElementById("tfnFoot"),
    !!document.querySelector(".tf-masthead #btnSupport"), document.querySelector(".tf-masthead").getBoundingClientRect().height]), [false, false, true, 52]);
  await ctx.close();
});

test("desktop: everything from the top bar is in the menu and works", async () => {
  const { page, ctx, saved } = await open(1366, 768);
  assert.equal(new URL(page.url()).search, "", "?look=new is taken out of the address");
  assert.equal(await page.locator(".tf-masthead").isVisible(), false);
  for (const id of ["tfnCompany", "navSearch", "btnHistory", "btnMessageCenter", "btnConnectionsNav", "btnSupport", "btnCredits", "btnProfileDropdown"]) {
    assert.ok(await inView(page, "#" + id), id + " is on screen without scrolling");
  }
  // Support: opens from the menu, over any page, and Escape gives the page back
  await page.click("#btnDashboard");
  await page.click("#btnSupport");
  assert.ok(await page.locator("#supportPanel").isVisible());
  assert.ok(await inView(page, "#supportPanel"));
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#supportPanel").isVisible(), false);
  assert.ok(await page.locator("#dashboardModal").isVisible(), "the page under Support stays open");
  // Messages
  await page.click("#btnMessageCenter");
  assert.ok(await inView(page, "#messageCenterPanel"));
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#messageCenterPanel").isVisible(), false);
  // Credits
  await page.click("#btnCredits");
  await page.waitForSelector("#pricingModal:not(.hidden)");
  // Account menu: whole on screen, with the language and the way back
  await page.click("#btnProfileDropdown");
  await page.waitForTimeout(300);
  assert.ok(await inView(page, "#profileDropdownMenu"));
  await page.click('#langDropdownMenu [data-lang="fr"]');
  assert.equal(await page.locator("#btnSupport").innerText(), "Aide et assistance");
  assert.equal((await page.locator("#navSearch").innerText()).replace(/[★☆\s]+$/, ""), "Trouver des offres");
  await page.click("#btnProfileDropdown");
  await page.click('#langDropdownMenu [data-lang="en"]');
  // Your own tender
  await page.click("#navSearch");
  await page.click("#btnUploadCustomTender");
  await page.waitForSelector("#customTenderModal:not(.hidden)");
  assert.ok(!saved.some((p) => !/user-prefs|messages|set-default/.test(p)), "only settings would have been saved: " + saved.join(", "));
  await ctx.close();
});

test("the company is changed in one place, by mouse and by keyboard", async () => {
  const { page, ctx } = await open(1366, 820);
  const all = await page.evaluate(() => window.tfCompany.profiles);
  if (all.length < 2) { await ctx.close(); return; }
  const other = await page.evaluate(() => window.tfCompany.profiles.find((p) => p.id !== window.tfCompany.activeId));
  await page.click("#tfnCompany");
  await page.click(`#tfnCompanyList [data-company="${other.id}"]`);
  await page.waitForFunction((n) => document.querySelector("#tfnCompany .tfn-co__v").textContent === n, other.name);
  assert.equal(await page.evaluate(() => window.state.activeProfileId), other.id);
  // on Answers the page's own picker follows
  await page.click("#btnAnswerBank");
  await page.waitForTimeout(800);
  const next = all.find((p) => p.id !== other.id);
  await page.click("#tfnCompany");
  await page.click(`#tfnCompanyList [data-company="${next.id}"]`);
  await page.waitForFunction((n) => document.querySelector("#tfnCompany .tfn-co__v").textContent === n, next.name);
  const picker = await page.evaluate(() => [...document.querySelectorAll("#abModal select")].filter((s) => s.getClientRects().length && /company|profile/i.test(s.id + s.getAttribute("aria-label"))).map((s) => s.value));
  assert.deepEqual(picker, [next.id]);
  // keyboard: Escape closes the list, not the page, and focus goes back to the button
  await page.focus("#tfnCompany");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => [document.getElementById("tfnCompanyList").hidden, document.activeElement.id, document.getElementById("abModal").classList.contains("hidden")]), [true, "tfnCompany", false]);
  await ctx.close();
});

test("phone: company and Messages at the top, Support behind More", async () => {
  const { page, ctx } = await open(390, 800);
  assert.ok(await inView(page, "#tfnCompany"));
  assert.ok(await inView(page, "#btnMessageCenter"));
  await page.click("#btnMessageCenter");
  assert.ok(await inView(page, "#messageCenterPanel"));
  await page.click("[data-mc-close]");
  await page.click("#btnTabMore");
  await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => { const r = document.querySelector(".tf-rail").getBoundingClientRect(), m = document.querySelector(".tf-main").getBoundingClientRect(); return [r.top, r.bottom, m.left, m.width]; }), [0, 744, 0, 390], "the menu lies over the page, above the bottom bar");
  await page.locator("#btnSupport").scrollIntoViewIfNeeded();
  assert.equal(await page.locator("#btnSupport").innerText(), "Help and support");
  await page.click("#btnSupport");
  assert.ok(await page.locator("#supportPanel").isVisible());
  assert.equal(await page.evaluate(() => document.body.classList.contains("tf-rail-open")), false, "the menu closes behind it");
  await page.click("[data-sw-close]");
  await page.click("#btnTabMore");
  await page.waitForTimeout(300);
  await page.locator("#btnProfileDropdown").scrollIntoViewIfNeeded();
  await page.click("#btnProfileDropdown");
  await page.waitForTimeout(300);
  assert.ok(await inView(page, "#profileDropdownMenu"));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
});

test("narrow and short windows, and the folded menu, keep every button in reach", async () => {
  for (const [w, h, fold] of [[900, 760, false], [1366, 620, false], [1366, 760, true]]) {
    const { page, ctx } = await open(w, h);
    if (fold) await page.click("#btnRailCollapse");
    for (const id of ["tfnCompany", "btnMessageCenter", "btnSupport", "btnCredits", "btnProfileDropdown"]) assert.ok(await inView(page, "#" + id), `${id} at ${w}x${h}`);
    await page.locator("#btnHistory").scrollIntoViewIfNeeded();
    await page.click("#btnHistory");
    await page.waitForSelector("#historyModal:not(.hidden)");
    await ctx.close();
  }
});

test("the way back to the old look", async () => {
  const { page, ctx } = await open(1366, 820);
  await page.click("#btnProfileDropdown");
  await page.click("#tfnOldLook");
  await page.waitForFunction(() => document.readyState === "complete" && !document.documentElement.classList.contains("tf-new"));
  assert.ok(await page.locator(".tf-masthead #btnSupport").count());
  await ctx.close();
});

test("no JavaScript errors", () => assert.deepEqual(errors, []));
