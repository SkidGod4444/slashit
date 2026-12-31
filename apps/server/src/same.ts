import { samePayment, titleOf, type Me, type Paid, type Reading, type Same } from "@slashit/core";
import { and, between, eq, exists, ne, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { nameOf } from "./people";
import { groupMembers, payments, people, readings, shares, users } from "./schema";

const HALF_DAY = 12 * 60 * 60_000;
/** Fewer lines are no picture of a payment, and could be the same by chance. */
const LEAST_LINES = 3;

/**
 * A payment that is already saved and may be the same as this one: with the same UPI reference, from the same picture, or with
 * the same details. Among those of friends only the first two count, because two people can pay the same amount in the same minute.
 */
export async function findSame(db: Db, me: Me, paid: Paid & { id: string; lines?: Reading["lines"] }): Promise<Same | null> {
  const at = new Date(paid.paidAt).getTime();
  const sameRef = paid.upiRef ? eq(payments.upiRef, paid.upiRef) : undefined;
  const samePicture = paid.lines && paid.lines.length >= LEAST_LINES ? sql<boolean>`COALESCE(${readings.lines} = ${JSON.stringify(paid.lines)}::jsonb, false)` : undefined;
  const mine = eq(payments.payerId, me.id);
  const inIt = db.select({ id: shares.id }).from(shares).innerJoin(people, eq(people.id, shares.personId)).where(and(eq(shares.paymentId, payments.id), eq(people.accountId, me.id)));
  const inGroup = db.select({ id: groupMembers.groupId }).from(groupMembers).where(and(eq(groupMembers.groupId, payments.groupId), eq(groupMembers.userId, me.id)));
  const surely = sameRef || samePicture ? or(sameRef, samePicture) : sql`false`;
  const found = await db
    .select({
      payment: payments,
      payer: { name: users.name, phone: users.phone },
      known: people.name,
      exact: sql<boolean>`COALESCE(${readings.found} ->> 'paidAt', '') <> ''`,
      picture: samePicture ?? sql<boolean>`false`,
    })
    .from(payments)
    .innerJoin(users, eq(users.id, payments.payerId))
    .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, payments.payerId)))
    .leftJoin(readings, eq(readings.paymentId, payments.id))
    .where(
      and(
        ne(payments.id, paid.id),
        or(
          and(mine, or(surely, and(eq(payments.amountPaise, paid.amountPaise), between(payments.paidAt, new Date(at - HALF_DAY), new Date(at + HALF_DAY))))),
          and(surely, or(exists(inIt), exists(inGroup))),
        ),
      ),
    )
    .orderBy(sql`abs(extract(epoch FROM ${payments.paidAt} - ${new Date(at).toISOString()}::timestamptz))`)
    .limit(100);
  const matches = found.flatMap(({ payment, payer, known, exact, picture }) => {
    const isMine = payment.payerId === me.id;
    const match = samePayment(paid, { ...payment, paidAt: payment.paidAt.toISOString(), exact });
    if (match !== "ref" && !picture && !(match && isMine)) return [];
    const same: Same = { paymentId: payment.id, certain: match === "ref", title: titleOf(payment), amountPaise: payment.amountPaise, paidAt: payment.paidAt.toISOString(), by: isMine ? null : nameOf(known, payer) };
    return [{ same, rank: match === "ref" ? 0 : picture ? 1 : 2, apart: Math.abs(payment.paidAt.getTime() - at) }];
  });
  return matches.sort((a, b) => a.rank - b.rank || a.apart - b.apart)[0]?.same ?? null;
}
