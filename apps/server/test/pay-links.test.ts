import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { readConfig } from "../src/config";
import { createApp } from "../src/http";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul Kumar")]);
});
afterAll(() => t.close());

const split = async (client: Client, shares: [any, number][], more = {}) => (await client.call("POST", "/payments", payment(shares, more))).body;
const link = (client: Client, ...payments: any[]) => client.call("POST", "/pay-links", { shareIds: payments.flatMap((one) => one.shares.map((share: any) => share.id)) });
const open = (client: Client, code: string) => client.call("GET", `/pay-links/${code}`);
const paid = (client: Client, code: string, personId: string) => client.call("POST", `/pay-links/${code}/people/${personId}/paid`);
const notices = async (client: Client) => (await client.call("GET", "/notices")).body.list as { title: string; text: string }[];

describe("asking someone to pay back", () => {
  test("someone who is only a name sees it with the link, and nothing else of the sender", async () => {
    const priya = await addFriend(asha, "Priya", "9876543219");
    const [dinner, cab] = [await split(asha, [[priya, 24000]], { note: "Dinner" }), await split(asha, [[priya, 5000]], { note: "Cab", paidAt: "2026-12-29T10:00:00Z" })];
    const secret = await split(asha, [[priya, 7000]], { note: "Gift" });
    const { status, body } = await link(asha, dinner, cab);
    expect(status).toBe(200);
    expect(body.code).toMatch(/^[2-9a-hjkmnp-tv-z]{10}$/);
    // Rahul got the link, and signed in with an address that Asha does not know.
    const seen = await open(rahul, body.code);
    expect(seen.body).toEqual({
      to: { name: "Asha", upiId: asha.me.upiId, isMe: false },
      people: [{ personId: priya.id, name: "Priya", isMe: false, taken: false, netPaise: 29000, items: [expect.objectContaining({ title: "Cab", amountPaise: 5000, direction: "owe", settledAt: null }), expect.objectContaining({ title: "Dinner", amountPaise: 24000 })] }],
    });
    expect(JSON.stringify(seen.body)).not.toContain("Gift");
    expect(JSON.stringify(seen.body)).not.toContain("98765");
    expect((await rahul.call("GET", `/payments/${dinner.id}`)).status).toBe(404);
    expect(secret.id).toBeTruthy();
  });

  test("the same payments give the same link, and other ones another", async () => {
    const priya = await addFriend(asha, "Priya", "9876543219");
    const [dinner, cab] = [await split(asha, [[priya, 24000]]), await split(asha, [[priya, 5000]])];
    const first = (await link(asha, dinner, cab)).body.code;
    expect((await link(asha, cab, dinner)).body.code).toBe(first);
    expect((await link(asha, cab)).body.code).not.toBe(first);
  });

  test("what the sender owes them is taken off", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const hers = await addFriend(rahul, "Asha", "9876543210");
    const [dinner, cab] = [await split(asha, [[his, 24000]]), await split(rahul, [[hers, 4000]])];
    const { body } = await link(asha, dinner, cab);
    expect((await open(rahul, body.code)).body.people).toMatchObject([{ isMe: true, taken: false, netPaise: 20000, items: [{}, {}] }]);
    expect((await paid(rahul, body.code, his.id)).body).toMatchObject({ to: { upiId: null }, people: [{ netPaise: 0 }] });
    for (const client of [asha, rahul]) expect((await client.call("GET", "/balances")).body).toMatchObject({ owedPaise: 0, owePaise: 0 });
  });

  test("a payment for several people shows each with their own share", async () => {
    const [his, priya] = [await addFriend(asha, "Rahul", "9876543211"), await addFriend(asha, "Priya", "9876543219")];
    const { body } = await link(asha, await split(asha, [[his, 24000], [priya, 10000]]));
    const seen = (await open(rahul, body.code)).body;
    expect(seen.people.map((one: any) => [one.name, one.isMe, one.netPaise])).toEqual([["Rahul", true, 24000], ["Priya", false, 10000]]);
    expect((await paid(rahul, body.code, his.id)).body.people.map((one: any) => one.netPaise)).toEqual([0, 10000]);
  });

  test("refuses payments of others, and ones that do not belong together", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const priya = await addFriend(asha, "Priya", "9876543219");
    const hers = await addFriend(rahul, "Asha", "9876543210");
    const [dinner, gift, cab] = [await split(asha, [[his, 24000]]), await split(asha, [[priya, 1000]]), await split(rahul, [[hers, 4000]])];
    const zed = await t.signUp("+919876543212", "Zed");
    expect((await link(zed, dinner)).status).toBe(404);
    expect((await link(asha, cab)).status).toBe(400);
    expect((await link(asha, gift, cab)).status).toBe(400);
    expect((await link(asha, dinner, gift, cab)).status).toBe(400);
    expect((await asha.call("POST", "/pay-links", { shareIds: [] })).status).toBe(400);
  });
});

