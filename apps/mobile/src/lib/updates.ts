import { Asset } from "expo-asset";
import { getLinkingURL } from "expo-linking";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { hasSharedImage } from "./incoming-share";
import { openedByNotification } from "./push";
import { loadSecret, saveSecret } from "./storage";

const EVERY = 60 * 60_000;
/** How long the app waits to hear whether there is a new version. The phone asks before any of this code runs, so it mostly knows by now. */
const LOOK_MOST = 1_500;
/** How long it waits for the new version itself. */
const LOAD_MOST = 10_000;
/** Restarting takes a moment. If it has not happened by then, it will not. */
const RESTART_MOST = 5_000;
/** The version that the app has waited for. */
const WAITED = "slashit.update";

const CAN = !__DEV__ && Updates.isEnabled && !Updates.isEmergencyLaunch;
/** Whoever comes with a screenshot, a link or a notification wants to get on with that, and it would be lost by starting again. */
const cameForSomething = () => hasSharedImage() || getLinkingURL() !== null || openedByNotification();
/** Going back to what was in the download is a new version too, but one without an ID. */
const versionOf = (update: Updates.UpdateInfo | undefined) => update && (update.updateId ?? `back ${update.createdAt.toISOString()}`);

/**
 * Fetches new versions of the app over the internet. The phone looks for one each time the app starts. When there is one, the
 * app stays behind its opening until it is there, and starts again with it. When that takes too long, or goes wrong, it opens
 * as it is, and the next start uses the new version. Phones keep an app open for days, so this also looks when someone comes
 * back to it, but it never changes over while the app is open.
 *
 * `wait` is whether the app should stay closed, and `updating` whether a new version is on its way in the meantime.
 */
export function useUpdate(picture: number, color: string): { wait: boolean; updating: boolean } {
  const { isStartupProcedureRunning, isUpdatePending, availableUpdate, downloadedUpdate, checkError, downloadError } = Updates.useUpdates();
  const [open, setOpen] = useState(() => !CAN || cameForSomething());
  const [updating, setUpdating] = useState(false);
  const version = versionOf(downloadedUpdate ?? availableUpdate);
  // Going back needs no download, so the phone only says that it is done.
  const here = isUpdatePending || (availableUpdate?.type === Updates.UpdateInfoType.ROLLBACK && !isStartupProcedureRunning);
  const nothing = checkError || downloadError || (!here && !isStartupProcedureRunning);

  // Once it is open, it stays open.
  if (!open && nothing) setOpen(true);

  useEffect(() => {
    if (open) return;
    const enough = setTimeout(() => setOpen(true), version ? LOAD_MOST : LOOK_MOST);
    const look = setInterval(() => cameForSomething() && setOpen(true), 500);
    return () => {
      clearTimeout(enough);
      clearInterval(look);
    };
  }, [open, version]);

  useEffect(() => {
    if (open || !version) return;
    let late = false;
    // Only once for each version. So a slow connection holds someone up a single time, and a version that does not start cannot make the app start again for ever.
    const first = async () => {
      if ((await loadSecret(WAITED)) === version) return false;
      await saveSecret(WAITED, version);
      return true;
    };
    first()
      .catch(() => false)
      .then((yes) => late || (yes ? setUpdating(true) : setOpen(true)));
    return () => {
      late = true;
    };
  }, [open, version]);

  useEffect(() => {
    if (open || !updating || !here) return;
    const stuck = setTimeout(() => setOpen(true), RESTART_MOST);
    restart(picture, color).catch(() => setOpen(true));
    return () => clearTimeout(stuck);
  }, [open, updating, here, picture, color]);

  useEffect(() => {
    if (!CAN) return;
    let last = Date.now();
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active" || Date.now() - last < EVERY) return;
      last = Date.now();
      // Without internet, the next time will do.
      Updates.checkForUpdateAsync().then(({ isAvailable }) => (isAvailable ? Updates.fetchUpdateAsync() : null)).catch(() => {});
    });
    return () => listener.remove();
  }, []);

  return { wait: !open, updating: updating && !open };
}

/** Starts the app again with the new version, behind the same picture as the opening. */
async function restart(picture: number, color: string): Promise<void> {
  // Only a file can be shown while no code of ours runs.
  const url = await Asset.fromModule(picture).downloadAsync().then((asset) => asset.localUri).catch(() => null);
  if (cameForSomething()) throw new Error("There is something else to do first");
  await Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: color, fade: true, ...(url ? { image: { url, width: 200, height: 200, scale: 1 }, imageResizeMode: "contain" } : { spinner: { enabled: true, color: "#FFFFFF" } }) } });
}
