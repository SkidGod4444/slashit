import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { clerkAccounts } from "../src/clerk";
import { readConfig } from "../src/config";
import { users } from "../src/schema";
import { addFriend, mail, setup } from "./helpers";

const t = await setup();
const PHONE = "+919876543210";
beforeEach(() => t.reset());
afterAll(() => t.close());

const quiet = async <T>(run: () => Promise<T>) => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  return run().finally(() => log.mockRestore());
};

test("the first visit makes an account, which stays the same after that", async () => {
  const token = t.clerk.enter("asha@example.com");
  const { body: me } = await t.call("GET", "/me", undefined, token);
  expect(me).toEqual({ id: expect.any(String), email: "asha@example.com", phone: null, name: "", username: null, upiId: null, photo: null, deletesAt: null });
  const saved = await t.call("PATCH", "/me", { name: " Asha ", phone: "98765 43210", upiId: "asha@bank" }, token);
  expect(saved.body).toEqual({ ...me, name: "Asha", phone: PHONE, upiId: "asha@bank" });
  expect((await t.call("GET", "/me", undefined, t.clerk.enter("asha@example.com"))).body).toEqual(saved.body);
  expect(t.clerk.state.asked).toBe(1);
});

test("many first requests at once make one account", async () => {
  const token = t.clerk.enter("asha@example.com");
  const replies = await Promise.all(["/me", "/people", "/balances", "/groups", "/notices", "/me"].map((path) => t.call("GET", path, undefined, token)));
  expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200, 200, 200, 200]);
  expect(await t.db.$count(users)).toBe(1);
});

test("the proved address keeps the account, also when Clerk gives the person a new id", async () => {
  const asha = await t.signUp(PHONE, "Asha");
  await addFriend(asha, "Rahul");
  const again = t.clerk.enter(mail(PHONE), "user_in_the_real_version");
  expect((await t.call("GET", "/me", undefined, again)).body).toEqual(asha.me);
  expect((await t.call("GET", "/people", undefined, again)).body).toHaveLength(1);
});

test("two people can say that they have the same number", async () => {
  const [asha, other] = [await t.signUp(PHONE, "Asha"), t.clerk.enter("other@example.com")];
  const { status, body } = await t.call("PATCH", "/me", { name: "Other", phone: PHONE, upiId: "other@bank" }, other);
  expect([status, body.phone]).toEqual([200, PHONE]);
  expect(body.id).not.toBe(asha.me.id);
});

test("bad input is explained", async () => {
  const token = t.clerk.enter("asha@example.com");
  const say = async (fields: object) => (await t.call("PATCH", "/me", { name: "Asha", phone: PHONE, upiId: "asha@bank", ...fields }, token)).body;
  expect(await say({ phone: "12345" })).toEqual({ error: "invalid", message: "Enter a valid phone number" });
  expect((await say({ upiId: "asha" })).message).toBe("Enter a UPI ID like name@bank");
  // Friends need both, so neither can be left out.
  for (const missing of [{ phone: null }, { phone: "" }, { phone: undefined }, { upiId: null }, { upiId: " " }, { upiId: undefined }]) expect([missing, (await say(missing)).error]).toEqual([missing, "invalid"]);
  expect((await t.call("POST", "/people", { name: "Rahul", email: "rahul@" }, token)).body.message).toBe("Enter an email address like name@example.com");
});

test("nothing works without signing in", async () => {
  const id = crypto.randomUUID();
  const calls: [string, string][] = [["GET", "/me"], ["GET", "/people"], ["GET", "/balances"], ["GET", `/balances/p_${id}`], ["POST", "/payments"], ["GET", `/payments/${id}`], ["DELETE", `/payments/${id}`], ["POST", `/shares/${id}/settled`], ["DELETE", "/devices"]];
  for (const token of [undefined, "made-up"]) for (const [method, path] of calls) expect([path, (await t.call(method, path, method === "POST" ? {} : undefined, token)).status]).toEqual([path, 401]);
  expect(await t.db.$count(users)).toBe(0);
});

test("when Clerk gives no answer, nobody is told that they are signed out", async () => {
  const known = t.clerk.enter("asha@example.com");
  await t.call("GET", "/me", undefined, known);
  t.clerk.state.down = true;
  for (const token of [known, t.clerk.enter("new@example.com")]) {
    const { status, body } = await quiet(() => t.call("GET", "/me", undefined, token));
    expect([status, body.error]).toEqual([503, "server_error"]);
  }
});

test("Clerk's own check tells a bad token from having no answer", async () => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const token = `${part({ alg: "RS256", typ: "JWT", cat: "cl_B7d4PD111AAA", kid: "ins_made_up" })}.${part({ iss: "https://made-up.clerk.accounts.dev", sub: "user_1", sid: "sess_1", iat: now, nbf: now, exp: now + 60 })}.${Buffer.alloc(256).toString("base64url")}`;
  const { check } = clerkAccounts("sk_test_made_up");
  expect(await check("made-up")).toBeNull();
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (() => Promise.reject(new Error("no connection"))) as unknown as typeof fetch;
    await expect(check(token)).rejects.toThrow();
    globalThis.fetch = (async () => Response.json({ keys: [{ kid: "ins_other", kty: "RSA", use: "sig", alg: "RS256", n: "AQAB", e: "AQAB" }] })) as unknown as typeof fetch;
    expect(await check(token)).toBeNull();
  } finally {
    globalThis.fetch = real;
  }
});

test("the server refuses to start without a way to sign in", () => {
  expect(() => readConfig({ DATABASE_URL: "postgres://x" })).toThrow("CLERK_SECRET_KEY");
  expect(() => readConfig({})).toThrow("CLERK_SECRET_KEY");
  expect(readConfig({ WEB_ORIGIN: "http://localhost:8081", CLERK_SECRET_KEY: "x" })).toMatchObject({ port: 3000, webOrigin: "http://localhost:8081" });
});
