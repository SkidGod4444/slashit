import { expect, test } from "bun:test";
import { inPeriod, periodName, underBar } from "./format";

const now = new Date(2026, 11, 31, 13);

test("periods have the names people use for them", () => {
  const names = ["2026-12-31", "2026-12-30", "2026-12-29", "2025-12-31", "w2026-12-27", "w2026-12-20", "w2026-12-13", "w2026-11-29", "2026-12", "2025-12", "2026"].map((period) => periodName(period, now));
  expect(names).toEqual(["Today", "Yesterday", "29 Dec", "31 Dec 2025", "This week", "Last week", "13 to 19 Dec", "29 Nov to 5 Dec", "December", "December 2025", "2026"]);
});

test("they also fit into a sentence", () => {
  const words = ["2026-12-31", "2026-12-29", "w2026-12-27", "w2026-12-13", "2026-12", "2025"].map((period) => inPeriod(period, now));
  expect(words).toEqual(["today", "on 29 Dec", "this week", "from 13 to 19 Dec", "in December", "in 2025"]);
});

test("a bar for a day says which weekday it was", () => {
  expect(["2026-12-31", "w2026-12-27", "2026-12", "2026"].map(underBar)).toEqual([["Thu", "31"], ["27 Dec"], ["Dec"], ["2026"]]);
});
