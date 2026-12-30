import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { users } from "../src/schema";
import { addFriend, mail, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha", "asha@bank"), t.signUp("+919876543211", "Rahul K", "rahul@bank")]);
});
afterAll(() => t.close());

const save = async (client: Client, input: ReturnType<typeof payment>) => (await client.call("POST", "/payments", input)).body;
const balances = async (client: Client) => (await client.call("GET", "/balances")).body;

describe("activity for the home screen", () => {
  test("shows my own part, and who is on the other side, for both people", async () => {
    const toRahul = await addFriend(asha, "Rahul", "9876543211");
    const priya = await addFriend(asha, "Priya");
    const dinner = await save(asha, payment([[toRahul, 32000], [priya, 30000]]));
    await asha.call("POST", `/shares/${dinner.shares[1].id}/settled`, { settled: true });
    const mine = (await asha.call("GET", "/activity")).body;
    expect(mine).toMatchObject([{ paymentId: dinner.id, title: "Dinner", kind: "given", totalPaise: 96000, minePaise: 34000 }]);
    expect(mine[0].friends).toHaveLength(2);
    expect(mine[0].friends).toContainEqual({ key: `p_${toRahul.id}`, name: "Rahul", amountPaise: 32000, settled: false, claimed: false, cutPaise: 0 });
    expect(mine[0].friends).toContainEqual({ key: `p_${priya.id}`, name: "Priya", amountPaise: 30000, settled: true, claimed: false, cutPaise: 0 });
    const his = (await rahul.call("GET", "/activity")).body;
    expect(his).toMatchObject([{ kind: "taken", totalPaise: 96000, minePaise: 32000 }]);
    // Rahul sees who paid, and nothing about Priya.
    expect(his[0].friends).toEqual([{ key: `u_${asha.me.id}`, name: "Asha", amountPaise: 32000, settled: false, claimed: false, cutPaise: 0 }]);
  });

  test("newest first, and nothing for a stranger", async () => {
    const toRahul = await addFriend(asha, "Rahul", "9876543211");
    await save(asha, payment([[toRahul, 100]], { note: "Old", paidAt: "2026-10-01T10:00:00Z" }));
    await save(asha, payment([[toRahul, 100]], { note: "New" }));
    expect((await asha.call("GET", "/activity")).body.map((entry: any) => entry.title)).toEqual(["New", "Old"]);
    const stranger = await t.signUp("+919876543212", "Kabir");
    expect((await stranger.call("GET", "/activity")).body).toEqual([]);
  });
});

