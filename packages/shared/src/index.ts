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
  url: z.string().trim().url().max(2048).optional(),
}).refine((value) => value.message.length > 0 || Boolean(value.url), {
  message: "Add a message or a media URL.",
});

export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>;
