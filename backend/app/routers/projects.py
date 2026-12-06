from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, status

from ..deps import DB, CurrentUser, project_access
from ..schemas import MemberIn, OwnerTransferIn, ProjectIn, ProjectPatch

router = APIRouter(prefix="/api", tags=["projects"])

_PROJECT_SUMMARY_SQL = """
    SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at,
           o.username AS owner_username, o.full_name AS owner_name,
           (SELECT count(*) FROM project_member m WHERE m.project_id = p.project_id) AS member_count,
           count(t.task_id) AS task_count,
           count(t.task_id) FILTER (WHERE t.status = 'done') AS done_count,
           count(t.task_id) FILTER (WHERE t.status <> 'done' AND t.deadline < current_date) AS overdue_count
    FROM project p
    JOIN app_user o ON o.user_id = p.owner_id
    LEFT JOIN task t ON t.project_id = p.project_id AND t.archived_at IS NULL
"""


def _members(conn, project_id: int) -> list[dict]:
    return conn.execute(
        """
        SELECT u.user_id, u.username, u.full_name, m.joined_at,
               (u.user_id = p.owner_id) AS is_owner,
               count(t.task_id) FILTER (WHERE t.status <> 'done') AS open_task_count
        FROM project_member m
        JOIN app_user u ON u.user_id = m.user_id
        JOIN project p ON p.project_id = m.project_id
        LEFT JOIN task t ON t.project_id = m.project_id AND t.assignee_id = m.user_id
            AND t.archived_at IS NULL
        WHERE m.project_id = %s
        GROUP BY u.user_id, u.username, u.full_name, m.joined_at, p.owner_id
        ORDER BY is_owner DESC, u.username
        """,
        (project_id,),
    ).fetchall()


@router.get("/users")
def search_users(
    user: CurrentUser, db: DB, q: str = Query(default="", max_length=40)
) -> list[dict]:
    """Find users by username or name, e.g. to add them to a project."""
    pattern = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    with db.tx() as conn:
        return conn.execute(
            """
            SELECT user_id, username, full_name
            FROM app_user
            WHERE username ILIKE %s OR full_name ILIKE %s
            ORDER BY username
            LIMIT 20
            """,
            (pattern, pattern),
        ).fetchall()


@router.get("/projects")
def list_projects(user: CurrentUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        return conn.execute(
            _PROJECT_SUMMARY_SQL
            + """
            WHERE EXISTS (SELECT 1 FROM project_member m
                          WHERE m.project_id = p.project_id AND m.user_id = %s)
            GROUP BY p.project_id, o.username, o.full_name
            ORDER BY p.created_at DESC, p.project_id DESC
            """,
            (user["user_id"],),
        ).fetchall()


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project = conn.execute(
            """
            INSERT INTO project (name, description, owner_id)
            VALUES (%s, %s, %s)
            RETURNING project_id, name, description, owner_id, created_at
            """,
            (body.name, body.description, user["user_id"]),
        ).fetchone()
        # The creator becomes the owner and a member.
        conn.execute(
            "INSERT INTO project_member (project_id, user_id) VALUES (%s, %s)",
            (project["project_id"], user["user_id"]),
        )
    return project


@router.get("/projects/{project_id}")
def get_project(project_id: int, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user)
        project = conn.execute(
            _PROJECT_SUMMARY_SQL
            + " WHERE p.project_id = %s GROUP BY p.project_id, o.username, o.full_name",
            (project_id,),
        ).fetchone()
        project["members"] = _members(conn, project_id)
        project["is_owner"] = project["owner_id"] == user["user_id"]
    return project


@router.patch("/projects/{project_id}")
def update_project(project_id: int, body: ProjectPatch, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user, owner=True, lock=True)
        return conn.execute(
            """
            UPDATE project
            SET name = COALESCE(%s, name),
                description = COALESCE(%s, description)
            WHERE project_id = %s
            RETURNING project_id, name, description, owner_id, created_at
            """,
            (body.name, body.description, project_id),
        ).fetchone()


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, user: CurrentUser, db: DB) -> None:
    with db.tx() as conn:
        project_access(conn, project_id, user, owner=True, lock=True)
        conn.execute("DELETE FROM project WHERE project_id = %s", (project_id,))


@router.post("/projects/{project_id}/owner")
def transfer_ownership(project_id: int, body: OwnerTransferIn, user: CurrentUser, db: DB) -> dict:
    with db.tx() as conn:
        project_access(conn, project_id, user, owner=True, lock=True)
        member = conn.execute(
            "SELECT 1 FROM project_member WHERE project_id = %s AND user_id = %s",
            (project_id, body.user_id),
        ).fetchone()
        if member is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Ownership can only be given to a project member"
            )
        conn.execute(
            "UPDATE project SET owner_id = %s WHERE project_id = %s", (body.user_id, project_id)
        )
    return get_project(project_id, user, db)


@router.post("/projects/{project_id}/members", status_code=status.HTTP_201_CREATED)
def add_member(project_id: int, body: MemberIn, user: CurrentUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        project_access(conn, project_id, user, owner=True, lock=True)
        target = conn.execute(
            "SELECT user_id FROM app_user WHERE lower(username) = lower(%s)",
            (body.username.strip(),),
        ).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "No user with that username")
        inserted = conn.execute(
            """
            INSERT INTO project_member (project_id, user_id) VALUES (%s, %s)
            ON CONFLICT DO NOTHING
            RETURNING user_id
            """,
            (project_id, target["user_id"]),
        ).fetchone()
        if inserted is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "This user is already a member")
        return _members(conn, project_id)


@router.get("/projects/{project_id}/members")
def list_members(project_id: int, user: CurrentUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        project_access(conn, project_id, user)
        return _members(conn, project_id)


@router.delete("/projects/{project_id}/members/{member_id}")
def remove_member(project_id: int, member_id: int, user: CurrentUser, db: DB) -> list[dict]:
    with db.tx() as conn:
        project = project_access(conn, project_id, user, owner=True, lock=True)
        if member_id == project["owner_id"]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The owner cannot be removed")
        # Tasks assigned to the member become unassigned through the FK action;
        # record that in the task history first.
        conn.execute(
            """
            INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
            SELECT t.task_id, %s, 'updated', 'assignee', u.username, NULL
            FROM task t JOIN app_user u ON u.user_id = t.assignee_id
            WHERE t.project_id = %s AND t.assignee_id = %s
            """,
            (user["user_id"], project_id, member_id),
        )
        deleted = conn.execute(
            "DELETE FROM project_member WHERE project_id = %s AND user_id = %s RETURNING user_id",
            (project_id, member_id),
        ).fetchone()
        if deleted is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "This user is not a member")
        return _members(conn, project_id)
