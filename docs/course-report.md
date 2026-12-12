# Course report

**Dependency-Aware Project and Task Management System**
CENG454 Database Applications, Fall 2026–2027
Ahmet Emir Coşkun, İshak Bedir Yorgancı, Yusuf Duman

## 1. Problem and scope

Teams plan work as tasks that wait for other tasks. A task list alone does not show which work is blocked, whether a new link creates a circular wait, or which deadlines a late task will push back. The system stores projects, members, tasks, and prerequisite links in PostgreSQL and answers those questions with SQL.

The [project scope](project-scope.md) fixes two application roles, `regular` and `admin`, and the project access rules from the course feedback. It also lists the DQL, DML, DDL, and audit features the course requires. This report describes how the final system meets them and what was verified.

## 2. Architecture

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Database | PostgreSQL 16 with pgAudit, in Docker | Tables, keys, check constraints, the cycle trigger, reporting views and indexes, and the audit log |
| API | Python 3.12, FastAPI, psycopg 3 | Sessions, role and project checks, handwritten SQL with bound parameters, transactions |
| Interface | React, Bootstrap 5, Vite | Board, task details, dependency graph, reports, and administration |

Each endpoint runs its statements in one transaction (`Database.tx()` in [`db.py`](../backend/app/db.py)), after the session lookup, which runs in its own short transaction. A task change and its history rows commit together or not at all. Every pooled connection is pinned to `READ COMMITTED`, so the server's default isolation level does not matter (section 6). No ORM or query builder is used. Every value reaches PostgreSQL as a psycopg parameter. SQL text changes at run time in only two ways: board filters append fixed `WHERE` fragments, and the administrative DDL comes from a fixed catalog (section 5.3).

The database has two roles. `dtm_bootstrap` is the container's superuser and is used only by the init scripts. The API connects as `dtm`, which owns the `dtm` and `dtm_test` databases but cannot create databases or roles. Both passwords come from a local `.env` file, and the port is published only on `127.0.0.1`.

## 3. Relational model

The ER diagram and the constraint experiments are in [relational-model.md](relational-model.md). The DDL is split into [`schema.sql`](../database/schema.sql) (core tables), [`auth-schema.sql`](../database/auth-schema.sql) (sessions), and [`workflow-schema.sql`](../database/workflow-schema.sql) (owner membership key and cycle trigger). The API applies all three in one transaction when the database is empty.

| Table | Key | Notes |
| --- | --- | --- |
| `app_user` | `user_id` | Unique `lower(username)`, role checked against `regular` and `admin` |
| `auth_session` | `token_digest` | SHA-256 digest of the session token, never the token itself |
| `project` | `project_id` | `owner_id` must also be a member: deferred composite key to `project_member` |
| `project_member` | `(project_id, user_id)` | Owner and members |
| `task` | `task_id` | Status, priority, deadline, estimate, optional `archived_at`; assignee must be a member |
| `task_dependency` | `(task_id, depends_on_task_id)` | Both ends in the same project; no self-links; no cycles |
| `task_history` | `history_id` | Change type, field, old and new value, actor, time |

The schema enforces these rules even for writes that bypass the API:

- **Assignees are project members.** `task (project_id, assignee_id)` references `project_member (project_id, user_id)` with `ON DELETE SET NULL (assignee_id)`. Removing a member unassigns their tasks and keeps the project ID.
- **Links stay inside one project.** Both foreign keys of `task_dependency` use the same `project_id` against `task (project_id, task_id)`.
- **The owner is a member.** `project_owner_member_fk` is `DEFERRABLE INITIALLY DEFERRED`, so a project and its owner's membership can be inserted in either order within one transaction. The owner's membership cannot be deleted while they own the project.
- **Completion is consistent.** `CHECK ((status = 'done') = (completed_at IS NOT NULL))`.
- **No cycles.** The `task_dependency_no_cycle` trigger runs a recursive reachability query before each insert or update (section 6).

## 4. SQL by category

Every statement below is in the repository as written. The API binds the `%s` placeholders.

### 4.1 DDL

The schema files define the tables, the constraints from section 3, partial and expression indexes, and two PL/pgSQL triggers (`updated_at` maintenance and cycle rejection). Administrators can also run the predefined `CREATE VIEW`, `DROP VIEW`, `CREATE INDEX`, and `DROP INDEX` statements in section 5.3.

### 4.2 DML

