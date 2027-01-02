import { daysAfter, formatRupees, LOAN_MOST_DAYS, sayDay, UNNAMED_LOAN, type Answered, type loanSchema, type LoanRequest, type Me, type Payment } from "@slashit/core";
import { and, eq, gt, inArray, isNull, lte, notExists, or } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { leaveNotice } from "./notices";
import { getPayment, saveShares } from "./payments";
import { holdLists, keepPerson, nameOf } from "./people";
import { loanRequests, notices, payments, people, shares, users } from "./schema";
import { agree, answerNotice } from "./shares";

const DAY = 86_400_000;
/** How long a friend has to answer, and after a yes, to send the money. */
const WAIT_DAYS = 3;
/** So long after a yes, the lender is asked once whether they sent it. */
const ASK_DAYS = 1;
/** How often someone can ask one friend in a day, and everyone together. */
const MOST = { friend: 3, all: 10 };
/** Those that are over are kept so long. Until then the lender can still say that they sent it. */
const KEEP_DAYS = 30;

type Row = typeof loanRequests.$inferSelect;
type Someone = { id: string; name: string };

const ago = (now: Date, days: number) => new Date(now.getTime() - days * DAY);
/** The day it is in India. The server's own clock is hours behind, so there it could still be yesterday. */
export const today = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const over = () => new HttpError(404, "no_question", "This was answered already");
const backBy = (day: string, now: Date) => `Give it back by ${sayDay(day, today(now))}`;
const someone = async (tx: Db, id: string): Promise<Someone> => (await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, id)))[0]!;

/** The request, once nobody else can change it. What is between the two is held first, as everywhere, so that nobody waits for the other. */
async function hold(tx: Db, me: Me, id: string): Promise<Row> {
  const mine = and(eq(loanRequests.id, id), or(eq(loanRequests.fromId, me.id), eq(loanRequests.toId, me.id)));
  const [found] = await tx.select().from(loanRequests).where(mine);
  if (!found) throw notFound();
  await holdLists(tx, found.fromId, found.toId);
  return (await tx.select().from(loanRequests).where(mine).for("update"))[0] ?? Promise.reject(notFound());
}

/** The day that a loan comes back, or nothing once it has. */
const openUntil = async (tx: Db, paymentId: string): Promise<string | null | undefined> => (await tx.select({ dueOn: payments.dueOn }).from(payments).innerJoin(shares, and(eq(shares.paymentId, payments.id), isNull(shares.settledAt))).where(eq(payments.id, paymentId)))[0]?.dueOn;

/** Whatever was asked or said about it before is over. */
async function move(tx: Db, { id }: Row, state: Row["state"], now: Date): Promise<void> {
  await tx.update(loanRequests).set({ state, changedAt: now }).where(eq(loanRequests.id, id));
  await tx.delete(notices).where(eq(notices.loanId, id));
}

/** Refuses a day that is over, and one that is so far away that it must be a mistake. */
function checkDay(dueOn: string, now: Date, after = today(now)) {
  if (dueOn <= after || dueOn <= today(now)) throw new HttpError(400, "invalid", after > today(now) ? "Pick a later day" : "Pick a day after today");
  if (dueOn > daysAfter(today(now), LOAN_MOST_DAYS)) throw new HttpError(400, "invalid", "Pick a day within 2 years");
}

/** Each request brings up a question on a friend's phone, so there is an end to it: after a no for a day, and after some each day. */
async function checkOften(tx: Db, me: Me, friend: Someone, paymentId: string | null, now: Date) {
  const lately = await tx.select({ toId: loanRequests.toId, paymentId: loanRequests.paymentId, state: loanRequests.state, changedAt: loanRequests.changedAt, createdAt: loanRequests.createdAt }).from(loanRequests).where(and(eq(loanRequests.fromId, me.id), or(gt(loanRequests.createdAt, ago(now, 1)), gt(loanRequests.changedAt, ago(now, 1)))));
  const asked = lately.filter((row) => row.createdAt > ago(now, 1));
  const theirs = asked.filter((row) => row.toId === friend.id && row.paymentId === paymentId);
  const refused = lately.some((row) => row.toId === friend.id && row.paymentId === paymentId && row.state === "refused" && row.changedAt > ago(now, 1));
  if (refused || theirs.length >= MOST.friend || asked.length >= MOST.all) throw new HttpError(429, "asked_today", refused || theirs.length >= MOST.friend ? `You asked ${friend.name || "them"} already. Try again tomorrow` : "You have asked a lot today. Try again tomorrow");
}

