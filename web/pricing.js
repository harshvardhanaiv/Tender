/** Pricing / billing page — matches main app chrome */
(function () {
  const params = new URLSearchParams(location.search);
  const flash = document.getElementById("flash");

  let csrf = sessionStorage.getItem("tf_csrf") || "";
  let userPlan = "free";
  let subStatus = "trialing";
  let hasStripeCustomer = false;
  let subscriptionLegacy = false;
  let billingInterval = null;

  const PLAN_LABELS = {
    free: "Free",
    standard: "Solo",
    advance: "Teams",
    solo: "Solo",
    teams: "Teams",
    pack: "Pay as you go",
  };

  // This page is public. Reading state (/api/me) as an anonymous visitor is normal, so it
  // passes {anonymousOk: true}; anything that needs an account (checkout, billing portal)
  // sends the visitor to sign in instead.
  async function api(path, opts = {}) {
    const { anonymousOk, ...fetchOpts } = opts;
    const headers = { "Content-Type": "application/json", ...(fetchOpts.headers || {}) };
    if (csrf && fetchOpts.method && fetchOpts.method !== "GET") headers["X-CSRF-Token"] = csrf;
    const res = await fetch(path, { ...fetchOpts, headers });
    if (res.status === 401) {
      if (!anonymousOk) location.href = "/login.html";
      return null;
    }
    return res.json();
  }

  function planLabel(plan) {
    return PLAN_LABELS[plan] || plan;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  // A dialog's message: plain text lines with a line break between them, drawn by React (DialogText) when it can, as
  // dialogTextHtml() in the app's js/app/13-format-dialogs.js draws it
  function drawDialogText(el, message) {
    const v = { lines: String(message ?? "").split("\n") };
    if (!(typeof window.TFDraw === "function" && window.TFDraw("dialogText", el, v))) el.innerHTML = v.lines.map(esc).join("<br>");
  }

  function showAlert(message, title = "Alert") {
    return new Promise((resolve) => {
      const modal = document.getElementById("customAlertModal");
      const titleEl = document.getElementById("customAlertTitle");
      const msgEl = document.getElementById("customAlertMessage");
      const btnOk = document.getElementById("btnCustomAlertOk");
      
      if (!modal || !msgEl || !btnOk) {
        window.alert(message);
        resolve();
        return;
      }
      
      if (titleEl) titleEl.innerText = title;
      drawDialogText(msgEl, message);
      
      modal.classList.remove("hidden");
      
      const cleanup = () => {
        modal.classList.add("hidden");
        btnOk.removeEventListener("click", onOk);
        document.removeEventListener("keydown", onKey);
      };
      
      const onOk = () => {
        cleanup();
        resolve();
      };
      
      const onKey = (e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          onOk();
        }
      };
      
      btnOk.addEventListener("click", onOk);
      document.addEventListener("keydown", onKey);
    });
  }

  function showConfirm(message, title = "Confirm") {
    return new Promise((resolve) => {
      const modal = document.getElementById("customConfirmModal");
      const titleEl = document.getElementById("customConfirmTitle");
      const msgEl = document.getElementById("customConfirmMessage");
      const btnOk = document.getElementById("btnCustomConfirmOk");
      const btnCancel = document.getElementById("btnCustomConfirmCancel");
      
      if (!modal || !msgEl || !btnOk || !btnCancel) {
        const res = window.confirm(message);
        resolve(res);
        return;
      }
      
      if (titleEl) titleEl.innerText = title;
      drawDialogText(msgEl, message);
      
      modal.classList.remove("hidden");
      
      const cleanup = () => {
        modal.classList.add("hidden");
        btnOk.removeEventListener("click", onOk);
        btnCancel.removeEventListener("click", onCancel);
        document.removeEventListener("keydown", onKey);
      };
      
      const onOk = () => {
        cleanup();
        resolve(true);
      };
      
      const onCancel = () => {
        cleanup();
        resolve(false);
      };
      
      const onKey = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onOk();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      };
      
      btnOk.addEventListener("click", onOk);
      btnCancel.addEventListener("click", onCancel);
      document.addEventListener("keydown", onKey);
    });
  }

  function showFlash(html, ok) {
    flash.textContent = html;   // every message is plain text
    flash.className = "pricing-flash " + (ok ? "pricing-flash--ok" : "pricing-flash--err");
    flash.style.display = "block";
  }

  async function confirmPayment(sessionId) {
    const data = await api("/api/billing/confirm", {
      method: "POST",
      body: JSON.stringify({ session_id: sessionId }),
    });
    if (data?.ok) {
      let msg = `Payment successful! You now have ${data.balance} credits.`;
      if (data.invoice_pdf) {
        const btnInv = document.getElementById("btnDownloadInvoice");
        if (btnInv) {
          btnInv.href = data.invoice_pdf;
          btnInv.style.display = "inline-flex";
        }
      }
      showFlash(msg, true);
      updateBalanceUI(data.balance, data.plan);
      return true;
    }
    if (data?.error) showFlash(data.error, false);
    return false;
  }

  let catalogData = null;

  function updateBalanceUI(balance, plan) {
    const bal = document.getElementById("balanceAmt");
    const planEl = document.getElementById("planName");
    const navBal = document.getElementById("navCreditAmt");
    const subText = document.getElementById("creditsSubText");
    if (plan) userPlan = plan;
    if (bal) bal.textContent = balance;
    if (navBal) navBal.textContent = balance;
    if (planEl && plan) planEl.textContent = planLabel(plan);
    if (subText) {
      const pLabel = planLabel(plan || userPlan);
      subText.textContent = `${balance} credits available on the ${pLabel} plan`;
    }
    if (catalogData) {
      renderPlans();
    }
  }

  function normalizePlanName(p) {
    if (!p) return "free";
    const s = String(p).toLowerCase().trim();
    if (s === "advance" || s === "teams" || s === "pro") return "advance";
    if (s === "standard" || s === "solo") return "standard";
    return s;
  }

  // ── Models and views (Phase 3 step 11). The plan and pack cards are plain data; React (PricingPage.tsx) draws the
  // same data when the screens file is loaded, otherwise the views below write the HTML these cards always had.
  // acct = {plan, legacy}: the visitor's plan and whether they are on the old billing plan.

  function isCurrentPlan(p, acct) {
    if (!acct.plan || acct.plan === "free" || p.mode !== "subscription") return false;
    return normalizePlanName(acct.plan) === normalizePlanName(p.plan) && !acct.legacy;
  }

  function subscriptionButton(p, acct) {
    if (acct.legacy && p.mode === "subscription") {
      return { label: "Cancel old plan first", disabled: true, current: false, action: "none" };
    }
    const isCurrent = isCurrentPlan(p, acct);
    const hasPaidPlan = acct.plan && acct.plan !== "free" && !acct.legacy;
    if (isCurrent) {
      return { label: "Current plan", disabled: true, current: true, action: "none" };
    }
    if (hasPaidPlan && p.mode === "subscription") {
      return { label: `Switch to ${p.label}`, disabled: false, current: false, action: "checkout" };
    }
    if (!p.available) {
      return { label: "Coming soon", disabled: true, current: false, action: "none" };
    }
    return { label: "Subscribe", disabled: false, current: false, action: "checkout" };
  }

  function planCardModel(p, featured, acct) {
    const btn = subscriptionButton(p, acct);
    // p.amount_gbp comes from /api/billing/catalog, which reads the live Stripe price by
    // price_id. Never hardcode a price here: a stale fallback shows customers a number we
    // will not charge. No struck-through "was" price: only the real price is shown.
    const hasPrice = Number.isFinite(Number(p.amount_gbp)) && Number(p.amount_gbp) > 0;
    const price = hasPrice ? String(p.amount_gbp) : "—";
    const clickable = !btn.current && !btn.disabled;
    return {
      id: String(p.id ?? ""),
      cls: "plan-card" + (featured ? " plan-card--featured" : "") + (btn.current ? " plan-card--current" : "")
        + (clickable ? " plan-card--clickable" : ""),
      clickable,
      action: btn.action,
      label: String(p.label ?? ""),
      badge: btn.current ? "current" : (featured ? "popular" : null),
      price: (hasPrice ? "£" : "") + price,
      features: p.plan === "standard" ? [
        `${p.credits} credits/month`,
        "Multi-portal search & live scraper",
        "AI fit score & tender analytics",
        "Standard email & deadline alerts"
      ] : [
        `${p.credits} credits/month`,
        "Everything in Solo, with more credits each month",
        "Full AI proposal & bid writer suite",
        "Priority alerts & dedicated support"
      ],
      primary: !!featured,
      disabled: btn.disabled,
      button: btn.label === "Subscribe" && hasPrice ? `Subscribe — £${price}/mo + taxes` : btn.label,
    };
  }

  /** The subscription cards in order (Solo, then Teams), or null before the catalog has arrived */
  function plansModel(catalog, acct) {
    if (!catalog) return null;
    const order = { standard: 1, advance: 2 };
    const subs = (catalog.subscriptions || []).slice().sort((a, b) => (order[a.plan] || 9) - (order[b.plan] || 9));
    return { cards: subs.map((p) => planCardModel(p, p.plan === "advance", acct)) };
  }

  function packCardModel(p) {
    return { id: String(p.id ?? ""), available: !!p.available, label: String(p.label ?? ""), price: `£${p.amount_gbp}`, credits: `${p.credits}` };
  }

  function packsModel(catalog) {
    return catalog ? { cards: (catalog.packs || []).map(packCardModel) } : null;
  }

  const TICK = `
          <svg class="feature-checkbox" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="4" ry="4" fill="none" stroke="#22c55e"></rect>
            <path d="M9 12l2 2 4-4" stroke="#22c55e"></path>
          </svg>`;

  function cardOpen(cls, clickable, id, action) {
    return `<div class="${cls}"` + (clickable ? ` data-plan="${esc(id)}" data-action="${esc(action)}"` : "") + ">";
  }

  function planCardViewHtml(m) {
    const badge = m.badge === "current" ? '<span class="plan-card__badge">Current</span>'
      : m.badge === "popular" ? '<span class="plan-card__badge" style="background:#2563eb;color:#fff;">Popular</span>' : "";
    return cardOpen(m.cls, m.clickable, m.id, m.action) + `
      <h3>
        ${esc(m.label)}
        ${badge}
      </h3>
      <div class="plan-card__price">
        ${esc(m.price)}<span>/mo + taxes</span>
      </div>
      <div class="plan-card__price-sub">Billed monthly &middot; cancel any time</div>
      <ul class="plan-card__features" style="margin-bottom: 20px;">
        ${m.features.map((f) => `
        <li>${TICK}
          ${esc(f)}
        </li>`).join("")}
      </ul>
      <div style="margin-top: auto;">
        <button type="button" class="btn ${m.primary ? "btn--primary" : "btn--secondary"}" style="width: 100%; border-radius: 8px; font-weight: 600; padding: 10px 16px; cursor: pointer;" ${m.disabled ? "disabled" : ""}>
          ${esc(m.button)}
        </button>
      </div></div>`;
  }

  function packCardViewHtml(m) {
    return cardOpen("plan-card" + (m.available ? " plan-card--clickable" : ""), m.available, m.id, "checkout") + `
      <h3>${esc(m.label)}</h3>
      <div class="plan-card__price">${esc(m.price)}</div>
      <ul class="plan-card__features">
        <li>${TICK}
          ${esc(m.credits)} credits added instantly
        </li>
        <li>${TICK}
          Works with any plan
        </li>
      </ul>
      ${!m.available ? '<div style="font-size:12px;color:var(--muted);margin-top:0.25rem">Coming soon</div>' : ""}</div>`;
  }

  function plansViewHtml(m) { return m.cards.map(planCardViewHtml).join(""); }
  function packsViewHtml(m) { return m.cards.map(packCardViewHtml).join(""); }

  window.TFPricing = { plansModel, packsModel, plansViewHtml, packsViewHtml, planCardModel, packCardModel };
  // Loaded by a test with no page: only the models and views above are wanted.
  if (!document.getElementById("planGrid")) return;

  function acctNow() { return { plan: userPlan, legacy: subscriptionLegacy }; }

  // React draws into el when it can (true); before the screens file has arrived it starts loading it, the HTML is
  // written here, and the "tf:react-screens" listener below draws the same data again with React.
  function draw(name, el, m, html) {
    if (!el || !m) return;
    if (!(typeof window.TFDraw === "function" && window.TFDraw(name, el, m))) el.innerHTML = html(m);
  }

  function renderPlans() {
    draw("pricingPlans", document.getElementById("planGrid"), plansModel(catalogData, acctNow()), plansViewHtml);
  }

  function renderPacks() {
    draw("pricingPacks", document.getElementById("packGrid"), packsModel(catalogData), packsViewHtml);
  }

  // islands.js is a module, so it can start after the catalog has been drawn: "tf:react-ready" (React's door is open)
  // draws again, which fetches the screens file, and "tf:react-screens" (it has arrived) draws with React.
  window.addEventListener("tf:react-ready", () => { renderPlans(); renderPacks(); });
  window.addEventListener("tf:react-screens", () => { renderPlans(); renderPacks(); });

  async function openPortal() {
    const data = await api("/api/billing/portal", { method: "POST", body: "{}" });
    if (data?.url) location.href = data.url;
    else if (data?.error) await showAlert(data.error);
  }

  async function checkout(planId) {
    const plans = (catalogData && catalogData.subscriptions) || [];
    const target = plans.find((p) => p.id === planId);
    const weight = { free: 0, standard: 1, advance: 2 };
    if (target && weight[normalizePlanName(target.plan)] < weight[normalizePlanName(userPlan)]) {
      const ok = await showConfirm(
        `You keep ${planLabel(userPlan)} until the end of this billing period. From then you pay £${target.amount_gbp} + taxes a month and get ${target.credits} credits a month.`,
        `Switch to ${target.label}?`);
      if (!ok) return;
    }
    const data = await api("/api/billing/checkout", {
      method: "POST",
      body: JSON.stringify({ plan: planId }),
    });
    if (data?.url) location.href = data.url;
    else if (data?.error) await showAlert(data.error);
  }

  async function cancelSubscription() {
    if (!await showConfirm("Cancel your subscription now? You can subscribe again immediately after.")) return;
    const data = await api("/api/billing/cancel", { method: "POST", body: "{}" });
    if (data?.ok) {
      showFlash("Subscription cancelled. Choose a plan below to subscribe again.", true);
      subscriptionLegacy = false;
      subStatus = "canceled";
      userPlan = "free";
      document.getElementById("legacyBanner").style.display = "none";
      document.getElementById("switchHint").style.display = "none";
      document.getElementById("btnPortal").style.display = "none";
      document.getElementById("planName").textContent = planLabel("free");
      renderPlans();
    } else if (data?.error) {
      showFlash(data.error, false);
    }
  }

  document.getElementById("btnCancelLegacy")?.addEventListener("click", cancelSubscription);
  document.getElementById("btnDismissLegacy")?.addEventListener("click", () => {
    document.getElementById("legacyBanner").style.display = "none";
  });

  document.getElementById("btnPortal")?.addEventListener("click", openPortal);

  document.getElementById("btnThemeToggle")?.addEventListener("click", () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    if (next === "light") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", "dark");
    try { localStorage.setItem("tf_theme", next); } catch (e) { /* ignore */ }
    document.getElementById("btnThemeToggle").textContent = next === "dark" ? "☀️" : "🌙";
  });

  if (params.get("success")) {
    const sessionId = params.get("session_id");
    showFlash(sessionId ? "Confirming payment…" : "Payment successful! Credits will appear shortly.", true);
  } else if (params.get("switched")) {
    showFlash("Subscription plan updated successfully!", true);
  } else if (params.get("downgraded")) {
    const pKey = params.get("plan") || "standard";
    const pName = planLabel(pKey);
    showFlash(`Plan downgrade scheduled! Your current plan remains active until the end of your current billing cycle. On your next billing date, your subscription will automatically renew on the ${pName} plan.`, true);
  } else if (params.get("cancelled")) {
    showAlert("Checkout process was cancelled. No charges were made to your account.\n\nYou can subscribe or purchase top-up credits whenever you are ready.", "Checkout Cancelled");
  }

  async function init() {
    const themeBtn = document.getElementById("btnThemeToggle");
    if (themeBtn && document.documentElement.getAttribute("data-theme") === "dark") {
      themeBtn.textContent = "☀️";
    }

    // Restore cached state instantly for 0ms render
    try {
      const cachedMe = JSON.parse(sessionStorage.getItem("tf_me_cache") || "null");
      const cachedCat = JSON.parse(sessionStorage.getItem("tf_catalog_cache") || "null");
      if (cachedMe) {
        userPlan = cachedMe.plan || "free";
        subStatus = cachedMe.subscription_status || "trialing";
        hasStripeCustomer = !!cachedMe.has_stripe_customer;
        subscriptionLegacy = !!cachedMe.subscription_legacy;
        updateBalanceUI(cachedMe.balance ?? 0, userPlan);
        document.getElementById("planName").textContent = planLabel(userPlan);
      }
      if (cachedCat) {
        catalogData = cachedCat;
        renderPlans();
      }
    } catch (e) { /* ignore cache errors */ }

    // Fetch user & billing catalog in parallel
    const mePromise = api("/api/me", { anonymousOk: true }).then(me => {
      if (me?.csrf_token) {
        csrf = me.csrf_token;
        sessionStorage.setItem("tf_csrf", csrf);
      }
      if (me?.ok) {
        try { sessionStorage.setItem("tf_me_cache", JSON.stringify(me)); } catch (e) {}
        userPlan = me.plan || "free";
        subStatus = me.subscription_status || "trialing";
        hasStripeCustomer = !!me.has_stripe_customer;
        subscriptionLegacy = !!me.subscription_legacy;
        billingInterval = me.billing_interval || null;
        document.getElementById("balanceBar").style.display = "block";
        window.loadSupportWidget?.();
        updateBalanceUI(me.balance ?? 0, userPlan);
        document.getElementById("planName").textContent = planLabel(userPlan);
        if (subscriptionLegacy) {
          // the page's HTML says nothing about an old plan until the account has one (Release 10 re-test)
          const legacy = document.getElementById("legacyText");
          const head = document.createElement("strong");
          head.textContent = "Old billing plan detected.";
          legacy.replaceChildren(head, " Plan switching won't prorate correctly until you cancel and subscribe again.");
          document.getElementById("legacyBanner").style.display = "block";
        } else if (subStatus === "active" || hasStripeCustomer) {
          document.getElementById("btnPortal").style.display = "inline-flex";
          document.getElementById("switchHint").style.display = "block";
        }
        // /api/me no longer asks Stripe for the latest invoice (16 Dec, PR #140: it made every page wait), so the
        // Download Invoice button reads it from the billing status, after the page has drawn (live retest 16 Dec, 2.3)
        if (hasStripeCustomer) {
          api("/api/billing/status", { anonymousOk: true }).then(status => {
            const btnInv = document.getElementById("btnDownloadInvoice");
            if (btnInv && status?.invoice_pdf) {
              btnInv.href = status.invoice_pdf;
              btnInv.style.display = "inline-flex";
            }
          }).catch(() => {});
        }
        renderPlans();
      }
    });

    // Re-test 23 Nov pm: logged out, the prices stayed "...". A failed or empty catalog (network error, 5xx, no plans) now
    // falls back to the same text, and the catalog is read without sending the visitor to sign in.
    const _priceFallback = () => document.querySelectorAll(".plan-card__price-loading").forEach(el => { el.textContent = "Price shown at checkout"; });
    const _priceTimer = setTimeout(_priceFallback, 8000);
    const catPromise = api("/api/billing/catalog", { anonymousOk: true }).catch(() => null).then(cat => {
      clearTimeout(_priceTimer);
      if (!cat || !(cat.subscriptions || []).length) _priceFallback();
      if (cat) {
        try { sessionStorage.setItem("tf_catalog_cache", JSON.stringify(cat)); } catch (e) {}
        catalogData = cat;
        renderPlans();
        renderPacks();
      }
    });

    await Promise.all([mePromise, catPromise]);

    const sessionId = params.get("session_id");
    if (params.get("success") && sessionId) {
      await confirmPayment(sessionId);
    }

    document.body.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-plan]");
      if (!btn || btn.disabled) return;
      const action = btn.dataset.action || "checkout";
      if (action === "portal") openPortal();
      else if (action === "checkout") checkout(btn.dataset.plan);
    });
  }

  init();
})();
