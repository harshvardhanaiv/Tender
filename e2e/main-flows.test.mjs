// Main flows in a real browser (Day 2, 10 Dec 2026). Run against a local app before every deploy; see README.md.
//
//   BASE_URL      the app (default http://localhost:8092). It must run with ENABLE_AUTH_BYPASS=1: the tests sign in
//                 through /api/auth/bypass. Never set that on the live server.
//   LEAFLET_DIR   optional folder holding npm copies of leaflet/ and leaflet.markercluster/, served in place of the
//                 map CDN, for machines without internet: other outside requests (fonts, icons) are then refused
//                 at once instead of waiting to time out. Without it the real CDN is used.
//
// The same tests pass against the source pages (python server.py) and the built ones (FRONTEND_DIST=1): in the built
// app they also check that the React parts are in use.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = (process.env.BASE_URL || "http://localhost:8092").replace(/\/$/, "");
const LEAFLET_DIR = process.env.LEAFLET_DIR || "";

let browser, ctx, page;
const errors = [];

before(async () => {
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  if (LEAFLET_DIR) {
    await ctx.route("https://cdn.jsdelivr.net/npm/leaflet**", async (r) => {
      const [pkg, ...rest] = new URL(r.request().url()).pathname.replace("/npm/", "").split("/");
      const file = path.join(LEAFLET_DIR, pkg.split("@")[0], rest.join("/"));
      if (!fs.existsSync(file)) return r.abort();
      await r.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith(".css") ? "text/css" : "application/javascript", headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await ctx.route(/^https?:\/\/(?!cdn\.jsdelivr\.net\/npm\/leaflet|localhost|127\.0\.0\.1)/, (r) => r.abort());
  }
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push("console: " + m.text().slice(0, 300));
  });
  const res = await page.goto(BASE + "/api/auth/bypass");
  assert.ok(res && res.status() < 400, `sign-in through /api/auth/bypass failed (${res && res.status()}): start the app with ENABLE_AUTH_BYPASS=1`);
  await page.goto(BASE + "/");
  await page.waitForFunction(() => typeof window.handleCompanyProfileSelectionChange === "function", null, { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.getElementById("walkthroughOverlay")?.remove());
});

after(async () => { await browser?.close(); });

const built = () => page.evaluate(() => !!document.querySelector('script[src^="/react/islands.js"]'));
const noNewErrors = (from, what) => assert.deepEqual(errors.slice(from), [], `JavaScript errors while ${what}`);
const closeDialogs = () => page.evaluate(() => document.querySelectorAll(".modal-overlay:not(.hidden) [id^=btnClose], .modal-overlay:not(.hidden) [aria-label=Close], .tm-ov .tm-x").forEach((x) => { try { x.click(); } catch (e) { /* already closed */ } }));

test("the app opens with no JavaScript errors", async () => {
  assert.ok(await page.locator("#navSearch").count(), "sidebar is drawn");
  noNewErrors(0, "loading the app");
});

test("every sidebar page opens", async () => {
  const navs = ["btnDashboard", "btnTeam", "btnBuyerIntelligence", "btnSupplierIntelligence", "btnPlanningLeads", "btnFunding",
    "btnAivDashboard", "btnGrowthStudio", "btnAnswerBank", "btnDropdownCompanyProfiles", "btnUserDocuments", "btnHistory",
    "btnProfile", "btnConnectionsNav", "btnIntegrations", "navBilling", "navSearch"];
  const missing = [];
  for (const id of navs) {
    const from = errors.length;
    await closeDialogs();
    const found = await page.evaluate((id) => { const el = document.getElementById(id); if (!el) return false; el.click(); return true; }, id);
    if (!found) { missing.push(id); continue; }
    await page.waitForTimeout(900);
    noNewErrors(from, `opening ${id}`);
  }
  assert.deepEqual(missing, [], "sidebar buttons not found");
  await closeDialogs();
});

test("Billing & credits shows the credit history", async () => {
  const from = errors.length;
  await page.evaluate(() => document.getElementById("navBilling").click());
  const box = page.locator("#pricingModalHistory");
  await box.waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(() => {
    const t = document.getElementById("pricingModalHistory")?.textContent || "";
    return /Date|No charges or top-ups yet|could not be loaded/.test(t) && !/^\s*Loading/.test(t);
  }, null, { timeout: 15000 });
  const text = await box.textContent();
  assert.doesNotMatch(text, /could not be loaded/, "credit history loads");
  if (await built()) {
    const drawnByReact = await page.evaluate(() => {
      const el = document.getElementById("pricingModalHistory");
      return !!el.querySelector("[data-react=credit-history]") || Object.keys(el).some((k) => k.startsWith("__reactContainer"));
    });
    assert.ok(drawnByReact, "in the built app React draws the credit history");
    // Phase 3: the whole Billing & credits body is React's
    assert.ok(await page.evaluate(() => !!document.querySelector("#pricingModal [data-react=billing]")), "React draws Billing & credits");
  }
  // plans and packs are drawn, and choosing a pack changes the Buy button (nothing is bought)
  await page.waitForFunction(() => document.querySelectorAll("#pricingModalPlanGrid .bl-plan").length > 0
    && document.querySelectorAll("#pricingModalPackGrid .bl-pack").length > 0, null, { timeout: 15000 });
  const packs = page.locator("#pricingModalPackGrid .bl-pack");
  await packs.first().click();
  assert.match(await packs.first().getAttribute("class"), /is-on/, "the clicked pack is chosen");
  const credits = (await packs.first().locator(".bl-pack__n").textContent()).trim();
  assert.match(await page.locator("#btnBuySelectedPack").textContent(), new RegExp(`Buy ${credits} credits for £`));
  assert.equal(await page.locator("#btnBuySelectedPack").isDisabled(), false);
  assert.match(await page.locator("#pricingModalBalanceAmt").textContent(), /^[\d,]+$|^—$/);
  // opened a second time it loads again (after a top-up the list must be fresh)
  await closeDialogs();
  await page.evaluate(() => document.getElementById("navBilling").click());
  await page.waitForTimeout(1500);
  assert.doesNotMatch(await box.textContent(), /could not be loaded/);
  // opened again on a slow line: the cards of the last opening can be clicked until the balance arrives, and the redraw
  // must keep the pack picked meanwhile (it went back to the usual pack, so the Buy button sold another one)
  await closeDialogs();
  const slow = async (r) => { await new Promise((s) => setTimeout(s, 1200)); await r.continue().catch(() => {}); };
  await page.route("**/api/me", slow);
  try {
    await page.evaluate(() => document.getElementById("navBilling").click());
    const last = packs.last(), n = (await last.locator(".bl-pack__n").textContent()).trim();
    await page.evaluate(() => { document.querySelector("#pricingModalPackGrid .bl-pack").dataset.old = "1"; });
    await last.click();
    await page.waitForFunction(() => { const p = document.querySelector("#pricingModalPackGrid .bl-pack"); return p && !p.dataset.old; }, null, { timeout: 10000 });
    assert.match(await packs.last().getAttribute("class"), /is-on/, "the redraw keeps the pack that was picked");
    assert.match(await page.locator("#btnBuySelectedPack").textContent(), new RegExp(`Buy ${n} credits for £`));
  } finally { await page.unroute("**/api/me", slow); }
  noNewErrors(from, "opening Billing & credits");
  await closeDialogs();
});

test("Connected apps opens, switches channel tabs, stays open on Escape and closes from the sidebar", async () => {
  const from = errors.length;
  // the status answer is held back a second, so it lands after the tab clicks: the redraw it brings must leave the
  // focus on the tab last clicked (all tabs share data-cx="row"; the focus once jumped to the first one, Email)
  const slow = async (r) => { await new Promise((s) => setTimeout(s, 1000)); await r.continue().catch(() => {}); };
  await page.route("**/api/growth/outreach/status", slow);
  await page.evaluate(() => document.getElementById("btnConnectionsNav").click());
  await page.waitForSelector("#connectionsPanel .cx-hub", { timeout: 10000 });
  if (await built()) {
    await page.waitForFunction(() => document.getElementById("connectionsPanel").dataset.react === "connections", null, { timeout: 10000 });
  }
  for (const v of ["calls", "social", "email", "calls"]) {
    await page.click(`#connectionsPanel .cx-tab[data-view="${v}"]`);
    assert.equal(await page.getAttribute("#connectionsPanel .cx-tabpanel[data-pane]", "data-pane"), v);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-view")), v, "the tab keeps the focus");
  }
  await page.waitForTimeout(1600);
  await page.unroute("**/api/growth/outreach/status", slow);
  assert.equal(await page.getAttribute("#connectionsPanel .cx-tabpanel[data-pane]", "data-pane"), "calls");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-view")), "calls", "the tab keeps the focus after the status answer");
  assert.match(await page.textContent("#connectionsPanel .cx-ocard"), /Outreach/);
  // a sidebar page with nothing open over it stays open on Escape (v5 D6); Tender search in the sidebar leaves it
  await page.keyboard.press("Escape");
  assert.ok(await page.evaluate(() => !document.getElementById("connectionsModal").classList.contains("hidden")), "Escape keeps the page");
  await page.evaluate(() => document.getElementById("navSearch").click());
  assert.ok(await page.evaluate(() => document.getElementById("connectionsModal").classList.contains("hidden")));
  noNewErrors(from, "using Connected apps");
});

test("changing the search company updates the page and the shared store", async (t) => {
  const from = errors.length;
  await page.evaluate(() => document.getElementById("navSearch").click());
  const { ids, start } = await page.evaluate(() => ({
    ids: [...document.querySelectorAll("#rmCompanyProfileSelect option")].map((o) => o.value).filter((v) => v && v !== "__add_new__"),
    start: String(window.tfCompany?.activeId ?? ""),
  }));
  if (ids.length < 2) return t.skip("the test user needs two company profiles");
  const other = ids.find((v) => v !== start);
  const pick = (v) => page.evaluate((v) => { const s = document.getElementById("rmCompanyProfileSelect"); s.value = v; s.dispatchEvent(new Event("change")); }, v);
  await pick(other);
  // the company pill redraws on its own timer (every 1.5 s)
  await page.waitForFunction((other) => {
    const snap = window.tfCompany, p = snap && snap.profiles.find((x) => x.id === other);
    return p && document.querySelector("#tfCompanyPill .tf-company-pill__v")?.textContent === p.name;
  }, other, { timeout: 5000 }).catch(() => {});
  const after = await page.evaluate(() => ({
    published: window.tfCompany && window.tfCompany.activeId,
    store: window.TFReact ? window.TFReact.company.getState().activeId : null,
    storeName: window.TFReact ? window.TFReact.company.getState().activeName() : null,
    pill: document.querySelector("#tfCompanyPill .tf-company-pill__v")?.textContent || "",
  }));
  assert.equal(after.published, other, "the app publishes the new company");
  if (await built()) {
    assert.equal(after.store, other, "the React store follows the app");
    assert.equal(after.storeName, after.pill, "store and company pill name the same company");
  }
  // a reload is the same visit: the company picked in the search bar stays (14 Dec live test: it went back to the default)
  await page.reload();
  await page.waitForFunction(() => window.state && state.profilesLoaded && state.username, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  const reloaded = await page.evaluate(() => ({
    published: window.tfCompany && window.tfCompany.activeId,
    picker: document.getElementById("rmCompanyProfileSelect")?.value,
  }));
  assert.equal(reloaded.published, other, "the picked company is still the active one after a reload");
  assert.equal(reloaded.picker, other, "and the company picker shows it");
  if (start) await pick(start); // leave the test user as it was
  await page.waitForTimeout(500);
  noNewErrors(from, "changing the company");
});

test("History opens and lists saved work", async () => {
  const from = errors.length;
  await page.evaluate(() => document.getElementById("btnHistory").click());
  await page.waitForTimeout(2500);
  const shown = await page.evaluate(() => /History/i.test(document.body.innerText));
  assert.ok(shown, "History page shows");
  noNewErrors(from, "opening History");
  await closeDialogs();
});

test("a reload on Team stays on Team, not the page that was open behind it", async () => {
  const from = errors.length;
  await closeDialogs();
  await page.evaluate(() => document.getElementById("btnDashboard").click());
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.getElementById("btnTeam").click());
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => location.pathname), "/team");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector("#teamModal:not(.hidden)"), null, { timeout: 15000 });
  const after = await page.evaluate(() => ({ path: location.pathname, pipeline: !!document.querySelector("#dashboardModal:not(.hidden)") }));
  assert.deepEqual(after, { path: "/team", pipeline: false });
  await page.evaluate(() => document.getElementById("walkthroughOverlay")?.remove());
  await closeDialogs();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => location.pathname), "/", "closing Team releases the address");
  noNewErrors(from, "reloading Team");
});

