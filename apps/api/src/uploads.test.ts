import { describe, expect, it } from "vitest";
import {
  inspectTemporaryUpload,
  MAX_TEMP_UPLOAD_BYTES,
  parseUguuUploadResponse,
  TEMP_UPLOAD_EXPIRY_HOURS,
} from "./uploads";

describe("temporary upload validation", () => {
  it("accepts supported images and videos with a safe filename", () => {
    expect(inspectTemporaryUpload({
      name: "../../my stream!.PNG",
      size: 1024,
      type: "image/png",
      slice: () => new Blob(),
    })).toMatchObject({
      ok: true,
      mediaType: "image",
      filename: "my_stream.png",
      mimeType: "image/png",
    });

    expect(inspectTemporaryUpload({
      name: "clip.webm",
      size: 2048,
      type: "video/webm",
      slice: () => new Blob(),
    })).toMatchObject({ ok: true, mediaType: "video" });
  });

  it("rejects empty, oversized, active, and mismatched files", () => {
    expect(inspectTemporaryUpload({
      name: "empty.png", size: 0, type: "image/png", slice: () => new Blob(),
    })).toMatchObject({ ok: false, status: 400 });
    expect(inspectTemporaryUpload({
      name: "large.mp4", size: MAX_TEMP_UPLOAD_BYTES + 1, type: "video/mp4", slice: () => new Blob(),
    })).toMatchObject({ ok: false, status: 413 });
    expect(inspectTemporaryUpload({
      name: "payload.svg", size: 100, type: "image/svg+xml", slice: () => new Blob(),
    })).toMatchObject({ ok: false, status: 415 });
    expect(inspectTemporaryUpload({
      name: "fake.jpg", size: 100, type: "text/html", slice: () => new Blob(),
    })).toMatchObject({ ok: false, status: 415 });
  });
});

describe("Uguu response validation", () => {
  it("reads the first JSON file result and records the provider expiry", () => {
    expect(parseUguuUploadResponse({
      files: [{ url: "https://a.uguu.se/kotacet.png" }],
    })).toBe("https://a.uguu.se/kotacet.png");
    expect(TEMP_UPLOAD_EXPIRY_HOURS).toBe(3);
  });

  it("rejects untrusted hosts and insecure URLs", () => {
    expect(parseUguuUploadResponse({ files: [{ url: "https://evil.example/image.png" }] })).toBeNull();
    expect(parseUguuUploadResponse({ files: [{ url: "http://a.uguu.se/image.png" }] })).toBeNull();
    expect(parseUguuUploadResponse({ files: [{ url: "https://uguu.se.evil.example/file.png" }] })).toBeNull();
    expect(parseUguuUploadResponse({ files: [{ url: "javascript:alert(1)" }] })).toBeNull();
  });
});
