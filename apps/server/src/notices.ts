import type { Me, Notices, NoticeSettings } from "@slashit/core";
import { and, arrayContained, arrayOverlaps, desc, eq, gt, inArray, isNotNull, isNull, not, or, sql, type SQLWrapper } from "drizzle-orm";
import type { Db } from "./db";
import { devices, friendRequests, notices, people, shares, users } from "./schema";

/** A phone shows one notification for each `tag`, so a newer one takes the place of the older. `noticeId` says which one it is. */
export type PushMessage = { to: string; title: string; text: string; tag: string; noticeId: string; channel: Kind; paymentId: string | null; groupId: string | null; requestId: string | null; /** It has a question with a yes and a no. */ asks: boolean; /** What is asked is accepted or rejected, not true or wrong. */ accepts?: true; /** The request for a loan to open. */ loanId?: string; /** The friend to open. */ friend?: string };
/** Hands messages to the phones. It says which addresses no longer exist, and which messages could not be handed over for now. */
export type Push = (messages: PushMessage[]) => Promise<{ gone: string[]; missed: PushMessage[] }>;

type Kind = "splits" | "paid" | "friends";
type Words = { title: string; text: string };

const KEEP = 50;
/** Anything older is not news any more. This matters only when the server was down. */
const FRESH = 3600 * 1000;

