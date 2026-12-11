// Loaded only when a React screen is first opened, so React is not part of the first page load.
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Billing, type BillingHost } from "./Billing";
import { Connections } from "./Connections";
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

/** Draw the Connections window body from connections.js's model, at once (the caller moves focus straight after) */
export function drawConnections(el: Element, model: unknown, view: string | null): void {
  flushSync(() => rootFor(el).render(<Connections m={model as Record<string, unknown>} view={view} />));
  (el as HTMLElement).dataset.react = "connections";
}
