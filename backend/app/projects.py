from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Response, status
from psycopg import Connection
from psycopg.errors import ForeignKeyViolation
from psycopg.rows import DictRow
from pydantic import BaseModel, ConfigDict, StringConstraints

from .auth import ActiveSession, Username, unauthorized
from .db import DB

router = APIRouter(prefix="/api/projects", tags=["projects"])

ProjectName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=120, pattern=r"^[^\x00]*$"
    ),
]


class Project(BaseModel):
    project_id: int
    name: str
    description: str
    owner_id: int
    created_at: datetime


class ProjectListItem(Project):
    owner_username: str
    joined_at: datetime


ProjectDescription = Annotated[str, StringConstraints(pattern=r"^[^\x00]*$")]


class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: ProjectName
    description: ProjectDescription = ""


class Member(BaseModel):
    user_id: int
    username: str
    full_name: str
    is_owner: bool
    joined_at: datetime


class MemberAdd(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username


class ProjectPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: ProjectName | None = None
    description: ProjectDescription | None = None


def require_project_member(
    conn: Connection[DictRow], project_id: int, user_id: int
) -> DictRow:
    row = conn.execute(
        """
        SELECT p.project_id, p.name, p.description, p.owner_id, p.created_at, m.user_id
        FROM project AS p
        LEFT JOIN project_member AS m
            ON m.project_id = p.project_id AND m.user_id = %s
        WHERE p.project_id = %s
        """,
        (user_id, project_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if row["user_id"] is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Project membership required")
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, session: ActiveSession, db: DB) -> Project:
    with db.connection() as conn, conn.transaction():
        # The creator becomes the owner and the first member in the same transaction.
        try:
            row = conn.execute(
                """
                INSERT INTO project (name, description, owner_id)
                VALUES (%s, %s, %s)
                RETURNING project_id, name, description, owner_id, created_at
                """,
                (body.name, body.description, session.user.user_id),
            ).fetchone()
        except ForeignKeyViolation:
            # The account was deleted after its session was checked.
            raise unauthorized() from None
        conn.execute(
            """
            INSERT INTO project_member (project_id, user_id)
            VALUES (%s, %s)
            """,
            (row["project_id"], row["owner_id"]),
        )
    return Project.model_validate(row)


@router.get("")
def list_projects(session: ActiveSession, db: DB) -> list[ProjectListItem]:
    with db.connection() as conn:
        rows = conn.execute(
            """
            SELECT p.project_id, p.name, p.description, p.owner_id,
                   owner.username AS owner_username, p.created_at, m.joined_at
            FROM project_member AS m
            JOIN project AS p ON p.project_id = m.project_id
            JOIN app_user AS owner ON owner.user_id = p.owner_id
            WHERE m.user_id = %s
            ORDER BY p.created_at DESC, p.project_id DESC
            """,
            (session.user.user_id,),
        ).fetchall()
    return [ProjectListItem.model_validate(row) for row in rows]


@router.get("/{project_id}")
def get_project(project_id: int, session: ActiveSession, db: DB) -> Project:
    with db.connection() as conn:
        row = require_project_member(conn, project_id, session.user.user_id)
    return Project.model_validate(row)


@router.patch("/{project_id}")
def update_project(
    project_id: int, body: ProjectPatch, session: ActiveSession, db: DB
) -> Project:
    with db.connection() as conn:
        row = conn.execute(
            """
            UPDATE project AS p
            SET name = COALESCE(%s, p.name),
                description = COALESCE(%s, p.description)
            WHERE p.project_id = %s AND p.owner_id = %s
                AND EXISTS (
                    SELECT 1
                    FROM project_member AS m
                    WHERE m.project_id = p.project_id AND m.user_id = p.owner_id
                )
            RETURNING p.project_id, p.name, p.description, p.owner_id, p.created_at
            """,
            (body.name, body.description, project_id, session.user.user_id),
        ).fetchone()
        if row is None:
            require_project_member(conn, project_id, session.user.user_id)
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Project ownership required")
    return Project.model_validate(row)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, session: ActiveSession, db: DB) -> Response:
    with db.connection() as conn:
        # Tasks, dependency links, history, and memberships are removed by
        # ON DELETE CASCADE in the schema.
        row = conn.execute(
            """
            DELETE FROM project AS p
            WHERE p.project_id = %s AND p.owner_id = %s
                AND EXISTS (
                    SELECT 1
                    FROM project_member AS m
                    WHERE m.project_id = p.project_id AND m.user_id = p.owner_id
                )
            RETURNING p.project_id
            """,
            (project_id, session.user.user_id),
        ).fetchone()
        if row is None:
            require_project_member(conn, project_id, session.user.user_id)
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Project ownership required")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{project_id}/members")
def list_members(project_id: int, session: ActiveSession, db: DB) -> list[Member]:
    with db.connection() as conn:
        require_project_member(conn, project_id, session.user.user_id)
        rows = conn.execute(
            """
            SELECT u.user_id, u.username, u.full_name,
                   u.user_id = p.owner_id AS is_owner, m.joined_at
            FROM project_member AS m
            JOIN project AS p ON p.project_id = m.project_id
            JOIN app_user AS u ON u.user_id = m.user_id
            WHERE m.project_id = %s
            ORDER BY is_owner DESC, u.username
            """,
            (project_id,),
        ).fetchall()
    return [Member.model_validate(row) for row in rows]


