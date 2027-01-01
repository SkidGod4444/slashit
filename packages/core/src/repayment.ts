import type { RepaymentReceipt } from "./api";

/** Only this person's own balances, with no account IDs or UPI IDs. A null balance cannot be marked paid. */
export type RepaymentChoice = { key: string; name: string; netPaise: number | null; shareIds: string[]; covers?: Covers; /** What else can be paid at once, such as a loan alone. */ also?: RepaymentPart[] };
export type RepaymentPart = { netPaise: number; shareIds: string[]; covers?: Covers };
/** One loan, or everything but the loans that bills do not change. Without it, it is everything. */
type Covers = "loan" | "bills";
export type RepaymentOptions = { used: boolean; choices: RepaymentChoice[] };

const normal = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** A UPI ID, when present, has already narrowed the list. Never disambiguate names by amount. */
export function matchRepayment(receipt: RepaymentReceipt, choices: RepaymentChoice[]): RepaymentChoice | null {
  const same = choices.filter((friend) => normal(friend.name) === normal(receipt.name));
  if (same.length !== 1) return null;
  const friend = same[0]!;
  const expected = receipt.received ? receipt.amountPaise : -receipt.amountPaise;
  const parts = [friend, ...(friend.also ?? [])].filter((part) => part.netPaise === expected && part.shareIds.length);
  return parts.length === 1 ? { ...friend, covers: undefined, ...parts[0]! } : null;
}
