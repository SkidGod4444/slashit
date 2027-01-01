import { afterAll, beforeEach, expect, test } from "bun:test";
import type { GroupDetail, GroupPlan, SettlementInput } from "@slashit/core";
import { eq } from "drizzle-orm";
import { payments } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
afterAll(() => t.close());
let a: Client, b: Client, c: Client, d: Client;
let id: string, code: string;

beforeEach(async () => {
  await t.reset();
  [a, b, c, d] = await Promise.all([t.signUp("+919000000001", "Asha"), t.signUp("+919000000002", "Rahul"), t.signUp("+919000000003", "Priya"), t.signUp("+919000000004", "Dev")]);
  ({ id, code } = (await a.callNew("POST", "/groups", { name: "Goa" })).body);
  for (const who of [b, c]) await who.callNew("POST", `/invites/${code}/join`);
});

async function owe(who: Client, to: Client, paise: number, groupId: string | null = id) {
  const person = await addFriend(to, who.me.name, who.me.phone!);
  const res = await to.callNew("POST", "/payments", payment([[person, paise]], { groupId }));
  expect(res.status).toBe(200);
  return res.body;
}
const group = async (who: Client): Promise<GroupDetail> => (await who.callNew("GET", `/groups/${id}`)).body;
const plan = async (who: Client): Promise<GroupPlan> => (await group(who)).plan!;
const send = (who: Client, data: SettlementInput) => who.callNew("POST", `/groups/${id}/settlement`, data);
const vote = (who: Client, yes = true) => send(who, { action: "vote", yes });
async function agree(...members: Client[]) {
  for (const who of members) expect((await vote(who)).status).toBe(200);
}
async function pay(from: Client, to: Client, paise: number) {
  const { version } = await plan(from);
  const result = await send(from, { action: "paid", version, to: to.me.id, paise });
  expect(result.status).toBe(200);
  return result.body.plan.pending.find((one: { from: string; to: string }) => one.from === from.me.id && one.to === to.me.id).id as string;
}
const answer = (who: Client, claim: string, yes = true) => send(who, { action: "answer", id: claim, yes });
const debts = async (who: Client) => (await who.callNew("GET", "/balances")).body;

test("only members can opt in, all see the same transfer and only its payer sees the UPI ID", async () => {
  await owe(a, b, 30001);
  await owe(b, c, 30001);
  await owe(b, a, 12345, null);
  await agree(a, b);
  expect(await plan(a)).toMatchObject({ votes: 2, debts: [], transfers: [] });
  expect((await vote(d)).status).toBe(404);
  expect((await d.callNew("GET", `/groups/${id}`)).status).toBe(404);
  await agree(c);
  const transfer = { from: a.me.id, to: c.me.id, paise: 30001 };
  expect((await plan(a)).transfers).toEqual([{ ...transfer, upiId: c.me.upiId }]);
  expect((await plan(b)).transfers).toEqual([transfer]);
  expect((await plan(c)).transfers).toEqual([transfer]);
  expect((await plan(a)).debts).toHaveLength(2);
  const version = (await plan(a)).version;
  expect((await send(b, { action: "paid", to: c.me.id, paise: 30001, version })).status).toBe(409);
  expect((await send(a, { action: "paid", to: c.me.id, paise: 30000, version })).status).toBe(409);
  await vote(b, false);
  expect((await plan(a)).debts).toHaveLength(0);
});

const ownShare = (who: Client, share: string, settled = true) => who.callNew("POST", `/shares/${share}/settled`, { settled });
const later = (days: number) => (t.clock.now = new Date(t.clock.now.getTime() + days * 86_400_000));
const told = async (who: Client) => (await who.callNew("GET", "/notices")).body.list.filter((one: { groupId: string | null; title: string }) => one.groupId === id && !one.title.includes("joined")).map((one: { title: string }) => one.title);

