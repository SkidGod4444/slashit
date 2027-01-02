import { formatRupees, sayDay, type Leaving, type Me } from "@slashit/core";
import { and, asc, eq, inArray, isNotNull, isNull, lte, ne, not, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Accounts } from "./auth";
import { cutsOf, leftOf, sharesWith, type Debt } from "./cut";
import type { Db } from "./db";
import { reason, signedOut } from "./errors";
import { removePicture, type Files } from "./files";
import { logged } from "./history";
import { closeGroup, dropMember } from "./leaving";
import { today } from "./loans";
import { friendsLeft, stopGroupRepeats } from "./monthly";
import { leaveNotice } from "./notices";
import { holdLists, keepPerson, link, nameOf, NOWHERE, unused } from "./people";
import { devices, friendRequests, groupMembers, groups, groupTransfers, loanRequests, monthlySplits, notices, payLinks, payments, people, readings, shares, telemetry, users } from "./schema";
import { letGo } from "./settlement";
import { ANSWER_DAYS, UNCLAIMED } from "./shares";

// Someone who deletes their account settles up first, as before leaving a group. Nobody can hold them: after 7 days it goes anyway. What friends
// owe them ends then, because only the one who gets money can let go of it. What they owe stays with the friend, under the name on the friend's list.
//
// The row in `users` stays and is emptied, because everything that friends see hangs on it: their bills, their history and what is adjusted.
// Leaving is no way out of a debt: whoever proves the same address again gets what they still owe back.

const WAIT_MS = ANSWER_DAYS * 86_400_000;
/** Tokens are good for a minute, so after this nobody comes with one of an account that is gone. */
const TOKENS_MS = 10 * 60_000;
/** What others read where the name of someone stood whom they have on no list. */
const GONE = "Deleted account";

type Open = { userId: string; /** Above zero is what they have to pay me. */ paise: number };
const taken = alias(users, "taken");
const live = (tx: Db, ids: string[]) => tx.select({ id: users.id, name: users.name, phone: users.phone }).from(users).where(and(inArray(users.id, ids), isNull(users.deletedAt))).orderBy(users.id);

/** Shares of this account that whoever gets the money says are paid. The other side only has to agree, so nothing waits for them. */
const received = async (tx: Db, id: string) =>
  (await tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).innerJoin(people, eq(people.id, shares.personId))
    .where(and(isNull(shares.settledAt), isNotNull(shares.claimedAt), eq(shares.claimedBy, payments.payerId), or(eq(payments.payerId, id), eq(people.accountId, id))))).map((share) => share.id);

/** Everyone with an account with whom something is still open. What is adjusted in full is not, as everywhere. Someone who is only a name has nothing to lose, and cannot answer. */
async function openWith(db: Db, id: string): Promise<Open[]> {
  const got = new Set(await received(db, id));
  const open = (await sharesWith(db, { id }, null, "open")).filter((debt) => !got.has(debt.shareId));
  const cuts = cutsOf(open);
  const left = new Map<string, number>();
  const add = (userId: string, paise: number) => left.set(userId, (left.get(userId) ?? 0) + paise);
  for (const debt of open) if (debt.userId && leftOf(cuts, debt)) add(debt.userId, leftOf(cuts, debt));
  // Money that may be on its way.
  for (const { fromId, toId } of await db.select().from(groupTransfers).where(or(eq(groupTransfers.fromId, id), eq(groupTransfers.toId, id)))) add(fromId === id ? toId : fromId, 0);
  for (const { fromId, toId } of await db.select().from(loanRequests).where(and(eq(loanRequests.state, "accepted"), or(eq(loanRequests.fromId, id), eq(loanRequests.toId, id))))) add(fromId === id ? toId : fromId, 0);
  const there = new Set((await live(db, [...left.keys()])).map((user) => user.id));
  return [...left].flatMap(([userId, paise]) => (there.has(userId) ? [{ userId, paise }] : []));
}

