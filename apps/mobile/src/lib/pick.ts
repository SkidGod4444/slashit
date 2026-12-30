import { normalizePhone } from "@slashit/core";
import { Contact, requestPermissionsAsync } from "expo-contacts";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import { openSettings } from "expo-linking";
import { ask, tell } from "./dialogs";

/** A picture from the phone, as it is. */
export async function pickPicture(): Promise<string | null> {
  const result = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}

/** Takes a photo with the phone's own camera. It is not added to the photo library. At full quality it would be too large to save. */
export async function takePicture(): Promise<string | null> {
  const { granted } = await requestCameraPermissionsAsync();
  if (!granted) {
    if (await ask("The camera is turned off", "Allow the camera for SlashIt in the phone's settings, or pick a picture instead.", "Open settings")) await openSettings();
    return null;
  }
  const result = await launchCameraAsync({ mediaTypes: ["images"], quality: 0.6 });
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}

/** Opens the phone's own contact list. The app reads only the contact that is picked. */
export async function pickContact(): Promise<{ name: string; phones: string[] } | null> {
  const { granted } = await requestPermissionsAsync();
  if (!granted) {
    tell("Contacts are turned off", "Allow contacts for SlashIt in Settings, or type the number instead.");
    return null;
  }
  const contact = await Contact.presentPicker();
  if (!contact) return null;
  const [name, phones] = await Promise.all([contact.getFullName(), contact.getPhones()]);
  const numbers = phones.map((phone) => normalizePhone(phone.number ?? "")).filter((phone) => phone !== null);
  return { name: name ?? "", phones: [...new Set(numbers)] };
}
