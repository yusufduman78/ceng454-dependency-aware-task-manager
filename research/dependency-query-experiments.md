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
- **Edge replacement.** Start with one edge, API depends on schema. Reverse both endpoints through the prototype `UPDATE` trigger. Then try the same replacement by locking the project, deleting the old edge, and inserting the new one in a single transaction. Add a third task and try a replacement that would create a cycle to verify rollback.
- **Concurrent writes.** Use two `READ COMMITTED` connections to insert opposing edges in an initially empty graph. In each transaction, lock the same project row with `SELECT ... FOR UPDATE` in a separate statement before the insert. Confirm the second connection waits through `pg_blocking_pids`, commit using the first, then inspect the final graph. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED), [row-level locks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS).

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
| Valid edge reversal | The prototype `UPDATE` rejected the reversal while the old edge was visible. A transactional delete and insert accepted the reversal. |
| Replacement that would create a cycle | The insert was rejected, and rollback restored the original edge. |
| Concurrent inserts using the same project lock | The second writer waited for the first to commit, then its insert was rejected. The graph contained exactly the first edge. |

Use upstream traversal to list prerequisites and check insertions for cycles. Use downstream traversal to list potentially affected tasks. For application writers, the local experiment supports locking the project before checking or writing links. The separate insert statement runs after the lock is acquired and sees the prior committed edge under `READ COMMITTED`. A direct-SQL guarantee for writers outside this protocol remains a separate design question.

Before implementing replacement, decide how to represent it in task history and whether to preserve the original edge's creation metadata.

## Delay report comparison

For [issue #9](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/9), run the [prototype's delay calculation](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/blob/37005d0585013cd090a8614f5e8712bb1e849308/backend/app/services/dependencies.py#L232) with zero and four days of delay. The schema is due on 4 December. API and interface both depend on schema. Demo depends on both. All four tasks are unfinished. Recursive SQL returned API, interface, and demo, each once. The service adds each task's estimated calendar days to its latest projected prerequisite finish. When a task has a deadline, the service reports the later of the calculated date and that deadline.

| Task | Deadline | Estimate | Projected finish at +0 → +4 | Days past deadline at +0 → +4 |
| --- | --- | ---: | --- | --- |
| API | 7 December | 3 days | 7 → 11 December | 0 → 4 |
| Interface | 12 December | 1 day | 12 → 12 December | 0 → 0 |
| Demo | 8 December | 1 day | 13 → 13 December | 5 → 5 |

The delayed run flags API and demo as missing deadlines. Only API's lateness increased compared with the zero-delay baseline. Keep reachability, total days past deadline, and additional days caused by the scenario distinct when deciding what the report should display. Confirm how to handle completed tasks, missing deadlines, and prerequisites outside the affected branch before choosing the final reporting rules.
