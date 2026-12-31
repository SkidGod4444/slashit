import { createHash, randomUUID } from "node:crypto";
import { clearCycles, formatRupees, MAX_PAISE, simplify, titleOf, type GroupDebt, type GroupPlan, type Me, type SettlementInput, type Transfer } from "@slashit/core";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { logged } from "./history";
import { leaveNotice } from "./notices";
import { holdLists, keepPerson } from "./people";
import { groupMembers, groups, payments, people, shares, users } from "./schema";

const changed = () => new HttpError(409, "changed", "The group balance changed. Check it again.");
const member = (id: string, userId: string) => and(eq(groupMembers.groupId, id), eq(groupMembers.userId, userId));
type Pending = NonNullable<typeof groups.$inferSelect.pending>;

/** Only open shares where both people still belong to the group. No outside balances enter the list. */
async function obligations(db: Db, id: string, members: Set<string>, pending: Pending | null, lock: boolean) {
  const query = db.select({ share: shares, from: people.accountId, payment: payments })
    .from(shares).innerJoin(people, eq(people.id, shares.personId)).innerJoin(payments, eq(payments.id, shares.paymentId))
    .where(and(eq(payments.groupId, id), isNull(shares.settledAt), isNull(shares.claimedAt),
      pending ? inArray(shares.id, pending.shareIds) : undefined))
    .orderBy(shares.id);
  const rows = lock ? await query.for("update", { of: shares }) : await query;
  const debts: GroupDebt[] = [];
  for (const { share, from, payment } of rows.sort((a, b) => a.payment.paidAt.getTime() - b.payment.paidAt.getTime())) {
    if (!from || !members.has(from) || !members.has(payment.payerId) || share.agreed === false || share.reserved !== !!pending) continue;
    debts.push({ id: share.id, from, to: payment.payerId, paise: share.amountPaise - share.groupPaidPaise, title: titleOf(payment) });
  }
  return debts;
}

export async function groupPlan(db: Db, me: Me, id: string, pending: Pending | null, lock = false): Promise<GroupPlan> {
  const members = await db.select({ id: users.id, upiId: users.upiId, yes: groupMembers.simplify }).from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId)).where(eq(groupMembers.groupId, id)).orderBy(users.id);
  const mine = members.find((one) => one.id === me.id);
  if (!mine) throw notFound();
  const votes = members.filter((one) => one.yes).length;
  const optedIn = mine.yes;
  if (votes !== members.length || votes < 3) return { votes, optedIn, debts: [], transfers: [], exact: true, pending: null, version: "" };
  const debts = await obligations(db, id, new Set(members.map((one) => one.id)), pending, lock);
  const { transfers, exact } = simplify(debts);
  const upi = new Map(members.map((one) => [one.id, one.upiId]));
  const version = createHash("sha256").update(JSON.stringify([debts, members.map((one) => one.id)])).digest("hex");
  return {
    votes, optedIn, debts, exact, version,
    pending: pending && { id: pending.id, from: pending.from, to: pending.to, paise: pending.paise },
    transfers: transfers.map((one) => one.from === me.id && !pending ? { ...one, upiId: upi.get(one.to) ?? null } : one),
  };
}

/** A transfer between separate chains may be a credit until another member pays.
 * Record just the unused part as money given, never as a new expense. */
async function credit(tx: Db, groupId: string, transfer: Transfer, now: Date) {
  const [recipient] = await tx.select({ name: users.name }).from(users).where(eq(users.id, transfer.to));
  const person = await keepPerson(tx, { id: transfer.from }, { name: recipient!.name, phone: null, email: null }, transfer.to);
  for (let left = transfer.paise; left > 0; left -= MAX_PAISE) {
    const amountPaise = Math.min(left, MAX_PAISE);
    const paymentId = randomUUID();
    await tx.insert(payments).values({ id: paymentId, payerId: transfer.from, paidAt: now, amountPaise, groupId, note: "Group repayment", given: true, groupCredit: true });
    await logged(tx, transfer.from, now, eq(shares.paymentId, paymentId), () =>
      tx.insert(shares).values({ paymentId, personId: person.id, position: 0, amountPaise, agreed: true }));
  }
}

