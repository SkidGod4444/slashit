import { PAY_LENGTH, PAY_LETTERS, titleOf, type Me, type PayRequest, type PayRequestPerson } from "@slashit/core";
import { and, eq, inArray, or } from "drizzle-orm";
import { randomInt } from "node:crypto";
import { cutsOf, sharesWith } from "./cut";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { joined, nameOf } from "./people";
import { payLinks, payments, people, shares, users } from "./schema";
import { markPaid } from "./shares";

/** The shares between this account and anyone else, out of these. */
const sharesOf = (db: Db, ownerId: string, ids: string[]) =>
  db
    .select({ share: shares, payment: payments, person: { id: people.id, name: people.name, accountId: people.accountId, joined } })
    .from(shares)
    .innerJoin(payments, eq(payments.id, shares.paymentId))
    .innerJoin(people, eq(people.id, shares.personId))
    .where(and(inArray(shares.id, ids), or(eq(payments.payerId, ownerId), eq(people.accountId, ownerId))))
    .orderBy(payments.paidAt, shares.position, shares.id);

/** Makes a link for what someone owes me, or for everyone's share of a payment. What I owe them can be in it too, and is taken off. */
export async function createPayLink(db: Db, me: Me, wanted: string[]): Promise<{ code: string }> {
  const shareIds = [...new Set(wanted.map((id) => id.toLowerCase()))].sort();
  const rows = await sharesOf(db, me.id, shareIds);
  if (rows.length !== shareIds.length) throw notFound();
  const given = rows.filter((row) => row.payment.payerId === me.id);
  const taken = rows.filter((row) => row.payment.payerId !== me.id);
  const accounts = new Set(given.map((row) => row.person.accountId ?? row.person.id));
  if (!given.length || (taken.length && (accounts.size > 1 || taken.some((row) => !accounts.has(row.payment.payerId))))) throw new HttpError(400, "invalid", "These payments do not belong together");
  const [old] = await db.select({ code: payLinks.code }).from(payLinks).where(and(eq(payLinks.ownerId, me.id), eq(payLinks.shareIds, shareIds)));
  if (old) return old;
  const code = Array.from({ length: PAY_LENGTH }, () => PAY_LETTERS[randomInt(PAY_LETTERS.length)]).join("");
  await db.insert(payLinks).values({ code, ownerId: me.id, shareIds });
  return { code };
}

async function open(db: Db, me: Me, code: string): Promise<PayRequest> {
  const [link] = await db
    .select({ ownerId: payLinks.ownerId, shareIds: payLinks.shareIds, owner: { name: users.name, phone: users.phone, upiId: users.upiId } })
    .from(payLinks)
    .innerJoin(users, eq(users.id, payLinks.ownerId))
    .where(eq(payLinks.code, code));
  if (!link) throw new HttpError(404, "wrong_link", "This link does not work");
  const rows = await sharesOf(db, link.ownerId, link.shareIds);
  const given = rows.filter((row) => row.payment.payerId === link.ownerId);
  const taken = rows.filter((row) => row.payment.payerId !== link.ownerId);
  const everyone = [...Map.groupBy(given, (row) => row.person.id).values()].map((mine, _, all): PayRequestPerson => {
    const { person } = mine[0]!;
    const theirs = all.length === 1 ? taken.filter((row) => row.payment.payerId === person.accountId) : [];
    const items = [...mine, ...theirs].map(({ share, payment }) => ({
      shareId: share.id,
      title: titleOf(payment),
      paidAt: payment.paidAt.toISOString(),
      amountPaise: share.amountPaise - (share.settledAt ? 0 : share.groupPaidPaise),
      direction: payment.payerId === link.ownerId ? ("owe" as const) : ("owed" as const),
      settledAt: share.settledAt?.toISOString() ?? null,
      claimed: share.claimedAt !== null || share.heldPaise > 0,
    }));
    items.sort((a, b) => b.paidAt.localeCompare(a.paidAt));
    const netPaise = items.reduce((sum, item) => sum + (item.settledAt || item.claimed ? 0 : item.direction === "owe" ? item.amountPaise : -item.amountPaise), 0);
    return { personId: person.id, name: person.name, isMe: person.accountId === me.id, taken: person.joined && person.accountId !== me.id, netPaise, items };
  });
  // Paying only what is in the link would be too much when its owner owes me something too.
  const mine = everyone.find((one) => one.isMe);
  const between = mine ? (await sharesWith(db, me, null, "open")).filter((debt) => debt.userId === link.ownerId) : [];
  const cuts = cutsOf(between);
  const inLink = new Set(mine?.items.map((item) => item.shareId));
  const more = between.some((debt) => inLink.has(debt.shareId) && cuts.has(debt.shareId)) && between.some((debt) => debt.paise > 0 && !inLink.has(debt.shareId));
  const request: PayRequest = {
    to: { name: nameOf(null, link.owner), upiId: everyone.some((one) => one.netPaise > 0) ? link.owner.upiId : null, isMe: link.ownerId === me.id, ...(more ? { key: `u_${link.ownerId}` } : {}) },
    people: everyone,
  };
  return request;
}

export const getPayRequest = open;

/** Says that everything in the link that is open for one person is paid. The one who sent it is asked to confirm it. */
export async function payRequestPaid(db: Db, me: Me, code: string, personId: string, now: Date, confirms: boolean): Promise<PayRequest> {
  const request = await open(db, me, code);
  const person = request.people.find((one) => one.personId === personId);
  if (!person) throw notFound();
  if (person.taken && !request.to.isMe) throw new HttpError(403, "not_yours", `Only ${person.name} can mark this as paid`);
  const ids = person.items.filter((item) => !item.settledAt && !item.claimed).map((item) => item.shareId);
  // Someone who opened the link without being on the list can have another name there.
  const about = person.isMe || person.name === me.name ? "" : `, for ${person.name}`;
  await db.transaction((tx) => markPaid(tx, me, ids, now, { confirms, about }));
  return getPayRequest(db, me, code);
}
