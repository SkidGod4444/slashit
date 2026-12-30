import { describe, expect, test } from "bun:test";
import { canBeGiven, formatRupees, normalizePhone, parseRupees, splitCustom, splitEarlier, splitEqually, splitUnchecked } from "./index";

test("rupees are shown with Indian grouping", () => {
  expect(formatRupees(124000)).toBe("₹1,240");
  expect(formatRupees(12345600)).toBe("₹1,23,456");
  expect(formatRupees(24050)).toBe("₹240.50");
  expect(formatRupees(-30000)).toBe("-₹300");
  expect(formatRupees(0)).toBe("₹0");
});

test("typed amounts are read exactly or refused", () => {
  const cases: [string, number | null][] = [
    ["960", 96000], ["₹960", 96000], ["Rs. 1,240.5", 124050], ["₹ 1,23,456.78", 12345678], ["0.10", 10], ["19.99", 1999],
    ["", null], ["0", null], ["-5", null], ["9.999", null], ["12abc", null], ["1.2.3", null], ["99999999999", null],
  ];
  for (const [text, paise] of cases) expect([text, parseRupees(text)]).toEqual([text, paise]);
});

test("one person's number is the same however it is written", () => {
  for (const text of ["9876543210", "09876543210", "+91 98765 43210", "0091 98765-43210", "919876543210", "+91 098765 43210"])
    expect([text, normalizePhone(text)]).toEqual([text, "+919876543210"]);
  expect(normalizePhone("+1 (415) 555-0100")).toBe("+14155550100");
  for (const text of ["", "12345", "1234567890", "98765432101", "+91 12345 67890", "hello"]) expect([text, normalizePhone(text)]).toEqual([text, null]);
});

test("only a payment that was read for certain is split without a check", () => {
  expect(splitUnchecked({ amountPaise: 96000, status: "success" }, 3)).toEqual({ payerPaise: 24000, friendPaise: [24000, 24000, 24000] });
  expect(splitUnchecked({ amountPaise: 96000, status: null }, 1)).toEqual({ payerPaise: 48000, friendPaise: [48000] });
  for (const status of ["failed", "pending", "received"] as const) expect([status, splitUnchecked({ amountPaise: 96000, status }, 3)]).toEqual([status, null]);
  expect(splitUnchecked({ amountPaise: null, status: "success" }, 3)).toBeNull();
  expect(splitUnchecked({ amountPaise: 96000, status: "success" }, 0)).toBeNull();
  // Money given is all for the friend.
  expect(splitUnchecked({ amountPaise: 96000, status: null }, 1, false)).toEqual({ payerPaise: 0, friendPaise: [96000] });
  // Two paise between three people would leave someone with nothing to pay.
  expect(splitUnchecked({ amountPaise: 2, status: "success" }, 2)).toBeNull();
});

test("money can be given to one friend, who gets all of it, outside groups", () => {
  const given = { amountPaise: 100000, groupId: null, shares: [{ amountPaise: 100000 }] };
  expect(canBeGiven(given)).toBe(true);
  for (const other of [{ groupId: "goa" }, { amountPaise: 200000 }, { shares: [{ amountPaise: 50000 }, { amountPaise: 50000 }] }, { shares: [] }]) expect(canBeGiven({ ...given, ...other })).toBe(false);
});

describe("earlier payments with someone who joined later", () => {
  const dinner = { paymentId: "dinner", amountPaise: 96000, friends: 1, payerIncluded: true, missing: ["kabir"] };
  const cab = { paymentId: "cab", amountPaise: 10000, friends: 2, payerIncluded: false, missing: ["kabir", "priya"] };
  test("adds up what they take on, only where they were missing", () => {
    expect(splitEarlier([dinner, cab], ["kabir"])).toEqual({ paymentIds: ["dinner", "cab"], paise: 32000 + 3333 });
    expect(splitEarlier([dinner, cab], ["priya"])).toEqual({ paymentIds: ["cab"], paise: 3333 });
    expect(splitEarlier([dinner, cab], ["kabir", "priya"])).toEqual({ paymentIds: ["dinner", "cab"], paise: 32000 + 2 * 2500 });
    expect(splitEarlier([dinner, cab], [])).toEqual({ paymentIds: [], paise: 0 });
  });
});

describe("equal split", () => {
  test("leftover paise go to the payer", () => {
    expect(splitEqually(10000, 2, true)).toEqual({ payerPaise: 3334, friendPaise: [3333, 3333] });
  });
  test("or to the first friend when the payer is not included", () => {
    expect(splitEqually(10000, 3, false)).toEqual({ payerPaise: 0, friendPaise: [3334, 3333, 3333] });
  });
  test("always adds up to the total", () => {
    for (const total of [1, 99, 96000, 100001, 777777])
      for (let friends = 1; friends <= 12; friends++)
        for (const included of [true, false]) {
          const { payerPaise, friendPaise } = splitEqually(total, friends, included);
          expect(payerPaise + friendPaise.reduce((a, b) => a + b, 0)).toBe(total);
        }
  });
});

test("typed amounts", () => {
  expect(splitCustom(96000, [30000, 20000], true)).toEqual({ payerPaise: 46000, differencePaise: 0, ready: true });
  expect(splitCustom(96000, [30000, 20000], false)).toEqual({ payerPaise: 0, differencePaise: 46000, ready: false });
  expect(splitCustom(96000, [90000, 20000], true)).toEqual({ payerPaise: 0, differencePaise: -14000, ready: false });
  expect(splitCustom(96000, [96000], true)).toMatchObject({ payerPaise: 0, ready: true });
  expect(splitCustom(96000, [30000, null], true).ready).toBe(false);
  expect(splitCustom(96000, [], true).ready).toBe(false);
});