/** Asks a friend for money. Both have to have each other on their lists, because it puts "send this" on the friend's phone. */
export async function askLoan(db: Db, me: Me, { id, personId, ...wanted }: z.output<typeof loanSchema>, now: Date): Promise<LoanRequest> {
  await db.transaction(async (tx) => {
    const [friend] = await tx.select({ name: people.name, accountId: people.accountId }).from(people).where(and(eq(people.id, personId), eq(people.ownerId, me.id), isNull(people.removedAt)));
    if (!friend) throw notFound();
    if (!friend.accountId) throw new HttpError(409, "not_joined", `${friend.name} has to be your friend on SlashIt first`);
    checkDay(wanted.dueOn, now);
    await holdLists(tx, me.id, friend.accountId);
    // The same ID again means that the phone did not hear that it worked.
    const [same] = await tx.select({ fromId: loanRequests.fromId }).from(loanRequests).where(eq(loanRequests.id, id));
    if (same?.fromId === me.id) return;
    if (same || (await tx.$count(payments, eq(payments.id, id)))) throw new HttpError(409, "conflict", "Could not ask. Try again");
    if (!(await areFriends(tx, me.id, friend.accountId))) throw new HttpError(403, "not_friends", `${friend.name} has to add you as a friend first`);
    if (await tx.$count(loanRequests, and(between(me.id, friend.accountId), isNull(loanRequests.paymentId), OPEN))) throw new HttpError(409, "already_asked", `You asked ${friend.name} already. Wait for an answer, or take it back`);
    await checkOften(tx, me, { id: friend.accountId, name: friend.name }, null, now);
    await tx.insert(loanRequests).values({ id, fromId: me.id, toId: friend.accountId, ...wanted, changedAt: now, createdAt: now });
    // The day comes first in the text: a banner has no room for it in the title.
    const text = `Until ${sayDay(wanted.dueOn, today(now))}. ${wanted.note ? `${wanted.note}. ` : ""}${wanted.adjusts ? "Bills between you make it smaller" : "Bills between you don't change it"}`;
    await leaveNotice(tx, me, friend.accountId, "splits", null, now, (name) => ({ title: `${name} asks to borrow ${formatRupees(wanted.amountPaise)}`, text }), { loanId: id });
  });
  return getLoan(db, me, id);
}

const OPEN = inArray(loanRequests.state, ["asked", "accepted"]);
const between = (fromId: string, toId: string) => and(eq(loanRequests.fromId, fromId), eq(loanRequests.toId, toId));
/** Whether these two have each other on their lists. */
const areFriends = async (db: Db, a: string, b: string) => (await db.$count(people, and(isNull(people.removedAt), or(and(eq(people.ownerId, a), eq(people.accountId, b)), and(eq(people.ownerId, b), eq(people.accountId, a)))))) === 2;

