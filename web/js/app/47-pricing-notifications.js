// ── EMAIL & NOTIFICATION SETTINGS (Inside My Profile Modal) ──────────────────────

function setupProfileEmailSettings() {
  const btnAddRecipient = document.getElementById("btnAddRecipientEmail");
  if (btnAddRecipient && !btnAddRecipient.dataset.bound) {
    btnAddRecipient.dataset.bound = "true";
    btnAddRecipient.addEventListener("click", addNotificationRecipient);
  }

  const inputRecipient = document.getElementById("txtAddRecipientEmail");
  if (inputRecipient && !inputRecipient.dataset.bound) {
    inputRecipient.dataset.bound = "true";
    inputRecipient.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addNotificationRecipient();
      }
    });
  }
}

// ── PRICING & PLANS MODAL OVERLAY LOGIC ───────────────────────────────────────

let _pricingCatalogData = null;

function closePricingModal() {
  $("pricingModal")?.classList.add("hidden");
}

function openPricingModal() {
  const modal = $("pricingModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  renderPricingModalContent();
}

// The plan's monthly credits: what is left of the ones added last, or since when none have come in. Same rule as
// allowanceMeter() in frontend/src/billing/plans.ts. null: nothing to show.
function monthlyAllowanceView(allowance, balance, last) {
  if (!(allowance > 0) || balance == null || last === undefined) return null;
  if (last && last.current) {
    const received = Number(last.received) || 0, left = Math.max(0, Math.min(Number(last.left) || 0, received));
    return { label: "Remaining of monthly allowance", text: `${left.toLocaleString()} of ${received.toLocaleString()}`,
      percent: Math.max(2, received ? (left / received) * 100 : 0), note: "" };
  }
  const day = last ? billingDay(last.added_on) : "";
  return { label: "Monthly allowance", text: `${allowance.toLocaleString()} credits`, percent: null,
    note: day ? `Monthly credits were last added on ${day}.` : "No monthly credits have been added yet." };
}

async function renderPricingModalContent() {
  const planGrid = $("pricingModalPlanGrid");
  const packGrid = $("pricingModalPackGrid");
  const balAmt = $("pricingModalBalanceAmt");
  const planName = $("pricingModalPlanName");
  const planBadge = $("pricingModalPlanBadge");
  const btnPortal = $("btnPricingPortal");

  // Read the account first: opened by address or straight after paying, state is empty or old.
  await refreshCredits();

  const currentPlan = state.plan || "free";
  // "Advance"/"Standard" are the internal plan keys billing/config code uses; every user-facing
  // label on this modal must show the marketing names ("Teams"/"Solo") instead, or the balance
  // line above the plan cards ends up naming a plan that isn't the one shown as "Current plan".
  const isPro = currentPlan === "advance" || currentPlan === "teams";
  const isStandard = currentPlan === "standard" || currentPlan === "solo";
  const currentPlanLabel = isPro ? "Teams" : (isStandard ? "Solo" : "Free");
  if (btnPortal) {
    if (currentPlan !== "free") {
      btnPortal.style.display = "inline-flex";
      btnPortal.classList.remove("hidden");
      if (!btnPortal.dataset.bound) {
        btnPortal.dataset.bound = "true";
        btnPortal.addEventListener("click", openPricingPortal);
      }
    } else {
      btnPortal.style.display = "none";
      btnPortal.classList.add("hidden");
    }
  }

  // Phase 3: in the built app React draws the whole body (frontend/src/screens/Billing.tsx); the code below is the
  // fallback for the source pages or when the React part did not load.
  const body = $("pricingModal")?.querySelector(".bl-body");
  if (body && window.TFReact && typeof window.TFReact.mountBilling === "function") {
    try {
      await window.TFReact.mountBilling(body, {
        account: {
          balance: state.creditBalance != null ? Number(state.creditBalance) : null,
          plan: currentPlan,
          pendingChange: state.pendingChange || null,
          periodEnd: state.periodEnd || "",
          nextExpiry: state.nextExpiry || null,
          monthlyAllowance: state.monthlyAllowance,
          proposalCost: Number(state.creditCosts && state.creditCosts.proposal) || 0,
        },
        confirm: (msg, title, opts) => window.showConfirm(msg, title, opts),
        alert: (msg) => window.showAlert(msg),
        go: (url) => { window.location.href = url; },
      });
      return;
    } catch (e) { console.warn("Billing: React part did not load, using the built-in screen", e); }
  }
  if (!body || !body.querySelector("#pricingModalPlanGrid")) return;
  loadCreditHistory();
  if (balAmt) balAmt.textContent = state.creditBalance != null ? state.creditBalance.toLocaleString() : "—";
  if (planName) planName.textContent = currentPlanLabel;
  if (planBadge) {
    planBadge.textContent = currentPlanLabel;
    planBadge.className = `plan-badge ${isPro ? "plan-badge--pro" : (isStandard ? "plan-badge--standard" : "plan-badge--free")}`;
  }

  // Fetch billing catalog if not cached
  if (!_pricingCatalogData) {
    try {
      const res = await fetch("/api/billing/catalog");
      if (res.ok) {
        _pricingCatalogData = await res.json();
      }
    } catch (e) {
      console.error("Failed to fetch billing catalog", e);
    }
  }

  const catalog = _pricingCatalogData || {
    subscriptions: [
      { id: "plan_solo_monthly", plan: "standard", label: "Solo", mode: "subscription", amount_gbp: 59.99, credits: 500, available: true },
      { id: "plan_teams_monthly", plan: "advance", label: "Teams", mode: "subscription", amount_gbp: 119.99, credits: 1500, available: true }
    ],
    packs: [
      { id: "pack_50", label: "50 Credits", amount_gbp: 10.00, credits: 50, available: true },
      { id: "pack_150", label: "150 Credits", amount_gbp: 25.00, credits: 150, available: true },
      { id: "pack_500", label: "500 Credits", amount_gbp: 75.00, credits: 500, available: true }
    ]
  };

  function norm(p) {
    if (!p) return "free";
    const s = String(p).toLowerCase().trim();
    if (s === "advance" || s === "teams" || s === "pro") return "advance";
    if (s === "standard" || s === "solo") return "standard";
    return s;
  }

  const userPlanNorm = norm(currentPlan);
  const subs = catalog.subscriptions || [];

  const expiryDays = Number(catalog.credit_expiry_days) || 90;
  const expiryNote = $("pricingModalExpiryNote");
  if (expiryNote) expiryNote.textContent = `One-off packs. Credits expire ${expiryDays} days after they are added.`;

  const nextExpiry = $("pricingModalNextExpiry");
  if (nextExpiry) {
    const amount = Number(state.nextExpiry && state.nextExpiry.amount) || 0;
    const day = billingDay(String((state.nextExpiry && state.nextExpiry.expires_at) || "").slice(0, 10));
    nextExpiry.hidden = !(amount > 0 && day);
    nextExpiry.textContent = amount > 0 && day ? `${amount.toLocaleString()} ${amount === 1 ? "credit expires" : "credits expire"} on ${day}` : "";
  }

  const pending = state.pendingChange;
  const pendingNorm = pending ? norm(pending.plan) : "";
  const pendingNote = $("pricingModalPending");
  if (pendingNote) {
    pendingNote.hidden = !pending;
    pendingNote.textContent = pending
      ? `Your plan changes to ${planDisplayName(pending.plan)} on ${billingDay(pending.date)}. You keep ${planDisplayName(currentPlan)} until then.`
      : "";
  }
  const planWeight = { free: 0, standard: 1, advance: 2 };

  // Monthly allowance meter: what is left of the plan's credits added last
  const meter = $("pricingModalMeter");
  const curSub = subs.find((p) => userPlanNorm !== "free" && norm(p.plan) === userPlanNorm);
  const allowance = curSub ? Number(curSub.credits) || 0 : 0;
  if (meter) {
    const view = monthlyAllowanceView(allowance, state.creditBalance, state.monthlyAllowance);
    meter.hidden = !view;
    if (view) {
      $("pricingModalMeterLabel").textContent = view.label;
      $("pricingModalMeterText").textContent = view.text;
      $("pricingModalMeterFill").parentElement.hidden = view.percent == null;
      $("pricingModalMeterFill").style.width = (view.percent || 0) + "%";
      $("pricingModalMeterNote").hidden = !view.note;
      $("pricingModalMeterNote").textContent = view.note;
    }
  }

  if (planGrid) {
    planGrid.innerHTML = "";
    subs.forEach((p) => {
      const cardPlanNorm = norm(p.plan);
      const isCurrent = userPlanNorm !== "free" && userPlanNorm === cardPlanNorm;
      const isFeatured = p.plan === "advance" || p.label === "Teams";
      const hasActiveSub = userPlanNorm !== "free";

      let btnLabel = "Subscribe";
      let btnDisabled = false;
      let action = "checkout";
      let change = "";

      if (pending && isCurrent) {
        btnLabel = `Keep ${p.label}`;
        change = "keep";
      } else if (isCurrent) {
        btnLabel = "Current plan";
        btnDisabled = true;
        action = "none";
      } else if (pending && cardPlanNorm === pendingNorm) {
        btnLabel = `Starts ${billingDay(pending.date)}`;
        btnDisabled = true;
        action = "none";
      } else if (hasActiveSub && p.mode === "subscription") {
        btnLabel = `Switch to ${p.label}`;
        if (planWeight[cardPlanNorm] < planWeight[userPlanNorm]) change = "downgrade";
      }

      // p.amount_gbp comes from /api/billing/catalog, which reads the live Stripe price by
      // price_id — these hardcoded values are only the last-resort fallback if that field is
      // ever missing, so keep them matching the net, ex-VAT price.
      const priceVal = p.amount_gbp || (p.plan === "standard" ? "49.99" : "99.99");
      // What a credit buys, from the live per-action cost the server reports (no hard-coded figures).
      const propCost = Number(state.creditCosts && state.creditCosts.proposal) || 0;
      const planCredits = Number(p.credits) || 0;
      const creditNote = propCost > 0 && planCredits > 0
        ? `One bid proposal costs ${propCost} credits, so about ${Math.floor(planCredits / propCost)} a month`
        : "";

      const featuresList = p.plan === "standard" ? [
        `${p.credits} credits/month`,
        ...(creditNote ? [creditNote] : []),
        "Multi-portal search & live scraper",
        "AI fit score & tender analytics",
        "Standard email & deadline alerts"
      ] : [
        `${p.credits} credits/month`,
        ...(creditNote ? [creditNote] : []),
        "Everything in Solo, with more credits each month",
        "Full AI proposal & bid writer suite",
        "Priority alerts & dedicated support"
      ];

      const div = document.createElement("div");
      div.className = "bl-card bl-plan" + (isFeatured ? " plan-card--featured" : "") + (isCurrent ? " bl-card--current" : "");
      div.innerHTML = `
        <div class="bl-plan__top">
          <h3>${esc(p.label)}</h3>
          ${isCurrent ? '<span class="bl-tag bl-tag--green">Current</span>' : ""}
        </div>
        <div class="bl-price"><b>£${priceVal}</b> <span>per month + taxes</span></div>
        <ul>${featuresList.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
        <button type="button" class="bl-btn ${isCurrent && !change ? "bl-btn--muted" : (isFeatured ? "bl-btn--gold" : "bl-btn--dark")} btn-pricing-action" data-plan="${esc(p.id)}" data-action="${action}" data-change="${change}" data-label="${esc(p.label)}" data-price="${esc(String(priceVal))}" data-credits="${esc(String(p.credits))}" ${btnDisabled ? "disabled" : ""}>${esc(btnLabel)}</button>
      `;
      planGrid.appendChild(div);
    });
  }

  if (packGrid) {
    packGrid.innerHTML = "";
    const packs = catalog.packs || [];
    const perCredit = (pk) => (Number(pk.amount_gbp) / Number(pk.credits)) || Infinity;
    const best = packs.length > 1 ? packs.reduce((a, c) => (perCredit(c) < perCredit(a) ? c : a), packs[0]) : null;
    const buy = $("btnBuySelectedPack");
    const select = (pk) => {
      packGrid.querySelectorAll(".bl-pack").forEach((el) => el.classList.toggle("is-on", el.dataset.pack === pk.id));
      if (buy) {
        buy.disabled = false;
        buy.dataset.plan = pk.id;
        buy.textContent = `Buy ${Number(pk.credits).toLocaleString()} credits for £${pk.amount_gbp}`;
      }
    };
    packs.forEach((pack) => {
      const pDiv = document.createElement("button");
      pDiv.type = "button";
      pDiv.className = "bl-card bl-pack";
      pDiv.dataset.pack = pack.id;
      pDiv.innerHTML = `
        ${best && best.id === pack.id ? '<span class="bl-tag">Best value</span>' : ""}
        <b class="bl-pack__n">${Number(pack.credits).toLocaleString()}</b>
        <span class="bl-pack__u">credits</span>
        <b class="bl-pack__p">£${pack.amount_gbp}</b>
        <span class="bl-pack__pc">${(perCredit(pack) * 100).toFixed(1)}p per credit</span>
      `;
      pDiv.addEventListener("click", () => { packGrid.dataset.picked = pack.id; select(pack); });
      packGrid.appendChild(pDiv);
    });
    // a pack the customer picked stays chosen when the screen is drawn again (as in Billing.tsx)
    if (packs.length) select(packs.find((pk) => pk.id === packGrid.dataset.picked) || packs[Math.min(1, packs.length - 1)]);
  }

  // Handle plan & pack action clicks
  const modalContainer = $("pricingModal");
  if (modalContainer && !modalContainer.dataset.actionBound) {
    modalContainer.dataset.actionBound = "true";
    modalContainer.addEventListener("click", async (e) => {
      const btn = e.target.closest(".btn-pricing-action");
      if (!btn || btn.disabled) return;
      const planId = btn.dataset.plan;
      const action = btn.dataset.action;
      if (action === "checkout" && planId) {
        if (btn.dataset.change === "downgrade") {
          const now = planDisplayName(state.plan);
          const until = billingDay(state.periodEnd) || "the end of this billing period";
          const ok = await window.showConfirm(
            `You keep ${now} until ${until}. From then you pay £${btn.dataset.price} + taxes a month and get ${btn.dataset.credits} credits a month. Credits you already have are not removed.`,
            `Switch to ${btn.dataset.label}?`,
            { okText: `Switch to ${btn.dataset.label}`, cancelText: `Keep ${now}`, danger: false });
          if (!ok) return;
        }
        btn.disabled = true;
        btn.textContent = "⏳ Redirecting to Checkout...";
        try {
          const res = await fetch("/api/billing/checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ plan: planId })
          });
          const data = await res.json();
          if (data?.url) {
            window.location.href = data.url;
          } else {
            btn.disabled = false;
            btn.textContent = "Try again";
            window.showAlert(data?.error || "Checkout failed");
          }
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Try again";
          window.showAlert("Network error starting checkout: " + err.message);
        }
      }
    });
  }
}

