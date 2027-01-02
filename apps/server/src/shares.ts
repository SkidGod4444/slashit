import { formatRupees, titleOf, type Claim, type Loan, type Me } from "@slashit/core";
import { and, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQLWrapper } from "drizzle-orm";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { logged } from "./history";
import { leaveNotice } from "./notices";
import { notices, payments, people, shares } from "./schema";

/** How long someone has to say that they did not pay what the other one has marked as received. */
export const ANSWER_DAYS = 7;
export const UNCLAIMED = { claimedAt: null, claimedBy: null, claimEnds: null };

type Marks = Pick<typeof shares.$inferSelect, "settledAt" | "settledBy" | "claimedAt" | "claimedBy" | "claimEnds"> & { heldPaise?: number; groupPaidPaise?: number; amountPaise?: number };
const said = (me: Me, by: string | null, name: string | null) => (by === me.id ? "you" : name || "your friend");

/** Who marked a share as paid, as I would say it. `name` is that of whoever did it. */
export const settledBy = (me: Me, share: Marks, name: string | null): string | null => (share.settledAt ? (share.groupPaidPaise && share.groupPaidPaise === share.amountPaise ? "the group" : said(me, share.settledBy, name)) : null);

/** Someone says that a share is paid, and the other side has yet to confirm it. `mine` is whether I am one of the two. */
export const claimOf = (me: Me, share: Marks, name: string | null, mine = true): Claim | null =>
  share.heldPaise ? { until: null, group: true, by: "the group", forMe: false } : share.settledAt || !share.claimedAt ? null : { until: share.claimEnds?.toISOString() ?? null, by: said(me, share.claimedBy, name), forMe: mine && share.claimedBy !== me.id };

/** What makes a payment a loan, if it is one. */
export const loanOf = ({ dueOn, adjusts }: Pick<typeof payments.$inferSelect, "dueOn" | "adjusts">): { loan?: Loan } => (dueOn ? { loan: { dueOn, adjusts } } : {});

/** The account of whoever this is, as long as they have one. */
const still = (id: SQLWrapper) => sql<string | null>`(SELECT a.id FROM users a WHERE a.id = ${id} AND a.deleted_at IS NULL)`;

/** Holds these shares until the transaction is over. Always in the same order, so that two who mark the same ones do not wait for each other. */
const hold = async (tx: Db, me: Me, ids: string[]) =>
  (
    await tx
      .select({ share: shares, friendId: people.accountId, payerId: payments.payerId, friend: still(people.accountId), payer: still(payments.payerId), note: payments.note, payee: payments.payee, given: payments.given, dueOn: payments.dueOn, paidAt: payments.paidAt })
      .from(shares)
      .innerJoin(payments, eq(payments.id, shares.paymentId))
      .innerJoin(people, eq(people.id, shares.personId))
      .where(inArray(shares.id, ids))
      .orderBy(shares.id)
      .for("update", { of: shares })
  )
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
    .map((row) => ({ ...row, share: { ...row.share, amountPaise: row.share.amountPaise - row.share.groupPaidPaise }, /** The account on the other side, if there is one. */ other: row.payerId === me.id ? row.friend : row.friendId === me.id ? row.payer : (row.payer ?? row.friend), fromOther: row.share.claimedAt !== null && row.share.claimedBy !== me.id }));
type Held = Awaited<ReturnType<typeof hold>>[number];

const idsOf = (rows: Held[]) => rows.map((row) => row.share.id);
type Owed = Pick<Held, "share" | "payerId">;
/** Above zero is what they had to pay `id`. */
const between = (id: string, rows: Owed[]) => rows.reduce((total, { payerId, share }) => total + (payerId === id ? share.amountPaise : -share.amountPaise), 0);
export const rupeesBetween = (id: string, rows: Owed[]) => formatRupees(Math.abs(between(id, rows)));
const sum = (me: Me, rows: Held[]) => between(me.id, rows);
const rupees = (me: Me, rows: Held[]) => rupeesBetween(me.id, rows);
export const titles = (rows: Pick<Held, "note" | "payee" | "given">[]) => (rows.length > 3 ? `${rows.length} payments` : [...new Set(rows.map(titleOf))].join(", "));

/** Money given is not paid but cleared, because it was spent, or handed back. */
export const over = (rows: Pick<Held, "given">[]) => (rows.every((row) => row.given) ? "cleared" : "paid");