/** With whom I still have to settle up before my account can go. */
export async function getLeaving(db: Db, me: Me): Promise<Leaving> {
  const open = await openWith(db, me.id);
  const ids = open.map((one) => one.userId);
  const theirs = await live(db, ids);
  const known = ids.length ? await db.select({ id: people.id, name: people.name, accountId: people.accountId }).from(people).where(and(eq(people.ownerId, me.id), inArray(people.accountId, ids))) : [];
  return {
    open: open
      .map(({ userId, paise }) => {
        const mine = known.find((one) => one.accountId === userId);
        return { key: mine ? `p_${mine.id}` : `u_${userId}`, name: nameOf(mine?.name, theirs.find((one) => one.id === userId)!), paise };
      })
      .sort((a, b) => Math.abs(b.paise) - Math.abs(a.paise) || a.name.localeCompare(b.name)),
  };
}

/** Deletes my account, or says when it goes because something is still open. Asking twice changes nothing. */
export async function deleteAccount(db: Db, accounts: Accounts, files: Files | undefined, me: Me, now: Date): Promise<{ deletesAt: string | null }> {
  if (await finish(db, accounts, files, me.id, now, false)) return { deletesAt: null };
  return db.transaction(async (tx) => {
    await holdLists(tx, me.id);
    const [user] = await tx.select({ deletesAt: users.deletesAt }).from(users).where(eq(users.id, me.id));
    if (user!.deletesAt) return { deletesAt: user!.deletesAt.toISOString() };
    const deletesAt = new Date(now.getTime() + WAIT_MS);
    await tx.update(users).set({ deletesAt }).where(eq(users.id, me.id));
    const by = sayDay(today(deletesAt), today(now));
    for (const { userId, paise } of await openWith(tx, me.id))
      await leaveNotice(tx, me, userId, "paid", null, now, (name) => ({ title: `${name} is deleting their account`, text: `Settle up by ${by}${paise ? `. ${paise > 0 ? "You owe them" : "They owe you"} ${formatRupees(Math.abs(paise))}` : ""}` }), { friendId: me.id });
    return { deletesAt: deletesAt.toISOString() };
  });
}

/** I changed my mind within the 7 days. */
export async function keepAccount(db: Db, me: Me, now: Date): Promise<Me> {
  await db.transaction(async (tx) => {
    await holdLists(tx, me.id);
    if (await tx.$count(users, and(eq(users.id, me.id), isNotNull(users.deletedAt)))) throw signedOut();
    const [kept] = await tx.update(users).set({ deletesAt: null }).where(and(eq(users.id, me.id), isNotNull(users.deletesAt))).returning({ id: users.id });
    if (!kept) return;
    await tx.delete(notices).where(eq(notices.friendId, me.id));
    for (const { userId } of await openWith(tx, me.id)) await leaveNotice(tx, me, userId, "paid", null, now, (name) => ({ title: `${name} is staying`, text: "They kept their account" }), { friendId: me.id });
  });
  return { ...me, deletesAt: null };
}

/** Accounts go by themselves once everything is settled, or the time is up. Returns whether there is something new to tell anyone. */
export async function endAccounts(db: Db, accounts: Accounts, files: Files | undefined, now: Date): Promise<boolean> {
  let ended = false;
  for (const { id, deletesAt } of await db.select({ id: users.id, deletesAt: users.deletesAt }).from(users).where(and(isNotNull(users.deletesAt), isNull(users.deletedAt))))
    // One that does not work must not hold up the others.
    if (await finish(db, accounts, files, id, now, deletesAt! <= now).catch((error) => (console.error("Could not delete an account:", reason(error)), false))) ended = true;
  // Clerk may not have answered when the account went. The number that it gave them stays here until it has, and as long as an old token may still come.
  for (const { id, clerkId } of await db.select({ id: users.id, clerkId: users.clerkId }).from(users).where(and(lte(users.deletedAt, new Date(now.getTime() - TOKENS_MS)), isNotNull(users.clerkId))))
    if (await signOutForGood(accounts, clerkId!)) await db.update(users).set({ clerkId: null }).where(and(eq(users.id, id), eq(users.clerkId, clerkId!), isNotNull(users.deletedAt)));
  // Nothing is left to come back to.
  await db.update(users).set({ returnMark: null }).where(and(isNotNull(users.returnMark), not(owes)));
  // Nor a reason to reach them.
  const gone = db.select({ id: users.id }).from(users).where(isNotNull(users.deletedAt));
  await db.update(people).set(NOWHERE).where(and(inArray(people.accountId, gone), or(isNotNull(people.phone), isNotNull(people.email)), not(owesThem)));
  return ended;
}