@router.post("/{project_id}/members", status_code=status.HTTP_201_CREATED)
def add_member(
    project_id: int, body: MemberAdd, session: ActiveSession, db: DB
) -> Member:
    with db.connection() as conn:
        # The ownership check and the insert run as one statement.
        row = conn.execute(
            """
            WITH added AS (
                INSERT INTO project_member (project_id, user_id)
                SELECT p.project_id, u.user_id
                FROM project AS p
                JOIN app_user AS u ON lower(u.username) = %s
                WHERE p.project_id = %s AND p.owner_id = %s
                ON CONFLICT (project_id, user_id) DO NOTHING
                RETURNING user_id, joined_at
            )
            SELECT u.user_id, u.username, u.full_name, false AS is_owner, a.joined_at
            FROM added AS a
            JOIN app_user AS u ON u.user_id = a.user_id
            """,
            (body.username.lower(), project_id, session.user.user_id),
        ).fetchone()
        if row is None:
            project = require_project_member(conn, project_id, session.user.user_id)
            if project["owner_id"] != session.user.user_id:
                raise HTTPException(
                    status.HTTP_403_FORBIDDEN, "Project ownership required"
                )
            user = conn.execute(
                "SELECT user_id FROM app_user WHERE lower(username) = %s",
                (body.username.lower(),),
            ).fetchone()
            if user is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
            raise HTTPException(status.HTTP_409_CONFLICT, "User is already a member")
    return Member.model_validate(row)


@router.delete(
    "/{project_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT
)
def remove_member(
    project_id: int, user_id: int, session: ActiveSession, db: DB
) -> Response:
    with db.connection() as conn:
        # Removing a membership clears that user's task assignments in this
        # project through the task_assignee_member_fk foreign key.
        row = conn.execute(
            """
            DELETE FROM project_member AS m
            USING project AS p
            WHERE m.project_id = p.project_id
                AND p.project_id = %s AND p.owner_id = %s
                AND m.user_id = %s AND m.user_id <> p.owner_id
            RETURNING m.user_id
            """,
            (project_id, session.user.user_id, user_id),
        ).fetchone()
        if row is None:
            project = require_project_member(conn, project_id, session.user.user_id)
            if project["owner_id"] != session.user.user_id:
                raise HTTPException(
                    status.HTTP_403_FORBIDDEN, "Project ownership required"
                )
            if user_id == project["owner_id"]:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, "The owner cannot be removed"
                )
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
