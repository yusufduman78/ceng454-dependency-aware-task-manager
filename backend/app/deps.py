"""Authentication and authorization helpers used by the routers.

Access rules (docs/project-scope.md#role-based-access-control):
* any signed-in user can create a project;
* project members manage tasks, assignments, dependencies and view reports;
* only the project owner changes settings, manages membership or deletes it;
* only ``admin`` users manage roles, see admin reports and run predefined DDL.
Admins have no implicit access to projects they do not belong to.
"""

from __future__ import annotations

import re
from typing import Annotated, Any

import psycopg
from fastapi import Depends, Header, HTTPException, status

from .db import Database, get_db
from .security import token_digest

User = dict[str, Any]


def unauthorized(detail: str = "Valid session required") -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"})


def _token_from_header(authorization: str | None) -> bytes:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise unauthorized()
    token = authorization[7:].strip()
    if not re.fullmatch(r"[0-9a-f]{64}", token):
        raise unauthorized()
    return token_digest(token)


def current_user(
    db: Annotated[Database, Depends(get_db)],
    authorization: Annotated[str | None, Header()] = None,
) -> User:
    digest = _token_from_header(authorization)
    with db.tx() as conn:
        user = conn.execute(
            """
            SELECT u.user_id, u.username, u.full_name, u.role
            FROM auth_session s
            JOIN app_user u ON u.user_id = s.user_id
            WHERE s.token_digest = %s AND s.expires_at > now()
            """,
            (digest,),
        ).fetchone()
    if user is None:
        raise unauthorized("Session expired, please sign in again")
    user["token_digest"] = digest
    return user


def require_admin(user: Annotated[User, Depends(current_user)]) -> User:
    if user["role"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrator role required")
    return user


CurrentUser = Annotated[User, Depends(current_user)]
AdminUser = Annotated[User, Depends(require_admin)]
DB = Annotated[Database, Depends(get_db)]


def project_access(
    conn: psycopg.Connection, project_id: int, user: User, *, owner: bool = False, lock: bool = False
) -> dict[str, Any]:
    """Return the project row if ``user`` may access it, otherwise raise 404/403.

    ``lock`` takes a row lock on the project so that concurrent dependency
    changes in the same project are serialized (prevents racing cycle checks).
    """
    if lock:
        conn.execute("SELECT project_id FROM project WHERE project_id = %s FOR NO KEY UPDATE", (project_id,))
    row = conn.execute(
        """
        SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at,
               EXISTS (SELECT 1 FROM project_member m
                       WHERE m.project_id = p.project_id AND m.user_id = %s) AS is_member
        FROM project p
        WHERE p.project_id = %s
        """,
        (user["user_id"], project_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if not row["is_member"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You are not a member of this project")
    if owner and row["owner_id"] != user["user_id"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the project owner can do this")
    return row


def task_project_id(conn: psycopg.Connection, task_id: int) -> int:
    row = conn.execute("SELECT project_id FROM task WHERE task_id = %s", (task_id,)).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    return row["project_id"]
