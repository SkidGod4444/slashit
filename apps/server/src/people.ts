import { formatPhone, type Me, type Person } from "@slashit/core";
import { and, desc, eq, exists, getTableColumns, inArray, isNotNull, isNull, max, ne, notExists, notInArray, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { friendsLeft } from "./monthly";
import { friendRequests, groupMembers, history, loanRequests, notices, payments, people, shares, users } from "./schema";

// A friend is linked to an account by its proved email address, because that account said yes to a friend request, or because
// the two people share a group or a payment. Numbers are only what people say they are, so an equal number never links anyone.

/** Whether a friend is linked to an account that is still there. */
export const joined = sql<boolean>`EXISTS (SELECT 1 FROM users a WHERE a.id = ${people.accountId} AND a.deleted_at IS NULL)`;
/** Of their account, or of the one that was asked and has not said yes. */
export const username = sql<string | null>`(SELECT u.username FROM users u WHERE u.id = COALESCE(people.account_id, (SELECT r.to_id FROM friend_requests r WHERE r.person_id = people.id)))`;
/** Of their account, once they have me on their list too or are in a group with me. Adding someone does not ask them, so it alone does not show their picture. */
export const photo = sql<string | null>`(SELECT u.photo FROM users u WHERE u.id = people.account_id AND (
  EXISTS (SELECT 1 FROM people back WHERE back.owner_id = u.id AND back.account_id = people.owner_id AND back.removed_at IS NULL)
  OR EXISTS (SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id = mine.group_id WHERE mine.user_id = people.owner_id AND theirs.user_id = u.id)))`;
export const person = { id: people.id, userId: people.accountId, name: people.name, username, phone: people.phone, email: people.email, joined };

/** What this account is called. Of one that is deleted nobody knows any more who it was, apart from those who had them on their list. */
export const called = (me: { id: string }, user: { id: SQLWrapper; name: SQLWrapper; deletedAt: SQLWrapper }) =>
  sql<string>`COALESCE((SELECT p.name FROM people p WHERE ${user.deletedAt} IS NOT NULL AND p.owner_id = ${me.id} AND p.account_id = ${user.id}), ${user.name})`;

/** What a user is called by someone who may have them on their own list. */
export const nameOf = (known: string | null | undefined, user: { name: string; phone: string | null }) => known || user.name || (user.phone ? formatPhone(user.phone) : "Someone");

/** Friends used most recently come first. */
export async function listPeople(db: Db, me: Me): Promise<Person[]> {
  return db
    .select(person)
    .from(people)
    .leftJoin(shares, eq(shares.personId, people.id))
    .leftJoin(payments, eq(payments.id, shares.paymentId))
    .where(and(eq(people.ownerId, me.id), isNull(people.removedAt)))
    .groupBy(people.id)
    .orderBy(desc(sql`GREATEST(${max(payments.createdAt)}, ${people.createdAt})`), people.name);
}

/** Without a way to reach them. */
export const NOWHERE = { phone: null, phoneTyped: false, email: null };

type Fields = { name: string; phone: string | null; email: string | null };

/** Adding someone who is already there returns the friend you have, with the name you gave them, and fills in what was missing. */
export async function addPerson(db: Db, me: Me, { userId, ...input }: Fields & { userId: string | null }): Promise<Person> {
  refuseMyself(me, input, userId);
  return db.transaction(async (tx) => {
    await holdLists(tx, me.id);
    if (userId && !(await isAround(tx, me, userId))) throw new HttpError(400, "unknown_person", "You do not share a group or a payment with them any more");
    return keepPerson(tx, me, input, userId);
  });
}

/** Puts someone on this person's list, or finds them there. `userId` is for an account that may be linked without its address. */
export async function keepPerson(tx: Db, me: { id: string }, input: Fields, userId: string | null): Promise<Person> {
  const accountId = userId ?? (await accountWith(tx, input.email));
  const [asked] = accountId ? await tx.select({ personId: friendRequests.personId }).from(friendRequests).where(and(eq(friendRequests.fromId, me.id), eq(friendRequests.toId, accountId))) : [];
  const same = or(accountId ? eq(people.accountId, accountId) : undefined, asked?.personId ? eq(people.id, asked.personId) : undefined, input.email ? eq(people.email, input.email) : undefined, input.phone ? eq(people.phone, input.phone) : undefined);
  const mine = same ? await tx.select({ ...getTableColumns(people), joined }).from(people).where(and(eq(people.ownerId, me.id), isNull(people.removedAt), same)) : [];
  // Someone who deleted their account can still have a number or an address here. A new account is somebody new, whatever number it has.
  const here = mine.filter((one) => !accountId || !one.accountId || one.accountId === accountId || one.joined);
  // Someone else in a group can say that they have the number of a friend of mine. That does not make them this friend.
  const old = here.find((one) => accountId && one.accountId === accountId) ?? here.find((one) => one.id === asked?.personId && !one.accountId) ?? here.find((one) => input.email && one.email === input.email) ?? (userId ? undefined : here.find((one) => input.phone && one.phone === input.phone));
  const free = <K extends "phone" | "email" | "accountId">(key: K, value: string | null) => (value && !mine.some((one) => one !== old && one[key] === value) ? value : null);
  const given = { phone: free("phone", input.phone), email: free("email", input.email) };
  // With an account chosen from a group or a payment, the app sends the number of that account along.
  const typed = !userId && input.phone !== null;
  const [{ id }] = (old
    ? await tx.update(people).set({ phone: old.phone ?? given.phone, phoneTyped: old.phone && old.phone !== input.phone ? old.phoneTyped : old.phoneTyped || (typed && (old.phone ?? given.phone) !== null), email: old.email ?? given.email, updatedAt: sql`now()` }).where(eq(people.id, old.id)).returning({ id: people.id })
    : await tx.insert(people).values({ ownerId: me.id, name: input.name, ...given, phoneTyped: typed && given.phone !== null }).returning({ id: people.id })) as [{ id: string }];
  const linked = old?.accountId ?? free("accountId", accountId);
  if (linked && linked === accountId) await link(tx, me.id, id, linked);
  return findPerson(tx, id);
}

const findPerson = async (tx: Db, id: string): Promise<Person> => (await tx.select(person).from(people).where(eq(people.id, id)))[0]!;

/** Links a friend to an account. There is nothing left to ask then, and if they were friends before, what was split at that time comes back to them. */
export async function link(tx: Db, ownerId: string, id: string, accountId: string): Promise<void> {
  const [before] = await tx.select({ id: people.id }).from(people).where(and(eq(people.ownerId, ownerId), eq(people.accountId, accountId), isNotNull(people.removedAt)));
  if (before) {
    const both = tx.select({ id: shares.paymentId }).from(shares).where(eq(shares.personId, id));
    // What happened to them comes along, also in payments that are deleted by now.
    await tx.update(history).set({ personId: id }).where(and(eq(history.personId, before.id), notInArray(history.paymentId, both)));
    await tx.update(shares).set({ personId: id }).where(and(eq(shares.personId, before.id), notInArray(shares.paymentId, both)));
    // Someone can be in one payment twice, as who they were and who they are now. Then the first of the two stays, as a name.
    await tx.update(people).set({ accountId: null }).where(eq(people.id, before.id));
    await tx.delete(people).where(and(eq(people.id, before.id), unused(tx)));
  }
  await tx.update(people).set({ accountId }).where(eq(people.id, id));
  await tx.delete(friendRequests).where(or(eq(friendRequests.personId, id), and(eq(friendRequests.fromId, ownerId), eq(friendRequests.toId, accountId))));
}

/** Friends who are in no payment. */
export const unused = (tx: Db) => notExists(tx.select({ id: shares.id }).from(shares).where(eq(shares.personId, people.id)));

/**
 * Ends a friendship on both lists, once nothing is left to pay between the two. `account` is the other side, if they have one,
 * and `id` is the friend on my own list, if they are there. The payments stay where they are, for both.
 */
export async function removeFriend(db: Db, me: Me, id: string | null, account: string | null, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await holdLists(tx, ...[me.id, account].filter((one) => one !== null));
    const either = await tx
      .select({ id: people.id, removedAt: people.removedAt })
      .from(people)
      .where(or(id ? and(eq(people.ownerId, me.id), eq(people.id, id)) : undefined, account ? and(eq(people.ownerId, account), eq(people.accountId, me.id)) : undefined));
    const ids = either.map((one) => one.id);
    const open = await tx.$count(shares, and(inArray(shares.personId, ids), isNull(shares.settledAt)));
    if (open) throw new HttpError(409, "not_settled", `${open === 1 ? "1 payment" : `${open} payments`} between you still ${open === 1 ? "has" : "have"} to be paid. Settle up first`);
    if (either.every((one) => one.removedAt)) throw notFound();
    await tx.delete(people).where(and(inArray(people.id, ids), unused(tx)));
    // Without the number and address, someone added with them later is a new friend, who has to be asked again.
    await tx.update(people).set({ removedAt: now, ...NOWHERE }).where(inArray(people.id, ids));
    await friendsLeft(tx, ids);
    await tx.update(friendRequests).set({ personId: null }).where(inArray(friendRequests.personId, ids));
    if (!account) return;
    // Nobody is asked for money by someone who is no friend any more. After a yes it may be on its way, so that one ends by itself.
    const between = or(and(eq(loanRequests.fromId, me.id), eq(loanRequests.toId, account)), and(eq(loanRequests.fromId, account), eq(loanRequests.toId, me.id)));
    const asked = await tx.update(loanRequests).set({ state: "withdrawn", changedAt: now }).where(and(between, eq(loanRequests.state, "asked"))).returning({ id: loanRequests.id });
    await tx.delete(notices).where(inArray(notices.loanId, asked.map((one) => one.id)));
  });
}

