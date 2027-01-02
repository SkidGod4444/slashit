import { randomUUID } from "node:crypto";
import { canBeGiven, formatRupees, forTitle, IMAGE_DAYS, imageEnded, titleOf, UNNAMED_LOAN, type Me, type Payment, type Reading } from "@slashit/core";
import { and, eq, exists, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cutsWith } from "./cut";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { removePicture, replacePicture, type Files } from "./files";
import { groupFor } from "./groups";
import { logged } from "./history";
import { billChanged, expires, missingFrom, monthlyFor, ownBill, repeatFrom, stepBack } from "./monthly";
import { leaveNotice } from "./notices";
import { called, checkPeople, holdLists, joined, nameOf } from "./people";
import { reserveReference } from "./repayments";
import { findMonth, findSame } from "./same";
import { groupMembers, groups, loanRequests, monthlySplits, notices, payments, people, readings, shares, splitMonths, users } from "./schema";
import { claimOf, loanOf, settledBy } from "./shares";

export type PaymentFields = {
  amountPaise: number;
  payee: string | null;
  note: string | null;
  paidAt: string;
  upiRef: string | null;
  sourceApp: "gpay" | "phonepe" | "paytm" | null;
  groupId: string | null;
  shares: { personId: string; amountPaise: number }[];
  given?: boolean;
};

/** Those of which it is known whether they are money given. */
type Known = PaymentFields & { given: boolean };
const columns = ({ amountPaise, payee, note, paidAt, upiRef, sourceApp, given }: Known) => ({ amountPaise, payee, note, paidAt: new Date(paidAt), upiRef, sourceApp, given });

