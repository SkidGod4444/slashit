import { formatPhone, formatRupees, monthStart, type Person } from "@slashit/core";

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
export function monthName(month: string): string {
  const start = monthStart(month);
  return start.getFullYear() === new Date().getFullYear() ? monthLong.format(start) : `${monthLong.format(start)} ${start.getFullYear()}`;
}
export const shortMonth = (date: Date) => monthShort.format(date).slice(0, 3);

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

/** "₹300 for Dinner". The server calls a payment without a note or a shop "Payment". */
export const amountFor = ({ amountPaise, title, given }: { amountPaise: number; title: string; given?: boolean }) =>
  given ? `${formatRupees(amountPaise)} given${title === "Money given" ? "" : ` for ${title}`}` : title === "Payment" ? `${formatRupees(amountPaise)} payment` : `${formatRupees(amountPaise)} for ${title}`;
