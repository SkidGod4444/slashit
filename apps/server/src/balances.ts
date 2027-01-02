import { kindsOf, titleOf, type Activity, type BalanceItem, type Balances, type Friend, type FriendDetail, type FriendKey, type Me, type Said } from "@slashit/core";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cutsOf } from "./cut";
import type { Db } from "./db";
import { notFound } from "./errors";
import { loansWith } from "./loans";
import { called, joined, listPeople, nameOf, photo, removeFriend, username } from "./people";
import { groupMembers, groups, payments, people, shares, users } from "./schema";
import { claimOf, loanOf, markPaid, markUnpaid, settledBy } from "./shares";

/** `userId` is the account on the other side, if any. It stays on the server. */
type Entry = Omit<Friend, "netPaise" | "restPaise" | "openCount" | "lastPaidAt"> & { disputed: boolean; connected: boolean; userId: string | null; upiId: string | null; totalPaise: number; taken?: { splitAt: string; disputed: boolean }; /** Only for the activity. */ said?: Said; item: BalanceItem };

const settler = alias(users, "settler");
const payer = alias(users, "payer");
const account = alias(users, "account");
const known = alias(people, "known");
/** What both directions need to know about a share. */
const share = (me: Me) => ({ share: shares, payment: payments, group: groups.name, settlerName: called(me, settler) });

/** Every share between me and someone else, newest first. Both directions with one person use the same key. */
export async function entries(db: Db, me: Me, activity = false): Promise<Entry[]> {
  /** Only the name of a group that I am still in. */
  const iAmIn = and(eq(groupMembers.groupId, payments.groupId), eq(groupMembers.userId, me.id));
  const [given, taken] = await Promise.all([
    db
      .select({ ...share(me), person: { id: people.id, name: people.name, phone: people.phone, email: people.email, userId: people.accountId, username, photo: account.photo, removedAt: people.removedAt }, joined })
      .from(payments)
      .innerJoin(shares, eq(shares.paymentId, payments.id))
      .innerJoin(people, eq(people.id, shares.personId))
      .leftJoin(account, eq(account.id, people.accountId))
      .leftJoin(settler, eq(settler.id, sql`COALESCE(${shares.settledBy}, ${shares.claimedBy})`))
      .leftJoin(groupMembers, iAmIn)
      .leftJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(eq(payments.payerId, me.id)),
    db
      .select({ ...share(me), payer: { id: payer.id, name: payer.name, username: payer.username, phone: payer.phone, upiId: payer.upiId, photo: payer.photo, deletedAt: payer.deletedAt }, known: { id: known.id, name: known.name, phone: known.phone, email: known.email, removedAt: known.removedAt }, removedAt: people.removedAt })
      .from(people)
      .innerJoin(shares, eq(shares.personId, people.id))
      .innerJoin(payments, eq(payments.id, shares.paymentId))
      .innerJoin(payer, eq(payer.id, payments.payerId))
      .leftJoin(known, and(eq(known.ownerId, me.id), eq(known.accountId, payer.id)))
      .leftJoin(settler, eq(settler.id, sql`COALESCE(${shares.settledBy}, ${shares.claimedBy})`))
      .leftJoin(groupMembers, iAmIn)
      .leftJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(and(eq(people.accountId, me.id), ne(payments.payerId, me.id))),
  ]);
  const item = (direction: "owed" | "owe", { share, payment, group, settlerName }: (typeof given)[number] | (typeof taken)[number]): BalanceItem => ({
    shareId: share.id,
    paymentId: payment.id,
    title: titleOf(payment),
    paidAt: payment.paidAt.toISOString(),
    amountPaise: share.amountPaise - (activity || share.settledAt ? 0 : share.groupPaidPaise),
    ...(activity && share.groupPaidPaise ? { cutPaise: share.groupPaidPaise } : {}),
    direction,
    groupId: payment.groupId,
    group,
    given: payment.given,
    ...loanOf(payment),
    settledAt: share.settledAt?.toISOString() ?? null,
    settledBy: settledBy(me, share, settlerName),
    claim: claimOf(me, share, settlerName),
  });
  const said = ({ note, payee }: Said) => (activity ? { said: { note, payee } } : {});
  const all = [
    ...given.map((row): Entry => ({
      ...said(row.payment),
      key: `p_${row.person.id}`,
      connected: !row.person.removedAt,
      personId: row.person.removedAt ? null : row.person.id,
      name: row.person.name,
      username: row.person.username,
      phone: row.person.phone,
      email: row.person.email,
      userId: row.person.userId,
      joined: row.joined,
      photo: row.person.photo,
      upiId: null,
      totalPaise: row.payment.amountPaise,
      disputed: row.share.agreed === false,
      item: item("owed", row),
    })),
    ...taken.map((row): Entry => ({
      ...said(row.payment),
      key: row.known ? `p_${row.known.id}` : `u_${row.payer.id}`,
      connected: !row.removedAt,
      personId: row.known && !row.known.removedAt ? row.known.id : null,
      name: nameOf(row.known?.name, row.payer),
      username: row.payer.username,
      phone: row.known?.phone ?? row.payer.phone,
      email: row.known?.email ?? null,
      userId: row.payer.id,
      joined: !row.payer.deletedAt,
      photo: row.payer.photo,
      upiId: row.payer.upiId,
      totalPaise: row.payment.amountPaise,
      disputed: row.share.agreed === false,
      taken: { splitAt: row.payment.createdAt.toISOString(), disputed: row.share.agreed === false },
      item: item("owe", row),
    })),
  ].sort((a, b) => b.item.paidAt.localeCompare(a.item.paidAt) || a.item.shareId.localeCompare(b.item.shareId));
  const open = all.filter(({ item }) => !item.settledAt);
  const cuts = cutsOf(open.map(({ userId, item: { shareId, groupId, paidAt, amountPaise, direction, given = false, loan, cutPaise = 0, claim } }) => ({ reserved: claim?.group || loan?.adjusts === false, shareId, groupId: groupId ?? null, userId, paidAt, given, paise: (direction === "owed" ? 1 : -1) * (amountPaise - cutPaise) })));
  for (const { item } of open) item.cutPaise = (item.cutPaise ?? 0) + (cuts.get(item.shareId) ?? 0);
  return all;
}

