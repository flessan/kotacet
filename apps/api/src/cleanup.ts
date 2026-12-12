import { and, inArray, lt, lte } from "drizzle-orm";
import {
  moderatorInvitations,
  submissionRateLimits,
  submissions,
} from "@kotacet/database/schema";
import { createDb, type DatabaseDriver } from "./db";

export type CleanupResult = {
  deletedSubmissions: string[];
  deletedRateLimitBuckets: number;
  deletedInvitations: number;
};

export async function cleanupExpiredData(
  databaseUrl: string,
  driver: DatabaseDriver,
  now = new Date(),
): Promise<CleanupResult> {
  const db = await createDb(databaseUrl, driver);
  const rateLimitCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const expiredSubmissions = await db
    .delete(submissions)
    .where(and(
      inArray(submissions.status, ["completed", "rejected"]),
      lte(submissions.purgeAt, now),
    ))
    .returning({ id: submissions.id });

  const expiredRateLimits = await db
    .delete(submissionRateLimits)
    .where(lt(submissionRateLimits.windowStart, rateLimitCutoff))
    .returning({ id: submissionRateLimits.id });

  const expiredInvitations = await db
    .delete(moderatorInvitations)
    .where(lt(moderatorInvitations.expiresAt, now))
    .returning({ id: moderatorInvitations.id });

  return {
    deletedSubmissions: expiredSubmissions.map((row) => row.id),
    deletedRateLimitBuckets: expiredRateLimits.length,
    deletedInvitations: expiredInvitations.length,
  };
}
