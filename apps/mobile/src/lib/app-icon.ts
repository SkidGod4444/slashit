import { usePathname } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appIcon } from "../../modules/app-icon";
import { mayClose } from "./calm";
import { readKept } from "./files";
import { isWinter } from "./season";

/** The icon on the home screen goes with the winter look: with its switch in Settings, and with its first and last day. It changes when someone leaves the app. */
export function KeepIcon() {
  const page = usePathname();
  const now = useRef(page);
  useEffect(() => void (now.current = page));

  useEffect(() => {
    if (!appIcon) return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      try {
        if (mayClose(now.current, [readKept("waiting-splits"), readKept("receipts")])) appIcon!.show(isWinter());
      } catch {
        // What can't be read may still be waiting, so the icon stays for now.
      }
    });
    return () => listener.remove();
  }, []);
  return null;
}
