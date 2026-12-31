import { channelId, type Notice } from "@slashit/core";
import Constants from "expo-constants";
import {
  addNotificationReceivedListener,
  AndroidImportance,
  cancelScheduledNotificationAsync,
  deleteNotificationChannelAsync,
  dismissNotificationAsync,
  getAllScheduledNotificationsAsync,
  getDevicePushTokenAsync,
  getLastNotificationResponse,
  getNotificationChannelsAsync,
  getPermissionsAsync,
  getPresentedNotificationsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationCategoryAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";
import { BUZZ } from "./haptics";
import { OURS, type Reminder } from "./reminders";

export { clearLastNotificationResponse, useLastNotificationResponse } from "expo-notifications";
/** Whether a tap on a notification, or on one of its buttons, is still waiting to be dealt with. */
export const openedByNotification = () => getLastNotificationResponse() !== null;

/**
 * "off": not asked yet. "blocked": only the phone's settings can turn it on.
 * "unavailable": this build has no way to be reached while it is closed.
 */
export type PushState = "on" | "off" | "blocked" | "unavailable";

/** Whether our server can reach this phone. Without Firebase's file a build has no address to send to. iOS needs Apple's own service, which is not set up yet. */
const REACHABLE = Platform.OS === "android" && Constants.expoConfig?.extra?.push === true;

/** The app has no banner of its own for a reminder, because the server knows nothing about it. */
const isReminder = (data: Record<string, unknown> | undefined) => typeof data?.repayFriend === "string";
// While the app is open it shows its own banner, so the phone does not need to show one too. It still plays its sound.
setNotificationHandler({
  handleNotification: async ({ request }) => {
    const show = isReminder(request.content.data);
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: true, shouldSetBadge: false };
  },
});

/** The buttons under a friend request, and under a question. */
export const YES = ["accept", "yes"];
export const NO = ["reject", "no"];

const REMINDERS = "repayments";

/** What Android's settings list for SlashIt. They have to exist before Android asks for permission, and before anything arrives. */
async function makeChannels() {
  // Without a sound named here, each plays the phone's own notification sound.
  const channel = (kind: Parameters<typeof channelId>[0], name: string) => setNotificationChannelAsync(channelId(kind), { name, importance: AndroidImportance.HIGH, enableVibrate: true, vibrationPattern: BUZZ });
  await channel("splits", "New and changed splits");
  await channel("paid", "Paid and not paid");
  await channel("friends", "Friend requests");
  await setNotificationChannelAsync(REMINDERS, { name: "Reminders to pay back", importance: AndroidImportance.DEFAULT, enableVibrate: true, vibrationPattern: BUZZ });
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

/** What the phone says about notifications. Reminders need its permission also where our server cannot reach it. */
export const pushPermission = async () => (Platform.OS === "web" ? null : getPermissionsAsync());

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

/** Puts these in place of all that were set before, and takes those off the phone's list that say something else by now. */
export async function setReminders(owner: string, reminders: Reminder[]) {
  await makeChannels();
  for (const { identifier } of await getAllScheduledNotificationsAsync()) if (identifier.startsWith(OURS)) await cancelScheduledNotificationAsync(identifier);
  for (const { request } of await getPresentedNotificationsAsync())
    if (isReminder(request.content.data) && !reminders.some(({ key, text }) => key === request.content.data?.repayFriend && text === request.content.body)) await dismissNotificationAsync(request.identifier);
  for (const { id, key, at, text } of reminders)
    await scheduleNotificationAsync({ identifier: id, content: { title: "A gentle reminder", body: text, data: { repayFriend: key, repayOwner: owner } }, trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, channelId: REMINDERS } });
}

/** Runs when a notification comes in while the app is open. */
export function onPush(run: () => void) {
  const listener = addNotificationReceivedListener(run);
  return () => listener.remove();
}
