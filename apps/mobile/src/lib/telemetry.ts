import * as Application from "expo-application";
import * as Battery from "expo-battery";
import * as Device from "expo-device";
import { Paths } from "expo-file-system";
import { getCalendars, getLocales } from "expo-localization";
import { getNetworkStateAsync, isAirplaneModeEnabledAsync } from "expo-network";
import { Observe } from "expo-observe";
import * as Updates from "expo-updates";
import { Dimensions, PixelRatio, Platform } from "react-native";
import { api } from "./api";
import { isAllowed } from "./permissions";

type Value = string | number | boolean | null | undefined;
const ANDROID = Platform.OS === "android";
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * What a phone tells every app without asking anyone. Nothing here names the person or can be used to follow the phone
 * into other apps, so there is no advertising ID, serial number, IP address or name of the phone, and nothing about
 * where it is or what else is on it.
 */
const READ: Record<string, () => Value | Promise<Value>> = {
  // The phone
  platform: () => Platform.OS,
  brand: () => Device.brand,
  manufacturer: () => Device.manufacturer,
  model: () => Device.modelName,
  modelId: () => Device.modelId,
  design: () => Device.designName,
  product: () => Device.productName,
  type: () => Device.deviceType && Device.DeviceType[Device.deviceType],
  cpu: () => Device.supportedCpuArchitectures?.join(),
  memory: () => Device.totalMemory,
  appMemory: () => (ANDROID ? Device.getMaxMemoryAsync() : null),
  real: () => Device.isDevice,
  rooted: () => Device.isRootedExperimentalAsync(),
  // Its system
  os: () => Device.osName,
  osVersion: () => Device.osVersion,
  osLevel: () => Device.platformApiLevel,
  osBuild: () => Device.osBuildId,
  osFingerprint: () => Device.osBuildFingerprint,
  // The app
  appVersion: () => Application.nativeApplicationVersion,
  appBuild: () => Application.nativeBuildVersion,
  appInstalled: async () => day(await Application.getInstallationTimeAsync()),
  appUpdated: async () => (ANDROID ? day(await Application.getLastUpdateTimeAsync()) : null),
  updateId: () => Updates.updateId,
  updateChannel: () => Updates.channel,
  runtime: () => Updates.runtimeVersion,
  development: () => __DEV__,
  // The screen
  screenWidth: () => Math.round(Dimensions.get("screen").width),
  screenHeight: () => Math.round(Dimensions.get("screen").height),
  screenScale: () => PixelRatio.get(),
  fontScale: () => PixelRatio.getFontScale(),
  // Language and region
  language: () => getLocales()[0].languageTag,
  languages: () => getLocales().map((one) => one.languageTag).join(),
  region: () => getLocales()[0].regionCode,
  currency: () => getLocales()[0].currencyCode,
  measures: () => getLocales()[0].measurementSystem,
  timeZone: () => getCalendars()[0].timeZone,
  calendar: () => getCalendars()[0].calendar,
  clock24: () => getCalendars()[0].uses24hourClock,
  // How it is doing
  battery: async () => Math.round((await Battery.getBatteryLevelAsync()) * 100),
  charging: async () => Battery.BatteryState[await Battery.getBatteryStateAsync()],
  lowPower: () => Battery.isLowPowerModeEnabledAsync(),
  // When this is on, the phone may hold back notifications.
  batterySaving: () => (ANDROID ? Battery.isBatteryOptimizationEnabledAsync() : null),
  network: async () => (await getNetworkStateAsync()).type,
  online: async () => (await getNetworkStateAsync()).isInternetReachable,
  airplane: () => (ANDROID ? isAirplaneModeEnabledAsync() : null),
  // Apple does not let an app send these two or the time since the last restart anywhere.
  storage: () => (ANDROID ? Paths.totalDiskSpace : null),
  storageFree: () => (ANDROID ? Paths.availableDiskSpace : null),
  upMinutes: async () => (ANDROID ? Math.round((await Device.getUptimeAsync()) / 60_000) : null),
  // What was allowed
  mayNotify: () => isAllowed("notifications"),
  mayUseCamera: () => isAllowed("camera"),
  mayUseContacts: () => isAllowed("contacts"),
};

/** Whatever a phone cannot say is left out, and so is what the server would refuse, because that would cost everything else too. */
async function readPhone() {
  const data: Record<string, string | number | boolean> = {};
  await Promise.all(
    Object.entries(READ).map(async ([name, look]) => {
      const value = await Promise.resolve().then(look).catch(() => null);
      if (typeof value === "string") data[name] = value.slice(0, 200);
      else if (typeof value === "boolean" || Number.isFinite(value)) data[name] = value!;
    }),
  );
  return data;
}

let sentFor: string | null = null;

/** Sends it once each time the app is opened. Nobody waits for it, and nobody is told when it does not get through. */
export async function sendTelemetry(userId: string) {
  const installId = Observe.clientId;
  if (!installId || sentFor === userId) return;
  sentFor = userId;
  try {
    await api.saveTelemetry({ installId, data: await readPhone() });
  } catch {
    // The next time will do.
  }
}
