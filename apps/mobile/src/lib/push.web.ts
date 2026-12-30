// Browsers are only for trying the app, so they get no notifications.
export type PushState = "on" | "off" | "blocked" | "unavailable";
export const pushState = async (): Promise<PushState> => "unavailable";
export const turnOnPush = pushState;
export const onPush = (_run: () => void) => () => {};
export const useLastNotificationResponse = () => null;
export const openedByNotification = () => false;
export const clearLastNotificationResponse = () => {};
