import { join } from "node:path";
import { sql } from "drizzle-orm";
import { checkUrl } from "../src/config";
import { openPostgres, type Db } from "../src/db";
import { history, tables, users } from "../src/schema";
import { openLocal, updateTables } from "../src/tables";

/** Copies everything into an empty database, all of it or nothing. Returns how many rows there were. */
export async function copyData(from: Db, to: Db): Promise<number> {
  return to.transaction(async (tx) => {
    if (await tx.$count(users)) throw new Error("There are already accounts in the new database. Nothing was copied");
    let copied = 0;
    for (const table of tables) {
      const rows = await from.select().from(table);
      // Postgres takes at most 65,535 values at once.
      for (let i = 0; i < rows.length; i += 1000) await tx.insert(table).overridingSystemValue().values(rows.slice(i, i + 1000));
      copied += rows.length;
    }
    // Its rows are numbered by Postgres, which goes on from here.
    await tx.execute(sql`SELECT setval(pg_get_serial_sequence('history', 'id'), (SELECT max(id) FROM ${history}))`);
    return copied;
  });
}

// `bun run copy-data` moves from the database in .data to the one in DATABASE_URL. Stop the server first.
if (import.meta.main) {
  const databaseUrl = checkUrl(process.env.DATABASE_URL);
  if (!databaseUrl) throw new Error("Set DATABASE_URL in apps/server/.env first");
  const from = await openLocal(join(import.meta.dir, "../../../.data/postgres"));
  await updateTables(databaseUrl);
  const to = openPostgres(databaseUrl);
  console.log(`Copied ${await copyData(from.db, to.db)} rows`);
  await Promise.all([from.close(), to.close()]);
}
