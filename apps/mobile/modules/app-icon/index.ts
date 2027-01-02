import { requireOptionalNativeModule } from "expo";

type AppIcon = {
  /** Puts the icon with snow on the home screen, or the normal one, once nobody sees the app any more. */
  show(winter: boolean): void;
};

/** Only on Android. An iPhone shows a dialog of its own each time an icon changes, and changes none while the app is closed. */
export const appIcon = requireOptionalNativeModule<AppIcon>("AppIcon");