/** Tells each account in `to` about its own rows, in one notice. */
async function tell(tx: Db, me: Me, now: Date, rows: Held[], to: (row: Held) => string | null, title: (rows: Held[]) => string, text: (rows: Held[]) => string = titles) {
  for (const [userId, theirs] of Map.groupBy(rows, to))
    await leaveNotice(
      tx,
      me,
      userId,
      "paid",
      theirs.length === 1 ? theirs[0]!.share.paymentId : null,
      now,
      (name) => ({ title: `${name} ${title(theirs)}`, text: text(theirs) }),
      { shareIds: idsOf(theirs) },
    );
}

type How = { /** The app knows that the other side has to confirm it. An older one does not. */ confirms: boolean; /** Added to what it was for. */ about?: string; /** It was everything between the two. */ all?: boolean };

/**
 * What I owe someone whose account is gone is taken off what they owe me. They cannot answer, and may come back, so my word alone must
 * not make their debt larger. My side ends together with theirs, or after it.
 */
async function refuseGone(tx: Db, me: Me, open: Held[], ids: string[]) {
  const gone = [...new Set(open.filter((row) => row.payerId !== me.id && !row.payer).map((row) => row.payerId))];
  if (!gone.length) return;
  const [theirs] = await tx.select({ id: shares.id }).from(shares).innerJoin(payments, eq(payments.id, shares.paymentId)).innerJoin(people, eq(people.id, shares.personId))
    .where(and(isNull(shares.settledAt), eq(payments.payerId, me.id), inArray(people.accountId, gone), notInArray(shares.id, ids))).limit(1);
  if (theirs) throw new HttpError(409, "account_gone", "They deleted their account, and this is taken off what they owe you. First mark what they owe you as paid");
}

/**
 * I say that these shares are paid. That confirms those of which the other side has said so already, and asks them about the rest.
 * Someone who is only a name cannot be asked, so then it is paid at once.
 */
export const markPaid = (tx: Db, me: Me, ids: string[], now: Date, { confirms, about = "", all }: How): Promise<void> =>
  logged(tx, me.id, now, inArray(shares.id, ids), async () => {
    const open = (await hold(tx, me, ids)).filter((row) => !row.share.settledAt);
    await refuseGone(tx, me, open, ids);
    const confirmed = open.filter((row) => row.fromOther);
    const rest = open.filter((row) => !row.fromOther);
    const sure = rest.filter((row) => !confirms || !row.other);
    const claims = rest.filter((row) => confirms && row.other && !row.share.claimedAt);
    const text = (rows: Held[]) => titles(rows) + about;

    if (confirmed.length) {
      await tx.update(shares).set({ settledAt: now, settledBy: shares.claimedBy, ...UNCLAIMED, agreed: true }).where(inArray(shares.id, idsOf(confirmed)));
      await tell(tx, me, now, confirmed, (row) => row.share.claimedBy, (rows) => `confirmed that ${rupees(me, rows)} is ${over(rows)}`);
    }
    if (sure.length) {
      await tx.update(shares).set({ settledAt: now, settledBy: me.id, ...UNCLAIMED }).where(inArray(shares.id, idsOf(sure)));
      const everything = (rows: Held[]) => `${rows.length === 1 ? "1 payment" : `${rows.length} payments`} between you${sum(me, rows) ? `, ${rupees(me, rows)} in all` : ""}`;
      await tell(tx, me, now, sure, (row) => row.other, (rows) => (all ? "marked everything as paid" : `marked ${rupees(me, rows)} as ${over(rows)}`), all ? everything : text);
    }
    if (claims.length) {
      for (const [, theirs] of Map.groupBy(claims, (row) => row.other)) {
        // Whoever gets the money can only lose by saying that it is there, so silence is a yes. Nobody gets rid of a debt that way.
        const claimEnds = sum(me, theirs) < 0 ? null : new Date(now.getTime() + ANSWER_DAYS * 86_400_000);
        await tx.update(shares).set({ claimedAt: now, claimedBy: me.id, claimEnds }).where(inArray(shares.id, idsOf(theirs)));
      }
      const words = (rows: Held[]) => (over(rows) === "cleared" ? `says the ${rupees(me, rows)} ${sum(me, rows) > 0 ? "they" : "you"} gave is cleared` : sum(me, rows) > 0 ? `says you paid them ${rupees(me, rows)}` : sum(me, rows) < 0 ? `says they paid you ${rupees(me, rows)}` : "says everything between you is paid");
      await tell(tx, me, now, claims, (row) => row.other, words, text);
    }
    // Nobody pays a share that they think is wrong.
    const own = rest.filter((row) => row.friendId === me.id);
    if (own.length) await tx.update(shares).set({ agreed: true }).where(inArray(shares.id, idsOf(own)));
  });

