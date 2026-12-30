import { expect, test } from "bun:test";
import { filterActivity, monthOf, spendingByMonth, sumActivity, type ActivityFilter } from "./activity";
import type { Activity } from "./api";

const any: ActivityFilter = { month: null, kind: null, friend: null, settled: null };
const on = (year: number, month: number, day: number) => new Date(year, month - 1, day, 21, 30).toISOString();
const dinner: Activity = {
  paymentId: "dinner", title: "Dinner", paidAt: on(2026, 12, 28), kind: "given", totalPaise: 96000, minePaise: 32000,
  friends: [{ key: "p_r", name: "Rahul", amountPaise: 32000, settled: true, claimed: false }, { key: "p_p", name: "Priya", amountPaise: 32000, settled: false, claimed: false }],
};
const cab: Activity = { paymentId: "cab", title: "Cab", paidAt: on(2026, 12, 1), kind: "taken", totalPaise: 50000, minePaise: 25000, friends: [{ key: "p_r", name: "Rahul", amountPaise: 25000, settled: false, claimed: false }] };
const movie: Activity = { paymentId: "movie", title: "Movie", paidAt: on(2026, 10, 31), kind: "taken", totalPaise: 60000, minePaise: 30000, friends: [{ key: "p_p", name: "Priya", amountPaise: 30000, settled: true, claimed: false }] };
const all = [dinner, cab, movie];
const ids = (filter: Partial<ActivityFilter>) => filterActivity(all, { ...any, ...filter }).map((entry) => entry.paymentId);

test("totals keep your own spending apart from what you gave and took", () => {
  expect(sumActivity(all)).toEqual({ spentPaise: 87000, givenPaise: 64000, givenOpenPaise: 32000, takenPaise: 55000, takenOpenPaise: 25000 });
  const adjusted = all.map((one) => ({ ...one, friends: one.friends.map((friend) => ({ ...friend, cutPaise: friend.settled ? 0 : 5000 })) }));
  expect(sumActivity(adjusted)).toMatchObject({ givenPaise: 64000, givenOpenPaise: 27000, takenPaise: 55000, takenOpenPaise: 20000 });
  expect(sumActivity([])).toEqual({ spentPaise: 0, givenPaise: 0, givenOpenPaise: 0, takenPaise: 0, takenOpenPaise: 0 });
});

test("each filter narrows the list, and they work together", () => {
  expect(ids({})).toEqual(["dinner", "cab", "movie"]);
  expect(ids({ month: "2026-12" })).toEqual(["dinner", "cab"]);
  expect(ids({ kind: "taken" })).toEqual(["cab", "movie"]);
  expect(ids({ friend: "p_p" })).toEqual(["dinner", "movie"]);
  expect(ids({ settled: false })).toEqual(["dinner", "cab"]);
  expect(ids({ month: "2026-12", friend: "p_r", settled: false })).toEqual(["cab"]);
  expect(ids({ month: "2026-11" })).toEqual([]);
});

test("filtering by friend counts only their part of a shared bill", () => {
  expect(sumActivity(filterActivity(all, { ...any, friend: "p_p" })).givenPaise).toBe(32000);
  expect(dinner.friends).toHaveLength(2);
});

test("months run without gaps up to now, and quiet months are zero", () => {
  expect(spendingByMonth(all, new Date(2027, 0, 5))).toEqual([
    { month: "2026-08", paise: 0 },
    { month: "2026-09", paise: 0 },
    { month: "2026-10", paise: 30000 },
    { month: "2026-11", paise: 0 },
    { month: "2026-12", paise: 57000 },
    { month: "2027-01", paise: 0 },
  ]);
  expect(spendingByMonth([], new Date(2026, 11, 31)).map((m) => m.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
});

test("months reach back to the first payment, but a wrong year does not make a hundred bars", () => {
  expect(spendingByMonth([movie], new Date(2027, 7, 1))).toHaveLength(11);
  const months = spendingByMonth([{ ...movie, paidAt: on(2016, 1, 1) }], new Date(2026, 11, 30));
  expect(months).toHaveLength(24);
  expect(months.at(-1)!.month).toBe("2026-12");
});

test("a month belongs to the phone's own time zone", () => {
  expect(monthOf(new Date(2026, 11, 1, 0, 5))).toBe("2026-12");
  expect(monthOf(new Date(2026, 10, 30, 23, 55))).toBe("2026-11");
});