export async function createPayment(db: Db, me: Me, id: string, fields: PaymentFields, now: Date, reading?: Reading, sure?: boolean): Promise<Payment> {
  const input: Known = { ...fields, given: fields.given ?? false };
  await db.transaction(async (tx) => {
    // Nobody can leave the group or delete it until the bill is there. See `closeGroup`.
    if (input.groupId) await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, input.groupId)).for("key share");
    // Two of them at the same moment would not see each other, so one waits.
    if (sure === false) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${me.id}, 0))`);
    if (input.upiRef) await reserveReference(tx, me, input.upiRef);
    await checkPeople(tx, me, input.shares, null);
    const groupId = await groupFor(tx, me, input.groupId, null);
    const added = await tx.insert(payments).values({ id, payerId: me.id, groupId, ...columns(input) }).onConflictDoNothing().returning({ id: payments.id });
    if (added.length) {
      if (sure === false) {
        const same = await findSame(tx, me, { id, ...input, exact: Boolean(reading?.found.paidAt), lines: reading?.lines });
        if (same) throw new HttpError(409, "maybe_same", "This looks like a payment that is already saved", { paymentId: same.paymentId, same });
      }
      await saveShares(tx, me, id, input, now);
      const { amountPaise, payee, paidAt, upiRef, sourceApp } = input;
      if (reading) await tx.insert(readings).values({ paymentId: id, ...reading, saved: { amountPaise, payee, paidAt, upiRef, sourceApp } });
      await tellFriends(tx, me, id, input, new Map(), now);
      return groupId ? tellOthers(tx, me, id, input, groupId, now) : undefined;
    }
    // The same id again means the phone is retrying a save that already worked.
    const [same] = await tx.select({ payerId: payments.payerId }).from(payments).where(eq(payments.id, id));
    if (same?.payerId === me.id) return;
    throw same ? new HttpError(409, "conflict", "Could not save this payment. Try again") : await duplicate(tx, me, input.upiRef);
  });
  return getPayment(db, me, id, now);
}

/** An older app shows a loan as any other payment, and offers more than can be done with it. */
const isLoan = (why: string) => new HttpError(409, "loan", why);

type MonthlyAnswer = { yes: false } | { yes: true; same: string } | { yes: true; bill: PaymentFields; sure?: boolean };

/** Save the answer and the ordinary payment together. A retry returns the same payment, even after it became the next template. */
export async function answerMonthly(db: Db, me: Me, id: string, questionId: string, answer: MonthlyAnswer, now: Date) {
  const saved = await db.transaction(async (tx) => {
    const bill = await ownBill(tx, me, id);
    const [source] = await tx.select().from(splitMonths).where(eq(splitMonths.paymentId, id));
    if (!source) throw notFound();
    const [rule] = await tx.select().from(monthlySplits).where(eq(monthlySplits.id, source.repeatId)).for("update");
    const [question] = await tx.select().from(splitMonths).where(and(eq(splitMonths.id, questionId), eq(splitMonths.repeatId, source.repeatId))).for("update");
    // A No can come twice, when the phone did not hear that the first one arrived.
    if (rule && !question && !answer.yes) return rule.templateId;
    if (!rule || !question) throw notFound();
    if (question.paymentId) return question.paymentId;
    if (expires(question.askedAt) <= now) throw new HttpError(409, "expired", "This question has ended. Add the bill by hand.");
    if (!answer.yes) {
      await tx.delete(splitMonths).where(eq(splitMonths.id, questionId));
      return rule.templateId;
    }
    const changed = new HttpError(409, "changed", "The split changed. Open the latest bill and check it again.");
    if (id !== rule.templateId) throw changed;
    let paymentId: string;
    if ("same" in answer) {
      const [there] = await tx.select().from(payments).where(and(eq(payments.id, answer.same), eq(payments.payerId, me.id))).for("no key update");
      if (!there || there.given || there.groupCredit || there.dueOn || (await tx.$count(splitMonths, eq(splitMonths.paymentId, there.id)))) throw changed;
      paymentId = there.id;
    } else {
      const { amountPaise, shares: split, groupId, given } = answer.bill;
      if (given || groupId !== bill.groupId) throw changed;
      // Unfriending locks the same list. Nobody can leave during this check and save.
      await holdLists(tx, me.id);
      if ((await missingFrom(tx, bill, rule.leftIds, split.map((one) => one.personId))).length)
        throw new HttpError(409, "changed", "Someone left this split. Check who is in it before saving.");
      if (!answer.sure) {
        // As in createPayment: a screenshot that is being saved right now goes first, so that it is seen here.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${me.id}, 0))`);
        const same = await findMonth(tx, me, { ...bill, amountPaise }, question.dueAt);
        if (same) throw new HttpError(409, "maybe_same", "This looks like a payment that is already saved", { paymentId: same.paymentId, same });
      }
      paymentId = randomUUID();
      await createPayment(tx, me, paymentId, { amountPaise, shares: split, groupId, note: bill.note, payee: bill.payee, paidAt: question.dueAt.toISOString(), upiRef: null, sourceApp: null }, now);
    }
    await tx.update(splitMonths).set({ paymentId, remindAt: null }).where(eq(splitMonths.id, questionId));
    await tx.delete(notices).where(eq(notices.monthId, questionId));
    // Answering March after April must not undo April's changes. One outside the group counts for its month, and the next ones stay in the group.
    const [made] = await tx.select({ groupId: payments.groupId }).from(payments).where(eq(payments.id, paymentId));
    if (question.month > source.month && made!.groupId === bill.groupId) await repeatFrom(tx, rule.id, paymentId);
    return paymentId;
  });
  return getPayment(db, me, saved, now);
}

export async function updatePayment(db: Db, me: Me, id: string, fields: PaymentFields, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    if (fields.upiRef) await reserveReference(tx, me, fields.upiRef);
    // Not a full lock: a friend who marks a share as paid right now holds that share and leaves a notice about this payment, and the two would wait for each other.
    const [current] = await tx.select({ groupId: payments.groupId, given: payments.given, groupCredit: payments.groupCredit, dueOn: payments.dueOn }).from(payments).where(and(eq(payments.id, id), eq(payments.payerId, me.id))).for("no key update");
    if (!current) throw notFound();
    await checkEdit(tx, id, current.groupCredit);
    // An older app does not know what it is, and must not change that by accident.
    const input: Known = { ...fields, given: fields.given ?? (current.given && canBeGiven(fields)) };
    const before = await sharesOf(tx, id);
    if (current.dueOn) {
      const same = canBeGiven(input) && !input.given && before.get(input.shares[0]!.personId)?.paise === input.amountPaise;
      if (!same) throw isLoan("You both agreed on this loan, so only its note can change. You can also delete it");
      input.note ??= UNNAMED_LOAN;
    }
    await checkPeople(tx, me, input.shares, id);
    const groupId = await groupFor(tx, me, input.groupId, current.groupId);
    if (input.upiRef) {
      const [other] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.payerId, me.id), eq(payments.upiRef, input.upiRef), ne(payments.id, id)));
      if (other) throw await duplicate(tx, me, input.upiRef);
    }
    if (input.given || current.groupId !== groupId) await tx.delete(monthlySplits).where(eq(monthlySplits.templateId, id));
    await tx.update(payments).set({ groupId, ...columns(input), updatedAt: sql`now()` }).where(eq(payments.id, id));
    await saveShares(tx, me, id, input, now);
    await billChanged(tx, id);
    await tellFriends(tx, me, id, input, before, now);
  });
  return getPayment(db, me, id, now);
}

