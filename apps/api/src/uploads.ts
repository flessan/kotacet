export const MAX_TEMP_UPLOAD_BYTES = 25 * 1024 * 1024;
export const TEMP_UPLOAD_EXPIRY_HOURS = 3;

export type UploadMediaType = "image" | "video";

type UploadFileLike = Pick<File, "name" | "size" | "type" | "slice">;

type FileRule = {
  mediaType: UploadMediaType;
  mimeTypes: string[];
  canonicalMime: string;
};

const fileRules: Record<string, FileRule> = {
  jpg: { mediaType: "image", mimeTypes: ["image/jpeg"], canonicalMime: "image/jpeg" },
  jpeg: { mediaType: "image", mimeTypes: ["image/jpeg"], canonicalMime: "image/jpeg" },
  png: { mediaType: "image", mimeTypes: ["image/png"], canonicalMime: "image/png" },
  gif: { mediaType: "image", mimeTypes: ["image/gif"], canonicalMime: "image/gif" },
  webp: { mediaType: "image", mimeTypes: ["image/webp"], canonicalMime: "image/webp" },
  avif: { mediaType: "image", mimeTypes: ["image/avif"], canonicalMime: "image/avif" },
  mp4: { mediaType: "video", mimeTypes: ["video/mp4"], canonicalMime: "video/mp4" },
  m4v: { mediaType: "video", mimeTypes: ["video/mp4", "video/x-m4v"], canonicalMime: "video/mp4" },
  webm: { mediaType: "video", mimeTypes: ["video/webm"], canonicalMime: "video/webm" },
  ogv: { mediaType: "video", mimeTypes: ["video/ogg"], canonicalMime: "video/ogg" },
  ogg: { mediaType: "video", mimeTypes: ["video/ogg"], canonicalMime: "video/ogg" },
  mov: { mediaType: "video", mimeTypes: ["video/quicktime"], canonicalMime: "video/quicktime" },
};

export type UploadFileInspection =
  | { ok: true; mediaType: UploadMediaType; filename: string; mimeType: string }
  | { ok: false; status: 400 | 413 | 415; error: string };

export function inspectTemporaryUpload(file: UploadFileLike): UploadFileInspection {
  if (file.size <= 0) return { ok: false, status: 400, error: "Choose a non-empty file." };
  if (file.size > MAX_TEMP_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: "Temporary uploads are limited to 25 MiB." };
  }

  const originalName = file.name.split(/[\\/]/).pop() || "upload";
  const extension = originalName.split(".").pop()?.toLowerCase() ?? "";
  const rule = fileRules[extension];
  if (!rule) {
    return {
      ok: false,
      status: 415,
      error: "Only JPG, PNG, GIF, WebP, AVIF, MP4, WebM, OGG, OGV, M4V, and MOV files are supported.",
    };
  }

  const declaredMime = file.type.trim().toLowerCase();
  if (declaredMime && !rule.mimeTypes.includes(declaredMime)) {
    return { ok: false, status: 415, error: "The file type does not match its extension." };
  }

  const stem = originalName
    .replace(/\.[^.]*$/, "")
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 80) || "kotacet-upload";

  return {
    ok: true,
    mediaType: rule.mediaType,
    filename: stem + "." + extension,
    mimeType: rule.canonicalMime,
  };
}

export function parseUguuUploadResponse(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;

  const response = payload as { files?: unknown; url?: unknown };
  const first = Array.isArray(response.files) ? response.files[0] : undefined;
  const candidate = typeof first === "string"
    ? first
    : first && typeof first === "object" && "url" in first
      ? (first as { url?: unknown }).url
      : response.url;

  if (typeof candidate !== "string") return null;

  try {
    const url = new URL(candidate);
    const hostname = url.hostname.toLowerCase();
    const trustedHost = hostname === "uguu.se" || hostname.endsWith(".uguu.se");
    if (
      url.protocol !== "https:" ||
      !trustedHost ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export class UguuUploadError extends Error {
  constructor(message = "The temporary upload provider is unavailable.") {
    super(message);
    this.name = "UguuUploadError";
  }
}

export async function uploadToUguu(
  file: File,
  filename: string,
  mimeType: string,
  fetcher: typeof fetch = fetch,
): Promise<{ url: string; expiresInHours: number }> {
  const form = new FormData();
  form.append("files[]", file.slice(0, file.size, mimeType), filename);

  let response: Response;
  try {
    response = await fetcher("https://uguu.se/upload", {
      method: "POST",
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new UguuUploadError();
  }

  if (!response.ok) throw new UguuUploadError();

  const payload: unknown = await response.json().catch(() => null);
  const url = parseUguuUploadResponse(payload);
  if (!url) throw new UguuUploadError("The temporary upload provider returned an invalid file URL.");

  return { url, expiresInHours: TEMP_UPLOAD_EXPIRY_HOURS };
}
