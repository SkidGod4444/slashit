import { expect, test } from "bun:test";
import type { Recap } from "@slashit/core";
import { recapSeen, recapWords, seenRecap } from "./recap";

const recap: Recap = { month: "2026-12", spentPaise: 355249, splits: 14, biggest: { kind: "food", paise: 62050 } };
const now = new Date(2027, 0, 1, 12);

test("the picture says what Home says, in whole rupees", () => {
  expect(recapWords(recap, true, now)).toEqual({ heading: "I spent in December 2026", figure: "₹3,552", splits: "14", biggest: { kind: "food", value: "₹621" } });
});

test("without amounts there is not a single one left", () => {
  expect(recapWords(recap, false, now)).toEqual({ heading: "My December 2026", figure: "14 splits", splits: null, biggest: { kind: "food", value: null } });
  expect(JSON.stringify(recapWords(recap, false, now))).not.toContain("₹");
});

test("a biggest one that nobody can name is only there with its amount", () => {
  const unnamed: Recap = { ...recap, biggest: { kind: "other", paise: 62050 } };
  expect(recapWords(unnamed, true, now).biggest).toEqual({ kind: null, value: "₹621" });
  expect(recapWords(unnamed, false, now).biggest).toBeNull();
});

test("it is seen once for each month and person", () => {
  const kept = seenRecap("asha", "2026-12");
  expect(recapSeen(kept, "asha", "2026-12")).toBe(true);
  expect([recapSeen(kept, "asha", "2027-01"), recapSeen(kept, "rahul", "2026-12"), recapSeen(null, "asha", "2026-12")]).toEqual([false, false, false]);
});

test("a damaged file does not keep Home from opening", () => {
  for (const kept of ["", "{", "null", "7", "[]"]) expect([kept, recapSeen(kept, "asha", "2026-12")]).toEqual([kept, false]);
});
