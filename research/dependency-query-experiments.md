# Dependency query experiments

## Question

How can handwritten SQL explain why a task is waiting, find its prerequisites and downstream tasks, and detect when a proposed link would close a cycle? Tracked in [issue #3](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/3).

## Sources and experiments

The experiments ran on local PostgreSQL 18.6 with psycopg 3.3.9 and disposable databases initialized from the [prototype schema](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/database/schema.sql). Project and task IDs were bound as query parameters.

- **Input.** In project 1, task 2 (API) depends on task 1 (schema), and task 3 (interface) depends on task 2. All three start as `todo`. A second project has separate tasks and dependencies.
- **Direct waiting reasons.** Join `task_dependency` to `task` twice, once for the waiting task and once for its prerequisite. Filter by project and require both tasks to be unfinished.
- **Downstream traversal.** Start with the edges whose prerequisite is task 1. In the recursive step, look for edges whose prerequisite is a task from the previous step. Use `UNION` over task IDs to eliminate repeated visits. For the converging-path check, add task 4 (demo), which depends on both tasks 2 and 3.
- **Sequential cycle check.** On the original chain, try to make task 1 depend on task 3 through the prototype trigger.
- **Upstream traversal.** In a separate diamond fixture, API and interface both require schema. Demo requires API and interface. Seed the recursion with the selected task's direct prerequisites, then follow each prerequisite's own prerequisites. Use `UNION` over task IDs so the schema appears once even when reachable by two paths.
- **Candidate links.** To decide whether a task can depend on a proposed prerequisite, traverse upstream from that prerequisite and use `SELECT EXISTS` to see whether the task is already reachable. Compare the result with the prototype trigger by attempting an insertion that closes a cycle and a valid redundant link. Also attempt a link to a task in the second project.

## Findings and open questions

| Check | Observed result |
| --- | --- |
| Direct waiting reasons before completion | API waits for schema. Interface waits for API. |
| Direct waiting reasons after schema completes | Interface still waits for API. |
| Downstream of schema | API and interface. The demo appears once after adding the two converging paths. |
| Query with project 2 and the starting task from project 1 | Empty result. |
| Sequential cycle attempt | The database rejected the edge. |
| Upstream of demo in the diamond | Schema, API, and interface, each once. API and interface each have schema as their only prerequisite. Schema has none. |
| Candidate where schema waits for demo | The check returned `true`. The trigger rejected the insert and preserved the original four links. |
| Candidate where demo also waits directly for schema | The check returned `false` and the insert succeeded. |
| Candidate where demo waits for a task in another project | PostgreSQL rejected the edge through the same-project foreign key. |

Use upstream traversal to list prerequisites and check a proposed insertion for a cycle. Use downstream traversal to list potentially affected tasks. The actual delay report still needs rules for how deadline slippage is calculated and how completed tasks are treated. Verify edge replacement and concurrent writes separately before relying on the trigger as a database-level guarantee.