async function openPricingPortal() {
  const btn = $("btnPricingPortal");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ Opening...";
  }
  try {
    const res = await fetch("/api/billing/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    });
    const data = await res.json();
    if (btn) {
      btn.disabled = false;
      btn.textContent = "⚙️ Manage Subscription";
    }
    if (data?.url) {
      window.location.href = data.url;
    } else {
      window.showAlert(data?.error || "Could not open billing portal");
    }
  } catch (err) {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "⚙️ Manage Subscription";
    }
    window.showAlert("Error opening portal: " + err.message);
  }
}

let _currentRecipients = [];

// The notification recipients (Settings): { rows: [{ email, status: "verified" | "bounced" | "expired" | "unverified",
// reason }] }; no rows reads "No notification recipients configured.". React draws it in the built app (Recipients in
// frontend/src/screens/Recipients.tsx); the code below wires the code boxes and buttons after each draw.
function recipientsModel(recipients) {
  return {
    rows: (recipients || []).map(r => ({
      email: String(r.email ?? ""),
      status: r.verified ? "verified" : r.hard_bounced ? "bounced" : r.is_expired ? "expired" : "unverified",
      reason: String(r.bounce_reason || "Mailbox unavailable / rejected"),
    })),
  };
}

function recipientsHtml(m) {
  if (!m.rows.length) return `<div style="font-size:12px; color:var(--muted); font-style:italic; padding:6px 0;">No notification recipients configured.</div>`;
  return m.rows.map(r => {
    const isVerified = r.status === "verified";
    const isBounced = r.status === "bounced";
    const isExpired = r.status === "expired";

    let badgeHtml = "";
    if (isVerified) {
      badgeHtml = `<span style="background:#dcfce7; color:#15803d; border:1px solid #bbf7d0; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; display:inline-flex; align-items:center; gap:4px;">✓ Verified</span>`;
    } else if (isBounced) {
      badgeHtml = `<span style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; display:inline-flex; align-items:center; gap:4px;" title="${esc(r.reason)}">⛔ Undeliverable</span>`;
    } else if (isExpired) {
      badgeHtml = `<span style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; display:inline-flex; align-items:center; gap:4px;">⚠ Code Expired</span>`;
    } else {
      badgeHtml = `<span style="background:#fef3c7; color:#b45309; border:1px solid #fde68a; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; display:inline-flex; align-items:center; gap:4px;">⌛ Unverified</span>`;
    }

    let actionsHtml = `
      <button type="button" class="btn btn--ghost btn-delete-recipient" data-email="${esc(r.email)}" style="font-size:11px; padding:4px 8px; height:auto; color:#ef4444;" title="Remove recipient">🗑️ Remove</button>
    `;

    let otpPanelHtml = "";
    if (!isVerified) {
      otpPanelHtml = `
        <div class="otp-verification-panel" data-email="${esc(r.email)}" style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:6px;">
          <div style="font-size:11px; color:var(--muted); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px;">
            <span>Enter the <strong>4-digit code</strong> sent to your email:</span>
            ${isBounced ? `<span style="color:#ef4444; font-weight:600;">Address rejected (550 5.1.1)</span>` : (isExpired ? `<span style="color:#ef4444; font-weight:600;">Code expired — request a new one</span>` : `<span style="color:#b45309;">Valid for 10 minutes</span>`)}
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <div class="otp-box-row" data-email="${esc(r.email)}">
              <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit-input" data-box="0" autocomplete="one-time-code">
              <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit-input" data-box="1">
              <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit-input" data-box="2">
              <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" class="otp-digit-input" data-box="3">
            </div>
            <button type="button" class="btn btn--primary btn-submit-otp" data-email="${esc(r.email)}" style="font-size:11px; padding:6px 14px; height:36px; font-weight:600;">Verify Code</button>
            <button type="button" class="btn btn--secondary btn-resend-email-code" data-email="${esc(r.email)}" style="font-size:11px; padding:6px 12px; height:36px;">Resend</button>
          </div>
          <div class="otp-feedback" data-email="${esc(r.email)}" style="font-size:11.5px; font-weight:500; display:none;"></div>
        </div>
      `;
    }

    const cardClass = isVerified ? "recipient-card" : (isBounced ? "recipient-card recipient-card--bounced" : "recipient-card recipient-card--unverified");

    return `
      <div class="${cardClass}">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
          <div style="display:flex; align-items:center; gap:8px; overflow:hidden;">
            <span style="font-size:12.5px; font-weight:600; color:var(--text); text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">${esc(r.email)}</span>
            ${badgeHtml}
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            ${actionsHtml}
          </div>
        </div>
        ${otpPanelHtml}
      </div>
    `;
  }).join("");
}

