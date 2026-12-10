// One company store for the React parts of the page (Day 2, 10 Dec 2026).
//
// The current app (web/app.js) still owns the company choice: it keeps state.activeProfileId and state.companyProfiles,
// and publishes every change of either as a "tf:company" event (and in window.tfCompany for whoever starts later).
// This store mirrors that, so React screens never read app.js globals. To change the company, React calls
// chooseCompany(), which goes through the app's own handler: confirmations, the saved default and the redraws stay
// in one place while both halves of the page exist.
import { createStore } from "zustand/vanilla";

export type CompanyProfile = { id: string; name: string };
export type CompanySnapshot = { activeId: string; profiles: CompanyProfile[] };

export type CompanyState = CompanySnapshot & {
  /** Name of the search company, "" when none is chosen */
  activeName: () => string;
  /** Change the search company through the current app */
  chooseCompany: (id: string) => void;
};

type LegacyWindow = Window & {
  tfCompany?: CompanySnapshot;
  handleCompanyProfileSelectionChange?: (id: string, opts?: Record<string, unknown>) => unknown;
};

export const companyStore = createStore<CompanyState>((_set, get) => ({
  activeId: "",
  profiles: [],
  activeName: () => {
    const { activeId, profiles } = get();
    return profiles.find((p) => p.id === activeId)?.name || "";
  },
  chooseCompany: (id: string) => {
    const w = window as LegacyWindow;
    if (typeof w.handleCompanyProfileSelectionChange === "function") w.handleCompanyProfileSelectionChange(String(id));
  },
}));

function clean(snap: Partial<CompanySnapshot> | undefined): CompanySnapshot {
  return {
    activeId: String(snap?.activeId ?? ""),
    profiles: Array.isArray(snap?.profiles) ? snap!.profiles.map((p) => ({ id: String(p.id), name: String(p.name ?? "") })) : [],
  };
}

/** Follow the current app's company choice. Returns a function that stops following it. */
export function connectLegacyCompany(w: LegacyWindow = window as LegacyWindow): () => void {
  if (w.tfCompany) companyStore.setState(clean(w.tfCompany));
  const on = (e: Event) => companyStore.setState(clean((e as CustomEvent<CompanySnapshot>).detail));
  w.addEventListener("tf:company", on);
  return () => w.removeEventListener("tf:company", on);
}
