from datetime import timedelta


def _setup(api):
    alice, bob = api.make_user("alice"), api.make_user("bob")
    pid = api.project(alice, members=(bob,))
    return alice, bob, pid


def test_task_crud_and_history(api, today):
    alice, bob, pid = _setup(api)
    t = api.task(
        alice,
        pid,
        "  Write schema  ",
        priority="high",
        assignee_id=bob["user_id"],
        deadline=str(today + timedelta(days=3)),
        estimated_days=2,
    )
    assert t["title"] == "Write schema"
    assert t["assignee_username"] == "bob" and t["status"] == "todo"

    r = api.call(
        alice,
        "PATCH",
        f"/api/tasks/{t['task_id']}",
        json={"status": "in_progress", "priority": "critical", "assignee_id": None},
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "in_progress" and r.json()["assignee_id"] is None

    r = api.call(alice, "PATCH", f"/api/tasks/{t['task_id']}", json={"status": "done"})
    assert r.json()["completed_at"] is not None

    detail = api.call(bob, "GET", f"/api/tasks/{t['task_id']}").json()
    changes = {(h["field_name"], h["old_value"], h["new_value"]) for h in detail["history"]}
    assert ("status", "todo", "in_progress") in changes
    assert ("status", "in_progress", "done") in changes
    assert ("priority", "high", "critical") in changes
    assert ("assignee", "bob", None) in changes
    assert any(h["change_type"] == "created" for h in detail["history"])

    assert api.call(alice, "DELETE", f"/api/tasks/{t['task_id']}").status_code == 204
    archived = api.call(alice, "GET", f"/api/tasks/{t['task_id']}").json()
    assert archived["archived_at"] is not None and archived["status"] == "done"


def test_validation_errors(api):
    alice, _, pid = _setup(api)
    url = f"/api/projects/{pid}/tasks"
    assert api.call(alice, "POST", url, json={"title": "   "}).status_code == 422
    assert api.call(alice, "POST", url, json={"title": "x", "priority": "urgent"}).status_code == 422
    assert api.call(alice, "POST", url, json={"title": "x", "estimated_days": 0}).status_code == 422
    t = api.task(alice, pid, "x")
    assert api.call(alice, "PATCH", f"/api/tasks/{t['task_id']}", json={"title": None}).status_code == 422
    assert api.call(alice, "PATCH", f"/api/tasks/{t['task_id']}", json={"status": "doing"}).status_code == 422


def test_assignee_must_be_member(api):
    alice, _, pid = _setup(api)
    outsider = api.make_user("outsider")
    url = f"/api/projects/{pid}/tasks"
    r = api.call(alice, "POST", url, json={"title": "x", "assignee_id": outsider["user_id"]})
    assert r.status_code == 400
    t = api.task(alice, pid, "y")
    r = api.call(alice, "PATCH", f"/api/tasks/{t['task_id']}", json={"assignee_id": outsider["user_id"]})
    assert r.status_code == 400


def test_removed_member_tasks_become_unassigned(api):
    alice, bob, pid = _setup(api)
    t = api.task(alice, pid, "x", assignee_id=bob["user_id"])
    api.call(alice, "DELETE", f"/api/projects/{pid}/members/{bob['user_id']}")
    task = api.call(alice, "GET", f"/api/tasks/{t['task_id']}").json()
    assert task["assignee_id"] is None
    assert any(h["field_name"] == "assignee" and h["old_value"] == "bob" for h in task["history"])


def test_dependencies_block_tasks(api):
    alice, _, pid = _setup(api)
    a = api.task(alice, pid, "A")
    b = api.task(alice, pid, "B", depends_on=[a["task_id"]])
    assert b["is_blocked"] is True and b["prerequisite_count"] == 1

    r = api.call(alice, "PATCH", f"/api/tasks/{b['task_id']}", json={"status": "in_progress"})
    assert r.status_code == 409 and "A" in r.json()["detail"]

    blocked = api.call(alice, "GET", f"/api/projects/{pid}/tasks?blocked=true").json()
    assert [t["task_id"] for t in blocked] == [b["task_id"]]

    api.call(alice, "PATCH", f"/api/tasks/{a['task_id']}", json={"status": "done"})
    b2 = api.call(alice, "GET", f"/api/tasks/{b['task_id']}").json()
    assert b2["is_blocked"] is False
    assert [p["task_id"] for p in b2["prerequisites"]] == [a["task_id"]]
    a2 = api.call(alice, "GET", f"/api/tasks/{a['task_id']}").json()
    assert [d["task_id"] for d in a2["dependents"]] == [b["task_id"]]
    assert api.call(alice, "PATCH", f"/api/tasks/{b['task_id']}", json={"status": "done"}).status_code == 200


def test_cycle_detection(api):
    alice, _, pid = _setup(api)
    a, b, c = (api.task(alice, pid, n) for n in "ABC")
    assert api.depend(alice, b["task_id"], a["task_id"]).status_code == 201  # B needs A
    assert api.depend(alice, c["task_id"], b["task_id"]).status_code == 201  # C needs B

    r = api.depend(alice, a["task_id"], c["task_id"])  # A needs C -> cycle A->C->B->A
    assert r.status_code == 409
    cycle = [t["task_id"] for t in r.json()["detail"]["cycle"]]
    assert cycle == [a["task_id"], c["task_id"], b["task_id"], a["task_id"]]

    assert api.depend(alice, a["task_id"], a["task_id"]).status_code == 400
    assert api.depend(alice, b["task_id"], a["task_id"]).status_code == 409  # duplicate
    assert api.depend(alice, c["task_id"], a["task_id"]).status_code == 201  # redundant but acyclic


def test_database_trigger_rejects_cycles(api, db):
    alice, _, pid = _setup(api)
    a, b = api.task(alice, pid, "A"), api.task(alice, pid, "B")
    api.depend(alice, b["task_id"], a["task_id"])
    import psycopg
    import pytest

    with pytest.raises(psycopg.errors.CheckViolation), db.tx() as conn:
        conn.execute(
            "INSERT INTO task_dependency (project_id, task_id, depends_on_task_id) VALUES (%s, %s, %s)",
            (pid, a["task_id"], b["task_id"]),
        )


def test_cross_project_dependency_rejected(api):
    alice, _, pid = _setup(api)
    other = api.project(alice, "Other")
    a = api.task(alice, pid, "A")
    x = api.task(alice, other, "X")
    assert api.depend(alice, a["task_id"], x["task_id"]).status_code == 400


def test_remove_dependency(api):
    alice, _, pid = _setup(api)
    a = api.task(alice, pid, "A")
    b = api.task(alice, pid, "B", depends_on=[a["task_id"]])
    r = api.call(alice, "DELETE", f"/api/tasks/{b['task_id']}/dependencies/{a['task_id']}")
    assert r.status_code == 200 and r.json()["is_blocked"] is False
    r = api.call(alice, "DELETE", f"/api/tasks/{b['task_id']}/dependencies/{a['task_id']}")
    assert r.status_code == 404


def test_replace_dependency(api):
    alice, _, pid = _setup(api)
    a, c = api.task(alice, pid, "A"), api.task(alice, pid, "C")
    b = api.task(alice, pid, "B", depends_on=[a["task_id"]])
    url = f"/api/tasks/{b['task_id']}/dependencies/{a['task_id']}"
    r = api.call(alice, "PATCH", url, json={"depends_on_task_id": c["task_id"]})
    assert r.status_code == 200, r.text

    def prerequisites():
        task = api.call(alice, "GET", f"/api/tasks/{b['task_id']}").json()
        return [p["task_id"] for p in task["prerequisites"]]

    assert prerequisites() == [c["task_id"]]

    missing = f"/api/tasks/{a['task_id']}/dependencies/{b['task_id']}"
    assert api.call(alice, "PATCH", missing, json={"depends_on_task_id": c["task_id"]}).status_code == 404

    # A rejected replacement rolls back the removal of the old link.
    d = api.task(alice, pid, "D", depends_on=[b["task_id"]])
    url = f"/api/tasks/{b['task_id']}/dependencies/{c['task_id']}"
    r = api.call(alice, "PATCH", url, json={"depends_on_task_id": d["task_id"]})
    assert r.status_code == 409 and "cycle" in r.json()["detail"]
    assert prerequisites() == [c["task_id"]]


def test_filters(api, today):
    alice, bob, pid = _setup(api)
    yesterday = str(today - timedelta(days=1))
    api.task(alice, pid, "Overdue one", deadline=yesterday, assignee_id=bob["user_id"])
    api.task(alice, pid, "Fine", priority="low")

    def tasks(qs):
        return [t["title"] for t in api.call(alice, "GET", f"/api/projects/{pid}/tasks?{qs}").json()]

    assert tasks("overdue=true") == ["Overdue one"]
    assert tasks(f"assignee_id={bob['user_id']}") == ["Overdue one"]
    assert tasks("unassigned=true") == ["Fine"]
    assert tasks("priority=low") == ["Fine"]
    assert tasks("q=fin") == ["Fine"]
    assert tasks("q=%25") == []  # LIKE wildcards are escaped


def test_ready_filter(api):
    alice, _, pid = _setup(api)
    free = api.task(alice, pid, "Free")
    api.task(alice, pid, "Waiting", depends_on=[free["task_id"]])
    finished = api.task(alice, pid, "Finished")
    assert (
        api.call(alice, "PATCH", f"/api/tasks/{finished['task_id']}", json={"status": "done"}).status_code
        == 200
    )
    api.task(alice, pid, "Unblocked", depends_on=[finished["task_id"]])
    started = api.task(alice, pid, "Started")
    api.call(alice, "PATCH", f"/api/tasks/{started['task_id']}", json={"status": "in_progress"})

    def tasks(qs):
        rows = api.call(alice, "GET", f"/api/projects/{pid}/tasks?{qs}").json()
        return sorted(t["title"] for t in rows)

    # Ready means unfinished with every prerequisite done.
    assert tasks("ready=true") == ["Free", "Started", "Unblocked"]
    assert tasks("ready=false") == ["Finished", "Waiting"]
    assert tasks("ready=true&status=todo") == ["Free", "Unblocked"]
    assert tasks("ready=true&blocked=true") == []
    assert api.call(alice, "GET", f"/api/projects/{pid}/tasks?ready=maybe").status_code == 422


def test_deadline_filters(api, today):
    alice, _, pid = _setup(api)
    for title, offset in (("Late", -1), ("Today", 0), ("Soon", 7), ("Later", 8)):
        api.task(alice, pid, title, deadline=str(today + timedelta(days=offset)))
    api.task(alice, pid, "Whenever")

    def tasks(qs):
        rows = api.call(alice, "GET", f"/api/projects/{pid}/tasks?{qs}").json()
        return sorted(t["title"] for t in rows)

    assert tasks("due_within=0") == ["Today"]
    assert tasks("due_within=7") == ["Soon", "Today"]
    assert tasks("no_deadline=true") == ["Whenever"]
    assert tasks("due_within=7&overdue=true") == []
    assert api.call(alice, "GET", f"/api/projects/{pid}/tasks?due_within=-1").status_code == 422


def test_delay_impact(api, today):
    alice, _, pid = _setup(api)

    def d(n):
        return str(today + timedelta(days=n))

    a = api.task(alice, pid, "A", deadline=d(2), estimated_days=2)
    b = api.task(alice, pid, "B", deadline=d(5), estimated_days=3, depends_on=[a["task_id"]])
    c = api.task(alice, pid, "C", deadline=d(20), estimated_days=1, depends_on=[b["task_id"]])
    api.task(alice, pid, "E", deadline=d(6), estimated_days=1, depends_on=[a["task_id"], c["task_id"]])
    done = api.task(alice, pid, "Done", estimated_days=1)
    api.call(alice, "PATCH", f"/api/tasks/{done['task_id']}", json={"status": "done"})

    r = api.call(alice, "GET", f"/api/tasks/{a['task_id']}/impact?delay_days=4")
    assert r.status_code == 200, r.text
    rows = {row["title"]: row for row in r.json()["affected"]}
    assert set(rows) == {"B", "C", "E"}
    # A finishes at day 6 -> B at 6+3=9 (slips 4) -> C at max(20, 10)=20 (no slip)
    assert rows["B"]["slip_days"] == 4 and rows["B"]["misses_deadline"]
    assert rows["C"]["slip_days"] == 0 and not rows["C"]["misses_deadline"]
    # E waits on A (6+1=7) and C (20+1=21): longest path wins -> 21, deadline 6 -> slip 15
    assert rows["E"]["slip_days"] == 15 and rows["E"]["depth"] == 1

    # Default delay: at least one day
    assert api.call(alice, "GET", f"/api/tasks/{c['task_id']}/impact").json()["delay_days"] == 1
