import type { ConfigContext, ExpoConfig } from "expo/config";

const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs") as {
  existsSync: (path: string) => boolean;
  mkdirSync: (path: string, options: { recursive: true }) => void;
  readFileSync: (path: string, encoding: "utf8") => string;
  writeFileSync: (path: string, text: string) => void;
};

/**
 * The build for development is an app of its own, SlashIt (Dev), so that a phone can have it beside the real one.
 * The scripts in package.json set APP_VARIANT for it. Without that, this is the real app.
 */
const DEV = process.env.APP_VARIANT === "development";

/**
 * Which icon a phone shows until SlashIt has been opened once. From then on the app changes it by itself, with the winter theme
 * (src/lib/season.ts). Change this only together with a new version for everyone to install, because no update reaches an app that
 * was built with the other one.
 */
const WINTER = true;

/**
 * Links to our own short address, or else to the server's, open the app at once. Android checks there first that they belong
 * together: apps/web/public/.well-known/assetlinks.json, or ANDROID_APPS on the server. SlashIt (Dev) has links of its own,
 * which start with /dev, because its payments and groups are in another database.
 */
const linkUrl = process.env.EXPO_PUBLIC_LINK_URL || process.env.EXPO_PUBLIC_API_URL;
const { host, pathname } = new URL(linkUrl || "https://x");
const links = linkUrl ? ["/p/", "/j/"].map((path) => ({ scheme: "https", host, pathPrefix: `${pathname.replace(/\/$/, "")}${path}` })) : [];

/** Firebase's file for this app. Without it the app works, but cannot be reached while it is closed. */
const FIREBASE = "./google-services.json";
/** The same for SlashIt (Dev), made from that one. */
const FIREBASE_DEV = "./.expo/google-services.json";

const images = "./assets/images";

/** app.json, with the icons, and with another name and ID when it is not the real app. */
export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const file = `${projectRoot}/${FIREBASE}`;
  const push = existsSync(file);
  const id = `${config.android!.package!}${DEV ? ".dev" : ""}`;
  if (DEV && push) {
    // Firebase's build step refuses an ID that is not in its file. Sending goes by the other values in it, so both apps can share them.
    mkdirSync(`${projectRoot}/.expo`, { recursive: true });
    writeFileSync(`${projectRoot}/${FIREBASE_DEV}`, readFileSync(file, "utf8").replaceAll(`"${config.android!.package!}"`, `"${id}"`));
  }
  const [major = 0, minor = 0, patch = 0] = config.version!.split(".").map(Number);
  return {
    ...(config as ExpoConfig),
    // The real app only gets updates that were made for it, never one that is still being tried out.
    updates: { ...config.updates, requestHeaders: { "expo-channel-name": DEV ? "development" : "production" } },
    name: `${config.name}${DEV ? " (Dev)" : ""}`,
    plugins: [...(config.plugins ?? []), ["./modules/app-icon/plugin", { winter: WINTER }]],
    ios: { ...config.ios, bundleIdentifier: id },
    icon: `${images}/icon.png`,
    android: {
      ...config.android,
      package: id,
      // Android only installs a version over another one when this number is not lower.
      versionCode: major * 10_000 + minor * 100 + patch,
      // Expo adds this one for its development tools. Bank and UPI apps distrust apps that can draw over them.
      blockedPermissions: [...(config.android!.blockedPermissions ?? []), ...(DEV ? [] : ["android.permission.SYSTEM_ALERT_WINDOW"])],
      ...(links.length ? { intentFilters: [{ action: "VIEW", autoVerify: true, data: links, category: ["BROWSABLE", "DEFAULT"] }] } : {}),
      ...(push ? { googleServicesFile: DEV ? FIREBASE_DEV : FIREBASE } : {}),
      adaptiveIcon: {
        ...config.android?.adaptiveIcon,
        backgroundImage: `${images}/android-icon-background.png`,
        foregroundImage: `${images}/android-icon-foreground.png`,
      },
    },
    web: { ...config.web, favicon: `${images}/icon.png` },
    extra: { ...config.extra, push },
  };
};
