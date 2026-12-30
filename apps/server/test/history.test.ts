import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { FriendDetail, History, Notice, Payment, Person } from "@slashit/core";
import { eq, sql } from "drizzle-orm";
import { history as steps, payments } from "../src/schema";
import { endSilence } from "../src/silence";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client, priya: Client;
let rahulOfAsha: Person, priyaOfAsha: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul"), t.signUp("+919876543212", "Priya")]);
  [rahulOfAsha, priyaOfAsha] = [await addFriend(asha, "Rahul", "+919876543211"), await addFriend(asha, "Priya", "+919876543212")];
});
afterAll(() => t.close());

const add = async (who: Client, shares: [Person, number][], extra = {}): Promise<Payment> => (await who.callNew("POST", "/payments", payment(shares, extra))).body;
const history = async (who: Client, key: string): Promise<History> => (await who.callNew("GET", `/balances/${key}/history`)).body;
const friend = async (who: Client, key: string): Promise<FriendDetail> => (await who.callNew("GET", `/balances/${key}`)).body;
const mark = (who: Client, { shares }: Payment, settled: boolean, i = 0) => who.callNew("POST", `/shares/${shares[i]!.id}/settled`, { settled });
const lines = ({ list }: History) => list.map((one) => `${one.by} ${one.kind} ${one.title} ${one.changePaise / 100} = ${one.balancePaise / 100}`);
/** How Rahul sees Asha, who is not on his own list. */
const ashaOfRahul = () => `u_${asha.me.id}`;
const ofAsha = (person: Person) => `p_${person.id}`;

