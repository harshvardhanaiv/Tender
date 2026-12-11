// Entry of the React part of the page (Day 2, 10 Dec 2026). Loaded as a module script after the current app.
//
// It is kept small: it holds the company store and window.TFReact, the door the current app uses to hand a part of
// the page to React. React itself sits in a separate file that is fetched the first time a React screen opens.
import { companyStore, connectLegacyCompany } from "./store/company";
import type { BillingHost } from "./screens/Billing";

declare global {
  interface Window {
    TFReact?: {
      company: typeof companyStore;
      mountCreditHistory: (el: Element) => Promise<void>;
      mountBilling: (el: Element, host: BillingHost) => Promise<void>;
    };
  }
}

connectLegacyCompany();

window.TFReact = {
  company: companyStore,
  mountCreditHistory: async (el) => (await import("./screens/mount")).mountCreditHistory(el),
  mountBilling: async (el, host) => (await import("./screens/mount")).mountBilling(el, host),
};
window.dispatchEvent(new Event("tf:react-ready"));
