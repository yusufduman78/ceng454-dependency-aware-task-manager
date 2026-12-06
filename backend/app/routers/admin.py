from __future__ import annotations

import textwrap

from fastapi import APIRouter, HTTPException, status

from ..admin_objects import CATALOG
from ..deps import DB, AdminUser
from ..schemas import RoleIn

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/users")
def list_users(admin: AdminUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        return conn.execute(
            """
            SELECT u.user_id, u.username, u.full_name, u.role, u.created_at,
                   (SELECT count(*) FROM project_member m WHERE m.user_id = u.user_id) AS projects,
                   (SELECT count(*) FROM project p WHERE p.owner_id = u.user_id) AS owned_projects,
                   (SELECT count(*) FROM task t
                     WHERE t.assignee_id = u.user_id AND t.status <> 'done'
                       AND t.archived_at IS NULL) AS open_tasks
            FROM app_user u
            ORDER BY u.role, u.username
            """
        ).fetchall()


@router.patch("/users/{user_id}/role")
def change_role(user_id: int, body: RoleIn, admin: AdminUser, db: DB) -> dict:
    with db.tx() as conn:
        # Serialize role changes so two admins cannot demote each other at once.
        conn.execute("LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE")
        actor = conn.execute(
            "SELECT role FROM app_user WHERE user_id = %s", (admin["user_id"],)
        ).fetchone()
        if actor is None or actor["role"] != "admin":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrator role required")
        target = conn.execute(
            "SELECT user_id, role FROM app_user WHERE user_id = %s", (user_id,)
        ).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
        if target["role"] == "admin" and body.role != "admin":
            admins = conn.execute(
                "SELECT count(*) AS n FROM app_user WHERE role = 'admin'"
            ).fetchone()["n"]
            if admins <= 1:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, "At least one administrator must remain"
                )
        return conn.execute(
            """
            UPDATE app_user SET role = %s WHERE user_id = %s
            RETURNING user_id, username, full_name, role
            """,
            (body.role, user_id),
        ).fetchone()


@router.get("/reports/overview")
def overview(admin: AdminUser, db: DB) -> dict:
    with db.tx() as conn:
        totals = conn.execute(
            """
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
                   (SELECT count(*) FROM task_dependency) AS dependencies
            """
        ).fetchone()
        projects = conn.execute(
            """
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
            ORDER BY overdue DESC, tasks DESC, p.name
            """
        ).fetchall()
        activity = conn.execute(
            """
            SELECT h.history_id, h.change_type, h.field_name, h.old_value, h.new_value,
                   h.changed_at, t.task_id, t.title AS task_title, p.name AS project_name,
                   u.username AS changed_by_username
            FROM task_history h
            JOIN task t ON t.task_id = h.task_id
            JOIN project p ON p.project_id = t.project_id
            LEFT JOIN app_user u ON u.user_id = h.changed_by
            ORDER BY h.changed_at DESC, h.history_id DESC
            LIMIT 25
            """
        ).fetchall()
        return {"totals": totals, "projects": projects, "recent_activity": activity}


def _existing(conn) -> tuple[set[str], set[str]]:
    views = {
        r["viewname"]
        for r in conn.execute("SELECT viewname FROM pg_views WHERE schemaname = 'public'").fetchall()
    }
    indexes = {
        r["indexname"]
        for r in conn.execute(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'"
        ).fetchall()
    }
    return views, indexes


def _catalog(conn) -> list[dict]:
    views, indexes = _existing(conn)
    return [
        {
            "name": o.name,
            "kind": o.kind,
            "title": o.title,
            "description": o.description,
            "sql": textwrap.dedent(o.create_sql).strip(),
            "exists": o.name in (views if o.kind == "view" else indexes),
        }
        for o in CATALOG.values()
    ]


def _lookup(name: str):
    obj = CATALOG.get(name)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown predefined object")
    return obj


def _lock_ddl(conn, user_id: int) -> None:
    conn.execute("SELECT pg_advisory_xact_lock(454, 2)")
    actor = conn.execute(
        "SELECT role FROM app_user WHERE user_id = %s FOR SHARE", (user_id,)
    ).fetchone()
    if actor is None or actor["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrator role required")


@router.get("/ddl")
def ddl_catalog(admin: AdminUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        return _catalog(conn)


@router.post("/ddl/{name}/create")
def ddl_create(name: str, admin: AdminUser, db: DB) -> list[dict]:
    obj = _lookup(name)
    with db.tx() as conn:
        _lock_ddl(conn, admin["user_id"])
        views, indexes = _existing(conn)
        if obj.name in (views if obj.kind == "view" else indexes):
            raise HTTPException(status.HTTP_409_CONFLICT, f"{obj.name} already exists")
        conn.execute(obj.create_sql)
        return _catalog(conn)


@router.post("/ddl/{name}/drop")
def ddl_drop(name: str, admin: AdminUser, db: DB) -> list[dict]:
    obj = _lookup(name)
    with db.tx() as conn:
        _lock_ddl(conn, admin["user_id"])
        views, indexes = _existing(conn)
        if obj.name not in (views if obj.kind == "view" else indexes):
            raise HTTPException(status.HTTP_409_CONFLICT, f"{obj.name} does not exist")
        conn.execute(obj.drop_sql)
        return _catalog(conn)


@router.get("/views/{name}")
def view_rows(name: str, admin: AdminUser, db: DB) -> dict:
    obj = _lookup(name)
    if obj.kind != "view":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only views can be queried")
    with db.tx() as conn:
        views, _ = _existing(conn)
        if obj.name not in views:
            raise HTTPException(status.HTTP_409_CONFLICT, "Create the view first")
        cur = conn.execute(obj.preview_sql)
        columns = [c.name for c in cur.description]
        return {"name": obj.name, "columns": columns, "rows": cur.fetchall()}
