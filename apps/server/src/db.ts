import { attachDatabasePool } from "@neon/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";

/** The database, or a transaction in it. The same for a Postgres server and for the one inside this process. */
export type Db = PgDatabase<PgQueryResultHKT>;
export type OpenDb = { db: Db; close: () => Promise<void> };

export const onThisComputer = (address: URL): boolean => ["localhost", "127.0.0.1"].includes(address.hostname);

/** Connects to a Postgres server, such as Neon, when it is first needed. Its tables have to be up to date already. */
export function openPostgres(address: string): OpenDb {
  const url = new URL(address);
  // This is what `require` means to this library too, but then it warns about it.
  if (!onThisComputer(url)) url.searchParams.set("sslmode", "verify-full");
  // Every copy of the server that Neon starts has its own connections, so each keeps only a few.
  const pool = new Pool({ connectionString: url.href, max: 5, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 10_000 });
  // Neon stops a database that nobody has used for five minutes, and closes what was still connected to it.
  attachDatabasePool(pool);
  return { db: drizzle({ client: pool }), close: () => pool.end() };
}
