import { $ } from "bun";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import app from "../app.json";
import apps from "../../web/public/.well-known/assetlinks.json";
import { apk, dev, env as real, mobile, refuseTestSettings } from "./real";

// `bun run release` makes and signs the real app on this Mac. It uses none of Expo's builds.
// Android installs a new version over an old one only if both are signed with the same key. Without the key, everyone would
// have to delete the app first, so it is kept outside the project, and a copy of it belongs in a safe place.
const KEY = resolve(homedir(), ".slashit/release.keystore");
const PASSWORD = resolve(homedir(), ".slashit/release.password");
const sdk = process.env.ANDROID_HOME ?? resolve(homedir(), "Library/Android/sdk");
const tools = resolve(sdk, "build-tools/36.0.0");

if (!existsSync(KEY) || !existsSync(PASSWORD)) throw new Error(`The key for signing the app is missing: ${KEY}`);
const env = { ...real, ANDROID_HOME: sdk, JAVA_HOME: (await $`/usr/libexec/java_home -v 17`.text()).trim() };
const prebuild = (settings: object) => $`bunx expo prebuild --platform android --clean --no-install`.cwd(mobile).env({ ...env, ...settings });

try {
  await prebuild({});
  await $`./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a --max-workers=3 --no-daemon --console=plain`.cwd(resolve(mobile, "android")).env(env);
  const made = resolve(mobile, "android/app/build/outputs/apk/release/app-release.apk");
  refuseTestSettings(await $`unzip -p ${made} assets/index.android.bundle AndroidManifest.xml`.arrayBuffer());
  mkdirSync(dirname(apk), { recursive: true });
  await $`${tools}/apksigner sign --ks ${KEY} --ks-pass file:${PASSWORD} --out ${apk} ${made}`.env(env);
} finally {
  // The folder "android" goes back to SlashIt (Dev), which is what it is for the rest of the time.
  await prebuild({ ...dev, NODE_ENV: "development", APP_VARIANT: "development" });
}

const print = /SHA-256 digest: ([0-9a-f]{64})/.exec(await $`${tools}/apksigner verify --print-certs ${apk}`.env(env).text())![1]!;
const spelled = print.toUpperCase().match(/../g)!.join(":");
console.log(`SlashIt ${app.expo.version}: ${(Bun.file(apk).size / 1024 / 1024).toFixed(0)} MB in ${apk}`);
if (!apps.some(({ target }) => target.package_name === app.expo.android.package && target.sha256_cert_fingerprints.includes(spelled)))
  console.log(`Links do not open this app yet. Add ${app.expo.android.package} with ${spelled} to apps/web/public/.well-known/assetlinks.json`);
console.log(`Next: gh release create v${app.expo.version} ${apk}`);