test("Back and Forward step through the pages that were opened", async () => {
  const from = errors.length;
  await closeDialogs();
  await page.waitForTimeout(1000);   // a fresh "/" entry, not one a page switch would replace
  const where = () => page.evaluate(() => ({ path: location.pathname, open: document.querySelector(".tf-nav.is-active")?.id }));
  for (const id of ["btnFunding", "btnDashboard", "btnHistory"]) { await page.click("#" + id); await page.waitForTimeout(1500); }
  assert.deepEqual(await where(), { path: "/history", open: "btnHistory" });
  for (const [path, open] of [["/pipeline", "btnDashboard"], ["/funding", "btnFunding"], ["/", "navSearch"]]) {
    await page.goBack();
    await page.waitForTimeout(1800);
    assert.deepEqual(await where(), { path, open });
  }
  await page.goForward();
  await page.waitForTimeout(1800);
  assert.deepEqual(await where(), { path: "/funding", open: "btnFunding" });
  await closeDialogs();
  noNewErrors(from, "going Back and Forward");
});

test("a page whose data arrives late does not take the address of the page opened after it", async () => {
  // live test 30 Dec: Funding, then Growth Studio half a second later: Growth Studio on screen, "/funding" in the address
  const from = errors.length;
  const tab = await ctx.newPage();
  try {
    await tab.route("**/api/funding?*", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue().catch(() => {}); });
    await tab.goto(BASE + "/");
    await tab.waitForTimeout(2000);
    await tab.evaluate(() => document.getElementById("btnFunding").click());
    await tab.waitForTimeout(300);
    assert.equal(await tab.evaluate(() => location.pathname), "/funding", "the address is Funding's at once");
    await tab.evaluate(() => document.getElementById("btnGrowthStudio").click());
    await tab.waitForTimeout(3000);
    assert.equal(await tab.evaluate(() => location.pathname), "/growth");
  } finally {
    await tab.close();
  }
  noNewErrors(from, "opening two pages quickly");
});

