import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import { Hono, type Context } from "hono";
import {
  classifySubmissionUrl,
  createChannelSchema,
  createSubmissionSchema,
  createBlockedItemSchema,
  findBlockedItemMatch,
  findSmartModerationMatch,
  moderationActionSchema,
  updateChannelSettingsSchema,
} from "@kotacet/shared";
import {
  blockedItems,
  channelMembers,
  channelSettings,
  channels,
  moderatorInvitations,
  moderationEvents,
  submissionRateLimits,
  submissions,
} from "@kotacet/database/schema";
import { user } from "@kotacet/database/auth-schema";
import { createAuth, type AuthEnvironment } from "./auth";
import { createDb } from "./db";
import { publishChannelEvent, type RealtimeBindings } from "./realtime";
import { inspectTemporaryUpload, uploadToUguu } from "./uploads";

type RuntimeBindings = RealtimeBindings & {
  DATABASE_URL?: string;
  DATABASE_DRIVER?: "neon-http" | "node-postgres";
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  WEB_ORIGIN?: string;
  TRUSTED_ORIGINS?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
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

function getRuntimeEnvironment(
  bindings?: RuntimeBindings,
  backgroundTasksHandler?: (promise: Promise<unknown>) => void,
): AuthEnvironment | null {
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
    RESEND_API_KEY: values.RESEND_API_KEY,
    EMAIL_FROM: values.EMAIL_FROM,
    backgroundTasksHandler,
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

let lastSubmissionRateLimitCleanup = 0;

function getViewerIp(context: Context<AppBindings>) {
  const forwardedIp = context.req.header("cf-connecting-ip") || context.req.header("x-real-ip") || "";
  if (forwardedIp.trim()) return forwardedIp.trim().slice(0, 128);

  const environment = context.env?.APP_ENV ?? process.env.APP_ENV;
  return environment === "development" ? "local-development" : null;
}

async function hashViewerIp(ip: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

app.get("/api/health", (context) => {
  return context.json({
    status: "ok",
    service: "kotacet-api",
    environment: context.env?.APP_ENV ?? process.env.APP_ENV ?? "development",
  });
});

app.get("/api/config", (context) => {
  const environment = getRuntimeEnvironment(context.env);
  return context.json({
    emailAuthEnabled: Boolean(environment?.RESEND_API_KEY?.trim() && environment.EMAIL_FROM?.trim()),
  });
});

app.all("/api/auth/*", async (context) => {
  const backgroundTasksHandler = (promise: Promise<unknown>) => {
    try {
      context.executionCtx.waitUntil(promise);
    } catch {
      void promise.catch((error) => console.error("Kotacet authentication email delivery failed:", error));
    }
  };
  const environment = getRuntimeEnvironment(context.env, backgroundTasksHandler);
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
        allowTemporaryUploads: channelSettings.allowTemporaryUploads,
        maxMessageLength: channelSettings.maxMessageLength,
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


app.get("/api/realtime/:slug", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);
  const namespace = context.env?.REALTIME;
  if (!namespace) return context.json({ error: "Realtime is unavailable on this runtime." }, 503);
  if (context.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return context.json({ error: "A WebSocket upgrade is required." }, 426);
  }
  const slug = context.req.param("slug").toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) {
    return context.json({ error: "Invalid channel slug." }, 400);
  }
  const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
  const [channel] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.slug, slug))
    .limit(1);
  if (!channel) return context.json({ error: "Channel not found." }, 404);

  const object = namespace.get(namespace.idFromName(slug));
  return object.fetch(context.req.raw);
});

