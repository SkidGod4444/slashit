import { afterAll, beforeEach, expect, test } from "bun:test";
import type { Person, Payment } from "@slashit/core";
import { eq } from "drizzle-orm";
import { checkMonthly } from "../src/monthly";
import { history, monthlySplits, notices, payments, splitMonths } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
let friend: Person;
const at = (day: string) => new Date(day + "T00:00:00+05:30");
beforeEach(async () => {
  await t.reset();
  t.clock.now = at("2027-01-31");
  asha = await t.signUp("+919000000001", "Asha");
  rahul = await t.signUp("+919000000002", "Rahul");
  friend = await addFriend(asha, "Rahul", rahul.me.phone!);
});
afterAll(() => t.close());

const toggle = (client: Client, id: string, yes: boolean) => client.callNew("POST", `/payments/${id}/monthly`, { yes });
const bills = () => t.db.select().from(payments).orderBy(payments.paidAt);
const rent = async (groupId?: string) => {
  const input = payment([[friend, 30001]], { groupId, amountPaise: 60001, note: "Rent", paidAt: t.clock.now.toISOString(), upiRef: "123456789012", sourceApp: "gpay" });
  const { body } = await asha.callNew("POST", "/payments", input);
  expect(body.monthly).toBeNull();
  return body;
};

const get = async (id: string): Promise<Payment> => (await asha.callNew("GET", `/payments/${id}`)).body;
const answer = (who: Client, id: string, question: string, bill?: ReturnType<typeof payment>) =>
  who.callNew("POST", `/payments/${id}/monthly/${question}`, bill ? { yes: true, bill } : { yes: false });
const ours = () => t.db.select().from(notices).where(eq(notices.userId, asha.me.id)).orderBy(notices.createdAt);
const start = async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-02-28");
  const question = (await get(bill.id)).monthly!.questions[0]!;
  return { bill, question };
};

test("two opens catch up once per month and only ask the payer, even after a short month", async () => {
  const bill = await rent();
  await Promise.all([toggle(asha, bill.id, true), toggle(asha, bill.id, true)]);
  expect(await t.db.$count(monthlySplits)).toBe(1);
  await checkMonthly(t.db, new Date(at("2027-02-28").getTime() - 1));
  expect(await ours()).toHaveLength(0);
  t.clock.now = at("2027-04-30");
  await Promise.all([checkMonthly(t.db, t.clock.now), checkMonthly(t.db, t.clock.now)]);
  const rule = (await get(bill.id)).monthly!;
  expect(rule.questions.map((q) => q.dueAt)).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"].map((day) => at(day).toISOString()));
  expect(rule.questions.every((q) => q.expiresAt === at("2027-05-30").toISOString())).toBe(true);
  expect(rule.nextAt).toBe(at("2027-05-31").toISOString());
  expect(await ours()).toHaveLength(3);
  expect(await bills()).toHaveLength(1);
  expect(await t.db.$count(notices, eq(notices.userId, rahul.me.id))).toBe(1);
  expect((await rahul.callNew("GET", "/activity")).body).toHaveLength(1);
});

test("two yeses save one ordinary bill, with new shares, history and a way to disagree", async () => {
  const { bill, question } = await start();
  const changed = payment([[friend, 45001]], { amountPaise: 90001 });
  const [one, two] = await Promise.all([answer(asha, bill.id, question.id, changed), answer(asha, bill.id, question.id, changed)]);
  expect(one.status).toBe(200);
  expect(two.body.id).toBe(one.body.id);
  expect(one.body).toMatchObject({ amountPaise: 90001, title: "Rent", paidAt: question.dueAt, upiRef: null, sourceApp: null, image: null, shares: [{ amountPaise: 45001, agreed: null, claim: null, settledAt: null }] });
  expect((await bills()).map((p) => p.amountPaise)).toEqual([60001, 90001]);
  expect(await t.db.$count(history, eq(history.paymentId, one.body.id))).toBe(1);
  expect(await ours()).toHaveLength(0);
  expect(await t.db.$count(notices, eq(notices.userId, rahul.me.id))).toBe(2);
  const share = one.body.shares[0];
  expect((await rahul.callNew("POST", `/shares/${share.id}/agreed`, { yes: false })).body.shares[0].agreed).toBe(false);
  t.clock.now = at("2027-03-31");
  expect((await get(one.body.id)).monthly!.questions).toHaveLength(1);
  expect((await ours()).some((n) => n.title.includes("900.01"))).toBe(true);
});