describe("linking friends to accounts", () => {
  test("a friend who already has an account sees the split at once", async () => {
    const friend = await addFriend(asha, "Rahul", "98765 43211");
    expect(friend).toMatchObject({ name: "Rahul", phone: "+919876543211", email: mail("9876543211"), joined: true });
    await save(asha, payment([[friend, 24000]]));
    expect(await balances(asha)).toMatchObject({ owedPaise: 24000, owePaise: 0, friends: [{ key: `p_${friend.id}`, name: "Rahul", netPaise: 24000, openCount: 1 }] });
    expect(await balances(rahul)).toMatchObject({ owedPaise: 0, owePaise: 24000, friends: [{ key: `u_${asha.me.id}`, name: "Asha", netPaise: -24000 }] });
  });

  test("a friend who signs up later finds it waiting", async () => {
    const friend = await addFriend(asha, "Priya", "9876543212");
    expect(friend.joined).toBe(false);
    await save(asha, payment([[friend, 32000]]));
    const priya = await t.signUp("+919876543212", "Priya");
    expect(await balances(priya)).toMatchObject({ owePaise: 32000, friends: [{ name: "Asha", netPaise: -32000 }] });
    expect((await asha.call("GET", "/people")).body[0].joined).toBe(true);
  });

  test("a name-only friend is linked once the address is added, and not any more once it is another one", async () => {
    const friend = await addFriend(asha, "Rahul");
    await save(asha, payment([[friend, 24000]]));
    expect((await balances(rahul)).friends).toEqual([]);
    const change = (email: string | null) => asha.call("PATCH", `/people/${friend.id}`, { name: "Rahul", email });
    expect((await change(" N9876543211@Example.com ")).body).toMatchObject({ email: mail("9876543211"), joined: true });
    expect((await balances(rahul)).owePaise).toBe(24000);
    expect((await change("someone.else@example.com")).body.joined).toBe(false);
    expect((await balances(rahul)).friends).toEqual([]);
  });

  test("saying that you have someone's number shows you nothing of theirs", async () => {
    const friend = (await asha.call("POST", "/people", { name: "Priya", phone: "9876543212" })).body;
    const { body: dinner } = await asha.call("POST", "/payments", payment([[friend, 32000]]));
    // Rahul claims the number, before and after there is a split for it.
    expect((await rahul.call("PATCH", "/me", { name: "Priya", phone: "9876543212", upiId: "priya@bank" })).body.phone).toBe("+919876543212");
    await asha.call("PUT", `/payments/${dinner.id}`, { ...payment([[friend, 30000]]), id: undefined });
    expect(await balances(rahul)).toEqual({ owedPaise: 0, owePaise: 0, friends: [] });
    expect((await rahul.call("GET", "/activity")).body).toEqual([]);
    expect((await rahul.call("GET", "/notices")).body.list).toEqual([]);
    expect((await rahul.call("GET", `/payments/${dinner.id}`)).status).toBe(404);
    expect((await rahul.call("POST", `/shares/${dinner.shares[0].id}/settled`, { settled: true })).status).toBe(404);
    expect((await asha.call("GET", "/people")).body).toMatchObject([{ name: "Priya", joined: false }]);
  });

  test("people without a number are not taken for each other", async () => {
    // Accounts from before the number was needed.
    await t.db.update(users).set({ phone: null });
    const [sam, zed] = [await addFriend(asha, "Sam"), await addFriend(asha, "Zed")];
    expect(sam.id).not.toBe(zed.id);
    const { body } = await asha.call("POST", "/payments", payment([[sam, 24000], [zed, 12000]]));
    expect(body.shares.map((share: any) => [share.name, share.isMe, share.joined])).toEqual([["Sam", false, false], ["Zed", false, false]]);
    expect((await balances(asha)).friends).toHaveLength(2);
    expect((await balances(rahul)).friends).toEqual([]);
  });

  test("the same address or number is one friend, and keeps the first name", async () => {
    const first = await addFriend(asha, "Rahul", "9876543211");
    expect(await addFriend(asha, "Rahul Office", "+91 98765 43211")).toEqual(first);
    const other = await addFriend(asha, "Priya", "9876543212");
    const change = async (fields: object) => (await asha.call("PATCH", `/people/${other.id}`, { name: "Priya", ...fields })).body;
    expect(await change({ phone: "9876543211" })).toMatchObject({ error: "number_in_use", message: "Rahul already has that number" });
    expect(await change({ email: mail("9876543211") })).toMatchObject({ error: "email_in_use", message: "Rahul already has that email address" });
  });

  test("adding a friend again fills in what was missing", async () => {
    const { body: first } = await asha.call("POST", "/people", { name: "Rahul", phone: "9876543211" });
    expect(first.joined).toBe(false);
    expect(await addFriend(asha, "R", "9876543211")).toEqual({ ...first, userId: rahul.me.id, email: mail("9876543211"), joined: true });
  });

  test("adding someone twice at once makes one friend", async () => {
    const added = await Promise.all([1, 2, 3].map(() => addFriend(asha, "Rahul", "9876543211")));
    expect(new Set(added.map((friend) => friend.id)).size).toBe(1);
  });

  test("yourself is refused", async () => {
    const add = async (fields: object) => (await asha.call("POST", "/people", { name: "Me", ...fields })).body.error;
    expect(await add({ phone: "9876543210" })).toBe("own_number");
    expect(await add({ email: mail("9876543210") })).toBe("own_email");
    expect(await add({ userId: asha.me.id })).toBe("own_account");
  });
});

