import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul Kumar")]);
  [asha.me, rahul.me] = await Promise.all([claim(asha, "asha"), claim(rahul, "rahul_k")]);
});
afterAll(() => t.close());

const claim = async (client: Client, username: string) => (await client.call("PUT", "/me/username", { username })).body;
const ask = async (client: Client, username: string) => (await client.call("POST", "/people/by-username", { username })).body;
const people = async (client: Client) => (await client.call("GET", "/people")).body;
const home = async (client: Client) => (await client.call("GET", "/balances")).body;
const notices = async (client: Client) => (await client.call("GET", "/notices")).body.list as { title: string; requestId: string | null }[];
const split = async (client: Client, friend: { id: string }, paise = 24000) => (await client.call("POST", "/payments", payment([[friend as any, paise]]))).body;
const paid = (client: Client, saved: any, settled = true) => client.call("POST", `/shares/${saved.shares[0].id}/settled`, { settled });
const unfriend = (client: Client, friend: { id: string }) => client.call("DELETE", `/balances/p_${friend.id}`);
/** Friends through a request, seen from both sides. */
async function befriend() {
  await ask(asha, "rahul_k");
  const { body: hers } = await rahul.call("POST", `/requests/${(await notices(rahul))[0]!.requestId}/accept`);
  return { his: (await people(asha))[0], hers };
}

describe("unfriending", () => {
  test("has to wait until everything between the two is paid, whoever owes it and whoever asks", async () => {
    const { his, hers } = await befriend();
    const [lunch, cab] = [await split(asha, his), await split(rahul, hers, 5000)];
    expect(await unfriend(asha, his)).toMatchObject({ status: 409, body: { error: "not_settled", message: "2 payments between you still have to be paid. Settle up first" } });
    await paid(asha, lunch);
    // Asha still owes Rahul for the cab.
    for (const [client, friend] of [[asha, his], [rahul, hers]] as const) expect(await unfriend(client, friend)).toMatchObject({ status: 409, body: { message: "1 payment between you still has to be paid. Settle up first" } });
    expect(await people(asha)).toHaveLength(1);
    await paid(asha, cab);
    expect((await unfriend(asha, his)).status).toBe(204);
  });

  test("ends it for both, and keeps what was paid for both", async () => {
    const { his, hers } = await befriend();
    const lunch = await split(asha, his);
    await paid(rahul, lunch);
    const before = await Promise.all([asha, rahul].map(async (client) => (await client.call("GET", "/activity")).body.map((one: any) => [one.title, one.minePaise])));
    const told = (await notices(rahul)).length;
    expect((await unfriend(asha, his)).status).toBe(204);
    for (const client of [asha, rahul]) {
      expect(await people(client)).toEqual([]);
      expect((await home(client)).friends).toEqual([]);
      expect((await client.call("GET", `/payments/${lunch.id}`)).status).toBe(200);
    }
    expect(await Promise.all([asha, rahul].map(async (client) => (await client.call("GET", "/activity")).body.map((one: any) => [one.title, one.minePaise])))).toEqual(before);
    expect(await notices(rahul)).toHaveLength(told);
    expect((await asha.call("GET", `/balances/p_${his.id}`)).body).toMatchObject({ connected: false, personId: null, name: "Rahul Kumar", items: [{ paymentId: lunch.id }] });
    expect((await unfriend(asha, his)).status).toBe(404);
    expect((await unfriend(rahul, hers)).status).toBe(404);
    expect((await asha.call("POST", "/search", { text: "rahul" })).body).toMatchObject([{ personId: null, joined: false }]);
  });

  test("nothing new can be split with them, and an old payment keeps their share", async () => {
    const { his } = await befriend();
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    expect(await asha.call("POST", "/payments", payment([[his, 100]]))).toMatchObject({ status: 409, body: { error: "not_friends", message: "You and Rahul Kumar are not friends any more. Add them again to split with them" } });
    const { id, ...fields } = payment([[his, 24000]], { note: "Supper" });
    expect((await asha.call("PUT", `/payments/${lunch.id}`, fields)).body).toMatchObject({ note: "Supper", shares: [{ settledAt: expect.any(String) }] });
    expect((await asha.call("PUT", `/payments/${lunch.id}`, { ...fields, shares: [{ personId: his.id, amountPaise: 30000 }] })).status).toBe(409);
  });

  test("a payment marked as not paid after all is on Home again for both", async () => {
    const { his } = await befriend();
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    await paid(asha, lunch, false);
    expect(await home(asha)).toMatchObject({ owedPaise: 24000, friends: [{ personId: null, openCount: 1 }] });
    expect(await home(rahul)).toMatchObject({ owePaise: 24000 });
    expect((await unfriend(asha, his)).status).toBe(409);
    await paid(asha, lunch);
    expect((await home(asha)).friends).toEqual([]);
  });

  test("someone who is only a name goes the same way, and is new when they are added again", async () => {
    const priya = await addFriend(asha, "Priya", "9876543215");
    const lunch = await split(asha, priya);
    expect((await unfriend(asha, priya)).status).toBe(409);
    await paid(asha, lunch);
    expect((await unfriend(asha, priya)).status).toBe(204);
    expect((await asha.call("GET", `/payments/${lunch.id}`)).body.shares).toMatchObject([{ name: "Priya" }]);
    const again = await addFriend(asha, "Priya S", "9876543215");
    expect(again.id).not.toBe(priya.id);
    expect(await people(asha)).toMatchObject([{ id: again.id, name: "Priya S" }]);
    // Without a payment nothing is kept.
    expect((await unfriend(asha, again)).status).toBe(204);
    expect((await asha.call("GET", `/balances/p_${again.id}`)).status).toBe(404);
  });

  test("someone who only has me through an email address can end it too", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const lunch = await split(asha, his);
    expect(await people(rahul)).toEqual([]);
    const key = (await home(rahul)).friends[0].key;
    expect(key).toBe(`u_${asha.me.id}`);
    expect((await rahul.call("DELETE", `/balances/${key}`)).status).toBe(409);
    await paid(rahul, lunch);
    expect((await rahul.call("GET", `/balances/${key}`)).body.connected).toBe(true);
    expect((await rahul.call("DELETE", `/balances/${key}`)).status).toBe(204);
    expect([await people(asha), (await home(asha)).friends, (await home(rahul)).friends]).toEqual([[], [], []]);
  });

  test("a stranger cannot end anything", async () => {
    const { his } = await befriend();
    const zed = await t.signUp("+919876543219", "Zed");
    expect((await unfriend(zed, his)).status).toBe(404);
    expect((await zed.call("DELETE", `/balances/u_${rahul.me.id}`)).status).toBe(404);
    expect(await people(asha)).toHaveLength(1);
  });
});

