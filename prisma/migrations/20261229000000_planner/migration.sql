BEGIN;

CREATE TABLE "public"."Planner" (
    "ownerId" UUID NOT NULL,
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "data" JSONB NOT NULL CHECK (jsonb_typeof("data") = 'object'),
    CONSTRAINT "Planner_pkey" PRIMARY KEY ("ownerId")
);

-- No browser policies. The server authenticates requests and scopes each query.
ALTER TABLE "public"."Planner" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."Planner" FROM PUBLIC;
DO $$
BEGIN
    -- Supabase can assign default table privileges directly to these roles.
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE "public"."Planner" FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE "public"."Planner" FROM authenticated;
    END IF;
END
$$;

COMMIT;