app.get("/api/channels/:slug/now-playing", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
    const slug = context.req.param("slug").toLowerCase();
    const [channel] = await db
      .select({
        id: channels.id,
        slug: channels.slug,
        displayName: channels.displayName,
      })
      .from(channels)
      .where(eq(channels.slug, slug))
      .limit(1);

    if (!channel) return context.json({ error: "Channel not found." }, 404);

    const [item] = await db
      .select({
        id: submissions.id,
        viewerName: submissions.viewerName,
        message: submissions.message,
        submittedUrl: submissions.submittedUrl,
        provider: submissions.provider,
        mediaType: submissions.mediaType,
        status: submissions.status,
        startedAt: submissions.startedAt,
      })
      .from(submissions)
      .where(and(
        eq(submissions.channelId, channel.id),
        eq(submissions.status, "playing"),
      ))
      .orderBy(asc(submissions.startedAt))
      .limit(1);

    return context.json({
      channel: { slug: channel.slug, displayName: channel.displayName },
      item: item ?? null,
    });
  } catch (error) {
    console.error("Could not load now-playing item:", error);
    return context.json({ error: "Could not load the stream overlay." }, 500);
  }
});



app.use("/api/channels/:slug/uploads", bodyLimit({ maxSize: 26 * 1024 * 1024 }));

app.post("/api/channels/:slug/uploads", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const form = await context.req.formData().catch(() => null);
    const submittedFile = form?.get("file");
    if (!submittedFile || typeof submittedFile === "string" || typeof submittedFile.slice !== "function" || typeof submittedFile.name !== "string") {
      return context.json({ error: "Choose an image or video file to upload." }, 400);
    }

    const file = submittedFile as File;
    const inspection = inspectTemporaryUpload(file);
    if (!inspection.ok) return context.json({ error: inspection.error }, inspection.status);

    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
    const slug = context.req.param("slug").toLowerCase();
    const [channel] = await db
      .select({
        id: channels.id,
        allowTemporaryUploads: channelSettings.allowTemporaryUploads,
        allowDirectImages: channelSettings.allowDirectImages,
        allowDirectVideos: channelSettings.allowDirectVideos,
      })
      .from(channels)
      .innerJoin(channelSettings, eq(channelSettings.channelId, channels.id))
      .where(eq(channels.slug, slug))
      .limit(1);

    if (!channel) return context.json({ error: "Channel not found." }, 404);
    if (!channel.allowTemporaryUploads) {
      return context.json({ error: "Temporary uploads are disabled for this channel." }, 403);
    }
    if (inspection.mediaType === "image" && !channel.allowDirectImages) {
      return context.json({ error: "This channel is not accepting images." }, 403);
    }
    if (inspection.mediaType === "video" && !channel.allowDirectVideos) {
      return context.json({ error: "This channel is not accepting videos." }, 403);
    }

    const ip = getViewerIp(context);
    if (!ip) {
      return context.json({
        error: "The server could not identify your network address. Configure your reverse proxy to set X-Real-IP.",
      }, 503);
    }

    const now = new Date();
    const visitorHash = await hashViewerIp(ip, environment.BETTER_AUTH_SECRET);
    const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const [rateBucket] = await db
      .insert(submissionRateLimits)
      .values({ channelId: channel.id, visitorHash, windowStart, requestCount: 1 })
      .onConflictDoUpdate({
        target: [
          submissionRateLimits.channelId,
          submissionRateLimits.visitorHash,
          submissionRateLimits.windowStart,
        ],
        set: { requestCount: sql`${submissionRateLimits.requestCount} + 1` },
      })
      .returning({ requestCount: submissionRateLimits.requestCount });

    if (rateBucket && rateBucket.requestCount > 5) {
      return context.json({ error: "Please wait a minute before uploading another file." }, 429);
    }

    const uploaded = await uploadToUguu(file, inspection.filename, inspection.mimeType);
    const classification = classifySubmissionUrl(uploaded.url);
    if (!classification.ok || classification.mediaType !== inspection.mediaType) {
      return context.json({ error: "The temporary upload provider returned an unsupported media URL." }, 502);
    }

    return context.json({
      url: uploaded.url,
      provider: "uguu",
      mediaType: inspection.mediaType,
      expiresInHours: uploaded.expiresInHours,
    }, 201);
  } catch (error) {
    console.error("Temporary upload failed:", error);
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("temporary upload provider")) {
      return context.json({ error: message }, 502);
    }
    return context.json({ error: "Could not upload this file right now." }, 500);
  }
});

