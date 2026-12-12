import { and, count, eq, gt, isNull } from "drizzle-orm";
import { Hono, type Context } from "hono";
import {
  createChannelSchema,
} from "@kotacet/shared";
import {
  channelMembers,
  channelSettings,
  channels,
  moderatorInvitations,
} from "@kotacet/database/schema";
import { user } from "@kotacet/database/auth-schema";
import { createAuth, type AuthEnvironment } from "./auth";
import { createDb } from "./db";

type RuntimeBindings = {
  DATABASE_URL?: string;
  DATABASE_DRIVER?: "neon-http" | "node-postgres";
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  WEB_ORIGIN?: string;
  TRUSTED_ORIGINS?: string;
  APP_ENV?: string;
};

type AppBindings = {
  Bindings: RuntimeBindings;
};

type ChannelRole = "owner" | "moderator";

type ChannelAccess = {
  ok: true;
  environment: AuthEnvironment;
  session: NonNullable<Awaited<ReturnType<typeof getSignedInUser>>>;
  channel: { id: string; slug: string; displayName: string };
  role: ChannelRole;
};

type ChannelAccessFailure = {
  ok: false;
  response: Response;
};

export const app = new Hono<AppBindings>();

function getRuntimeEnvironment(bindings?: RuntimeBindings): AuthEnvironment | null {
  const nodeEnvironment = typeof process !== "undefined" ? process.env : {};
  const values = { ...nodeEnvironment, ...(bindings ?? {}) };
  const databaseUrl = values.DATABASE_URL;
  const secret = values.BETTER_AUTH_SECRET;

  if (!databaseUrl || !secret) return null;

  return {
    DATABASE_URL: databaseUrl,
    DATABASE_DRIVER: values.DATABASE_DRIVER === "node-postgres" ? "node-postgres" : "neon-http",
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

  const auth = await createAuth(environment);
  return auth.api.getSession({ headers: context.req.raw.headers });
}

async function requireChannelAccess(
  context: Context<AppBindings>,
  slug: string,
  allowedRoles: ChannelRole[] = ["owner", "moderator"],
): Promise<ChannelAccess | ChannelAccessFailure> {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return { ok: false, response: unavailable(context) };

  const session = await getSignedInUser(context);
  if (!session) {
    return { ok: false, response: context.json({ error: "Unauthorized" }, 401) };
  }

  const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
  const [membership] = await db
    .select({
      channelId: channels.id,
      slug: channels.slug,
      displayName: channels.displayName,
      role: channelMembers.role,
    })
    .from(channels)
    .innerJoin(channelMembers, eq(channelMembers.channelId, channels.id))
    .where(and(
      eq(channels.slug, slug),
      eq(channelMembers.userId, session.user.id),
    ))
    .limit(1);

  if (!membership) {
    return { ok: false, response: context.json({ error: "Channel not found or access denied." }, 404) };
  }

  if (!allowedRoles.includes(membership.role)) {
    return { ok: false, response: context.json({ error: "You do not have permission to do that." }, 403) };
  }

  return {
    ok: true,
    environment,
    session,
    channel: {
      id: membership.channelId,
      slug: membership.slug,
      displayName: membership.displayName,
    },
    role: membership.role,
  };
}

function createInviteToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashInviteToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

app.get("/api/health", (context) => {
  return context.json({
    status: "ok",
    service: "kotacet-api",
    environment: context.env?.APP_ENV ?? process.env.APP_ENV ?? "development",
  });
});

app.all("/api/auth/*", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const auth = await createAuth(environment);
    return await auth.handler(context.req.raw);
  } catch (error) {
    console.error("Authentication request failed:", error);
    return context.json({ error: "Authentication service is unavailable." }, 503);
  }
});

app.get("/api/me", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const session = await getSignedInUser(context);
    if (!session) return context.json({ error: "Unauthorized" }, 401);

    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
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

    return context.json({ user: session.user, channels: memberships });
  } catch (error) {
    console.error("Could not load account:", error);
    return context.json({ error: "Could not load account." }, 500);
  }
});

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

    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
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