describe("balances", () => {
  test("debts in both directions become one figure, under one friend", async () => {
    const toAsha = await addFriend(rahul, "Asha R", "9876543210");
    const toRahul = await addFriend(asha, "Rahul", "9876543211");
    await save(asha, payment([[toRahul, 64000]]));
    await save(rahul, payment([[toAsha, 20000]], { note: "Cab" }));
    expect(await balances(asha)).toMatchObject({ owedPaise: 44000, owePaise: 0, friends: [{ name: "Rahul", netPaise: 44000, openCount: 2 }] });
    expect(await balances(rahul)).toMatchObject({ owedPaise: 0, owePaise: 44000, friends: [{ name: "Asha R", netPaise: -44000, openCount: 2 }] });
  });

  test("a link opened before adding the friend still works", async () => {
    await save(asha, payment([[await addFriend(asha, "Rahul", "9876543211"), 24000]]));
    const key = `u_${asha.me.id}`;
    expect((await rahul.call("GET", `/balances/${key}`)).body).toMatchObject({ key, netPaise: -24000, upiId: "asha@bank" });
    const added = await addFriend(rahul, "Asha", "9876543210");
    expect((await rahul.call("GET", `/balances/${key}`)).body).toMatchObject({ key: `p_${added.id}`, netPaise: -24000 });
  });

  test("a friend's UPI ID is shown only to someone who owes them", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    await save(asha, payment([[friend, 24000]]));
    expect((await asha.call("GET", `/balances/p_${friend.id}`)).body.upiId).toBeNull();
  });

  test("either side can mark a share as paid, and undo it", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const { shares } = await save(asha, payment([[friend, 24000]]));
    const paid = await rahul.call("POST", `/shares/${shares[0].id}/settled`, { settled: true });
    expect(paid.body.shares[0]).toMatchObject({ settledBy: "you", isMe: true });
    expect((await asha.call("GET", `/balances/p_${friend.id}`)).body).toMatchObject({ netPaise: 0, items: [{ settledBy: "Rahul K" }] });
    await asha.call("POST", `/shares/${shares[0].id}/settled`, { settled: false });
    expect((await balances(rahul)).owePaise).toBe(24000);
  });

  test("marking everything as paid clears both directions with that friend only", async () => {
    const r = await addFriend(asha, "Rahul", "9876543211");
    const p = await addFriend(asha, "Priya", "9876543212");
    await save(asha, payment([[r, 24000], [p, 24000]]));
    await save(rahul, payment([[await addFriend(rahul, "Asha", "9876543210"), 5000]]));
    expect((await asha.call("POST", `/balances/p_${r.id}/settle`)).body.netPaise).toBe(0);
    expect(await balances(asha)).toMatchObject({ owedPaise: 24000, owePaise: 0 });
    expect(await balances(rahul)).toMatchObject({ owedPaise: 0, owePaise: 0 });
  });
});

describe("payments", () => {
  test("the payer's own part is what is left", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const saved = await save(asha, payment([[friend, 24000]], { upiRef: "451234567890", sourceApp: "gpay" }));
    expect(saved).toMatchObject({ title: "Dinner", payerPaise: 72000, upiRef: "451234567890", sourceApp: "gpay", paidAt: "2026-12-28T15:44:00.000Z", payer: { isMe: true } });
  });

  test("saving again after a lost connection does not add it twice", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const input = payment([[friend, 24000]], { upiRef: "451234567890" });
    const replies = await Promise.all([1, 2, 3].map(() => asha.call("POST", "/payments", input)));
    expect(replies.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await balances(asha)).owedPaise).toBe(24000);
  });

  test("the same UPI reference twice points to the first payment", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const first = payment([[friend, 24000]], { upiRef: "451234567890" });
    await save(asha, first);
    expect(await asha.call("POST", "/payments", payment([[friend, 1000]], { upiRef: "451234567890" }))).toMatchObject({ status: 409, body: { error: "duplicate", paymentId: first.id } });
    expect((await asha.call("GET", "/payments/by-ref/451234567890")).body).toEqual({ paymentId: first.id });
    expect((await rahul.call("GET", "/payments/by-ref/451234567890")).body).toEqual({ paymentId: null });
    const other = payment([[friend, 1000]]);
    await save(asha, other);
    const { id, ...fields } = other;
    expect((await asha.call("PUT", `/payments/${id}`, { ...fields, upiRef: "451234567890" })).body.paymentId).toBe(first.id);
  });

  test("editing keeps a paid share paid only if its amount is the same", async () => {
    const r = await addFriend(asha, "Rahul", "9876543211");
    const p = await addFriend(asha, "Priya");
    const s = await addFriend(asha, "Sam");
    const { id, ...fields } = payment([[r, 24000], [p, 24000]]);
    const saved = await save(asha, { id, ...fields });
    for (const share of saved.shares) await asha.call("POST", `/shares/${share.id}/settled`, { settled: true });
    const edited = await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: s.id, amountPaise: 100 }, { personId: r.id, amountPaise: 24000 }, { personId: p.id, amountPaise: 30000 }] });
    expect(edited.body.shares.map((x: any) => [x.name, x.amountPaise, x.settledAt !== null])).toEqual([["Sam", 100, false], ["Rahul", 24000, true], ["Priya", 30000, false]]);
    const removed = await asha.call("PUT", `/payments/${id}`, { ...fields, shares: [{ personId: r.id, amountPaise: 24000 }] });
    expect(removed.body.shares).toHaveLength(1);
  });

  test("impossible splits are refused", async () => {
    const f = await addFriend(asha, "Rahul", "9876543211");
    const refused = async (input: unknown) => (await asha.call("POST", "/payments", input)).status;
    expect(await refused(payment([[f, 96001]]))).toBe(400);
    expect(await refused(payment([[f, 100], [f, 100]]))).toBe(400);
    expect(await refused(payment([]))).toBe(400);
    expect(await refused(payment([[f, 0]]))).toBe(400);
    expect(await refused(payment([[f, 10.5]]))).toBe(400);
    expect(await refused(payment([[f, 100]], { upiRef: "123" }))).toBe(400);
    expect(await refused(payment([[f, 100]], { paidAt: "yesterday" }))).toBe(400);
    expect((await asha.call("GET", "/activity")).body).toEqual([]);
  });

  test("deleting removes it for everyone", async () => {
    const friend = await addFriend(asha, "Rahul", "9876543211");
    const { id } = await save(asha, payment([[friend, 24000]]));
    expect((await rahul.call("DELETE", `/payments/${id}`)).status).toBe(404);
    expect((await asha.call("DELETE", `/payments/${id}`)).status).toBe(204);
    expect((await balances(rahul)).friends).toEqual([]);
  });
});

