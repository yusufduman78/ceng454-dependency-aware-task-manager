# Demo walkthrough

This script shows the course requirements in about 15 minutes. It uses the demo data, so run it against a disposable database. Finish the [setup in the README](../README.md#running-locally) first.

## Prepare

The reset replaces every table in the database named by `DATABASE_URL` in `backend/.env`.

```powershell
docker compose up -d --build --wait
cd frontend
$env:VITE_DEMO_ACCOUNTS = 'true'   # lists the demo accounts on the sign-in page
npm run build
cd ../backend
uv run --locked python -m app.cli reset-db --demo
uv run --locked uvicorn app.main:app
```

On macOS or Linux, run the same commands but set the variable with `export VITE_DEMO_ACCOUNTS=true`.

Open <http://127.0.0.1:8000> in two browser windows, one of them private, so you can sign in as two users at once. Every demo account uses the password `1234`.

| Account | Role | Projects |
| --- | --- | --- |
| `aec` | regular | Owner of *CENG454 Course Project* and *Sandbox: Course Website*, member of *Mobile App Redesign* |
| `bob` | regular | Member of *CENG454 Course Project* |
| `carol` | regular | Member of all three projects |
| `dave` | regular | Owner of *Mobile App Redesign*, member of *Sandbox: Course Website* |
| `emre` | regular | No project, so a project owner can add him during the demo |
| `admin` | admin | Member of *CENG454 Course Project* |

*CENG454 Course Project* carries the figures below. *Sandbox: Course Website* is for the changes in section 8 that would otherwise alter them: removing a member, transferring ownership, archiving, and deleting a project. It holds three tasks and one archived task.

Deadlines are relative to the day of the reset. The figures below assume the demo runs on that day and that the steps run in order.

## 1. Projects and the board (DQL)

1. Sign in as `aec`. The home page lists three projects and four open tasks assigned to `aec`, all of them blocked.
2. Open *CENG454 Course Project*. The board shows 10 tasks. Blocked cards show how many prerequisites they wait for, and *Write PostgreSQL schema* is two days overdue.
3. Use the filters. *Overdue* leaves one task, and searching `api` leaves *Implement REST API*.
4. Clear them and turn on *Ready*. It leaves the two tasks that can be worked on now, *#3 Write PostgreSQL schema* and *#6 Build task board UI*: unfinished, with every prerequisite done. Turning on *Blocked* switches *Ready* off and shows the other six open tasks.

The board queries use joins, correlated `count(*)` subqueries for the blocked and ready flags, and `ILIKE` with escaped wildcards for search. *Ready* calls `GET /api/projects/1/tasks?ready=true`.

## 2. Dependencies and status rules (DML)

1. Open *#4 Implement REST API*. The dialog says the task is blocked, and the *In progress* and *Done* buttons are disabled because *#3 Write PostgreSQL schema* is not done. The API enforces the same rule: a direct `PATCH /api/tasks/4` with `{"status": "in_progress"}` returns `409` and names #3.
2. Open *#3 Write PostgreSQL schema*. The *Dependencies* tab lists its prerequisite, the tasks waiting on it, and the full upstream and downstream chain from a recursive query.
3. In the *Add a prerequisite* list, tasks that depend on #3 are disabled with *(depends on this task)*. The interface offers only links the API would accept.

## 3. Cycle rejection under concurrent edits

1. In window A as `aec`, open *#8 Configure pgAudit logging*. Leave the dialog open.
2. In window B, sign in as `bob`, open *#4 Implement REST API*, and add *#8 Configure pgAudit logging* as a prerequisite.
3. Back in window A, the list still offers #4, because the dialog loaded before bob's change. Select *#4 Implement REST API* and click *Link*.
4. The API rejects the link and shows the cycle: *#8 Configure pgAudit logging → #4 Implement REST API → #8 Configure pgAudit logging*.
5. Click *Show in graph*. The dependency graph outlines #8 and #4 in red, draws bob's link from #8 to #4, and runs the rejected link back underneath as a dashed line. *Clear* returns to the normal graph.

![Cycle rejected in the task dialog](images/cycle-rejection.png)

![The rejected cycle highlighted in the dependency graph](images/cycle-graph.png)

Each dependency write locks the project row before it checks for a cycle, so two requests cannot both pass the check. The `task_dependency_no_cycle` trigger repeats the check for writes that bypass the API. [`test_concurrency.py`](../backend/tests/test_concurrency.py) holds a lock until the competing writers are waiting, then confirms that exactly one link survives, through the API and through direct inserts.

In window B, remove the #8 prerequisite from #4 before continuing so the later figures match.

## 4. Replace a prerequisite

1. In window A, reopen #8. Click *Replace* next to *#3 Write PostgreSQL schema*.
2. Choose *#2 Design ER diagram* and click *Replace*. #8 is no longer blocked because #2 is done.
3. The *History* tab shows the removed and added links with `aec` as the actor. The API removes and adds the link in one transaction. A rejected replacement keeps the original link.

Replace the link back to #3 the same way before the next step.

## 5. Reports, critical path, and delay impact

1. Open the *Reports* tab. The figures count up as the page opens: 20% done (2 of 10, also on the progress gauge), six blocked tasks, one overdue task, and 29 days of remaining work. The donut splits the 10 tasks into 2 done, 2 in progress, and 6 to do, and the critical path appears step by step as 19 days from #3 through #4, #7, and #9 to #10.
2. Click *Show in graph* on the critical-path card. The dependency graph highlights the chain *#3 → #4 → #7 → #9 → #10*, and a banner lists it as *Critical path (19 days in sequence)*. Each step in the banner opens its task. *Clear* returns to the normal graph.
3. Go back to *Reports*. Under overdue tasks, click *Impact* next to *#3 Write PostgreSQL schema*. The task dialog opens on *Delay impact* and runs a default projection right away: the days overdue, but at least 3 days. The slack before the downstream deadlines absorbs a 3-day delay, so none of the six downstream tasks finishes later than its baseline.
4. Enter 10 days and click *Analyze impact*. All six downstream tasks now finish later. *#4 Implement REST API* and *#5 Add role-based access control* move by seven days, #5 ends eight days past its deadline, and *#8 Configure pgAudit logging* moves by five days.
5. Open *Dependency graph* and click #3. The selection bar shows its status, its 3-day estimate, an *Overdue* badge, and its upstream and downstream counts. *Analyze delay impact* opens the same projection, and *Open task* opens the dialog.
6. *Activity* lists the changes made during the demo, above earlier status and assignee changes by `aec`, `bob`, and `carol` from the demo data.
7. On the board, with the filters cleared, drag #3 to *Done*. The confirmation reads *#3 moved to Done — unblocked #4, #8*, because #3 was the last unfinished prerequisite of both. Drag #3 back to *In progress* before the next step. The API allows this because neither #4 nor #8 has started.

The critical path comes from `GET /api/projects/1/graph`, which returns it with the nodes and edges. Unfinished archived prerequisites stay on the chain because they still block their dependents.

## 6. Access control

1. In window B as `bob`, open <http://127.0.0.1:8000/admin>. The app returns to the home page, and the API answers `403` to every `/api/admin` request.
2. Open <http://127.0.0.1:8000/projects/2>. The page shows *You are not a member of this project*.
3. Sign in as `admin` and open the same project URL. The administrator is denied too, because administrators have no implicit access to projects.

## 7. Administrative DDL and pgAudit

1. As `admin`, open *Administration → Views & indexes*.
2. Click *CREATE VIEW* on *Blocked tasks*, then *Show rows*. The view lists the blocked tasks across all projects.
3. Click *CREATE INDEX* and then *DROP INDEX* on *Open tasks by deadline* (`idx_task_deadline_open`).
4. Show the audit entries in a terminal:

   ```powershell
   docker compose logs db | Select-String "AUDIT: SESSION" | Select-Object -Last 10
   ```

   On macOS or Linux:

   ```sh
   docker compose logs db | grep "AUDIT: SESSION" | tail -n 10
   ```

   The log contains `DDL,CREATE VIEW,VIEW,public.report_blocked_tasks`, the index statements, and `WRITE` entries for the dependency changes. Each new link also shows an `UPDATE` on `project`, which is the cycle trigger's no-op update that serializes graph writers. pgAudit does not log parameter values, so no password hashes or session tokens appear.

5. *Users & roles* changes a user's application role. The API refuses to demote the last administrator.

## 8. Membership, ownership, and archive

1. In a private window, sign in as `emre`. The home page has no projects, and <http://127.0.0.1:8000/projects/1> shows *You are not a member of this project*.
2. As `bob`, open *Members & settings* in *CENG454 Course Project*. Only the owner can add members, so the form is not offered and the API answers `403`.
3. As `aec`, add `emre` there. Assign *#9 Integration testing*, which had no assignee, to `emre`.
4. Back in `emre`'s window, reload. *CENG454 Course Project* is listed, and #9 is under his open tasks.
5. As `aec`, open *Sandbox: Course Website*. The *Archive* tab holds *Evaluate MongoDB as the database*.
6. Under *Members & settings*, remove `dave`. *Write the home page* loses its assignee, and its *History* tab records the change. The owner cannot be removed.
7. Transfer ownership to `carol`. `aec` can no longer delete the project; `carol` can, and deleting it removes its tasks, members, and links.

The figures in sections 1 to 5 do not change, because none of these steps touches the schedule of *CENG454 Course Project*.

## 9. SQL in psql

To show representative SQL directly, open a session as the application role inside the container.

```powershell
docker compose exec db psql -U dtm -d dtm
```

```sql
-- Everything #10 waits for, directly or transitively.
WITH RECURSIVE chain (task_id, depth) AS (
    SELECT depends_on_task_id, 1 FROM task_dependency WHERE task_id = 10
  UNION
    SELECT d.depends_on_task_id, c.depth + 1
    FROM task_dependency d JOIN chain c ON d.task_id = c.task_id
)
SELECT t.task_id, t.title, t.status, min(c.depth) AS depth
FROM chain c JOIN task t USING (task_id)
GROUP BY t.task_id, t.title, t.status
ORDER BY depth, t.task_id;

-- The trigger rejects a cycle even outside the API.
INSERT INTO task_dependency (project_id, task_id, depends_on_task_id) VALUES (1, 3, 10);
```

The insert fails with `Dependency would create a cycle` and constraint `task_dependency_no_cycle`.

## Reset after the demo

```powershell
cd backend
uv run --locked python -m app.cli reset-db --demo
```

To return to an empty database, run `reset-db` without `--demo`, then create the administrator again with `create-admin`.
