import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { firebasePush } from "../src/firebase";
import { devices, notices, users } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul K")]);
});
afterAll(() => t.close());

const PHONE = "a-made-up-address-of-a-phone";
const list = async (client: Client) => (await client.call("GET", "/notices")).body.list as { title: string; text: string; paymentId: string | null; seen: boolean }[];
const words = async (client: Client) => (await list(client)).map((n) => `${n.title} | ${n.text}`);
/** Sending happens after the answer, so give it a moment. */
const sent = async () => (await Bun.sleep(30), t.phones.sent);
async function split(paise = 32000) {
  const friend = await addFriend(asha, "Rahul", "9876543211");
  const { id, ...fields } = payment([[friend, paise]]);
  const saved = (await asha.call("POST", "/payments", { id, ...fields })).body;
  return { friend, id, fields, share: saved.shares[0].id as string };
}

test("Neon is told to keep running until notifications are sent", async () => {
  await rahul.call("PUT", "/devices", { token: PHONE });
  const kept: Promise<unknown>[] = [];
  const neon = globalThis as { NEON_REQUEST_CONTEXT?: { waitUntil: (work: Promise<unknown>) => void } };
  neon.NEON_REQUEST_CONTEXT = { waitUntil: (work) => void kept.push(work) };
  try {
    await split();
    await Promise.all(kept);
    expect(t.phones.sent).toHaveLength(1);
  } finally {
    delete neon.NEON_REQUEST_CONTEXT;
  }
});

describe("the list", () => {
  test("a friend hears about a new split once, even when the phone saves it twice", async () => {
    const { id, fields } = await split();
    await asha.call("POST", "/payments", { id, ...fields });
    expect(await list(rahul)).toMatchObject([{ title: "Asha says you owe ₹320 for Dinner", text: "Your share of ₹960", asks: true, paymentId: id, seen: false }]);
    expect(await list(asha)).toEqual([]);
  });

  test("each one says which switch in the settings it belongs to", async () => {
    const { share } = await split();
    expect((await rahul.callNew("GET", "/notices")).body.list.map((n: { kind: string }) => n.kind)).toEqual(["splits"]);
    await rahul.callNew("POST", `/shares/${share}/settled`, { settled: true });
    expect((await asha.callNew("GET", "/notices")).body.list.map((n: { kind: string }) => n.kind)).toEqual(["paid"]);
  });

  test("it uses the name you gave your friend", async () => {
    await addFriend(rahul, "Asha from work", "9876543210");
    await split();
    expect((await list(rahul))[0]!.title).toBe("Asha from work says you owe ₹320 for Dinner");
  });

  test("a payment without a name is asked about by its amount alone", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    for (const note of [null, "", "  "]) {
      const { status } = await asha.call("POST", "/payments", payment([[friend, 32000]], { note, payee: null }));
      if (status < 300) expect((await list(rahul))[0]).toMatchObject({ title: "Asha says you owe ₹320", text: "Your share of ₹960" });
      else expect([note, status]).toEqual([note, 400]);
    }
  });

  test("a changed share is news, and a changed note is not", async () => {
    const { friend, id, fields } = await split();
    await asha.call("PUT", `/payments/${id}`, { ...fields, note: "Supper" });
    expect(await list(rahul)).toHaveLength(1);
    await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: friend.id, amountPaise: 30000 }] });
    expect(await words(rahul)).toContain("Asha changed your share to ₹300 | Dinner. It was ₹320");
  });

  test("being taken out, and a deleted payment, link to nothing", async () => {
    const { id, fields } = await split();
    const priya = await addFriend(asha, "Priya");
    await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: priya.id, amountPaise: 30000 }] });
    expect(await list(rahul)).toContainEqual(expect.objectContaining({ title: "Asha took you out of a split", paymentId: null }));
    const other = await split();
    await asha.call("DELETE", `/payments/${other.id}`);
    expect(await words(rahul)).toContain("Asha deleted a payment | Dinner. Your share was ₹320");
  });

  test("paid and not paid reach the other side, whoever marks it, and only when something changed", async () => {
    const { share } = await split();
    const mark = (client: Client, settled: boolean) => client.call("POST", `/shares/${share}/settled`, { settled });
    await mark(rahul, true);
    await mark(rahul, true);
    expect(await words(asha)).toEqual(["Rahul marked ₹320 as paid | Dinner"]);
    await mark(asha, false);
    expect(await words(rahul)).toContain("Asha marked ₹320 as not paid | Dinner");
  });

  test("settling everything is one notice", async () => {
    const { friend } = await split();
    await split();
    await asha.call("POST", `/balances/p_${friend.id}/settle`);
    await asha.call("POST", `/balances/p_${friend.id}/settle`);
    expect((await words(rahul)).filter((line) => line.includes("everything"))).toEqual(["Asha marked everything as paid | 2 payments between you, ₹640 in all"]);
  });

  test("seen is only for the person who looked", async () => {
    const { share } = await split();
    await rahul.call("POST", `/shares/${share}/settled`, { settled: true });
    expect((await rahul.call("POST", "/notices/seen")).status).toBe(204);
    expect((await list(rahul)).every((n) => n.seen)).toBe(true);
    expect((await list(asha)).every((n) => n.seen)).toBe(false);
  });

  test("only what was on screen counts as seen, not what came in a moment later", async () => {
    await split();
    const { id } = (await rahul.call("GET", "/notices")).body.list[0];
    t.clock.now = new Date(t.clock.now.getTime() + 1000);
    await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul", "9876543211"), 5000]], { note: "Tea" }));
    expect((await rahul.call("POST", "/notices/seen", { ids: [id] })).status).toBe(204);
    expect((await list(rahul)).map((n) => [n.title, n.seen])).toEqual([["Asha says you owe ₹50 for Tea", false], ["Asha says you owe ₹320 for Dinner", true]]);
    expect((await rahul.call("POST", "/notices/seen", { ids: ["x"] })).status).toBe(400);
    // Nobody marks what belongs to someone else.
    await asha.call("POST", "/notices/seen", { ids: (await rahul.call("GET", "/notices")).body.list.map((n: { id: string }) => n.id) });
    expect((await list(rahul))[0]!.seen).toBe(false);
  });

  test("a change that is refused tells no one", async () => {
    const { share } = await split();
    const stranger = await t.signUp("+919876543219", "Zed");
    expect((await stranger.call("POST", `/shares/${share}/settled`, { settled: true })).status).toBe(404);
    expect(await list(asha)).toEqual([]);
    expect(await list(rahul)).toHaveLength(1);
  });

  test("it never holds a number or a UPI reference", async () => {
    const nameless = await t.signUp("+919876543215", "x");
    await t.db.update(users).set({ name: "" }).where(eq(users.id, nameless.me.id));
    const friend = await addFriend(nameless, "Rahul", "9876543211");
    await nameless.call("POST", "/payments", payment([[friend, 100]], { upiRef: "451234567890" }));
    const text = JSON.stringify(await list(rahul));
    expect(text).toContain("A friend says you owe");
    expect(text).not.toContain("98765");
    expect(text).not.toContain("451234567890");
  });
});