test("the same question returns after three and six days, expires after thirty and creates no debt", async () => {
  const { bill, question } = await start();
  const [first] = await ours();
  for (const day of [2, 3, 5, 6, 10, 29, 30]) {
    t.clock.now = new Date(at("2027-02-28").getTime() + day * 86_400_000);
    await asha.callNew("GET", "/notices");
    if (day < 30) {
      const sent = day < 3 ? 0 : day < 6 ? 3 : 6;
      expect(await ours()).toMatchObject([{ id: first!.id, createdAt: new Date(at("2027-02-28").getTime() + sent * 86_400_000) }]);
    }
  }
  expect(await ours()).toHaveLength(0);
  expect((await get(bill.id)).monthly!.questions).toHaveLength(0);
  expect((await answer(asha, bill.id, question.id, payment([[friend, 100]]))).status).toBe(404);
  expect(await bills()).toHaveLength(1);
});

test("no skips only this month, stop cancels all unanswered months and preserves prior bills", async () => {
  t.clock.now = at("2028-01-30");
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2028-02-29");
  const first = (await get(bill.id)).monthly!.questions[0]!;
  expect(first.dueAt).toBe(t.clock.now.toISOString());
  expect((await answer(asha, bill.id, first.id)).body.monthly.questions).toHaveLength(0);
  t.clock.now = at("2028-03-30");
  expect((await get(bill.id)).monthly!.questions[0]!.dueAt).toBe(t.clock.now.toISOString());
  expect((await toggle(asha, bill.id, false)).body.monthly).toBeNull();
  await checkMonthly(t.db, at("2028-06-30"));
  expect(await ours()).toHaveLength(0);
  expect(await bills()).toMatchObject([{ id: bill.id }]);
});

test("neither a friend nor a stranger can see, answer, start or stop the payer's repeat", async () => {
  const { bill, question } = await start();
  const stranger = await t.signUp("+919000000003", "Priya");
  expect((await stranger.callNew("GET", `/payments/${bill.id}`)).status).toBe(404);
  expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body.monthly).toBeUndefined();
  for (const who of [rahul, stranger]) {
    expect((await toggle(who, bill.id, true)).status).toBe(404);
    expect((await toggle(who, bill.id, false)).status).toBe(404);
    expect((await answer(who, bill.id, question.id)).status).toBe(404);
    expect((await answer(who, bill.id, question.id, payment([[friend, 100]]))).status).toBe(404);
  }
  expect(await t.db.$count(splitMonths)).toBe(2);
});

const settled = async (owner: Client) => {
  const group = (await owner.callNew("POST", "/groups", { name: "Flat" })).body;
  const other = owner === asha ? rahul : asha;
  await other.callNew("POST", `/invites/${group.code}/join`);
  const bill = await rent(group.id);
  await toggle(asha, bill.id, true);
  await asha.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
  return { group, bill };
};

test("a pending month lets a settled member leave and rejects a stale yes until the payer checks the new split", async () => {
  const { group, bill } = await settled(asha);
  const priya = await t.signUp("+919000000003", "Priya");
  await priya.callNew("POST", `/invites/${group.code}/join`);
  const stays = await addFriend(asha, "Priya", priya.me.phone!);
  t.clock.now = at("2027-02-28");
  const q = (await get(bill.id)).monthly!.questions[0]!;
  expect((await rahul.callNew("DELETE", `/groups/${group.id}/members/${rahul.me.id}`)).status).toBe(204);
  expect((await get(bill.id)).monthly!.missing).toEqual([friend.id]);
  expect((await answer(asha, bill.id, q.id, payment([[friend, 30001]], { groupId: group.id }))).status).toBe(409);
  expect(await bills()).toHaveLength(1);
  const next = await answer(asha, bill.id, q.id, payment([[stays, 24000]], { groupId: group.id }));
  expect(next.body.shares).toMatchObject([{ personId: stays.id, amountPaise: 24000, settledAt: null }]);
  t.clock.now = at("2027-03-31");
  expect((await get(next.body.id)).monthly).toMatchObject({ missing: [], questions: [{ dueAt: t.clock.now.toISOString() }] });
});

