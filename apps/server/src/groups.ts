import { INVITE_LENGTH, INVITE_LETTERS, readInvite, titleOf, type Group, type GroupDetail, type GroupMember, type GroupPayment, type Invite, type Me } from "@slashit/core";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cutsOf, leftOf, sharesWith, type Debt } from "./cut";
import type { Db } from "./db";
import { earlierSplit, payersBefore } from "./earlier";
import { HttpError, notFound } from "./errors";
import { leaveNotice } from "./notices";
import { nameOf } from "./people";
import { groupMembers, groups, payments, people, shares, users } from "./schema";
import { groupPlan } from "./settlement";

const MOST = 50;
const newCode = () => Array.from({ length: INVITE_LENGTH }, () => INVITE_LETTERS[randomInt(INVITE_LETTERS.length)]).join("");
const isIn = (db: Db, userId: string, groupId: string) => db.$count(groupMembers, and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)));

/** The groups I am in, the one I joined last first. */
export const listGroups = async (db: Db, me: Me): Promise<Group[]> => (await readGroups(db, me)).list;

async function readGroups(db: Db, me: Me, only?: string): Promise<{ list: Group[]; cuts: Map<string, number> }> {
  const found = await db
    .select({ id: groups.id, name: groups.name, ownerId: groups.ownerId })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, me.id), only ? eq(groups.id, only) : undefined))
    .orderBy(desc(groupMembers.joinedAt), groups.id);
  if (!found.length) return { list: [], cuts: new Map() };
  const ids = found.map((group) => group.id);
  const [members, open] = await Promise.all([
    db
      .select({ groupId: groupMembers.groupId, user: { id: users.id, name: users.name, username: users.username, phone: users.phone, photo: users.photo }, known: { id: people.id, name: people.name, email: people.email } })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, users.id), isNull(people.removedAt)))
      .where(inArray(groupMembers.groupId, ids))
      .orderBy(asc(groupMembers.joinedAt), users.id),
    sharesWith(db, me, null, "open"),
  ]);
  const cuts = cutsOf(open);
  const list = found.map(({ ownerId, ...group }) => {
    const debts = open.filter((debt) => debt.groupId === group.id);
    return {
      ...group,
      mine: ownerId === me.id,
      netPaise: net(debts),
      leftPaise: left(cuts, debts),
      members: members
        .filter((row) => row.groupId === group.id)
        .map(({ user, known }): GroupMember => ({
          id: known?.id ?? `u_${user.id}`,
          userId: user.id,
          name: nameOf(known?.name, user),
          username: user.username,
          phone: user.phone,
          email: known?.email ?? null,
          joined: true,
          photo: user.photo,
          isMe: user.id === me.id,
          netPaise: net(debts.filter((debt) => debt.userId === user.id)),
          restPaise: net(debts.filter((debt) => debt.userId === user.id && !debt.claimed)),
          leftPaise: left(cuts, debts.filter((debt) => debt.userId === user.id)),
        })),
    };
  });
  return { list, cuts };
}

const net = (debts: { paise: number }[]) => debts.reduce((total, debt) => total + debt.paise, 0);
const left = (cuts: Map<string, number>, debts: Pick<Debt, "shareId" | "paise">[]) => debts.reduce((total, debt) => total + leftOf(cuts, debt), 0);

export async function getGroup(db: Db, me: Me, id: string): Promise<GroupDetail> {
  const {
    list: [group],
    cuts,
  } = await readGroups(db, me, id);
  if (!group) throw notFound();
  const payer = alias(users, "payer");
  const [[row], made, split, earlier] = await Promise.all([
    db.select({ code: groups.code, pending: groups.pending }).from(groups).where(eq(groups.id, id)),
    db
      .select({ payment: payments, payer: { id: payer.id, name: payer.name, phone: payer.phone }, known: people.name })
      .from(payments)
      .innerJoin(payer, eq(payer.id, payments.payerId))
      .leftJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, payer.id)))
      .where(eq(payments.groupId, id))
      .orderBy(desc(payments.paidAt), payments.id),
    sharesWith(db, me, [id], "all"),
    earlierSplit(db, me, id),
  ]);
  if (!row) throw notFound();
  return {
    ...group,
    code: row.code,
    ...(group.members.length >= 3 ? { plan: await groupPlan(db, me, id, row.pending) } : {}),
    earlier,
    spentPaise: made.reduce((total, { payment }) => total + (payment.groupCredit ? 0 : payment.amountPaise), 0),
    payments: made.map(({ payment, payer, known }): GroupPayment => {
      const mine = split.filter((debt) => debt.paymentId === payment.id);
      const open = mine.filter((debt) => !debt.settled);
      return {
        id: payment.id,
        title: titleOf(payment),
        paidAt: payment.paidAt.toISOString(),
        amountPaise: payment.amountPaise,
        payer: { name: nameOf(known, payer), isMe: payer.id === me.id },
        netPaise: net(open),
        leftPaise: left(cuts, open),
        restPaise: net(open.filter((debt) => !debt.claimed)),
        sharePaise: mine.reduce((total, debt) => total + debt.originalPaise, 0),
      };
    }),
  };
}

export async function createGroup(db: Db, me: Me, name: string): Promise<GroupDetail> {
  const id = await db.transaction(async (tx) => {
    const [group] = await tx.insert(groups).values({ ownerId: me.id, name, code: newCode() }).returning({ id: groups.id });
    await tx.insert(groupMembers).values({ groupId: group!.id, userId: me.id });
    return group!.id;
  });
  return getGroup(db, me, id);
}