app.use("/api/channels/:slug/submissions", bodyLimit({ maxSize: 8 * 1024 }));

app.post("/api/channels/:slug/submissions", async (context) => {
  const environment = getRuntimeEnvironment(context.env);
  if (!environment) return unavailable(context);

  try {
    const body = await context.req.json().catch(() => null);
    const parsed = createSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "Check your name, message, and media link.", issues: parsed.error.issues }, 400);
    }

    const classification = classifySubmissionUrl(parsed.data.url);
    if (!classification.ok) {
      return context.json({ error: classification.reason }, 422);
    }

    const db = await createDb(environment.DATABASE_URL, environment.DATABASE_DRIVER);
    const slug = context.req.param("slug").toLowerCase();
    const [channel] = await db
      .select({
        id: channels.id,
        moderationMode: channelSettings.moderationMode,
        maxQueueLength: channelSettings.maxQueueLength,
        maxMessageLength: channelSettings.maxMessageLength,
        allowText: channelSettings.allowText,
        allowDirectImages: channelSettings.allowDirectImages,
        allowDirectVideos: channelSettings.allowDirectVideos,
        allowSocialEmbeds: channelSettings.allowSocialEmbeds,
        blockedTerms: channelSettings.blockedTerms,
        blockedDomains: channelSettings.blockedDomains,
      })
      .from(channels)
      .innerJoin(channelSettings, eq(channelSettings.channelId, channels.id))
      .where(eq(channels.slug, slug))
      .limit(1);

    if (!channel) return context.json({ error: "Channel not found." }, 404);
    if (parsed.data.message.length > channel.maxMessageLength) {
      return context.json({ error: "Message is longer than this channel allows." }, 400);
    }
    if (!parsed.data.url && !channel.allowText) {
      return context.json({ error: "This channel is not accepting text-only messages." }, 403);
    }
    if (classification.mediaType === "image" && !channel.allowDirectImages) {
      return context.json({ error: "This channel is not accepting direct image links." }, 403);
    }
    if (classification.mediaType === "video" && !channel.allowDirectVideos) {
      return context.json({ error: "This channel is not accepting direct video links." }, 403);
    }
    if (classification.mediaType === "social" && !channel.allowSocialEmbeds) {
      return context.json({ error: "This channel is not accepting social links." }, 403);
    }

    const ip = getViewerIp(context);
    if (!ip) {
      return context.json({
        error: "The server could not identify your network address. Configure your reverse proxy to set X-Real-IP.",
      }, 503);
    }

    const now = new Date();
    const visitorHash = await hashViewerIp(ip, environment.BETTER_AUTH_SECRET);
    const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const [rateBucket] = await db
      .insert(submissionRateLimits)
      .values({ channelId: channel.id, visitorHash, windowStart, requestCount: 1 })
      .onConflictDoUpdate({
        target: [
          submissionRateLimits.channelId,
          submissionRateLimits.visitorHash,
          submissionRateLimits.windowStart,
        ],
        set: { requestCount: sql`${submissionRateLimits.requestCount} + 1` },
      })
      .returning({ requestCount: submissionRateLimits.requestCount });

    if (rateBucket && rateBucket.requestCount > 5) {
      return context.json({ error: "Please wait a minute before sending another submission." }, 429);
    }

    if (now.getTime() - lastSubmissionRateLimitCleanup > 60 * 60 * 1000) {
      lastSubmissionRateLimitCleanup = now.getTime();
      await db
        .delete(submissionRateLimits)
        .where(lt(submissionRateLimits.windowStart, new Date(now.getTime() - 24 * 60 * 60 * 1000)));
    }

    const [queue] = await db
      .select({ total: count() })
      .from(submissions)
      .where(and(
        eq(submissions.channelId, channel.id),
        inArray(submissions.status, ["queued", "pending_review"]),
      ));
    if ((queue?.total ?? 0) >= channel.maxQueueLength) {
      return context.json({ error: "This channel queue is full. Try again later." }, 429);
    }

    const channelBlocklist = await db
      .select({ type: blockedItems.type, value: blockedItems.value })
      .from(blockedItems)
      .where(eq(blockedItems.channelId, channel.id));
    const blocklistMatch = findBlockedItemMatch(
      { message: parsed.data.message, url: parsed.data.url },
      channelBlocklist,
    );
    const smartMatch = channel.moderationMode === "smart"
      ? findSmartModerationMatch(
          { message: parsed.data.message, url: parsed.data.url },
          { blockedTerms: channel.blockedTerms, blockedDomains: channel.blockedDomains },
        )
      : null;
    const moderationMatch = blocklistMatch ?? smartMatch;
    const status = moderationMatch || channel.moderationMode === "manual"
      ? "pending_review"
      : "queued";
    const moderationReason = blocklistMatch
      ? ("Channel blocklist matched a blocked " + blocklistMatch.type + ": " + blocklistMatch.value.slice(0, 180))
      : smartMatch
        ? ("Smart moderation matched a blocked " + smartMatch.type + ": " + smartMatch.value.slice(0, 180))
        : null;
    const [submission] = await db
      .insert(submissions)
      .values({
        channelId: channel.id,
        viewerName: parsed.data.viewerName,
        message: parsed.data.message,
        submittedUrl: parsed.data.url ?? null,
        provider: classification.provider,
        mediaType: classification.mediaType,
        status,
        moderationReason,
        metadata: {
          moderationMode: channel.moderationMode,
          blocklistMatch: blocklistMatch ? { type: blocklistMatch.type } : null,
          smartModerationMatch: smartMatch?.type ?? null,
        },
      })
      .returning({
        id: submissions.id,
        status: submissions.status,
        createdAt: submissions.createdAt,
      });

    await publishChannelEvent(context.env, slug, "queue.updated");
    return context.json({
      submission,
      message: status === "queued"
        ? "Your submission was added to the queue."
        : "Your submission was sent for moderator review.",
    }, 201);
  } catch (error) {
    console.error("Could not accept viewer submission:", error);
    return context.json({ error: "Could not send your submission right now." }, 500);
  }
});