test("only the recipient confirms, both shares close once and later bills stay open", async () => {
  const first = await owe(a, b, 30001);
  await owe(b, c, 30001);
  await agree(a, b, c);
  const claim = await pay(a, c, 30001);
  expect((await answer(a, claim)).status).toBe(404);
  expect((await answer(b, claim)).status).toBe(404);
  expect((await answer(d, claim)).status).toBe(404);
  expect((await a.callNew("POST", `/shares/${first.shares[0].id}/settled`, { settled: true })).status).toBe(409);
  expect((await b.callNew("DELETE", `/payments/${first.id}`)).status).toBe(409);
  expect((await a.callNew("DELETE", `/groups/${id}`)).status).toBe(409);
  await owe(a, b, 4150);
  expect((await answer(c, claim)).status).toBe(200);
  expect((await answer(c, claim)).status).toBe(409);
  expect((await plan(b)).transfers).toEqual([{ from: a.me.id, to: b.me.id, paise: 4150 }]);
  expect(await debts(c)).toMatchObject({ owedPaise: 0, owePaise: 0 });
  expect(await debts(a)).toMatchObject({ owedPaise: 0, owePaise: 4150 });
  const history = (await a.callNew("GET", `/balances/u_${b.me.id}/history`)).body.list;
  expect(history[0]).toMatchObject({ kind: "paid", changePaise: 30001, by: "The group" });
  expect((await b.callNew("GET", "/notices")).body.list).toContainEqual(expect.objectContaining({ groupId: id, title: "Priya got ₹300.01" }));
  expect((await a.callNew("POST", `/shares/${first.shares[0].id}/settled`, { settled: false })).status).toBe(409);
});

test("a stale list is refused and a rejection releases all shares unchanged", async () => {
  await owe(a, b, 32000);
  await agree(a, b, c);
  const { version } = await plan(a);
  await owe(b, c, 32000);
  expect((await send(a, { action: "paid", version, to: b.me.id, paise: 32000 })).status).toBe(409);
  const claim = await pay(a, c, 32000);
  expect((await answer(c, claim, false)).status).toBe(200);
  expect((await plan(a)).pending).toEqual([]);
  expect(await debts(a)).toMatchObject({ owePaise: 32000, friends: [{ restPaise: -32000 }] });
});

test("a partially covered bill keeps its original spending and only its remainder can be repaid", async () => {
  const bill = await owe(a, b, 50000);
  await owe(b, c, 30001);
  await agree(a, b, c);
  expect((await answer(c, await pay(a, c, 30001))).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 19999, friends: [{ restPaise: -19999 }] });
  expect((await a.callNew("GET", "/activity")).body[0]).toMatchObject({ minePaise: 50000, friends: [{ amountPaise: 50000, cutPaise: 30001, settled: false }] });
  expect((await b.callNew("DELETE", `/payments/${bill.id}`)).status).toBe(409);
  await owe(a, b, 10001);
  expect((await answer(b, await pay(a, b, 30000))).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 0 });
  expect((await plan(a)).debts).toHaveLength(0);
});

test("a cycle clears without a transfer and never includes a disputed share", async () => {
  await owe(a, b, 501);
  await owe(b, c, 501);
  await owe(c, a, 501);
  const wrong = await owe(b, a, 123);
  await b.callNew("POST", `/shares/${wrong.shares[0].id}/agreed`, { yes: false });
  await agree(a, b, c);
  const before = await plan(a);
  expect(before.transfers).toEqual([]);
  expect(before.debts).toHaveLength(3);
  expect((await send(c, { action: "clear", version: before.version })).status).toBe(200);
  expect(await debts(b)).toMatchObject({ owePaise: 123, owedPaise: 0 });
});

test("a transfer across two chains keeps a credit until the next payment without changing spending", async () => {
  await d.callNew("POST", `/invites/${code}/join`);
  await owe(a, c, 30000);
  await owe(a, d, 20000);
  await owe(b, c, 20000);
  await owe(b, d, 10000);
  await agree(a, b, c, d);
  const { spentPaise } = await group(a);
  expect((await answer(c, await pay(a, c, 50000))).status).toBe(200);
  expect((await group(a)).spentPaise).toBe(spentPaise);
  expect((await plan(a)).transfers).toEqual([{ from: b.me.id, to: d.me.id, paise: 30000 }]);
  expect((await answer(d, await pay(b, d, 30000))).status).toBe(200);
  expect((await group(a)).spentPaise).toBe(spentPaise);
  expect((await plan(a)).debts).toEqual([]);
  for (const who of [a, b, c, d]) expect(await debts(who)).toMatchObject({ owePaise: 0, owedPaise: 0 });
});

