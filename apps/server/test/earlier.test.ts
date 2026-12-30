import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { GroupDetail, NewPaymentInput, Payment, Person } from "@slashit/core";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client, priya: Client, kabir: Client;
let id: string, code: string;
let rahulOfAsha: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya, kabir] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul"), t.signUp("+919876543212", "Priya"), t.signUp("+919876543213", "Kabir")]);
  ({ id, code } = (await asha.call("POST", "/groups", { name: "Goa trip" })).body);
  await join(rahul);
  rahulOfAsha = await addFriend(asha, "Rahul", "+919876543211");
});
afterAll(() => t.close());

const join = (who: Client) => who.call("POST", `/invites/${code}/join`);
const group = async (who: Client): Promise<GroupDetail> => (await who.call("GET", `/groups/${id}`)).body;
const pay = async (who: Client, shares: [Person, number][], extra: Partial<NewPaymentInput> = {}): Promise<Payment> => (await who.call("POST", "/payments", payment(shares, { groupId: id, ...extra }))).body;
const see = async (who: Client, paymentId: string): Promise<Payment> => (await who.call("GET", `/payments/${paymentId}`)).body;
const amounts = async (who: Client, paymentId: string) => {
  const { payerPaise, shares } = await see(who, paymentId);
  return [payerPaise, ...shares.map((share) => share.amountPaise)];
};
const split = (who: Client, people: Client[], paymentIds: string[]) => who.call("POST", `/groups/${id}/earlier`, { userIds: people.map((one) => one.me.id), paymentIds });
const notices = async (who: Client) => (await who.call("GET", "/notices")).body.list as { title: string; text: string; paymentId: string | null; groupId: string | null }[];

describe("what is offered", () => {
  test("an equal split from before someone joined, to whoever paid it and nobody else", async () => {
    const dinner = await pay(asha, [[rahulOfAsha, 48000]]);
    expect((await group(asha)).earlier).toEqual({ payments: [], paid: 0 });
    await join(kabir);
    expect((await group(asha)).earlier).toEqual({ payments: [{ paymentId: dinner.id, amountPaise: 96000, friends: 1, payerIncluded: true, missing: [kabir.me.id] }], paid: 0 });
    for (const other of [rahul, kabir]) expect((await group(other)).earlier).toEqual({ payments: [], paid: 0 });
  });

  test("not a payment saved after they joined, which left them out on purpose", async () => {
    await join(kabir);
    await pay(asha, [[rahulOfAsha, 48000]]);
    expect((await group(asha)).earlier.payments).toEqual([]);
  });

  test("not one with typed amounts, one for only some of the group, or one that was all for a friend", async () => {
    await pay(asha, [[rahulOfAsha, 50000]]);
    await pay(asha, [[rahulOfAsha, 96000]]);
    await join(priya);
    await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    expect((await group(asha)).earlier).toEqual({ payments: [], paid: 0 });
  });

  test("not one with someone who is only a name, because that can be who joined", async () => {
    const name = await addFriend(asha, "Kabir");
    await pay(asha, [[rahulOfAsha, 32000], [name, 32000]]);
    await join(kabir);
    expect((await group(asha)).earlier.payments).toEqual([]);
  });

  test("one that someone paid back is only counted", async () => {
    const paid = await pay(asha, [[rahulOfAsha, 48000]]);
    await rahul.call("POST", `/shares/${paid.shares[0]!.id}/settled`, { settled: true });
    const open = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    const { earlier } = await group(asha);
    expect(earlier.paid).toBe(1);
    expect(earlier.payments.map((one) => one.paymentId)).toEqual([open.id]);
  });
});

