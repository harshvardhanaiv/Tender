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
      /** Synchronous: draws and returns true once the screens file is loaded; before that it starts loading it, returns
       *  false (the caller draws its own HTML) and fires "tf:react-screens" on window when it is ready. */
      drawConnections: (el: Element, model: unknown, view: string | null) => boolean;
      /** Synchronous, like drawConnections, for any screen in screens/mount.tsx's DRAW list: draws props into el and
       *  returns true, or returns false (the caller draws its own HTML) until the screens file has loaded. */
      draw: (name: string, el: Element, props: unknown) => boolean;
    };
  }
}

connectLegacyCompany();

type Screens = typeof import("./screens/mount");
let screens: Screens | null = null;
let loading: Promise<Screens> | null = null;
const loadScreens = () =>
  (loading ??= import("./screens/mount").then((m) => {
    screens = m;
    window.dispatchEvent(new Event("tf:react-screens"));
    return m;
  }));

window.TFReact = {
  company: companyStore,
  mountCreditHistory: async (el) => (await loadScreens()).mountCreditHistory(el),
  mountBilling: async (el, host) => (await loadScreens()).mountBilling(el, host),
  drawConnections: (el, model, view) => {
    if (!screens) { loadScreens().catch(() => undefined); return false; }
    screens.drawConnections(el, model, view);
    return true;
  },
  draw: (name, el, props) => {
    if (!screens) { loadScreens().catch(() => undefined); return false; }
    return screens.draw(name, el, props);
  },
};
window.dispatchEvent(new Event("tf:react-ready"));