export async function updatePerson(db: Db, me: Me, id: string, input: Fields): Promise<Person> {
  refuseMyself(me, input, null);
  return db.transaction(async (tx) => {
    await holdLists(tx, me.id);
    const [old] = await tx.select({ phone: people.phone, phoneTyped: people.phoneTyped, email: people.email, accountId: people.accountId, proved: users.email, theirs: users.phone, deletedAt: users.deletedAt }).from(people).leftJoin(users, eq(users.id, people.accountId)).where(and(eq(people.id, id), eq(people.ownerId, me.id), isNull(people.removedAt)));
    if (!old) throw notFound();
    // Another address means another account, or none if it was the old address that linked them.
    const accountId = input.email === old.email ? old.accountId : ((await accountWith(tx, input.email)) ?? (old.email && old.email === old.proved ? null : old.accountId));
    if (accountId !== old.accountId) {
      // Whoever comes back with a new account starts empty. Old bills must not turn up there, or count twice.
      if (old.deletedAt) throw new HttpError(409, "account_gone", "This friend deleted their account. Add them as a new friend");
      const linked = await tx.select({ held: shares.heldPaise, paid: shares.groupPaidPaise, credit: payments.groupCredit })
        .from(shares).innerJoin(payments, eq(payments.id, shares.paymentId))
        .where(eq(shares.personId, id)).orderBy(shares.id).for("update", { of: shares });
      if (linked.some((one) => one.held || one.paid || one.credit))
        throw new HttpError(409, "group_paid", "This friend is part of a group repayment. Keep the same account.");
    }
    const taken = async (what: ReturnType<typeof eq>) => (await tx.select({ name: people.name }).from(people).where(and(eq(people.ownerId, me.id), isNull(people.removedAt), ne(people.id, id), what)))[0];
    const byPhone = input.phone && (await taken(eq(people.phone, input.phone)));
    if (byPhone) throw new HttpError(409, "number_in_use", `${byPhone.name} already has that number`);
    const byEmail = (input.email && (await taken(eq(people.email, input.email)))) || (accountId && (await taken(eq(people.accountId, accountId))));
    if (byEmail) throw new HttpError(409, "email_in_use", `${byEmail.name} already has that email address`);
    // Without a number on the list, the app can have filled in the one of the account. Nobody knows then who typed it.
    const filled = !old.phone && input.phone === old.theirs;
    await tx.update(people).set({ ...input, phoneTyped: input.phone === old.phone ? old.phoneTyped : input.phone !== null && !filled, accountId: accountId === old.accountId ? accountId : null, updatedAt: sql`now()` }).where(eq(people.id, id));
    if (accountId) await link(tx, me.id, id, accountId);
    return findPerson(tx, id);
  });
}

