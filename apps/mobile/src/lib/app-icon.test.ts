import { expect, test } from "bun:test";
import { addIcons } from "../../modules/app-icon/plugin";
import { mayClose } from "./calm";

const named = (name: string) => ({ $: { "android:name": name } });
const LAUNCHER = { action: [named("android.intent.action.MAIN")], category: [named("android.intent.category.LAUNCHER")] };
const SHARED = { action: [named("android.intent.action.SEND")], category: [named("android.intent.category.DEFAULT")], data: [{ $: { "android:mimeType": "image/*" } }] };
const LINKS = { $: { "android:autoVerify": "true" as const }, action: [named("android.intent.action.VIEW")], category: [named("android.intent.category.BROWSABLE")], data: [{ $: { "android:scheme": "https", "android:pathPrefix": "/p/" } }] };
/** As Expo makes it, as far as it matters here. */
const made = (filters: object[] = [LAUNCHER, LINKS, SHARED]) =>
  ({ manifest: { $: {}, queries: [], application: [{ $: { "android:name": ".MainApplication" }, activity: [{ $: { "android:name": ".MainActivity", "android:exported": "true" }, "intent-filter": filters }] }] } }) as unknown as Parameters<typeof addIcons>[0];
const parts = (manifest: ReturnType<typeof made>) => {
  const app = manifest.manifest.application![0]!;
  return { activity: app.activity![0]!, icons: app["activity-alias"]! };
};

test("the phone shows one icon from the start: the one that the build was made with", () => {
  for (const winter of [true, false]) {
    const { icons } = parts(addIcons(made(), winter));
    expect(icons.map(({ $ }) => [$!["android:name"], $!["android:enabled"]])).toEqual([[".IconNormal", String(!winter)], [".IconWinter", String(winter)]]);
    expect(new Set(icons.map(({ $ }) => $!["android:icon"])).size).toBe(2);
    for (const icon of icons) {
      expect(icon.$!["android:targetActivity"]).toBe(".MainActivity");
      expect(icon["intent-filter"]).toEqual([LAUNCHER]);
    }
  }
});

test("shared screenshots and links go past the icons, so they open the app with either one, and only once", () => {
  const { activity, icons } = parts(addIcons(made(), true));
  expect(activity["intent-filter"]).toEqual([LINKS, SHARED] as never);
  expect(activity.$["android:enabled"]).toBeUndefined();
  expect(JSON.stringify(icons)).not.toContain("SEND");
  expect(JSON.stringify(icons)).not.toContain("https");
});

test("doing it twice changes nothing, and a manifest without a launcher entry stops the build", () => {
  const once = addIcons(made(), true);
  const before = structuredClone(once);
  expect(addIcons(once, true)).toEqual(before);
  expect(() => addIcons(made([LINKS, SHARED]), true)).toThrow("launcher entry");
});

test("the names that the phone remembers are the ones that the Kotlin side switches", async () => {
  const kotlin = await Bun.file(new URL("../../modules/app-icon/android/src/main/java/com/slashit/appicon/AppIconModule.kt", import.meta.url)).text();
  for (const { $ } of parts(addIcons(made(), true)).icons) expect(kotlin).toContain(`"${$!["android:name"]!.slice(1)}"`);
});

test("the app is only closed for its icon where nothing can get lost", () => {
  expect(mayClose("/", [null, null])).toBe(true);
  expect(mayClose("/settings", [null, null])).toBe(true);
  for (const page of ["/new-payment", "/handle-share", "/payment/1", "/friend/p_1", "/edit-profile", "/borrow/p_1"]) expect(mayClose(page, [null, null])).toBe(false);
  // A split or a screenshot that is still on its way.
  expect(mayClose("/", ["[{}]", null])).toBe(false);
  expect(mayClose("/settings", [null, "[{}]"])).toBe(false);
});
