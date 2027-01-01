import { expect, test } from "bun:test";
import { filterActivity, sumActivity, type ActivityFilter } from "./activity";
import type { Activity, GroupBill } from "./api";
import { kindOf } from "./kind";
import { addsUp, daysIn, groupSpent, periodBefore, periodOf, periodStart, spendingBy, UNITS, unitOf, whatFor, whoPaid, within } from "./spending";

const on = (year: number, month: number, day: number, hour = 12) => new Date(year, month - 1, day, hour);
const spent = (title: string, date: Date, minePaise: number, more: Partial<Activity> = {}): Activity => ({
  paymentId: title + date.getTime(), title, paidAt: date.toISOString(), kind: "given", totalPaise: minePaise * 2, minePaise,
  friends: [{ key: "p_r", name: "Rahul", amountPaise: minePaise, settled: false, claimed: false }], ...more,
});
const now = on(2026, 12, 31);
const byRavi: Partial<Activity> = { kind: "taken", friends: [{ key: "p_v", name: "Ravi", amountPaise: 9000, settled: false, claimed: false }] };
const list = [
  spent("Dinner", on(2026, 12, 31), 25000),
  spent("Cab home", on(2026, 12, 30, 23), 12050, byRavi),
  spent("Payment to Blinkit", on(2026, 12, 27, 0), 31001),
  spent("Payment to Suresh Babu", on(2026, 12, 26, 23), 700),
  spent("Lunch", on(2026, 11, 2), 9900),
  spent("Money given", on(2026, 12, 31), 0, { given: true }),
  spent("Movie", on(2025, 12, 31, 23), 40000),
];
const any: ActivityFilter = { period: null, kind: null, friend: null, settled: null };
const total = (period: string) => sumActivity(filterActivity(list, { ...any, period })).spentPaise;

test("a period says by itself what it is and when it starts", () => {
  expect(UNITS.map((unit) => periodOf(unit, on(2026, 12, 31)))).toEqual(["2026-12-31", "w2026-12-27", "2026-12", "2026"]);
  for (const unit of UNITS) {
    const period = periodOf(unit, on(2026, 12, 31, 23));
    expect(unitOf(period)).toBe(unit);
    expect(periodOf(unit, periodStart(period))).toBe(period);
  }
});

test("a week starts on Sunday, and can lie in two years", () => {
  expect(periodOf("week", on(2026, 12, 26, 23))).toBe("w2026-12-20");
  expect(periodOf("week", on(2026, 12, 27, 0))).toBe("w2026-12-27");
  expect(periodOf("week", on(2027, 1, 2))).toBe("w2026-12-27");
});

test("bars run without gaps up to now, with at least as many as fit the screen", () => {
  expect(spendingBy("day", list, now).slice(-3)).toEqual([{ period: "2026-12-29", paise: 0 }, { period: "2026-12-30", paise: 12050 }, { period: "2026-12-31", paise: 25000 }]);
  expect(spendingBy("week", [], now).map((one) => one.period)).toEqual(["w2026-11-22", "w2026-11-29", "w2026-12-06", "w2026-12-13", "w2026-12-20", "w2026-12-27"]);
  expect(spendingBy("month", [], now)).toHaveLength(6);
  expect(spendingBy("year", list, now)).toEqual([{ period: "2024", paise: 0 }, { period: "2025", paise: 40000 }, { period: "2026", paise: 78651 }]);
});

test("a wrong year does not make a thousand bars", () => {
  const old = [spent("Tea", on(2009, 1, 1), 100)];
  expect(UNITS.map((unit) => spendingBy(unit, old, now).length)).toEqual([31, 26, 24, 10]);
});

test("a payment dated ahead of today still has a bar", () => {
  expect(spendingBy("day", [spent("Tea", on(2027, 1, 2), 100)], now).at(-1)).toEqual({ period: "2027-01-02", paise: 100 });
});

test("every bar is exactly what its payments add up to", () => {
  for (const unit of UNITS) for (const { period, paise } of spendingBy(unit, list, now)) expect([period, total(period)]).toEqual([period, paise]);
});

test("days in the clock change of other countries are neither lost nor counted twice", () => {
  const days = spendingBy("day", [spent("Tea", on(2026, 3, 1), 100)], on(2026, 4, 1)).map((one) => one.period);
  expect(new Set(days).size).toBe(days.length);
  expect([days[0], days.at(-1)]).toEqual(["2026-03-02", "2026-04-01"]);
});

