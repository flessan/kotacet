export type SocialProvider = "youtube" | "tiktok" | "instagram" | "x" | "twitch";

function isHost(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith("." + domain);
}

export function getSocialEmbedUrl(
  provider: string | null,
  source: string | null,
  currentHost: string,
): string | null {
  if (!provider || !source) return null;

  try {
    const url = new URL(source);
    const hostname = url.hostname.toLowerCase();

    if (
      provider === "youtube" &&
      (hostname === "youtube.com" || isHost(hostname, "youtube.com") || hostname === "youtu.be")
    ) {
      const parts = url.pathname.split("/").filter(Boolean);
      const id = hostname === "youtu.be"
        ? parts[0]
        : url.searchParams.get("v") ||
          (["shorts", "embed", "live"].includes(parts[0] || "") ? parts[1] : undefined);
      return id && /^[A-Za-z0-9_-]{11}$/.test(id)
        ? "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1"
        : null;
    }

    if (provider === "tiktok" && isHost(hostname, "tiktok.com")) {
      const match = url.pathname.match(/^\/@[\w.-]+\/(?:video|photo)\/(\d+)\/?$/);
      if (!match) return null;
      return "https://www.tiktok.com/player/v1/" + match[1] + "?autoplay=1&controls=1&description=1&music_info=1";
    }

    if (provider === "twitch") {
      const parent = currentHost || "localhost";
      if (hostname === "clips.twitch.tv") {
        const clip = url.pathname.split("/").filter(Boolean)[0];
        return clip && /^[A-Za-z0-9_-]{3,100}$/.test(clip)
          ? "https://clips.twitch.tv/embed?clip=" + encodeURIComponent(clip) + "&parent=" + encodeURIComponent(parent)
          : null;
      }

      if (hostname === "twitch.tv" || hostname === "www.twitch.tv") {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts[0] === "videos" && parts[1] && /^\d+$/.test(parts[1])) {
          return "https://player.twitch.tv/?video=" + parts[1] + "&parent=" + encodeURIComponent(parent);
        }
        if (parts[0] && /^[A-Za-z0-9_]{1,25}$/.test(parts[0])) {
          return "https://player.twitch.tv/?channel=" + encodeURIComponent(parts[0]) + "&parent=" + encodeURIComponent(parent);
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function isSupportedScriptEmbed(
  provider: string | null,
  source: string | null,
): provider is "instagram" | "x" {
  if (!provider || !source || (provider !== "instagram" && provider !== "x")) return false;

  try {
    const url = new URL(source);
    const hostname = url.hostname.toLowerCase();

    if (provider === "instagram") {
      if (!isHost(hostname, "instagram.com")) return false;
      return /^\/(?:p|reel|tv)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    }

    if (!isHost(hostname, "x.com") && !isHost(hostname, "twitter.com")) return false;
    return /\/(?:status|statuses)\/\d+\/?$/.test(url.pathname) ||
      /^\/i\/web\/status\/\d+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}
