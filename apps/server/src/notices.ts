import type { Me, Notices, NoticeSettings } from "@slashit/core";
import { and, arrayOverlaps, desc, eq, gt, inArray, isNotNull, isNull, or, sql, type SQLWrapper } from "drizzle-orm";
import type { Db } from "./db";
import { devices, friendRequests, notices, people, shares, users } from "./schema";

/** `data` tells the app what to open. */
export type PushMessage = { to: string; title: string; text: string; tag: string; channel: Kind; paymentId: string | null; groupId: string | null; requestId: string | null; /** It has a question with a yes and a no. */ asks: boolean };
/** Hands messages to the phones, and returns the addresses that no longer exist. */
export type Push = (messages: PushMessage[]) => Promise<string[]>;

type Kind = "splits" | "paid" | "friends";
type Words = { title: string; text: string };

const KEEP = 50;
/** Anything older is not news any more. This matters only when the server was down. */
const FRESH = 3600 * 1000;

/** Leaves a notice for this account, if a friend has one. `say` gets the name they know me by. */
export async function leaveNotice(tx: Db, me: Pick<Me, "id" | "name">, userId: string | null, kind: Kind, paymentId: string | null, now: Date, say: (name: string) => Words, about: { requestId?: string; groupId?: string; /** Asks whether these are right. */ shareIds?: string[] } = {}): Promise<void> {
  if (!userId || userId === me.id) return;
  const [known] = await tx.select({ name: people.name }).from(people).where(and(eq(people.ownerId, userId), eq(people.accountId, me.id)));
  // Only the newest notice about a share asks about it.
  if (about.shareIds)
    await tx
      .update(notices)
      .set({ shareIds: sql`(SELECT array_agg(one) FROM unnest(${notices.shareIds}) AS one WHERE NOT one = ANY(${sql.param(about.shareIds, notices.shareIds)}))` })
      .where(and(eq(notices.userId, userId), eq(notices.kind, kind), arrayOverlaps(notices.shareIds, about.shareIds)));
  await tx.insert(notices).values({ userId, kind, paymentId, ...about, createdAt: now, ...say(known?.name || me.name || "A friend") });
}

/** A question, with what happens without an answer, if anything does. Money given is not paid but cleared. */
function question(ends: Date | null, given: boolean, now: Date): string {
  if (!ends) return "Is this right?";
  const days = Math.max(1, Math.ceil((ends.getTime() - now.getTime()) / 86_400_000));
  return `Is this right? If you don't answer, it counts as ${given ? "cleared" : "paid"} in ${days === 1 ? "1 day" : `${days} days`}`;
}
const endOf = (kind: SQLWrapper, shareIds: SQLWrapper) => sql<Date | null>`(SELECT min(s.claim_ends) FROM shares s WHERE s.id = ANY(${shareIds}) AND ${kind} = 'paid')`.mapWith(shares.claimEnds);
/** Whether all of its shares are of money given. */
const allGiven = (shareIds: SQLWrapper) => sql<boolean>`coalesce((SELECT bool_and(p.given) FROM shares s JOIN payments p ON p.id = s.payment_id WHERE s.id = ANY(${shareIds})), false)`;
/** Whether one of its shares still waits for an answer from whoever got the notice. */
export const waiting = sql<boolean>`EXISTS (
  SELECT 1 FROM shares s JOIN payments p ON p.id = s.payment_id JOIN people f ON f.id = s.person_id
  WHERE s.id = ANY(${notices.shareIds}) AND s.settled_at IS NULL AND CASE ${notices.kind}
    WHEN 'paid' THEN s.claimed_at IS NOT NULL AND s.claimed_by IS DISTINCT FROM ${notices.userId} AND ${notices.userId} IN (p.payer_id, f.account_id)
    ELSE s.agreed IS NULL AND f.account_id = ${notices.userId} END)`;

export async function listNotices(db: Db, me: Me, now: Date, /** The app has the buttons to answer with. */ canAnswer: boolean): Promise<Notices> {
  const waits = and(isNull(friendRequests.rejectedAt), isNotNull(friendRequests.personId));
  const list = await db
    .select({ id: notices.id, title: notices.title, text: notices.text, paymentId: notices.paymentId, groupId: notices.groupId, requestId: notices.requestId, asks: waiting, ends: endOf(notices.kind, notices.shareIds), given: allGiven(notices.shareIds), createdAt: notices.createdAt, seenAt: notices.seenAt })
    .from(notices)
    .leftJoin(friendRequests, eq(friendRequests.id, notices.requestId))
    .where(and(eq(notices.userId, me.id), or(isNull(notices.requestId), waits)))
    // Requests and questions come first, so that none of them drops off the end before it is answered.
    .orderBy(sql`${notices.requestId} IS NULL AND NOT ${waiting}`, desc(notices.createdAt), notices.id)
    .limit(KEEP);
  const [settings] = await db.select({ splits: users.notifySplits, paid: users.notifyPaid, friends: users.notifyFriends }).from(users).where(eq(users.id, me.id));
  return {
    settings: settings!,
    list: list.map(({ createdAt, seenAt, text, ends, given, ...notice }) => ({ ...notice, text: notice.asks && canAnswer ? `${text}. ${question(ends, given, now)}` : text, createdAt: createdAt.toISOString(), seen: seenAt !== null })),
  };
}

export async function markSeen(db: Db, me: Me, now: Date): Promise<void> {
  await db.update(notices).set({ seenAt: now }).where(and(eq(notices.userId, me.id), isNull(notices.seenAt)));
}

export async function saveNoticeSettings(db: Db, me: Me, { splits, paid, friends }: NoticeSettings): Promise<void> {
  await db.update(users).set({ notifySplits: splits, notifyPaid: paid, notifyFriends: friends }).where(eq(users.id, me.id));
}

/** A phone belongs to whoever signed in on it last. */
export async function saveDevice(db: Db, { id: userId }: Me, sessionId: string, token: string, asks: boolean): Promise<void> {
  await db.insert(devices).values({ token, userId, sessionId, asks }).onConflictDoUpdate({ target: devices.token, set: { userId, sessionId, asks } });
}

export async function forgetDevices(db: Db, sessionId: string): Promise<void> {
  await db.delete(devices).where(eq(devices.sessionId, sessionId));
}

/** Sends every notice that has not been sent yet. It is called after the change is saved, and nothing waits for it. */
export async function deliver(db: Db, push: Push, now: Date): Promise<void> {
  const unsent = db.$with("unsent").as(db.update(notices).set({ pushedAt: now }).where(isNull(notices.pushedAt)).returning());
  const rows = await db
    .with(unsent)
    .select({ to: devices.token, title: unsent.title, text: unsent.text, tag: unsent.id, channel: unsent.kind, paymentId: unsent.paymentId, groupId: unsent.groupId, requestId: unsent.requestId, asks: sql<boolean>`${unsent.shareIds} IS NOT NULL AND ${devices.asks}`, ends: endOf(unsent.kind, unsent.shareIds), given: allGiven(unsent.shareIds) })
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
  const gone = await push(rows.map(({ ends, given, ...row }) => (row.asks ? { ...row, text: `${row.text}. ${question(ends, given, now)}` } : row)));
  if (gone.length) await db.delete(devices).where(inArray(devices.token, gone));
}
