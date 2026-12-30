import { checkUrl } from "../src/config";
import { updateTables } from "../src/tables";

// `bun run migrate` brings the tables of the database in DATABASE_URL up to date. The server on Neon does not do that itself.
const databaseUrl = checkUrl(process.env.DATABASE_URL);
if (!databaseUrl) throw new Error("Set DATABASE_URL first. `bun run deploy` and `bun run deploy:dev` do that by themselves");
await updateTables(databaseUrl);
console.log(`The tables on ${new URL(databaseUrl).hostname} are up to date`);
