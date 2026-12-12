from datetime import timedelta

from app.admin_objects import CATALOG


def test_project_reports(api, today):
    alice, bob = api.make_user("alice"), api.make_user("bob")
    pid = api.project(alice, members=(bob,))
    past = str(today - timedelta(days=3))
    soon = str(today + timedelta(days=2))
    a = api.task(alice, pid, "A", deadline=past, assignee_id=bob["user_id"], estimated_days=2)
    b = api.task(alice, pid, "B", deadline=soon, estimated_days=5, depends_on=[a["task_id"]])
    c = api.task(alice, pid, "C", estimated_days=1, depends_on=[b["task_id"]])
    d = api.task(alice, pid, "D", estimated_days=1)
    api.call(alice, "PATCH", f"/api/tasks/{d['task_id']}", json={"status": "done"})

    r = api.call(bob, "GET", f"/api/projects/{pid}/reports")
    assert r.status_code == 200, r.text
    rep = r.json()
    s = rep["summary"]
    assert (s["total"], s["todo"], s["done"], s["overdue"], s["blocked"]) == (4, 3, 1, 1, 2)
    assert float(s["percent_done"]) == 25.0
    assert s["remaining_days"] == 8
    assert {t["task_id"] for t in rep["blocked"]} == {b["task_id"], c["task_id"]}
    assert rep["overdue"][0]["task_id"] == a["task_id"] and rep["overdue"][0]["days_overdue"] == 3
    assert rep["overdue"][0]["direct_dependents"] == 1
    assert [t["task_id"] for t in rep["upcoming"]] == [b["task_id"]]
    assert [t["task_id"] for t in rep["critical_path"]["tasks"]] == [a["task_id"], b["task_id"], c["task_id"]]
    assert rep["critical_path"]["total_days"] == 8
    assert [t["estimated_days"] for t in rep["critical_path"]["tasks"]] == [2, 5, 1]
    bob_load = next(w for w in rep["workload"] if w["username"] == "bob")
    assert bob_load["todo"] == 1 and bob_load["overdue"] == 1 and bob_load["open_estimated_days"] == 2

    g = api.call(alice, "GET", f"/api/projects/{pid}/graph").json()
    assert len(g["nodes"]) == 4
    assert {n["task_id"]: n["estimated_days"] for n in g["nodes"]} == {
        a["task_id"]: 2,
        b["task_id"]: 5,
        c["task_id"]: 1,
        d["task_id"]: 1,
    }
    assert {(e["source"], e["target"]) for e in g["edges"]} == {
        (a["task_id"], b["task_id"]),
        (b["task_id"], c["task_id"]),
    }
    assert g["critical_path"] == rep["critical_path"]


def test_critical_path_keeps_archived_unfinished_prerequisites(api):
    alice = api.make_user("alice")
    pid = api.project(alice)
    prereq = api.task(alice, pid, "Archived prerequisite", estimated_days=4)
    waiting = api.task(alice, pid, "Waiting", estimated_days=2, depends_on=[prereq["task_id"]])
    side = api.task(alice, pid, "Side task", estimated_days=5)
    assert api.call(alice, "DELETE", f"/api/tasks/{prereq['task_id']}").status_code == 204

    rep = api.call(alice, "GET", f"/api/projects/{pid}/reports").json()
    # The summary ignores the archived task, but it still blocks Waiting, so
    # its estimate stays on the critical path (4 + 2 beats the 5-day side task).
    assert rep["summary"]["total"] == 2 and rep["summary"]["remaining_days"] == 7
    path = rep["critical_path"]
    assert [t["task_id"] for t in path["tasks"]] == [prereq["task_id"], waiting["task_id"]]
    assert path["total_days"] == 6
    graph = api.call(alice, "GET", f"/api/projects/{pid}/graph").json()
    assert graph["critical_path"] == path

    # Once the archived prerequisite is done, it leaves the chain.
    r = api.call(alice, "PATCH", f"/api/tasks/{prereq['task_id']}", json={"status": "done"})
    assert r.status_code == 200, r.text
    path = api.call(alice, "GET", f"/api/projects/{pid}/reports").json()["critical_path"]
    assert [t["task_id"] for t in path["tasks"]] == [side["task_id"]] and path["total_days"] == 5


def test_admin_role_management(api):
    admin, bob = api.make_user("root", role="admin"), api.make_user("bob")
    users = api.call(admin, "GET", "/api/admin/users").json()
    assert {u["username"] for u in users} == {"root", "bob"}

    r = api.call(admin, "PATCH", f"/api/admin/users/{bob['user_id']}/role", json={"role": "admin"})
    assert r.status_code == 200 and r.json()["role"] == "admin"
    # bob's existing session now has admin rights
    assert api.call(bob, "GET", "/api/admin/users").status_code == 200
    r = api.call(bob, "PATCH", f"/api/admin/users/{bob['user_id']}/role", json={"role": "regular"})
    assert r.status_code == 200
    # last remaining admin cannot be demoted
    r = api.call(admin, "PATCH", f"/api/admin/users/{admin['user_id']}/role", json={"role": "regular"})
    assert r.status_code == 400
    r = api.call(admin, "PATCH", "/api/admin/users/9999/role", json={"role": "admin"})
    assert r.status_code == 404


