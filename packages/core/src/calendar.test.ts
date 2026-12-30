import { expect, test } from "bun:test";
import { calendarWeeks, to12, to24 } from "./calendar";

test("a month starts on the right weekday and has all its days", () => {
  const december = calendarWeeks("2026-12");
  expect(december[0]).toEqual([null, null, 1, 2, 3, 4, 5]);
  expect(december.at(-1)).toEqual([27, 28, 29, 30, 31, null, null]);
  expect(calendarWeeks("2028-02").flat().filter(Boolean)).toHaveLength(29);
});

test("a month that starts on Sunday and fills four weeks has no empty week", () => {
  expect(calendarWeeks("2026-02")).toHaveLength(4);
});

test("every hour of the day survives the 12-hour clock", () => {
  for (let hour = 0; hour < 24; hour++) {
    const clock = to12(hour);
    expect(to24(clock.hour, clock.pm)).toBe(hour);
  }
  expect(to12(0)).toEqual({ hour: 12, pm: false });
  expect(to12(12)).toEqual({ hour: 12, pm: true });
});
