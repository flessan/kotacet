import { sql } from "drizzle-orm";
import { user } from "./auth-schema";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const moderationModeEnum = pgEnum("moderation_mode", [
  "auto",
  "manual",
  "smart",
]);

export const submissionStatusEnum = pgEnum("submission_status", [
  "validating",
  "pending_review",
  "queued",
  "playing",
  "completed",
  "rejected",
  "purged",
]);

export const mediaTypeEnum = pgEnum("media_type", [
  "text",
  "image",
  "video",
  "social",
]);

export const channelRoleEnum = pgEnum("channel_role", ["owner", "moderator"]);
export const blockTypeEnum = pgEnum("block_type", ["term", "domain", "url"]);

export const channels = pgTable("channels", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 48 }).notNull().unique(),
  displayName: varchar("display_name", { length: 80 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const channelMembers = pgTable(
  "channel_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    role: channelRoleEnum("role").default("moderator").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("channel_members_channel_user_unique").on(table.channelId, table.userId),
    index("channel_members_user_idx").on(table.userId),
  ],
);

export const channelSettings = pgTable("channel_settings", {
  channelId: uuid("channel_id").primaryKey().references(() => channels.id, { onDelete: "cascade" }),
  moderationMode: moderationModeEnum("moderation_mode").default("auto").notNull(),
  maxQueueLength: integer("max_queue_length").default(30).notNull(),
  maxMessageLength: integer("max_message_length").default(500).notNull(),
  allowText: boolean("allow_text").default(true).notNull(),
  allowDirectImages: boolean("allow_direct_images").default(true).notNull(),
  allowDirectVideos: boolean("allow_direct_videos").default(true).notNull(),
  allowSocialEmbeds: boolean("allow_social_embeds").default(true).notNull(),
  allowTemporaryUploads: boolean("allow_temporary_uploads").default(false).notNull(),
  blockedTerms: jsonb("blocked_terms").$type<string[]>().default([]).notNull(),
  blockedDomains: jsonb("blocked_domains").$type<string[]>().default([]).notNull(),
  submissionRetentionHours: integer("submission_retention_hours").default(24).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    viewerName: varchar("viewer_name", { length: 32 }).notNull(),
    message: varchar("message", { length: 500 }).default("").notNull(),
    submittedUrl: text("submitted_url"),
    provider: varchar("provider", { length: 40 }),
    mediaType: mediaTypeEnum("media_type").default("text").notNull(),
    status: submissionStatusEnum("status").default("validating").notNull(),
    moderationReason: varchar("moderation_reason", { length: 240 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    purgeAt: timestamp("purge_at", { withTimezone: true }),
  },
  (table) => [
    index("submissions_channel_status_created_idx").on(table.channelId, table.status, table.createdAt),
    index("submissions_purge_at_idx").on(table.purgeAt),
    uniqueIndex("submissions_one_playing_per_channel")
      .on(table.channelId)
      .where(sql`${table.status} = 'playing'`),
  ],
);

export const submissionRateLimits = pgTable(
  "submission_rate_limits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    visitorHash: varchar("visitor_hash", { length: 64 }).notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    requestCount: integer("request_count").default(1).notNull(),
  },
  (table) => [
    uniqueIndex("submission_rate_limits_channel_visitor_window_unique").on(
      table.channelId,
      table.visitorHash,
      table.windowStart,
    ),
    index("submission_rate_limits_window_idx").on(table.windowStart),
  ],
);

export const blockedItems = pgTable(
  "blocked_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    type: blockTypeEnum("type").notNull(),
    value: varchar("value", { length: 512 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("blocked_items_channel_type_value_unique").on(table.channelId, table.type, table.value),
  ],
);

export const moderatorInvitations = pgTable(
  "moderator_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("moderator_invitations_channel_idx").on(table.channelId),
    index("moderator_invitations_expiry_idx").on(table.expiresAt),
  ],
);

export const moderationEvents = pgTable(
  "moderation_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id").references(() => submissions.id, { onDelete: "set null" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    action: varchar("action", { length: 40 }).notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("moderation_events_channel_created_idx").on(table.channelId, table.createdAt),
  ],
);
