import { expect, test } from "bun:test";
import { clearCycles, groupTotals, simplify, type Transfer } from "./settlement";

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
