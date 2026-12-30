import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from "expo-sharing";
import { keepCopy } from "./files";

export const hasSharedImage = () => getSharedPayloads().length > 0;

/** Takes the image sent from another app's share menu, or null if there is none. */
export async function takeSharedImage(): Promise<string | null> {
  try {
    const payloads = await getResolvedSharedPayloadsAsync();
    const image = payloads.find((payload) => payload.contentType === "image")?.contentUri;
    return image ? keepCopy(image) : null;
  } finally {
    clearSharedPayloads();
  }
}
