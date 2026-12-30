import { afterAll, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { telemetry } from "../src/schema";
import { setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client;
beforeEach(async () => {
  await t.reset();
  t.clock.now = new Date("2026-12-30T12:00:00Z");
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul K")]);
});
afterAll(() => t.close());

const installId = randomUUID();
const data = { model: "Pixel 11", osVersion: "17", battery: 80, lowPower: false };
const DAY = 24 * 3600 * 1000;

test("what a phone says about itself is kept with the account and the time", async () => {
  expect((await asha.call("POST", "/telemetry", { installId, data })).status).toBe(204);
  t.clock.now = new Date(t.clock.now.getTime() + 60_000);
  expect((await asha.call("POST", "/telemetry", { installId, data: { ...data, battery: 79 } })).status).toBe(204);
  const rows = await t.db.select().from(telemetry).orderBy(telemetry.createdAt);
  expect(rows).toMatchObject([
    { userId: asha.me.id, installId, data, createdAt: new Date("2026-12-30T12:00:00Z") },
    { userId: asha.me.id, installId, data: { ...data, battery: 79 }, createdAt: new Date("2026-12-30T12:01:00Z") },
  ]);
});

test("only someone who is signed in can add to it, and nobody can read it through the app", async () => {
  expect((await t.call("POST", "/telemetry", { installId, data })).status).toBe(401);
  await asha.call("POST", "/telemetry", { installId, data });
  for (const one of [asha, rahul]) expect((await one.call("GET", "/telemetry")).status).toBe(404);
});

test("it stays small and simple", async () => {
  const many = Object.fromEntries(Array.from({ length: 81 }, (_, i) => [`a${i}`, i]));
  for (const wrong of [{ installId: "mine", data }, { installId, data: many }, { installId, data: { model: "x".repeat(201) } }, { installId, data: { model: { inside: 1 } } }, { installId, data: { "a b": 1 } }, { installId }])
    expect((await asha.call("POST", "/telemetry", wrong)).status).toBe(400);
  expect(await t.db.$count(telemetry)).toBe(0);
});

test("it goes away after 90 days, and there are never more than 500 of one person", async () => {
  const old = (userId: string, ago: number) => ({ userId, installId, data, createdAt: new Date(t.clock.now.getTime() - ago) });
  await t.db.insert(telemetry).values([old(asha.me.id, 91 * DAY), old(asha.me.id, 89 * DAY), old(rahul.me.id, 91 * DAY)]);
  await asha.call("POST", "/telemetry", { installId, data });
  const kept = async () => Object.fromEntries((await t.db.select({ id: telemetry.userId, rows: count() }).from(telemetry).groupBy(telemetry.userId)).map((one) => [one.id === asha.me.id ? "asha" : "rahul", one.rows]));
  // Rahul's go when his phone sends the next one.
  expect(await kept()).toEqual({ asha: 2, rahul: 1 });

  await t.db.insert(telemetry).values(Array.from({ length: 510 }, (_, i) => old(asha.me.id, 60_000 + i)));
  await asha.call("POST", "/telemetry", { installId, data: { model: "the newest" } });
  expect(await kept()).toEqual({ asha: 500, rahul: 1 });
  expect(await t.db.select({ data: telemetry.data }).from(telemetry).where(eq(telemetry.userId, asha.me.id)).orderBy(telemetry.createdAt).offset(499)).toEqual([{ data: { model: "the newest" } }]);
});
