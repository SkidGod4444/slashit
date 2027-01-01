import { afterAll, expect, spyOn, test } from "bun:test";
import { parsePayment, type Reading } from "@slashit/core";
import { DrizzleQueryError, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { copyData } from "../scripts/copy-data";
import { readConfig } from "../src/config";
import type { Db } from "../src/db";
import { reason } from "../src/errors";
import { createApp } from "../src/http";
import * as schema from "../src/schema";
import { openLocal, updateTables } from "../src/tables";
import { addFriend, payment, setup } from "./helpers";

const CLERK_SECRET_KEY = "sk_test_made_up";

const { tables } = schema;

const t = await setup();
afterAll(() => t.close());

test("other roles of the database see nothing and change nothing, even with every right on the tables", async () => {
  await t.reset();
  const asha = await t.signUp("+919876543210", "Asha");
  const rahul = await addFriend(asha, "Rahul", "+919876543211");
  await asha.call("POST", "/payments", payment([[rahul, 48000]]));

  // One after another, because a transaction has only one connection.
  const visible = async (db: Db) => {
    const counts: [string, number][] = [];
    for (const table of tables) counts.push([getTableName(table), await db.$count(table)]);
    return counts;
  };
  expect(Object.fromEntries(await visible(t.db))).toMatchObject({ users: 1, people: 1, payments: 1, shares: 1 });

  // Said by the database itself, because a table that is still empty shows nothing to anybody.
  const open = await t.db.select({ name: sql<string>`relname` }).from(sql`pg_class`).where(sql`relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm') AND NOT relrowsecurity`);
  expect(open).toEqual([]);

  await t.db.execute(sql`DO $$ BEGIN CREATE ROLE stranger; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  await t.db.execute(sql`GRANT USAGE ON SCHEMA public TO stranger`);
  await t.db.execute(sql`GRANT ALL ON ALL TABLES IN SCHEMA public TO stranger`);
  await t.db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE stranger`);
    expect((await visible(tx)).filter(([, count]) => count > 0)).toEqual([]);
    expect(await tx.transaction((inner) => inner.execute(sql`INSERT INTO users (phone) VALUES ('+919876543299')`)).catch((error) => String(error.cause))).toContain("row-level security");
  });
});

test("the list of tables is complete", () => {
  expect(tables.map(getTableName).sort()).toEqual(Object.values(schema).filter((table) => is(table, PgTable)).map(getTableName).sort());
});

test("everything can be copied into an empty database, and only into an empty one", async () => {
  await t.reset();
  const asha = await t.signUp("+919876543210", "Asha");
  const rahul = await t.signUp("+919876543211", "Rahul K");
  const friend = await addFriend(asha, "Rahul", "+919876543211");
  const group = (await asha.call("POST", "/groups", { name: "Flat" })).body;
  const reading: Reading = { lines: [], found: parsePayment([]), checked: true, reader: "vision", phone: null, app: "0.1.0", timeZone: null };
  const dinner = (await asha.call("POST", "/payments", payment([[friend, 48000]], { groupId: group.id, reading }))).body;
  await rahul.call("POST", `/shares/${dinner.shares[0].id}/settled`, { settled: true });
  await asha.call("POST", "/pay-links", { shareIds: [dinner.shares[0].id] });
  await rahul.call("PUT", "/devices", { token: "a-phone-that-can-be-reached" });
  await rahul.call("PUT", "/me/username", { username: "rahul_k" });
  await (await t.signUp("+919876543212", "Priya")).call("POST", "/people/by-username", { username: "rahul_k" });
  await rahul.call("POST", "/telemetry", { installId: crypto.randomUUID(), data: { model: "Pixel 11", battery: 80, lowPower: false } });

  await t.db.insert(schema.repayments).values({ userId: asha.me.id, upiRef: "123456789012" });
  const [sent] = await t.db.insert(schema.groupTransfers).values({ groupId: group.id, fromId: rahul.me.id, toId: asha.me.id, paise: 48000, covers: [{ shareId: dinner.shares[0].id, paise: 48000 }], restPaise: 0, createdAt: t.clock.now }).returning();
  await t.db.insert(schema.notices).values({ userId: asha.me.id, kind: "paid", title: "Rahul says they paid you", text: "Did it arrive?", groupId: group.id, transferId: sent!.id, createdAt: t.clock.now });
  const [vote] = await t.db.insert(schema.groupVotes).values({ groupId: group.id, userId: rahul.me.id, yes: [asha.me.id], createdAt: t.clock.now }).returning();
  await t.db.insert(schema.notices).values({ userId: rahul.me.id, kind: "splits", title: "Flat may take you out", text: "Settle up to stay", groupId: group.id, voteId: vote!.id, createdAt: t.clock.now });
  const [asked] = await t.db.insert(schema.loanRequests).values({ id: crypto.randomUUID(), fromId: rahul.me.id, toId: asha.me.id, amountPaise: 150000, dueOn: "2027-01-15", adjusts: true, changedAt: t.clock.now, createdAt: t.clock.now }).returning();
  await t.db.insert(schema.notices).values({ userId: asha.me.id, kind: "splits", title: "Rahul asks to borrow ₹1,500", text: "Until 15 January", loanId: asked!.id, createdAt: t.clock.now });
  expect((await asha.callNew("POST", `/payments/${dinner.id}/monthly`, { yes: true })).status).toBe(200);
  const copy = await openLocal();
  const all = (db: Db) => Promise.all(tables.map((table) => db.select().from(table)));
  const before = await all(t.db);
  expect(before.every((rows) => rows.length > 0)).toBe(true);
  expect(await copyData(t.db, copy.db)).toBe(before.flat().length);
  expect(await all(copy.db)).toEqual(before);
  await expect(copyData(t.db, copy.db)).rejects.toThrow("already accounts");
  expect(await all(copy.db)).toEqual(before);
  // What happens next gets a number of its own.
  const [last] = before[tables.indexOf(schema.history)]!.slice(-1) as [typeof schema.history.$inferSelect];
  const { id, ...step } = last;
  expect((await copy.db.insert(schema.history).values(step).returning({ id: schema.history.id }))[0]!.id).toBeGreaterThan(id);
  await copy.close();
});

