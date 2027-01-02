import { sameName } from "./sent-to";

/** What is known about a payment, to find out whether another one is the same. */
export type Paid = {
  amountPaise: number;
  paidAt: string;
  /** The time was read in a picture. Otherwise it is about when someone typed it in. */
  exact: boolean;
  payee: string | null;
  note: string | null;
  upiRef: string | null;
};

const MINUTE = 60_000;
/** Two apps, or an app and a bank, can show the same payment with times a little apart. */
const CLOSE = 5 * MINUTE;
/** A payment is often typed in some hours later. */
const LATER = 12 * 60 * MINUTE;
/** So many digits of a reference can be misread. */
const SLIPS = 2;

const slips = (a: string, b: string) => [...a].filter((digit, i) => digit !== b[i]).length;
const called = ({ note, payee }: Pick<Paid, "note" | "payee">) => (note ?? payee ?? "").trim().toLowerCase();

/**
 * Whether two payments are one and the same. "ref" is certain, because a bank gives a UPI reference only once.
 * "details" is a guess that someone has to confirm: the same amount can be paid twice, so it never stops anyone.
 */
export function samePayment(a: Paid, b: Paid): "ref" | "details" | null {
  const apart = Math.abs(new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime());
  if (a.upiRef && b.upiRef) {
    if (a.upiRef === b.upiRef) return "ref";
    if (slips(a.upiRef, b.upiRef) > SLIPS || !a.exact || !b.exact || apart > 0) return null;
  }
  if (a.amountPaise !== b.amountPaise) return null;
  const sameShop = !a.payee || !b.payee || sameName(a.payee, b.payee);
  if (a.exact && b.exact) return apart <= MINUTE || (apart <= CLOSE && sameShop) ? "details" : null;
  if (apart > LATER || !sameShop) return null;
  return a.exact || b.exact || called(a) === called(b) ? "details" : null;
}

type Bill = Pick<Paid, "amountPaise" | "payee" | "note">;

/** The same words typed for both. A shop alone is not enough, because people pay there for other things too. */
export const samePurpose = (a: Pick<Paid, "note">, b: Pick<Paid, "note">) => Boolean(a.note?.trim()) && a.note!.trim().toLowerCase() === b.note?.trim().toLowerCase();

/**
 * How alike two bills are, when one of them may be this month's of the other: 0 is the most, 3 is the same amount at another shop,
 * and null is not at all. Also a guess that someone has to confirm, because a price can change, and two things can cost the same.
 */
export function likeBill(a: Bill, b: Bill): 0 | 1 | 2 | 3 | null {
  const amount = a.amountPaise === b.amountPaise;
  const shop = a.payee && b.payee ? sameName(a.payee, b.payee) : null;
  if (shop || (called(a) && called(a) === called(b))) return amount ? 0 : 1;
  return amount ? (shop === null ? 2 : 3) : null;
}