/** The payer says later what it was for. Nothing else changes with it, so nobody is asked again whether their share is right. */
export async function setNote(db: Db, me: Me, id: string, note: string | null, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    const changed = await tx.update(payments).set({ note: note ?? sql`CASE WHEN ${payments.dueOn} IS NOT NULL THEN ${UNNAMED_LOAN} END`, updatedAt: sql`now()` }).where(and(eq(payments.id, id), eq(payments.payerId, me.id))).returning({ id: payments.id });
    if (!changed.length) throw notFound();
    await billChanged(tx, id);
  });
  return getPayment(db, me, id, now);
}

/** Either of the two says whether it was money given or a bill. No balance changes with it, so nobody has to confirm it. */
export async function setGiven(db: Db, me: Me, id: string, given: boolean, now: Date): Promise<Payment> {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ payerId: payments.payerId, groupCredit: payments.groupCredit, amountPaise: payments.amountPaise, groupId: payments.groupId, dueOn: payments.dueOn }).from(payments).where(eq(payments.id, id)).for("no key update");
    const split = found ? [...(await sharesOf(tx, id)).values()] : [];
    if (!found || (found.payerId !== me.id && !split.some((share) => share.userId === me.id))) throw notFound();
    if (found.dueOn) throw isLoan("This is a loan, so it is given back");
    await checkEdit(tx, id, found.groupCredit);
    if (given && !canBeGiven({ ...found, shares: split.map((share) => ({ amountPaise: share.paise })) })) throw new HttpError(400, "invalid", "This was split, so it is a bill");
    if (given) await tx.delete(monthlySplits).where(eq(monthlySplits.templateId, id));
    await tx.update(payments).set({ given, updatedAt: sql`now()` }).where(eq(payments.id, id));
  });
  return getPayment(db, me, id, now);
}

/** Only the payer can add a screenshot, or take it away by giving no bytes. */
export async function changeImage(db: Db, files: Files | undefined, me: Me, id: string, bytes: Uint8Array | null, now: Date): Promise<Payment> {
  const mine = and(eq(payments.id, id), eq(payments.payerId, me.id));
  if (!(await db.$count(payments, mine))) throw notFound();
  // A new one would take the place of the one that is kept, which an older app does not know about.
  if (bytes && imageEnded(await db.select({ settledAt: shares.settledAt }).from(shares).where(eq(shares.paymentId, id)), now))
    throw new HttpError(409, "image_ended", `This was all paid over ${IMAGE_DAYS} days ago, so a picture can't be added`);
  await replacePicture(files, "image", bytes, (image) =>
    db.transaction(async (tx) => {
      const [old] = await tx.select({ image: payments.image }).from(payments).where(mine).for("update");
      if (!old) throw notFound();
      await tx.update(payments).set({ image, updatedAt: sql`now()` }).where(mine);
      if (!image) await tx.delete(readings).where(eq(readings.paymentId, id));
      return old.image;
    }),
  );
  return getPayment(db, me, id, now);
}

export async function deletePayment(db: Db, files: Files | undefined, me: Me, id: string, now: Date): Promise<void> {
  const image = await db.transaction(async (tx) => {
    const mine = and(eq(payments.id, id), eq(payments.payerId, me.id));
    // As when it is changed: whoever is marking a share as paid right now goes first.
    const [gone] = await tx.select({ groupId: payments.groupId, groupCredit: payments.groupCredit, note: payments.note, payee: payments.payee, given: payments.given, dueOn: payments.dueOn, image: payments.image }).from(payments).where(mine).for("no key update");
    if (!gone) throw notFound();
    await checkEdit(tx, id, gone.groupCredit);
    const split = await sharesOf(tx, id);
    await stepBack(tx, id, gone.groupId);
    // Whatever anyone was told about it is over. Those with a share in it hear that it is gone.
    await tx.delete(notices).where(eq(notices.paymentId, id));
    await logged(tx, me.id, now, eq(shares.paymentId, id), () => tx.delete(payments).where(mine), { deleted: true });
    for (const { id: shareId, userId, paise } of split.values())
      await leaveNotice(tx, me, userId, "splits", null, now, (name) => ({ title: `${name} deleted a payment`, text: `${titleOf(gone)}. ${gone.given || gone.dueOn ? "It was" : "Your share was"} ${formatRupees(paise)}` }), { shareIds: [shareId] });
    return gone.image;
  });
  await removePicture(files, "image", image);
}

