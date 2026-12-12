import { z } from "zod";

export const moderationModeSchema = z.enum(["auto", "manual", "smart"]);
export type ModerationMode = z.infer<typeof moderationModeSchema>;

export const submissionStatusSchema = z.enum([
  "validating",
  "pending_review",
  "queued",
  "playing",
  "completed",
  "rejected",
  "purged",
]);
export type SubmissionStatus = z.infer<typeof submissionStatusSchema>;

export const mediaTypeSchema = z.enum(["text", "image", "video", "social"]);
export type MediaType = z.infer<typeof mediaTypeSchema>;

export const createSubmissionSchema = z.object({
  viewerName: z.string().trim().min(1).max(32),
  message: z.string().trim().max(500).default(""),
  url: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine((value) => /^https:\/\//i.test(value), "Media links must use HTTPS.")
    .optional(),
}).refine((value) => value.message.length > 0 || Boolean(value.url), {
  message: "Add a message or a media URL.",
});

export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;

export const createChannelSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and single hyphens."),
  displayName: z.string().trim().min(2).max(80),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>;


export type SubmissionLinkClassification =
  | { ok: true; mediaType: MediaType; provider: string | null }
  | { ok: false; reason: string };

const imageExtensions = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif"]);
const videoExtensions = new Set(["mp4", "webm", "ogv", "ogg", "mov", "m4v"]);
const socialProviders = [
  { provider: "youtube", hosts: ["youtube.com", "youtu.be"] },
  { provider: "tiktok", hosts: ["tiktok.com"] },
  { provider: "instagram", hosts: ["instagram.com"] },
  { provider: "x", hosts: ["x.com", "twitter.com"] },
  { provider: "twitch", hosts: ["twitch.tv"] },
];

function matchesDomain(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith("." + domain);
}

export function classifySubmissionUrl(input?: string): SubmissionLinkClassification {
  if (!input) return { ok: true, mediaType: "text", provider: null };

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "That media URL is not valid." };
  }

  if (url.protocol !== "https:" || url.username || url.password) {
    return { ok: false, reason: "Use a public HTTPS link without embedded credentials." };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const isIpLiteral =
    hostname.startsWith("[") ||
    /^\d+(?:\.\d+){3}$/.test(hostname) ||
    !hostname.includes(".");
  if (
    isIpLiteral ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return { ok: false, reason: "Local and IP-address links are not accepted." };
  }

  const directProvider =
    hostname === "uguu.se" || hostname.endsWith(".uguu.se") ? "uguu" : "direct";
  const extension = url.pathname.split(".").pop()?.toLowerCase() ?? "";
  if (imageExtensions.has(extension)) {
    return { ok: true, mediaType: "image", provider: directProvider };
  }
  if (videoExtensions.has(extension)) {
    return { ok: true, mediaType: "video", provider: directProvider };
  }

  for (const item of socialProviders) {
    if (item.hosts.some((host) => matchesDomain(hostname, host))) {
      return { ok: true, mediaType: "social", provider: item.provider };
    }
  }

  return {
    ok: false,
    reason: "Use a direct image/video URL or a link from a supported social platform.",
  };
}


export const moderationActionSchema = z.enum(["approve", "reject", "start", "complete"]);
export type ModerationAction = z.infer<typeof moderationActionSchema>;



export const smartModerationRulesSchema = z.object({
  blockedTerms: z.array(
    z.string().trim().min(1).max(64).transform((value) => value.toLocaleLowerCase()),
  ).max(50),
  blockedDomains: z.array(
    z.string().trim().max(253).toLowerCase()
      .transform((value) => value.replace(/\.$/, ""))
      .refine((value) => {
        const labels = value.split(".");
        return labels.length >= 2 && labels.every((label) =>
          /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
        );
      }, "Use a valid hostname without a scheme or path."),
  ).max(50),
}).strict();

export type SmartModerationRules = z.infer<typeof smartModerationRulesSchema>;

export type SmartModerationMatch =
  | { type: "term"; value: string }
  | { type: "domain"; value: string };

function normalizeWords(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
}