describe("history", () => {
  test("shows what each step did to what is left between two people, the newest first", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const ashaOfRahulPerson = await addFriend(rahul, "Asha", "+919876543210");
    const cab = await add(rahul, [[ashaOfRahulPerson, 50000]], { note: "Cab", amountPaise: 100000 });
    await mark(rahul, dinner, true);
    await mark(asha, dinner, true);
    const seen = await history(asha, ofAsha(rahulOfAsha));
    expect(lines(seen)).toEqual(["you confirmed Dinner -320 = -500", "Rahul said Dinner 0 = -180", "Rahul added Cab -500 = -180", "you added Dinner 320 = 320"]);
    expect(seen).toMatchObject({ name: "Rahul", netPaise: -50000 });
    // The other side sees the same steps, the other way round.
    expect(lines(await history(rahul, ofAsha(ashaOfRahulPerson)))).toEqual(["Asha confirmed Dinner 320 = 500", "you said Dinner 0 = 180", "you added Cab 500 = 180", "Asha added Dinner -320 = -320"]);
    expect(seen.list[2]).toMatchObject({ paymentId: cab.id, amountPaise: 50000, wasPaise: null, direction: "owe" });
  });

  test("keeps paid and not paid, however often it goes back and forth, also from an older app", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const old = (settled: boolean) => asha.call("POST", `/shares/${dinner.shares[0]!.id}/settled`, { settled });
    await old(true);
    await mark(rahul, dinner, false);
    await old(true);
    await mark(rahul, dinner, false);
    expect(lines(await history(rahul, ashaOfRahul()))).toEqual([
      "you open Dinner -320 = -320",
      "Asha paid Dinner 320 = 0",
      "you open Dinner -320 = -320",
      "Asha paid Dinner 320 = 0",
      "Asha added Dinner -320 = -320",
    ]);
  });

  test("a no to a question, and a share that someone says is wrong, are in it too", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const asked = async (who: Client) => ((await who.callNew("GET", "/notices")).body.list as Notice[]).find((notice) => notice.asks)!;
    await rahul.callNew("POST", `/notices/${(await asked(rahul)).id}/answer`, { yes: false });
    await rahul.callNew("POST", `/shares/${dinner.shares[0]!.id}/agreed`, { yes: false });
    await mark(rahul, dinner, true);
    await asha.callNew("POST", `/notices/${(await asked(asha)).id}/answer`, { yes: false });
    const said = lines(await history(asha, ofAsha(rahulOfAsha)));
    expect(said.slice(0, 2)).toEqual(["you open Dinner 0 = 320", "Rahul said Dinner 0 = 320"]);
    expect(said.filter((line) => line.includes("wrong"))).toEqual(["Rahul wrong Dinner 0 = 320"]);
  });

  test("a new amount says what it was, and undoes that it was paid", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const change = (paise: number, extra = {}) => asha.callNew("PUT", `/payments/${dinner.id}`, payment([[rahulOfAsha, paise]], extra));
    await change(30000);
    await change(30000, { note: "Late dinner" });
    await asha.call("POST", `/shares/${dinner.shares[0]!.id}/settled`, { settled: true });
    await change(10000);
    const { list } = await history(asha, ofAsha(rahulOfAsha));
    expect(list.map((one) => [one.kind, one.wasPaise, one.amountPaise, one.changePaise, one.balancePaise])).toEqual([
      ["changed", 30000, 10000, 10000, 10000],
      ["paid", null, 30000, -30000, 0],
      ["changed", 32000, 30000, -2000, 30000],
      ["added", null, 32000, 32000, 32000],
    ]);
  });

  test("stays when someone is taken out, and when the payment is deleted", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    const cab = await add(asha, [[rahulOfAsha, 10000]], { note: "Cab" });
    await asha.callNew("PUT", `/payments/${dinner.id}`, payment([[priyaOfAsha, 32000]]));
    await asha.callNew("DELETE", `/payments/${cab.id}`);
    const seen = await history(rahul, ashaOfRahul());
    // Without a payment between them there is no page to look at it from.
    expect(seen).toMatchObject({ error: "not_found" });
    const mine = await history(asha, ofAsha(rahulOfAsha));
    expect(lines(mine)).toEqual(["you deleted Cab -100 = 0", "you removed Dinner -320 = 100", "you added Cab 100 = 420", "you added Dinner 320 = 320"]);
    expect(mine.list.map((one) => one.paymentId)).toEqual([null, dinner.id, null, dinner.id]);
    expect(lines(await history(asha, ofAsha(priyaOfAsha)))).toEqual(["you added Dinner 320 = 320"]);
  });

  test("says when it was paid because nobody answered", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(asha, dinner, true);
    await endSilence(t.db, new Date(t.clock.now.getTime() + 8 * 86_400_000));
    expect(lines(await history(asha, ofAsha(rahulOfAsha)))[0]).toBe("null silent Dinner -320 = 0");
  });

  test("everything marked at once is one step for each payment, and a retry adds nothing", async () => {
    const dinner = payment([[rahulOfAsha, 32000]]);
    for (let i = 0; i < 2; i++) await asha.callNew("POST", "/payments", dinner);
    await add(asha, [[rahulOfAsha, 10000]], { note: "Cab" });
    for (let i = 0; i < 2; i++) await asha.callNew("POST", `/balances/${ofAsha(rahulOfAsha)}/settle`);
    const { list } = await history(asha, ofAsha(rahulOfAsha));
    expect(list.map((one) => one.kind)).toEqual(["said", "said", "added", "added"]);
  });

  test("is only for the two of them", async () => {
    await add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    expect((await priya.callNew("GET", `/balances/u_${rahul.me.id}/history`)).status).toBe(404);
    expect((await priya.callNew("GET", `/balances/${ofAsha(rahulOfAsha)}/history`)).status).toBe(404);
    expect(lines(await history(priya, ashaOfRahul()))).toEqual(["Asha added Dinner -320 = -320"]);
  });

  test("a friend who is only a name has one too, which comes along when they join", async () => {
    const { body: om } = await asha.callNew("POST", "/people", { name: "Om", phone: null, email: "n9876543219@example.com" });
    const dinner = await add(asha, [[om, 32000]]);
    await mark(asha, dinner, true);
    const steps = ["you paid Dinner -320 = 0", "you added Dinner 320 = 320"];
    expect(lines(await history(asha, ofAsha(om)))).toEqual(steps);
    const joined = await t.signUp("+919876543219", "Om");
    expect(lines(await history(joined, ashaOfRahul()))).toEqual(["Asha paid Dinner 320 = 0", "Asha added Dinner -320 = -320"]);
  });

  test("always ends at what is left, after anything that can happen", async () => {
    const ashaOfRahulPerson = await addFriend(rahul, "Asha", "+919876543210");
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const made: { by: Client; payment: Payment }[] = [];
    for (let i = 0; i < 60; i++) {
      const by = pick(2) ? asha : rahul;
      const to = by === asha ? rahulOfAsha : ashaOfRahulPerson;
      const one = made[pick(made.length || 1)];
      const step = pick(6);
      if (!one || step === 0) made.push({ by, payment: await add(by, [[to, 100 * (1 + pick(300))]], { note: `No ${i}`, amountPaise: 100000 }) });
      else if (step === 1) await one.by.callNew("PUT", `/payments/${one.payment.id}`, payment([[one.by === asha ? rahulOfAsha : ashaOfRahulPerson, 100 * (1 + pick(300))]]));
      else if (step === 2 && pick(3) === 0) await one.by.callNew("DELETE", `/payments/${one.payment.id}`);
      else if (step === 5) await by.call("POST", `/shares/${one.payment.shares[0]!.id}/settled`, { settled: pick(2) === 0 });
      else await mark(by, one.payment, pick(3) > 0);
    }
    const [mine, theirs, { netPaise }] = [await history(asha, ofAsha(rahulOfAsha)), await history(rahul, ofAsha(ashaOfRahulPerson)), await friend(asha, ofAsha(rahulOfAsha))];
    expect(mine.list.length).toBeGreaterThan(30);
    expect(mine.list.reduce((sum, one) => sum + one.changePaise, 0)).toBe(netPaise);
    expect(mine.list[0]!.balancePaise).toBe(netPaise);
    expect(theirs.list.map((one) => -one.balancePaise || 0)).toEqual(mine.list.map((one) => one.balancePaise));
  });
});