def test_admin_overview(api):
    admin, alice = api.make_user("root", role="admin"), api.make_user("alice")
    pid = api.project(alice)
    api.task(alice, pid, "A")
    rep = api.call(admin, "GET", "/api/admin/reports/overview").json()
    assert rep["totals"]["users"] == 2 and rep["totals"]["projects"] == 1 and rep["totals"]["tasks"] == 1
    assert rep["projects"][0]["name"] == "Project"
    assert rep["recent_activity"][0]["change_type"] == "created"


def test_admin_reports_ignore_archived_tasks(api, today):
    admin, alice = api.make_user("root", role="admin"), api.make_user("alice")
    pid = api.project(alice)
    yesterday = str(today - timedelta(days=1))
    gone = api.task(alice, pid, "Archived overdue", deadline=yesterday, assignee_id=alice["user_id"])
    prereq = api.task(alice, pid, "Archived prerequisite")
    waiting = api.task(alice, pid, "Waiting", depends_on=[prereq["task_id"]], assignee_id=alice["user_id"])
    hidden = api.task(alice, pid, "Archived waiting", depends_on=[prereq["task_id"]])
    for t in (gone, prereq, hidden):
        assert api.call(alice, "DELETE", f"/api/tasks/{t['task_id']}").status_code == 204

    rep = api.call(admin, "GET", "/api/admin/reports/overview").json()
    assert rep["totals"]["tasks"] == 1 and rep["totals"]["overdue_tasks"] == 0
    # The archived prerequisite is unfinished, so the active task stays blocked.
    assert rep["totals"]["blocked_tasks"] == 1
    assert rep["projects"][0]["tasks"] == 1 and rep["projects"][0]["overdue"] == 0
    users = api.call(admin, "GET", "/api/admin/users").json()
    assert next(u for u in users if u["username"] == "alice")["open_tasks"] == 1

    def rows(view):
        assert api.call(admin, "POST", f"/api/admin/ddl/{view}/create").status_code == 200
        return api.call(admin, "GET", f"/api/admin/views/{view}").json()["rows"]

    assert rows("report_project_progress")[0]["total_tasks"] == 1
    workload = rows("report_user_workload")
    assert next(r for r in workload if r["username"] == "alice")["open_tasks"] == 1
    assert rows("report_overdue_tasks") == []
    assert [r["task_id"] for r in rows("report_blocked_tasks")] == [waiting["task_id"]]


def test_admin_ddl_create_query_drop_every_object(api):
    admin, alice = api.make_user("root", role="admin"), api.make_user("alice")
    pid = api.project(alice)
    api.task(alice, pid, "A")

    catalog = api.call(admin, "GET", "/api/admin/ddl").json()
    assert {o["name"] for o in catalog} == set(CATALOG)
    assert not any(o["exists"] for o in catalog)

    for name, obj in CATALOG.items():
        r = api.call(admin, "POST", f"/api/admin/ddl/{name}/create")
        assert r.status_code == 200, (name, r.text)
        assert next(o for o in r.json() if o["name"] == name)["exists"]
        assert api.call(admin, "POST", f"/api/admin/ddl/{name}/create").status_code == 409
        if obj.kind == "view":
            rows = api.call(admin, "GET", f"/api/admin/views/{name}")
            assert rows.status_code == 200, (name, rows.text)
            assert rows.json()["columns"]
        r = api.call(admin, "POST", f"/api/admin/ddl/{name}/drop")
        assert r.status_code == 200
        assert not next(o for o in r.json() if o["name"] == name)["exists"]
        assert api.call(admin, "POST", f"/api/admin/ddl/{name}/drop").status_code == 409

    assert api.call(admin, "POST", "/api/admin/ddl/pg_class/create").status_code == 404
    assert api.call(admin, "GET", "/api/admin/views/report_project_progress").status_code == 409
    assert api.call(admin, "GET", "/api/admin/views/idx_task_priority").status_code == 400


def test_seed_data_loads(settings, db):
    from app.main import init_database

    init_database(db, settings, force=True, with_seed=True)
    with db.tx() as conn:
        n = conn.execute("SELECT count(*) AS n FROM task").fetchone()["n"]
        blocked = conn.execute(
            """SELECT count(DISTINCT d.task_id) AS n FROM task_dependency d
               JOIN task t ON t.task_id = d.task_id AND t.status <> 'done'
               JOIN task p ON p.task_id = d.depends_on_task_id AND p.status <> 'done'"""
        ).fetchone()["n"]
    assert n == 14 and blocked > 0
