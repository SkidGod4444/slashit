import { AndroidHaptics, impactAsync, ImpactFeedbackStyle, notificationAsync, NotificationFeedbackType, performAndroidHapticsAsync, selectionAsync } from "expo-haptics";
import { Platform, Vibration } from "react-native";

/** Android's own touch feedback, which follows the phone's vibration setting, and the matching one on iOS. Browsers get none. */
function play(android: AndroidHaptics, ios: () => Promise<void>) {
  if (Platform.OS === "web") return;
  // A phone that cannot vibrate is no reason to stop.
  (Platform.OS === "android" ? performAndroidHapticsAsync(android) : ios()).catch(() => {});
}

/** SlashIt's own vibration, so that a notification can be told apart in a pocket: two taps on the coin and a long cut. It goes wait, buzz, wait, buzz. */
export const BUZZ = [0, 80, 90, 80, 170, 450];

/** Small vibrations that answer a touch. */
export const feel = {
  /** Moving from one choice to the next. */
  tick: () => play(AndroidHaptics.Segment_Tick, selectionAsync),
  /** Something opened, closed or was caught. */
  tap: () => play(AndroidHaptics.Context_Click, () => impactAsync(ImpactFeedbackStyle.Light)),
  /** It worked: paid, saved. */
  done: () => play(AndroidHaptics.Confirm, () => notificationAsync(NotificationFeedbackType.Success)),
  /** It did not work, or something is missing. */
  wrong: () => play(AndroidHaptics.Reject, () => notificationAsync(NotificationFeedbackType.Error)),
  /** News from a friend. Stronger, because the phone may be lying on a table. iOS has only its own one buzz. */
  news: () => Platform.OS !== "web" && Vibration.vibrate(Platform.OS === "android" ? BUZZ : undefined),
};
