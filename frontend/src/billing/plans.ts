// Billing & credits: the rules behind the plan cards and top-up packs, kept apart from the screen so they can be
// tested without a browser. Same rules as renderPricingModalContent() in web/js/app/47-pricing-notifications.js,
// which stays as the fallback when the React part is not there.

export type PlanKey = "free" | "standard" | "advance";

export type Subscription = { id: string; plan: string; label: string; mode?: string; amount_gbp?: number | string; credits?: number | string; available?: boolean };
export type Pack = { id: string; label?: string; amount_gbp: number | string; credits: number | string; available?: boolean };
export type Catalog = { subscriptions?: Subscription[]; packs?: Pack[]; credit_expiry_days?: number | string };

/** What the account knows about the person's plan (from /api/me, as refreshCredits() keeps it in state) */
export type Account = {
  balance: number | null;
  plan: string;
  pendingChange: { plan: string; date: string } | null;
  periodEnd: string;
  /** the credits that run out first */
  nextExpiry?: { amount: number | string; expires_at: string } | null;
  proposalCost: number;
};

/** Used when /api/billing/catalog cannot be read */
export const FALLBACK_CATALOG: Catalog = {
  subscriptions: [
    { id: "plan_solo_monthly", plan: "standard", label: "Solo", mode: "subscription", amount_gbp: 59.99, credits: 500, available: true },
    { id: "plan_teams_monthly", plan: "advance", label: "Teams", mode: "subscription", amount_gbp: 119.99, credits: 1500, available: true },
  ],
  packs: [
    { id: "pack_50", label: "50 Credits", amount_gbp: 10.0, credits: 50, available: true },
    { id: "pack_150", label: "150 Credits", amount_gbp: 25.0, credits: 150, available: true },
    { id: "pack_500", label: "500 Credits", amount_gbp: 75.0, credits: 500, available: true },
  ],
};

/** The internal plan key; "teams"/"pro" and "solo" are other names for the same plans */
export function normPlan(p: unknown): string {
  if (!p) return "free";
  const s = String(p).toLowerCase().trim();
  if (s === "advance" || s === "teams" || s === "pro") return "advance";
  if (s === "standard" || s === "solo") return "standard";
  return s;
}

/** The name people see: Teams, Solo or Free (never the internal keys) */
export function planLabel(p: unknown): "Teams" | "Solo" | "Free" {
  const n = normPlan(p);
  return n === "advance" ? "Teams" : n === "standard" ? "Solo" : "Free";
}

export function planBadgeClass(p: unknown): string {
  const n = normPlan(p);
  return "plan-badge " + (n === "advance" ? "plan-badge--pro" : n === "standard" ? "plan-badge--standard" : "plan-badge--free");
}

/** "2026-12-31" as "31 December 2026"; "" when it is not a date */
export function billingDay(isoDay: string | null | undefined): string {
  if (!isoDay) return "";
  const d = new Date(`${isoDay}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

const WEIGHT: Record<string, number> = { free: 0, standard: 1, advance: 2 };

export type PlanButton = { label: string; disabled: boolean; action: "checkout" | "none"; change: "" | "keep" | "downgrade" };

/** What the button on one plan card says and does for this account */
export function planButton(sub: Subscription, account: Pick<Account, "plan" | "pendingChange">): PlanButton {
  const mine = normPlan(account.plan);
  const card = normPlan(sub.plan);
  const isCurrent = mine !== "free" && mine === card;
  const pending = account.pendingChange;
  if (pending && isCurrent) return { label: `Keep ${sub.label}`, disabled: false, action: "checkout", change: "keep" };
  if (isCurrent) return { label: "Current plan", disabled: true, action: "none", change: "" };
  if (pending && card === normPlan(pending.plan)) return { label: `Starts ${billingDay(pending.date)}`, disabled: true, action: "none", change: "" };
  if (mine !== "free" && sub.mode === "subscription") {
    return { label: `Switch to ${sub.label}`, disabled: false, action: "checkout", change: (WEIGHT[card] ?? 0) < (WEIGHT[mine] ?? 0) ? "downgrade" : "" };
  }
  return { label: "Subscribe", disabled: false, action: "checkout", change: "" };
}

/** The monthly price shown on a card; the fixed figures are only a last resort if the catalog has none */
export function planPrice(sub: Subscription): string {
  return String(sub.amount_gbp || (sub.plan === "standard" ? "49.99" : "99.99"));
}

export function planFeatures(sub: Subscription, proposalCost: number): string[] {
  const credits = Number(sub.credits) || 0;
  const note = proposalCost > 0 && credits > 0
    ? [`One bid proposal costs ${proposalCost} credits, so about ${Math.floor(credits / proposalCost)} a month`]
    : [];
  return sub.plan === "standard"
    ? [`${sub.credits} credits/month`, ...note, "Multi-portal search & live scraper", "AI fit score & tender analytics", "Standard email & deadline alerts"]
    : [`${sub.credits} credits/month`, ...note, "Everything in Solo, with more credits each month", "Full AI proposal & bid writer suite", "Priority alerts & dedicated support"];
}

export const perCredit = (pk: Pack) => Number(pk.amount_gbp) / Number(pk.credits) || Infinity;

/** The pack with the lowest price per credit; none when there is only one pack */
export function bestPackId(packs: Pack[]): string | null {
  if (packs.length < 2) return null;
  return packs.reduce((a, c) => (perCredit(c) < perCredit(a) ? c : a), packs[0]).id;
}

/** The pack chosen when the screen opens: the second one (the middle size) when there is one */
export function defaultPackId(packs: Pack[]): string | null {
  return packs.length ? packs[Math.min(1, packs.length - 1)].id : null;
}

/** The pack to show as chosen: the one the customer picked while it is still sold, else the usual first choice */
export function chosenPackId(packs: Pack[], picked: string | null): string | null {
  return packs.some((p) => p.id === picked) ? picked : defaultPackId(packs);
}

/** Remaining of the monthly allowance, or null when there is nothing to show (free plan, unknown balance) */
export function allowanceMeter(account: Pick<Account, "plan" | "balance">, subs: Subscription[]): { text: string; percent: number } | null {
  const mine = normPlan(account.plan);
  const cur = subs.find((p) => mine !== "free" && normPlan(p.plan) === mine);
  const allowance = cur ? Number(cur.credits) || 0 : 0;
  const left = Number(account.balance);
  if (!(allowance > 0) || account.balance == null || !Number.isFinite(left) || left < 0) return null;
  return {
    text: `${Math.min(left, allowance).toLocaleString()} of ${allowance.toLocaleString()}`,
    percent: Math.max(2, Math.min(100, (left / allowance) * 100)),
  };
}

/** "5,069 credits expire on 19 January 2027"; "" when nothing is known to expire */
export function expiryText(account: Pick<Account, "nextExpiry">): string {
  const n = Number(account.nextExpiry?.amount) || 0;
  const day = billingDay(String(account.nextExpiry?.expires_at || "").slice(0, 10));
  return n > 0 && day ? `${n.toLocaleString()} ${n === 1 ? "credit expires" : "credits expire"} on ${day}` : "";
}

export function pendingText(account: Pick<Account, "plan" | "pendingChange">): string {
  const p = account.pendingChange;
  return p ? `Your plan changes to ${planLabel(p.plan)} on ${billingDay(p.date)}. You keep ${planLabel(account.plan)} until then.` : "";
}
