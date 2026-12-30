import type { Activity, FriendKey } from "./api";

/** Null means "any". */
export type ActivityFilter = { month: string | null; kind: Activity["kind"] | null; friend: FriendKey | null; settled: boolean | null };

const MOST_MONTHS = 24;

/** "2026-12", in the phone's own time zone. */
export const monthOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
export const monthStart = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1);

/** Keeps only the matching friends inside each payment too, so that totals count their part and no one else's. */
export function filterActivity(list: Activity[], { month, kind, friend, settled }: ActivityFilter): Activity[] {
  return list
    .filter((entry) => (month === null || monthOf(new Date(entry.paidAt)) === month) && (kind === null || entry.kind === kind))
    .map((entry) => ({ ...entry, friends: entry.friends.filter((f) => (friend === null || f.key === friend) && (settled === null || f.settled === settled)) }))
    .filter((entry) => entry.friends.length > 0);
}

export function sumActivity(list: Activity[]) {
  const total = { spentPaise: 0, givenPaise: 0, givenOpenPaise: 0, takenPaise: 0, takenOpenPaise: 0 };
  for (const entry of list) {
    total.spentPaise += entry.minePaise;
    for (const { amountPaise, settled, cutPaise = 0 } of entry.friends) {
      total[`${entry.kind}Paise`] += amountPaise;
      // Nobody has to pay what is adjusted.
      if (!settled) total[`${entry.kind}OpenPaise`] += amountPaise - cutPaise;
    }
  }
  return total;
}

/** What you spent in each month, oldest first and with no gaps: from the first payment, but at least `atLeast` months. */
export function spendingByMonth(list: Activity[], now: Date, atLeast = 6): { month: string; paise: number }[] {
  const spent = new Map<string, number>();
  for (const entry of list) {
    const month = monthOf(new Date(entry.paidAt));
    spent.set(month, (spent.get(month) ?? 0) + entry.minePaise);
  }
  const known = [...spent.keys(), monthOf(now)].sort();
  const [first, last] = [monthStart(known[0]!), monthStart(known.at(-1)!)];
  const span = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1;
  const count = Math.min(Math.max(span, atLeast), MOST_MONTHS);
  return Array.from({ length: count }, (_, i) => {
    const month = monthOf(new Date(last.getFullYear(), last.getMonth() - (count - 1 - i), 1));
    return { month, paise: spent.get(month) ?? 0 };
  });
}
