import type { Recap, SpendingKind } from "@slashit/core";
import { monthName, roundRupees } from "./format";

export type RecapWords = { heading: string; figure: string; splits: string | null; biggest: { /** Null when nothing says what it was for. */ kind: SpendingKind | null; value: string | null } | null };

/** What is on the picture of last month. Amounts are in whole rupees, as on Home. Without them, the splits are the headline. */
export function recapWords({ month, spentPaise, splits, biggest }: Recap, amounts: boolean, now: Date): RecapWords {
  const name = monthName(month, now);
  const kind = biggest.kind === "other" ? null : biggest.kind;
  if (!amounts) return { heading: `My ${name}`, figure: `${splits} splits`, splits: null, biggest: kind && { kind, value: null } };
  return { heading: `I spent in ${name}`, figure: roundRupees(spentPaise), splits: String(splits), biggest: { kind, value: roundRupees(biggest.paise) } };
}

/** What the phone keeps once someone has opened or closed the card of a month. */
export const seenRecap = (owner: string, month: string) => JSON.stringify({ owner, month });
export function recapSeen(kept: string | null, owner: string, month: string): boolean {
  try {
    const seen: { owner?: string; month?: string } | null = JSON.parse(kept ?? "null");
    return seen?.owner === owner && seen.month === month;
  } catch {
    return false;
  }
}