describe("an old notice goes when the split changes", () => {
  type Sent = { tag: string; noticeId: string; title: string; asks: boolean };
  const tags = async () => (await sent()).map(({ tag, title }) => [title, tag]) as [string, string][];

  test("a new amount takes the place of the old one, in the list and on the phone", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    const { friend, id, fields } = await split();
    const old = (await rahul.callNew("GET", "/notices")).body.list[0].id as string;
    await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: friend.id, amountPaise: 50000 }] });
    expect((await list(rahul)).map((n) => n.title)).toEqual(["Asha changed your share to ₹500"]);
    const [first, second] = await tags();
    expect(second![1]).toBe(first![1]);
    // A late "Yes" to the old amount must not count for the new one.
    expect((await rahul.callNew("POST", `/notices/${old}/answer`, { yes: true })).status).toBe(404);
    expect((await rahul.callNew("GET", "/notices")).body.list[0].asks).toBe(true);
  });

  test("paid, confirmed and not paid follow each other in one place", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    await asha.call("PUT", "/devices", { token: "the-phone-of-asha-made-up" });
    const { share } = await split();
    await rahul.callNew("POST", `/shares/${share}/settled`, { settled: true });
    await asha.callNew("POST", `/shares/${share}/settled`, { settled: true });
    expect((await list(rahul)).map((n) => n.title)).toEqual(["Asha confirmed that ₹320 is paid"]);
    await asha.callNew("POST", `/shares/${share}/settled`, { settled: false });
    expect((await list(rahul)).map((n) => n.title)).toEqual(["Asha marked ₹320 as not paid"]);
    expect(new Set((await tags()).map(([, tag]) => tag)).size).toBe(1);
    // None of these has a question, so none brings buttons.
    expect((t.phones.sent as unknown as Sent[]).filter((message) => message.title.includes("confirmed") || message.title.includes("not paid")).map((message) => message.asks)).toEqual([false, false]);
  });

  test("a deleted payment leaves only that it was deleted", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    const { id } = await split();
    await asha.call("DELETE", `/payments/${id}`);
    expect((await list(rahul)).map((n) => n.title)).toEqual(["Asha deleted a payment"]);
    const [first, second] = await tags();
    expect(second![1]).toBe(first![1]);
  });

  test("what another friend did with the same payment stays", async () => {
    const priya = await t.signUp("+919876543212", "Priya");
    const [r, p] = [await addFriend(asha, "Rahul", "9876543211"), await addFriend(asha, "Priya", "9876543212")];
    const { shares } = (await asha.call("POST", "/payments", payment([[r, 32000], [p, 20000]]))).body;
    for (const [client, name] of [[rahul, "Rahul"], [priya, "Priya"]] as const) await client.callNew("POST", `/shares/${shares.find((one: { name: string }) => one.name === name).id}/settled`, { settled: true });
    expect((await list(asha)).map((n) => n.title).sort()).toEqual(["Priya says they paid you ₹200", "Rahul says they paid you ₹320"]);
  });

  test("one notice about several payments loses only the part that changed, and stays on the phone for the rest", async () => {
    await asha.call("PUT", "/devices", { token: PHONE });
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const ids: string[] = [];
    for (const note of ["Dinner", "Tea"]) ids.push((await asha.call("POST", "/payments", payment([[friend, 10000]], { note }))).body.shares[0].id);
    await rahul.callNew("POST", `/balances/u_${asha.me.id}/settle`);
    const asked = async () => (await asha.callNew("GET", "/notices")).body.list.map((n: { title: string; asks: boolean }) => [n.title, n.asks]);
    expect(await asked()).toEqual([["Rahul says they paid you ₹200", true]]);
    await rahul.callNew("POST", `/shares/${ids.sort()[0]}/settled`, { settled: false });
    expect(await asked()).toEqual([["Rahul says they paid you ₹200", true], ["Rahul marked ₹100 as not paid", false]]);
    const [both, part] = await tags();
    expect(part![1]).not.toBe(both![1]);
  });

  test("the same several payments again take the place of the first notice on the phone", async () => {
    await asha.call("PUT", "/devices", { token: PHONE });
    const friend = await addFriend(asha, "Rahul", "9876543211");
    for (const note of ["Dinner", "Tea"]) await asha.call("POST", "/payments", payment([[friend, 10000]], { note }));
    for (let i = 0; i < 2; i++) {
      await rahul.callNew("POST", `/balances/u_${asha.me.id}/settle`);
      await asha.callNew("POST", `/balances/p_${friend.id}/answer`, { yes: false });
    }
    expect((await list(asha)).map((n) => n.title)).toEqual(["Rahul says they paid you ₹200"]);
    const [first, second] = await tags();
    expect(second![1]).toBe(first![1]);
  });
});

