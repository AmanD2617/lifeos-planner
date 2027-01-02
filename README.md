# LifeOS

LifeOS is a personal planner built with Next.js, TypeScript, Tailwind, Radix UI, Supabase Auth and Prisma 6. Each verified account (Google Sign-In, or optional verified email + password when `EMAIL_AUTH=true`) has a private plan. Add, edit, complete and remove tasks from daily and weekly views, focus your day with **Plan my day** or the full-page **AI** view, track applications and a personal **Reading list**, switch between adaptive **Light (Warm Stone & Terracotta)** and **Dark (Obsidian & Amber)** themes, install LifeOS as a standalone **PWA**, and manage account, integrations, backups, cleanup and privacy inside the redesigned full-page **Settings** workspace. The original owner also keeps the existing study roadmap.

## Recurring schedules

In **Daily plan**, select a date and choose **Edit schedule**. Use **Add block** to set the days, start time, duration and details. Save the full week together. Changes start on the selected date or today, whichever is later, and last until the next saved version. An empty schedule retires the previous blocks. Earlier days keep their original plan.

**Light** uses the focus blocks checked in the editor. Set optional shorter minutes, position and details per block. The first included start anchors the session. A ten-minute break follows the first block when there are at least two. The session can span up to three hours. Personal one-off tasks stay visible and count separately in either mode. Timed routines, breaks and untimed notes do not count toward focus. Each day remembers its own mode and shared completions.

Schedules and progress live in the authenticated planner and its backups. Refresh older tabs before editing. If a save conflicts, download the draft before reloading. A schedule-only draft is for reference while re-entering edits. Restoring a whole-plan backup replaces the cloud plan.

## Run locally

Use Node.js 24 with npm, a Supabase project, a Google OAuth web client and a private PostgreSQL database. A Supabase-hosted database works. Run `npm ci` from the project root.

1. In Supabase Auth, enable Google and disable anonymous access. Copy the Google provider callback URL from Supabase into the Google client's authorized redirect URIs. Enter the Google client ID and secret in Supabase only. Configure the Google OAuth consent screen with an **External** audience and publish it to **In production** (or explicitly add allowed test accounts while in Testing mode). Do **not** use a Personal-use restricted OAuth client, which triggers `Error 403: client_user_mismatch` for any other Google account. To also offer email + password sign-in, sign-up, and password reset, enable the Supabase **Email** provider with email confirmation required and set `EMAIL_AUTH=true` in the server environment. Leave other sign-in methods disabled.
2. Set the Supabase Site URL to the app's canonical URL and allow the exact redirect `http://localhost:3000/` for development. The app returns to the root of the origin where sign-in began. Start and finish sign-in in the same browser.
3. Set the variables below in your shell or a private, ignored `.env` in the project root. Prisma CLI and Next.js both need the database settings. Keep credentials, backups and personal data out of Git.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key for that project |
| `OWNER_EMAIL` | Verified email for the original roadmap. In single-user mode, only this account has access. |
| `MULTI_USER` | Server-only flag. Set to `true` to allow other verified accounts to start blank planners. Leave unset for single-user access. |
| `EMAIL_AUTH` | Optional server-only flag. Set to `true` (with the Supabase Email provider and email confirmation enabled) to allow email + password sign-in, sign-up, and password reset alongside Google Sign-In. Leave unset to allow Google only. |
| `APP_ORIGIN` | `http://localhost:3000` for local development |
| `DATABASE_URL` | Server-side PostgreSQL runtime connection |
| `DIRECT_URL` | Direct PostgreSQL connection for migrations |

4. Run these commands against the intended development database. The local connection can use the table owner. See [database access](prisma/README.md) for production separation of privileges.

```sh
npx prisma generate
npx prisma migrate deploy
npm run dev
```

