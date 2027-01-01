import { expect, test } from "bun:test";
import { daysAfter, daysToGiveBack, sayDay } from "./index";

test("a day is said without its year, unless it is another one", () => {
  expect(sayDay("2027-01-15", "2027-01-01")).toBe("15 January");
  expect(sayDay("2028-02-01", "2027-12-30")).toBe("1 February 2028");
});

test("days go over the end of a month and a year", () => {
  expect(daysAfter("2027-01-30", 3)).toBe("2027-02-02");
  expect(daysAfter("2027-12-31", 1)).toBe("2028-01-01");
  expect(daysAfter("2028-03-01", -1)).toBe("2028-02-29");
});

test("a week from now and the next first of a month are offered", () => {
  expect(daysToGiveBack("2027-01-01")).toEqual({ week: "2027-01-08", first: "2027-02-01" });
  expect(daysToGiveBack("2027-12-28")).toEqual({ week: "2028-01-04", first: "2028-01-01" });
});