describe("splitting again", () => {
  test("everyone has an equal part, and the odd paise stay with the payer", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    const two = await pay(asha, [[rahulOfAsha, 5000]], { amountPaise: 10000 });
    await join(kabir);
    const { status, body } = await split(asha, [kabir], [one.id, two.id]);
    expect(status).toBe(200);
    expect(body.earlier).toEqual({ payments: [], paid: 0 });
    expect(await amounts(asha, one.id)).toEqual([32000, 32000, 32000]);
    expect(await amounts(asha, two.id)).toEqual([3334, 3333, 3333]);
    expect((await kabir.call("GET", "/balances")).body).toMatchObject({ owePaise: 35333, friends: [{ name: "Asha", netPaise: -35333 }] });
    expect((await asha.call("GET", "/balances")).body.owedPaise).toBe(2 * 35333);
  });

  test("a payer who was not in it stays out of it", async () => {
    await join(priya);
    const friend = await addFriend(asha, "Priya", "+919876543212");
    const gift = await pay(asha, [[rahulOfAsha, 5001], [friend, 5000]], { amountPaise: 10001 });
    await join(kabir);
    expect((await split(asha, [kabir], [gift.id])).status).toBe(200);
    expect(await amounts(asha, gift.id)).toEqual([0, 3335, 3333, 3333]);
  });

  test("several who joined later come in at once, each only where they were missing", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(priya);
    const friend = await addFriend(asha, "Priya", "+919876543212");
    const two = await pay(asha, [[rahulOfAsha, 32000], [friend, 32000]]);
    await join(kabir);
    expect((await split(asha, [priya, kabir], [one.id, two.id])).status).toBe(200);
    for (const each of [one, two]) expect(await amounts(asha, each.id)).toEqual([24000, 24000, 24000, 24000]);
    expect((await see(asha, two.id)).shares.map((share) => share.userId)).toEqual([rahul.me.id, priya.me.id, kabir.me.id]);
  });

  test("only the chosen people and payments change", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    const two = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(priya);
    await join(kabir);
    await split(asha, [kabir], [one.id]);
    expect((await see(asha, one.id)).shares.map((share) => share.userId)).toEqual([rahul.me.id, kabir.me.id]);
    expect(await amounts(asha, two.id)).toEqual([48000, 48000]);
  });

  test("the same again, after a lost answer, changes nothing and tells nobody twice", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    await split(asha, [kabir], [one.id]);
    const before = [await notices(kabir), await notices(rahul)];
    expect((await split(asha, [kabir], [one.id])).status).toBe(200);
    expect(await amounts(asha, one.id)).toEqual([32000, 32000, 32000]);
    expect([await notices(kabir), await notices(rahul)]).toEqual(before);
  });

  test("if one was paid back in the meantime, nothing changes, and it stays paid", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    const two = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    await rahul.call("POST", `/shares/${two.shares[0]!.id}/settled`, { settled: true });
    const { status, body } = await split(asha, [kabir], [one.id, two.id]);
    expect([status, body.error]).toEqual([409, "changed"]);
    for (const each of [one, two]) expect(await amounts(asha, each.id)).toEqual([48000, 48000]);
    expect((await see(asha, two.id)).shares[0]!.settledAt).not.toBeNull();
    expect((await kabir.call("GET", "/balances")).body.friends).toEqual([]);
  });

  test("nobody can do it with a payment of someone else, with a stranger, or from outside", async () => {
    const one = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    for (const other of [rahul, kabir, priya]) expect((await split(other, [kabir], [one.id])).status).toBe(404);
    expect((await split(asha, [priya], [one.id])).status).toBe(409);
    expect((await asha.call("POST", `/groups/${id}/earlier`, { userIds: [], paymentIds: [one.id] })).status).toBe(400);
    expect(await amounts(asha, one.id)).toEqual([48000, 48000]);
  });
});

describe("who hears about it", () => {
  test("everyone who can split something again when someone joins, with the group to open", async () => {
    await pay(asha, [[rahulOfAsha, 48000]]);
    const ashaOfRahul = await addFriend(rahul, "Asha", "+919876543210");
    await pay(rahul, [[ashaOfRahul, 48000]]);
    await join(kabir);
    const news = { title: "Kabir joined Goa trip", text: "Split your earlier payments with them too?", groupId: id, paymentId: null };
    for (const payer of [asha, rahul]) expect((await notices(payer)).filter((one) => one.title.startsWith("Kabir"))).toMatchObject([news]);
    await join(priya);
    expect((await notices(kabir)).filter((one) => one.title.startsWith("Priya"))).toEqual([]);
  });

  test("the maker without a payment still hears who joined", async () => {
    await join(kabir);
    expect((await notices(asha)).find((one) => one.title === "Kabir joined Goa trip")).toMatchObject({ text: "They used your invite", groupId: id });
  });

  test("one notice each, however many payments it is about", async () => {
    const both = [await pay(asha, [[rahulOfAsha, 48000]]), await pay(asha, [[rahulOfAsha, 48000]])];
    await join(kabir);
    const before = (await notices(rahul)).length;
    await split(asha, [kabir], both.map((one) => one.id));
    expect(await notices(kabir)).toMatchObject([{ title: "Asha says you owe ₹640 for 2 earlier payments", text: "Goa trip", groupId: id, paymentId: null }]);
    const after = await notices(rahul);
    expect(after).toHaveLength(before + 1);
    // Everything here happens at the same moment, so the order says nothing.
    expect(after.find((one) => one.title === "Asha changed your share to ₹640")).toMatchObject({ text: "2 payments are split with Kabir too. It was ₹960", groupId: id });
  });

  test("a single payment is named, and opens", async () => {
    const dinner = await pay(asha, [[rahulOfAsha, 48000]]);
    await join(kabir);
    await split(asha, [kabir], [dinner.id]);
    expect(await notices(kabir)).toMatchObject([{ title: "Asha says you owe ₹320 for Dinner", text: "Your share of ₹960", paymentId: dinner.id }]);
    expect((await notices(rahul)).find((one) => one.title === "Asha changed your share to ₹320")).toMatchObject({ text: "Dinner is split with Kabir too. It was ₹480", paymentId: dinner.id });
  });
});
