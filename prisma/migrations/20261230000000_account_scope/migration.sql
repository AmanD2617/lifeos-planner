BEGIN;

ALTER TABLE public."Planner" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS planner_server ON public."Planner";

-- A fresh shadow database may lack the runtime role. In that case leave
-- the table closed. Provision the role and repeat this script before use.
DO $migration$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lifeos_planner') THEN
        CREATE POLICY planner_server ON public."Planner"
            FOR ALL TO lifeos_planner
            USING ("ownerId" = NULLIF(current_setting('lifeos.owner_id', true), '')::uuid)
            WITH CHECK ("ownerId" = NULLIF(current_setting('lifeos.owner_id', true), '')::uuid);
    END IF;
END
$migration$;

COMMIT;
