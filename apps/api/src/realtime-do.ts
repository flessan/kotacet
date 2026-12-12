import type { RealtimeEvent, RealtimeEventType } from "./realtime";

type DurableObjectStateLike = {
  acceptWebSocket(socket: WebSocket): void;
  getWebSockets(): WebSocket[];
};
type WebSocketPairLike = { 0: WebSocket; 1: WebSocket };
const allowedEventTypes = new Set<RealtimeEventType>(["queue.updated", "settings.updated"]);

function isRealtimeEvent(value: unknown): value is RealtimeEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<RealtimeEvent>;
  return typeof event.channelSlug === "string" &&
    /^[a-z0-9][a-z0-9-]{2,39}$/.test(event.channelSlug) &&
    typeof event.emittedAt === "string" &&
    allowedEventTypes.has(event.type as RealtimeEventType);
}

export class ChannelRealtimeObject {
  constructor(private readonly ctx: DurableObjectStateLike, _environment: unknown) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/publish") {
      const event: unknown = await request.json().catch(() => null);
      if (!isRealtimeEvent(event)) return Response.json({ error: "Invalid realtime event." }, { status: 400 });
      const message = JSON.stringify(event);
      for (const socket of this.ctx.getWebSockets()) {
        if (socket.readyState !== 1) continue;
        try { socket.send(message); }
        catch (error) { console.error("Kotacet Durable Object socket send failed:", error); }
      }
      return new Response(null, { status: 204 });
    }

    if (request.method === "GET" && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const Pair = (globalThis as unknown as { WebSocketPair: new () => WebSocketPairLike }).WebSocketPair;
      const pair = new Pair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ type: "connected" }));
      return new Response(null, {
        status: 101,
        webSocket: client,
      } as ResponseInit & { webSocket: WebSocket });
    }
    return new Response("Expected a WebSocket upgrade or internal publish request.", { status: 426 });
  }

  webSocketMessage(socket: WebSocket) {
    socket.close(1008, "Read-only realtime channel");
  }

  webSocketClose(socket: WebSocket, code: number, reason: string) {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) socket.close(code, reason);
    else socket.close();
  }

  webSocketError(socket: WebSocket) {
    try { socket.close(1011, "Realtime socket error"); } catch { /* already disconnected */ }
  }
}