async function apply(tx: Db, id: string, debts: GroupDebt[], received: Transfer | null, now: Date) {
  const edges = received ? [{ id: "credit", from: received.to, to: received.from, paise: received.paise, title: "" }, ...debts] : debts;
  const paid = clearCycles(edges);
  if (received) {
    const left = received.paise - paid.get("credit")!;
    if (left) await credit(tx, id, { ...received, paise: left }, now);
  }
  const ids = debts.map((one) => one.id);
  await logged(tx, received?.to ?? null, now, inArray(shares.id, ids), async () => {
    await tx.update(shares).set({ reserved: false }).where(inArray(shares.id, ids));
    for (const one of debts) {
      const amount = paid.get(one.id)!;
      if (!amount) continue;
      await tx.update(shares).set({
        groupPaidPaise: sql`${shares.groupPaidPaise} + ${amount}`, agreed: true,
        ...(amount === one.paise ? { settledAt: now } : {}),
      }).where(eq(shares.id, one.id));
    }
  }, { group: true });
}

/** Serialise the group's actions. A pending claim names the exact shares it can cover.
 * Later bills join the next calculation. A rejection releases the original shares unchanged. */
export async function settleGroup(db: Db, me: Me, id: string, input: SettlementInput, now: Date) {
  await db.transaction(async (tx) => {
    const [group] = await tx.select({ pending: groups.pending, name: groups.name }).from(groups)
      .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id)).where(member(id, me.id)).for("no key update", { of: groups });
    if (!group) throw notFound();
    const { pending, name } = group;
    if (pending && input.action !== "answer") throw changed();
    if (input.action === "vote") {
      await tx.update(groupMembers).set({ simplify: input.yes }).where(member(id, me.id));
      return;
    }
    if (input.action === "answer") {
      if (!pending || pending.id !== input.id) throw changed();
      if (me.id !== pending.to && (input.yes || me.id !== pending.from)) throw notFound();
      if (!input.yes) {
        await logged(tx, me.id, now, inArray(shares.id, pending.shareIds), () =>
          tx.update(shares).set({ reserved: false }).where(inArray(shares.id, pending.shareIds)), { group: true });
        await tx.update(groups).set({ pending: null }).where(eq(groups.id, id));
        await leaveNotice(tx, me, me.id === pending.to ? pending.from : pending.to, "paid", null, now,
          () => ({ title: name, text: `${formatRupees(pending.paise)} was not confirmed` }), { groupId: id });
        return;
      }
      await holdLists(tx, pending.from);
    }
    const plan = await groupPlan(tx, me, id, pending, true);
    const { debts, transfers } = plan;
    if (!debts.length || ("version" in input && plan.version !== input.version)) throw changed();
    if (input.action === "paid") {
      const payment = transfers.find((one) => one.from === me.id && one.to === input.to && one.paise === input.paise);
      if (!payment) throw changed();
      const shareIds = debts.map((one) => one.id);
      const claim = { id: randomUUID(), from: me.id, to: input.to, paise: input.paise, shareIds };
      await logged(tx, me.id, now, inArray(shares.id, shareIds), () =>
        tx.update(shares).set({ reserved: true }).where(inArray(shares.id, shareIds)), { group: true });
      await tx.update(groups).set({ pending: claim }).where(eq(groups.id, id));
      await leaveNotice(tx, me, input.to, "paid", null, now, (who) =>
        ({ title: `${who} says they paid you ${formatRupees(input.paise)}`, text: `Confirm in ${name}` }), { groupId: id });
      return;
    }
    if (input.action === "clear" && transfers.length) throw changed();
    if (pending && (pending.shareIds.length !== debts.length || !transfers.some((one) => one.from === pending.from && one.to === pending.to && one.paise === pending.paise))) throw changed();
    await apply(tx, id, debts, pending, now);
    await tx.update(groups).set({ pending: null }).where(eq(groups.id, id));
    for (const who of new Set(debts.flatMap((one) => [one.from, one.to]))) {
      await leaveNotice(tx, me, who, "paid", null, now, () => ({
        title: name, text: pending ? `${formatRupees(pending.paise)} confirmed. Check your updated balance.` : "The group balances cancel out.",
      }), { groupId: id });
    }
  });
}
