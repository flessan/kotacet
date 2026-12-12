import { describe, expect, it } from "vitest";
import {
  classifySubmissionUrl,
  createChannelSchema,
  createSubmissionSchema,
  moderationActionSchema,
  moderationModeSchema,
  updateChannelSettingsSchema,
  submissionStatusSchema,
} from "./index";

describe("createSubmissionSchema", () => {
  it("accepts a text-only message", () => {
    expect(createSubmissionSchema.safeParse({
      viewerName: "viewer",
      message: "Hello streamer!",
    }).success).toBe(true);
  });

  it("accepts a URL submission", () => {
    expect(createSubmissionSchema.safeParse({
      viewerName: "viewer",
      message: "",
      url: "https://youtu.be/example",
    }).success).toBe(true);
  });

  it("requires HTTPS media links", () => {
    expect(createSubmissionSchema.safeParse({
      viewerName: "viewer",
      message: "",
      url: "http://example.com/image.png",
    }).success).toBe(false);
  });

  it("classifies direct media and supported social links", () => {
    expect(classifySubmissionUrl("https://cdn.example.com/picture.webp?size=large")).toMatchObject({
      ok: true,
      mediaType: "image",
      provider: "direct",
    });
    expect(classifySubmissionUrl("https://clips.twitch.tv/example")).toMatchObject({
      ok: true,
      mediaType: "social",
      provider: "twitch",
    });
  });

  it("labels Uguu-hosted direct media with its temporary provider", () => {
    expect(classifySubmissionUrl("https://a.uguu.se/share-image.png")).toMatchObject({
      ok: true,
      mediaType: "image",
      provider: "uguu",
    });
  });

  it("rejects unsupported and local media links", () => {
    expect(classifySubmissionUrl("https://example.com/watch-this")).toMatchObject({ ok: false });
    expect(classifySubmissionUrl("https://localhost/private.png")).toMatchObject({ ok: false });
    expect(classifySubmissionUrl("https://192.168.1.5/image.png")).toMatchObject({ ok: false });
    expect(classifySubmissionUrl("http://cdn.example.com/image.png")).toMatchObject({ ok: false });
  });

  it("rejects an empty submission", () => {
    expect(createSubmissionSchema.safeParse({
      viewerName: "viewer",
      message: " ",
    }).success).toBe(false);
  });

  it("rejects names and messages beyond their limits", () => {
    expect(createSubmissionSchema.safeParse({
      viewerName: "v".repeat(33),
      message: "hello",
    }).success).toBe(false);
    expect(createSubmissionSchema.safeParse({
      viewerName: "viewer",
      message: "m".repeat(501),
    }).success).toBe(false);
  });
});

describe("updateChannelSettingsSchema", () => {
  it("accepts valid moderation and submission settings", () => {
    expect(updateChannelSettingsSchema.safeParse({
      moderationMode: "manual",
      allowText: false,
      allowTemporaryUploads: true,
      maxQueueLength: 50,
      submissionRetentionHours: 72,
    }).success).toBe(true);
  });

  it("rejects unsafe limits and empty updates", () => {
    expect(updateChannelSettingsSchema.safeParse({}).success).toBe(false);
    expect(updateChannelSettingsSchema.safeParse({ maxQueueLength: 500 }).success).toBe(false);
    expect(updateChannelSettingsSchema.safeParse({ submissionRetentionHours: 0 }).success).toBe(false);
  });
});

describe("createChannelSchema", () => {
  it("normalizes a slug to lowercase", () => {
    expect(createChannelSchema.parse({
      slug: "My-Stream",
      displayName: "My Stream",
    }).slug).toBe("my-stream");
  });

  it("rejects invalid slugs", () => {
    expect(createChannelSchema.safeParse({
      slug: "my stream",
      displayName: "My Stream",
    }).success).toBe(false);
  });
});

describe("queue enums", () => {
  it("supports all moderation modes", () => {
    expect(moderationModeSchema.options).toEqual(["auto", "manual", "smart"]);
  });

  it("accepts supported queue actions only", () => {
    expect(moderationActionSchema.options).toEqual(["approve", "reject", "start", "complete"]);
    expect(moderationActionSchema.safeParse("delete").success).toBe(false);
  });

  it("includes terminal submission states", () => {
    expect(submissionStatusSchema.options).toContain("completed");
    expect(submissionStatusSchema.options).toContain("purged");
  });
});
