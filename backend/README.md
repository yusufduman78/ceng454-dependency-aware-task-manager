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

## Sign in and use protected routes

On an empty local database, apply the core schema and then the session table from the repository root.

```sh
psql -X -v ON_ERROR_STOP=1 --single-transaction -d "$DATABASE_URL" \
  -f database/schema.sql -f database/auth-schema.sql
```

If `database/schema.sql` is pending review, use the version in [schema PR #16](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/16).

```sh
git fetch origin pull/16/head
git show FETCH_HEAD:database/schema.sql | \
  psql -X -v ON_ERROR_STOP=1 --single-transaction -d "$DATABASE_URL" \
    -f - -f database/auth-schema.sql
```

Use `POST /api/auth/register` with `username`, `full_name`, and `password` to create a regular account. Registration and `POST /api/auth/login` return a session token and the public user fields. In Swagger UI, enter the token using **Authorize**, then call `GET /api/auth/me`. The token expires after 12 hours. `POST /api/auth/logout` revokes the current token.

The operator of a local database can bootstrap the first admin after registering an account. Replace `course_admin` with that account's username.

```sql
UPDATE app_user
SET role = 'admin'
WHERE username = 'course_admin';
```

An admin can list accounts with `GET /api/admin/users` and set an account's role with `PATCH /api/admin/users/{user_id}/role`. Sessions read the current role from PostgreSQL on each protected request.

Any signed-in account can create a project with `POST /api/projects`, sending `name` and an optional `description`. The API inserts the project with the caller as owner and adds the caller's membership in the same transaction. `GET /api/projects` lists the projects the caller belongs to, newest first, with the owner's username and the caller's join time. Admins see only the projects they belong to.

A project member can read `GET /api/projects/{project_id}`. Updating the name or description with `PATCH /api/projects/{project_id}` requires ownership and membership. Membership management is tracked in [#7](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/7).

Until membership endpoints exist, add a second member directly in SQL. Replace the IDs with the project's `project_id` and the other account's `user_id`.

```sql
INSERT INTO project_member (project_id, user_id)
VALUES (1, 2);
```
