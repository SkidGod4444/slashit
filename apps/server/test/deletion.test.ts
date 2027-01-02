import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { makeSeen, parsePayment } from "@slashit/core";
import { devices, friendRequests, groupTransfers, loanRequests, monthlySplits, notices, payLinks, people, payments, readings, repayments, shares, telemetry, users } from "../src/schema";
import { addFriend, mail, payment, setup, type Client } from "./helpers";

const t = await setup();
const numbers = { asha: "+919876543210", rahul: "+919876543211", priya: "+919876543212" };
let asha: Client;
let rahul: Client;
let priya: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp(numbers.asha, "Asha"), t.signUp(numbers.rahul, "Rahul"), t.signUp(numbers.priya, "Priya")]);
  await asha.call("PUT", "/me/username", { username: "asha" });
});
afterAll(() => t.close());

const DAY = 86_400_000;
const later = (ms: number) => void (t.clock.now = new Date(t.clock.now.getTime() + ms));
const remove = (who: Client) => who.callNew("DELETE", "/me");
const split = async (who: Client, friend: { id: string }, paise: number, extra: object = {}) => (await who.callNew("POST", "/payments", payment([[friend as any, paise]], extra))).body;
const paid = (who: Client, bill: any) => who.callNew("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
/** As an older app does it, where the other side is not asked. */
const settled = (who: Client, bill: any) => who.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
const home = async (who: Client) => (await who.callNew("GET", "/balances")).body.friends as { key: string; name: string; netPaise: number; joined: boolean; username: string | null; phone: string | null; email: string | null }[];
const list = async (who: Client) => (await who.callNew("GET", "/notices")).body.list as { title: string; text: string }[];
const row = async (who: Client) => (await t.db.select().from(users).where(eq(users.id, who.me.id)))[0]!;
/** Asha and Rahul have each other on their lists, under names of their own. */
const both = async () => ({ his: await addFriend(asha, "Rahul K", numbers.rahul), hers: await addFriend(rahul, "Asha from work", numbers.asha) });
const group = async (who: Client, ...others: Client[]) => {
  const { body } = await who.callNew("POST", "/groups", { name: "Goa trip" });
  for (const one of others) {
    later(1000);
    expect((await one.callNew("POST", `/invites/${body.code}/join`)).status).toBe(200);
  }
  return (await who.callNew("GET", `/groups/${body.id}`)).body;
};

describe("with nothing open", () => {
  test("the account goes at once, and nothing about the person is left in it", async () => {
    const photo = await Bun.file(new URL("../../mobile/assets/images/icon.png", import.meta.url)).bytes();
    await asha.call("PUT", "/me/photo", photo);
    await asha.call("PUT", "/devices", { token: "phone-of-asha-0123456789" });
    const { his } = await both();
    await settled(asha, await split(asha, his, 24000));
    expect((await asha.call("GET", "/me/leaving")).body).toEqual({ open: [] });
    expect(t.storage.kept.size).toBe(1);

    expect(await remove(asha)).toEqual({ status: 200, body: { deletesAt: null } });
    expect(await row(asha)).toMatchObject({ name: "Deleted account", email: null, phone: null, username: null, usernameAt: null, upiId: null, photo: null, deletesAt: null, deletedAt: t.clock.now });
    expect(t.storage.kept.size).toBe(0);
    expect(t.clerk.removed).toEqual([`user_${mail(numbers.asha)}`]);
    for (const table of [devices, telemetry, notices]) expect(await t.db.$count(table, eq(table.userId, asha.me.id))).toBe(0);
    expect((await rahul.call("POST", "/search", { text: "asha" })).body).toEqual([]);
    expect((await rahul.call("GET", "/usernames/asha")).body).toEqual({ free: true });
  });

  test("a request that is still on its way makes no new account", async () => {
    await remove(asha);
    for (const [method, path] of [["GET", "/me"], ["GET", "/balances"], ["DELETE", "/me"], ["POST", "/me/keep"]] as const) expect((await asha.call(method, path)).status).toBe(401);
    expect(await t.db.$count(users)).toBe(3);
  });

  test("friends keep the bill, its history and the name they know, but not a friend", async () => {
    const { his } = await both();
    const bill = await split(asha, his, 24000, { upiRef: "123456789012" });
    await paid(asha, bill);
    await paid(rahul, bill);
    const before = (await rahul.callNew("GET", "/activity")).body;
    const told = (await list(rahul)).length;
    await remove(asha);
    expect((await rahul.callNew("GET", "/activity")).body).toEqual(before);
    expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body).toMatchObject({ title: "Dinner", amountPaise: 96000, payer: { name: "Asha from work", upiId: null }, shares: [{ isMe: true, amountPaise: 24000 }] });
    expect(await home(rahul)).toEqual([]);
    expect((await rahul.callNew("GET", "/people")).body).toEqual([]);
    const { key } = (await rahul.callNew("GET", "/activity")).body[0].friends[0];
    expect((await rahul.callNew("GET", `/balances/${key}`)).body).toMatchObject({ name: "Asha from work", connected: false, joined: false, phone: null, email: null, username: null, netPaise: 0 });
    expect((await rahul.callNew("GET", `/balances/${key}/history`)).body.list.map((one: any) => one.kind)).toEqual(["confirmed", "said", "added"]);
    // There is nothing for him to do, so nobody rings.
    expect(await list(rahul)).toHaveLength(told);
  });

  test("whoever owed nothing and comes back with the same address starts empty, and is a new friend", async () => {
    const { his, hers } = await both();
    await settled(asha, await split(asha, his, 24000));
    await remove(asha);
    const again = t.clerk.enter(mail(numbers.asha), "user_new");
    const { body: me } = await t.call("GET", "/me", undefined, again);
    expect(me).toMatchObject({ name: "", username: null, photo: null, deletesAt: null });
    expect(me.id).not.toBe(asha.me.id);
    for (const path of ["/activity", "/people", "/groups"]) expect((await t.call("GET", path, undefined, again)).body).toEqual([]);
    const friend = await addFriend(rahul, "Asha", numbers.asha);
    expect(friend).toMatchObject({ userId: me.id, joined: true });
    expect(friend.id).not.toBe(hers.id);
    expect((await t.call("GET", "/activity", undefined, again)).body).toEqual([]);
  });
});

