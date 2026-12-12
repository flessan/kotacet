import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import * as authSchema from "@kotacet/database/auth-schema";
import { createDb, type DatabaseDriver } from "./db";

export type AuthEnvironment = {
  DATABASE_URL: string;
  DATABASE_DRIVER: DatabaseDriver;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  WEB_ORIGIN?: string;
  TRUSTED_ORIGINS?: string;
};

export async function createAuth(environment: AuthEnvironment) {
  if (!environment.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to use authentication.");
  }

  if (!environment.BETTER_AUTH_SECRET || environment.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
  }

  const baseURL = environment.BETTER_AUTH_URL || environment.WEB_ORIGIN || "http://localhost:8787";
  const trustedOrigins = [
    baseURL,
    ...(environment.WEB_ORIGIN ? [environment.WEB_ORIGIN] : []),
    ...(environment.TRUSTED_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  ];

  const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);

  return betterAuth({
    appName: "Kotacet",
    baseURL,
    secret: environment.BETTER_AUTH_SECRET,
    trustedOrigins: [...new Set(trustedOrigins)],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: authSchema.user,
        session: authSchema.session,
        account: authSchema.account,
        verification: authSchema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
  });
}
