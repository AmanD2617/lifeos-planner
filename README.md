# LifeOS

LifeOS is a personal planner built with Next.js, TypeScript, Tailwind, Radix UI, Supabase Auth and Prisma 6. Each verified Google account has a private plan. Add, edit, complete and remove tasks from daily and weekly views. The original owner also keeps the existing study roadmap.

## Run locally

Use Node.js 24 with npm, a Supabase project, a Google OAuth web client and a private PostgreSQL database. A Supabase-hosted database works. Run `npm ci` from the project root.

1. In Supabase Auth, enable Google and disable other sign-in methods and anonymous access. Copy the Google provider callback URL from Supabase into the Google client's authorized redirect URIs. Enter the Google client ID and secret in Supabase only.
2. Set the Supabase Site URL to the app's canonical URL and allow the exact redirect `http://localhost:3000/` for development. The app returns to the root of the origin where sign-in began. Start and finish sign-in in the same browser.
3. Set the variables below in your shell or a private, ignored `.env` in the project root. Prisma CLI and Next.js both need the database settings. Keep credentials, backups and personal data out of Git.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key for that project |
| `OWNER_EMAIL` | Verified Google email for the original roadmap. In single-user mode, only this account has access. |
| `MULTI_USER` | Server-only flag. Set to `true` to allow other verified Google accounts to start blank planners. Leave unset for single-user access. |
| `APP_ORIGIN` | `http://localhost:3000` for local development |
| `DATABASE_URL` | Server-side PostgreSQL runtime connection |
| `DIRECT_URL` | Direct PostgreSQL connection for migrations |

4. Run these commands against the intended development database. The local connection can use the table owner. See [database access](prisma/README.md) for production separation of privileges.

```sh
npx prisma generate
npx prisma migrate deploy
npm run dev
```

5. Open [LifeOS](http://localhost:3000/) and choose **Continue with Google**. The API verifies the Supabase session, confirmed email and Google provider on every request. For open sign-up, allow new users in Supabase and make sure the Google OAuth audience permits the intended users. While Google is in testing mode, access can be limited to test accounts. Verify with two accounts that each sees only its own data. Confirm that edits reach **Saved** and appear on a second device.

## Back up and import

Download a JSON backup before replacing any data. Store it privately outside the repository. It contains plain text, including application notes. To migrate from an earlier planner, export its JSON separately and select that file in the dashboard's import control. Never paste planner data into source code or put a backup under `public/`.

The importer expects a top-level `jobs` array and a `days` object keyed by ISO date. It ignores unrelated top-level flags, supplies `Unknown` for a missing job channel and preserves all daily entries in version 1 exports. It excludes unversioned legacy days and dated applications before **21 November 2026**. Undated applications remain. Check the counts before confirming. Import replaces the signed-in account's entire plan across devices. Version 1 backups include custom tasks and their completion state. They do not change which account gets the original roadmap. Each day accepts up to 100 tasks with unique UUIDs, titles of 1–200 characters and durations of 1–1440 whole minutes. A save request can be at most 4 MiB.

The app polls for changes about every ten seconds while idle. Pending edits live in memory. Wait for **Saved** before closing the tab. If another device saves first, choose **Download copy** to preserve your edits, then **Reload cloud plan** and reapply the changes you need. There is no automatic merge.

## Deploy on Vercel

After approval, import the private repository as a Next.js project. Use Node.js 24 and `npm run build`, which generates Prisma Client before building Next.js. Use a stable HTTPS origin for production. Set `APP_ORIGIN` to that origin and configure the same site and exact root redirect in Supabase. Configure the project URL, publishable key and owner email in Vercel. Rebuild after changing public variables.

Run `npx prisma migrate deploy` from a trusted administrative environment against the production database. Follow the [restricted role and account isolation instructions](prisma/README.md) before enabling `MULTI_USER=true`. Check migration history first if the database was provisioned outside Prisma. Use the restricted connection for `DATABASE_URL` on Vercel. If a direct URL is needed for client generation there, supply a direct connection with restricted privileges. Keep migration credentials separate. Use isolated databases and auth settings for previews.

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

The browser runner starts Next.js on port 35497 and the auth stub on 35498. Leave both ports free. Playwright uses installed Microsoft Edge by default. To use bundled Chromium, install it with `npx playwright install chromium` and set `E2E_CHANNEL` to `chromium`. The suite checks API authorization, account isolation, stale writes, mobile and desktop sync, custom tasks, job creation and the manifest. Repeat with `MULTI_USER` unset to check single-user restrictions. Verify real OAuth separately on your own configured origin.
