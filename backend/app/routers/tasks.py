from __future__ import annotations

from datetime import date

import psycopg
from fastapi import APIRouter, HTTPException, Query, status

from ..deps import DB, CurrentUser, project_access, task_project_id
from ..schemas import DependencyIn, Priority, Status, TaskIn, TaskPatch
from ..services import dependencies as dep_service

router = APIRouter(prefix="/api", tags=["tasks"])

# Task rows enriched with dependency state. Filters are appended as fixed SQL
# fragments; every value is passed as a bound parameter.
TASK_SELECT = """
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
"""

PRIORITY_ORDER = "CASE x.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END"


def _with_flags(row: dict) -> dict:
    row["is_blocked"] = row["status"] != "done" and row["open_prerequisite_count"] > 0
    return row


def fetch_task(conn: psycopg.Connection, task_id: int) -> dict:
    row = conn.execute(TASK_SELECT + " WHERE x.task_id = %s", (task_id,)).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    return _with_flags(row)


def _check_assignee(conn: psycopg.Connection, project_id: int, assignee_id: int | None) -> None:
    if assignee_id is None:
        return
    ok = conn.execute(
        "SELECT 1 FROM project_member WHERE project_id = %s AND user_id = %s",
        (project_id, assignee_id),
    ).fetchone()
    if ok is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Tasks can only be assigned to project members")


