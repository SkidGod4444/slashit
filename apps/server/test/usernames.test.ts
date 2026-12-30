import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
const START = t.clock.now;
const later = (days: number) => void (t.clock.now = new Date(t.clock.now.getTime() + days * 24 * 3600 * 1000));
beforeEach(async () => {
  await t.reset();
  t.clock.now = START;
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha", "asha@bank"), t.signUp("+919876543211", "Rahul Kumar", "9876543211@ybl")]);
  await claim(rahul, "rahul_k");
});
afterAll(() => t.close());

const claim = (client: Client, username: string) => client.call("PUT", "/me/username", { username });
const find = async (client: Client, text: string) => (await client.call("POST", "/search", { text })).body;
const names = async (client: Client, text: string) => (await find(client, text)).map((one: any) => one.username);
const add = (client: Client, username: string) => client.call("POST", "/people/by-username", { username });

describe("picking a username", () => {
  test("it is kept in small letters, and can be changed", async () => {
    expect((await claim(asha, " @Asha_1 ")).body).toEqual({ ...asha.me, username: "asha_1" });
    later(30);
    expect((await claim(asha, "asha")).body.username).toBe("asha");
    expect((await asha.call("GET", "/me")).body.username).toBe("asha");
    // Nobody has the first one any more.
    expect((await claim(rahul, "asha_1")).status).toBe(200);
  });

  test("it stays for 30 days after it was picked or changed", async () => {
    const held = async () => (await rahul.call("GET", "/me/username")).body;
    const wait = { status: 409, body: { error: "too_soon", message: "A username can be changed once every 30 days" } };
    expect(await held()).toEqual({ open: 0, from: "2027-01-29T12:00:00.000Z" });
    expect(await claim(rahul, "rahul_2")).toEqual(wait);
    later(29.99);
    expect(await claim(rahul, "rahul_2")).toEqual(wait);
    // The same one again does not start the time anew.
    expect((await claim(rahul, "rahul_k")).status).toBe(200);
    later(0.01);
    expect(await held()).toEqual({ open: 0, from: null });
    expect((await claim(rahul, "rahul_2")).status).toBe(200);
    expect(await claim(rahul, "rahul_3")).toEqual(wait);
  });

  test("two people cannot have the same one, however it is typed", async () => {
    expect((await claim(asha, "RAHUL_K")).body).toEqual({ error: "username_taken", message: "@rahul_k is taken" });
    expect((await claim(asha, "asha")).status).toBe(200);
    expect((await asha.call("GET", "/me")).body.username).toBe("asha");
    expect((await claim(rahul, "rahul_k")).status).toBe(200);
  });

  test("when two people want it at once, one gets it", async () => {
    const replies = await Promise.all([claim(asha, "goa_trip"), claim(rahul, "goa_trip")]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
  });

  test("it cannot be changed until everything is paid, on either side", async () => {
    const held = async (client: Client) => (await client.call("GET", "/me/username")).body.open;
    const mine = await addFriend(asha, "Rahul", "9876543211");
    const priya = await addFriend(asha, "Priya");
    const { shares } = (await asha.call("POST", "/payments", payment([[mine, 24000], [priya, 1000]]))).body;
    // The first one can be picked with open payments, and saving the same one again changes nothing.
    expect(await held(asha)).toBe(0);
    for (const _ of [1, 2]) expect((await claim(asha, "asha")).body.username).toBe("asha");
    expect([await held(asha), await held(rahul)]).toEqual([2, 1]);
    later(31);
    expect(await claim(asha, "asha_2")).toEqual({ status: 409, body: { error: "not_settled", message: "2 shares still have to be paid. Settle up first, then change your username" } });
    expect(await claim(rahul, "rahul_2")).toMatchObject({ status: 409, body: { message: "1 share still has to be paid. Settle up first, then change your username" } });
    // Rahul has paid, and Asha still waits for Priya.
    await rahul.call("POST", `/shares/${shares[0].id}/settled`, { settled: true });
    expect((await claim(rahul, "rahul_2")).status).toBe(200);
    expect((await claim(asha, "asha_2")).status).toBe(409);
    await asha.call("POST", `/shares/${shares[1].id}/settled`, { settled: true });
    expect((await claim(asha, "asha_2")).body.username).toBe("asha_2");
  });

  test("one that cannot be used is explained", async () => {
    for (const [username, message] of [["ab", "Use at least 3 characters"], ["asha k", "Use only letters, numbers and _"], ["slashit_help", "This username cannot be used"]])
      expect(await claim(asha, username!)).toMatchObject({ status: 400, body: { message } });
  });

  test("whether it is free, and ideas that are", async () => {
    const free = async (client: Client, username: string) => (await client.call("GET", `/usernames/${username}`)).body.free;
    expect([await free(asha, "rahul_k"), await free(asha, "rahulk"), await free(rahul, "rahul_k")]).toEqual([false, true, true]);
    await claim(asha, "rahulkumar");
    expect((await rahul.call("GET", "/me/username/ideas")).body).toEqual(["rahul_kumar", "rahul", "rahulk"]);
  });
});

describe("search", () => {
  test("finds the start of a username or of any part of a name, and a whole UPI ID", async () => {
    for (const text of ["rahul_k", "RAH", "@rahul", "kum", "rahul  ku", "9876543211@YBL"]) expect(await names(asha, text)).toEqual(["rahul_k"]);
    for (const text of ["ahul", "@kumar", "umar", "priya"]) expect(await names(asha, text)).toEqual([]);
  });

  test("shows a name, a username and a UPI ID, and never a number, an address or a picture", async () => {
    await rahul.call("PUT", "/me/photo", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
    expect((await rahul.call("GET", "/me")).body.photo).not.toBeNull();
    expect(await find(asha, "rahul")).toEqual([{ username: "rahul_k", name: "Rahul Kumar", upiId: "98••••••11@ybl", personId: null, joined: false }]);
  });

  test("a number is not found, and cannot be guessed digit by digit", async () => {
    for (const text of ["98", "9876543211", "+919876543211", "9876543211@", "987654321_@ybl", "%%", "__", "@_", "\\\\"]) expect([text, await names(asha, text)]).toEqual([text, []]);
  });

  test("_ is only itself", async () => {
    const priya = await t.signUp("+919876543212", "Priya");
    await claim(priya, "rahulxk");
    expect(await names(asha, "rahul_")).toEqual(["rahul_k"]);
  });

  test("leaves out myself and people without a username", async () => {
    expect(await names(rahul, "rahul")).toEqual([]);
    expect(await names(rahul, "asha")).toEqual([]);
  });

  test("friends come first, then the username that fits best", async () => {
    const more = await Promise.all(["Priya", "Kabir", "Rahul Z"].map((name, i) => t.signUp(`+91987654322${i}`, name)));
    await Promise.all(more.map((client, i) => claim(client, ["rahul", "rahul_kabir", "zzz"][i]!)));
    expect(await names(asha, "rahul")).toEqual(["rahul", "rahul_k", "rahul_kabir", "zzz"]);
    const kabir = await addFriend(asha, "Kabir", "9876543221");
    expect((await find(asha, "rahul"))[0]).toMatchObject({ username: "rahul_kabir", personId: kabir.id, joined: true });
  });

  test("needs two letters and an account", async () => {
    expect((await asha.call("POST", "/search", { text: " r " })).status).toBe(400);
    expect((await t.call("POST", "/search", { text: "rahul" })).status).toBe(401);
  });
});
