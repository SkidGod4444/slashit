import { INVITE_LENGTH, INVITE_LETTERS, type GroupVote, type Me } from "@slashit/core";
import { randomInt } from "node:crypto";
import { and, arrayContains, eq, not, sql } from "drizzle-orm";
import { unsettledIn } from "./cut";
import type { Db } from "./db";
import { HttpError, notFound } from "./errors";
import { stopGroupRepeats } from "./monthly";
import { leaveNotice } from "./notices";
import { groupMembers, groups, groupVotes, notices, users } from "./schema";
import { isWaiting } from "./settlement";
import { ANSWER_DAYS } from "./shares";

const VOTE_MS = ANSWER_DAYS * 86_400_000;

export const newCode = () => Array.from({ length: INVITE_LENGTH }, () => INVITE_LETTERS[randomInt(INVITE_LETTERS.length)]).join("");

/** Waits for bills that are being added to the group, and lets no other one in, so that what is open in it stays as it is. */
export const closeGroup = async (tx: Db, id: string) => (await tx.select({ id: groups.id, name: groups.name, ownerId: groups.ownerId }).from(groups).where(eq(groups.id, id)).for("update"))[0];
type Held = NonNullable<Awaited<ReturnType<typeof closeGroup>>>;

export const notSettled = (who: string) => new HttpError(409, "not_settled", `Settle up first. ${who}`);

/** Someone is not in the group any more. Payments do not change, and a vote about them is over. Returns false if they were not in it. */
export async function dropMember(tx: Db, id: string, userId: string, /** They know the code, and could come straight back with it. */ sent: boolean, now: Date): Promise<boolean> {
  const gone = await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, userId))).returning({ userId: groupMembers.userId });
  await tx.delete(groupVotes).where(and(eq(groupVotes.groupId, id), eq(groupVotes.userId, userId)));
  if (gone.length) await stopGroupRepeats(tx, id, userId, now);
  if (gone.length && sent) await tx.update(groups).set({ code: newCode(), updatedAt: sql`now()` }).where(eq(groups.id, id));
  return gone.length > 0;
}

type Vote = typeof groupVotes.$inferSelect;
const membersOf = async (db: Db, id: string) => (await db.select({ id: users.id, name: users.name }).from(groupMembers).innerJoin(users, eq(users.id, groupMembers.userId)).where(eq(groupMembers.groupId, id)).orderBy(users.id));
const votesAbout = (groupId: string, userId: string) => and(eq(groupVotes.groupId, groupId), eq(groupVotes.userId, userId));

/** The votes that still matter: once someone has settled up, there is nothing to decide about them. */
export async function votesIn(db: Db, me: Me, id: string, unsettled: Set<string>): Promise<GroupVote[]> {
  const votes = (await db.select().from(groupVotes).where(eq(groupVotes.groupId, id)).orderBy(groupVotes.createdAt, groupVotes.id)).filter((vote) => unsettled.has(vote.userId));
  if (!votes.length) return [];
  const members = await membersOf(db, id);
  return votes.map(({ userId, yes, createdAt }) => {
    const others = members.filter((one) => one.id !== userId);
    return { userId, yes: others.filter((one) => yes.includes(one.id)).length, of: others.length, voted: yes.includes(me.id), ends: new Date(createdAt.getTime() + VOTE_MS).toISOString() };
  });
}

/**
 * Someone who does not settle up would keep a group from ending, so everyone else can take them out together. The one who made the group
 * asks, and a single no ends it. Whoever has not answered after 7 days does not stop the others. No debt changes: what is open stays
 * between the two people, and does not hold the group any more.
 */
