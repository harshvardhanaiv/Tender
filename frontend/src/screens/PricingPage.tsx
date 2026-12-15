// The plan and top-up cards of the public pricing page (pricing.html). web/pricing.js builds the model (plansModel(),
// packsModel()) and draws it here through TFDraw("pricingPlans" | "pricingPacks"), or with plansViewHtml() /
// packsViewHtml() when React is not loaded; both draw the same HTML. A click on a card is handled by the page's own
// listener on [data-plan], so the cards carry data-plan and data-action as before.

export type PlanCard = {
  id: string; cls: string; clickable: boolean; action: string; label: string; badge: "current" | "popular" | null;
  price: string; features: string[]; primary: boolean; disabled: boolean; button: string;
};
export type PackCard = { id: string; available: boolean; label: string; price: string; credits: string };

function Tick() {
  return (
    <svg className="feature-checkbox" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="4" ry="4" fill="none" stroke="#22c55e"></rect>
      <path d="M9 12l2 2 4-4" stroke="#22c55e"></path>
    </svg>
  );
}

function Feature({ text }: { text: string }) {
  return <li><Tick />{" "}{text}{" "}</li>;
}

const clickProps = (on: boolean, id: string, action: string) => (on ? { "data-plan": id, "data-action": action } : {});

function Plan({ c }: { c: PlanCard }) {
  return (
    <div className={c.cls} {...clickProps(c.clickable, c.id, c.action)}>
      <h3>
        {" "}{c.label}{" "}
        {c.badge === "current" && <span className="plan-card__badge">Current</span>}
        {c.badge === "popular" && <span className="plan-card__badge" style={{ background: "#2563eb", color: "#fff" }}>Popular</span>}
      </h3>
      <div className="plan-card__price">{" "}{c.price}<span>/mo + taxes</span></div>
      <div className="plan-card__price-sub">Billed monthly · cancel any time</div>
      <ul className="plan-card__features" style={{ marginBottom: 20 }}>
        {c.features.map((f, i) => <Feature key={i} text={f} />)}
      </ul>
      <div style={{ marginTop: "auto" }}>
        <button type="button" className={`btn ${c.primary ? "btn--primary" : "btn--secondary"}`} disabled={c.disabled}
          style={{ width: "100%", borderRadius: 8, fontWeight: 600, padding: "10px 16px", cursor: "pointer" }}>
          {" "}{c.button}{" "}
        </button>
      </div>
    </div>
  );
}

function Pack({ c }: { c: PackCard }) {
  return (
    <div className={"plan-card" + (c.available ? " plan-card--clickable" : "")} {...clickProps(c.available, c.id, "checkout")}>
      <h3>{c.label}</h3>
      <div className="plan-card__price">{c.price}</div>
      <ul className="plan-card__features">
        <Feature text={`${c.credits} credits added instantly`} />
        <Feature text="Works with any plan" />
      </ul>
      {!c.available && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: "0.25rem" }}>Coming soon</div>}
    </div>
  );
}

export function PricingPlans({ m }: { m: { cards: PlanCard[] } }) {
  return <>{m.cards.map((c) => <Plan key={c.id} c={c} />)}</>;
}

export function PricingPacks({ m }: { m: { cards: PackCard[] } }) {
  return <>{m.cards.map((c) => <Pack key={c.id} c={c} />)}</>;
}
