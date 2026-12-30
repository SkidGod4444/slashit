import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "@neon/config/v1";

// The file with the key for notifications. Its path starts at the server's folder, like everything in the server's .env.local.
const keyFile = process.env.FIREBASE_KEY_FILE;

/** What SlashIt uses on Neon. `bun run deploy` makes the real server match this, and `bun run deploy:dev` the one where a release is tried first. */
export default defineConfig({
  auth: true,
  buckets: {
    // Profile pictures and payment screenshots. Both are private: the server hands out links that work for a few minutes.
    pfp: { access: "private" },
    images: { access: "private" },
  },
  functions: {
    // The server. This name is part of its address, so it stays.
    api: {
      name: "SlashIt server",
      source: "./apps/server/dist",
      bundler: "none",
      env: {
        CLERK_SECRET_KEY: { value: process.env.CLERK_SECRET_KEY, required: true },
        ANDROID_APPS: { value: process.env.ANDROID_APPS, required: false },
        // A new branch has a copy of everyone's phones. Empty its table "devices" before it gets this key, so that nobody hears about tests. The branch "dev" was emptied.
        FIREBASE_KEY: { value: keyFile && readFileSync(resolve("apps/server", keyFile), "utf8"), required: "default-branch" },
      },
    },
  },
  preview: { realtime: true },
  // Branches made for trying things out are deleted after a week.
  branch: (branch) => (branch.isDefault || branch.exists ? {} : { ttl: "7d" }),
});