describe("with money open", () => {
  test("friends are told, and there are 7 days to settle up or to stay", async () => {
    const { his, hers } = await both();
    await split(asha, his, 24000);
    await split(priya, await addFriend(priya, "Asha", numbers.asha), 5000);
    expect((await asha.call("GET", "/me/leaving")).body).toEqual({ open: [{ key: `p_${his.id}`, name: "Rahul K", paise: 24000 }, { key: `u_${priya.me.id}`, name: "Priya", paise: -5000 }] });
    const deletesAt = new Date(t.clock.now.getTime() + 7 * DAY).toISOString();
    expect((await remove(asha)).body).toEqual({ deletesAt });
    expect((await list(rahul)).find((one) => one.title.includes("deleting"))).toMatchObject({ title: "Asha from work is deleting their account", text: "Settle up by 6 January 2027. You owe them ₹240" });
    expect((await list(priya)).find((one) => one.title.includes("deleting"))).toMatchObject({ title: "Asha is deleting their account", text: "Settle up by 6 January 2027. They owe you ₹50" });

    // Until then everything works as before, and asking again moves nothing.
    later(DAY);
    expect((await remove(asha)).body).toEqual({ deletesAt });
    expect((await asha.call("GET", "/me")).body).toMatchObject({ name: "Asha", deletesAt });
    expect((await list(rahul)).filter((one) => one.title.includes("deleting"))).toHaveLength(1);
    expect((await asha.call("POST", "/me/keep")).body).toMatchObject({ name: "Asha", deletesAt: null });
    // What he was told before is not true any more. Both lead to what is between the two.
    expect((await list(rahul)).filter((one) => one.title.startsWith("Asha from work is"))).toMatchObject([{ title: "Asha from work is staying", friend: `u_${asha.me.id}` }]);
    expect((await rahul.callNew("GET", `/balances/u_${asha.me.id}`)).body).toMatchObject({ key: `p_${hers.id}`, netPaise: -24000 });
    later(8 * DAY);
    expect((await rahul.call("GET", "/me")).status).toBe(200);
    expect((await asha.call("GET", "/me")).body.deletesAt).toBeNull();
    expect((await home(rahul))[0]).toMatchObject({ key: `p_${hers.id}`, netPaise: -24000 });
  });

  test("the phones of friends show one notification about it, which opens what is between them", async () => {
    await rahul.call("PUT", "/devices", { token: "phone-of-rahul-012345678" });
    await split(asha, (await both()).his, 24000);
    await remove(asha);
    await asha.call("POST", "/me/keep");
    for (let i = 0; i < 50 && t.phones.sent.filter((one) => one.friend).length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const about = t.phones.sent.filter((one) => one.friend);
    expect(about).toMatchObject([{ title: "Asha from work is deleting their account", friend: `u_${asha.me.id}` }, { title: "Asha from work is staying" }]);
    expect(about[0]!.tag).toBe(about[1]!.tag);
  });

  test("it goes as soon as everything is settled", async () => {
    const { his } = await both();
    const bill = await split(asha, his, 24000);
    await remove(asha);
    await paid(rahul, bill);
    later(11 * 60_000);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).toBeNull(); // Nobody has confirmed it yet.
    await paid(asha, bill);
    later(11 * 60_000);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).toEqual(t.clock.now);
    expect((await asha.call("GET", "/me")).status).toBe(401);
    expect((await list(rahul)).some((one) => one.title.includes("deleting"))).toBe(false);
  });

  test("nobody can hold someone by not answering: after 7 days what friends owe ends, and what is owed to them stays", async () => {
    const { his } = await both();
    const bill = await split(asha, his, 24000);
    const cab = await split(priya, await addFriend(priya, "Asha P", numbers.asha), 5000);
    await paid(asha, cab); // She says so, and Priya does not answer.
    await remove(asha);
    later(7 * DAY);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).toEqual(t.clock.now);

    expect(await home(rahul)).toEqual([]);
    expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body.shares[0]).toMatchObject({ settledBy: "Asha from work", claim: null });
    expect((await list(rahul)).filter((one) => "friend" in one)).toMatchObject([{ title: "Asha from work deleted their account", text: "You don't owe them ₹240 any more" }]);
    expect((await rahul.callNew("GET", `/balances/u_${asha.me.id}`)).body).toMatchObject({ name: "Asha from work", gone: true, netPaise: 0 });
    expect(await home(priya)).toMatchObject([{ name: "Asha P", netPaise: 5000, joined: false, username: null, phone: numbers.asha, email: mail(numbers.asha) }]);
    expect((await list(priya)).find((one) => one.title === "Asha P deleted their account")).toMatchObject({ text: "They still owe you ₹50. It stays on your list" });
    // Only Priya can say that it arrived, and then there is nobody to ask.
    expect((await priya.callNew("GET", `/payments/${cab.id}`)).body.shares[0]).toMatchObject({ settledAt: null, claim: { forMe: true } });
    await paid(priya, cab);
    expect((await priya.callNew("GET", `/payments/${cab.id}`)).body.shares[0]).toMatchObject({ claim: null, settledAt: t.clock.now.toISOString() });
    expect((await priya.callNew("DELETE", `/balances/${(await home(priya))[0]!.key}`)).status).toBe(204);
  });

  test("what whoever gets the money says is paid does not wait for the other side", async () => {
    const { his, hers } = await both();
    const [bill, cab] = [await split(asha, his, 24000), await split(rahul, hers, 5000)];
    await paid(asha, bill);
    expect((await asha.call("GET", "/me/leaving")).body.open).toMatchObject([{ name: "Rahul K", paise: -5000 }]);
    await paid(rahul, cab);
    expect((await remove(asha)).body).toEqual({ deletesAt: null });
    expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body.shares[0]).toMatchObject({ settledBy: "Asha from work", claim: null });
    expect((await rahul.callNew("GET", `/payments/${cab.id}`)).body.shares[0]).toMatchObject({ settledBy: "you", claim: null });
  });

  test("their own first request after the 7 days finds no account, and cannot keep it", async () => {
    const { his } = await both();
    await split(asha, his, 24000);
    for (const [method, path, body] of [["POST", "/me/keep"], ["PATCH", "/me", { name: "Asha" }], ["GET", "/me"]] as const) {
      await remove(asha);
      later(7 * DAY);
      expect((await asha.call(method, path, body)).status).toBe(401);
      expect(await row(asha)).toMatchObject({ name: "Deleted account", deletedAt: expect.any(Date) });
      await t.reset();
      [asha, rahul] = await Promise.all([t.signUp(numbers.asha, "Asha"), t.signUp(numbers.rahul, "Rahul")]);
      await split(asha, (await both()).his, 24000);
    }
  });

  test("a new account with another address does not get what the old one owed", async () => {
    const { hers } = await both();
    await split(rahul, hers, 5000);
    await remove(asha);
    later(7 * DAY);
    await rahul.call("GET", "/me");
    const again = t.clerk.enter("other@example.com");
    await t.call("PATCH", "/me", { name: "Asha", phone: numbers.asha, upiId: "asha@bank" }, again);
    await t.call("PUT", "/me/username", { username: "asha" }, again);
    expect((await rahul.callNew("GET", `/balances/p_${hers.id}`)).body).toMatchObject({ gone: true, connected: true, netPaise: 5000 });
    expect(await rahul.call("PATCH", `/people/${hers.id}`, { name: "Asha from work", phone: null, email: "other@example.com" })).toMatchObject({ status: 409, body: { error: "account_gone" } });
    expect(await rahul.call("POST", "/people/by-username", { username: "asha", personId: hers.id })).toMatchObject({ status: 409, body: { error: "account_gone" } });
    expect((await rahul.call("PATCH", `/people/${hers.id}`, { name: "Old Asha", phone: null, email: null })).body).toMatchObject({ name: "Old Asha", joined: false });
    const friend = (await rahul.call("POST", "/people", { name: "Asha", email: "other@example.com" })).body;
    expect(friend).toMatchObject({ joined: true });
    expect(friend.id).not.toBe(hers.id);
    expect((await t.call("GET", "/activity", undefined, again)).body).toEqual([]);
  });

  test("a friend without an account holds nobody", async () => {
    await split(asha, await addFriend(asha, "Uncle"), 24000);
    expect((await remove(asha)).body).toEqual({ deletesAt: null });
  });
});