5. Open [LifeOS](http://localhost:3000/) and choose **Continue with Google** (or use the email + password sign-in, sign-up, and reset flow when `EMAIL_AUTH=true` and Supabase Email confirmation are enabled). The API verifies the Supabase session, confirmed email (`email_confirmed_at`), and allowed providers (`app_metadata.providers` / `app_metadata.provider`) on every request—allowing `google` (including email-first accounts that later linked Google so they are not locked out when `EMAIL_AUTH` is unset), and `email`-only accounts only when `EMAIL_AUTH=true`. On the client, `GET /api/auth/config` dynamically returns `{ emailAuth, multiUser }` with `Cache-Control: private, no-store` (no secrets or PII) so the sign-in UI stays aligned with server flags. For open sign-up, allow new users in Supabase and make sure the Google OAuth **External** audience permits the intended users (published **In production**, or added as test accounts while in Testing mode). Verify with two accounts that each sees only its own data. Confirm that edits reach **Saved** and appear on a second device.

## Settings, backups, cleanup & reminders

Open **Settings** from the left navigation menu (bottom bar on mobile, or by clicking your profile card in the sidebar) for a category-organized workspace (**All sections**, **General & Profile**, **Integrations**, **Backups & Storage**, **Cleanup & Reminders**, and **Security & Privacy**).

- **Adaptive Light & Dark theme**: Choose **System**, **Light** (Warm Editorial Stone `#F7F6F3` & Terracotta `#C25E3A`), or **Dark** (Obsidian Studio `#0E1015` & Amber `#E5A23C`) inside **General & Profile**. Preferences persist locally per device and apply before paint to avoid flashes.
- **Installable PWA (strictly non-caching)**: Install LifeOS to your home screen or desktop via the quick-access **Install app** button in the header (when supported) or the platform guide under **General & Profile**. `public/sw.js` is strictly non-caching—`/api/` routes, planner data, and authentication tokens are never stored in CacheStorage or IndexedDB.
- **Integrations**: Use the **Integrations** section in **Settings** (or **Connections** on the Daily plan) to parse pasted confirmation emails into job drafts locally (optionally copied from `integrations/gmail`, with no Gmail OAuth token held in the web app) and export `.ics` focus blocks or opt into a dedicated `calendar.app.created` Google Calendar with session-only consent.
- **Reading list**: Every signed-in account can add, edit, filter, and track **Books**, **Blogs**, **Articles**, **Papers**, and **Other** reading items on the Daily plan (up to **200** items per plan, safe `http://`/`https://` URLs only, optional page progress and target-date daily pace, plus stale-edit protection). Reading items are included in both JSON and encrypted `.lifeos` backups. The original owner also keeps the private Harry Potter study tracker.
- **Storage meter**: Measures the serialized save payload against the **4.00 MiB** save limit, showing Day, Task, Job, Reading and Trash counts with amber warnings at 70% and red alerts at 85%.
- **Preview-before-restore**: Backup import lives exclusively inside **Settings** (never directly on the main dashboard header). Selecting a `.json` or `.lifeos` file validates it locally and displays a side-by-side comparison of Current vs Backup counts without writing to the server until you explicitly confirm. Restores are blocked if your plan changes, has unsaved edits, or is in conflict.
- **Plain JSON & encrypted `.lifeos` backups**: Download a plain JSON copy anytime via **Export** or **Settings**, or create a device-encrypted `.lifeos` archive in **Settings** using Web Crypto **AES-256-GCM** with **PBKDF2-SHA256 (600,000 iterations)** and a passphrase of at least 12 characters. Passphrases are never stored or sent to the server; if forgotten, the `.lifeos` file cannot be recovered. Downloaded backup files do not expire automatically—delete old local copies when no longer needed.
- **Cleanup safety**: Any backup containing `cleanup: "auto"` is downgraded to reminders (`"ask"`) on restore so restored tasks are never silently removed.
- **Device-only reminders**: Daily check-in reminders and optional browser notification opt-in are stored in `localStorage` on the current device only and never synced to the cloud.
- **Focus, AI & Weekly review**: Use **Plan my day** on the Daily plan or open the full-page **AI** view in the left navigation menu to budget and order tasks (with optional session-only OpenAI/Gemini/Grok ranking and local fallback), and review planned vs completed time and rollover counts in **Weekly plan**.

The importer expects a top-level `jobs` array and a `days` object keyed by ISO date. It ignores unrelated top-level flags, supplies `Unknown` for a missing job channel and preserves all daily entries in version 1 exports. It excludes unversioned legacy days and dated applications before **21 November 2026**. Undated applications remain. Import replaces the signed-in account's entire plan across devices. Each day accepts up to 100 tasks with unique UUIDs, titles of 1–200 characters and durations of 1–1440 whole minutes. A save request can be at most 4 MiB.

The app polls for changes about every ten seconds while idle. Pending edits live in memory. Wait for **Saved** before closing the tab. If another device saves first, choose **Download copy** to preserve your edits, then **Reload cloud plan** and reapply the changes you need. There is no automatic merge.

## Security & architecture honesty

- **Cloud storage & access control**: Each account's plan currently lives in a single PostgreSQL JSONB row protected by row-level security (`lifeos.owner_id`) and optimistic revision locking (`409` on stale writes). Every API request verifies the Supabase session, confirmed email (`email_confirmed_at`), and allowed provider identities via `app_metadata.providers` / `app_metadata.provider` (`google`, including email-first users who linked Google, or `email`-only strictly when `EMAIL_AUTH=true`). `user_metadata` is never trusted for identity or provider checks. Cloud rows are readable by the server runtime for schema validation and sync; only `.lifeos` backup files are encrypted client-side on your device (AES-256-GCM, PBKDF2-SHA256 with 600,000 iterations). See [database access & migration roadmap](prisma/README.md) for the planned per-record table migration.
- **Linked-provider support & `/api/auth/config`**: Checking `app_metadata.providers` ensures email-first users who later link Google keep access even when `EMAIL_AUTH` is disabled. `GET /api/auth/config` exposes only `{ emailAuth, multiUser }` booleans (`Cache-Control: private, no-store`, zero PII or secrets) so the sign-in screen reflects server configuration dynamically.
- **HTTP security headers**: `next.config.mjs` disables `X-Powered-By` and sets hardened headers on `/(.*)`:
  - `Content-Security-Policy` with `default-src 'self'`, `base-uri 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, scoped Google Identity / Supabase origins (plus the parsed `NEXT_PUBLIC_SUPABASE_URL` origin and WebSocket counterpart when configured), and AI provider endpoints (`'unsafe-eval'` is included in `script-src` only outside production).
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()`
- **Transport security**: Production traffic relies on standard HTTPS/TLS provided by the host and browser. End-to-end hybrid ML-KEM post-quantum transport coverage across browser, CDN, application runtime and database connections has not been verified and is not claimed.

## Rate limiting, firewall & monitoring

### `/api/plan` rate limiting

`/api/plan` applies separate fixed-window limits for read (`GET`) and write (`PUT`) requests, keyed per authenticated user or client IP fallback. Limits return HTTP `429` with `Retry-After` and `Cache-Control: private, no-store` headers.

| Variable | Default | Purpose |
| --- | --- | --- |
| `RATE_LIMIT_MAX_READS` | `120` | Maximum `GET /api/plan` requests per window |
| `RATE_LIMIT_MAX_WRITES` | `60` | Maximum `PUT /api/plan` requests per window |
| `RATE_LIMIT_WINDOW_SEC` | `60` | Fixed window duration in seconds |
| `UPSTASH_REDIS_REST_URL` | _(unset)_ | Optional Upstash Redis REST URL for shared cross-instance limiting |
| `UPSTASH_REDIS_REST_TOKEN` | _(unset)_ | Optional Upstash Redis REST token (used only when paired with a valid HTTPS URL) |

When both Upstash variables are configured, requests use the Upstash Redis REST `/pipeline` endpoint and **fail open** safely on timeouts, network errors, HTTP 5xx responses, or malformed payloads so a Redis outage does not lock out users. When unset, an in-memory per-instance fixed-window limiter is used as a bounded fallback.

### Staged Vercel Firewall WAF rate-limit rules

Use edge-level Vercel Firewall rate limiting to absorb abusive bursts before they reach the serverless function. Never mutate live firewall rules without explicit human approval; stage changes in `log` mode first and review traffic before enforcing:

```sh
# 1. Stage generous read/write rules in log mode (does not block traffic)
vercel firewall rules add "Rate limit plan reads" \
  --condition '{"type":"path","op":"eq","value":"/api/plan"}' \
  --condition '{"type":"method","op":"eq","value":"GET"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 600 \
  --rate-limit-keys ip \
  --rate-limit-action log \
  --yes

vercel firewall rules add "Rate limit plan writes" \
  --condition '{"type":"path","op":"eq","value":"/api/plan"}' \
  --condition '{"type":"method","op":"eq","value":"PUT"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 300 \
  --rate-limit-keys ip \
  --rate-limit-action log \
  --yes

# 2. Review staged diffs before publishing (human approval required)
vercel firewall diff
vercel firewall publish

# 3. Monitor matched traffic before enforcing
vercel firewall traffic list --since 24h --dimension rule --json

# 4. After confirming no false positives, switch to enforcement and re-publish (human approval required)
vercel firewall rules update "Rate limit plan reads" --rate-limit-action rate_limit --yes
vercel firewall rules update "Rate limit plan writes" --rate-limit-action rate_limit --yes
vercel firewall diff
vercel firewall publish
```

Adjust thresholds after reviewing production traffic; remember that Vercel Firewall counters are per region.

### Monitoring, custom metrics & error logging

- **Vercel Custom Metrics (`@vercel/functions`)**: `/api/plan` emits `lifeos.plan.request` (count `1`) and `lifeos.plan.duration_ms` (latency in ms) via `metric()`. Both are tagged strictly with bounded `{ method, outcome }` attributes (zero PII—no user IDs, emails, IPs, tokens, or payloads). Metric emission is synchronous and a safe no-op outside runtimes that support Custom Metrics.
- **Querying metrics**: After deploying and exercising `/api/plan` (requires Observability Plus on Pro/Enterprise), inspect and query metrics with the Vercel CLI:

  ```sh
  vc metrics schema
  vc metrics lifeos.plan.request --aggregation sum --group-by outcome --since 24h
  vc metrics lifeos.plan.duration_ms --aggregation p95 --group-by outcome --since 24h
  ```

- **Structured 5xx error logs**: Server-side 5xx errors in `/api/plan` are written as single-line non-PII JSON records (`event: "lifeos.plan.error"`, `level: "error"`, `method`, `stage`, `status`, `errorName`) without raw error messages, authorization headers, tokens, or email addresses.

## Continuous integration

GitHub Actions runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on pushes to `main` and on pull requests using least-privilege `contents: read` permissions and per-ref concurrency cancellation (`cancel-in-progress: true`):

- **`verify` (Node.js 22)**: `npm ci`, `npx prisma generate`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.
- **`semgrep` (`semgrep/semgrep:latest`)**: `semgrep --config rules.yml --error --metrics=off` (runs offline against repository rules with no cloud token or embedded secrets).

## Deploy on Vercel

After approval, import the private repository as a Next.js project. Use Node.js 24 and `npm run build`, which generates Prisma Client before building Next.js. Use a stable HTTPS origin for production. Set `APP_ORIGIN` to that origin and configure the same site and exact root redirect in Supabase. Configure the project URL, publishable key and owner email in Vercel. Rebuild after changing public variables.

Run `npx prisma migrate deploy` from a trusted administrative environment against the production database. Follow the [restricted role and account isolation instructions](prisma/README.md) before enabling `MULTI_USER=true`. Check migration history first if the database was provisioned outside Prisma. Use the restricted connection for `DATABASE_URL` on Vercel. If a direct URL is needed for client generation there, supply a direct connection with restricted privileges. Keep migration credentials separate. Use isolated databases and auth settings for previews.

### Production multi-user checklist

- Set `MULTI_USER=true` in the server environment (leave unset for single-user `OWNER_EMAIL` access).
- Optionally set `EMAIL_AUTH=true` only after enabling the Supabase **Email** provider with email confirmation required; otherwise leave unset for Google-only sign-in (email-first accounts that link Google remain supported via `app_metadata.providers`).
- Verify the Google OAuth consent screen uses an **External** audience published **In production** (not a Personal-use restricted client, which causes `Error 403: client_user_mismatch` for other users).
- Connect `DATABASE_URL` using the restricted `lifeos_planner` role (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`) with minimum table grants—never a superuser, service role, or table owner.
- Confirm the runtime `assertRlsRoleSafe` check passes: in production multi-user mode on non-loopback origins, `lib/server/planner.ts` queries `pg_roles` and fails closed if the active role has `rolsuper` or `rolbypassrls` (or if the lookup fails). `ALLOW_UNRESTRICTED_DB_ROLE=true` exists only as an explicit, non-recommended escape hatch.
- Verify `GET /api/auth/config` returns the expected `{ emailAuth, multiUser }` booleans with `Cache-Control: private, no-store`, and confirm responses carry `Content-Security-Policy` (`frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`.

After deployment, verify sign-in and a save on the canonical domain. On a supported browser, use **Install app** or **Add to Home Screen**. The standalone window still needs a network connection for authentication and sync.

## Verify in isolation

Use a clean checkout with a fresh **disposable PostgreSQL database** for each browser run. The acceptance suite writes and replaces synthetic account plans. Never use a personal, shared or production database. The test server simulates Supabase on loopback and does not exercise real Google OAuth.

Install dependencies with `npm ci`. In an isolated shell, set both database URLs to the disposable database with migration access. Set the following values **before building** and keep them through the browser run. The public settings are compiled into the browser bundle. Never deploy this test build.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:35498"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "synthetic-test-only"
$env:OWNER_EMAIL = "owner@example.test"
$env:MULTI_USER = "true"
$env:APP_ORIGIN = "http://127.0.0.1:35497"

npx prisma generate
npx prisma migrate deploy
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The browser runner starts Next.js on port 35497 and the auth stub on 35498. Leave both ports free. Playwright uses installed Microsoft Edge by default. To use bundled Chromium, install it with `npx playwright install chromium` and set `E2E_CHANNEL` to `chromium`. The suite checks API authorization, account isolation, stale writes, Settings restore preview, Focus planner dialog, mobile and desktop sync, custom tasks, job creation and the manifest. Repeat with `MULTI_USER` unset to check single-user restrictions. Verify real OAuth separately on your own configured origin.
