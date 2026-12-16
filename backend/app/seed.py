"""Demo data so the prototype has something to show right after setup.

Deadlines are relative to today, so overdue and upcoming reports stay meaningful.

*CENG454 Course Project* carries the figures in ``docs/demo.md``. The other data
lets the demo show every role without changing those figures: ``emre`` belongs to
no project so a project owner can add him, and the *Sandbox* project is the place
to remove a member, transfer ownership, and delete a project.
"""

from __future__ import annotations

from datetime import timedelta

import psycopg

from .security import hash_password

DEMO_PASSWORD = "1234"

USERS = [
    ("admin", "Ada Admin", "admin"),
    ("aec", "Ahmet Emir Coşkun", "regular"),
    ("bob", "Bob Builder", "regular"),
    ("carol", "Carol Chen", "regular"),
    ("dave", "Dave Diaz", "regular"),
    ("emre", "Emre Yılmaz", "regular"),
]

# (key, title, status, priority, assignee, deadline offset in days, estimate, prerequisites)
WEBSITE_TASKS = [
    ("req", "Collect requirements", "done", "high", "aec", -20, 3, []),
    ("er", "Design ER diagram", "done", "high", "bob", -14, 4, ["req"]),
    ("schema", "Write PostgreSQL schema", "in_progress", "critical", "bob", -2, 3, ["er"]),
    ("api", "Implement REST API", "todo", "high", "carol", 6, 5, ["schema"]),
    ("auth", "Add role-based access control", "todo", "high", "aec", 8, 3, ["api"]),
    ("ui", "Build task board UI", "in_progress", "medium", "carol", 10, 6, ["req"]),
    ("reports", "Progress and workload reports", "todo", "medium", "aec", 14, 4, ["api", "ui"]),
    ("audit", "Configure pgAudit logging", "todo", "low", "bob", 4, 1, ["schema"]),
    ("test", "Integration testing", "todo", "high", None, 18, 4, ["auth", "reports", "audit"]),
    ("report", "Write course report", "todo", "medium", "aec", 21, 3, ["test"]),
]

MOBILE_TASKS = [
    ("wire", "Wireframes", "done", "medium", "dave", -10, 2, []),
    ("proto", "Clickable prototype", "in_progress", "high", "dave", -1, 3, ["wire"]),
    ("usab", "Usability test with 5 users", "todo", "high", "carol", 5, 2, ["proto"]),
    ("fix", "Apply usability fixes", "todo", "medium", "aec", 9, 3, ["usab"]),
]


SANDBOX_TASKS = [
    ("theme", "Pick a site theme", "done", "low", "carol", -3, 1, []),
    ("home", "Write the home page", "in_progress", "medium", "dave", 3, 2, ["theme"]),
    ("publish", "Publish the site", "todo", "medium", None, 7, 1, ["home"]),
]

# Archived in the Sandbox project. The dependency graph also draws archived
# tasks, so keeping it out of *CENG454 Course Project* leaves that graph as is.
ARCHIVED_TASK = ("mongo", "Evaluate MongoDB as the database", "todo", "low", None, 30, 2, [])

# (task key, user, field, old value, new value): earlier edits for the activity feed.
COURSE_HISTORY = [
    ("req", "aec", "status", "todo", "in_progress"),
    ("req", "aec", "status", "in_progress", "done"),
    ("er", "bob", "status", "in_progress", "done"),
    ("schema", "aec", "assignee", None, "bob"),
    ("schema", "bob", "status", "todo", "in_progress"),
    ("ui", "carol", "status", "todo", "in_progress"),
    ("test", "aec", "priority", "medium", "high"),
]


def seed(conn: psycopg.Connection) -> None:
    pw = hash_password(DEMO_PASSWORD)
    ids: dict[str, int] = {}
    for username, full_name, role in USERS:
        row = conn.execute(
            """
            INSERT INTO app_user (username, full_name, password_hash, role)
            VALUES (%s, %s, %s, %s) RETURNING user_id
            """,
            (username, full_name, pw, role),
        ).fetchone()
        ids[username] = row["user_id"]

    course = _project(
        conn,
        ids,
        "CENG454 Course Project",
        "Dependency-aware task manager built for the Database Applications course.",
        owner="aec",
        members=["bob", "carol", "admin"],
        tasks=WEBSITE_TASKS,
    )
    _project(
        conn,
        ids,
        "Mobile App Redesign",
        "Redesign of the companion mobile app.",
        owner="dave",
        members=["carol", "aec"],
        tasks=MOBILE_TASKS,
    )

    # Added after both projects so the IDs above stay the same as before.
    for key, username, field, old, new in COURSE_HISTORY:
        _change(conn, course["tasks"][key], ids[username], field, old, new)

    sandbox = _project(
        conn,
        ids,
        "Sandbox: Course Website",
        "Practice project for membership and ownership changes. Safe to delete.",
        owner="aec",
        members=["dave", "carol"],
        tasks=SANDBOX_TASKS,
    )
    archived = _tasks(conn, ids, sandbox["project_id"], "aec", [ARCHIVED_TASK])["mongo"]
    archived_at = conn.execute(
        "UPDATE task SET archived_at = now() WHERE task_id = %s RETURNING archived_at", (archived,)
    ).fetchone()["archived_at"]
    _change(conn, archived, ids["aec"], "archived_at", None, archived_at.isoformat())


def _change(conn, task_id, user_id, field, old, new) -> None:
    conn.execute(
        """
        INSERT INTO task_history (task_id, changed_by, change_type, field_name, old_value, new_value)
        VALUES (%s, %s, 'updated', %s, %s, %s)
        """,
        (task_id, user_id, field, old, new),
    )


def _project(conn, ids, name, description, *, owner, members, tasks) -> dict:
    project_id = conn.execute(
        "INSERT INTO project (name, description, owner_id) VALUES (%s, %s, %s) RETURNING project_id",
        (name, description, ids[owner]),
    ).fetchone()["project_id"]
    for username in [owner, *members]:
        conn.execute(
            "INSERT INTO project_member (project_id, user_id) VALUES (%s, %s)",
            (project_id, ids[username]),
        )
    return {"project_id": project_id, "tasks": _tasks(conn, ids, project_id, owner, tasks)}


def _tasks(conn, ids, project_id, owner, tasks) -> dict[str, int]:
    today = conn.execute("SELECT current_date AS d").fetchone()["d"]
    task_ids: dict[str, int] = {}
    for key, title, status, priority, assignee, offset, estimate, _ in tasks:
        task_id = conn.execute(
            """
            INSERT INTO task (project_id, title, status, priority, assignee_id, deadline,
                              estimated_days, created_by, completed_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s,
                    CASE WHEN %s = 'done' THEN now() ELSE NULL END)
            RETURNING task_id
            """,
            (
                project_id,
                title,
                status,
                priority,
                ids[assignee] if assignee else None,
                today + timedelta(days=offset),
                estimate,
                ids[owner],
                status,
            ),
        ).fetchone()["task_id"]
        task_ids[key] = task_id
        conn.execute(
            """
            INSERT INTO task_history (task_id, changed_by, change_type, new_value)
            VALUES (%s, %s, 'created', %s)
            """,
            (task_id, ids[owner], title),
        )
    for key, *_rest, prereqs in tasks:
        for prereq in prereqs:
            conn.execute(
                """
                INSERT INTO task_dependency (project_id, task_id, depends_on_task_id, created_by)
                VALUES (%s, %s, %s, %s)
                """,
                (project_id, task_ids[key], task_ids[prereq], ids[owner]),
            )
    return task_ids