- **Registration without a race.** `INSERT ... ON CONFLICT (lower(username)) DO NOTHING RETURNING user_id` relies on the unique index, so two concurrent sign-ups with the same name cannot both succeed.
- **Task changes with history.** `PATCH /api/tasks/{id}` locks the task with `SELECT ... FOR UPDATE`, updates only the submitted fields, and inserts one `task_history` row per changed field in the same transaction.
- **Archive instead of delete.** Removing a task sets `archived_at`. Its history and links stay. Reports and the board filter on `archived_at IS NULL`.
- **Prerequisite replacement.** `PATCH /api/tasks/{id}/dependencies/{old}` deletes the old link and inserts the new one in one transaction, so a rejected replacement leaves the original link in place.

### 4.3 DQL

Blocked tasks use a join with an aggregate:

```sql
SELECT t.task_id, t.title, t.status, t.priority, t.deadline,
       a.full_name AS assignee_name,
       json_agg(json_build_object('task_id', p.task_id, 'title', p.title, 'status', p.status)
                ORDER BY p.task_id) AS waiting_on
FROM task t
JOIN task_dependency d ON d.task_id = t.task_id
JOIN task p ON p.task_id = d.depends_on_task_id AND p.status <> 'done'
LEFT JOIN app_user a ON a.user_id = t.assignee_id
WHERE t.project_id = %s AND t.status <> 'done' AND t.archived_at IS NULL
GROUP BY t.task_id, a.full_name
ORDER BY t.deadline NULLS LAST, t.task_id
```

The full prerequisite chain of a task uses a recursive query:

```sql
WITH RECURSIVE chain (task_id, depth) AS (
    SELECT d.depends_on_task_id, 1 FROM task_dependency d WHERE d.task_id = %(task_id)s
  UNION
    SELECT d.depends_on_task_id, c.depth + 1
    FROM task_dependency d JOIN chain c ON d.task_id = c.task_id
    WHERE c.depth < 500
)
SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
FROM chain c JOIN task t ON t.task_id = c.task_id
GROUP BY t.task_id, t.title, t.status
ORDER BY depth, t.task_id
```

Its rows are `(task_id, depth)` pairs, so `UNION` drops a task that is reached twice at the same depth. The walk is bounded by the number of tasks times the depth, which is capped at 500, not by the number of paths, so it stays fast on dense graphs. The cycle check in section 6 tracks only task IDs and is linear in the number of tasks.

The board's blocked and ready flags use correlated `count(*)` subqueries over `task_dependency`. A task is ready when it is unfinished and every prerequisite is done (`ready=true` adds `(status <> 'done' AND open_prerequisite_count = 0) = %s`).

Project reports, the admin overview, and the predefined views count only tasks that are not archived. An archived prerequisite still blocks the tasks that wait for it, so the critical path keeps it (section 7). The reports use `count(*) FILTER (WHERE ...)` for progress and workload, and date arithmetic against `current_date` for overdue and upcoming work. The session time zone is set from `APP_TIMEZONE`, so "today" matches the team's calendar. Search uses `ILIKE` with escaped `%` and `_`. The board's deadline filter keeps tasks whose deadline falls between today and a chosen number of days ahead (`deadline BETWEEN current_date AND current_date + %s`), or tasks with no deadline (`deadline IS NULL`).

## 5. Access control

### 5.1 Roles and project rules

| Action | `regular` | `admin` |
| --- | --- | --- |
| Create a project | Allowed | Allowed |
| Manage tasks, links, and assignments, and view project reports | Projects they belong to | Projects they belong to |
| Change settings, manage members, transfer or delete a project | Projects they own | Projects they own |
| Manage roles and read administrative reports | Denied | Allowed |
| Create or drop predefined views and indexes | Denied | Allowed |

[`deps.py`](../backend/app/deps.py) resolves the session token to a user and checks membership or ownership with SQL on every protected request. Administrators have no implicit access to projects. The interface hides actions a user cannot perform, but the API repeats each check.

Any signed-in user can search usernames and full names through `GET /api/users`. The member picker needs this so an owner can add someone who is not yet in any of their projects. It returns at most 20 matches, each with only the user ID, username, and full name.

### 5.2 Sessions and passwords

Sign-in returns a random 256-bit token. The database stores only its SHA-256 digest, so a copy of `auth_session` cannot be used to sign in. Passwords use PBKDF2-SHA256 with 600,000 iterations from the standard library. An unknown username still runs a hash comparison, which keeps response times similar. A password change ends the user's other sessions. The first administrator is created with `python -m app.cli create-admin`, which refuses to run once an administrator exists.

