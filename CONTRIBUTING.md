# Contributing to Kotacet

Thanks for helping improve Kotacet. Keep changes focused, preserve the product principles in [AGENTS.md](AGENTS.md), and include tests for behavior changes.

## Development requirements

- Node.js 22 or newer.
- pnpm 10.
- PostgreSQL 16 or another supported PostgreSQL version.
- Docker Engine with the Compose plugin for the full browser E2E test.

## Local setup

1. Clone your repository and install dependencies:

   \`\`\`sh
   pnpm install
   cp .env.example .env
   \`\`\`

2. Start PostgreSQL. For a disposable local database, Docker can run one:

   \`\`\`sh
   docker run --name kotacet-postgres \\
     -e POSTGRES_USER=postgres \\
     -e POSTGRES_PASSWORD=postgres \\
     -e POSTGRES_DB=kotacet \\
     -p 5432:5432 \\
     -d postgres:16-alpine
   \`\`\`

3. Check \`DATABASE_URL\` in \`.env\`, then prepare this development database:

   \`\`\`sh
   pnpm db:push
   \`\`\`

   Use \`db:push\` only for a disposable development database. Production and shared environments must use reviewed, committed migrations.

4. Run the Node API and web app in separate terminals:

   \`\`\`sh
   pnpm dev:api:node
   \`\`\`

   \`\`\`sh
   pnpm dev:web
   \`\`\`

   Open \`http://localhost:5173\`. Vite proxies \`/api\` and WebSocket requests to the Node API on port 8787.

The combined \`pnpm dev\` command starts the Cloudflare Worker development runtime. It expects a Neon HTTP-compatible \`DATABASE_URL\`; it is not the local PostgreSQL/Node API shortcut.

## Checks before opening a pull request

Run these commands from the repository root:

\`\`\`sh
pnpm test
pnpm typecheck
pnpm build
\`\`\`

The API integration tests use the configured PostgreSQL database. The GitHub Actions workflow additionally verifies migrations on an empty database, schema drift, Docker Compose startup, browser E2E, and realtime delivery through Caddy.

## Database changes

When you change the Drizzle schema:

1. Update the relevant schema file under \`packages/database/src\`.
2. Generate a migration with \`pnpm db:generate\`.
3. Review the generated SQL and snapshots under \`packages/database/migrations\`.
4. Commit the migration files with the schema change.
5. Run the full checks and ensure CI reports no migration drift.

Do not use \`pnpm db:push\` to upgrade a production database.

## Product and security constraints

- Keep viewer submissions anonymous. Do not add payment or donation requirements.
- Keep the primary experience browser-based; do not require OBS or a desktop application.
- Prefer direct media URLs and supported official embeds. Never fetch arbitrary viewer URLs from the API server.
- Do not store viewer media binaries in Kotacet-owned storage.
- Keep auto-approve, manual moderation, and smart moderation available.
- Keep moderator permissions narrower than owner permissions.
- Respect channel retention deadlines and explain third-party media-provider retention honestly.
- Never commit \`.env\`, \`.env.docker\`, \`.dev.vars\`, provider credentials, or real user data.
- Add or update tests for permission checks, input validation, queue transitions, and cleanup behavior.

## Pull requests

Use the pull request template. Describe the user-visible change, list the tests you ran, call out migration or environment-variable changes, and include screenshots for visual changes.

Follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security issues using the private process in [SECURITY.md](SECURITY.md), not public issues.

Do not add automated co-author trailers to commits.
