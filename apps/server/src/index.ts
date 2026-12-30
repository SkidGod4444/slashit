import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { readConfig } from "./config";
import { openPostgres } from "./db";
import { createApp } from "./http";
import { openLocal, updateTables } from "./tables";

// The server on this computer, for development. Friends use the one in neon.ts.
const config = readConfig(process.env);

async function open() {
  if (config.databaseUrl) {
    await updateTables(config.databaseUrl);
    return openPostgres(config.databaseUrl);
  }
  const localData = join(import.meta.dir, "../../../.data/postgres");
  await mkdir(localData, { recursive: true });
  return openLocal(localData);
}

const { db } = await open();
const server = Bun.serve({ port: config.port, fetch: createApp({ db, note: (line) => console.warn(line), ...config }) });
console.log(`SlashIt server on ${server.url} using ${config.databaseUrl ? "Postgres" : "a local database in .data"}, ${config.files ? "with" : "without"} pictures, ${config.push ? "with" : "without"} notifications to phones`);
