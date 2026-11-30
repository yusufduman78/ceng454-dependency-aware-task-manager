from __future__ import annotations

from fastapi import APIRouter

from ..deps import DB, CurrentUser, project_access

router = APIRouter(prefix="/api/projects/{project_id}", tags=["reports"])

_SUMMARY_SQL = """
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
    WHERE t.project_id = %s
"""

_WORKLOAD_SQL = """
    SELECT u.user_id, u.username, u.full_name,
           count(t.task_id) FILTER (WHERE t.status = 'todo') AS todo,
           count(t.task_id) FILTER (WHERE t.status = 'in_progress') AS in_progress,
           count(t.task_id) FILTER (WHERE t.status = 'done') AS done,
           count(t.task_id) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue,
           COALESCE(sum(t.estimated_days) FILTER (WHERE t.status <> 'done'), 0) AS open_estimated_days
    FROM project_member m
    JOIN app_user u ON u.user_id = m.user_id
    LEFT JOIN task t ON t.project_id = m.project_id AND t.assignee_id = m.user_id
    WHERE m.project_id = %s
    GROUP BY u.user_id, u.username, u.full_name
    ORDER BY open_estimated_days DESC, u.full_name
"""

_BLOCKED_SQL = """
    SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
           a.full_name AS assignee_name,
           json_agg(json_build_object('task_id', p.task_id, 'title', p.title, 'status', p.status)
                    ORDER BY p.task_id) AS waiting_on
    FROM task t
    JOIN task_dependency d ON d.task_id = t.task_id
    JOIN task p ON p.task_id = d.depends_on_task_id AND p.status <> 'done'
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
    WHERE t.project_id = %s AND t.status <> 'done'
    GROUP BY t.task_id, a.full_name
    ORDER BY t.deadline NULLS LAST, t.task_id
"""

_OVERDUE_SQL = """
    SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
           current_date - t.deadline AS days_overdue,
           a.full_name AS assignee_name,
           (SELECT count(*) FROM task_dependency d WHERE d.depends_on_task_id = t.task_id)
               AS direct_dependents
    FROM task t
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
    WHERE t.project_id = %s AND t.status <> 'done' AND t.deadline < current_date
    ORDER BY days_overdue DESC, t.task_id
"""

_UPCOMING_SQL = """
    SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
           t.deadline - current_date AS days_left,
           a.full_name AS assignee_name
    FROM task t
    LEFT JOIN app_user a ON a.user_id = t.assignee_id
    WHERE t.project_id = %s AND t.status <> 'done'
      AND t.deadline BETWEEN current_date AND current_date + 7
    ORDER BY t.deadline, t.task_id
"""

# Longest chain of unfinished work (sum of estimates) through the dependency
# graph: the project's critical path.
_CRITICAL_PATH_SQL = """
    WITH RECURSIVE open_task AS (
        SELECT task_id, title, estimated_days FROM task
        WHERE project_id = %(project_id)s AND status <> 'done'
    ),
    chain (task_id, path, total_days) AS (
        SELECT o.task_id, ARRAY[o.task_id], o.estimated_days
        FROM open_task o
        WHERE NOT EXISTS (
            SELECT 1 FROM task_dependency d JOIN open_task p ON p.task_id = d.depends_on_task_id
            WHERE d.task_id = o.task_id)
      UNION ALL
        SELECT o.task_id, c.path || o.task_id, c.total_days + o.estimated_days
        FROM chain c
        JOIN task_dependency d ON d.depends_on_task_id = c.task_id
        JOIN open_task o ON o.task_id = d.task_id
        WHERE NOT o.task_id = ANY (c.path) AND cardinality(c.path) < 200
    )
    SELECT path, total_days FROM chain
    ORDER BY total_days DESC, cardinality(path) DESC
    LIMIT 1
"""


@router.get("/reports")
def project_reports(project_id: int, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user)
        critical = conn.execute(_CRITICAL_PATH_SQL, {"project_id": project_id}).fetchone()
        critical_path = {"total_days": 0, "tasks": []}
        if critical:
            titles = {
                r["task_id"]: r
                for r in conn.execute(
                    "SELECT task_id, title, status, deadline FROM task WHERE task_id = ANY (%s)",
                    (critical["path"],),
                ).fetchall()
            }
            critical_path = {
                "total_days": critical["total_days"],
                "tasks": [titles[t] for t in critical["path"] if t in titles],
            }
        return {
            "summary": conn.execute(_SUMMARY_SQL, (project_id,)).fetchone(),
            "workload": conn.execute(_WORKLOAD_SQL, (project_id,)).fetchall(),
            "blocked": conn.execute(_BLOCKED_SQL, (project_id,)).fetchall(),
            "overdue": conn.execute(_OVERDUE_SQL, (project_id,)).fetchall(),
            "upcoming": conn.execute(_UPCOMING_SQL, (project_id,)).fetchall(),
            "critical_path": critical_path,
        }


@router.get("/graph")
def project_graph(project_id: int, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user)
        nodes = conn.execute(
            """
            SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
                   (t.status <> 'done' AND t.deadline < current_date) AS is_overdue,
                   (t.status <> 'done' AND EXISTS (
                       SELECT 1 FROM task_dependency d JOIN task p ON p.task_id = d.depends_on_task_id
                       WHERE d.task_id = t.task_id AND p.status <> 'done')) AS is_blocked
            FROM task t WHERE t.project_id = %s ORDER BY t.task_id
            """,
            (project_id,),
        ).fetchall()
        edges = conn.execute(
            """
            SELECT depends_on_task_id AS source, task_id AS target
            FROM task_dependency WHERE project_id = %s
            ORDER BY task_id, depends_on_task_id
            """,
            (project_id,),
        ).fetchall()
        return {"nodes": nodes, "edges": edges}
