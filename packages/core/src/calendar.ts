import { monthStart } from "./activity";

/** The days of a month in weeks that start on Sunday, with null where another month's days would be. */
export function calendarWeeks(month: string): (number | null)[][] {
  const start = monthStart(month);
  const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(start.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) => Array.from({ length: 7 }, (_, day) => cells[week * 7 + day] ?? null));
}

/** What a 12-hour clock shows for an hour of the day, and back again. */
export const to12 = (hour: number) => ({ hour: hour % 12 || 12, pm: hour >= 12 });
export const to24 = (hour: number, pm: boolean) => (hour % 12) + (pm ? 12 : 0);