export function findSmartModerationMatch(
  input: { message: string; url?: string },
  rules: SmartModerationRules,
): SmartModerationMatch | null {
  const messageWords = " " + normalizeWords(input.message).join(" ") + " ";
  for (const rawTerm of rules.blockedTerms) {
    const termWords = normalizeWords(rawTerm);
    if (termWords.length === 0) continue;
    const needle = " " + termWords.join(" ") + " ";
    if (messageWords.includes(needle)) {
      return { type: "term", value: rawTerm.trim().toLocaleLowerCase() };
    }
  }

  if (input.url) {
    try {
      const hostname = new URL(input.url).hostname.toLowerCase().replace(/\.$/, "");
      for (const rawDomain of rules.blockedDomains) {
        const domain = rawDomain.trim().toLowerCase().replace(/\.$/, "");
        if (domain && (hostname === domain || hostname.endsWith("." + domain))) {
          return { type: "domain", value: domain };
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}


export const createBlockedItemSchema = z.object({
  type: z.enum(["term", "domain", "url"]),
  value: z.string().trim().min(1).max(512),
}).superRefine((item, context) => {
  if (item.type === "term" && item.value.length > 128) {
    context.addIssue({ code: "custom", path: ["value"], message: "Blocked terms are limited to 128 characters." });
  }

  if (item.type === "domain") {
    const domain = item.value.toLowerCase().replace(/\.$/, "");
    const labels = domain.split(".");
    const valid = !domain.includes("/") && !domain.includes(":") &&
      labels.length >= 2 &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
    if (!valid) {
      context.addIssue({ code: "custom", path: ["value"], message: "Use a hostname only, without a scheme, port, or path." });
    }
  }

  if (item.type === "url") {
    try {
      const url = new URL(item.value);
      if (url.protocol !== "https:" || url.username || url.password) {
        context.addIssue({ code: "custom", path: ["value"], message: "Blocked URLs must use HTTPS and contain no embedded credentials." });
      }
    } catch {
      context.addIssue({ code: "custom", path: ["value"], message: "Enter a valid HTTPS URL." });
    }
  }
}).transform((item) => ({
  type: item.type,
  value: item.type === "term"
    ? item.value.normalize("NFKC").toLocaleLowerCase()
    : item.type === "domain"
      ? item.value.toLowerCase().replace(/\.$/, "")
      : new URL(item.value).toString(),
}));

export type CreateBlockedItemInput = z.infer<typeof createBlockedItemSchema>;

export type BlockedItemMatch = {
  type: "term" | "domain" | "url";
  value: string;
};

export function findBlockedItemMatch(
  input: { message: string; url?: string },
  items: Array<{ type: "term" | "domain" | "url"; value: string }>,
): BlockedItemMatch | null {
  for (const item of items) {
    if (item.type === "term") {
      const match = findSmartModerationMatch(
        { message: input.message },
        { blockedTerms: [item.value], blockedDomains: [] },
      );
      if (match) return { type: "term", value: item.value };
    }

    if (item.type === "domain" && input.url) {
      const match = findSmartModerationMatch(
        { message: "", url: input.url },
        { blockedTerms: [], blockedDomains: [item.value] },
      );
      if (match) return { type: "domain", value: item.value };
    }

    if (item.type === "url" && input.url) {
      try {
        if (new URL(input.url).toString() === new URL(item.value).toString()) {
          return { type: "url", value: item.value };
        }
      } catch {
        continue;
      }
    }
  }

  return null;
}

export const updateChannelSettingsSchema = z.object({
  moderationMode: moderationModeSchema.optional(),
  allowText: z.boolean().optional(),
  allowDirectImages: z.boolean().optional(),
  allowDirectVideos: z.boolean().optional(),
  allowSocialEmbeds: z.boolean().optional(),
  allowTemporaryUploads: z.boolean().optional(),
  blockedTerms: smartModerationRulesSchema.shape.blockedTerms.optional(),
  blockedDomains: smartModerationRulesSchema.shape.blockedDomains.optional(),
  maxQueueLength: z.number().int().min(1).max(100).optional(),
  maxMessageLength: z.number().int().min(1).max(500).optional(),
  submissionRetentionHours: z.number().int().min(1).max(720).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Choose at least one channel setting to update.",
});
