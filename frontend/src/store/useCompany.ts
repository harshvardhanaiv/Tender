import { useStore } from "zustand";
import { companyStore, type CompanyState } from "./company";

/** Read part of the company store in a React component, e.g. useCompany((s) => s.activeId) */
export function useCompany<T>(pick: (s: CompanyState) => T): T {
  return useStore(companyStore, pick);
}
