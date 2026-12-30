import aws4 from "aws4";
import sharp from "sharp";
import { HttpError } from "./errors";

// It could also read drawings and documents, which are programs of a kind. Only what phones save is let in.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({ operation: ["VipsForeignLoadJpeg", "VipsForeignLoadPng", "VipsForeignLoadWebp"] });

/** Where pictures are kept. Nothing in there is public: whoever may see one gets a link that works for some minutes. */
export type Files = {
  put: (bucket: string, key: string, bytes: Uint8Array) => Promise<unknown>;
  link: (bucket: string, key: string) => string;
  remove: (bucket: string, key: string) => Promise<unknown>;
};

const TYPE = "image/webp";
const LINK_SECONDS = 15 * 60;

/** The storage of a Neon branch, which speaks the language of Amazon's S3. */
export function neonFiles({ endpoint, region, ...keys }: { accessKeyId: string; secretAccessKey: string; endpoint: string; region: string }): Files {
  const { origin, host } = new URL(endpoint);
  /** An address with which anyone can do one thing with one file, for some time. */
  const sign = (method: string, bucket: string, key: string, seconds: number) =>
    origin + aws4.sign({ service: "s3", region, host, method, path: `/${bucket}/${key}?X-Amz-Expires=${seconds}`, signQuery: true }, keys).path;
  const send = async (method: string, bucket: string, key: string, content?: Pick<RequestInit, "body" | "headers">) => {
    const { ok, status } = await fetch(sign(method, bucket, key, 60), { ...content, method, signal: AbortSignal.timeout(30_000) });
    if (!ok) throw new Error(`The storage answered with ${status}`);
  };
  return {
    put: (bucket, key, bytes) => send("PUT", bucket, key, { body: bytes as Uint8Array<ArrayBuffer>, headers: { "content-type": TYPE } }),
    link: (bucket, key) => sign("GET", bucket, key, LINK_SECONDS),
    remove: (bucket, key) => send("DELETE", bucket, key),
  };
}

/** The two kinds of pictures, by the name they have in the tables and in answers. */
const KINDS = {
  /** A profile picture. */
  photo: { bucket: "pfp", side: 512, quality: 80 },
  /** The screenshot of a payment. It keeps the size of a phone's screen, so that small print stays readable. */
  image: { bucket: "images", side: 3200, quality: 85 },
};
type Kind = keyof typeof KINDS;

/** Answers name a picture by its key. The key becomes a link while the answer is written, so that nothing else has to know where pictures are. */
export const writeLinks = (files: Files | undefined) => (name: string, value: unknown) =>
  typeof value === "string" && (name === "photo" || name === "image") ? (files?.link(KINDS[name].bucket, value) ?? null) : value;

/**
 * Keeps a new picture, or none, in place of the one there was. `write` puts the new key in the table and returns the old one.
 * Whichever of the two is not in the table afterwards is deleted.
 */
export async function replacePicture(files: Files | undefined, kind: Kind, bytes: Uint8Array | null, write: (key: string | null) => Promise<string | null>): Promise<void> {
  const key = bytes && (await savePicture(files, kind, bytes));
  let unused = key;
  try {
    unused = await write(key);
  } finally {
    await removePicture(files, kind, unused);
  }
}

/** Every picture gets a name of its own, so that a link never shows another picture later. */
async function savePicture(files: Files | undefined, kind: Kind, bytes: Uint8Array): Promise<string> {
  if (!files) throw new HttpError(503, "no_storage", "Pictures cannot be saved right now");
  const { bucket, side, quality } = KINDS[kind];
  const drawn = await redraw(bytes, side, quality);
  const key = `${crypto.randomUUID()}.webp`;
  try {
    await files.put(bucket, key, drawn);
  } catch (error) {
    console.error("Could not save a picture:", (error as Error).message);
    // Unlike a server without storage, this goes away by itself, so apps try again.
    throw new HttpError(503, "server_error", "Pictures cannot be saved right now");
  }
  return key;
}

/** Draws a picture again, because a photo also carries where and when it was taken. It is turned first, because the note that says how is lost too. */
async function redraw(bytes: Uint8Array, side: number, quality: number): Promise<Uint8Array> {
  try {
    const picture = sharp(bytes, { limitInputPixels: 64_000_000, failOn: "error" }).autoOrient();
    return await picture.resize(side, side, { fit: "inside", withoutEnlargement: true }).webp({ quality }).toBuffer();
  } catch {
    throw new HttpError(400, "not_a_picture", "This picture cannot be read. Choose another one");
  }
}

/** The tables do not name it any more, so a failure here leaves a file that nobody can get to. */
export async function removePicture(files: Files | undefined, kind: Kind, key: string | null): Promise<void> {
  if (files && key) await files.remove(KINDS[kind].bucket, key).catch((error) => console.error("Could not delete a picture:", (error as Error).message));
}
