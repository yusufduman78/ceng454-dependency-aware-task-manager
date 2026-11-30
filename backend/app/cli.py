"""Database maintenance commands.

    uv run python -m app.cli reset-db          # drop everything, recreate schema + demo data
    uv run python -m app.cli reset-db --empty  # recreate schema without demo data
"""

from __future__ import annotations

import argparse

from .config import get_settings
from .db import Database
from .main import init_database
from .seed import DEMO_PASSWORD, USERS


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    reset = sub.add_parser("reset-db", help="Drop and recreate all tables")
    reset.add_argument("--empty", action="store_true", help="Do not insert demo data")
    args = parser.parse_args()

    settings = get_settings()
    db = Database(settings.database_url, timezone=settings.timezone, max_size=1)
    db.open()
    try:
        if args.command == "reset-db":
            init_database(db, settings, force=True, with_seed=not args.empty)
            print(f"Schema recreated from {settings.schema_path}")
            if not args.empty:
                names = ", ".join(u[0] for u in USERS)
                print(f"Demo users: {names} (password: {DEMO_PASSWORD})")
    finally:
        db.close()


if __name__ == "__main__":
    main()
