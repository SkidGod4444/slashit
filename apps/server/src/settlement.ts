import { createHash, randomUUID } from "node:crypto";
import { clearCycles, coverOf, fits, formatRupees, MAX_PAISE, simplify, titleOf, type Cover, type GroupDebt, type GroupPlan, type Me, type SettlementInput, type Transfer } from "@slashit/core";
import { and, eq, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { logged } from "./history";
import { leaveNotice } from "./notices";
import { holdLists, keepPerson } from "./people";
import { groupMembers, groups, groupTransfers, notices, payments, people, shares, users } from "./schema";
import { ANSWER_DAYS } from "./shares";

const changed = () => new HttpError(409, "changed", "The group balance changed. Check it again.");
type Sent = typeof groupTransfers.$inferSelect;

/** One change to a group at a time. It comes before people's lists and shares, everywhere. */
export const holdGroup = (tx: Db, id: string) => tx.select({ name: groups.name }).from(groups).where(eq(groups.id, id)).for("no key update");
/** Whether a payment waits that this member sent or got, or any at all. */
export const isWaiting = (tx: Db, id: string, userId?: string) => tx.$count(groupTransfers, and(eq(groupTransfers.groupId, id), userId ? or(eq(groupTransfers.fromId, userId), eq(groupTransfers.toId, userId)) : undefined));
export async function refuseWaiting(tx: Db, id: string, userId?: string) {
  if (await isWaiting(tx, id, userId))
    throw new HttpError(409, "group_pending", "Finish the group repayment first");
}

/** What is still open between two members, without what is on hold for a payment that waits. Nothing from outside the group is in it. */
async function openDebts(db: Db, id: string, members: Set<string>, lock: boolean): Promise<GroupDebt[]> {
  const query = db
    .select({ share: shares, from: people.accountId, payment: payments })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .where(and(eq(payments.groupId, id), isNull(shares.settledAt), isNull(shares.claimedAt)))
    .orderBy(shares.id);
  const rows = lock ? await query.for("update", { of: shares }) : await query;
  return rows
    .sort((a, b) => a.payment.paidAt.getTime() - b.payment.paidAt.getTime())
    .flatMap(({ share, from, payment }) => {
      const paise = share.amountPaise - share.groupPaidPaise - share.heldPaise;
      return from && paise && members.has(from) && members.has(payment.payerId) && share.agreed !== false ? [{ id: share.id, from, to: payment.payerId, paise, title: titleOf(payment) }] : [];
    });
}

export async function groupPlan(db: Db, me: Me, id: string, lock = false): Promise<GroupPlan> {
  const members = await db.select({ id: users.id, upiId: users.upiId, yes: groupMembers.simplify }).from(groupMembers).innerJoin(users, eq(users.id, groupMembers.userId)).where(eq(groupMembers.groupId, id)).orderBy(users.id);
  const mine = members.find((one) => one.id === me.id);
  if (!mine) throw notFound();
  const waiting = await db.select().from(groupTransfers).where(eq(groupTransfers.groupId, id)).orderBy(groupTransfers.createdAt, groupTransfers.id);
  const votes = members.filter((one) => one.yes).length;
  const active = votes === members.length && votes >= 3;
  const about = { active, votes, optedIn: mine.yes, pending: waiting.filter((one) => active || one.fromId === me.id || one.toId === me.id).map(({ id, fromId, toId, paise }) => ({ id, from: fromId, to: toId, paise })) };
  if (!active) return { ...about, debts: [], transfers: [], exact: true, version: "" };
  const debts = await openDebts(db, id, new Set(members.map((one) => one.id)), lock);
  // What waits counts as if it had arrived, so that nobody is asked for it twice.
  const credits = waiting.flatMap((one) => (one.restPaise ? [{ from: one.toId, to: one.fromId, paise: one.restPaise }] : []));
  const { transfers, exact } = simplify([...debts, ...credits]);
  const upi = new Map(members.map((one) => [one.id, one.upiId]));
  return {
    ...about,
    debts,
    exact,
    version: createHash("sha256").update(JSON.stringify([debts, waiting.map((one) => one.id), members.map((one) => one.id)])).digest("hex"),
    transfers: transfers.map((one) => (one.from === me.id ? { ...one, upiId: upi.get(one.to) ?? null } : one)),
  };
}

/** What paid more than there was to settle on the way is kept as money given, never as a new expense. A later payment uses it up. */
async function credit(tx: Db, groupId: string, transfer: Transfer, now: Date) {
  const [recipient] = await tx.select({ name: users.name }).from(users).where(eq(users.id, transfer.to));
  const person = await keepPerson(tx, { id: transfer.from }, { name: recipient!.name, phone: null, email: null }, transfer.to);
  for (let left = transfer.paise; left > 0; left -= MAX_PAISE) {
    const amountPaise = Math.min(left, MAX_PAISE);
    const paymentId = randomUUID();
    await tx.insert(payments).values({ id: paymentId, payerId: transfer.from, paidAt: now, amountPaise, groupId, note: "Group repayment", given: true, groupCredit: true });
    await logged(tx, transfer.from, now, eq(shares.paymentId, paymentId), () => tx.insert(shares).values({ paymentId, personId: person.id, position: 0, amountPaise, agreed: true }));
  }
}

/** Puts parts of shares on hold, lets go of them, or settles them. `held` is what changes about the hold. */
async function change(tx: Db, actorId: string | null, now: Date, covers: Cover[], held: 1 | 0 | -1, paid: boolean) {
  if (!covers.length) return;
  await logged(tx, actorId, now, inArray(shares.id, covers.map((one) => one.shareId)), async () => {
    for (const { shareId, paise } of covers)
      await tx
        .update(shares)
        .set({
          ...(held ? { heldPaise: sql`${shares.heldPaise} + ${held * paise}` } : {}),
          ...(paid ? { groupPaidPaise: sql`${shares.groupPaidPaise} + ${paise}`, agreed: true, settledAt: sql`CASE WHEN ${shares.groupPaidPaise} + ${paise} = ${shares.amountPaise} THEN ${now.toISOString()}::timestamptz END` } : {}),
        })
        .where(eq(shares.id, shareId));
  }, { group: true });
}

/** Whoever has a part in these shares. */
async function peopleIn(tx: Db, covers: Cover[]): Promise<string[]> {
  const rows = covers.length ? await tx.select({ payerId: payments.payerId, friendId: people.accountId }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).innerJoin(people, eq(people.id, shares.personId)).where(inArray(shares.id, covers.map((one) => one.shareId))) : [];
  return rows.flatMap((row) => [row.payerId, ...(row.friendId ? [row.friendId] : [])]);
}

/** Settles what goes round in a circle. It changes nobody's total. */
async function clearLoops(tx: Db, debts: GroupDebt[], now: Date): Promise<Cover[]> {
  const covers = [...clearCycles(debts)].flatMap(([shareId, paise]) => (paise ? [{ shareId, paise }] : []));
  await change(tx, null, now, covers, 0, true);
  return covers;
}

const getSent = async (tx: Db, groupId: string, id: string) => (await tx.select().from(groupTransfers).where(and(eq(groupTransfers.id, id), eq(groupTransfers.groupId, groupId))))[0];
/** It leaves every share as it was. The question about it goes away with it. */
export async function letGo(tx: Db, actorId: string | null, sent: Sent, now: Date) {
  await change(tx, actorId, now, sent.covers, -1, false);
  await tx.delete(groupTransfers).where(eq(groupTransfers.id, sent.id));
}

/**
 * Everything someone can do about the group's repayments. A payment that waits holds only the parts of the shares that it covers,
 * worked out when it was sent. So confirming it depends on nothing that happened since: not on new bills, votes or members.
 */
export async function settleGroup(db: Db, me: Me, id: string, input: SettlementInput, now: Date) {
  await db.transaction(async (tx) => {
    const [group] = await holdGroup(tx, id);
    const mine = and(eq(groupMembers.groupId, id), eq(groupMembers.userId, me.id));
    if (!group || !(await tx.$count(groupMembers, mine))) throw notFound();
    const { name } = group;
    if (input.action === "vote") return void (await tx.update(groupMembers).set({ simplify: input.yes }).where(mine));

    if (input.action === "answer") {
      const sent = await getSent(tx, id, input.id);
      if (!sent) throw changed();
      const { fromId, toId, paise, restPaise } = sent;
      if (me.id !== toId && (input.yes || me.id !== fromId)) throw notFound();
      if (!input.yes) {
        await letGo(tx, me.id, sent, now);
        await leaveNotice(tx, me, me.id === toId ? fromId : toId, "paid", null, now, (who) => (me.id === toId ? { title: `${who} did not get ${formatRupees(paise)}`, text: `Nothing counts as paid in ${name}` } : { title: `${who} took back ${formatRupees(paise)}`, text: `They had marked it as paid to you in ${name}` }), { groupId: id });
        return;
      }
      await holdLists(tx, fromId);
      // All at once and in the order of their ID, as everywhere.
      await tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).where(and(eq(payments.groupId, id), isNull(shares.settledAt))).orderBy(shares.id).for("update", { of: shares });
      await change(tx, me.id, now, sent.covers, -1, true);
      if (restPaise) await credit(tx, id, { from: fromId, to: toId, paise: restPaise }, now);
      await tx.delete(groupTransfers).where(eq(groupTransfers.id, sent.id));
      const { debts } = await groupPlan(tx, me, id, true);
      const covers = [...sent.covers, ...(await clearLoops(tx, debts, now))];
      for (const who of new Set([fromId, ...(await peopleIn(tx, covers))])) await leaveNotice(tx, me, who, "paid", null, now, (by) => ({ title: `${by} got ${formatRupees(paise)}`, text: `It is settled in ${name}` }), { groupId: id });
      return;
    }

    // The phone tries again when the answer got lost.
    const before = input.action === "paid" && input.id ? await getSent(tx, id, input.id) : undefined;
    if (before && input.action === "paid") {
      if (before.fromId === me.id && before.toId === input.to && before.paise === input.paise) return;
      throw changed();
    }
    const plan = await groupPlan(tx, me, id, true);
    if (input.action === "clear") {
      if (!plan.debts.length || plan.transfers.length || plan.pending.length || plan.version !== input.version) throw changed();
      const covers = await clearLoops(tx, plan.debts, now);
      for (const who of new Set(await peopleIn(tx, covers))) await leaveNotice(tx, me, who, "paid", null, now, () => ({ title: name, text: "Everyone was even, so the open shares are settled" }), { groupId: id });
      return;
    }
    const sent = { from: me.id, to: input.to, paise: input.paise };
    const same = plan.transfers.some((one) => one.from === sent.from && one.to === sent.to && one.paise === sent.paise);
    if (!same && (plan.version === input.version || !fits(plan.transfers, sent))) throw changed();
    const { covers, rest } = coverOf(plan.debts, sent);
    await change(tx, me.id, now, covers, 1, false);
    const [{ id: transferId }] = (await tx.insert(groupTransfers).values({ id: input.id, groupId: id, fromId: me.id, toId: input.to, paise: input.paise, covers, restPaise: rest, createdAt: now }).returning({ id: groupTransfers.id })) as [{ id: string }];
    await leaveNotice(tx, me, input.to, "paid", null, now, (who) => ({ title: `${who} says they paid you ${formatRupees(input.paise)}`, text: `Did it arrive? Answer in ${name}` }), { groupId: id, transferId });
  });
}

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);
/**
 * Asks again about payments in a group that nobody has confirmed, after 3 days and after 6, and about votes. Then it lets go of the payments,
 * and nothing counts as paid: only the one who got the money can know. Returns whether there is something new to tell anyone.
 */
export async function endTransfers(db: Db, now: Date): Promise<boolean> {
  const late = await db.select({ id: groupTransfers.id, groupId: groupTransfers.groupId }).from(groupTransfers).where(lte(groupTransfers.createdAt, daysAgo(now, ANSWER_DAYS)));
  for (const { id, groupId } of late)
    await db.transaction(async (tx) => {
      const [group] = await holdGroup(tx, groupId);
      const sent = group && (await getSent(tx, groupId, id));
      if (!sent) return; // Someone has just answered.
      await letGo(tx, null, sent, now);
      const [silent] = await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, sent.toId));
      await leaveNotice(tx, silent!, sent.fromId, "paid", null, now, (who) => ({ title: `${who} did not confirm ${formatRupees(sent.paise)}`, text: `So it does not count as paid in ${group.name}. Ask them, then mark it again` }), { groupId });
    });
  const reminded = await db.update(notices).set({ createdAt: now, seenAt: null, pushedAt: null }).where(and(or(isNotNull(notices.transferId), isNotNull(notices.voteId)), lt(notices.createdAt, daysAgo(now, 3)))).returning({ id: notices.id });
  return late.length + reminded.length > 0;
}
