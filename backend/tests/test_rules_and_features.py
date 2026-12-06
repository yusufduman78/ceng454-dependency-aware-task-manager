import time
from dataclasses import replace
from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import create_app


def _setup(api):
    owner, member = api.make_user("owner"), api.make_user("member")
    pid = api.project(owner, members=(member,))
    return owner, member, pid


def _status(api, user, task_id, value):
    return api.call(user, "PATCH", f"/api/tasks/{task_id}", json={"status": value})


def test_started_task_cannot_get_unfinished_prerequisite(api):
    owner, _, pid = _setup(api)
    a, b = api.task(owner, pid, "A"), api.task(owner, pid, "B")
    assert _status(api, owner, b["task_id"], "in_progress").status_code == 200
    r = api.depend(owner, b["task_id"], a["task_id"])
    assert r.status_code == 409 and "already in progress" in r.json()["detail"]
    # A finished prerequisite is fine.
    _status(api, owner, a["task_id"], "done")
    assert api.depend(owner, b["task_id"], a["task_id"]).status_code == 201


def test_cannot_reopen_task_whose_dependents_started(api):
    owner, _, pid = _setup(api)
    a = api.task(owner, pid, "A")
    b = api.task(owner, pid, "B", depends_on=[a["task_id"]])
    _status(api, owner, a["task_id"], "done")
    _status(api, owner, b["task_id"], "in_progress")
    r = _status(api, owner, a["task_id"], "todo")
    assert r.status_code == 409 and f"#{b['task_id']}" in r.json()["detail"]
    # Once the dependent is back in To do, reopening works and clears completed_at.
    _status(api, owner, b["task_id"], "todo")
    r = _status(api, owner, a["task_id"], "in_progress")
    assert r.status_code == 200 and r.json()["completed_at"] is None
    assert api.call(owner, "GET", f"/api/tasks/{b['task_id']}").json()["is_blocked"] is True


def test_archive_preserves_history_and_unfinished_prerequisites(api):
    owner, member, pid = _setup(api)
    design = api.task(owner, pid, "Design", assignee_id=owner["user_id"])
    build = api.task(owner, pid, "Build", depends_on=[design["task_id"]])
    design_url = f"/api/tasks/{design['task_id']}"
    build_url = f"/api/tasks/{build['task_id']}"
    tasks_url = f"/api/projects/{pid}/tasks"

    for _ in range(2):
        assert api.call(owner, "DELETE", design_url).status_code == 204
    assert [task["task_id"] for task in api.call(member, "GET", tasks_url).json()] == [build["task_id"]]
    archive = api.call(member, "GET", f"{tasks_url}?archived=true").json()
    assert [task["task_id"] for task in archive] == [design["task_id"]]
    assert api.call(owner, "GET", "/api/me/tasks?include_done=true").json() == []

    details = api.call(member, "GET", design_url).json()
    assert details["archived_at"] == archive[0]["archived_at"] and details["archived_at"] is not None
    assert [event["change_type"] for event in details["history"]] == ["updated", "created"]
    assert details["history"][0]["field_name"] == "archived_at"
    assert details["history"][0]["changed_by_username"] == owner["username"]

    dependent = api.call(member, "GET", build_url).json()
    assert [task["task_id"] for task in dependent["prerequisites"]] == [design["task_id"]]
    assert dependent["is_blocked"] is True
    assert _status(api, member, design["task_id"], "done").status_code == 200
    assert api.call(member, "GET", build_url).json()["is_blocked"] is False


def test_archive_requires_project_membership(api):
    owner, _, pid = _setup(api)
    outsider = api.make_user("outsider", role="admin")
    task = api.task(owner, pid, "Design")
    task_url = f"/api/tasks/{task['task_id']}"
    archive_url = f"/api/projects/{pid}/tasks?archived=true"
    assert api.call(outsider, "DELETE", task_url).status_code == 403
    assert api.call(owner, "DELETE", task_url).status_code == 204
    assert api.call(outsider, "GET", archive_url).status_code == 403
    assert api.call(outsider, "GET", task_url).status_code == 403


def test_transitive_chains(api):
    owner, _, pid = _setup(api)
    a = api.task(owner, pid, "A")
    b = api.task(owner, pid, "B", depends_on=[a["task_id"]])
    c = api.task(owner, pid, "C", depends_on=[b["task_id"], a["task_id"]])
    d = api.task(owner, pid, "D", depends_on=[c["task_id"]])
    detail = api.call(owner, "GET", f"/api/tasks/{c['task_id']}").json()
    assert [(t["task_id"], t["depth"]) for t in detail["all_prerequisites"]] == [
        (a["task_id"], 1),
        (b["task_id"], 1),
    ]
    assert [(t["task_id"], t["depth"]) for t in detail["all_dependents"]] == [(d["task_id"], 1)]
    up = api.call(owner, "GET", f"/api/tasks/{d['task_id']}").json()["all_prerequisites"]
    assert {t["task_id"]: t["depth"] for t in up} == {c["task_id"]: 1, a["task_id"]: 2, b["task_id"]: 2}


