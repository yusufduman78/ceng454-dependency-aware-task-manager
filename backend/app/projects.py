from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from psycopg import Connection
from psycopg.errors import ForeignKeyViolation
from psycopg.rows import DictRow
from pydantic import BaseModel, ConfigDict, StringConstraints

from .auth import ActiveSession, unauthorized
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