describe("the number and address that a friend has", () => {
  const leave = async () => {
    await remove(asha);
    later(7 * DAY);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).not.toBeNull();
  };

  test("stay with whoever typed them and still gets money, until it is paid", async () => {
    const { his, hers } = await both();
    await split(asha, his, 2000);
    const cab = await split(rahul, hers, 5000);
    await addFriend(priya, "Asha P", numbers.asha);
    await leave();
    expect(await home(rahul)).toMatchObject([{ netPaise: 3000, phone: numbers.asha, email: mail(numbers.asha) }]);
    expect((await rahul.callNew("GET", `/balances/p_${hers.id}`)).body).toMatchObject({ gone: true, phone: numbers.asha, email: mail(numbers.asha) });
    // Priya gets nothing from her.
    expect((await priya.call("GET", "/people")).body).toEqual([]);
    expect(JSON.stringify(await t.db.select().from(people).where(eq(people.ownerId, priya.me.id)))).not.toContain(numbers.asha);

    await paid(rahul, cab);
    later(11 * 60_000);
    await rahul.call("GET", "/me");
    expect((await rahul.call("GET", "/people")).body).toMatchObject([{ id: hers.id, phone: null, email: null }]);
  });

  test("go at once when the app had taken the number over from the account", async () => {
    const group = (await asha.call("POST", "/groups", { name: "Goa trip" })).body;
    for (const one of [rahul, priya]) expect((await one.call("POST", `/invites/${group.code}/join`)).status).toBeLessThan(300);
    const add = async (who: Client) => (await who.call("POST", "/people", { name: "Asha", phone: numbers.asha, userId: asha.me.id })).body;
    const [rahuls, priyas] = [await add(rahul), await add(priya)];
    expect(rahuls).toMatchObject({ phone: numbers.asha, joined: true });
    // Saving the page of the friend without touching the number does not make it typed. Typing another one does.
    await rahul.call("PATCH", `/people/${rahuls.id}`, { name: "Asha G", phone: numbers.asha, email: null });
    await priya.call("PATCH", `/people/${priyas.id}`, { name: "Asha G", phone: "+919876543219", email: null });
    await split(rahul, rahuls, 5000);
    await split(priya, priyas, 5000);
    await leave();
    expect(await home(rahul)).toMatchObject([{ name: "Asha G", netPaise: 5000, phone: null, email: null }]);
    expect(await home(priya)).toMatchObject([{ name: "Asha G", netPaise: 5000, phone: "+919876543219", email: null }]);
  });

  test("go at once too when a friend only saved the page that the app had filled in", async () => {
    const hers = (await rahul.call("POST", "/people", { name: "Asha", phone: null, email: mail(numbers.asha) })).body;
    await split(asha, await addFriend(asha, "Rahul", numbers.rahul), 2000);
    // He has no number for her, so the page shows the one of her account, because she has paid for him.
    const shown = (await rahul.callNew("GET", `/balances/p_${hers.id}`)).body.phone;
    expect(shown).toBe(numbers.asha);
    await rahul.call("PATCH", `/people/${hers.id}`, { name: "Asha from work", phone: shown, email: mail(numbers.asha) });
    await split(rahul, hers, 5000);
    await leave();
    expect(await home(rahul)).toMatchObject([{ name: "Asha from work", netPaise: 3000, phone: null, email: mail(numbers.asha) }]);
  });

  test("do not keep a new account from being a new friend", async () => {
    const { hers } = await both();
    await split(rahul, hers, 5000);
    await leave();
    const again = t.clerk.enter("other@example.com");
    await t.call("PATCH", "/me", { name: "Asha", phone: numbers.asha, upiId: "asha@bank" }, again);
    const friend = (await rahul.call("POST", "/people", { name: "New Asha", phone: numbers.asha, email: "other@example.com" })).body;
    expect(friend).toMatchObject({ name: "New Asha", joined: true, phone: null });
    expect(friend.id).not.toBe(hers.id);
    expect((await home(rahul)).filter((one) => one.netPaise)).toMatchObject([{ key: `p_${hers.id}`, netPaise: 5000, joined: false, phone: numbers.asha }]);
  });
});

