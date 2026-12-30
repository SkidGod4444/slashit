import Constants from "expo-constants";

/** Whether the logo has snow on it. Set in app.config.ts, together with the app icon. */
export const WINTER = Constants.expoConfig?.extra?.winter === true;
