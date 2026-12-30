import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
beforeEach(async () => {
  await t.reset();
  t.clock.now = new Date("2026-12-30T12:00:00Z");
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha", "asha@bank"), t.signUp("+919876543211", "Rahul Kumar", "rahul@bank")]);
  [asha.me, rahul.me] = await Promise.all([claim(asha, "asha"), claim(rahul, "rahul_k")]);
});
afterAll(() => t.close());

const claim = async (client: Client, username: string) => (await client.call("PUT", "/me/username", { username })).body;
const ask = (client: Client, username: string, personId?: string) => client.call("POST", "/people/by-username", { username, personId });
const list = async (client: Client) => (await client.call("GET", "/notices")).body.list as { title: string; text: string; requestId: string | null }[];
const requests = async (client: Client) => (await list(client)).filter((notice) => notice.requestId);
const answer = async (client: Client, how: "accept" | "reject") => client.call("POST", `/requests/${(await requests(client))[0]!.requestId}/${how}`);
const balances = async (client: Client) => (await client.call("GET", "/balances")).body;
const people = async (client: Client) => (await client.call("GET", "/people")).body;
const split = async (client: Client, friend: any, paise = 24000) => (await client.call("POST", "/payments", payment([[friend, paise]]))).body;

describe("asking someone to be a friend", () => {
  test("they hear about it, and are on my list at once without being linked", async () => {
    const { status, body: friend } = await ask(asha, "@Rahul_K");
    expect(status).toBe(200);
    expect(friend).toEqual({ id: expect.any(String), userId: null, name: "Rahul Kumar", username: "rahul_k", phone: null, email: null, joined: false });
    expect(await people(asha)).toEqual([friend]);
    expect((await balances(asha)).friends).toEqual([{ key: `p_${friend.id}`, personId: friend.id, name: "Rahul Kumar", username: "rahul_k", phone: null, email: null, joined: false, photo: null, netPaise: 0, restPaise: 0, openCount: 0, lastPaidAt: null }]);
    expect(await list(rahul)).toMatchObject([{ title: "Asha wants to be your friend", text: "They are @asha on SlashIt", requestId: expect.any(String), paymentId: null, seen: false }]);
    expect((await asha.call("POST", "/search", { text: "rahul" })).body).toMatchObject([{ personId: friend.id, joined: false }]);
    // Nothing is on their side yet.
    expect(await people(rahul)).toEqual([]);
  });

  test("a payment can be split with them right away, and they see nothing of it before a yes", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    const saved = await split(asha, friend);
    expect((await balances(asha)).owedPaise).toBe(24000);
    expect(await balances(rahul)).toEqual({ owedPaise: 0, owePaise: 0, friends: [] });
    expect((await rahul.call("GET", `/payments/${saved.id}`)).status).toBe(404);
    expect(await list(rahul)).toHaveLength(1);
  });

  test("the phone gets it, unless that is switched off", async () => {
    await rahul.call("PUT", "/devices", { token: "a-made-up-address-of-a-phone" });
    await ask(asha, "rahul_k");
    await Bun.sleep(30);
    expect(t.phones.sent).toMatchObject([{ title: "Asha wants to be your friend", channel: "friends", requestId: (await requests(rahul))[0]!.requestId }]);
    await rahul.call("PUT", "/notices/settings", { splits: true, paid: true, friends: false });
    const priya = await t.signUp("+919876543212", "Priya");
    await ask(priya, "rahul_k");
    await Bun.sleep(30);
    expect(t.phones.sent).toHaveLength(1);
    expect(await requests(rahul)).toHaveLength(2);
  });

  test("asking again, also after taking them off the list, tells them nothing new", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    expect((await ask(asha, "rahul_k")).body).toEqual(friend);
    expect((await asha.call("DELETE", `/balances/p_${friend.id}`)).status).toBe(204);
    // Taken back, so there is nothing to answer.
    expect(await list(rahul)).toEqual([]);
    const { body: again } = await ask(asha, "rahul_k");
    expect(await list(rahul)).toHaveLength(1);
    expect(await people(asha)).toEqual([again]);
  });

  test("nobody can ask a crowd", async () => {
    const crowd = await Promise.all(Array.from({ length: 31 }, (_, i) => t.signUp(`+9198700000${10 + i}`, `P${i}`)));
    await Promise.all(crowd.map((client, i) => claim(client, `crowd_${i}`)));
    const replies: number[] = [];
    for (let i = 0; i < crowd.length; i++) replies.push((await ask(asha, `crowd_${i}`)).status);
    expect(replies).toEqual([...Array(30).fill(200), 429]);
    expect(await people(asha)).toHaveLength(30);
    t.clock.now = new Date("2026-12-31T12:00:01Z");
    expect((await ask(asha, "crowd_30")).status).toBe(200);
  });

  test("yourself and someone who does not exist are refused", async () => {
    expect((await ask(asha, "asha")).body.message).toBe("That is you");
    expect(await ask(asha, "nobody")).toMatchObject({ status: 404, body: { message: "Nobody has the username @nobody any more" } });
    // An account can only be picked by its username.
    expect((await asha.call("POST", "/people", { name: "Rahul", userId: rahul.me.id })).status).toBe(400);
  });
});

