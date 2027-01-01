import { expect, test } from "bun:test";
import type { HistoryItem } from "@slashit/core";
import { leftAfter, leftText, signed, stepText } from "./history";

const step = (extra: Partial<HistoryItem>): HistoryItem => ({ id: 1, paymentId: null, title: "Dinner", at: "2026-12-30T12:00:00Z", kind: "added", by: "you", direction: "owed", amountPaise: 30000, wasPaise: null, changePaise: 30000, balancePaise: 30000, ...extra });

test("amounts say whether they are good for you, and what is left says who owes whom", () => {
  expect([signed(30000), signed(-21650)]).toEqual(["+₹300", "−₹216.50"]);
  expect([leftText(30000), leftText(-21680), leftText(0)]).toEqual(["They owe you ₹300", "You owe ₹216.80", "All settled"]);
});

test("each step is told from my side", () => {
  expect(stepText(step({}), "Rahul")).toBe("You paid. Rahul's share");
  expect(stepText(step({ by: "Rahul", direction: "owe" }), "Rahul")).toBe("Rahul paid. Your share");
  expect(stepText(step({ given: true }), "Rahul")).toBe("You gave Rahul money");
  expect(stepText(step({ given: true, by: "Rahul", direction: "owe" }), "Rahul")).toBe("Rahul gave you money");
  expect(stepText(step({ given: true, kind: "said" }), "Rahul")).toBe("You said it's cleared. Not confirmed yet");
  expect(stepText(step({ given: true, kind: "confirmed", by: "Rahul" }), "Rahul")).toBe("Rahul confirmed it's cleared");
  expect(stepText(step({ kind: "removed", by: "Rahul", direction: "owe" }), "Rahul")).toBe("Rahul took you out of it");
  expect(stepText(step({ kind: "open", by: "Rahul" }), "Rahul")).toBe("Rahul marked it as not paid");
  expect(stepText(step({ kind: "silent", by: null }), "Rahul")).toBe("No answer for 7 days, so it counts as paid");
});

test("a new amount says what it was, and that it has to be paid again if it was paid", () => {
  const changed = { kind: "changed", wasPaise: 32000 } as const;
  expect(stepText(step({ ...changed, changePaise: -2000 }), "Rahul")).toBe("You changed Rahul's share from ₹320 to ₹300");
  expect(stepText(step({ ...changed, changePaise: 30000 }), "Rahul")).toBe("You changed Rahul's share from ₹320 to ₹300, so it's unpaid again");
  expect(stepText(step({ ...changed, by: "Rahul", direction: "owe", changePaise: -30000 }), "Rahul")).toBe("Rahul changed your share from ₹320 to ₹300, so it's unpaid again");
});

test("a loan that bills do not change is left out of what is left, so the newest line agrees with the friend's page", () => {
  const loan = { title: "Tickets", loan: true, apart: true } as const;
  // Newest first: the loan is paid back, a dinner, the loan, and the first bill.
  const list = [
    step({ ...loan, kind: "confirmed", changePaise: -50000, balancePaise: -110000 }),
    step({ changePaise: 40000, balancePaise: -60000 }),
    step({ ...loan, changePaise: 50000, balancePaise: -100000 }),
    step({ changePaise: -150000, balancePaise: -150000 }),
  ];
  expect(leftAfter(list)).toEqual([null, -110000, null, -150000]);
  expect(leftAfter(list.slice(1))).toEqual([-110000, null, -150000]);
  // Without one, it is what the server says.
  expect(leftAfter([step({ balancePaise: 30000 }), step({ loan: true, balancePaise: 0 })])).toEqual([30000, 0]);
});
