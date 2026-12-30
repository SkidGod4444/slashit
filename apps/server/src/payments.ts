import { formatRupees, type Me, type Payment, type Reading } from "@slashit/core";
import { and, eq, exists, inArray, isNotNull, ne, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { removePicture, replacePicture, type Files } from "./files";
import { groupFor } from "./groups";
import { leaveNotice } from "./notices";
import { checkPeople, joined, nameOf } from "./people";
import { groupMembers, groups, payments, people, readings, shares, users } from "./schema";

export type PaymentFields = {
  amountPaise: number;
  payee: string | null;
  note: string | null;
  paidAt: string;
  upiRef: string | null;
  sourceApp: "gpay" | "phonepe" | "paytm" | null;
  groupId: string | null;
  shares: { personId: string; amountPaise: number }[];
};

const columns = ({ amountPaise, payee, note, paidAt, upiRef, sourceApp }: PaymentFields) => ({ amountPaise, payee, note, paidAt: new Date(paidAt), upiRef, sourceApp });

export const titleOf = (row: { note: string | null; payee: string | null }) => row.note ?? row.payee ?? "Payment";

export async function createPayment(db: Db, me: Me, id: string, input: PaymentFields, now: Date, reading?: Reading): Promise<Payment> {
  await db.transaction(async (tx) => {
    await checkPeople(tx, me, input.shares, null);
    const groupId = await groupFor(tx, me, input.groupId, null);
    const added = await tx.insert(payments).values({ id, payerId: me.id, groupId, ...columns(input) }).onConflictDoNothing().returning({ id: payments.id });
    if (added.length) {
      await saveShares(tx, id, input);
      const { amountPaise, payee, paidAt, upiRef, sourceApp } = input;
      if (reading) await tx.insert(readings).values({ paymentId: id, ...reading, saved: { amountPaise, payee, paidAt, upiRef, sourceApp } });
      return tellFriends(tx, me, id, input, new Map(), now);
    }
    // The same id again means the phone is retrying a save that already worked.
    const [same] = await tx.select({ payerId: payments.payerId }).from(payments).where(eq(payments.id, id));
    if (same?.payerId === me.id) return;
    throw same ? new HttpError(409, "conflict", "Could not save this payment. Try again") : await duplicate(tx, me, input.upiRef);
  });
  return getPayment(db, me, id);
}

export async function updatePayment(db: Db, me: Me, id: string, input: PaymentFields, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    const [current] = await tx.select({ groupId: payments.groupId }).from(payments).where(and(eq(payments.id, id), eq(payments.payerId, me.id))).for("update");
    if (!current) throw notFound();
    await checkPeople(tx, me, input.shares, id);
    const groupId = await groupFor(tx, me, input.groupId, current.groupId);
    if (input.upiRef) {
      const [other] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.payerId, me.id), eq(payments.upiRef, input.upiRef), ne(payments.id, id)));
      if (other) throw await duplicate(tx, me, input.upiRef);
    }
    await tx.update(payments).set({ groupId, ...columns(input), updatedAt: sql`now()` }).where(eq(payments.id, id));
    const before = await sharesOf(tx, id);
    await saveShares(tx, id, input);
    await tellFriends(tx, me, id, input, before, now);
  });
  return getPayment(db, me, id);
}

/** Only the payer can add a screenshot, or take it away by giving no bytes. */
export async function changeImage(db: Db, files: Files | undefined, me: Me, id: string, bytes: Uint8Array | null): Promise<Payment> {
  const mine = and(eq(payments.id, id), eq(payments.payerId, me.id));
  if (!(await db.$count(payments, mine))) throw notFound();
  await replacePicture(files, "image", bytes, (image) =>
    db.transaction(async (tx) => {
      const [old] = await tx.select({ image: payments.image }).from(payments).where(mine).for("update");
      if (!old) throw notFound();
      await tx.update(payments).set({ image, updatedAt: sql`now()` }).where(mine);
      if (!image) await tx.delete(readings).where(eq(readings.paymentId, id));
      return old.image;
    }),
  );
  return getPayment(db, me, id);
}

