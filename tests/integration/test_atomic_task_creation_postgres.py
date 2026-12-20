import pytest
from sqlalchemy import text

pytestmark = pytest.mark.anyio


async def _register(client, name: str):
    email = f"{name}@example.com"
    response = await client.post(
        "/auth/register",
        json={
            "email": email,
            "password": "a-long-test-password",
            "name": name,
        },
    )
    assert response.status_code == 201, response.text
    user = response.json()
    login = await client.post(
        "/auth/login",
        data={"username": email, "password": "a-long-test-password"},
    )
    assert login.status_code == 200, login.text
    return user, {"Authorization": f"Bearer {login.json()['access_token']}"}


async def _create_project(client, headers, name: str):
    response = await client.post(
        "/projects", headers=headers, json={"name": name, "description": ""}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def test_atomic_task_creation_defaults_initial_status_done_and_assignee(
    api_client,
):
    client, _ = api_client
    manager_user, manager = await _register(client, "atomic_mgr")
    member_user, member = await _register(client, "atomic_mem")

    project_id = await _create_project(client, manager, "Atomic Project")
    add_res = await client.post(
        f"/projects/{project_id}/members",
        headers=manager,
        json={"email": member_user["email"], "role": "team_member"},
    )
    assert add_res.status_code == 201, add_res.text

    sprint_res = await client.post(
        f"/projects/{project_id}/sprints",
        headers=manager,
        json={"name": "Sprint 1"},
    )
    assert sprint_res.status_code == 201, sprint_res.text
    sprint_id = sprint_res.json()["id"]

    # 1. Default creation preserves TODO, unassigned, completed_at=None
    default_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=member,
        json={"title": "Default task"},
    )
    assert default_res.status_code == 201, default_res.text
    default_task = default_res.json()
    assert default_task["status"] == "TODO"
    assert default_task["priority"] == "MEDIUM"
    assert default_task["assignee_id"] is None
    assert default_task["completed_at"] is None

    default_act = (
        await client.get(
            f"/projects/{project_id}/tasks/{default_task['id']}/activity",
            headers=member,
        )
    ).json()
    assert default_act["total"] == 1
    assert default_act["items"][0]["action"] == "CREATED"
    assert default_act["items"][0]["changes"] == {
        "title": "Default task",
        "status": "TODO",
        "priority": "MEDIUM",
    }

    # 2. Non-DONE initial status
    in_prog_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=member,
        json={
            "title": "Started immediately",
            "status": "IN_PROGRESS",
            "assignee_id": manager_user["id"],
        },
    )
    assert in_prog_res.status_code == 201, in_prog_res.text
    in_prog_task = in_prog_res.json()
    assert in_prog_task["status"] == "IN_PROGRESS"
    assert in_prog_task["assignee_id"] == manager_user["id"]
    assert in_prog_task["completed_at"] is None

    in_prog_act = (
        await client.get(
            f"/projects/{project_id}/tasks/{in_prog_task['id']}/activity",
            headers=member,
        )
    ).json()
    assert in_prog_act["total"] == 1
    assert in_prog_act["items"][0]["action"] == "CREATED"
    assert in_prog_act["items"][0]["changes"] == {
        "title": "Started immediately",
        "status": "IN_PROGRESS",
        "priority": "MEDIUM",
        "assignee_id": manager_user["id"],
    }

    # 3. Initial DONE status satisfies ck_task_done_completed_at and records single CREATED audit
    done_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=member,
        json={
            "title": "Done at creation",
            "status": "DONE",
            "priority": "HIGH",
            "assignee_id": member_user["id"],
            "sprint_id": sprint_id,
        },
    )
    assert done_res.status_code == 201, done_res.text
    done_task = done_res.json()
    assert done_task["status"] == "DONE"
    assert done_task["priority"] == "HIGH"
    assert done_task["assignee_id"] == member_user["id"]
    assert done_task["sprint_id"] == sprint_id
    assert done_task["completed_at"] is not None

    done_act = (
        await client.get(
            f"/projects/{project_id}/tasks/{done_task['id']}/activity",
            headers=manager,
        )
    ).json()
    assert done_act["total"] == 1
    assert done_act["items"][0]["action"] == "CREATED"
    assert done_act["items"][0]["actor_name"] == "atomic_mem"
    assert done_act["items"][0]["changes"] == {
        "title": "Done at creation",
        "status": "DONE",
        "priority": "HIGH",
        "assignee_id": member_user["id"],
    }

    # Reopening a task created as DONE clears completed_at cleanly
    reopen_res = await client.patch(
        f"/projects/{project_id}/tasks/{done_task['id']}",
        headers=manager,
        json={"status": "IN_REVIEW"},
    )
    assert reopen_res.status_code == 200, reopen_res.text
    assert reopen_res.json()["status"] == "IN_REVIEW"
    assert reopen_res.json()["completed_at"] is None


async def test_atomic_task_creation_rolls_back_completely_on_validation_or_membership_errors(
    api_client,
):
    client, connection = api_client
    owner_user, owner = await _register(client, "atomic_owner")
    outsider_user, outsider = await _register(client, "atomic_outsider")

    project_id = await _create_project(client, owner, "Main Project")
    other_project_id = await _create_project(client, outsider, "Other Project")
    other_sprint = (
        await client.post(
            f"/projects/{other_project_id}/sprints",
            headers=outsider,
            json={"name": "Foreign sprint"},
        )
    ).json()

    # Non-member assignee fails with 400
    bad_member_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=owner,
        json={
            "title": "Should not exist",
            "status": "DONE",
            "assignee_id": outsider_user["id"],
        },
    )
    assert bad_member_res.status_code == 400, bad_member_res.text
    assert bad_member_res.json()["code"] == "assignee_not_project_member"

    # Non-existent user assignee fails with 400
    ghost_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=owner,
        json={"title": "Ghost assignee", "assignee_id": 999999},
    )
    assert ghost_res.status_code == 400, ghost_res.text
    assert ghost_res.json()["code"] == "assignee_not_project_member"

    # Cross-project sprint with valid member assignee fails with 404 atomically
    bad_sprint_res = await client.post(
        f"/projects/{project_id}/tasks",
        headers=owner,
        json={
            "title": "Cross sprint",
            "status": "DONE",
            "assignee_id": owner_user["id"],
            "sprint_id": other_sprint["id"],
        },
    )
    assert bad_sprint_res.status_code == 404, bad_sprint_res.text

    # Invalid status/assignee payloads fail with 422
    for payload in (
        {"title": "Null status", "status": None},
        {"title": "Bad status", "status": "ARCHIVED"},
        {"title": "Zero assignee", "assignee_id": 0},
        {"title": "Bool assignee", "assignee_id": True},
    ):
        resp = await client.post(
            f"/projects/{project_id}/tasks", headers=owner, json=payload
        )
        assert resp.status_code == 422, (payload, resp.text)

    # Confirm zero tasks and zero activity logs were created in Main Project
    task_count = (
        await connection.execute(
            text("SELECT count(*) FROM task WHERE project_id = :pid"),
            {"pid": project_id},
        )
    ).scalar_one()
    assert task_count == 0

    log_count = (
        await connection.execute(
            text(
                "SELECT count(*) FROM task_activity_logs l "
                "JOIN task t ON t.id = l.task_id WHERE t.project_id = :pid"
            ),
            {"pid": project_id},
        )
    ).scalar_one()
    assert log_count == 0
