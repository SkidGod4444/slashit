import { expect, test } from "bun:test";
import { likeBill, samePayment, samePurpose, type Paid } from "./same";

const base: Paid = { amountPaise: 90000, paidAt: "2026-12-31T04:45:00Z", exact: true, payee: "MEERA NAIR", note: null, upiRef: null };
const paid = (rest: Partial<Paid> = {}): Paid => ({ ...base, ...rest });
const at = (time: string) => ({ paidAt: `2026-12-31T${time}Z` });

test("the same UPI reference is the same payment, whatever else was read or typed", () => {
  const ref = "608811223346";
  expect(samePayment(paid({ upiRef: ref }), paid({ upiRef: ref }))).toBe("ref");
  expect(samePayment(paid({ upiRef: ref }), paid({ upiRef: ref, amountPaise: 9000, payee: null, paidAt: "2026-11-01T10:00:00Z" }))).toBe("ref");
});

test("two references are two payments, also for the same amount at the same shop", () => {
  expect(samePayment(paid({ upiRef: "608811223346" }), paid({ upiRef: "608811559021" }))).toBeNull();
  expect(samePayment(paid({ upiRef: "608811223346" }), paid({ upiRef: "608811223399", ...at("04:49:00") }))).toBeNull();
});

test("a digit or two of a reference can be misread, so the same minute still asks", () => {
  expect(samePayment(paid({ upiRef: "608811223346" }), paid({ upiRef: "608811228346" }))).toBe("details");
  expect(samePayment(paid({ upiRef: "608811223346" }), paid({ upiRef: "608811228346", amountPaise: 80000 }))).toBeNull();
});

test("a picture from the payment history may show no reference, and a time that is a little off", () => {
  const first = paid({ upiRef: "608811223346" });
  expect(samePayment(first, paid())).toBe("details");
  expect(samePayment(first, paid({ ...at("04:48:00"), payee: "Meera" }))).toBe("details");
  // A bank writes a shop's name in its own way, but not a minute later.
  expect(samePayment(first, paid({ ...at("04:46:00"), payee: "PAYTM QR 28100" }))).toBe("details");
  expect(samePayment(first, paid({ ...at("04:49:00"), payee: "Chai Point" }))).toBeNull();
  expect(samePayment(first, paid(at("05:10:00")))).toBeNull();
  expect(samePayment(first, paid({ amountPaise: 90100 }))).toBeNull();
});

test("a payment that was typed in is compared with a picture of the same half day", () => {
  const typed = paid({ exact: false, payee: null, note: "Dinner" });
  expect(samePayment(typed, paid(at("09:30:00")))).toBe("details");
  expect(samePayment(paid(at("09:30:00")), typed)).toBe("details");
  expect(samePayment(typed, paid({ paidAt: "2027-01-01T09:30:00Z" }))).toBeNull();
  expect(samePayment({ ...typed, payee: "Chai Point" }, paid(at("09:30:00")))).toBeNull();
});

test("two that were typed in are the same only when they are also called the same", () => {
  const tea = paid({ exact: false, payee: null, note: "Tea", amountPaise: 2000 });
  expect(samePayment(tea, { ...tea, ...at("08:00:00"), note: " tea " })).toBe("details");
  expect(samePayment(tea, { ...tea, note: "Snacks" })).toBeNull();
  expect(samePayment(tea, { ...tea, paidAt: "2027-01-01T04:45:00Z" })).toBeNull();
});

test("a bill may be this month's with the same name or the same amount, and both is the best guess", () => {
  const wifi = { amountPaise: 60000, payee: null, note: "Wi-Fi" };
  expect(likeBill(wifi, { ...wifi, note: " wi-fi " })).toBe(0);
  expect(likeBill({ ...wifi, payee: "MEERA NAIR" }, { amountPaise: 60000, payee: "Meera Nair", note: "Flat" })).toBe(0);
  expect(likeBill(wifi, { ...wifi, amountPaise: 70000 })).toBe(1);
  expect(likeBill(wifi, { amountPaise: 60000, payee: "Nair Homes", note: null })).toBe(2);
  expect(likeBill({ ...wifi, payee: "Kiran" }, { amountPaise: 60000, payee: "Nair Homes", note: null })).toBe(3);
  expect(likeBill(wifi, { amountPaise: 70000, payee: "Nair Homes", note: null })).toBeNull();
  // Two without a name have nothing in common by that.
  expect(likeBill({ amountPaise: 100, payee: null, note: null }, { amountPaise: 200, payee: null, note: null })).toBeNull();
});

test("the same purpose is what someone typed for both, and never only the shop", () => {
  expect(samePurpose({ note: "Wi-Fi " }, { note: "wi-fi" })).toBe(true);
  expect(samePurpose({ note: "Wi-Fi" }, { note: "Rent" })).toBe(false);
  for (const note of [null, "", " "]) expect(samePurpose({ note }, { note })).toBe(false);
});
