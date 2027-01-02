import { formatRupees, forTitle, titleOf, type Me, type MonthlySplit } from "@slashit/core";
import { and, desc, eq, gt, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { leaveNotice } from "./notices";
import { groupMembers, groups, monthlySplits, notices, payments, people, shares, splitMonths } from "./schema";

type Bill = typeof payments.$inferSelect;
const dayMs = 86_400_000;
const india = 330 * 60_000;
/** No phone rings before it, or from NIGHT on. */
const MORNING = 9;
const NIGHT = 21;
const local = (date: Date) => new Date(date.getTime() + india);
const monthOf = (date: Date) => local(date).toISOString().slice(0, 7);
const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** In the morning in India. Keep the original day even after the last day of February. */
function due(date: Date, day: number, months: number) {
  const here = local(date);
  const year = here.getUTCFullYear();
  const month = here.getUTCMonth() + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, last), MORNING) - india);
}

const morning = (date: Date, days: number) => new Date(Date.UTC(local(date).getUTCFullYear(), local(date).getUTCMonth(), local(date).getUTCDate() + days, MORNING) - india);
const isDay = (date: Date) => local(date).getUTCHours() >= MORNING && local(date).getUTCHours() < NIGHT;

export const expires = (askedAt: Date) => new Date(askedAt.getTime() + 30 * dayMs);

/** The same group lock as createPayment, before any lock on the bill or its repeat. */
export async function ownBill(tx: Db, me: Me, id: string) {
  const mine = and(eq(payments.id, id), eq(payments.payerId, me.id));
  const [first] = await tx.select({ groupId: payments.groupId }).from(payments).where(mine);
  if (first?.groupId) await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, first.groupId)).for("key share");
  const [bill] = await tx.select().from(payments).where(mine).for("no key update");
  if (!bill) throw notFound();
  if (first?.groupId !== bill.groupId) throw new HttpError(409, "changed", "The group changed. Open the bill again.");
  return bill;
}

/** Checks the people again on save. A question holds no shares or membership. A friend who was never in the group is not missing from it. */
export async function missingFrom(db: Db, bill: Bill, leftIds: string[], ids?: string[]) {
  const wanted = ids ? inArray(people.id, ids) : inArray(people.id, db.select({ id: shares.personId }).from(shares).where(eq(shares.paymentId, bill.id)));
  const friends = await db.select({ id: people.id, name: people.name, userId: people.accountId, gone: people.removedAt })
    .from(people).where(and(eq(people.ownerId, bill.payerId), wanted));
  const members = bill.groupId && leftIds.length ? new Set((await db.select({ id: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, bill.groupId))).map((one) => one.id)) : null;
  return friends.filter((one) => one.gone || (members && one.userId && leftIds.includes(one.userId) && !members.has(one.userId)));
}

export async function monthlyFor(db: Db, bill: Bill, now: Date): Promise<MonthlySplit | null> {
  const [rule] = await db.select({ id: monthlySplits.id, templateId: monthlySplits.templateId, nextAt: monthlySplits.nextAt, leftIds: monthlySplits.leftIds })
    .from(splitMonths).innerJoin(monthlySplits, eq(monthlySplits.id, splitMonths.repeatId)).where(eq(splitMonths.paymentId, bill.id));
  if (!rule) return null;
  const open = rule.templateId === bill.id ? await db.select().from(splitMonths)
    .where(and(eq(splitMonths.repeatId, rule.id), isNull(splitMonths.paymentId), gt(splitMonths.askedAt, new Date(now.getTime() - 30 * dayMs))))
    .orderBy(splitMonths.dueAt) : [];
  const missing = open.length ? (await missingFrom(db, bill, rule.leftIds)).map((one) => one.id) : [];
  return { templateId: rule.templateId, nextAt: rule.nextAt.toISOString(), missing, questions: open.map(({ id, dueAt, askedAt }) => ({ id, dueAt: dueAt.toISOString(), expiresAt: expires(askedAt).toISOString() })) };
}