test("a pending group transfer cannot offset an unrelated bill or be paid twice", async () => {
  const bill = await owe(a, b, 12500);
  await owe(b, c, 12500);
  await owe(b, a, 30000, null);
  await agree(a, b, c);
  const claim = await pay(a, c, 12500);
  const friend = (await a.callNew("GET", `/balances/u_${b.me.id}`)).body;
  expect(friend.restPaise).toBe(30000);
  expect(friend.items.map((item: { cutPaise: number }) => item.cutPaise)).toEqual([0, 0]);
  const view = (await a.callNew("GET", `/payments/${bill.id}`)).body;
  expect(view).toMatchObject({ groupLocked: true, shares: [{ cutPaise: 0, claim: { group: true, forMe: false } }] });
  expect((await d.callNew("DELETE", `/groups/${id}/members/${d.me.id}`)).status).toBe(404);
  expect((await answer(a, claim, false)).status).toBe(200);
  expect((await answer(c, claim)).status).toBe(409);
  expect((await a.callNew("GET", `/payments/${bill.id}`)).body.shares[0].cutPaise).toBe(12500);
});

test("a payment that waits holds only the shares on its way", async () => {
  await d.callNew("POST", `/invites/${code}/join`);
  await owe(a, b, 30000);
  await owe(b, c, 30000);
  const other = await owe(d, b, 7000);
  await agree(a, b, c, d);
  const claim = await pay(a, c, 30000);
  // Dev has nothing to do with it: they can pay their share, and Rahul can correct the bill.
  expect((await b.callNew("PUT", `/payments/${other.id}`, { ...payment([[{ ...d.me, id: other.shares[0].personId } as never, 8000]], { groupId: id }) })).status).toBe(200);
  expect((await ownShare(d, other.shares[0].id)).status).toBe(200);
  expect((await answer(c, claim)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 0 });
  expect(await debts(c)).toMatchObject({ owedPaise: 0 });
});

test("a share that is covered only in part keeps the rest open for another payment", async () => {
  await d.callNew("POST", `/invites/${code}/join`);
  const bill = await owe(a, b, 50000);
  await owe(b, c, 30000);
  await owe(b, d, 20000);
  await agree(a, b, c, d);
  const [first, second] = [await pay(a, c, 30000), await pay(a, d, 20000)];
  const waiting = await plan(a);
  expect(waiting).toMatchObject({ transfers: [], debts: [] });
  expect(waiting.pending.map((one) => one.id).sort()).toEqual([first, second].sort());
  expect((await ownShare(a, bill.shares[0].id)).status).toBe(409);
  expect((await answer(d, second)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 30000 });
  expect((await answer(c, first, false)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 30000 });
  expect((await plan(a)).transfers).toMatchObject([{ from: a.me.id, to: c.me.id, paise: 30000 }]);
  expect((await ownShare(a, bill.shares[0].id)).status).toBe(200);
});

test("two payments with a credit can wait at once, in any order and with any answer", async () => {
  await d.callNew("POST", `/invites/${code}/join`);
  await owe(a, c, 30000);
  await owe(a, d, 20000);
  await owe(b, c, 20000);
  await owe(b, d, 10000);
  await agree(a, b, c, d);
  const first = await pay(a, c, 50000);
  // Asha's counts as arrived, so nobody is asked for it again.
  expect((await plan(b)).transfers).toMatchObject([{ from: b.me.id, to: d.me.id, paise: 30000 }]);
  const second = await pay(b, d, 30000);
  expect((await answer(d, second)).status).toBe(200);
  expect((await answer(c, first, false)).status).toBe(200);
  expect((await plan(a)).transfers).toMatchObject([{ from: a.me.id, to: c.me.id, paise: 50000 }]);
  expect((await answer(c, await pay(a, c, 50000))).status).toBe(200);
  expect(await plan(a)).toMatchObject({ transfers: [], debts: [], pending: [] });
  for (const who of [a, b, c, d]) expect(await debts(who)).toMatchObject({ owePaise: 0, owedPaise: 0 });
});

test("joining and voting go on while an answer is missing, and whoever has nothing open can leave", async () => {
  await owe(a, b, 30000);
  await owe(b, c, 30000);
  await agree(a, b, c);
  const claim = await pay(a, c, 30000);
  expect((await d.callNew("POST", `/invites/${code}/join`)).status).toBe(200);
  expect((await vote(b, false)).status).toBe(200);
  // Rahul is in between. If Priya says no, he owes her again, so he is not settled up yet.
  expect((await b.callNew("DELETE", `/groups/${id}/members/${b.me.id}`)).body.error).toBe("not_settled");
  expect((await c.callNew("DELETE", `/groups/${id}/members/${c.me.id}`)).status).toBe(409);
  expect((await a.callNew("DELETE", `/groups/${id}/members/${c.me.id}`)).status).toBe(409);
  // Dev is new and has not agreed, so it is none of their business.
  expect(await plan(d)).toMatchObject({ active: false, pending: [], debts: [], transfers: [] });
  expect(await plan(c)).toMatchObject({ active: false, pending: [{ id: claim, from: a.me.id, to: c.me.id, paise: 30000 }] });
  expect((await d.callNew("DELETE", `/groups/${id}/members/${d.me.id}`)).status).toBe(204);
  expect((await plan(c)).pending).toHaveLength(1);
  expect((await answer(c, claim)).status).toBe(200);
  for (const who of [a, b, c]) expect(await debts(who)).toMatchObject({ owePaise: 0, owedPaise: 0 });
  expect((await b.callNew("DELETE", `/groups/${id}/members/${b.me.id}`)).status).toBe(204);
  expect((await group(c)).plan).toBeUndefined();
});