/** A group transfer can span several payments. Editing just one would undo only part of it. */
async function checkEdit(tx: Db, id: string, credit: boolean) {
  const own = await tx.select({ paid: shares.groupPaidPaise, held: shares.heldPaise }).from(shares).where(eq(shares.paymentId, id)).orderBy(shares.id).for("update");
  if (credit || own.some((row) => row.paid || row.held)) throw new HttpError(409, "group_paid", "This payment is part of a group settlement. Add a correction separately.");
}

type Shares = Map<string, { id: string; userId: string | null; paise: number; agreed: boolean | null }>;

/** By person. */
async function sharesOf(tx: Db, paymentId: string): Promise<Shares> {
  const rows = await tx
    .select({ person: shares.personId, id: shares.id, userId: people.accountId, paise: shares.amountPaise, agreed: shares.agreed })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .where(eq(shares.paymentId, paymentId));
  return new Map(rows.map(({ person, ...share }) => [person, share]));
}

/** Tells each friend whose own share is new, different or gone, and asks if it is right. The title says how much, because a folded notification shows nothing else beside its buttons. Someone whose share stayed the same hears nothing, unless they said that it was wrong. */
async function tellFriends(tx: Db, me: Me, id: string, input: Known, before: Shares, now: Date) {
  const title = titleOf(input);
  const after = await sharesOf(tx, id);
  for (const [person, { id: shareId, userId, paise }] of after) {
    const old = before.get(person);
    // Someone in the group may have heard that they are not in it.
    if (!old && userId) await tx.delete(notices).where(and(eq(notices.userId, userId), eq(notices.paymentId, id), isNull(notices.shareIds)));
    const ask = (words: string, text: string) => leaveNotice(tx, me, userId, "splits", id, now, (name) => ({ title: `${name} ${words}`, text }), { shareIds: [shareId] });
    if (input.given) {
      // It is no debt from a bill, so it does not say that they owe it.
      const text = `${input.note ? `${input.note}. ` : ""}It covers their share of bills you pay`;
      if (!old) await ask(`says they gave you ${formatRupees(paise)}`, text);
      else if (old.paise !== paise) await ask(`says they gave you ${formatRupees(paise)}, not ${formatRupees(old.paise)}`, text);
      else if (old.agreed === false) await ask(`says they did give you ${formatRupees(paise)}`, "They checked it again");
    } else if (!old) await ask(`says you owe ${formatRupees(paise)}${forTitle(title)}`, `Your share of ${formatRupees(input.amountPaise)}`);
    else if (old.paise !== paise) await ask(`changed your share to ${formatRupees(paise)}`, `${title}. It was ${formatRupees(old.paise)}`);
    else if (old.agreed === false) await ask(`says you still owe ${formatRupees(paise)}${forTitle(title)}`, "They checked your share again");
  }
  for (const [person, { id: shareId, userId, paise }] of before)
    if (!after.has(person)) await leaveNotice(tx, me, userId, "splits", null, now, (name) => ({ title: `${name} took you out of a split`, text: `${title}. Your share was ${formatRupees(paise)}` }), { shareIds: [shareId] });
}

/** Everyone else in the group hears about a new payment too, and can say so if they were forgotten. */
async function tellOthers(tx: Db, me: Me, id: string, input: Known, groupId: string, now: Date) {
  const [group] = await tx.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId));
  const members = await tx.select({ userId: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, groupId)).orderBy(groupMembers.userId);
  const inIt = new Set([...(await sharesOf(tx, id)).values()].map((share) => share.userId));
  for (const { userId } of members)
    if (!inIt.has(userId)) await leaveNotice(tx, me, userId, "splits", id, now, (name) => ({ title: `${name} added a payment to ${group!.name}`, text: `${titleOf(input)}, ${formatRupees(input.amountPaise)}. You are not in it` }));
}

