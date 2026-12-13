# First run after using the Kotacet template

This guide is for a new repository created from Kotacet. It assumes the new repository is the deployment you control; it does not connect to or reuse the original Kotacet maintainer's database, email provider, domain, or hosting account.

## 1. Create your repository

On the Kotacet GitHub repository, choose **Use this template → Create a new repository**. Choose the owner, repository name, visibility, and whether to include all branches. The resulting repository is independent of the template source.

After creation:

- Check that the default branch is `main`.
- Open **Actions** and confirm the copied CI workflow is enabled.
- Keep the CI workflow file in `.github/workflows/ci.yml`.
- Update the CI badge in `README.md` to point to your new `OWNER/REPOSITORY` path if you renamed the repository.
- Review the copied GPL-3.0 license and keep its notices with redistributed source.
- Enable private vulnerability reporting in the repository's **Settings → Security** if you want to receive private reports, and keep `SECURITY.md` accurate for your contact process.

The included CI workflow requires no repository secrets. It starts a temporary PostgreSQL service and the self-hosted Docker stack inside GitHub Actions.

## 2. Choose a deployment

The most complete, end-to-end tested deployment in this repository is Docker Compose with PostgreSQL, the Node.js API, and Caddy. Use [the self-hosting guide](self-hosting.md) for deployment, HTTPS reverse-proxy configuration, upgrades, backups, cleanup scheduling, and uninstall steps.

The API also has a Cloudflare Workers entry point and Neon HTTP database driver. Treat that as an advanced integration target: this repository does not include a turnkey Cloudflare Pages-to-Worker same-origin routing configuration. A deployment must route the browser's `/api/*` and WebSocket requests to the API Worker under the same origin (or deliberately adapt the frontend and trusted-origin configuration). Do not assume deploying the static Vite build and Worker separately is sufficient.

## 3. Prepare a private environment

For local development:

```sh
cp .env.example .env
```

For Docker Compose:

```sh
cp .env.docker.example .env.docker
openssl rand -hex 32
```

Generate two different random values. Use one for `POSTGRES_PASSWORD` and another for `BETTER_AUTH_SECRET`. Keep `.env` and `.env.docker` private; both are ignored by Git.

For a public deployment, set `BETTER_AUTH_URL`, `WEB_ORIGIN`, and `TRUSTED_ORIGINS` to the exact canonical HTTPS origin serving the frontend and API. Keep the reverse proxy and application origins aligned.

## 4. Configure email (optional)

Email-dependent authentication is optional. To enable verification and password reset:

1. Create a Resend account and verify a sender domain.
2. Create an API key for the deployment.
3. Set both `RESEND_API_KEY` and `EMAIL_FROM` in the API environment.
4. Restart/redeploy the API.

When both values are present, new accounts must verify their email and the sign-in screen exposes password recovery. When either value is absent, email-dependent authentication features stay disabled. Never put the provider key in frontend build variables or commit it.

## 5. Validate your copy

Before exposing a public instance:

- Let the copied GitHub Actions workflow complete successfully.
- Follow the local setup in [CONTRIBUTING.md](../CONTRIBUTING.md).
- Start the Docker Compose stack and complete a real sign-up/channel/viewer/overlay test.
- Verify the public HTTPS reverse proxy, cookies, WebSockets, trusted origins, security headers, and email delivery (when enabled) on your own domain.
- Configure a recurring `pnpm cleanup` job every 15 minutes for self-hosted installations.
- Test database backup and restore before storing data that matters.

CI verifies the application on a temporary localhost stack. It does not verify your DNS, public TLS certificate, mail-domain reputation, provider quotas, production database, backup storage, or hosting account.

## 6. Understand the default boundaries

- Viewers submit without accounts or payments.
- Kotacet stores messages, URLs, moderation records, and channel metadata, not media binaries.
- Optional temporary uploads are relayed to Uguu and expire according to that provider's published policy. Do not upload private or confidential files.
- The self-hosted Node WebSocket hub is in-memory and supports the documented single-API-instance setup, not horizontal scaling.
- Completed/rejected submission rows are removed after their configured retention deadline; database backups and third-party copies are not instantly erased.
- A passing CI run is not a production security review or an uptime guarantee.

Read [Architecture](architecture.md), [Security](security.md), and [Self-hosting](self-hosting.md) before operating a public instance.
