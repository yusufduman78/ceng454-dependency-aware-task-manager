"""Concurrent dependency changes that together would close a cycle.

Each test holds a lock in one transaction until the competing writers are
waiting on it, so the interleaving is the same on every run.
"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor

import psycopg

from app.db import Database

_INSERT_LINK = "INSERT INTO task_dependency (project_id, task_id, depends_on_task_id) VALUES (%s, %s, %s)"


def _setup(api):
    alice = api.make_user("alice")
    pid = api.project(alice)
    a, b = api.task(alice, pid, "A"), api.task(alice, pid, "B")
    return alice, pid, a["task_id"], b["task_id"]


def _wait_for_lock_waiters(db, count: int) -> None:
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        with db.tx() as conn:
            waiting = conn.execute(
                """
                SELECT count(*) AS n FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'
                """
            ).fetchone()["n"]
        if waiting >= count:
            return
        time.sleep(0.05)
    raise AssertionError(f"Expected {count} transactions waiting on a lock")


def _links(db, pid: int) -> list[tuple[int, int]]:
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT task_id, depends_on_task_id FROM task_dependency WHERE project_id = %s", (pid,)
        ).fetchall()
    return [(r["task_id"], r["depends_on_task_id"]) for r in rows]


def test_trigger_rejects_concurrent_opposite_links(api, db, settings):
    _, pid, a, b = _setup(api)

    def insert_reverse_link():
        with psycopg.connect(settings.database_url) as conn:
            try:
                conn.execute(_INSERT_LINK, (pid, a, b))
            except psycopg.Error as exc:
                return exc
        return None

    # Both writers bypass the API. The trigger alone must serialize them.
    with psycopg.connect(settings.database_url) as first, ThreadPoolExecutor(1) as pool:
        first.execute(_INSERT_LINK, (pid, b, a))
        second = pool.submit(insert_reverse_link)
        _wait_for_lock_waiters(db, 1)
        first.commit()
        error = second.result(timeout=10)

    assert isinstance(error, psycopg.errors.CheckViolation)
    assert error.diag.constraint_name == "task_dependency_no_cycle"
    assert _links(db, pid) == [(b, a)]


def test_api_rejects_concurrent_opposite_links(api, db, settings):
    alice, pid, a, b = _setup(api)

    # Hold the project lock so both requests pass authentication and then wait.
    with psycopg.connect(settings.database_url) as holder, ThreadPoolExecutor(2) as pool:
        holder.execute("SELECT 1 FROM project WHERE project_id = %s FOR NO KEY UPDATE", (pid,))
        requests = [pool.submit(api.depend, alice, b, a), pool.submit(api.depend, alice, a, b)]
        _wait_for_lock_waiters(db, 2)
        holder.commit()
        responses = [r.result(timeout=10) for r in requests]

    assert sorted(r.status_code for r in responses) == [201, 409]
    rejected = next(r for r in responses if r.status_code == 409)
    assert len(rejected.json()["detail"]["cycle"]) == 3
    assert len(_links(db, pid)) == 1


def test_api_connections_pin_read_committed(settings, monkeypatch):
    # The locking above assumes READ COMMITTED even if the server default differs.
    monkeypatch.setenv("PGOPTIONS", "-c default_transaction_isolation=serializable")
    database = Database(settings.database_url, timezone=settings.timezone, max_size=1)
    database.open()
    try:
        with database.tx() as conn:
            level = conn.execute("SELECT current_setting('transaction_isolation') AS level").fetchone()
    finally:
        database.close()
    assert level["level"] == "read committed"