function renderEmailRecipientsList(recipients) {
  _currentRecipients = recipients || [];
  const container = document.getElementById("emailRecipientsList");
  if (!container) return;
  const m = recipientsModel(_currentRecipients);
  if (!window.TFDraw || !window.TFDraw("recipients", container, m)) container.innerHTML = recipientsHtml(m);
  if (!m.rows.length) return;

  // Wire OTP Inputs (auto-advance, backspace retreat, paste-to-fill)
  container.querySelectorAll(".otp-box-row").forEach(row => {
    const email = row.dataset.email;
    const inputs = Array.from(row.querySelectorAll(".otp-digit-input"));
    const verifyBtn = container.querySelector(`.btn-submit-otp[data-email="${CSS.escape(email)}"]`);

    inputs.forEach((input, idx) => {
      input.addEventListener("input", (e) => {
        const val = input.value.replace(/\D/g, "");
        input.value = val ? val.slice(-1) : "";
        if (input.value && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
          inputs[idx + 1].select();
        }
      });

      input.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !input.value && idx > 0) {
          inputs[idx - 1].focus();
        } else if (e.key === "Enter") {
          e.preventDefault();
          submitRecipientOTP(email);
        } else if (e.key === "ArrowLeft" && idx > 0) {
          inputs[idx - 1].focus();
        } else if (e.key === "ArrowRight" && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
      });

      input.addEventListener("paste", (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData("text") || "";
        const digits = text.trim().replace(/\D/g, "");
        if (digits) {
          inputs.forEach((inp, i) => {
            inp.value = digits[i] || "";
          });
          if (digits.length >= 4) {
            if (verifyBtn) verifyBtn.focus();
          } else {
            inputs[Math.min(digits.length, inputs.length - 1)].focus();
          }
        }
      });
    });
  });

  container.querySelectorAll(".btn-submit-otp").forEach(btn => {
    btn.addEventListener("click", () => submitRecipientOTP(btn.dataset.email));
  });

  container.querySelectorAll(".btn-resend-email-code").forEach(btn => {
    btn.addEventListener("click", () => resendRecipientVerificationCode(btn.dataset.email));
  });

  container.querySelectorAll(".btn-delete-recipient").forEach(btn => {
    btn.addEventListener("click", () => deleteNotificationRecipient(btn.dataset.email));
  });
}

