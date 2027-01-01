import { titleOf, type FriendKey, type History, type HistoryItem, type Me } from "@slashit/core";
import { and, desc, eq, or, type SQL } from "drizzle-orm";
import { findFriend } from "./balances";
import type { Db } from "./db";
import { HttpError } from "./errors";
import { history, payments, people, shares } from "./schema";

type Row = typeof history.$inferInsert;
type Before = Awaited<ReturnType<typeof look>> extends Map<string, infer One> ? One : never;

/** These shares as they are now. Nobody else can change them until the transaction is over. Always in the same order, so that two never wait for each other. */
async function look(tx: Db, which: SQL) {
  const rows = await tx
    .select({ share: shares, payerId: payments.payerId, note: payments.note, payee: payments.payee, given: payments.given })
    .from(shares)
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .where(which)
    .orderBy(shares.id)
    .for("update", { of: shares });
  return new Map(rows.map((row) => [row.share.id, row]));
}

const openOf = (row: Before | undefined) => (!row || row.share.settledAt ? 0 : row.share.amountPaise - row.share.groupPaidPaise);

/** What was done to one share, or null when it was nothing that anyone has to know. */
function kindOf(before: Before | undefined, after: Before | undefined, actorId: string | null, deleted: boolean): Row["kind"] | null {
  if (!after) return deleted ? "deleted" : "removed";
  if (!before) return "added";
  const [was, is] = [before.share, after.share];
  if (was.groupPaidPaise !== is.groupPaidPaise) return "paid";
  if (was.amountPaise !== is.amountPaise) return "changed";
  if (!was.settledAt && is.settledAt) return !actorId ? "silent" : was.claimedAt && was.claimedBy !== actorId ? "confirmed" : "paid";
  if ((was.settledAt && !is.settledAt) || (was.claimedAt && !is.claimedAt && !is.settledAt)) return "open";
  if (!was.claimedAt && is.claimedAt) return "said";
  return was.agreed !== false && is.agreed === false ? "wrong" : null;
}

/**
 * Makes a change to shares and writes down what it did to each of them. It compares them before and after, so whoever makes
 * the change does not have to say. Everything that changes a share has to go through this, in one transaction with the change.
 */
export async function logged<T>(tx: Db, actorId: string | null, now: Date, which: SQL, change: () => Promise<T>, { deleted = false, group = false } = {}): Promise<T> {
  const before = await look(tx, which);
  if (!group && [...before.values()].some(({ share }) => share.heldPaise))
    throw new HttpError(409, "group_pending", "Wait for the group repayment to be confirmed first");
  const result = await change();
  const after = await look(tx, which);
  const all = [...new Map([...after, ...before]).keys()].sort((a, b) => (after.get(a)?.share.position ?? -1) - (after.get(b)?.share.position ?? -1));
  const rows = all.flatMap((id): Row[] => {
    const [was, is] = [before.get(id), after.get(id)];
    if (!group && was?.share.groupPaidPaise && (!is || is.share.amountPaise !== was.share.amountPaise || (was.share.groupPaidPaise === was.share.amountPaise && !is.share.settledAt)))
      throw new HttpError(409, "group_paid", "A group repayment already covers this share");
    const kind = kindOf(was, is, actorId, deleted);
    if (!kind) return [];
    const { share, payerId, ...payment } = (is ?? was)!;
    return [{ paymentId: share.paymentId, payerId, personId: share.personId, actorId: group ? null : actorId, kind, title: titleOf(payment), amountPaise: group ? openOf(was) - openOf(is) : share.amountPaise - share.groupPaidPaise, wasPaise: kind === "changed" ? was!.share.amountPaise : null, changePaise: openOf(is) - openOf(was), createdAt: now }];
  });
  if (rows.length) await tx.insert(history).values(rows);
  return result;
}

/** Everything that changed what is left between me and one friend. Nobody else can see it. */
export async function getHistory(db: Db, me: Me, key: FriendKey): Promise<History> {
  const { friend, userId } = await findFriend(db, me, key);
  const them = or(key.startsWith("p_") ? eq(history.personId, key.slice(2)) : undefined, userId ? eq(people.accountId, userId) : undefined);
  const rows = await db
    .select({ step: history, still: payments.id, dueOn: payments.dueOn, adjusts: payments.adjusts, note: payments.note, payee: payments.payee, given: payments.given })
    .from(history)
    .innerJoin(people, eq(people.id, history.personId))
    .leftJoin(payments, eq(payments.id, history.paymentId))
    .where(or(and(eq(history.payerId, me.id), them), userId ? and(eq(history.payerId, userId), eq(people.accountId, me.id)) : undefined))
    .orderBy(desc(history.id));
  // Counted back from what is left now, so that the newest line always agrees with every other screen.
  let balancePaise = friend.netPaise;
  const list = rows.map(({ step, still, dueOn, adjusts, ...payment }): HistoryItem => {
    const mine = step.payerId === me.id;
    const changePaise = mine ? step.changePaise : 0 - step.changePaise;
    const after = balancePaise;
    balancePaise -= changePaise;
    return {
      id: step.id,
      paymentId: still,
      title: still ? titleOf({ ...payment, given: payment.given ?? false }) : step.title,
      at: step.createdAt.toISOString(),
      kind: step.kind,
      by: step.kind === "paid" && !step.actorId ? "The group" : step.actorId === me.id ? "you" : step.kind === "silent" ? null : friend.name,
      direction: mine ? "owed" : "owe",
      amountPaise: step.amountPaise,
      wasPaise: step.wasPaise,
      changePaise,
      given: payment.given ?? false,
      ...(dueOn ? { loan: true, ...(adjusts ? {} : { apart: true }) } : {}),
      balancePaise: after,
    };
  });
  return { name: friend.name, netPaise: friend.netPaise, list };
}
