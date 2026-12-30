import { expect, spyOn, test } from "bun:test";
import { makeSeen, newPaymentSchema, parsePayment, readingSchema, type TextLine } from "./index";

const about = { checked: true, reader: "mlkit", phone: "Pixel 11", app: "0.1.0", timeZone: "Asia/Kolkata" } as const;
const payment = { id: crypto.randomUUID(), amountPaise: 96000, payee: "Pizza Hut", note: null, paidAt: "2026-12-28T15:44:00Z", shares: [{ personId: crypto.randomUUID(), amountPaise: 48000 }] };
const line = (text: string, i = 0): TextLine => ({ text, x: 0.123456789, y: i / 500, width: 0.5, height: 0.02 });

test("what was read is kept as it was, with positions good enough for a picture", () => {
  const lines = [line("To Pizza Hut"), line("7960", 1)];
  const seen = makeSeen(lines, parsePayment(lines));
  expect(seen.lines).toEqual([{ ...lines[0]!, x: 0.1235 }, { ...lines[1]!, x: 0.1235 }]);
  expect(newPaymentSchema.parse({ ...payment, reading: { ...seen, ...about } }).reading).toEqual({ ...seen, ...about });
});

test("the longest bill, in any script, still fits in one request", () => {
  const lines = Array.from({ length: 1000 }, (_, i) => line("पनीर टिक्का ₹२८० ".repeat(40), i));
  const reading = { ...makeSeen(lines, { ...parsePayment(lines), payee: "अ".repeat(900) }), ...about };
  expect(readingSchema.safeParse(reading).success).toBe(true);
  expect(new TextEncoder().encode(JSON.stringify({ ...payment, reading })).length).toBeLessThan(256 * 1024);
});

test("something wrong with it does not stop the payment, and the log says what", () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  for (const reading of [null, { ...makeSeen([], parsePayment([])), ...about, reader: "eyes" }]) {
    const { success, data } = newPaymentSchema.safeParse({ ...payment, reading });
    expect([success, data?.reading, data?.amountPaise]).toEqual([true, undefined, 96000]);
  }
  expect(log.mock.calls.map(([, part]) => part)).toEqual(["all of it", "reader"]);
  log.mockRestore();
});