const signOutForGood = (accounts: Accounts, clerkId: string) => accounts.remove(clerkId).then(() => true, (error) => (console.error("Could not delete an account at Clerk:", reason(error)), false));

/** Whether this friend still owes something to whoever has them on their list. */
const owesThem = sql`EXISTS (SELECT 1 FROM shares s JOIN payments p ON p.id = s.payment_id WHERE s.person_id = ${people.id} AND s.settled_at IS NULL AND p.payer_id <> ${people.accountId})`;

/** Whether this account still owes something. */
const owes = sql`EXISTS (SELECT 1 FROM shares s JOIN people p ON p.id = s.person_id WHERE p.account_id = ${users.id} AND s.settled_at IS NULL)`;

/**
 * Gives someone who still owes something their account back, once they have proved its address again. It is the same row, so every bill
 * and everything adjusted is as it was. What they had filled in about themselves is gone, and they fill it in again.
 */
export async function comeBack(tx: Db, clerkId: string, email: string, mark: string, now: Date): Promise<boolean> {
  const gone = and(eq(users.returnMark, mark), isNotNull(users.deletedAt), owes, notExists(tx.select({ id: taken.id }).from(taken).where(eq(taken.email, email))));
  const [found] = await tx.select({ id: users.id }).from(users).where(gone);
  if (!found) return false;
  // Everyone's list is held before anything changes, in the order of their ID. Of several first requests only one finds the mark after that.
  await holdLists(tx, found.id, ...(await tx.select({ id: people.ownerId }).from(people).where(or(eq(people.accountId, found.id), eq(people.email, email)))).map((one) => one.id));
  const [back] = await tx.update(users).set({ clerkId, email, name: "", returnMark: null, deletedAt: null, updatedAt: now }).where(and(eq(users.id, found.id), gone)).returning({ id: users.id, name: users.name });
  if (!back) return false;
  const open = await openWith(tx, back.id);
  // A friend may have added them again in the meantime. Both are the same person, under the newer name.
  const added = await tx.select({ id: people.id, ownerId: people.ownerId, phone: people.phone }).from(people).where(and(eq(people.email, email), isNull(people.accountId), isNull(people.removedAt), ne(people.ownerId, back.id)));
  for (const { id, ownerId, phone } of added) {
    const before = and(eq(people.ownerId, ownerId), eq(people.accountId, back.id), isNull(people.removedAt));
    const [old] = await tx.select({ phone: people.phone, phoneTyped: people.phoneTyped }).from(people).where(before);
    await tx.update(people).set({ removedAt: now, ...NOWHERE }).where(before);
    if (old?.phone && !phone) await tx.update(people).set(old).where(eq(people.id, id));
    await link(tx, ownerId, id, back.id);
  }
  for (const friend of await live(tx, open.map((one) => one.userId))) await keepPerson(tx, back, { name: nameOf(null, friend), phone: null, email: null }, friend.id);
  for (const { userId, paise } of open) await leaveNotice(tx, back, userId, "paid", null, now, (name) => ({ title: `${name} is back on SlashIt`, text: paise < 0 ? `They see again that they owe you ${formatRupees(-paise)}` : "What's between you is there again" }), { friendId: back.id });
  return true;
}