describe("sending to phones", () => {
  test("each notice is sent once, to the phones of that person", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    const { id } = await split();
    await asha.call("POST", "/notices/seen");
    expect(await sent()).toMatchObject([{ to: PHONE, title: "Asha says you owe ₹320 for Dinner", channel: "splits", paymentId: id }]);
  });

  test("signing out stops them on that phone", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    expect((await rahul.call("DELETE", "/devices")).status).toBe(204);
    await split();
    expect(await sent()).toEqual([]);
  });

  test("a phone that changes hands stops getting the old owner's notices", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    await asha.call("PUT", "/devices", { token: PHONE });
    await split();
    expect(await sent()).toEqual([]);
  });

  test("a switched off kind stays in the list and is not sent", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    expect((await rahul.call("PUT", "/notices/settings", { splits: false, paid: true })).status).toBe(204);
    const { share } = await split();
    expect(await sent()).toEqual([]);
    expect(await list(rahul)).toHaveLength(1);
    expect((await rahul.call("GET", "/notices")).body.settings).toEqual({ splits: false, paid: true, friends: true });
    await asha.call("POST", `/shares/${share}/settled`, { settled: true });
    expect(await sent()).toMatchObject([{ channel: "paid" }]);
  });

  test("a phone without the app any more is forgotten", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    t.phones.gone = [PHONE];
    await split();
    await sent();
    expect(await t.db.select().from(devices)).toEqual([]);
  });

  test("what could not be sent goes out later, once, even when nobody changes anything", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    t.phones.down = true;
    await split();
    expect(await sent()).toEqual([]);
    t.phones.down = false;
    t.clock.now = new Date(t.clock.now.getTime() + 60_000);
    await asha.call("GET", "/balances");
    expect(await sent()).toMatchObject([{ to: PHONE, title: "Asha says you owe ₹320 for Dinner" }]);
    t.clock.now = new Date(t.clock.now.getTime() + 60 * 60_000);
    await asha.call("GET", "/balances");
    expect(await sent()).toHaveLength(1);
  });

  test("sending is tried again by itself, with what is true by then", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    const { friend, id, fields } = await split(20000);
    await sent();
    t.phones.sent.length = 0;
    t.phones.down = true;
    await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: friend.id, amountPaise: 30000 }] });
    await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: friend.id, amountPaise: 40000 }] });
    t.phones.down = false;
    await Bun.sleep(80);
    expect((await sent()).map((message) => message.title)).toEqual(["Asha changed your share to ₹400"]);
  });

  test("with two phones, one that got it does not get it again because the other did not", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    await t.db.insert(devices).values({ token: "another-made-up-address", userId: rahul.me.id, sessionId: "another" });
    t.phones.missed = ["another-made-up-address"];
    await split();
    await sent();
    t.phones.missed = [];
    t.clock.now = new Date(t.clock.now.getTime() + 60_000);
    await asha.call("POST", "/notices/seen");
    expect((await sent()).filter((message) => message.to === PHONE)).toHaveLength(1);
  });

  test("saving works when sending does not, and old news is not sent later", async () => {
    await rahul.call("PUT", "/devices", { token: PHONE });
    t.phones.down = true;
    const { id } = await split();
    expect((await asha.call("GET", `/payments/${id}`)).status).toBe(200);
    await sent();
    t.phones.down = false;
    await t.db.update(notices).set({ pushedAt: null, createdAt: sql`${notices.createdAt} - interval '2 hours'` });
    await asha.call("POST", "/notices/seen");
    expect(await sent()).toEqual([]);
  });
});