export async function voteOut(db: Db, me: Me, id: string, userId: string, yes: boolean, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const group = await closeGroup(tx, id);
    const members = group ? await membersOf(tx, id) : [];
    const about = members.find((one) => one.id === userId);
    if (!group || !members.some((one) => one.id === me.id) || !about) throw notFound();
    if (userId === me.id) throw new HttpError(403, "not_yours", "The others decide about this");
    if (userId === group.ownerId) throw new HttpError(400, "own_group", "Whoever made the group cannot be taken out of it");
    const [vote] = await tx.select().from(groupVotes).where(votesAbout(id, userId));
    if (!vote && !(yes && me.id === group.ownerId)) throw new HttpError(409, "changed", "This vote is over");

    if (!yes) {
      await tx.delete(groupVotes).where(votesAbout(id, userId));
      // Without saying who it was.
      if (me.id !== group.ownerId) await leaveNotice(tx, about, group.ownerId, "splits", null, now, (name) => ({ title: `${name} stays in ${group.name}`, text: "Not everyone wants to take them out" }), { groupId: id });
      return;
    }
    if (vote) {
      const [next] = await tx.update(groupVotes).set({ yes: sql`array_append(${groupVotes.yes}, ${me.id}::uuid)` }).where(and(votesAbout(id, userId), not(arrayContains(groupVotes.yes, [me.id])))).returning();
      await tx.delete(notices).where(and(eq(notices.voteId, vote.id), eq(notices.userId, me.id)));
      await finish(tx, group, next ?? vote, me.id, now);
      return;
    }
    if (!(await unsettledIn(tx, id)).has(userId)) throw new HttpError(409, "changed", "They are settled up now, so you can take them out");
    const [started] = await tx.insert(groupVotes).values({ groupId: id, userId, yes: [me.id], createdAt: now }).returning();
    if (await finish(tx, group, started!, me.id, now)) return;
    const asks = { groupId: id, voteId: started!.id };
    for (const one of members) if (one.id !== userId && one.id !== me.id) await leaveNotice(tx, about, one.id, "splits", null, now, (name) => ({ title: `Take ${name} out of ${group.name}?`, text: "They aren't settled up yet. Open the group to answer" }), asks);
    await leaveNotice(tx, me, userId, "splits", null, now, () => ({ title: `${group.name} may take you out`, text: "You still have open payments there. Settle up to stay" }), asks);
  });
}

/** Ends a vote if it is decided. Returns whether that changed anything. */
async function finish(tx: Db, group: Held, vote: Vote, actorId: string | null, now: Date): Promise<boolean> {
  const members = await membersOf(tx, group.id);
  const about = members.find((one) => one.id === vote.userId);
  if (!about || !(await unsettledIn(tx, group.id)).has(about.id)) {
    await tx.delete(groupVotes).where(eq(groupVotes.id, vote.id));
    return true;
  }
  const others = members.filter((one) => one.id !== about.id);
  const agreed = others.every((one) => vote.yes.includes(one.id)) || now.getTime() - vote.createdAt.getTime() >= VOTE_MS;
  // Who has to say whether a group repayment arrived has to see the question. That ends by itself too.
  if (!agreed || (await isWaiting(tx, group.id, about.id))) return false;
  await dropMember(tx, group.id, about.id, true, now);
  await leaveNotice(tx, { id: group.id, name: group.name }, about.id, "splits", null, now, () => ({ title: `You are out of ${group.name}`, text: "The others agreed on it. What is still open stays between you and your friends" }));
  for (const one of others) if (one.id !== actorId) await leaveNotice(tx, about, one.id, "splits", null, now, (name) => ({ title: `${name} is out of ${group.name}`, text: "What is still open between you stays" }), { groupId: group.id });
  return true;
}

/** Ends the votes that are decided: because the time is up, or because whoever had not answered has left. Returns whether there is something new to tell anyone. */
export async function endVotes(db: Db, now: Date): Promise<boolean> {
  let ended = false;
  for (const { id, groupId } of await db.select({ id: groupVotes.id, groupId: groupVotes.groupId }).from(groupVotes))
    await db.transaction(async (tx) => {
      const group = await closeGroup(tx, groupId);
      const [vote] = await tx.select().from(groupVotes).where(eq(groupVotes.id, id));
      if (group && vote && (await finish(tx, group, vote, null, now))) ended = true;
    });
  return ended;
}
