import { afterAll, beforeEach, expect, test } from "bun:test";
import { makeSeen, parsePayment, type Reading } from "@slashit/core";
import { readings } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul K")]);
});
afterAll(() => t.close());

// The reader took the ₹ sign for a 7, and Asha put it right.
const lines = ["To Pizza Hut", "7960", "28 Dec 2026, 9:14 pm"].map((text, i) => ({ text, x: 0.1, y: i / 10, width: 0.4, height: i === 1 ? 0.06 : 0.02 }));
const reading: Reading = { ...makeSeen(lines, parsePayment(lines)), checked: true, reader: "mlkit", phone: "Pixel 11", app: "0.1.0", timeZone: "Asia/Kolkata" };
const picture = await new Bun.Image(Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")).resize(40, 60).png().bytes();
const rows = () => t.db.select().from(readings);
const split = async (extra: object = { reading }) => {
  const made = payment([[await addFriend(asha, "Rahul", "+919876543211"), 48000]], extra);
  expect((await asha.call("POST", "/payments", made)).status).toBe(200);
  return made;
};

test("what the phone read is kept beside what was saved", async () => {
  const made = await split();
  const saved = { amountPaise: 96000, payee: "Pizza Hut", paidAt: "2026-12-28T15:44:00Z", upiRef: null, sourceApp: null };
  expect(await rows()).toEqual([{ ...reading, paymentId: made.id, saved, createdAt: expect.any(Date) }]);
  expect(reading.found.amountPaise).toBeNull();

  // Sending it again after a lost answer, or changing the payment later, leaves it alone.
  await asha.call("POST", "/payments", { ...made, reading: { ...reading, checked: false } });
  const { id, reading: _, ...fields } = made as typeof made & { reading: Reading };
  expect((await asha.call("PUT", `/payments/${id}`, { ...fields, amountPaise: 99000 })).status).toBe(200);
  expect(await rows()).toMatchObject([{ checked: true, saved }]);
});

test("nobody gets it from the server, not even the payer", async () => {
  const made = await split();
  for (const one of [asha, rahul]) expect(Object.keys((await one.call("GET", `/payments/${made.id}`)).body)).not.toContain("reading");
});

test("a payment typed in by hand, or with something wrong in what was read, is saved without it", async () => {
  await split({});
  await split({ reading: { ...reading, lines: "none" } });
  expect(await rows()).toEqual([]);
});

test("it goes with the picture, and with the payment", async () => {
  const made = await split();
  const image = `/payments/${made.id}/image`;
  // A phone that is not sure the picture arrived sends it twice.
  for (let i = 0; i < 2; i++) expect((await asha.call("PUT", image, picture)).status).toBe(200);
  expect(await rows()).toHaveLength(1);
  expect((await rahul.call("DELETE", image)).status).toBe(404);
  expect(await rows()).toHaveLength(1);
  expect((await asha.call("DELETE", image)).status).toBe(200);
  expect(await rows()).toEqual([]);

  const other = await split();
  expect(await rows()).toHaveLength(1);
  expect((await asha.call("DELETE", `/payments/${other.id}`)).status).toBe(204);
  expect(await rows()).toEqual([]);
});
