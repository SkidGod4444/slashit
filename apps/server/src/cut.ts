import { cutShares, type Me } from "@slashit/core";
import { eq, inArray, isNull, or, sql, and } from "drizzle-orm";
import type { Db } from "./db";
import { payments, people, shares } from "./schema";

/** A share between me and someone else. `userId` is their account, if they have one. Below zero is what I owe. */
export type Debt = { /** A group repayment that waits covers some of it, so it cannot be cut with anything else. */ reserved?: boolean; shareId: string; /** What the payment says, also when one of the two has left the group, so that both get the same answer. */ groupId: string | null; userId: string | null; paise: number; paidAt: string; given: boolean };

/** How much of each open share is adjusted with what the two owe each other elsewhere. Shares that stay as they are, are not in it. */
export function cutsOf(open: Debt[]): Map<string, number> {
  const cuts = new Map<string, number>();
  for (const [userId, theirs] of Map.groupBy(open.filter((debt) => !debt.reserved), (debt) => debt.userId)) {
    // Someone who is only a name can owe me something, but not the other way round.
    if (!userId) continue;
    for (const [id, paise] of cutShares(theirs.map(({ shareId, ...debt }) => ({ id: shareId, ...debt })))) if (paise) cuts.set(id, paise);
  }
  return cuts;
}

/** What is left of a share, with its sign. */
export const leftOf = (cuts: Map<string, number>, { shareId, paise }: Pick<Debt, "shareId" | "paise">) => paise - Math.sign(paise) * (cuts.get(shareId) ?? 0);

type Found = Debt & { originalPaise: number; paymentId: string; /** One of the two says it is paid already. */ claimed: boolean; settled: boolean };

/** What was split between me and others in these groups, or anywhere, or only what is still open of it. */
export async function sharesWith(db: Db, me: Pick<Me, "id">, groupIds: string[] | null, which: "open" | "all"): Promise<Found[]> {
  const rows = await db
    .select({ shareId: shares.id, groupId: payments.groupId, paymentId: payments.id, payerId: payments.payerId, paidAt: payments.paidAt, given: payments.given, reserved: sql<boolean>`${shares.heldPaise} > 0`, originalPaise: shares.amountPaise, paise: sql<number>`${shares.amountPaise} - ${shares.groupPaidPaise}`, claimed: sql<boolean>`${shares.claimedAt} IS NOT NULL OR ${shares.heldPaise} > 0`, settled: sql<boolean>`${shares.settledAt} IS NOT NULL`, friend: people.accountId })
    .from(shares)
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .innerJoin(people, eq(people.id, shares.personId))
    .where(and(groupIds ? inArray(payments.groupId, groupIds) : undefined, which === "open" ? isNull(shares.settledAt) : undefined, or(eq(payments.payerId, me.id), eq(people.accountId, me.id))));
  return rows.map(({ payerId, paise, friend, paidAt, ...row }) => ({ ...row, paidAt: paidAt.toISOString(), ...(payerId === me.id ? { userId: friend, paise } : { userId: payerId, paise: -paise, originalPaise: -row.originalPaise }) }));
}

/** How much of each open share of mine is adjusted, whoever it is with. */
export const cutsWith = async (db: Db, me: Pick<Me, "id">) => cutsOf(await sharesWith(db, me, null, "open"));