export const net = (items: BalanceItem[]) =>
  items.reduce((sum, i) => sum + (i.settledAt ? 0 : i.direction === "owed" ? i.amountPaise : -i.amountPaise), 0);

/** The same without what one of the two says is paid already. */
const rest = (items: BalanceItem[]) => net(items.filter((item) => !item.claim));

/** Whether what is left is only money that one gave the other, and no bill. */
function onlyGiven(items: BalanceItem[]): boolean {
  const left = items.filter((item) => !item.settledAt && item.amountPaise > (item.cutPaise ?? 0));
  return left.length > 0 && left.every((item) => item.given === true);
}

export async function getBalances(db: Db, me: Me): Promise<Balances> {
  const [all, list, photos] = await Promise.all([entries(db, me), listPeople(db, me), db.select({ id: people.id, photo }).from(people).where(and(eq(people.ownerId, me.id), isNull(people.removedAt)))]);
  const friends = [...Map.groupBy(all, (entry) => entry.key).values()].flatMap((group): Friend[] => {
    const { item, disputed, upiId, totalPaise, userId, connected, taken, ...friend } = group[0]!;
    const items = group.map((entry) => entry.item);
    const openCount = items.filter((i) => !i.settledAt).length;
    // Someone who is no friend any more comes back only if a payment with them is marked as not paid after all.
    return openCount || group.some((entry) => entry.connected) ? [{ ...friend, netPaise: net(items), restPaise: rest(items), onlyGiven: onlyGiven(items), ...apart(items), openCount, lastPaidAt: item.paidAt }] : [];
  });
  friends.sort((a, b) => Number(b.openCount > 0) - Number(a.openCount > 0) || Math.abs(b.netPaise) - Math.abs(a.netPaise));
  // Friends without a payment come after the others.
  const met = new Set(friends.map((friend) => friend.personId));
  const photoOf = new Map(photos.map((one) => [one.id, one.photo]));
  friends.push(...list.filter(({ id }) => !met.has(id)).map(({ id, userId, ...friend }): Friend => ({ key: `p_${id}`, personId: id, ...friend, photo: photoOf.get(id) ?? null, netPaise: 0, restPaise: 0, openCount: 0, lastPaidAt: null })));
  const total = (sign: 1 | -1) => friends.reduce((sum, f) => sum + Math.max(0, f.netPaise * sign), 0);
  return { owedPaise: total(1), owePaise: total(-1), friends };
}

/** The loans that bills do not change, and that nobody says are paid. They are paid on their own, whatever else there is. */
function apart(items: BalanceItem[]): Pick<Friend, "apart"> {
  const loans = items.filter((item) => item.loan?.adjusts === false && !item.settledAt && !item.claim);
  const sum = (direction: BalanceItem["direction"]) => loans.reduce((total, item) => total + (item.direction === direction ? item.amountPaise : 0), 0);
  return loans.length ? { apart: { owePaise: sum("owe"), owedPaise: sum("owed") } } : {};
}

