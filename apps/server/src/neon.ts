import { readConfig } from "./config";
import { openPostgres } from "./db";
import { createApp } from "./http";

// The server on Neon, which runs it with Node.js. Neon fills in the addresses of the database and the storage.
// It keeps several requests in one copy and starts more copies when needed, so nothing that has to last may be kept in memory.
const { databaseUrl, ...config } = readConfig(process.env);
if (!databaseUrl) throw new Error("Neon gave no DATABASE_URL");

export default { fetch: createApp({ db: openPostgres(databaseUrl).db, note: (line) => console.warn(line), ...config }) };
