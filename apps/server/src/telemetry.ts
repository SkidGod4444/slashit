import type { Me, Telemetry } from "@slashit/core";
import { and, desc, eq, lt, notInArray, or } from "drizzle-orm";
import type { Db } from "./db";
import { telemetry } from "./schema";

/** How long it is kept, and how many of one person. Older ones go when the next one comes in. */
const DAYS = 90;
const MOST = 500;

export async function saveTelemetry(db: Db, { id: userId }: Me, { installId, data }: Telemetry, now: Date): Promise<void> {
  await db.insert(telemetry).values({ userId, installId, data, createdAt: now });
  const mine = eq(telemetry.userId, userId);
  const newest = db.select({ id: telemetry.id }).from(telemetry).where(mine).orderBy(desc(telemetry.createdAt)).limit(MOST);
  const tooOld = lt(telemetry.createdAt, new Date(now.getTime() - DAYS * 24 * 3600 * 1000));
  await db.delete(telemetry).where(and(mine, or(tooOld, notInArray(telemetry.id, newest))));
}
