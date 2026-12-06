"""Predefined reporting views and indexes that administrators can create or drop.

The statements are fixed, handwritten SQL. The API only accepts a name that
exists in this catalog, so no request data ever reaches the DDL text.
Keep database/README.md in sync with this file.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class AdminObject:
    name: str
    kind: str  # "view" or "index"
    title: str
    description: str
    create_sql: str
    drop_sql: str
    # Fixed query used to preview a view's rows (views only).
    preview_sql: str = ""


VIEWS: tuple[AdminObject, ...] = (
    AdminObject(
        name="report_project_progress",
        kind="view",
        title="Project progress",
        description="Task counts by status and completion percentage for every project.",
        create_sql="""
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
            GROUP BY p.project_id, p.name, o.username
        """,
        drop_sql="DROP VIEW IF EXISTS report_project_progress",
        preview_sql="SELECT * FROM report_project_progress LIMIT 200",
    ),
    AdminObject(
        name="report_user_workload",
        kind="view",
        title="User workload",
        description="Open, overdue and estimated remaining work per user across all projects.",
        create_sql="""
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
            GROUP BY u.user_id, u.username, u.full_name, u.role
        """,
        drop_sql="DROP VIEW IF EXISTS report_user_workload",
        preview_sql="SELECT * FROM report_user_workload LIMIT 200",
    ),
    AdminObject(
        name="report_blocked_tasks",
        kind="view",
        title="Blocked tasks",
        description="Unfinished tasks waiting on at least one unfinished prerequisite.",
        create_sql="""
            CREATE VIEW report_blocked_tasks AS
            SELECT t.task_id, t.title, p.name AS project_name, t.status, t.deadline,
                   count(pre.task_id) AS open_prerequisites
            FROM task t
            JOIN project p ON p.project_id = t.project_id
            JOIN task_dependency d ON d.task_id = t.task_id
            JOIN task pre ON pre.task_id = d.depends_on_task_id AND pre.status <> 'done'
            -- An archived prerequisite still blocks, so only the waiting task is filtered.
            WHERE t.status <> 'done' AND t.archived_at IS NULL
            GROUP BY t.task_id, t.title, p.name, t.status, t.deadline
        """,
        drop_sql="DROP VIEW IF EXISTS report_blocked_tasks",
        preview_sql="SELECT * FROM report_blocked_tasks LIMIT 200",
    ),
    AdminObject(
        name="report_overdue_tasks",
        kind="view",
        title="Overdue tasks",
        description="Unfinished tasks past their deadline, with days overdue and assignee.",
        create_sql="""
            CREATE VIEW report_overdue_tasks AS
            SELECT t.task_id, t.title, p.name AS project_name, t.status, t.deadline,
                   current_date - t.deadline AS days_overdue, u.username AS assignee
            FROM task t
            JOIN project p ON p.project_id = t.project_id
            LEFT JOIN app_user u ON u.user_id = t.assignee_id
            WHERE t.status <> 'done' AND t.deadline < current_date AND t.archived_at IS NULL
        """,
        drop_sql="DROP VIEW IF EXISTS report_overdue_tasks",
        preview_sql="SELECT * FROM report_overdue_tasks LIMIT 200",
    ),
)

INDEXES: tuple[AdminObject, ...] = (
    AdminObject(
        name="idx_task_deadline_open",
        kind="index",
        title="Open tasks by deadline",
        description="Partial index that speeds up overdue and upcoming-deadline reports.",
        create_sql="CREATE INDEX idx_task_deadline_open ON task (deadline) WHERE status <> 'done'",
        drop_sql="DROP INDEX IF EXISTS idx_task_deadline_open",
    ),
    AdminObject(
        name="idx_task_priority",
        kind="index",
        title="Tasks by project and priority",
        description="Speeds up task board filtering by priority.",
        create_sql="CREATE INDEX idx_task_priority ON task (project_id, priority)",
        drop_sql="DROP INDEX IF EXISTS idx_task_priority",
    ),
    AdminObject(
        name="idx_task_history_changed_at",
        kind="index",
        title="History by time",
        description="Speeds up the recent-activity administrative report.",
        create_sql="CREATE INDEX idx_task_history_changed_at ON task_history (changed_at DESC)",
        drop_sql="DROP INDEX IF EXISTS idx_task_history_changed_at",
    ),
    AdminObject(
        name="idx_task_title_lower",
        kind="index",
        title="Task title search",
        description="Expression index on lower(title) for case-insensitive lookups.",
        create_sql="CREATE INDEX idx_task_title_lower ON task (lower(title))",
        drop_sql="DROP INDEX IF EXISTS idx_task_title_lower",
    ),
)

CATALOG: dict[str, AdminObject] = {o.name: o for o in (*VIEWS, *INDEXES)}