/** Leaves a notice for this account, if a friend has one. `say` gets the name they know me by. Automatic notices have no sender. */
export async function leaveNotice(tx: Db, me: Pick<Me, "id" | "name"> | null, userId: string | null, kind: Kind, paymentId: string | null, now: Date, say: (name: string) => Words, about: { requestId?: string; groupId?: string; /** The shares it is about. As long as one of them waits for an answer, it asks for that. */ shareIds?: string[]; /** The group repayment that it asks about. */ transferId?: string; /** The vote that it is about. */ voteId?: string; /** The request for a loan that it is about. */ loanId?: string; monthId?: string; /** The friend whose account it is about. */ friendId?: string } = {}): Promise<void> {
  if (!userId || userId === me?.id) return;
  const [to] = await tx.select({ knows: people.name }).from(users).leftJoin(people, me ? and(eq(people.ownerId, users.id), eq(people.accountId, me.id)) : sql`false`).where(and(eq(users.id, userId), isNull(users.deletedAt)));
  // Whoever has deleted their account has nobody left to tell.
  if (!to) return;
  if (about.shareIds?.length) {
    // What it said about these shares before is not true any more. It stays only if it still asks something else about them.
    const old = and(eq(notices.userId, userId), or(eq(notices.kind, kind), not(waiting(notices))));
    await tx.delete(notices).where(and(old, arrayContained(notices.shareIds, about.shareIds)));
    await tx
      .update(notices)
      .set({ shareIds: sql`(SELECT array_agg(one) FROM unnest(${notices.shareIds}) AS one WHERE NOT one = ANY(${sql.param(about.shareIds, notices.shareIds)}))` })
      .where(and(old, arrayOverlaps(notices.shareIds, about.shareIds)));
  }
  if (about.friendId) await tx.delete(notices).where(and(eq(notices.userId, userId), eq(notices.friendId, about.friendId)));
  await tx.insert(notices).values({ userId, kind, paymentId, ...about, createdAt: now, ...say(to.knows || me?.name || "A friend") });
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
export const waiting = (notice: Record<"kind" | "userId" | "shareIds", SQLWrapper>) => sql<boolean>`EXISTS (
  SELECT 1 FROM shares s JOIN payments p ON p.id = s.payment_id JOIN people f ON f.id = s.person_id
  WHERE s.id = ANY(${notice.shareIds}) AND s.settled_at IS NULL AND s.held_paise = 0 AND CASE ${notice.kind}
    WHEN 'paid' THEN s.claimed_at IS NOT NULL AND s.claimed_by IS DISTINCT FROM ${notice.userId} AND ${notice.userId} IN (p.payer_id, f.account_id)
    ELSE s.agreed IS NULL AND f.account_id = ${notice.userId} END)`;

/** What a request for a loan wants from whoever got the notice: an answer, or to hear whether the money was sent. Null when it wants nothing from them, also because the loan that needed more time is paid back. */
const loanAsks = (notice: Record<"userId" | "loanId", SQLWrapper>) => sql<"asked" | "accepted" | null>`(
  SELECT r.state FROM loan_requests r WHERE r.id = ${notice.loanId} AND r.to_id = ${notice.userId} AND r.state IN ('asked', 'accepted')
    AND (r.payment_id IS NULL OR EXISTS (SELECT 1 FROM shares s WHERE s.payment_id = r.payment_id AND s.settled_at IS NULL)))`;

export async function listNotices(db: Db, me: Me, now: Date, /** The app has the buttons to answer with. */ canAnswer: boolean): Promise<Notices> {
  const waits = and(isNull(friendRequests.rejectedAt), isNotNull(friendRequests.personId));
  const list = await db
    .select({ id: notices.id, kind: notices.kind, title: notices.title, text: notices.text, paymentId: notices.paymentId, groupId: notices.groupId, requestId: notices.requestId, shareWaits: waiting(notices), loanId: notices.loanId, loanWaits: loanAsks(notices), monthId: notices.monthId, friendId: notices.friendId, ends: endOf(notices.kind, notices.shareIds), given: allGiven(notices.shareIds), createdAt: notices.createdAt, seenAt: notices.seenAt })
    .from(notices)
    .leftJoin(friendRequests, eq(friendRequests.id, notices.requestId))
    .where(and(eq(notices.userId, me.id), or(isNull(notices.requestId), waits)))
    // Requests and questions come first, so that none of them drops off the end before it is answered.
    .orderBy(sql`${notices.requestId} IS NULL AND ${notices.monthId} IS NULL AND NOT ${waiting(notices)} AND ${loanAsks(notices)} IS NULL`, desc(notices.createdAt), notices.id)
    .limit(KEEP);
  const [settings] = await db.select({ splits: users.notifySplits, paid: users.notifyPaid, friends: users.notifyFriends }).from(users).where(eq(users.id, me.id));
  return {
    settings: settings!,
    list: list.map(({ createdAt, seenAt, text, ends, given, shareWaits, loanId, loanWaits, monthId, friendId, ...notice }) => ({
      ...notice,
      text: shareWaits && canAnswer ? `${text}. ${question(ends, given, now)}` : text,
      asks: shareWaits || loanWaits !== null,
      ...(loanId ? { loan: { id: loanId, asks: loanWaits && (loanWaits === "asked" ? "answer" : "sent") } } : {}),
      ...(monthId ? { monthly: true as const } : {}),
      ...(friendId ? { friend: `u_${friendId}` } : {}),
      createdAt: createdAt.toISOString(),
      seen: seenAt !== null,
    })),
  };
}

/** Only what was on screen counts, because another one may have come in since. An older app does not say which those were. */
export async function markSeen(db: Db, me: Me, now: Date, ids?: string[]): Promise<void> {
  await db.update(notices).set({ seenAt: now }).where(and(eq(notices.userId, me.id), isNull(notices.seenAt), ids && inArray(notices.id, ids)));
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

/** Whether something still has to be sent, because it could not be before. */
export const hasUnsent = async (db: Db, now: Date): Promise<boolean> => (await db.select({ id: notices.id }).from(notices).where(and(isNull(notices.pushedAt), gt(notices.createdAt, new Date(now.getTime() - FRESH)))).limit(1)).length > 0;

/**
 * Sends every notice that has not been sent yet. It is called after the change is saved, and nothing waits for it. Each one is
 * marked before it is sent, so that two requests at once do not both send it. Returns false when some have to be tried again. What a try sends is read anew, because it may have changed since.
 */
export async function deliver(db: Db, push: Push, now: Date): Promise<boolean> {
  const unsent = db.$with("unsent").as(db.update(notices).set({ pushedAt: now }).where(isNull(notices.pushedAt)).returning());
  const rows = await db
    .with(unsent)
    .select({ to: devices.token, title: unsent.title, text: unsent.text, tag: sql<string>`coalesce((SELECT md5(string_agg(one::text, ' ' ORDER BY one)) FROM unnest(${unsent.shareIds}) AS one), ${unsent.friendId}::text, ${unsent.id}::text)`, noticeId: unsent.id, channel: unsent.kind, paymentId: unsent.paymentId, groupId: unsent.groupId, requestId: unsent.requestId, shareWaits: sql<boolean>`${devices.asks} AND ${waiting(unsent)}`, loanId: unsent.loanId, friendId: unsent.friendId, loanWaits: sql<"asked" | "accepted" | null>`CASE WHEN ${devices.asks} THEN ${loanAsks(unsent)} END`, ends: endOf(unsent.kind, unsent.shareIds), given: allGiven(unsent.shareIds) })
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
  if (!rows.length) return true;
  const messages = rows.map(({ ends, given, shareWaits, loanId, loanWaits, friendId, ...row }) => ({ ...row, text: shareWaits ? `${row.text}. ${question(ends, given, now)}` : row.text, asks: shareWaits || loanWaits !== null, ...(loanWaits === "asked" ? { accepts: true as const } : {}), ...(loanId ? { loanId } : {}), ...(friendId ? { friend: `u_${friendId}` } : {}) }));
  const { gone, missed } = await push(messages).catch((error) => (console.error("Could not send notifications:", error instanceof Error ? error.message : error), { gone: [], missed: messages }));
  if (gone.length) await db.delete(devices).where(inArray(devices.token, gone));
  // Whoever got it on one phone does not get it again because of another one.
  const got = new Set(messages.filter((message) => !missed.includes(message)).map((message) => message.noticeId));
  const again = [...new Set(missed.map((message) => message.noticeId))].filter((id) => !got.has(id));
  if (again.length) await db.update(notices).set({ pushedAt: null }).where(and(inArray(notices.id, again), eq(notices.pushedAt, now)));
  return !again.length;
}
