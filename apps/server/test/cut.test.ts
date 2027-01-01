import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { friendTotals, sumFriends, type Activity, type Balances, type FriendDetail, type GroupDetail, type Payment, type PayRequest, type Person } from "@slashit/core";
import { eq } from "drizzle-orm";
import { groupMembers } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client, priya: Client;
let rahulOfAsha: Person, priyaOfAsha: Person, ashaOfRahul: Person, priyaOfRahul: Person, ashaOfPriya: Person, rahulOfPriya: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul"), t.signUp("+919876543212", "Priya")]);
  [rahulOfAsha, priyaOfAsha, ashaOfRahul, priyaOfRahul, ashaOfPriya, rahulOfPriya] = [
    await addFriend(asha, "Rahul", "+919876543211"),
    await addFriend(asha, "Priya", "+919876543212"),
    await addFriend(rahul, "Asha", "+919876543210"),
    await addFriend(rahul, "Priya", "+919876543212"),
    await addFriend(priya, "Asha", "+919876543210"),
    await addFriend(priya, "Rahul", "+919876543211"),
  ];
});
afterAll(() => t.close());

const add = async (who: Client, shares: [Person, number][], extra = {}): Promise<Payment> => (await who.callNew("POST", "/payments", payment(shares, extra))).body;
const friend = async (who: Client, person: Person): Promise<FriendDetail> => (await who.callNew("GET", `/balances/p_${person.id}`)).body;
const groupOf = async (who: Client, id: string): Promise<GroupDetail> => (await who.callNew("GET", `/groups/${id}`)).body;
const see = async (who: Client, id: string): Promise<Payment> => (await who.callNew("GET", `/payments/${id}`)).body;
const member = (group: GroupDetail, who: Client) => group.members.find((one) => one.userId === who.me.id)!;
const makeGroup = async (name: string, ...others: Client[]): Promise<string> => {
  const { body } = await asha.callNew("POST", "/groups", { name });
  for (const one of others) await one.callNew("POST", `/invites/${body.code}/join`);
  return body.id;
};
const left = (item: FriendDetail["items"][number]) => (item.settledAt ? 0 : (item.direction === "owed" ? 1 : -1) * (item.amountPaise - (item.cutPaise ?? 0)) + 0);
const sum = (list: number[]) => list.reduce((total, one) => total + one, 0);

/** Rahul gave Asha ₹1,000 for a party. She paid ₹1,566 for it in the group, and half of that is his. */
async function party() {
  const id = await makeGroup("Party", rahul, priya);
  const given = await add(rahul, [[ashaOfRahul, 100000]], { note: "For the party", amountPaise: 100000 });
  const cake = await add(asha, [[rahulOfAsha, 78300]], { groupId: id, note: "Cake", amountPaise: 156600 });
  return { id, given, cake };
}

