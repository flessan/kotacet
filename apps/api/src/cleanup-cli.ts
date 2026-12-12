import { cleanupExpiredData } from "./cleanup";
import { closeDbPools } from "./db";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run Kotacet cleanup.");
}

const driver = process.env.DATABASE_DRIVER === "neon-http"
  ? "neon-http"
  : "node-postgres";

try {
  const result = await cleanupExpiredData(databaseUrl, driver);
  console.log("Kotacet cleanup finished:", {
    deletedSubmissions: result.deletedSubmissions.length,
    deletedRateLimitBuckets: result.deletedRateLimitBuckets,
    deletedInvitations: result.deletedInvitations,
  });
} catch (error) {
  console.error("Kotacet cleanup failed:", error);
  process.exitCode = 1;
} finally {
  await closeDbPools();
}
