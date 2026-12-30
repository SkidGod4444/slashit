import { readInvite, readPayLink } from "@slashit/core";
import { isHomeOpen, keepLink, type AppLink } from "../lib/waiting-link";

/** Opens the right screen when another app shares an image to SlashIt, or a link of ours is opened. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  const to = screenFor(path);
  // While someone is signing in, it would only put another sign-in page on top of the one they are on.
  return initial || isHomeOpen() ? to : null;
}

function screenFor(path: string): string {
  try {
    const { hostname, pathname } = new URL(path);
    if (hostname === "expo-sharing") return "/handle-share";
    // The links of SlashIt (Dev) have /dev in front.
    if (hostname === "join" || /^(\/dev)?\/j\//.test(pathname)) return open("/join", readInvite(path));
    if (hostname === "pay" || /^(\/dev)?\/p\//.test(pathname)) return open("/pay", readPayLink(path));
  } catch {
    // Not a full link, so it is already a path inside the app.
  }
  return path;
}

function open(pathname: AppLink["pathname"], code: string | null): string {
  if (!code) return pathname;
  keepLink({ pathname, params: { code } });
  return `${pathname}?code=${code}`;
}
