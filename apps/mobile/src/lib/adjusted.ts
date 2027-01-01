import { formatRupees, type BalanceItem, type FriendTotal, type GroupMember } from "@slashit/core";

const signOf = (item: BalanceItem) => (item.direction === "owed" ? 1 : -1);
/** What is still to pay of a share, with its sign. */
export const leftOf = (item: BalanceItem) => (item.settledAt ? 0 : signOf(item) * (item.amountPaise - (item.cutPaise ?? 0)));
const sum = (list: number[]) => list.reduce((total, one) => total + one, 0);

/** What the two owe each other, and how much of it is adjusted on both sides. */
export function sidesOf(items: BalanceItem[]) {
  const open = items.filter((item) => !item.settledAt && !item.claim?.group);
  const side = (direction: BalanceItem["direction"]) => {
    const list = open.filter((item) => item.direction === direction);
    return { count: list.length, paise: sum(list.map((item) => item.amountPaise)) };
  };
  const [owed, owe] = [side("owed"), side("owe")];
  return { owed, owe, adjustedPaise: Math.min(owed.paise, owe.paise), leftPaise: owed.paise - owe.paise };
}

type Part = { label: string; paise: number; /** Whose money it was. */ side: "theirs" | "mine" | "none" };
/** Three figures about a friend that add up to what is left between the two. Once everything is paid, they look back on all of it. */
export function summaryOf(items: BalanceItem[]): [Part, Part, Part] {
  const { owed, owe, adjustedPaise } = sidesOf(items);
  if (owed.count + owe.count) return [{ label: "Spent for you", paise: owe.paise, side: "theirs" }, { label: "Owes you", paise: owed.paise, side: "mine" }, { label: "Adjusted", paise: adjustedPaise, side: "none" }];
  const all = (direction: BalanceItem["direction"]) => sum(items.filter((item) => item.direction === direction).map((item) => item.amountPaise));
  return [{ label: "Spent for you", paise: all("owe"), side: "theirs" }, { label: "You spent", paise: all("owed"), side: "mine" }, { label: "Left", paise: 0, side: "none" }];
}

/** Who has to pay whom, above the amount. When all that is left is money given, it says who has it, because nobody has to pay it. */
export function standing(name: string, paise: number, onlyGiven = false): string {
  if (!paise) return `You and ${name} are settled`;
  if (onlyGiven) return paise > 0 ? `Your money with ${name}` : `${name}'s money with you`;
  return paise > 0 ? `${name} owes you` : `You owe ${name}`;
}

export type Place = { groupId: string | null; /** Null outside of groups. */ name: string | null; netPaise: number; leftPaise: number };
/** What is open in each group and outside of them, and what is left of it. Groups come first. */
export function placesOf(items: BalanceItem[]): Place[] {
  const groups = Map.groupBy(items.filter((item) => !item.settledAt && !item.claim?.group), (item) => item.groupId ?? null);
  return [...groups]
    .map(([groupId, all]) => ({
      groupId: all[0]!.group ? groupId : null,
      name: groupId ? (all[0]!.group ?? "A group you left") : null,
      netPaise: sum(all.map((item) => signOf(item) * item.amountPaise)),
      leftPaise: sum(all.map(leftOf)),
    }))
    .sort((a, b) => Number(a.name === null) - Number(b.name === null));
}

/** Under the amount of an open share. Nothing when all of it is still to pay. */
export const cutText = (amountPaise: number, cutPaise = 0): string | undefined => (!cutPaise ? undefined : cutPaise >= amountPaise ? "adjusted" : `${formatRupees(amountPaise - cutPaise)} left`);

/** Below a friend's name, next to what is left to pay: what of it needs no paying, or not yet. */
export const aboutTotal = ({ adjustedPaise, unusedPaise, waitingPaise }: Pick<FriendTotal, "adjustedPaise" | "unusedPaise" | "waitingPaise">): string | undefined =>
  [
    adjustedPaise && `${formatRupees(adjustedPaise)} adjusted`,
    unusedPaise && (unusedPaise > 0 ? `has ${formatRupees(unusedPaise)} of yours` : `you have ${formatRupees(-unusedPaise)} of theirs`),
    waitingPaise && `${formatRupees(waitingPaise)} not confirmed yet`,
  ]
    .filter(Boolean)
    .join(", ") || undefined;

/** Next to a friend in a group: what is between you there, and whether what you owe each other elsewhere takes care of it. */
export function memberText({ netPaise, restPaise, leftPaise = netPaise }: Pick<GroupMember, "netPaise" | "restPaise" | "leftPaise">): string | undefined {
  if (!netPaise) return undefined;
  if (!restPaise) return "Paid, not confirmed yet";
  if (!leftPaise) return `${formatRupees(Math.abs(netPaise))} adjusted with what ${netPaise > 0 ? "you owe them" : "they owe you"}`;
  const words = netPaise > 0 ? "Owes you" : "You owe them";
  return leftPaise === netPaise ? words : `${words}. ${formatRupees(Math.abs(netPaise - leftPaise))} is adjusted`;
}
