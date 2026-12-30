import { checkUrl } from "../src/config";
import { updateTables } from "../src/tables";

// `bun run migrate` brings the tables of the database in DATABASE_URL up to date. The server on Neon does not do that itself.
const databaseUrl = checkUrl(process.env.DATABASE_URL);
if (!databaseUrl) throw new Error("Set DATABASE_URL in apps/server/.env.local first");
await updateTables(databaseUrl);
console.log("The tables are up to date");
