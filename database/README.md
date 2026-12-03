# Database

PostgreSQL schema, integrity constraints, and the Docker image with pgAudit.

| File | Purpose |
| --- | --- |
| [`schema.sql`](schema.sql) | Tables, constraints, indexes, and triggers. Running it drops and recreates everything. |
| [`001-add-task-archive.sql`](migrations/001-add-task-archive.sql) | Adds archive support to an existing prototype database. |
| [`docker/Dockerfile`](docker/Dockerfile) | `postgres:16` plus the `postgresql-16-pgaudit` package |
| [`docker/init/01-pgaudit.sql`](docker/init/01-pgaudit.sql) | Runs once on a new volume: enables pgAudit and creates the `dtm_test` database |

The API applies `schema.sql` automatically when the database is empty. Parameterized SQL used by a specific API operation lives with its psycopg code in the backend.

## Existing prototype databases

Before starting the updated backend on an existing database, apply the archive migration. From the repository root with the database container running:

```sh
docker compose cp database/migrations/001-add-task-archive.sql db:/tmp/001-add-task-archive.sql
docker compose exec -T db psql -U dtm -d dtm -v ON_ERROR_STOP=1 -f /tmp/001-add-task-archive.sql
```

For a native installation, run the same SQL file with `psql -v ON_ERROR_STOP=1 -f database/migrations/001-add-task-archive.sql` against the database configured for the API. Existing tasks remain active until archived.

## Tables

- `app_user` — accounts with role `regular` or `admin`; `auth_session` — sign-in tokens.
- `project` — owned by one user; `project_member` — membership (the owner is also a member).
- `task` — status `todo`/`in_progress`/`done`, priority, deadline, estimate, and optional `archived_at`. The assignee must be a member of the task's project (composite foreign key to `project_member`); removing a membership clears the assignee.
- `task_dependency` — `task_id` cannot start until `depends_on_task_id` is done. Both tasks must be in the same project (composite foreign keys), a task cannot depend on itself, and the `task_dependency_no_cycle` trigger rejects links that would create a cycle.
- `task_history` — application-level change history written by the API in the same transaction as the change.

## Predefined views and indexes

Administrators create or drop these from the interface. The statements are defined in [`backend/app/admin_objects.py`](../backend/app/admin_objects.py).

| Name | Type | Purpose |
| --- | --- | --- |
| `report_project_progress` | view | Task counts by status and completion percentage per project |
| `report_user_workload` | view | Open, overdue, and estimated remaining work per user |
| `report_blocked_tasks` | view | Unfinished tasks waiting on unfinished prerequisites |
| `report_overdue_tasks` | view | Unfinished tasks past their deadline |
| `idx_task_deadline_open` | index | Partial index on `deadline` for unfinished tasks |
| `idx_task_priority` | index | `(project_id, priority)` for board filters |
| `idx_task_history_changed_at` | index | Recent activity report |
| `idx_task_title_lower` | index | Case-insensitive title lookups |

## pgAudit

`docker-compose.yml` loads pgAudit with `pgaudit.log = ddl,write,role` and `pgaudit.log_relation = on`, so data changes, role changes, and the administrative `CREATE/DROP VIEW` and `CREATE/DROP INDEX` statements are written to the PostgreSQL log. Parameter values are not logged. To see the entries:

```powershell
docker logs dtm-db 2>&1 | Select-String AUDIT
```

The extension settings apply to a new database volume. To start over: `docker compose down -v` and `docker compose up -d`.
