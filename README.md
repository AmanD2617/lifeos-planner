# LifeOS

LifeOS is a private, single-owner planner built with Next.js, TypeScript, Tailwind, Radix UI, Supabase Auth and Prisma 6. Track daily practice, reading, exercise, Nidanos work, interviews, applications and follow-ups across devices.

## Run locally

Use Node.js 24 with npm, a Supabase project, a Google OAuth web client and a private PostgreSQL database. A Supabase-hosted database works. Run `npm ci` from the project root.

1. In Supabase Auth, enable Google and disable other sign-in methods and anonymous access. Copy the Google provider callback URL from Supabase into the Google client's authorized redirect URIs. Enter the Google client ID and secret in Supabase only.
2. Set the Supabase Site URL to the app's canonical URL and allow the exact redirect `http://localhost:3000/` for development. The app returns to the root of the origin where sign-in began. Start and finish sign-in in the same browser.
3. Set the variables below in your shell or a private, ignored `.env` in the project root. Prisma CLI and Next.js both need the database settings. Keep credentials, backups and personal data out of Git.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable key for that project |
| `OWNER_EMAIL` | Exact verified Google email of the sole owner |
| `APP_ORIGIN` | `http://localhost:3000` for local development |
| `DATABASE_URL` | Server-side PostgreSQL runtime connection |
| `DIRECT_URL` | Direct PostgreSQL connection for migrations |

4. Run these commands against the intended development database. The local connection can use the table owner. See [database access](prisma/README.md) for production separation of privileges.

```sh
npx prisma generate
npx prisma migrate deploy
npm run dev
```

5. Open [LifeOS](http://localhost:3000/) and choose **Continue with Google**. The API verifies the Supabase session, confirmed email and Google provider on every request. Other accounts may authenticate with Google but cannot read or change the plan. After the owner's first sign-in, you can disable new user sign-ups in Supabase. Confirm that edits reach **Saved** and appear on a second device.

## Back up and import

Download a JSON backup before replacing any data. Store it privately outside the repository. It contains plain text, including application notes. To migrate from an earlier planner, export its JSON separately and select that file in the dashboard's import control. Never paste planner data into source code or put a backup under `public/`.

The importer expects a top-level `jobs` array and a `days` object keyed by ISO date. It ignores unrelated top-level flags, supplies `Unknown` for a missing job channel and preserves all daily entries in version 1 exports. It excludes unversioned legacy days and dated applications before **21 November 2026**. Undated applications remain. Check the counts before confirming. Import replaces the whole cloud plan across devices. A save request can be at most 4 MiB.

The app polls for changes about every ten seconds while idle. Pending edits live in memory. Wait for **Saved** before closing the tab. If another device saves first, choose **Download copy** to preserve your edits, then **Reload cloud plan** and reapply the changes you need. There is no automatic merge.

## Deploy on Vercel

After approval, import the private repository as a Next.js project. Use Node.js 24 and `npm run build`, which generates Prisma Client before building Next.js. Use a stable HTTPS origin for production. Set `APP_ORIGIN` to that origin and configure the same site and exact root redirect in Supabase. Configure the project URL, publishable key and owner email in Vercel. Rebuild after changing public variables.

Run `npx prisma migrate deploy` from a trusted administrative environment against the production database. Use the verified owner's Supabase UUID to set up the [restricted runtime role and row-level policy](prisma/README.md). Use the restricted connection for `DATABASE_URL` on Vercel. If a direct URL is needed for client generation there, supply a direct connection with restricted privileges. Keep migration credentials separate. Use isolated databases and auth settings for previews.

After deployment, verify sign-in and a save on the canonical domain. On a supported browser, use **Install app** or **Add to Home Screen**. The standalone window still needs a network connection for authentication and sync.

## Verify in isolation

Use a clean checkout with a fresh **disposable PostgreSQL database** for each browser run. The acceptance suite writes and replaces a synthetic owner's plan. Never use a personal, shared or production database. The test server simulates Supabase on loopback and does not exercise real Google OAuth.

Install dependencies with `npm ci`. In an isolated shell, set both database URLs to the disposable database with migration access. Set the following values **before building** and keep them through the browser run. The public settings are compiled into the browser bundle. Never deploy this test build.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:35498"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "synthetic-test-only"
$env:OWNER_EMAIL = "owner@example.test"
$env:APP_ORIGIN = "http://127.0.0.1:35497"

npx prisma generate
npx prisma migrate deploy
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The browser runner starts Next.js on port 35497 and the auth stub on 35498. Leave both ports free. Playwright uses installed Microsoft Edge by default. To use bundled Chromium, install it with `npx playwright install chromium` and set `E2E_CHANNEL` to `chromium`. The suite checks API authorization, stale writes, mobile and desktop sync, job creation and the manifest. Verify real OAuth separately on your own configured origin.