describe("coming back with the same address", () => {
  const leave = async () => {
    await remove(asha);
    later(7 * DAY);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).not.toBeNull();
  };
  const enter = async (): Promise<Client> => {
    const token = t.clerk.enter(mail(numbers.asha), `user_${randomUUID()}`);
    // The app sends several requests at once.
    const replies = await Promise.all(["/me", "/balances", "/notices", "/me"].map((path) => t.call("GET", path, undefined, token)));
    expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200, 200]);
    return { me: replies[0]!.body, call: (method, path, data) => t.call(method, path, data, token), callNew: (method, path, data) => t.call(method, path, data, token, true) };
  };

  test("what they still owe is there again for both, and nothing that they had filled in", async () => {
    const { his, hers } = await both();
    await split(asha, his, 30000);
    const lent = await split(rahul, hers, 50000);
    await leave();
    const mark = (await row(asha)).returnMark!;
    expect(mark).toHaveLength(64);
    expect(JSON.stringify({ ...(await row(asha)), clerkId: null })).not.toContain(mail(numbers.asha));

    const back = await enter();
    expect(back.me).toMatchObject({ id: asha.me.id, name: "", phone: null, upiId: null, username: null, photo: null, deletesAt: null });
    expect(await row(asha)).toMatchObject({ returnMark: null, deletedAt: null });
    await back.call("PATCH", "/me", { name: "Asha", phone: numbers.asha, upiId: "asha@bank" });
    expect(await home(back)).toMatchObject([{ name: "Rahul", netPaise: -20000, joined: true }]);
    const [mine] = await home(rahul);
    expect(mine).toMatchObject({ key: `p_${hers.id}`, name: "Asha from work", netPaise: 20000, joined: true });
    expect((await rahul.callNew("GET", `/balances/${mine!.key}`)).body.gone).toBeUndefined();
    expect((await list(rahul)).filter((one) => "friend" in one)).toMatchObject([{ title: "Asha from work is back on SlashIt", text: "They see again that they owe you ₹200" }]);
    // It can be paid and confirmed as always.
    await back.callNew("POST", `/balances/${(await home(back))[0]!.key}/settle`);
    expect((await rahul.callNew("GET", `/payments/${lent.id}`)).body.shares[0]).toMatchObject({ settledAt: null, claim: { forMe: true } });
    expect((await rahul.callNew("POST", `/balances/p_${hers.id}/answer`, { yes: true })).status).toBe(200);
    expect(await home(back)).toMatchObject([{ netPaise: 0, openCount: 0 }]);
  });

  test("once the friend has let go of it, there is nothing to come back to", async () => {
    const { hers } = await both();
    const cab = await split(rahul, hers, 5000);
    await leave();
    await paid(rahul, cab);
    later(11 * 60_000);
    await rahul.call("GET", "/me");
    expect((await row(asha)).returnMark).toBeNull();
    const back = await enter();
    expect(back.me.id).not.toBe(asha.me.id);
    expect((await back.call("GET", "/activity")).body).toEqual([]);
  });

  test("a friend who adds them again in the meantime has them once, with both debts", async () => {
    const { hers } = await both();
    await split(rahul, hers, 5000);
    // Priya typed only the number, and had asked by username.
    const priyas = (await priya.call("POST", "/people", { name: "Asha P", phone: "+919876543219", email: null })).body;
    await priya.call("POST", "/people/by-username", { username: "asha", personId: priyas.id });
    const { requestId } = (await asha.call("GET", "/notices")).body.list.find((one: any) => one.requestId);
    expect((await asha.call("POST", `/requests/${requestId}/accept`)).status).toBeLessThan(300);
    await split(priya, priyas, 2000);
    await leave();
    // Rahul still has the address, so it is the same friend. Priya had none.
    expect(await addFriend(rahul, "Asha again", numbers.asha)).toMatchObject({ id: hers.id, name: "Asha from work", joined: false });
    const again = (await priya.call("POST", "/people", { name: "Asha again", phone: null, email: mail(numbers.asha) })).body;
    expect(again).toMatchObject({ joined: false });
    expect(again.id).not.toBe(priyas.id);
    await split(priya, again, 3000);
    const back = await enter();
    expect(await home(rahul)).toMatchObject([{ key: `p_${hers.id}`, name: "Asha from work", netPaise: 5000, joined: true }]);
    expect(await home(priya)).toMatchObject([{ key: `p_${again.id}`, name: "Asha again", netPaise: 5000, joined: true, phone: "+919876543219" }]);
    expect((await home(back)).map((one) => one.netPaise)).toEqual([-5000, -5000]);
  });
});

