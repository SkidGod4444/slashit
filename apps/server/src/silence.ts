import { and, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { logged } from "./history";
import { leaveNotice, waiting } from "./notices";
import { notices, payments, people, shares, users } from "./schema";
import { ANSWER_DAYS, rupeesBetween, titles, UNCLAIMED, over } from "./shares";

/** A question about a payment comes back as new after 3 days and after 6, and then once a week, until it is answered. */
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

/**
 * Reminds those who have not said whether something was paid. When it was the one who got the money who said so, no answer counts as yes in the end.
 * Returns whether there is something new to tell anyone.
 */
export const endSilence = (db: Db, now: Date): Promise<boolean> =>
  db.transaction(async (tx) => {
    const late = await tx
      .select({ share: shares, payerId: payments.payerId, friendId: people.accountId, note: payments.note, payee: payments.payee, given: payments.given })
      .from(shares)
      .innerJoin(payments, eq(payments.id, shares.paymentId))
      .innerJoin(people, eq(people.id, shares.personId))
      .where(and(isNull(shares.settledAt), lte(shares.claimEnds, now)))
      .orderBy(shares.id)
      // One that someone is just answering is left to them.
      .for("update", { of: shares, skipLocked: true });
    if (late.length) {
      const ids = late.map((row) => row.share.id);
      await logged(tx, null, now, inArray(shares.id, ids), () => tx.update(shares).set({ settledAt: now, settledBy: shares.claimedBy, ...UNCLAIMED }).where(inArray(shares.id, ids)));
      const pairs = Map.groupBy(late, ({ share, payerId, friendId }) => `${share.claimedBy} ${share.claimedBy === payerId ? friendId : payerId}`);
      const names = new Map((await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set([...pairs.keys()].flatMap((key) => key.split(" ")))].filter((id) => id !== "null")))).map((user) => [user.id, user]));
      for (const [key, rows] of pairs) {
        const [claimer, silent] = key.split(" ").map((id) => names.get(id));
        // Whoever has deleted their account has nobody left to tell, or to be told about.
        if (!claimer || !silent) continue;
        const amount = rupeesBetween(claimer.id, rows.map(({ payerId, share }) => ({ payerId, share: { ...share, amountPaise: share.amountPaise - share.groupPaidPaise } })));
        const paymentId = rows.length === 1 ? rows[0]!.share.paymentId : null;
        await leaveNotice(tx, claimer, silent.id, "paid", paymentId, now, (name) => ({ title: `${amount} with ${name} now counts as ${over(rows)}`, text: `${titles(rows)}. You did not answer for ${ANSWER_DAYS} days. If it is wrong, open it and mark it as not ${over(rows)}` }), { shareIds: rows.map((row) => row.share.id) });
        await leaveNotice(tx, silent, claimer.id, "paid", paymentId, now, (name) => ({ title: `${name} did not answer, so ${amount} counts as ${over(rows)}`, text: titles(rows) }), { shareIds: rows.map((row) => row.share.id) });
      }
    }
    const asked = sql<Date>`(SELECT min(s.claimed_at) FROM shares s WHERE s.id = ANY(${notices.shareIds}))`.mapWith(shares.claimedAt);
    const reminded = await tx
      .update(notices)
      .set({ createdAt: now, seenAt: null, pushedAt: null })
      .where(and(eq(notices.kind, "paid"), isNotNull(notices.shareIds), waiting(notices), lt(notices.createdAt, daysAgo(now, 3)), or(gt(asked, daysAgo(now, 7)), lt(notices.createdAt, daysAgo(now, 7)))))
      .returning({ id: notices.id });
    return late.length + reminded.length > 0;
  });