export async function findByRef(db: Db, me: Me, upiRef: string): Promise<{ paymentId: string | null }> {
  const [row] = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.payerId, me.id), eq(payments.upiRef, upiRef)));
  return { paymentId: row?.id ?? null };
}

/** The payer sees everything. A friend with a share sees names and amounts, but no numbers, no UPI reference and no screenshot. So does everyone in its group. */
export async function getPayment(db: Db, me: Me, id: string, now: Date): Promise<Payment> {
  const myShare = db.select({ id: shares.id }).from(shares).innerJoin(people, eq(people.id, shares.personId)).where(and(eq(shares.paymentId, payments.id), eq(people.accountId, me.id)));
  const [found] = await db
    .select({ payment: payments, payer: { name: called(me, users), phone: users.phone, upiId: users.upiId }, group: { id: groups.id, name: groups.name } })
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
    .select({ share: shares, name: people.name, phone: people.phone, userId: people.accountId, joined, settlerName: called(me, settler) })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .leftJoin(settler, eq(settler.id, sql`COALESCE(${shares.settledBy}, ${shares.claimedBy})`))
    .where(eq(shares.paymentId, id))
    .orderBy(shares.position);
  const owes = rows.some((row) => row.userId === me.id);
  const cuts = mine || owes ? await cutsWith(db, me) : new Map<string, number>();
  const ended = imageEnded(rows.map(({ share }) => share), now);
  const { loan } = loanOf(payment);
  const [later] = loan && rows.some(({ share }) => !share.settledAt) ? await db.select({ id: loanRequests.id, dueOn: loanRequests.dueOn, fromId: loanRequests.fromId }).from(loanRequests).where(and(eq(loanRequests.paymentId, id), eq(loanRequests.state, "asked"))) : [];
  return {
    id: payment.id,
    title: titleOf(payment),
    ...(mine && !payment.dueOn && !payment.given && !payment.groupCredit && (!payment.groupId || group) ? { monthly: await monthlyFor(db, payment, now) } : {}),
    given: payment.given,
    ...(loan ? { loan: { ...loan, ...(later ? { later: { id: later.id, dueOn: later.dueOn, mine: later.fromId === me.id } } : {}) } } : {}),
    ...(payment.groupCredit || rows.some(({ share }) => share.heldPaise || share.groupPaidPaise) ? { groupLocked: true } : {}),
    amountPaise: payment.amountPaise,
    payee: payment.payee,
    note: payment.note,
    paidAt: payment.paidAt.toISOString(),
    upiRef: mine ? payment.upiRef : null,
    sourceApp: payment.sourceApp,
    image: mine && !ended ? payment.image : null,
    imageKept: mine && ended && payment.image !== null,
    payer: { name: nameOf(null, payer), upiId: mine || owes ? payer.upiId : null, isMe: mine, ...(owes && !mine ? { key: `u_${payment.payerId}` } : {}) },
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
      claim: claimOf(me, share, settlerName, mine || userId === me.id),
      agreed: share.agreed,
      ...(share.groupPaidPaise ? { groupPaidPaise: share.groupPaidPaise } : {}),
      cutPaise: (cuts.get(share.id) ?? 0) + (share.settledAt ? 0 : share.groupPaidPaise),
    })),
  };
}

const personIds = (input: Pick<PaymentFields, "shares">) => input.shares.map((share) => share.personId);

/** Writes the split. What was said about a share, such as that it is paid, stays only if its amount has not changed. Someone who said that it is wrong is asked again. */
export const saveShares = (tx: Db, me: Me, paymentId: string, input: Pick<PaymentFields, "shares">, now: Date): Promise<void> =>
  logged(tx, me.id, now, eq(shares.paymentId, paymentId), async () => {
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
          claimedAt: sql`CASE WHEN ${same} THEN ${shares.claimedAt} END`,
          claimedBy: sql`CASE WHEN ${same} THEN ${shares.claimedBy} END`,
          claimEnds: sql`CASE WHEN ${same} THEN ${shares.claimEnds} END`,
          agreed: sql`CASE WHEN ${same} THEN NULLIF(${shares.agreed}, false) END`,
        },
      });
  });

async function duplicate(tx: Db, me: Me, upiRef: string | null) {
  const paymentId = upiRef ? (await findByRef(tx, me, upiRef)).paymentId : null;
  return new HttpError(409, "duplicate", "You have already added this payment", { paymentId });
}