/** Says yes or no to lending money, or to more time. */
export async function answerLoan(db: Db, me: Me, id: string, yes: boolean, now: Date): Promise<Answered> {
  return db.transaction(async (tx) => {
    const row = await hold(tx, me, id).catch((error) => Promise.reject(error instanceof HttpError ? over() : error));
    // A second tap must not count as an answer to what is asked next, which is whether the money was sent.
    if (row.toId !== me.id || row.state !== "asked") throw over();
    const amount = formatRupees(row.amountPaise);
    if (row.paymentId) {
      const paymentId = row.paymentId;
      const dueOn = await openUntil(tx, paymentId);
      if (!dueOn) throw over();
      await move(tx, row, yes ? "done" : "refused", now);
      if (yes) await tx.update(payments).set({ dueOn: row.dueOn, updatedAt: now }).where(eq(payments.id, paymentId));
      await leaveNotice(tx, me, row.fromId, "splits", paymentId, now, (name) => ({ title: yes ? `${name} gave you more time` : `${name} said no to more time`, text: `${row.note}, ${amount}. ${backBy(yes ? row.dueOn : dueOn, now)}` }));
      return { paymentId };
    }
    await move(tx, row, yes ? "accepted" : "refused", now);
    await leaveNotice(tx, me, row.fromId, "splits", null, now, (name) => (yes ? { title: `${name} said yes to ${amount}`, text: "You hear about it as soon as it's sent" } : { title: `${name} can't lend you ${amount}`, text: "You can ask someone else" }), yes ? { loanId: id } : {});
    return { loanId: id };
  });
}

/**
 * The lender says that the money was sent, and that makes the loan. It also counts after the time for it was over, or the borrower
 * had taken it back, because the money has moved by then. The borrower is asked whether it is right, as with every split.
 */
export async function sentLoan(db: Db, me: Me, id: string, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    const row = await hold(tx, me, id);
    if (row.toId !== me.id || row.paymentId) throw notFound();
    if (row.state === "done") return;
    if (row.state !== "accepted" && row.state !== "unsent") throw new HttpError(409, "changed", "Say yes to it first");
    const borrower = await someone(tx, row.fromId);
    const person = await keepPerson(tx, me, { name: nameOf(null, { ...borrower, phone: null }), phone: null, email: null }, borrower.id);
    const { amountPaise, dueOn, adjusts, note } = row;
    const added = await tx.insert(payments).values({ id, payerId: me.id, amountPaise, note: note ?? UNNAMED_LOAN, paidAt: now, dueOn, adjusts }).onConflictDoNothing().returning({ id: payments.id });
    if (!added.length) throw new HttpError(409, "conflict", "Could not save this loan. Ask for it again");
    await saveShares(tx, me, id, { shares: [{ personId: person.id, amountPaise }] }, now);
    await move(tx, row, "done", now);
    const [share] = await tx.select({ id: shares.id }).from(shares).where(eq(shares.paymentId, id));
    await leaveNotice(tx, me, borrower.id, "splits", id, now, (name) => ({ title: `${name} says they sent you ${formatRupees(amountPaise)}`, text: `${note ? `${note}. ` : ""}${backBy(dueOn, now)}` }), { shareIds: [share!.id] });
  });
  return getPayment(db, me, id, now);
}

/** Either of the two ends a request: whoever asked does not need it any more, or the lender does not send it after all. */
export async function dropLoan(db: Db, me: Me, id: string, now: Date, only?: Row["state"]): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await hold(tx, me, id);
    const asker = row.fromId === me.id;
    if ((only && row.state !== only) || (row.state !== "accepted" && !(row.state === "asked" && asker))) throw over();
    await move(tx, row, row.state === "asked" ? "withdrawn" : "unsent", now);
    // Before an answer, the question just goes away.
    if (row.state === "asked") return;
    const amount = formatRupees(row.amountPaise);
    if (asker) await leaveNotice(tx, me, row.toId, "splits", null, now, (name) => ({ title: `${name} does not need ${amount} any more`, text: "Did you send it already? Open this and say so" }), { loanId: id });
    else await leaveNotice(tx, me, row.fromId, "splits", null, now, (name) => ({ title: `${name} can't send ${amount} after all`, text: "You can ask someone else" }));
  });
}

