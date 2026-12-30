import type { Me, Notices, NoticeSettings } from "@slashit/core";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { devices, friendRequests, notices, people, users } from "./schema";

/** `data` tells the app what to open. */
export type PushMessage = { to: string; title: string; text: string; tag: string; channel: Kind; paymentId: string | null; requestId: string | null };
/** Hands messages to the phones, and returns the addresses that no longer exist. */
export type Push = (messages: PushMessage[]) => Promise<string[]>;

type Kind = "splits" | "paid" | "friends";
type Words = { title: string; text: string };

const KEEP = 50;
/** Anything older is not news any more. This matters only when the server was down. */
const FRESH = 3600 * 1000;

/** Leaves a notice for this account, if a friend has one. `say` gets the name they know me by. */
export async function leaveNotice(tx: Db, me: Me, userId: string | null, kind: Kind, paymentId: string | null, now: Date, say: (name: string) => Words, requestId: string | null = null): Promise<void> {
  if (!userId || userId === me.id) return;
  const [known] = await tx.select({ name: people.name }).from(people).where(and(eq(people.ownerId, userId), eq(people.accountId, me.id)));
  await tx.insert(notices).values({ userId, kind, paymentId, requestId, createdAt: now, ...say(known?.name || me.name || "A friend") });
}

export async function listNotices(db: Db, me: Me): Promise<Notices> {
  const waits = and(isNull(friendRequests.rejectedAt), isNotNull(friendRequests.personId));
  const list = await db
    .select({ id: notices.id, title: notices.title, text: notices.text, paymentId: notices.paymentId, requestId: notices.requestId, createdAt: notices.createdAt, seenAt: notices.seenAt })
    .from(notices)
    .leftJoin(friendRequests, eq(friendRequests.id, notices.requestId))
    .where(and(eq(notices.userId, me.id), or(isNull(notices.requestId), waits)))
    // Requests come first, so that none of them drops off the end before it is answered.
    .orderBy(sql`${notices.requestId} IS NULL`, desc(notices.createdAt), notices.id)
    .limit(KEEP);
  const [settings] = await db.select({ splits: users.notifySplits, paid: users.notifyPaid, friends: users.notifyFriends }).from(users).where(eq(users.id, me.id));
  return {
    settings: settings!,
    list: list.map(({ createdAt, seenAt, ...notice }) => ({ ...notice, createdAt: createdAt.toISOString(), seen: seenAt !== null })),
  };
}

export async function markSeen(db: Db, me: Me, now: Date): Promise<void> {
  await db.update(notices).set({ seenAt: now }).where(and(eq(notices.userId, me.id), isNull(notices.seenAt)));
}

export async function saveNoticeSettings(db: Db, me: Me, { splits, paid, friends }: NoticeSettings): Promise<void> {
  await db.update(users).set({ notifySplits: splits, notifyPaid: paid, notifyFriends: friends }).where(eq(users.id, me.id));
}

/** A phone belongs to whoever signed in on it last. */
export async function saveDevice(db: Db, { id: userId }: Me, sessionId: string, token: string): Promise<void> {
  await db.insert(devices).values({ token, userId, sessionId }).onConflictDoUpdate({ target: devices.token, set: { userId, sessionId } });
}

export async function forgetDevices(db: Db, sessionId: string): Promise<void> {
  await db.delete(devices).where(eq(devices.sessionId, sessionId));
}

/** Sends every notice that has not been sent yet. It is called after the change is saved, and nothing waits for it. */
export async function deliver(db: Db, push: Push, now: Date): Promise<void> {
  const unsent = db.$with("unsent").as(db.update(notices).set({ pushedAt: now }).where(isNull(notices.pushedAt)).returning());
  const rows = await db
    .with(unsent)
    .select({ to: devices.token, title: unsent.title, text: unsent.text, tag: unsent.id, channel: unsent.kind, paymentId: unsent.paymentId, requestId: unsent.requestId })
    .from(unsent)
    .innerJoin(users, eq(users.id, unsent.userId))
    .innerJoin(devices, eq(devices.userId, users.id))
    .where(
      and(
        gt(unsent.createdAt, new Date(now.getTime() - FRESH)),
        or(and(eq(unsent.kind, "splits"), eq(users.notifySplits, true)), and(eq(unsent.kind, "paid"), eq(users.notifyPaid, true)), and(eq(unsent.kind, "friends"), eq(users.notifyFriends, true))),
      ),
    )
    .orderBy(unsent.createdAt);
  if (!rows.length) return;
  const gone = await push(rows);
  if (gone.length) await db.delete(devices).where(inArray(devices.token, gone));
}
