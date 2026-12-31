import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { makeSeen, parsePayment, type NewPaymentInput, type Person, type Reading, type TextLine } from "@slashit/core";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client, priya: Client;
let friend: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul"), t.signUp("+919876543212", "Priya")]);
  friend = await addFriend(asha, "Rahul", "+919876543211");
});
afterAll(() => t.close());

/** A picture with these words in it. */
const picture = (...texts: string[]): Reading => {
  const lines: TextLine[] = texts.map((text, i) => ({ text, x: 0.1, y: 0.1 * (i + 1), width: 0.5, height: 0.04 }));
  return { ...makeSeen(lines, parsePayment(lines, t.clock.now)), checked: false, reader: "mlkit", phone: null, app: "0.1.1", timeZone: "Asia/Kolkata" };
};
const receipt = picture("To Pizza Hut", "₹960", "28 Dec 2026, 9:14 pm", "Completed");
const add = (who: Client, extra: Partial<NewPaymentInput> = {}, to = friend) => who.callNew("POST", "/payments", payment([[to, 48000]], { sure: false, ...extra }));
const ask = async (who: Client, extra: object = {}) => {
  const { id, amountPaise, payee, note, paidAt } = payment([[friend, 48000]]);
  const { status, body } = await who.callNew("POST", "/payments/same", { id, amountPaise, payee, note, paidAt, exact: true, upiRef: null, ...extra });
  expect(status).toBe(200);
  return body.same;
};
const count = async () => (await asha.callNew("GET", "/activity")).body.length;

describe("saving the same payment twice", () => {
  test("asks when it looks the same, and saves it when it is another one", async () => {
    const first = (await add(asha, { reading: receipt })).body;
    const again = await add(asha, { reading: receipt, note: null });
    expect(again).toMatchObject({ status: 409, body: { error: "maybe_same", paymentId: first.id, same: { paymentId: first.id, certain: false, title: "Dinner", amountPaise: 96000, by: null } } });
    expect(await count()).toBe(1);
    expect((await add(asha, { reading: receipt, sure: true })).status).toBe(200);
    expect(await count()).toBe(2);
  });

  test("an app that cannot ask saves as before", async () => {
    await add(asha, { reading: receipt });
    expect((await add(asha, { reading: receipt, sure: undefined })).status).toBe(200);
  });

  test("trying again after a lost answer is no second payment, and asks nothing", async () => {
    const one = payment([[friend, 48000]], { reading: receipt, sure: false });
    for (let i = 0; i < 2; i++) expect(await asha.callNew("POST", "/payments", one)).toMatchObject({ status: 200, body: { id: one.id } });
    expect(await count()).toBe(1);
  });

  test("the same UPI reference cannot be saved twice, however sure someone is", async () => {
    const first = (await add(asha, { upiRef: "451234567890" })).body;
    for (const sure of [false, true]) expect(await add(asha, { upiRef: "451234567890", amountPaise: 50000, sure })).toMatchObject({ status: 409, body: { error: "duplicate", paymentId: first.id } });
  });

  test("two at the same moment do not slip past each other", async () => {
    const both = await Promise.all([add(asha, { reading: receipt }), add(asha, { reading: receipt })]);
    expect(both.map((reply) => reply.status).sort()).toEqual([200, 409]);
  });

  test("nothing is left behind by one that was not saved", async () => {
    await add(asha, { reading: receipt });
    await add(asha, { reading: receipt });
    expect((await rahul.callNew("GET", "/notices")).body.list).toHaveLength(1);
    expect((await asha.callNew("GET", "/balances")).body.friends[0].netPaise).toBe(48000);
  });
});

describe("asking before it is saved", () => {
  test("knows the same picture again, also when nothing could be read in it", async () => {
    const bill = picture("Sharma Dhaba", "Dal 2", "Roti 8", "Thank you");
    const first = (await add(asha, { reading: bill, paidAt: "2026-12-20T10:00:00Z" })).body;
    expect(await ask(asha, { amountPaise: null, exact: false, lines: bill.lines })).toMatchObject({ paymentId: first.id, certain: false });
    expect(await ask(asha, { amountPaise: null, exact: false, lines: picture("Verma Dhaba", "Dal 2", "Roti 8", "Thank you").lines })).toBeNull();
    expect(await ask(asha, { amountPaise: null, exact: false, lines: [] })).toBeNull();
  });

  test("names the one that is closest in time", async () => {
    const [lunch, dinner] = [(await add(asha, { paidAt: "2026-12-28T09:00:00Z", note: "Lunch" })).body, (await add(asha, { sure: true })).body];
    expect(await ask(asha)).toMatchObject({ paymentId: dinner.id });
    expect(await ask(asha, { paidAt: "2026-12-28T08:30:00Z" })).toMatchObject({ paymentId: lunch.id });
  });

  test("is not about the payment itself, when it is changed", async () => {
    const first = (await add(asha, { reading: receipt })).body;
    expect(await ask(asha, { id: first.id })).toBeNull();
    expect(await ask(asha)).toMatchObject({ paymentId: first.id });
  });

  test("says when a friend has added the same payment, but only to those who can see it", async () => {
    const first = (await add(asha, { upiRef: "451234567890" })).body;
    const same = { paymentId: first.id, certain: true, by: "Asha", amountPaise: 96000 };
    expect(await ask(rahul, { upiRef: "451234567890" })).toMatchObject(same);
    expect(await ask(priya, { upiRef: "451234567890" })).toBeNull();
    // Two friends can pay the same amount in the same minute.
    expect(await ask(rahul)).toBeNull();
    const ashaOfRahul = await addFriend(rahul, "Asha", "+919876543210");
    expect(await add(rahul, { upiRef: "451234567890" }, ashaOfRahul)).toMatchObject({ status: 409, body: { error: "maybe_same", same } });
    expect((await add(rahul, { upiRef: "451234567890", sure: true }, ashaOfRahul)).status).toBe(200);
  });

  test("also everyone in the group of the payment", async () => {
    const group = (await asha.call("POST", "/groups", { name: "Flat 12" })).body;
    await priya.call("POST", `/invites/${group.code}/join`);
    await rahul.call("POST", `/invites/${group.code}/join`);
    const first = (await add(asha, { upiRef: "451234567890", groupId: group.id })).body;
    expect(await ask(priya, { upiRef: "451234567890" })).toMatchObject({ paymentId: first.id, by: "Asha" });
  });
});
