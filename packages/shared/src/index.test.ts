import { describe, expect, it } from "vitest";
import {
  createChannelSchema,
  createSubmissionSchema,
  moderationModeSchema,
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

  it("includes terminal submission states", () => {
    expect(submissionStatusSchema.options).toContain("completed");
    expect(submissionStatusSchema.options).toContain("purged");
  });
});
