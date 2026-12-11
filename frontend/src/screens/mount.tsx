// Loaded only when a React screen is first opened, so React is not part of the first page load.
import { createRoot, type Root } from "react-dom/client";
import { Billing, type BillingHost } from "./Billing";
import { CreditHistory } from "./CreditHistory";

const roots = new WeakMap<Element, Root>();

function rootFor(el: Element): Root {
  let r = roots.get(el);
  if (!r) { el.textContent = ""; r = createRoot(el); roots.set(el, r); }
  return r;
}

/** Draw Credit history into el; each call loads the list again (the modal is reopened after a top-up) */
export function mountCreditHistory(el: Element): void {
  rootFor(el).render(<CreditHistory key={Date.now()} />);
}

/** Draw the whole Billing & credits body into el; each opening draws it fresh with the account just read */
export function mountBilling(el: Element, host: BillingHost): void {
  rootFor(el).render(<Billing key={Date.now()} host={host} />);
}
