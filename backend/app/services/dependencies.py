"""Dependency graph operations.

Recursive SQL finds the part of the graph that matters (UNION keeps every walk
linear in the number of tasks, so dense graphs stay fast). Where a result
needs a longest path or a concrete path, the small subgraph is fetched with
SQL and finished in Python, because enumerating every path in SQL grows
exponentially with the number of alternative routes.
"""

from __future__ import annotations

from collections import deque
from datetime import date, timedelta

import psycopg
from fastapi import HTTPException, status

# Is ``target`` reachable from ``start`` by following prerequisite links?
_REACHABLE_SQL = """
    WITH RECURSIVE reach (task_id) AS (
        SELECT d.depends_on_task_id FROM task_dependency d WHERE d.task_id = %(start)s
      UNION
        SELECT d.depends_on_task_id
        FROM task_dependency d JOIN reach r ON d.task_id = r.task_id
    )
    SELECT EXISTS (SELECT 1 FROM reach WHERE task_id = %(target)s) AS found
"""

# Prerequisite links inside the part of the graph reachable from ``start``.
_UPSTREAM_EDGES_SQL = """
    WITH RECURSIVE reach (task_id) AS (
        SELECT %(start)s::bigint
      UNION
        SELECT d.depends_on_task_id
        FROM task_dependency d JOIN reach r ON d.task_id = r.task_id
    )
    SELECT d.task_id, d.depends_on_task_id
    FROM task_dependency d
    WHERE d.task_id IN (SELECT task_id FROM reach)
    ORDER BY d.task_id, d.depends_on_task_id
"""


def _shortest_path(edges: list[dict], start: int, target: int) -> list[int] | None:
    """Breadth-first search from ``start`` to ``target`` along prerequisite links."""
    nxt: dict[int, list[int]] = {}
    for e in edges:
        nxt.setdefault(e["task_id"], []).append(e["depends_on_task_id"])
    parent: dict[int, int | None] = {start: None}
    queue = deque([start])
    while queue:
        cur = queue.popleft()
        if cur == target:
            path = []
            node: int | None = cur
            while node is not None:
                path.append(node)
                node = parent[node]
            return path[::-1]
        for n in nxt.get(cur, []):
            if n not in parent:
                parent[n] = cur
                queue.append(n)
    return None


def find_cycle(conn: psycopg.Connection, task_id: int, depends_on_task_id: int) -> list[int] | None:
    """Return the cycle that ``task_id -> depends_on_task_id`` would close, or None.

    The result starts and ends with ``task_id``: [task, prerequisite, ..., task].
    """
    params = {"start": depends_on_task_id, "target": task_id}
    if not conn.execute(_REACHABLE_SQL, params).fetchone()["found"]:
        return None
    edges = conn.execute(_UPSTREAM_EDGES_SQL, {"start": depends_on_task_id}).fetchall()
    path = _shortest_path(edges, depends_on_task_id, task_id) or [depends_on_task_id, task_id]
    return [task_id, *path]


