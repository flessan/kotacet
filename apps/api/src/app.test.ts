import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "./app";
import { cleanupExpiredData } from "./cleanup";
import { closeDbPools } from "./db";
import { subscribeNodeChannel } from "./realtime";

const databaseUrl = process.env.DATABASE_URL;
const enabled = Boolean(databaseUrl);
const origin = "http://localhost:5173";
const nonce = randomUUID().replace(/-/g, "").slice(0, 10);

function getCookieHeader(headers: Headers) {
  const responseHeaders = headers as Headers & { getSetCookie?: () => string[] };
  const cookies = responseHeaders.getSetCookie
    ? responseHeaders.getSetCookie()
    : [headers.get("set-cookie") ?? ""];
  return cookies
    .map((value) => value.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

async function signUpAndGetCookie(account = "owner") {
  const response = await app.request("http://localhost:8787/api/auth/sign-up/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin,
    },
    body: JSON.stringify({
      name: "Kotacet CI " + account,
      email: "ci-" + account + "-" + nonce + "@example.test",
      password: "kotacet-ci-password",
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("Better Auth signup failed (" + response.status + "): " + JSON.stringify(body));
  }

  const cookie = getCookieHeader(response.headers);
  if (!cookie) throw new Error("Better Auth signup did not return a session cookie.");
  return cookie;
}

describe.skipIf(!enabled)("PostgreSQL API integration", () => {
  let cookie = "";
  let channelSlug = "";
  let channelId = "";

  beforeAll(async () => {
    cookie = await signUpAndGetCookie();
    channelSlug = "ci-" + nonce;
  });

  afterAll(async () => {
    await closeDbPools();
  });

  it("creates a channel and exposes only public settings", async () => {
    const response = await app.request("http://localhost:8787/api/channels", {
      method: "POST",
      headers: {
        cookie,
        "content-type": "application/json",
        origin,
      },
      body: JSON.stringify({
        slug: channelSlug,
        displayName: "Kotacet CI Channel",
      }),
    });

    expect(response.status).toBe(201);
    const payload = await response.json() as {
      channel: { id: string; slug: string; displayName: string };
      role: string;
    };
    expect(payload.role).toBe("owner");
    expect(payload.channel.slug).toBe(channelSlug);
    channelId = payload.channel.id;

    const publicResponse = await app.request("http://localhost:8787/api/channels/" + channelSlug);
    expect(publicResponse.status).toBe(200);
    const publicPayload = await publicResponse.json() as { channel: Record<string, unknown> };
    expect(publicPayload.channel).toMatchObject({
      slug: channelSlug,
      displayName: "Kotacet CI Channel",
      allowText: true,
      allowTemporaryUploads: false,
    });
    expect(publicPayload.channel).not.toHaveProperty("moderationMode");
  });


  it("uploads files to temporary storage only when the channel owner enables it", async () => {
    const disabledForm = new FormData();
    disabledForm.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "ci-upload.png");
    const disabledResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/uploads",
      {
        method: "POST",
        headers: { "x-real-ip": "198.51.100.70" },
        body: disabledForm,
      },
    );
    expect(disabledResponse.status).toBe(403);

    const settingsResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ allowTemporaryUploads: true }),
      },
    );
    expect(settingsResponse.status).toBe(200);
    expect((await settingsResponse.json() as { settings: { allowTemporaryUploads: boolean } }).settings.allowTemporaryUploads).toBe(true);

    let providerCalls = 0;
    const providerFetch: typeof fetch = async (input, init) => {
      providerCalls += 1;
      expect(String(input)).toBe("https://uguu.se/upload");
      expect(init?.method).toBe("POST");
      expect((init?.body as FormData).get("files[]")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({
        files: [{ url: "https://a.uguu.se/kotacet-ci-upload.png" }],
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    vi.stubGlobal("fetch", providerFetch);
    try {
      const uploadForm = new FormData();
      uploadForm.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "ci-upload.png");
      const response = await app.request(
        "http://localhost:8787/api/channels/" + channelSlug + "/uploads",
        {
          method: "POST",
          headers: { "x-real-ip": "198.51.100.71" },
          body: uploadForm,
        },
      );
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        url: "https://a.uguu.se/kotacet-ci-upload.png",
        provider: "uguu",
        mediaType: "image",
        expiresInHours: 3,
      });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(providerCalls).toBe(1);
  });

  it("requires channel membership to view the moderation queue", async () => {
    const response = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
    );
    expect(response.status).toBe(401);
  });

  it("accepts anonymous submissions and completes the queue lifecycle", async () => {
    const realtimeEvents: string[] = [];
    const unsubscribe = subscribeNodeChannel(channelSlug, (event) => realtimeEvents.push(event.type));
    const submitResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.41",
        },
        body: JSON.stringify({ viewerName: "viewer", message: "Hello from CI" }),
      },
    );

    expect(submitResponse.status).toBe(201);
    const created = await submitResponse.json() as {
      submission: { id: string; status: string };
    };
    expect(created.submission.status).toBe("queued");
    expect(realtimeEvents).toContain("queue.updated");
    unsubscribe();

    const queueResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      { headers: { cookie } },
    );
    expect(queueResponse.status).toBe(200);
    const queue = await queueResponse.json() as {
      items: Array<{ id: string; viewerName: string; message: string; status: string }>;
    };
    expect(queue.items).toContainEqual(expect.objectContaining({
      id: created.submission.id,
      viewerName: "viewer",
      message: "Hello from CI",
      status: "queued",
    }));

    const startResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions/" + created.submission.id,
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      },
    );
    expect(startResponse.status).toBe(200);
    expect((await startResponse.json() as { submission: { status: string } }).submission.status).toBe("playing");

    const nowPlayingResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/now-playing",
    );
    expect(nowPlayingResponse.status).toBe(200);
    expect((await nowPlayingResponse.json() as { item: { id: string } | null }).item?.id).toBe(created.submission.id);


    const completeResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions/" + created.submission.id,
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "complete" }),
      },
    );
    expect(completeResponse.status).toBe(200);
    const completed = await completeResponse.json() as {
      submission: { status: string; purgeAt: string | null };
    };
    expect(completed.submission.status).toBe("completed");
    expect(completed.submission.purgeAt).toBeTruthy();

    const emptyPlayback = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/now-playing",
    );
    expect((await emptyPlayback.json() as { item: unknown }).item).toBeNull();

    const cleanup = await cleanupExpiredData(
      databaseUrl as string,
      "node-postgres",
      new Date(Date.now() + 25 * 60 * 60 * 1000),
    );
    expect(cleanup.deletedSubmissions).toContain(created.submission.id);
  });


  it("applies smart moderation rules and queues clean submissions automatically", async () => {
    const settingsResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          moderationMode: "smart",
          blockedTerms: ["spoiler"],
          blockedDomains: ["blocked.example"],
        }),
      },
    );
    expect(settingsResponse.status).toBe(200);

    const send = (ip: string, payload: { viewerName: string; message: string; url?: string }) =>
      app.request(
        "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": ip },
          body: JSON.stringify(payload),
        },
      );

    const termResponse = await send("198.51.100.31", {
      viewerName: "term-viewer",
      message: "A SPOILER is ahead",
    });
    expect(termResponse.status).toBe(201);
    const termPayload = await termResponse.json() as { submission: Record<string, unknown> };
    expect(termPayload.submission.status).toBe("pending_review");
    expect(termPayload.submission).not.toHaveProperty("moderationReason");

    const domainResponse = await send("198.51.100.32", {
      viewerName: "domain-viewer",
      message: "Look at this image",
      url: "https://cdn.blocked.example/image.jpg",
    });
    expect(domainResponse.status).toBe(201);
    const domainPayload = await domainResponse.json() as { submission: Record<string, unknown> };
    expect(domainPayload.submission.status).toBe("pending_review");
    expect(domainPayload.submission).not.toHaveProperty("moderationReason");

    const cleanResponse = await send("198.51.100.33", {
      viewerName: "clean-viewer",
      message: "Hello, this is a clean message",
    });
    expect(cleanResponse.status).toBe(201);
    const cleanPayload = await cleanResponse.json() as { submission: Record<string, unknown> };
    expect(cleanPayload.submission.status).toBe("queued");
    expect(cleanPayload.submission).not.toHaveProperty("moderationReason");

    const queueResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      { headers: { cookie } },
    );
    const queue = await queueResponse.json() as {
      items: Array<{ viewerName: string; status: string; moderationReason: string | null }>;
    };
    expect(queue.items).toContainEqual(expect.objectContaining({
      viewerName: "term-viewer",
      status: "pending_review",
      moderationReason: "Smart moderation matched a blocked term: spoiler",
    }));
    expect(queue.items).toContainEqual(expect.objectContaining({
      viewerName: "domain-viewer",
      status: "pending_review",
      moderationReason: "Smart moderation matched a blocked domain: blocked.example",
    }));
  });


  it("enforces owner-managed blocklist rules in auto mode", async () => {
    const modeResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ moderationMode: "auto" }),
      },
    );
    expect(modeResponse.status).toBe(200);

    const createBlock = (type: "term" | "domain" | "url", value: string) =>
      app.request(
        "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items",
        {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ type, value }),
        },
      );

    const termResponse = await createBlock("term", "spam phrase");
    expect(termResponse.status).toBe(201);
    const termItem = await termResponse.json() as { item: { id: string; value: string } };
    expect(termItem.item.value).toBe("spam phrase");

    expect((await createBlock("term", "spam phrase")).status).toBe(409);
    expect((await createBlock("domain", "https://bad.example/path")).status).toBe(400);

    const domainResponse = await createBlock("domain", "blocked.example");
    expect(domainResponse.status).toBe(201);
    const domainItem = await domainResponse.json() as { item: { id: string; value: string } };

    const exactUrl = "https://example.com/blocked.png";
    const urlResponse = await createBlock("url", exactUrl);
    expect(urlResponse.status).toBe(201);
    const urlItem = await urlResponse.json() as { item: { id: string; value: string } };

    const moderatorCookie = await signUpAndGetCookie("blocklist-moderator");
    const inviteResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations",
      { method: "POST", headers: { cookie, origin } },
    );
    const invite = await inviteResponse.json() as { invitationUrl: string };
    const token = new URL(invite.invitationUrl).searchParams.get("invite");
    const acceptResponse = await app.request(
      "http://localhost:8787/api/invitations/accept",
      {
        method: "POST",
        headers: { cookie: moderatorCookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ token }),
      },
    );
    expect(acceptResponse.status).toBe(200);

    const readResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items",
      { headers: { cookie: moderatorCookie } },
    );
    expect(readResponse.status).toBe(200);
    expect((await readResponse.json() as { items: unknown[] }).items).toHaveLength(3);

    const forbiddenCreate = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items",
      {
        method: "POST",
        headers: { cookie: moderatorCookie, "content-type": "application/json" },
        body: JSON.stringify({ type: "term", value: "not allowed" }),
      },
    );
    expect(forbiddenCreate.status).toBe(403);

    const forbiddenDelete = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items/" + termItem.item.id,
      { method: "DELETE", headers: { cookie: moderatorCookie } },
    );
    expect(forbiddenDelete.status).toBe(403);

    const send = (ip: string, payload: { viewerName: string; message: string; url?: string }) =>
      app.request(
        "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": ip },
          body: JSON.stringify(payload),
        },
      );

    const termSubmission = await send("198.51.100.61", {
      viewerName: "blocked-term",
      message: "A SPAM PHRASE is here",
    });
    const termPayload = await termSubmission.json() as { submission: Record<string, unknown> };
    expect(termSubmission.status).toBe(201);
    expect(termPayload.submission.status).toBe("pending_review");
    expect(termPayload.submission).not.toHaveProperty("moderationReason");

    const domainSubmission = await send("198.51.100.62", {
      viewerName: "blocked-domain",
      message: "This link is blocked",
      url: "https://cdn.blocked.example/image.png",
    });
    expect(domainSubmission.status).toBe(201);
    expect((await domainSubmission.json()).submission.status).toBe("pending_review");

    const urlSubmission = await send("198.51.100.63", {
      viewerName: "blocked-url",
      message: "This exact URL is blocked",
      url: exactUrl,
    });
    expect(urlSubmission.status).toBe(201);
    expect((await urlSubmission.json()).submission.status).toBe("pending_review");

    const cleanSubmission = await send("198.51.100.64", {
      viewerName: "clean-item",
      message: "This should auto queue",
    });
    expect(cleanSubmission.status).toBe(201);
    expect((await cleanSubmission.json()).submission.status).toBe("queued");

    const removeResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items/" + termItem.item.id,
      { method: "DELETE", headers: { cookie } },
    );
    expect(removeResponse.status).toBe(200);

    const allowedAgain = await send("198.51.100.65", {
      viewerName: "unblocked-term",
      message: "A spam phrase is allowed now",
    });
    expect(allowedAgain.status).toBe(201);
    expect((await allowedAgain.json()).submission.status).toBe("queued");

    const auditResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/audit",
      { headers: { cookie } },
    );
    const audit = await auditResponse.json() as { events: Array<{ action: string }> };
    expect(audit.events.map((event) => event.action)).toContain("blocked_item.created");
    expect(audit.events.map((event) => event.action)).toContain("blocked_item.deleted");

    const remaining = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/blocked-items",
      { headers: { cookie } },
    );
    expect((await remaining.json() as { items: unknown[] }).items).toHaveLength(2);
    expect(domainItem.item.value).toBe("blocked.example");
    expect(urlItem.item.value).toBe(exactUrl);
  });

  it("routes manual submissions through review and records moderator actions", async () => {
    const settingsResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ moderationMode: "manual" }),
      },
    );
    expect(settingsResponse.status).toBe(200);
    expect((await settingsResponse.json() as { settings: { moderationMode: string } }).settings.moderationMode).toBe("manual");

    const submitResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.42",
        },
        body: JSON.stringify({ viewerName: "manual-viewer", message: "Review this first" }),
      },
    );
    expect(submitResponse.status).toBe(201);
    const created = await submitResponse.json() as {
      submission: { id: string; status: string };
    };
    expect(created.submission.status).toBe("pending_review");

    const approveResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions/" + created.submission.id,
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      },
    );
    expect(approveResponse.status).toBe(200);
    expect((await approveResponse.json() as { submission: { status: string } }).submission.status).toBe("queued");

    const rejectResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions/" + created.submission.id,
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "reject" }),
      },
    );
    expect(rejectResponse.status).toBe(200);
    const rejected = await rejectResponse.json() as {
      submission: { status: string; purgeAt: string | null };
    };
    expect(rejected.submission.status).toBe("rejected");
    expect(rejected.submission.purgeAt).toBeTruthy();
  });



  it("lets owners revoke unused invitations and exposes an audit trail to channel members", async () => {
    const firstInvitationResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations",
      { method: "POST", headers: { cookie, origin } },
    );
    expect(firstInvitationResponse.status).toBe(201);
    const firstInvitation = await firstInvitationResponse.json() as { invitationUrl: string };
    const token = new URL(firstInvitation.invitationUrl).searchParams.get("invite");

    const moderatorCookie = await signUpAndGetCookie("audit-moderator");
    const acceptResponse = await app.request(
      "http://localhost:8787/api/invitations/accept",
      {
        method: "POST",
        headers: { cookie: moderatorCookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ token }),
      },
    );
    expect(acceptResponse.status).toBe(200);

    const secondInvitationResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations",
      { method: "POST", headers: { cookie, origin } },
    );
    expect(secondInvitationResponse.status).toBe(201);

    const membersResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/members",
      { headers: { cookie } },
    );
    expect(membersResponse.status).toBe(200);
    const members = await membersResponse.json() as {
      pendingInvitations: Array<{ id: string; expiresAt: string }>;
    };
    expect(members.pendingInvitations).toHaveLength(1);
    const invitationId = members.pendingInvitations[0].id;

    const forbiddenRevoke = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations/" + invitationId,
      { method: "DELETE", headers: { cookie: moderatorCookie } },
    );
    expect(forbiddenRevoke.status).toBe(403);

    const revokeResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations/" + invitationId,
      { method: "DELETE", headers: { cookie } },
    );
    expect(revokeResponse.status).toBe(200);

    const auditResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/audit",
      { headers: { cookie } },
    );
    expect(auditResponse.status).toBe(200);
    const audit = await auditResponse.json() as {
      events: Array<{ action: string; actorName: string | null }>;
    };
    expect(audit.events.map((event) => event.action)).toContain("invitation.created");
    expect(audit.events.map((event) => event.action)).toContain("invitation.accepted");
    expect(audit.events.map((event) => event.action)).toContain("invitation.revoked");
    expect(audit.events.some((event) => event.actorName === "Kotacet CI owner")).toBe(true);

    const settingsAuditResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ maxQueueLength: 50 }),
      },
    );
    expect(settingsAuditResponse.status).toBe(200);
    const updatedAuditResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/audit",
      { headers: { cookie } },
    );
    const updatedAudit = await updatedAuditResponse.json() as {
      events: Array<{ action: string; details: Record<string, unknown> }>;
    };
    expect(updatedAudit.events[0].action).toBe("settings.updated");
    expect(updatedAudit.events[0].details.fields).toEqual(["maxQueueLength"]);

    const moderatorAudit = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/audit",
      { headers: { cookie: moderatorCookie } },
    );
    expect(moderatorAudit.status).toBe(200);
  });

  it("lets moderators manage the queue but not owner settings", async () => {
    const moderatorCookie = await signUpAndGetCookie("moderator");

    const invitationResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/invitations",
      { method: "POST", headers: { cookie, origin } },
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json() as { invitationUrl: string };
    const token = new URL(invitation.invitationUrl).searchParams.get("invite");
    expect(token).toMatch(/^[a-f0-9]{64}$/i);

    const acceptResponse = await app.request(
      "http://localhost:8787/api/invitations/accept",
      {
        method: "POST",
        headers: {
          cookie: moderatorCookie,
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ token }),
      },
    );
    expect(acceptResponse.status).toBe(200);

    const getSettingsResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      { headers: { cookie: moderatorCookie } },
    );
    expect(getSettingsResponse.status).toBe(200);
    expect((await getSettingsResponse.json() as { canEdit: boolean }).canEdit).toBe(false);

    const patchSettingsResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/settings",
      {
        method: "PATCH",
        headers: { cookie: moderatorCookie, "content-type": "application/json" },
        body: JSON.stringify({ maxQueueLength: 100 }),
      },
    );
    expect(patchSettingsResponse.status).toBe(403);

    const submitResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.52",
        },
        body: JSON.stringify({ viewerName: "moderator-test", message: "Please review me" }),
      },
    );
    expect(submitResponse.status).toBe(201);
    const created = await submitResponse.json() as { submission: { id: string; status: string } };
    expect(created.submission.status).toBe("pending_review");

    const queueResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      { headers: { cookie: moderatorCookie } },
    );
    expect(queueResponse.status).toBe(200);

    const approveResponse = await app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions/" + created.submission.id,
      {
        method: "PATCH",
        headers: { cookie: moderatorCookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      },
    );
    expect(approveResponse.status).toBe(200);
    expect((await approveResponse.json() as { submission: { status: string } }).submission.status).toBe("queued");
  });

  it("limits each visitor to five submissions per minute per channel", async () => {
    const send = () => app.request(
      "http://localhost:8787/api/channels/" + channelSlug + "/submissions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "198.51.100.99",
        },
        body: JSON.stringify({ viewerName: "spammer", message: "Test rate limit" }),
      },
    );

    const responses = [];
    for (let index = 0; index < 6; index += 1) {
      responses.push(await send());
    }

    expect(responses.slice(0, 5).every((response) => response.status === 201)).toBe(true);
    expect(responses[5].status).toBe(429);
  });
});