test("a former friend is named and never included or redistributed automatically", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  await asha.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
  expect((await asha.callNew("DELETE", `/balances/p_${friend.id}`)).status).toBe(204);
  t.clock.now = at("2027-02-28");
  const rule = (await get(bill.id)).monthly!;
  expect(rule.missing).toEqual([friend.id]);
  expect((await ours()).at(-1)!.title).toContain("Rahul");
  expect((await answer(asha, bill.id, rule.questions[0]!.id, payment([[friend, 100]]))).status).toBe(409);
  expect(await bills()).toHaveLength(1);
});

for (const leaving of [true, false]) test(leaving ? "the payer leaving ends the repeat" : "deleting the group ends the repeat", async () => {
  const { group, bill } = await settled(leaving ? rahul : asha);
  t.clock.now = at("2027-02-28");
  expect((await get(bill.id)).monthly!.questions).toHaveLength(1);
  expect((await asha.callNew("DELETE", `/groups/${group.id}` + (leaving ? `/members/${asha.me.id}` : ""))).status).toBe(204);
  expect(await t.db.$count(monthlySplits)).toBe(0);
  expect(await t.db.$count(splitMonths)).toBe(0);
  expect((await ours()).some((one) => one.title === "Monthly split stopped")).toBe(true);
  expect(await bills()).toHaveLength(1);
});

test("money given cannot start a repeat, and reclassifying a bill ends it", async () => {
  const { body } = await asha.callNew("POST", "/payments", payment([[friend, 96000]], { paidAt: t.clock.now.toISOString() }));
  await toggle(asha, body.id, true);
  expect((await asha.callNew("POST", `/payments/${body.id}/given`, { yes: true })).body.given).toBe(true);
  expect(await t.db.$count(monthlySplits)).toBe(0);
  expect((await toggle(asha, body.id, true)).status).toBe(409);
});

test("missed months stay individually answerable, and a later split wins even when confirmed first", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-04-30");
  const [feb, mar, apr] = (await get(bill.id)).monthly!.questions;
  const newer = await answer(asha, bill.id, apr!.id, payment([[friend, 45000]], { amountPaise: 90000 }));
  expect(newer.body.monthly.questions).toHaveLength(2);
  expect((await ours()).every((notice) => notice.paymentId === newer.body.id && notice.title.includes("₹900"))).toBe(true);
  const older = await answer(asha, newer.body.id, feb!.id, payment([[friend, 30001]], { amountPaise: 60001 }));
  expect(older.body.monthly.templateId).toBe(newer.body.id);
  expect((await answer(asha, newer.body.id, mar!.id)).body.monthly.questions).toEqual([]);
  expect((await bills()).map((one) => one.amountPaise)).toEqual([60001, 60001, 90000]);
  await toggle(asha, bill.id, false);
  expect((await get(newer.body.id)).monthly).toBeNull();
  expect(await bills()).toHaveLength(3);
});

test("a failed save keeps the question and no part of a debt, then the payer can retry", async () => {
  const { bill, question } = await start();
  const outside = await addFriend(rahul, "Someone else");
  expect((await answer(asha, bill.id, question.id, payment([[outside, 100]]))).status).toBe(400);
  expect(await bills()).toHaveLength(1);
  expect((await get(bill.id)).monthly!.questions).toEqual([question]);
  expect(await ours()).toHaveLength(1);
  expect((await answer(asha, bill.id, question.id, payment([[friend, 30001]]))).status).toBe(200);
  expect(await bills()).toHaveLength(2);
});
