// Whether the first-run tour is showing. It starts by itself once per Windows account (the
// "seen" mark lives in localStorage, like the appearance settings) and can be started again
// from the sidebar or Settings.
import { useSyncExternalStore } from "react";

const SEEN_KEY = "sentinel.tour.seen.v1";
const listeners = new Set<() => void>();
let open = false;

function emit() {
  listeners.forEach((l) => l());
}

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    // Storage refused (private mode, policy): never nag on every start.
    return true;
  }
}

/** Opens the tour on the very first start. Call once, after the first render. */
export function maybeStartTour() {
  if (!seen()) startTour();
}

export function startTour() {
  open = true;
  emit();
}

/** Closes the tour and remembers that it was seen, whether finished or skipped. */
export function endTour() {
  open = false;
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Nothing to do: it will simply be offered again next time.
  }
  emit();
}

export function useTourOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => open,
  );
}
