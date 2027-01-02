import { usePathname } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { appIcon } from "../../modules/app-icon";
import { readKept } from "./files";
import { isWinter } from "./season";

/** Android closes an app when its icon changes. On these pages nothing that someone typed or chose can get lost by that. */
const CALM = ["/", "/settings"];

/** Whether splits or screenshots are still on their way. They would only go on when the app is opened again. */
function isSending(): boolean {
  try {
    return readKept("waiting-splits") !== null || readKept("receipts") !== null;
  } catch {
    return true;
  }
}

/** The icon on the home screen goes with the winter look: with its switch in Settings, and with its first and last day. It changes when someone leaves the app. */
export function KeepIcon() {
  const calm = CALM.includes(usePathname());
  const now = useRef(calm);
  useEffect(() => void (now.current = calm));

  useEffect(() => {
    if (!appIcon) return;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "background" && now.current && !isSending()) appIcon!.show(isWinter());
    });
    return () => listener.remove();
  }, []);
  return null;
}
