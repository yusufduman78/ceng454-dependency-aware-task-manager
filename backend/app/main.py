"""FastAPI application entry point.

Run with:  uv run uvicorn app.main:app --reload   (from the backend directory)
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import psycopg
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, get_settings
from .db import Database
from .routers import admin, auth, projects, reports, tasks
from .seed import seed

log = logging.getLogger("dtm")


def init_database(db: Database, settings: Settings, *, force: bool = False, with_seed: bool | None = None) -> bool:
    """Create the schema (and demo data) when it is missing or when ``force`` is set."""
    if not force and db.schema_exists():
        return False
    db.apply_schema(settings.schema_path)
    if settings.seed_demo_data if with_seed is None else with_seed:
        with db.tx() as conn:
            seed(conn)
    return True


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db = Database(settings.database_url, timezone=settings.timezone)
        db.open()
        if settings.auto_init_db and init_database(db, settings):
            log.warning("Database schema created%s", " with demo data" if settings.seed_demo_data else "")
        app.state.db = db
        try:
            yield
        finally:
            db.close()

    app = FastAPI(
        title="Dependency-Aware Task Manager API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(psycopg.errors.IntegrityError)
    async def integrity_error(request: Request, exc: psycopg.errors.IntegrityError):
        # Constraint violations that slipped past API validation (for example a
        # concurrent change) become a 409 instead of a 500.
        diag = exc.diag
        log.info("Integrity error on %s: %s", request.url.path, diag.message_primary)
        return JSONResponse(
            status_code=409,
            content={"detail": diag.message_primary or "The change violates a data rule"},
        )

    @app.get("/api/health", tags=["health"])
    def health() -> dict:
        with app.state.db.tx() as conn:
            conn.execute("SELECT 1")
        return {"status": "ok"}

    for module in (auth, projects, tasks, reports, admin):
        app.include_router(module.router)
    return app


app = create_app()