test("payments from before there was a history get what is still known", async () => {
  const start = t.clock.now;
  /** The database sets when a payment was saved by its own clock, so here it is set to that of the test. */
  const next = async <T>(step: Promise<T>): Promise<T> => {
    const done = await step;
    if (done && typeof done === "object" && "payer" in done) await t.db.update(payments).set({ createdAt: t.clock.now }).where(eq(payments.id, (done as unknown as Payment).id));
    t.clock.now = new Date(t.clock.now.getTime() + 60_000);
    return done;
  };
  const dinner = await next(add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]));
  const cab = await next(add(asha, [[rahulOfAsha, 10000]], { note: null, payee: null }));
  await next(asha.call("POST", `/shares/${dinner.shares[0]!.id}/settled`, { settled: true }));
  await next(mark(rahul, cab, true));
  t.clock.now = start;
  const seen = async () => (await Promise.all([rahulOfAsha, priyaOfAsha].map((person) => history(asha, ofAsha(person))))).map(({ list }) => list.map(({ id, ...one }) => one));
  const before = await seen();
  expect(before.map((list) => list.map((one) => one.kind))).toEqual([["said", "paid", "added", "added"], ["added"]]);
  await t.db.delete(steps);
  const fill = (await Bun.file(new URL("../drizzle/0014_history.sql", import.meta.url)).text()).split("--> statement-breakpoint").at(-1)!;
  await t.db.execute(sql.raw(fill));
  expect(await seen()).toEqual(before);
});

test("the log says what was refused and why, without anyone's name or code", async () => {
  await asha.callNew("GET", `/balances/${ofAsha(rahulOfAsha).replace(/.$/, "x")}/history`);
  await priya.callNew("GET", `/balances/${ofAsha(rahulOfAsha)}/history`);
  await priya.callNew("POST", "/invites/ABCD-2345/join");
  await t.call("GET", "/me");
  expect(t.log).toEqual(["Refused GET an unknown address: 404 not_found", "Refused GET /balances/:x/history: 404 not_found", "Refused POST /invites/:x/join: 404 wrong_invite", "Refused GET /me: 401 signed_out"]);
});