export async function deletePayment(db: Db, files: Files | undefined, me: Me, id: string, now: Date): Promise<void> {
  const image = await db.transaction(async (tx) => {
    const split = await sharesOf(tx, id);
    const [gone] = await tx.delete(payments).where(and(eq(payments.id, id), eq(payments.payerId, me.id))).returning({ note: payments.note, payee: payments.payee, image: payments.image });
    if (!gone) throw notFound();
    for (const { userId, paise } of split.values())
      await leaveNotice(tx, me, userId, "splits", null, now, (name) => ({ title: `${name} deleted a payment`, text: `${titleOf(gone)}. Your share was ${formatRupees(paise)}` }));
    return gone.image;
  });
  await removePicture(files, "image", image);
}

type Shares = Map<string, { userId: string | null; paise: number }>;

/** By person. */
async function sharesOf(tx: Db, paymentId: string): Promise<Shares> {
  const rows = await tx
    .select({ person: shares.personId, userId: people.accountId, paise: shares.amountPaise })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .where(eq(shares.paymentId, paymentId));
  return new Map(rows.map(({ person, ...share }) => [person, share]));
}

/** Tells each friend whose own share is new, different or gone. Someone whose share stayed the same hears nothing. */
async function tellFriends(tx: Db, me: Me, id: string, input: PaymentFields, before: Shares, now: Date) {
  const title = titleOf(input);
  const after = await sharesOf(tx, id);
  for (const [person, { userId, paise }] of after) {
    const old = before.get(person)?.paise;
    if (old === undefined) await leaveNotice(tx, me, userId, "splits", id, now, (name) => ({ title: `${name} added you to a split`, text: `${title}. Your share is ${formatRupees(paise)} of ${formatRupees(input.amountPaise)}` }));
    else if (old !== paise) await leaveNotice(tx, me, userId, "splits", id, now, (name) => ({ title: `${name} changed your share`, text: `${title}. It is now ${formatRupees(paise)}, and was ${formatRupees(old)}` }));
  }
  for (const [person, { userId, paise }] of before)
    if (!after.has(person)) await leaveNotice(tx, me, userId, "splits", null, now, (name) => ({ title: `${name} took you out of a split`, text: `${title}. Your share was ${formatRupees(paise)}` }));
}

export async function findByRef(db: Db, me: Me, upiRef: string): Promise<{ paymentId: string | null }> {
  const [row] = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.payerId, me.id), eq(payments.upiRef, upiRef)));
  return { paymentId: row?.id ?? null };
}

/** The payer sees everything. A friend with a share sees names and amounts, but no numbers, no UPI reference and no screenshot. So does everyone in its group. */
export async function getPayment(db: Db, me: Me, id: string): Promise<Payment> {
  const myShare = db.select({ id: shares.id }).from(shares).innerJoin(people, eq(people.id, shares.personId)).where(and(eq(shares.paymentId, payments.id), eq(people.accountId, me.id)));
  const [found] = await db
    .select({ payment: payments, payer: { name: users.name, phone: users.phone, upiId: users.upiId }, group: { id: groups.id, name: groups.name } })
    .from(payments)
    .innerJoin(users, eq(users.id, payments.payerId))
    .leftJoin(groupMembers, and(eq(groupMembers.groupId, payments.groupId), eq(groupMembers.userId, me.id)))
    .leftJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(payments.id, id), or(eq(payments.payerId, me.id), isNotNull(groupMembers.userId), exists(myShare))));
  if (!found) throw notFound();
  const { payment, payer, group } = found;
  const mine = payment.payerId === me.id;
  const settler = alias(users, "settler");
  const rows = await db
    .select({ share: shares, name: people.name, phone: people.phone, userId: people.accountId, joined, settlerName: settler.name })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .leftJoin(settler, eq(settler.id, shares.settledBy))
    .where(eq(shares.paymentId, id))
    .orderBy(shares.position);
  const owes = rows.some((row) => row.userId === me.id);
  return {
    id: payment.id,
    title: titleOf(payment),
    amountPaise: payment.amountPaise,
    payee: payment.payee,
    note: payment.note,
    paidAt: payment.paidAt.toISOString(),
    upiRef: mine ? payment.upiRef : null,
    sourceApp: payment.sourceApp,
    image: mine ? payment.image : null,
    payer: { name: nameOf(null, payer), upiId: mine || owes ? payer.upiId : null, isMe: mine },
    group,
    payerPaise: payment.amountPaise - rows.reduce((sum, { share }) => sum + share.amountPaise, 0),
    shares: rows.map(({ share, name, phone, userId, joined, settlerName }) => ({
      id: share.id,
      personId: mine ? share.personId : null,
      userId: mine ? userId : null,
      phone: mine ? phone : null,
      name,
      joined,
      isMe: userId === me.id,
      amountPaise: share.amountPaise,
      settledAt: share.settledAt?.toISOString() ?? null,
      settledBy: settledBy(me, share, settlerName),
    })),
  };
}

