# Backend

FastAPI connects to PostgreSQL through a psycopg connection pool. Use a local PostgreSQL server, Python 3.12 or newer, and `uv`.

## Run locally

From the repository root, create an empty database or use one your local PostgreSQL role can access. Set `DATABASE_URL` to its connection string.

```sh
createdb ceng454_backend
export DATABASE_URL=postgresql:///ceng454_backend
cd backend
uv sync --locked
uv run --locked uvicorn app.main:app
```

In PowerShell, set the variable with `$env:DATABASE_URL = "postgresql://localhost/ceng454_backend"` and use the same `uv` commands. Set the connection string to match your local PostgreSQL credentials and network or socket settings.

Open `http://127.0.0.1:8000/docs` for the API documentation. Call `GET /api/health` to run `SELECT 1`. The endpoint returns HTTP 200 with `{"status":"ok"}` when PostgreSQL responds, or HTTP 503 if it cannot get a working connection. An empty database is enough for this check.

Session and authorization work is tracked under [#6](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/6). Follow the [role and project access rules](../docs/project-scope.md#role-based-access-control) for protected endpoints.
