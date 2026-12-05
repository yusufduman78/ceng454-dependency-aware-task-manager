import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, status
from psycopg import OperationalError
from psycopg_pool import ConnectionPool


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("Set DATABASE_URL before starting the API.")

    with ConnectionPool(
        database_url,
        min_size=0,
        max_size=5,
        timeout=2,
        kwargs={"connect_timeout": 2},
        open=False,
    ) as pool:
        app.state.db = pool
        yield


app = FastAPI(title="Dependency-Aware Task Manager API", lifespan=lifespan)


@app.get("/api/health")
def health(request: Request) -> dict[str, str]:
    try:
        with request.app.state.db.connection() as conn:
            conn.execute("SELECT 1").fetchone()
    except OperationalError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database unavailable",
        ) from None
    return {"status": "ok"}
