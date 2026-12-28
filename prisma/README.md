# Planner database access

Use a private PostgreSQL database. Run `prisma migrate deploy` with `DIRECT_URL` set to the migration owner's direct connection. Prisma Client uses `DATABASE_URL` at runtime. Keep both URLs server-side. The migration enables row-level security and gives no access to Supabase browser roles.

For local development the table owner can also run the API. For production use a dedicated login with access only to the planner. After the first verified Google sign-in, copy the owner's UUID from Supabase Auth. As the database administrator, replace each `OWNER_UUID` below and run once in the target database. Set a unique password through your database console or the interactive psql password prompt before configuring the runtime connection. Keep the migration role separate.

```sql
BEGIN;
CREATE ROLE lifeos_planner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO lifeos_planner;
GRANT SELECT, INSERT, UPDATE ("revision", "data")
  ON public."Planner" TO lifeos_planner;
CREATE POLICY planner_server ON public."Planner"
  FOR ALL TO lifeos_planner
  USING ("ownerId" = 'OWNER_UUID'::uuid)
  WITH CHECK ("ownerId" = 'OWNER_UUID'::uuid);
COMMIT;
```

Grant database CONNECT separately if your database revokes the default public grant. Do not grant membership in this role to browser accounts. If the owner changes, review the policy UUID and `OWNER_EMAIL` together. Each account's plan is keyed to its own Supabase user UUID.
