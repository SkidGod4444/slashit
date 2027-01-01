import { formatRupees, type BalanceItem, type Friend, type FriendTotal, type GroupMember, type Payment } from "@slashit/core";

const signOf = (item: BalanceItem) => (item.direction === "owed" ? 1 : -1);
/** What is still to pay of a share, with its sign. */
export const leftOf = (item: BalanceItem) => (item.settledAt ? 0 : signOf(item) * (item.amountPaise - (item.cutPaise ?? 0)));
const sum = (list: number[]) => list.reduce((total, one) => total + one, 0);

/** A loan that bills do not change. It stays whole until it is given back, so it never goes into one sum with the rest. */
const isApart = (item: BalanceItem) => item.loan?.adjusts === false && !item.settledAt;

/**
 * What a friend's page is about: everything between the two but the loans that stay apart, which are paid one by one. Only
 * when nothing else is open, it is about those, as long as they go the same way.
 */
export function partsOf(items: BalanceItem[]): { main: BalanceItem[]; apart: BalanceItem[] } {
  const loans = items.filter(isApart);
  const rest = items.filter((item) => !isApart(item));
  if (!loans.length || rest.some((item) => !item.settledAt)) return { main: rest, apart: loans };
  const shown = loans.filter((item) => item.direction === loans[0]!.direction);
  return { main: [...shown, ...rest], apart: loans.filter((item) => !shown.includes(item)) };
}

/** What nobody says is paid yet, with its sign. */
export const restOf = (items: BalanceItem[]) => sum(items.filter((item) => !item.settledAt && !item.claim).map((item) => signOf(item) * item.amountPaise));

/** Whether all that is left is money that one gave the other, and no bill or loan. */
export function onlyGivenIn(items: BalanceItem[]): boolean {
  const left = items.filter(leftOf);
  return left.length > 0 && left.every((item) => item.given === true);
}

/** What you have to pay a friend, and what they have to pay you. It is one of the two, unless a loan stays apart from the rest. */
export function owesOf({ restPaise, apart = { owePaise: 0, owedPaise: 0 } }: Pick<Friend, "restPaise" | "apart">): { owePaise: number; owedPaise: number } {
  const rest = restPaise + apart.owePaise - apart.owedPaise;
  return { owePaise: apart.owePaise + Math.max(0, -rest), owedPaise: apart.owedPaise + Math.max(0, rest) };
}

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
  const open = items.filter((item) => !item.settledAt && !item.claim?.group);
  const lent = (list: BalanceItem[], direction: BalanceItem["direction"]) => list.some((item) => item.direction === direction) && list.every((item) => item.direction !== direction || item.loan);
  if (owed.count + owe.count) return [{ label: lent(open, "owe") ? "Lent you" : "Spent for you", paise: owe.paise, side: "theirs" }, { label: "Owes you", paise: owed.paise, side: "mine" }, { label: "Adjusted", paise: adjustedPaise, side: "none" }];
  const all = (direction: BalanceItem["direction"]) => sum(items.filter((item) => item.direction === direction).map((item) => item.amountPaise));
  return [{ label: lent(items, "owe") ? "Lent you" : "Spent for you", paise: all("owe"), side: "theirs" }, { label: lent(items, "owed") ? "You lent" : "You spent", paise: all("owed"), side: "mine" }, { label: "Left", paise: 0, side: "none" }];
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

/**
 * Below the bar of a payment: what is still to pay of it. What is adjusted needs no paying, and what someone only says is paid
 * still does. Nobody is told what two others adjust between them, so of a friend's bill it says only what is left for me.
 */
export function leftText({ payer, shares }: Pick<Payment, "payer" | "shares">): string {
  const about = payer.isMe ? shares : shares.filter((share) => share.isMe);
  const settled = (list: typeof shares) => list.filter((share) => share.settledAt);
  const rupees = (list: typeof shares) => formatRupees(sum(list.map((share) => share.amountPaise)));
  const left = sum(about.map((share) => (share.settledAt ? 0 : share.amountPaise - (share.cutPaise ?? 0))));
  const whole = about.every((share) => !share.settledAt && !share.cutPaise);
  if (!shares.length) return "Nothing to pay back";
  if (!payer.isMe && about.length) {
    if (settled(about).length === about.length) return `Your ${rupees(about)} is paid`;
    return !left ? "Nothing left for you to pay" : whole ? `Your ${rupees(about)} is left to pay` : `${formatRupees(left)} of your ${rupees(about)} left to pay`;
  }
  if (settled(shares).length === shares.length) return `All ${rupees(shares)} paid back`;
  if (!about.length) return `${rupees(settled(shares))} of ${rupees(shares)} paid back`;
  return !left ? "Nothing left to pay back" : whole ? `${rupees(shares)} left to pay back` : `${formatRupees(left)} of ${rupees(shares)} left to pay back`;
}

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