test("what a repayment left over holds the two only until one of them clears it", async () => {
  // As `credit` in settlement.ts saves it.
  const person = await addFriend(a, c.me.name, c.me.phone!);
  const { body: credit } = await a.callNew("POST", "/payments", payment([[person, 20000]], { amountPaise: 20000, given: true, note: "Group repayment" }));
  await t.db.update(payments).set({ groupId: id, groupCredit: true }).where(eq(payments.id, credit.id));
  const leave = (who: Client) => who.callNew("DELETE", `/groups/${id}/members/${who.me.id}`);
  expect((await leave(c)).body.error).toBe("not_settled");
  expect((await leave(b)).status).toBe(204);
  expect((await ownShare(c, credit.shares[0].id)).status).toBe(200);
  expect((await ownShare(a, credit.shares[0].id)).status).toBe(200);
  expect((await leave(c)).status).toBe(204);
  expect((await a.callNew("DELETE", `/groups/${id}`)).status).toBe(204);
});

test("money that was sent counts although someone added a bill meanwhile", async () => {
  await owe(a, b, 30000);
  await owe(b, c, 30000);
  await agree(a, b, c);
  const { version } = await plan(a);
  await owe(a, c, 5000);
  expect((await plan(a)).transfers).toMatchObject([{ paise: 35000 }]);
  expect((await send(a, { action: "paid", version, to: c.me.id, paise: 30000 })).status).toBe(200);
  expect((await plan(a)).transfers).toMatchObject([{ from: a.me.id, to: c.me.id, paise: 5000 }]);
  // The same one again, because the first answer got lost, is not paid twice.
  expect((await send(a, { action: "paid", version, to: c.me.id, paise: 30000 })).status).toBe(409);
});

test("without an answer the recipient is asked again, and after a week nothing counts as paid", async () => {
  const start = t.clock.now;
  try {
    const bill = await owe(a, b, 30000);
    await owe(b, c, 30000);
    await agree(a, b, c);
    const claim = await pay(a, c, 30000);
    expect(await told(c)).toEqual(["Asha says they paid you ₹300"]);
    const seen = async () => (await c.callNew("GET", "/notices")).body.list.find((one: { title: string }) => one.title.includes("says they paid")).seen;
    await c.callNew("POST", "/notices/seen");
    expect(await seen()).toBe(true);
    later(3.1);
    await d.callNew("GET", "/me");
    expect(await seen()).toBe(false);
    later(4);
    await d.callNew("GET", "/me");
    expect(await told(c)).toEqual([]);
    expect(await told(a)).toEqual(["Priya did not confirm ₹300"]);
    expect((await answer(c, claim)).status).toBe(409);
    expect(await plan(a)).toMatchObject({ pending: [], transfers: [{ from: a.me.id, to: c.me.id, paise: 30000 }] });
    expect(await debts(a)).toMatchObject({ owePaise: 30000 });
    expect((await ownShare(a, bill.shares[0].id)).status).toBe(200);
  } finally {
    t.clock.now = start;
  }
});

test("the question goes away with the answer, and an older app is refused without breaking", async () => {
  const bill = await owe(a, b, 30000);
  await owe(b, c, 30000);
  await agree(a, b, c);
  const claim = await pay(a, c, 30000);
  for (const status of [
    (await a.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true })).status,
    (await b.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true })).status,
    (await b.call("DELETE", `/payments/${bill.id}`)).status,
  ]) expect(status).toBe(409);
  for (const path of ["/balances", "/activity", `/groups/${id}`, `/payments/${bill.id}`, `/balances/u_${b.me.id}`]) expect((await a.call("GET", path)).status).toBe(200);
  expect((await answer(c, claim)).status).toBe(200);
  expect(await told(c)).toEqual([]);
  expect(await told(a)).toEqual(["Priya got ₹300"]);
});