async function submitRecipientOTP(email) {
  const container = document.getElementById("emailRecipientsList");
  if (!container) return;
  const row = container.querySelector(`.otp-box-row[data-email="${CSS.escape(email)}"]`);
  const feedback = container.querySelector(`.otp-feedback[data-email="${CSS.escape(email)}"]`);
  const verifyBtn = container.querySelector(`.btn-submit-otp[data-email="${CSS.escape(email)}"]`);

  if (!row) return;
  const inputs = Array.from(row.querySelectorAll(".otp-digit-input"));
  const code = inputs.map(i => i.value.trim()).join("");

  if (code.length !== 4) {
    if (feedback) {
      feedback.style.display = "block";
      feedback.style.color = "#dc2626";
      feedback.textContent = "Please enter all 4 digits of the code.";
    }
    inputs.find(i => !i.value)?.focus();
    return;
  }

  if (verifyBtn) verifyBtn.disabled = true;
  if (feedback) {
    feedback.style.display = "block";
    feedback.style.color = "#2563eb";
    feedback.textContent = "Verifying code...";
  }

  try {
    const res = await fetch("/api/email-settings/recipients/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code })
    });
    const data = await res.json();
    if (verifyBtn) verifyBtn.disabled = false;
    if (data.ok) {
      cpShowToast(data.message || "Email verified successfully!", "success");
      await loadProfileEmailSettings();
    } else {
      if (feedback) {
        feedback.style.display = "block";
        feedback.style.color = "#dc2626";
        feedback.textContent = data.error || "Verification failed";
      }
      cpShowToast(data.error || "Verification failed", "error");
    }
  } catch (err) {
    if (verifyBtn) verifyBtn.disabled = false;
    if (feedback) {
      feedback.style.display = "block";
      feedback.style.color = "#dc2626";
      feedback.textContent = "Error: " + err.message;
    }
    cpShowToast("Error verifying code: " + err.message, "error");
  }
}