test("a language and theme picked before the saved settings arrive are kept and saved", async () => {
  const saved = [];
  const tab = await ctx.newPage();
  try {
    await tab.route("**/api/user-prefs*", async (r) => {   // nothing of this test reaches the account
      if (r.request().method() === "POST") { Object.assign(saved, r.request().postDataJSON()?.prefs || {}); return r.fulfill({ json: { ok: true } }); }
      await new Promise((ok) => setTimeout(ok, 2000));
      await r.fulfill({ json: { ok: true, prefs: { lang: "en", theme: "light" } } });
    });
    await tab.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await tab.waitForFunction(() => document.getElementById("currentLangLabel")?.textContent && document.querySelector('[data-lang="fr"]'));
    await tab.waitForTimeout(300);
    await tab.evaluate(() => { document.documentElement.dataset.theme = "light"; document.querySelector('[data-lang="fr"]').click(); document.getElementById("btnThemeToggle").click(); });
    await tab.waitForTimeout(5000);
    assert.deepEqual(await tab.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.theme]), ["fr", "dark"]);
    assert.deepEqual([saved.lang, saved.theme], ["fr", "dark"], "saved to the account");
    // back as they were: this browser keeps the choice for the tests that follow
    await tab.evaluate(() => { document.querySelector('[data-lang="en"]').click(); document.getElementById("btnThemeToggle").click(); });
    await tab.waitForTimeout(800);
  } finally {
    await tab.close();
  }
});

