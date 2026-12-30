import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import type { OpenDb } from "./db";

// Only what runs on this computer brings tables up to date. On Neon several copies of the server start at any moment.
const migrationsFolder = join(import.meta.dir, "../drizzle");

/** Brings the tables of a Postgres server up to date. */
export async function updateTables(address: string): Promise<void> {
  const url = new URL(address);
  // That one may give every step another connection, and changing tables needs one that stays the same.
  if (url.hostname.split(".")[0]!.endsWith("-pooler")) throw new Error("DATABASE_URL is Neon's pooled address. Use the direct one, which Neon calls DATABASE_URL_UNPOOLED");
  if (!["localhost", "127.0.0.1"].includes(url.hostname)) url.searchParams.set("sslmode", "verify-full");
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await migrate(drizzle({ client }), { migrationsFolder });
  } finally {
    await client.end();
  }
}

/** Postgres that runs inside this process. For development and tests only. */
export async function openLocal(dataDir?: string): Promise<OpenDb> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = await PGlite.create(dataDir);
  const db = drizzle({ client });
  await migrate(db, { migrationsFolder });
  return { db, close: () => client.close() };
}