async function addNotificationRecipient() {
  const input = document.getElementById("txtAddRecipientEmail");
  const btn = document.getElementById("btnAddRecipientEmail");
  const email = (input ? input.value : "").trim().toLowerCase();
  if (!email || !email.includes("@") || !email.includes(".")) {
    cpShowToast("Please enter a valid email address.", "error");
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/email-settings/recipients/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    if (btn) btn.disabled = false;
    if (data.ok) {
      if (input) input.value = "";
      cpShowToast(data.message || "4-digit verification code sent!", "success");
      await loadProfileEmailSettings();
      // Auto-focus first OTP box
      setTimeout(() => {
        const firstBox = document.querySelector(`.otp-box-row[data-email="${CSS.escape(email)}"] .otp-digit-input`);
        if (firstBox) firstBox.focus();
      }, 100);
    } else {
      cpShowToast(data.error || "Failed to add recipient", "error");
    }
  } catch (err) {
    if (btn) btn.disabled = false;
    cpShowToast("Error adding recipient: " + err.message, "error");
  }
}

async function resendRecipientVerificationCode(email) {
  const container = document.getElementById("emailRecipientsList");
  const feedback = container?.querySelector(`.otp-feedback[data-email="${CSS.escape(email)}"]`);
  try {
    const res = await fetch("/api/email-settings/recipients/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    if (data.ok) {
      cpShowToast(data.message || `4-digit verification code resent to ${email}`, "success");
      if (feedback) {
        feedback.style.display = "block";
        feedback.style.color = "#16a34a";
        feedback.textContent = `New code sent to ${email}. Valid for 10 minutes.`;
      }
      await loadProfileEmailSettings();
    } else {
      if (feedback) {
        feedback.style.display = "block";
        feedback.style.color = "#dc2626";
        feedback.textContent = data.error || "Failed to resend code";
      }
      cpShowToast(data.error || "Failed to resend verification code", "error");
    }
  } catch (err) {
    cpShowToast("Error resending code: " + err.message, "error");
  }
}

