-- Run with psql against the existing application's database while the API is stopped.
\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(454, 1);
\ir 001-add-task-archive.sql

SELECT to_regclass('public.auth_session') IS NULL AS needs_auth_schema \gset
\if :needs_auth_schema
    \ir ../auth-schema.sql
\endif

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'public.auth_session'::regclass AND attname = 'token' AND NOT attisdropped
    ) THEN
        ALTER TABLE auth_session ADD COLUMN token_digest BYTEA;
        UPDATE auth_session SET token_digest = sha256(convert_to(rtrim(token), 'UTF8'));
        ALTER TABLE auth_session DROP COLUMN token;
        ALTER TABLE auth_session ADD PRIMARY KEY (token_digest);
        ALTER TABLE auth_session ADD CHECK (octet_length(token_digest) = 32);
    END IF;
END;
$$;

-- An owner may be missing from legacy memberships due to a prototype race.
INSERT INTO project_member (project_id, user_id)
SELECT project_id, owner_id FROM project
ON CONFLICT DO NOTHING;

LOCK TABLE task_dependency IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (
        WITH RECURSIVE reachable(task_id, prerequisite) AS (
            SELECT task_id, depends_on_task_id FROM task_dependency
            UNION
            SELECT r.task_id, d.depends_on_task_id
            FROM reachable r JOIN task_dependency d ON d.task_id = r.prerequisite
        )
        SELECT 1 FROM reachable WHERE task_id = prerequisite
    ) THEN
        RAISE EXCEPTION 'Remove existing dependency cycles before running this upgrade';
    END IF;
END;
$$;

SELECT NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_owner_member_fk'
        AND conrelid = 'public.project'::regclass
) AS needs_workflow_schema \gset
\if :needs_workflow_schema
    \ir ../workflow-schema.sql
\endif
COMMIT;