app.get("/api/channels/:slug/submissions", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const items = await db
      .select({
        id: submissions.id,
        viewerName: submissions.viewerName,
        message: submissions.message,
        submittedUrl: submissions.submittedUrl,
        provider: submissions.provider,
        mediaType: submissions.mediaType,
        status: submissions.status,
        moderationReason: submissions.moderationReason,
        createdAt: submissions.createdAt,
      })
      .from(submissions)
      .where(and(
        eq(submissions.channelId, access.channel.id),
        inArray(submissions.status, ["pending_review", "queued", "playing"]),
      ))
      .orderBy(asc(submissions.createdAt))
      .limit(100);

    return context.json({ items, channel: access.channel, role: access.role });
  } catch (error) {
    console.error("Could not load the submission queue:", error);
    return context.json({ error: "Could not load the submission queue." }, 500);
  }
});

app.patch("/api/channels/:slug/submissions/:submissionId", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const body = await context.req.json().catch(() => null);
    const parsed = moderationActionSchema.safeParse((body as { action?: unknown } | null)?.action);
    if (!parsed.success) return context.json({ error: "Unsupported moderation action." }, 400);

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const submissionId = context.req.param("submissionId");
    const [current] = await db
      .select({
        id: submissions.id,
        status: submissions.status,
      })
      .from(submissions)
      .where(and(
        eq(submissions.id, submissionId),
        eq(submissions.channelId, access.channel.id),
      ))
      .limit(1);

    if (!current) return context.json({ error: "Submission not found." }, 404);

    const action = parsed.data;
    const canTransition =
      (action === "approve" && current.status === "pending_review") ||
      (action === "reject" && (current.status === "pending_review" || current.status === "queued")) ||
      (action === "start" && current.status === "queued") ||
      (action === "complete" && current.status === "playing");

    if (!canTransition) {
      return context.json({ error: "This submission can no longer receive that action." }, 409);
    }

    if (action === "start") {
      const [playing] = await db
        .select({ id: submissions.id })
        .from(submissions)
        .where(and(
          eq(submissions.channelId, access.channel.id),
          eq(submissions.status, "playing"),
          ne(submissions.id, current.id),
        ))
        .limit(1);

      if (playing) {
        return context.json({ error: "Finish the currently playing submission first." }, 409);
      }
    }

    const now = new Date();
    const nextStatus =
      action === "approve" ? "queued" :
      action === "reject" ? "rejected" :
      action === "start" ? "playing" : "completed";
    const updateValues: Partial<typeof submissions.$inferInsert> = { status: nextStatus };

    if (action === "approve") updateValues.approvedAt = now;
    if (action === "start") updateValues.startedAt = now;

    if (action === "reject" || action === "complete") {
      const [settings] = await db
        .select({ retentionHours: channelSettings.submissionRetentionHours })
        .from(channelSettings)
        .where(eq(channelSettings.channelId, access.channel.id))
        .limit(1);
      const retentionHours = Math.max(1, settings?.retentionHours ?? 24);
      updateValues.purgeAt = new Date(now.getTime() + retentionHours * 60 * 60 * 1000);
    }

    if (action === "reject") {
      updateValues.moderationReason = "Rejected by a channel moderator";
    }
    if (action === "complete") updateValues.completedAt = now;

    const [updated] = await db
      .update(submissions)
      .set(updateValues)
      .where(and(
        eq(submissions.id, current.id),
        eq(submissions.channelId, access.channel.id),
        eq(submissions.status, current.status),
      ))
      .returning({
        id: submissions.id,
        status: submissions.status,
        purgeAt: submissions.purgeAt,
      });

    if (!updated) {
      return context.json({ error: "This submission was changed by another moderator. Refresh the queue." }, 409);
    }

    await db.insert(moderationEvents).values({
      channelId: access.channel.id,
      submissionId: current.id,
      actorUserId: access.session.user.id,
      action,
      details: { from: current.status, to: updated.status },
    });
    await publishChannelEvent(context.env, access.channel.slug, "queue.updated");

    return context.json({ submission: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
    if (code === "23505" || message.includes("submissions_one_playing_per_channel")) {
      return context.json({ error: "Another submission is already playing. Finish it first." }, 409);
    }
    console.error("Could not update submission status:", error);
    return context.json({ error: "Could not update submission status." }, 500);
  }
});



