import { expect, test } from "bun:test";
import { askMessage } from "./message";
import { upiNote } from "./pay";
import { forTitle, named, titleOf, toWhom } from "./title";

const bill = { note: null, payee: null, given: false };

test("a payment is called what it was for, or else says who got it", () => {
  expect(titleOf({ ...bill, note: "Dinner", payee: "MR RAHUL KUMAR" })).toBe("Dinner");
  expect(titleOf({ ...bill, payee: "MR RAHUL KUMAR" })).toBe("Payment to Rahul Kumar");
  expect(titleOf(bill)).toBe("Payment");
  expect(titleOf({ ...bill, payee: "MR RAHUL KUMAR", given: true })).toBe("Money given");
});

test("it can be used in a sentence", () => {
  expect(["Dinner", "Payment to Rahul Kumar", "Payment"].map(forTitle)).toEqual([" for Dinner", " for a payment to Rahul Kumar", ""]);
  expect(["Dinner", "Payment to Rahul Kumar", "Payment"].map(named)).toEqual(["Dinner", "a payment to Rahul Kumar", "a payment"]);
  expect(["Dinner", "Payment to Rahul Kumar", "Payment"].map(toWhom)).toEqual([null, "Rahul Kumar", null]);
  expect(askMessage({ name: "Asha", title: "Payment to Rahul Kumar" }, "link")).toBe("Asha split a payment to Rahul Kumar with you. Your share on SlashIt: link");
  // Paying Asha back is not a payment to Rahul.
  expect(upiNote(["Payment to Rahul Kumar", "Dinner"])).toBe("Rahul Kumar and Dinner");
});