test("closing Saved searches keeps the search in the address, and Back returns to it", async () => {
  const from = errors.length;
  await closeDialogs();
  await page.goto(BASE + "/?q=roof+repairs&scope=title", { waitUntil: "load" });
  await page.waitForTimeout(4000);
  await page.evaluate(() => document.getElementById("walkthroughOverlay")?.remove());
  const search = await page.evaluate(() => location.search);
  assert.match(search, /q=roof\+repairs/);
  await page.evaluate(() => document.getElementById("btnManageSavedSearches").click());
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => location.pathname), "/saved-searches");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => location.pathname + location.search), "/" + search, "closing put the search back");
  await page.evaluate(() => document.getElementById("btnManageSavedSearches").click());
  await page.waitForTimeout(1500);
  await page.goBack();
  await page.waitForTimeout(2000);
  const back = await page.evaluate(() => ({ url: location.pathname + location.search, open: !!document.querySelector("#savedSearchesModal:not(.hidden)") }));
  assert.deepEqual(back, { url: "/" + search, open: false });
  noNewErrors(from, "closing Saved searches");
});

test("the buyer map draws", async () => {
  const from = errors.length;
  await page.evaluate(() => document.getElementById("btnBuyerIntelligence").click());
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.getElementById("tabBtnBuyerMap")?.click());
  await page.waitForFunction(() => !!document.querySelector("#buyerMapEl .leaflet-pane") || /failed to load/i.test(document.getElementById("buyerMapEl")?.innerText || ""), null, { timeout: 20000 });
  const drawn = await page.evaluate(() => !!document.querySelector("#buyerMapEl .leaflet-pane"));
  assert.ok(drawn, "map drawn (if this fails offline, set LEAFLET_DIR)");
  noNewErrors(from, "drawing the map");
});