describe("saying that it is paid", () => {
  test("settles what is in the link, and tells the sender who it was for", async () => {
    const priya = await addFriend(asha, "Priya", "9876543219");
    const [dinner, gift] = [await split(asha, [[priya, 24000]], { note: "Dinner" }), await split(asha, [[priya, 7000]], { note: "Gift" })];
    const { code } = (await link(asha, dinner)).body;
    const after = await paid(rahul, code, priya.id);
    expect(after.body).toMatchObject({ to: { upiId: null }, people: [{ netPaise: 0, items: [{ settledAt: expect.any(String) }] }] });
    expect((await asha.call("GET", `/payments/${dinner.id}`)).body.shares).toMatchObject([{ settledBy: "Rahul Kumar" }]);
    expect((await asha.call("GET", `/payments/${gift.id}`)).body.shares).toMatchObject([{ settledAt: null }]);
    expect(await notices(asha)).toMatchObject([{ title: "Rahul Kumar marked ₹240 as paid", text: "Dinner, for Priya" }]);
    // Again changes nothing, and the sender can still undo it.
    expect((await paid(rahul, code, priya.id)).status).toBe(200);
    expect(await notices(asha)).toHaveLength(1);
    await asha.call("POST", `/shares/${dinner.shares[0].id}/settled`, { settled: false });
    expect((await open(rahul, code)).body.people[0].netPaise).toBe(24000);
  });

  test("only they can say it once they are on SlashIt themselves", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const { code } = (await link(asha, await split(asha, [[his, 24000]]))).body;
    const zed = await t.signUp("+919876543212", "Zed");
    expect((await open(zed, code)).body.people).toMatchObject([{ isMe: false, taken: true }]);
    expect(await paid(zed, code, his.id)).toMatchObject({ status: 403, body: { error: "not_yours", message: "Only Rahul can mark this as paid" } });
    expect((await paid(rahul, code, his.id)).status).toBe(200);
  });

  test("a wrong link, a wrong person and nobody signed in", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const { code } = (await link(asha, await split(asha, [[his, 24000]]))).body;
    expect(await open(rahul, "x".repeat(10))).toMatchObject({ status: 404, body: { error: "wrong_link" } });
    expect((await open(rahul, "short")).status).toBe(404);
    expect((await paid(rahul, code, crypto.randomUUID())).status).toBe(404);
    expect((await t.app(new Request(`http://x/pay-links/${code}`))).status).toBe(401);
  });

  test("a payment that was deleted leaves the link empty", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const dinner = await split(asha, [[his, 24000]]);
    const { code } = (await link(asha, dinner)).body;
    await asha.call("DELETE", `/payments/${dinner.id}`);
    expect((await open(rahul, code)).body).toEqual({ to: { name: "Asha", upiId: null, isMe: false }, people: [] });
  });
});

describe("the link in a browser", () => {
  test("opens the app and gives nothing away, also for a code that does not exist", async () => {
    const his = await addFriend(asha, "Rahul", "9876543211");
    const { code } = (await link(asha, await split(asha, [[his, 24000]]))).body;
    const page = async (which: string) => (await t.app(new Request(`http://x/p/${which}`))).text();
    const [real, other] = [await page(code), "x".repeat(10)];
    expect(real).toContain(`href="slashit://pay?code=${code}"`);
    for (const secret of ["Asha", "Rahul", "240", asha.me.upiId!]) expect(real).not.toContain(secret);
    expect(await page(other)).toBe(real.replaceAll(code, other));
  });

  test("tells Android which apps may open links without asking", async () => {
    const print = Array(32).fill("AB").join(":");
    const { androidApps } = readConfig({ CLERK_SECRET_KEY: "sk_test_x", ANDROID_APPS: `com.example.app=${print}` });
    const app = createApp({ db: t.db, accounts: { check: async () => null, emailOf: async () => "", remove: async () => {}, mark: () => "" }, androidApps });
    expect(await (await app(new Request("http://x/.well-known/assetlinks.json"))).json()).toEqual([{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.example.app", sha256_cert_fingerprints: [print] } }]);
    expect(await (await t.app(new Request("http://x/.well-known/assetlinks.json"))).json()).toEqual([]);
    expect(() => readConfig({ CLERK_SECRET_KEY: "sk_test_x", ANDROID_APPS: "com.example.app=AB:CD" })).toThrow("SHA-256");
  });
});
