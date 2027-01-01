import { useSyncExternalStore } from "react";
import { isCold } from "./cold";
import { keep, readKept } from "./files";

const OFF = "off";
const told = new Set<() => void>();
let off: boolean | undefined;

/** Whether the app has its winter look: in winter, unless it was switched off on this phone. */
export function isWinter(): boolean {
  if (off === undefined) {
    try {
      off = readKept("winter") === OFF;
    } catch {
      off = false;
    }
  }
  return !off && isCold();
}

export function setWinter(next: boolean) {
  off = !next;
  told.forEach((tell) => tell());
  keep("winter", next ? null : OFF);
}

const listen = (tell: () => void) => {
  told.add(tell);
  return () => void told.delete(tell);
};
export const useWinter = () => useSyncExternalStore(listen, isWinter, isWinter);
