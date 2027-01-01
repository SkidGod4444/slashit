import { expect, test } from "bun:test";
import { filterActivity, friendTotals, monthOf, sumActivity, sumFriends, type ActivityFilter } from "./activity";
import type { Activity } from "./api";

const any: ActivityFilter = { period: null, kind: null, friend: null, settled: null };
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
  expect(sumActivity(all)).toEqual({ spentPaise: 87000, givenPaise: 64000, givenOpenPaise: 32000, givenUnusedPaise: 0, takenPaise: 55000, takenOpenPaise: 25000, takenUnusedPaise: 0 });
  const adjusted = all.map((one) => ({ ...one, friends: one.friends.map((friend) => ({ ...friend, cutPaise: friend.settled ? 0 : 5000 })) }));
  expect(sumActivity(adjusted)).toMatchObject({ givenPaise: 64000, givenOpenPaise: 27000, takenPaise: 55000, takenOpenPaise: 20000 });
  expect(sumActivity([])).toEqual({ spentPaise: 0, givenPaise: 0, givenOpenPaise: 0, givenUnusedPaise: 0, takenPaise: 0, takenOpenPaise: 0, takenUnusedPaise: 0 });
});

test("money given is unused and not unpaid, as long as no bill has used it up", () => {
  const advance: Activity = { ...cab, paymentId: "advance", given: true, minePaise: 0, friends: [{ key: "p_r", name: "Rahul", amountPaise: 100000, settled: false, claimed: false, cutPaise: 40000 }] };
  expect(sumActivity([cab, advance])).toMatchObject({ takenPaise: 125000, takenOpenPaise: 25000, takenUnusedPaise: 60000 });
});

test("each filter narrows the list, and they work together", () => {
  expect(ids({})).toEqual(["dinner", "cab", "movie"]);
  expect(ids({ period: "2026-12" })).toEqual(["dinner", "cab"]);
  expect(ids({ kind: "taken" })).toEqual(["cab", "movie"]);
  expect(ids({ friend: "p_p" })).toEqual(["dinner", "movie"]);
  expect(ids({ settled: false })).toEqual(["dinner", "cab"]);
  expect(ids({ period: "2026-12", friend: "p_r", settled: false })).toEqual(["cab"]);
  expect(ids({ period: "2026-11" })).toEqual([]);
});

test("filtering by friend counts only their part of a shared bill", () => {
  expect(sumActivity(filterActivity(all, { ...any, friend: "p_p" })).givenPaise).toBe(32000);
  expect(dinner.friends).toHaveLength(2);
});

test("a month belongs to the phone's own time zone", () => {
  expect(monthOf(new Date(2026, 11, 1, 0, 5))).toBe("2026-12");
  expect(monthOf(new Date(2026, 10, 30, 23, 55))).toBe("2026-11");
});

const withFriend = (kind: Activity["kind"], key: string, rupees: number, more: Partial<Activity["friends"][number]> = {}, about: Partial<Activity> = {}): Activity => ({
  paymentId: `${kind}${key}${rupees}`, title: "Dinner", paidAt: on(2026, 12, 20), kind, totalPaise: rupees * 200, minePaise: rupees * 100,
  friends: [{ key: key as `p_${string}`, name: key, amountPaise: rupees * 100, settled: false, claimed: false, ...more }], ...about,
});
const figures = (list: Activity[]) => friendTotals(list).map(({ key, owePaise, owedPaise, adjustedPaise, unusedPaise, waitingPaise }) => [key, owePaise / 100, owedPaise / 100, adjustedPaise / 100, unusedPaise / 100, waitingPaise / 100]);

test("with each friend: what you owe, what they owe, and what needs no paying because both owe", () => {
  expect(figures([withFriend("taken", "p_r", 1000, { cutPaise: 78300 }), withFriend("given", "p_r", 783, { cutPaise: 78300 }), withFriend("given", "p_p", 300), withFriend("taken", "p_v", 90, { settled: true })])).toEqual([
    ["p_p", 0, 300, 0, 0, 0],
    ["p_r", 217, 0, 783, 0, 0],
  ]);
});

test("what is adjusted is seen from either side of it, and never counted twice", () => {
  const [december, january] = [withFriend("given", "p_r", 200, { cutPaise: 20000 }), withFriend("taken", "p_r", 200, { cutPaise: 20000 }, { paidAt: on(2027, 1, 1) })];
  for (const list of [[december], [january], [december, january]]) expect(figures(list)).toEqual([["p_r", 0, 0, 200, 0, 0]]);
});

test("nobody owes what waits for a yes, or money that was given", () => {
  expect(figures([withFriend("taken", "p_r", 500, { claimed: true }), withFriend("given", "p_r", 120)])).toEqual([["p_r", 0, 120, 0, 0, 500]]);
  expect(figures([withFriend("given", "p_r", 1000, { cutPaise: 30000 }, { given: true })])).toEqual([["p_r", 0, 0, 300, 700, 0]]);
  expect(figures([withFriend("taken", "p_r", 1000, {}, { given: true })])).toEqual([["p_r", 0, 0, 0, -1000, 0]]);
});

test("the totals are those of the friends", () => {
  const list = [withFriend("taken", "p_r", 1000, { cutPaise: 78300 }), withFriend("given", "p_r", 783, { cutPaise: 78300 }), withFriend("given", "p_p", 300), withFriend("taken", "p_v", 40)];
  expect(sumFriends(friendTotals(list))).toEqual({ owePaise: 25700, owedPaise: 30000, adjustedPaise: 78300 });
  expect(sumFriends([])).toEqual({ owePaise: 0, owedPaise: 0, adjustedPaise: 0 });
});
