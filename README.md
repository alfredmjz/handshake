# Handshake

Track who owes who in your friend group. No real money moves; Handshake only keeps the record. It works
offline and syncs when you're back online.

One React build runs as a PWA on the web and inside Capacitor apps for iOS and Android. Neon Postgres stores
accounts, revocable sessions and group data. The Bun function at `/api/handshake` verifies sessions and
calls the existing sync functions with transaction-local identity and roles. Pholio can read bill shares and payments through
the separate read-only API at `/api/v1`.

## Connect Pholio

Set VITE_PHOLIO_ORIGIN to the exact trusted Pholio origin, including HTTPS and no trailing slash, before building. Start from Settings → Plugins in Pholio. Sign in to Handshake, approve read access, then enter the six-digit code back in Pholio within ten minutes. The accounts can have different email addresses. Revoke unused authorizations under Handshake Settings → Connected apps, including any left by interrupted verification.

## Automatic spending sync

GET /api/v1/spending returns the token owner's userId and accessible groups with id, name and expenses. Each group is a complete snapshot across dates, including an empty array when all bills are gone. Keep data for groups omitted due to lost access. Show shares in pendingIds as pending until covered. Paid or fully settled shares count as spending. Confirmed payments and reciprocal balances apply to the oldest bills per person first, ordered by bill date then ID. Payments never appear as spending.

## Importing monthly spending into Pholio

Use the bearer token to list `GET /api/v1/groups`, then request each selected group's month with
`GET /api/v1/groups/{groupId}/expenses?month=2026-11`. Existing read tokens can access this endpoint.
A response for a $10 dinner split three ways might look like this for the payer.

```json
{
	"expenses": [
		{
			"id": "30000000-0000-0000-0000-000000000001",
			"description": "Dinner",
			"entryDate": "2026-11-02",
			"amountCents": 334,
			"category": "food"
		}
	]
}
```

Each bill contributes the token owner's positive share on the bill date, regardless of who paid.
Settlements stay in the payments feed and never count as spending. Each successful response covers
the entire group and month. Pholio should update imports by connected user, group ID and bill ID.
Reconcile missing bills only within a successfully refreshed month. A bill can move between months,
be deleted or lose its share. Refresh both affected months after a date change. Never treat a failed
request as an empty month.

Pholio should resolve the category against the bill month's budget. Keep manual overrides. For new
imports, leave a null category uncategorized. Otherwise prefer a saved group mapping, then a personal
mapping, then a unique case-insensitive name match. Resolve the saved name to that month's category
ID. If a target is missing or ambiguous, keep the bill uncategorized for review. For example, a user
can map Travel to Transit for Tokyo and Flights elsewhere. Handshake stores no Pholio category IDs.

## Quick start

Install Bun 1.4.4 and run `bun install`. Use a dedicated empty Neon database. No data import is needed.
For schema installation only, set the standard psql connection variables (PGHOST for the direct endpoint,
PGUSER, PGDATABASE, PGSSLMODE=verify-full, PGSSLROOTCERT and a secure password source).
Run `bun run db:install` with psql 16+ available. The installer applies neon/auth.sql and records the
numbered migrations in auth.migrations. The SQL and test fixtures live in neon/.
New migrations should use CURRENT_USER for ownership and avoid provider-specific objects.

Enable LOGIN and assign distinct random passwords to handshake_app and handshake_api via a secure
administrator session. Remove the administrator connection from the environment. Put these variables
in ignored .env.local for development and the server environment for hosting.

```
HANDSHAKE_APP_DATABASE_URL=postgresql://handshake_dev_app:...@.../neondb?sslmode=verify-full
HANDSHAKE_API_DATABASE_URL=postgresql://handshake_dev_api:...@.../neondb?sslmode=verify-full
HANDSHAKE_CODE_SECRET=<random 32-byte secret>
RESEND_API_KEY=...
HANDSHAKE_ORIGIN=http://localhost:5173
```

Run `bun run dev` and open http://localhost:5173. Set HANDSHAKE_ORIGIN to the public HTTPS origin
without a trailing slash when hosted. The Resend key must allow sending from handshake-app.ca.
For local delivery, set HANDSHAKE_DEV_MAIL_KEY in .env.local to a Handshake sending key authorized for
handshake-app.ca. Optionally restrict it to one address with HANDSHAKE_DEV_MAIL_RECIPIENT.
The hosted function sends as Handshake <noreply@handshake-app.ca> through the Resend API using RESEND_API_KEY.
Sign-in codes and links expire together after one hour. Sessions renew on use and expire after 90 days
of inactivity. Accounts start fresh with a separate device cache. For local Postgres only (127.0.0.1,
port 55322), set HANDSHAKE_DEV_ACCOUNTS=1 and VITE_DEV_ACCOUNTS=1 to use the account switcher.

