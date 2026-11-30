# Backend

FastAPI application, psycopg connections, and parameterized SQL. Authorization follows the [role and project access rules](../docs/project-scope.md#role-based-access-control).

## Setup

```powershell
uv sync                                    # creates backend/.venv with Python 3.12
uv run uvicorn app.main:app --reload       # http://127.0.0.1:8000, docs at /docs
uv run pytest                              # tests (need the Docker database)
uv run ruff check app tests                # lint
uv run python -m app.cli reset-db          # recreate schema and demo data
```

Settings come from environment variables or `backend/.env` (see [`.env.example`](.env.example)). The defaults match `docker-compose.yml`. `APP_TIMEZONE` (default `Europe/Istanbul`) decides what "today" and "overdue" mean in SQL. When `frontend/dist` exists (after `npm run build`), the API also serves the web interface.

## Structure

| Path | Purpose |
| --- | --- |
| `app/main.py` | App factory, startup schema creation, error handling, serving the built interface |
| `app/db.py` | Connection pool; `db.tx()` gives one connection inside one transaction |
| `app/deps.py` | Session authentication, admin check, and project membership/ownership checks |
| `app/routers/` | `auth`, `projects` (members, ownership), `tasks` (dependencies, impact, my tasks, activity), `reports`, `admin` |
| `app/services/dependencies.py` | Cycle detection, transitive chains, delay propagation, and critical path |
| `app/admin_objects.py` | Catalog of predefined views and indexes that admins can create or drop |
| `app/seed.py` | Demo data with deadlines relative to today |
| `tests/` | pytest suite against the `dtm_test` database |

## API overview

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/login`, `/register`, `/logout`, `/password`; `GET /api/auth/me` |
| Projects | `GET/POST /api/projects`; `GET/PATCH/DELETE /api/projects/{id}`; `POST /api/projects/{id}/members`, `DELETE /api/projects/{id}/members/{user}`, `POST /api/projects/{id}/owner` |
| Tasks | `GET/POST /api/projects/{id}/tasks`; `GET/PATCH/DELETE /api/tasks/{id}`; `POST/DELETE /api/tasks/{id}/dependencies`; `GET /api/tasks/{id}/impact`; `GET /api/me/tasks` |
| Reports | `GET /api/projects/{id}/reports`, `/graph`, `/activity` |
| Admin | `GET /api/admin/users`, `PATCH /api/admin/users/{id}/role`, `GET /api/admin/reports/overview`, `GET /api/admin/ddl`, `POST /api/admin/ddl/{name}/create`, `/drop`, `GET /api/admin/views/{name}` |

The full, interactive reference is at `/docs` while the API runs.

## Notes

- Every request runs its statements in one transaction and commits only if the whole request succeeds. Task changes and their history rows are written together.
- Sessions are random 64-character tokens stored in `auth_session`; passwords are hashed with PBKDF2-SHA256 from the standard library. Changing the password signs out the user's other sessions.
- Dependency changes, status changes and task deletion lock the project row, so concurrent requests cannot each pass a check and together break a rule (for example create a cycle). The database trigger is a second line of defence against cycles.
- Recursive SQL with `UNION` finds the reachable part of the dependency graph. Shortest cycle paths, delay propagation and the critical path are then computed over that small subgraph in Python, which keeps dense graphs fast (enumerating every path in SQL grows exponentially).
- Administrators can run only the DDL statements in `app/admin_objects.py`. The request names an object from that catalog and no request text reaches the SQL.