describe("saying yes", () => {
  test("puts both on each other's list, shows what was split, and tells whoever asked", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    await split(asha, friend);
    const { status, body } = await answer(rahul, "accept");
    expect(status).toBe(200);
    expect(body).toMatchObject({ userId: asha.me.id, name: "Asha", username: "asha", phone: null, email: null, joined: true });
    expect(await people(asha)).toMatchObject([{ id: friend.id, userId: rahul.me.id, joined: true }]);
    expect(await balances(rahul)).toMatchObject({ owePaise: 24000, friends: [{ key: `p_${body.id}`, netPaise: -24000 }] });
    expect(await list(rahul)).toEqual([]);
    expect(await list(asha)).toMatchObject([{ title: "Rahul Kumar accepted your friend request", requestId: null }]);
  });

  test("asking someone who has asked me is a yes", async () => {
    await ask(asha, "rahul_k");
    expect((await ask(rahul, "asha")).body).toMatchObject({ userId: asha.me.id, joined: true });
    expect([await people(asha), await people(rahul)]).toMatchObject([[{ joined: true }], [{ joined: true }]]);
    expect([await requests(asha), await requests(rahul)]).toEqual([[], []]);
  });

  test("when both ask at once, they are friends", async () => {
    await Promise.all([ask(asha, "rahul_k"), ask(rahul, "asha")]);
    expect([await people(asha), await people(rahul)]).toMatchObject([[{ joined: true }], [{ joined: true }]]);
  });

  test("happens once, and only for whoever was asked", async () => {
    await ask(asha, "rahul_k");
    const id = (await requests(rahul))[0]!.requestId;
    const priya = await t.signUp("+919876543212", "Priya");
    for (const client of [asha, priya]) for (const how of ["accept", "reject"]) expect((await client.call("POST", `/requests/${id}/${how}`)).status).toBe(404);
    const twice = await Promise.all([rahul.call("POST", `/requests/${id}/accept`), rahul.call("POST", `/requests/${id}/accept`)]);
    expect(twice.map((reply) => reply.status).sort()).toEqual([200, 404]);
    expect(await people(rahul)).toHaveLength(1);
    expect(await list(asha)).toHaveLength(1);
  });

  test("is not needed from someone who already has me on their list, or shares a group with me", async () => {
    await addFriend(rahul, "Asha didi", "9876543210");
    expect((await ask(asha, "rahul_k")).body.joined).toBe(true);
    const priya = await t.signUp("+919876543212", "Priya");
    await claim(priya, "priya");
    const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
    await priya.call("POST", `/invites/${group.code}/join`);
    expect((await ask(asha, "priya")).body.joined).toBe(true);
    expect([await list(rahul), await list(priya)]).toEqual([[], []]);
  });
});

describe("saying no", () => {
  test("is not told, and asking again does not reach them", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    await split(asha, friend);
    expect((await answer(rahul, "reject")).status).toBe(204);
    expect([await list(rahul), await list(asha), await people(rahul)]).toEqual([[], [], []]);
    expect((await balances(rahul)).owePaise).toBe(0);
    // It looks as it did before.
    expect((await ask(asha, "rahul_k")).body).toEqual(friend);
    expect(await list(rahul)).toEqual([]);
  });

  test("they can change their mind by asking me", async () => {
    await ask(asha, "rahul_k");
    await answer(rahul, "reject");
    expect((await ask(rahul, "asha")).body.joined).toBe(true);
    expect(await people(asha)).toMatchObject([{ joined: true }]);
  });
});

describe("a friend I only have by name", () => {
  test("is connected by a yes, with the earlier splits", async () => {
    const friend = await addFriend(asha, "Bhaiya");
    await split(asha, friend);
    expect((await ask(asha, "rahul_k", friend.id)).body).toMatchObject({ id: friend.id, name: "Bhaiya", username: "rahul_k", joined: false });
    expect((await balances(rahul)).owePaise).toBe(0);
    await answer(rahul, "accept");
    expect(await people(asha)).toMatchObject([{ id: friend.id, name: "Bhaiya", joined: true }]);
    expect((await balances(rahul)).owePaise).toBe(24000);
  });

  test("waits for one account at a time, and one account is one friend", async () => {
    const [bhaiya, other] = [await addFriend(asha, "Bhaiya"), await addFriend(asha, "Other")];
    const priya = await t.signUp("+919876543212", "Priya");
    await claim(priya, "priya");
    await ask(asha, "priya", bhaiya.id);
    // That was the wrong person.
    expect((await ask(asha, "rahul_k", bhaiya.id)).body.username).toBe("rahul_k");
    expect(await requests(priya)).toEqual([]);
    expect(await ask(asha, "rahul_k", other.id)).toMatchObject({ status: 409, body: { message: "@rahul_k is already on your list as Bhaiya" } });
    await answer(rahul, "accept");
    expect(await ask(asha, "priya", bhaiya.id)).toMatchObject({ status: 409, body: { message: "Bhaiya already has another account on SlashIt" } });
    expect((await ask(priya, "rahul_k", other.id)).status).toBe(404);
  });

  test("is linked by a proved address without a yes, and the request is gone", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    expect(await addFriend(asha, "Rahul", "9876543211")).toMatchObject({ id: friend.id, joined: true });
    expect([await requests(rahul), await people(asha)]).toMatchObject([[], [{ joined: true }]]);
  });

  test("a new username changes nothing for friends", async () => {
    const { body: friend } = await ask(asha, "rahul_k");
    await answer(rahul, "accept");
    t.clock.now = new Date("2027-02-01T12:00:00Z");
    await claim(rahul, "rahul_new");
    expect(await people(asha)).toMatchObject([{ id: friend.id, username: "rahul_new", joined: true }]);
    expect((await asha.call("GET", `/balances/p_${friend.id}`)).body.username).toBe("rahul_new");
  });
});