/** The borrower asks for a later day. Nothing changes before the lender says yes. */
export async function askLater(db: Db, me: Me, paymentId: string, dueOn: string, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    const [loan] = await tx
      .select({ amountPaise: payments.amountPaise, note: payments.note, dueOn: payments.dueOn, adjusts: payments.adjusts, shareId: shares.id, lender: { id: users.id, name: users.name } })
      .from(payments)
      .innerJoin(shares, and(eq(shares.paymentId, payments.id), isNull(shares.settledAt)))
      .innerJoin(people, and(eq(people.id, shares.personId), eq(people.accountId, me.id)))
      .innerJoin(users, eq(users.id, payments.payerId))
      .where(eq(payments.id, paymentId));
    if (!loan?.dueOn) throw notFound();
    checkDay(dueOn, now, loan.dueOn);
    await holdLists(tx, me.id, loan.lender.id);
    if (await tx.$count(loanRequests, and(eq(loanRequests.paymentId, paymentId), OPEN))) throw new HttpError(409, "already_asked", "You asked already. Wait for the answer");
    await checkOften(tx, me, loan.lender, paymentId, now);
    const { amountPaise, adjusts } = loan;
    const note = loan.note ?? UNNAMED_LOAN;
    const id = crypto.randomUUID();
    await tx.insert(loanRequests).values({ id, fromId: me.id, toId: loan.lender.id, paymentId, amountPaise, dueOn, note, adjusts, changedAt: now, createdAt: now });
    // Nobody asks for more time to give back what they did not get.
    await agree(tx, me, [loan.shareId], true, now);
    // The day comes first: a folded notification cuts off the end, and a yes here is all that it takes.
    await leaveNotice(tx, me, loan.lender.id, "splits", paymentId, now, (name) => ({ title: `Until ${sayDay(dueOn, today(now))}? ${name} asks for more time`, text: `${note}, ${formatRupees(amountPaise)}. Without an answer, ${sayDay(loan.dueOn!, today(now))} stays` }), { loanId: id });
  });
  return getPayment(db, me, paymentId, now);
}

/** Answers a notice, whatever it asks. Says where that leads, which an older app does not look at. */
export async function answerAny(db: Db, me: Me, noticeId: string, yes: boolean, now: Date): Promise<Answered | undefined> {
  const [asked] = await db.select({ id: loanRequests.id, state: loanRequests.state }).from(notices).innerJoin(loanRequests, eq(loanRequests.id, notices.loanId)).where(and(eq(notices.id, noticeId), eq(notices.userId, me.id), eq(loanRequests.toId, me.id)));
  if (!asked) return answerNotice(db, me, noticeId, yes, now).then(() => undefined);
  if (asked.state === "asked") return answerLoan(db, me, asked.id, yes, now);
  if (asked.state !== "accepted") throw over();
  if (yes) return { paymentId: (await sentLoan(db, me, asked.id, now)).id };
  return dropLoan(db, me, asked.id, now, "accepted").then(() => undefined);
}

const ENDS = { asked: WAIT_DAYS, accepted: WAIT_DAYS, unsent: KEEP_DAYS };
const friendOf = { key: people.id, name: people.name, phone: users.phone, account: users.name, upiId: users.upiId };

/** As I see these requests. The other side is called what I call them. */
async function read(db: Db, me: Me, which: ReturnType<typeof and>): Promise<LoanRequest[]> {
  const list = [];
  for (const mine of [true, false]) {
    const [own, other] = mine ? [loanRequests.fromId, loanRequests.toId] : [loanRequests.toId, loanRequests.fromId];
    const rows = await db
      .select({ row: loanRequests, friend: { ...friendOf, id: users.id } })
      .from(loanRequests)
      .innerJoin(users, eq(users.id, other))
      .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, users.id)))
      .where(and(eq(own, me.id), isNull(loanRequests.paymentId), which));
    for (const { row: { id, amountPaise, note, dueOn, adjusts, state, changedAt }, friend } of rows) {
      // Once it is over it is only there for the lender, who may have sent the money all the same.
      if (state !== "asked" && state !== "accepted" && (state !== "unsent" || mine)) continue;
      list.push({
        id, mine, amountPaise, note, dueOn, adjusts, state,
        ends: new Date(changedAt.getTime() + ENDS[state] * DAY).toISOString(),
        friend: { key: friend.key ? `p_${friend.key}` : `u_${friend.id}`, name: nameOf(friend.name, { name: friend.account, phone: friend.phone }), upiId: mine || state === "asked" ? null : friend.upiId },
      });
    }
  }
  return list;
}

