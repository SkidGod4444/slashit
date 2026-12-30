import type { ConfigContext, ExpoConfig } from "expo/config";

const { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs") as {
  copyFileSync: (from: string, to: string) => void;
  existsSync: (path: string) => boolean;
  mkdirSync: (path: string, options: { recursive: true }) => void;
  readFileSync: (path: string, encoding: "utf8") => string;
  writeFileSync: (path: string, text: string) => void;
};

/**
 * Builds for development and for trying things out are apps of their own, so that a phone can have them beside the real one.
 * The scripts in package.json set APP_VARIANT for development, and Expo's environment "preview" sets it for preview builds and
 * their updates. Without it, this is the real app.
 */
const VARIANTS: Record<string, { tag: string; id: string } | undefined> = { development: { tag: " (Dev)", id: ".dev" }, preview: { tag: " (Preview)", id: ".preview" } };
const variant = VARIANTS[process.env.APP_VARIANT ?? ""];

/** The one switch for the snowy logo. After the winter days, set it to false and build the app again. */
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
/** The same for the other two apps, made from that one. */
const FIREBASE_VARIANT = "./.expo/google-services.json";

const images = `./assets/images${WINTER ? "/winter" : ""}`;

/** app.json, with the icon for the season, and with another name and ID when it is not the real app. */
export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const file = `${projectRoot}/${FIREBASE}`;
  // Expo's cloud hands the file over under a name that is different each time. It has to end up in the same place as here, because an update only reaches builds made from the same settings.
  const given = process.env.GOOGLE_SERVICES_JSON;
  if (given && !existsSync(file)) copyFileSync(given, file);
  const push = existsSync(file);
  const id = `${config.android!.package!}${variant?.id ?? ""}`;
  if (variant && push) {
    // Firebase's build step refuses an ID that is not in its file. Sending goes by the other values in it, so all three apps can share them.
    mkdirSync(`${projectRoot}/.expo`, { recursive: true });
    writeFileSync(`${projectRoot}/${FIREBASE_VARIANT}`, readFileSync(file, "utf8").replaceAll(`"${config.android!.package!}"`, `"${id}"`));
  }
  const [major = 0, minor = 0, patch = 0] = config.version!.split(".").map(Number);
  return {
    ...(config as ExpoConfig),
    // The real app only gets updates that were made for it, never one that is still being tried out.
    updates: { ...config.updates, requestHeaders: { "expo-channel-name": variant ? "preview" : "production" } },
    name: `${config.name}${variant?.tag ?? ""}`,
    ios: { ...config.ios, bundleIdentifier: id },
    icon: `${images}/icon.png`,
    android: {
      ...config.android,
      package: id,
      // Android only installs a version over another one when this number is not lower.
      versionCode: major * 10_000 + minor * 100 + patch,
      // Expo adds this one for its development tools. Bank and UPI apps distrust apps that can draw over them.
      blockedPermissions: [...(config.android!.blockedPermissions ?? []), ...(variant ? [] : ["android.permission.SYSTEM_ALERT_WINDOW"])],
      ...(links.length ? { intentFilters: [{ action: "VIEW", autoVerify: true, data: links, category: ["BROWSABLE", "DEFAULT"] }] } : {}),
      ...(push ? { googleServicesFile: variant ? FIREBASE_VARIANT : FIREBASE } : {}),
      adaptiveIcon: {
        ...config.android?.adaptiveIcon,
        backgroundImage: `${images}/android-icon-background.png`,
        foregroundImage: `${images}/android-icon-foreground.png`,
      },
    },
    web: { ...config.web, favicon: `${images}/icon.png` },
    extra: { ...config.extra, winter: WINTER, push },
  };
};
