# Kotacet

> Free, browser-based media sharing for livestream communities.

Kotacet lets viewers send messages and media links to a streamer without creating an account or making a donation. The streamer keeps a separate browser window open for the live queue, playback, and controls. Trusted moderators can manage the queue while the streamer focuses on the game.

Kotacet is designed to be **free-tier first, URL-first, and self-hostable**.

## Product principles

- **Free interaction:** viewers do not need to pay or sign in.
- **Browser-only:** viewer page, studio, moderator desk, and overlay are web pages. OBS is not required.
- **URL-first media:** Kotacet does not store viewer media files. Viewers submit direct media URLs or supported social URLs. Optional temporary-hosting providers may be used for local files.
- **Streamer control:** auto-approve is the default, with manual and smart moderation modes.
- **Moderator support:** moderators can manage submissions without owner-level access.
- **Short-lived data:** completed and rejected submissions are purged from Kotacet's database according to the channel retention policy.
- **Portable deployment:** the same product should run on Cloudflare and on a self-hosted Node.js + PostgreSQL stack.

## Planned pages

| Route | Purpose |
| --- | --- |
| `/share/:channel` | Public viewer submission page |
| `/studio/:channel` | Streamer settings and queue overview |
| `/moderate/:channel` | Moderator queue and actions |
| `/overlay/:channel` | Minimal browser playback window |

The current web app is an early UI scaffold. The API currently exposes a health endpoint; authentication, persistence, realtime events, media providers, and playback are part of the roadmap.

## Stack

| Area | Technology |
| --- | --- |
| Web | React, Vite, TypeScript |
| API | Hono |
| Cloud runtime | Cloudflare Workers |
| Realtime on Cloudflare | Durable Objects (planned) |
| Self-host runtime | Node.js with Hono's Node adapter |
| Database | PostgreSQL; Neon is the hosted free-tier default |
| ORM and migrations | Drizzle ORM and Drizzle Kit |
| Validation | Zod |
| Icons | Lucide |

No paid service is required by the architecture. Free-tier limits still apply and providers may change their terms or quotas.

## Development

Requirements: Node.js 22 or newer and pnpm.

```sh
pnpm install
pnpm dev
```

The web app runs on `http://localhost:5173`. The API runs on `http://localhost:8787`. Vite proxies `/api` requests to the API.

```sh
pnpm typecheck
pnpm build
pnpm dev:api:node
```

Copy `.env.example` to `.env` when local API/database configuration is needed. Do not commit secrets.

Database migrations and authentication are not wired yet. See [architecture](docs/architecture.md) and [roadmap](docs/roadmap.md).

## Media and privacy notes

Kotacet stores submission metadata and URLs, not media binaries. Temporary file hosting is an optional provider integration and must be explicit to the viewer. A provider's expiry or delete API is outside Kotacet's control; the app must report provider guarantees accurately.

A completed submission can be removed from the active database immediately, but database backups, provider retention, browser caches, and third-party embeds may have separate retention behavior. Do not describe those as instantly erased.

Only allowlisted social providers should be embedded. Do not fetch arbitrary viewer URLs from the API server. Direct media playback should happen in the viewer's browser, with URL validation and restrictive content policies.

## License

Kotacet is distributed under the GNU General Public License v3.0. See [LICENSE](LICENSE).
