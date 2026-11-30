"""Application settings read from environment variables (and an optional .env file)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader so no extra dependency is needed."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(BACKEND_DIR / ".env")


def _bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    database_url: str
    session_hours: int
    auto_init_db: bool
    seed_demo_data: bool
    cors_origins: tuple[str, ...]
    schema_path: Path
    timezone: str
    # Built web interface (npm run build). Served by the API when it exists.
    frontend_dist: Path


def get_settings() -> Settings:
    return Settings(
        database_url=os.environ.get(
            "DATABASE_URL", "postgresql://dtm:dtm_dev_password@localhost:5433/dtm"
        ),
        session_hours=int(os.environ.get("SESSION_HOURS", "12")),
        auto_init_db=_bool("AUTO_INIT_DB", True),
        seed_demo_data=_bool("SEED_DEMO_DATA", True),
        cors_origins=tuple(
            o.strip()
            for o in os.environ.get(
                "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
            ).split(",")
            if o.strip()
        ),
        # Dates such as 'today' and 'overdue' are evaluated in this time zone.
        timezone=os.environ.get("APP_TIMEZONE", "Europe/Istanbul"),
        schema_path=Path(
            os.environ.get("SCHEMA_PATH", str(REPO_DIR / "database" / "schema.sql"))
        ),
        frontend_dist=Path(
            os.environ.get("FRONTEND_DIST", str(REPO_DIR / "frontend" / "dist"))
        ),
    )
