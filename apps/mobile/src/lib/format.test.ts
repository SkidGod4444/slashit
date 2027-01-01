import { expect, test } from "bun:test";
import { inPeriod, monthName, periodName, underBars, whatFor } from "./format";

const now = new Date(2026, 11, 31, 13);

test("periods have the names people use for them", () => {
  const names = ["2026-12-31", "2026-12-30", "2026-12-29", "2025-12-31", "w2026-12-27", "w2026-12-20", "w2026-12-13", "w2026-11-29", "2026-12", "2025-12", "2026"].map((period) => periodName(period, now));
  expect(names).toEqual(["Today", "Yesterday", "29 Dec", "31 Dec 2025", "This week", "Last week", "13 to 19 Dec", "29 Nov to 5 Dec", "December", "December 2025", "2026"]);
});

test("they also fit into a sentence", () => {
  const words = ["2026-12-31", "2026-12-29", "w2026-12-27", "w2026-12-13", "2026-12", "2025"].map((period) => inPeriod(period, now));
  expect(words).toEqual(["today", "on 29 Dec", "this week", "from 13 to 19 Dec", "in December", "in 2025"]);
});

test("after New Year, last year's periods say their year", () => {
  const later = new Date(2027, 0, 1, 9);
  const names = ["2027-01-01", "2026-12-31", "2026-12-30", "w2026-12-27", "w2026-12-20", "w2026-12-13", "2027-01", "2026-12"].map((period) => periodName(period, later));
  expect(names).toEqual(["Today", "Yesterday", "30 Dec 2026", "This week", "Last week", "13 to 19 Dec 2026", "January", "December 2026"]);
  expect([monthName("2026-12", now), monthName("2026-12", later)]).toEqual(["December", "December 2026"]);
  // By February that week is over, and lies in both years.
  expect(periodName("w2026-12-27", new Date(2027, 1, 1))).toBe("27 Dec to 2 Jan");
});

test("below the bars, the year stands where it begins and on the first one", () => {
  expect(underBars(["2026-11", "2026-12", "2027-01", "2027-02"])).toEqual([["Nov", "2026"], ["Dec"], ["Jan", "2027"], ["Feb"]]);
  expect(underBars(["w2026-12-20", "w2026-12-27", "w2027-01-03"])).toEqual([["20 Dec", "2026"], ["27 Dec"], ["3 Jan", "2027"]]);
  expect(underBars(["2026", "2027"])).toEqual([["2026"], ["2027"]]);
  // Older bars are a swipe away, so the first one on the screen says it too.
  expect(underBars(["2026-09", "2026-10", "2026-11", "2026-12"], 2)).toEqual([["Sep", "2026"], ["Oct"], ["Nov", "2026"], ["Dec"]]);
});

test("a bar for a day says which weekday it was, and its month where that begins", () => {
  expect(underBars(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"])).toEqual([["Wed", "30 Dec"], ["Thu", "31"], ["Fri", "1 Jan"], ["Sat", "2"]]);
});

test("below an amount it says what it was for, if anyone said so", () => {
  const given = true;
  const words = [{ title: "Dinner" }, { title: "Payment to Rahul" }, { title: "Payment" }, { title: "Money given", given }, { title: "Train tickets", given }].map(whatFor);
  expect(words).toEqual(["for Dinner", "to Rahul", undefined, undefined, "for Train tickets"]);
});