test("a reload never shows the first-run Welcome form to someone who has a company", async (t) => {
  const has = await page.evaluate(() => (window.tfCompany?.profiles || []).length);
  if (!has) return t.skip("the test user has no company profile");
  const from = errors.length;
  await closeDialogs();
  // Slow the companies request down, as on a slow connection, and look at the page while it is still waiting
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route("**/api/company-profiles", async (r) => { await held; await r.continue().catch(() => { /* the reload already dropped this request */ }); });
  try {
    await page.reload();
    await page.waitForFunction(() => !!document.querySelector(".empty-state__title"), null, { timeout: 30000 });
    const waiting = await page.evaluate(() => ({ title: document.querySelector(".empty-state__title")?.textContent, form: !!document.getElementById("qsForm") }));
    assert.ok(!/Welcome/i.test(waiting.title || ""), `while loading the page said "${waiting.title}"`);
    assert.equal(waiting.form, false, "the new-company form showed while the companies were loading");
  } finally {
    release();
    await page.unroute("**/api/company-profiles");
  }
  await page.waitForFunction(() => (window.tfCompany?.profiles || []).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => !!document.getElementById("qsForm")), false, "Welcome form after the companies loaded");
  await page.evaluate(() => document.getElementById("walkthroughOverlay")?.remove());
  noNewErrors(from, "reloading the page");
});

test("a large value stays on one line in the results table", async () => {
  await closeDialogs();
  try {
    for (const width of [1920, 1366, 1100, 900]) {
      await page.setViewportSize({ width, height: 820 });
      await page.waitForTimeout(300);
      const bad = await page.evaluate(() => {
        const table = document.querySelector(".app-layout .table"), body = document.createElement("tbody"), out = [];
        table.appendChild(body);
        for (const v of ["£7,600,000", "£30,000,000", "€250,000,000", "£9,999,999,999", "£60,000,000,000", "£150,000,000,000"]) {
          const tr = body.appendChild(document.createElement("tr"));
          for (const col of table.querySelectorAll("colgroup col")) {
            const cls = [...col.classList].find((c) => c.startsWith("col-")) || "", td = tr.appendChild(document.createElement("td"));
            td.className = cls === "col-value" ? valueCellClass(v) : cls;
            if (cls === "col-value") td.textContent = v;
          }
          const td = tr.querySelector(".td--value"), r = document.createRange();
          if (!td) { out.push("no value column"); break; }
          r.selectNodeContents(td);
          const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, text = r.getBoundingClientRect(), cell = td.getBoundingClientRect();
          if (lines !== 1 || text.right > cell.right || text.left < cell.left) out.push(`${v}: ${lines} lines`);
        }
        body.remove();
        return out;
      });
      assert.deepEqual(bad, [], `at ${width}px`);
    }
  } finally { await page.setViewportSize({ width: 1366, height: 820 }); }
});

test("with every optional column on, the titles stay readable and the table scrolls sideways", async () => {
  await closeDialogs();
  const was = await page.evaluate(() => { const v = lsGet(LS_TABLE_COLUMNS, null); lsSet(LS_TABLE_COLUMNS, [...OPTIONAL_COLUMNS]); renderRows(); applyColumnChoice("all"); return v; });
  try {
    for (const width of [1920, 1366, 1280, 1180, 1024]) {
      await page.setViewportSize({ width, height: 820 });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const th = (c) => document.querySelector(`.app-layout .table thead th.${c}`)?.offsetWidth || 0;
        return { title: th("col-title"), hidden: OPTIONAL_COLUMNS.filter((id) => !th("col-" + id)) };
      });
      assert.ok(r.title >= 155, `at ${width}px the title column is ${r.title}px wide`);
      assert.deepEqual(r.hidden, [], `at ${width}px a ticked column is missing`);
    }
  } finally {
    await page.evaluate((v) => { if (v === null) localStorage.removeItem(LS_TABLE_COLUMNS); else lsSet(LS_TABLE_COLUMNS, v); renderRows(); applyColumnChoice("all"); }, was);
    await page.setViewportSize({ width: 1366, height: 820 });
  }
});

