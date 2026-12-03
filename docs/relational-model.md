# Draft relational model

This ER diagram starts from the [course scope](project-scope.md) and the [prototype schema](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/database/schema.sql). Review it under [issue #5](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/5) before agreeing on the schema.

## Core relationships

```mermaid
erDiagram
    APP_USER ||..o{ PROJECT : owns
    APP_USER ||--o{ PROJECT_MEMBER : joins
    PROJECT ||--o{ PROJECT_MEMBER : has
    PROJECT ||..o{ TASK : contains
    PROJECT_MEMBER |o..o{ TASK : "is assignee on"
    TASK ||--o{ TASK_DEPENDENCY : "is waiting task in"
    TASK ||--o{ TASK_DEPENDENCY : "is prerequisite in"
    TASK ||..o{ TASK_HISTORY : has
    APP_USER |o..o{ TASK_HISTORY : "is actor for"
```

| Table | Primary key | What it stores |
| --- | --- | --- |
| `app_user` | `user_id` | An account and its application role, `regular` or `admin` in the prototype. |
| `project` | `project_id` | A project with one owner. |
| `project_member` | `(project_id, user_id)` | A user's membership in a project. A user can belong to several projects. |
| `task` | `task_id` | A task in one project, with an optional assignee from that project's memberships. |
| `task_dependency` | `(task_id, depends_on_task_id)` | One directed link between two tasks in the same project. The first task waits for the second. |
| `task_history` | `history_id` | A change to one task, including an optional actor, old and new values, and a timestamp. |

The application role controls system administration. Project ownership and membership scope access to individual projects. The prototype uses `auth_session` separately to track signed-in sessions.

## Constraints checked locally

The prototype checks task assignment against a pair of columns.

```sql
FOREIGN KEY (project_id, assignee_id)
    REFERENCES project_member (project_id, user_id)
    ON DELETE SET NULL (assignee_id)
```

With two projects on PostgreSQL 18.6, assigning a task to a user who belonged only to the other project failed. Adding the correct membership made the same assignment succeed. Deleting that membership cleared the assignee and preserved the task's project ID. A dependency between two tasks in the same project succeeded, and an edge to a prerequisite in the other project failed.

For dependency links, both foreign keys use the same `project_id` with their respective task IDs. The primary key makes each pair unique, and a check rejects a task that depends on itself. Cycle detection still requires a graph check. See [dependency implementation #8](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/8).

## Owner membership experiment

A project creator becomes its owner and a member. The prototype API inserts both rows in one transaction. The current `owner_id` foreign key checks that the user exists. A direct insert in a disposable database confirmed that the current schema allows a project whose owner has no membership row.

One database option is to keep the current user foreign key and add a second key against the pair in `project_member`.

```sql
ALTER TABLE project
ADD CONSTRAINT project_owner_member_fk
FOREIGN KEY (project_id, owner_id)
REFERENCES project_member (project_id, user_id)
DEFERRABLE INITIALLY DEFERRED;
```

The new constraint checks the pair at commit. This lets the application insert the project first and the membership second within the same transaction. [PostgreSQL constraint timing](https://www.postgresql.org/docs/16/sql-set-constraints.html).

| Check on local PostgreSQL 18.6 | Observed result |
| --- | --- |
| Create a project and its owner's membership in one transaction | Committed. |
| Create a project without its owner's membership | The insert returned a project ID, then commit failed and rolled back the row. |
| Transfer ownership to a user who belongs only to another project | Rejected. Adding membership in the correct project made the transfer succeed. |
| Delete the current owner's membership | Rejected and the membership remained. |
| Delete the whole project | The project and its memberships were removed. The other project was preserved. |

The deferred key enforces the committed relationship for database writes. An API-only alternative is to take the same project lock before checking and changing ownership or membership in every relevant endpoint. That approach protects writers who use the protocol. FastAPI still needs ownership and role checks with either option. Validate existing owner memberships before adding the constraint to populated data.

## History retention experiment

For [issue #10](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/10), start with two copies of the same project fixture. Each has an API task waiting for a schema task, and the schema task has a history row. Compare the [prototype delete endpoint](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/backend/app/routers/tasks.py#L300-L317) against an archive flag on a disposable PostgreSQL 18.6 database.

| Operation | Observed behavior |
| --- | --- |
| Delete the schema task through FastAPI | The task, its own history, and its dependency link were deleted. The API task remained and received a `dependency_removed` history entry. |
| Set `archived_at` on the schema task | The schema task, its history, and the link remained. The existing blocking query still listed API as waiting for schema. |
| Filter both ends of the link by `archived_at IS NULL` | The active blocking query stopped listing API as blocked. The stored link was preserved. |

Physical deletion clears links with the existing cascades. Archiving keeps the original task identity and history. If the team adopts archiving and treats archived links as inactive, task lookups, graph traversal, and reporting will need the same active-task rule. Decide who can read archived history, how to record archival, and whether restoring a task reactivates its old links. Project deletion still cascades to archived tasks in the current schema.

## Decisions for review

- **Owner membership.** Review the [two enforcement options](#owner-membership-experiment) before changing the schema.
- **History retention.** Review the [delete and archive results](#history-retention-experiment) and choose what users should see after a task is removed from the board.
- **Local setup.** The [two-project review fixture](../database/README.md#review-fixture) exercises both application roles with the prototype schema. Validate the fixture again using the agreed schema and the course PostgreSQL setup to complete #5.
