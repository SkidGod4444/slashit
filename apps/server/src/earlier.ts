import { formatRupees, forTitle, splitEqually, titleOf, type EarlierSplit, type GroupDetail, type Me } from "@slashit/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { getGroup } from "./groups";
import { leaveNotice } from "./notices";
import { saveShares } from "./payments";
import { holdLists, keepPerson } from "./people";
import { groupMembers, groups, payments, people, shares, users } from "./schema";

type Share = { personId: string; userId: string | null; paise: number; /** Or its friend says so. */ paid: boolean };
type Earlier = {
  id: string;
  payerId: string;
  title: string;
  amountPaise: number;
  shares: Share[];
  payerIncluded: boolean;
  /** The accounts in it, the payer's too. */
  inIt: Set<string>;
  /** Members who joined after it was saved and are not in it. */
  missing: string[];
  /** Whether it was shared equally by everyone who was in the group then, so that it can be split again without asking who gets what. */
  fits: boolean;
  /** Someone has paid their share, or says so. A new amount would undo that, so the payment is left alone. */
  paid: boolean;
};

/** The payments of a group, seen by who joined after them. With `lock`, nobody can change or pay them until the transaction is over. */
async function findEarlier(db: Db, groupId: string, payerId: string | null, lock = false): Promise<Earlier[]> {
  const mine = db.select().from(payments).where(and(eq(payments.groupId, groupId), payerId ? eq(payments.payerId, payerId) : undefined)).orderBy(payments.id);
  const [members, found] = await Promise.all([
    db.select({ userId: groupMembers.userId, joinedAt: groupMembers.joinedAt }).from(groupMembers).where(eq(groupMembers.groupId, groupId)).orderBy(groupMembers.joinedAt, groupMembers.userId),
    lock ? mine.for("no key update") : mine,
  ]);
  if (!found.length) return [];
  const split = db
    .select({ paymentId: shares.paymentId, personId: shares.personId, userId: people.accountId, paise: shares.amountPaise, paid: sql<boolean>`COALESCE(${shares.settledAt}, ${shares.claimedAt}) IS NOT NULL OR ${shares.heldPaise} > 0 OR ${shares.groupPaidPaise} > 0` })
    .from(shares)
    .innerJoin(people, eq(people.id, shares.personId))
    .where(inArray(shares.paymentId, found.map((payment) => payment.id)))
    .orderBy(shares.position);
  const byPayment = Map.groupBy(lock ? await split.for("update", { of: shares }) : await split, (share) => share.paymentId);
  return found.map((payment) => {
    const { id, payerId, amountPaise, createdAt } = payment;
    const own = (byPayment.get(id) ?? []);
    const payerIncluded = own.reduce((sum, share) => sum + share.paise, 0) < amountPaise;
    const inIt = new Set([payerId, ...own.flatMap((share) => share.userId ?? [])]);
    const out = members.filter((member) => !inIt.has(member.userId));
    const missing = out.filter((member) => member.joinedAt > createdAt).map((member) => member.userId);
    const equal = splitEqually(amountPaise, own.length, payerIncluded).friendPaise;
    return {
      id,
      payerId,
      title: titleOf(payment),
      amountPaise,
      shares: own,
      payerIncluded,
      inIt,
      missing,
      fits:
        members.some((member) => member.userId === payerId) &&
        out.length === missing.length &&
        // Someone who is only a name can be the one who has joined now.
        own.every((share, i) => share.userId !== null && share.paise === equal[i]) &&
        // Paying all of it for one friend is no split.
        own.length + Number(payerIncluded) > 1 &&
        amountPaise >= own.length + missing.length + 1,
      paid: own.some((share) => share.paid),
    };
  });
}

const canChange = (one: Earlier) => one.fits && one.missing.length > 0;

/** What I can split again with people who joined later. */
export async function earlierSplit(db: Db, me: Me, groupId: string): Promise<EarlierSplit> {
  const found = (await findEarlier(db, groupId, me.id)).filter(canChange);
  return {
    payments: found.filter((one) => !one.paid).map(({ id, amountPaise, shares, payerIncluded, missing }) => ({ paymentId: id, amountPaise, friends: shares.length, payerIncluded, missing })),
    paid: found.filter((one) => one.paid).length,
  };
}

