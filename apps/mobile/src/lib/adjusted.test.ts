import { describe, expect, test } from "bun:test";
import type { BalanceItem, PaymentShare } from "@slashit/core";
import { aboutTotal, cutText, leftText, memberText, onlyGivenIn, owesOf, partsOf, placesOf, restOf, sidesOf, standing, summaryOf } from "./adjusted";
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

test("three figures about a friend", () => {
  const say = (items: BalanceItem[]) => summaryOf(items).map(({ label, paise }) => `${label} ${paise / 100}`);
  const paid = { settledAt: "2026-12-29T10:00:00.000Z" };
  // ₹1,000 less ₹783 is the ₹217 above them, so what is paid already is left out.
  expect(say([item("owe", 1000, 783), item("owed", 783, 783, "Weekend"), item("owed", 90, 0, "Weekend", paid)])).toEqual(["Spent for you 1000", "Owes you 783", "Adjusted 783"]);
  expect(say([item("owed", 300, 0)])).toEqual(["Spent for you 0", "Owes you 300", "Adjusted 0"]);
  expect(say([item("owed", 300, 0, null, paid), item("owe", 120, 0, null, paid)])).toEqual(["Spent for you 120", "You spent 300", "Left 0"]);
});

test("who has to pay whom", () => {
  expect([5000, -5000, 0].map((paise) => standing("Asha", paise))).toEqual(["Asha owes you", "You owe Asha", "You and Asha are settled"]);
  expect([5000, -5000].map((paise) => standing("Asha", paise, true))).toEqual(["Your money with Asha", "Asha's money with you"]);
});

