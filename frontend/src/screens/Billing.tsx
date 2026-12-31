// Billing & credits, drawn by React (Phase 3, first section). Fills the body of the existing #pricingModal: balance,
// monthly allowance, plan cards, top-up packs and the credit history. Same wording, same CSS classes and the same API
// (/api/billing/catalog, /api/billing/checkout) as renderPricingModalContent() in app.js, which stays as the fallback.
// The modal's frame (header, Manage subscription, Close) stays in the old code.
import { useEffect, useState, type ReactNode } from "react";
import {
  allowanceMeter, bestPackId, billingDay, chosenPackId, expiryText, FALLBACK_CATALOG, pendingText, perCredit, planBadgeClass,
  planButton, planFeatures, planLabel, planPrice, normPlan,
  type Account, type Catalog, type Meter, type Pack, type Subscription,
} from "../billing/plans";
import { CreditHistory } from "./CreditHistory";

/** What the old app gives the screen: the account it has just read, and its own dialogs */
export type BillingHost = {
  account: Account;
  confirm: (message: string, title: string, opts: { okText: string; cancelText: string; danger: boolean }) => Promise<boolean>;
  alert: (message: string) => void;
  go: (url: string) => void;
};

export type CheckoutResult = { url?: string; error?: string };

let catalogCache: Catalog | null = null;
// The pack the customer picked. Kept outside the screen: each opening draws it afresh once the balance has arrived, and
// until then the cards of the last opening can be clicked. The redraw put the usual pack back, so someone who had picked
// "100 credits for £25" was shown, and could buy, "300 credits for £65" (30 Dec).
let pickedPack: string | null = null;

export async function fetchCatalog(): Promise<Catalog> {
  if (catalogCache) return catalogCache;
  try {
    const r = await fetch("/api/billing/catalog");
    if (r.ok) return (catalogCache = await r.json());
  } catch { /* fall back below */ }
  return FALLBACK_CATALOG;
}

export async function postCheckout(plan: string): Promise<CheckoutResult> {
  const r = await fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) });
  return r.json();
}

type Props = {
  host: BillingHost;
  loadCatalog?: () => Promise<Catalog>;
  checkout?: (plan: string) => Promise<CheckoutResult>;
  history?: ReactNode;
};

export function MonthlyAllowance({ meter }: { meter: Meter }) {
  return (
    <div className="bl-meter" id="pricingModalMeter">
      <div className="bl-meter__row"><span>{meter.label}</span><b id="pricingModalMeterText">{meter.text}</b></div>
      {meter.percent != null && <div className="bl-meter__bar"><i id="pricingModalMeterFill" style={{ width: meter.percent + "%" }} /></div>}
      {meter.note && <div className="bl-balance__sub" id="pricingModalMeterNote">{meter.note}</div>}
    </div>
  );
}

