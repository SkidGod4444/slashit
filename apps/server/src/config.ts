import { readFileSync } from "node:fs";
import { clerkAccounts } from "./clerk";
import { neonFiles, type Files } from "./files";
import { firebasePush } from "./firebase";
import type { AndroidApp } from "./http";
import type { Push } from "./notices";

type Env = Record<string, string | undefined>;

export function readConfig(env: Env) {
  if (!env.CLERK_SECRET_KEY) throw new Error("Set CLERK_SECRET_KEY, for example in apps/server/.env.local. Without it nobody can sign in");
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: checkUrl(env.DATABASE_URL),
    accounts: clerkAccounts(env.CLERK_SECRET_KEY),
    files: readStorage(env),
    push: readFirebase(env),
    androidApps: readAndroidApps(env.ANDROID_APPS),
    webOrigin: env.WEB_ORIGIN,
  };
}

/** Like "com.slashit.app=FA:C6:…", with a comma between two. Android opens links to this server only in an app that is named here. */
function readAndroidApps(text = ""): AndroidApp[] {
  return text.split(",").filter(Boolean).map((one) => {
    const [id = "", print = ""] = one.trim().split("=");
    if (!/^[\w.]+$/.test(id) || !/^([\dA-F]{2}:){31}[\dA-F]{2}$/.test(print)) throw new Error("ANDROID_APPS has to look like com.slashit.app=FA:C6:…, with the whole SHA-256 print");
    return { id, print };
  });
}

/** The key that Firebase makes for a service account: the path of its file on this computer, or what is in the file on Neon. It must stay out of the repository. */
function readFirebase(env: Env): Push | undefined {
  const key = env.FIREBASE_KEY || (env.FIREBASE_KEY_FILE && readFileSync(env.FIREBASE_KEY_FILE, "utf8"));
  return key ? firebasePush(JSON.parse(key)) : undefined;
}

/** What goes wrong when copying the address of a database. */
export function checkUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  if (!URL.canParse(url)) throw new Error("DATABASE_URL is not an address. If the password has characters like # / ? or @ in it, write them as %23 %2F %3F %40");
  return url;
}

/** Neon gives these four together. The database and the storage have to be of the same branch. */
function readStorage(env: Env): Files | undefined {
  if (!env.AWS_ENDPOINT_URL_S3) return undefined;
  const [accessKeyId, secretAccessKey, region] = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"].map((name) => {
    if (!env[name]) throw new Error(`Set ${name} too. It comes with AWS_ENDPOINT_URL_S3`);
    return env[name];
  }) as [string, string, string];
  return neonFiles({ accessKeyId, secretAccessKey, region, endpoint: env.AWS_ENDPOINT_URL_S3 });
}
