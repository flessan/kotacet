import { describe, expect, it, vi } from "vitest";
import { ChannelRealtimeObject } from "./realtime-do";

describe("Cloudflare realtime Durable Object", () => {
  it("broadcasts valid internal events", async () => {
    const socket = { readyState: 1, send: vi.fn() } as unknown as WebSocket;
    const object = new ChannelRealtimeObject({ acceptWebSocket: vi.fn(), getWebSockets: () => [socket] }, {});
    const event = { type: "queue.updated", channelSlug: "my-channel", emittedAt: new Date().toISOString() };
    const response = await object.fetch(new Request("https://realtime.internal/publish", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event),
    }));
    expect(response.status).toBe(204);
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify(event));
  });

  it("rejects events outside the notification contract", async () => {
    const object = new ChannelRealtimeObject({ acceptWebSocket: vi.fn(), getWebSockets: () => [] }, {});
    const response = await object.fetch(new Request("https://realtime.internal/publish", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "submission.payload", channelSlug: "my-channel", emittedAt: new Date().toISOString(), message: "private" }),
    }));
    expect(response.status).toBe(400);
  });
});
