import { serve } from "@hono/node-server";
import { app } from "./app";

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

serve(
  {
    fetch: (request) => app.fetch(request, runtimeBindings),
    port,
  },
  (info) => {
    console.log("Kotacet API listening on http://localhost:" + info.port);
  },
);