async function deleteNotificationRecipient(email) {
  if (!(await window.showConfirm(`Are you sure you want to remove '${email}' from your notification list?`, "Remove recipient"))) return;

  try {
    const res = await fetch("/api/email-settings/recipients", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    if (data.ok) {
      cpShowToast(data.message || "Recipient removed", "success");
      await loadProfileEmailSettings();
    } else {
      cpShowToast(data.error || "Failed to remove recipient", "error");
    }
  } catch (err) {
    cpShowToast("Error removing recipient: " + err.message, "error");
  }
}

async function populateProfileCompanyProfilesDropdown() {
  const sel = document.getElementById('selProfileEmailCompany');
  if (!sel) return;

  try {
    const resp = await fetch('/api/company-profiles');
    const data = await resp.json();
    if (data.ok && data.profiles) {
      const currentVal = sel.value;
      sel.innerHTML = '<option value="">Latest / Primary Profile</option>';
      data.profiles.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        sel.appendChild(opt);
      });
      if (currentVal) sel.value = currentVal;
    }
  } catch (err) {
    console.warn('Failed to load company profiles for email settings:', err);
  }
}

async function loadProfileEmailSettings() {
  const emailAlertsToggle = document.getElementById('emailAlertsToggle');
  const newMatchAlertsToggle = document.getElementById('newMatchAlertsToggle');
  const newMatchFrequency = document.getElementById('newMatchFrequency');
  const fitScoreThreshold = document.getElementById('fitScoreThreshold');
  const txtEmail = document.getElementById('txtProfileNotificationEmail');
  const selCompany = document.getElementById('selProfileEmailCompany');
  const deadlineRemindersToggle = document.getElementById('deadlineRemindersToggle');
  const deadlineRemindersThreshold = document.getElementById('deadlineRemindersThreshold');
  const lowCreditWarningToggle = document.getElementById('lowCreditWarningToggle');
  const lowCreditThreshold = document.getElementById('lowCreditThreshold');

  try {
    const resp = await fetch('/api/email-settings');
    const data = await resp.json();

    if (data.ok && data.settings) {
      const s = data.settings;
      if (emailAlertsToggle) emailAlertsToggle.checked = !!s.automated_emails_enabled;
      if (newMatchAlertsToggle) newMatchAlertsToggle.checked = !!s.best_fit_emails_enabled;
      if (txtEmail) txtEmail.value = s.notification_email || '';
      if (s.recipients) renderEmailRecipientsList(s.recipients);

      if (newMatchFrequency) {
        const freqMap = { 'immediately': 'Immediately', 'daily': 'Daily', 'weekly': 'Weekly' };
        const freq = (s.new_match_frequency || s.email_frequency || 'immediately').toLowerCase();
        newMatchFrequency.value = freqMap[freq] || 'Immediately';
      }

      if (fitScoreThreshold) {
        fitScoreThreshold.value = `${s.min_fit_score || 70}%`;
      }

      if (selCompany && s.selected_profile_id) {
        selCompany.value = s.selected_profile_id;
      }

      // Restore deadline reminders
      if (deadlineRemindersToggle) deadlineRemindersToggle.checked = !!s.deadline_reminders_enabled;
      if (deadlineRemindersThreshold && s.deadline_reminders_threshold) {
        deadlineRemindersThreshold.value = s.deadline_reminders_threshold;
      }

      // Restore low credit warning
      if (lowCreditWarningToggle) lowCreditWarningToggle.checked = !!s.low_credit_warning_enabled;
      if (lowCreditThreshold && s.low_credit_threshold) {
        lowCreditThreshold.value = s.low_credit_threshold;
      }
      captureInitialProfileState();
    }
  } catch (e) {
    console.warn('Failed to load email settings into profile modal:', e);
  }
}

