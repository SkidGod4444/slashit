import { formatPhone, formatRupees, forTitle, monthStart, periodBefore, periodOf, periodStart, toWhom, unitOf, type Person } from "@slashit/core";

const full = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export const formatDateTime = (date: Date) => full.format(date);
export const formatDay = (date: Date) => day.format(date);

/** "Today", "Yesterday", or the day. */
export function nearDay(date: Date, now: Date): string {
  const start = (of: Date) => new Date(of.getFullYear(), of.getMonth(), of.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : formatDay(date);
}

/** Says what happens when nobody answers a question about a payment, if anything does. Money given is not paid but cleared. */
export const silenceText = (until: string | null | undefined, given = false) => (until ? `If you don't answer, it counts as ${given ? "cleared" : "paid"} on ${formatDay(new Date(until))}.` : undefined);

/** What a friend says is paid, or cleared when it is money given. The amount is above zero when it was for me to get. */
export function claimText(name: string, paise: number, given = false): string {
  const amount = formatRupees(Math.abs(paise));
  if (!paise) return `${name} says everything between you is paid`;
  if (given) return `${name} says the ${amount} ${paise > 0 ? "you" : "they"} gave is cleared`;
  return `${name} says ${paise > 0 ? "they paid you" : "you paid them"} ${amount}`;
}

/** "Just now", "5 min ago", "3 h ago", and the day once it is older than that. */
export function formatAgo(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)} h ago` : formatDay(date);
}

const monthLong = new Intl.DateTimeFormat("en-IN", { month: "long" });
const monthShort = new Intl.DateTimeFormat("en-IN", { month: "short" });

/** "December", or "December 2025" when it is not this year. */
export function monthName(month: string, now: Date): string {
  const start = monthStart(month);
  return start.getFullYear() === now.getFullYear() ? monthLong.format(start) : `${monthLong.format(start)} ${start.getFullYear()}`;
}
export const shortMonth = (date: Date) => monthShort.format(date).slice(0, 3);

const weekday = new Intl.DateTimeFormat("en-IN", { weekday: "short" });
const dayMonth = (date: Date, now: Date) => `${date.getDate()} ${shortMonth(date)}${date.getFullYear() === now.getFullYear() ? "" : ` ${date.getFullYear()}`}`;
function weekName(start: Date, now: Date): string {
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return `${start.getMonth() === end.getMonth() ? start.getDate() : dayMonth(start, start)} to ${dayMonth(end, now)}`;
}

/** A period by its name: "Today", "29 Dec", "This week", "20 to 26 Dec", "December" or "2026". */
export function periodName(period: string, now: Date): string {
  const unit = unitOf(period);
  const current = periodOf(unit, now);
  const start = periodStart(period);
  if (unit === "day") return period === current ? "Today" : period === periodBefore(current) ? "Yesterday" : dayMonth(start, now);
  if (unit === "week") return period === current ? "This week" : period === periodBefore(current) ? "Last week" : weekName(start, now);
  return unit === "month" ? monthName(period, now) : period;
}

/** The same in the middle of a sentence: "today", "on 29 Dec", "this week", "from 20 to 26 Dec", "in December". */
export function inPeriod(period: string, now: Date): string {
  const name = periodName(period, now);
  if (/^(Today|Yesterday|This week|Last week)$/.test(name)) return name.toLowerCase();
  return `${{ day: "on", week: "from", month: "in", year: "in" }[unitOf(period)]} ${name}`;
}

/**
 * What stands below each bar. A second line says the date of a day, and the year of a week or a month. The larger part is there
 * only where it is new: on the first bar that is on the screen, and where a month or a year begins.
 */
export function underBars(periods: string[], first = 0): [string, string?][] {
  return periods.map((period, i) => {
    const unit = unitOf(period);
    const start = periodStart(period);
    const before = i === 0 || i === first ? null : periodStart(periods[i - 1]!);
    if (unit === "year") return [period];
    if (unit === "day") return [weekday.format(start).slice(0, 3), before?.getMonth() === start.getMonth() ? String(start.getDate()) : `${start.getDate()} ${shortMonth(start)}`];
    const name = unit === "week" ? `${start.getDate()} ${shortMonth(start)}` : shortMonth(start);
    return before?.getFullYear() === start.getFullYear() ? [name] : [name, String(start.getFullYear())];
  });
}

/** Whether what was split in a payment is paid: all of it, what is still open, what nobody says is paid yet, and what is left once the rest is adjusted. */
export const paidText = (paise: number, open: number, rest: number, left = open) =>
  !open ? "paid" : !rest ? "not confirmed" : !left ? "adjusted" : left === paise ? "unpaid" : `${roundRupees(Math.abs(left))} unpaid`;

/** The same for money given, of which nothing has to be paid as long as bills use it up. */
export const givenText = (paise: number, open: number, rest: number, left: number) =>
  !open ? "cleared" : !rest ? "not confirmed" : !left ? "used up" : left === paise ? "not used yet" : `${roundRupees(left)} left`;

/** For totals and lists, where paise only get in the way. Anything under a rupee is still shown as it is. */
export const roundRupees = (paise: number) => formatRupees(Math.abs(paise) < 100 ? paise : Math.round(paise / 100) * 100);

/** What tells two friends with the same name apart. */
export const aboutPerson = ({ joined, username, phone, email }: Person) => (joined ? (username ? `@${username}` : "On SlashIt") : username ? `@${username}, request sent` : phone ? formatPhone(phone) : (email ?? "No number"));

/** "Rahul", "Rahul and Priya", or "Rahul, Priya and 2 more". */
export function nameList(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]}, ${names[1]} and ${names.length === 3 ? names[2] : `${names.length - 2} more`}`;
}

/** "₹300 for Dinner", or "₹300 to Rahul" when nobody said what it was for. */
export const amountFor = ({ amountPaise, title, given }: { amountPaise: number; title: string; given?: boolean }) =>
  `${formatRupees(amountPaise)}${given ? ` given${title === "Money given" ? "" : forTitle(title)}` : toWhom(title) ? ` to ${toWhom(title)}` : forTitle(title) || " payment"}`;

/** The same without the amount, for right below it. Nothing when nobody said what it was for. */
export const whatFor = ({ title, given }: { title: string; given?: boolean }) => (given && title === "Money given" ? undefined : toWhom(title) ? `to ${toWhom(title)}` : forTitle(title).trim() || undefined);