app.get("/api/channels/:slug/settings", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [settings] = await db
      .select({
        moderationMode: channelSettings.moderationMode,
        maxQueueLength: channelSettings.maxQueueLength,
        maxMessageLength: channelSettings.maxMessageLength,
        allowText: channelSettings.allowText,
        allowDirectImages: channelSettings.allowDirectImages,
        allowDirectVideos: channelSettings.allowDirectVideos,
        allowSocialEmbeds: channelSettings.allowSocialEmbeds,
        allowTemporaryUploads: channelSettings.allowTemporaryUploads,
        blockedTerms: channelSettings.blockedTerms,
        blockedDomains: channelSettings.blockedDomains,
        submissionRetentionHours: channelSettings.submissionRetentionHours,
        updatedAt: channelSettings.updatedAt,
      })
      .from(channelSettings)
      .where(eq(channelSettings.channelId, access.channel.id))
      .limit(1);

    if (!settings) return context.json({ error: "Channel settings not found." }, 404);
    return context.json({ settings, canEdit: access.role === "owner" });
  } catch (error) {
    console.error("Could not load channel settings:", error);
    return context.json({ error: "Could not load channel settings." }, 500);
  }
});

app.patch("/api/channels/:slug/settings", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;
    if (access.role !== "owner") {
      return context.json({ error: "Only the channel owner can change settings." }, 403);
    }

    const body = await context.req.json().catch(() => null);
    const parsed = updateChannelSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "Check the channel settings.", issues: parsed.error.issues }, 400);
    }

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [settings] = await db
      .update(channelSettings)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(channelSettings.channelId, access.channel.id))
      .returning({
        moderationMode: channelSettings.moderationMode,
        maxQueueLength: channelSettings.maxQueueLength,
        maxMessageLength: channelSettings.maxMessageLength,
        allowText: channelSettings.allowText,
        allowDirectImages: channelSettings.allowDirectImages,
        allowDirectVideos: channelSettings.allowDirectVideos,
        allowSocialEmbeds: channelSettings.allowSocialEmbeds,
        allowTemporaryUploads: channelSettings.allowTemporaryUploads,
        blockedTerms: channelSettings.blockedTerms,
        blockedDomains: channelSettings.blockedDomains,
        submissionRetentionHours: channelSettings.submissionRetentionHours,
        updatedAt: channelSettings.updatedAt,
      });

    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "settings.updated",
        details: { fields: Object.keys(parsed.data) },
      });
    } catch (auditError) {
      console.error("Could not record settings audit event:", auditError);
    }

    await publishChannelEvent(context.env, access.channel.slug, "settings.updated");
    return context.json({ settings });
  } catch (error) {
    console.error("Could not update channel settings:", error);
    return context.json({ error: "Could not update channel settings." }, 500);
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

    const pendingInvitations = await db
      .select({
        id: moderatorInvitations.id,
        createdAt: moderatorInvitations.createdAt,
        expiresAt: moderatorInvitations.expiresAt,
      })
      .from(moderatorInvitations)
      .where(and(
        eq(moderatorInvitations.channelId, access.channel.id),
        isNull(moderatorInvitations.acceptedAt),
        gt(moderatorInvitations.expiresAt, new Date()),
      ))
      .orderBy(asc(moderatorInvitations.createdAt));

    return context.json({
      channel: access.channel,
      role: access.role,
      members,
      pendingInvitations,
      pendingInvitationCount: pendingInvitations.length,
    });
  } catch (error) {
    console.error("Could not load channel members:", error);
    return context.json({ error: "Could not load channel members." }, 500);
  }
});