describe("being friends again", () => {
  test("takes a new yes, and brings the earlier payments back to one friend", async () => {
    const { his } = await befriend();
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    // Having paid for each other before is not enough.
    const again = await ask(asha, "rahul_k");
    expect(again).toMatchObject({ joined: false, username: "rahul_k" });
    const dinner = await split(asha, again, 9000);
    expect((await rahul.call("GET", `/payments/${dinner.id}`)).status).toBe(404);
    const request = (await notices(rahul)).find((one) => one.requestId)!;
    const { body: hers } = await rahul.call("POST", `/requests/${request.requestId}/accept`);
    expect(await people(asha)).toMatchObject([{ id: again.id, joined: true }]);
    expect(await people(rahul)).toMatchObject([{ id: hers.id, joined: true }]);
    expect((await asha.call("GET", `/balances/p_${again.id}`)).body).toMatchObject({ connected: true, netPaise: 9000, items: [{}, {}] });
    expect(await home(rahul)).toMatchObject({ owePaise: 9000, friends: [{ key: `p_${hers.id}` }] });
    expect((await home(asha)).friends).toHaveLength(1);
  });

  test("also works with their email address", async () => {
    const { his } = await befriend();
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    const again = await addFriend(asha, "Rahul", "9876543211");
    expect(again.joined).toBe(true);
    expect((await asha.call("GET", `/balances/p_${again.id}`)).body.items).toHaveLength(1);
    expect((await home(asha)).friends).toHaveLength(1);
  });

  test("a payment that has them twice keeps both shares", async () => {
    const { his } = await befriend();
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    const again = await ask(asha, "rahul_k");
    const { id, ...fields } = payment([[his, 24000], [again, 1000]] as any);
    expect((await asha.call("PUT", `/payments/${lunch.id}`, fields)).status).toBe(200);
    const request = (await notices(rahul)).find((one) => one.requestId)!;
    expect((await rahul.call("POST", `/requests/${request.requestId}/accept`)).status).toBe(200);
    expect((await asha.call("GET", `/payments/${lunch.id}`)).body.shares.map((share: any) => share.amountPaise).sort()).toEqual([1000, 24000]);
    expect(await home(rahul)).toMatchObject({ owePaise: 1000 });
  });

  test("a group they are both in still lets them split", async () => {
    const { his } = await befriend();
    const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
    await rahul.call("POST", `/invites/${group.code}/join`);
    const lunch = await split(asha, his);
    await paid(asha, lunch);
    await unfriend(asha, his);
    const member = async () => (await asha.call("GET", `/groups/${group.id}`)).body.members.find((one: any) => !one.isMe);
    expect((await member()).id).toBe(`u_${rahul.me.id}`);
    expect((await asha.call("POST", "/people", { name: "Rahul", userId: rahul.me.id })).body.joined).toBe(true);
    expect((await member()).id).not.toStartWith("u_");
  });
});
