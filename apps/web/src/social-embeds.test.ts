import { describe, expect, it } from "vitest";
import { getSocialEmbedUrl, isSupportedScriptEmbed } from "./social-embeds";

describe("social embed URL construction", () => {
  it("uses the official TikTok player for valid post IDs", () => {
    expect(getSocialEmbedUrl(
      "tiktok",
      "https://www.tiktok.com/@creator/video/6718335390845095173",
      "stream.example",
    )).toBe("https://www.tiktok.com/player/v1/6718335390845095173?autoplay=1&controls=1&description=1&music_info=1");
  });

  it("keeps YouTube and Twitch IDs constrained", () => {
    expect(getSocialEmbedUrl("youtube", "https://youtu.be/dQw4w9WgXcQ", "stream.example"))
      .toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
    expect(getSocialEmbedUrl("twitch", "https://clips.twitch.tv/ExampleClip", "stream.example"))
      .toContain("parent=stream.example");
    expect(getSocialEmbedUrl("youtube", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", "stream.example"))
      .toBeNull();
  });

  it("accepts only Instagram posts and X status URLs for official script embeds", () => {
    expect(isSupportedScriptEmbed("instagram", "https://www.instagram.com/reel/ABC_123/")).toBe(true);
    expect(isSupportedScriptEmbed("x", "https://x.com/user/status/123456789")).toBe(true);
    expect(isSupportedScriptEmbed("x", "https://twitter.com/i/web/status/123456789")).toBe(true);
    expect(isSupportedScriptEmbed("instagram", "https://instagram.com/accounts/login/")).toBe(false);
    expect(isSupportedScriptEmbed("x", "https://x.com/user/media")).toBe(false);
    expect(isSupportedScriptEmbed("x", "https://x.com.evil.example/user/status/123")).toBe(false);
  });
});
