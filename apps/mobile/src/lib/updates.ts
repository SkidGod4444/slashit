import * as Updates from "expo-updates";
import { useEffect } from "react";
import { AppState } from "react-native";

const EVERY = 60 * 60_000;

/**
 * Fetches new versions of the app over the internet. The phone looks for one each time the app starts, and the next start
 * uses it. Phones keep an app open for days, so this also looks when someone comes back to it. It never changes over while
 * the app is open, because a screenshot that was just shared would be lost.
 */
export function useUpdates() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    let looked = Date.now();
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active" || Date.now() - looked < EVERY) return;
      looked = Date.now();
      // Without internet, the next time will do.
      Updates.checkForUpdateAsync().then(({ isAvailable }) => (isAvailable ? Updates.fetchUpdateAsync() : null)).catch(() => {});
    });
    return () => listener.remove();
  }, []);
}
