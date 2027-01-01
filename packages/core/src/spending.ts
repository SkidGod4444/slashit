import type { Activity, FriendKey, GroupBill } from "./api";

/** What the bars can stand for. */
export type Unit = "day" | "week" | "month" | "year";
export const UNITS: Unit[] = ["day", "week", "month", "year"];
export type Spent = { period: string; paise: number };
/** What the bars and the kinds are made of. `minePaise` is the part that counts. */
export type Counted = Pick<Activity, "title" | "paidAt" | "minePaise">;

const two = (part: number) => String(part).padStart(2, "0");
const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** The day, week, month or year of a date, in the phone's own time zone: "2026-12-31", "w2026-12-27" for the week from that Sunday, "2026-12" or "2026". */
export function periodOf(unit: Unit, date: Date): string {
  if (unit === "week") return `w${dayOf(new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay()))}`;
  return dayOf(date).slice(0, { day: 10, month: 7, year: 4 }[unit]);
}
export const unitOf = (period: string): Unit => (period[0] === "w" ? "week" : period.length === 4 ? "year" : period.length === 7 ? "month" : "day");
export function periodStart(period: string): Date {
  const [year, month = 1, day = 1] = period.replace("w", "").split("-").map(Number);
  return new Date(year!, month - 1, day);
}

/** The one that many steps away. Steps are taken in the calendar, because not every day has 24 hours. */
function step(period: string, by: number): string {
  const unit = unitOf(period);
  const start = periodStart(period);
  const [year, month, day] = [start.getFullYear(), start.getMonth(), start.getDate()];
  return periodOf(unit, unit === "year" ? new Date(year + by, 0, 1) : unit === "month" ? new Date(year, month + by, 1) : new Date(year, month, day + by * (unit === "week" ? 7 : 1)));
}
export const periodBefore = (period: string) => step(period, -1);

function sums(unit: Unit, list: Counted[]): Map<string, number> {
  const spent = new Map<string, number>();
  for (const { paidAt, minePaise } of list) {
    const period = periodOf(unit, new Date(paidAt));
    spent.set(period, (spent.get(period) ?? 0) + minePaise);
  }
  return spent;
}

/** At least as many as fit the screen, and few enough to swipe through. A wrong year must not make a thousand. */
const BARS: Record<Unit, { least: number; most: number }> = { day: { least: 7, most: 31 }, week: { least: 6, most: 26 }, month: { least: 6, most: 24 }, year: { least: 3, most: 10 } };

/** What you spent in each day, week, month or year, oldest first and with no gaps, from the first payment to now. */
export function spendingBy(unit: Unit, list: Counted[], now: Date): Spent[] {
  const spent = sums(unit, list);
  const known = [...spent.keys(), periodOf(unit, now)].sort();
  const { least, most } = BARS[unit];
  const bars: Spent[] = [];
  for (let period = known.at(-1)!; bars.length < most && (bars.length < least || period >= known[0]!); period = periodBefore(period)) bars.unshift({ period, paise: spent.get(period) ?? 0 });
  return bars;
}

/** The smaller parts of a period: the months of a year, and the days of a month or a week. A day has none. */
export function within(period: string, list: Counted[]): Spent[] {
  const unit = unitOf(period);
  if (unit === "day") return [];
  const small = unit === "year" ? "month" : "day";
  const spent = sums(small, list.filter((entry) => periodOf(unit, new Date(entry.paidAt)) === period));
  const end = step(period, 1);
  const parts: Spent[] = [];
  for (let part = periodOf(small, periodStart(period)); periodStart(part) < periodStart(end); part = step(part, 1)) parts.push({ period: part, paise: spent.get(part) ?? 0 });
  return parts;
}

