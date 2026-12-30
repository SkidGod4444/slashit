/** One open share between two people. Above zero is what the other one owes me, below zero what I owe them. */
export type OpenShare = { id: string; /** The group it was made for, or null. */ groupId: string | null; paise: number; paidAt: string };

const sum = (shares: OpenShare[]) => shares.reduce((total, { paise }) => total + paise, 0);
const oldestFirst = (a: { paidAt: string; id: string }, b: { paidAt: string; id: string }) => a.paidAt.localeCompare(b.paidAt) || a.id.localeCompare(b.id);

/**
 * Two people who owe each other cut the smaller amount on both sides, wherever it comes from. This says how much of each share
 * that takes away, never more than all of it. What is left of all shares is what one of the two has to pay in the end.
 *
 * First everything in one group is taken together, so a group where only one of the two owes something stays as it is unless
 * the other one owes something elsewhere. Then groups are cleared before what was split outside of them, and the oldest goes
 * first. Both of them get the same answer, each with their own sign.
 */
export function cutShares(shares: OpenShare[]): Map<string, number> {
  const places = [...Map.groupBy([...shares].sort(oldestFirst), (share) => share.groupId)].map(([groupId, all]) => ({ groupId, all, net: sum(all) }));
  const total = sum(shares);
  const cuts = new Map<string, number>();
  /** What is cut of the places on the side that owes more. The other side goes completely. */
  let budget = places.reduce((most, { net }) => most + (net * total <= 0 ? Math.abs(net) : 0), 0);
  // Those outside groups come last. Otherwise the order is that of the oldest share, which sorting has done already.
  for (const { all, net } of places.toSorted((a, b) => Number(a.groupId === null) - Number(b.groupId === null))) {
    const paid = net * total <= 0 ? Math.abs(net) : Math.min(budget, Math.abs(net));
    if (net * total > 0) budget -= paid;
    const left = Math.abs(net) - paid;
    const side = Math.sign(net);
    /** On the side with something left, only so much goes that this is what stays. */
    let room = all.reduce((most, { paise }) => most + (Math.sign(paise) === side ? Math.abs(paise) : 0), 0) - left;
    for (const { id, paise } of all) {
      const cut = Math.sign(paise) !== side ? Math.abs(paise) : Math.min(room, Math.abs(paise));
      if (Math.sign(paise) === side) room -= cut;
      cuts.set(id, cut);
    }
  }
  return cuts;
}
