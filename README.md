# Kotacet

[![CI](https://github.com/flessan/kotacet/actions/workflows/ci.yml/badge.svg)](https://github.com/flessan/kotacet/actions/workflows/ci.yml)

> Free, browser-based media sharing for livestream communities.

Kotacet lets viewers send messages and media links to a streamer without creating an account or making a donation. The streamer keeps a separate browser window open for the live queue, playback, and controls. Trusted moderators can manage the queue while the streamer focuses on the game.

Kotacet is designed to be **free-tier first, URL-first, and self-hostable**.

## Product principles

- **Free interaction:** viewers do not need to pay or sign in.
- **Browser-only:** viewer page, studio, moderator desk, and overlay are web pages. OBS is not required.
- **URL-first media:** Kotacet does not store viewer media files. Viewers submit direct media URLs or supported social URLs. Optional temporary-hosting providers may be used for local files.
- **Streamer control:** auto-approve is the default, with manual and smart moderation modes.
- **Moderator support:** moderators can manage submissions without owner-level access.
- **Retention-aware data:** completed and rejected submissions are removed after their configured retention period by scheduled cleanup.
- **Portable deployment:** the same product should run on Cloudflare and on a self-hosted Node.js + PostgreSQL stack.

## Web surfaces

| Route | Purpose |
| --- | --- |
| `/` | Sign-in, channel workspace, moderator team, and queue/settings tabs |
| `/share/:channel` | Public viewer submission page |
| `/overlay/:channel` | Separate browser playback window |

Moderators use the same workspace with channel-scoped queue permissions; they do not get owner settings.

The studio includes email/password authentication, channel creation, member listing, one-time moderator invitation links with owner revocation, recent audit activity, and a moderation queue. The public `/share/:channel` page accepts text, supported media links, and owner-enabled temporary uploads without viewer accounts. The `/overlay/:channel` page supports direct images/videos, official YouTube/Twitch/TikTok/Instagram/X embeds, and browser speech for text submissions. Studio and overlay receive queue/settings notifications over WebSockets, with a 30-second fallback refresh. CI verifies signup, channel creation, anonymous submission, upload-provider behavior, audit permissions, and WebSocket notifications through Caddy.

## Stack

| Area | Technology |
| --- | --- |
| Web | React, Vite, TypeScript |
| API | Hono |
| Cloud runtime | Cloudflare Workers |
| Realtime on Cloudflare | Durable Objects |
| Self-host runtime | Node.js with Hono's Node adapter |
| Database | PostgreSQL; Neon is the hosted free-tier default |
| ORM and migrations | Drizzle ORM and Drizzle Kit |
| Authentication | Better Auth with the Drizzle adapter |
| Validation and tests | Zod and Vitest |

No paid service is required by the architecture. Free-tier limits still apply and providers may change their terms or quotas.

## Development

Requirements: Node.js 22 or newer, pnpm 10, and PostgreSQL 16 or newer.

For the local PostgreSQL + Node.js workflow:

```sh
pnpm install
cp .env.example .env
docker run --name kotacet-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=kotacet \
  -p 5432:5432 \
  -d postgres:16-alpine
pnpm db:push
```

Run the API and web app in separate terminals:

```sh
pnpm dev:api:node
```

```sh
pnpm dev:web
```

Open `http://localhost:5173`. The API runs on `http://localhost:8787`; Vite proxies `/api` and WebSocket requests to it.

The combined `pnpm dev` command runs the Cloudflare Worker development runtime and defaults to the Neon HTTP database driver. Use a Neon connection string for that mode. For local PostgreSQL, use the Node.js commands above. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and migration guidance.

Run checks against your configured PostgreSQL database:

```sh
pnpm test
pnpm typecheck
pnpm build
```

Use `pnpm db:generate` only after changing the Drizzle schema, and review/commit the generated migration files.

## Environment

Set these values in `.env`:

- `DATABASE_URL`: PostgreSQL connection string.
- `DATABASE_DRIVER`: optional. The Node server defaults to `node-postgres`; Cloudflare Workers default to `neon-http`.
- `BETTER_AUTH_SECRET`: at least 32 random characters. Keep it private.
- `BETTER_AUTH_URL`: canonical API/auth origin.
- `WEB_ORIGIN`: frontend origin.
- `TRUSTED_ORIGINS`: comma-separated browser origins allowed to call Better Auth.
- `RESEND_API_KEY` and `EMAIL_FROM`: optional Resend delivery settings. Set both to enable mandatory email verification and password reset. Without them, authentication continues to work without email delivery.

For email delivery, create a Resend API key and verify the sender domain used by `EMAIL_FROM`. The same variables work on Cloudflare Workers (store `RESEND_API_KEY` as a secret) and on the Node.js self-host runtime. Kotacet sends verification and password-reset messages through Resend's HTTPS API; it does not store the API key in the database or expose it to the browser.

For local development, run PostgreSQL locally or use a Neon development database. A fresh development database can be synchronized directly from the schema:

```sh
pnpm db:push
```

For a production database, generate and review versioned migrations, commit the generated `packages/database/migrations` files, then apply them with `pnpm db:migrate`. Avoid using schema push as a production upgrade strategy. To remove records whose retention deadline has passed, run `pnpm cleanup`; schedule it every 15 minutes on self-hosted installations.

The Node.js API entry point is available with `pnpm dev:api:node`; it loads the root `.env` file and uses the standard `pg` driver, so any compatible PostgreSQL server can be used. For Cloudflare development, use `pnpm dev:api` and configure the same variables as Wrangler secrets/vars; the Worker defaults to Neon HTTP.

## Self-hosting

A Docker Compose deployment is provided for a single-server instance with PostgreSQL, the Node.js API, and Caddy serving the web app and proxying `/api`.

Start from a copy of `.env.docker.example`, put two different generated secrets in `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET`, then run:

```sh
docker compose --env-file .env.docker up -d --build
```

Open `http://localhost:8080`. The API applies committed Drizzle migrations before starting. See [docs/self-hosting.md](docs/self-hosting.md) for public-domain configuration, upgrades, backups, restoration, scheduled cleanup, and uninstall steps.

## API endpoints currently available

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/health` | Public |
| GET | `/api/config` | Public, exposes enabled optional authentication features |
| Any | `/api/auth/*` | Better Auth |
| GET | `/api/me` | Signed-in user |
| POST | `/api/channels` | Signed-in user |
| GET | `/api/channels/:slug` | Public channel metadata |
| GET | `/api/channels/:slug/now-playing` | Public current overlay item |
| GET | `/api/channels/:slug/settings` | Channel owner/moderator read access |
| PATCH | `/api/channels/:slug/settings` | Channel owner only |
| GET | `/api/channels/:slug/blocked-items` | Channel owner/moderator |
| POST | `/api/channels/:slug/blocked-items` | Channel owner only |
| DELETE | `/api/channels/:slug/blocked-items/:itemId` | Channel owner only |
| POST | `/api/channels/:slug/uploads` | Anonymous temporary file upload (owner opt-in) |
| POST | `/api/channels/:slug/submissions` | Anonymous viewer submission |
| GET | `/api/channels/:slug/submissions` | Channel owner/moderator queue |
| PATCH | `/api/channels/:slug/submissions/:submissionId` | Channel owner/moderator action |
| GET | `/api/channels/:slug/members` | Channel owner/moderator |
| GET | `/api/channels/:slug/audit` | Channel owner/moderator |
| POST | `/api/channels/:slug/invitations` | Channel owner |
| DELETE | `/api/channels/:slug/invitations/:invitationId` | Channel owner |
| POST | `/api/invitations/accept` | Signed-in invitee |
| DELETE | `/api/channels/:slug/members/:memberId` | Channel owner |

Viewer submissions accept HTTPS links to direct images/videos and allowlisted social hosts. Kotacet does not fetch arbitrary URLs from the server or store media binaries. Per-client submissions are limited to five per minute per channel, and each channel has a configurable queue maximum.

Channel settings are readable by channel members, but only owners can update moderation mode, blocked terms/domains, accepted submission types, queue limits, message length, and retention hours. In smart mode, submissions matching a blocked word/phrase or domain are held for review; clean submissions enter the queue. Match reasons are visible to moderators, not anonymous viewers.

Channel creation requires a unique slug and display name. The creator is added as the channel owner. Owners can create one-time moderator invitation links that expire after 48 hours, revoke unused invitations, and remove moderator memberships. The Team panel shows pending invitations and the recent audit trail. Invitation links are bearer secrets: anyone holding one can claim it once, so share them privately.

## Media and privacy notes

Kotacet stores submission metadata and URLs, not media binaries. Optional local-file upload is disabled by default and must be enabled by the channel owner. When enabled, Kotacet relays approved image/video formats to Uguu; files are limited to 25 MiB and Uguu advertises automatic expiry after 3 hours. Uguu says its active-file records include the filename, file hash, and upload IP until the file expires. Because Kotacet relays uploads, Uguu sees the API server's outbound address rather than the viewer's original IP. Kotacet does not retain a copy or provide a provider-side delete operation, so do not upload private or confidential files. See [Uguu API](https://uguu.se/api) and [Uguu FAQ](https://uguu.se/faq).

When a submission is completed or rejected, Kotacet stores a `purgeAt` deadline based on the channel retention setting. Cloudflare Workers run cleanup every 15 minutes through a Cron Trigger. On a self-hosted Node.js instance, schedule `pnpm cleanup` with the host's cron service. Deleting a row does not instantly erase database backups, browser caches, or third-party provider copies. Do not describe those as instantly erased.

Security headers include a Content Security Policy, frame restrictions, MIME sniffing protection, and a restrictive Permissions Policy. Only allowlisted social providers are embedded. Kotacet supports YouTube, Twitch, TikTok's official Player, Instagram's official embed widget, and X's official post widget. Instagram/X require public embeddable posts; platform privacy settings, deletions, availability, and browser blocking may prevent playback, in which case Kotacet shows the source link. Do not fetch arbitrary viewer URLs from the API server. Direct media playback happens in the viewer's browser, with URL validation.

## GitHub Actions

The `CI` workflow runs on pushes to `main`, pull requests, and manual dispatch. It installs from the committed pnpm lockfile, runs unit and PostgreSQL API integration tests (including temporary uploads, smart moderation, invitation revocation and audit permissions), applies committed migrations to an empty PostgreSQL database, checks for schema drift, typechecks and builds all workspaces, then uses Playwright Chromium to test sign-up, channel creation, viewer submission, realtime queue updates, overlay playback, and completion through the self-hosted Docker stack.

## Using Kotacet as a template

Kotacet is prepared as a reusable starting point for a new self-hosted instance. The Docker Compose deployment is the fully tested path: CI verifies PostgreSQL migrations, API integration tests, build, security headers, browser playback, and realtime delivery through Caddy.

Start with [the template setup guide](docs/template-setup.md), then follow [self-hosting](docs/self-hosting.md) and [contributing](CONTRIBUTING.md). Every new repository must configure its own database, secrets, email provider (optional), domain, HTTPS reverse proxy, backups, and retention cleanup. A passing CI run is not a production security review or an uptime guarantee.

The GitHub **Template repository** setting is enabled. You can create a new repository with **Use this template**. A clean copy rehearsal and public HTTPS deployment have not been verified from this maintainer repository, so validate your new repository and deployment using [the template setup guide](docs/template-setup.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, tests, migration workflow, and pull request expectations. Review the [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md) before participating. For a new repository created from this template, follow [the first-run guide](docs/template-setup.md).

## License

Kotacet is distributed under the GNU General Public License v3.0. See [LICENSE](LICENSE).