/** Empties the account and takes it out of everything, unless something is open and there is still time. Returns whether it is gone. */
async function finish(db: Db, accounts: Accounts, files: Files | undefined, id: string, now: Date, /** The time is up. */ must: boolean): Promise<boolean> {
  const gone = await db.transaction(async (tx) => {
    // Groups come first, then people's lists and then shares, each in the order of their ID, as everywhere.
    const mine = await tx.select({ id: groups.id }).from(groups).leftJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, id))).where(or(eq(groups.ownerId, id), isNotNull(groupMembers.userId))).orderBy(groups.id);
    for (const group of mine) await closeGroup(tx, group.id);
    const friends = await tx.select({ id: people.ownerId }).from(people).where(eq(people.accountId, id));
    await holdLists(tx, id, ...friends.map((one) => one.id));
    const [user] = await tx.select({ id: users.id, name: users.name, photo: users.photo, email: users.email, clerkId: users.clerkId, deletedAt: users.deletedAt }).from(users).where(eq(users.id, id));
    if (!user || user.deletedAt || (!must && (await openWith(tx, id)).length)) return null;

    const sent = await tx.select().from(groupTransfers).where(or(eq(groupTransfers.fromId, id), eq(groupTransfers.toId, id))).orderBy(groupTransfers.id);
    const between = tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).innerJoin(people, eq(people.id, shares.personId)).where(or(eq(payments.payerId, id), eq(people.accountId, id)));
    await tx.select({ id: shares.id }).from(shares).where(or(inArray(shares.id, between), inArray(shares.id, sent.flatMap((one) => one.covers.map((cover) => cover.shareId))))).orderBy(shares.id).for("update");
    // Nobody is left who could confirm it, so nothing counts as paid.
    for (const one of sent) await letGo(tx, null, one, now);

    await tx.delete(notices).where(eq(notices.friendId, id));
    await tell(tx, user, await endDebts(tx, id, now), now);
    await tx.delete(monthlySplits).where(inArray(monthlySplits.templateId, tx.select({ id: payments.id }).from(payments).where(eq(payments.payerId, id))));
    for (const group of mine) await leaveGroup(tx, user, group.id, now);
    await tx.delete(loanRequests).where(or(eq(loanRequests.fromId, id), eq(loanRequests.toId, id)));
    await tx.delete(friendRequests).where(or(eq(friendRequests.fromId, id), eq(friendRequests.toId, id)));
    await leaveLists(tx, id, now);
    await clearBills(tx, id, now);
    for (const table of [notices, devices, telemetry]) await tx.delete(table).where(eq(table.userId, id));
    await tx.delete(payLinks).where(eq(payLinks.ownerId, id));
    await tx.update(users).set({ name: GONE, email: null, phone: null, username: null, usernameAt: null, upiId: null, photo: null, deletesAt: null, deletedAt: now, returnMark: user.email && accounts.mark(user.email), updatedAt: now }).where(eq(users.id, id));
    await tx.update(users).set({ returnMark: null }).where(and(eq(users.id, id), not(owes)));
    return user;
  });
  if (!gone) return false;
  await removePicture(files, "photo", gone.photo);
  if (gone.clerkId) await signOutForGood(accounts, gone.clerkId);
  return true;
}

/** Ends what others owe this account, and leaves what it owes them. Returns both for each of them: above zero is what they owed. */
async function endDebts(tx: Db, id: string, now: Date): Promise<Open[]> {
  const settle = async (ids: string[], by: "me" | "them") => {
    if (ids.length) await logged(tx, id, now, inArray(shares.id, ids), () => tx.update(shares).set({ settledAt: now, settledBy: by === "me" ? id : shares.claimedBy, ...UNCLAIMED }).where(inArray(shares.id, ids)));
  };
  await settle(await received(tx, id), "them");

  const open = await sharesWith(tx, { id }, null, "open");
  const sum = (debts: Debt[]) => debts.reduce((total, debt) => total + debt.paise, 0);
  const over: Debt[] = [];
  const result: Open[] = [];
  for (const [userId, debts] of Map.groupBy(open, (debt) => debt.userId)) {
    const bills = debts.filter((debt) => !debt.reserved);
    const apart = debts.filter((debt) => debt.reserved);
    // The two owe each other. If this account owes less, or as much, all of that is used up by what it gets, and both end together.
    // If it owes more, all of it stays as it is, so that exactly the same is left for the friend as before.
    const ends = !userId || sum(bills) >= 0 ? bills : [];
    const lent = apart.filter((debt) => debt.paise > 0);
    over.push(...ends, ...lent);
    if (!userId) continue;
    const stays = debts.filter((debt) => !ends.includes(debt) && !lent.includes(debt));
    for (const paise of [sum(ends) + sum(lent), sum(stays)]) if (paise) result.push({ userId, paise });
    // Something that the friend says they paid, and that nobody can confirm any more. It is adjusted with what they get.
    const said = stays.filter((debt) => debt.paise > 0 && debt.claimed).map((debt) => debt.shareId);
    if (said.length) await logged(tx, id, now, inArray(shares.id, said), () => tx.update(shares).set(UNCLAIMED).where(inArray(shares.id, said)));
  }
  await settle(over.map((debt) => debt.shareId), "me");
  return result;
}

