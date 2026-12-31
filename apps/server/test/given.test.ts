import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { sumActivity, type Activity, type Balances, type FriendDetail, type History, type Notice, type Payment, type Person } from "@slashit/core";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client, priya: Client;
let rahulOfAsha: Person, priyaOfAsha: Person, ashaOfRahul: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul"), t.signUp("+919876543212", "Priya")]);
  [rahulOfAsha, priyaOfAsha, ashaOfRahul] = [await addFriend(asha, "Rahul", "+919876543211"), await addFriend(asha, "Priya", "+919876543212"), await addFriend(rahul, "Asha", "+919876543210")];
});
afterAll(() => t.close());

const advance = (person: Person, extra = {}) => payment([[person, 100000]], { amountPaise: 100000, note: null, payee: "Rahul Kumar", ...extra });
const add = async (who: Client, input: unknown): Promise<Payment> => {
  const { status, body } = await who.callNew("POST", "/payments", input);
  expect(status).toBeLessThan(300);
  return body;
};
const activity = async (who: Client): Promise<Activity[]> => (await who.callNew("GET", "/activity")).body;
const spent = async (who: Client) => sumActivity(await activity(who)).spentPaise;
const net = async (who: Client, other: Client): Promise<number> => ((await who.callNew("GET", `/balances/u_${other.me.id}`)).body as FriendDetail).netPaise;
const news = async (who: Client) => ((await who.callNew("GET", "/notices")).body.list as Notice[]).map(({ title, text }) => `${title}: ${text}`);

