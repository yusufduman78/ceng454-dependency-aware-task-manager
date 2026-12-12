# Backend

FastAPI application, psycopg connections, and parameterized SQL. Authorization follows the [role and project access rules](../docs/project-scope.md#role-based-access-control).

## Setup

Copy [`.env.example`](.env.example) to `backend/.env` and set the `dtm` password in both URLs, as described in the [README](../README.md#configure-and-run). The API does not start without `DATABASE_URL`, and the tests refuse to run unless `TEST_DATABASE_URL` names a different database.

```powershell
uv sync --locked                                       # creates backend/.venv
uv run --locked uvicorn app.main:app --reload          # http://127.0.0.1:8000, docs at /docs
uv run --locked pytest                                 # tests against TEST_DATABASE_URL
uv run --locked ruff check app tests                   # lint
uv run --locked python -m app.cli create-admin NAME "Full Name"   # first administrator
uv run --locked python -m app.cli reset-db --demo      # replace all data with demo data
```

`reset-db` drops every table in `DATABASE_URL`, so use it only on a disposable database. Without `--demo` it leaves an empty schema. `APP_TIMEZONE` (default `Europe/Istanbul`) decides what "today" and "overdue" mean in SQL. When `frontend/dist` exists (after `npm run build`), the API also serves the web interface.

## Structure

| Path | Purpose |
| --- | --- |
| `app/main.py` | App factory, schema creation under an advisory lock, error handling, serving the built interface |
| `app/db.py` | Connection pool; `db.tx()` gives one connection inside one transaction |
| `app/deps.py` | Session authentication, admin check, and project membership/ownership checks |
| `app/routers/` | `auth`, `projects` (members, ownership), `tasks` (dependencies, impact, my tasks, activity), `reports`, `admin` |
| `app/services/dependencies.py` | Cycle detection, transitive chains, delay propagation, and critical path |
| `app/admin_objects.py` | Catalog of predefined views and indexes that admins can create or drop |
| `app/cli.py` | `create-admin` and `reset-db` commands |
| `app/seed.py` | Demo data with deadlines relative to today |
| `tests/` | pytest suite against the `dtm_test` database, including concurrent cycle checks |

## API overview

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/auth/login`, `/register`, `/logout`, `/password`; `GET /api/auth/me` |
| Projects | `GET /api/users`; `GET/POST /api/projects`; `GET/PATCH/DELETE /api/projects/{id}`; `GET/POST /api/projects/{id}/members`, `DELETE /api/projects/{id}/members/{user}`, `POST /api/projects/{id}/owner` |
| Tasks | `GET/POST /api/projects/{id}/tasks` (filters: `status`, `priority`, `assignee_id`, `unassigned`, `blocked`, `ready`, `overdue`, `due_within`, `no_deadline`, `archived`, `q`); `GET/PATCH/DELETE /api/tasks/{id}`; `POST /api/tasks/{id}/dependencies`, `PATCH/DELETE /api/tasks/{id}/dependencies/{prerequisite}`; `GET /api/tasks/{id}/impact`; `GET /api/me/tasks` |
| Reports | `GET /api/projects/{id}/reports`, `/graph` (nodes, edges, and the critical path), `/activity` |
| Admin | `GET /api/admin/users`, `PATCH /api/admin/users/{id}/role`, `GET /api/admin/reports/overview`, `GET /api/admin/ddl`, `POST /api/admin/ddl/{name}/create`, `/drop`, `GET /api/admin/views/{name}` |

The full, interactive reference is at `/docs` while the API runs.

## Notes

- Each endpoint runs its statements in one transaction and commits only if the whole endpoint succeeds. The session lookup runs first, in its own short transaction. Task changes and their history rows are written together.
- Pooled connections are pinned to `READ COMMITTED` (`app/db.py`). The project-row locks and the cycle trigger rely on each statement seeing rows committed while it waited.
- Sessions are random 64-character tokens. `auth_session` stores only their SHA-256 digests. Passwords are hashed with PBKDF2-SHA256 (600,000 iterations) from the standard library. Changing the password signs out the user's other sessions.
- Every task, dependency, and membership write locks the project row first, so concurrent requests cannot each pass a check and together break a rule, such as creating a cycle. The `task_dependency_no_cycle` trigger also serializes graph writers that bypass the API.
- Role changes and administrative DDL recheck the caller's role inside the write transaction.
- Recursive SQL with `UNION` finds the reachable part of the dependency graph. Shortest cycle paths, delay propagation and the critical path are then computed over that small subgraph in Python, which keeps dense graphs fast (enumerating every path in SQL grows exponentially). The critical path keeps unfinished archived prerequisites, because they still block their dependents.
- Administrators can run only the DDL statements in `app/admin_objects.py`. The request names an object from that catalog and no request text reaches the SQL.
