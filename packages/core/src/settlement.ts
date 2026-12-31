/** A debt points from the person who owes money to the one who gets it. */
export type Transfer = { from: string; to: string; paise: number };
export type GroupDebt = Transfer & { id: string; title: string };
export type GroupPlan = {
  optedIn: boolean;
  votes: number;
  debts: GroupDebt[];
  transfers: (Transfer & { /** Only the person paying sees this. */ upiId?: string | null })[];
  pending: (Transfer & { id: string }) | null;
  exact: boolean;
  version: string;
};

type Balance = { id: string; paise: number };
const compare = (a: Balance, b: Balance) => Math.abs(b.paise) - Math.abs(a.paise) || a.id.localeCompare(b.id);

export function groupTotals(debts: Transfer[]): Balance[] {
  const amounts = new Map<string, number>();
  for (const { from, to, paise } of debts) {
    amounts.set(from, (amounts.get(from) ?? 0) - paise);
    amounts.set(to, (amounts.get(to) ?? 0) + paise);
  }
  return [...amounts].map(([id, paise]) => ({ id, paise })).sort(compare);
}

/**
 * Each connected set of k people who pay one another needs at least k-1 payments and sums to zero.
 * Maximise the number of zero-sum sets by ordering people to get the most zero-sum prefixes.
 * A mask stores the best last person to remove. O(n * 2^n), so cap it on large trips.
 */
function partition(rows: Balance[]): Balance[][] {
  const size = 1 << rows.length;
  const sums = new Float64Array(size);
  const best = new Uint8Array(size);
  const last = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const rest = mask & (mask - 1);
    sums[mask] = sums[rest]! + rows[31 - Math.clz32(mask ^ rest)]!.paise;
    let max = -1;
    for (let bits = mask; bits; bits &= bits - 1) {
      const bit = bits & -bits;
      const score = best[mask ^ bit]!;
      if (score > max) {
        max = score;
        last[mask] = 31 - Math.clz32(bit);
      }
    }
    best[mask] = max + Number(sums[mask] === 0);
  }
  const sets: Balance[][] = [];
  for (let mask = size - 1; mask; ) {
    if (!sums[mask]) sets.push([]);
    const index = last[mask]!;
    sets.at(-1)!.push(rows[index]!);
    mask ^= 1 << index;
  }
  return sets;
}

/** Settle exact opposites first. Pairing them never reduces the number of zero-sum sets. */
export function simplify(debts: Transfer[]) {
  const rows = groupTotals(debts).filter((one) => one.paise);
  const transfers: Transfer[] = [];
  const left: Balance[] = [];
  for (const row of rows) {
    const other = left.findIndex((one) => one.paise === -row.paise);
    if (other === -1) left.push(row);
    else {
      const [pair] = left.splice(other, 1);
      transfers.push({ from: row.paise < 0 ? row.id : pair!.id, to: row.paise > 0 ? row.id : pair!.id, paise: Math.abs(row.paise) });
    }
  }
  const exact = left.length <= 16;
  for (const set of exact ? partition(left) : [left]) {
    const pay = set.filter((one) => one.paise < 0);
    const get = set.filter((one) => one.paise > 0);
    while (pay.length) {
      const debtor = pay.sort(compare)[0]!;
      const creditor = get.sort(compare)[0]!;
      const paise = Math.min(-debtor.paise, creditor.paise);
      transfers.push({ from: debtor.id, to: creditor.id, paise });
      if (!(debtor.paise += paise)) pay.shift();
      if (!(creditor.paise -= paise)) get.shift();
    }
  }
  return { transfers, exact };
}

/**
 * A confirmed payment is a credit in the other direction. Remove every circular flow, oldest
 * shares first. Removing the same number of paise all the way around preserves everyone's net.
 * A payment between different chains can leave a credit until the next payment closes the loop.
 */
export function clearCycles(debts: GroupDebt[]) {
  const edges = debts.map((debt) => ({ ...debt }));
  const outgoing = Map.groupBy(edges, (edge) => edge.from);
  function path(from: string, target: string, seen: Set<string>): GroupDebt[] | null {
    if (from === target) return [];
    if (seen.has(from)) return null;
    seen.add(from);
    for (const edge of outgoing.get(from) ?? []) {
      if (!edge.paise) continue;
      const next = path(edge.to, target, seen);
      if (next) return [edge, ...next];
    }
    return null;
  }
  for (const edge of edges) {
    while (edge.paise) {
      const rest = path(edge.to, edge.from, new Set());
      if (!rest) break;
      const cycle = [edge, ...rest];
      const paid = Math.min(...cycle.map((one) => one.paise));
      for (const one of cycle) one.paise -= paid;
    }
  }
  return new Map(edges.map((edge, i) => [edge.id, debts[i]!.paise - edge.paise]));
}
