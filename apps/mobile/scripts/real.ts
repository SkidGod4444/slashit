import { resolve } from "node:path";
import { parseEnv } from "node:util";

// What making the real app and sending updates to it have in common.
export const mobile = resolve(import.meta.dir, "..");
/** The app that people download. Its place is not in the repository, but in a GitHub release. */
export const apk = resolve(mobile, "release/slashit.apk");

const read = async (file: string) => parseEnv(await Bun.file(resolve(mobile, file)).text());
/** The settings of SlashIt (Dev). */
export const dev = await read(".env.development.local");

// Expo and Bun would both read the test server's address from .env.development.local. What is given to them here wins.
const others = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("EXPO_PUBLIC_")));
export const env = { ...others, ...(await read(".env.local")), CI: "1", NODE_ENV: "production", APP_VARIANT: "" };

/** Stops if the key for the test side of Clerk, or the address of a test server, is anywhere in it. SlashIt (Dev) has no address of its own when it uses the server on this computer. */
export function refuseTestSettings(code: ArrayBuffer) {
  const found = Buffer.from(code);
  const address = dev.EXPO_PUBLIC_API_URL && new URL(dev.EXPO_PUBLIC_API_URL).host;
  for (const text of [dev.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!, ...(address ? [address] : [])]) {
    // Android keeps the text of its settings with two bytes for each letter.
    if (found.includes(text) || found.includes(Buffer.from(text, "utf16le"))) throw new Error(`This would use a test setting: ${text}`);
  }
}