test("on a phone every top-bar button is on screen and Logout can be reached", async () => {
  const from = errors.length;
  await closeDialogs();
  try {
    for (const width of [320, 390, 430, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(300);
      const off = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        // Support shows only when the support widget is on (SUPPORT_WIDGET_HOST)
        return ["btnUploadCustomTender", "btnMessageCenter", "btnCredits", "btnLangDropdown", "btnProfileDropdown"]
          .concat(document.getElementById("btnSupport")?.hidden === false ? ["btnSupport"] : [])
          .filter((id) => { const r = document.getElementById(id)?.getBoundingClientRect(); return !r || r.left < 0 || r.right > vw || r.width === 0; });
      });
      assert.deepEqual(off, [], `at ${width}px these top-bar buttons are off screen`);
      // a real tap where the account button is, as a phone user would (no scrolling the page sideways first)
      const at = await page.evaluate(() => { const r = document.getElementById("btnProfileDropdown").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(250);
      const logout = await page.evaluate(() => {
        const e = document.getElementById("btnLogout"), r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { inView: r.left >= 0 && r.right <= document.documentElement.clientWidth && r.top >= 0 && r.bottom <= innerHeight, top: !!hit && e.contains(hit) };
      });
      assert.ok(logout.inView && logout.top, `at ${width}px Logout can't be tapped: ${JSON.stringify(logout)}`);
      await page.keyboard.press("Escape");
      await page.mouse.click(5, 790);
      await page.waitForTimeout(150);
    }
  } finally {
    await page.setViewportSize({ width: 1366, height: 820 });
  }
  noNewErrors(from, "the phone-width top bar");
});

test("a long company name and a big credit balance push no top-bar button off the screen", async () => {
  const from = errors.length;
  await closeDialogs();
  try {
    for (const width of [320, 420, 421, 430, 480, 481, 560, 640, 641, 700, 760, 761, 800, 801, 900, 901, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(300);
      const off = await page.evaluate(() => {
        document.querySelector("#tfCompanyPill .tf-company-pill__v").textContent = "Buckinghamshire & Surrey Facilities Management Holdings Limited";
        const label = document.querySelector("#btnCredits .topbar-btn__credits-label");
        const number = [...label.querySelectorAll("*")].find((e) => !e.children.length && /^[\d,]+$/.test(e.textContent.trim()));
        if (!number) return ["the credits number was not found"];
        number.textContent = "12,480";
        const vw = document.documentElement.clientWidth;
        return ["btnUploadCustomTender", "btnMessageCenter", "btnCredits", "btnLangDropdown", "btnProfileDropdown"]
          .filter((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.left < 0 || r.right > vw || r.width === 0; });
      });
      assert.deepEqual(off, [], `at ${width}px these top-bar buttons are off screen`);
    }
  } finally {
    await page.setViewportSize({ width: 1366, height: 820 });
    await page.reload();   // the company's own name and balance again
    await page.waitForTimeout(1500);
  }
  noNewErrors(from, "the top bar with a long company name");
});

test("the page name in the top bar is never cut in the middle of a letter", async () => {
  const from = errors.length;
  await closeDialogs();
  try {
    for (const width of [761, 800, 860, 900, 901, 1024, 1100, 1101, 1125, 1180, 1240, 1280, 1366, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(200);
      const cut = await page.evaluate((wide) => {
        const bar = document.getElementById("tfCrumb"), name = bar.querySelector("b"), section = bar.querySelector("span"), was = name.textContent;
        const out = [];
        for (const text of [was, "Supplier intelligence", "Leveranciersinformatie"]) {
          name.textContent = text;
          const box = bar.getBoundingClientRect(), n = name.getBoundingClientRect(), s = section.getBoundingClientRect();
          // whole inside the bar; shortened only on a small tablet, and then with dots
          if (n.left < box.left - 1 || n.right > box.right + 1 || n.top < box.top - 1 || n.bottom > box.bottom + 1) out.push(`"${text}" sticks out`);
          if (name.scrollWidth > name.clientWidth && (wide || getComputedStyle(name).textOverflow !== "ellipsis")) out.push(`"${text}" is cut`);
          if (s.bottom > box.top + 1 && s.right > box.right + 1) out.push(`the section before "${text}" is cut`);
        }
        name.textContent = was;
        return out;
      }, width > 900);
      assert.deepEqual(cut, [], `at ${width}px`);
    }
  } finally {
    await page.setViewportSize({ width: 1366, height: 820 });
  }
  noNewErrors(from, "the page name at every width");
});
