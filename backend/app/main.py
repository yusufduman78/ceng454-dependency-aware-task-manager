import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import OperationalError
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import auth, projects
from .db import DB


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
        kwargs={"connect_timeout": 2, "row_factory": dict_row},
        open=False,
    ) as pool:
        app.state.db = pool
        yield


app = FastAPI(title="Dependency-Aware Task Manager API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(auth.admin_router)
app.include_router(projects.router)


@app.exception_handler(OperationalError)
async def database_unavailable(_: Request, __: OperationalError) -> JSONResponse:
    return JSONResponse(
        content={"detail": "Database unavailable"},
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
    # Validation errors can contain raw input, including a submitted password.
    details = [
        {key: item[key] for key in ("loc", "msg", "type")} for item in error.errors()
    ]
    return JSONResponse(content={"detail": details}, status_code=422)


@app.get("/api/health")
def health(db: DB) -> dict[str, str]:
    with db.connection() as conn:
        conn.execute("SELECT 1").fetchone()
    return {"status": "ok"}
