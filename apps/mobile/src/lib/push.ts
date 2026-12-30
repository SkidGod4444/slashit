import { channelId, type Notice } from "@slashit/core";
import Constants from "expo-constants";
import {
  addNotificationReceivedListener,
  AndroidImportance,
  deleteNotificationChannelAsync,
  dismissNotificationAsync,
  getDevicePushTokenAsync,
  getLastNotificationResponse,
  getNotificationChannelsAsync,
  getPermissionsAsync,
  getPresentedNotificationsAsync,
  requestPermissionsAsync,
  setNotificationCategoryAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";
import { BUZZ } from "./haptics";

export { clearLastNotificationResponse, useLastNotificationResponse } from "expo-notifications";
/** Whether a tap on a notification, or on one of its buttons, is still waiting to be dealt with. */
export const openedByNotification = () => getLastNotificationResponse() !== null;

/**
 * "off": not asked yet. "blocked": only the phone's settings can turn it on.
 * "unavailable": this build has no way to be reached while it is closed.
 */
export type PushState = "on" | "off" | "blocked" | "unavailable";

/** Without Firebase's file a build has no address to send to, so there is nothing to ask permission for. iOS needs Apple's own service, which is not set up yet. */
const REACHABLE = Platform.OS === "android" && Constants.expoConfig?.extra?.push === true;

// While the app is open it shows its own banner, so the phone does not need to show one too. It still plays its sound.
setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: true, shouldSetBadge: false }) });

/** The buttons under a friend request, and under a question. */
export const YES = ["accept", "yes"];
export const NO = ["reject", "no"];

/** What Android's settings list for SlashIt. They have to exist before Android asks for permission, and before anything arrives. */
async function makeChannels() {
  // Without a sound named here, each plays the phone's own notification sound.
  const channel = (kind: Parameters<typeof channelId>[0], name: string) => setNotificationChannelAsync(channelId(kind), { name, importance: AndroidImportance.HIGH, enableVibrate: true, vibrationPattern: BUZZ });
  await channel("splits", "New and changed splits");
  await channel("paid", "Paid and not paid");
  await channel("friends", "Friend requests");
  // Those from before a change would still be listed in the phone's settings.
  const ours = ["splits", "paid", "friends"] as const;
  for (const { id } of await getNotificationChannelsAsync()) if (ours.some((kind) => id.startsWith(kind) && id !== channelId(kind))) await deleteNotificationChannelAsync(id);
  // Both open the app, because Android would not run its code otherwise when it is closed.
  const buttons = (category: string, titles: [string, string]) =>
    setNotificationCategoryAsync(category, titles.map((buttonTitle) => ({ identifier: buttonTitle.toLowerCase(), buttonTitle, options: { opensAppToForeground: true } })));
  await buttons("request", ["Accept", "Reject"]);
  await buttons("question", ["Yes", "No"]);
}

/** Tells the server where to reach this phone. It has to be done again after every sign-in. */
async function connect(): Promise<PushState> {
  await makeChannels();
  let token: string;
  try {
    token = (await getDevicePushTokenAsync()).data;
  } catch {
    return "unavailable";
  }
  await api.saveDevice(token);
  return "on";
}

/** What the phone says about notifications, or null when this build cannot be reached anyway. */
export const pushPermission = async () => (REACHABLE ? getPermissionsAsync() : null);

/** Shows the phone's own question. */
export async function askPush() {
  await makeChannels();
  return requestPermissionsAsync();
}

export async function pushState(): Promise<PushState> {
  if (!REACHABLE) return "unavailable";
  const { granted, canAskAgain } = await getPermissionsAsync();
  return granted ? connect() : canAskAgain ? "off" : "blocked";
}

export async function turnOnPush(): Promise<PushState> {
  if (!REACHABLE) return "unavailable";
  const { granted, canAskAgain } = await askPush();
  return granted ? connect() : canAskAgain ? "off" : "blocked";
}

/** The notices that the phone's own list shows right now. */
export async function onPhone(): Promise<string[]> {
  if (Platform.OS === "web") return [];
  return (await getPresentedNotificationsAsync()).map(({ request }) => request.content.data?.noticeId).filter((id) => typeof id === "string");
}

/** Takes what is over off the phone's list: a friend request or a question that was answered, or something that is not true any more. */
export async function clearAsked({ id, requestId }: Pick<Notice, "id" | "requestId">) {
  if (Platform.OS === "web") return;
  for (const { request } of await getPresentedNotificationsAsync()) if (requestId ? request.content.data?.requestId === requestId : request.content.data?.noticeId === id) await dismissNotificationAsync(request.identifier);
}

/** Runs when a notification comes in while the app is open. */
export function onPush(run: () => void) {
  const listener = addNotificationReceivedListener(run);
  return () => listener.remove();
}
