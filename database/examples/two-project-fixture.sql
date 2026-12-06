\set ON_ERROR_STOP on

BEGIN;

INSERT INTO app_user (username, full_name, password_hash, role)
VALUES ('fixture_regular', 'Fixture Regular', 'fixture-only', 'regular')
RETURNING user_id AS regular_id
\gset

INSERT INTO app_user (username, full_name, password_hash, role)
VALUES ('fixture_admin', 'Fixture Admin', 'fixture-only', 'admin')
RETURNING user_id AS admin_id
\gset

INSERT INTO project (name, owner_id)
VALUES ('Course demo', :regular_id)
RETURNING project_id AS demo_project_id
\gset

INSERT INTO project (name, owner_id)
VALUES ('Reporting lab', :admin_id)
RETURNING project_id AS report_project_id
\gset

INSERT INTO project_member (project_id, user_id)
VALUES (:demo_project_id, :regular_id), (:report_project_id, :admin_id);

INSERT INTO task (project_id, title, assignee_id)
VALUES (:demo_project_id, 'Design schema', :regular_id)
RETURNING task_id AS schema_task_id
\gset

INSERT INTO task (project_id, title, assignee_id)
VALUES (:demo_project_id, 'Implement API', :regular_id)
RETURNING task_id AS api_task_id
\gset

INSERT INTO task (project_id, title, assignee_id)
VALUES (:report_project_id, 'Review audit configuration', :admin_id);

INSERT INTO task_dependency (project_id, task_id, depends_on_task_id)
VALUES (:demo_project_id, :api_task_id, :schema_task_id);

SET CONSTRAINTS ALL IMMEDIATE;

SELECT p.name AS project, t.title AS task, u.role AS assignee_role,
       prerequisite.title AS waits_for
FROM task AS t
JOIN project AS p ON p.project_id = t.project_id
JOIN app_user AS u ON u.user_id = t.assignee_id
LEFT JOIN task_dependency AS d ON d.task_id = t.task_id
LEFT JOIN task AS prerequisite ON prerequisite.task_id = d.depends_on_task_id
WHERE t.project_id IN (:demo_project_id, :report_project_id)
ORDER BY t.project_id, t.task_id;

ROLLBACK;
