# Architecture

## Runtime targets

Kotacet keeps one Hono API application and supports two runtimes:

1. **Cloudflare:** Hono on Workers, with Neon HTTP for hosted PostgreSQL and Cloudflare-specific realtime coordination added through a Durable Object adapter.
2. **Self-hosted:** the same Hono routes on Node.js, backed by a reusable node-postgres pool and a Node WebSocket adapter. Any compatible PostgreSQL service may be used.

Application rules, validation, permissions, queue transitions, and provider interfaces must not depend on a specific runtime.

## Web surfaces

- `/share/:channel`: anonymous viewer entry point. Accepts a display name, optional message, and a supported URL.
- `/studio/:channel`: owner dashboard for channel settings, playback, queue status, and moderator management.
- `/moderate/:channel`: restricted moderator workspace.
- `/overlay/:channel`: compact media presentation surface intended to be opened in a separate browser window.

The overlay must remain usable as a normal browser page. Desktop window placement, transparency, and click-through are operating-system/browser configuration concerns, not application requirements.

## Identity and channel ownership

- Better Auth owns email/password identities and sessions.
- A user can own or moderate multiple channels.
- The first channel creator receives the `owner` role.
- Channel membership is always scoped by channel ID and authenticated user ID.
- Only owners can create/revoke moderator invitations or remove channel members.
- Moderators can view channel members, but do not receive owner-level account or configuration privileges.

Moderator invitations are bearer links:
- Generate at least 256 bits of cryptographically random token material.
- Store only a SHA-256 token hash in PostgreSQL.
- Expire after 48 hours.
- Accept once, only while signed in.
- Anyone holding the unexpired link can claim it. The UI must tell owners to share it privately.
- Never log or return the stored token hash.

## Queue lifecycle

Planned state machine:

```text
received
  -> validating
  -> queued       (auto-approve or moderator approval)
  -> playing
  -> completed
  -> purged
```

Alternative transitions:

- `validating -> pending_review` when manual or smart moderation requires a decision.
- `pending_review -> queued` after moderator approval.
- `pending_review -> rejected -> purged` after rejection and retention.
- `queued -> rejected` when a moderator removes an item before playback.

Auto-approve does not mean unrestricted playback. Every submission still passes schema validation, URL policy, rate limiting, per-channel queue limits, and media-type settings.

## Realtime events

The Cloudflare adapter uses one SQLite-backed Durable Object per channel. The self-hosted adapter uses a Node WebSocket server and an in-memory per-process channel hub; it is intended for the documented single-instance Docker deployment. Both adapters publish the same application events:

- `submission.created`
- `submission.queued`
- `submission.pending_review`
- `submission.approved`
- `submission.rejected`
- `playback.started`
- `playback.completed`
- `queue.updated`

PostgreSQL remains the durable source of truth. Realtime messages are notifications, not the only copy of state.

## Data ownership

Kotacet stores channel configuration, account and membership references, messages, submitted URLs, moderation actions, and lifecycle timestamps. It does not store uploaded media binaries.

The first temporary-upload adapter relays image/video files to Uguu. Uploads are disabled by default per channel, limited to 25 MiB, and use Uguu's published three-hour expiry. Uguu's active-file metadata includes the filename, file hash, and upload IP until expiry. Because uploads are relayed, the provider sees the API server's outbound address rather than the viewer's original IP. Kotacet does not save a local or object-storage copy. The adapter has no provider-side delete operation, so the UI discloses the expiry and warns viewers not to upload confidential files.

Provider adapters must declare their size, media, expiry, and deletion capabilities. If a provider has no delete API for a particular upload type, Kotacet must rely on its published expiry and say so in the UI.

## Security boundaries

- Public submission endpoints are anonymous but rate-limited to five submissions per visitor per minute per channel. Visitor identifiers are HMAC hashes and are never stored as raw IP addresses.
- Owner and moderator routes require authenticated sessions and channel-scoped permissions.
- Moderator permissions do not include owner account changes or secret management.
- The owner-managed blocklist accepts words/phrases, hostnames (including subdomains), and exact HTTPS URLs. A match forces moderator review even in Auto mode. Each channel is limited to 200 blocklist items; moderators can read but not edit the list.
- Channel members can read a bounded audit trail; only owners can revoke pending invitations. Audit records keep action names, actor IDs, and safe metadata, never invitation bearer tokens.
- Direct media URLs must use HTTPS and point to supported image/video extensions. Social embeds use an explicit host allowlist.
- Temporary uploads require channel-owner opt-in, a 25 MiB cap, and approved image/video extensions only; active HTML/SVG formats are excluded.
- Kotacet never fetches arbitrary viewer URLs from the API server.
- Never proxy arbitrary viewer URLs from the API. This avoids turning the application into an SSRF proxy.
- Apply CSP, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, HSTS, and a restrictive `Permissions-Policy` at the static hosting/reverse-proxy layer. The CSP allows scripts only from the app, Instagram, and X, with frames limited to supported player/widget hosts.
- Audit settings changes, invitation creation/acceptance/revocation, moderator removals, and moderation actions. Never store invitation bearer tokens in audit details.
- Cleanup removes application records and external files only when a supported provider deletion operation is available.

## Free-tier deployment

The hosted target uses Cloudflare Pages/Workers and Neon PostgreSQL. Free plans have quotas and are not an uptime guarantee. Keep usage visible and avoid features that silently create high-frequency polling or unbounded realtime connections.

The self-hosted target uses Docker Compose, Node.js, and PostgreSQL. No Neon or Cloudflare account should be mandatory for self-hosted users.