describe("what two people owe each other", () => {
  const gone = async () => {
    await remove(asha);
    later(7 * DAY);
    await priya.call("GET", "/me");
    expect((await row(asha)).deletedAt).not.toBeNull();
  };

  test("when she owes more, exactly the same is left for him, and he can end it alone", async () => {
    const { his, hers } = await both();
    await split(asha, his, 30000);
    const lent = await split(rahul, hers, 50000);
    await gone();
    expect(await home(rahul)).toMatchObject([{ key: `p_${hers.id}`, netPaise: 20000 }]);
    expect((await rahul.callNew("GET", `/payments/${lent.id}`)).body.shares[0]).toMatchObject({ amountPaise: 50000, cutPaise: 30000, settledAt: null });
    await rahul.callNew("POST", `/balances/p_${hers.id}/settle`);
    expect(await home(rahul)).toMatchObject([{ netPaise: 0, openCount: 0 }]);
  });

  test("when he owes more, or both the same, nothing is left", async () => {
    const { his, hers } = await both();
    const priyas = await addFriend(priya, "Asha", numbers.asha);
    await split(asha, his, 50000);
    await split(rahul, hers, 30000);
    await split(asha, await addFriend(asha, "Priya", numbers.priya), 7000);
    await split(priya, priyas, 7000);
    expect((await asha.call("GET", "/me/leaving")).body.open).toMatchObject([{ name: "Rahul K", paise: 20000 }]);
    await gone();
    expect(await home(rahul)).toEqual([]);
    expect(await home(priya)).toEqual([]);
    expect((await list(rahul))[0]!.text).toBe("You don't owe them ₹200 any more");
    expect((await list(priya)).some((one) => one.title.includes("deleted"))).toBe(false);
  });

  test("while she is gone, saying that his own share is not right does not make her owe more", async () => {
    const { his, hers } = await both();
    const bill = await split(asha, his, 30000);
    await split(rahul, hers, 50000);
    await gone();
    expect((await rahul.callNew("POST", `/shares/${bill.shares[0].id}/agreed`, { yes: false })).body.shares[0]).toMatchObject({ agreed: false });
    expect(await home(rahul)).toMatchObject([{ netPaise: 20000 }]);
  });

  test("while she is gone, nothing that he says about his own side makes her owe more", async () => {
    const { his, hers } = await both();
    const bill = await split(asha, his, 30000);
    const [dinner, cab] = [await split(rahul, hers, 45000), await split(rahul, hers, 5000)];
    await paid(rahul, bill);
    await gone();
    // She never confirmed it, and nobody can now. It stays taken off.
    expect(await home(rahul)).toMatchObject([{ netPaise: 20000 }]);
    for (const who of [rahul.call, rahul.callNew]) expect(await who("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true })).toMatchObject({ status: 409, body: { error: "account_gone" } });
    expect((await rahul.callNew("POST", `/balances/p_${hers.id}/settle`, { shareIds: [bill.shares[0].id, dinner.shares[0].id] })).status).toBe(409);
    expect(await home(rahul)).toMatchObject([{ netPaise: 20000 }]);
    // What she owes him is his to let go of, one by one. Once nothing of it is left, his own side can end too.
    await paid(rahul, dinner);
    expect((await paid(rahul, bill)).status).toBe(409);
    await paid(rahul, cab);
    expect((await paid(rahul, bill)).status).toBe(200);
    expect(await home(rahul)).toMatchObject([{ netPaise: 0, openCount: 0 }]);
  });

  test("a loan that bills do not change stays whole for whoever lent it, and ends for whoever got it", async () => {
    const { his, hers } = await both();
    const lend = async (from: Client, to: Client, friend: { id: string }, paise: number) => {
      const { body } = await to.callNew("POST", "/loans", { id: randomUUID(), personId: friend.id, amountPaise: paise, dueOn: "2027-02-15", note: "", adjusts: false });
      await from.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
      return (await from.callNew("POST", `/loans/${body.id}/sent`)).body;
    };
    const toHer = await lend(rahul, asha, his, 100000);
    const toHim = await lend(asha, rahul, hers, 40000);
    expect(toHer).toMatchObject({ amountPaise: 100000 });
    await split(asha, his, 20000);
    await gone();
    expect(await home(rahul)).toMatchObject([{ netPaise: 100000 }]);
    expect((await rahul.callNew("GET", `/payments/${toHim.id}`)).body.shares[0].settledAt).not.toBeNull();
    expect((await list(rahul))[0]!.text).toBe("You don't owe them ₹600 any more. They still owe you ₹1,000. It stays on your list");
    expect(await t.db.$count(loanRequests)).toBe(0);
  });

  test("whatever there is between many, everyone keeps what they get, and nothing else moves", async () => {
    let seed = 7;
    const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let round = 0; round < 6; round++) {
      await t.reset();
      const names = ["Asha", "Rahul", "Priya", "Meera"];
      const all = await Promise.all(names.map((name, i) => t.signUp(`+91987654321${i}`, name)));
      [asha, , priya] = all as [Client, Client, Client, Client];
      const trip = await group(all[0]!, ...all.slice(1));
      for (let i = 0; i < 14; i++) {
        const [from, to] = [random(4), random(4)];
        if (from === to) continue;
        const friend = await addFriend(all[from]!, names[to]!, `+91987654321${to}`);
        const bill = await split(all[from]!, friend, 100 + random(50000), { groupId: random(2) ? trip.id : null, paidAt: new Date(Date.UTC(2026, 11, 1 + random(27))).toISOString() });
        if (!random(3)) await paid(all[random(2) ? from : to]!, bill);
      }
      const look = async () => Promise.all(all.slice(1).map(async (who) => new Map((await home(who)).map((one) => [one.name, one.netPaise]))));
      const before = await look();
      // What the one who gets the money has marked as paid counts after 7 days in any case.
      const open = new Map<string, number>();
      for (const [i, who] of all.slice(1).entries()) {
        const friend = (await home(who)).find((one) => one.name === "Asha");
        const items = friend ? (await who.callNew("GET", `/balances/${friend.key}`)).body.items : [];
        open.set(names[i + 1]!, items.reduce((sum: number, one: any) => sum + (one.settledAt || (one.claim && one.claim.until) ? 0 : one.direction === "owed" ? one.amountPaise : -one.amountPaise), 0));
      }
      const claims = await Promise.all(all.slice(1).map(async (who) => (await home(who)).filter((one) => one.name !== "Asha").length));
      await remove(asha);
      later(7 * DAY);
      await all[3]!.call("GET", "/me");
      expect((await row(asha)).deletedAt).not.toBeNull();
      const after = await look();
      for (const [i, mine] of after.entries()) {
        expect(mine.get("Asha") ?? 0).toBe(Math.max(0, open.get(names[i + 1]!)!));
        expect([...mine.keys()].filter((name) => name !== "Asha")).toHaveLength(claims[i]!);
      }
      // Between two others it is the same from both sides.
      for (const a of [1, 2, 3]) for (const b of [1, 2, 3]) if (a !== b) expect(after[a - 1]!.get(names[b]!) ?? 0).toBe(0 - (after[b - 1]!.get(names[a]!) ?? 0));
      expect(before).toHaveLength(3);
    }
  }, 60_000);
});

describe("groups", () => {
  test("go to whoever has been in them the longest, with all of their bills", async () => {
    const { his } = await both();
    const trip = await group(asha, rahul, priya);
    const bill = await split(asha, his, 24000, { groupId: trip.id });
    await paid(asha, bill);
    await paid(rahul, bill);
    const spent = (await priya.callNew("GET", `/groups/${trip.id}/spending`)).body;
    await remove(asha);
    expect((await rahul.callNew("GET", `/groups/${trip.id}`)).body).toMatchObject({ mine: true, spentPaise: 96000, members: [{ isMe: true }, { name: "Priya" }], payments: [{ payer: { name: "Asha from work" } }] });
    expect((await list(rahul)).find((one) => one.title.startsWith("Goa"))).toMatchObject({ title: "Goa trip is yours now", text: "Asha from work deleted their account, so you look after the group" });
    expect((await priya.callNew("GET", `/groups/${trip.id}`)).body).toMatchObject({ mine: false, payments: [{ payer: { name: "Deleted account" } }] });
    const after = (await priya.callNew("GET", `/groups/${trip.id}/spending`)).body;
    expect(after.bills.map(({ parts }: any) => parts.map((part: any) => part.paise))).toEqual(spent.bills.map(({ parts }: any) => parts.map((part: any) => part.paise)));
    expect((await rahul.callNew("PATCH", `/groups/${trip.id}`, { name: "Goa 2027" })).status).toBe(200);
  });

  test("one without anyone else goes too", async () => {
    const trip = await group(asha);
    await remove(asha);
    expect((await rahul.callNew("GET", `/invites/${trip.code}`)).status).toBe(404);
  });

  test("a repayment in a group that waits holds for 7 days at most, and then counts for nothing", async () => {
    const trip = await group(asha, rahul, priya);
    const friend = await addFriend(asha, "Rahul", numbers.rahul);
    const bill = await split(asha, friend, 24000, { groupId: trip.id });
    for (const one of [asha, rahul, priya]) await one.callNew("POST", `/groups/${trip.id}/settlement`, { action: "vote", yes: true });
    const { plan } = (await rahul.callNew("GET", `/groups/${trip.id}`)).body;
    expect((await rahul.callNew("POST", `/groups/${trip.id}/settlement`, { action: "paid", to: asha.me.id, paise: 24000, version: plan.version })).status).toBe(200);
    expect((await remove(asha)).body.deletesAt).not.toBeNull();
    later(7 * DAY);
    await rahul.call("GET", "/me");
    expect((await row(asha)).deletedAt).not.toBeNull();
    expect(await t.db.$count(groupTransfers)).toBe(0);
    expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body.shares[0]).toMatchObject({ settledBy: "Deleted account" });
  });

  test("monthly bills stop for her, and ask the friend to check the shares", async () => {
    const { his, hers } = await both();
    const mine = await split(asha, his, 24000, { paidAt: t.clock.now.toISOString() });
    const theirs = await split(rahul, hers, 5000, { paidAt: t.clock.now.toISOString() });
    for (const [who, bill] of [[asha, mine], [rahul, theirs]] as const) expect((await who.callNew("POST", `/payments/${bill.id}/monthly`, { yes: true })).status).toBe(200);
    await settled(asha, mine);
    await settled(rahul, theirs);
    await remove(asha);
    later(7 * DAY);
    await rahul.call("GET", "/me");
    expect(await t.db.$count(monthlySplits)).toBe(1);
    later(33 * DAY);
    expect((await rahul.callNew("GET", "/balances")).status).toBe(200);
    expect((await rahul.callNew("GET", `/payments/${theirs.id}`)).body.monthly).toMatchObject({ missing: [hers.id] });
  });
});

