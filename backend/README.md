# Backend

FastAPI application, psycopg connections, and parameterized SQL. Authorization follows the [role and project access rules](../docs/project-scope.md#role-based-access-control).

## Setup

```powershell
uv sync                                    # creates backend/.venv with Python 3.12
uv run uvicorn app.main:app --reload       # http://127.0.0.1:8000, docs at /docs
uv run pytest                              # tests (need the Docker database)
uv run python -m app.cli reset-db          # recreate schema and demo data
```

Settings come from environment variables or `backend/.env` (see [`.env.example`](.env.example)). The defaults match `docker-compose.yml`. `APP_TIMEZONE` (default `Europe/Istanbul`) decides what "today" and "overdue" mean in SQL.

## Structure

| Path | Purpose |
| --- | --- |
| `app/main.py` | App factory, startup schema creation, error handling |
| `app/db.py` | Connection pool; `db.tx()` gives one connection inside one transaction |
| `app/deps.py` | Session authentication, admin check, and project membership/ownership checks |
| `app/routers/` | `auth`, `projects` (and members), `tasks` (and dependencies, impact), `reports`, `admin` |
| `app/services/dependencies.py` | Recursive SQL for cycle detection and delay propagation |
| `app/admin_objects.py` | Catalog of predefined views and indexes that admins can create or drop |
| `app/seed.py` | Demo data with deadlines relative to today |
| `tests/` | pytest suite against the `dtm_test` database |

## Notes

- Every request runs its statements in one transaction and commits only if the whole request succeeds. Task changes and their history rows are written together.
- Sessions are random 64-character tokens stored in `auth_session`; passwords are hashed with PBKDF2-SHA256 from the standard library.
- Adding a dependency locks the project row, so two concurrent requests cannot each pass the cycle check and together create a cycle. The database trigger is a second line of defence.
- Administrators can run only the DDL statements in `app/admin_objects.py`. The request names an object from that catalog and no request text reaches the SQL.
