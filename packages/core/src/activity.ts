import type { Activity, FriendKey } from "./api";
import { periodOf, periodStart, unitOf } from "./spending";

/** Null means "any". */
export type ActivityFilter = { /** A day, week, month or year, as in spending.ts. */ period: string | null; kind: Activity["kind"] | null; friend: FriendKey | null; settled: boolean | null };

/** "2026-12", in the phone's own time zone. */
export const monthOf = (date: Date) => periodOf("month", date);
export const monthStart = periodStart;

/** Keeps only the matching friends inside each payment too, so that totals count their part and no one else's. */
export function filterActivity(list: Activity[], { period, kind, friend, settled }: ActivityFilter): Activity[] {
  return list
    .filter((entry) => (period === null || periodOf(unitOf(period), new Date(entry.paidAt)) === period) && (kind === null || entry.kind === kind))
    .map((entry) => ({ ...entry, friends: entry.friends.filter((f) => (friend === null || f.key === friend) && (settled === null || f.settled === settled)) }))
    .filter((entry) => entry.friends.length > 0);
}

export function sumActivity(list: Activity[]) {
  const total = { spentPaise: 0, givenPaise: 0, givenOpenPaise: 0, givenUnusedPaise: 0, takenPaise: 0, takenOpenPaise: 0, takenUnusedPaise: 0 };
  for (const entry of list) {
    total.spentPaise += entry.minePaise;
    for (const { amountPaise, settled, cutPaise = 0 } of entry.friends) {
      total[`${entry.kind}Paise`] += amountPaise;
      // Nobody has to pay what is adjusted. Money given is not paid either, but used up by bills.
      if (!settled) total[`${entry.kind}${entry.given ? "Unused" : "Open"}Paise`] += amountPaise - cutPaise;
    }
  }
  return total;
}
