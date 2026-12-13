import { afterEach, describe, expect, it, vi } from "vitest";
import { isEmailDeliveryConfigured, sendAuthEmail } from "./email";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("authentication email delivery", () => {
  it("requires both the API key and sender address", () => {
    expect(isEmailDeliveryConfigured({})).toBe(false);
    expect(isEmailDeliveryConfigured({ RESEND_API_KEY: "re_test" })).toBe(false);
    expect(isEmailDeliveryConfigured({ EMAIL_FROM: "Kotacet <mail@example.com>" })).toBe(false);
    expect(isEmailDeliveryConfigured({
      RESEND_API_KEY: "re_test",
      EMAIL_FROM: "Kotacet <mail@example.com>",
    })).toBe(true);
  });

  it("sends a verification email through Resend without exposing the API key", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "email_123" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await sendAuthEmail({
      RESEND_API_KEY: "re_test_secret",
      EMAIL_FROM: "Kotacet <mail@example.com>",
    }, {
      kind: "verification",
      to: "viewer@example.com",
      url: "https://kotacet.example/api/auth/verify-email?token=sample",
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.method).toBe("POST");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer re_test_secret");
    const payload = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(payload).toMatchObject({
      from: "Kotacet <mail@example.com>",
      to: ["viewer@example.com"],
      subject: "Verify your Kotacet email",
    });
    expect(String(payload.html)).toContain("Verify email");
  });

  it("sends reset links and safely escapes them in HTML", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendAuthEmail({
      RESEND_API_KEY: "re_test_secret",
      EMAIL_FROM: "Kotacet <mail@example.com>",
    }, {
      kind: "password-reset",
      to: "owner@example.com",
      url: "https://kotacet.example/reset-password?token=abc&next=<script>",
    });

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const payload = JSON.parse(String(options.body)) as Record<string, unknown>;
    expect(payload.subject).toBe("Reset your Kotacet password");
    expect(String(payload.html)).toContain("&amp;next=&lt;script&gt;");
  });

  it("reports provider failures without including credentials", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unauthorized", { status: 401 })));

    await expect(sendAuthEmail({
      RESEND_API_KEY: "re_test_secret",
      EMAIL_FROM: "Kotacet <mail@example.com>",
    }, {
      kind: "verification",
      to: "owner@example.com",
      url: "https://kotacet.example/verify",
    })).rejects.toThrow("HTTP 401");
  });
});