describe("privacy", () => {
  test("a friend in the split sees names and amounts, but no numbers or UPI reference", async () => {
    const r = await addFriend(asha, "Rahul", "9876543211");
    const p = await addFriend(asha, "Priya", "9876543212");
    const { id } = await save(asha, payment([[r, 24000], [p, 24000]], { upiRef: "451234567890" }));
    const { status, body } = await rahul.call("GET", `/payments/${id}`);
    expect(status).toBe(200);
    expect(body.shares.map((s: any) => [s.name, s.isMe])).toEqual([["Rahul", true], ["Priya", false]]);
    expect(body.payer).toEqual({ name: "Asha", upiId: "asha@bank", isMe: false, key: `u_${asha.me.id}` });
    const text = JSON.stringify(body);
    for (const secret of ["9876543212", "451234567890", p.id]) expect(text).not.toContain(secret);
  });

  test("a friend cannot change the payment or someone else's share", async () => {
    const r = await addFriend(asha, "Rahul", "9876543211");
    const p = await addFriend(asha, "Priya", "9876543212");
    const { id, ...fields } = payment([[r, 24000], [p, 24000]]);
    const saved = await save(asha, { id, ...fields });
    expect((await rahul.call("PUT", `/payments/${id}`, fields)).status).toBe(404);
    expect((await rahul.call("POST", `/shares/${saved.shares[1].id}/settled`, { settled: true })).status).toBe(404);
  });

  test("a stranger gets the same answer as for something that does not exist", async () => {
    const r = await addFriend(asha, "Rahul", "9876543211");
    const { id, ...fields } = payment([[r, 24000]]);
    const saved = await save(asha, { id, ...fields });
    const stranger = await t.signUp("+919876543219", "Zed");
    const missing = { status: 404, body: { error: "not_found", message: "Not found" } };
    const tries: [string, string, unknown?][] = [
      ["GET", `/payments/${id}`], ["PUT", `/payments/${id}`, fields], ["DELETE", `/payments/${id}`], ["POST", `/shares/${saved.shares[0].id}/settled`, { settled: true }],
      ["GET", `/balances/p_${r.id}`], ["GET", `/balances/u_${asha.me.id}`], ["POST", `/balances/p_${r.id}/settle`], ["PATCH", `/people/${r.id}`, { name: "x" }],
    ];
    for (const [method, path, body] of tries) expect([method, path, await stranger.call(method, path, body)]).toEqual([method, path, missing]);
    expect((await stranger.call("POST", "/payments", payment([[r, 100]]))).body.error).toBe("unknown_person");
    expect((await stranger.call("POST", "/payments", { ...payment([[await addFriend(stranger, "A"), 100]]), id })).status).toBe(409);
    expect(await balances(stranger)).toMatchObject({ owedPaise: 0, owePaise: 0, friends: [{ name: "A", lastPaidAt: null }] });
    expect((await balances(asha)).owedPaise).toBe(24000);
  });
});
