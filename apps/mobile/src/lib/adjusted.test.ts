import { expect, test } from "bun:test";
import type { BalanceItem } from "@slashit/core";
import { cutText, memberText, placesOf, sidesOf } from "./adjusted";
import { claimText, givenText, paidText, silenceText } from "./format";

const item = (direction: "owed" | "owe", rupees: number, cut: number, group?: string | null, more: Partial<BalanceItem> = {}): BalanceItem => ({
  shareId: `${direction}${rupees}`, paymentId: "p", title: "Dinner", paidAt: "2026-12-28T10:00:00.000Z", amountPaise: rupees * 100, direction, groupId: group ? `id of ${group}` : null, group: group ?? null, cutPaise: cut * 100, settledAt: null, settledBy: null, claim: null, ...more,
});

test("what two people owe each other, in all and in each place", () => {
  const items = [item("owe", 1000, 783), item("owed", 522, 522, "Weekend"), item("owed", 261, 261, "Weekend"), item("owed", 90, 0, "Weekend", { settledAt: "2026-12-29T10:00:00.000Z" })];
  expect(sidesOf(items)).toEqual({ owed: { count: 2, paise: 78300 }, owe: { count: 1, paise: 100000 }, adjustedPaise: 78300, leftPaise: -21700 });
  expect(placesOf(items)).toEqual([
    { groupId: "id of Weekend", name: "Weekend", netPaise: 78300, leftPaise: 0 },
    { groupId: null, name: null, netPaise: -100000, leftPaise: -21700 },
  ]);
  // There is nothing to open for a group that I have left.
  expect(placesOf([item("owe", 50, 0, null, { groupId: "gone" })])).toEqual([{ groupId: null, name: "A group you left", netPaise: -5000, leftPaise: -5000 }]);
});

test("a friend in a group", () => {
  const say = (netPaise: number, leftPaise?: number, restPaise = netPaise) => memberText({ netPaise, restPaise, leftPaise });
  expect(say(0)).toBeUndefined();
  expect(say(78300)).toBe("Owes you");
  expect(say(-78300, -78300)).toBe("You owe them");
  expect(say(78300, 0)).toBe("₹783 adjusted with what you owe them");
  expect(say(-78300, 0)).toBe("₹783 adjusted with what they owe you");
  expect(say(78300, 18300)).toBe("Owes you. ₹600 is adjusted");
  expect(say(78300, 0, 0)).toBe("Paid, not confirmed yet");
});

test("a payment in a list", () => {
  expect(paidText(28200, 28200, 28200)).toBe("unpaid");
  expect(paidText(28200, 28200, 28200, 0)).toBe("adjusted");
  expect(paidText(-28200, -28200, -28200, -8200)).toBe("₹82 unpaid");
  expect(paidText(28200, 0, 0, 0)).toBe("paid");
  expect(paidText(28200, 28200, 0, 0)).toBe("not confirmed");
  expect([[1, 1, 1], [1, 1, 0.6], [1, 1, 0], [1, 0, 0], [0, 0, 0]].map(([open, rest, left]) => givenText(100000, open! * 100000, rest! * 100000, left! * 100000))).toEqual(["not used yet", "₹600 left", "used up", "not confirmed", "cleared"]);
});

test("what a friend says, which is cleared and not paid when it is money given", () => {
  expect([100000, -100000, 0].map((paise) => claimText("Asha", paise))).toEqual(["Asha says they paid you ₹1,000", "Asha says you paid them ₹1,000", "Asha says everything between you is paid"]);
  expect([100000, -100000].map((paise) => claimText("Asha", paise, true))).toEqual(["Asha says the ₹1,000 you gave is cleared", "Asha says the ₹1,000 they gave is cleared"]);
  const until = "2027-01-06T10:00:00.000Z";
  expect([silenceText(until), silenceText(until, true), silenceText(null, true)]).toEqual(["If you don't answer, it counts as paid on 6 Jan 2027.", "If you don't answer, it counts as cleared on 6 Jan 2027.", undefined]);
});

test("one share", () => {
  expect([cutText(100000), cutText(100000, 0), cutText(100000, 78300), cutText(100000, 100000)]).toEqual([undefined, undefined, "₹217 left", "adjusted"]);
});
