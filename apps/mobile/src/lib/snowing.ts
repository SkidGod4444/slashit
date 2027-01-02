import { useSyncExternalStore } from "react";
import { Animated, Easing } from "react-native";
import type { Bit, Ledge } from "./snow";

/** How much snow lies on the cards: a part of all that fits, and whether more is coming down now. */
let snow = { depth: 0, falls: false };
/** The same depth for the pictures. The phone plays it by itself, for all cards at once. */
export const lies = new Animated.Value(0);
const told = new Set<() => void>();
const listen = (tell: () => void) => {
  told.add(tell);
  return () => void told.delete(tell);
};
export const useSnow = () => useSyncExternalStore(listen, () => snow, () => snow);

/** The same once, for whoever does not change with it. */
export const snowNow = () => snow;

export function setFalls(falls: boolean) {
  snow = { ...snow, falls };
  told.forEach((tell) => tell());
}
/** What lies stays until the app is closed, so it only gets more. */
export function deepen(depth: number, ms: number) {
  if (depth <= snow.depth) return;
  snow = { ...snow, depth };
  told.forEach((tell) => tell());
  Animated.timing(lies, { toValue: depth, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
}

/** The cards with snow on the page that is in view. Each tells where its upper edge is. */
export const cards = new Set<(tell: (ledge: Ledge) => void) => void>();
/** The same for buttons. Snow comes loose from them too, but nothing lands there: a flake would have to look for too many. */
export const buttons: typeof cards = new Set();
export function ledgesNow(of = cards): Ledge[] {
  const found: Ledge[] = [];
  for (const where of of) where((ledge) => found.push(ledge));
  return found;
}

/** Lets lumps of snow fall. Whoever draws the air says how. */
export const air: { drop: (lumps: Bit[]) => void } = { drop: () => {} };
