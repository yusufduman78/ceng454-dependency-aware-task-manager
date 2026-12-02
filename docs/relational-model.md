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

## Decisions for review

- **Owner membership.** The proposal requires project creators to become members. The prototype's owner foreign key points to `app_user`. Decide whether to enforce continued owner membership through a deferred composite foreign key or through the application transaction that changes ownership or membership.
- **History retention.** The prototype deletes task history when its task is deleted. Decide whether the course demo should show deleted-task history or only changes to existing tasks. pgAudit retains its own PostgreSQL log entries according to the server's log configuration.
- **Local setup.** Validate the agreed handwritten DDL and a repeatable two-project fixture with both application roles on the course's PostgreSQL setup to complete #5.
