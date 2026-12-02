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

## Decisions for review

- **Owner membership.** Review the [two enforcement options](#owner-membership-experiment) before changing the schema.
- **History retention.** The prototype deletes task history when its task is deleted. Decide whether the course demo should show deleted-task history or only changes to existing tasks. pgAudit retains its own PostgreSQL log entries according to the server's log configuration.
- **Local setup.** Validate the agreed handwritten DDL and a repeatable two-project fixture with both application roles on the course's PostgreSQL setup to complete #5.