test("a failed query does not put anyone's address in the log", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const broken = await setup();
  await broken.close();
  const app = createApp({ db: broken.db, accounts: broken.clerk.accounts });
  const headers = { authorization: `Bearer ${broken.clerk.enter("asha@example.com")}` };
  const res = await app(new Request("http://test/me", { headers }));
  const written = log.mock.calls.map((call) => Bun.inspect(call)).join("\n");
  log.mockRestore();
  expect(res.status).toBe(500);
  expect(written).not.toBe("");
  expect(written).not.toContain("asha@example.com");

  const taken = Object.assign(new Error("duplicate key value"), { detail: "Key (phone)=(+919876543210) already exists." });
  expect(reason(new DrizzleQueryError("insert into users", ["+919876543210"], taken))).toStartWith("Error: duplicate key value");
  expect(reason(new DrizzleQueryError("insert into users", ["+919876543210"], taken))).not.toContain("9876543210");
});

test("the usual mistakes with the address of the database are explained", () => {
  const read = (DATABASE_URL: string) => readConfig({ DATABASE_URL, CLERK_SECRET_KEY }).databaseUrl;
  const good = "postgresql://owner:secret@ep-quiet-sky-a1b2c3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
  expect(read(good)).toBe(good);
  expect(readConfig({ DATABASE_URL: "", CLERK_SECRET_KEY }).databaseUrl).toBeUndefined();
  expect(() => read(good.replace("secret", "se/cr#et"))).toThrow("%23");
});

test("tables are never changed through Neon's pooled address, which requests do use", async () => {
  const pooled = "postgresql://owner:secret@ep-quiet-sky-a1b2c3-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
  expect(readConfig({ DATABASE_URL: pooled, CLERK_SECRET_KEY }).databaseUrl).toBe(pooled);
  await expect(updateTables(pooled)).rejects.toThrow("DATABASE_URL_UNPOOLED");
});

test("the storage needs all four of its settings, or none", () => {
  const all = { CLERK_SECRET_KEY, AWS_ENDPOINT_URL_S3: "https://storage.test", AWS_ACCESS_KEY_ID: "id", AWS_SECRET_ACCESS_KEY: "made-up", AWS_REGION: "ap-southeast-1" };
  const link = readConfig(all).files!.link("pfp", "one.webp");
  expect(link).toStartWith("https://storage.test/pfp/one.webp?");
  expect(link).toContain("X-Amz-Expires=900");
  expect(link).not.toContain("made-up");
  expect(readConfig({ CLERK_SECRET_KEY }).files).toBeUndefined();
  expect(() => readConfig({ ...all, AWS_REGION: undefined })).toThrow("AWS_REGION");
});
