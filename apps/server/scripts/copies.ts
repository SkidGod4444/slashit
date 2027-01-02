const DAY = 86_400_000;
/** Someone who deletes their account is still in the copies from before, and nobody can take one person out of a copy. So every copy goes, whole. */
const KEEP = 90 * DAY;
/** Neon accepts no date further away. An hour less, because its clock is not ours. */
const FURTHEST = 30 * DAY - 3_600_000;

/** When Neon deletes a copy by itself. `bun run backup` moves this on each time it runs, and never past the 90 days. */
export function goesOn(createdAt: Date, now: Date): Date {
  const last = createdAt.getTime() + KEEP;
  // It has to be in the future, also for a copy that should be gone already.
  return new Date(Math.max(Math.min(last, now.getTime() + FURTHEST), now.getTime() + 600_000));
}
