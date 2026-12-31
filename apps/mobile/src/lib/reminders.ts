import { formatRupees, type Activity } from "@slashit/core";

/** Only what this phone needs to display and open a reminder. Never store the receipt or a login token. */
export type ReminderPlan = Record<string, { splitAt: number; text: string }>;

export function repaymentPlan(activity: Activity[], muted: string[] = []): ReminderPlan {
  const debts = new Map<string, { name: string; paise: number; splitAt: number }>();
  for (const payment of activity) {
    // An old server cannot tell us if the debtor disagreed. Wait for a complete snapshot.
    if (payment.kind !== "taken" || payment.given !== false || payment.disputed !== false || !payment.splitAt) continue;
    const splitAt = Date.parse(payment.splitAt);
    if (!Number.isFinite(splitAt)) continue;
    for (const friend of payment.friends) {
      if (friend.settled || friend.claimed || muted.includes(friend.key) || friend.cutPaise === undefined) continue;
      // The cut already includes all groups and anything this friend owes in return.
      const left = friend.amountPaise - friend.cutPaise;
      if (left <= 0) continue;
      const debt = debts.get(friend.key) ?? { name: friend.name, paise: 0, splitAt };
      debt.paise += left;
      debt.splitAt = Math.min(debt.splitAt, splitAt);
      debts.set(friend.key, debt);
    }
  }
  return Object.fromEntries([...debts].map(([key, { name, paise, splitAt }]) => [
    key, { splitAt, text: `You have ${formatRupees(paise)} left to repay ${name}. Tap to check the balance.` },
  ]));
}
