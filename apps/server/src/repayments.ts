import { matchRepayment, type BalanceItem, type Me, type RepaymentChoice, type RepaymentInput, type RepaymentOptions, type RepaymentPart, type RepaymentReceipt } from "@slashit/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { entries, findFriend, net } from "./balances";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { replacePicture, type Files } from "./files";
import { holdLists, listPeople } from "./people";
import { payments, repayments, shares, users } from "./schema";
import { markPaid } from "./shares";

const used = () => new HttpError(409, "repaid", "You already used this receipt for a repayment");
const changed = () => new HttpError(409, "balance_changed", "The balance changed. Check it again before marking it paid.");

const wasRepaid = (db: Db, me: Me, ref: string) => db.$count(repayments, and(eq(repayments.userId, me.id), eq(repayments.upiRef, ref)));

/** Splits and repayments must not both take a reference, even from simultaneous requests on two phones. */
export async function reserveReference(tx: Db, me: Me, ref: string) {
  await holdLists(tx, me.id);
  if (await wasRepaid(tx, me, ref)) throw used();
}

/** What can be paid at once. A loan that bills do not change stays out of the rest, and is paid alone. So can be any other one that nothing has made smaller. */
function parts(open: BalanceItem[]): Omit<RepaymentChoice, "key" | "name"> {
  const part = (items: BalanceItem[], covers?: RepaymentPart["covers"]): RepaymentPart => ({ netPaise: net(items), shareIds: items.map((item) => item.shareId).sort(), ...(covers ? { covers } : {}) });
  const left = (item: BalanceItem) => item.amountPaise - (item.cutPaise ?? 0);
  const apart = (item: BalanceItem) => item.loan?.adjusts === false;
  const bills = open.filter((item) => !apart(item));
  const main = bills.length && bills.length < open.length ? part(bills, "bills") : part(open);
  const loans = open.filter((item) => item.loan && !item.cutPaise);
  // Nobody knows then which of the two was paid, so the person has to say it.
  if (bills.length && loans.some((one) => apart(one) && net([one]) === main.netPaise)) return { netPaise: null, shareIds: [] };
  // A bill can be paid alone too, from its page, and could be just as large.
  const alone = loans.filter((one) => net([one]) !== main.netPaise && !open.some((other) => other !== one && other.direction === one.direction && left(other) === left(one)));
  const also = [...alone.map((one) => part([one], "loan")), ...(bills.length && bills.length < open.length ? [part(open)] : [])];
  return also.length ? { ...main, also } : main;
}

/** A reference is private to the account that shared it. Never return another person's UPI ID. */
export async function repaymentOptions(db: Db, me: Me, { upiRef, upiId }: Pick<RepaymentReceipt, "upiRef" | "upiId">): Promise<RepaymentOptions> {
  if (await wasRepaid(db, me, upiRef)) return { used: true, choices: [] };
  if (await db.$count(payments, and(eq(payments.payerId, me.id), eq(payments.upiRef, upiRef)))) return { used: false, choices: [] };

  const [all, people] = await Promise.all([entries(db, me), listPeople(db, me)]);
  const groups = Map.groupBy(all, (row) => row.key);
  const ids = all.flatMap((row) => row.userId ? [row.userId] : []);
  const matches = upiId ? new Set((await db.select({ id: users.id }).from(users)
    .where(and(inArray(users.id, [...new Set(ids)]), sql`lower(${users.upiId}) = ${upiId.toLowerCase()}`))).map((user) => user.id)) : null;
  const choices: RepaymentOptions["choices"] = [];
  for (const [key, rows] of groups) {
    const { name, userId } = rows[0]!;
    if (matches && (!userId || !matches.has(userId))) continue;
    const open = rows.filter((row) => !row.item.settledAt);
    const eligible = userId && open.length <= 500 && open.every((row) => !row.item.claim && !row.disputed);
    choices.push({ key, name, ...(eligible ? parts(open.map((row) => row.item)) : { netPaise: null, shareIds: [] }) });
  }
  // Without an ID even another friend of the same name with no bills makes the match uncertain.
  if (!matches) for (const person of people) {
    const key = `p_${person.id}`;
    if (!groups.has(key)) choices.push({ key, name: person.name, netPaise: null, shareIds: [] });
  }
  return { used: false, choices };
}

export async function repay(db: Db, me: Me, key: string, input: RepaymentInput, now: Date) {
  await db.transaction(async (tx) => {
    const { friend, userId } = await findFriend(tx, me, key);
    if (!userId) throw changed();
    await reserveReference(tx, me, input.upiRef);
    // Lock only my own shares, in the same order as markPaid. Recheck after waiting for any edits.
    const ids = friend.items.filter((item) => !item.settledAt).map((item) => item.shareId).sort();
    const wanted = input.shareIds.slice().sort();
    if (!wanted.length || !wanted.every((id) => ids.includes(id))) throw changed();
    await tx.select({ id: shares.id }).from(shares).where(inArray(shares.id, ids)).orderBy(shares.id).for("update");
    const options = await repaymentOptions(tx, me, input);
    const match = matchRepayment(input, options.choices);
    if (match?.key !== key || match.shareIds.join() !== wanted.join()) throw changed();
    const { upiRef, amountPaise, name, received, reading } = input;
    await tx.insert(repayments).values({ userId: me.id, upiRef, reading, saved: { amountPaise, name, received } });
    await markPaid(tx, me, wanted, now, { confirms: true, all: wanted.length === ids.length });
  });
}

/** The screenshot comes after the repayment, so that one that does not get through never holds it up. No answer ever has it. */
export async function keepReceipt(db: Db, files: Files | undefined, me: Me, ref: string, bytes: Uint8Array) {
  const mine = and(eq(repayments.userId, me.id), eq(repayments.upiRef, ref));
  if (!(await db.$count(repayments, mine))) throw notFound();
  await replacePicture(files, "image", bytes, (image) =>
    db.transaction(async (tx) => {
      const [old] = await tx.select({ image: repayments.image }).from(repayments).where(mine).for("update");
      if (!old) throw notFound();
      await tx.update(repayments).set({ image }).where(mine);
      return old.image;
    }),
  );
}
