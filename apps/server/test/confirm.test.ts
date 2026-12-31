import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { FriendDetail, Notice, Payment, Person } from "@slashit/core";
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
const see = async (who: Client, id: string): Promise<Payment> => (await who.callNew("GET", `/payments/${id}`)).body;
const friend = async (who: Client, person: Person): Promise<FriendDetail> => (await who.callNew("GET", `/balances/p_${person.id}`)).body;
const mark = (who: Client, { shares }: Payment, settled: boolean, i = 0) => who.callNew("POST", `/shares/${shares[i]!.id}/settled`, { settled });
const list = async (who: Client): Promise<Notice[]> => (await who.callNew("GET", "/notices")).body.list;
const words = async (who: Client) => (await list(who)).map((notice) => `${notice.title} | ${notice.text}`);
const asked = async (who: Client) => (await list(who)).filter((notice) => notice.asks);
const answer = async (who: Client, yes: boolean, i = 0) => who.callNew("POST", `/notices/${(await asked(who))[i]!.id}/answer`, { yes });

describe("marking as paid", () => {
  test("a repayment settles only what it was for, and nothing that was added in the meantime", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const cab = await add(asha, [[rahulOfAsha, 9000]]);
    const path = `/balances/u_${asha.me.id}/settle`;
    const after = (await rahul.callNew("POST", path, { shareIds: [dinner.shares[0]!.id] })).body as FriendDetail;
    expect(after).toMatchObject({ netPaise: -41000, restPaise: -9000 });
    expect((await see(asha, cab.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    // The same answer given twice asks nothing new.
    await rahul.callNew("POST", path, { shareIds: [dinner.shares[0]!.id] });
    expect((await asked(asha)).map((notice) => notice.paymentId)).toEqual([dinner.id]);
    // Someone else's share cannot be reached this way.
    const other = await add(asha, [[priyaOfAsha, 5000]]);
    await rahul.callNew("POST", path, { shareIds: [other.shares[0]!.id] });
    expect((await see(asha, other.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    // Without a list it is still everything.
    expect((await rahul.callNew("POST", path)).body).toMatchObject({ restPaise: 0 });
  });

  test("counts only once the payer has confirmed it", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    expect((await mark(rahul, dinner, true)).body.shares[0]).toMatchObject({ settledAt: null, settledBy: null, claim: { by: "you", forMe: false }, agreed: true });
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: { by: "Rahul", forMe: true } });
    expect(await friend(asha, rahulOfAsha)).toMatchObject({ netPaise: 32000, restPaise: 0, items: [{ settledAt: null, claim: { by: "Rahul", forMe: true } }] });
    expect((await rahul.call("GET", "/balances")).body).toMatchObject({ owePaise: 32000, friends: [{ netPaise: -32000, restPaise: 0, openCount: 1 }] });
    expect((await rahul.call("GET", "/activity")).body[0].friends).toMatchObject([{ settled: false, claimed: true }]);
    expect(await words(asha)).toEqual(["Rahul says they paid you ₹320 | Dinner. Is this right?"]);

    expect((await answer(asha, true)).status).toBe(204);
    expect((await see(rahul, dinner.id)).shares[0]).toMatchObject({ settledAt: expect.any(String), settledBy: "you", claim: null });
    expect(await words(rahul)).toContain("Asha confirmed that ₹320 is paid | Dinner");
    expect(await words(asha)).toEqual(["Rahul says they paid you ₹320 | Dinner"]);
    expect((await rahul.call("GET", "/balances")).body).toMatchObject({ owePaise: 0 });
  });

  test("the same the other way round: what the payer marks waits for the friend", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(asha, dinner, true);
    expect((await see(rahul, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: { by: "Asha", forMe: true } });
    expect(await words(rahul)).toContain("Asha says you paid them ₹320 | Dinner. Is this right? If you don't answer, it counts as paid in 7 days");
    // Saying the same from the other side is a yes.
    expect((await mark(rahul, dinner, true)).body.shares[0]).toMatchObject({ settledBy: "Asha", claim: null });
    expect(await words(asha)).toEqual(["Rahul confirmed that ₹320 is paid | Dinner"]);
  });

  test("a no leaves it unpaid, and tells whoever marked it", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    expect((await answer(asha, false)).status).toBe(204);
    expect((await see(rahul, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    expect(await words(rahul)).toContain("Asha says ₹320 is not paid yet | Dinner");
    expect(await rahul.call("GET", "/balances")).toMatchObject({ body: { friends: [{ restPaise: -32000 }] } });
    // It can be marked again, and only the newest notice about it is left.
    await mark(rahul, dinner, true);
    expect(await asked(asha)).toHaveLength(1);
    expect(await list(asha)).toHaveLength(1);
  });

  test("a mistake can be taken back before anyone confirms it", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    const [{ id }] = (await asked(asha)) as [Notice];
    await mark(rahul, dinner, false);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    expect(await words(asha)).toContain("Rahul marked ₹320 as not paid | Dinner");
    expect(await asha.callNew("POST", `/notices/${id}/answer`, { yes: true })).toMatchObject({ status: 404, body: { error: "no_question" } });
    expect((await see(asha, dinner.id)).shares[0]!.settledAt).toBeNull();
  });

  test("marking twice asks once", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    await mark(rahul, dinner, true);
    expect(await list(asha)).toHaveLength(1);
    expect((await see(asha, dinner.id)).shares[0]!.settledAt).toBeNull();
  });

  test("when both say it at the same moment, it is paid", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await Promise.all([mark(rahul, dinner, true), mark(asha, dinner, true)]);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: expect.any(String), claim: null });
  });

  test("a friend who is only a name cannot be asked, so it is paid at once", async () => {
    const dinner = await add(asha, [[await addFriend(asha, "Sam"), 32000]]);
    expect((await mark(asha, dinner, true)).body.shares[0]).toMatchObject({ settledBy: "you", claim: null });
  });

  test("an older app marks it at once, and confirms what a newer one says", async () => {
    const [one, two] = [await add(asha, [[rahulOfAsha, 32000]]), await add(asha, [[rahulOfAsha, 10000]], { note: "Cab" })];
    await rahul.call("POST", `/shares/${one.shares[0]!.id}/settled`, { settled: true });
    expect((await see(asha, one.id)).shares[0]).toMatchObject({ settledBy: "Rahul", claim: null });
    await mark(rahul, two, true);
    await asha.call("POST", `/shares/${two.shares[0]!.id}/settled`, { settled: true });
    expect((await see(rahul, two.id)).shares[0]).toMatchObject({ settledBy: "you", claim: null });
  });

  test("nobody else can confirm it or answer for them", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    const [{ id }] = (await asked(asha)) as [Notice];
    expect((await mark(priya, dinner, true)).status).toBe(404);
    for (const other of [priya, rahul]) expect((await other.callNew("POST", `/notices/${id}/answer`, { yes: true })).status).toBe(404);
    expect((await see(priya, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: { by: "Rahul", forMe: false } });
  });

  test("a new amount asks for a new payment, and the same amount keeps what was said", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    const { id: _, ...fields } = payment([[rahulOfAsha, 32000]], { note: "Supper" });
    expect((await asha.callNew("PUT", `/payments/${dinner.id}`, fields)).body.shares[0].claim).toMatchObject({ by: "Rahul", forMe: true });
    expect((await asha.callNew("PUT", `/payments/${dinner.id}`, { ...fields, shares: [{ personId: rahulOfAsha.id, amountPaise: 20000 }] })).body.shares[0].claim).toBeNull();
    expect((await asked(asha))).toEqual([]);
  });

  test("friends stay friends as long as one of them has not confirmed it", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await mark(rahul, dinner, true);
    expect((await asha.call("DELETE", `/balances/p_${rahulOfAsha.id}`)).body.error).toBe("not_settled");
  });
});