export async function renameGroup(db: Db, me: Me, id: string, name: string): Promise<GroupDetail> {
  await checkOwner(db, me, id);
  await db.update(groups).set({ name, updatedAt: sql`now()` }).where(eq(groups.id, id));
  return getGroup(db, me, id);
}

/** The old code and links with it stop working. */
export async function changeCode(db: Db, me: Me, id: string): Promise<GroupDetail> {
  await checkOwner(db, me, id);
  await db.update(groups).set({ code: newCode(), updatedAt: sql`now()` }).where(eq(groups.id, id));
  return getGroup(db, me, id);
}

/** Its payments stay with those who are in them, without a group. */
export async function deleteGroup(db: Db, me: Me, id: string): Promise<void> {
  await checkOwner(db, me, id);
  await db.transaction(async (tx) => {
    await canChangeMembers(tx, id);
    await tx.delete(groups).where(eq(groups.id, id));
  });
}

/** Leaves a group, or takes someone out of one that I made. Payments do not change. */
export async function removeMember(db: Db, me: Me, id: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    if (userId !== me.id) await checkOwner(tx, me, id);
    else if (!(await isIn(tx, me.id, id))) throw notFound();
    else if (await tx.$count(groups, and(eq(groups.id, id), eq(groups.ownerId, me.id)))) throw new HttpError(400, "own_group", "You made this group. Delete it instead of leaving it");
    await canChangeMembers(tx, id);
    const gone = await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, userId))).returning({ userId: groupMembers.userId });
    if (!gone.length) throw notFound();
    // They know the code, and could come straight back with it.
    if (userId !== me.id) await tx.update(groups).set({ code: newCode(), updatedAt: sql`now()` }).where(eq(groups.id, id));
  });
}

async function canChangeMembers(tx: Db, id: string) {
  const [group] = await tx.select({ pending: groups.pending }).from(groups).where(eq(groups.id, id)).for("no key update");
  if (group?.pending) throw new HttpError(409, "group_pending", "Finish the group repayment first");
}

async function checkOwner(db: Db, me: Me, id: string) {
  const [group] = await db.select({ ownerId: groups.ownerId }).from(groupMembers).innerJoin(groups, eq(groups.id, groupMembers.groupId)).where(and(eq(groups.id, id), eq(groupMembers.userId, me.id)));
  if (!group) throw notFound();
  if (group.ownerId !== me.id) throw new HttpError(403, "not_yours", "Only the person who made this group can do that");
}

// ---------- invites

/** What to show before joining: enough to know that it is the right group. Of the people in it, only those who are on my own list already. */
export async function getInvite(db: Db, me: Me, text: string): Promise<Invite> {
  const group = await findInvite(db, text);
  const [members, joined, known] = await Promise.all([
    db.$count(groupMembers, eq(groupMembers.groupId, group.id)),
    isIn(db, me.id, group.id),
    db
      .select({ id: users.id, name: people.name })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .innerJoin(people, and(eq(people.ownerId, me.id), eq(people.accountId, users.id), isNull(people.removedAt)))
      .where(and(eq(groupMembers.groupId, group.id), ne(groupMembers.userId, me.id)))
      .orderBy(asc(groupMembers.joinedAt), users.id),
  ]);
  const { owner } = group;
  return {
    groupId: group.id,
    name: group.name,
    madeBy: owner.id === me.id ? "you" : (known.find((one) => one.id === owner.id)?.name ?? (owner.name || "a friend")),
    madeAt: group.createdAt.toISOString(),
    members,
    known: known.map((one) => one.name),
    joined: joined > 0,
  };
}

/** Joining twice is the same as joining once. */
export async function joinGroup(db: Db, me: Me, text: string, now: Date): Promise<GroupDetail> {
  const id = await db.transaction(async (tx) => {
    const group = await findInvite(tx, text);
    // Holds the group, so that two people cannot take the last place.
    const [held] = await tx.select({ code: groups.code }).from(groups).where(eq(groups.id, group.id)).for("update");
    if (held?.code !== readInvite(text)) throw wrongInvite();
    if (await isIn(tx, me.id, group.id)) return group.id;
    await canChangeMembers(tx, group.id);
    if ((await tx.$count(groupMembers, eq(groupMembers.groupId, group.id))) >= MOST) throw new HttpError(409, "group_full", `This group already has ${MOST} people`);
    await tx.insert(groupMembers).values({ groupId: group.id, userId: me.id });
    const payers = await payersBefore(tx, group.id, me.id);
    for (const userId of new Set([group.owner.id, ...payers]))
      await leaveNotice(tx, me, userId, "splits", null, now, (name) => ({ title: `${name} joined ${group.name}`, text: payers.includes(userId) ? "Split your earlier payments with them too?" : "They used your invite" }), { groupId: group.id });
    return group.id;
  });
  return getGroup(db, me, id);
}

async function findInvite(db: Db, text: string) {
  const code = readInvite(text);
  const [group] = code ? await db.select({ id: groups.id, name: groups.name, createdAt: groups.createdAt, owner: { id: users.id, name: users.name } }).from(groups).innerJoin(users, eq(users.id, groups.ownerId)).where(eq(groups.code, code)) : [];
  if (!group) throw wrongInvite();
  return group;
}

const wrongInvite = () => new HttpError(404, "wrong_invite", "This code does not work. Check it, or ask for a new one");

// ---------- payments

/** The group to save with a payment. Only its members can add to it. An edit by someone who has left it since leaves the payment where it was. */
export async function groupFor(tx: Db, me: Me, wanted: string | null, current: string | null): Promise<string | null> {
  if (wanted && !(await isIn(tx, me.id, wanted))) throw new HttpError(400, "unknown_group", "You are not in that group any more");
  return wanted ?? (current && !(await isIn(tx, me.id, current)) ? current : null);
}
