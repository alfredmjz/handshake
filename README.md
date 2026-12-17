# Handshake

Track who owes who in your friend group. No real money moves; Handshake only keeps the record. It works
offline and syncs when you're back online.

One React build runs as a PWA on the web and inside Capacitor apps for iOS and Android. Neon Postgres stores
accounts, revocable sessions and group data. The Bun function at `/api/handshake` verifies sessions and
calls the existing sync functions with transaction-local identity and roles. Pholio reads payments through
the separate read-only API at `/api/v1`.

## Quick start

Install Bun 1.4.4 and run `bun install`. Use a dedicated empty Neon database. No data import is needed.
For schema installation only, set the standard psql connection variables (PGHOST for the direct endpoint,
PGUSER, PGDATABASE, PGSSLMODE=verify-full, PGSSLROOTCERT and a secure password source).
Run `bun run db:install` with psql 16+ available. The installer applies neon/auth.sql and records the
numbered migrations in auth.migrations. The historical SQL and test fixtures stay in supabase/.
New migrations should use CURRENT_USER for ownership and avoid provider-specific objects.

Enable LOGIN and assign distinct random passwords to handshake_app and handshake_api via a secure
administrator session. Remove the administrator connection from the environment. Put these variables
in ignored .env.local for development and the server environment for hosting.

```
HANDSHAKE_APP_DATABASE_URL=postgresql://handshake_app:...@.../neondb?sslmode=verify-full
HANDSHAKE_API_DATABASE_URL=postgresql://handshake_api:...@.../neondb?sslmode=verify-full
HANDSHAKE_CODE_SECRET=<random 32-byte secret>
RESEND_API_KEY=...
HANDSHAKE_FROM="Handshake <noreply@handshake-app.ca>"
HANDSHAKE_ORIGIN=http://localhost:5173
```

Run `bun run dev` and open http://localhost:5173. Set HANDSHAKE_ORIGIN to the public HTTPS origin
without a trailing slash when hosted. The Resend key must allow sending from handshake-app.ca.
For local delivery, set HANDSHAKE_DEV_MAIL_KEY in .env.local to a Handshake sending key authorized for
the domain in HANDSHAKE_FROM. Optionally restrict it to one address with HANDSHAKE_DEV_MAIL_RECIPIENT.
The hosted function always uses RESEND_API_KEY.
Sign-in codes and links expire together after one hour. Sessions renew on use and expire after 90 days
of inactivity. Accounts start fresh with a separate device cache. For local Postgres only (127.0.0.1,
port 55322), set HANDSHAKE_DEV_ACCOUNTS=1 and VITE_DEV_ACCOUNTS=1 to use the account switcher.

## Vercel and Neon branches

Git pushes to non-production branches use Vercel Preview. Keep the two database URLs, HANDSHAKE_CODE_SECRET,
HANDSHAKE_FROM and RESEND_API_KEY scoped to all Preview branches and Development. Preview links use the
deployment's VERCEL_URL. Keep Vercel system variables enabled. The legacy VITE_SUPABASE variables are unused.

Local development, Vercel Development and every Preview share the Neon dev branch. Use dedicated
handshake_dev_app and handshake_dev_api logins there with membership in handshake_app and handshake_api
respectively. A fresh Neon branch inherits its parent's passwords, so create the dev logins with independent
passwords before connecting. Reserve the main Neon branch and handshake_app and handshake_api credentials
for Production. Production cutover requires separate Production settings and the public HANDSHAKE_ORIGIN.

## Checks

A change is done when these exit 0 (CI runs the same on every pull request):

```bash
bun run typecheck
```

```bash
bun test
```

```bash
bun run build
```

For SQL changes, also run the pgTAP tests on an isolated test database with owner psql variables and pgTAP available:

```bash
bun run test:db
```

| Command                                | What it does                                                                |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `bun run db:install`                   | Apply pending migrations from `supabase/migrations/`                        |
| `bun run test:api-db`                  | The API's store contract suite against the local Postgres                   |
| `bun run api:lint`                     | Lint `openapi/api-v1.openapi.yaml`                                          |
| `bun run gen:*-cases`, `gen:pull-keys` | Regenerate the pgTAP files from the shared case tables in `tests/fixtures/` |
| `bun run format`                       | Prettier (tabs, width 120, CRLF)                                            |

## Mobile

The native apps bundle the built site, so they open with no connection. Generate the platform folders with
the scripts, never by hand.

```bash
bun run mobile:add:android
```

```bash
bun run mobile:sync
```

```bash
bun run mobile:open:android
```

Set VITE_HANDSHAKE_ORIGIN to the HTTPS server origin before mobile:sync. Only the public origin
belongs in the client build. iOS uses the same steps with ios and requires Xcode on a Mac.

## Integration checks

Use an isolated test database. Set HANDSHAKE_TEST_HOST to the app connection hostname and run
`bun scripts/neon-check.ts` for synthetic sign-in, upgrade, sync and deletion with an in-memory inbox.
For `bun run test:api-db`, temporarily set HANDSHAKE_TEST_ADMIN_DATABASE_URL to the test owner URL
alongside the restricted API URL. The contract suite creates and cleans up synthetic data.

## Where to read next

| Document                                                   | What it covers                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                   | Project rules: offline-first data flow, database rules, conventions |
| [`docs/architecture.md`](docs/architecture.md)             | System design, ADRs, module map                                     |
| [`docs/shared-ledger-spec.md`](docs/shared-ledger-spec.md) | What the app does: people, bills, debts, handshakes, guests         |
| [`docs/design.md`](docs/design.md)                         | UI rules, tokens and components                                     |
| [`docs/api-v1.md`](docs/api-v1.md)                         | The read-only API for Pholio (with `openapi/api-v1.openapi.yaml`)   |
| [`docs/chat-spec.md`](docs/chat-spec.md)                   | Group chat, live updates and push (being revisited: issue #8)       |
| [`docs/PRODUCT.md`](docs/PRODUCT.md)                       | Who it's for, principles and voice                                  |
