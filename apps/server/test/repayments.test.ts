import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { makeSeen, matchRepayment, parsePayment, readRepayment, type Person, type Reading, type RepaymentReceipt } from "@slashit/core";
import { repayments } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
afterAll(() => t.close());
let asha: Client, dev: Client, stranger: Client, friend: Person;
const receipt = { amountPaise: 32000, name: "Asha", received: false, upiId: "asha@bank", upiRef: "123456789012" };
const options = async (who: Client, data: RepaymentReceipt = receipt) => (await who.callNew("POST", "/repayments/check", data)).body;
const proposal = async (who: Client, data: RepaymentReceipt = receipt) => {
  const match = matchRepayment(data, (await options(who, data)).choices)!;
  return { path: `/balances/${match.key}/repay`, body: { ...data, shareIds: match.shareIds } };
};
const create = async (amount = 32000) => (await asha.callNew("POST", "/payments", payment([[friend, amount]]))).body;

beforeEach(async () => {
  await t.reset();
  asha = await t.signUp("+919000000001", "Asha");
  dev = await t.signUp("+919000000002", "Dev");
  stranger = await t.signUp("+919000000003", "Priya");
  friend = await addFriend(asha, "Dev", dev.me.phone!);
});

test("the whole balance after cuts asks for confirmation, with history and no new payment", async () => {
  await create(42000);
  const back = await addFriend(dev, "Asha", asha.me.phone!);
  await dev.callNew("POST", "/payments", payment([[back, 10000]]));
  const { path, body } = await proposal(dev);
  expect(body.shareIds.length).toBe(2);
  expect((await dev.callNew("POST", path, body)).status).toBe(204);
  const key = `/balances/p_${friend.id}`;
  const view = async () => (await asha.callNew("GET", key)).body;
  expect(await view()).toMatchObject({ netPaise: 32000, restPaise: 0, items: [{ claim: { forMe: true } }, { claim: { forMe: true } }] });
  expect(JSON.stringify((await asha.callNew("GET", key + "/history")).body)).toContain('"said"');
  expect((await asha.callNew("POST", key + "/answer", { yes: true })).status).toBe(200);
  expect(await view()).toMatchObject({ netPaise: 0 });
  expect((await dev.callNew("GET", "/activity")).body).toHaveLength(2);
});

test("a receipt for money received needs the sender to confirm, even without the header", async () => {
  await create();
  const received = { ...receipt, name: "Dev", received: true, upiId: "dev@bank" };
  const { path, body } = await proposal(asha, received);
  expect((await asha.call("POST", path, body)).status).toBe(204);
  expect((await dev.callNew("GET", "/balances")).body).toMatchObject({ friends: [{ netPaise: -32000, restPaise: 0 }] });
  expect((await dev.callNew("GET", "/notices")).body.list).toContainEqual(expect.objectContaining({ asks: true, title: "Asha says you paid them ₹320" }));
});

test("wrong person, amount, direction, UPI ID or a changed balance cannot be marked", async () => {
  await create();
  const { path, body } = await proposal(dev);
  expect(await options(stranger)).toEqual({ used: false, choices: [] });
  expect((await stranger.callNew("POST", path, body)).status).toBe(404);
  expect((await t.call("POST", "/repayments/check", receipt)).status).toBe(401);
  for (const change of [{ name: "Ash" }, { amountPaise: 31999 }, { amountPaise: 32001 }, { received: true }, { upiId: "wrong@bank" }, { shareIds: [crypto.randomUUID()] }]) {
    expect((await dev.callNew("POST", path, { ...body, ...change })).status).toBe(409);
  }
  await create(10000);
  expect((await dev.callNew("POST", path, body)).status).toBe(409);
  expect((await dev.callNew("GET", "/balances")).body).toMatchObject({ friends: [{ restPaise: -42000 }] });
  expect((await options(dev)).used).toBe(false);
});

test("a dispute or a claim while the question is open stops the repayment", async () => {
  const dinner = await create();
  const { path, body } = await proposal(dev);
  const share = "/shares/" + dinner.shares[0].id;
  await dev.callNew("POST", share + "/agreed", { yes: false });
  expect((await dev.callNew("POST", path, body)).status).toBe(409);
  await dev.callNew("POST", share + "/agreed", { yes: true });
  await asha.callNew("POST", share + "/settled", { settled: true });
  expect((await dev.callNew("POST", path, body)).status).toBe(409);
  expect(matchRepayment(receipt, (await options(dev)).choices)).toBeNull();
});

test("references cannot be replayed as claims or splits and stay private", async () => {
  await create();
  const { path, body } = await proposal(dev);
  const submit = () => dev.callNew("POST", path, body);
  expect((await Promise.all([submit(), submit()])).map((r) => r.status).sort()).toEqual([204, 409]);
  expect(await options(dev)).toEqual({ used: true, choices: [] });
  expect(await options(stranger)).toEqual({ used: false, choices: [] });
  const back = await addFriend(dev, "Asha", asha.me.phone!);
  const split = payment([[back, 10000]], { upiRef: receipt.upiRef });
  expect((await dev.callNew("POST", "/payments", split)).body.error).toBe("repaid");
  const second = await dev.callNew("POST", "/payments", { ...split, upiRef: "123456789013" });
  expect((await dev.callNew("PUT", "/payments/" + second.body.id, split)).body.error).toBe("repaid");
  expect((await options(dev, { ...receipt, upiRef: "123456789013" })).choices).toEqual([]);
});

