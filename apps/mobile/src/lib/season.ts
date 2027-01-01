import Constants from "expo-constants";
import { useSyncExternalStore } from "react";
import { keep, readKept } from "./files";

/** Whether it is winter. Set in app.config.ts, together with the app icon. */
export const WINTER_DAYS = Constants.expoConfig?.extra?.winter === true;

const OFF = "off";
const told = new Set<() => void>();
let on: boolean | undefined;

/** Whether the app has its winter look: in winter, unless it was switched off on this phone. */
export function isWinter(): boolean {
  if (on === undefined) {
    try {
      on = WINTER_DAYS && readKept("winter") !== OFF;
    } catch {
      on = WINTER_DAYS;
    }
  }
  return on;
}

export function setWinter(next: boolean) {
  on = WINTER_DAYS && next;
  told.forEach((tell) => tell());
  keep("winter", next ? null : OFF);
}

const listen = (tell: () => void) => {
  told.add(tell);
  return () => void told.delete(tell);
};
export const useWinter = () => useSyncExternalStore(listen, isWinter, isWinter);
