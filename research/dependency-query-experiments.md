# Dependency query experiments

## Question

How can handwritten SQL explain why a task is waiting and find every downstream task that a delay could affect? Tracked in [issue #3](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/3).

## Sources and experiments

The experiments ran on local PostgreSQL 18.6 with psycopg 3.3.9 and disposable databases initialized from the [prototype schema](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/database/schema.sql). Project and task IDs were bound as query parameters.

- **Input.** In project 1, task 2 (API) depends on task 1 (schema), and task 3 (interface) depends on task 2. All three start as `todo`. A second project has separate tasks and dependencies.
- **Direct waiting reasons.** Join `task_dependency` to `task` twice, once for the waiting task and once for its prerequisite. Filter by project and require both tasks to be unfinished.
- **Downstream traversal.** Start with the edges whose prerequisite is task 1. In the recursive step, look for edges whose prerequisite is a task from the previous step. Use `UNION` over task IDs to eliminate repeated visits. For the converging-path check, add task 4 (demo), which depends on both tasks 2 and 3.
- **Sequential cycle check.** On the original chain, try to make task 1 depend on task 3 through the prototype trigger.

## Findings and open questions

| Check | Observed result |
| --- | --- |
| Direct waiting reasons before completion | API waits for schema. Interface waits for API. |
| Direct waiting reasons after schema completes | Interface still waits for API. |
| Downstream of schema | API and interface. The demo appears once after adding the two converging paths. |
| Query with project 2 and the starting task from project 1 | Empty result. |
| Sequential cycle attempt | The database rejected the edge. |

The traversal can list potentially affected tasks. The actual delay report still needs rules for how deadline slippage is calculated and how completed tasks are treated. Compare upstream and downstream traversal under #3 and verify edge replacement and concurrent writes before relying on the trigger as a database-level guarantee.