app.get("/api/channels/:slug", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const slug = context.req.param("slug").toLowerCase();
    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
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

app.get("/api/channels/:slug/members", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const members = await db
      .select({
        id: channelMembers.id,
        userId: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: channelMembers.role,
        joinedAt: channelMembers.createdAt,
      })
      .from(channelMembers)
      .innerJoin(user, eq(channelMembers.userId, user.id))
      .where(eq(channelMembers.channelId, access.channel.id));

    const [pending] = await db
      .select({ total: count() })
      .from(moderatorInvitations)
      .where(and(
        eq(moderatorInvitations.channelId, access.channel.id),
        isNull(moderatorInvitations.acceptedAt),
        gt(moderatorInvitations.expiresAt, new Date()),
      ));

    return context.json({
      channel: access.channel,
      role: access.role,
      members,
      pendingInvitations: pending?.total ?? 0,
    });
  } catch (error) {
    console.error("Could not load channel members:", error);
    return context.json({ error: "Could not load channel members." }, 500);
  }
});

app.post("/api/channels/:slug/invitations", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"), ["owner"]);
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [pending] = await db
      .select({ total: count() })
      .from(moderatorInvitations)
      .where(and(
        eq(moderatorInvitations.channelId, access.channel.id),
        isNull(moderatorInvitations.acceptedAt),
        gt(moderatorInvitations.expiresAt, new Date()),
      ));

    if ((pending?.total ?? 0) >= 10) {
      return context.json({ error: "This channel already has 10 active invitations." }, 429);
    }

    const token = createInviteToken();
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    await db.insert(moderatorInvitations).values({
      channelId: access.channel.id,
      tokenHash: await hashInviteToken(token),
      createdBy: access.session.user.id,
      expiresAt,
    });

    const origin = context.req.header("origin") || access.environment.WEB_ORIGIN || new URL(context.req.url).origin;
    return context.json({
      invitationUrl: `${origin.replace(/\/$/, "")}/?invite=${token}`,
      expiresAt: expiresAt.toISOString(),
      note: "Anyone with this link can claim the moderator invitation once. Share it privately.",
    }, 201);
  } catch (error) {
    console.error("Could not create moderator invitation:", error);
    return context.json({ error: "Could not create moderator invitation." }, 500);
  }
});

app.post("/api/invitations/accept", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const session = await getSignedInUser(context);
    if (!session) return context.json({ error: "Sign in before accepting an invitation." }, 401);

    const body = await context.req.json().catch(() => null) as { token?: unknown } | null;
    const token = typeof body?.token === "string" ? body.token : "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return context.json({ error: "Invalid invitation link." }, 400);
    }

    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
    const now = new Date();
    const tokenHash = await hashInviteToken(token);
    const [invitation] = await db
      .update(moderatorInvitations)
      .set({ acceptedAt: now })
      .where(and(
        eq(moderatorInvitations.tokenHash, tokenHash),
        isNull(moderatorInvitations.acceptedAt),
        gt(moderatorInvitations.expiresAt, now),
      ))
      .returning({ channelId: moderatorInvitations.channelId });

    if (!invitation) {
      return context.json({ error: "This invitation is invalid, expired, or already used." }, 410);
    }

    try {
      await db
        .insert(channelMembers)
        .values({
          channelId: invitation.channelId,
          userId: session.user.id,
          role: "moderator",
        })
        .onConflictDoNothing();
    } catch (error) {
      // Restore the invitation if membership creation failed, so it can be retried.
      await db
        .update(moderatorInvitations)
        .set({ acceptedAt: null })
        .where(and(
          eq(moderatorInvitations.tokenHash, tokenHash),
          eq(moderatorInvitations.acceptedAt, now),
        ));
      throw error;
    }

    const [channel] = await db
      .select({
        slug: channels.slug,
        displayName: channels.displayName,
      })
      .from(channels)
      .where(eq(channels.id, invitation.channelId))
      .limit(1);

    return context.json({ success: true, channel });
  } catch (error) {
    console.error("Could not accept moderator invitation:", error);
    return context.json({ error: "Could not accept invitation." }, 500);
  }
});

app.delete("/api/channels/:slug/members/:memberId", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"), ["owner"]);
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const memberId = context.req.param("memberId");
    const [target] = await db
      .select({
        id: channelMembers.id,
        role: channelMembers.role,
      })
      .from(channelMembers)
      .where(and(
        eq(channelMembers.id, memberId),
        eq(channelMembers.channelId, access.channel.id),
      ))
      .limit(1);

    if (!target) return context.json({ error: "Member not found." }, 404);
    if (target.role === "owner") {
      return context.json({ error: "The channel owner cannot be removed." }, 400);
    }

    await db.delete(channelMembers).where(eq(channelMembers.id, target.id));
    return context.json({ success: true });
  } catch (error) {
    console.error("Could not remove channel member:", error);
    return context.json({ error: "Could not remove channel member." }, 500);
  }
});

app.notFound((context) => context.json({ error: "Not found" }, 404));