describe("everything at once", () => {
  test("is one question, and one answer is enough for all of it", async () => {
    const ashaOfRahul = await addFriend(rahul, "Asha", "+919876543210");
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const cab = await add(rahul, [[ashaOfRahul, 10000]], { note: "Cab", paidAt: "2026-12-29T10:00:00Z" });
    expect((await rahul.callNew("POST", `/balances/p_${ashaOfRahul.id}/settle`)).body).toMatchObject({ netPaise: -22000, restPaise: 0 });
    expect(await words(asha)).toContain("Rahul says they paid you ₹220 | Dinner, Cab. Is this right?");
    expect((await asked(asha)).filter((notice) => notice.title.includes("paid"))).toHaveLength(1);
    const { id } = (await asked(asha)).find((notice) => notice.title.includes("paid"))!;
    await asha.callNew("POST", `/notices/${id}/answer`, { yes: true });
    for (const { id } of [dinner, cab]) expect((await see(asha, id)).shares[0]!.settledAt).not.toBeNull();
    expect(await words(rahul)).toContain("Asha confirmed that ₹220 is paid | Dinner, Cab");
  });

  test("on the page of a friend, one answer covers all they have marked, and nothing else", async () => {
    const [dinner, cab, hotel] = [await add(asha, [[rahulOfAsha, 32000]]), await add(asha, [[rahulOfAsha, 10000]], { note: "Cab" }), await add(asha, [[rahulOfAsha, 50000]], { note: "Hotel" })];
    for (const one of [dinner, cab]) await mark(rahul, one, true);
    const reply = (yes: boolean) => asha.callNew("POST", `/balances/p_${rahulOfAsha.id}/answer`, { yes });
    expect((await reply(false)).body).toMatchObject({ netPaise: 92000, restPaise: 92000 });
    for (const one of [dinner, cab]) await mark(rahul, one, true);
    expect((await reply(true)).body).toMatchObject({ netPaise: 50000, restPaise: 50000 });
    expect((await see(rahul, hotel.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    const told = (await words(rahul)).filter((text) => /confirmed|not paid yet/.test(text));
    expect(told).toEqual([expect.stringMatching(/^Asha confirmed that ₹420 is paid/)]);
  });

  test("confirms what the other one said, and asks about the rest", async () => {
    const [dinner, cab] = [await add(asha, [[rahulOfAsha, 32000]]), await add(asha, [[rahulOfAsha, 10000]], { note: "Cab" })];
    await mark(rahul, dinner, true);
    await asha.callNew("POST", `/balances/p_${rahulOfAsha.id}/settle`);
    expect((await see(rahul, dinner.id)).shares[0]!.settledAt).not.toBeNull();
    expect((await see(rahul, cab.id)).shares[0]).toMatchObject({ settledAt: null, claim: { by: "Asha", forMe: true } });
  });

  test("two who do it at the same moment do not get in each other's way", async () => {
    const ashaOfRahul = await addFriend(rahul, "Asha", "+919876543210");
    for (let i = 0; i < 4; i++) await add(asha, [[rahulOfAsha, 1000 + i]]);
    const both = await Promise.all([asha.callNew("POST", `/balances/p_${rahulOfAsha.id}/settle`), rahul.callNew("POST", `/balances/p_${ashaOfRahul.id}/settle`)]);
    expect(both.map((reply) => reply.status)).toEqual([200, 200]);
    expect(await friend(asha, rahulOfAsha)).toMatchObject({ netPaise: 0 });
  });
});

describe("a link to repay", () => {
  test("asks whoever sent it, also when the one who opened it is not on their list", async () => {
    const sam = await addFriend(asha, "Sam");
    const dinner = await add(asha, [[sam, 32000]]);
    const { code } = (await asha.callNew("POST", "/pay-links", { shareIds: [dinner.shares[0]!.id] })).body;
    expect((await priya.callNew("POST", `/pay-links/${code}/people/${sam.id}/paid`)).body).toMatchObject({ to: { upiId: null }, people: [{ netPaise: 0, items: [{ settledAt: null, claimed: true }] }] });
    expect(await words(asha)).toEqual(["Priya says they paid you ₹320 | Dinner, for Sam. Is this right?"]);
    await answer(asha, false);
    expect(await words(priya)).toContain("Asha says ₹320 is not paid yet | Dinner");
    expect((await priya.callNew("GET", `/pay-links/${code}`)).body.people).toMatchObject([{ netPaise: 32000, items: [{ claimed: false }] }]);
    await priya.callNew("POST", `/pay-links/${code}/people/${sam.id}/paid`);
    await answer(asha, true);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledBy: "Priya", claim: null });
  });
});

describe("a new split", () => {
  test("asks each friend if their share is right, and a yes is only seen on the payment", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    expect(dinner.shares.map((share) => share.agreed)).toEqual([null, null]);
    for (const one of [rahul, priya]) expect(await words(one)).toEqual(["Asha says you owe ₹320 for Dinner | Your share of ₹960. Is this right?"]);
    await answer(rahul, true);
    expect((await see(asha, dinner.id)).shares.map((share) => share.agreed)).toEqual([true, null]);
    expect(await list(asha)).toEqual([]);
    expect(await words(rahul)).toEqual(["Asha says you owe ₹320 for Dinner | Your share of ₹960"]);
    expect((await rahul.callNew("POST", `/notices/${(await list(rahul))[0]!.id}/answer`, { yes: false })).status).toBe(404);
  });

  test("a no reaches the payer, who is asked for nothing else until they change it", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await answer(rahul, false);
    expect(await words(asha)).toEqual(["Rahul says their share is not right | Dinner, ₹320"]);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ agreed: false, settledAt: null });
    const activity = async (who: Client) => (await who.callNew("GET", "/activity")).body;
    expect(await activity(rahul)).toMatchObject([{ disputed: true, splitAt: expect.any(String) }]);
    expect((await activity(asha))[0].disputed).toBeUndefined();
    expect(await activity(priya)).toEqual([]);
    // It still counts, because only the payer can change it.
    expect(await friend(asha, rahulOfAsha)).toMatchObject({ netPaise: 32000 });
    const { id: _, ...fields } = payment([[rahulOfAsha, 20000]]);
    expect((await asha.callNew("PUT", `/payments/${dinner.id}`, fields)).body.shares[0].agreed).toBeNull();
    expect(await activity(rahul)).toMatchObject([{ disputed: false }]);
    expect(await words(rahul)).toContain("Asha changed your share to ₹200 | Dinner. It was ₹320. Is this right?");
    expect(await asked(rahul)).toHaveLength(1);
  });

  test("saving it again without a new amount asks someone who said no once more, and nobody else", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    await answer(rahul, false);
    await answer(priya, true);
    const { id: _, ...fields } = payment([[rahulOfAsha, 32000], [priyaOfAsha, 32000]]);
    expect((await asha.callNew("PUT", `/payments/${dinner.id}`, fields)).body.shares.map((share: any) => share.agreed)).toEqual([null, true]);
    expect(await words(rahul)).toContain("Asha says you still owe ₹320 for Dinner | They checked your share again. Is this right?");
    expect(await list(priya)).toHaveLength(1);
  });

  test("saying later what it was for changes its name for everyone, and asks nobody again", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]], { note: null, payee: "MR KIRAN RAO" });
    expect(await list(rahul)).toMatchObject([{ title: "Asha says you owe ₹320 for a payment to Kiran Rao" }]);
    await rahul.callNew("POST", `/shares/${dinner.shares[0]!.id}/agreed`, { yes: false });
    t.phones.sent.length = 0;
    const [before, name] = [await list(rahul), (who: Client, note: string) => who.callNew("POST", `/payments/${dinner.id}/note`, { note })];
    expect((await name(asha, " Cake ")).body).toMatchObject({ title: "Cake", note: "Cake", payee: "MR KIRAN RAO", shares: [{ agreed: false }] });
    expect(await see(rahul, dinner.id)).toMatchObject({ title: "Cake" });
    expect((await name(asha, "")).body).toMatchObject({ title: "Payment to Kiran Rao", note: null });
    expect((await name(rahul, "Mine")).status).toBe(404);
    expect(await list(rahul)).toEqual(before);
    expect(t.phones.sent).toEqual([]);
  });

  test("the answer can be changed on the payment, by the friend alone", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    const say = (who: Client, yes: boolean) => who.callNew("POST", `/shares/${dinner.shares[0]!.id}/agreed`, { yes });
    expect((await say(rahul, false)).body.shares[0].agreed).toBe(false);
    expect((await say(rahul, true)).body.shares[0].agreed).toBe(true);
    expect(await words(asha)).toContain("Rahul says their share is right after all | Dinner, ₹320");
    for (const other of [asha, priya]) expect((await say(other, false)).status).toBe(404);
  });

  test("someone in the group who was left out hears about it too, and is asked nothing", async () => {
    const { id: groupId, code } = (await asha.call("POST", "/groups", { name: "Goa trip" })).body;
    for (const one of [rahul, priya]) await one.call("POST", `/invites/${code}/join`);
    const dinner = await add(asha, [[rahulOfAsha, 48000]], { groupId });
    expect(await list(priya)).toMatchObject([{ title: "Asha added a payment to Goa trip", text: "Dinner, ₹960. You are not in it", asks: false, paymentId: dinner.id }]);
    expect(await asked(rahul)).toHaveLength(1);
  });

  test("splitting earlier payments again is one question for each person", async () => {
    const { id: groupId, code } = (await asha.call("POST", "/groups", { name: "Goa trip" })).body;
    await rahul.call("POST", `/invites/${code}/join`);
    const made = [await add(asha, [[rahulOfAsha, 48000]], { groupId }), await add(asha, [[rahulOfAsha, 30000]], { groupId, note: "Cab", amountPaise: 60000 })];
    await priya.call("POST", `/invites/${code}/join`);
    await asha.callNew("POST", `/groups/${groupId}/earlier`, { userIds: [priya.me.id], paymentIds: made.map((one) => one.id) });
    expect(await asked(priya)).toHaveLength(1);
    await answer(priya, true);
    for (const { id } of made) expect((await see(asha, id)).shares.map((share) => share.agreed)).toEqual([null, true]);
    // The questions about the old amounts are gone.
    expect(await asked(rahul)).toHaveLength(1);
  });

  test("a payment that someone says they paid is not split again", async () => {
    const { id: groupId, code } = (await asha.call("POST", "/groups", { name: "Goa trip" })).body;
    await rahul.call("POST", `/invites/${code}/join`);
    await mark(rahul, await add(asha, [[rahulOfAsha, 48000]], { groupId }), true);
    await priya.call("POST", `/invites/${code}/join`);
    expect((await asha.call("GET", `/groups/${groupId}`)).body.earlier).toEqual({ payments: [], paid: 1 });
  });
});