/** Either side of a share can mark it as paid, or undo that. The other side hears about it. */
export async function setSettled(db: Db, me: Me, shareId: string, settled: boolean, now: Date): Promise<Payment> {
  const paymentId = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ share: shares, friendId: people.accountId, payment: { payerId: payments.payerId, note: payments.note, payee: payments.payee } })
      .from(shares)
      .innerJoin(payments, eq(payments.id, shares.paymentId))
      .innerJoin(people, eq(people.id, shares.personId))
      .where(and(eq(shares.id, shareId), or(eq(payments.payerId, me.id), eq(people.accountId, me.id))))
      .for("update", { of: shares });
    if (!found) throw notFound();
    const { share, friendId, payment } = found;
    if ((share.settledAt !== null) !== settled) {
      await tx.update(shares).set({ settledAt: settled ? now : null, settledBy: settled ? me.id : null }).where(eq(shares.id, shareId));
      const other = payment.payerId === me.id ? friendId : payment.payerId;
      await leaveNotice(tx, me, other, "paid", share.paymentId, now, (name) => ({ title: `${name} marked ${formatRupees(share.amountPaise)} as ${settled ? "paid" : "not paid"}`, text: titleOf(payment) }));
    }
    return share.paymentId;
  });
  return getPayment(db, me, paymentId);
}

/** Who marked a share as paid, as I would say it. */
export const settledBy = (me: Me, share: { settledAt: Date | null; settledBy: string | null }, name: string | null): string | null =>
  !share.settledAt ? null : share.settledBy === me.id ? "you" : name || "your friend";

const personIds = (input: PaymentFields) => input.shares.map((share) => share.personId);

/** Writes the split. A share that was paid stays paid only if its amount has not changed. */
async function saveShares(tx: Db, paymentId: string, input: PaymentFields) {
  await tx.delete(shares).where(and(eq(shares.paymentId, paymentId), notInArray(shares.personId, personIds(input))));
  const same = sql`${shares.amountPaise} = excluded.amount_paise`;
  await tx
    .insert(shares)
    .values(input.shares.map((share, position) => ({ paymentId, position, ...share })))
    .onConflictDoUpdate({
      target: [shares.paymentId, shares.personId],
      set: {
        position: sql`excluded.position`,
        amountPaise: sql`excluded.amount_paise`,
        settledAt: sql`CASE WHEN ${same} THEN ${shares.settledAt} END`,
        settledBy: sql`CASE WHEN ${same} THEN ${shares.settledBy} END`,
      },
    });
}

async function duplicate(tx: Db, me: Me, upiRef: string | null) {
  const paymentId = upiRef ? (await findByRef(tx, me, upiRef)).paymentId : null;
  return new HttpError(409, "duplicate", "You have already added this payment", { paymentId });
}
