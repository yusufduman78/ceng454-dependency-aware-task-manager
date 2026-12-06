"""Initialize the first administrator or reset a disposable database."""

from __future__ import annotations

import argparse
import re
from getpass import getpass

from .config import get_settings
from .db import Database
from .main import init_database
from .security import hash_password
from .seed import DEMO_PASSWORD, USERS


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    reset = sub.add_parser("reset-db", help="Drop and recreate all tables")
    reset.add_argument("--demo", action="store_true", help="Insert disposable demo data")
    admin = sub.add_parser("create-admin", help="Create the first administrator")
    admin.add_argument("username")
    admin.add_argument("full_name")
    args = parser.parse_args()

    if args.command == "create-admin":
        username, full_name = args.username.strip().lower(), args.full_name.strip()
        if not re.fullmatch(r"[a-z0-9_.]{3,40}", username) or not 1 <= len(full_name) <= 100:
            parser.error("Use a valid username and a full name of 1 to 100 characters.")
        password = getpass("Administrator password: ")
        if not 12 <= len(password) <= 200 or password != getpass("Repeat password: "):
            parser.error("Passwords must match and contain 12 to 200 characters.")

    settings = get_settings()
    db = Database(settings.database_url, timezone=settings.timezone, max_size=1)
    db.open()
    try:
        if args.command == "reset-db":
            init_database(db, settings, force=True, with_seed=args.demo)
            print(f"Schema recreated from {settings.schema_path}")
            if args.demo:
                names = ", ".join(u[0] for u in USERS)
                print(f"Demo users: {names} (password: {DEMO_PASSWORD})")
        else:
            init_database(db, settings, with_seed=False)
            with db.tx() as conn:
                conn.execute("LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE")
                if conn.execute("SELECT 1 FROM app_user WHERE role = 'admin' LIMIT 1").fetchone():
                    parser.error("An administrator already exists. Manage roles from the admin screen.")
                created = conn.execute(
                    """
                    INSERT INTO app_user (username, full_name, password_hash, role)
                    VALUES (%s, %s, %s, 'admin')
                    ON CONFLICT (lower(username)) DO NOTHING
                    RETURNING user_id
                    """,
                    (username, full_name, hash_password(password)),
                ).fetchone()
                if created is None:
                    parser.error("That username is already registered.")
            print(f"Administrator created: {username}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
