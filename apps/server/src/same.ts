import { likeBill, samePayment, samePurpose, titleOf, type Me, type Paid, type Reading, type Same } from "@slashit/core";
import { and, between, eq, exists, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { nameOf } from "./people";
import { groupMembers, payments, people, readings, shares, splitMonths, users } from "./schema";

const HALF_DAY = 12 * 60 * 60_000;
/** Each bill is near one month's day only. */
const HALF_MONTH = 30 * HALF_DAY;
const around = (at: number, reach: number) => between(payments.paidAt, new Date(at - reach), new Date(at + reach));
/** Fewer lines are no picture of a payment, and could be the same by chance. */
const LEAST_LINES = 3;

const saved = (payment: typeof payments.$inferSelect, by: string | null, certain: boolean): Same => ({ paymentId: payment.id, certain, title: titleOf(payment), amountPaise: payment.amountPaise, paidAt: payment.paidAt.toISOString(), by });

/**
 * A payment that is already saved and may be the same as this one: with the same UPI reference, from the same picture, or with
 * the same details. Among those of friends only the first two count, because two people can pay the same amount in the same minute.
 * A bill that counts for a month may have come from a Yes to "Paid it again?". It has the day of the month and the shop of the month
 * before, so the same amount is enough, or the same purpose at another price, and it counts for half a month.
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
      month: splitMonths.id,
    })
    .from(payments)
    .innerJoin(users, eq(users.id, payments.payerId))
    .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, payments.payerId)))
    .leftJoin(readings, eq(readings.paymentId, payments.id))
    .leftJoin(splitMonths, and(eq(splitMonths.paymentId, payments.id), isNull(payments.upiRef)))
    .where(
      and(
        ne(payments.id, paid.id),
        or(
          and(mine, or(surely, and(eq(payments.amountPaise, paid.amountPaise), around(at, HALF_DAY)), and(isNotNull(splitMonths.id), around(at, HALF_MONTH)))),
          and(surely, or(exists(inIt), exists(inGroup))),
        ),
      ),
    )
    .orderBy(sql`abs(extract(epoch FROM ${payments.paidAt} - ${new Date(at).toISOString()}::timestamptz))`)
    .limit(100);
  const matches = found.flatMap(({ payment, payer, known, exact, picture, month }) => {
    const isMine = payment.payerId === me.id;
    const match = samePayment(paid, { ...payment, paidAt: payment.paidAt.toISOString(), exact });
    const monthly = month !== null && !(exact && paid.exact) && (payment.amountPaise === paid.amountPaise || samePurpose(paid, payment));
    if (match !== "ref" && !picture && !((match || monthly) && isMine)) return [];
    const same = saved(payment, isMine ? null : nameOf(known, payer), match === "ref");
    return [{ same, rank: match === "ref" ? 0 : picture ? 1 : 2, apart: Math.abs(payment.paidAt.getTime() - at) }];
  });
  return matches.sort((a, b) => a.rank - b.rank || a.apart - b.apart)[0]?.same ?? null;
}

/** A bill of mine that may be this month's of one that repeats, because I added it by hand or from a screenshot. Those that count for a month already are not looked at. */
export async function findMonth(db: Db, me: Me, bill: Pick<Paid, "amountPaise" | "payee" | "note">, dueAt: Date): Promise<Same | null> {
  const counts = db.select({ id: splitMonths.id }).from(splitMonths).where(eq(splitMonths.paymentId, payments.id));
  const near = await db
    .select()
    .from(payments)
    .where(and(eq(payments.payerId, me.id), eq(payments.given, false), eq(payments.groupCredit, false), isNull(payments.dueOn), around(dueAt.getTime(), HALF_MONTH), notExists(counts)));
  const alike = near.flatMap((one) => {
    const rank = likeBill(bill, one);
    return rank === null ? [] : [{ one, rank, apart: Math.abs(one.paidAt.getTime() - dueAt.getTime()) }];
  });
  const [best] = alike.sort((a, b) => a.rank - b.rank || a.apart - b.apart);
  return best ? saved(best.one, null, false) : null;
}