app.get("/api/channels/:slug/blocked-items", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const items = await db
      .select({
        id: blockedItems.id,
        type: blockedItems.type,
        value: blockedItems.value,
        createdAt: blockedItems.createdAt,
      })
      .from(blockedItems)
      .where(eq(blockedItems.channelId, access.channel.id))
      .orderBy(asc(blockedItems.createdAt));

    return context.json({ items, canEdit: access.role === "owner" });
  } catch (error) {
    console.error("Could not load channel blocklist:", error);
    return context.json({ error: "Could not load the channel blocklist." }, 500);
  }
});

app.post("/api/channels/:slug/blocked-items", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"), ["owner"]);
    if (!access.ok) return access.response;

    const body = await context.req.json().catch(() => null);
    const parsed = createBlockedItemSchema.safeParse(body);
    if (!parsed.success) {
      return context.json({ error: "Check the blocklist value.", issues: parsed.error.issues }, 400);
    }

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [total] = await db
      .select({ total: count() })
      .from(blockedItems)
      .where(eq(blockedItems.channelId, access.channel.id));
    if ((total?.total ?? 0) >= 200) {
      return context.json({ error: "This channel's blocklist is full (200 items)." }, 429);
    }

    const [item] = await db
      .insert(blockedItems)
      .values({
        channelId: access.channel.id,
        type: parsed.data.type,
        value: parsed.data.value,
      })
      .onConflictDoNothing()
      .returning({
        id: blockedItems.id,
        type: blockedItems.type,
        value: blockedItems.value,
        createdAt: blockedItems.createdAt,
      });

    if (!item) return context.json({ error: "That blocklist item already exists." }, 409);

    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "blocked_item.created",
        details: { itemId: item.id, type: item.type, value: item.value },
      });
    } catch (auditError) {
      console.error("Could not record blocklist creation:", auditError);
    }

    await publishChannelEvent(context.env, access.channel.slug, "settings.updated");
    return context.json({ item }, 201);
  } catch (error) {
    console.error("Could not add channel blocklist item:", error);
    return context.json({ error: "Could not add the blocklist item." }, 500);
  }
});

