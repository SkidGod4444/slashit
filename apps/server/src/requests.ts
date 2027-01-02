import type { Me, Person } from "@slashit/core";
import { and, eq, gt, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { leaveNotice } from "./notices";
import { holdLists, isAround, keepPerson, person, refuseMyself } from "./people";
import { friendRequests, people, users } from "./schema";

/** How many people someone can ask in a day. */
const MOST = 30;
const DAY = 24 * 3600 * 1000;

const between = (a: string, b: string) => or(and(eq(friendRequests.fromId, a), eq(friendRequests.toId, b)), and(eq(friendRequests.fromId, b), eq(friendRequests.toId, a)));
const named = (user: { name: string }) => ({ name: user.name || "Someone", phone: null, email: null });

/**
 * Asks whoever has this username to be my friend. They are on my list at once, so that a payment can be split right away, but
 * they see nothing of it before they say yes. `personId` is a friend I already have, to connect to their account.
 */
export async function askByUsername(db: Db, me: Me, { username, personId }: { username: string; personId: string | null }, now: Date): Promise<Person> {
  return db.transaction(async (tx) => {
    const [account] = await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.username, username));
    if (!account) throw new HttpError(404, "unknown_username", `Nobody has the username @${username} any more`);
    refuseMyself(me, { phone: null, email: null }, account.id);
    await holdLists(tx, me.id, account.id);

    const [earlier] = await tx.select().from(friendRequests).where(and(eq(friendRequests.fromId, me.id), eq(friendRequests.toId, account.id)));
    const mine = await tx.select(person).from(people).where(and(eq(people.ownerId, me.id), isNull(people.removedAt), or(eq(people.accountId, account.id), personId ? eq(people.id, personId) : undefined, earlier?.personId ? eq(people.id, earlier.personId) : undefined)));
    const friend = mine.find((one) => one.id === personId);
    if (personId && !friend) throw notFound();
    const known = mine.find((one) => one.userId === account.id) ?? mine.find((one) => one.id === earlier?.personId);
    if (known && friend && known.id !== friend.id) throw new HttpError(409, "already_friend", `@${username} is already on your list as ${known.name}`);
    if (known?.userId) return known;
    if (friend?.userId && !friend.joined) throw new HttpError(409, "account_gone", `${friend.name} deleted their account. Add @${username} as a new friend`);
    if (friend?.userId) throw new HttpError(409, "already_joined", `${friend.name} already has another account on SlashIt`);

    if (!earlier && (await tx.$count(friendRequests, and(eq(friendRequests.fromId, me.id), gt(friendRequests.createdAt, new Date(now.getTime() - DAY))))) >= MOST)
      throw new HttpError(429, "too_many_requests", "You have asked many people today. Try again tomorrow");
    const id = (known ?? friend)?.id ?? (await tx.insert(people).values({ ownerId: me.id, name: named(account).name }).returning({ id: people.id }))[0]!.id;
    // This friend can be waiting for only one account.
    await tx.update(friendRequests).set({ personId: null }).where(and(eq(friendRequests.personId, id), ne(friendRequests.toId, account.id)));
    const [request] = await tx
      .insert(friendRequests)
      .values({ fromId: me.id, toId: account.id, personId: id, createdAt: now })
      .onConflictDoUpdate({ target: [friendRequests.fromId, friendRequests.toId], set: { personId: id } })
      .returning({ id: friendRequests.id });

    // Whoever asked me first has said yes already. So has everyone who has me on their list, or shares a group or a payment with me.
    const asksMe = await tx.$count(friendRequests, and(eq(friendRequests.fromId, account.id), eq(friendRequests.toId, me.id), isNotNull(friendRequests.personId)));
    if (asksMe) return befriend(tx, me, account, now);
    if ((await tx.$count(people, and(eq(people.ownerId, account.id), eq(people.accountId, me.id), isNull(people.removedAt)))) || (await isAround(tx, me, account.id))) return keepPerson(tx, me, named(account), account.id);
    if (!earlier) await leaveNotice(tx, me, account.id, "friends", null, now, (name) => ({ title: `${name} wants to be your friend`, text: me.username ? `They are @${me.username} on SlashIt` : "On SlashIt" }), { requestId: request!.id });
    const [asked] = await tx.select(person).from(people).where(eq(people.id, id));
    return asked!;
  });
}

/** Puts both on each other's list, and tells whoever asked. The friend that the request was about is now this account, with everything that was split with them. */
async function befriend(tx: Db, me: Me, asker: { id: string; name: string }, now: Date): Promise<Person> {
  await keepPerson(tx, asker, named(me), me.id);
  const friend = await keepPerson(tx, me, named(asker), asker.id);
  await tx.delete(friendRequests).where(between(me.id, asker.id));
  await leaveNotice(tx, me, asker.id, "friends", null, now, (name) => ({ title: `${name} accepted your friend request`, text: "They now see what you split with them" }));
  return friend;
}

async function findRequest(tx: Db, me: Me, id: string) {
  const [request] = await tx
    .select({ from: { id: users.id, name: users.name } })
    .from(friendRequests)
    .innerJoin(users, eq(users.id, friendRequests.fromId))
    .where(and(eq(friendRequests.id, id), eq(friendRequests.toId, me.id), isNotNull(friendRequests.personId)));
  if (!request) throw new HttpError(404, "no_request", "This friend request is not open any more");
  return request.from;
}

export async function acceptRequest(db: Db, me: Me, id: string, now: Date): Promise<Person> {
  return db.transaction(async (tx) => {
    const asker = await findRequest(tx, me, id);
    await holdLists(tx, me.id, asker.id);
    // It may have been answered on another phone, or taken back, while this one waited.
    await findRequest(tx, me, id);
    return befriend(tx, me, asker, now);
  });
}

/** Whoever asked is not told, and asking again does not reach me. I can still ask them. */
export async function rejectRequest(db: Db, me: Me, id: string, now: Date): Promise<void> {
  await findRequest(db, me, id);
  await db.update(friendRequests).set({ rejectedAt: sql`COALESCE(${friendRequests.rejectedAt}, ${now.toISOString()})` }).where(eq(friendRequests.id, id));
}
