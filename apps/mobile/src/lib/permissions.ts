import { getPermissionsAsync as contacts, requestPermissionsAsync as askContacts } from "expo-contacts";
import { getCameraPermissionsAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { askPush, pushPermission } from "./push";
import { loadSecret, saveSecret } from "./storage";

/** Everything SlashIt needs a yes for. Pictures are not in it, because picking or sharing one needs no permission. */
export type Permission = "notifications" | "camera" | "contacts";
type Answer = { granted: boolean; canAskAgain: boolean };

const PHONE: Record<Permission, { look: () => Promise<Answer | null>; ask: () => Promise<Answer> }> = {
  notifications: { look: pushPermission, ask: askPush },
  camera: { look: getCameraPermissionsAsync, ask: requestCameraPermissionsAsync },
  contacts: { look: contacts, ask: askContacts },
};
const ORDER = Object.keys(PHONE) as Permission[];

/** The ones that were asked for when the app opened. After that, each is asked for again only where it is used. */
const KEY = "slashit.asked";
const asked = async () => ((await loadSecret(KEY).catch(() => null)) ?? "").split(",");

/** What to ask for now: neither allowed yet, nor asked for before, nor blocked in the phone's settings. */
export async function permissionsToAsk(): Promise<Permission[]> {
  const before = await asked();
  const open = await Promise.all(
    ORDER.map(async (permission) => {
      if (before.includes(permission)) return false;
      const answer = await PHONE[permission].look().catch(() => null);
      return answer !== null && !answer.granted && answer.canAskAgain;
    }),
  );
  return ORDER.filter((_, i) => open[i]);
}

/** What is allowed right now, without asking. */
export const isAllowed = async (permission: Permission) => (await PHONE[permission].look())?.granted;

/** Shows the phone's own question, and says whether the answer was yes. */
export async function askFor(permission: Permission): Promise<boolean> {
  const { granted } = await PHONE[permission].ask().catch(() => ({ granted: false }));
  await saveSecret(KEY, [...(await asked()), permission].filter(Boolean).join()).catch(() => {});
  return granted;
}
