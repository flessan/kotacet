# Roadmap

## Phase 1: foundation

- [x] Create repository and monorepo workspace.
- [x] Add React/Vite web shell.
- [x] Add reusable Hono API entry points for Workers and Node.js.
- [x] Add shared validation types and initial PostgreSQL schema.
- [x] Add GitHub Actions CI workflow.
- [x] Commit pnpm lockfile and initial PostgreSQL migration.
- [x] Test committed migrations on an empty PostgreSQL database and fail on schema drift.
- [ ] Add linting and broader integration tests.

## Phase 2: identity and channels

- [x] Add Better Auth API handler with email/password authentication.
- [x] Add Better Auth PostgreSQL schema.
- [x] Add Node.js PostgreSQL driver alongside the Worker Neon HTTP driver.
- [x] Add signed-in account and channel membership lookup endpoint.
- [x] Add channel creation with owner membership and default settings.
- [x] Add public channel metadata endpoint.
- [x] Add sign-in and sign-up UI.
- [x] Add owner/moderator channel membership checks.
- [x] Add one-time moderator invitation links with hashed tokens and expiry.
- [x] Add owner-only moderator removal.
- [x] Add end-to-end authentication and channel tests against PostgreSQL.
- [x] Add optional Resend email delivery, required email verification, resend links, and password reset flow.
- [x] Add owner-only channel settings API and Studio UI.
- [x] Add owner-only invitation revocation API and Team panel UI.

## Phase 3: viewer submissions

- [x] Build the mobile-first anonymous share page.
- [x] Validate text and URL submissions with Zod.
- [x] Add a supported social-host allowlist and direct media URL detection.
- [x] Add per-IP and per-channel rate limits using short-lived HMAC visitor hashes.
- [x] Enforce channel queue limits.
- [x] Add owner-configurable blocked words/phrases and domains for smart moderation.

## Phase 4: moderation and realtime

- [x] Implement auto-approve as the default mode for valid viewer submissions.
- [x] Route manual submissions to review and apply configured smart moderation rules before auto-queueing.
- [x] Add channel-scoped queue listing and approve/reject/start/complete actions.
- [x] Record moderator actions with actor and status transitions.
- [x] Add a public now-playing endpoint for the streamer overlay.
- [x] Add Cloudflare Cron cleanup and a Node.js cleanup command.
- [x] Add Cloudflare SQLite Durable Object realtime adapter.
- [x] Add Node.js WebSocket adapter for single-instance self-hosting.
- [x] Add moderator queue controls.
- [x] Add moderation action and owner/moderator permission integration tests.

## Phase 5: media and playback

- [x] Add direct image/video previews.
- [x] Add official YouTube, Twitch, TikTok Player, Instagram, and X post embeds with validated URL parsing and source-link fallback.
- [x] Add Uguu temporary file upload adapter with owner opt-in, 25 MiB cap, format validation, and expiry disclosure.
- [x] Add browser playback surface for selected items and browser TTS for text.
- [x] Build the separate browser overlay page.

## Phase 6: retention and hardening

- [x] Set purge deadlines for completed and rejected submissions.
- [x] Run scheduled deletion of expired submission records.
- [ ] Use third-party delete APIs only when available.
- [x] Document Uguu's three-hour expiry and provider metadata handling.
- [x] Add baseline abuse controls (per-channel rate limits, queue caps, smart rules, owner-managed 200-item term/domain/exact-URL blocklist), CSP, iframe host restrictions, security headers, and an owner/moderator audit log.
- [x] Add Playwright browser E2E for signup, channel creation, anonymous viewer submission, realtime queue, overlay playback, and completion.

## Phase 7: self-hosted release

- [x] Add Docker Compose, Caddy reverse proxy, and Node.js/web Dockerfiles.
- [x] Smoke-test the complete Compose stack in GitHub Actions.
- [x] Support standard PostgreSQL without Neon-specific services.
- [x] Add environment validation and migration commands.
- [x] Write a backup, upgrade, and uninstall guide.
- [ ] Verify clean template creation from GitHub's use-template flow.