async function tell(tx: Db, user: { id: string; name: string }, debts: Open[], now: Date) {
  for (const [userId, theirs] of Map.groupBy(debts, (debt) => debt.userId)) {
    const text = theirs.map(({ paise }) => (paise > 0 ? `You don't owe them ${formatRupees(paise)} any more` : `They still owe you ${formatRupees(-paise)}. It stays on your list`)).join(". ");
    await leaveNotice(tx, user, userId, "paid", null, now, (name) => ({ title: `${name} deleted their account`, text }), { friendId: user.id });
  }
}

/** A group needs someone who can look after it, so whoever has been in it the longest does that now. One without anyone else goes. */
async function leaveGroup(tx: Db, user: { id: string; name: string }, id: string, now: Date) {
  await dropMember(tx, id, user.id, false, now);
  const [group] = await tx.select({ name: groups.name }).from(groups).where(and(eq(groups.id, id), eq(groups.ownerId, user.id)));
  if (!group) return;
  const [next] = await tx.select({ id: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, id)).orderBy(asc(groupMembers.joinedAt), groupMembers.userId).limit(1);
  if (!next) {
    await stopGroupRepeats(tx, id, null, now);
    await tx.delete(groups).where(eq(groups.id, id));
    return;
  }
  await tx.update(groups).set({ ownerId: next.id, updatedAt: now }).where(eq(groups.id, id));
  await leaveNotice(tx, user, next.id, "splits", null, now, (name) => ({ title: `${group.name} is yours now`, text: `${name} deleted their account, so you look after the group` }), { groupId: id });
}

/** On the lists of others they stay as a name as long as they owe something, and are no friend any more otherwise. Only whoever gets that money keeps a way to reach them, and the name only whoever sees a bill with them. */
async function leaveLists(tx: Db, id: string, now: Date) {
  const theirs = eq(people.accountId, id);
  // Whoever still gets money keeps what they typed themselves to reach them, until it is paid.
  await tx.update(people).set({ phone: null }).where(and(theirs, not(people.phoneTyped)));
  await tx.update(people).set(NOWHERE).where(and(theirs, not(owesThem)));
  const left = await tx.update(people).set({ removedAt: now }).where(and(theirs, isNull(people.removedAt), not(owesThem))).returning({ id: people.id });
  if (left.length) await friendsLeft(tx, left.map((one) => one.id));
  const friend = alias(people, "friend");
  const withThem = tx.select({ id: shares.paymentId }).from(shares).innerJoin(friend, eq(friend.id, shares.personId)).where(eq(friend.accountId, people.ownerId));
  const inGroups = tx.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, people.ownerId));
  const seen = tx.select({ id: payments.id }).from(payments).where(and(eq(payments.payerId, id), or(inArray(payments.id, withThem), inArray(payments.groupId, inGroups))));
  await tx.delete(people).where(and(theirs, isNotNull(people.removedAt), unused(tx), notExists(seen)));
  await tx.update(people).set({ ...NOWHERE, removedAt: now }).where(eq(people.ownerId, id));
}

/**
 * Bills stay for the friends in them. Payment pictures, and what was read in them, stay to learn from (the owner's decision, 2027-01-02).
 * What nobody else has a part in, and has neither, goes.
 */
async function clearBills(tx: Db, id: string, now: Date) {
  const own = eq(payments.payerId, id);
  const others = tx.select({ id: shares.paymentId }).from(shares).innerJoin(people, eq(people.id, shares.personId)).innerJoin(users, eq(users.id, people.accountId)).where(isNull(users.deletedAt));
  const seen = sql`(${payments.groupId} IS NOT NULL OR ${payments.id} IN ${others})`;
  const read = tx.select({ id: readings.paymentId }).from(readings);
  const drop = (await tx.select({ id: payments.id }).from(payments).where(and(own, isNull(payments.image), sql`NOT ${seen}`, sql`${payments.id} NOT IN ${read}`))).map((one) => one.id);
  if (drop.length) await logged(tx, id, now, inArray(shares.paymentId, drop), () => tx.delete(payments).where(inArray(payments.id, drop)), { deleted: true });
  await tx.update(payments).set({ upiRef: null }).where(own);
  const mine = eq(people.ownerId, id);
  await tx.delete(people).where(and(mine, unused(tx)));
  // A friend without an account is named only to those who see the bill.
  const shown = tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).where(and(eq(shares.personId, people.id), seen));
  await tx.update(people).set({ name: "A friend" }).where(and(mine, notExists(shown)));
}