test("a receipt that was used is refused before it is asked whether it looks like another payment", async () => {
  await create();
  const { path, body } = await proposal(dev);
  expect((await dev.callNew("POST", path, body)).status).toBe(204);
  const back = await addFriend(dev, "Asha", asha.me.phone!);
  const again = payment([[back, 32000]], { upiRef: receipt.upiRef, sure: false });
  expect((await dev.callNew("POST", "/payments", again)).body.error).toBe("repaid");
  // Both sides have their own receipt of the same transfer, so the other one is not refused for it.
  expect((await options(asha)).used).toBe(false);
});

test("a receipt from a shop is split as before, and only once", async () => {
  await create();
  const lines = ["To SHARMA SWEETS", "₹260", "Completed", "UPI transaction ID", "608811330260", "Google Pay • sharmasweets@paytm"].map((text, i) => ({ text, x: 0.1, y: 0.05 * i, width: 0.7, height: 0.025 }));
  const shop = readRepayment({ lines, found: parsePayment(lines) })!;
  expect(shop).toMatchObject({ amountPaise: 26000, upiRef: "608811330260" });
  const known = await options(dev, shop);
  expect(known.used).toBe(false);
  expect(matchRepayment(shop, known.choices)).toBeNull();
  const back = await addFriend(dev, "Asha", asha.me.phone!);
  const split = () => dev.callNew("POST", "/payments", payment([[back, 13000]], { amountPaise: 26000, payee: "SHARMA SWEETS", note: null, upiRef: shop.upiRef, sure: false }));
  const { status, body } = await split();
  expect(status).toBe(200);
  expect((await split()).body).toMatchObject({ error: "duplicate", paymentId: body.id });
});

describe("the screenshot of a repayment", () => {
  const lines = [{ text: "To Asha", x: 0.1, y: 0.05, width: 0.7, height: 0.025 }, { text: "₹320", x: 0.1, y: 0.1, width: 0.7, height: 0.05 }];
  const reading: Reading = { ...makeSeen(lines, parsePayment(lines)), checked: true, reader: "mlkit", phone: "Pixel 9", app: "0.1.1", timeZone: "Asia/Kolkata" };
  const picture = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
  const address = `/repayments/${receipt.upiRef}/image`;
  const kept = () => [...t.storage.kept.keys()];

  test("is kept to learn from, with what was read in it and what was confirmed", async () => {
    await create();
    const { path, body } = await proposal(dev);
    expect((await dev.callNew("POST", path, { ...body, reading })).status).toBe(204);
    expect((await dev.callNew("PUT", address, picture)).status).toBe(204);
    const [row] = await t.db.select().from(repayments);
    expect(row).toMatchObject({ userId: dev.me.id, reading, saved: { amountPaise: 32000, name: "Asha", received: false } });
    expect(kept()).toEqual([`images/${row!.image}`]);
    // Sent again after a lost answer, it takes the place of the first one.
    expect((await dev.callNew("PUT", address, picture)).status).toBe(204);
    expect(kept()).toHaveLength(1);
    // Friends never get to it.
    for (const about of ["/activity", "/balances", `/balances/p_${friend.id}`, `/balances/p_${friend.id}/history`, "/notices"]) expect(JSON.stringify((await asha.callNew("GET", about)).body)).not.toContain("files.test/images");
  });

  test("is taken only from the one who used it", async () => {
    await create();
    expect((await dev.callNew("PUT", address, picture)).status).toBe(404);
    const { path, body } = await proposal(dev);
    expect((await dev.callNew("POST", path, body)).status).toBe(204);
    expect((await stranger.callNew("PUT", address, picture)).status).toBe(404);
    expect((await asha.callNew("PUT", address, picture)).status).toBe(404);
    expect((await t.call("PUT", address, picture)).status).toBe(401);
    expect(kept()).toEqual([]);
  });

  test("never holds up the repayment", async () => {
    await create();
    const { path, body } = await proposal(dev);
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    expect((await dev.callNew("POST", path, { ...body, reading: { lines: "wrong" } })).status).toBe(204);
    t.storage.state.down = true;
    expect((await dev.callNew("PUT", address, picture)).body.error).toBe("server_error");
    t.storage.state.down = false;
    quiet.mockRestore();
    expect((await dev.callNew("PUT", address, picture)).status).toBe(204);
    expect(await t.db.select({ reading: repayments.reading }).from(repayments)).toEqual([{ reading: null }]);
    expect((await dev.callNew("GET", "/balances")).body).toMatchObject({ friends: [{ netPaise: -32000, restPaise: 0 }] });
  });
});
