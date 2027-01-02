BEGIN;

CREATE TABLE IF NOT EXISTS public."CaptureToken" (
    "ownerId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CaptureToken_pkey" PRIMARY KEY ("ownerId")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CaptureToken_tokenHash_key"
    ON public."CaptureToken"("tokenHash");

ALTER TABLE public."CaptureToken" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."CaptureToken" FROM PUBLIC;

DO $migration$
BEGIN
    -- Supabase can assign default table privileges directly to these roles.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public."CaptureToken" FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public."CaptureToken" FROM authenticated;
    END IF;

    -- A fresh shadow database may lack the runtime role. In that case leave
    -- the table closed. Provision the role and repeat this script before use.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lifeos_planner') THEN
        GRANT SELECT, INSERT, UPDATE ("tokenHash", "createdAt"), DELETE ON public."CaptureToken" TO lifeos_planner;
        DROP POLICY IF EXISTS capture_token_owner ON public."CaptureToken";
        CREATE POLICY capture_token_owner ON public."CaptureToken"
            FOR ALL TO lifeos_planner
            USING (
                "ownerId" = NULLIF(current_setting('lifeos.owner_id', true), '')::uuid
                OR (
                    NULLIF(current_setting('lifeos.owner_id', true), '') IS NULL
                    AND "tokenHash" = NULLIF(current_setting('lifeos.capture_token_hash', true), '')
                )
            )
            WITH CHECK ("ownerId" = NULLIF(current_setting('lifeos.owner_id', true), '')::uuid);
    END IF;
END
$migration$;

COMMIT;
