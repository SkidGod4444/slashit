import { expect, test } from "bun:test";
import type { Activity } from "@slashit/core";
import { remindersFor, repaymentPlan, timesFor } from "./reminders";

const friend = { key: "p_asha", name: "Asha", amountPaise: 35000, cutPaise: 10000, settled: false, claimed: false };
const dinner: Activity = {
  paymentId: "dinner", title: "Dinner", paidAt: "2026-11-01T09:30:00Z", splitAt: "2026-12-01T09:30:00Z",
  kind: "taken", given: false, disputed: false, totalPaise: 70000, minePaise: 35000, friends: [friend],
};

test("one reminder per friend, after cuts, timed from the oldest remaining split", () => {
  const second = { ...dinner, paymentId: "lunch", splitAt: "2026-12-02T12:30:00Z" };
  const other = { ...dinner, paymentId: "tea", friends: [{ ...friend, key: "u_dev", name: "Dev" }] };
  const plan = repaymentPlan([second, dinner, other, { ...dinner, kind: "given" }]);
  expect(Object.keys(plan)).toEqual(["p_asha", "u_dev"]);
  expect(plan.p_asha!.text).toContain("₹500");
  expect(plan.p_asha!.splitAt).toBe(Date.parse(dinner.splitAt!));
  expect(plan.u_dev!.text).toContain("₹250");
  expect(Object.keys(repaymentPlan([second, other], ["p_asha"]))).toEqual(["u_dev"]);
});

test("never asks for settled, claimed, disputed, given or fully adjusted money", () => {
  for (const excluded of [{ settled: true }, { claimed: true }, { cutPaise: 35000 }, { cutPaise: undefined }]) {
    expect(repaymentPlan([{ ...dinner, friends: [{ ...friend, ...excluded }] }])).toEqual({});
  }
  for (const excluded of [{ given: true }, { disputed: true }, { disputed: undefined }, { splitAt: undefined }, { splitAt: "bad" }]) {
    expect(repaymentPlan([{ ...dinner, ...excluded }])).toEqual({});
  }
  expect(repaymentPlan([])).toEqual({});
});

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const owes = (splitAt: number) => ({ p_asha: { splitAt, text: "₹350" } });

test("the first one comes three days after the split, and then one each week", () => {
  const plan = owes(at(1, 12));
  const times = timesFor(plan, {}, at(1, 13));
  expect(times).toEqual({ p_asha: { last: undefined, next: at(4, 12) } });
  expect(remindersFor(plan, times).map((one) => one.at)).toEqual([at(4, 12), at(11, 12), at(18, 12), at(25, 12)]);
  // Two came while the app was closed, so the next one is a week after the second.
  expect(timesFor(plan, times, at(12, 10))).toEqual({ p_asha: { last: at(11, 12), next: at(18, 12) } });
});

test("never at night", () => {
  for (const [split, due] of [[at(1, 20), at(5, 9)], [at(1, 23, 30), at(5, 9)], [at(1, 3), at(4, 9)], [at(1, 8, 59), at(4, 9)], [at(1, 9), at(4, 9)], [at(1, 19, 59), at(4, 19, 59)]] as const) expect(timesFor(owes(split), {}, split).p_asha!.next).toBe(due);
});

test("opening the app does not put it off, and an old debt does not come up at once", () => {
  const plan = owes(at(1, 12));
  const first = timesFor(plan, {}, at(20, 15));
  expect(first.p_asha!.next).toBe(at(20, 16));
  expect(timesFor(plan, first, at(20, 15, 40))).toEqual(first);
  expect(timesFor(plan, {}, at(20, 19, 30)).p_asha!.next).toBe(at(21, 9));
});

test("a debt that is gone and comes back within a week does not bring a second one", () => {
  const plan = owes(at(1, 12));
  const gone = timesFor({}, timesFor(plan, {}, at(1, 13)), at(5, 10));
  expect(gone).toEqual({ p_asha: { last: at(4, 12) } });
  expect(timesFor(plan, gone, at(6, 10)).p_asha!.next).toBe(at(11, 12));
  expect(timesFor({}, gone, at(12, 10))).toEqual({});
});

test("a phone gets the soonest ones when there are too many", () => {
  const plan = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p_${i}`, { splitAt: at(1, 9, i), text: "₹1" }]));
  const list = remindersFor(plan, timesFor(plan, {}, at(1, 10)));
  expect(list).toHaveLength(60);
  expect(new Set(list.slice(0, 30).map((one) => one.key)).size).toBe(30);
});