describe("pictures and bills", () => {
  const lines = [{ text: "Paid to", x: 0.1, y: 0.1, width: 0.2, height: 0.05 }, { text: "Pizza Hut", x: 0.1, y: 0.2, width: 0.2, height: 0.05 }];
  const reading = { ...makeSeen(lines, parsePayment(lines)), checked: true, reader: "mlkit", phone: "Pixel 11", app: "0.1.0", timeZone: "Asia/Kolkata" };

  test("payment pictures and what was read in them stay to learn from, and nobody sees them", async () => {
    const picture = await Bun.file(new URL("../../mobile/assets/images/icon.png", import.meta.url)).bytes();
    const { his } = await both();
    const bill = await split(asha, his, 24000, { reading });
    await asha.call("PUT", `/payments/${bill.id}/image`, picture);
    const alone = await split(asha, await addFriend(asha, "Uncle"), 3000, { reading, upiRef: "123456789012" });
    await paid(asha, bill);
    await paid(rahul, bill);
    await remove(asha);
    expect(t.storage.kept.size).toBe(1);
    expect(await t.db.$count(readings)).toBe(2);
    expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body).toMatchObject({ image: null, imageKept: false });
    expect((await rahul.callNew("GET", `/payments/${alone.id}`)).status).toBe(404);
    expect((await t.db.select().from(payments).where(eq(payments.id, alone.id)))[0]).toMatchObject({ upiRef: null, note: "Dinner" });
    expect((await t.db.select({ name: people.name, phone: people.phone, email: people.email }).from(people).where(eq(people.ownerId, asha.me.id))).sort((a, b) => a.name.localeCompare(b.name))).toEqual([{ name: "A friend", phone: null, email: null }, { name: "Rahul K", phone: null, email: null }]);
  });

  test("a bill that nobody else has a part in, and that has no picture, goes", async () => {
    await addFriend(asha, "Aunt", "+919876543219");
    await split(asha, await addFriend(asha, "Uncle"), 3000);
    await remove(asha);
    for (const table of [payments, shares, people]) expect(await t.db.$count(table)).toBe(0);
  });

  test("links, requests and everything else of hers stop working", async () => {
    await asha.call("POST", "/people/by-username", { username: "nobody" });
    await rahul.call("PUT", "/me/username", { username: "rahul" });
    await asha.call("POST", "/people/by-username", { username: "rahul" });
    const bill = await split(asha, await addFriend(asha, "Uncle"), 3000);
    const { code } = (await asha.call("POST", "/pay-links", { shareIds: [bill.shares[0].id] })).body;
    expect((await rahul.call("GET", `/pay-links/${code}`)).status).toBe(200);
    expect(await t.db.$count(friendRequests)).toBe(1);
    await remove(asha);
    expect((await rahul.call("GET", `/pay-links/${code}`)).status).toBe(404);
    for (const table of [friendRequests, payLinks, repayments]) expect(await t.db.$count(table)).toBe(0);
    expect((await list(rahul)).some((one) => one.title.includes("Asha"))).toBe(false);
  });
});

test("when Clerk does not delete it, the account is gone all the same, and Clerk is asked again later", async () => {
  t.clerk.state.keeps = true;
  expect((await remove(asha)).status).toBe(200);
  expect((await row(asha)).deletedAt).not.toBeNull();
  const look = async () => {
    later(11 * 60_000);
    await rahul.call("GET", "/me");
    return (await row(asha)).clerkId;
  };
  expect(await look()).not.toBeNull();
  expect((await asha.call("GET", "/me")).status).toBe(401);
  t.clerk.state.keeps = false;
  expect(await look()).toBeNull();
  expect(t.clerk.removed).toHaveLength(1);
});