### 5.3 Administrative DDL

[`admin_objects.py`](../backend/app/admin_objects.py) defines four reporting views (`report_project_progress`, `report_user_workload`, `report_blocked_tasks`, `report_overdue_tasks`) and four indexes. A request names one catalog entry, and no request text reaches the SQL. Role changes and DDL requests recheck the caller's role inside the write transaction, so a request from an administrator who was just demoted fails. An advisory lock serializes DDL requests, and the API refuses to demote the last administrator.

## 6. Dependency rules and concurrency

A link from task *T* to prerequisite *P* closes a cycle exactly when *T* is already reachable from *P*. The API checks this with a recursive query and, if a cycle exists, returns the shortest cycle path so the interface can show it. The task dialog lists the path and links to the dependency graph, which outlines the tasks in the loop, draws the existing path in red, and shows the rejected link as a dashed line (see the [demo](demo.md#3-cycle-rejection-under-concurrent-edits)).

A check followed by an insert is not enough on its own. Two requests could each check their link, find no cycle, and commit opposite links. Two mechanisms prevent this:

1. **API lock.** Every task and dependency write first runs `SELECT ... FROM project WHERE project_id = %s FOR NO KEY UPDATE`. Writers in the same project run one at a time. Under `READ COMMITTED`, the second writer's cycle query sees the first writer's committed link.
2. **Database trigger.** `task_dependency_no_cycle` updates the project row (`UPDATE project SET description = description`) before its own reachability check. Every writer, including a direct `psql` session, waits for earlier graph changes in that project. The trigger raises SQLSTATE `23514` with the constraint name `task_dependency_no_cycle`, and the API returns `409`.

Status rules follow the graph. A blocked task cannot start or finish. A started task cannot gain an unfinished prerequisite. A finished task cannot reopen while tasks that depend on it are under way.

## 7. Delay impact and critical path

`GET /api/tasks/{id}/impact?delay_days=n` collects the downstream subgraph with a recursive query and processes it in topological order. Each task's projected finish is the latest finish of its prerequisites plus its own estimate, or its deadline if that is later. The analysis runs twice, once without the delay (baseline) and once with it. Each row reports the baseline finish, the projected finish, the added delay, and any days past the deadline. The critical path is the longest chain of unfinished work by estimated days. `GET /api/projects/{id}/reports` and `GET /api/projects/{id}/graph` both return it, with each task's estimate, so the interface can highlight the chain on the dependency graph. Unlike the summary counts, the critical path includes unfinished archived tasks. An archived prerequisite still blocks its dependents, so its estimate stays on the chain until it is done or the link is removed. `test_critical_path_keeps_archived_unfinished_prerequisites` covers this rule.

These longest-path calculations run in Python over the small subgraph returned by SQL. Enumerating every path in SQL grows exponentially with the number of alternative routes, as recorded in [decision 0001](decisions/0001-prototype-1-architecture.md). The [research notes](../research/dependency-query-experiments.md) show how `UNION` visits a shared prerequisite once.

## 8. Auditing

The system records changes at two levels:

- **Application history.** `task_history` records who changed what, in the same transaction as the change. The task dialog and the project activity feed read it.
- **pgAudit.** [`docker-compose.yml`](../docker-compose.yml) loads pgAudit with `pgaudit.log = ddl,write,role` and `pgaudit.log_relation = on`. Data changes and administrative DDL appear in the PostgreSQL log. A change to a user's application role is an `UPDATE` on `app_user`, so it is logged as `WRITE`. pgAudit's `ROLE` class covers database role statements such as `CREATE ROLE` and `GRANT`. `pgaudit.log_parameter = off` keeps bound values out of the log, so password hashes and token digests are not written. The bootstrap script turns statement auditing off while it sets the application role's password.

  Each dependency insert also logs an `UPDATE` on `project`. That is the cycle trigger's no-op update, which makes concurrent graph writers wait their turn (section 6), not a change to the project.

## 9. Verification

Verification happened in two ways. A team member walked through the system by hand on 6 December 2026. Since then, the [Checks workflow](../.github/workflows/checks.yml) has repeated the automatable parts on every pull request and every push to `main`.

### 9.1 Local walkthrough, 6 December 2026

Windows 11 with Docker Desktop, PostgreSQL 16 with pgAudit, Python 3.12, and Node.js 24. The figures are the ones at the time. The current figures are in section 9.2.

| Check | Result |
| --- | --- |
| Backend and frontend tests | The 38 backend tests at the time passed on three consecutive runs. The 12 frontend tests at the time, ESLint, and the production build passed. |
| Clean setup from a new clone and Docker volume, following the README | Schema created on first API start; `create-admin` created the first administrator and refused a second |
| Role and project checks over HTTP | Regular user: `403` for admin endpoints and DDL. Non-member and non-member admin: `403` for the project. No token: `401`. Admin: `200` for view and index create and drop. |
| pgAudit | `CREATE VIEW`, `CREATE INDEX`, `DROP INDEX`, `DROP VIEW`, and data writes logged. No password hashes or role passwords in the log. |
| Browser workflows | Sign-in, board, task dialog, a stale-dialog cycle rejection with the cycle path, prerequisite replacement, delay impact, reports, admin redirect for a regular user, non-member denial, and view creation from the admin screen. No console errors. |
| Upgrade of a prototype database | [`002-integrate-prototype.sql`](../database/migrations/002-integrate-prototype.sql) ran twice. Task history was kept, the missing owner membership was added, the old session became a valid digest, and the owner membership key was added. |

### 9.2 Continuous integration

Each run starts the Docker database from `docker-compose.yml` (PostgreSQL 16 with pgAudit) on Ubuntu, with Python 3.12 and Node.js 24.

| Check | Result |
| --- | --- |
| Backend tests, `uv run --locked pytest` | 45 passed. They include the full [demo walkthrough](demo.md) against the seeded data (board filters including *Ready*, the blocked-task `409`, the stale-dialog cycle `[8, 4, 8]`, prerequisite replacement, the 10-day delay impact, the 19-day critical path from the reports and the graph, access checks, and the administrative DDL), plus serving the built interface and its client-side routes. |
| Concurrent cycle rejection ([`test_concurrency.py`](../backend/tests/test_concurrency.py)) | Through the API, opposite links give one `201` and one `409` with the cycle. Through direct inserts, the trigger rejects the second link with `task_dependency_no_cycle`. One link remains in both cases. API connections stay at `READ COMMITTED` when the server default is `SERIALIZABLE`. |
| Backend lint, `ruff check` and `ruff format --check` | No findings |
| Frontend tests, ESLint, production build | 21 tests passed, no lint findings, and the build has no chunk-size warnings after route-level code splitting |
| pgAudit | The log contains administrative `CREATE VIEW`, `CREATE INDEX`, `DROP INDEX`, and `DROP VIEW` entries and `WRITE` entries. It contains no `pbkdf2_sha256` password hash and no demo password. |
| Database upgrade check ([`upgrade.sh`](../database/checks/upgrade.sh)) | Databases from the prototype 1, archive, and staged schemas are upgraded twice. Their rows are kept, and each upgraded schema contains every object of a fresh one. |

## 10. Limitations

- The demo accounts share the password `1234` and are only for disposable databases. Production builds hide them unless `VITE_DEMO_ACCOUNTS=true`.
- The pgAudit log stays in the container log. A deployment would ship it to separate storage.
- The delay model assumes each deadline was achievable before the delay and that estimates are in calendar days.
- The trigger's serialization relies on `READ COMMITTED`. The API pins every pooled connection to it in [`db.py`](../backend/app/db.py), and a test confirms this even when the server default is `SERIALIZABLE`. A direct client at `REPEATABLE READ` or higher still gets a serialization error from the trigger when its snapshot is older than a concurrent graph change, and must retry.

## 11. Team process and AI use

Work followed the [contribution workflow](../CONTRIBUTING.md): issues with acceptance criteria and focused PRs into `main`, each checked by CI. Until 6 December 2026 a teammate's approval was required before merging. After that ([#29](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/29)), approval became optional. The workflow still asks for a teammate's review of changes to the schema, the access rules, or another member's work. The prototype ([#14](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/14)), the research notes and relational model ([#15](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/15), [#16](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/16)), task archiving ([#17](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/17)), and the staged API and interface work ([#18](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/18)–[#22](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/22)) were integrated under [#13](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/13). Later PRs added the critical path on the graph API and the ready filter ([#36](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/36)), the matching scheduling interface ([#37](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/37)), the automated demo walkthrough in CI ([#38](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/38)), and this documentation update ([#39](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/39)).

AI coding assistants helped write code, tests, and documentation, and every AI-authored issue, PR, and review is labeled `[AI: ...]` on GitHub. The team reviewed the changes and ran the checks in section 9.
