import { expect, test } from "bun:test";
import { isCold } from "./cold";

test("winter ends by itself before the next season in India, and not by the clock of another country", () => {
  expect(isCold(new Date("2027-01-02T12:00:00+05:30"))).toBe(true);
  expect(isCold(new Date("2027-02-28T23:59:59+05:30"))).toBe(true);
  expect(isCold(new Date("2027-03-01T00:00:00+05:30"))).toBe(false);
  expect(isCold(new Date("2028-02-29T23:59:59+05:30"))).toBe(true);
  expect(isCold(new Date("2027-07-15T12:00:00+05:30"))).toBe(false);
  expect(isCold(new Date("2027-11-30T23:59:59+05:30"))).toBe(false);
  expect(isCold(new Date("2027-12-01T00:00:00+05:30"))).toBe(true);
});
