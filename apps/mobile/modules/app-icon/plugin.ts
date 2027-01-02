import { AndroidConfig, type ConfigPlugin, withAndroidManifest } from "expo/config-plugins";

type Manifest = AndroidConfig.Manifest.AndroidManifest;
type Filter = NonNullable<AndroidConfig.Manifest.ManifestActivity["intent-filter"]>[number];

/**
 * A phone remembers by these names which icon it shows. So they stay the same for ever, and neither may be taken out again:
 * SlashIt would be gone from some home screens. The winter one is in android/src/main/res here, made from assets/images/winter:
 * three layers of 432 pixels, and icon.png at 192 for Android 7.
 */
const ICONS = { normal: { name: ".IconNormal", icon: "@mipmap/ic_launcher" }, winter: { name: ".IconWinter", icon: "@mipmap/ic_winter" } };

const isLauncher = (filter: Filter) =>
  !!filter.action?.some(({ $ }) => $["android:name"] === "android.intent.action.MAIN") && !!filter.category?.some(({ $ }) => $["android:name"] === "android.intent.category.LAUNCHER");

/**
 * Gives SlashIt two icons, of which the home screen shows one. Each is only another way into the same activity. That one stays
 * switched on and keeps everything else that opens the app, so shared screenshots and links do not depend on the icon.
 */
export function addIcons(manifest: Manifest, winter: boolean): Manifest {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const filters = activity["intent-filter"] ?? [];
  const aliases = app["activity-alias"] ?? [];
  const others = aliases.filter(({ $ }) => !Object.values(ICONS).some(({ name }) => name === $?.["android:name"]));
  // Without --clean, Expo starts from the manifest that this has already changed.
  if (!filters.some(isLauncher) && others.length === aliases.length) throw new Error("The activity has no launcher entry that the icons could take over");
  activity["intent-filter"] = filters.filter((filter) => !isLauncher(filter));
  app["activity-alias"] = [
    ...others,
    ...Object.entries(ICONS).map(([look, { name, icon }]) => ({
      $: { "android:name": name, "android:targetActivity": ".MainActivity", "android:icon": icon, "android:enabled": String((look === "winter") === winter) as "true" | "false", "android:exported": "true" as const },
      "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.MAIN" } }], category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }] }],
    })),
  ];
  return manifest;
}

const withIcons: ConfigPlugin<{ /** Which one a phone shows until SlashIt has been opened once. */ winter: boolean }> = (config, { winter }) =>
  withAndroidManifest(config, (made) => {
    made.modResults = addIcons(made.modResults, winter);
    return made;
  });
export default withIcons;
