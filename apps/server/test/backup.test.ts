import { expect, test } from "bun:test";
import { goesOn } from "../scripts/copies";

const DAY = 86_400_000;
const made = new Date("2027-01-02T07:32:06Z");
const after = (days: number) => new Date(made.getTime() + days * DAY);
const daysKept = (now: Date) => (goesOn(made, now).getTime() - made.getTime()) / DAY;

test("a copy of the database never stays longer than 90 days, however often the date is moved on", () => {
  for (let day = 0; day < 90; day++) expect(daysKept(after(day))).toBeLessThanOrEqual(90);
  expect(daysKept(after(61))).toBe(90);
  expect(daysKept(after(89))).toBe(90);
});

test("Neon is never asked for more than 30 days ahead, and never for the past", () => {
  for (let day = 0; day < 200; day++) {
    const ahead = goesOn(made, after(day)).getTime() - after(day).getTime();
    expect(ahead).toBeGreaterThan(0);
    expect(ahead).toBeLessThan(30 * DAY);
  }
});

test("a copy that is older than 90 days already goes within minutes", () => {
  expect(goesOn(made, after(120)).getTime() - after(120).getTime()).toBe(600_000);
});
