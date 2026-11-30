"""PostgreSQL access through a psycopg connection pool.

Every SQL statement in the application is written by hand and receives its
values as bound parameters (``%s`` / ``%(name)s``); nothing user-controlled
is formatted into SQL text.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import psycopg
from fastapi import Request
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

log = logging.getLogger(__name__)


class Database:
    def __init__(
        self, url: str, *, timezone: str = "UTC", min_size: int = 1, max_size: int = 10
    ) -> None:
        self.url = url
        self.timezone = timezone
        self.pool = ConnectionPool(
            url,
            min_size=min_size,
            max_size=max_size,
            kwargs={"row_factory": dict_row},
            configure=self._configure,
            open=False,
        )

    def _configure(self, conn: psycopg.Connection) -> None:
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

    # -- schema management -------------------------------------------------
    def schema_exists(self) -> bool:
        with self.tx() as conn:
            row = conn.execute("SELECT to_regclass('public.app_user') IS NOT NULL AS ok").fetchone()
            return bool(row and row["ok"])

    def apply_schema(self, schema_path: Path) -> None:
        sql = schema_path.read_text(encoding="utf-8")
        with self.tx() as conn:
            conn.execute(sql)
        log.info("Applied schema from %s", schema_path)


def get_db(request: Request) -> Database:
    return request.app.state.db
