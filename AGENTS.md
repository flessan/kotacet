# Repository guidance

## Product intent

Kotacet is a free, browser-based media-sharing and interaction tool for livestreamers. Keep it independent from any single streaming platform or donation provider.

## Non-negotiable product rules

- Viewers can submit without creating an account.
- No payment or donation is required to send a message or media link.
- The core experience is browser-based. Do not add an OBS dependency or desktop shell without an explicit product decision.
- Do not upload viewer files to Kotacet-owned storage. Support URL submissions first and optional external temporary-hosting adapters later.
- Auto-approve is the default, but submissions must still pass validation, rate limits, queue limits, and configured safety checks.
- Manual moderation and smart moderation must remain available.
- Moderator permissions must be narrower than owner permissions.
- Completed and rejected submission records must be purged according to the retention policy.
- Never claim that Kotacet can delete files from a third-party provider unless that provider's API supports it and the request succeeded.

## Engineering rules

- Use TypeScript with strict mode.
- Keep business logic independent from Cloudflare-specific runtime APIs.
- Keep the Hono application reusable by Cloudflare Workers and the Node.js self-host runtime.
- Keep database access behind package-level functions/repositories. Do not import runtime-specific database clients into shared UI code.
- Validate public input at the API boundary with Zod.
- Treat viewer-provided URLs as untrusted. Allowlist supported social hosts, reject unsafe schemes, and do not perform arbitrary server-side URL fetches.
- Do not expose secrets or privileged moderation tokens to viewer pages.
- Add tests for state transitions, permissions, URL validation, rate limiting, and cleanup before calling those features complete.

## User experience

- Prefer clear, compact interfaces with strong hierarchy.
- Avoid unnecessary sidebars, decorative gradients, neon effects, and generic SaaS patterns.
- Keep the overlay minimal and readable over gameplay.
- Make the viewer submission flow quick and mobile-friendly.
- Use Lucide icons instead of emoji as interface icons.
- Support keyboard operation and accessible labels.

## Pull requests and commits

- Keep changes focused and explain user-visible behavior.
- Do not add self-co-author or automated co-author trailers.
- Do not claim that tests passed unless they were actually run.