test("Firebase gets a signed sign-in once, and the shape the app reads", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const calls: { url: string; init: RequestInit }[] = [];
  const push = firebasePush({ project_id: "made-up", client_email: "robot@made-up.test", private_key: privateKey }, async (url, init) => {
    calls.push({ url, init });
    if (url.includes("oauth2")) return Response.json({ access_token: "pass", expires_in: 3600 });
    return String(init.body).includes("gone") ? new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 }) : Response.json({});
  });
  const message = { title: "Asha added you to a split", text: "Dinner", tag: "s1", noticeId: "n1", channel: "splits" as const, paymentId: "p1", groupId: null, requestId: null, asks: false };
  expect(await push([{ ...message, to: "here" }, { ...message, to: "gone" }])).toEqual({ gone: ["gone"], missed: [] });
  await push([{ ...message, to: "here" }]);
  expect(calls.filter((call) => call.url.includes("oauth2"))).toHaveLength(1);
  const first = JSON.parse(String(calls.find((call) => call.url.endsWith("/made-up/messages:send"))!.init.body));
  expect(first.message.data.categoryId).toBeUndefined();
  // A friend request brings its two buttons.
  await push([{ ...message, to: "here", channel: "friends", paymentId: null, requestId: "r1" }]);
  expect(JSON.parse(String(calls.at(-1)!.init.body)).message.data).toMatchObject({ channelId: "friends_3", categoryId: "request", body: '{"paymentId":null,"groupId":null,"requestId":"r1","noticeId":"n1"}' });
  // So does a question, and it says which one is answered.
  await push([{ ...message, to: "here", asks: true }]);
  expect(JSON.parse(String(calls.at(-1)!.init.body)).message.data).toMatchObject({ categoryId: "question", body: '{"paymentId":"p1","groupId":null,"requestId":null,"noticeId":"n1"}' });
  expect(first.message).toMatchObject({ token: "here", data: { title: message.title, message: "Dinner", tag: "s1", channelId: "splits_3", body: '{"paymentId":"p1","groupId":null,"requestId":null,"noticeId":"n1"}' }, android: { priority: "HIGH" } });
});

test("Firebase being busy or out of reach means later, and a no means never", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  let answer: () => Response = () => Response.json({});
  const push = firebasePush({ project_id: "made-up", client_email: "robot@made-up.test", private_key: privateKey }, async (url) => (url.includes("oauth2") ? Response.json({ access_token: "pass", expires_in: 3600 }) : answer()));
  const message = { to: "here", title: "Asha added you to a split", text: "Dinner", tag: "s1", noticeId: "n1", channel: "splits" as const, paymentId: "p1", groupId: null, requestId: null, asks: false };
  expect(await push([message])).toEqual({ gone: [], missed: [] });
  answer = () => new Response("", { status: 503 });
  expect(await push([message])).toEqual({ gone: [], missed: [message] });
  answer = () => {
    throw new Error("no connection");
  };
  expect(await push([message])).toEqual({ gone: [], missed: [message] });
  answer = () => new Response("", { status: 400 });
  expect(await push([message])).toEqual({ gone: [], missed: [] });
});