describe("money given", () => {
  test("is nobody's spending, and is left between the two like any other share", async () => {
    const given = await add(asha, advance(rahulOfAsha, { given: true }));
    expect(given).toMatchObject({ given: true, title: "Money given", payerPaise: 0 });
    expect([await spent(asha), await spent(rahul)]).toEqual([0, 0]);
    expect([await net(asha, rahul), await net(rahul, asha)]).toEqual([100000, -100000]);
    expect((await activity(rahul))[0]).toMatchObject({ kind: "taken", given: true, minePaise: 0, totalPaise: 100000 });
  });

  test("a bill that was paid for one friend alone is still that friend's spending", async () => {
    const bill = await add(asha, advance(rahulOfAsha));
    expect(bill).toMatchObject({ given: false, title: "Payment to Rahul Kumar" });
    expect([await spent(asha), await spent(rahul)]).toEqual([0, 100000]);
  });

  test("is used up by the giver's share of what the friend pays, which is what the giver spent", async () => {
    const given = await add(asha, advance(rahulOfAsha, { given: true, note: "Party" }));
    await add(rahul, payment([[ashaOfRahul, 40000]], { amountPaise: 80000, note: "Cake" }));
    expect([await net(asha, rahul), await net(rahul, asha)]).toEqual([60000, -60000]);
    expect([await spent(asha), await spent(rahul)]).toEqual([40000, 40000]);
    const seen: Payment = (await rahul.callNew("GET", `/payments/${given.id}`)).body;
    expect(seen).toMatchObject({ title: "Party", given: true, shares: [{ amountPaise: 100000, cutPaise: 40000 }] });
  });

  test("does not tell the friend that they owe it", async () => {
    const input = advance(rahulOfAsha, { given: true });
    await add(asha, input);
    expect(await news(rahul)).toContain("Asha says they gave you ₹1,000: It covers their share of bills you pay. Is this right?");
    await asha.callNew("PUT", `/payments/${input.id}`, { ...input, amountPaise: 90000, shares: [{ personId: rahulOfAsha.id, amountPaise: 90000 }], note: "Party" });
    expect(await news(rahul)).toContain("Asha says they gave you ₹900, not ₹1,000: Party. It covers their share of bills you pay. Is this right?");
    await asha.callNew("DELETE", `/payments/${input.id}`);
    expect(await news(rahul)).toContain("Asha deleted a payment: Party. It was ₹900");
  });

  test("goes to one friend, who gets all of it, and to no group", async () => {
    const two = payment([[rahulOfAsha, 50000], [priyaOfAsha, 50000]], { amountPaise: 100000, given: true });
    const part = payment([[rahulOfAsha, 50000]], { amountPaise: 100000, given: true });
    const group = (await asha.callNew("POST", "/groups", { name: "Party" })).body;
    for (const input of [two, part, advance(rahulOfAsha, { given: true, groupId: group.id })]) expect((await asha.callNew("POST", "/payments", input)).status).toBe(400);
    expect(await activity(asha)).toEqual([]);
  });

  test("an older app that changes it does not make a bill of it, unless it is split", async () => {
    const input = advance(rahulOfAsha);
    await add(asha, { ...input, given: true });
    const change = async (extra: object): Promise<Payment> => (await asha.call("PUT", `/payments/${input.id}`, { ...input, ...extra })).body;
    expect(await change({ note: "Party" })).toMatchObject({ given: true, note: "Party" });
    expect(await change({ shares: [{ personId: rahulOfAsha.id, amountPaise: 50000 }] })).toMatchObject({ given: false, payerPaise: 50000 });
  });

  test("either of the two can say later what it was, and no balance changes", async () => {
    const { id } = await add(asha, advance(rahulOfAsha));
    const say = (who: Client, yes: boolean) => who.callNew("POST", `/payments/${id}/given`, { yes });
    const before = [await net(asha, rahul), await net(rahul, asha)];
    expect((await say(rahul, true)).body).toMatchObject({ given: true, title: "Money given" });
    expect(await spent(rahul)).toBe(0);
    expect((await say(asha, false)).body).toMatchObject({ given: false });
    expect(await spent(rahul)).toBe(100000);
    expect([await net(asha, rahul), await net(rahul, asha)]).toEqual(before);
    expect((await say(priya, true)).status).toBe(404);
  });

  test("also for a friend who is not on SlashIt, but not for a payment that was split or is a group's", async () => {
    const meera = await addFriend(asha, "Meera");
    const say = (one: Payment) => asha.callNew("POST", `/payments/${one.id}/given`, { yes: true });
    expect((await say(await add(asha, advance(meera)))).body).toMatchObject({ given: true });
    expect((await say(await add(asha, payment([[rahulOfAsha, 48000]])))).status).toBe(400);
    const group = (await asha.callNew("POST", "/groups", { name: "Party" })).body;
    expect((await say(await add(asha, payment([[rahulOfAsha, 96000]], { groupId: group.id })))).status).toBe(400);
  });

  test("can be cleared by the one who got it, once the giver confirms, and nobody hears that it was paid", async () => {
    const { id, shares } = await add(asha, advance(rahulOfAsha, { given: true, note: "Party" }));
    const settle = (who: Client, settled: boolean) => who.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled });
    await settle(rahul, true);
    expect(await net(asha, rahul)).toBe(100000);
    expect(await news(asha)).toContain("Rahul says the ₹1,000 you gave is cleared: Party. Is this right?");
    await settle(asha, false);
    expect(await news(rahul)).toContain("Asha says ₹1,000 is not cleared yet: Party");
    await settle(rahul, true);
    await settle(asha, true);
    expect(await news(rahul)).toContain("Asha confirmed that ₹1,000 is cleared: Party");
    expect([await net(asha, rahul), await net(rahul, asha), await spent(rahul)]).toEqual([0, 0, 0]);
    // Clearing it takes nothing away from a bill that comes later.
    await add(rahul, payment([[ashaOfRahul, 40000]], { amountPaise: 80000, note: "Cake" }));
    expect(await net(rahul, asha)).toBe(40000);
    expect((await asha.callNew("GET", `/payments/${id}`)).body).toMatchObject({ given: true, shares: [{ cutPaise: 0 }] });
  });

  test("the giver can clear it too, and together with a bill it is called paid", async () => {
    const { shares } = await add(asha, advance(rahulOfAsha, { given: true, note: "Party" }));
    await asha.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: true });
    expect(await news(rahul)).toContain("Asha says the ₹1,000 they gave is cleared: Party. Is this right? If you don't answer, it counts as cleared in 7 days");
    await rahul.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: false });
    await add(asha, payment([[rahulOfAsha, 48000]]));
    await asha.callNew("POST", `/balances/u_${rahul.me.id}/settle`);
    expect((await news(rahul)).filter((line) => line.startsWith("Asha says you paid them ₹1,480"))).toEqual([expect.stringMatching(/Is this right\? If you don't answer, it counts as paid in 7 days$/)]);
  });

  test("the phone is told the same", async () => {
    await rahul.callNew("PUT", "/devices", { token: "phone-of-rahul-0123456789" });
    const { shares } = await add(asha, advance(rahulOfAsha, { given: true, note: "Party" }));
    await Bun.sleep(20);
    t.phones.sent.length = 0;
    await asha.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: true });
    await Bun.sleep(20);
    expect(t.phones.sent).toMatchObject([{ title: "Asha says the ₹1,000 they gave is cleared", text: "Party. Is this right? If you don't answer, it counts as cleared in 7 days", asks: true }]);
  });

  test("what is left between two friends says when it is only money given", async () => {
    const says = async (who: Client, other: Client) => {
      const friend = ((await who.callNew("GET", "/balances")).body as Balances).friends.find((one) => one.name === other.me.name)!;
      expect(((await who.callNew("GET", `/balances/${friend.key}`)).body as FriendDetail).onlyGiven).toBe(friend.onlyGiven);
      return friend.onlyGiven;
    };
    const both = async () => [await says(asha, rahul), await says(rahul, asha)];
    await add(asha, advance(rahulOfAsha, { given: true }));
    expect(await both()).toEqual([true, true]);
    // A bill of the giver is not cleared by it, because both are for the friend to give back.
    const cab = await add(asha, payment([[rahulOfAsha, 5000]], { amountPaise: 10000, note: "Cab" }));
    expect(await both()).toEqual([false, false]);
    // What the friend pays clears that bill first.
    await add(rahul, payment([[ashaOfRahul, 40000]], { amountPaise: 80000, note: "Cake" }));
    expect(await both()).toEqual([true, true]);
    expect((await rahul.callNew("GET", `/payments/${cab.id}`)).body).toMatchObject({ shares: [{ cutPaise: 5000 }] });
    await add(rahul, payment([[ashaOfRahul, 90000]], { amountPaise: 90000, note: "Hall" }));
    expect(await both()).toEqual([false, false]);
  });

  test("a group bill that was really money for one of them can be made so, and the others owe nothing for it", async () => {
    const { body: group } = await asha.callNew("POST", "/groups", { name: "Party" });
    for (const one of [rahul, priya]) await one.callNew("POST", `/invites/${group.code}/join`);
    const input = payment([[rahulOfAsha, 50000], [priyaOfAsha, 50000]], { amountPaise: 150000, note: null, payee: "MR RAHUL KUMAR", groupId: group.id });
    const bill = await add(asha, input);
    expect(bill).toMatchObject({ given: false, group: { id: group.id } });
    expect([await net(asha, rahul), await net(asha, priya), await spent(asha)]).toEqual([50000, 50000, 50000]);
    const { status, body } = await asha.callNew("PUT", `/payments/${input.id}`, { ...input, groupId: null, given: true, shares: [{ personId: rahulOfAsha.id, amountPaise: 150000 }] });
    expect(status).toBe(200);
    expect(body).toMatchObject({ given: true, group: null, payerPaise: 0, shares: [{ amountPaise: 150000 }] });
    expect([await net(asha, rahul), await net(rahul, asha), await spent(asha), await spent(rahul), await spent(priya)]).toEqual([150000, -150000, 0, 0, 0]);
    expect((await asha.callNew("GET", `/balances/p_${priyaOfAsha.id}`)).body).toMatchObject({ netPaise: 0, items: [] });
    expect((await priya.callNew("GET", `/groups/${group.id}`)).body).toMatchObject({ netPaise: 0, spentPaise: 0, payments: [] });
  });

  test("says so in the history of the two", async () => {
    await add(asha, advance(rahulOfAsha, { given: true }));
    const { list }: History = (await rahul.callNew("GET", `/balances/u_${asha.me.id}/history`)).body;
    expect(list).toMatchObject([{ kind: "added", title: "Money given", given: true, changePaise: -100000 }]);
  });
});
