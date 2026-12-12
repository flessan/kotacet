import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import {
  createChannelSchema,
} from "@kotacet/shared";
import {
  channelMembers,
  channelSettings,
  channels,
} from "@kotacet/database/schema";
import { createAuth, type AuthEnvironment } from "./auth";
import { createDb } from "./db";

type RuntimeBindings = {
  DATABASE_URL?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  WEB_ORIGIN?: string;
  TRUSTED_ORIGINS?: string;
  APP_ENV?: string;
};

type AppBindings = {
  Bindings: RuntimeBindings;
};

export const app = new Hono<AppBindings>();

function getRuntimeEnvironment(bindings?: RuntimeBindings): AuthEnvironment | null {
  const values = { ...process.env, ...(bindings ?? {}) };
  const databaseUrl = values.DATABASE_URL;
  const secret = values.BETTER_AUTH_SECRET;

  if (!databaseUrl || !secret) return null;

  return {
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: values.BETTER_AUTH_URL,
    WEB_ORIGIN: values.WEB_ORIGIN,
    TRUSTED_ORIGINS: values.TRUSTED_ORIGINS,
  };
}

function unavailable(context: Context<AppBindings>) {
  return context.json(
    { error: "Authentication and database are not configured on this instance." },
    503,
  );
}

async function getSignedInUser(context: Context<AppBindings>) {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return null;

  const auth = createAuth(environment);
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });

  return session;
}

app.get("/api/health", (context) => {
  return context.json({
    status: "ok",
    service: "kotacet-api",
    environment: context.env?.APP_ENV ?? process.env.APP_ENV ?? "development",
  });
});

// Better Auth owns the /api/auth/* endpoints (sign-up, sign-in, sessions, sign-out).
app.all("/api/auth/*", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const auth = createAuth(environment);
    return await auth.handler(context.req.raw);
  } catch (error) {
    console.error("Authentication request failed:", error);
    return context.json({ error: "Authentication service is unavailable." }, 503);
  }
});

// Return the current signed-in user and channels they can access.
app.get("/api/me", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const session = await getSignedInUser(context);
    if (!session) return context.json({ error: "Unauthorized" }, 401);

    const db = createDb(environment.DATABASE_URL);
    const memberships = await db
      .select({
        id: channels.id,
        slug: channels.slug,
        displayName: channels.displayName,
        role: channelMembers.role,
      })
      .from(channelMembers)
      .innerJoin(channels, eq(channelMembers.channelId, channels.id))
      .where(eq(channelMembers.userId, session.user.id));

    return context.json({
      user: session.user,
      channels: memberships,
    });
  } catch (error) {
    console.error("Could not load account:", error);
    return context.json({ error: "Could not load account." }, 500);
  }
});

// Create one channel and grant its creator the owner role.
app.post("/api/channels", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const session = await getSignedInUser(context);
    if (!session) return context.json({ error: "Unauthorized" }, 401);

    const body = await context.req.json().catch(() => null);
    const parsed = createChannelSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        { error: "Invalid channel details.", issues: parsed.error.issues },
        400,
      );
    }

    const db = createDb(environment.DATABASE_URL);
    const [channel] = await db
      .insert(channels)
      .values({
        slug: parsed.data.slug,
        displayName: parsed.data.displayName,
      })
      .returning({
        id: channels.id,
        slug: channels.slug,
        displayName: channels.displayName,
      });

    try {
      await db.insert(channelMembers).values({
        channelId: channel.id,
        userId: session.user.id,
        role: "owner",
      });
      await db.insert(channelSettings).values({ channelId: channel.id });
    } catch (error) {
      // Roll back the partially created channel if membership or settings fail.
      await db.delete(channels).where(eq(channels.id, channel.id));
      throw error;
    }

    return context.json({ channel, role: "owner" }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("duplicate") || message.toLowerCase().includes("unique")) {
      return context.json({ error: "That channel URL is already in use." }, 409);
    }

    console.error("Could not create channel:", error);
    return context.json({ error: "Could not create channel." }, 500);
  }
});

// Public channel metadata for the anonymous viewer page.
app.get("/api/channels/:slug", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const slug = context.req.param("slug").toLowerCase();
    const db = createDb(environment.DATABASE_URL);
    const [result] = await db
      .select({
        id: channels.id,
        slug: channels.slug,
        displayName: channels.displayName,
        allowText: channelSettings.allowText,
        allowDirectImages: channelSettings.allowDirectImages,
        allowDirectVideos: channelSettings.allowDirectVideos,
        allowSocialEmbeds: channelSettings.allowSocialEmbeds,
      })
      .from(channels)
      .innerJoin(channelSettings, eq(channelSettings.channelId, channels.id))
      .where(eq(channels.slug, slug))
      .limit(1);

    if (!result) return context.json({ error: "Channel not found." }, 404);
    return context.json({ channel: result });
  } catch (error) {
    console.error("Could not load public channel:", error);
    return context.json({ error: "Could not load channel." }, 500);
  }
});

app.notFound((context) => {
  return context.json({ error: "Not found" }, 404);
});
