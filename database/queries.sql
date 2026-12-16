-- =============================================================================
-- Dependency-Aware Task Manager: all database queries
-- CENG454 Database Applications, PostgreSQL 16
-- =============================================================================
--
-- This file collects every SQL statement the project uses in one place:
--
--   Part 1  Schema (DDL): tables, constraints, indexes, functions, triggers
--   Part 2  Predefined reporting views and indexes that administrators can
--           create or drop from the admin screen
--   Part 3  Application queries, grouped by feature and API endpoint
--   Part 4  Maintenance: database start-up, demo data, first administrator,
--           reset and upgrade
--
-- Where each statement lives in the source code:
--   database/schema.sql, auth-schema.sql, workflow-schema.sql   Part 1
--   backend/app/admin_objects.py                                Part 2
--   backend/app/deps.py, routers/*.py, services/dependencies.py Part 3
--   backend/app/main.py, db.py, seed.py, cli.py, database/reset.sql,
--   database/migrations/                                        Part 4
--
-- No ORM is used. Every query is written by hand, and the backend passes
-- values to PostgreSQL as bound parameters through psycopg (%s in Python).
-- Here each application query is written as a PREPARE statement, so the
-- parameters appear as $1, $2, ... with their types, and a comment above it
-- names the endpoint and what each parameter means. In the Python code the
-- same statement is executed with conn.execute(sql, params).
--
-- Running this file checks that every statement is valid. Run it against an
-- EMPTY database (for example dtm_test). Everything happens inside one
-- transaction that is rolled back at the end, so the database is left
-- unchanged:
--
--   psql -v ON_ERROR_STOP=1 -d dtm_test -f database/queries.sql
--
-- The application itself does not read this file. On first start the API
-- applies schema.sql, auth-schema.sql and workflow-schema.sql.
-- =============================================================================

\set ON_ERROR_STOP on
BEGIN;

-- =============================================================================
-- PART 1. SCHEMA (DDL)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1.1 Core tables: users, projects, members, tasks, dependencies, history
-- Source: database/schema.sql
-- -----------------------------------------------------------------------------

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

-- -----------------------------------------------------------------------------
-- 1.2 Sign-in sessions
-- Source: database/auth-schema.sql
-- -----------------------------------------------------------------------------

-- Apply after the core relational schema.
CREATE TABLE auth_session (
    token_digest BYTEA       PRIMARY KEY CHECK (octet_length(token_digest) = 32),
    user_id      BIGINT      NOT NULL REFERENCES app_user (user_id) ON DELETE CASCADE,
    expires_at   TIMESTAMPTZ NOT NULL
);

CREATE INDEX auth_session_user_idx ON auth_session (user_id);

-- -----------------------------------------------------------------------------
-- 1.3 Owner membership key and the cycle-prevention trigger
-- Source: database/workflow-schema.sql
-- The trigger walks the graph with a recursive query and rejects a new link
-- that would make a task wait, directly or indirectly, on itself.
-- -----------------------------------------------------------------------------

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

-- =============================================================================
-- PART 2. PREDEFINED REPORTING VIEWS AND INDEXES (admin screen)
-- Source: backend/app/admin_objects.py, used by backend/app/routers/admin.py
--
-- An administrator creates or drops these objects from the interface. The API
-- accepts only a name from this fixed catalog, so request data never reaches
-- the DDL text. Each view also has a fixed preview query.
-- =============================================================================

-- 2.1 View: task counts by status and completion percentage per project.
CREATE VIEW report_project_progress AS
SELECT p.project_id, p.name AS project_name, o.username AS owner,
       count(t.task_id) AS total_tasks,
       count(t.task_id) FILTER (WHERE t.status = 'todo') AS todo,
       count(t.task_id) FILTER (WHERE t.status = 'in_progress') AS in_progress,
       count(t.task_id) FILTER (WHERE t.status = 'done') AS done,
       COALESCE(round(100.0 * count(t.task_id) FILTER (WHERE t.status = 'done')
                      / NULLIF(count(t.task_id), 0), 1), 0) AS percent_done
FROM project p
JOIN app_user o ON o.user_id = p.owner_id
LEFT JOIN task t ON t.project_id = p.project_id AND t.archived_at IS NULL
GROUP BY p.project_id, p.name, o.username;

-- 2.2 View: open, overdue and estimated remaining work per user.
CREATE VIEW report_user_workload AS
SELECT u.user_id, u.username, u.full_name, u.role,
       count(DISTINCT m.project_id) AS projects,
       count(t.task_id) FILTER (WHERE t.status <> 'done') AS open_tasks,
       count(t.task_id) FILTER (WHERE t.status <> 'done'
                                AND t.deadline < current_date) AS overdue_tasks,
       COALESCE(sum(t.estimated_days) FILTER (WHERE t.status <> 'done'), 0)
           AS open_estimated_days
FROM app_user u
LEFT JOIN project_member m ON m.user_id = u.user_id
LEFT JOIN task t ON t.assignee_id = u.user_id AND t.project_id = m.project_id
                AND t.archived_at IS NULL
GROUP BY u.user_id, u.username, u.full_name, u.role;

-- 2.3 View: unfinished tasks waiting on at least one unfinished prerequisite.
CREATE VIEW report_blocked_tasks AS
SELECT t.task_id, t.title, p.name AS project_name, t.status, t.deadline,
       count(pre.task_id) AS open_prerequisites
FROM task t
JOIN project p ON p.project_id = t.project_id
JOIN task_dependency d ON d.task_id = t.task_id
JOIN task pre ON pre.task_id = d.depends_on_task_id AND pre.status <> 'done'
-- An archived prerequisite still blocks, so only the waiting task is filtered.
WHERE t.status <> 'done' AND t.archived_at IS NULL
GROUP BY t.task_id, t.title, p.name, t.status, t.deadline;

-- 2.4 View: unfinished tasks past their deadline, with days overdue.
CREATE VIEW report_overdue_tasks AS
SELECT t.task_id, t.title, p.name AS project_name, t.status, t.deadline,
       current_date - t.deadline AS days_overdue, u.username AS assignee
FROM task t
JOIN project p ON p.project_id = t.project_id
LEFT JOIN app_user u ON u.user_id = t.assignee_id
WHERE t.status <> 'done' AND t.deadline < current_date AND t.archived_at IS NULL;

-- 2.5 Preview queries (GET /api/admin/views/{name}).
SELECT * FROM report_project_progress LIMIT 200;
SELECT * FROM report_user_workload LIMIT 200;
SELECT * FROM report_blocked_tasks LIMIT 200;
SELECT * FROM report_overdue_tasks LIMIT 200;

-- 2.6 Indexes.
-- Partial index for overdue and upcoming-deadline reports.
CREATE INDEX idx_task_deadline_open ON task (deadline) WHERE status <> 'done';
-- Task board filtering by priority.
CREATE INDEX idx_task_priority ON task (project_id, priority);
-- Recent-activity administrative report.
CREATE INDEX idx_task_history_changed_at ON task_history (changed_at DESC);
-- Expression index for case-insensitive title lookups.
CREATE INDEX idx_task_title_lower ON task (lower(title));

-- 2.7 Drop statements (POST /api/admin/ddl/{name}/drop).
DROP VIEW IF EXISTS report_project_progress;
DROP VIEW IF EXISTS report_user_workload;
DROP VIEW IF EXISTS report_blocked_tasks;
DROP VIEW IF EXISTS report_overdue_tasks;
DROP INDEX IF EXISTS idx_task_deadline_open;
DROP INDEX IF EXISTS idx_task_priority;
DROP INDEX IF EXISTS idx_task_history_changed_at;
DROP INDEX IF EXISTS idx_task_title_lower;

-- 2.8 Which predefined objects exist now (shown in the admin catalog).
SELECT viewname FROM pg_views WHERE schemaname = 'public';
SELECT indexname FROM pg_indexes WHERE schemaname = 'public';

-- 2.9 Serialize administrative DDL, then confirm the caller is still an admin.
--     $1 = user_id of the administrator
SELECT pg_advisory_xact_lock(454, 2);
PREPARE admin_ddl_check_actor(bigint) AS
SELECT role FROM app_user WHERE user_id = $1 FOR SHARE;

-- =============================================================================
-- PART 3. APPLICATION QUERIES
-- Every statement below is sent by the FastAPI backend. Each one runs inside
-- the transaction of a single API request (READ COMMITTED isolation).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 3.1 Health check                                   backend/app/main.py
-- -----------------------------------------------------------------------------

-- GET /api/health: confirms the database answers.
SELECT 1;

-- -----------------------------------------------------------------------------
-- 3.2 Sessions and access control                    backend/app/deps.py
-- These run at the start of almost every request.
-- -----------------------------------------------------------------------------

-- Find the signed-in user from the SHA-256 digest of the bearer token.
-- $1 = token digest (32 bytes)
PREPARE current_user_by_token(bytea) AS
SELECT u.user_id, u.username, u.full_name, u.role
FROM auth_session s
JOIN app_user u ON u.user_id = s.user_id
WHERE s.token_digest = $1 AND s.expires_at > now();

-- Lock the project row before writes, so concurrent changes to the same
-- project (for example two dependency changes) run one after the other.
-- $1 = project_id
PREPARE lock_project(bigint) AS
SELECT project_id FROM project WHERE project_id = $1 FOR NO KEY UPDATE;

-- Load a project and whether the user is a member. The API answers 404 when
-- no row comes back, 403 when is_member is false, and 403 for owner-only
-- actions when owner_id is not the user.
-- $1 = user_id, $2 = project_id
PREPARE project_access(bigint, bigint) AS
SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at,
       EXISTS (SELECT 1 FROM project_member m
               WHERE m.project_id = p.project_id AND m.user_id = $1) AS is_member
FROM project p
WHERE p.project_id = $2;

-- Find which project a task belongs to (for /api/tasks/{task_id} routes).
-- $1 = task_id
PREPARE task_project_id(bigint) AS
SELECT project_id FROM task WHERE task_id = $1;

-- -----------------------------------------------------------------------------
-- 3.3 Authentication                                  backend/app/routers/auth.py
-- -----------------------------------------------------------------------------

-- POST /api/auth/login: read the account (password is checked in Python
-- with a salted hash).
-- $1 = username
PREPARE login_find_user(text) AS
SELECT user_id, username, full_name, role, password_hash
FROM app_user WHERE lower(username) = lower($1) FOR SHARE;

-- Start a session after login or registration. Only the token digest is
-- stored, never the token itself.
-- $1 = token digest, $2 = user_id, $3 = session length (e.g. '12 hours')
PREPARE start_session(bytea, bigint, interval) AS
INSERT INTO auth_session (token_digest, user_id, expires_at)
VALUES ($1, $2, now() + $3);

-- Housekeeping right after a new session: drop this user's expired sessions.
-- $1 = user_id
PREPARE delete_expired_sessions(bigint) AS
DELETE FROM auth_session WHERE user_id = $1 AND expires_at <= now();

-- POST /api/auth/register: create a regular account. The unique index on
-- lower(username) makes the insert do nothing for a taken name (API: 409).
-- $1 = username, $2 = full name, $3 = password hash
PREPARE register_user(text, text, text) AS
INSERT INTO app_user (username, full_name, password_hash, role)
VALUES ($1, $2, $3, 'regular')
ON CONFLICT (lower(username)) DO NOTHING
RETURNING user_id, username, full_name, role;

-- POST /api/auth/logout: end the current session.
-- $1 = token digest
PREPARE logout(bytea) AS
DELETE FROM auth_session WHERE token_digest = $1;

-- POST /api/auth/password: change password in three steps.
-- 1) Lock the user's row and read the current hash. $1 = user_id
PREPARE password_read_hash(bigint) AS
SELECT password_hash FROM app_user WHERE user_id = $1 FOR UPDATE;
-- 2) Store the new hash. $1 = new password hash, $2 = user_id
PREPARE password_update(text, bigint) AS
UPDATE app_user SET password_hash = $1 WHERE user_id = $2;
-- 3) Sign out every other session. $1 = user_id, $2 = current token digest
PREPARE password_end_other_sessions(bigint, bytea) AS
DELETE FROM auth_session WHERE user_id = $1 AND token_digest <> $2;

-- -----------------------------------------------------------------------------
-- 3.4 Projects and members                            backend/app/routers/projects.py
-- -----------------------------------------------------------------------------

-- GET /api/users?q=: find users to add to a project. The pattern is the
-- search text with %, _ and \ escaped, wrapped in % ... %.
-- $1 = pattern (used for both columns)
PREPARE search_users(text) AS
SELECT user_id, username, full_name
FROM app_user
WHERE username ILIKE $1 OR full_name ILIKE $1
ORDER BY username
LIMIT 20;

-- GET /api/projects: the signed-in user's projects with progress counts.
-- $1 = user_id
PREPARE list_my_projects(bigint) AS
SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at,
       o.username AS owner_username, o.full_name AS owner_name,
       (SELECT count(*) FROM project_member m WHERE m.project_id = p.project_id) AS member_count,
       count(t.task_id) AS task_count,
       count(t.task_id) FILTER (WHERE t.status = 'done') AS done_count,
       count(t.task_id) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue_count
FROM project p
JOIN app_user o ON o.user_id = p.owner_id
LEFT JOIN task t ON t.project_id = p.project_id AND t.archived_at IS NULL
WHERE EXISTS (SELECT 1 FROM project_member m
              WHERE m.project_id = p.project_id AND m.user_id = $1)
GROUP BY p.project_id, o.username, o.full_name
ORDER BY p.created_at DESC, p.project_id DESC;

-- POST /api/projects: create a project; the creator becomes owner and member.
-- Both inserts run in one transaction. The deferred foreign key
-- project_owner_member_fk is checked at COMMIT, after the member row exists.
-- $1 = name, $2 = description, $3 = owner user_id
PREPARE create_project(text, text, bigint) AS
INSERT INTO project (name, description, owner_id)
VALUES ($1, $2, $3)
RETURNING project_id, name, description, owner_id, created_at;
-- $1 = project_id, $2 = user_id (also used by the demo data and add member)
PREPARE add_project_member(bigint, bigint) AS
INSERT INTO project_member (project_id, user_id) VALUES ($1, $2);

-- GET /api/projects/{id}: one project's summary.
-- $1 = project_id
PREPARE get_project_summary(bigint) AS
SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at,
       o.username AS owner_username, o.full_name AS owner_name,
       (SELECT count(*) FROM project_member m WHERE m.project_id = p.project_id) AS member_count,
       count(t.task_id) AS task_count,
       count(t.task_id) FILTER (WHERE t.status = 'done') AS done_count,
       count(t.task_id) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue_count
FROM project p
JOIN app_user o ON o.user_id = p.owner_id
LEFT JOIN task t ON t.project_id = p.project_id AND t.archived_at IS NULL
WHERE p.project_id = $1
GROUP BY p.project_id, o.username, o.full_name;

-- GET /api/projects/{id}/members (also returned after member changes):
-- members with their number of open tasks, owner first.
-- $1 = project_id
PREPARE list_members(bigint) AS
SELECT u.user_id, u.username, u.full_name, m.joined_at,
       (u.user_id = p.owner_id) AS is_owner,
       count(t.task_id) FILTER (WHERE t.status <> 'done') AS open_task_count
FROM project_member m
JOIN app_user u ON u.user_id = m.user_id
JOIN project p ON p.project_id = m.project_id
LEFT JOIN task t ON t.project_id = m.project_id AND t.assignee_id = m.user_id
    AND t.archived_at IS NULL
WHERE m.project_id = $1
GROUP BY u.user_id, u.username, u.full_name, m.joined_at, p.owner_id
ORDER BY is_owner DESC, u.username;

-- PATCH /api/projects/{id} (owner only): a NULL value keeps the old one.
-- $1 = new name or NULL, $2 = new description or NULL, $3 = project_id
PREPARE update_project(text, text, bigint) AS
UPDATE project
SET name = COALESCE($1, name),
    description = COALESCE($2, description)
WHERE project_id = $3
RETURNING project_id, name, description, owner_id, created_at;

-- DELETE /api/projects/{id} (owner only). Members, tasks, dependencies and
-- history are removed by ON DELETE CASCADE.
-- $1 = project_id
PREPARE delete_project(bigint) AS
DELETE FROM project WHERE project_id = $1;

-- POST /api/projects/{id}/owner (owner only): give ownership to a member.
-- 1) The new owner must already be a member. $1 = project_id, $2 = user_id
PREPARE is_project_member(bigint, bigint) AS
SELECT 1 FROM project_member WHERE project_id = $1 AND user_id = $2;
-- 2) Change the owner. $1 = new owner user_id, $2 = project_id
PREPARE transfer_ownership(bigint, bigint) AS
UPDATE project SET owner_id = $1 WHERE project_id = $2;

-- POST /api/projects/{id}/members (owner only): add a member by username.
-- 1) Find the user. $1 = username
PREPARE find_user_by_username(text) AS
SELECT user_id FROM app_user WHERE lower(username) = lower($1);
-- 2) Add them; no row back means already a member (API: 409).
--    $1 = project_id, $2 = user_id
PREPARE add_member_if_new(bigint, bigint) AS
INSERT INTO project_member (project_id, user_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING
RETURNING user_id;

-- DELETE /api/projects/{id}/members/{user_id} (owner only).
-- 1) Record in task history that the member's tasks become unassigned.
--    $1 = acting user_id, $2 = project_id, $3 = removed member's user_id
PREPARE log_unassign_on_member_removal(bigint, bigint, bigint) AS
INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
SELECT t.task_id, $1, 'updated', 'assignee', u.username, NULL
FROM task t JOIN app_user u ON u.user_id = t.assignee_id
WHERE t.project_id = $2 AND t.assignee_id = $3;
-- 2) Remove the membership. The foreign key task_assignee_member_fk
--    (ON DELETE SET NULL (assignee_id)) clears the assignee on their tasks.
--    $1 = project_id, $2 = user_id
PREPARE remove_member(bigint, bigint) AS
DELETE FROM project_member WHERE project_id = $1 AND user_id = $2 RETURNING user_id;

-- -----------------------------------------------------------------------------
-- 3.5 Tasks                                           backend/app/routers/tasks.py
-- -----------------------------------------------------------------------------

-- "Task card" query (TASK_SELECT in the code). It returns each task with its
-- assignee, project name, prerequisite and dependent counts, and overdue
-- state. The routes below add a WHERE and ORDER BY to it. "Blocked" means
-- status <> 'done' AND open_prerequisite_count > 0.

-- Load one task (used after every task change). $1 = task_id
PREPARE fetch_task(bigint) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.task_id = $1;

-- GET /api/projects/{id}/tasks: the task board. The base filter is always
-- present; the ordering is priority, then deadline.
-- $1 = project_id, $2 = true for the archived list, false for the board
PREPARE list_tasks(bigint, boolean) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.project_id = $1 AND (x.archived_at IS NOT NULL) = $2
ORDER BY CASE x.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         x.deadline NULLS LAST, x.task_id;

-- Board filters. For each filter the user picks, the API appends one fixed
-- fragment with AND; only the value is a parameter:
--   ?status=          x.status = $n
--   ?priority=        x.priority = $n
--   ?assignee_id=     x.assignee_id = $n
--   ?unassigned=true  x.assignee_id IS NULL
--   ?blocked=         (x.status <> 'done' AND x.open_prerequisite_count > 0) = $n
--   ?ready=           (x.status <> 'done' AND x.open_prerequisite_count = 0) = $n
--   ?overdue=         x.is_overdue = $n
--   ?due_within=      x.deadline BETWEEN current_date AND current_date + $n
--   ?no_deadline=true x.deadline IS NULL
--   ?q=               (x.title ILIKE $n OR x.description ILIKE $n)
-- Example with every filter that takes a value:
-- $1 = project_id, $2 = archived, $3 = status, $4 = priority,
-- $5 = assignee_id, $6 = blocked, $7 = ready, $8 = overdue,
-- $9 = due within N days, $10 = search pattern
PREPARE list_tasks_filtered(bigint, boolean, text, text, bigint, boolean, boolean,
                            boolean, integer, text) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.project_id = $1 AND (x.archived_at IS NOT NULL) = $2
  AND x.status = $3
  AND x.priority = $4
  AND x.assignee_id = $5
  AND (x.status <> 'done' AND x.open_prerequisite_count > 0) = $6
  AND (x.status <> 'done' AND x.open_prerequisite_count = 0) = $7
  AND x.is_overdue = $8
  AND x.deadline BETWEEN current_date AND current_date + $9
  AND (x.title ILIKE $10 OR x.description ILIKE $10)
ORDER BY CASE x.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         x.deadline NULLS LAST, x.task_id;

-- An assignee must be a member of the task's project (create and update).
-- The same query as is_project_member in 3.4.
--   SELECT 1 FROM project_member WHERE project_id = $1 AND user_id = $2;

-- Write one row of task history (created, updated, dependency_added,
-- dependency_removed). Also used by services/dependencies.py.
-- $1 = task_id, $2 = acting user_id, $3 = change type, $4 = field name,
-- $5 = old value, $6 = new value
PREPARE insert_task_history(bigint, bigint, text, text, text, text) AS
INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
VALUES ($1, $2, $3, $4, $5, $6);

-- Username for the history of an assignee change. $1 = user_id
PREPARE username_by_id(bigint) AS
SELECT username FROM app_user WHERE user_id = $1;

-- POST /api/projects/{id}/tasks: create a task (status starts as 'todo').
-- Its prerequisites are then added with the dependency queries in 3.6.
-- $1 = project_id, $2 = title, $3 = description, $4 = priority,
-- $5 = assignee_id or NULL, $6 = deadline or NULL, $7 = estimated days,
-- $8 = creator user_id
PREPARE create_task(bigint, text, text, text, bigint, date, integer, bigint) AS
INSERT INTO task (project_id, title, description, priority, assignee_id,
                  deadline, estimated_days, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING task_id;

-- GET /api/tasks/{id}: task details.
-- Direct prerequisites (tasks this task waits for). $1 = task_id
PREPARE task_prerequisites(bigint) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.task_id IN (SELECT depends_on_task_id FROM task_dependency WHERE task_id = $1)
ORDER BY x.task_id;
-- Direct dependents (tasks that wait for this task). $1 = task_id
PREPARE task_dependents(bigint) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.task_id IN (SELECT task_id FROM task_dependency WHERE depends_on_task_id = $1)
ORDER BY x.task_id;
-- Change history, newest first. $1 = task_id
PREPARE task_history_list(bigint) AS
SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
       h.changed_at, u.username AS changed_by_username, u.full_name AS changed_by_name
FROM task_history h
LEFT JOIN app_user u ON u.user_id = h.changed_by
WHERE h.task_id = $1
ORDER BY h.changed_at DESC, h.history_id DESC;
-- The details page also shows all transitive prerequisites and dependents:
-- see chain_up and chain_down in 3.6.

-- PATCH /api/tasks/{id}: edit a task.
-- 1) Lock and read the current row. $1 = task_id
PREPARE lock_task(bigint) AS
SELECT * FROM task WHERE task_id = $1 FOR UPDATE;
-- 2) Moving to in_progress or done is refused while a prerequisite is
--    unfinished. $1 = task_id
PREPARE open_prerequisites(bigint) AS
SELECT p.task_id, p.title
FROM task_dependency d JOIN task p ON p.task_id = d.depends_on_task_id
WHERE d.task_id = $1 AND p.status <> 'done'
ORDER BY p.task_id;
-- 3) Reopening a done task is refused while a dependent has started.
--    $1 = task_id
PREPARE started_dependents(bigint) AS
SELECT t.task_id, t.title
FROM task_dependency d JOIN task t ON t.task_id = d.task_id
WHERE d.depends_on_task_id = $1 AND t.status <> 'todo'
ORDER BY t.task_id;
-- 4) Update only the fields that changed. The column list is fixed; each
--    set_* flag says whether that column takes the new value. completed_at
--    is set when the status becomes 'done' and cleared otherwise. The
--    trigger task_set_updated_at refreshes updated_at.
--    In the code these are named parameters (%(set_title)s, %(title)s, ...):
--    $1 = task_id,
--    $2  set_title,          $3  title,
--    $4  set_description,    $5  description,
--    $6  set_status,         $7  status,
--    $8  set_priority,       $9  priority,
--    $10 set_assignee_id,    $11 assignee_id,
--    $12 set_deadline,       $13 deadline,
--    $14 set_estimated_days, $15 estimated_days
PREPARE update_task(bigint, boolean, text, boolean, text, boolean, text, boolean, text,
                    boolean, bigint, boolean, date, boolean, integer) AS
UPDATE task SET
    title          = CASE WHEN $2 THEN $3 ELSE title END,
    description    = CASE WHEN $4 THEN $5 ELSE description END,
    status         = CASE WHEN $6 THEN $7 ELSE status END,
    priority       = CASE WHEN $8 THEN $9 ELSE priority END,
    assignee_id    = CASE WHEN $10 THEN $11 ELSE assignee_id END,
    deadline       = CASE WHEN $12 THEN $13::date ELSE deadline END,
    estimated_days = CASE WHEN $14 THEN $15 ELSE estimated_days END,
    completed_at   = CASE WHEN $6
                          THEN (CASE WHEN $7 = 'done' THEN now() ELSE NULL END)
                          ELSE completed_at END
WHERE task_id = $1;
-- 5) One insert_task_history row per changed field.

-- DELETE /api/tasks/{id}: archive (soft delete). The row stays, so its
-- dependency links and history are kept.
-- $1 = project_id, $2 = task_id
PREPARE archive_task(bigint, bigint) AS
UPDATE task SET archived_at = now()
WHERE project_id = $1 AND task_id = $2 AND archived_at IS NULL
RETURNING archived_at;

-- GET /api/me/tasks: tasks assigned to me in all my projects, overdue first.
-- The app drops the status condition when ?include_done=true.
-- $1 = user_id
PREPARE my_open_tasks(bigint) AS
SELECT * FROM (
    SELECT t.task_id, t.project_id, t.title, t.description, t.status, t.priority,
           t.assignee_id, a.username AS assignee_username, a.full_name AS assignee_name,
           t.deadline, t.estimated_days, t.created_at, t.updated_at, t.completed_at, t.archived_at,
           t.created_by, pr.name AS project_name,
           (SELECT count(*) FROM task_dependency d WHERE d.task_id = t.task_id)
               AS prerequisite_count,
           (SELECT count(*) FROM task_dependency d
              JOIN task p ON p.task_id = d.depends_on_task_id
             WHERE d.task_id = t.task_id AND p.status <> 'done')
               AS open_prerequisite_count,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS dependent_count,
           COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
           CASE WHEN t.status <> 'done' AND t.deadline < current_date
                THEN current_date - t.deadline ELSE 0 END AS days_overdue
    FROM task t
    JOIN project pr ON pr.project_id = t.project_id
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
) x
WHERE x.assignee_id = $1 AND x.archived_at IS NULL AND x.status <> 'done'
ORDER BY x.is_overdue DESC, x.deadline NULLS LAST,
         CASE x.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
         x.task_id;

-- GET /api/projects/{id}/activity: recent changes in a project.
-- $1 = project_id, $2 = row limit (1 to 200, default 50)
PREPARE project_activity(bigint, integer) AS
SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
       h.changed_at, t.task_id, t.title AS task_title,
       u.username AS changed_by_username, u.full_name AS changed_by_name
FROM task_history h
JOIN task t ON t.task_id = h.task_id
LEFT JOIN app_user u ON u.user_id = h.changed_by
WHERE t.project_id = $1
ORDER BY h.changed_at DESC, h.history_id DESC
LIMIT $2;

-- -----------------------------------------------------------------------------
-- 3.6 Dependencies and graph algorithms
--     backend/app/services/dependencies.py, routers/tasks.py
-- Recursive queries (WITH RECURSIVE) walk the dependency graph. UNION, not
-- UNION ALL, drops repeated rows, so each walk visits a task at most once.
-- -----------------------------------------------------------------------------

-- POST /api/tasks/{id}/dependencies (also task creation and PATCH .../{dep}).
-- 1) Load both tasks. $1 = array of the two task ids
PREPARE dependency_load_tasks(bigint[]) AS
SELECT task_id, project_id, title, status FROM task WHERE task_id = ANY ($1);
-- 2) Refuse a duplicate link. $1 = task_id, $2 = prerequisite task_id
PREPARE dependency_exists(bigint, bigint) AS
SELECT 1 FROM task_dependency WHERE task_id = $1 AND depends_on_task_id = $2;
-- 3) Cycle check: starting from the new prerequisite and following
--    prerequisite links, can we reach the task itself? If yes, the new link
--    would close a cycle.
--    In the code: %(start)s = prerequisite, %(target)s = task.
--    $1 = start (prerequisite task_id), $2 = target (task_id)
PREPARE dependency_would_cycle(bigint, bigint) AS
WITH RECURSIVE reach (task_id) AS (
    SELECT d.depends_on_task_id FROM task_dependency d WHERE d.task_id = $1
  UNION
    SELECT d.depends_on_task_id
    FROM task_dependency d JOIN reach r ON d.task_id = r.task_id
)
SELECT EXISTS (SELECT 1 FROM reach WHERE task_id = $2) AS found;
-- 4) If there is a cycle, fetch the links upstream of the prerequisite; the
--    shortest cycle path is found from them in Python (breadth-first search)
--    and shown to the user. $1 = prerequisite task_id
PREPARE upstream_edges(bigint) AS
WITH RECURSIVE reach (task_id) AS (
    SELECT $1::bigint
  UNION
    SELECT d.depends_on_task_id
    FROM task_dependency d JOIN reach r ON d.task_id = r.task_id
)
SELECT d.task_id, d.depends_on_task_id
FROM task_dependency d
WHERE d.task_id IN (SELECT task_id FROM reach)
ORDER BY d.task_id, d.depends_on_task_id;
--    Titles for the tasks on the cycle. $1 = array of task ids
PREPARE task_titles(bigint[]) AS
SELECT task_id, title FROM task WHERE task_id = ANY ($1);
-- 5) Insert the link. The trigger task_dependency_no_cycle repeats the cycle
--    check inside the database as a last line of defence, and the composite
--    foreign keys keep both tasks in the same project.
--    $1 = project_id, $2 = task_id, $3 = prerequisite task_id, $4 = user_id
PREPARE insert_dependency(bigint, bigint, bigint, bigint) AS
INSERT INTO task_dependency (project_id, task_id, depends_on_task_id, created_by)
VALUES ($1, $2, $3, $4);
-- 6) insert_task_history with change type 'dependency_added'.

-- DELETE /api/tasks/{id}/dependencies/{dep}: remove a link and return the
-- prerequisite's title for the history row ('dependency_removed').
-- PATCH .../dependencies/{dep} replaces a link: this delete, then the add steps.
-- $1 = task_id, $2 = prerequisite task_id
PREPARE remove_dependency(bigint, bigint) AS
DELETE FROM task_dependency d
USING task p
WHERE d.task_id = $1 AND d.depends_on_task_id = $2 AND p.task_id = d.depends_on_task_id
RETURNING p.title;

-- GET /api/tasks/{id}: all transitive prerequisites with their distance.
-- depth < 500 is a safety limit. $1 = task_id
PREPARE chain_up(bigint) AS
WITH RECURSIVE chain (task_id, depth) AS (
    SELECT d.depends_on_task_id, 1 FROM task_dependency d WHERE d.task_id = $1
  UNION
    SELECT d.depends_on_task_id, c.depth + 1
    FROM task_dependency d JOIN chain c ON d.task_id = c.task_id
    WHERE c.depth < 500
)
SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
FROM chain c JOIN task t ON t.task_id = c.task_id
GROUP BY t.task_id, t.title, t.status
ORDER BY depth, t.task_id;

-- GET /api/tasks/{id}: all transitive dependents with their distance.
-- $1 = task_id
PREPARE chain_down(bigint) AS
WITH RECURSIVE chain (task_id, depth) AS (
    SELECT d.task_id, 1 FROM task_dependency d WHERE d.depends_on_task_id = $1
  UNION
    SELECT d.task_id, c.depth + 1
    FROM task_dependency d JOIN chain c ON d.depends_on_task_id = c.task_id
    WHERE c.depth < 500
)
SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
FROM chain c JOIN task t ON t.task_id = c.task_id
GROUP BY t.task_id, t.title, t.status
ORDER BY depth, t.task_id;

-- GET /api/tasks/{id}/impact: delay impact analysis.
-- 1) Today's date in the team's time zone.
SELECT current_date AS d;
-- 2) The delayed task and every unfinished task downstream of it. Done tasks
--    stop the walk, because finished work is not affected by a later delay.
--    $1 = task_id
PREPARE downstream_unfinished(bigint) AS
WITH RECURSIVE down (task_id) AS (
    SELECT $1::bigint
  UNION
    SELECT c.task_id
    FROM down
    JOIN task_dependency d ON d.depends_on_task_id = down.task_id
    JOIN task c ON c.task_id = d.task_id AND c.status <> 'done'
)
SELECT t.task_id, t.title, t.status, t.priority, t.deadline, t.estimated_days,
       u.username AS assignee_username, u.full_name AS assignee_name
FROM down
JOIN task t ON t.task_id = down.task_id
LEFT JOIN app_user u ON u.user_id = t.assignee_id;
-- 3) The links among those tasks. Python then orders them topologically
--    (Kahn's algorithm) and pushes the delay forward along the longest path.
--    Also used for the critical path below. $1 = array of task ids
PREPARE edges_among(bigint[]) AS
SELECT task_id, depends_on_task_id FROM task_dependency
WHERE task_id = ANY ($1) AND depends_on_task_id = ANY ($1);

-- Critical path (project reports and graph): unfinished tasks of a project;
-- with edges_among, Python finds the longest chain of estimated days.
-- $1 = project_id
PREPARE critical_path_tasks(bigint) AS
SELECT task_id, title, status, deadline, estimated_days
FROM task WHERE project_id = $1 AND status <> 'done';

-- -----------------------------------------------------------------------------
-- 3.7 Project reports and dependency graph           backend/app/routers/reports.py
-- GET /api/projects/{id}/reports runs the five report queries below plus the
-- critical path. Archived tasks are left out of the counts.
-- -----------------------------------------------------------------------------

-- Summary: counts by status, overdue, unassigned, blocked, percent done and
-- remaining estimated days. $1 = project_id
PREPARE report_summary(bigint) AS
SELECT count(*) AS total,
       count(*) FILTER (WHERE t.status = 'todo') AS todo,
       count(*) FILTER (WHERE t.status = 'in_progress') AS in_progress,
       count(*) FILTER (WHERE t.status = 'done') AS done,
       count(*) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue,
       count(*) FILTER (WHERE t.status <> 'done' AND t.assignee_id IS NULL) AS unassigned,
       count(*) FILTER (
           WHERE t.status <> 'done' AND EXISTS (
               SELECT 1 FROM task_dependency d JOIN task p ON p.task_id = d.depends_on_task_id
               WHERE d.task_id = t.task_id AND p.status <> 'done')) AS blocked,
       COALESCE(round(100.0 * count(*) FILTER (WHERE t.status = 'done')
                      / NULLIF(count(*), 0), 1), 0) AS percent_done,
       COALESCE(sum(t.estimated_days) FILTER (WHERE t.status <> 'done'), 0) AS remaining_days
FROM task t
WHERE t.project_id = $1 AND t.archived_at IS NULL;

-- Workload per member, busiest first. $1 = project_id
PREPARE report_workload(bigint) AS
SELECT u.user_id, u.username, u.full_name,
       count(t.task_id) FILTER (WHERE t.status = 'todo') AS todo,
       count(t.task_id) FILTER (WHERE t.status = 'in_progress') AS in_progress,
       count(t.task_id) FILTER (WHERE t.status = 'done') AS done,
       count(t.task_id) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue,
       COALESCE(sum(t.estimated_days) FILTER (WHERE t.status <> 'done'), 0) AS open_estimated_days
FROM project_member m
JOIN app_user u ON u.user_id = m.user_id
LEFT JOIN task t ON t.project_id = m.project_id AND t.assignee_id = m.user_id
    AND t.archived_at IS NULL
WHERE m.project_id = $1
GROUP BY u.user_id, u.username, u.full_name
ORDER BY open_estimated_days DESC, u.full_name;

-- Blocked tasks with the unfinished prerequisites each one waits on, as a
-- JSON array. $1 = project_id
PREPARE report_blocked(bigint) AS
SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
       a.full_name AS assignee_name,
       json_agg(json_build_object('task_id', p.task_id, 'title', p.title, 'status', p.status)
                ORDER BY p.task_id) AS waiting_on
FROM task t
JOIN task_dependency d ON d.task_id = t.task_id
JOIN task p ON p.task_id = d.depends_on_task_id AND p.status <> 'done'
LEFT JOIN app_user a ON a.user_id = t.assignee_id
WHERE t.project_id = $1 AND t.status <> 'done' AND t.archived_at IS NULL
GROUP BY t.task_id, a.full_name
ORDER BY t.deadline NULLS LAST, t.task_id;

-- Overdue tasks with days overdue and how many tasks directly wait on each.
-- $1 = project_id
PREPARE report_overdue(bigint) AS
SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
       current_date - t.deadline AS days_overdue,
       a.full_name AS assignee_name,
       (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
           AS direct_dependents
FROM task t
LEFT JOIN app_user a ON a.user_id = t.assignee_id
WHERE t.project_id = $1 AND t.status <> 'done' AND t.deadline < current_date
  AND t.archived_at IS NULL
ORDER BY days_overdue DESC, t.task_id;

-- Tasks due in the next 7 days. $1 = project_id
PREPARE report_upcoming(bigint) AS
SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
       t.deadline - current_date AS days_left,
       a.full_name AS assignee_name
FROM task t
LEFT JOIN app_user a ON a.user_id = t.assignee_id
WHERE t.project_id = $1 AND t.status <> 'done' AND t.archived_at IS NULL
  AND t.deadline BETWEEN current_date AND current_date + 7
ORDER BY t.deadline, t.task_id;

-- GET /api/projects/{id}/graph: nodes and edges for the dependency graph.
-- Nodes, with overdue and blocked flags. $1 = project_id
PREPARE graph_nodes(bigint) AS
SELECT t.task_id, t.title, t.status, t.priority, t.deadline, t.estimated_days,
       t.archived_at,
       COALESCE(t.status <> 'done' AND t.deadline < current_date, false) AS is_overdue,
       (t.status <> 'done' AND EXISTS (
           SELECT 1 FROM task_dependency d JOIN task p ON p.task_id = d.depends_on_task_id
           WHERE d.task_id = t.task_id AND p.status <> 'done')) AS is_blocked
FROM task t WHERE t.project_id = $1 ORDER BY t.task_id;
-- Edges, drawn from prerequisite (source) to dependent (target).
-- $1 = project_id
PREPARE graph_edges(bigint) AS
SELECT depends_on_task_id AS source, task_id AS target
FROM task_dependency WHERE project_id = $1
ORDER BY task_id, depends_on_task_id;

-- -----------------------------------------------------------------------------
-- 3.8 Administration (admin role only)                backend/app/routers/admin.py
-- -----------------------------------------------------------------------------

-- GET /api/admin/users: every account with project and open task counts.
SELECT u.user_id, u.username, u.full_name, u.role, u.created_at,
       (SELECT count(*) FROM project_member m WHERE m.user_id = u.user_id) AS projects,
       (SELECT count(*) FROM project p WHERE p.owner_id = u.user_id) AS owned_projects,
       (SELECT count(*) FROM task t
         WHERE t.assignee_id = u.user_id AND t.status <> 'done'
           AND t.archived_at IS NULL) AS open_tasks
FROM app_user u
ORDER BY u.role, u.username;

-- PATCH /api/admin/users/{id}/role: change a user's role.
-- 1) Serialize role changes, so two admins cannot demote each other at once.
LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE;
-- 2) The caller must still be an admin. $1 = caller's user_id
PREPARE role_of_user(bigint) AS
SELECT role FROM app_user WHERE user_id = $1;
-- 3) Load the target user. $1 = target user_id
PREPARE role_target(bigint) AS
SELECT user_id, role FROM app_user WHERE user_id = $1;
-- 4) When demoting an admin, at least one admin must remain.
SELECT count(*) AS n FROM app_user WHERE role = 'admin';
-- 5) Save the new role. $1 = 'regular' or 'admin', $2 = target user_id
PREPARE change_role(text, bigint) AS
UPDATE app_user SET role = $1 WHERE user_id = $2
RETURNING user_id, username, full_name, role;

-- GET /api/admin/reports/overview: system-wide report.
-- Totals across the whole system.
SELECT (SELECT count(*) FROM app_user) AS users,
       (SELECT count(*) FROM app_user WHERE role = 'admin') AS admins,
       (SELECT count(*) FROM project) AS projects,
       (SELECT count(*) FROM task WHERE archived_at IS NULL) AS tasks,
       (SELECT count(*) FROM task
         WHERE status = 'done' AND archived_at IS NULL) AS done_tasks,
       (SELECT count(*) FROM task
         WHERE status <> 'done' AND deadline < current_date
           AND archived_at IS NULL) AS overdue_tasks,
       -- An archived prerequisite still blocks, so only the waiting task is filtered.
       (SELECT count(DISTINCT d.task_id)
          FROM task_dependency d
          JOIN task t ON t.task_id = d.task_id AND t.status <> 'done'
                     AND t.archived_at IS NULL
          JOIN task p ON p.task_id = d.depends_on_task_id AND p.status <> 'done')
           AS blocked_tasks,
       (SELECT count(*) FROM task_dependency) AS dependencies;
-- Progress of every project, most overdue first.
SELECT p.project_id, p.name, o.username AS owner,
       (SELECT count(*) FROM project_member m WHERE m.project_id = p.project_id) AS members,
       count(t.task_id) AS tasks,
       count(t.task_id) FILTER (WHERE t.status = 'done') AS done,
       count(t.task_id) FILTER (WHERE t.status <> 'done'
                                AND t.deadline < current_date) AS overdue,
       COALESCE(round(100.0 * count(t.task_id) FILTER (WHERE t.status = 'done')
                      / NULLIF(count(t.task_id), 0), 1), 0) AS percent_done
FROM project p
JOIN app_user o ON o.user_id = p.owner_id
LEFT JOIN task t ON t.project_id = p.project_id AND t.archived_at IS NULL
GROUP BY p.project_id, p.name, o.username
ORDER BY overdue DESC, tasks DESC, p.name;
-- The 25 most recent changes in any project.
SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
       h.changed_at, t.task_id, t.title AS task_title, p.name AS project_name,
       u.username AS changed_by_username
FROM task_history h
JOIN task t ON t.task_id = h.task_id
JOIN project p ON p.project_id = t.project_id
LEFT JOIN app_user u ON u.user_id = h.changed_by
ORDER BY h.changed_at DESC, h.history_id DESC
LIMIT 25;

-- The predefined views and indexes the admin can create or drop are in Part 2.

-- =============================================================================
-- PART 4. MAINTENANCE: START-UP, DEMO DATA, FIRST ADMIN, RESET, UPGRADE
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 4.1 Every new database connection                   backend/app/db.py
-- current_date and now() follow the team's time zone, not the server's.
-- $1 = time zone name, e.g. 'Europe/Istanbul'
-- -----------------------------------------------------------------------------
PREPARE set_timezone(text) AS
SELECT set_config('TimeZone', $1, false);

-- -----------------------------------------------------------------------------
-- 4.2 API start-up                                    backend/app/main.py
-- -----------------------------------------------------------------------------
-- Only one process creates the schema at a time.
SELECT pg_advisory_xact_lock(454, 1);
-- Is the schema already there?
SELECT to_regclass('public.app_user') IS NOT NULL AS ok;
-- Has the upgrade in database/README.md been applied? If not, start-up stops.
SELECT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'project_owner_member_fk'
      AND conrelid = 'public.project'::regclass) AS ok;
-- When the schema is missing, the API runs schema.sql, auth-schema.sql and
-- workflow-schema.sql (Part 1), then the demo data below if it is enabled.

-- -----------------------------------------------------------------------------
-- 4.3 Demo data                                       backend/app/seed.py
-- Six users (one in no project) and three projects with members, tasks,
-- history and dependencies; the third is a sandbox with one archived task.
-- Deadlines are relative to today. Uses add_project_member (3.4) and
-- insert_dependency (3.6) as well.
-- -----------------------------------------------------------------------------
-- $1 = username, $2 = full name, $3 = password hash, $4 = role
PREPARE seed_user(text, text, text, text) AS
INSERT INTO app_user (username, full_name, password_hash, role)
VALUES ($1, $2, $3, $4) RETURNING user_id;

-- $1 = name, $2 = description, $3 = owner user_id
PREPARE seed_project(text, text, bigint) AS
INSERT INTO project (name, description, owner_id) VALUES ($1, $2, $3) RETURNING project_id;

-- $1 = project_id, $2 = title, $3 = status, $4 = priority, $5 = assignee_id,
-- $6 = deadline, $7 = estimated days, $8 = creator user_id,
-- $9 = status again (decides completed_at)
PREPARE seed_task(bigint, text, text, text, bigint, date, integer, bigint, text) AS
INSERT INTO task (project_id, title, status, priority, assignee_id, deadline,
                  estimated_days, created_by, completed_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
        CASE WHEN $9 = 'done' THEN now() ELSE NULL END)
RETURNING task_id;

-- $1 = task_id, $2 = creator user_id, $3 = task title
PREPARE seed_task_created(bigint, bigint, text) AS
INSERT INTO task_history (task_id, changed_by, change_type, new_value)
VALUES ($1, $2, 'created', $3);

-- Earlier status, assignee and priority changes for the activity feed.
-- $1 = task_id, $2 = user_id, $3 = field, $4 = old value, $5 = new value
PREPARE seed_task_change(bigint, bigint, text, text, text) AS
INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
VALUES ($1, $2, 'updated', $3, $4, $5);

-- Archive the sandbox's archived task; its history row uses seed_task_change.
-- $1 = task_id
PREPARE seed_task_archive(bigint) AS
UPDATE task SET archived_at = now() WHERE task_id = $1 RETURNING archived_at;

-- -----------------------------------------------------------------------------
-- 4.4 First administrator: python -m app.cli create-admin
--                                                     backend/app/cli.py
-- -----------------------------------------------------------------------------
LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE;
-- Refuse when an administrator already exists.
SELECT 1 FROM app_user WHERE role = 'admin' LIMIT 1;
-- $1 = username, $2 = full name, $3 = password hash
PREPARE create_admin(text, text, text) AS
INSERT INTO app_user (username, full_name, password_hash, role)
VALUES ($1, $2, $3, 'admin')
ON CONFLICT (lower(username)) DO NOTHING
RETURNING user_id;

-- -----------------------------------------------------------------------------
-- 4.5 Upgrade of an older database
--     database/migrations/001-add-task-archive.sql and 002-integrate-prototype.sql
-- The full script (with psql \if steps) is in database/migrations/. These are
-- its SQL statements; on a fresh schema they change nothing.
-- -----------------------------------------------------------------------------
-- 001: add the archive column.
ALTER TABLE task ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- 002: replace stored session tokens with their SHA-256 digests.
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

-- 002: make every project owner a member.
INSERT INTO project_member (project_id, user_id)
SELECT project_id, owner_id FROM project
ON CONFLICT DO NOTHING;

-- 002: stop if existing links already contain a cycle.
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
-- 002 then applies workflow-schema.sql (Part 1.3) if it is missing.

-- -----------------------------------------------------------------------------
-- 4.6 Reset: python -m app.cli reset-db, and the integration tests
--                                                     database/reset.sql
-- Drops every application table. The views from Part 2 go with CASCADE.
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS task_history, task_dependency, task, project_member,
    project, auth_session, app_user CASCADE;
DROP FUNCTION IF EXISTS trg_task_dependency_no_cycle(), trg_set_updated_at();

-- Leave the database exactly as it was.
DEALLOCATE ALL;
ROLLBACK;