function showProfileEmailStatus(msg, color = '#64748b') {
  const statusEl = document.getElementById('emailAlertStatus');
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.style.color = color;
  statusEl.style.display = 'block';
}

function setupProfileEmailSettings() {
  populateProfileCompanyProfilesDropdown();
  loadProfileEmailSettings();

  const addBtn = document.getElementById("btnAddRecipientEmail");
  if (addBtn && !addBtn.dataset.bound) {
    addBtn.dataset.bound = "true";
    addBtn.addEventListener("click", (e) => {
      e.preventDefault();
      addNotificationRecipient();
    });
  }

  const addInput = document.getElementById("txtAddRecipientEmail");
  if (addInput && !addInput.dataset.bound) {
    addInput.dataset.bound = "true";
    addInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addNotificationRecipient();
      }
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupProfileEmailSettings);
} else {
  setupProfileEmailSettings();
}

// Save and load Bid Assistant step checkbox states to/from localStorage
window.saveBidStepCheckStates = function() {
  const states = {};
  for (let i = 1; i <= 5; i++) {
    const chk = document.getElementById(`bidStepCheck${i}`);
    // A step the app switched off itself (nothing attached yet) keeps the user's last choice, so it is ticked
    // again once there is something to use (QA S2: steps 2 and 3 opened unticked on some tenders).
    if (chk) states[i] = chk.dataset.autoOff === "1" ? (bidStepSavedPref(i) !== false) : chk.checked;
  }
  // N1 (live 17 Dec): a step only counts as the user's own choice once they clicked it. Before, any save (typing in the
  // tender text box, a step turning itself off while its list loaded) wrote "off" for steps 2 and 3, and every later
  // new tender opened with them unticked and nothing clicked.
  const chose = new Set(bidStepUserChose());
  for (let i = 1; i <= 5; i++) { const chk = document.getElementById(`bidStepCheck${i}`); if (chk && chk.dataset.userSet === "1") chose.add(i); }
  states.u = [...chose];
  lsSet("bid_step_checks", states);
  savePrefsToServer({ tf_bid_step_checks: JSON.stringify(states) }, true);
};

