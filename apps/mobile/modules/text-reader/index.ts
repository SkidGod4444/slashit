import type { TextLine } from "@slashit/core";
import { requireOptionalNativeModule } from "expo";

const native = requireOptionalNativeModule<{ readText(uri: string): Promise<TextLine[]> }>("TextReader");

/** Reads the text in an image on this phone, without the internet. */
export async function readText(uri: string): Promise<TextLine[]> {
  if (!native) throw new Error("Reading text needs the iOS or Android app");
  return native.readText(uri);
}
