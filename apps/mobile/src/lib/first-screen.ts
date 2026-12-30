import { useSyncExternalStore } from "react";

let shown = false;
const listeners = new Set<() => void>();

/** Called by the first screen that has something to show, other than that it is loading. */
export function screenShown() {
  if (shown) return;
  shown = true;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useFirstScreen = () => useSyncExternalStore(subscribe, () => shown, () => shown);
