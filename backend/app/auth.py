import re
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg import Connection
from psycopg.rows import DictRow
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints

from .db import DB
from .security import hash_password, new_session_token, token_digest, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])
admin_router = APIRouter(prefix="/api/admin", tags=["admin"])
bearer = HTTPBearer(auto_error=False)
_DUMMY_PASSWORD_HASH = hash_password(new_session_token())

Role = Literal["regular", "admin"]
Username = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9_.]{3,40}$")
]


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username
    password: SecretStr = Field(min_length=1, max_length=128)


class Registration(Credentials):
    full_name: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00]*$"
        ),
    ]
    password: SecretStr = Field(min_length=6, max_length=128)


class PublicUser(BaseModel):
    user_id: int
    username: str
    full_name: str
    role: Role


class SessionResponse(BaseModel):
    token: str
    user: PublicUser


class RoleChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role


@dataclass(frozen=True)
class AuthenticatedSession:
    user: PublicUser
    digest: bytes


def unauthorized(detail: str = "Valid session required") -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"}
    )


def start_session(conn: Connection[DictRow], user: PublicUser) -> SessionResponse:
    token = new_session_token()
    conn.execute(
        """
        INSERT INTO auth_session (token_digest, user_id, expires_at)
        VALUES (%s, %s, now() + interval '12 hours')
        """,
        (token_digest(token), user.user_id),
    )
    return SessionResponse(token=token, user=user)


def authenticate(
    db: DB, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> AuthenticatedSession:
    if credentials is None or not re.fullmatch(
        r"[0-9a-f]{64}", credentials.credentials
    ):
        raise unauthorized()

    digest = token_digest(credentials.credentials)
    with db.connection() as conn:
        row = conn.execute(
            """
            SELECT u.user_id, u.username, u.full_name, u.role
            FROM auth_session AS s
            JOIN app_user AS u ON u.user_id = s.user_id
            WHERE s.token_digest = %s AND s.expires_at > now()
            """,
            (digest,),
        ).fetchone()
    if row is None:
        raise unauthorized()
    return AuthenticatedSession(user=PublicUser.model_validate(row), digest=digest)


ActiveSession = Annotated[AuthenticatedSession, Depends(authenticate)]


def require_admin(session: ActiveSession) -> AuthenticatedSession:
    if session.user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Administrator access required")
    return session


AdminSession = Annotated[AuthenticatedSession, Depends(require_admin)]


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: Registration, db: DB) -> SessionResponse:
    password_hash = hash_password(body.password.get_secret_value())
    with db.connection() as conn:
        row = conn.execute(
            """
            INSERT INTO app_user (username, full_name, password_hash, role)
            VALUES (%s, %s, %s, 'regular')
            ON CONFLICT (lower(username)) DO NOTHING
            RETURNING user_id, username, full_name, role
            """,
            (body.username.lower(), body.full_name, password_hash),
        ).fetchone()
        if row is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "Username already registered")
        return start_session(conn, PublicUser.model_validate(row))


@router.post("/login")
def login(body: Credentials, db: DB) -> SessionResponse:
    with db.connection() as conn:
        row = conn.execute(
            """
            SELECT user_id, username, full_name, role, password_hash
            FROM app_user
            WHERE lower(username) = %s
            """,
            (body.username.lower(),),
        ).fetchone()
    stored_hash = row["password_hash"] if row is not None else _DUMMY_PASSWORD_HASH
    if (
        not verify_password(body.password.get_secret_value(), stored_hash)
        or row is None
    ):
        raise unauthorized("Invalid username or password")

    with db.connection() as conn:
        return start_session(conn, PublicUser.model_validate(row))


@router.get("/me")
def me(session: ActiveSession) -> PublicUser:
    return session.user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(session: ActiveSession, db: DB) -> Response:
    with db.connection() as conn:
        conn.execute(
            "DELETE FROM auth_session WHERE token_digest = %s", (session.digest,)
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.get("/users")
def list_users(_: AdminSession, db: DB) -> list[PublicUser]:
    with db.connection() as conn:
        rows = conn.execute(
            "SELECT user_id, username, full_name, role FROM app_user ORDER BY username"
        ).fetchall()
    return [PublicUser.model_validate(row) for row in rows]


@admin_router.patch("/users/{user_id}/role")
def change_role(
    user_id: int, body: RoleChange, session: AdminSession, db: DB
) -> PublicUser:
    with db.connection() as conn:
        # Serialize role changes and recheck authorization after acquiring the lock.
        conn.execute("LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE")
        actor = conn.execute(
            "SELECT role FROM app_user WHERE user_id = %s", (session.user.user_id,)
        ).fetchone()
        if actor is None or actor["role"] != "admin":
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Administrator access required"
            )

        target = conn.execute(
            "SELECT role FROM app_user WHERE user_id = %s", (user_id,)
        ).fetchone()
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
        if target["role"] == "admin" and body.role == "regular":
            count = conn.execute(
                "SELECT count(*) AS total FROM app_user WHERE role = 'admin'"
            ).fetchone()
            if count["total"] == 1:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, "At least one admin must remain"
                )

        row = conn.execute(
            """
            UPDATE app_user SET role = %s
            WHERE user_id = %s
            RETURNING user_id, username, full_name, role
            """,
            (body.role, user_id),
        ).fetchone()
        return PublicUser.model_validate(row)
