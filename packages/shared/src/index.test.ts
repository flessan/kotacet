import { describe, expect, it } from "vitest";
import {
  classifySubmissionUrl,
  createBlockedItemSchema,
  createChannelSchema,
  createSubmissionSchema,
  findBlockedItemMatch,
  findSmartModerationMatch,
  smartModerationRulesSchema,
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

describe("smart moderation rules", () => {
  const rules = {
    blockedTerms: ["spoiler", "buy followers"],
    blockedDomains: ["blocked.example", "bad.example"],
  };

  it("matches blocked words and phrases case-insensitively", () => {
    expect(findSmartModerationMatch(
      { message: "THIS CONTAINS a SPOILER ahead" },
      rules,
    )).toEqual({ type: "term", value: "spoiler" });

    expect(findSmartModerationMatch(
      { message: "Please BUY FOLLOWERS now" },
      rules,
    )).toEqual({ type: "term", value: "buy followers" });
  });

  it("does not match a blocked term inside another word", () => {
    expect(findSmartModerationMatch(
      { message: "The class is starting" },
      { blockedTerms: ["ass"], blockedDomains: [] },
    )).toBeNull();
  });

  it("matches exact blocked domains and subdomains", () => {
    expect(findSmartModerationMatch(
      { message: "See this", url: "https://cdn.blocked.example/image.png" },
      rules,
    )).toEqual({ type: "domain", value: "blocked.example" });
    expect(findSmartModerationMatch(
      { message: "", url: "https://blocked.example/path" },
      rules,
    )).toEqual({ type: "domain", value: "blocked.example" });
    expect(findSmartModerationMatch(
      { message: "", url: "https://notblocked.example/image.png" },
      rules,
    )).toBeNull();
  });

  it("validates rule lists and normalizes values", () => {
    expect(smartModerationRulesSchema.parse({
      blockedTerms: [" Spoiler "],
      blockedDomains: ["Blocked.Example"],
    })).toEqual({
      blockedTerms: ["spoiler"],
      blockedDomains: ["blocked.example"],
    });
    expect(smartModerationRulesSchema.safeParse({
      blockedTerms: ["x".repeat(65)],
      blockedDomains: ["https://bad.example/path"],
    }).success).toBe(false);
    expect(smartModerationRulesSchema.safeParse({
      blockedTerms: Array.from({ length: 51 }, (_, i) => "term" + i),
      blockedDomains: [],
    }).success).toBe(false);
  });
});

describe("channel blocklist", () => {
  it("normalizes terms and hostnames and accepts HTTPS URL blocks", () => {
    expect(createBlockedItemSchema.parse({ type: "term", value: " Spoiler " })).toEqual({
      type: "term",
      value: "spoiler",
    });
    expect(createBlockedItemSchema.parse({ type: "domain", value: "Blocked.Example." })).toEqual({
      type: "domain",
      value: "blocked.example",
    });
    expect(createBlockedItemSchema.parse({ type: "url", value: "https://example.com/post/1" })).toEqual({
      type: "url",
      value: "https://example.com/post/1",
    });
  });

  it("rejects invalid domains, unsafe URLs, and long terms", () => {
    expect(createBlockedItemSchema.safeParse({ type: "domain", value: "https://bad.example/path" }).success).toBe(false);
    expect(createBlockedItemSchema.safeParse({ type: "domain", value: "bad.example:443" }).success).toBe(false);
    expect(createBlockedItemSchema.safeParse({ type: "url", value: "http://example.com/a" }).success).toBe(false);
    expect(createBlockedItemSchema.safeParse({ type: "url", value: "https://user:pass@example.com/a" }).success).toBe(false);
    expect(createBlockedItemSchema.safeParse({ type: "term", value: "x".repeat(129) }).success).toBe(false);
  });

  it("matches blocklist terms, domains, and exact URLs", () => {
    const items = [
      { type: "term" as const, value: "spam phrase" },
      { type: "domain" as const, value: "blocked.example" },
      { type: "url" as const, value: "https://example.com/blocked.png" },
    ];

    expect(findBlockedItemMatch({ message: "This is a SPAM PHRASE." }, items))
      .toEqual({ type: "term", value: "spam phrase" });
    expect(findBlockedItemMatch({ message: "", url: "https://cdn.blocked.example/image.png" }, items))
      .toEqual({ type: "domain", value: "blocked.example" });
    expect(findBlockedItemMatch({ message: "", url: "https://example.com/blocked.png" }, items))
      .toEqual({ type: "url", value: "https://example.com/blocked.png" });
    expect(findBlockedItemMatch({ message: "clean", url: "https://example.com/other.png" }, items))
      .toBeNull();
  });
});

describe("updateChannelSettingsSchema", () => {
  it("accepts valid moderation and submission settings", () => {
    expect(updateChannelSettingsSchema.safeParse({
      moderationMode: "manual",
      allowText: false,
      allowTemporaryUploads: true,
      blockedTerms: ["spoiler"],
      blockedDomains: ["blocked.example"],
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
