import { app } from "./app";
import { cleanupExpiredData } from "./cleanup";
import type { DatabaseDriver } from "./db";
export { ChannelRealtimeObject } from "./realtime-do";

type WorkerEnvironment = {
  DATABASE_URL?: string;
  DATABASE_DRIVER?: DatabaseDriver;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
};

type ScheduledContext = {
  waitUntil(promise: Promise<unknown>): void;
};

type ScheduledEvent = {
  cron: string;
  scheduledTime: number;
};

export default {
  fetch: app.fetch,

  scheduled(_event: ScheduledEvent, environment: WorkerEnvironment, context: ScheduledContext) {
    if (!environment.DATABASE_URL) {
      console.error("Kotacet scheduled cleanup skipped: DATABASE_URL is not configured.");
      return;
    }

    const driver = environment.DATABASE_DRIVER ?? "neon-http";
    const task = cleanupExpiredData(environment.DATABASE_URL, driver)
      .then((result) => {
        console.log("Kotacet scheduled cleanup finished:", {
          deletedSubmissions: result.deletedSubmissions.length,
          deletedRateLimitBuckets: result.deletedRateLimitBuckets,
          deletedInvitations: result.deletedInvitations,
        });
      })
      .catch((error) => {
        console.error("Kotacet scheduled cleanup failed:", error);
        throw error;
      });

    context.waitUntil(task);
  },
};
