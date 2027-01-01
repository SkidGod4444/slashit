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

export type FriendTotal = {
  key: FriendKey;
  name: string;
  /** What you still have to pay them. */
  owePaise: number;
  /** What they still have to pay you. */
  owedPaise: number;
  /** Needs no paying, because both of you owe something, or because a group has settled it. */
  adjustedPaise: number;
  /** Money given that no bill has used up yet. Above zero they have yours, below zero you have theirs. */
  unusedPaise: number;
  /** One of you says it is paid, and the other has not confirmed it yet. */
  waitingPaise: number;
};

/** What is open between you and each friend from these payments, as it stands now. Largest first, and without the friends where nothing is. */
export function friendTotals(list: Activity[]): FriendTotal[] {
  const friends = new Map<FriendKey, FriendTotal & { cut: Record<Activity["kind"], number> }>();
  for (const { kind, given, friends: theirs } of list) {
    for (const { key, name, amountPaise, settled, claimed, cutPaise = 0 } of theirs) {
      if (settled) continue;
      const friend = friends.get(key) ?? { key, name, owePaise: 0, owedPaise: 0, adjustedPaise: 0, unusedPaise: 0, waitingPaise: 0, cut: { given: 0, taken: 0 } };
      friends.set(key, friend);
      friend.cut[kind] += cutPaise;
      const left = amountPaise - cutPaise;
      if (claimed) friend.waitingPaise += left;
      else if (given) friend.unusedPaise += kind === "given" ? left : -left;
      else friend[kind === "given" ? "owedPaise" : "owePaise"] += left;
    }
  }
  return [...friends.values()]
    // The same rupees are adjusted on both sides, and the other side can be from another time.
    .map(({ cut, ...friend }) => ({ ...friend, adjustedPaise: Math.max(cut.given, cut.taken) }))
    .filter((friend) => friend.owePaise || friend.owedPaise || friend.adjustedPaise || friend.unusedPaise || friend.waitingPaise)
    .sort((a, b) => b.owePaise + b.owedPaise - a.owePaise - a.owedPaise || b.adjustedPaise - a.adjustedPaise || a.name.localeCompare(b.name));
}

export function sumFriends(friends: FriendTotal[]) {
  const sum = (part: "owePaise" | "owedPaise" | "adjustedPaise") => friends.reduce((total, friend) => total + friend[part], 0);
  return { owePaise: sum("owePaise"), owedPaise: sum("owedPaise"), adjustedPaise: sum("adjustedPaise") };
}
