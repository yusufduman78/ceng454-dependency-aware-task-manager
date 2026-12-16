"""End-to-end verification of the course demo walkthrough and SPA serving.

Runs the steps in ``docs/demo.md`` against the seeded demo database so any
drift between ``seed.py``, the API rules, and the demo figures fails CI.
"""

from __future__ import annotations

from dataclasses import replace

from fastapi.testclient import TestClient

from app.main import create_app, init_database
from app.seed import DEMO_PASSWORD


def _login(client: TestClient, username: str) -> dict[str, str]:
    r = client.post("/api/auth/login", json={"username": username, "password": DEMO_PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_course_demo_walkthrough(settings, db):
    """Execute docs/demo.md §§1-8 against a freshly seeded demo database."""
    init_database(db, settings, force=True, with_seed=True)

    with TestClient(create_app(settings)) as client:
        aec = _login(client, "aec")
        bob = _login(client, "bob")
        admin = _login(client, "admin")

        # 1. Projects and the board (DQL)
        projects = client.get("/api/projects", headers=aec).json()
        assert {p["name"] for p in projects} == {
            "CENG454 Course Project",
            "Mobile App Redesign",
            "Sandbox: Course Website",
        }
        my_open = client.get("/api/me/tasks", headers=aec).json()
        assert len(my_open) == 4 and all(t["is_blocked"] for t in my_open)

        board = client.get("/api/projects/1/tasks", headers=aec).json()
        assert len(board) == 10
        overdue = client.get("/api/projects/1/tasks?overdue=true", headers=aec).json()
        assert [t["task_id"] for t in overdue] == [3]
        assert overdue[0]["days_overdue"] == 2
        search_api = client.get("/api/projects/1/tasks?q=api", headers=aec).json()
        assert [t["task_id"] for t in search_api] == [4]
        ready = client.get("/api/projects/1/tasks?ready=true", headers=aec).json()
        assert sorted(t["task_id"] for t in ready) == [3, 6]

        # 2. Dependencies and status rules (DML)
        t4 = client.get("/api/tasks/4", headers=aec).json()
        assert t4["is_blocked"] is True
        r = client.patch("/api/tasks/4", headers=aec, json={"status": "in_progress"})
        assert r.status_code == 409 and "#3" in r.json()["detail"]

        t3 = client.get("/api/tasks/3", headers=aec).json()
        assert {p["task_id"] for p in t3["all_prerequisites"]} == {1, 2}
        assert {d["task_id"] for d in t3["all_dependents"]} == {4, 5, 7, 8, 9, 10}

        # 3. Cycle rejection under concurrent edits (stale dialog scenario)
        assert (
            client.post("/api/tasks/4/dependencies", headers=bob, json={"depends_on_task_id": 8}).status_code
            == 201
        )
        r = client.post("/api/tasks/8/dependencies", headers=aec, json={"depends_on_task_id": 4})
        assert r.status_code == 409
        assert [n["task_id"] for n in r.json()["detail"]["cycle"]] == [8, 4, 8]
        # Clean up bob's temporary link so downstream figures match the script.
        assert client.delete("/api/tasks/4/dependencies/8", headers=bob).status_code == 200

        # 4. Replace a prerequisite in one transaction
        r = client.patch("/api/tasks/8/dependencies/3", headers=aec, json={"depends_on_task_id": 2})
        assert r.status_code == 200 and r.json()["is_blocked"] is False
        t8 = client.get("/api/tasks/8", headers=aec).json()
        recent_changes = [(h["change_type"], h["changed_by_username"]) for h in t8["history"][:2]]
        assert recent_changes == [("dependency_added", "aec"), ("dependency_removed", "aec")]
        # Restore #3 so §5 matches the original schedule.
        r = client.patch("/api/tasks/8/dependencies/2", headers=aec, json={"depends_on_task_id": 3})
        assert r.status_code == 200 and r.json()["is_blocked"] is True

        # 5. Delay impact, reports, and critical path on the graph
        impact = client.get("/api/tasks/3/impact?delay_days=10", headers=aec).json()
        affected = {a["task_id"]: a for a in impact["affected"]}
        assert set(affected) == {4, 5, 7, 8, 9, 10}
        assert all(a["additional_delay_days"] > 0 for a in affected.values())
        assert affected[4]["additional_delay_days"] == 7
        assert affected[5]["additional_delay_days"] == 7 and affected[5]["slip_days"] == 8
        assert affected[8]["additional_delay_days"] == 5

        rep = client.get("/api/projects/1/reports", headers=aec).json()
        s = rep["summary"]
        assert (s["total"], s["done"], s["in_progress"], s["todo"]) == (10, 2, 2, 6)
        assert float(s["percent_done"]) == 20.0
        assert (s["blocked"], s["overdue"], s["remaining_days"]) == (6, 1, 29)
        cp = rep["critical_path"]
        assert cp["total_days"] == 19
        assert [t["task_id"] for t in cp["tasks"]] == [3, 4, 7, 9, 10]
        assert [t["estimated_days"] for t in cp["tasks"]] == [3, 5, 4, 4, 3]

        graph = client.get("/api/projects/1/graph", headers=aec).json()
        assert graph["critical_path"] == cp
        assert len(graph["nodes"]) == 10 and all(n["estimated_days"] >= 1 for n in graph["nodes"])

        # 6. Access control (unauthenticated 401, regular user 403, non-member admin 403)
        assert client.get("/api/projects").status_code == 401
        assert client.get("/api/admin/reports/overview", headers=bob).status_code == 403
        assert client.get("/api/admin/ddl", headers=bob).status_code == 403
        assert client.get("/api/projects/2", headers=bob).status_code == 403
        assert client.get("/api/projects/2", headers=admin).status_code == 403

        # 7. Administrative DDL (views & indexes) and last-admin protection
        assert client.post("/api/admin/ddl/report_blocked_tasks/create", headers=admin).status_code == 200
        rows = client.get("/api/admin/views/report_blocked_tasks", headers=admin).json()["rows"]
        assert len(rows) == 9  # 6 in CENG454 Course Project, 2 in Mobile App Redesign, 1 in Sandbox
        assert client.post("/api/admin/ddl/idx_task_deadline_open/create", headers=admin).status_code == 200
        assert client.post("/api/admin/ddl/idx_task_deadline_open/drop", headers=admin).status_code == 200
        assert client.post("/api/admin/ddl/report_blocked_tasks/drop", headers=admin).status_code == 200

        users = client.get("/api/admin/users", headers=admin).json()
        admin_id = next(u["user_id"] for u in users if u["username"] == "admin")
        assert (
            client.patch(
                f"/api/admin/users/{admin_id}/role", headers=admin, json={"role": "regular"}
            ).status_code
            == 400
        )

        # 8. Membership, ownership, archive, and activity
        emre = _login(client, "emre")
        assert client.get("/api/projects", headers=emre).json() == []
        assert client.get("/api/projects/1", headers=emre).status_code == 403
        assert (
            client.post("/api/projects/1/members", headers=bob, json={"username": "emre"}).status_code == 403
        )
        assert (
            client.post("/api/projects/1/members", headers=aec, json={"username": "emre"}).status_code == 201
        )
        assert [p["name"] for p in client.get("/api/projects", headers=emre).json()] == [
            "CENG454 Course Project"
        ]
        emre_id = next(u["user_id"] for u in users if u["username"] == "emre")
        assert client.patch("/api/tasks/9", headers=aec, json={"assignee_id": emre_id}).status_code == 200
        assert [t["task_id"] for t in client.get("/api/me/tasks", headers=emre).json()] == [9]

        activity = client.get("/api/projects/1/activity", headers=aec).json()
        assert any(h["field_name"] == "status" and h["changed_by_username"] == "bob" for h in activity)

        sandbox = next(p for p in projects if p["name"] == "Sandbox: Course Website")
        sid = sandbox["project_id"]
        archived = client.get(f"/api/projects/{sid}/tasks?archived=true", headers=aec).json()
        assert [t["title"] for t in archived] == ["Evaluate MongoDB as the database"]
        members = client.get(f"/api/projects/{sid}/members", headers=aec).json()
        ids = {m["username"]: m["user_id"] for m in members}
        assert set(ids) == {"aec", "carol", "dave"}
        assert client.delete(f"/api/projects/{sid}/members/{ids['dave']}", headers=aec).status_code == 200
        home = next(
            t
            for t in client.get(f"/api/projects/{sid}/tasks", headers=aec).json()
            if t["title"] == "Write the home page"
        )
        assert home["assignee_id"] is None
        history = client.get(f"/api/tasks/{home['task_id']}", headers=aec).json()["history"]
        assert (history[0]["field_name"], history[0]["old_value"], history[0]["new_value"]) == (
            "assignee",
            "dave",
            None,
        )
        r = client.post(f"/api/projects/{sid}/owner", headers=aec, json={"user_id": ids["carol"]})
        assert r.status_code == 200
        assert client.delete(f"/api/projects/{sid}", headers=aec).status_code == 403
        carol = _login(client, "carol")
        assert client.delete(f"/api/projects/{sid}", headers=carol).status_code == 204


def test_spa_serving_fallback_and_api_404(settings, db, tmp_path):
    """FastAPI serves built frontend assets, falls back to index.html for client routes, and keeps /api 404s."""
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><html><body>dtm-app</body></html>", encoding="utf-8")
    (assets / "app.js").write_text("console.log('ok');", encoding="utf-8")

    spa_settings = replace(settings, frontend_dist=dist)
    with TestClient(create_app(spa_settings)) as client:
        root = client.get("/")
        assert root.status_code == 200 and "dtm-app" in root.text
        deep = client.get("/projects/1/graph")
        assert deep.status_code == 200 and "dtm-app" in deep.text
        asset = client.get("/assets/app.js")
        assert asset.status_code == 200 and "console.log('ok')" in asset.text
        assert client.get("/api/does-not-exist").status_code == 404
