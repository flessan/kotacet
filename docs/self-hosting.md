# Self-hosting with Docker Compose

This setup runs Kotacet on one machine with Docker Compose, Caddy, Node.js, and PostgreSQL. It does not require a Cloudflare or Neon account.

## Requirements

- Docker Engine with the Compose plugin.
- A machine with enough disk space for the PostgreSQL volume and container images.
- A domain and HTTPS reverse proxy if the instance will be exposed to the public internet.

## 1. Configure secrets

From the repository root:

```sh
cp .env.docker.example .env.docker
openssl rand -hex 32
```

Generate two different random values. Put one in `POSTGRES_PASSWORD` and the other in `BETTER_AUTH_SECRET` inside `.env.docker`. Keep the PostgreSQL password hexadecimal (the suggested command does this) so it can safely be used in the Compose connection URL. Do not commit `.env.docker`.

For a local instance, the default origin is `http://localhost:8080`. For a public deployment, set `BETTER_AUTH_URL`, `WEB_ORIGIN`, and `TRUSTED_ORIGINS` to the public HTTPS origin that will serve both the web app and `/api`. Configure your external reverse proxy or DNS to forward traffic to the Compose web port.

### Optional: enable authentication emails

Kotacet can send verification and password-reset emails through [Resend](https://resend.com). Verify a sender domain with Resend, create an API key, then add both values to `.env.docker`:

```env
RESEND_API_KEY=re_your_secret_key
EMAIL_FROM=Kotacet <noreply@example.com>
```

Both values are required. When configured, new accounts must verify their email before signing in, and the sign-in screen offers password reset. When omitted, email-dependent authentication features stay disabled so local development and self-hosting do not require an email provider. Keep the API key private; it is only read by the API container.

## 2. Start Kotacet

```sh
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker ps
```

Open `http://localhost:8080` (or the hostname and port you configured). Caddy serves the Vite build and proxies `/api/*` to the private Hono API container. PostgreSQL is not published to the host network.

The API container waits for PostgreSQL health, applies the committed Drizzle migrations, and then starts the Node.js API. It does not run `db:push` against an existing database.

Check logs:

```sh
docker compose --env-file .env.docker logs -f api web
```

## 3. Upgrade

Back up the database before upgrading. Then update the source checkout and rebuild:

```sh
git pull --ff-only
docker compose --env-file .env.docker up -d --build
```

The API applies any newly committed Drizzle migrations before it starts. Read release notes and migration changes before upgrading a production instance.

## 4. Back up and restore

Create a logical database backup:

```sh
docker compose --env-file .env.docker exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > kotacet-backup.sql
```

Restore into an existing, empty database:

```sh
cat kotacet-backup.sql | docker compose --env-file .env.docker exec -T postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

Store backups somewhere separate from the machine running Kotacet. Test restores periodically; a backup that has never been restored is not a verified recovery plan.

## 5. Schedule retention cleanup

The Node.js image includes the cleanup command. Add this to the host's crontab, replacing the path with the absolute repository path:

```cron
*/15 * * * * cd /opt/kotacet && docker compose --env-file .env.docker exec -T api pnpm cleanup
```

The command removes completed/rejected submissions whose channel retention deadline has passed, expired moderator invitations, and rate-limit buckets older than 24 hours. Deletion from PostgreSQL does not instantly remove old copies from backups or external services.

## 6. Stop and remove

Stop containers but preserve the database volume:

```sh
docker compose --env-file .env.docker down
```

To permanently remove the database volume as well:

```sh
docker compose --env-file .env.docker down -v
```

**Warning:** `down -v` permanently deletes the PostgreSQL data volume. Export a backup first if any data matters.

## Notes

- Caddy sends CSP and browser security headers for the web app and API. It includes HSTS for domains accessed over HTTPS; configure a TLS-terminating reverse proxy or Caddy certificate before exposing the service publicly.
- The Studio Team panel exposes the recent audit trail to channel members. CI launches Chromium against the Compose stack to verify the complete viewer-to-overlay playback lifecycle. The Compose stack is a single-instance deployment. Its Node WebSocket hub is in-memory and does not support horizontal scaling or multiple API replicas.
- Studio and the overlay use WebSocket notifications with a 30-second fallback refresh. Keep one API instance unless you configure a shared realtime adapter.
- Media binaries are not stored by Kotacet. Optional uploads are relayed to Uguu, limited to 25 MiB, and expire after about three hours. Uguu may retain filename/hash/upload-IP metadata until expiry. Direct media playback depends on the viewer's browser and the media host's availability.
- Use HTTPS for any publicly reachable deployment. Configure trusted origins to match the exact public origin.
- The included Caddy container serves HTTP internally. Put it behind a TLS-capable reverse proxy, or adapt the Caddy configuration for your domain and certificate setup.
