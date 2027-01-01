import { periodOf, periodStart } from "./spending";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** How far ahead money can be promised back. */
export const LOAN_MOST_DAYS = 730;

/** "15 January", or "15 January 2028" when that is not this year. Both are days as in "2027-01-15", so that no time zone moves them. */
export function sayDay(day: string, today: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[month! - 1]}${year === Number(today.slice(0, 4)) ? "" : ` ${year}`}`;
}

/** So many days after another one. */
export function daysAfter(day: string, days: number): string {
  const start = periodStart(day);
  return periodOf("day", new Date(start.getFullYear(), start.getMonth(), start.getDate() + days));
}

/** The days that are offered to give money back on: a week after this one, and the next first of a month, when many get paid. */
export function daysToGiveBack(day: string): { week: string; first: string } {
  const start = periodStart(day);
  return { week: daysAfter(day, 7), first: periodOf("day", new Date(start.getFullYear(), start.getMonth() + 1, 1)) };
}