app.delete("/api/channels/:slug/blocked-items/:itemId", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"), ["owner"]);
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [item] = await db
      .delete(blockedItems)
      .where(and(
        eq(blockedItems.id, context.req.param("itemId")),
        eq(blockedItems.channelId, access.channel.id),
      ))
      .returning({
        id: blockedItems.id,
        type: blockedItems.type,
        value: blockedItems.value,
      });

    if (!item) return context.json({ error: "Blocklist item not found." }, 404);

    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "blocked_item.deleted",
        details: { itemId: item.id, type: item.type, value: item.value },
      });
    } catch (auditError) {
      console.error("Could not record blocklist removal:", auditError);
    }

    await publishChannelEvent(context.env, access.channel.slug, "settings.updated");
    return context.json({ success: true });
  } catch (error) {
    console.error("Could not remove channel blocklist item:", error);
    return context.json({ error: "Could not remove the blocklist item." }, 500);
  }
});

app.get("/api/channels/:slug/audit", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"));
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const events = await db
      .select({
        id: moderationEvents.id,
        submissionId: moderationEvents.submissionId,
        action: moderationEvents.action,
        details: moderationEvents.details,
        createdAt: moderationEvents.createdAt,
        actorName: user.name,
      })
      .from(moderationEvents)
      .leftJoin(user, eq(moderationEvents.actorUserId, user.id))
      .where(eq(moderationEvents.channelId, access.channel.id))
      .orderBy(desc(moderationEvents.createdAt))
      .limit(100);

    return context.json({ events });
  } catch (error) {
    console.error("Could not load channel audit events:", error);
    return context.json({ error: "Could not load the audit log." }, 500);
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

    const [invitation] = await db.insert(moderatorInvitations).values({
      channelId: access.channel.id,
      tokenHash: await hashInviteToken(token),
      createdBy: access.session.user.id,
      expiresAt,
    }).returning({ id: moderatorInvitations.id });

    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "invitation.created",
        details: { invitationId: invitation.id, expiresAt: expiresAt.toISOString() },
      });
    } catch (auditError) {
      console.error("Could not record invitation audit event:", auditError);
    }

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


app.delete("/api/channels/:slug/invitations/:invitationId", async (context) => {
  try {
    const access = await requireChannelAccess(context, context.req.param("slug"), ["owner"]);
    if (!access.ok) return access.response;

    const db = await createDb(access.environment.DATABASE_URL, access.environment.DATABASE_DRIVER);
    const [revoked] = await db
      .delete(moderatorInvitations)
      .where(and(
        eq(moderatorInvitations.id, context.req.param("invitationId")),
        eq(moderatorInvitations.channelId, access.channel.id),
        isNull(moderatorInvitations.acceptedAt),
      ))
      .returning({ id: moderatorInvitations.id });

    if (!revoked) return context.json({ error: "Pending invitation not found." }, 404);

    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "invitation.revoked",
        details: { invitationId: revoked.id },
      });
    } catch (auditError) {
      console.error("Could not record invitation revocation:", auditError);
    }

    return context.json({ success: true });
  } catch (error) {
    console.error("Could not revoke moderator invitation:", error);
    return context.json({ error: "Could not revoke invitation." }, 500);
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

    try {
      await db.insert(moderationEvents).values({
        channelId: invitation.channelId,
        actorUserId: session.user.id,
        action: "invitation.accepted",
        details: {},
      });
    } catch (auditError) {
      console.error("Could not record invitation acceptance:", auditError);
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
        userId: channelMembers.userId,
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
    try {
      await db.insert(moderationEvents).values({
        channelId: access.channel.id,
        actorUserId: access.session.user.id,
        action: "moderator.removed",
        details: { targetUserId: target.userId },
      });
    } catch (auditError) {
      console.error("Could not record moderator removal:", auditError);
    }
    return context.json({ success: true });
  } catch (error) {
    console.error("Could not remove channel member:", error);
    return context.json({ error: "Could not remove channel member." }, 500);
  }
});

app.notFound((context) => context.json({ error: "Not found" }, 404));
