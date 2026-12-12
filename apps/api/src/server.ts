import { serve } from "@hono/node-server";
import { WebSocket, WebSocketServer } from "ws";
import { app } from "./app";
import { subscribeNodeChannel } from "./realtime";

const port = Number(process.env.PORT ?? 8787);
const runtimeBindings = {
  DATABASE_URL: process.env.DATABASE_URL,
  DATABASE_DRIVER: process.env.DATABASE_DRIVER ?? "node-postgres",
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  WEB_ORIGIN: process.env.WEB_ORIGIN,
  TRUSTED_ORIGINS: process.env.TRUSTED_ORIGINS,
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
        socket.destroy();
        return;
      }
    } catch {
      socket.destroy();
      return;
    }
  }

  const slug = match[1];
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
});
