# Audit and reporting experiments

## Question

Which operations appear in the database audit log, and how do the prototype's reporting objects and application history behave? Tracked in [issue #4](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/4), with implementation work in [#10](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/10) and [#11](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/11).

## Sources and experiments

- **Audit setup.** Local PostgreSQL 18.6 with pgAudit 18.1, preloaded through `shared_preload_libraries`. After `CREATE EXTENSION pgaudit`, set `pgaudit.log = 'write, ddl'`, `pgaudit.log_relation = on`, and `pgaudit.log_parameter = off` for the test session. Complete task 1, insert the history row in the same transaction, then create, read, and drop a view over task IDs and statuses. See the [pgAudit settings](https://github.com/pgaudit/pgaudit#settings).
- **Application history.** Read the old status before updating a task, then store the actor and old and new statuses. In a separate transaction, use a nonexistent actor to force the history insert to fail.
- **Reporting view and authorization.** Use the [prototype's fixed reporting catalog](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/backend/app/admin_objects.py) through its FastAPI endpoints. Seed one project with three tasks, one completed, and sign in as a regular project member and as an admin. Create and read `report_project_progress`, finish a second task, read the view again, and drop it.
- **Index plan.** Seed 20,000 completed tasks and 200 open tasks, including 10 overdue. Run `ANALYZE task` and inspect the overdue-task query with `EXPLAIN (ANALYZE, BUFFERS)` before adding `idx_task_deadline_open`, after adding it, and after dropping it.

## Findings and open questions

| Check | Observed result |
| --- | --- |
| pgAudit log | `WRITE UPDATE` on `task`, `WRITE INSERT` on `task_history`, and `DDL CREATE VIEW` and `DDL DROP VIEW` on the test view. The statement showed bind placeholders and the parameter field was marked `<not logged>`. |
| Application history | Task 1 changed from `todo` to `done` under application user 1. The invalid actor test rolled back the task update. The database log identified the PostgreSQL connection role. |
| Reporting view | Regular-user create and drop requests returned HTTP 403. The admin created and dropped the view. The view changed from 33.3% to 66.7% after the regular member completed the second task. Dropping the view preserved all three tasks. |
| Index plan | Sequential scan before and after dropping the index, index scan while present. All three runs returned the same 10 rows. The plan recorded 311, 1, and 311 shared-buffer hits for this fixture. |

## PostgreSQL 16 verification

Repeat the audit checks on a disposable native PostgreSQL 16.16 server with pgAudit 16.2. Preload the extension and create it in the scratch database, then use `pgaudit.log = 'write, ddl, role'`, `pgaudit.log_relation = on`, and `pgaudit.log_parameter = off` in the test session. The prototype's 34 backend tests also passed against a separate database on the same server. [PostgreSQL 16.16 source](https://ftp.postgresql.org/pub/source/v16.16/).

| Logged class | Verified statements |
| --- | --- |
| `WRITE` | `UPDATE` on `task` and `INSERT` on `task_history` |
| `DDL` | `CREATE VIEW`, `DROP VIEW`, `CREATE INDEX`, `DROP INDEX` |
| `ROLE` | `CREATE ROLE` and `DROP ROLE` for a temporary PostgreSQL role |

The `psql` test used literal values in the statement text. Those literals appeared in the log even though the separate parameter field was marked `<not logged>`. The PostgreSQL role test is separate from changing an application role stored in `app_user`.

Repeat the checks in the project's Docker setup. Decide which operation classes and logged data to retain, and verify the privileges needed by the database role that executes predefined reporting commands.
