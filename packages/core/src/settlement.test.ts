import { expect, test } from "bun:test";
import { clearCycles, coverOf, groupTotals, simplify, type Cover, type Transfer } from "./settlement";

const edge = (from: string, to: string, paise: number) => ({ from, to, paise });
const totals = (rows: Transfer[]) => groupTotals(rows).filter((row) => row.paise);
test("chains need one payment, cycles none, and order does not depend on who looks", () => {
  const chain = [edge("a", "b", 30001), edge("b", "c", 30001)];
  expect(simplify(chain)).toEqual({ transfers: [edge("a", "c", 30001)], exact: true });
  expect(simplify([...chain, edge("c", "a", 30001)]).transfers).toEqual([]);
  expect(simplify(chain.toReversed())).toEqual(simplify(chain));
});

test("finds separate zero-sum subsets even when paying the largest first costs another transfer", () => {
  const rows = [edge("a", "x", 8), edge("b", "x", 2), edge("c", "y", 7), edge("d", "y", 5)];
  const result = simplify(rows);
  expect(result.transfers.length).toBe(4);
  expect(totals(result.transfers)).toEqual(totals(rows));
});

test("applying every payment preserves whole paise and leaves nothing open for groups of 3 to 50", () => {
  for (const n of [3, 4, 7, 12, 16, 17, 30, 50]) {
    const rows = Array.from({ length: n * 2 }, (_, i) => edge(String(i % n), String((i + 1 + Math.floor(i / n)) % n), ((i + 5) ** 3 % 977) + 1));
    const plan = simplify(rows);
    expect(plan).toEqual(simplify(rows.toReversed()));
    expect(totals(plan.transfers)).toEqual(totals(rows));
    expect(plan.transfers.length).toBeLessThan(n);
    if (n === 50) expect(plan.exact).toBe(false);
    let open = rows.map((row, i) => ({ ...row, id: String(i), title: "Trip" }));
    for (const { from, to, paise } of plan.transfers) {
      const next = [{ id: from + ":" + to, from: to, to: from, paise, title: "Credit" }, ...open];
      const paid = clearCycles(next);
      open = next.map((row) => ({ ...row, paise: row.paise - paid.get(row.id)! })).filter((row) => row.paise);
      expect(totals(open)).toEqual(totals(next));
      expect(open.every((row) => row.paise > 0 && Number.isSafeInteger(row.paise))).toBe(true);
    }
    expect(open).toEqual([]);
  }
});

test("a payment covers the direct debt first, then others on the way, and the rest is a credit", () => {
  const debts = [edge("a", "b", 300), edge("b", "c", 300), edge("a", "c", 50), edge("d", "b", 70)].map((one, i) => ({ ...one, id: String(i), title: "" }));
  expect(coverOf(debts, edge("a", "c", 50))).toEqual({ covers: [{ shareId: "2", paise: 50 }], rest: 0 });
  expect(coverOf(debts, edge("a", "c", 200))).toEqual({ covers: [{ shareId: "0", paise: 150 }, { shareId: "1", paise: 150 }, { shareId: "2", paise: 50 }], rest: 0 });
  expect(coverOf(debts, edge("a", "c", 400))).toMatchObject({ rest: 50 });
  expect(coverOf(debts, edge("a", "d", 40))).toEqual({ covers: [], rest: 40 });
});

test("payments that wait together never change a total, whatever is answered in whatever order", () => {
  let seed = 7;
  const random = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  type Share = Transfer & { id: string; held: number };
  type Waiting = Transfer & { covers: Cover[]; rest: number };
  let together = 0;
  for (let round = 0; round < 400; round++) {
    const people = 3 + random(5);
    let shares: Share[] = [];
    const waiting: Waiting[] = [];
    /** What was billed and what was really paid, which every total has to follow. */
    const facts: Transfer[] = [];
    const add = (from: string, to: string, paise: number) => shares.push({ ...edge(from, to, paise), id: `${round}-${facts.length}-${shares.length}-${random(1e6)}`, held: 0 });
    const bill = () => {
      const from = random(people);
      const debt = edge(String(from), String((from + 1 + random(people - 1)) % people), 1 + random(500));
      add(debt.from, debt.to, debt.paise);
      facts.push(debt);
    };
    const free = () => shares.flatMap(({ held, paise, ...one }) => (paise > held ? [{ ...one, paise: paise - held, title: "" }] : []));
    const plan = () => simplify([...free(), ...waiting.flatMap((one) => (one.rest ? [edge(one.to, one.from, one.rest)] : []))]).transfers;
    const send = () => {
      const [next] = plan();
      if (!next) return;
      const { covers, rest } = coverOf(free(), next);
      for (const one of covers) shares.find((share) => share.id === one.shareId)!.held += one.paise;
      waiting.push({ ...next, covers, rest });
    };
    const answer = (yes: boolean) => {
      const [one] = waiting.splice(random(waiting.length), 1);
      if (!one) return;
      for (const { shareId, paise } of one.covers) {
        const share = shares.find((share) => share.id === shareId)!;
        share.held -= paise;
        if (yes) share.paise -= paise;
      }
      if (yes) {
        if (one.rest) add(one.to, one.from, one.rest);
        facts.push(edge(one.to, one.from, one.paise));
        const loops = clearCycles(free());
        for (const share of shares) share.paise -= loops.get(share.id) ?? 0;
      }
      shares = shares.filter((share) => share.paise);
    };
    const check = () => {
      expect(shares.every((share) => share.held >= 0 && share.held <= share.paise)).toBe(true);
      expect(totals(shares)).toEqual(totals(facts));
      expect(totals([...plan(), ...waiting])).toEqual(totals(facts));
    };
    for (let i = 0; i < 6; i++) bill();
    for (let i = 0; i < 12; i++) {
      const what = random(10);
      if (what < 5) send();
      else if (what < 8) answer(random(2) === 0);
      else bill();
      if (waiting.length > 1) together++;
      check();
    }
    while (waiting.length || plan().length) {
      send();
      answer(true);
    }
    expect(shares).toEqual([]);
  }
  expect(together).toBeGreaterThan(500);
});