export async function setMonthly(db: Db, me: Me, id: string, yes: boolean, now: Date) {
  await db.transaction(async (tx) => {
    const bill = await ownBill(tx, me, id);
    const [active] = await tx.select({ id: splitMonths.repeatId }).from(splitMonths).where(eq(splitMonths.paymentId, id));
    if (active) {
      if (!yes) await tx.delete(monthlySplits).where(eq(monthlySplits.id, active.id));
      return;
    }
    if (!yes) return;
    if (bill.dueOn || bill.given || bill.groupCredit || (bill.groupId && !await tx.$count(groupMembers, and(eq(groupMembers.groupId, bill.groupId), eq(groupMembers.userId, me.id)))))
      throw new HttpError(409, "cannot_repeat", "This payment cannot repeat.");
    const day = local(bill.paidAt).getUTCDate();
    // Turning on an old payment starts with the next date, never months before the switch.
    const first = due(bill.paidAt, day, 1);
    const nextAt = first > now ? first : due(now, day, due(now, day, 0) > now ? 0 : 1);
    const [rule] = await tx.insert(monthlySplits).values({ templateId: id, day, nextAt }).returning();
    await tx.insert(splitMonths).values({ repeatId: rule!.id, month: monthOf(bill.paidAt), dueAt: bill.paidAt, askedAt: now, paymentId: id });
  });
}

/** Called with the group locked, including when a vote takes the payer out. */
export async function stopGroupRepeats(tx: Db, groupId: string, payerId: string | null, now: Date) {
  const bills = await tx.select({ bill: payments, id: monthlySplits.id }).from(monthlySplits)
    .innerJoin(payments, eq(payments.id, monthlySplits.templateId))
    .where(and(eq(payments.groupId, groupId), payerId ? eq(payments.payerId, payerId) : undefined));
  for (const { id, bill } of bills) {
    await tx.delete(monthlySplits).where(eq(monthlySplits.id, id));
    await leaveNotice(tx, null, bill.payerId, "splits", bill.id, now, () => ({ title: "Monthly split stopped", text: `${titleOf(bill)} won't repeat. ${payerId ? "You're no longer in the group." : "The group was deleted."}` }));
  }
}

/** Someone left the group, or was taken out. Their own repeats end, and those of others ask about them. */
export async function memberLeft(tx: Db, groupId: string, userId: string, now: Date) {
  await stopGroupRepeats(tx, groupId, userId, now);
  const bills = tx.select({ id: payments.id }).from(payments).where(eq(payments.groupId, groupId));
  const asked = await tx.update(monthlySplits).set({ leftIds: sql`array_append(array_remove(${monthlySplits.leftIds}, ${userId}::uuid), ${userId}::uuid)` }).where(inArray(monthlySplits.templateId, bills)).returning();
  for (const rule of asked) await sayAgain(tx, rule);
}

/** They are no friends any more. Without a lock on the repeat, because an answer holds that one before it holds the list of friends. */
export async function friendsLeft(tx: Db, personIds: string[]) {
  const theirs = tx.select({ id: shares.paymentId }).from(shares).where(inArray(shares.personId, personIds));
  for (const rule of await tx.select().from(monthlySplits).where(inArray(monthlySplits.templateId, theirs))) await sayAgain(tx, rule);
}

const paidAgain = (bill: Pick<Bill, "amountPaise" | "note" | "payee" | "given">) =>
  `Paid ${formatRupees(bill.amountPaise)}${forTitle(titleOf(bill))} again?`;

async function questionTitle(tx: Db, bill: Bill, leftIds: string[]) {
  const [gone] = await missingFrom(tx, bill, leftIds);
  return gone ? `${gone.name} is no longer ${gone.gone ? "a friend" : "in the group"}. Split with the rest?` : paidAgain(bill);
}

/** What is asked already says what is true now: which bill it is about, how much it is, and who left. */
async function sayAgain(tx: Db, { id, templateId, leftIds }: typeof monthlySplits.$inferSelect) {
  const [bill] = await tx.select().from(payments).where(eq(payments.id, templateId));
  const open = tx.select({ id: splitMonths.id }).from(splitMonths).where(and(eq(splitMonths.repeatId, id), isNull(splitMonths.paymentId)));
  await tx.update(notices).set({ paymentId: templateId, title: await questionTitle(tx, bill!, leftIds) }).where(inArray(notices.monthId, open));
}

/** The next bills are made from this one. */
export async function repeatFrom(tx: Db, id: string, paymentId: string) {
  const [rule] = await tx.update(monthlySplits).set({ templateId: paymentId }).where(eq(monthlySplits.id, id)).returning();
  await sayAgain(tx, rule!);
}

