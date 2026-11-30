"""Dependency graph operations implemented with recursive SQL."""

from __future__ import annotations

import psycopg
from fastapi import HTTPException, status

# Is ``target`` reachable from ``start`` by following prerequisite links?
# UNION (not UNION ALL) keeps the walk linear in the number of tasks.
_REACHABLE_SQL = """
    WITH RECURSIVE reach (task_id) AS (
        SELECT d.depends_on_task_id FROM task_dependency d WHERE d.task_id = %(start)s
      UNION
        SELECT d.depends_on_task_id
        FROM task_dependency d JOIN reach r ON d.task_id = r.task_id
    )
    SELECT EXISTS (SELECT 1 FROM reach WHERE task_id = %(target)s) AS found
"""

# Shortest prerequisite path from ``start`` to ``target`` (only run once a
# cycle is known to exist, to build a readable error message).
_PATH_SQL = """
    WITH RECURSIVE walk (task_id, path) AS (
        SELECT %(start)s::bigint, ARRAY[%(start)s::bigint]
      UNION ALL
        SELECT d.depends_on_task_id, w.path || d.depends_on_task_id
        FROM task_dependency d JOIN walk w ON d.task_id = w.task_id
        WHERE NOT d.depends_on_task_id = ANY (w.path)
          AND cardinality(w.path) < 200
    )
    SELECT path FROM walk WHERE task_id = %(target)s
    ORDER BY cardinality(path) LIMIT 1
"""


def find_cycle(conn: psycopg.Connection, task_id: int, depends_on_task_id: int) -> list[int] | None:
    """Return the cycle that ``task_id -> depends_on_task_id`` would close, or None."""
    params = {"start": depends_on_task_id, "target": task_id}
    if not conn.execute(_REACHABLE_SQL, params).fetchone()["found"]:
        return None
    row = conn.execute(_PATH_SQL, params).fetchone()
    path = row["path"] if row else [depends_on_task_id, task_id]
    return [task_id, *path]


def add_dependency(
    conn: psycopg.Connection, project_id: int, task_id: int, depends_on_task_id: int, user_id: int
) -> None:
    if task_id == depends_on_task_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A task cannot depend on itself")
    prereq = conn.execute(
        "SELECT project_id FROM task WHERE task_id = %s", (depends_on_task_id,)
    ).fetchone()
    if prereq is None or prereq["project_id"] != project_id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "The prerequisite must be a task in the same project"
        )
    exists = conn.execute(
        "SELECT 1 FROM task_dependency WHERE task_id = %s AND depends_on_task_id = %s",
        (task_id, depends_on_task_id),
    ).fetchone()
    if exists:
        raise HTTPException(status.HTTP_409_CONFLICT, "This dependency already exists")

    cycle = find_cycle(conn, task_id, depends_on_task_id)
    if cycle:
        titles = {
            r["task_id"]: r["title"]
            for r in conn.execute(
                "SELECT task_id, title FROM task WHERE task_id = ANY (%s)", (cycle,)
            ).fetchall()
        }
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            {
                "message": "This dependency would create a circular chain of tasks",
                "cycle": [{"task_id": t, "title": titles.get(t, "")} for t in cycle],
            },
        )

    conn.execute(
        """
        INSERT INTO task_dependency (project_id, task_id, depends_on_task_id, created_by)
        VALUES (%s, %s, %s, %s)
        """,
        (project_id, task_id, depends_on_task_id, user_id),
    )
    conn.execute(
        """
        INSERT INTO task_history (task_id, changed_by, change_type, field_name, new_value)
        VALUES (%s, %s, 'dependency_added', 'prerequisite', %s)
        """,
        (task_id, user_id, f"#{depends_on_task_id}"),
    )


# Downstream delay propagation. The delayed task finishes ``delay`` days after
# its deadline (or today when it has none). Each open dependent cannot finish
# before its prerequisite finishes plus its own estimate; the projected finish
# is the later of that and its own deadline. Taking MAX over all paths gives
# the longest-path result for the DAG.
_IMPACT_SQL = """
    WITH RECURSIVE impact (task_id, depth, projected_finish, path) AS (
        SELECT t.task_id, 0,
               (COALESCE(t.deadline, current_date) + %(delay)s)::date,
               ARRAY[t.task_id]
        FROM task t WHERE t.task_id = %(task_id)s
      UNION ALL
        SELECT c.task_id, i.depth + 1,
               GREATEST(c.deadline, i.projected_finish + c.estimated_days)::date,
               i.path || c.task_id
        FROM impact i
        JOIN task_dependency d ON d.depends_on_task_id = i.task_id
        JOIN task c ON c.task_id = d.task_id
        WHERE c.status <> 'done'
          AND NOT c.task_id = ANY (i.path)
          AND i.depth < 100
    ),
    agg AS (
        SELECT task_id, min(depth) AS depth, max(projected_finish) AS projected_finish
        FROM impact WHERE depth > 0
        GROUP BY task_id
    )
    SELECT t.task_id, t.title, t.status, t.priority, t.deadline, t.estimated_days,
           u.username AS assignee_username, u.full_name AS assignee_name,
           agg.depth, agg.projected_finish,
           CASE WHEN t.deadline IS NULL THEN NULL
                ELSE agg.projected_finish - t.deadline END AS slip_days
    FROM agg
    JOIN task t ON t.task_id = agg.task_id
    LEFT JOIN app_user u ON u.user_id = t.assignee_id
    ORDER BY agg.depth, t.task_id
"""


def delay_impact(conn: psycopg.Connection, task_id: int, delay_days: int) -> list[dict]:
    rows = conn.execute(_IMPACT_SQL, {"task_id": task_id, "delay": delay_days}).fetchall()
    for r in rows:
        r["misses_deadline"] = r["slip_days"] is not None and r["slip_days"] > 0
    return rows
