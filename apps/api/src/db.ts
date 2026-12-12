import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import * as schema from "@kotacet/database/schema";

export type DatabaseDriver = "neon-http" | "node-postgres";
type AppDatabase = ReturnType<typeof drizzleNeon>;

// Node's pool is reused across requests. Workers use stateless Neon HTTP and
// never create a TCP pool.
const postgresPools = new Map<string, import("pg").Pool>();

export async function createDb(
  databaseUrl: string,
  driver: DatabaseDriver,
): Promise<AppDatabase> {
  if (driver === "node-postgres") {
    const [{ drizzle }, { Pool }] = await Promise.all([
      import("drizzle-orm/node-postgres"),
      import("pg"),
    ]);

    let pool = postgresPools.get(databaseUrl);
    if (!pool) {
      pool = new Pool({
        connectionString: databaseUrl,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });
      pool.on("error", (error) => {
        console.error("Unexpected PostgreSQL pool error:", error);
      });
      postgresPools.set(databaseUrl, pool);
    }

    return drizzle({ client: pool, schema }) as unknown as AppDatabase;
  }

  const client = neon(databaseUrl);
  return drizzleNeon({ client, schema });
}


export async function closeDbPools() {
  const pools = [...postgresPools.values()];
  postgresPools.clear();
  await Promise.all(pools.map((pool) => pool.end()));
}
