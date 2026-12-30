import { expect, test } from "bun:test";
import { cutShares, type OpenShare } from "./cut";

let made = 0;
const share = (groupId: string | null, rupees: number, day = ++made): OpenShare => ({ id: `s${String(++made).padStart(4, "0")}`, groupId, paise: Math.round(rupees * 100), paidAt: `2026-12-${String((day % 28) + 1).padStart(2, "0")}` });
/** What is left of each share, in rupees and with its sign. */
const left = (shares: OpenShare[]) => {
  const cuts = cutShares(shares);
  return shares.map(({ id, paise }) => (paise - Math.sign(paise) * cuts.get(id)!) / 100 + 0);
};

test("what I owe someone clears what they owe me in a group", () => {
  expect(left([share("weekend", 522.13, 1), share("weekend", 261, 2), share(null, -1000, 3)])).toEqual([0, 0, -216.87]);
  // The other way round, a part of the group stays.
  expect(left([share("weekend", 522, 1), share("weekend", 261, 2), share(null, -600, 3)])).toEqual([0, 183, 0]);
});

test("nothing is cut when only one of the two owes something", () => {
  expect(left([share("weekend", 500), share(null, 200), share("flat", 100)])).toEqual([500, 200, 100]);
  expect(cutShares([])).toEqual(new Map());
});

test("one group is taken together before anything else", () => {
  // They owe me in both groups in the end, so the flat has no part in it.
  expect(left([share("flat", 50, 1), share("weekend", 522, 2), share("weekend", -100, 3)])).toEqual([50, 422, 0]);
});

test("groups are cleared before what was split outside of them, and the oldest first", () => {
  expect(left([share(null, -300, 1), share("goa", -500, 2), share("flat", 600, 3)])).toEqual([-200, 0, 0]);
  expect(left([share("goa", -500, 5), share("home", -400, 2), share("flat", 600, 3)])).toEqual([-300, 0, 0]);
  // Even, so nothing is left anywhere.
  expect(left([share("goa", -500), share(null, 500)])).toEqual([0, 0]);
});

test("whatever there is, the total stays, nobody owes anything on both sides, and both see the same", () => {
  let seed = 7;
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
  for (let round = 0; round < 3000; round++) {
    const shares = Array.from({ length: random(9) }, () => ({ ...share([null, "a", "b", "c"][random(4)]!, 0, random(20)), paise: (random(2) ? 1 : -1) * (1 + random(50000)) }));
    const cuts = cutShares(shares);
    const rest = shares.map(({ id, paise }) => paise - Math.sign(paise) * cuts.get(id)!);
    const total = shares.reduce((all, { paise }) => all + paise, 0);
    expect(rest.reduce((all, paise) => all + paise, 0)).toBe(total);
    for (const [i, { id, paise }] of shares.entries()) {
      expect(cuts.get(id)!).toBeGreaterThanOrEqual(0);
      expect(cuts.get(id)!).toBeLessThanOrEqual(Math.abs(paise));
      expect(rest[i]! * total).toBeGreaterThanOrEqual(0);
    }
    if (!total) expect(rest.every((paise) => paise === 0)).toBe(true);
    expect(cutShares(shares.map((one) => ({ ...one, paise: -one.paise })).reverse())).toEqual(new Map([...cuts].reverse()));
  }
});
