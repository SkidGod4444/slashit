import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/** Copies an image into the app's cache, because a shared file is deleted once the share has been handled. */
export function keepCopy(uri: string): string {
  const source = new File(uri);
  const copy = new File(Paths.cache, `${randomUUID()}${source.extension || ".jpg"}`);
  source.copySync(copy);
  return copy.uri;
}

/** Deletes the app's own copy of a screenshot. The original in the photo library is never touched. */
export function removeCopy(uri: string) {
  try {
    if (uri.startsWith(Paths.cache.uri)) new File(uri).delete();
  } catch {
    // The system clears this folder by itself, so a failed delete is not worth interrupting anyone for.
  }
}

/** How every JPEG, PNG and WebP begins. The server reads these three. */
const READABLE = [0xff, 0x89, 0x52];

/** What is in a picture on this phone, or null when it is gone. Many cameras save photos as HEIC, which becomes a JPEG here. */
export async function readPicture(uri: string): Promise<ArrayBuffer | null> {
  const file = new File(uri);
  if (!file.exists) return null;
  const bytes = await file.arrayBuffer();
  if (READABLE.includes(new Uint8Array(bytes)[0]!)) return bytes;
  const drawn = await ImageManipulator.manipulate(uri, { maxWidth: 3200, maxHeight: 3200 })
    .renderAsync()
    .then((picture) => picture.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 }))
    .catch(() => null);
  // The server says it best when something is not a picture at all.
  if (!drawn) return bytes;
  const jpeg = await new File(drawn.uri).arrayBuffer();
  removeCopy(drawn.uri);
  return jpeg;
}

/** What still has to be done or answered, and outlives the app being closed: splits that are not saved yet, a repayment that nobody has confirmed, screenshots of repayments that are not sent yet, when reminders come, what was told after an update, and the last month that was looked at. */
export type Kept = "waiting-splits" | "repayment" | "receipts" | "reminders" | "told" | "recap" | "winter";
const kept = (name: Kept) => new File(Paths.document, `${name}.json`);
export function keep(name: Kept, text: string | null) {
  const file = kept(name);
  if (text !== null) file.writeSync(text);
  else if (file.exists) file.delete();
}
export const readKept = (name: Kept) => (kept(name).exists ? kept(name).textSync() : null);
