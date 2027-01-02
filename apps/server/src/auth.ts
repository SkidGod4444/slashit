import type { Me } from "@slashit/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "./db";
import { comeBack } from "./deletion";
import { HttpError, signedOut } from "./errors";
import { replacePicture, type Files } from "./files";
import { linkFriends } from "./people";
import { users } from "./schema";

/** What the server asks whoever signs people in. Both throw when there is no answer. */
export type Accounts = {
  /** Whose token this is, or null when it is no good (any more). */
  check: (token: string) => Promise<SignedIn | null>;
  /** The address that this account has proved, in small letters. */
  emailOf: (clerkId: string) => Promise<string>;
  /** Deletes this account there, and ends its sessions. One that is gone already is fine too. */
  remove: (clerkId: string) => Promise<unknown>;
  /** Always the same for one address, which cannot be read from it without the key. */
  mark: (email: string) => string;
};
type SignedIn = { clerkId: string; sessionId: string };

/** What people get to see of their own account. Only those from before Clerk have no address, and nobody can sign in to them. */
const me = { id: users.id, email: sql<string>`${users.email}`, phone: users.phone, name: users.name, username: users.username, upiId: users.upiId, photo: users.photo, deletesAt: sql<string | null>`${users.deletesAt}`.mapWith((at: string) => new Date(at).toISOString()) };

const noAnswer = (error: unknown): never => {
  console.error("Clerk gave no answer:", error instanceof Error ? error.message : error);
  throw new HttpError(503, "server_error", "Something went wrong. Try again");
};

/** Whoever sends this token. Their account here is made the first time they come. */
export async function findUser(db: Db, accounts: Accounts, token: string, now: Date): Promise<{ me: Me; sessionId: string } | null> {
  const signedIn = await accounts.check(token).catch(noAnswer);
  if (!signedIn) return null;
  const { clerkId, sessionId } = signedIn;
  const [found] = await db.select({ me, deletedAt: users.deletedAt }).from(users).where(eq(users.clerkId, clerkId));
  // A token works for a moment longer than the account, and must not make a new one.
  if (found?.deletedAt) return null;
  if (found) return { me: found.me, sessionId };
  const email = await accounts.emailOf(clerkId).catch(noAnswer);
  return { me: await welcome(db, clerkId, email, accounts.mark(email), now), sessionId };
}

/** The proved address says whose account it is. Clerk gives the same person another id in its test and its real version, and after an account there was made again. */
async function welcome(db: Db, clerkId: string, email: string, mark: string, now: Date): Promise<Me> {
  return db.transaction(async (tx) => {
    // The app sends several requests at once, also the first time.
    if (!(await comeBack(tx, clerkId, email, mark, now))) await tx.insert(users).values({ clerkId, email }).onConflictDoNothing();
    const [user] = await tx.update(users).set({ clerkId }).where(eq(users.email, email)).returning(me);
    await linkFriends(tx, user!);
    return user!;
  });
}

export async function updateProfile(db: Db, { id }: Me, profile: { name: string; phone: string | null; upiId: string | null } | { photo: string | null } | { username: string; usernameAt: Date }): Promise<Me> {
  const [user] = await db.update(users).set({ ...profile, updatedAt: sql`now()` }).where(and(eq(users.id, id), isNull(users.deletedAt))).returning(me);
  if (!user) throw signedOut();
  return user;
}

/** Without bytes they have no picture any more. */
export async function changePhoto(db: Db, files: Files | undefined, user: Me, bytes: Uint8Array | null): Promise<Me> {
  let changed = user;
  await replacePicture(files, "photo", bytes, (photo) =>
    db.transaction(async (tx) => {
      const [old] = await tx.select({ photo: users.photo }).from(users).where(eq(users.id, user.id)).for("update");
      changed = await updateProfile(tx, user, { photo });
      return old!.photo;
    }),
  );
  return changed;
}