export function Billing({ host, loadCatalog = fetchCatalog, checkout = postCheckout, history }: Props) {
  const { account } = host;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [packId, setPackId] = useState<string | null>(null);
  // the button that is sending someone to Stripe, and the one that failed (it then says "Try again")
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadCatalog().then((c) => {
      if (!live) return;
      setCatalog(c);
      setPackId(chosenPackId(c.packs || [], pickedPack));
    });
    return () => { live = false; };
  }, [loadCatalog]);

  const subs = catalog?.subscriptions || [];
  const packs = catalog?.packs || [];
  const meter = allowanceMeter(account, subs);
  const pending = pendingText(account);
  const expires = expiryText(account);
  const expiryDays = Number(catalog?.credit_expiry_days) || 90;
  const best = bestPackId(packs);
  const pack = packs.find((p) => p.id === packId) || null;

  async function buy(key: string, planId: string, change: string, sub?: Subscription) {
    if (change === "downgrade" && sub) {
      const now = planLabel(account.plan);
      const until = billingDay(account.periodEnd) || "the end of this billing period";
      const ok = await host.confirm(
        `You keep ${now} until ${until}. From then you pay £${planPrice(sub)} + taxes a month and get ${sub.credits} credits a month. Credits you already have are not removed.`,
        `Switch to ${sub.label}?`,
        { okText: `Switch to ${sub.label}`, cancelText: `Keep ${now}`, danger: false });
      if (!ok) return;
    }
    setBusy(key); setFailed(null);
    try {
      const data = await checkout(planId);
      if (data?.url) { host.go(data.url); return; }
      setBusy(null); setFailed(key);
      host.alert(data?.error || "Checkout failed");
    } catch (err) {
      setBusy(null); setFailed(key);
      host.alert("Network error starting checkout: " + (err instanceof Error ? err.message : String(err)));
    }
  }

  const label = (key: string, normal: string) => (busy === key ? "⏳ Redirecting to Checkout..." : failed === key ? "Try again" : normal);

  return (
    <div data-react="billing">
      <section className="bl-balance" id="pricingModalBalanceBanner">
        <div className="bl-balance__main">
          <div className="bl-eyebrow">Credits remaining</div>
          <div className="bl-balance__num" id="pricingModalBalanceAmt">{account.balance != null ? account.balance.toLocaleString() : "—"}</div>
          <div className="bl-balance__sub">
            Plan: <span id="pricingModalPlanName">{planLabel(account.plan)}</span>{" "}
            <span id="pricingModalPlanBadge" className={planBadgeClass(account.plan)} hidden>{planLabel(account.plan)}</span>
          </div>
          {expires && <div className="bl-balance__sub" id="pricingModalNextExpiry">{expires}</div>}
          {pending && <div className="bl-balance__sub" id="pricingModalPending" role="status">{pending}</div>}
        </div>
        {meter && <MonthlyAllowance meter={meter} />}
      </section>

      <h3 className="bl-h" data-i18n="bl_plan">Plan</h3>
      <div id="pricingModalPlanGrid" className="bl-plans">
        {!catalog && <><div className="bl-card bl-skel" /><div className="bl-card bl-skel" /></>}
        {subs.map((p) => {
          const b = planButton(p, account);
          const isCurrent = normPlan(account.plan) !== "free" && normPlan(account.plan) === normPlan(p.plan);
          const featured = p.plan === "advance" || p.label === "Teams";
          const tone = isCurrent && !b.change ? "bl-btn--muted" : featured ? "bl-btn--gold" : "bl-btn--dark";
          return (
            <div key={p.id} className={"bl-card bl-plan" + (featured ? " plan-card--featured" : "") + (isCurrent ? " bl-card--current" : "")}>
              <div className="bl-plan__top">
                <h3>{p.label}</h3>
                {isCurrent && <span className="bl-tag bl-tag--green">Current</span>}
              </div>
              <div className="bl-price"><b>£{planPrice(p)}</b> <span>per month + taxes</span></div>
              <ul>{planFeatures(p, account.proposalCost).map((f) => <li key={f}>{f}</li>)}</ul>
              <button type="button" className={"bl-btn " + tone} data-plan={p.id}
                disabled={b.disabled || busy !== null}
                onClick={() => b.action === "checkout" && buy("plan:" + p.id, p.id, b.change, p)}>
                {label("plan:" + p.id, b.label)}
              </button>
            </div>
          );
        })}
      </div>

      <h3 className="bl-h" data-i18n="bl_topup">Top up credits</h3>
      <p className="bl-sub" id="pricingModalExpiryNote">One-off packs. Credits expire {expiryDays} days after they are added.</p>
      <div id="pricingModalPackGrid" className="bl-packs" role="radiogroup" aria-label="Credit packs">
        {packs.map((pk: Pack) => (
          <button key={pk.id} type="button" role="radio" aria-checked={pk.id === packId}
            className={"bl-card bl-pack" + (pk.id === packId ? " is-on" : "")} data-pack={pk.id} onClick={() => { pickedPack = pk.id; setPackId(pk.id); }}>
            {best === pk.id && <span className="bl-tag">Best value</span>}
            <b className="bl-pack__n">{Number(pk.credits).toLocaleString()}</b>
            <span className="bl-pack__u">credits</span>
            <b className="bl-pack__p">£{pk.amount_gbp}</b>
            <span className="bl-pack__pc">{(perCredit(pk) * 100).toFixed(1)}p per credit</span>
          </button>
        ))}
      </div>
      <div className="bl-buy">
        <button type="button" id="btnBuySelectedPack" className="pg-btn pg-btn--gold"
          disabled={!pack || busy !== null} onClick={() => pack && buy("pack", pack.id, "")}>
          {label("pack", pack ? `Buy ${Number(pack.credits).toLocaleString()} credits for £${pack.amount_gbp}` : "Buy credits")}
        </button>
        <span>You will review the order before paying.</span>
      </div>

      <h3 className="bl-h" style={{ marginTop: 22 }}>Credit history</h3>
      <p className="bl-sub">Every charge, refund and top-up, newest first.</p>
      <div id="pricingModalHistory" className="bl-history">{history ?? <CreditHistory />}</div>
    </div>
  );
}
