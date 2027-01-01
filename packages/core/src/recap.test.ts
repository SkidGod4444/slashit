import { expect, test } from "bun:test";
import type { Activity } from "./api";
import { recapOf } from "./recap";
import { spendingBy } from "./spending";

const on = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour);
const split = (title: string, date: Date, minePaise: number, more: Partial<Activity> = {}): Activity => ({
  paymentId: title + date.getTime(), title, paidAt: date.toISOString(), kind: "given", totalPaise: minePaise * 2, minePaise,
  friends: [{ key: "p_r", name: "Rahul", amountPaise: minePaise, settled: false, claimed: false }], ...more,
});
const december = [
  split("Dinner with Rahul", on(2026, 12, 31, 23), 62000),
  split("Cab", on(2026, 12, 12), 12050, { kind: "taken" }),
  split("Payment to Meera", on(2026, 12, 1, 0), 30049),
];
const others = [split("Lunch", on(2026, 11, 30, 23), 99000), split("Movie", on(2027, 1, 1, 0), 88000)];
const now = on(2027, 1, 1);

test("it is about the month before, also across a new year, and has the same sum as the bar on Home", () => {
  const recap = recapOf([...december, ...others], now)!;
  expect(recap).toEqual({ month: "2026-12", spentPaise: 104099, splits: 3, biggest: { kind: "food", paise: 62000 } });
  expect(spendingBy("month", [...december, ...others], now).find(({ period }) => period === recap.month)!.paise).toBe(recap.spentPaise);
});

test("money given, a loan and a bill for others alone are no split of your own", () => {
  const more = [split("Payment to Meera", on(2026, 12, 5), 0, { given: true, totalPaise: 900000 }), split("Loan", on(2026, 12, 6), 0, { loan: { dueOn: "2027-02-01", adjusts: true }, totalPaise: 900000 }), split("Tickets", on(2026, 12, 7), 0, { totalPaise: 900000 })];
  expect(recapOf([...december, ...more], now)).toEqual(recapOf(december, now));
  expect(recapOf([...december.slice(1), ...more], now)).toBeNull();
});

test("one or two splits are nothing to show", () => {
  expect(recapOf(december.slice(1), now)).toBeNull();
  expect(recapOf([], now)).toBeNull();
  expect(recapOf(others, now)).toBeNull();
});

test("it is there for the first week of a month", () => {
  expect([1, 7, 8, 31].map((day) => Boolean(recapOf(december, on(2027, 1, day, 23))))).toEqual([true, true, false, false]);
  expect(recapOf(december, on(2027, 2, 1))).toBeNull();
});

test("nothing that someone typed is in it, because a picture of it gets forwarded", () => {
  const text = JSON.stringify(recapOf(december, now));
  for (const word of ["Rahul", "Meera", "Dinner", "Payment to", "p_r"]) expect([word, text.includes(word)]).toEqual([word, false]);
});