/** Every payment I am part of, newest first, with my own part of it and who is on the other side. */
export async function getActivity(db: Db, me: Me): Promise<Activity[]> {
  const all = await entries(db, me, true);
  const list = [...Map.groupBy(all, (entry) => entry.item.paymentId).values()];
  const kinds = kindsOf(list.map(([first]) => (first!.item.given || first!.item.loan ? { note: null, payee: null } : first!.said!)), [me.name, ...new Set(all.map((entry) => entry.name))]);
  return list.map((group, i) => {
    const { item, totalPaise } = group[0]!;
    const spentOn = kinds[i]!;
    const shared = group.reduce((sum, entry) => sum + entry.item.amountPaise, 0);
    const given = item.direction === "owed";
    return {
      ...group[0]!.taken,
      paymentId: item.paymentId,
      title: item.title,
      ...(spentOn === "other" ? {} : { spentOn }),
      paidAt: item.paidAt,
      kind: given ? "given" : "taken",
      totalPaise,
      minePaise: given ? totalPaise - shared : item.given || item.loan ? 0 : shared,
      given: item.given,
      ...(item.loan ? { loan: item.loan } : {}),
      friends: group.map((entry) => ({ key: entry.key, name: entry.name, amountPaise: entry.item.amountPaise, settled: entry.item.settledAt !== null, claimed: entry.item.claim !== null, cutPaise: entry.item.cutPaise ?? 0 })),
    };
  });
}

export async function getFriend(db: Db, me: Me, key: FriendKey): Promise<FriendDetail> {
  const { friend, userId } = await findFriend(db, me, key);
  const loans = userId ? await loansWith(db, me, userId) : undefined;
  return loans ? { ...friend, loans } : friend;
}

export async function findFriend(db: Db, me: Me, key: FriendKey): Promise<{ friend: FriendDetail; userId: string | null }> {
  const [kind, id] = [key.slice(0, 2), key.slice(2)];
  if (!/^[\da-f-]{36}$/i.test(id) || (kind !== "p_" && kind !== "u_")) throw notFound();
  const all = await entries(db, me);
  let group = all.filter((entry) => entry.key === key);
  if (kind === "u_" && !group.length) {
    // The app may still hold this key from before the friend was added to the user's own list.
    const [mine] = await db.select({ id: people.id }).from(people).where(and(eq(people.ownerId, me.id), eq(people.accountId, id)));
    group = mine ? all.filter((entry) => entry.key === `p_${mine.id}`) : [];
  }
  if (group.length) {
    const { item, disputed, upiId, totalPaise, userId, taken, ...friend } = group[0]!;
    const items = group.map((entry) => entry.item);
    // Their UPI ID is only needed, and only shown, when there is something to pay them for.
    const gone = userId !== null && !friend.joined;
    return { friend: { ...friend, ...(gone ? { gone } : {}), connected: group.some((entry) => entry.connected), upiId: group.find((entry) => entry.upiId)?.upiId ?? null, netPaise: net(items), restPaise: rest(items), onlyGiven: onlyGiven(items), ...apart(items), items }, userId };
  }
  if (kind === "u_") throw notFound();
  const [person] = await db.select({ personId: people.id, name: people.name, username, phone: people.phone, email: people.email, joined, photo, userId: people.accountId }).from(people).where(and(eq(people.id, id), eq(people.ownerId, me.id), isNull(people.removedAt)));
  if (!person) throw notFound();
  const { userId, ...friend } = person;
  return { friend: { key, ...friend, upiId: null, connected: true, netPaise: 0, restPaise: 0, items: [] }, userId };
}

/** Only once everything between the two is settled. */
export async function unfriend(db: Db, me: Me, key: FriendKey, now: Date): Promise<void> {
  const { friend, userId } = await findFriend(db, me, key);
  // Someone who is no friend any more still has their old key, and can owe something again.
  await removeFriend(db, me, key.startsWith("p_") ? key.slice(2) : friend.personId, userId, now);
}

/** I say that everything between us is paid, or only these shares. */
export async function settleAll(db: Db, me: Me, key: FriendKey, now: Date, confirms: boolean, only?: string[]): Promise<FriendDetail> {
  const { friend } = await findFriend(db, me, key);
  const open = friend.items.filter((item) => !item.settledAt && !item.claim?.group && (!only || only.includes(item.shareId))).map((item) => item.shareId);
  if (open.length) await db.transaction((tx) => markPaid(tx, me, open, now, { confirms, all: !only }));
  return getFriend(db, me, key);
}

/** Answers everything that this friend says is paid, at once. */
export async function answerClaims(db: Db, me: Me, key: FriendKey, yes: boolean, now: Date): Promise<FriendDetail> {
  const { friend } = await findFriend(db, me, key);
  const claimed = friend.items.filter((item) => item.claim?.forMe).map((item) => item.shareId);
  await db.transaction((tx) => (yes ? markPaid(tx, me, claimed, now, { confirms: true }) : markUnpaid(tx, me, claimed, now)));
  return getFriend(db, me, key);
}