def _history(conn, task_id: int, user_id: int, change_type: str, field: str, old=None, new=None) -> None:
    conn.execute(
        """
        INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        (task_id, user_id, change_type, field, old, new),
    )


def add_dependency(
    conn: psycopg.Connection, project_id: int, task_id: int, depends_on_task_id: int, user_id: int
) -> None:
    if task_id == depends_on_task_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A task cannot depend on itself")
    rows = {
        r["task_id"]: r
        for r in conn.execute(
            "SELECT task_id, project_id, title, status FROM task WHERE task_id = ANY (%s)",
            ([task_id, depends_on_task_id],),
        ).fetchall()
    }
    task, prereq = rows.get(task_id), rows.get(depends_on_task_id)
    if task is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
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
    # A task that has already started (or finished) cannot suddenly wait on
    # unfinished work: that would leave it in progress while blocked.
    if task["status"] != "todo" and prereq["status"] != "done":
        state = "is already in progress" if task["status"] == "in_progress" else "is already done"
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"#{task_id} {state}, so it cannot depend on the unfinished task "
            f"#{depends_on_task_id} {prereq['title']}. Move it back to To do first.",
        )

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
    _history(
        conn,
        task_id,
        user_id,
        "dependency_added",
        "prerequisite",
        None,
        f"#{depends_on_task_id} {prereq['title']}",
    )


# Transitive prerequisites (direction 'up') or dependents ('down') with the
# shortest distance from the task. Rows are (task_id, depth) pairs, so UNION
# removes repeats and the walk is bounded by tasks x depth.
_CHAIN_SQL = {
    "up": """
        WITH RECURSIVE chain (task_id, depth) AS (
            SELECT d.depends_on_task_id, 1 FROM task_dependency d WHERE d.task_id = %(task_id)s
          UNION
            SELECT d.depends_on_task_id, c.depth + 1
            FROM task_dependency d JOIN chain c ON d.task_id = c.task_id
            WHERE c.depth < 500
        )
        SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
        FROM chain c JOIN task t ON t.task_id = c.task_id
        GROUP BY t.task_id, t.title, t.status
        ORDER BY depth, t.task_id
    """,
    "down": """
        WITH RECURSIVE chain (task_id, depth) AS (
            SELECT d.task_id, 1 FROM task_dependency d WHERE d.depends_on_task_id = %(task_id)s
          UNION
            SELECT d.task_id, c.depth + 1
            FROM task_dependency d JOIN chain c ON d.depends_on_task_id = c.task_id
            WHERE c.depth < 500
        )
        SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
        FROM chain c JOIN task t ON t.task_id = c.task_id
        GROUP BY t.task_id, t.title, t.status
        ORDER BY depth, t.task_id
    """,
}


def chain(conn: psycopg.Connection, task_id: int, direction: str) -> list[dict]:
    return conn.execute(_CHAIN_SQL[direction], {"task_id": task_id}).fetchall()


# Unfinished tasks downstream of the delayed task (done tasks stop the walk:
# finished work is not affected by a later delay).
_DOWNSTREAM_SQL = """
    WITH RECURSIVE down (task_id) AS (
        SELECT %(task_id)s::bigint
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
    LEFT JOIN app_user u ON u.user_id = t.assignee_id
"""

_EDGES_AMONG_SQL = """
    SELECT task_id, depends_on_task_id FROM task_dependency
    WHERE task_id = ANY (%(ids)s) AND depends_on_task_id = ANY (%(ids)s)
"""


def _topological(ids: list[int], edges: list[tuple[int, int]]) -> list[int]:
    """Kahn's algorithm; ``edges`` are (prerequisite, dependent) pairs."""
    indeg = {i: 0 for i in ids}
    out: dict[int, list[int]] = {i: [] for i in ids}
    for a, b in edges:
        out[a].append(b)
        indeg[b] += 1
    queue = deque(sorted(i for i in ids if indeg[i] == 0))
    order = []
    while queue:
        cur = queue.popleft()
        order.append(cur)
        for n in out[cur]:
            indeg[n] -= 1
            if indeg[n] == 0:
                queue.append(n)
    return order


def delay_impact(conn: psycopg.Connection, task_id: int, delay_days: int) -> list[dict]:
    """Project how a delay of ``delay_days`` past the task's deadline spreads downstream.

    The delayed task finishes ``delay_days`` after its deadline (after today
    when it has none). Every unfinished dependent cannot finish before an
    affected prerequisite finishes plus its own estimate; its projected finish
    is the later of that and its own deadline. Taking the maximum over all
    affected prerequisites in topological order gives the longest-path result.
    """
    today: date = conn.execute("SELECT current_date AS d").fetchone()["d"]
    tasks = {r["task_id"]: r for r in conn.execute(_DOWNSTREAM_SQL, {"task_id": task_id}).fetchall()}
    if task_id not in tasks:
        return []
    ids = list(tasks)
    edges = [
        (e["depends_on_task_id"], e["task_id"])
        for e in conn.execute(_EDGES_AMONG_SQL, {"ids": ids}).fetchall()
    ]
    parents: dict[int, list[int]] = {i: [] for i in ids}
    for a, b in edges:
        parents[b].append(a)

    root = tasks[task_id]
    root_date = root["deadline"] or today
    finish = {task_id: root_date + timedelta(days=delay_days)}
    baseline = {task_id: root_date}
    depth = {task_id: 0}
    for tid in _topological(ids, edges):
        if tid == task_id:
            continue
        ps = [p for p in parents[tid] if p in finish]
        if not ps:  # only reachable through a path that the walk excluded
            continue
        t = tasks[tid]
        earliest = max(finish[p] for p in ps) + timedelta(days=t["estimated_days"])
        earliest_baseline = max(baseline[p] for p in ps) + timedelta(days=t["estimated_days"])
        finish[tid] = max(earliest, t["deadline"]) if t["deadline"] else earliest
        baseline[tid] = max(earliest_baseline, t["deadline"]) if t["deadline"] else earliest_baseline
        depth[tid] = min(depth[p] for p in ps) + 1

    result = []
    for tid, d in depth.items():
        if tid == task_id:
            continue
        t = dict(tasks[tid])
        t["depth"] = d
        t["projected_finish"] = finish[tid]
        t["baseline_finish"] = baseline[tid]
        t["additional_delay_days"] = (finish[tid] - baseline[tid]).days
        t["slip_days"] = (finish[tid] - t["deadline"]).days if t["deadline"] else None
        t["misses_deadline"] = t["slip_days"] is not None and t["slip_days"] > 0
        result.append(t)
    result.sort(key=lambda r: (r["depth"], r["task_id"]))
    return result


def critical_path(conn: psycopg.Connection, project_id: int) -> dict:
    """Longest chain of unfinished work (sum of estimates) through the project's DAG.

    Archived tasks are deliberately not filtered out. An unfinished archived
    prerequisite still blocks the tasks that wait for it, so its estimate stays
    on the chain until it is completed or the link is removed, even though the
    board and the report summary counts ignore archived tasks.
    """
    tasks = {
        r["task_id"]: r
        for r in conn.execute(
            """
            SELECT task_id, title, status, deadline, estimated_days
            FROM task WHERE project_id = %s AND status <> 'done'
            """,
            (project_id,),
        ).fetchall()
    }
    if not tasks:
        return {"total_days": 0, "tasks": []}
    ids = list(tasks)
    edges = [
        (e["depends_on_task_id"], e["task_id"])
        for e in conn.execute(_EDGES_AMONG_SQL, {"ids": ids}).fetchall()
    ]
    parents: dict[int, list[int]] = {i: [] for i in ids}
    for a, b in edges:
        parents[b].append(a)
    best: dict[int, int] = {}
    prev: dict[int, int | None] = {}
    for tid in _topological(ids, edges):
        cand = [(best[p], p) for p in parents[tid] if p in best]
        if cand:
            # Highest total first; ties go to the lower task id for stable output.
            total, p = max(cand, key=lambda c: (c[0], -c[1]))
            best[tid], prev[tid] = total + tasks[tid]["estimated_days"], p
        else:
            best[tid], prev[tid] = tasks[tid]["estimated_days"], None
    end = max(best, key=lambda t: (best[t], -t))
    path = []
    node: int | None = end
    while node is not None:
        path.append(node)
        node = prev[node]
    return {
        "total_days": best[end],
        "tasks": [
            {k: tasks[t][k] for k in ("task_id", "title", "status", "deadline", "estimated_days")}
            for t in reversed(path)
        ],
    }
