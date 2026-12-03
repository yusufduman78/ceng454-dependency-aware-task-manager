-- CENG454 core relational schema for PostgreSQL 16.
-- Adapted from the prototype schema in PR #14.
-- Apply to an empty database in a single transaction.

CREATE TABLE app_user (
    user_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      VARCHAR(40)  NOT NULL,
    full_name     VARCHAR(100) NOT NULL,
    password_hash TEXT         NOT NULL,
    role          VARCHAR(10)  NOT NULL DEFAULT 'regular',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT app_user_role_chk CHECK (role IN ('regular', 'admin')),
    CONSTRAINT app_user_username_format_chk CHECK (username ~ '^[a-z0-9_.]{3,40}$')
);
CREATE UNIQUE INDEX app_user_username_uq ON app_user (lower(username));

-- ---------------------------------------------------------------------------
-- Projects and membership
-- ---------------------------------------------------------------------------
CREATE TABLE project (
    project_id  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    description TEXT         NOT NULL DEFAULT '',
    owner_id    BIGINT       NOT NULL REFERENCES app_user (user_id) ON DELETE RESTRICT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT project_name_not_blank_chk CHECK (btrim(name) <> '')
);
CREATE INDEX project_owner_idx ON project (owner_id);

CREATE TABLE project_member (
    project_id BIGINT      NOT NULL REFERENCES project (project_id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL REFERENCES app_user (user_id) ON DELETE CASCADE,
    joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_member_user_idx ON project_member (user_id);

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
CREATE TABLE task (
    task_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id     BIGINT       NOT NULL REFERENCES project (project_id) ON DELETE CASCADE,
    title          VARCHAR(200) NOT NULL,
    description    TEXT         NOT NULL DEFAULT '',
    status         VARCHAR(12)  NOT NULL DEFAULT 'todo',
    priority       VARCHAR(10)  NOT NULL DEFAULT 'medium',
    assignee_id    BIGINT,
    deadline       DATE,
    estimated_days INTEGER      NOT NULL DEFAULT 1,
    created_by     BIGINT       REFERENCES app_user (user_id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    completed_at   TIMESTAMPTZ,
    archived_at    TIMESTAMPTZ,
    CONSTRAINT task_title_not_blank_chk CHECK (btrim(title) <> ''),
    CONSTRAINT task_status_chk   CHECK (status IN ('todo', 'in_progress', 'done')),
    CONSTRAINT task_priority_chk CHECK (priority IN ('low', 'medium', 'high', 'critical')),
    CONSTRAINT task_estimate_chk CHECK (estimated_days BETWEEN 1 AND 365),
    CONSTRAINT task_completed_chk CHECK ((status = 'done') = (completed_at IS NOT NULL)),
    -- Needed so dependency links can reference (project_id, task_id).
    CONSTRAINT task_project_task_uq UNIQUE (project_id, task_id),
    -- Tasks can be assigned only to members of the same project.
    -- When the member leaves, only the assignee column is cleared.
    CONSTRAINT task_assignee_member_fk FOREIGN KEY (project_id, assignee_id)
        REFERENCES project_member (project_id, user_id)
        ON DELETE SET NULL (assignee_id)
);
CREATE INDEX task_project_status_idx ON task (project_id, status);
CREATE INDEX task_assignee_idx ON task (assignee_id) WHERE assignee_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Dependencies: task_id waits for depends_on_task_id.
-- ---------------------------------------------------------------------------
CREATE TABLE task_dependency (
    project_id         BIGINT      NOT NULL,
    task_id            BIGINT      NOT NULL,
    depends_on_task_id BIGINT      NOT NULL,
    created_by         BIGINT      REFERENCES app_user (user_id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (task_id, depends_on_task_id),
    CONSTRAINT task_dependency_not_self_chk CHECK (task_id <> depends_on_task_id),
    -- Both ends must belong to the same project.
    CONSTRAINT task_dependency_task_fk FOREIGN KEY (project_id, task_id)
        REFERENCES task (project_id, task_id) ON DELETE CASCADE,
    CONSTRAINT task_dependency_prereq_fk FOREIGN KEY (project_id, depends_on_task_id)
        REFERENCES task (project_id, task_id) ON DELETE CASCADE
);
CREATE INDEX task_dependency_prereq_idx ON task_dependency (depends_on_task_id);

-- ---------------------------------------------------------------------------
-- Application-level change history for use by task write transactions
-- ---------------------------------------------------------------------------
CREATE TABLE task_history (
    history_id  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     BIGINT      NOT NULL REFERENCES task (task_id) ON DELETE CASCADE,
    changed_by  BIGINT      REFERENCES app_user (user_id) ON DELETE SET NULL,
    change_type VARCHAR(20) NOT NULL,
    field_name  VARCHAR(40),
    old_value   TEXT,
    new_value   TEXT,
    changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT task_history_type_chk CHECK (change_type IN
        ('created', 'updated', 'dependency_added', 'dependency_removed'))
);
CREATE INDEX task_history_task_idx ON task_history (task_id, changed_at DESC);

CREATE FUNCTION trg_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER task_set_updated_at
BEFORE UPDATE ON task
FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();