describe("money given for something, and a share of what it was spent on", () => {
  test("the group and the friend say the same, for both of them", async () => {
    const { id } = await party();
    const [hers, his] = [await groupOf(asha, id), await groupOf(rahul, id)];
    expect(hers).toMatchObject({ netPaise: 78300, leftPaise: 0, payments: [{ title: "Cake", netPaise: 78300, leftPaise: 0 }] });
    expect(his).toMatchObject({ netPaise: -78300, leftPaise: 0, payments: [{ netPaise: -78300, leftPaise: 0 }] });
    expect(member(hers, rahul)).toMatchObject({ netPaise: 78300, leftPaise: 0 });
    expect(member(his, asha)).toMatchObject({ netPaise: -78300, leftPaise: 0 });
    for (const [who, person, sign] of [[asha, rahulOfAsha, 1], [rahul, ashaOfRahul, -1]] as const) {
      const { netPaise, items } = await friend(who, person);
      expect(netPaise).toBe(-21700 * sign);
      expect(items.map((item) => [item.title, item.group, item.groupId, item.cutPaise])).toEqual(expect.arrayContaining([["Cake", "Party", id, 78300], ["For the party", null, null, 78300]]));
      expect(sum(items.map(left))).toBe(netPaise);
    }
    expect((await asha.callNew("GET", "/groups")).body).toMatchObject([{ netPaise: 78300, leftPaise: 0 }]);
    expect((await asha.callNew("GET", "/activity")).body.map((one: Activity) => one.friends[0]!.cutPaise)).toEqual([78300, 78300]);
  });

  test("their bills are cleared before the money they gave counts as used, on every page and for both", async () => {
    const id = await makeGroup("Party", rahul, priya);
    const given = await add(rahul, [[ashaOfRahul, 100000]], { note: "For the party", amountPaise: 100000, given: true, paidAt: "2026-12-01T10:00:00.000Z" });
    const cab = await add(rahul, [[ashaOfRahul, 10000]], { note: "Cab", amountPaise: 20000, paidAt: "2026-12-02T10:00:00.000Z" });
    const cake = await add(asha, [[rahulOfAsha, 78300]], { groupId: id, note: "Cake", amountPaise: 156600, paidAt: "2026-12-03T10:00:00.000Z" });
    const expected = { Cab: 10000, "For the party": 68300, Cake: 78300 };
    for (const [who, person, sign] of [[asha, rahulOfAsha, -1], [rahul, ashaOfRahul, 1]] as const) {
      const { netPaise, items } = await friend(who, person);
      expect(netPaise).toBe(31700 * sign);
      expect(Object.fromEntries(items.map((item) => [item.title, item.cutPaise]))).toEqual(expected);
      expect((await groupOf(who, id)).payments).toMatchObject([{ title: "Cake", leftPaise: 0 }]);
      expect(Object.fromEntries((await who.callNew("GET", "/activity")).body.map((one: Activity) => [one.title, one.friends[0]!.cutPaise]))).toEqual(expected);
      for (const [one, cut] of [[given, 68300], [cab, 10000], [cake, 78300]] as const) expect((await see(who, one.id)).shares[0]!.cutPaise).toBe(cut);
    }
  });

  test("the totals of all payments say the same as each friend on Home", async () => {
    await party();
    await add(rahul, [[ashaOfRahul, 10000]], { note: "Cab", amountPaise: 20000 });
    await add(asha, [[rahulOfAsha, 4000]], { note: "Tea", amountPaise: 8000 });
    for (const who of [asha, rahul]) {
      const totals = friendTotals((await who.callNew("GET", "/activity")).body);
      const { friends, owePaise, owedPaise } = (await who.callNew("GET", "/balances")).body as Balances;
      expect(sumFriends(totals)).toMatchObject({ owePaise, owedPaise });
      expect(totals.map(({ key, owedPaise, owePaise }) => [key, owedPaise - owePaise])).toEqual(friends.filter((one) => one.openCount).map((one) => [one.key, one.netPaise]));
      expect(totals[0]!.adjustedPaise).toBe(82300);
    }
  });

  test("what is adjusted in full holds nobody in the group, whoever owes more elsewhere", async () => {
    const { id } = await party();
    for (const who of [asha, rahul]) expect((await groupOf(who, id)).members.some((one) => one.unsettled)).toBe(false);
    expect((await rahul.callNew("DELETE", `/groups/${id}/members/${rahul.me.id}`)).status).toBe(204);
    expect((await friend(asha, rahulOfAsha)).netPaise).toBe(-21700);
    expect((await asha.callNew("DELETE", `/groups/${id}`)).status).toBe(204);
    expect((await friend(asha, rahulOfAsha)).netPaise).toBe(-21700);
    expect((await friend(rahul, ashaOfRahul)).netPaise).toBe(21700);
  });

  test("it stays the same for both when one of them leaves the group", async () => {
    const { id } = await party();
    // Without the group, the older one would go first.
    await add(asha, [[rahulOfAsha, 50000]], { note: "Cab", amountPaise: 50000, paidAt: "2026-12-01T10:00:00.000Z" });
    const cuts = async (who: Client, person: Person) => Object.fromEntries((await friend(who, person)).items.map((item) => [item.title, item.cutPaise]));
    const before = await cuts(asha, rahulOfAsha);
    expect(before).toEqual({ Cake: 50000, Cab: 50000, "For the party": 100000 });
    expect(await cuts(rahul, ashaOfRahul)).toEqual(before);
    // Some have left with something open, before everyone had to settle up first.
    expect((await rahul.callNew("DELETE", `/groups/${id}/members/${rahul.me.id}`)).body.error).toBe("not_settled");
    await t.db.delete(groupMembers).where(eq(groupMembers.userId, rahul.me.id));
    expect(await cuts(asha, rahulOfAsha)).toEqual(before);
    expect(await cuts(rahul, ashaOfRahul)).toEqual(before);
  });

  test("paying the rest closes everything, and nothing is adjusted any more", async () => {
    const { id, given, cake } = await party();
    await asha.callNew("POST", `/balances/p_${rahulOfAsha.id}/settle`);
    await rahul.callNew("POST", `/balances/p_${ashaOfRahul.id}/answer`, { yes: true });
    expect(await groupOf(asha, id)).toMatchObject({ netPaise: 0, leftPaise: 0 });
    for (const one of [given, cake]) expect((await see(asha, one.id)).shares[0]).toMatchObject({ settledAt: expect.any(String), cutPaise: 0 });
  });

  test("a payment says what is adjusted to the two it is between, and to nobody else", async () => {
    const { given, cake } = await party();
    expect(await see(asha, given.id)).toMatchObject({ payer: { key: `u_${rahul.me.id}` }, shares: [{ amountPaise: 100000, cutPaise: 78300 }] });
    expect((await asha.callNew("GET", `/balances/u_${rahul.me.id}`)).body).toMatchObject({ netPaise: -21700 });
    expect((await see(rahul, given.id)).payer).not.toHaveProperty("key");
    expect(await see(rahul, cake.id)).toMatchObject({ payer: { key: `u_${asha.me.id}` }, shares: [{ cutPaise: 78300 }] });
    // Priya is in the group, but what those two owe each other is not hers to see.
    expect(await see(priya, cake.id)).toMatchObject({ payer: { isMe: false }, shares: [{ amountPaise: 78300, cutPaise: 0 }] });
    expect(member(await groupOf(priya, cake.group!.id), rahul)).toMatchObject({ netPaise: 0, leftPaise: 0 });
  });

  test("a link for one payment sends to the friend when they owe each other elsewhere", async () => {
    const { given, cake } = await party();
    const open = async (who: Client, shareIds: string[]) => {
      const { code } = (await asha.callNew("POST", "/pay-links", { shareIds })).body;
      return (await who.callNew("GET", `/pay-links/${code}`)).body as PayRequest;
    };
    expect((await open(rahul, [cake.shares[0]!.id])).to).toMatchObject({ key: `u_${asha.me.id}` });
    // This one has both sides in it already, and whoever is not part of it learns nothing.
    expect((await open(rahul, [cake.shares[0]!.id, given.shares[0]!.id])).to).not.toHaveProperty("key");
    expect((await open(priya, [cake.shares[0]!.id])).to).not.toHaveProperty("key");
    expect((await open(asha, [cake.shares[0]!.id])).to).not.toHaveProperty("key");
  });
});

