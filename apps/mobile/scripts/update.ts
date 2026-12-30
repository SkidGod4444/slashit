import { $ } from "bun";
import { resolve } from "node:path";
import { apk, env, mobile, refuseTestSettings } from "./real";

// `bun run update "What changed"` sends a change to everyone who has the real app. Their phone fetches it by itself, and the
// app starts with it the next time. It uses none of Expo's builds.
const message = process.argv.slice(2).join(" ").trim();
if (!message) throw new Error('Say in a few words what changed: bun run update "Home loads faster"');

// Only screens and logic can be sent. Phones ignore an update that was made for another native part, so nobody would get it.
const inApp = (await $`unzip -p ${apk} assets/fingerprint`.text()).trim();
const { runtimeVersion } = JSON.parse(await $`bunx expo-updates runtimeversion:resolve --platform android`.cwd(mobile).env(env).text());
if (runtimeVersion !== inApp) throw new Error("This change needs a new app. Raise the version in app.json, run `bun run release` and publish it on GitHub.");

const out = resolve(mobile, ".expo/update");
await $`bunx expo export --platform android --output-dir ${out}`.cwd(mobile).env(env);
for await (const file of new Bun.Glob("**/*.{hbc,js}").scan(out)) refuseTestSettings(await Bun.file(resolve(out, file)).arrayBuffer());
// This repository has the longer names for commits (SHA-256), which Expo refuses. So it is not told which commit this is.
await $`bunx eas-cli@latest update --channel production --environment production --platform android --input-dir ${out} --skip-bundler --message ${message} --non-interactive`.cwd(mobile).env({ ...env, EAS_NO_VCS: "1" });
