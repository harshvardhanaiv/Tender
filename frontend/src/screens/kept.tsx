// Form boxes the old code reads and writes itself (shared by the workspace screens).
import { useEffect, useRef, type ReactNode } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
// A box the reader types in: React gives it its first value, then sets a new value only when the run's value changes
// (a saved answer, an imported log), and never while the reader is in it.
function useKept<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(value: string) {
  const ref = useRef<T>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    const el = ref.current;
    if (el && document.activeElement !== el) el.value = value;
  }, [value]);
  return ref;
}
export function KeptText({ value, ...rest }: { value: string } & Record<string, any>) {
  const ref = useKept<HTMLTextAreaElement>(value);
  return <textarea ref={ref} defaultValue={value} {...rest} />;
}
export function KeptInput({ value, ...rest }: { value: string } & Record<string, any>) {
  const ref = useKept<HTMLInputElement>(value);
  return <input ref={ref} defaultValue={value} {...rest} />;
}
export function KeptSelect({ value, children, ...rest }: { value: string; children: ReactNode } & Record<string, any>) {
  const ref = useKept<HTMLSelectElement>(value);
  return <select ref={ref} defaultValue={value} {...rest}>{children}</select>;
}
// The tick: the old code sends the change and the run comes back with it
export function KeptTick({ checked, ...rest }: { checked: boolean } & Record<string, any>) {
  const ref = useRef<HTMLInputElement>(null);
  const last = useRef(checked);
  useEffect(() => {
    if (last.current === checked) return;
    last.current = checked;
    if (ref.current) ref.current.checked = checked;
  }, [checked]);
  return <input ref={ref} type="checkbox" defaultChecked={checked} {...rest} />;
}