/** Links everyone's friends with this address to the account that has just proved it. */
export async function linkFriends(tx: Db, user: Me): Promise<void> {
  const other = alias(people, "other");
  await tx
    .update(people)
    .set({ accountId: user.id })
    .where(and(eq(people.email, user.email), isNull(people.accountId), ne(people.ownerId, user.id), notExists(tx.select({ id: other.id }).from(other).where(and(eq(other.ownerId, people.ownerId), eq(other.accountId, user.id))))));
}

/**
 * Refuses anyone who is not a friend of this user, so that nobody else's friends can be put in a split. Someone who was a friend
 * when the payment was saved can stay in it, with the share they had.
 */
export async function checkPeople(tx: Db, me: Me, wanted: { personId: string; amountPaise: number }[], paymentId: string | null) {
  const found = await tx
    .select({ id: people.id, name: people.name, removedAt: people.removedAt, paise: shares.amountPaise })
    .from(people)
    .leftJoin(shares, and(eq(shares.personId, people.id), paymentId ? eq(shares.paymentId, paymentId) : sql`false`))
    .where(and(eq(people.ownerId, me.id), inArray(people.id, wanted.map((share) => share.personId))));
  if (found.length !== wanted.length) throw new HttpError(400, "unknown_person", "One of these friends no longer exists");
  const past = found.find((one) => one.removedAt && one.paise !== wanted.find((share) => share.personId === one.id)!.amountPaise);
  if (past) throw new HttpError(409, "not_friends", `You and ${past.name} are not friends any more. Add them again to split with them`);
}

