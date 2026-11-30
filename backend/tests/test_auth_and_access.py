from app.security import hash_password, verify_password


def test_password_hashing_roundtrip():
    stored = hash_password("correct horse", iterations=1_000)
    assert verify_password("correct horse", stored)
    assert not verify_password("wrong", stored)
    assert not verify_password("x", "garbage")


def test_register_login_me_logout(client):
    r = client.post("/api/auth/register",
                    json={"username": "NewUser", "full_name": " New User ", "password": "pass1234"})
    assert r.status_code == 201, r.text
    assert r.json()["user"] == {**r.json()["user"], "username": "newuser", "role": "regular",
                                "full_name": "New User"}

    dup = client.post("/api/auth/register",
                      json={"username": "newuser", "full_name": "X", "password": "pass1234"})
    assert dup.status_code == 409

    bad = client.post("/api/auth/login", json={"username": "newuser", "password": "nope"})
    assert bad.status_code == 401

    r = client.post("/api/auth/login", json={"username": "NEWUSER", "password": "pass1234"})
    assert r.status_code == 200
    headers = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/auth/me", headers=headers).json()["username"] == "newuser"

    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_requests_without_token_are_rejected(client):
    assert client.get("/api/projects").status_code == 401
    assert client.get("/api/projects", headers={"Authorization": "Bearer abc"}).status_code == 401


def test_creator_is_owner_and_member(api):
    alice = api.make_user("alice")
    pid = api.project(alice, "Alpha")
    project = api.call(alice, "GET", f"/api/projects/{pid}").json()
    assert project["is_owner"] is True
    assert [m["username"] for m in project["members"]] == ["alice"]
    assert project["members"][0]["is_owner"] is True


def test_non_member_cannot_see_project(api):
    alice, eve = api.make_user("alice"), api.make_user("eve")
    pid = api.project(alice)
    t = api.task(alice, pid, "Secret")
    assert api.call(eve, "GET", f"/api/projects/{pid}").status_code == 403
    assert api.call(eve, "GET", f"/api/projects/{pid}/tasks").status_code == 403
    assert api.call(eve, "GET", f"/api/tasks/{t['task_id']}").status_code == 403
    assert api.call(eve, "PATCH", f"/api/tasks/{t['task_id']}", json={"title": "x"}).status_code == 403
    assert api.call(eve, "GET", f"/api/projects/{pid}/reports").status_code == 403
    assert api.call(eve, "GET", "/api/projects").json() == []
    assert api.call(eve, "GET", "/api/projects/9999").status_code == 404


def test_admin_has_no_implicit_project_access(api):
    alice, admin = api.make_user("alice"), api.make_user("root", role="admin")
    pid = api.project(alice)
    assert api.call(admin, "GET", f"/api/projects/{pid}").status_code == 403


def test_only_owner_manages_settings_and_membership(api):
    alice, bob, carol = api.make_user("alice"), api.make_user("bob"), api.make_user("carol")
    pid = api.project(alice, members=(bob,))
    # Member can work with tasks...
    assert api.call(bob, "POST", f"/api/projects/{pid}/tasks", json={"title": "ok"}).status_code == 201
    # ...but not change settings, membership or delete the project.
    assert api.call(bob, "PATCH", f"/api/projects/{pid}", json={"name": "x"}).status_code == 403
    assert api.call(bob, "POST", f"/api/projects/{pid}/members",
                    json={"username": "carol"}).status_code == 403
    assert api.call(bob, "DELETE", f"/api/projects/{pid}").status_code == 403

    r = api.call(alice, "PATCH", f"/api/projects/{pid}", json={"name": "Renamed"})
    assert r.status_code == 200 and r.json()["name"] == "Renamed"
    assert api.call(alice, "POST", f"/api/projects/{pid}/members",
                    json={"username": "carol"}).status_code == 201
    assert api.call(alice, "POST", f"/api/projects/{pid}/members",
                    json={"username": "carol"}).status_code == 409
    assert api.call(alice, "POST", f"/api/projects/{pid}/members",
                    json={"username": "ghost"}).status_code == 404
    assert api.call(alice, "DELETE", f"/api/projects/{pid}/members/{alice['user_id']}").status_code == 400
    r = api.call(alice, "DELETE", f"/api/projects/{pid}/members/{carol['user_id']}")
    assert r.status_code == 200 and {m["username"] for m in r.json()} == {"alice", "bob"}
    assert api.call(alice, "DELETE", f"/api/projects/{pid}").status_code == 204
    assert api.call(alice, "GET", f"/api/projects/{pid}").status_code == 404


def test_regular_user_denied_admin_operations(api):
    bob = api.make_user("bob")
    for method, url in [
        ("GET", "/api/admin/users"),
        ("GET", "/api/admin/reports/overview"),
        ("GET", "/api/admin/ddl"),
        ("POST", "/api/admin/ddl/report_project_progress/create"),
        ("POST", "/api/admin/ddl/report_project_progress/drop"),
        ("GET", "/api/admin/views/report_project_progress"),
    ]:
        assert api.call(bob, method, url).status_code == 403, url
    r = api.call(bob, "PATCH", f"/api/admin/users/{bob['user_id']}/role", json={"role": "admin"})
    assert r.status_code == 403