/** The first one whose words are in what a payment was for, or in the name of the shop that got it, is its kind. */
const WORDS = {
  food: "food|lunch|dinner|breakfast|brunch|snacks?|pizza|burgers?|biryani|momos?|dosa|thali|maggi|mess|canteen|restaurant|dhaba|swiggy|zomato|dominos?|mcdonalds?|kfc|chai|coffee|cafe|tea|juice|ice ?cream|cake|bakery|sweets",
  shopping: "grocer\\w*|shopping|shoes|clothes|kitchen|market|supermarket|kirana|milk|vegetables|fruits?|blinkit|zepto|instamart|bigbasket|dmart|amazon|flipkart|myntra|meesho|gifts?",
  rides: "cabs?|cars?|rides?|petrol|diesel|fuel|uber|ola|rapido|autos?|taxi|metro|bus|parking|toll",
  trips: "trips?|travel|tour|hotels?|stay|vacation|holidays?|flights?|trains?|irctc|goa|trek\\w*|tickets?",
  home: "rent|flat|room|home|house|hostel|pg|maid|electricity|wifi|internet|broadband|recharge|gas|water|bills?|jio|airtel",
  fun: "movies?|films?|netflix|hotstar|spotify|concerts?|part(?:y|ies)|gam(?:e|es|ing)|cricket|football|turf|badminton|bowling|club|pub|bar|drinks?|beer|birthday|bday|gym",
  health: "medicines?|meds|doctor|pharmacy|chemist|hospital|clinic|dentist|tests?",
};
export type SpendingKind = keyof typeof WORDS | "other";
const FINDERS = (Object.keys(WORDS) as (keyof typeof WORDS)[]).map((kind) => [kind, new RegExp(`(?:^|[^a-z])(?:${WORDS[kind]})(?![a-z])`)] as const);
export function kindOf(title: string): SpendingKind {
  const plain = title.toLowerCase();
  return FINDERS.find(([, finder]) => finder.test(plain))?.[0] ?? "other";
}

/** Your own part of each kind, the largest first. What has no name that says enough comes last. */
export function whatFor(list: Counted[]): { kind: SpendingKind; paise: number; count: number }[] {
  const kinds = [...Map.groupBy(list.filter((entry) => entry.minePaise > 0), (entry) => kindOf(entry.title))];
  return kinds
    .map(([kind, entries]) => ({ kind, paise: entries.reduce((sum, entry) => sum + entry.minePaise, 0), count: entries.length }))
    .sort((a, b) => Number(a.kind === "other") - Number(b.kind === "other") || b.paise - a.paise);
}

/** Who paid your part at the till: you, with a key of null, and each friend. */
export function whoPaid(list: Activity[]): { key: FriendKey | null; name: string | null; paise: number }[] {
  const parts = new Map<FriendKey | null, { key: FriendKey | null; name: string | null; paise: number }>();
  for (const { kind, minePaise, friends } of list) {
    if (!minePaise) continue;
    const friend = kind === "taken" ? friends[0]! : null;
    const part = parts.get(friend?.key ?? null) ?? { key: friend?.key ?? null, name: friend?.name ?? null, paise: 0 };
    parts.set(part.key, { ...part, paise: part.paise + minePaise });
  }
  return [...parts.values()].sort((a, b) => Number(a.key !== null) - Number(b.key !== null) || b.paise - a.paise);
}

/** How your own spending comes together: what you paid for bills, less what of it is for friends, plus your part of what they paid. Money given is no bill. */
export function addsUp(list: Activity[]) {
  const sum = { paidPaise: 0, friendsPaise: 0, byFriendsPaise: 0, spentPaise: 0 };
  for (const { kind, given, totalPaise, minePaise } of list) {
    if (given) continue;
    if (kind === "given") {
      sum.paidPaise += totalPaise;
      sum.friendsPaise += totalPaise - minePaise;
    } else sum.byFriendsPaise += minePaise;
    sum.spentPaise += minePaise;
  }
  return sum;
}

/** What a group spent in a period, or in all without one: the bills, their sum, and what each one paid and what their own part is. You come first, and then the largest part. */
export function groupSpent<Bill extends GroupBill>(people: { isMe: boolean }[], all: Bill[], period: string | null) {
  const bills = all.filter((bill) => period === null || periodOf(unitOf(period), new Date(bill.paidAt)) === period);
  const each = people.map(({ isMe }, who) => ({ who, isMe, paidPaise: 0, partPaise: 0 }));
  for (const { payer, amountPaise, parts } of bills) {
    each[payer]!.paidPaise += amountPaise;
    for (const { who, paise } of parts) each[who]!.partPaise += paise;
  }
  return {
    bills,
    spentPaise: bills.reduce((sum, bill) => sum + bill.amountPaise, 0),
    each: each.filter((one) => one.paidPaise || one.partPaise).sort((a, b) => Number(b.isMe) - Number(a.isMe) || b.partPaise - a.partPaise || b.paidPaise - a.paidPaise),
  };
}

/** How many days a period has, or has had so far when it is not over. */
export function daysIn(period: string, now: Date): number {
  const start = periodStart(period);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const next = periodStart(step(period, 1));
  const end = start < tomorrow && tomorrow < next ? tomorrow : next;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}
