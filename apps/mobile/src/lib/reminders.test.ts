import { expect, test } from "bun:test";
import type { Activity } from "@slashit/core";
import { repaymentPlan } from "./reminders";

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