test("an app without the buttons is told, and not asked", async () => {
  await rahul.call("PUT", "/devices", { token: "phone-of-rahul-0123456789" });
  const dinner = await add(asha, [[rahulOfAsha, 32000]]);
  await mark(asha, dinner, true);
  await Bun.sleep(20);
  expect(t.phones.sent).toMatchObject([{ text: "Your share of ₹960", asks: false }, { title: "Asha says you paid them ₹320", text: "Dinner", asks: false }]);
  expect((await rahul.call("GET", "/notices")).body.list.map((notice: Notice) => notice.text)).not.toContainEqual(expect.stringContaining("Is this right?"));
});

test("the phone's notification asks too, and carries what is needed to answer", async () => {
  await rahul.callNew("PUT", "/devices", { token: "phone-of-rahul-0123456789" });
  await add(asha, [[rahulOfAsha, 32000]]);
  await Bun.sleep(20);
  expect(t.phones.sent).toMatchObject([{ to: "phone-of-rahul-0123456789", title: "Asha says you owe ₹320 for Dinner", text: "Your share of ₹960. Is this right?", asks: true, noticeId: (await list(rahul))[0]!.id }]);
});

describe("no answer", () => {
  const DAY = 86_400_000;
  const start = t.clock.now;
  const after = (days: number) => (t.clock.now = new Date(start.getTime() + days * DAY));
  beforeEach(() => void after(0));
  afterAll(() => void after(0));

  test("counts as yes after 7 days when the one who got the money says so, with reminders before", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    await rahul.callNew("PUT", "/devices", { token: "phone-of-rahul-0123456789" });
    expect((await mark(asha, dinner, true)).body.shares[0].claim).toEqual({ by: "you", forMe: false, until: "2027-01-06T12:00:00.000Z" });
    const paid = async () => (await list(rahul)).filter((notice) => notice.title.includes("you paid them"));
    expect(await paid()).toMatchObject([{ asks: true, text: "Dinner. Is this right? If you don't answer, it counts as paid in 7 days" }]);
    await rahul.call("POST", "/notices/seen");
    await Bun.sleep(20);
    t.phones.sent.length = 0;

    after(2.9);
    expect(await paid()).toMatchObject([{ seen: true }]);
    after(3.1);
    // Anyone who uses the app keeps it going.
    await priya.call("GET", "/balances");
    await Bun.sleep(20);
    expect(t.phones.sent).toMatchObject([{ title: "Asha says you paid them ₹320", text: "Dinner. Is this right? If you don't answer, it counts as paid in 4 days", asks: true }]);
    expect(await paid()).toMatchObject([{ seen: false, asks: true }]);
    after(6.9);
    expect((await see(asha, dinner.id)).shares[0]!.settledAt).toBeNull();

    after(7.1);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: expect.any(String), settledBy: "you", claim: null });
    expect(await words(asha)).toContain("Rahul did not answer, so ₹320 counts as paid | Dinner");
    expect(await words(rahul)).toContain("₹320 with Asha now counts as paid | Dinner. You did not answer for 7 days. If it is wrong, open it and mark it as not paid");
    expect(await paid()).toEqual([]); // The question is over.
    // It can still be undone, by the one who was silent too.
    await mark(rahul, dinner, false);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: null });
    after(20);
    expect((await see(asha, dinner.id)).shares[0]!.settledAt).toBeNull();
  });

  test("never clears a debt: what someone who owes says waits for a yes, and is asked again", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    expect((await mark(rahul, dinner, true)).body.shares[0].claim).toEqual({ by: "you", forMe: false, until: null });
    const asks = async (day: number) => {
      after(day);
      const [notice] = await asked(asha);
      expect(notice).toMatchObject({ title: "Rahul says they paid you ₹320", text: "Dinner. Is this right?" });
      return (new Date(notice!.createdAt).getTime() - start.getTime()) / DAY;
    };
    const times = [];
    for (const day of [2, 3.5, 5, 6.9, 9, 12, 14.5, 60]) times.push(await asks(day));
    expect(times).toEqual([0, 3.5, 3.5, 6.9, 6.9, 6.9, 14.5, 60]);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ settledAt: null, claim: { by: "Rahul", forMe: true } });
    expect(await list(asha)).toHaveLength(1);
  });

  test("for everything between two people depends on who gets money in the end", async () => {
    const ashaOfRahul = await addFriend(rahul, "Asha", "+919876543210");
    const both = async () => [await add(asha, [[rahulOfAsha, 32000]]), await add(rahul, [[ashaOfRahul, 10000]], { note: "Cab" })];
    // Rahul owes more than he gets, so not even the part he gets is closed.
    const first = await both();
    await rahul.callNew("POST", `/balances/p_${ashaOfRahul.id}/settle`);
    after(30);
    for (const { id } of first) expect((await see(rahul, id)).shares[0]!.settledAt).toBeNull();
    await rahul.callNew("POST", `/shares/${first[0]!.shares[0]!.id}/settled`, { settled: false });
    await rahul.callNew("POST", `/shares/${first[1]!.shares[0]!.id}/settled`, { settled: false });

    // The other way round it is closed, told once, and they can stop being friends.
    await asha.callNew("POST", `/balances/p_${rahulOfAsha.id}/settle`);
    after(38);
    const told = (await words(rahul)).filter((text) => text.includes("counts as paid"));
    expect(told).toHaveLength(1);
    expect(told[0]).toStartWith("₹220 with Asha now counts as paid | ");
    expect((await rahul.call("DELETE", `/balances/p_${ashaOfRahul.id}`)).status).toBeLessThan(300);
  });

  test("to a new split changes nothing, however long it takes", async () => {
    const dinner = await add(asha, [[rahulOfAsha, 32000]]);
    after(30);
    expect((await see(asha, dinner.id)).shares[0]).toMatchObject({ agreed: null, settledAt: null });
    expect(await words(rahul)).toEqual(["Asha says you owe ₹320 for Dinner | Your share of ₹960. Is this right?"]);
  });

  test("two phones that look at the same moment do it once", async () => {
    await mark(asha, await add(asha, [[rahulOfAsha, 32000]]), true);
    after(7.1);
    await Promise.all([endSilence(t.db, t.clock.now), endSilence(t.db, t.clock.now)]);
    expect((await words(asha)).filter((text) => text.includes("did not answer"))).toHaveLength(1);
  });
});