test("whatever three people split in two groups and outside, every page adds up to the same", async () => {
  const groups = [await makeGroup("Goa", rahul, priya), await makeGroup("Flat", rahul, priya), null];
  const known = new Map<Client, [Client, Person][]>([[asha, [[rahul, rahulOfAsha], [priya, priyaOfAsha]]], [rahul, [[asha, ashaOfRahul], [priya, priyaOfRahul]]], [priya, [[asha, ashaOfPriya], [rahul, rahulOfPriya]]]]);
  const everyone = [asha, rahul, priya];
  let seed = 11;
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
  for (let i = 0; i < 24; i++) {
    const payer = everyone[random(3)]!;
    const to = known.get(payer)!.filter(() => random(3) > 0).map(([, person]): [Person, number] => [person, 100 + random(90000)]);
    if (!to.length) continue;
    const given = to.length === 1 && random(2) === 0;
    const made = await add(payer, to, { note: `No. ${i}`, ...(given ? { given, amountPaise: to[0]![1] } : { groupId: groups[random(3)] ?? null, amountPaise: 200000 }), paidAt: `2026-12-${String(1 + random(28)).padStart(2, "0")}T10:00:00.000Z` });
    // Some are paid, and some are only said to be paid and still count as open.
    const mark = random(5);
    if (mark < 2) await (mark ? payer.call : payer.callNew)("POST", `/shares/${made.shares[0]!.id}/settled`, { settled: true });
  }
  const seen = new Map<string, number>();
  let [adjusted, claimed, paid] = [0, 0, 0];
  for (const me of everyone) {
    const pages = await Promise.all(groups.map((id) => (id ? groupOf(me, id) : null)));
    for (const [other, person] of known.get(me)!) {
      const { netPaise, items } = await friend(me, person);
      expect(sum(items.map(left))).toBe(netPaise);
      expect(items.every((item) => left(item) * netPaise >= 0)).toBe(true);
      if (items.some((item) => item.given && item.cutPaise && left(item))) expect(items.every((item) => item.given || !left(item))).toBe(true);
      adjusted += sum(items.map((item) => item.cutPaise ?? 0));
      claimed += items.filter((item) => item.claim && item.cutPaise).length;
      paid += items.filter((item) => item.settledAt).length;
      for (const page of pages) if (page) expect(member(page, other).leftPaise).toBe(sum(items.filter((item) => item.groupId === page.id).map(left)));
      for (const item of items) {
        const key = item.shareId;
        if (seen.has(key)) expect(0 - left(item)).toBe(seen.get(key)!);
        else seen.set(key, left(item));
      }
    }
    for (const page of pages) if (page) expect(page.leftPaise).toBe(sum(page.payments.map((one) => one.leftPaise ?? 0)));
  }
  for (const many of [adjusted, claimed, paid]) expect(many).toBeGreaterThan(0);
});