/** The payer corrected a bill. */
export async function billChanged(tx: Db, id: string) {
  const [rule] = await tx.select().from(monthlySplits).where(eq(monthlySplits.templateId, id));
  if (rule) await sayAgain(tx, rule);
}

/** A bill is about to be deleted, maybe because Yes was a mistake. The next ones are made from the one before it again. Without one, the repeat ends. */
export async function stepBack(tx: Db, id: string, groupId: string | null) {
  const [rule] = await tx.select({ id: monthlySplits.id }).from(monthlySplits).where(eq(monthlySplits.templateId, id)).for("update");
  if (!rule) return;
  const [before] = await tx.select({ id: payments.id }).from(splitMonths).innerJoin(payments, eq(payments.id, splitMonths.paymentId))
    .where(and(eq(splitMonths.repeatId, rule.id), ne(payments.id, id), eq(payments.given, false), groupId ? eq(payments.groupId, groupId) : isNull(payments.groupId)))
    .orderBy(desc(splitMonths.month)).limit(1);
  if (before) await repeatFrom(tx, rule.id, before.id);
}

/** Only the server that locks the schedule asks. The next date and every missed question commit together. Nothing here runs by itself, so the first look can be in the middle of the night. What it finds then is in the list at once, and the phone rings in the morning. */
export async function checkMonthly(db: Db, now: Date) {
  const dueNow = await db.select({ id: monthlySplits.id }).from(monthlySplits).where(lte(monthlySplits.nextAt, now));
  for (const { id } of dueNow) {
    await db.transaction(async (tx) => {
      const [rule] = await tx.select().from(monthlySplits).where(and(eq(monthlySplits.id, id), lte(monthlySplits.nextAt, now))).for("update", { skipLocked: true });
      if (!rule) return;
      const [bill] = await tx.select().from(payments).where(eq(payments.id, rule.templateId));
      if (!bill) return;
      const title = await questionTitle(tx, bill, rule.leftIds);
      let nextAt = rule.nextAt;
      while (nextAt <= now) {
        const [question] = await tx.insert(splitMonths).values({ repeatId: id, month: monthOf(nextAt), dueAt: nextAt, askedAt: now, remindAt: isDay(now) ? morning(now, 3) : morning(now, morning(now, 0) > now ? 0 : 1) }).returning();
        const text = `${monthName.format(nextAt)}. Open the bill to answer.`;
        await leaveNotice(tx, null, bill.payerId, "splits", bill.id, now, () => ({ title, text }), { monthId: question!.id });
        if (!isDay(now)) await tx.update(notices).set({ pushedAt: now }).where(eq(notices.monthId, question!.id));
        nextAt = due(nextAt, rule.day, 1);
      }
      await tx.update(monthlySplits).set({ nextAt }).where(eq(monthlySplits.id, id));
    });
  }
  // One notice per month. A late check sends only the most recent reminder.
  const reminders = await db.transaction(async (tx) => {
    const waiting = await tx.select({ id: splitMonths.id, askedAt: splitMonths.askedAt, leftIds: monthlySplits.leftIds, bill: payments })
      .from(splitMonths)
      .innerJoin(monthlySplits, eq(monthlySplits.id, splitMonths.repeatId))
      .innerJoin(payments, eq(payments.id, monthlySplits.templateId))
      .where(and(lte(splitMonths.remindAt, now), isDay(now) ? undefined : lte(splitMonths.askedAt, new Date(now.getTime() - 30 * dayMs)))).orderBy(splitMonths.id).for("update", { of: splitMonths, skipLocked: true });
    for (const { id, askedAt, leftIds, bill } of waiting) {
      if (expires(askedAt) <= now) {
        await tx.delete(splitMonths).where(eq(splitMonths.id, id));
        continue;
      }
      const next = [3, 6].map((days) => morning(askedAt, days)).find((at) => at > now);
      await tx.update(splitMonths).set({ remindAt: next ?? expires(askedAt) }).where(eq(splitMonths.id, id));
      await tx.update(notices).set({ title: await questionTitle(tx, bill, leftIds), createdAt: now, seenAt: null, pushedAt: null }).where(eq(notices.monthId, id));
    }
    return waiting.length;
  });
  return dueNow.length + reminders > 0;
}
