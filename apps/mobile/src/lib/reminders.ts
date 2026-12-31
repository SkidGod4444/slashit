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

/** When the last reminder about a friend came, and when the next one is due. */
export type Times = Record<string, { last?: number; next?: number }>;
/** An iPhone keeps 64 at most, and leaves out the rest. */
const MOST = 60;
/** So many weeks someone hears from it without opening the app. Opening it starts the count again. */
const WEEKS = 4;
const HOUR = 3_600_000;

/** The same time, or 9 in the morning when that is at night. Android may bring it up to an hour late, so none is set for after 8 in the evening. */
function byDay(at: number): number {
  const time = new Date(at);
  const hour = time.getHours();
  if (hour >= 9 && hour < 20) return at;
  if (hour >= 20) time.setDate(time.getDate() + 1);
  return time.setHours(9, 0, 0, 0);
}
function weeksAfter(at: number, weeks: number): number {
  const time = new Date(at);
  return byDay(time.setDate(time.getDate() + 7 * weeks));
}

/** Three days after the oldest split, and a week after the last one. A time that was set stays, so opening the app does not put it off. */
export function timesFor(plan: ReminderPlan, before: Times, now: number): Times {
  const times: Times = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(plan)])) {
    let { last, next } = before[key] ?? {};
    // Those that were set came while the app was closed.
    for (let week = 0, first = next; first && week < WEEKS && weeksAfter(first, week) <= now; week++) last = weeksAfter(first, week);
    const again = last ? weeksAfter(last, 1) : 0;
    const debt = plan[key];
    if (debt) {
      const due = Math.max(debt.splitAt + 72 * HOUR, again);
      times[key] = { last, next: next && next > now && next >= due ? next : byDay(Math.max(due, now + HOUR)) };
      // A debt that is gone and comes back within the week must not bring a second one.
    } else if (again > now) times[key] = { last };
  }
  return times;
}

export type Reminder = { id: string; key: string; at: number; text: string };
/** What identifies ours among all that the phone has. */
export const OURS = "repay-";

/** What to hand to the phone, the soonest first. */
export const remindersFor = (plan: ReminderPlan, times: Times): Reminder[] =>
  Object.entries(plan)
    .flatMap(([key, { text }]) => Array.from({ length: WEEKS }, (_, week) => ({ id: `${OURS}${key}-${week}`, key, at: weeksAfter(times[key]!.next!, week), text })))
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
