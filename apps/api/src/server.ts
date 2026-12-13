import { serve } from "@hono/node-server";
import { WebSocket, WebSocketServer } from "ws";
import { eq } from "drizzle-orm";
import { channels } from "@kotacet/database/schema";
import { app } from "./app";
import { createDb } from "./db";
import { subscribeNodeChannel } from "./realtime";

const port = Number(process.env.PORT ?? 8787);
const runtimeBindings = {
  DATABASE_URL: process.env.DATABASE_URL,
  DATABASE_DRIVER: process.env.DATABASE_DRIVER ?? "node-postgres",
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  WEB_ORIGIN: process.env.WEB_ORIGIN,
  TRUSTED_ORIGINS: process.env.TRUSTED_ORIGINS,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
  APP_ENV: process.env.APP_ENV ?? "development",
};

const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const server = serve(
  {
    fetch: (request) => app.fetch(request, runtimeBindings),
    port,
  },
  (info) => {
    console.log("Kotacet API listening on http://localhost:" + info.port);
  },
);

server.on("upgrade", (request, socket, head) => {
  void (async () => {
    let url: URL;
    try {
      url = new URL(request.url ?? "/", "http://" + (request.headers.host ?? "localhost"));
    } catch {
      socket.destroy();
      return;
    }

    const match = url.pathname.match(/^\/api\/realtime\/([a-z0-9][a-z0-9-]{2,39})\/?$/);
    if (!match) {
      socket.destroy();
      return;
    }

    const origin = request.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host.toLowerCase() !== String(request.headers.host ?? "").toLowerCase()) {
          socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
      } catch {
        socket.destroy();
        return;
      }
    }

    try {
      if (!runtimeBindings.DATABASE_URL) {
        socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      const driver = runtimeBindings.DATABASE_DRIVER === "neon-http" ? "neon-http" : "node-postgres";
      const db = await createDb(runtimeBindings.DATABASE_URL, driver);
      const slug = match[1];
      const [channel] = await db
        .select({ id: channels.id })
        .from(channels)
        .where(eq(channels.slug, slug))
        .limit(1);

      if (!channel) {
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      webSocketServer.handleUpgrade(request, socket, head, (client) => {
        const unsubscribe = subscribeNodeChannel(slug, (event) => {
          if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event));
        });
        client.send(JSON.stringify({ type: "connected" }));
        client.on("message", () => client.close(1008, "Read-only realtime channel"));
        client.on("close", unsubscribe);
        client.on("error", (error) => {
          console.error("Kotacet WebSocket client error:", error);
          unsubscribe();
        });
      });
    } catch (error) {
      console.error("Kotacet WebSocket upgrade failed:", error);
      if (!socket.destroyed) {
        socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        socket.destroy();
      }
    }
  })();
});
