import { useSyncExternalStore } from "react";

/** Whether a greeting is on screen, so feedback prompts wait their turn (iOS shows one modal at a time). */
let open = false;
const listeners = new Set<() => void>();

export function setGreetingOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((l) => l());
}

export const useGreetingOpen = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
    () => open,
  );
