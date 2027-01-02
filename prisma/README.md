# Planner account isolation

The API asks Supabase Auth to verify each bearer token. The verified account UUID determines the database row. Access checks inspect `email_confirmed_at` and server-controlled `app_metadata.providers` / `app_metadata.provider` (never `user_metadata`): `google` identities—including email-first users who later linked Google—are permitted, while `email`-only accounts require `EMAIL_AUTH=true`. With `MULTI_USER=true`, every confirmed eligible account has its own row. Otherwise only the eligible account matching `OWNER_EMAIL` is admitted. Keep this email configured in both modes to identify the original roadmap. On the client, `GET /api/auth/config` returns only `{ emailAuth, multiUser }` (`Cache-Control: private, no-store`) to keep the sign-in UI aligned with server flags without exposing PII or secrets.

The API applies a parameterized transaction-local `lifeos.owner_id` and an explicit UUID filter on every read and write. The policy denies access when the setting is absent or empty. Pool reuse is safe across commits and rollbacks because the setting lives only for the current transaction. A holder of the SQL password could set an arbitrary UUID. Keep this role and all database URLs exclusively on the server. Never give browser roles membership or expose an arbitrary SQL endpoint.

## Fresh database

Run the following once as the administrator before applying migrations. Set the password separately through a secure console or interactive psql password prompt. Use an administrator connection for migrations and the restricted role for the app.

```sql
CREATE ROLE lifeos_planner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO lifeos_planner;
```

Run `prisma migrate deploy` with the migration owner's direct connection in `DIRECT_URL`. After migration, grant the minimum table privileges.

```sql
GRANT SELECT, INSERT, UPDATE ("revision", "data") ON public."Planner" TO lifeos_planner;
GRANT SELECT, INSERT, UPDATE ("tokenHash", "createdAt"), DELETE ON public."CaptureToken" TO lifeos_planner;
```

### Capture token table (`public."CaptureToken"`)

`public."CaptureToken"` stores only the SHA-256 hash (`tokenHash`) of each account's bearer capture token alongside `ownerId` and `createdAt`—never the raw token. Row-level security uses the `capture_token_owner` policy for `lifeos_planner` with dual scoping:

- **Owner scope (`lifeos.owner_id`)**: Allows the signed-in account to read status, rotate (`INSERT` / `UPDATE ("tokenHash", "createdAt")`), or revoke (`DELETE`) its own row. Writes are permitted only when `lifeos.owner_id` matches `"ownerId"`.
- **Token-hash lookup scope (`lifeos.capture_token_hash`)**: When `lifeos.owner_id` is unset/empty, `SELECT` may match only the row whose `"tokenHash"` equals the transaction-local `lifeos.capture_token_hash` so `POST /api/capture` can resolve the owning account without exposing other rows.

Grant database CONNECT separately if revoked. If a shadow database lacks the runtime role, the scope migration leaves row security enabled with no runtime policy. If the role is provisioned later, reapply the account scope SQL after creating the role. Do not use an administrator, service role or table owner as the app login.

## Runtime RLS role check (`assertRlsRoleSafe`)

In multi-user production (`NODE_ENV=production`, `MULTI_USER=true`, and a non-loopback `APP_ORIGIN`), `lib/server/planner.ts` runs `assertRlsRoleSafe` before executing account-scoped queries. It checks `pg_roles` for the active database role using a parameterized query and **fails closed** if `rolsuper` or `rolbypassrls` is true, if no role row is returned, or if the role lookup errors. Always run production traffic as the restricted `lifeos_planner` role (`NOSUPERUSER NOBYPASSRLS`). Setting `ALLOW_UNRESTRICTED_DB_ROLE=true` bypasses this guard and is provided only as an explicit, non-recommended escape hatch.

## Production multi-user checklist

1. Connect `DATABASE_URL` as `lifeos_planner` (`NOSUPERUSER NOBYPASSRLS`) with minimum table grants and keep migration credentials in `DIRECT_URL` outside the runtime environment.
2. Confirm `assertRlsRoleSafe` passes with `MULTI_USER=true` (do not set `ALLOW_UNRESTRICTED_DB_ROLE`).
3. If enabling email + password auth, set `EMAIL_AUTH=true` and require email confirmation in Supabase Auth.
4. For Google Sign-In across multiple accounts, configure the Google OAuth consent screen with an **External** audience published **In production** (a Personal-use restricted client triggers `Error 403: client_user_mismatch` for other accounts).

## Existing owner-only database

1. Back up planner rows and record all grants, policies and migration history. Verify no other policies allow broader access. Confirm the runtime role neither owns the table nor bypasses row security. Confirm browser roles have no access.
2. Where the initial schema was installed through Supabase migrations, reconcile Prisma history first. Only after checking the existing table against the initial migration, baseline that initial migration with `prisma migrate resolve --applied 20261229000000_planner` if unrecorded. Do not recreate the table.
3. Deploy this API with open sign-up disabled. The existing owner policy still limits access during the transition. Drain older builds before applying the account scope migration. Old builds cannot set the scope, so they would read an empty planner after the switch.
4. Apply `20261230000000_account_scope` with migration credentials. This replaces only `planner_server` and keeps existing rows. Confirm `planner_server` is present, the restricted role can see only its scoped row and an unscoped connection sees no rows. Test the original account before opening access.
5. In an isolated environment, verify two accounts can independently save and reload without affecting each other. Verify stale writes fail. Once approved, enable `MULTI_USER=true` on the server and deploy. Ensure Google sign-in is available to the intended audience and disable unused sign-in methods.

## Rollback

For an immediate return to one account, disable `MULTI_USER` and redeploy the scoped API. Keep the scoped database policy. Existing user data stays intact. To roll back to a pre-scope API, first disable open access, drain all open-mode deployments and restore the previous owner-only policy from the saved definition within one transaction. Verify owner access before routing traffic to the older build. Preserve all rows and reconcile migration history before a future upgrade. Older clients may discard custom fields on save, so protect recent data with backups and avoid writes from older clients.

## Planned per-record migration roadmap

Currently each account's entire plan is persisted in a single `Planner` row (`ownerId`, `revision`, `data` JSONB) with a 4.00 MiB save payload cap and whole-plan optimistic concurrency (`409` conflict on stale revision). Completed-task cleanup, Trash retention and the Settings storage meter keep accounts safely within this envelope today.

The next storage milestone is a staged migration to normalized per-record tables (`PlannerDay`, `PlannerTask`, `JobApplication`, `PlannerTrash`) with the same transaction-local `lifeos.owner_id` RLS policy on every table:

1. **Dual-write & backfill**: Introduce normalized tables with `ownerId` + `updatedAt` + per-record `revision`, backfill from `Planner.data` inside an idempotent migration, and verify parity against existing JSONB snapshots.
2. **Per-record API routes**: Serve incremental reads/mutations (by date window or application ID) so edits on separate days or applications no longer conflict at the whole-plan level and multi-year history is no longer bounded by a single 4 MiB request.
3. **Backup compatibility**: Preserve `.json` and encrypted `.lifeos` export/restore compatibility by assembling and importing the same versioned `Plan` contract.