## Vercel and Neon branches

Git pushes to non-production branches use Vercel Preview. Keep the two database URLs, HANDSHAKE_CODE_SECRET,
and RESEND_API_KEY shared across Development and all Preview branches. Preview links use the
deployment's VERCEL_URL. Keep Vercel system variables enabled.

Local development, Vercel Development and every Preview share the Neon dev branch. Use dedicated
handshake_dev_app and handshake_dev_api logins there with membership in handshake_app and handshake_api
respectively. A fresh Neon branch inherits its parent's passwords, so create the dev logins with independent
passwords before connecting. Reserve the main Neon branch and handshake_app and handshake_api credentials
for Production. Production cutover requires separate Production settings and the public HANDSHAKE_ORIGIN.

## Web nudge notifications

Nudges still work in the app without provider settings. External delivery runs only in Vercel Production.
Keep Vercel system variables enabled. All credentials below belong in server environment variables.
Never use a `VITE_` prefix for these values.

1. Apply migration `024_nudge_notifications.sql` with `bun run db:install` using the direct admin
   connection described above. Apply it separately on dev and main before rolling out the new server.
2. In the [QStash console](https://console.upstash.com/qstash), copy `QSTASH_TOKEN`,
   `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY` to the Production environment.
   Set `QSTASH_URL` to the console's base URL if it differs from `https://qstash.upstash.io`.
3. Generate a single VAPID key pair in a private terminal with
   `bun node_modules/web-push/src/cli.js generate-vapid-keys --json`. Save the two values as
   `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT` to a monitored contact such as
   `mailto:ops@example.com`. Keep the key pair stable across deployments. Rotation requires
   browsers to unsubscribe and subscribe again.
4. Confirm `HANDSHAKE_ORIGIN` is the canonical public HTTPS origin with no trailing slash.
   Verify that `RESEND_API_KEY` can send from `noreply@handshake-app.ca`. Deploy the server and PWA together.
5. Create one recurring [QStash schedule](https://upstash.com/docs/qstash/features/schedules) with
   method `POST`, destination `<HANDSHAKE_ORIGIN>/api/notifications` (substitute the actual origin),
   JSON body `{}` and cron `*/15 * * * *`. Use the same QStash account as the signing keys.
   The URL must accept signed requests without a redirect or deployment login. A signed request
   returns 204. An unsigned request returns 401. The schedule costs 96 scheduled messages per day
   before retries and wakes the database. Adjust the interval to trade recovery time against usage.

The database creates one pending job per subscribed browser and opted-in email when a new nudge
is inserted. After sync commits, the server sends an empty QStash message for prompt delivery.
The schedule recovers missed messages and runs due retries. Each callback leases up to ten jobs,
checks membership, debt, group and session state, then delivers independently. Expired endpoints
are removed. Retries stop after eight attempts or 24 hours. Check function logs for deferred or
exhausted deliveries. Completed jobs are removed. Resend uses a stable idempotency key and Web Push
uses a topic and notification tag to collapse retries. A push may be repeated after a provider timeout.

### Live smoke test

1. Open Settings as a member who owes someone money. Both nudge controls start unchecked on a new account.
2. Enable push on that device. The browser asks for permission. On iPhone or iPad, open the installed Home Screen app.
3. Allow notifications. Push becomes checked and email stays unchecked.
4. Close Handshake. The device remains subscribed.
5. Send a nudge from the creditor's account. The device should show a generic reminder without an amount or email.
6. Tap the reminder. The correct group's Balances tab opens.
7. Enable email in Settings. Email becomes checked independently of push.
8. Send another eligible nudge from a different creditor or after 24 hours. Expect an email linking to Balances.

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
| `bun run db:install`                   | Apply pending migrations from `neon/migrations/`                            |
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

- [Project guidelines](AGENTS.md) cover offline changes, sync and permissions.
- [Read-only interface for Pholio](openapi/api-v1.openapi.yaml) describes the versioned endpoints.
- [Neon bootstrap](neon/auth.sql) defines the database roles, accounts and sessions.