// Collapse all bid steps (used when modal opens)
window.collapseAllBidSteps = function() {
  for (let i = 1; i <= 5; i++) {
    const card = document.getElementById(`bidStepCard${i}`);
    const summary = document.getElementById(`bidStepSummary${i}`);
    if (card) {
      card.classList.add('is-collapsed');
      if (typeof updateBidStepSummary === "function") {
        updateBidStepSummary(i, summary);
      }
    }
  }
};

// The user's own saved choice for a step: true, false, or undefined when they never chose.
function bidStepSavedObj() {
  let saved = state.userPrefs && state.userPrefs.tf_bid_step_checks;
  if (saved) { try { saved = typeof saved === "string" ? JSON.parse(saved) : saved; } catch (e) { saved = null; } }
  if (!saved || typeof saved !== "object") saved = lsGet("bid_step_checks", null);
  return saved && typeof saved === "object" ? saved : null;
}
// The steps the user has ever clicked themselves (saved as "u"); an "off" for steps 2 and 3 that they never clicked was
// written by the app, so it is ignored.
function bidStepUserChose() {
  const s = bidStepSavedObj();
  return s && Array.isArray(s.u) ? s.u.map(Number) : [];
}
function bidStepSavedPref(i) {
  const saved = bidStepSavedObj();
  if (!saved) return undefined;
  const v = saved[i] ?? saved[String(i)];
  if (v === undefined) return undefined;
  if (!v && (i === 2 || i === 3) && !bidStepUserChose().includes(i)) return undefined;
  return !!v;
}
// Live test 18 Dec, E2: the mark was set on "change", which comes after "click", and the step's own onclick saves the
// steps on the click: the save never saw the mark, so "u" stayed empty and the next tender ticked step 3 again. The
// mark is now set on the click itself (this capture listener runs before the checkbox's onclick).
const markBidStepUserSet = (e) => {
  const t = e.target;
  if (e.isTrusted && t && /^bidStepCheck[1-5]$/.test(t.id || "")) t.dataset.userSet = "1";
};
document.addEventListener("click", markBidStepUserSet, true);
document.addEventListener("change", markBidStepUserSet, true);

// Steps 2 and 3 that are switched off, as one line each for the "Before we write your bid" box.
function bidStepsOffWarnings() {
  const out = [];
  const c2 = document.getElementById("bidStepCheck2"), c3 = document.getElementById("bidStepCheck3");
  if (c2 && !c2.checked) {
    out.push(c2.disabled
      ? "Step 2: no company documents are attached, so the bid is written from your profile and Answer Bank only."
      : "Step 2 (company documents) is switched off, so the bid will not use your company documents. Tick it to include them.");
  }
  if (c3 && !c3.checked) out.push("Step 3 (Answer Bank) is switched off, so the bid will not use your saved answers. Tick it to include them.");
  return out;
}

