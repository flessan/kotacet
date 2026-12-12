import { Hono } from "hono";

type AppBindings = {
  Bindings: {
    APP_ENV?: string;
  };
};

export const app = new Hono<AppBindings>();

app.get("/api/health", (context) => {
  return context.json({
    status: "ok",
    service: "kotacet-api",
    environment: context.env?.APP_ENV ?? "development",
  });
});

app.notFound((context) => {
  return context.json({ error: "Not found" }, 404);
});