/** Everyone who has something to split again with this account, which has just joined. */
export async function payersBefore(tx: Db, groupId: string, userId: string): Promise<string[]> {
  const found = await findEarlier(tx, groupId, null);
  return [...new Set(found.filter((one) => canChange(one) && !one.paid && one.missing.includes(userId)).map((one) => one.payerId))];
}

/** Splits payments of mine equally again, with people who joined their group later. All of them change, or none. */
export async function splitEarlierPayments(db: Db, me: Me, groupId: string, { userIds, paymentIds }: { userIds: string[]; paymentIds: string[] }, now: Date): Promise<GroupDetail> {
  await db.transaction(async (tx) => {
    await holdLists(tx, me.id);
    const [group] = await tx.select({ name: groups.name }).from(groups).innerJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, me.id))).where(eq(groups.id, groupId));
    if (!group) throw notFound();
    const mine = new Map((await findEarlier(tx, groupId, me.id, true)).map((one) => [one.id, one]));
    const work = [...new Set(paymentIds)].flatMap((id) => {
      const one = mine.get(id);
      if (!one) throw notFound();
      const added = one.missing.filter((userId) => userIds.includes(userId));
      const strangers = userIds.some((userId) => !one.inIt.has(userId) && !added.includes(userId));
      if (strangers || (added.length && (!one.fits || one.paid))) throw new HttpError(409, "changed", "Something changed in the meantime. Take another look");
      // Nobody is missing any more when the phone tries again after a lost answer.
      return added.length ? [{ ...one, added }] : [];
    });
    if (!work.length) return;

    const accounts = await tx.select({ id: users.id, name: users.name, phone: users.phone }).from(users).where(inArray(users.id, [...new Set(work.flatMap((one) => one.added))])).orderBy(users.id);
    const friends = new Map<string, string>();
    for (const { id, name, phone } of accounts) friends.set(id, (await keepPerson(tx, me, { name: name || "Someone", phone, email: null }, id)).id);

    /** By account: what is new for them, and what is different. */
    const news = new Map<string, { title: string; id: string; shareId: string; was: number | null; paise: number; of: number }[]>();
    for (const { id, title, amountPaise, shares: old, added, payerIncluded } of work) {
      const all = [...old, ...added.map((userId) => ({ userId, personId: friends.get(userId)!, paise: null }))];
      const { friendPaise } = splitEqually(amountPaise, all.length, payerIncluded);
      await saveShares(tx, me, id, { shares: all.map(({ personId }, i) => ({ personId, amountPaise: friendPaise[i]! })) }, now);
      const saved = new Map((await tx.select({ id: shares.id, personId: shares.personId }).from(shares).where(eq(shares.paymentId, id))).map((share) => [share.personId, share.id]));
      all.forEach(({ userId, personId, paise }, i) => {
        if (userId && paise !== friendPaise[i]) news.set(userId, [...(news.get(userId) ?? []), { title, id, shareId: saved.get(personId)!, was: paise, paise: friendPaise[i]!, of: amountPaise }]);
      });
    }
    await tx.update(payments).set({ updatedAt: sql`now()` }).where(inArray(payments.id, work.map((one) => one.id)));

    const others = accounts.length === 1 ? accounts[0]!.name || "someone new" : `${accounts.length} more people`;
    for (const [userId, all] of news) {
      const [fresh, changed] = [all.filter((one) => one.was === null), all.filter((one) => one.was !== null)];
      const tell = async (about: typeof all, title: string, text: string) => leaveNotice(tx, me, userId, "splits", about.length === 1 ? about[0]!.id : null, now, (name) => ({ title: `${name} ${title}`, text }), { groupId, shareIds: about.map((one) => one.shareId) });
      const total = (about: typeof all) => formatRupees(about.reduce((sum, one) => sum + one.paise, 0));
      if (fresh.length === 1) await tell(fresh, `says you owe ${total(fresh)}${forTitle(fresh[0]!.title)}`, `Your share of ${formatRupees(fresh[0]!.of)}`);
      else if (fresh.length) await tell(fresh, `says you owe ${total(fresh)} for ${fresh.length} earlier payments`, group.name);
      if (changed.length) await tell(changed, `changed your share to ${total(changed)}`, `${changed.length === 1 ? `${changed[0]!.title} is` : `${changed.length} payments are`} split with ${others} too. It was ${formatRupees(changed.reduce((sum, one) => sum + one.was!, 0))}`);
    }
  });
  return getGroup(db, me, groupId);
}
