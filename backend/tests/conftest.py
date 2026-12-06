"""Test fixtures. Tests run against the ``dtm_test`` database in the Docker container.

Override with TEST_DATABASE_URL if your database lives elsewhere.
"""

from __future__ import annotations

import os
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.db import Database
from app.main import create_app, init_database
from app.security import hash_password

TEST_DB_URL = os.environ.get("TEST_DATABASE_URL")
PASSWORD = "secret123"
_HASH = hash_password(PASSWORD, iterations=1_000)  # fast hash for tests


@pytest.fixture(scope="session")
def settings():
    if not TEST_DB_URL or get_settings().database_url == TEST_DB_URL:
        pytest.fail("Set TEST_DATABASE_URL to a separate, disposable PostgreSQL database.")
    return replace(get_settings(), database_url=TEST_DB_URL, auto_init_db=False, seed_demo_data=False)


@pytest.fixture()
def db(settings):
    database = Database(settings.database_url, timezone=settings.timezone, max_size=2)
    database.open()
    init_database(database, settings, force=True, with_seed=False)
    yield database
    database.close()


@pytest.fixture()
def client(settings, db):
    with TestClient(create_app(settings)) as c:
        yield c


class Api:
    """Small helper that signs in users and calls the API with their token."""

    def __init__(self, client: TestClient, db: Database) -> None:
        self.client = client
        self.db = db

    def make_user(self, username: str, role: str = "regular") -> dict:
        with self.db.tx() as conn:
            user = conn.execute(
                """
                INSERT INTO app_user (username, full_name, password_hash, role)
                VALUES (%s, %s, %s, %s) RETURNING user_id, username, role
                """,
                (username, username.title(), _HASH, role),
            ).fetchone()
        r = self.client.post("/api/auth/login", json={"username": username, "password": PASSWORD})
        assert r.status_code == 200, r.text
        user["headers"] = {"Authorization": f"Bearer {r.json()['token']}"}
        return user

    def call(self, user: dict, method: str, url: str, **kw):
        return self.client.request(method, url, headers=user["headers"], **kw)

    def project(self, owner: dict, name: str = "Project", members: tuple = ()) -> int:
        r = self.call(owner, "POST", "/api/projects", json={"name": name})
        assert r.status_code == 201, r.text
        pid = r.json()["project_id"]
        for m in members:
            r = self.call(owner, "POST", f"/api/projects/{pid}/members", json={"username": m["username"]})
            assert r.status_code == 201, r.text
        return pid

    def task(self, user: dict, project_id: int, title: str, **fields) -> dict:
        r = self.call(user, "POST", f"/api/projects/{project_id}/tasks", json={"title": title, **fields})
        assert r.status_code == 201, r.text
        return r.json()

    def depend(self, user: dict, task_id: int, prereq_id: int):
        return self.call(user, "POST", f"/api/tasks/{task_id}/dependencies",
                         json={"depends_on_task_id": prereq_id})


@pytest.fixture()
def today(db):
    """'Today' as the database sees it (the app time zone), not the test machine."""
    with db.tx() as conn:
        return conn.execute("SELECT current_date AS d").fetchone()["d"]


@pytest.fixture()
def api(client, db) -> Api:
    return Api(client, db)
