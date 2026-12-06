from __future__ import annotations

from datetime import timedelta

import psycopg
from fastapi import APIRouter, HTTPException, status

from ..config import get_settings
from ..deps import DB, CurrentUser, unauthorized
from ..schemas import LoginIn, PasswordChangeIn, RegisterIn
from ..security import hash_password, new_session_token, token_digest, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])
_DUMMY_PASSWORD_HASH = hash_password(new_session_token())


def _public(user: dict) -> dict:
    return {k: user[k] for k in ("user_id", "username", "full_name", "role")}


def _start_session(conn: psycopg.Connection, user_id: int) -> str:
    token = new_session_token()
    hours = get_settings().session_hours
    conn.execute(
        """
        INSERT INTO auth_session (token_digest, user_id, expires_at)
        VALUES (%s, %s, now() + %s)
        """,
        (token_digest(token), user_id, timedelta(hours=hours)),
    )
    # Housekeeping: drop this user's expired sessions.
    conn.execute(
        "DELETE FROM auth_session WHERE user_id = %s AND expires_at <= now()", (user_id,)
    )
    return token


@router.post("/login")
def login(body: LoginIn, db: DB) -> dict:
    with db.tx() as conn:
        user = conn.execute(
            """
            SELECT user_id, username, full_name, role, password_hash
            FROM app_user WHERE lower(username) = lower(%s) FOR SHARE
            """,
            (body.username.strip(),),
        ).fetchone()
        password_hash = user["password_hash"] if user is not None else _DUMMY_PASSWORD_HASH
        if not verify_password(body.password, password_hash) or user is None:
            raise unauthorized("Wrong username or password")
        token = _start_session(conn, user["user_id"])
    return {"token": token, "user": _public(user)}


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterIn, db: DB) -> dict:
    password_hash = hash_password(body.password)
    with db.tx() as conn:
        user = conn.execute(
            """
            INSERT INTO app_user (username, full_name, password_hash, role)
            VALUES (%s, %s, %s, 'regular')
            ON CONFLICT (lower(username)) DO NOTHING
            RETURNING user_id, username, full_name, role
            """,
            (body.username, body.full_name, password_hash),
        ).fetchone()
        if user is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "This username is already taken")
        token = _start_session(conn, user["user_id"])
    return {"token": token, "user": _public(user)}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(user: CurrentUser, db: DB) -> None:
    with db.tx() as conn:
        conn.execute("DELETE FROM auth_session WHERE token_digest = %s", (user["token_digest"],))


@router.get("/me")
def me(user: CurrentUser) -> dict:
    return _public(user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(body: PasswordChangeIn, user: CurrentUser, db: DB) -> None:
    with db.tx() as conn:
        row = conn.execute(
            "SELECT password_hash FROM app_user WHERE user_id = %s FOR UPDATE", (user["user_id"],)
        ).fetchone()
        if row is None:
            raise unauthorized()
        if not verify_password(body.current_password, row["password_hash"]):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The current password is wrong")
        conn.execute(
            "UPDATE app_user SET password_hash = %s WHERE user_id = %s",
            (hash_password(body.new_password), user["user_id"]),
        )
        # Sign out every other session of this user.
        conn.execute(
            "DELETE FROM auth_session WHERE user_id = %s AND token_digest <> %s",
            (user["user_id"], user["token_digest"]),
        )