def _history(
    conn, task_id: int, user_id: int, change_type: str, field: str | None = None, old=None, new=None
) -> None:
    conn.execute(
        """
        INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        (
            task_id,
            user_id,
            change_type,
            field,
            None if old is None else str(old),
            None if new is None else str(new),
        ),
    )


def _username(conn, user_id: int | None) -> str | None:
    if user_id is None:
        return None
    row = conn.execute("SELECT username FROM app_user WHERE user_id = %s", (user_id,)).fetchone()
    return row["username"] if row else None


@router.get("/projects/{project_id}/tasks")
def list_tasks(
    project_id: int,
    user: CurrentUser,
    db: DB,
    status_: Status | None = Query(default=None, alias="status"),
    priority: Priority | None = None,
    assignee_id: int | None = None,
    unassigned: bool = False,
    blocked: bool | None = None,
    ready: bool | None = None,
    overdue: bool | None = None,
    due_within: int | None = Query(default=None, ge=0, le=365),
    no_deadline: bool = False,
    archived: bool = False,
    q: str | None = Query(default=None, max_length=100),
) -> list[dict]:
    where = ["x.project_id = %s", "(x.archived_at IS NOT NULL) = %s"]
    params: list = [project_id, archived]
    if status_:
        where.append("x.status = %s")
        params.append(status_)
    if priority:
        where.append("x.priority = %s")
        params.append(priority)
    if assignee_id is not None:
        where.append("x.assignee_id = %s")
        params.append(assignee_id)
    if unassigned:
        where.append("x.assignee_id IS NULL")
    if blocked is not None:
        where.append("(x.status <> 'done' AND x.open_prerequisite_count > 0) = %s")
        params.append(blocked)
    if ready is not None:
        # Ready: unfinished and every prerequisite is done, so work can start now.
        where.append("(x.status <> 'done' AND x.open_prerequisite_count = 0) = %s")
        params.append(ready)
    if overdue is not None:
        where.append("x.is_overdue = %s")
        params.append(overdue)
    if due_within is not None:
        # current_date follows APP_TIMEZONE, the same "today" as the overdue filter.
        where.append("x.deadline BETWEEN current_date AND current_date + %s")
        params.append(due_within)
    if no_deadline:
        where.append("x.deadline IS NULL")
    if q and q.strip():
        pattern = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(x.title ILIKE %s OR x.description ILIKE %s)")
        params += [pattern, pattern]
    sql = (
        TASK_SELECT
        + " WHERE "
        + " AND ".join(where)
        + f" ORDER BY {PRIORITY_ORDER}, x.deadline NULLS LAST, x.task_id"
    )
    with db.tx() as conn:
        project_access(conn, project_id, user)
        return [_with_flags(r) for r in conn.execute(sql, params).fetchall()]


@router.post("/projects/{project_id}/tasks", status_code=status.HTTP_201_CREATED)
def create_task(project_id: int, body: TaskIn, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user, lock=True)
        _check_assignee(conn, project_id, body.assignee_id)
        row = conn.execute(
            """
            INSERT INTO task (project_id, title, description, priority, assignee_id,
                              deadline, estimated_days, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING task_id
            """,
            (
                project_id,
                body.title,
                body.description,
                body.priority,
                body.assignee_id,
                body.deadline,
                body.estimated_days,
                user["user_id"],
            ),
        ).fetchone()
        task_id = row["task_id"]
        _history(conn, task_id, user["user_id"], "created", None, None, body.title)
        # A brand-new task has no dependents, so its prerequisites cannot form a cycle.
        for prereq_id in dict.fromkeys(body.depends_on):
            dep_service.add_dependency(conn, project_id, task_id, prereq_id, user["user_id"])
        return fetch_task(conn, task_id)


@router.get("/tasks/{task_id}")
def get_task(task_id: int, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user)
        task = fetch_task(conn, task_id)
        task["prerequisites"] = [
            _with_flags(r)
            for r in conn.execute(
                TASK_SELECT
                + """
                WHERE x.task_id IN (SELECT depends_on_task_id FROM task_dependency WHERE task_id = %s)
                ORDER BY x.task_id
                """,
                (task_id,),
            ).fetchall()
        ]
        task["dependents"] = [
            _with_flags(r)
            for r in conn.execute(
                TASK_SELECT
                + """
                WHERE x.task_id IN (SELECT task_id FROM task_dependency WHERE depends_on_task_id = %s)
                ORDER BY x.task_id
                """,
                (task_id,),
            ).fetchall()
        ]
        task["history"] = conn.execute(
            """
            SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
                   h.changed_at, u.username AS changed_by_username, u.full_name AS changed_by_name
            FROM task_history h
            LEFT JOIN app_user u ON u.user_id = h.changed_by
            WHERE h.task_id = %s
            ORDER BY h.changed_at DESC, h.history_id DESC
            """,
            (task_id,),
        ).fetchall()
        # Transitive prerequisites and dependents (recursive queries).
        task["all_prerequisites"] = dep_service.chain(conn, task_id, "up")
        task["all_dependents"] = dep_service.chain(conn, task_id, "down")
        return task


@router.patch("/tasks/{task_id}")
def update_task(task_id: int, body: TaskPatch, user: CurrentUser, db: DB) -> dict:
    changes = body.model_dump(exclude_unset=True)
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        # Serialize task writes with membership and dependency changes.
        project_access(conn, project_id, user, lock=True)
        current = conn.execute("SELECT * FROM task WHERE task_id = %s FOR UPDATE", (task_id,)).fetchone()

        for field in ("title", "status", "priority", "estimated_days", "description"):
            if field in changes and changes[field] is None:
                raise HTTPException(422, f"{field} cannot be empty")

        if "assignee_id" in changes:
            _check_assignee(conn, project_id, changes["assignee_id"])

        new_status = changes.get("status")
        if new_status in ("in_progress", "done") and current["status"] != new_status:
            open_prereqs = conn.execute(
                """
                SELECT p.task_id, p.title
                FROM task_dependency d JOIN task p ON p.task_id = d.depends_on_task_id
                WHERE d.task_id = %s AND p.status <> 'done'
                ORDER BY p.task_id
                """,
                (task_id,),
            ).fetchall()
            if open_prereqs:
                names = ", ".join(f"#{p['task_id']} {p['title']}" for p in open_prereqs)
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"This task is blocked by unfinished prerequisites: {names}",
                )

        # Reopening a finished task would leave already-started dependents
        # running on an unfinished prerequisite.
        if current["status"] == "done" and new_status not in (None, "done"):
            started = conn.execute(
                """
                SELECT t.task_id, t.title
                FROM task_dependency d JOIN task t ON t.task_id = d.task_id
                WHERE d.depends_on_task_id = %s AND t.status <> 'todo'
                ORDER BY t.task_id
                """,
                (task_id,),
            ).fetchall()
            if started:
                names = ", ".join(f"#{t['task_id']} {t['title']}" for t in started)
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"Cannot reopen this task: dependent tasks have already started ({names}). "
                    "Move them back to To do first.",
                )

        changed = {k: v for k, v in changes.items() if current[k] != v}
        if not changed:
            return fetch_task(conn, task_id)

        # Fixed column list; only the values come from the request.
        conn.execute(
            """
            UPDATE task SET
                title          = CASE WHEN %(set_title)s THEN %(title)s ELSE title END,
                description    = CASE WHEN %(set_description)s THEN %(description)s ELSE description END,
                status         = CASE WHEN %(set_status)s THEN %(status)s ELSE status END,
                priority       = CASE WHEN %(set_priority)s THEN %(priority)s ELSE priority END,
                assignee_id    = CASE WHEN %(set_assignee_id)s THEN %(assignee_id)s ELSE assignee_id END,
                deadline       = CASE WHEN %(set_deadline)s THEN %(deadline)s::date ELSE deadline END,
                estimated_days = CASE WHEN %(set_estimated_days)s THEN %(estimated_days)s ELSE estimated_days END,
                completed_at   = CASE WHEN %(set_status)s
                                      THEN (CASE WHEN %(status)s = 'done' THEN now() ELSE NULL END)
                                      ELSE completed_at END
            WHERE task_id = %(task_id)s
            """,
            {
                "task_id": task_id,
                **{
                    f"set_{f}": f in changed
                    for f in (
                        "title",
                        "description",
                        "status",
                        "priority",
                        "assignee_id",
                        "deadline",
                        "estimated_days",
                    )
                },
                "title": changed.get("title"),
                "description": changed.get("description"),
                "status": changed.get("status"),
                "priority": changed.get("priority"),
                "assignee_id": changed.get("assignee_id"),
                "deadline": changed.get("deadline"),
                "estimated_days": changed.get("estimated_days"),
            },
        )
        for field, new in changed.items():
            old = current[field]
            if field == "assignee_id":
                _history(
                    conn,
                    task_id,
                    user["user_id"],
                    "updated",
                    "assignee",
                    _username(conn, old),
                    _username(conn, new),
                )
            elif field == "description":
                _history(conn, task_id, user["user_id"], "updated", "description", None, None)
            else:
                _history(
                    conn,
                    task_id,
                    user["user_id"],
                    "updated",
                    field,
                    old.isoformat() if isinstance(old, date) else old,
                    new.isoformat() if isinstance(new, date) else new,
                )
        return fetch_task(conn, task_id)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_task(task_id: int, user: CurrentUser, db: DB) -> None:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user, lock=True)
        archived = conn.execute(
            """
            UPDATE task SET archived_at = now()
            WHERE project_id = %s AND task_id = %s AND archived_at IS NULL
            RETURNING archived_at
            """,
            (project_id, task_id),
        ).fetchone()
        if archived is not None:
            _history(
                conn,
                task_id,
                user["user_id"],
                "updated",
                "archived_at",
                new=archived["archived_at"].isoformat(),
            )


@router.post("/tasks/{task_id}/dependencies", status_code=status.HTTP_201_CREATED)
def add_dependency(task_id: int, body: DependencyIn, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user, lock=True)
        dep_service.add_dependency(conn, project_id, task_id, body.depends_on_task_id, user["user_id"])
        return fetch_task(conn, task_id)


@router.delete("/tasks/{task_id}/dependencies/{depends_on_task_id}")
def remove_dependency(task_id: int, depends_on_task_id: int, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user, lock=True)
        _remove_dependency(conn, task_id, depends_on_task_id, user["user_id"])
        return fetch_task(conn, task_id)


@router.patch("/tasks/{task_id}/dependencies/{depends_on_task_id}")
def replace_dependency(
    task_id: int, depends_on_task_id: int, body: DependencyIn, user: CurrentUser, db: DB
) -> dict:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user, lock=True)
        _remove_dependency(conn, task_id, depends_on_task_id, user["user_id"])
        dep_service.add_dependency(conn, project_id, task_id, body.depends_on_task_id, user["user_id"])
        return fetch_task(conn, task_id)


def _remove_dependency(conn, task_id: int, depends_on_task_id: int, user_id: int) -> None:
    removed = conn.execute(
        """
        DELETE FROM task_dependency d
        USING task p
        WHERE d.task_id = %s AND d.depends_on_task_id = %s AND p.task_id = d.depends_on_task_id
        RETURNING p.title
        """,
        (task_id, depends_on_task_id),
    ).fetchone()
    if removed is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dependency not found")
    _history(
        conn,
        task_id,
        user_id,
        "dependency_removed",
        "prerequisite",
        f"#{depends_on_task_id} {removed['title']}",
        None,
    )


@router.get("/tasks/{task_id}/impact")
def delay_impact(
    task_id: int,
    user: CurrentUser,
    db: DB,
    delay_days: int | None = Query(default=None, ge=0, le=365),
) -> dict:
    with db.tx() as conn:
        project_id = task_project_id(conn, task_id)
        project_access(conn, project_id, user)
        task = fetch_task(conn, task_id)
        if delay_days is None:
            delay_days = max(task["days_overdue"], 1)
        return {
            "task": task,
            "delay_days": delay_days,
            "affected": dep_service.delay_impact(conn, task_id, delay_days),
        }


@router.get("/me/tasks")
def my_tasks(user: CurrentUser, db: DB, include_done: bool = False) -> list[dict]:
    """Tasks assigned to the signed-in user across all of their projects."""
    sql = (
        TASK_SELECT
        + " WHERE x.assignee_id = %s AND x.archived_at IS NULL"
        + ("" if include_done else " AND x.status <> 'done'")
        + f" ORDER BY x.is_overdue DESC, x.deadline NULLS LAST, {PRIORITY_ORDER}, x.task_id"
    )
    with db.tx() as conn:
        return [_with_flags(r) for r in conn.execute(sql, (user["user_id"],)).fetchall()]


@router.get("/projects/{project_id}/activity")
def project_activity(
    project_id: int, user: CurrentUser, db: DB, limit: int = Query(default=50, ge=1, le=200)
) -> list[dict]:
    with db.tx() as conn:
        project_access(conn, project_id, user)
        return conn.execute(
            """
            SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
                   h.changed_at, t.task_id, t.title AS task_title,
                   u.username AS changed_by_username, u.full_name AS changed_by_name
            FROM task_history h
            JOIN task t ON t.task_id = h.task_id
            LEFT JOIN app_user u ON u.user_id = h.changed_by
            WHERE t.project_id = %s
            ORDER BY h.changed_at DESC, h.history_id DESC
            LIMIT %s
            """,
            (project_id, limit),
        ).fetchall()