test("the smaller bars inside a period add up to it", () => {
  expect(within("2026", list).map((one) => one.period)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
  expect(within("2026-02", list)).toHaveLength(28);
  expect(within("w2026-12-27", list).map((one) => one.paise)).toEqual([31001, 0, 0, 12050, 25000, 0, 0]);
  expect(within("2026-12-31", list)).toEqual([]);
  for (const period of ["2026", "2026-12", "w2026-12-27"]) expect(within(period, list).reduce((sum, one) => sum + one.paise, 0)).toBe(total(period));
});

test("the period before", () => {
  expect(["2026-01-01", "w2027-01-03", "2026-01", "2026"].map((period) => periodBefore(period))).toEqual(["2025-12-31", "w2026-12-27", "2025-12", "2025"]);
});

test("what a payment was for tells its kind, and a shop's name does too", () => {
  const kinds = (titles: string[]) => titles.map(kindOf);
  expect(kinds(["Dinner", "Chai", "Payment to Zomato Ltd", "Blinkit", "Cab", "Petrol", "Rapido", "Goa trip", "Train tickets", "Rent", "Wifi bill", "Jio recharge", "Movie", "Turf", "Medicines"])).toEqual(["food", "food", "food", "shopping", "rides", "rides", "rides", "trips", "trips", "home", "home", "home", "fun", "fun", "health"]);
  expect(kinds(["Payment to Suresh Babu", "Payment", "abc"])).toEqual(["other", "other", "other"]);
  // Whole words only: "Cabinet" is no cab, and Payal is a name.
  expect(kinds(["Cabinet", "Steam", "Payment to Payal Barua", "Parent"])).toEqual(["other", "other", "other", "other"]);
});

test("where it went is sorted, adds up to what was spent, and leaves out what cost nothing", () => {
  const parts = whatFor(list);
  expect(parts).toEqual([
    { kind: "fun", paise: 40000, count: 1 },
    { kind: "food", paise: 34900, count: 2 },
    { kind: "shopping", paise: 31001, count: 1 },
    { kind: "rides", paise: 12050, count: 1 },
    { kind: "other", paise: 700, count: 1 },
  ]);
  expect(parts.reduce((sum, one) => sum + one.paise, 0)).toBe(sumActivity(list).spentPaise);
});

test("what has no name comes last, however much it is", () => {
  expect(whatFor([spent("Payment", now, 90000), spent("Tea", now, 100)]).map((one) => one.kind)).toEqual(["food", "other"]);
});

test("who paid adds up to what was spent, with you first", () => {
  const parts = whoPaid(list);
  expect(parts).toEqual([{ key: null, name: null, paise: 106601 }, { key: "p_v", name: "Ravi", paise: 12050 }]);
  expect(parts.reduce((sum, one) => sum + one.paise, 0)).toBe(sumActivity(list).spentPaise);
});

test("your part is what you paid, less your friends' parts, plus your parts of what they paid", () => {
  const given = spent("Money given", now, 0, { given: true, totalPaise: 100000 });
  const sum = addsUp([...list, given]);
  expect(sum).toEqual({ paidPaise: 213202, friendsPaise: 106601, byFriendsPaise: 12050, spentPaise: 118651 });
  expect(sum.paidPaise - sum.friendsPaise + sum.byFriendsPaise).toBe(sum.spentPaise);
  expect(sum.spentPaise).toBe(sumActivity(list).spentPaise);
});

test("the average counts only the days that are over or have begun", () => {
  expect(daysIn("2026-12", on(2026, 12, 10))).toBe(10);
  expect(daysIn("2026-11", now)).toBe(30);
  expect(daysIn("w2026-12-27", now)).toBe(5);
  expect(daysIn("2026", now)).toBe(365);
  expect(daysIn("2027-01", now)).toBe(31);
  expect(daysIn("2026-12-31", now)).toBe(1);
});

const bill = (title: string, date: Date, payer: number, parts: number[]): GroupBill => ({
  paymentId: title, title, paidAt: date.toISOString(), amountPaise: parts.reduce((sum, paise) => sum + paise, 0), payer, parts: parts.flatMap((paise, who) => (paise ? [{ who, paise }] : [])),
});
const people = [{ isMe: false }, { isMe: true }, { isMe: false }, { isMe: false }];
const bills = [bill("Dinner", on(2026, 12, 31), 0, [40000, 20000, 30001]), bill("Cab", on(2026, 12, 1, 0), 1, [0, 5000, 5000]), bill("Hotel", on(2026, 11, 30, 23), 2, [70000, 70000, 70000])];

test("what each one paid, and what everyone's part is, both add up to what the group spent", () => {
  expect(groupSpent(people, bills, null)).toEqual({
    bills,
    spentPaise: 310001,
    // You first, and then the largest part. The fourth has nothing to do with it.
    each: [
      { who: 1, isMe: true, paidPaise: 10000, partPaise: 95000 },
      { who: 0, isMe: false, paidPaise: 90001, partPaise: 110000 },
      { who: 2, isMe: false, paidPaise: 210000, partPaise: 105001 },
    ],
  });
  for (const period of [null, "2026", "2026-12", "2026-11", "w2026-12-27", "2026-12-31"]) {
    const { each, spentPaise } = groupSpent(people, bills, period);
    expect([each.reduce((sum, one) => sum + one.paidPaise, 0), each.reduce((sum, one) => sum + one.partPaise, 0)]).toEqual([spentPaise, spentPaise]);
  }
});

test("a group's bars are what it spent in each of them", () => {
  const whole = bills.map((one) => ({ ...one, minePaise: one.amountPaise }));
  for (const unit of UNITS) for (const { period, paise } of spendingBy(unit, whole, now)) expect([period, groupSpent(people, bills, period).spentPaise]).toEqual([period, paise]);
  expect(groupSpent(people, bills, "2025")).toEqual({ bills: [], spentPaise: 0, each: [] });
});
