import { filterActivity, sumActivity } from "./activity";
import type { Activity } from "./api";
import { kindFor, type SpendingKind } from "./kind";
import { periodBefore, periodOf } from "./spending";

/** Last month in numbers. It has no title and no name of a payment in it, because either can be that of a friend, and a picture of this gets forwarded. */
export type Recap = { /** "2026-12". */ month: string; spentPaise: number; /** Bills with a part of your own. */ splits: number; /** By your own part. */ biggest: { kind: SpendingKind; paise: number } };

/** How long into a new month the last one is shown. */
const DAYS = 7;
/** With fewer splits there is nothing to show. */
const LEAST = 3;

/** The month before this one, as Home counts it, or null when there is nothing to show. */
export function recapOf(list: Activity[], now: Date): Recap | null {
  if (now.getDate() > DAYS) return null;
  const month = periodBefore(periodOf("month", now));
  const bills = filterActivity(list, { period: month, kind: null, friend: null, settled: null }).filter(({ minePaise }) => minePaise > 0);
  if (bills.length < LEAST) return null;
  const biggest = bills.reduce((most, bill) => (bill.minePaise > most.minePaise ? bill : most));
  return { month, spentPaise: sumActivity(bills).spentPaise, splits: bills.length, biggest: { kind: kindFor(biggest), paise: biggest.minePaise } };
}
