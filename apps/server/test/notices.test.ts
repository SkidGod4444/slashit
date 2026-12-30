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
  const message = { title: "Asha added you to a split", text: "Dinner", tag: "n1", channel: "splits" as const, paymentId: "p1", groupId: null, requestId: null, asks: false };
  expect(await push([{ ...message, to: "here" }, { ...message, to: "gone" }])).toEqual(["gone"]);
  await push([{ ...message, to: "here" }]);
  expect(calls.filter((call) => call.url.includes("oauth2"))).toHaveLength(1);
  const first = JSON.parse(String(calls.find((call) => call.url.endsWith("/made-up/messages:send"))!.init.body));
  expect(first.message.data.categoryId).toBeUndefined();
  // A friend request brings its two buttons.
  await push([{ ...message, to: "here", channel: "friends", paymentId: null, requestId: "r1" }]);
  expect(JSON.parse(String(calls.at(-1)!.init.body)).message.data).toMatchObject({ channelId: "friends_3", categoryId: "request", body: '{"paymentId":null,"groupId":null,"requestId":"r1"}' });
  // So does a question, and it says which one is answered.
  await push([{ ...message, to: "here", asks: true }]);
  expect(JSON.parse(String(calls.at(-1)!.init.body)).message.data).toMatchObject({ categoryId: "question", body: '{"paymentId":"p1","groupId":null,"requestId":null,"noticeId":"n1"}' });
  expect(first.message).toMatchObject({ token: "here", data: { title: message.title, message: "Dinner", channelId: "splits_3", body: '{"paymentId":"p1","groupId":null,"requestId":null}' }, android: { priority: "HIGH" } });
});
