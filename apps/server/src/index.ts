import { readConfig } from "./config";
import { onThisComputer, openPostgres } from "./db";
import { createApp } from "./http";
import { updateTables } from "./tables";

// The server on this computer, for development. Friends use the one in neon.ts.
const config = readConfig(process.env);
// Nothing that is still being tried out may touch the money of real people.
if (!config.databaseUrl) throw new Error("Start the server with `bun run server` in the main folder, and keep DATABASE_URL as it is in apps/server/.env.example. The database runs in Docker");
if (!onThisComputer(new URL(config.databaseUrl))) throw new Error("DATABASE_URL is not on this computer. Development uses the database in Docker, see README.md");

await updateTables(config.databaseUrl);
const { db } = await openPostgres(config.databaseUrl);
const server = Bun.serve({ port: config.port, fetch: createApp({ db, note: (line) => console.warn(line), ...config }) });
console.log(`SlashIt server on ${server.url} using Postgres, ${config.files ? "with" : "without"} pictures, ${config.push ? "with" : "without"} notifications to phones`);
