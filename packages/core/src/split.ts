import type { EarlierPayment } from "./api";
import type { ParsedPayment } from "./parser";

/** Splits a total equally. Leftover paise go to the payer, or to the first friend if the payer is not included. */
export function splitEqually(totalPaise: number, friends: number, payerIncluded: boolean) {
  const people = friends + (payerIncluded ? 1 : 0);
  if (friends < 1 || people < 1) return { payerPaise: totalPaise, friendPaise: [] as number[] };
  const each = Math.floor(totalPaise / people);
  const leftover = totalPaise - each * people;
  const friendPaise = Array.from({ length: friends }, () => each);
  if (!payerIncluded) friendPaise[0] = each + leftover;
  return { payerPaise: payerIncluded ? each + leftover : 0, friendPaise };
}

/**
 * Works out a split where each friend's amount is typed in. The payer takes what is left.
 * `differencePaise` is above zero when some of the total still has no one, and below zero when the amounts are too much.
 */
export function splitCustom(totalPaise: number, friendPaise: (number | null)[], payerIncluded: boolean) {
  const left = totalPaise - friendPaise.reduce<number>((sum, paise) => sum + (paise ?? 0), 0);
  const payerPaise = payerIncluded && left > 0 ? left : 0;
  const differencePaise = left - payerPaise;
  return { payerPaise, differencePaise, ready: friendPaise.length > 0 && differencePaise === 0 && friendPaise.every((paise) => paise !== null) };
}

/**
 * An equal split of a payment that was read from a screenshot, to be saved without anyone checking it first.
 * Null unless the amount is certain, the money was really paid, and everyone has something to pay.
 */
export function splitUnchecked({ amountPaise, status }: Pick<ParsedPayment, "amountPaise" | "status">, friends: number, /** Money given is all for the friend. */ payerIncluded = true) {
  if (amountPaise === null || friends < 1 || (status !== null && status !== "success")) return null;
  const split = splitEqually(amountPaise, friends, payerIncluded);
  return split.friendPaise.every((paise) => paise > 0) ? split : null;
}

/** What people who joined a group later take on together when earlier payments are split equally with them too, and which payments that changes. */
export function splitEarlier(payments: EarlierPayment[], userIds: string[]) {
  const changed = payments.flatMap(({ paymentId, amountPaise, friends, payerIncluded, missing }) => {
    const added = missing.filter((id) => userIds.includes(id)).length;
    // They come last, so the odd paise are never theirs.
    return added ? [{ paymentId, paise: added * splitEqually(amountPaise, friends + added, payerIncluded).friendPaise.at(-1)! }] : [];
  });
  return { paymentIds: changed.map((one) => one.paymentId), paise: changed.reduce((sum, one) => sum + one.paise, 0) };
}