def test_my_tasks_across_projects(api, today):
    owner, member, pid = _setup(api)
    other = api.project(owner, "Second", members=(member,))
    late = api.task(
        owner, pid, "Late", assignee_id=member["user_id"], deadline=str(today - timedelta(days=2))
    )
    api.task(owner, other, "Elsewhere", assignee_id=member["user_id"])
    finished = api.task(owner, other, "Finished", assignee_id=member["user_id"])
    _status(api, owner, finished["task_id"], "done")
    api.task(owner, pid, "Not mine", assignee_id=owner["user_id"])

    mine = api.call(member, "GET", "/api/me/tasks").json()
    assert [t["title"] for t in mine] == ["Late", "Elsewhere"]
    assert (
        mine[0]["is_overdue"]
        and mine[0]["project_name"] == "Project"
        and mine[0]["task_id"] == late["task_id"]
    )
    with_done = api.call(member, "GET", "/api/me/tasks?include_done=true").json()
    assert {t["title"] for t in with_done} == {"Late", "Elsewhere", "Finished"}


def test_project_activity(api):
    owner, member, pid = _setup(api)
    t = api.task(owner, pid, "A")
    _status(api, member, t["task_id"], "in_progress")
    feed = api.call(member, "GET", f"/api/projects/{pid}/activity").json()
    assert [(f["change_type"], f["changed_by_username"]) for f in feed] == [
        ("updated", "member"),
        ("created", "owner"),
    ]
    outsider = api.make_user("outsider")
    assert api.call(outsider, "GET", f"/api/projects/{pid}/activity").status_code == 403


def test_change_password_signs_out_other_sessions(api, client):
    user = api.make_user("pat")
    other = client.post("/api/auth/login", json={"username": "pat", "password": "secret123"}).json()
    other_headers = {"Authorization": f"Bearer {other['token']}"}

    r = api.call(
        user, "POST", "/api/auth/password", json={"current_password": "wrong", "new_password": "newpass1"}
    )
    assert r.status_code == 400
    r = api.call(
        user, "POST", "/api/auth/password", json={"current_password": "secret123", "new_password": "123"}
    )
    assert r.status_code == 422
    r = api.call(
        user, "POST", "/api/auth/password", json={"current_password": "secret123", "new_password": "newpass1"}
    )
    assert r.status_code == 204
    assert api.call(user, "GET", "/api/auth/me").status_code == 200
    assert client.get("/api/auth/me", headers=other_headers).status_code == 401
    assert (
        client.post("/api/auth/login", json={"username": "pat", "password": "secret123"}).status_code == 401
    )
    assert client.post("/api/auth/login", json={"username": "pat", "password": "newpass1"}).status_code == 200


def test_transfer_ownership(api):
    owner, member, pid = _setup(api)
    outsider = api.make_user("outsider")
    url = f"/api/projects/{pid}/owner"
    assert api.call(member, "POST", url, json={"user_id": member["user_id"]}).status_code == 403
    assert api.call(owner, "POST", url, json={"user_id": outsider["user_id"]}).status_code == 400
    r = api.call(owner, "POST", url, json={"user_id": member["user_id"]})
    assert r.status_code == 200 and r.json()["owner_id"] == member["user_id"] and not r.json()["is_owner"]
    # Roles swapped: the old owner is now a regular member.
    assert api.call(owner, "PATCH", f"/api/projects/{pid}", json={"name": "x"}).status_code == 403
    assert api.call(member, "PATCH", f"/api/projects/{pid}", json={"name": "x"}).status_code == 200
    assert api.call(member, "DELETE", f"/api/projects/{pid}/members/{owner['user_id']}").status_code == 200


def test_dense_graph_stays_fast(api):
    """Each task depends on the two before it: about 10^12 distinct paths for 60 tasks."""
    owner, _, pid = _setup(api)
    ids = []
    for i in range(60):
        ids.append(api.task(owner, pid, f"T{i}", estimated_days=1, depends_on=ids[-2:])["task_id"])

    start = time.perf_counter()
    r = api.depend(owner, ids[0], ids[-1])  # closes a cycle through the whole ladder
    assert r.status_code == 409
    cycle = [t["task_id"] for t in r.json()["detail"]["cycle"]]
    assert cycle[0] == cycle[-1] == ids[0] and len(cycle) == 32  # shortest route skips every other task

    impact = api.call(owner, "GET", f"/api/tasks/{ids[0]}/impact?delay_days=5").json()["affected"]
    assert len(impact) == 59
    reports = api.call(owner, "GET", f"/api/projects/{pid}/reports").json()
    assert reports["critical_path"]["total_days"] == 60
    assert len(reports["critical_path"]["tasks"]) == 60
    detail = api.call(owner, "GET", f"/api/tasks/{ids[-1]}").json()
    assert len(detail["all_prerequisites"]) == 59
    assert time.perf_counter() - start < 5


def test_serves_built_frontend(settings, db, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app shell</html>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")
    with TestClient(create_app(replace(settings, frontend_dist=dist))) as c:
        assert c.get("/").text == "<html>app shell</html>"
        assert c.get("/projects/3/graph").text == "<html>app shell</html>"
        assert c.get("/assets/app.js").text == "console.log(1)"
        assert "nope" not in c.get("/../secret.txt").text
        assert c.get("/api/does-not-exist").status_code == 404
        assert c.get("/api/health").json() == {"status": "ok"}
