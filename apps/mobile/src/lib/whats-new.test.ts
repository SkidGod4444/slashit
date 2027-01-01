import { expect, test } from "bun:test";
import { RELEASES, untold } from "./whats-new";

const made = [3, 2, 1].map((id) => ({ id, date: "2027-01-01", changes: [] }));
const ids = (told: string | null) => untold(told, made).map(({ id }) => id);

test("an update is told once, also to someone who skipped the one before", () => {
  expect(ids("3")).toEqual([]);
  expect(ids("2")).toEqual([3]);
  expect(ids("1")).toEqual([3, 2]);
});

test("someone who was never told anything hears only of the last one", () => {
  expect(ids(null)).toEqual([3]);
  expect(untold(null, [])).toEqual([]);
});

test("someone who went back to an older app is not told again", () => {
  expect(ids("9")).toEqual([]);
});

test("the list is in order, and everything in it has something to read", () => {
  expect(RELEASES.map(({ id }) => id)).toEqual(RELEASES.map((_, i) => RELEASES.length - i));
  expect(RELEASES.map(({ date }) => date).toSorted().toReversed()).toEqual(RELEASES.map(({ date }) => date));
  for (const { changes } of RELEASES) {
    expect(changes.length).toBeGreaterThan(0);
    for (const { title, text } of changes) {
      expect(title.length).toBeLessThanOrEqual(36); // Two lines in the small window.
      expect(text.length).toBeGreaterThan(0);
    }
  }
});