test("what is on hold is left out when an older app or a link marks everything as paid", async () => {
  const [held, other] = [await owe(a, b, 30000), await owe(a, b, 9000, null)];
  await owe(b, c, 30000);
  await agree(a, b, c);
  const { code: link } = (await b.call("POST", "/pay-links", { shareIds: [held.shares[0].id, other.shares[0].id] })).body;
  const claim = await pay(a, c, 30000);
  const { people } = (await a.call("GET", `/pay-links/${link}`)).body;
  expect(people).toMatchObject([{ netPaise: 9000 }]);
  expect((await a.call("POST", `/pay-links/${link}/people/${people[0].personId}/paid`)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 30000 });
  await owe(a, b, 4000, null);
  expect((await a.call("POST", `/balances/u_${b.me.id}/settle`)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 30000 });
  expect((await answer(c, claim)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 0 });
});

test("a payment that is sent again is not a second one", async () => {
  await owe(a, b, 30000);
  await agree(a, b, c);
  const once = { action: "paid", id: crypto.randomUUID(), to: b.me.id, paise: 30000, version: (await plan(a)).version } as const;
  expect((await send(a, once)).status).toBe(200);
  // Meanwhile there is another bill of the same amount.
  await owe(a, b, 30000);
  expect((await send(a, once)).status).toBe(200);
  expect(await plan(a)).toMatchObject({ pending: [{ id: once.id }], transfers: [{ paise: 30000 }] });
});

test("an ID that was used for one payment is never taken for another", async () => {
  await owe(a, b, 30000);
  await owe(a, c, 20000);
  await agree(a, b, c);
  const first = { action: "paid", id: crypto.randomUUID(), to: b.me.id, paise: 30000, version: (await plan(a)).version } as const;
  expect((await send(a, first)).status).toBe(200);
  const { version } = await plan(a);
  expect((await send(a, { ...first, to: c.me.id, paise: 20000, version })).status).toBe(409);
  expect((await send(a, { ...first, paise: 20000, version })).status).toBe(409);
  expect(await plan(a)).toMatchObject({ pending: [{ id: first.id, paise: 30000 }], transfers: [{ to: c.me.id, paise: 20000 }] });
});

test("what is on hold stays so while another payment with the same friend is answered or shared", async () => {
  await owe(a, b, 30000);
  await owe(b, c, 30000);
  await agree(a, b, c);
  const claim = await pay(a, c, 30000);
  await owe(a, b, 4000, null);
  for (const yes of [false, true]) {
    expect((await a.callNew("POST", `/balances/u_${b.me.id}/settle`)).status).toBe(200);
    expect((await b.callNew("POST", `/balances/u_${a.me.id}/answer`, { yes })).status).toBe(200);
    expect(await debts(a)).toMatchObject({ owePaise: yes ? 30000 : 34000 });
  }
  await owe(a, b, 4000, null);
  // A screenshot of a repayment finds no sure match then, so it is not an error and nothing is marked.
  const receipt = { upiRef: "123456789012", upiId: b.me.upiId, name: b.me.name, amountPaise: 34000, received: false };
  const found = await a.callNew("POST", "/repayments/check", receipt);
  expect(found.status).toBe(200);
  expect(found.body).toMatchObject({ used: false, choices: [{ netPaise: null, shareIds: [] }] });
  expect((await answer(c, claim)).status).toBe(200);
  expect(await debts(a)).toMatchObject({ owePaise: 4000 });
});

test("two at the same moment do not count twice or get in each other's way", async () => {
  await d.callNew("POST", `/invites/${code}/join`);
  await owe(a, b, 30000);
  await owe(b, c, 30000);
  await owe(d, c, 7000);
  await agree(a, b, c, d);
  const { version } = await plan(a);
  const both = await Promise.all([a, a, d].map((who, i) => send(who, { action: "paid", version, to: c.me.id, paise: i < 2 ? 30000 : 7000 })));
  expect(both.map((one) => one.status).sort()).toEqual([200, 200, 409]);
  const { pending } = await plan(c);
  expect(pending).toHaveLength(2);
  const answers = await Promise.all(pending.flatMap((one) => [answer(c, one.id), answer(c, one.id)]));
  expect(answers.map((one) => one.status).sort()).toEqual([200, 200, 409, 409]);
  for (const who of [a, b, c, d]) expect(await debts(who)).toMatchObject({ owePaise: 0, owedPaise: 0 });
});