export async function getLoan(db: Db, me: Me, id: string): Promise<LoanRequest> {
  const [found] = await read(db, me, eq(loanRequests.id, id));
  if (!found) throw new HttpError(404, "not_found", "This request is over");
  return found;
}

/** What is asked between me and a friend right now. Undefined when we cannot ask each other. */
export async function loansWith(db: Db, me: Me, userId: string): Promise<LoanRequest[] | undefined> {
  if (!(await areFriends(db, me.id, userId))) return undefined;
  return read(db, me, and(OPEN, or(eq(loanRequests.fromId, userId), eq(loanRequests.toId, userId))));
}

/**
 * Ends what nobody answers, so that it holds up nothing. After a yes it asks the lender once whether the money was sent, because a
 * loan that nobody writes down is what all of this is for. Returns whether there is something new to tell anyone.
 */
export const endLoans = (db: Db, now: Date): Promise<boolean> =>
  db.transaction(async (tx) => {
    const late = await tx.select().from(loanRequests).where(and(OPEN, lte(loanRequests.changedAt, ago(now, WAIT_DAYS)))).orderBy(loanRequests.id).for("update", { skipLocked: true });
    const asked = notExists(tx.select({ id: notices.id }).from(notices).where(and(eq(notices.loanId, loanRequests.id), eq(notices.userId, loanRequests.toId))));
    const unsure = await tx.select().from(loanRequests).where(and(eq(loanRequests.state, "accepted"), lte(loanRequests.changedAt, ago(now, ASK_DAYS)), gt(loanRequests.changedAt, ago(now, WAIT_DAYS)), asked)).orderBy(loanRequests.id).for("update", { skipLocked: true });
    for (const row of late) {
      const [borrower, lender] = [await someone(tx, row.fromId), await someone(tx, row.toId)];
      const amount = formatRupees(row.amountPaise);
      await move(tx, row, row.state === "asked" ? "refused" : "unsent", now);
      if (row.paymentId) {
        const dueOn = await openUntil(tx, row.paymentId);
        if (dueOn) await leaveNotice(tx, lender, borrower.id, "splits", row.paymentId, now, (name) => ({ title: `${name} did not answer`, text: `${row.note}, ${amount}. ${backBy(dueOn, now)}` }));
      } else if (row.state === "asked") await leaveNotice(tx, lender, borrower.id, "splits", null, now, (name) => ({ title: `${name} did not answer`, text: `You asked to borrow ${amount}. You can ask someone else` }));
      else {
        await leaveNotice(tx, lender, borrower.id, "splits", null, now, (name) => ({ title: `${name} did not say that they sent ${amount}`, text: "So it does not count as borrowed. If you got it, ask them to say so" }));
        await leaveNotice(tx, borrower, lender.id, "splits", null, now, (name) => ({ title: `${amount} for ${name} is not counted`, text: "Did you send it? Open this and say so" }), { loanId: row.id });
      }
    }
    for (const row of unsure) await leaveNotice(tx, await someone(tx, row.fromId), row.toId, "splits", null, now, (name) => ({ title: `Did you send ${name} ${formatRupees(row.amountPaise)}?`, text: "Say no if you won't, and the request ends" }), { loanId: row.id });
    await tx.delete(loanRequests).where(and(inArray(loanRequests.state, ["refused", "withdrawn", "unsent", "done"]), lte(loanRequests.changedAt, ago(now, KEEP_DAYS))));
    return late.length + unsure.length > 0;
  });