/** One change to a list at a time, so that adding someone twice at once finds them the second time. Always in the same order, so that two people never wait for each other, and without holding up notices to them. */
export const holdLists = (tx: Db, ...userIds: string[]) => tx.select({ id: users.id }).from(users).where(inArray(users.id, userIds)).orderBy(users.id).for("no key update");

async function accountWith(tx: Db, email: string | null): Promise<string | null> {
  const [account] = email ? await tx.select({ id: users.id }).from(users).where(eq(users.email, email)) : [];
  return account?.id ?? null;
}

/** Whether someone is in a group with me, or has paid for me and is still a friend. */
export async function isAround(tx: Db, me: Me, userId: string): Promise<boolean> {
  const mine = alias(groupMembers, "mine");
  const together = tx.select({ id: mine.userId }).from(mine).innerJoin(groupMembers, eq(groupMembers.groupId, mine.groupId)).where(and(eq(mine.userId, me.id), eq(groupMembers.userId, userId)));
  const paid = tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).innerJoin(people, eq(people.id, shares.personId)).where(and(eq(payments.payerId, userId), eq(people.accountId, me.id), isNull(people.removedAt)));
  return (await tx.$count(users, and(eq(users.id, userId), or(exists(together), exists(paid))))) > 0;
}

export function refuseMyself(me: Me, { phone, email }: { phone: string | null; email: string | null }, userId: string | null) {
  if (phone && phone === me.phone) throw new HttpError(400, "own_number", "That is your own number");
  if (email && email === me.email) throw new HttpError(400, "own_email", "That is your own email address");
  if (userId === me.id) throw new HttpError(400, "own_account", "That is you");
}
