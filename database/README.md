# Database

PostgreSQL schema, integrity constraints, and the Docker image with pgAudit.

| File | Purpose |
| --- | --- |
| [`schema.sql`](schema.sql) | Core tables, constraints, indexes, and the `updated_at` trigger |
| [`auth-schema.sql`](auth-schema.sql) | `auth_session`, which stores SHA-256 digests of session tokens |
| [`workflow-schema.sql`](workflow-schema.sql) | Owner membership key and the `task_dependency_no_cycle` trigger |
| [`queries.sql`](queries.sql) | Every SQL statement of the project in one file for the course submission: schema, admin views and indexes, each API query with its parameters, and maintenance statements. Running it on an empty database checks every statement and rolls back. |
| [`reset.sql`](reset.sql) | Drops every application table. Used only by `reset-db` and the tests. |
| [`migrations/`](migrations/) | Upgrades for databases created by earlier versions |
| [`checks/upgrade.sh`](checks/upgrade.sh) | Upgrades databases from earlier versions and compares them with a fresh one |
| [`examples/two-project-fixture.sql`](examples/two-project-fixture.sql) | Two-project fixture used in the [relational model](../docs/relational-model.md) experiments |
| [`docker/Dockerfile`](docker/Dockerfile) | `postgres:16` plus the `postgresql-16-pgaudit` package |
| [`docker/init/`](docker/init/) | Runs once on a new volume: enables pgAudit, creates `dtm_test`, and creates the `dtm` application role |

When the database is empty, the API applies `schema.sql`, `auth-schema.sql`, and `workflow-schema.sql` in one transaction. Parameterized SQL used by a specific API operation lives with its psycopg code in the backend.

## Roles

The container's superuser is `dtm_bootstrap`, and its password is `POSTGRES_PASSWORD` in the root `.env`. The init scripts use it once to create the `dtm` login role with `DTM_APP_PASSWORD` and make `dtm` the owner of the `dtm` and `dtm_test` databases. The API and the tests connect as `dtm`, which cannot create databases or roles.

The init scripts run only when the volume is created. To change either password later, use `ALTER ROLE` as `dtm_bootstrap`, or recreate the volume.

## Upgrade an existing database

Databases created by prototype 1 ([#14](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/14)) or the staged API work ([#18](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/18)–[#22](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/22)) need [`002-integrate-prototype.sql`](migrations/002-integrate-prototype.sql). The API refuses to start until it has run. The script:

- adds `task.archived_at` through [`001-add-task-archive.sql`](migrations/001-add-task-archive.sql),
- creates `auth_session` if it is missing, or replaces stored tokens with their digests so existing sessions stay valid,
- adds a missing owner membership to each project,
- stops with an error if existing links contain a cycle,
- adds the owner membership key and the updated cycle trigger.

Stop the API, then run the script from the repository root. It runs in one transaction, and running it again changes nothing.

```powershell
docker compose cp database db:/tmp/database
docker compose exec -T db psql -U dtm -d dtm -v ON_ERROR_STOP=1 -f /tmp/database/migrations/002-integrate-prototype.sql
```

A volume created by prototype 1 keeps its original roles, because the init scripts ran with the old settings. Its `dtm` role is the superuser with the password `dtm_dev_password`, and there is no `dtm_bootstrap`. To keep such a volume, set `DTM_APP_PASSWORD=dtm_dev_password` in `.env` and use the same password in `backend/.env`. To get the separate roles, export the data and load it into a new volume. For a native installation, run the same script with `psql -v ON_ERROR_STOP=1 -f database/migrations/002-integrate-prototype.sql` from the repository root.

### Check the upgrade path

[`checks/upgrade.sh`](checks/upgrade.sh) builds databases from the prototype 1, archive, and staged `main` schemas of earlier commits, adds existing rows, and runs the upgrade twice on each. It then confirms that the rows were kept, every owner is a member, and the stored session still matches its token. Each upgraded schema must contain every column, constraint, index, trigger, and function of a fresh database. Objects left from an old schema are listed, such as the unused `auth_session.created_at` column from prototype 1. CI runs the check on every pull request. To run it locally with the database container running, use Bash (Git Bash on Windows) from the repository root:

```sh
bash database/checks/upgrade.sh
```

It needs the full Git history and creates and drops databases named `upgrade_*`.

## Tables

- `app_user` — accounts with role `regular` or `admin`; `auth_session` — SHA-256 digests of sign-in tokens.
- `project` — owned by one user; `project_member` — membership. The deferred key `project_owner_member_fk` requires the owner to be a member.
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

`docker-compose.yml` loads pgAudit with `pgaudit.log = ddl,write,role` and `pgaudit.log_relation = on`, so data changes and the administrative `CREATE/DROP VIEW` and `CREATE/DROP INDEX` statements are written to the PostgreSQL log. A change to a user's application role is an `UPDATE` on `app_user` and is logged as `WRITE`. The `role` class covers database role statements such as `CREATE ROLE`, and the init script turns auditing off while it creates the `dtm` role, so its password is not logged. Parameter values are not logged. To see the entries:

```powershell
docker compose logs db | Select-String "AUDIT: SESSION"
```

The `-c` settings in `docker-compose.yml` apply on every container start. To start over with an empty volume, run `docker compose down -v` and then `docker compose up -d --wait`. This deletes all data.
