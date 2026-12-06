-- Apply after schema.sql and auth-schema.sql in the same transaction.
ALTER TABLE project
    ADD CONSTRAINT project_owner_member_fk FOREIGN KEY (project_id, owner_id)
    REFERENCES project_member (project_id, user_id) DEFERRABLE INITIALLY DEFERRED;

CREATE OR REPLACE FUNCTION trg_task_dependency_no_cycle() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    old_task_id BIGINT;
    old_prerequisite_id BIGINT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.project_id, NEW.task_id, NEW.depends_on_task_id)
            = (OLD.project_id, OLD.task_id, OLD.depends_on_task_id) THEN
            RETURN NEW;
        END IF;
        old_task_id := OLD.task_id;
        old_prerequisite_id := OLD.depends_on_task_id;
    END IF;

    -- Create a new row version to serialize graph writers. At stronger
    -- isolation levels, a writer with an older snapshot must retry.
    UPDATE project SET description = description WHERE project_id = NEW.project_id;

    IF EXISTS (
        WITH RECURSIVE reachable(task_id) AS (
            VALUES (NEW.depends_on_task_id)
            UNION
            SELECT d.depends_on_task_id
            FROM task_dependency d JOIN reachable r ON d.task_id = r.task_id
            WHERE d.project_id = NEW.project_id
              AND (d.task_id, d.depends_on_task_id)
                  IS DISTINCT FROM (old_task_id, old_prerequisite_id)
        )
        SELECT 1 FROM reachable WHERE task_id = NEW.task_id
    ) THEN
        RAISE EXCEPTION 'Dependency would create a cycle'
            USING ERRCODE = '23514', CONSTRAINT = 'task_dependency_no_cycle';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS task_dependency_no_cycle ON task_dependency;
CREATE TRIGGER task_dependency_no_cycle
BEFORE INSERT OR UPDATE ON task_dependency
FOR EACH ROW EXECUTE FUNCTION trg_task_dependency_no_cycle();
