import { hideNumber, SEARCH_MOST, USERNAME_DAYS, usernameIdeas, type Found, type Me, type UsernameHeld } from "@slashit/core";
import { and, count, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { updateProfile } from "./auth";
import type { Db } from "./db";
import { HttpError, isTaken } from "./errors";
import { friendRequests, payments, people, shares, users } from "./schema";

/** My own is free for me. Someone can still take it before I do. */
export const isFree = async (db: Db, me: Me, username: string) => ({ free: !(await db.$count(users, and(eq(users.username, username), ne(users.id, me.id)))) });

/** A few that nobody has. */
export async function freeIdeas(db: Db, me: Me): Promise<string[]> {
  const ideas = usernameIdeas(me.name);
  const taken = ideas.length ? await db.select({ username: users.username }).from(users).where(inArray(users.username, ideas)) : [];
  return ideas.filter((idea) => !taken.some(({ username }) => username === idea)).slice(0, 3);
}

/** What has to happen before I can change my username: all that I owe or am owed is paid, and 30 days have passed. The first one can always be picked. */
export async function usernameHeldBy(db: Db, me: Me, now: Date): Promise<UsernameHeld> {
  const [user] = await db.select({ username: users.username, since: users.usernameAt }).from(users).where(eq(users.id, me.id));
  if (!user?.username) return { open: 0, from: null };
  const from = new Date((user.since?.getTime() ?? 0) + USERNAME_DAYS * 24 * 3600 * 1000);
  const [unpaid] = await db
    .select({ open: count() })
    .from(shares)
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .innerJoin(people, eq(people.id, shares.personId))
    .where(and(isNull(shares.settledAt), or(eq(payments.payerId, me.id), eq(people.accountId, me.id))));
  return { open: unpaid!.open, from: from > now ? from.toISOString() : null };
}

/** Friends are linked to the account and not to its username. But they know whom they owe by it, so it stays until everything is paid. */
export async function setUsername(db: Db, me: Me, username: string, now: Date): Promise<Me> {
  if (username === me.username) return me;
  const { open, from } = await usernameHeldBy(db, me, now);
  if (from) throw new HttpError(409, "too_soon", `A username can be changed once every ${USERNAME_DAYS} days`);
  if (open) throw new HttpError(409, "not_settled", `${open === 1 ? "1 share still has" : `${open} shares still have`} to be paid. Settle up first, then change your username`);
  try {
    return await updateProfile(db, me, { username, usernameAt: now });
  } catch (error) {
    if (isTaken(error, "users_username_unique")) throw new HttpError(409, "username_taken", `@${username} is taken`);
    throw error;
  }
}

/**
 * Finds people by the start of their username or of any part of their name. A UPI ID has to be typed in full: it often is a
 * phone number, which could otherwise be guessed one digit at a time.
 */
export async function search(db: Db, me: Me, text: string): Promise<Found[]> {
  const typed = text.replace(/\s+/g, " ").toLowerCase();
  const starts = `${typed.replace(/^@/, "").replace(/[\\%_]/g, "\\$&")}%`;
  const byUsername = sql<boolean>`${users.username} LIKE ${starts}`;
  const byName = sql<boolean>`(' ' || lower(${users.name})) LIKE ${`% ${starts}`}`;
  const match = typed.startsWith("@") ? byUsername : typed.includes("@") ? eq(sql`lower(${users.upiId})`, typed) : or(byUsername, byName);
  const rows = await db
    .select({ username: users.username, name: users.name, upiId: users.upiId, friend: people.id, asked: friendRequests.personId })
    .from(users)
    .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, users.id), isNull(people.removedAt)))
    .leftJoin(friendRequests, and(eq(friendRequests.fromId, me.id), eq(friendRequests.toId, users.id)))
    .where(and(isNotNull(users.username), ne(users.id, me.id), match))
    // Friends first, then usernames that fit, and the shortest of those, which is the one typed in full if there is one.
    .orderBy(sql`${people.id} IS NULL`, sql`NOT ${byUsername}`, sql`length(${users.username})`, users.username)
    .limit(SEARCH_MOST);
  return rows.map(({ username, name, upiId, friend, asked }) => ({ username: username!, name, upiId: upiId && hideNumber(upiId), personId: friend ?? asked, joined: friend !== null }));
}