test("what of it needs no paying, below a friend's name", () => {
  const none = { adjustedPaise: 0, unusedPaise: 0, waitingPaise: 0 };
  expect([none, { ...none, adjustedPaise: 78300 }, { ...none, unusedPaise: 70000 }, { ...none, unusedPaise: -20050 }, { adjustedPaise: 100, unusedPaise: 0, waitingPaise: 50000 }].map(aboutTotal)).toEqual([undefined, "₹783 adjusted", "has ₹700 of yours", "you have ₹200.50 of theirs", "₹1 adjusted, ₹500 not confirmed yet"]);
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

test("a pending group repayment stays out of what the two people can adjust", () => {
  const direct = item("owe", 300, 0, "Goa");
  const pending = item("owed", 125, 0, "Movie night", { claim: { by: "the group", group: true, until: null, forMe: false } });
  expect(sidesOf([direct, pending])).toEqual(sidesOf([direct]));
  expect(placesOf([direct, pending])).toEqual(placesOf([direct]));
});

describe("a loan that bills do not change", () => {
  const apart = (direction: "owed" | "owe", rupees: number) => item(direction, rupees, 0, null, { loan: { dueOn: "2027-01-15", adjusts: false } });

  test("stays out of what the friend's page adds up, as long as there is something else", () => {
    const [loan, dinner] = [apart("owe", 1500), item("owed", 400, 0)];
    expect(partsOf([loan, dinner])).toEqual({ main: [dinner], apart: [loan] });
    expect(sidesOf(partsOf([loan, dinner]).main)).toMatchObject({ adjustedPaise: 0, leftPaise: 40000 });
    expect(restOf([dinner])).toBe(40000);
    expect(restOf([loan])).toBe(-150000);
    // Once someone says that it is paid, it is in neither of the two sums.
    expect(restOf([{ ...loan, claim: { by: "you", until: null, forMe: false } }])).toBe(0);
    // One that bills do change is like any other debt.
    const other = { ...loan, loan: { dueOn: "2027-01-15", adjusts: true } };
    expect(partsOf([other, dinner])).toEqual({ main: [other, dinner], apart: [] });
  });

  test("is what the page is about when nothing else is open, and two that go both ways are never one sum", () => {
    const paid = item("owed", 400, 0, null, { settledAt: "2027-01-02T10:00:00Z" });
    const [theirs, mine] = [apart("owe", 1500), apart("owed", 200)];
    expect(partsOf([theirs, paid])).toEqual({ main: [theirs, paid], apart: [] });
    expect(partsOf([theirs, mine])).toEqual({ main: [theirs], apart: [mine] });
    expect(summaryOf([theirs]).map((part) => [part.label, part.paise])).toEqual([["Lent you", 150000], ["Owes you", 0], ["Adjusted", 0]]);
  });

  test("is in what you owe, also when the friend owes you more for bills", () => {
    expect(owesOf({ restPaise: -110000, apart: { owePaise: 150000, owedPaise: 0 } })).toEqual({ owePaise: 150000, owedPaise: 40000 });
    expect(owesOf({ restPaise: 50000, apart: { owePaise: 150000, owedPaise: 0 } })).toEqual({ owePaise: 150000, owedPaise: 200000 });
    expect(owesOf({ restPaise: -160000, apart: { owePaise: 150000, owedPaise: 0 } })).toEqual({ owePaise: 160000, owedPaise: 0 });
    expect(owesOf({ restPaise: -30000 })).toEqual({ owePaise: 30000, owedPaise: 0 });
  });

  test("money given beside it is still only money given", () => {
    const money = item("owe", 500, 0, null, { given: true });
    expect(onlyGivenIn(partsOf([money, apart("owe", 1500)]).main)).toBe(true);
    expect(onlyGivenIn([money, item("owe", 1, 0)])).toBe(false);
    expect(onlyGivenIn([])).toBe(false);
  });
});

describe("what is left of a payment, below its bar", () => {
  const paid = { settledAt: "2026-12-29T10:00:00.000Z" };
  const share = (rupees: number, cut?: number, more: Partial<PaymentShare> = {}): PaymentShare => ({ id: "s", personId: null, userId: null, phone: null, name: "Asha", joined: true, isMe: false, amountPaise: rupees * 100, settledAt: null, settledBy: null, claim: null, agreed: null, cutPaise: cut === undefined ? undefined : cut * 100, ...more });
  const say = (isMe: boolean, ...shares: PaymentShare[]) => leftText({ payer: { name: "Rahul", upiId: null, isMe }, shares });

  test("of a bill that I paid, without what is adjusted or paid", () => {
    expect(say(true, share(50, 50), share(50, 50), share(50, 0), share(50, 45))).toBe("₹55 of ₹200 left to pay back");
    expect(say(true, share(50, 0), share(50, 0, paid))).toBe("₹50 of ₹100 left to pay back");
    expect(say(true, share(50, 0), share(50, 0))).toBe("₹100 left to pay back");
    expect(say(true, share(50, 50), share(50, 0, paid))).toBe("Nothing left to pay back");
    expect(say(true, share(50, 0, paid), share(50, 0, paid))).toBe("All ₹100 paid back");
    expect(say(true)).toBe("Nothing to pay back");
  });

  test("what a friend only says is paid is still left", () => {
    expect(say(true, share(50, 0, { claim: { by: "Asha", until: null, forMe: true } }), share(50, 0, paid))).toBe("₹50 of ₹100 left to pay back");
  });

  test("an older server does not say what is adjusted", () => {
    expect(say(true, share(50), share(50, undefined, paid))).toBe("₹50 of ₹100 left to pay back");
  });

  test("of a friend's bill only my share, because what the others adjust is between them and the friend", () => {
    const other = share(70, 0);
    expect(say(false, other, share(50, 45, { isMe: true }))).toBe("₹5 of your ₹50 left to pay");
    expect(say(false, other, share(50, 0, { isMe: true }))).toBe("Your ₹50 is left to pay");
    expect(say(false, other, share(50, 50, { isMe: true }))).toBe("Nothing left for you to pay");
    expect(say(false, other, share(50, 0, { isMe: true, ...paid }))).toBe("Your ₹50 is paid");
  });

  test("of a bill in my group that I am not in, only what is confirmed as paid", () => {
    expect(say(false, share(50, 0), share(50, 0, paid))).toBe("₹50 of ₹100 paid back");
    expect(say(false, share(50, 0, paid))).toBe("All ₹50 paid back");
  });
});
