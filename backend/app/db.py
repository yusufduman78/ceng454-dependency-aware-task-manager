"""PostgreSQL access through a psycopg connection pool.

Every SQL statement in the application is written by hand and receives its
values as bound parameters (``%s`` / ``%(name)s``); nothing user-controlled
is formatted into SQL text.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from fastapi import Request
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


class Database:
    def __init__(self, url: str, *, timezone: str = "UTC", min_size: int = 1, max_size: int = 10) -> None:
        if not url:
            raise RuntimeError("Set DATABASE_URL before starting the API.")
        self.url = url
        self.timezone = timezone
        self.pool = ConnectionPool(
            url,
            min_size=min_size,
            max_size=max_size,
            timeout=3,
            kwargs={"row_factory": dict_row, "connect_timeout": 3},
            configure=self._configure,
            open=False,
        )

    def _configure(self, conn: psycopg.Connection) -> None:
        # The project-row locks and the cycle trigger rely on each statement
        # seeing rows committed while it waited, so do not inherit the server's
        # default_transaction_isolation.
        conn.isolation_level = psycopg.IsolationLevel.READ_COMMITTED
        # current_date / now() follow the team's time zone, not the server's.
        conn.execute("SELECT set_config('TimeZone', %s, false)", (self.timezone,))
        conn.commit()

    def open(self) -> None:
        self.pool.open(wait=True, timeout=15)

    def close(self) -> None:
        self.pool.close()

    @contextmanager
    def tx(self) -> Iterator[psycopg.Connection]:
        """A connection inside one transaction: commit on success, rollback on error."""
        with self.pool.connection() as conn:
            yield conn


def get_db(request: Request) -> Database:
    return request.app.state.db
