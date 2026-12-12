# Security headers and browser isolation

Kotacet applies a deny-by-default Content Security Policy at the static hosting and reverse-proxy layer.

- Scripts: the first-party bundle, Instagram's official embed script, and X's official widget script.
- Frames: only the supported YouTube, Twitch, TikTok, Instagram, and X player/widget hosts.
- Media and image sources: HTTPS URLs, because viewers submit public media URLs; Kotacet does not fetch these URLs server-side.
- Inline event-handler scripts and plugin/object content are disabled.
- The app cannot be framed by other sites.
- Camera, microphone, and geolocation permissions are disabled.

Cloudflare Pages reads `apps/web/public/_headers` and copies it into the static build output. Docker/Caddy uses the same policy in the root `Caddyfile`. Keep both files aligned when adding a new provider.

HSTS is emitted by the static Pages headers and Caddy. Browsers only honor HSTS when the response is delivered over HTTPS. For self-hosting, place Caddy behind a TLS-terminating proxy or configure public HTTPS before exposing the domain. Local HTTP development should not be treated as a secure deployment.

The Docker CI smoke test checks the headers on both the static app and the API route. The policy intentionally permits arbitrary HTTPS media hosts for rendering viewer-submitted media; that does not permit API-side fetching or proxying of those URLs.