/** I say that these shares are not paid: I take back what I said, or do not confirm what the other side said. */
export const markUnpaid = (tx: Db, me: Me, ids: string[], now: Date): Promise<void> =>
  logged(tx, me.id, now, inArray(shares.id, ids), async () => {
    const marked = (await hold(tx, me, ids)).filter(({ share }) => share.settledAt || share.claimedAt);
    if (!marked.length) return;
    await tx.update(shares).set({ settledAt: null, settledBy: null, ...UNCLAIMED }).where(inArray(shares.id, idsOf(marked)));
    await tell(tx, me, now, marked.filter((row) => row.fromOther), (row) => row.share.claimedBy, (rows) => `says ${rupees(me, rows)} is not ${over(rows)} yet`);
    await tell(tx, me, now, marked.filter((row) => !row.fromOther), (row) => row.other, (rows) => `marked ${rupees(me, rows)} as not ${over(rows)}`);
  });

/** I say whether my own shares are right. The payer hears it when one is not, because only they can change it. */
export const agree = (tx: Db, me: Me, ids: string[], yes: boolean, now: Date): Promise<void> =>
  logged(tx, me.id, now, inArray(shares.id, ids), async () => {
    const mine = (await hold(tx, me, ids)).filter((row) => row.friendId === me.id && !row.share.settledAt && row.share.agreed !== yes);
    if (!mine.length) return;
    await tx.update(shares).set({ agreed: yes }).where(inArray(shares.id, idsOf(mine)));
    // Everyone who agrees at once would only be noise.
    for (const { share, payerId, ...payment } of mine) {
      const amount = formatRupees(share.amountPaise);
      const words = payment.given ? `says you ${yes ? "gave" : "did not give"} them ${amount}` : payment.dueOn ? `says you ${yes ? "did send" : "did not send"} them ${amount}` : `says their share is ${yes ? "right after all" : "not right"}`;
      if (!yes || share.agreed === false) await leaveNotice(tx, me, payerId, "splits", share.paymentId, now, (name) => ({ title: `${name} ${words}`, text: `${titleOf(payment)}, ${amount}` }), { shareIds: [share.id] });
    }
  });

/** Finds a share of mine, or one of a payment that I made. Returns its payment. */
async function find(tx: Db, me: Me, shareId: string, side: "either" | "friend"): Promise<string> {
  const [found] = await tx
    .select({ paymentId: shares.paymentId })
    .from(shares)
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .innerJoin(people, eq(people.id, shares.personId))
    .where(and(eq(shares.id, shareId), or(eq(people.accountId, me.id), side === "either" ? eq(payments.payerId, me.id) : undefined)));
  if (!found) throw notFound();
  return found.paymentId;
}

/** Either side of a share can say that it is paid or not. Returns its payment. */
export const setSettled = (db: Db, me: Me, shareId: string, settled: boolean, now: Date, confirms: boolean): Promise<string> =>
  db.transaction(async (tx) => {
    const paymentId = await find(tx, me, shareId, "either");
    await (settled ? markPaid(tx, me, [shareId], now, { confirms }) : markUnpaid(tx, me, [shareId], now));
    return paymentId;
  });

/** Only the friend can say whether their share is right. Returns its payment. */
export const setAgreed = (db: Db, me: Me, shareId: string, yes: boolean, now: Date): Promise<string> =>
  db.transaction(async (tx) => {
    const paymentId = await find(tx, me, shareId, "friend");
    await agree(tx, me, [shareId], yes, now);
    return paymentId;
  });

/** Answers what a notice asks, for all of its shares that still wait for it. */
export async function answerNotice(db: Db, me: Me, id: string, yes: boolean, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [notice] = await tx.select({ kind: notices.kind, shareIds: notices.shareIds }).from(notices).where(and(eq(notices.id, id), eq(notices.userId, me.id)));
    const claimed = and(isNotNull(shares.claimedAt), or(isNull(shares.claimedBy), ne(shares.claimedBy, me.id)), or(eq(payments.payerId, me.id), eq(people.accountId, me.id)));
    const waits = notice?.kind === "paid" ? claimed : and(isNull(shares.agreed), eq(people.accountId, me.id));
    const open = await tx
      .select({ id: shares.id })
      .from(shares)
      .innerJoin(payments, eq(payments.id, shares.paymentId))
      .innerJoin(people, eq(people.id, shares.personId))
      .where(and(inArray(shares.id, notice?.shareIds ?? []), isNull(shares.settledAt), waits));
    if (!notice || !open.length) throw new HttpError(404, "no_question", "This was answered already");
    const ids = open.map((share) => share.id);
    if (notice.kind !== "paid") await agree(tx, me, ids, yes, now);
    else if (yes) await markPaid(tx, me, ids, now, { confirms: true });
    else await markUnpaid(tx, me, ids, now);
  });
}
